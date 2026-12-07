use super::{ApiRequest, ApiResponse, LocalApiDispatcher};
use custos_contracts::ProposalStatus;
use custos_integrations::mcp::{CustosMcpClient, CustosMcpHostInfo, McpFederationHub};
use custos_storage::repositories::{
    McpServerConfigRecord, McpTransportKind, UpsertMcpServerParams,
};
use custos_storage::SqliteTaskStore;
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Deserialize)]
struct ToggleMcpParams {
    prefix: String,
    enabled: bool,
}

#[derive(Deserialize)]
struct DeleteMcpParams {
    prefix: String,
}

#[derive(Deserialize)]
struct ListProposalsParams {
    status: Option<ProposalStatus>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct ResolveProposalParams {
    proposal_id: String,
    accept: bool,
}

pub async fn register_enabled_mcp_servers(store: &SqliteTaskStore, hub: &McpFederationHub) {
    let records = match store.mcp_servers().list() {
        Ok(list) => list,
        Err(err) => {
            tracing::warn!("Failed to load persisted MCP servers: {err}");
            return;
        }
    };

    for record in records {
        if record.enabled {
            if let Err(err) = sync_server_into_hub(hub, &record).await {
                tracing::warn!(
                    prefix = %record.prefix,
                    "Failed to register MCP server on startup: {err}"
                );
            }
        }
    }
}

pub async fn sync_server_into_hub(
    hub: &McpFederationHub,
    record: &McpServerConfigRecord,
) -> Result<(), String> {
    if !record.enabled {
        hub.unregister_server(&record.prefix).await;
        return Ok(());
    }

    let secret = record
        .auth_secret_ref
        .as_deref()
        .and_then(|key| std::env::var(key).ok())
        .filter(|v| !v.is_empty());

    let client = match record.transport_kind {
        McpTransportKind::Stdio => {
            let cmd = record
                .command
                .as_deref()
                .ok_or_else(|| "Stdio MCP server missing command".to_string())?;
            let mut env = record.env.clone();
            if let (Some(ref_key), Some(val)) = (&record.auth_secret_ref, &secret) {
                env.insert(ref_key.clone(), val.clone());
            }
            let cwd = record.cwd.as_deref().map(PathBuf::from);
            Arc::new(CustosMcpClient::new_stdio(
                &record.prefix,
                cmd,
                record.args.clone(),
                env,
                cwd,
                CustosMcpHostInfo {
                    explicit_extensions: true,
                    client_name: Some("custos-daemon".into()),
                    client_version: Some(env!("CARGO_PKG_VERSION").into()),
                },
            ))
        }
        McpTransportKind::Http => {
            let url = record
                .url
                .as_deref()
                .ok_or_else(|| "HTTP MCP server missing url".to_string())?;
            Arc::new(CustosMcpClient::new_http(
                &record.prefix,
                url,
                secret,
                record.headers.clone(),
            ))
        }
    };

    hub.register_server(&record.prefix, client)
        .await
        .map_err(|e| e.to_string())
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_mcp(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
        };
        let hub = self.workbenches.mcp_hub.as_ref();

        match req.method.as_str() {
            "v1.mcp.servers.list" => match store.mcp_servers().list() {
                Ok(servers) => {
                    let active = hub.list_registered_prefixes().await;
                    ApiResponse::success(
                        req.id,
                        serde_json::json!({ "servers": servers, "active_prefixes": active }),
                    )
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            "v1.mcp.servers.save" => {
                let params: UpsertMcpServerParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                if params.prefix.trim().is_empty()
                    || (params.transport_kind == McpTransportKind::Http
                        && params
                            .url
                            .as_deref()
                            .map(str::trim)
                            .unwrap_or("")
                            .is_empty())
                    || (params.transport_kind != McpTransportKind::Http
                        && params
                            .command
                            .as_deref()
                            .map(str::trim)
                            .unwrap_or("")
                            .is_empty())
                {
                    return ApiResponse::error(
                        req.id,
                        "MCP server requires a non-empty prefix and transport command/URL",
                    );
                }
                let prior = store
                    .mcp_servers()
                    .list()
                    .ok()
                    .and_then(|v| v.into_iter().find(|r| r.prefix == params.prefix));
                match store.mcp_servers().upsert(params) {
                    Ok(record) => {
                        if let Err(e) = sync_server_into_hub(hub, &record).await {
                            if let Some(prev) = prior {
                                let _ = store.mcp_servers().upsert(UpsertMcpServerParams {
                                    id: Some(prev.id),
                                    prefix: prev.prefix,
                                    display_name: prev.display_name,
                                    transport_kind: prev.transport_kind,
                                    command: prev.command,
                                    args: prev.args,
                                    cwd: prev.cwd,
                                    url: prev.url,
                                    env: prev.env,
                                    headers: prev.headers,
                                    auth_secret_ref: prev.auth_secret_ref,
                                    enabled: prev.enabled,
                                });
                            } else {
                                let _ = store.mcp_servers().delete(&record.prefix);
                            }
                            return ApiResponse::error(req.id, e);
                        }
                        ApiResponse::success(
                            req.id,
                            serde_json::to_value(record).unwrap_or_default(),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.mcp.servers.toggle" => {
                let params: ToggleMcpParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                match store
                    .mcp_servers()
                    .set_enabled(&params.prefix, params.enabled)
                {
                    Ok(record) => {
                        if let Err(e) = sync_server_into_hub(hub, &record).await {
                            return ApiResponse::error(req.id, e);
                        }
                        ApiResponse::success(
                            req.id,
                            serde_json::to_value(record).unwrap_or_default(),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.mcp.servers.delete" => {
                let params: DeleteMcpParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                match store.mcp_servers().delete(&params.prefix) {
                    Ok(()) => {
                        hub.unregister_server(&params.prefix).await;
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "deleted": params.prefix }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.mcp.tools.list" => match hub.list_federated_tools().await {
                Ok(tools) => ApiResponse::success(req.id, serde_json::json!({ "tools": tools })),
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            "v1.mcp.resources.list" => match hub.list_federated_resources().await {
                Ok(resources) => {
                    ApiResponse::success(req.id, serde_json::json!({ "resources": resources }))
                }
                Err(e) => ApiResponse::error(req.id, e.to_string()),
            },
            "v1.mcp.resources.read" => {
                let server_id = req
                    .params
                    .get("server_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let uri = req.params.get("uri").and_then(|v| v.as_str()).unwrap_or("");
                if server_id.is_empty() || uri.is_empty() {
                    return ApiResponse::error(
                        req.id,
                        "v1.mcp.resources.read requires server_id and uri",
                    );
                }
                match hub.read_federated_resource(server_id, uri).await {
                    Ok(res) => ApiResponse::success(req.id, res),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(
                req.id.clone(),
                format!("Unknown MCP method: {}", req.method),
            ),
        }
    }

    pub(crate) async fn handle_memory(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
        };

        match req.method.as_str() {
            "v1.memory.proposals.list" => {
                let params: ListProposalsParams =
                    serde_json::from_value(req.params).unwrap_or(ListProposalsParams {
                        status: None,
                        limit: Some(50),
                    });
                match store
                    .memory()
                    .list_proposals(params.status, params.limit.unwrap_or(50))
                {
                    Ok(proposals) => {
                        ApiResponse::success(req.id, serde_json::json!({ "proposals": proposals }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.memory.proposals.resolve" => {
                let params: ResolveProposalParams = match serde_json::from_value(req.params) {
                    Ok(p) => p,
                    Err(e) => return ApiResponse::error(req.id, format!("Invalid params: {e}")),
                };
                match store
                    .memory()
                    .resolve_proposal(&params.proposal_id, params.accept)
                {
                    Ok(receipt) => {
                        let now = chrono::Utc::now().to_rfc3339();
                        if let Ok(resolved_ids) =
                            store.personas().resolve_linked_items_by_source_sync(
                                "memory_proposal",
                                &params.proposal_id,
                                &now,
                            )
                        {
                            for (persona_id, item_id) in resolved_ids {
                                let _ = self.kernel.event_bus.send(
                                    crate::api::contexts::DaemonBroadcastEvent::PersonaItemUpdated {
                                        persona_id,
                                        item_id,
                                        bucket: "handled".into(),
                                    },
                                );
                            }
                        }
                        let _ = self.kernel.event_bus.send(
                            crate::api::contexts::DaemonBroadcastEvent::MemoryProposalResolved {
                                proposal_id: params.proposal_id,
                                accept: params.accept,
                            },
                        );
                        ApiResponse::success(
                            req.id,
                            serde_json::to_value(receipt).unwrap_or_default(),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.memory.facts.list" => {
                let limit = req
                    .params
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as usize)
                    .unwrap_or(50);
                let persona_scope = req.params.get("persona_scope").and_then(|v| v.as_str());
                let include_archived = req
                    .params
                    .get("include_archived")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                match store.memory().list_active_facts(limit, persona_scope) {
                    Ok(facts) => {
                        let archived_facts = if include_archived {
                            store
                                .memory()
                                .list_archived_facts(20, persona_scope)
                                .unwrap_or_default()
                        } else {
                            Vec::new()
                        };
                        ApiResponse::success(
                            req.id,
                            serde_json::json!({ "facts": facts, "archived_facts": archived_facts }),
                        )
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.memory.facts.delete" => {
                let id = match req.params.get("id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing id parameter"),
                };
                match store.memory().archive_fact(id) {
                    Ok(deleted) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "id": id, "deleted": deleted }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "v1.memory.facts.restore" => {
                let id = match req.params.get("id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing id parameter"),
                };
                match store.memory().restore_fact(id) {
                    Ok(restored) => ApiResponse::success(
                        req.id,
                        serde_json::json!({ "id": id, "restored": restored }),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            _ => ApiResponse::error(
                req.id.clone(),
                format!("Unknown memory method: {}", req.method),
            ),
        }
    }
}
