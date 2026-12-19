use super::*;
use custos_contracts::Task;
use custos_sdk::local_api::{
    ApiResponse, FnTransport, METHOD_TASKS_ADVANCE, METHOD_TASKS_CANCEL, METHOD_TASKS_CREATE,
    METHOD_TASKS_GET, METHOD_TASKS_LIST,
};

fn sample_task(status: TaskStatus) -> Task {
    let mut task = Task::new("task_1".into(), "Headless CLI Task".into());
    task.status = status;
    task
}

fn mock_client() -> LocalApiClient {
    LocalApiClient::new(Box::new(FnTransport::new(|req: ApiRequest| async move {
        match req.method.as_str() {
            "v1.ping" => ApiResponse::success(req.id, json!({ "pong": true })),
            METHOD_CAPABILITIES_LIST => {
                ApiResponse::success(req.id, json!([{ "id": "workspace.git" }]))
            }
            METHOD_TASKS_LIST => {
                ApiResponse::success(req.id, json!([sample_task(TaskStatus::Draft)]))
            }
            METHOD_TASKS_GET | METHOD_TASKS_CREATE => {
                ApiResponse::success(req.id, json!(sample_task(TaskStatus::Draft)))
            }
            METHOD_TASKS_ADVANCE => {
                ApiResponse::success(req.id, json!(sample_task(TaskStatus::Running)))
            }
            METHOD_TASKS_CANCEL => {
                ApiResponse::success(req.id, json!(sample_task(TaskStatus::Cancelled)))
            }
            other => ApiResponse::error(req.id, format!("unexpected method: {other}")),
        }
    })))
}

#[test]
fn cli_parses_health_and_task_subcommands() {
    let parsed = CliArgs::try_parse_from(["custos", "--profile", "dev", "health"]).unwrap();
    assert_eq!(parsed.profile.as_deref(), Some("dev"));
    assert!(matches!(parsed.command, CliCommand::Ping));

    let parsed =
        CliArgs::try_parse_from(["custos", "tasks", "advance", "task_1", "running"]).unwrap();
    assert!(matches!(
        parsed.command,
        CliCommand::Tasks {
            action: TaskCommand::Advance { .. }
        }
    ));
}

#[tokio::test]
async fn headless_cli_dispatches_all_commands_without_tauri() {
    let client = mock_client();

    let ping = execute_with_client(&client, CliCommand::Ping)
        .await
        .unwrap();
    assert_eq!(ping["status"], "ok");

    let caps = execute_with_client(&client, CliCommand::Capabilities)
        .await
        .unwrap();
    assert_eq!(caps[0]["id"], "workspace.git");

    let listed = execute_with_client(
        &client,
        CliCommand::Tasks {
            action: TaskCommand::List,
        },
    )
    .await
    .unwrap();
    assert_eq!(listed.as_array().unwrap().len(), 1);

    let advanced = execute_with_client(
        &client,
        CliCommand::Tasks {
            action: TaskCommand::Advance {
                task_id: "task_1".into(),
                status: CliTaskStatus::Running,
            },
        },
    )
    .await
    .unwrap();
    assert_eq!(advanced["status"], "running");

    let raw = execute_with_client(
        &client,
        CliCommand::Request {
            method: "v1.ping".into(),
            params: "{}".into(),
            id: "req-1".into(),
        },
    )
    .await
    .unwrap();
    assert_eq!(raw["pong"], true);
}

#[tokio::test]
async fn cli_parses_and_dispatches_agent_drivable_subcommands() {
    let wt =
        CliArgs::try_parse_from(["custos", "worktrees", "spawn", "ws-1", "--count", "3"]).unwrap();
    assert!(matches!(
        wt.command,
        CliCommand::Worktrees {
            action: WorktreeCommand::Spawn { count: 3, .. }
        }
    ));

    let br = CliArgs::try_parse_from(["custos", "browser", "snapshot", "tab-1"]).unwrap();
    assert!(matches!(
        br.command,
        CliCommand::Browser {
            action: BrowserCommand::Snapshot { .. }
        }
    ));

    let mem = CliArgs::try_parse_from(["custos", "memory", "proposals"]).unwrap();
    assert!(matches!(
        mem.command,
        CliCommand::Memory {
            action: MemoryCommand::Proposals { .. }
        }
    ));

    let mcp = CliArgs::try_parse_from(["custos", "mcp", "servers"]).unwrap();
    assert!(matches!(
        mcp.command,
        CliCommand::Mcp {
            action: McpCommand::Servers
        }
    ));

    let outbox = CliArgs::try_parse_from(["custos", "outbox", "approve", "act-1"]).unwrap();
    assert!(matches!(
        outbox.command,
        CliCommand::Outbox {
            action: OutboxCommand::Approve { .. }
        }
    ));

    let auto = CliArgs::try_parse_from(["custos", "automation", "run", "job-1"]).unwrap();
    assert!(matches!(
        auto.command,
        CliCommand::Automation {
            action: AutomationCommand::Run { .. }
        }
    ));

    let client = LocalApiClient::new(Box::new(FnTransport::new(|req: ApiRequest| async move {
        ApiResponse::success(
            req.id,
            json!({ "method": req.method, "params": req.params }),
        )
    })));

    let res = execute_with_client(&client, br.command).await.unwrap();
    assert_eq!(res["method"], "v1.browser.tabs.snapshot");
    assert_eq!(res["params"]["tab_id"], "tab-1");

    let res = execute_with_client(&client, auto.command).await.unwrap();
    assert_eq!(res["method"], "v1.automation.jobs.run");
    assert_eq!(res["params"]["job_id"], "job-1");

    let mdl = CliArgs::try_parse_from(["custos", "models", "scan"]).unwrap();
    let mres = execute_with_client(&client, mdl.command).await.unwrap();
    assert_eq!(mres["method"], "v1.local_models.scan");

    let st = CliArgs::try_parse_from(["custos", "start", "claude", "--exec"]).unwrap();
    assert!(matches!(st.command, CliCommand::Start { exec: true, .. }));
}
