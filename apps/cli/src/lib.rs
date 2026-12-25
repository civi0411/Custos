//! Custos Headless Terminal CLI Client (`custos`)
//!
//! Pure-Rust CLI entrypoint communicating with `custos-daemon` via `custos_sdk::LocalApiClient`.

use clap::{Parser, Subcommand, ValueEnum};
use custos_contracts::TaskStatus;
use custos_sdk::local_api::{ApiRequest, LocalApiClient, METHOD_CAPABILITIES_LIST};
use custos_sdk::profile::{ensure_daemon_client_async, ProfileResolver};
use serde_json::{json, Value};

pub mod commands;
pub mod continuity;
pub mod mcp_serve;
pub mod sovereign;
pub mod start;
use commands::{
    execute_automation_command, execute_browser_command, execute_mcp_command,
    execute_memory_command, execute_models_command, execute_outbox_command,
    execute_worktree_command, send_rpc, AutomationCommand, BrowserCommand, McpCommand,
    MemoryCommand, ModelsCommand, OutboxCommand, WorktreeCommand,
};

#[derive(Debug, Parser)]
#[command(name = "custos", about = "Custos headless CLI client")]
pub struct CliArgs {
    /// Target daemon profile ID (defaults to CUSTOS_PROFILE / 'default')
    #[arg(long, global = true)]
    pub profile: Option<String>,

    #[command(subcommand)]
    pub command: CliCommand,
}

#[derive(Debug, Subcommand)]
pub enum CliCommand {
    /// Check daemon health via v1.ping
    #[command(alias = "health")]
    Ping,
    /// List daemon capability descriptors
    Capabilities,
    /// Task management commands
    Tasks {
        #[command(subcommand)]
        action: TaskCommand,
    },
    /// Run execution supervision and diagnostics
    Supervision {
        #[command(subcommand)]
        action: SupervisionCommand,
    },
    /// Worktree candidate management and agent steering
    Worktrees {
        #[command(subcommand)]
        action: WorktreeCommand,
    },
    /// Headless browser session, tab, snapshot, and interaction commands
    Browser {
        #[command(subcommand)]
        action: BrowserCommand,
    },
    /// Memory proposal inspection and resolution
    Memory {
        #[command(subcommand)]
        action: MemoryCommand,
    },
    /// MCP server and tool management
    Mcp {
        #[command(subcommand)]
        action: McpCommand,
    },
    /// Run a pure-Rust stdio MCP server proxy backed by the running Custos daemon
    McpServe,
    /// Assistant outbox approval and dispatch
    Outbox {
        #[command(subcommand)]
        action: OutboxCommand,
    },
    /// Headless automation job management
    Automation {
        #[command(subcommand)]
        action: AutomationCommand,
    },
    /// Manage local GGUF models, hardware fit, and managed llama-server engine
    Models {
        #[command(subcommand)]
        action: ModelsCommand,
    },
    /// Generate a non-destructive overlay & MCP subagent bridge plan for 9 external coding agents
    Start {
        /// Agent ID: claude, codex, opencode, openclaw, hermes, pi, dsh, vibe, vscode
        agent: String,
        #[arg(long)]
        model: Option<String>,
        #[arg(long, default_value_t = false)]
        as_subagent: bool,
        #[arg(long, default_value_t = false)]
        auto_route: bool,
        #[arg(long, default_value_t = 32768)]
        context_window: u32,
        /// Spawn the external coding agent immediately with the Custos gateway environment
        #[arg(long, default_value_t = false)]
        exec: bool,
    },
    /// Send a raw JSON-RPC request to the daemon
    Request {
        /// Method name (e.g. v1.tasks.list)
        method: String,
        /// JSON object string passed as request params
        #[arg(long, default_value = "{}")]
        params: String,
        /// Optional request ID
        #[arg(long, default_value = "cli-request")]
        id: String,
    },
    /// Launch a governed coding agent in the current workspace
    Code {
        #[arg(long, default_value = "claude")]
        with: String,
        #[arg(long)]
        model: Option<String>,
    },
    /// Seal and launch an experiment or compute recipe
    Run {
        recipe: String,
        #[arg(long)]
        collection_id: Option<String>,
    },
    /// List or resolve pending Permit / Outbox / Escalation items
    Inbox {
        #[arg(long)]
        approve: Option<String>,
        #[arg(long)]
        reject: Option<String>,
    },
    /// Share or inspect Git-anchored review state (`refs/custos/*`)
    Share {
        #[arg(long, default_value_t = false)]
        git_only: bool,
    },
    /// Ship verified changes with cryptographic Custos-Evidence-Digest trailer
    Ship {
        #[arg(long)]
        workspace_id: String,
        #[arg(long)]
        message: String,
    },
    /// Verify Custos-Evidence-Digest trailer on a Git commit (default HEAD)
    VerifyCommit {
        #[arg(default_value = "HEAD")]
        rev: String,
    },
    /// Continuity encrypted capsule export, inspect & resume
    Continuity {
        #[command(subcommand)]
        action: continuity::ContinuityCommand,
    },
}

#[derive(Debug, Subcommand)]
pub enum TaskCommand {
    /// List all tasks
    List,
    /// Get a task by ID
    Get { task_id: String },
    /// Create a new task
    Create { title: String },
    /// Advance task status
    Advance {
        task_id: String,
        #[arg(value_enum)]
        status: CliTaskStatus,
    },
    /// Cancel a task
    Cancel {
        task_id: String,
        #[arg(long)]
        reason: Option<String>,
    },
}

#[derive(Debug, Subcommand)]
pub enum SupervisionCommand {
    /// Summary counters and active profiles
    Overview,
    /// List supervised execution runs
    Runs {
        #[arg(long)]
        workbench: Option<String>,
        #[arg(long)]
        status: Option<String>,
        #[arg(long, default_value_t = 30)]
        limit: usize,
    },
    /// Inspect full step waterfall, logs, errors, and findings for one run
    Inspect { run_id: String },
    /// List deterministic anomaly findings
    Findings {
        #[arg(long)]
        run_id: Option<String>,
        #[arg(long)]
        workbench: Option<String>,
        #[arg(long)]
        severity: Option<String>,
    },
    /// List grouped error signatures sorted by frequency
    Errors {
        #[arg(long)]
        workbench: Option<String>,
        #[arg(long, default_value_t = 100)]
        limit: usize,
    },
    /// List registered workbench supervision profiles
    Profiles,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
pub enum CliTaskStatus {
    Draft,
    Queued,
    Running,
    Blocked,
    Succeeded,
    Failed,
    Cancelled,
}

impl From<CliTaskStatus> for TaskStatus {
    fn from(status: CliTaskStatus) -> Self {
        match status {
            CliTaskStatus::Draft => TaskStatus::Draft,
            CliTaskStatus::Queued => TaskStatus::Queued,
            CliTaskStatus::Running => TaskStatus::Running,
            CliTaskStatus::Blocked => TaskStatus::Blocked,
            CliTaskStatus::Succeeded => TaskStatus::Succeeded,
            CliTaskStatus::Failed => TaskStatus::Failed,
            CliTaskStatus::Cancelled => TaskStatus::Cancelled,
        }
    }
}

pub fn resolve_profile(profile: Option<&str>) -> ProfileResolver {
    match profile {
        Some(id) => ProfileResolver::for_profile(id),
        None => ProfileResolver::from_env(),
    }
}

pub async fn execute_with_client(
    client: &LocalApiClient,
    command: CliCommand,
) -> Result<Value, String> {
    match command {
        CliCommand::Ping => {
            client.ping().await?;
            Ok(json!({ "status": "ok" }))
        }
        CliCommand::Capabilities => {
            let req = ApiRequest::new("cli-capabilities", METHOD_CAPABILITIES_LIST, json!({}));
            let resp = client.send_request(req).await?;
            if let Some(err) = resp.error {
                return Err(err);
            }
            resp.result
                .ok_or_else(|| "Empty result from capabilities endpoint".to_string())
        }
        CliCommand::Tasks { action } => execute_task_command(client, action).await,
        CliCommand::Supervision { action } => execute_supervision_command(client, action).await,
        CliCommand::Worktrees { action } => execute_worktree_command(client, action).await,
        CliCommand::Browser { action } => execute_browser_command(client, action).await,
        CliCommand::Memory { action } => execute_memory_command(client, action).await,
        CliCommand::Mcp { action } => execute_mcp_command(client, action).await,
        CliCommand::McpServe => {
            mcp_serve::run_mcp_stdio(client).await?;
            Ok(json!({ "status": "closed" }))
        }
        CliCommand::Outbox { action } => execute_outbox_command(client, action).await,
        CliCommand::Automation { action } => execute_automation_command(client, action).await,
        CliCommand::Models { action } => execute_models_command(client, action).await,
        CliCommand::Start {
            agent,
            model,
            as_subagent,
            auto_route,
            context_window,
            exec,
        } => {
            start::run_start_command(
                client,
                agent,
                model,
                as_subagent,
                auto_route,
                context_window,
                exec,
            )
            .await
        }
        CliCommand::Request { method, params, id } => {
            let parsed_params: Value = serde_json::from_str(&params)
                .map_err(|e| format!("Invalid JSON for --params: {e}"))?;
            send_rpc(client, &id, &method, parsed_params).await
        }
        CliCommand::Code { with, model } => sovereign::run_code_command(client, with, model).await,
        CliCommand::Run {
            recipe,
            collection_id,
        } => sovereign::run_experiment_command(client, recipe, collection_id).await,
        CliCommand::Inbox { approve, reject } => {
            sovereign::run_inbox_command(client, approve, reject).await
        }
        CliCommand::Share { git_only } => sovereign::run_share_command(client, git_only).await,
        CliCommand::Ship {
            workspace_id,
            message,
        } => sovereign::run_ship_command(client, workspace_id, message).await,
        CliCommand::VerifyCommit { rev } => sovereign::run_verify_commit_command(&rev),
        CliCommand::Continuity { action } => {
            continuity::execute_continuity(Some(client), action).await
        }
    }
}

async fn execute_task_command(
    client: &LocalApiClient,
    action: TaskCommand,
) -> Result<Value, String> {
    let val = match action {
        TaskCommand::List => {
            let tasks = client.list_tasks("cli-tasks-list").await?;
            serde_json::to_value(tasks).map_err(|e| e.to_string())?
        }
        TaskCommand::Get { task_id } => {
            let task = client.get_task("cli-tasks-get", &task_id).await?;
            serde_json::to_value(task).map_err(|e| e.to_string())?
        }
        TaskCommand::Create { title } => {
            let task = client
                .create_task("cli-tasks-create", &title, None, None)
                .await?;
            serde_json::to_value(task).map_err(|e| e.to_string())?
        }
        TaskCommand::Advance { task_id, status } => {
            let task = client
                .advance_task("cli-tasks-advance", &task_id, status.into())
                .await?;
            serde_json::to_value(task).map_err(|e| e.to_string())?
        }
        TaskCommand::Cancel { task_id, reason } => {
            let task = client
                .cancel_task("cli-tasks-cancel", &task_id, reason)
                .await?;
            serde_json::to_value(task).map_err(|e| e.to_string())?
        }
    };
    Ok(val)
}

async fn execute_supervision_command(
    client: &LocalApiClient,
    action: SupervisionCommand,
) -> Result<Value, String> {
    let (method, params) = match action {
        SupervisionCommand::Overview => ("v1.workflow.overview", json!({})),
        SupervisionCommand::Runs {
            workbench,
            status,
            limit,
        } => (
            "v1.workflow.runs",
            json!({ "workbench_id": workbench, "status": status, "limit": limit }),
        ),
        SupervisionCommand::Inspect { run_id } => {
            ("v1.workflow.inspect", json!({ "run_id": run_id }))
        }
        SupervisionCommand::Findings {
            run_id,
            workbench,
            severity,
        } => (
            "v1.workflow.findings",
            json!({ "run_id": run_id, "workbench_id": workbench, "severity": severity }),
        ),
        SupervisionCommand::Errors { workbench, limit } => (
            "v1.workflow.errors",
            json!({ "workbench_id": workbench, "limit": limit }),
        ),
        SupervisionCommand::Profiles => ("v1.workflow.profiles", json!({})),
    };
    let resp = client
        .send_request(ApiRequest::new("cli-supervision", method, params))
        .await?;
    if let Some(err) = resp.error {
        return Err(err);
    }
    Ok(resp.result.unwrap_or(Value::Null))
}

pub async fn run_async(args: CliArgs) -> Result<Value, String> {
    let profile = resolve_profile(args.profile.as_deref());
    if let CliCommand::Continuity { action } = args.command {
        let client = ensure_daemon_client_async(&profile).await.ok();
        return continuity::execute_continuity(client.as_deref(), action).await;
    }
    let client = ensure_daemon_client_async(&profile).await?;
    execute_with_client(&client, args.command).await
}

pub fn run() {
    let args = CliArgs::parse();
    let rt = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("Failed to initialize CLI runtime: {e}");
            std::process::exit(1);
        }
    };

    match rt.block_on(run_async(args)) {
        Ok(value) => match serde_json::to_string_pretty(&value) {
            Ok(rendered) => println!("{rendered}"),
            Err(e) => {
                eprintln!("Failed to serialize response: {e}");
                std::process::exit(1);
            }
        },
        Err(err) => {
            eprintln!("Error: {err}");
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
#[cfg(test)]
#[path = "lib_tests.rs"]
mod tests;
