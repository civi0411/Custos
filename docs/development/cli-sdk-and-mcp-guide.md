# Headless CLI, Rust Client SDK, Local RPC Protocol, and MCP Guide

> [!IMPORTANT]
> Every client surface in Custos—including Desktop Studio, Mobile Companion, CI pipelines, and outer supervisor agents—communicates exclusively through the **Custos Local API** (`sdk/protocol`). Neither `apps/cli` nor `sdk/client-rust` links against `custos-storage` or Tauri, guaranteeing identical authority, permit, and outbox enforcement across GUI and headless automation.

---

## 1. Connectivity Spine, Daemon Profiles, Ports, and `CUSTOS_IPC_TOKEN`

Custos exposes one internal product protocol (`custos-protocol`) while treating external agent harnesses (ACP, Claude Code, Codex, OpenCode), local `llama.cpp` inference, and federated MCP servers as perimeter adapters managed by `custos-daemon`.

- **Profile Isolation (`~/.custos/profiles/<profile>/custos.db`):** `ProfileResolver` (`sdk/protocol/src/profile.rs`) scopes each profile (`$CUSTOS_PROFILE`, defaulting to `default`) to `~/.custos/profiles/<profile>/`, storing the single-writer SQLite WAL database (`custos.db`), single-instance lock (`daemon.lock`), TCP JSONL port (`daemon.port`), and HTTP/SSE port (`daemon.http_port`).
- **Loopback Ports (`127.0.0.1:3000` + Dynamic TCP):** `custos-daemon` binds HTTP JSON-RPC + SSE on `127.0.0.1:3000` (falling back to `127.0.0.1:0` if occupied) alongside the dedicated loopback TCP JSONL socket (`10 MiB` max line frame) and `stdio-jsonl` transport.
- **Strict `CUSTOS_IPC_TOKEN` Authentication:** When `CUSTOS_IPC_TOKEN` is set, HTTP/SSE requests require `Authorization: Bearer <token>` and TCP JSONL requests validate `params._ipc_token`, rejecting unauthorized callers before `LocalApiDispatcher` admission.

```mermaid
flowchart TD
    CLI["custos CLI (apps/cli)<br/>Tasks · Supervision · Worktrees · Browser · MCP · Outbox"] --> SDK["custos-sdk (sdk/client-rust)<br/>LocalApiClient · ProfileResolver · ensure_daemon_client_async"]
    Automation["Custom Rust / CI Supervisors"] --> SDK
    HTTPClients["Desktop / Mobile / curl Automation"] -->|"POST /api/rpc · GET /api/events/global"| Daemon["custos-daemon (apps/daemon)<br/>LocalApiDispatcher & MethodSpec Gate"]
    SDK -->|"TcpTransport · ProcessTransport · FnTransport"| Daemon

    Daemon --> Harnesses["CLI & ACP Agent Harnesses<br/>ClaudeCode · Codex · OpenCode · StreamProtocol::AcpJsonRpc"]
    Daemon --> LocalLLM["Local Inference Runtime<br/>LlamaCppBackend (GGUF + Admission Leases)"]
    Daemon --> MCPHub["McpFederationHub<br/>Self-Healing Stdio/HTTP + Progressive mcp_search_tools"]
```

---

## 2. Headless Terminal CLI (`custos`)

`apps/cli` (`custos-app-cli`) compiles the pure-Rust `custos` binary (`cargo build --release -p custos-app-cli`). Every invocation accepts `--profile <id>` (defaulting to `CUSTOS_PROFILE` or `default`), resolves the active daemon port via `ProfileResolver`, auto-spawns `custos-daemon` if needed, and prints deterministic JSON output suitable for `jq` or agent consumption.

### 2.1 Subcommand Matrix (`apps/cli/src/{lib.rs,commands.rs}`)

| Subcommand Family | Actions | Underlying Local API RPCs |
| :--- | :--- | :--- |
| `custos ping` (`health`) | Liveness probe | `v1.ping` |
| `custos capabilities` | List compiled & active capability descriptors | `v1.capabilities.list` |
| `custos tasks` | `list`, `get <id>`, `create <title>`, `advance <id> <status>`, `cancel <id>` | `v1.tasks.{list,get,create,advance,cancel}` |
| `custos supervision` | `overview`, `runs`, `inspect <run_id>`, `findings`, `errors`, `profiles` | `v1.supervision.*` |
| `custos worktrees` | `spawn <ws_id> --count 2`, `compare <ws_id>`, `integrate <ws_id> <cand_id>`, `steer <ws_id> <msg>` | `v1.workspaces.{candidates.spawn,candidates.compare,integrate,agent.steer}` |
| `custos browser` | `sessions`, `tabs`, `navigate`, `snapshot`, `screenshot`, `click`, `fill` | `v1.browser.{sessions.list,tabs.*}` |
| `custos memory` | `proposals [--status pending]`, `resolve <proposal_id> <approve\|reject>` | `v1.memory.proposals.{list,resolve}` |
| `custos mcp` | `servers`, `tools [--server-id <id>]`, `toggle <server_id> --enabled <bool>` | `v1.mcp.{servers.list,tools.list,servers.toggle}` |
| `custos outbox` | `list`, `approve <id>`, `dispatch <id>` | `v1.assistant.outbox.{list,approve,dispatch}` |
| `custos automation` | `list`, `create <name> <cmd> [--cron <expr>]`, `run <job_id>` | `v1.automation.jobs.{list,create,run}` |
| `custos request` | `<method> --params '<json>' [--id <req_id>]` | Any registered `v1.*` or `packages.*` method |

### 2.2 Practical Headless Workflows

```bash
# 1. Cold-boot or attach to an isolated 'ci-verify' profile and create a governed task
custos --profile ci-verify tasks create "Verify migration rollback safety"

# 2. Spawn 2 parallel candidate Git worktrees, compare diffs, and inspect run spans
custos worktrees spawn ws_01J9XYZ --count 2 --task "Eliminate lock contention in pool"
custos worktrees compare ws_01J9XYZ
custos supervision runs --workbench coding --limit 10
custos supervision inspect run_01J9ABC

# 3. Review and dispatch human-gated Outbox side effects from an SSH terminal
custos outbox list
custos outbox approve out_01J9DEF
custos outbox dispatch out_01J9DEF

# 4. Invoke any coalesced or domain RPC directly
custos request v1.governance.snapshot
custos request v1.system.storage.prune --params '{"dry_run": false}'
```

---

## 3. Rust Client SDK (`custos-sdk`)

External Rust tools, benchmarks, and integration suites depend on `custos-sdk` (`sdk/client-rust`), which re-exports neutral DTOs from `custos-protocol` and domain records from `custos-contracts`.

### 3.1 Profile Discovery and Auto-Bootstrap (`sdk/client-rust/src/profile.rs`)
- **`ProfileResolver`:** Resolves `~/.custos` (or `CUSTOS_PROFILE_DIR` / `CUSTOS_PROFILE`), active port locks, and `DaemonLifecycleState`.
- **`ensure_daemon_client_async(&profile)`:** Reads the profile's bound loopback port and probes `client.ping().await`. If unreachable, `spawn_daemon_process_with_profile` launches `custos-daemon` (reaped by a lightweight wait thread to prevent `<defunct>` zombies) and polls readiness at 100 ms intervals up to a 30-second deadline.
- **`ensure_daemon_client(&profile)`:** Synchronous wrapper using `tokio::task::block_in_place` on multi-thread runtimes or an isolated current-thread bootstrap runtime.

### 3.2 Pluggable `ApiTransport` Implementations (`sdk/client-rust/src/local_api/transport.rs`)
1. **`TcpTransport`:** Connects to `127.0.0.1:<port>` using newline-delimited JSON and automatically forwards `CUSTOS_IPC_TOKEN` as `_ipc_token` when loopback authentication is enabled.
2. **`ProcessTransport`:** Spawns an ephemeral `custos-daemon` child with `CUSTOS_BIND=127.0.0.1:0`, `kill_on_drop(true)`, and mutex-synchronized `stdin`/`stdout` JSONL pipes (`60s` timeout)—ideal for hermetic CI tests.
3. **`FnTransport`:** Zero-socket in-process async closure transport for unit tests.

```rust
use custos_sdk::local_api::{ApiRequest, METHOD_GOVERNANCE_SNAPSHOT};
use custos_sdk::profile::{ensure_daemon_client_async, ProfileResolver};
use serde_json::json;

pub async fn run_supervised_check() -> Result<(), String> {
    let profile = ProfileResolver::from_env();
    let client = ensure_daemon_client_async(&profile).await?;

    let task = client
        .create_task("sdk-1", "Audit quant walk-forward splits", None, None)
        .await?;

    let snap = client
        .send_request(ApiRequest::new("sdk-2", METHOD_GOVERNANCE_SNAPSHOT, json!({})))
        .await?;

    println!("Created task {} | snapshot error={:?}", task.id, snap.error);
    Ok(())
}
```

### 3.3 Hermetic CI Integration Pattern (`ProcessTransport`)
When writing automated tests or standalone Rust tools that must not collide with an operator's running Desktop profile, pair `ProcessTransport::spawn` with a temporary SQLite path:

```rust
use custos_sdk::local_api::{ApiRequest, LocalApiClient, ProcessTransport};
use serde_json::json;

pub async fn run_hermetic_smoke() -> Result<(), String> {
    let transport = ProcessTransport::spawn("custos-daemon", Some("/tmp/custos-ci/state.db"))
        .map_err(|e| e.to_string())?;
    let client = LocalApiClient::new(Box::new(transport));

    client.ping().await?;
    let resp = client
        .send_request(ApiRequest::new("ci-1", "packages.list_inventory", json!({})))
        .await?;
    assert!(resp.error.is_none());
    Ok(())
}
```

### 3.4 Environment Variables Honored by CLI, SDK and Daemon

| Variable | Consumed By | Behavior |
| :--- | :--- | :--- |
| `CUSTOS_PROFILE` | `ProfileResolver`, `custos` CLI | Selects isolated profile namespace (default `default`). |
| `CUSTOS_PROFILE_DIR` | `ProfileResolver`, `ProcessTransport` | Overrides base profile directory (`~/.custos/profiles/<id>`). |
| `CUSTOS_DAEMON_BIN` | `spawn_daemon_process_with_profile` | Explicit path to `custos-daemon` binary when outside `$PATH`. |
| `CUSTOS_IPC_TOKEN` | `TcpTransport`, `custos-daemon` | Shared loopback bearer secret injected as `_ipc_token` on TCP RPCs. |
| `CUSTOS_BIND` / `CUSTOS_HTTP_BIND` | `custos-daemon`, `ProcessTransport` | Loopback TCP and HTTP/SSE bind addresses (`127.0.0.1:0` for ephemeral port allocation). |

---

## 4. Custos Local Protocol (`custos-protocol`)

`sdk/protocol` defines the wire contract shared across Rust, TypeScript Desktop facades, and Mobile Clean OOP services.

### 4.1 Wire Envelopes (`sdk/protocol/src/local_api/envelope.rs`)
- **`ApiRequest` & `ApiResponse`:** Lightweight JSON-RPC envelope (`{ id, method, params }` -> `{ id, result, error }`).
- **`CommandEnvelope<T>`:** Wraps mutating operations with `schema_version` (`PROTOCOL_SCHEMA_VERSION_V1 = 1`), idempotency `command_id: Uuid`, `correlation_id: Uuid`, verified `AuthenticatedActor` (`desktop_tauri`, `cli_session`, `ide_extension`, `system`), optional `task_id`, optimistic concurrency `expected_revision: Option<u64>`, and `deadline`:

```json
{
  "schema_version": 1,
  "command_id": "0193a4d2-7c10-7b21-9a11-4f88c201e901",
  "correlation_id": "0193a4d2-7c10-7b21-9a11-4f88c201e902",
  "actor": {
    "actor_id": "operator-cli",
    "actor_type": "cli_session",
    "process_id": 48210
  },
  "task_id": "0193a4d0-1100-7a00-8000-000000000042",
  "expected_revision": 3,
  "payload": {
    "status": "running"
  }
}
```

- **`EventEnvelope<T>`:** Emitted over SSE with a strictly monotonic `cursor: u64`, `event_id: Uuid`, `task_id`, `run_id`, `timestamp`, `event_type`, and typed `payload`:

```json
{
  "cursor": 128,
  "event_id": "0193a4d5-9901-7e12-b012-901234567890",
  "task_id": "0193a4d0-1100-7a00-8000-000000000042",
  "run_id": "0193a4d3-4400-7c11-a100-112233445566",
  "timestamp": "2026-01-15T09:30:00Z",
  "event_type": "run.step.completed",
  "payload": { "step_index": 2, "tool": "github__create_issue" }
}
```

### 4.2 HTTP and SSE Endpoints (`apps/daemon/src/http_server/handler.rs`)

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/rpc` (aliases `/api/request`, `/rpc`) | `POST` | Dispatches `ApiRequest` JSON through `LocalApiDispatcher` and command-ledger admission. |
| `/api/events/global` | `GET` | Reconnectable Server-Sent Events stream (`?cursor=<last_seen>`) broadcasting daemon-wide `EventEnvelope` updates. |
| `/api/events?session_id=<id>` | `GET` | Session-scoped SSE stream for high-frequency token deltas and live `UiSurfaceEnvelope` projections. |
| `/api/health` (alias `/health`) | `GET` | Unauthenticated readiness check returning daemon status and schema version. |

### 4.3 Declarative `MethodSpec` Registry (`sdk/protocol/src/local_api/method_specs.rs`)
Every Local API method is classified by `MethodSpec { name, access: RpcAccessKind, retry_safe: bool, mobile: MobileScopePolicy }`:
- **`RpcAccessKind::{Read, Mutation}`:** `Read` methods bypass write-ledger serialization and allow safe automatic retry when `retry_safe == true` (mirrored in `apps/desktop/ui/src/api/transport.ts`). `Mutation` methods enter the idempotent command ledger (`apps/daemon/src/api/admission.rs`). Interactive stream frames such as `v1.terminal.write` explicitly declare `RpcAccessKind::Read` with `retry_safe: false` so keystrokes neither bloat the command ledger nor replay on reconnect.
- **`MobileScopePolicy::{Allowed, OwnerOnly}`:** Enforced via `mobile_allows_rpc(method)` before dispatching any request originating from a paired Mobile Companion session (`CallerScope::Mobile`).

---

## 5. ACP JSON-RPC, CLI Agent Harnesses and Local `llama.cpp`

`platform/integrations/src/harnesses/` wraps external coding agents inside Custos supervision, workspace sandboxing, and zombie-proof process groups (`ProcessDropGuard` calling `kill(-pgid, SIGKILL)` on drop):

| Runtime / Adapter | Protocol & Headless Strategy (`spec.rs`) | Session Resumption & Safety |
| :--- | :--- | :--- |
| **Claude Code** (`ClaudeCodeHarnessAdapter`) | `StreamProtocol::ClaudeJson` via `HeadlessArgs::ClaudeCode` (`--print <msg> --output-format stream-json --verbose --include-partial-messages`) | Appends `--resume <sid>` after `sanitize_resume_session_id` blocks control chars, spaces, and leading `-` flag injection. |
| **OpenAI Codex** (`CodexHarnessAdapter`) | `StreamProtocol::CodexJson` via `HeadlessArgs::Codex` (`exec --json --full-auto --skip-git-repo-check`) | Resumes via `exec resume --json --skip-git-repo-check <sid> <msg>`. |
| **OpenCode** (`OpenCodeHarnessAdapter`) | `StreamProtocol::OpenCodeJson` via `HeadlessArgs::OpenCode` (`run --format json`) | Resumes via `--session <sid>` and normalizes part `tool_use` events into `ActionIntent` traces. |
| **ACP Agents** (`CliAgentAdapter`) | `StreamProtocol::AcpJsonRpc` (`harnesses/stream/acp.rs`, `agent-client-protocol`) | Bidirectional JSON-RPC over `stdin`/`stdout` (`uses_interactive_stdin() == true`) tracked by `ActiveStdinRegistry` for live steering. |
| **Local GGUF Models** (`LlamaCppBackend`) | In-process `llama-cpp-2` engine (`models/local/local_inference/runtime/llamacpp/`) | Participates in GPU/VRAM admission control and unloads automatically after `runtime.idle_hibernate_minutes`. |

---

## 6. Self-Healing MCP Federation and Progressive Tool Search

`McpFederationHub` (`platform/integrations/src/protocols/mcp/federation.rs`) aggregates multiple stdio and HTTP MCP servers into one governed namespace:

1. **Collision-Free Namespace Validation:** `register_server(prefix, client)` enforces `[A-Za-z0-9_-]+` and rejects prefixes containing `__`, exposing every upstream tool deterministically as `<prefix>__<tool_name>`.
2. **Self-Healing Stdio Lifecycle:** `CustosMcpClient` lazily spawns stdio child processes on first demand, caches `list_tools` schemas for `TOOL_SCHEMA_CACHE_TTL = 300` seconds, hibernates idle servers via `hibernate_if_idle(max_idle)`, and transparently respawns crashed or hibernated children on the next invocation.
3. **Progressive `mcp_search_tools` & `mcp_call_tool`:** As detailed in [`../architecture/runtime-efficiency-and-hibernation.md`](../architecture/runtime-efficiency-and-hibernation.md), hubs with `<= 12` tools disclose full JSON schemas directly, whereas hubs with `> 12` tools expose `mcp_search_tools` (top-8 schema search over a 48-name inline index) and `mcp_call_tool`.
4. **Unbypassable `McpToolGate`:** Before any upstream MCP call leaves the host, `unwrap_mcp_call_tool` resolves the underlying `prefix__tool` target, `is_mcp_mutation_tool` flags state-mutating verbs (`create`, `write`, `delete`, `push`, `execute`, `deploy`, etc.), and `McpToolGate::authorize` enforces `ExecutionPermit` and `OutboxRepository` admission.

```mermaid
sequenceDiagram
    participant LLM as GovernedAgentLoop Model Turn
    participant Exec as DaemonGovernedToolExecutor
    participant Search as mcp_tool_search.rs
    participant Auth as AuthorityEngine & OutboxQueue
    participant Hub as McpFederationHub (CustosMcpClient)

    Note over Exec,Search: > 12 federated MCP tools -> inject 2 meta-tools only
    LLM->>Exec: Tool call: mcp_search_tools({ "query": "github issue" })
    Exec->>Search: search_federated_mcp_tools(tools, "github issue")
    Search-->>LLM: Top 8 full JSON schemas (e.g. github__create_issue)
    LLM->>Exec: Tool call: mcp_call_tool({ "tool_name": "github__create_issue", "arguments": {...} })
    Exec->>Search: unwrap_mcp_call_tool -> ("github__create_issue", args)
    Exec->>Auth: is_mcp_mutation_tool == true -> request ExecutionPermit + record Outbox InFlight
    Auth-->>Exec: Single-use Permit bound to SHA-256 argument digest
    Exec->>Hub: call_tool("github__create_issue", args, ToolCallContext)
    Note over Hub: Respawn stdio server automatically if previously hibernated
    Hub-->>Exec: CallToolResult -> SurfaceProjector + LimitedWriter (64 KiB)
    Exec->>Auth: Record Receipted status in OutboxQueue
```
