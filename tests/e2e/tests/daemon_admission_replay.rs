use std::path::PathBuf;

fn resolve_daemon_binary() -> PathBuf {
    if let Ok(p) = std::env::var("CARGO_BIN_EXE_custos-daemon") {
        let p = PathBuf::from(p);
        if p.is_file() {
            return p;
        }
    }
    if let Ok(current) = std::env::current_exe() {
        let mut dir = current.parent();
        while let Some(d) = dir {
            for bin_name in &["custos-daemon", "custos-daemon.exe"] {
                for candidate in [
                    d.join(bin_name),
                    d.join("debug").join(bin_name),
                    d.join("target").join("debug").join(bin_name),
                ] {
                    if candidate.is_file() {
                        return candidate;
                    }
                }
            }
            dir = d.parent();
        }
    }
    for candidate_str in &[
        "target/debug/custos-daemon",
        "../../target/debug/custos-daemon",
        "../../../target/debug/custos-daemon",
    ] {
        let p = PathBuf::from(candidate_str);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from("target/debug/custos-daemon")
}

#[test]
fn authenticated_owner_replay_crosses_real_http_and_tcp_ingress() {
    use custos_daemon::ProfileResolver;
    use serde_json::{json, Value};
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpStream;
    use std::process::{Child, Command, Stdio};
    use std::time::{Duration, Instant};

    struct RunningDaemon(Child);
    impl Drop for RunningDaemon {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    fn connect(port: u16) -> TcpStream {
        let socket = TcpStream::connect(("127.0.0.1", port)).unwrap();
        socket
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        socket
            .set_write_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        socket
    }

    let sandbox = tempfile::tempdir().unwrap();
    let profile_dir = sandbox.path().join("profile");
    let profile = ProfileResolver::with_dir("admission-e2e", profile_dir.clone());
    let token = uuid::Uuid::new_v4().to_string();
    let mut daemon = RunningDaemon(
        Command::new(resolve_daemon_binary())
            .env("CUSTOS_HOME", sandbox.path())
            .env("CUSTOS_PROFILE", "admission-e2e")
            .env("CUSTOS_PROFILE_DIR", &profile_dir)
            .env("CUSTOS_DATABASE", sandbox.path().join("core.sqlite"))
            .env("CUSTOS_BIND", "127.0.0.1:0")
            .env("CUSTOS_HTTP_BIND", "127.0.0.1:0")
            .env("CUSTOS_IPC_TOKEN", &token)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap(),
    );

    let deadline = Instant::now() + Duration::from_secs(30);
    let (http_port, tcp_port) = loop {
        if let (Some(http), Some(tcp)) = (profile.read_http_port(), profile.read_port()) {
            break (http, tcp);
        }
        assert!(daemon.0.try_wait().unwrap().is_none(), "daemon exited");
        assert!(
            Instant::now() < deadline,
            "daemon did not publish both ports"
        );
        std::thread::sleep(Duration::from_millis(25));
    };

    let params = json!({ "command_id": "real_ingress_replay", "title": "Ingress regression" });
    let request = |id: &str, params: &Value| {
        json!({
            "id": id,
            "method": "v1.tasks.create",
            "params": params,
        })
    };
    let http_request = |authenticated: bool| {
        let body = request("http-create", &params).to_string();
        let mut socket = connect(http_port);
        write!(
            socket,
            "POST /api/request HTTP/1.1\r\nHost: 127.0.0.1:{http_port}\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n",
            body.len()
        )
        .unwrap();
        if authenticated {
            write!(socket, "X-Custos-Token: {token}\r\n").unwrap();
        }
        write!(socket, "\r\n{body}").unwrap();
        let mut response = String::new();
        socket.read_to_string(&mut response).unwrap();
        response
    };
    let tcp_request = |id: &str, params: &Value| -> Value {
        let mut socket = connect(tcp_port);
        writeln!(socket, "{}", request(id, params)).unwrap();
        let mut response = String::new();
        BufReader::new(socket).read_line(&mut response).unwrap();
        serde_json::from_str(&response).unwrap()
    };

    assert!(http_request(false).starts_with("HTTP/1.1 401"));
    assert!(tcp_request("tcp-denied", &params)["error"].is_string());

    let http_response = http_request(true);
    let (_, body) = http_response.split_once("\r\n\r\n").unwrap();
    let created: Value = serde_json::from_str(body).unwrap();

    let mut authenticated = params;
    authenticated["_ipc_token"] = json!(token);
    let replay = tcp_request("tcp-replay", &authenticated);

    assert_eq!(created["id"], "http-create");
    assert_eq!(replay["id"], "tcp-replay");
    assert!(created["error"].is_null(), "{created}");
    assert!(replay["error"].is_null(), "{replay}");
    assert!(created["result"]["id"].is_string(), "{created}");
    assert_eq!(created["result"]["id"], replay["result"]["id"]);
}
