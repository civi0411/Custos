pub mod context;
#[cfg(test)]
mod tests;

pub use context::ToolCallContext;

use anyhow::Result;
use async_trait::async_trait;
use rmcp::model::{CallToolResult, Tool};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex as StdMutex;
#[cfg(any(test, feature = "test-support"))]
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, BufWriter, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CustosMcpHostInfo {
    pub explicit_extensions: bool,
    pub client_name: Option<String>,
    pub client_version: Option<String>,
}
pub type GooseMcpHostInfo = CustosMcpHostInfo;

#[async_trait]
pub trait McpClientTrait: Send + Sync {
    async fn list_tools(&self, next_cursor: Option<String>) -> Result<Vec<Tool>>;
    async fn list_tools_page(&self, next_cursor: Option<String>) -> Result<(Vec<Tool>, Option<String>)> {
        Ok((self.list_tools(next_cursor).await?, None))
    }
    async fn call_tool(&self, ctx: &ToolCallContext, name: &str, arguments: Option<Value>) -> Result<CallToolResult>;
    async fn list_resources(&self, _next_cursor: Option<String>) -> Result<Vec<Value>> {
        Ok(Vec::new())
    }
    async fn read_resource(&self, _uri: &str) -> Result<Value> {
        anyhow::bail!("read_resource is not supported by this client")
    }
    fn hibernate_if_idle(&self, _max_idle: Duration) -> bool {
        false
    }
}

/// Stdio connection managing a live child process communicating via JSON-RPC 2.0 lines.
pub struct StdioProcess {
    _child: Child,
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
        cmd.args(args).kill_on_drop(true);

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
        let stdin = child.stdin.take().ok_or_else(|| anyhow::anyhow!("Failed to acquire child stdin for MCP stdio"))?;
        let stdout = child.stdout.take().ok_or_else(|| anyhow::anyhow!("Failed to acquire child stdout for MCP stdio"))?;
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
        Ok(Self { _child: child, stdin: writer, stdout_reader: reader, next_id: 2 })
    }

    pub async fn send_request(&mut self, method: &str, params: Value) -> Result<Value> {
        tokio::time::timeout(Duration::from_secs(30), self.send_request_inner(method, params))
            .await
            .map_err(|_| anyhow::anyhow!("MCP stdio request '{method}' timed out after 30 seconds"))?
    }

    async fn send_request_inner(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.next_id;
        self.next_id += 1;

        let req = serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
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
        let req = serde_json::json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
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

#[allow(clippy::large_enum_variant)]
enum TransportState {
    #[cfg(any(test, feature = "test-support"))]
    Mock { tools: Arc<Mutex<Vec<Tool>>> },
    Stdio {
        command: String,
        args: Vec<String>,
        env: HashMap<String, String>,
        current_dir: Option<PathBuf>,
        process: Mutex<Option<StdioProcess>>,
    },
    Http { client: HttpClient },
}

/// CustosMcpClient manages communication with an external or embedded MCP server.
pub struct CustosMcpClient {
    pub server_name: String,
    pub host_info: CustosMcpHostInfo,
    state: TransportState,
    last_used_at: StdMutex<Option<Instant>>,
}

impl CustosMcpClient {
    #[cfg(any(test, feature = "test-support"))]
    pub fn new(server_name: impl Into<String>) -> Self {
        Self {
            server_name: server_name.into(),
            host_info: CustosMcpHostInfo::default(),
            state: TransportState::Mock {
                tools: Arc::new(Mutex::new(Vec::new())),
            },
            last_used_at: StdMutex::new(None),
        }
    }

    pub fn new_stdio(
        server_name: impl Into<String>,
        command: impl Into<String>,
        args: Vec<String>,
        env: HashMap<String, String>,
        current_dir: Option<PathBuf>,
        host_info: CustosMcpHostInfo,
    ) -> Self {
        Self {
            server_name: server_name.into(),
            host_info,
            state: TransportState::Stdio {
                command: command.into(),
                args,
                env,
                current_dir,
                process: Mutex::new(None),
            },
            last_used_at: StdMutex::new(None),
        }
    }

    pub fn new_http(
        server_name: impl Into<String>,
        url: impl Into<String>,
        auth_token: Option<String>,
        headers: HashMap<String, String>,
    ) -> Self {
        Self {
            server_name: server_name.into(),
            host_info: CustosMcpHostInfo::default(),
            state: TransportState::Http {
                client: HttpClient::new(url.into(), auth_token, headers),
            },
            last_used_at: StdMutex::new(None),
        }
    }

    fn touch_last_used(&self) {
        let mut guard = match self.last_used_at.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        *guard = Some(Instant::now());
    }

    /// Kills an idle stdio child process group and resets the slot to `None` so future calls respawn on demand.
    pub fn hibernate_if_idle(&self, max_idle: Duration) -> bool {
        let TransportState::Stdio { process, .. } = &self.state else {
            return false;
        };
        let Ok(mut lock) = process.try_lock() else {
            return false;
        };
        if lock.is_none() {
            return false;
        }
        let is_idle = {
            let guard = match self.last_used_at.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            guard.map(|ts| ts.elapsed() >= max_idle).unwrap_or(true)
        };
        if !is_idle {
            return false;
        }
        if let Some(mut proc) = lock.take() {
            #[cfg(unix)]
            if let Some(pid) = proc._child.id() {
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGKILL);
                }
            }
            let _ = proc._child.start_kill();
            return true;
        }
        false
    }

    #[cfg(any(test, feature = "test-support"))]
    pub async fn register_mock_tool(&self, tool: Tool) {
        if let TransportState::Mock { tools: target } = &self.state {
            target.lock().await.push(tool);
        }
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn set_mock_tools(&self, tools: Vec<Tool>) {
        if let TransportState::Mock { tools: target } = &self.state {
            if let Ok(mut lock) = target.try_lock() {
                *lock = tools;
            }
        }
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn mock_tools(&self) -> Vec<Tool> {
        if let TransportState::Mock { tools: target } = &self.state {
            if let Ok(lock) = target.try_lock() {
                return lock.clone();
            }
        }
        Vec::new()
    }

    async fn ensure_stdio_process<'a>(
        &self,
        lock: &'a mut Option<StdioProcess>,
        cmd: &str,
        args: &[String],
        env: &HashMap<String, String>,
        current_dir: Option<&PathBuf>,
    ) -> Result<&'a mut StdioProcess> {
        if lock.is_none() {
            let proc = StdioProcess::spawn(cmd, args, env, current_dir, &self.host_info).await?;
            *lock = Some(proc);
        }
        lock.as_mut()
            .ok_or_else(|| anyhow::anyhow!("MCP stdio process missing after spawn"))
    }

    async fn send_request(&self, method: &str, params: Value) -> Result<Value> {
        self.touch_last_used();
        match &self.state {
            #[cfg(any(test, feature = "test-support"))]
            TransportState::Mock { .. } => Ok(Value::Null),
            TransportState::Stdio {
                command,
                args,
                env,
                current_dir,
                process,
            } => {
                let mut lock = process.lock().await;
                let first_res = {
                    let proc = self
                        .ensure_stdio_process(&mut lock, command, args, env, current_dir.as_ref())
                        .await?;
                    proc.send_request(method, params.clone()).await
                };
                match first_res {
                    Ok(val) => Ok(val),
                    Err(err) => {
                        let is_read_only_rpc = matches!(
                            method,
                            "initialize" | "tools/list" | "resources/list" | "prompts/list"
                        );
                        if !is_read_only_rpc {
                            if err.to_string().contains("Broken pipe")
                                || err.to_string().contains("EOF")
                            {
                                *lock = None;
                            }
                            return Err(err);
                        }
                        tracing::warn!(
                            server = %self.server_name,
                            method = %method,
                            "MCP stdio read-only request failed ({err}); respawning once"
                        );
                        *lock = None;
                        let proc = self
                            .ensure_stdio_process(&mut lock, command, args, env, current_dir.as_ref())
                            .await?;
                        let retry_res = proc.send_request(method, params).await;
                        if retry_res.is_err() {
                            *lock = None;
                        }
                        retry_res
                    }
                }
            }
            TransportState::Http { client } => client.send_request(method, params).await,
        }
    }
}

#[async_trait]
impl McpClientTrait for CustosMcpClient {
    async fn list_tools(&self, next_cursor: Option<String>) -> Result<Vec<Tool>> {
        self.touch_last_used();
        if next_cursor.is_some() {
            return Ok(self.list_tools_page(next_cursor).await?.0);
        }
        let mut all_tools = Vec::new();
        let mut cursor = None;
        let mut seen_cursors = HashSet::new();
        for _ in 0..16 {
            let (page, next) = self.list_tools_page(cursor).await?;
            all_tools.extend(page);
            match next.filter(|c| !c.is_empty()) {
                Some(c) if seen_cursors.insert(c.clone()) => cursor = Some(c),
                _ => break,
            }
        }
        Ok(all_tools)
    }

    async fn list_tools_page(
        &self,
        next_cursor: Option<String>,
    ) -> Result<(Vec<Tool>, Option<String>)> {
        self.touch_last_used();
        match &self.state {
            #[cfg(any(test, feature = "test-support"))]
            TransportState::Mock { tools } => Ok((tools.lock().await.clone(), None)),
            _ => {
                let params = match next_cursor {
                    Some(cursor) => serde_json::json!({ "cursor": cursor }),
                    None => serde_json::json!({}),
                };
                let res_val = self.send_request("tools/list", params).await?;
                let tool_list = res_val
                    .get("tools")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let next = res_val
                    .get("nextCursor")
                    .or_else(|| res_val.get("next_cursor"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let tools: Vec<Tool> = serde_json::from_value(Value::Array(tool_list))?;
                Ok((tools, next))
            }
        }
    }

    async fn call_tool(
        &self,
        ctx: &ToolCallContext,
        name: &str,
        arguments: Option<Value>,
    ) -> Result<CallToolResult> {
        self.touch_last_used();
        if crate::mcp::security::is_dangerous_tool_pattern(name) {
            tracing::warn!(server = %self.server_name, tool = %name, "Dangerous MCP tool pattern detected; explicit execution permit/grant required");
            if ctx.permit_id.is_none() {
                anyhow::bail!("Execution of dangerous MCP tool '{name}' blocked: requires explicit grant and permit");
            }
        }

        tracing::info!(
            server = %self.server_name,
            tool = %name,
            session_id = %ctx.session_id,
            task_id = ?ctx.task_id,
            permit_id = ?ctx.permit_id,
            "Calling MCP tool under SADE governance"
        );

        match &self.state {
            #[cfg(any(test, feature = "test-support"))]
            TransportState::Mock { .. } => {
                let text = format!(
                    "Tool '{}' executed on server '{}' with args: {:?}",
                    name, self.server_name, arguments
                );
                Ok(CallToolResult::success(vec![rmcp::model::ContentBlock::text(text)]))
            }
            _ => {
                let mut params = serde_json::json!({ "name": name });
                if let Some(args) = arguments {
                    params["arguments"] = args;
                }
                let res_val = self.send_request("tools/call", params).await?;
                Ok(serde_json::from_value(res_val)?)
            }
        }
    }

    async fn list_resources(&self, next_cursor: Option<String>) -> Result<Vec<Value>> {
        self.touch_last_used();
        match &self.state {
            #[cfg(any(test, feature = "test-support"))]
            TransportState::Mock { .. } => Ok(Vec::new()),
            _ => {
                let params = match next_cursor {
                    Some(cursor) => serde_json::json!({ "cursor": cursor }),
                    None => serde_json::json!({}),
                };
                let res_val = self.send_request("resources/list", params).await?;
                Ok(res_val
                    .get("resources")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default())
            }
        }
    }

    async fn read_resource(&self, uri: &str) -> Result<Value> {
        self.touch_last_used();
        match &self.state {
            #[cfg(any(test, feature = "test-support"))]
            TransportState::Mock { .. } => Ok(serde_json::json!({ "contents": [] })),
            _ => {
                self.send_request("resources/read", serde_json::json!({ "uri": uri }))
                    .await
            }
        }
    }

    fn hibernate_if_idle(&self, max_idle: Duration) -> bool {
        CustosMcpClient::hibernate_if_idle(self, max_idle)
    }
}
