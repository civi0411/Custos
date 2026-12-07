//! system application use cases over the shared daemon context.

use super::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_system(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.ping" | "v1.health" => {
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "ok",
                        "protocolVersion": custos_protocol::local_api::PROTOCOL_SCHEMA_VERSION_V1,
                        "minCompatibleMobileVersion": 1,
                        "hostPlatform": match std::env::consts::OS {
                            "macos" => "darwin",
                            "windows" => "win32",
                            platform => platform,
                        },
                        "appVersion": env!("CARGO_PKG_VERSION"),
                    }),
                )
            }
            "v1.system.metrics" | "v1.system.telemetry" => {
                let force_ports = req
                    .params
                    .get("include_ports")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let store_opt = self.kernel.sqlite_store.clone();
                let (telemetry, active_runs) = match tokio::task::spawn_blocking(move || {
                    let tel = custos_integrations::host::telemetry::collect_system_telemetry_with_options(
                        force_ports,
                    );
                    let active = store_opt
                        .as_ref()
                        .and_then(|s| s.maintenance().count_active_runs().ok())
                        .unwrap_or(0);
                    (tel, active)
                })
                .await
                {
                    Ok(pair) => pair,
                    Err(e) => {
                        return ApiResponse::error(
                            req.id,
                            format!("System telemetry worker failed: {e}"),
                        );
                    }
                };

                let (caffeinate_mode, is_active) =
                    custos_integrations::host::CAFFEINATE_MANAGER.status();
                let caffeinate_status = serde_json::json!({
                    "mode": caffeinate_mode,
                    "active": is_active,
                });

                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "resources": telemetry.resources,
                        "active_runs": active_runs,
                        "active_ports": telemetry.active_ports,
                        "listening_ports": telemetry.listening_ports,
                        "caffeinate": caffeinate_status
                    }),
                )
            }
            METHOD_SYSTEM_STORAGE_QUOTA_GET => {
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
                };
                match tokio::task::spawn_blocking(move || read_storage_quota_policy(&store)).await {
                    Ok(Ok(policy)) => ApiResponse::success(req.id, policy),
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Storage quota read failed: {e}")),
                }
            }
            METHOD_SYSTEM_STORAGE_QUOTA_SET => {
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
                };
                let mut updates = std::collections::HashMap::new();
                if let Some(cas_mb) = req.params.get("cas_quota_mb").and_then(|v| v.as_u64()) {
                    if !(64..=1_048_576).contains(&cas_mb) {
                        return ApiResponse::error(
                            req.id,
                            "cas_quota_mb must be between 64 and 1048576 MB",
                        );
                    }
                    updates.insert("storage.cas_quota_mb".to_string(), cas_mb.to_string());
                }
                if let Some(ttl_h) = req
                    .params
                    .get("worktree_ttl_hours")
                    .and_then(|v| v.as_u64())
                {
                    if !(1..=8760).contains(&ttl_h) {
                        return ApiResponse::error(
                            req.id,
                            "worktree_ttl_hours must be between 1 and 8760 hours",
                        );
                    }
                    updates.insert(
                        "storage.worktree_ttl_hours".to_string(),
                        ttl_h.to_string(),
                    );
                }
                if let Some(idle_m) = req
                    .params
                    .get("idle_hibernate_minutes")
                    .and_then(|v| v.as_u64())
                {
                    if !(1..=10_080).contains(&idle_m) {
                        return ApiResponse::error(
                            req.id,
                            "idle_hibernate_minutes must be between 1 and 10080 minutes",
                        );
                    }
                    updates.insert(
                        "runtime.idle_hibernate_minutes".to_string(),
                        idle_m.to_string(),
                    );
                }
                match tokio::task::spawn_blocking(move || {
                    if !updates.is_empty() {
                        store.set_settings(&updates)?;
                    }
                    read_storage_quota_policy(&store)
                })
                .await
                {
                    Ok(Ok(policy)) => ApiResponse::success(req.id, policy),
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Storage quota save failed: {e}")),
                }
            }
            METHOD_SYSTEM_STORAGE_STATS => {
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
                };
                match tokio::task::spawn_blocking(move || store.maintenance().storage_stats()).await {
                    Ok(Ok(stats)) => ApiResponse::success(req.id, serde_json::to_value(stats).unwrap_or_default()),
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Storage stats task failed: {e}")),
                }
            }
            METHOD_SYSTEM_STORAGE_PRUNE => {
                let Some(store) = self.kernel.sqlite_store.clone() else {
                    return ApiResponse::error(req.id, "SqliteTaskStore not configured on daemon");
                };
                let opts: custos_storage::StoragePruneOptions =
                    serde_json::from_value(req.params).unwrap_or(custos_storage::StoragePruneOptions {
                        prune_expired_commands: true,
                        prune_outbox_messages: true,
                        prune_terminal_tasks_older_than_days: None,
                        prune_sessions_older_than_days: None,
                        prune_telemetry_older_than_days: Some(14),
                        vacuum: true,
                    });
                match tokio::task::spawn_blocking(move || store.maintenance().prune_storage(&opts)).await {
                    Ok(Ok(report)) => ApiResponse::success(req.id, serde_json::to_value(report).unwrap_or_default()),
                    Ok(Err(e)) => ApiResponse::error(req.id, e.to_string()),
                    Err(e) => ApiResponse::error(req.id, format!("Storage prune task failed: {e}")),
                }
            }
            "v1.system.caffeinate" => {
                let mode = req
                    .params
                    .get("mode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("off");
                let (current_mode, is_active) =
                    custos_integrations::host::CAFFEINATE_MANAGER.set_mode(mode);
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "mode": current_mode,
                        "active": is_active
                    }),
                )
            }
            METHOD_SETTINGS_GET => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "SqliteTaskStore not configured on daemon",
                        )
                    }
                };
                match store.get_settings() {
                    Ok(settings) => ApiResponse::success(
                        req.id,
                        serde_json::to_value(&settings).unwrap_or_default(),
                    ),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_SETTINGS_SET => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            "SqliteTaskStore not configured on daemon",
                        )
                    }
                };
                if let Some(map) = req.params.as_object() {
                    let mut updates = std::collections::HashMap::with_capacity(map.len());
                    for (k, v) in map {
                        if k == "command_id" {
                            continue;
                        }
                        let val_str = match v {
                            serde_json::Value::String(s) => s.clone(),
                            other => other.to_string(),
                        };
                        updates.insert(k.clone(), val_str);
                    }
                    if let Err(e) = store.set_settings(&updates) {
                        return ApiResponse::error(req.id, e.to_string());
                    }
                    match store.get_settings() {
                        Ok(settings) => ApiResponse::success(
                            req.id,
                            serde_json::to_value(&settings).unwrap_or_default(),
                        ),
                        Err(e) => ApiResponse::error(req.id, e.to_string()),
                    }
                } else {
                    ApiResponse::error(
                        req.id,
                        "Invalid params: expected JSON object of key-value settings",
                    )
                }
            }
            METHOD_CAPABILITIES_LIST => {
                let caps = self.list_capabilities();
                match serde_json::to_value(&caps) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_CAPABILITIES_GET => {
                let target_id = req
                    .params
                    .get("capability_id")
                    .or_else(|| req.params.get("id"))
                    .or_else(|| req.params.get("resource_id"))
                    .and_then(|v| v.as_str());

                match target_id {
                    Some(id) => {
                        let caps = self.list_capabilities();
                        if let Some(c) = caps
                            .into_iter()
                            .find(|cap| cap.id == id || cap.resource_id.as_deref() == Some(id))
                        {
                            match serde_json::to_value(&c) {
                                Ok(val) => ApiResponse::success(req.id, val),
                                Err(e) => ApiResponse::error(req.id, e.to_string()),
                            }
                        } else {
                            ApiResponse::error(req.id, format!("Capability '{id}' not found"))
                        }
                    }
                    None => ApiResponse::error(req.id, "Missing capability_id parameter"),
                }
            }
            METHOD_RESOURCES_CAPABILITIES => {
                let resource_id = match req.params.get("resource_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing resource_id parameter"),
                };
                let descriptor = match self
                    .list_capabilities()
                    .into_iter()
                    .find(|capability| capability.resource_id.as_deref() == Some(resource_id))
                {
                    Some(capability) => capability,
                    None => {
                        return ApiResponse::error(
                            req.id,
                            format!("Unknown resource_id: {resource_id}"),
                        )
                    }
                };
                let actions: Vec<ResourceActionCapability> = descriptor
                    .supported_operations
                    .iter()
                    .enumerate()
                    .map(|(index, operation)| ResourceActionCapability {
                        id: operation.clone(),
                        label: operation.replace(['.', '_'], " "),
                        status: "available".into(),
                        reason: None,
                        primary: index == 0,
                        shortcut: None,
                    })
                    .collect();
                match serde_json::to_value(&actions) {
                    Ok(value) => ApiResponse::success(req.id, value),
                    Err(error) => ApiResponse::error(req.id, error.to_string()),
                }
            }
            "v1.stats.summary" => {
                let tasks_count = match self
                    .kernel
                    .task_service
                    .list_tasks()
                    .await
                {
                    Ok(tasks) => tasks.len(),
                    Err(error) => return ApiResponse::error(req.id, error.to_string()),
                };
                let pending_hooks = self.kernel.hook_channel.list_pending().len();
                let automations_count = match self.workbenches.fleet_automation.as_ref() {
                    Some(fleet) => match fleet.list_headless_jobs() {
                        Ok(jobs) => Some(jobs.len()),
                        Err(error) => return ApiResponse::error(req.id, error.to_string()),
                    },
                    None => None,
                };
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "tasks_count": tasks_count,
                        "pending_hooks": pending_hooks,
                        "automations_count": automations_count
                    }),
                )
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}

pub(crate) fn read_storage_quota_policy(
    store: &custos_storage::SqliteTaskStore,
) -> Result<serde_json::Value, DomainError> {
    let settings = store.get_settings()?;
    let cas_quota_mb = settings
        .get("storage.cas_quota_mb")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(2048);
    let worktree_ttl_hours = settings
        .get("storage.worktree_ttl_hours")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(24);
    let idle_hibernate_minutes = settings
        .get("runtime.idle_hibernate_minutes")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(10);
    Ok(serde_json::json!({
        "cas_quota_mb": cas_quota_mb,
        "worktree_ttl_hours": worktree_ttl_hours,
        "idle_hibernate_minutes": idle_hibernate_minutes,
    }))
}
