use super::handler::handle_http_client;
use super::security::{is_allowed_origin, is_authorized_ipc_client};
use super::server::start_http_server;
use super::sse::write_live;
use crate::api::LocalApiDispatcher;
use crate::custos_local_api::ApiRequest;
use custos_contracts::{SessionMode, StartRunCommand};
use custos_engine::{contracts::workflow::WorkflowPort, TaskService};
use custos_engine::{workflow::TaskRuntime, SessionManager};
use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

fn http_env_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

#[tokio::test]
async fn slow_subscriber_writer_times_out() {
    let (mut server, client) = tokio::io::duplex(64);
    let data = vec![b'x'; 1024];
    let error = tokio::time::timeout(Duration::from_secs(7), write_live(&mut server, &data))
        .await
        .unwrap()
        .unwrap_err();
    assert_eq!(error.kind(), std::io::ErrorKind::TimedOut);
    drop(client);
}

#[tokio::test]
async fn owner_command_replay_is_shared_between_http_and_tcp_transports() {
    let _env_guard = http_env_lock().lock().await;
    std::env::remove_var("CUSTOS_IPC_TOKEN");

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let api = Arc::new(LocalApiDispatcher::new(tasks, sessions, bridge).with_sqlite_store(store));
    let (http_port, http_server) = start_http_server("127.0.0.1:0", api.clone()).await.unwrap();

    let command_id = "cross_transport_replay_001";
    let params = serde_json::json!({
        "title": "Cross-transport replay",
        "command_id": command_id,
    });
    let http_response: serde_json::Value = reqwest::Client::new()
        .post(format!("http://127.0.0.1:{http_port}/api/request"))
        .json(&serde_json::json!({
            "id": "http-first",
            "method": "v1.tasks.create",
            "params": params,
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(http_response["error"].is_null(), "{http_response}");
    let first_task_id = http_response["result"]["id"].as_str().unwrap();

    // Exercise the daemon's newline-delimited TCP request/response contract with
    // the same owner dispatcher and durable command ledger used by HTTP.
    let tcp_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let tcp_addr = tcp_listener.local_addr().unwrap();
    let tcp_api = api.clone();
    let tcp_server = tokio::spawn(async move {
        let (socket, _) = tcp_listener.accept().await.unwrap();
        let (reader, mut writer) = socket.into_split();
        let mut reader = tokio::io::BufReader::new(reader);
        let mut line = String::new();
        tokio::io::AsyncBufReadExt::read_line(&mut reader, &mut line)
            .await
            .unwrap();
        let request: ApiRequest = serde_json::from_str(&line).unwrap();
        let response = tcp_api.handle_request(request).await;
        let mut encoded = serde_json::to_vec(&response).unwrap();
        encoded.push(b'\n');
        tokio::io::AsyncWriteExt::write_all(&mut writer, &encoded)
            .await
            .unwrap();
        tokio::io::AsyncWriteExt::flush(&mut writer).await.unwrap();
    });

    let mut tcp_client = tokio::net::TcpStream::connect(tcp_addr).await.unwrap();
    let request = ApiRequest::new("tcp-replay", "v1.tasks.create", params);
    let mut encoded = serde_json::to_vec(&request).unwrap();
    encoded.push(b'\n');
    tokio::io::AsyncWriteExt::write_all(&mut tcp_client, &encoded)
        .await
        .unwrap();
    tokio::io::AsyncWriteExt::flush(&mut tcp_client)
        .await
        .unwrap();
    let mut tcp_reader = tokio::io::BufReader::new(tcp_client);
    let mut response_line = String::new();
    tokio::io::AsyncBufReadExt::read_line(&mut tcp_reader, &mut response_line)
        .await
        .unwrap();
    let tcp_response: serde_json::Value = serde_json::from_str(&response_line).unwrap();
    assert!(tcp_response["error"].is_null(), "{tcp_response}");
    assert_eq!(tcp_response["id"], "tcp-replay");
    assert_eq!(tcp_response["result"]["id"], first_task_id);

    tcp_server.await.unwrap();
    http_server.abort();
}

#[tokio::test]
async fn sse_replays_after_start_and_checks_session_scope() {
    let _env_guard = http_env_lock().lock().await;
    std::env::remove_var("CUSTOS_IPC_TOKEN");
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let task = tasks.create_task("SSE fixture".into()).await.unwrap();
    let session = sessions.create_session(SessionMode::Assisted).await;
    let other = sessions.create_session(SessionMode::Assisted).await;
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let runtime = Arc::new(
        TaskRuntime::new()
            .with_run_store(store.clone())
            .with_model(Arc::new(
                custos_integrations::cloud::fake::FakeProvider::with_default_text("test", "answer"),
            )),
    );
    let run = runtime
        .start_run_background(
            StartRunCommand::new(&task.id, "chat")
                .with_prompt("prompt")
                .with_session_id(session.id.to_string())
                .with_preferred_mode("model"),
        )
        .await
        .unwrap();
    let api = Arc::new(LocalApiDispatcher::new(tasks, sessions, bridge).with_workflow(runtime));
    let (port, server) = start_http_server("127.0.0.1:0", api).await.unwrap();
    let url = format!(
        "http://127.0.0.1:{port}/api/events?session_id={}&run_id={}",
        session.id, run.run_id
    );
    let response = reqwest::get(&url).await.unwrap();
    assert_eq!(response.status(), 200);
    assert!(response.headers()["content-type"]
        .to_str()
        .unwrap()
        .starts_with("text/event-stream"));
    let events = response.text().await.unwrap();
    assert!(events.contains("event: run"));
    assert!(events.contains("queued"));
    assert!(events.contains("completed"));
    assert!(events.contains("answer"));
    let cursor = events
        .lines()
        .filter_map(|line| line.strip_prefix("id: "))
        .next_back()
        .unwrap();
    let response = reqwest::Client::new()
        .get(&url)
        .header("Last-Event-ID", cursor)
        .send()
        .await
        .unwrap();
    let replay = response.text().await.unwrap();
    assert!(replay.contains("event: snapshot"));
    assert!(!replay.contains("text_delta"));
    let wrong = format!(
        "http://127.0.0.1:{port}/api/events?session_id={}&run_id={}",
        other.id, run.run_id
    );
    assert_eq!(reqwest::get(wrong).await.unwrap().status(), 403);
    server.abort();
}

#[tokio::test]
async fn origin_policy_accepts_only_exact_loopback_and_lan_authorities() {
    let _env_guard = http_env_lock().lock().await;
    std::env::remove_var("CUSTOS_IPC_TOKEN");
    std::env::remove_var("CUSTOS_ALLOWED_ORIGINS");

    for allowed in [
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
        "http://localhost:1420",
        "http://localhost:1421",
        "http://127.0.0.1:3000",
        "http://[::1]:4173",
        "http://192.168.1.25:8081",
        "http://100.80.1.2:19006",
    ] {
        assert!(is_allowed_origin(allowed), "expected allowed: {allowed}");
    }

    for rejected in [
        "http://localhost",
        "http://localhost:5173",
        "http://127.0.0.1:8080",
        "https://127.0.0.1:443",
        "http://localhost.evil.test",
        "http://localhost@evil.test",
        "https://127.0.0.1.attacker.test",
        "http://127.0.0.1/path",
        "http://localhost:not-a-port",
        "https://example.com",
        "http://8.8.8.8:8080",
        "null",
    ] {
        assert!(
            !is_allowed_origin(rejected),
            "expected rejected: {rejected}"
        );
    }
}

#[tokio::test]
async fn ipc_token_enforcement_cannot_be_bypassed_by_origin() {
    let _env_guard = http_env_lock().lock().await;
    let lo = IpAddr::V4(Ipv4Addr::LOCALHOST);
    let lan_peer: IpAddr = "192.168.1.50".parse().unwrap();
    let app_origin = Some("http://localhost:1420");
    let evil_origin = Some("http://evil.com");
    let bearer = Some("Bearer secret-token-123");

    std::env::set_var("CUSTOS_IPC_TOKEN", "secret-token-123");
    assert!(!is_authorized_ipc_client(lo, app_origin, None, None, None));
    assert!(!is_authorized_ipc_client(
        lo,
        app_origin,
        Some("Bearer wrong"),
        None,
        None
    ));
    assert!(!is_authorized_ipc_client(
        lo,
        evil_origin,
        bearer,
        None,
        None
    ));
    assert!(is_authorized_ipc_client(lo, app_origin, bearer, None, None));
    assert!(is_authorized_ipc_client(
        lo,
        app_origin,
        None,
        Some("secret-token-123"),
        None
    ));
    assert!(is_authorized_ipc_client(
        lo,
        app_origin,
        None,
        None,
        Some("secret-token-123")
    ));
    assert!(is_authorized_ipc_client(lo, None, bearer, None, None));

    std::env::remove_var("CUSTOS_IPC_TOKEN");
    assert!(!is_authorized_ipc_client(lo, evil_origin, None, None, None));
    assert!(!is_authorized_ipc_client(
        lo,
        Some("http://localhost:5173"),
        None,
        None,
        None
    ));
    assert!(!is_authorized_ipc_client(lan_peer, None, None, None, None));
    assert!(!is_authorized_ipc_client(
        lo,
        Some("http://192.168.1.50:8081"),
        None,
        None,
        None
    ));
    assert!(is_authorized_ipc_client(lo, app_origin, None, None, None));
}

async fn spawn_simulated_peer_http_server(
    peer_ip: IpAddr,
    api: Arc<LocalApiDispatcher>,
) -> (u16, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let handle = tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            let api = api.clone();
            tokio::spawn(async move {
                let _ = handle_http_client(socket, peer_ip, api).await;
            });
        }
    });
    (port, handle)
}

#[tokio::test]
async fn non_loopback_tokenless_rejected_while_loopback_and_origin_gates_enforced() {
    let _env_guard = http_env_lock().lock().await;
    std::env::remove_var("CUSTOS_IPC_TOKEN");
    std::env::remove_var("CUSTOS_ALLOWED_ORIGINS");

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let api = Arc::new(LocalApiDispatcher::new(tasks, sessions, bridge).with_sqlite_store(store));

    let (loopback_port, loopback_srv) =
        start_http_server("127.0.0.1:0", api.clone()).await.unwrap();
    let (lan_port, lan_srv) =
        spawn_simulated_peer_http_server("192.168.1.44".parse().unwrap(), api).await;

    let client = reqwest::Client::new();

    // 1. Non-loopback tokenless HTTP request is rejected with 401
    let lan_resp = client
        .post(format!("http://127.0.0.1:{lan_port}/api/request"))
        .json(&serde_json::json!({
            "id": "lan-1",
            "method": "v1.tasks.list",
            "params": {}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(lan_resp.status(), 401);

    // 2. Loopback 127.0.0.1 without Origin succeeds (200)
    let ok_resp = client
        .post(format!("http://127.0.0.1:{loopback_port}/api/request"))
        .json(&serde_json::json!({
            "id": "local-1",
            "method": "v1.tasks.list",
            "params": {}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(ok_resp.status(), 200);
    let ok_json: serde_json::Value = ok_resp.json().await.unwrap();
    assert!(ok_json["error"].is_null(), "unexpected error: {ok_json}");

    // 3. Untrusted Origin http://localhost:5173 is rejected with 403
    let untrusted_resp = client
        .post(format!("http://127.0.0.1:{loopback_port}/api/request"))
        .header("Origin", "http://localhost:5173")
        .json(&serde_json::json!({
            "id": "local-evil-port",
            "method": "v1.tasks.list",
            "params": {}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(untrusted_resp.status(), 403);

    loopback_srv.abort();
    lan_srv.abort();
}

#[tokio::test]
async fn health_probe_succeeds_before_ipc_token_gate_while_enforcing_cors_and_rpc_auth() {
    let _env_guard = http_env_lock().lock().await;
    std::env::set_var("CUSTOS_IPC_TOKEN", "strict-health-test-token");
    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let api = Arc::new(LocalApiDispatcher::new(tasks, sessions, bridge));
    let (lan_port, lan_srv) =
        spawn_simulated_peer_http_server("192.168.1.88".parse().unwrap(), api).await;
    let client = reqwest::Client::new();

    for path in ["/api/health", "/health"] {
        let ok = client
            .get(format!("http://127.0.0.1:{lan_port}{path}"))
            .header("Origin", "http://192.168.1.88:8081")
            .send()
            .await
            .unwrap();
        assert_eq!(ok.status(), 200);
        assert_eq!(
            ok.headers()["access-control-allow-origin"],
            "http://192.168.1.88:8081"
        );
        let body: serde_json::Value = ok.json().await.unwrap();
        assert_eq!(body["status"], "ok");
    }

    let bad_origin = client
        .get(format!("http://127.0.0.1:{lan_port}/api/health"))
        .header("Origin", "https://evil.example")
        .send()
        .await
        .unwrap();
    assert_eq!(bad_origin.status(), 403);

    let rpc_unauth = client
        .post(format!("http://127.0.0.1:{lan_port}/api/rpc"))
        .json(&serde_json::json!({"id":"1","method":"v1.ping","params":{}}))
        .send()
        .await
        .unwrap();
    assert_eq!(rpc_unauth.status(), 401);

    std::env::remove_var("CUSTOS_IPC_TOKEN");
    lan_srv.abort();
}

#[tokio::test]
async fn mobile_pairing_exchange_enforces_caller_scope_and_revocation() {
    let _env_guard = http_env_lock().lock().await;
    std::env::remove_var("CUSTOS_IPC_TOKEN");

    let store = Arc::new(custos_storage::SqliteTaskStore::new_in_memory().unwrap());
    let tasks = Arc::new(TaskService::new(store.clone()));
    let sessions = Arc::new(SessionManager::with_store(store.clone()));
    let bridge = Arc::new(custos_engine::bridge::BridgeService::new(
        sessions.clone(),
        tasks.clone(),
    ));
    let api = Arc::new(LocalApiDispatcher::new(tasks, sessions, bridge).with_sqlite_store(store));

    let offer_resp = api
        .handle_request(ApiRequest::new(
            "offer-1",
            "v1.pairing.offer.create",
            serde_json::json!({ "lan_endpoint": "http://192.168.1.10:3000" }),
        ))
        .await;
    assert!(offer_resp.is_success(), "{:?}", offer_resp.error);
    let ticket = offer_resp.result.unwrap()["ticket"]
        .as_str()
        .unwrap()
        .to_string();

    let (lan_port, lan_srv) =
        spawn_simulated_peer_http_server("192.168.1.77".parse().unwrap(), api.clone()).await;
    let url = format!("http://127.0.0.1:{lan_port}/api/request");
    let client = reqwest::Client::new();

    // 1. OPTIONS preflight from LAN Origin succeeds with CORS headers without CUSTOS_ALLOW_LAN_ORIGINS
    let preflight = client
        .request(reqwest::Method::OPTIONS, &url)
        .header("Origin", "http://192.168.1.77:8081")
        .send()
        .await
        .unwrap();
    assert_eq!(preflight.status(), 204);
    assert_eq!(
        preflight.headers()["access-control-allow-origin"],
        "http://192.168.1.77:8081"
    );

    // 2. Unauthenticated v1.pairing.exchange from LAN Origin succeeds
    let exch_http = client
        .post(&url)
        .header("Origin", "http://192.168.1.77:8081")
        .json(&serde_json::json!({
            "id": "pair-exch-1",
            "method": "v1.pairing.exchange",
            "params": {
                "ticket": ticket,
                "device_name": "Test iPhone",
                "public_key_hex": "deadbeef"
            }
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(exch_http.status(), 200);
    let exch_body: serde_json::Value = exch_http.json().await.unwrap();
    let device_id = exch_body["result"]["device_id"]
        .as_str()
        .unwrap()
        .to_string();
    let device_token = exch_body["result"]["device_token"]
        .as_str()
        .unwrap()
        .to_string();

    // 3. Paired mobile Bearer RPC succeeds for allowed methods
    let allowed_rpc: serde_json::Value = client
        .post(&url)
        .header("Origin", "http://192.168.1.77:8081")
        .bearer_auth(&device_token)
        .json(&serde_json::json!({
            "id": "mob-ok-1",
            "method": "v1.authority.grants.list",
            "params": {}
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(allowed_rpc["error"].is_null(), "expected ok: {allowed_rpc}");

    // 4. CallerScope::Mobile blocks v1.quant.orders.approve & v1.authority.grants.create
    for blocked in ["v1.quant.orders.approve", "v1.authority.grants.create"] {
        let denied: serde_json::Value = client
            .post(&url)
            .bearer_auth(&device_token)
            .json(&serde_json::json!({
                "id": format!("mob-deny-{blocked}"),
                "method": blocked,
                "params": {}
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let err = denied["error"].as_str().unwrap_or("");
        assert!(
            err.contains("Forbidden: caller scope does not permit"),
            "expected scope block for {blocked}, got: {denied}"
        );
    }

    // 5. Revoke device -> subsequent Bearer RPC returns HTTP 401
    let revoke_resp = api
        .handle_request(ApiRequest::new(
            "rev-1",
            "v1.pairing.devices.revoke",
            serde_json::json!({ "device_id": device_id }),
        ))
        .await;
    assert!(revoke_resp.is_success(), "{:?}", revoke_resp.error);

    let after_revoke = client
        .post(&url)
        .bearer_auth(&device_token)
        .json(&serde_json::json!({
            "id": "mob-revoked",
            "method": "v1.tasks.list",
            "params": {}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(after_revoke.status(), 401);

    lan_srv.abort();
}
