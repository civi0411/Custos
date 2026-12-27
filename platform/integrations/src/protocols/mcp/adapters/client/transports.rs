use super::CustosMcpHostInfo;
use anyhow::Result;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, BufWriter, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};

/// Stdio connection managing a live child process communicating via JSON-RPC 2.0 lines.
pub struct StdioProcess {
    pub(super) _child: Child,
    stdin: BufWriter<ChildStdin>,
    stdout_reader: Lines<BufReader<ChildStdout>>,
    next_id: u64,
}

impl StdioProcess {
    pub async fn spawn(
        command: &str,
        args: &[String],
        env: &HashMap<String, String>,
        current_dir: Option<&PathBuf>,
        host_info: &CustosMcpHostInfo,
    ) -> Result<Self> {
        let mut cmd = Command::new(command);
        cmd.args(args).env_clear().kill_on_drop(true);
        for key in [
            "HOME",
            "TMPDIR",
            "LANG",
            "LC_ALL",
            "TERM",
            "USERPROFILE",
            "SYSTEMROOT",
        ] {
            if let Ok(val) = std::env::var(key) {
                cmd.env(key, val);
            }
        }

        #[cfg(not(windows))]
        {
            let current_path = std::env::var("PATH").unwrap_or_default();
            let mut parts: Vec<String> = Vec::new();
            if let Some(home) = dirs::home_dir() {
                for sub in [".local/bin", ".cargo/bin"] {
                    let bin = home.join(sub);
                    if bin.exists() {
                        parts.push(bin.to_string_lossy().to_string());
                    }
                }
            }
            for sys in ["/opt/homebrew/bin", "/usr/local/bin"] {
                if std::path::Path::new(sys).exists() {
                    parts.push(sys.to_string());
                }
            }
            if !current_path.is_empty() {
                parts.push(current_path);
            }
            cmd.env("PATH", parts.join(":"));
        }

        for (k, v) in env {
            cmd.env(k, v);
        }
        if let Some(dir) = current_dir {
            cmd.current_dir(dir);
        }

        cmd.stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null());
        #[cfg(unix)]
        cmd.process_group(0);

        let mut child = cmd.spawn()?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| anyhow::anyhow!("Failed to acquire child stdin for MCP stdio"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| anyhow::anyhow!("Failed to acquire child stdout for MCP stdio"))?;
        let mut writer = BufWriter::new(stdin);
        let mut reader = BufReader::new(stdout).lines();

        let init_req = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": { "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } } },
                "clientInfo": {
                    "name": host_info.client_name.as_deref().unwrap_or("custos"),
                    "version": host_info.client_version.as_deref().unwrap_or(env!("CARGO_PKG_VERSION"))
                }
            }
        });
        writer.write_all(format!("{init_req}\n").as_bytes()).await?;
        writer.flush().await?;

        tokio::time::timeout(Duration::from_secs(15), async {
            while let Some(line) = reader.next_line().await? {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                    if v.get("id").and_then(|id| id.as_u64()) == Some(1) {
                        if let Some(err) = v.get("error") {
                            anyhow::bail!("MCP initialize error: {:?}", err);
                        }
                        let protocol_version = v
                            .get("result")
                            .and_then(|r| r.get("protocolVersion"))
                            .and_then(|pv| pv.as_str())
                            .unwrap_or("");
                        const SUPPORTED_MCP_VERSIONS: &[&str] =
                            &["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
                        if !SUPPORTED_MCP_VERSIONS.contains(&protocol_version) {
                            anyhow::bail!(
                                "Unsupported or missing MCP protocolVersion: '{protocol_version}'"
                            );
                        }
                        return Ok(());
                    }
                }
            }
            anyhow::bail!("MCP child process stdout closed before initialize response")
        })
        .await
        .map_err(|_| anyhow::anyhow!("MCP initialize timed out after 15 seconds"))??;

        let notify = serde_json::json!({ "jsonrpc": "2.0", "method": "notifications/initialized", "params": {} });
        writer.write_all(format!("{notify}\n").as_bytes()).await?;
        writer.flush().await?;
        Ok(Self {
            _child: child,
            stdin: writer,
            stdout_reader: reader,
            next_id: 2,
        })
    }

    pub async fn send_request(&mut self, method: &str, params: Value) -> Result<Value> {
        tokio::time::timeout(
            Duration::from_secs(30),
            self.send_request_inner(method, params),
        )
        .await
        .map_err(|_| anyhow::anyhow!("MCP stdio request '{method}' timed out after 30 seconds"))?
    }

    async fn send_request_inner(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id;
        self.next_id += 1;

        let req =
            serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        self.stdin.write_all(format!("{req}\n").as_bytes()).await?;
        self.stdin.flush().await?;

        while let Some(line) = self.stdout_reader.next_line().await? {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                if v.get("id").and_then(|i| i.as_u64()) == Some(id) {
                    if let Some(err) = v.get("error") {
                        let code = err.get("code");
                        let msg = err
                            .get("message")
                            .and_then(|m| m.as_str())
                            .unwrap_or("unknown error");
                        anyhow::bail!("MCP error (code {:?}): {}", code, msg);
                    }
                    return Ok(v.get("result").cloned().unwrap_or(Value::Null));
                }
            }
        }
        anyhow::bail!("MCP child process stdout closed before response for request {id}")
    }
}

/// HTTP connection managing communication with an external MCP HTTP/SSE endpoint.
pub struct HttpClient {
    url: String,
    auth_token: Option<String>,
    headers: HashMap<String, String>,
    client: reqwest::Client,
    next_id: AtomicU64,
}

impl HttpClient {
    pub fn new(url: String, auth_token: Option<String>, headers: HashMap<String, String>) -> Self {
        Self {
            url,
            auth_token,
            headers,
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .unwrap_or_default(),
            next_id: AtomicU64::new(1),
        }
    }

    pub async fn send_request(&self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let req =
            serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        let mut rb = self.client.post(&self.url).json(&req);
        if let Some(ref token) = self.auth_token {
            rb = rb.bearer_auth(token);
        }
        for (k, v) in &self.headers {
            rb = rb.header(k, v);
        }

        let resp = rb.send().await?;
        if !resp.status().is_success() {
            anyhow::bail!("MCP HTTP request failed with status {}", resp.status());
        }

        let v: Value = resp.json().await?;
        if let Some(err) = v.get("error") {
            let code = err.get("code");
            let msg = err
                .get("message")
                .and_then(|m| m.as_str())
                .unwrap_or("unknown error");
            anyhow::bail!("MCP HTTP error (code {:?}): {}", code, msg);
        }
        Ok(v.get("result").cloned().unwrap_or(Value::Null))
    }
}
