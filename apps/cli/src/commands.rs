//! Agent-drivable domain subcommands for the Custos CLI.
//!
//! Typed wrappers around `LocalApiClient` JSON-RPC endpoints so external CLI
//! agents can drive worktrees, browser, memory, MCP, outbox, and automation.

use clap::Subcommand;
use custos_sdk::local_api::{
    ApiRequest, LocalApiClient, METHOD_ASSISTANT_OUTBOX_APPROVE, METHOD_ASSISTANT_OUTBOX_DISPATCH,
    METHOD_ASSISTANT_OUTBOX_LIST, METHOD_AUTOMATION_JOBS_CREATE, METHOD_AUTOMATION_JOBS_LIST,
    METHOD_AUTOMATION_JOBS_RUN, METHOD_BROWSER_SESSIONS_LIST, METHOD_BROWSER_TABS_CLICK,
    METHOD_BROWSER_TABS_FILL, METHOD_BROWSER_TABS_LIST, METHOD_BROWSER_TABS_NAVIGATE,
    METHOD_BROWSER_TABS_SCREENSHOT, METHOD_BROWSER_TABS_SNAPSHOT, METHOD_MCP_SERVERS_LIST,
    METHOD_MCP_SERVERS_TOGGLE, METHOD_MCP_TOOLS_LIST, METHOD_MEMORY_PROPOSALS_LIST,
    METHOD_MEMORY_PROPOSALS_RESOLVE, METHOD_WORKSPACES_AGENT_STEER,
    METHOD_WORKSPACES_CANDIDATES_COMPARE, METHOD_WORKSPACES_CANDIDATES_SPAWN,
    METHOD_WORKSPACES_INTEGRATE,
};
use serde_json::{json, Value};

#[derive(Debug, Subcommand)]
pub enum WorktreeCommand {
    /// Spawn candidate worktrees for parallel agent execution
    Spawn {
        workspace_id: String,
        #[arg(long, default_value_t = 2)]
        count: usize,
        #[arg(long)]
        task: Option<String>,
    },
    /// Compare candidate worktrees in a workspace
    Compare { workspace_id: String },
    /// Integrate a winning candidate worktree
    Integrate {
        workspace_id: String,
        candidate_id: String,
    },
    /// Steer the workspace agent with inline guidance
    Steer {
        workspace_id: String,
        instruction: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum BrowserCommand {
    /// List active browser sessions
    Sessions,
    /// List browser tabs
    Tabs {
        #[arg(long)]
        session_id: Option<String>,
    },
    /// Navigate a browser tab to a URL
    Navigate { tab_id: String, url: String },
    /// Capture DOM/accessibility snapshot for a browser tab
    Snapshot { tab_id: String },
    /// Capture screenshot for a browser tab
    Screenshot { tab_id: String },
    /// Click an element selector in a browser tab
    Click { tab_id: String, selector: String },
    /// Fill an input selector in a browser tab
    Fill {
        tab_id: String,
        selector: String,
        value: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum MemoryCommand {
    /// List pending or resolved memory proposals
    Proposals {
        #[arg(long)]
        status: Option<String>,
    },
    /// Resolve a memory proposal (approve | reject)
    Resolve {
        proposal_id: String,
        decision: String,
    },
}

#[derive(Debug, Subcommand)]
pub enum McpCommand {
    /// List configured MCP servers
    Servers,
    /// List discovered MCP tools
    Tools {
        #[arg(long)]
        server_id: Option<String>,
    },
    /// Enable or disable an MCP server
    Toggle {
        server_id: String,
        #[arg(long, default_value_t = true)]
        enabled: bool,
    },
}

#[derive(Debug, Subcommand)]
pub enum OutboxCommand {
    /// List assistant outbox actions
    List,
    /// Approve a pending outbox action
    Approve { id: String },
    /// Dispatch an approved outbox action
    Dispatch { id: String },
}

#[derive(Debug, Subcommand)]
pub enum AutomationCommand {
    /// List registered headless automation jobs
    List,
    /// Create a headless automation job
    Create {
        name: String,
        command: String,
        #[arg(long)]
        cron: Option<String>,
    },
    /// Trigger an automation job through the task kernel
    Run { job_id: String },
}

pub(crate) async fn send_rpc(
    client: &LocalApiClient,
    request_id: &str,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let resp = client
        .send_request(ApiRequest::new(request_id, method, params))
        .await?;
    if let Some(err) = resp.error {
        return Err(err);
    }
    Ok(resp.result.unwrap_or(Value::Null))
}

pub async fn execute_worktree_command(
    client: &LocalApiClient,
    action: WorktreeCommand,
) -> Result<Value, String> {
    if let WorktreeCommand::Integrate { candidate_id, .. } = action {
        let preview = send_rpc(
            client,
            "cli-worktrees-preview",
            METHOD_WORKSPACES_INTEGRATE,
            json!({ "winner_workspace_id": candidate_id, "preview": true }),
        )
        .await?;
        let target_head = preview
            .get("current_target_head")
            .or_else(|| preview.get("target_head"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                "Worktree integration preview missing current_target_head".to_string()
            })?;
        let winner_head = preview
            .get("winner_head")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty());
        let mut apply_params = json!({
            "winner_workspace_id": candidate_id,
            "expected_target_head": target_head,
        });
        if let (Some(wh), Some(obj)) = (winner_head, apply_params.as_object_mut()) {
            obj.insert("expected_winner_head".into(), json!(wh));
        }
        return send_rpc(
            client,
            "cli-worktrees",
            METHOD_WORKSPACES_INTEGRATE,
            apply_params,
        )
        .await;
    }

    let (method, params) = match action {
        WorktreeCommand::Spawn {
            workspace_id,
            count,
            task,
        } => {
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let mut body = json!({
                "command_id": format!("cli-spawn-{nanos}"),
                "base_workspace_id": workspace_id,
                "count": count,
            });
            if let (Some(tid), Some(obj)) = (
                task.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                body.as_object_mut(),
            ) {
                obj.insert("task_id".into(), json!(tid));
            }
            (METHOD_WORKSPACES_CANDIDATES_SPAWN, body)
        }
        WorktreeCommand::Compare { workspace_id } => {
            let trimmed = workspace_id.trim();
            let body = if trimmed.starts_with("task") {
                json!({ "task_id": trimmed })
            } else {
                let ids: Vec<&str> = trimmed
                    .split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect();
                json!({ "workspace_ids": ids })
            };
            (METHOD_WORKSPACES_CANDIDATES_COMPARE, body)
        }
        WorktreeCommand::Integrate { .. } => unreachable!(),
        WorktreeCommand::Steer {
            workspace_id,
            instruction,
        } => (
            METHOD_WORKSPACES_AGENT_STEER,
            json!({ "run_id": workspace_id, "guidance": instruction }),
        ),
    };
    send_rpc(client, "cli-worktrees", method, params).await
}

pub async fn execute_browser_command(
    client: &LocalApiClient,
    action: BrowserCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        BrowserCommand::Sessions => (METHOD_BROWSER_SESSIONS_LIST, json!({})),
        BrowserCommand::Tabs { session_id } => (
            METHOD_BROWSER_TABS_LIST,
            session_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|sid| json!({ "session_id": sid }))
                .unwrap_or_else(|| json!({})),
        ),
        BrowserCommand::Navigate { tab_id, url } => (
            METHOD_BROWSER_TABS_NAVIGATE,
            json!({ "tab_id": tab_id, "url": url }),
        ),
        BrowserCommand::Snapshot { tab_id } => {
            (METHOD_BROWSER_TABS_SNAPSHOT, json!({ "tab_id": tab_id }))
        }
        BrowserCommand::Screenshot { tab_id } => {
            (METHOD_BROWSER_TABS_SCREENSHOT, json!({ "tab_id": tab_id }))
        }
        BrowserCommand::Click { tab_id, selector } => (
            METHOD_BROWSER_TABS_CLICK,
            json!({ "tab_id": tab_id, "ref": selector }),
        ),
        BrowserCommand::Fill {
            tab_id,
            selector,
            value,
        } => (
            METHOD_BROWSER_TABS_FILL,
            json!({ "tab_id": tab_id, "ref": selector, "text": value }),
        ),
    };
    send_rpc(client, "cli-browser", method, params).await
}

pub async fn execute_memory_command(
    client: &LocalApiClient,
    action: MemoryCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        MemoryCommand::Proposals { status } => {
            (METHOD_MEMORY_PROPOSALS_LIST, json!({ "status": status }))
        }
        MemoryCommand::Resolve {
            proposal_id,
            decision,
        } => {
            let accept = matches!(
                decision.trim().to_ascii_lowercase().as_str(),
                "accept" | "approve" | "approved" | "yes" | "true" | "1"
            );
            (
                METHOD_MEMORY_PROPOSALS_RESOLVE,
                json!({ "proposal_id": proposal_id, "accept": accept }),
            )
        }
    };
    send_rpc(client, "cli-memory", method, params).await
}

pub async fn execute_mcp_command(
    client: &LocalApiClient,
    action: McpCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        McpCommand::Servers => (METHOD_MCP_SERVERS_LIST, json!({})),
        McpCommand::Tools { server_id } => {
            (METHOD_MCP_TOOLS_LIST, json!({ "server_id": server_id }))
        }
        McpCommand::Toggle { server_id, enabled } => (
            METHOD_MCP_SERVERS_TOGGLE,
            json!({ "prefix": server_id, "enabled": enabled }),
        ),
    };
    send_rpc(client, "cli-mcp", method, params).await
}

pub async fn execute_outbox_command(
    client: &LocalApiClient,
    action: OutboxCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        OutboxCommand::List => (METHOD_ASSISTANT_OUTBOX_LIST, json!({})),
        OutboxCommand::Approve { id } => (METHOD_ASSISTANT_OUTBOX_APPROVE, json!({ "id": id })),
        OutboxCommand::Dispatch { id } => (METHOD_ASSISTANT_OUTBOX_DISPATCH, json!({ "id": id })),
    };
    send_rpc(client, "cli-outbox", method, params).await
}

#[derive(Debug, Subcommand)]
pub enum ModelsCommand {
    /// List discovered local GGUF models
    List,
    /// Scan configured and zero-copy local caches (HF, Ollama, LM Studio, oMLX, Custos)
    Scan,
    /// Inspect host GPU/CPU memory hardware profile
    Hardware,
    /// List resident loaded model instances
    Instances,
    /// Load a local GGUF model into VRAM/sidecar
    Load { model_path: String },
    /// Unload a local model from VRAM/sidecar
    Unload { model_path: String },
    /// Check managed llama-server sidecar binary status
    Engine,
}

pub async fn execute_models_command(
    client: &LocalApiClient,
    action: ModelsCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        ModelsCommand::List => ("v1.local_models.list", json!({})),
        ModelsCommand::Scan => ("v1.local_models.scan", json!({})),
        ModelsCommand::Hardware => ("v1.local_models.hardware", json!({})),
        ModelsCommand::Instances => ("v1.local_models.instances", json!({})),
        ModelsCommand::Load { model_path } => (
            "v1.local_models.ensure",
            json!({ "model_path": model_path }),
        ),
        ModelsCommand::Unload { model_path } => (
            "v1.local_models.unload",
            json!({ "model_path": model_path }),
        ),
        ModelsCommand::Engine => ("v1.local_models.engine.status", json!({})),
    };
    send_rpc(client, "cli-models", method, params).await
}

pub async fn execute_automation_command(
    client: &LocalApiClient,
    action: AutomationCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        AutomationCommand::List => (METHOD_AUTOMATION_JOBS_LIST, json!({})),
        AutomationCommand::Create {
            name,
            command,
            cron,
        } => {
            let trigger = match cron.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(expr) => json!({ "type": "cron", "schedule": expr }),
                None => json!({ "type": "manual" }),
            };
            (
                METHOD_AUTOMATION_JOBS_CREATE,
                json!({
                    "name": name,
                    "spec": { "target_type": "local_process", "command_or_script": command },
                    "trigger": trigger,
                }),
            )
        }
        AutomationCommand::Run { job_id } => {
            (METHOD_AUTOMATION_JOBS_RUN, json!({ "job_id": job_id }))
        }
    };
    send_rpc(client, "cli-automation", method, params).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_sdk::local_api::{ApiResponse, FnTransport};

    #[tokio::test]
    async fn cli_command_rpc_payloads_match_daemon_contracts() {
        let client =
            LocalApiClient::new(Box::new(FnTransport::new(|req: ApiRequest| async move {
                if req.method == METHOD_WORKSPACES_INTEGRATE
                    && req.params.get("preview").and_then(|v| v.as_bool()) == Some(true)
                {
                    return ApiResponse::success(
                        req.id,
                        json!({
                            "current_target_head": "head_t1",
                            "winner_head": "head_w1",
                        }),
                    );
                }
                ApiResponse::success(
                    req.id,
                    json!({ "method": req.method, "params": req.params }),
                )
            })));

        let wt_spawn = execute_worktree_command(
            &client,
            WorktreeCommand::Spawn {
                workspace_id: "ws-base".into(),
                count: 2,
                task: Some("task-1".into()),
            },
        )
        .await
        .unwrap();
        assert_eq!(wt_spawn["params"]["base_workspace_id"], "ws-base");
        assert_eq!(wt_spawn["params"]["task_id"], "task-1");
        assert!(wt_spawn["params"]["command_id"].as_str().is_some());

        let wt_cmp = execute_worktree_command(
            &client,
            WorktreeCommand::Compare {
                workspace_id: "ws-1,ws-2".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(wt_cmp["params"]["workspace_ids"], json!(["ws-1", "ws-2"]));

        let wt_int = execute_worktree_command(
            &client,
            WorktreeCommand::Integrate {
                workspace_id: "ws-base".into(),
                candidate_id: "ws-win".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(wt_int["params"]["winner_workspace_id"], "ws-win");
        assert_eq!(wt_int["params"]["expected_target_head"], "head_t1");
        assert_eq!(wt_int["params"]["expected_winner_head"], "head_w1");

        let wt_steer = execute_worktree_command(
            &client,
            WorktreeCommand::Steer {
                workspace_id: "run-9".into(),
                instruction: "check tests".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(wt_steer["params"]["run_id"], "run-9");
        assert_eq!(wt_steer["params"]["guidance"], "check tests");

        let br_click = execute_browser_command(
            &client,
            BrowserCommand::Click {
                tab_id: "tab-1".into(),
                selector: "e4".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(br_click["params"]["ref"], "e4");

        let br_fill = execute_browser_command(
            &client,
            BrowserCommand::Fill {
                tab_id: "tab-1".into(),
                selector: "e5".into(),
                value: "hello".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(br_fill["params"]["ref"], "e5");
        assert_eq!(br_fill["params"]["text"], "hello");

        let mem = execute_memory_command(
            &client,
            MemoryCommand::Resolve {
                proposal_id: "prop-1".into(),
                decision: "approve".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(mem["params"]["accept"], true);

        let mcp = execute_mcp_command(
            &client,
            McpCommand::Toggle {
                server_id: "fs".into(),
                enabled: false,
            },
        )
        .await
        .unwrap();
        assert_eq!(mcp["params"]["prefix"], "fs");
        assert_eq!(mcp["params"]["enabled"], false);

        let auto = execute_automation_command(
            &client,
            AutomationCommand::Create {
                name: "nightly".into(),
                command: "echo hi".into(),
                cron: Some("0 2 * * *".into()),
            },
        )
        .await
        .unwrap();
        assert_eq!(auto["params"]["spec"]["target_type"], "local_process");
        assert_eq!(auto["params"]["spec"]["command_or_script"], "echo hi");
        assert_eq!(auto["params"]["trigger"]["type"], "cron");
    }
}
