# Zero-Idle Runtime Efficiency, Token Economy, and Resource Hibernation

> [!IMPORTANT]
> Custos treats compute, memory, VRAM, disk, and LLM context tokens as governed scarce resources. Every daemon background loop, prompt compiler pass, child runtime coordinator, and UI surface is engineered for zero idle polling, high provider KV-cache reuse, bounded heap allocation, and automatic hibernation.

---

## 1. Resource-Governance Architecture Overview

Multi-domain AI environments routinely suffer from five compounding inefficiencies: frontend timer storms polling backend endpoints, cache-busting dynamic system prompts, multi-megabyte tool outputs flooding context windows, leaked Python/MCP/PTY child processes holding RAM and VRAM indefinitely, and unbounded worktree/artifact growth on disk.

Custos eliminates each bottleneck at its architectural root across Rings 1-4:

```mermaid
flowchart TD
    UI["Desktop & Mobile Surfaces<br/>Lazy KaTeX · Topic Hibernation Presets"] -->|"Cursor SSE + 1 Coalesced RPC"| Gov["v1.governance.snapshot<br/>apps/daemon/src/application/governance.rs"]
    Gov -->|"spawn_blocking batch"| Store["Single-Writer SQLite WAL<br/>platform/storage"]

    Turn["GovernedAgentLoop Turn<br/>platform/engine/src/execution/"] --> Prefix["Prefix-Cache Safe Prompt Compiler<br/>RepoMapCompiler (<= 1,800 chars) + 8-Step ContextCompiler"]
    Turn --> MCP["Progressive MCP Disclosure<br/>mcp_tool_search.rs (Threshold: > 12 tools -> 2 meta-tools)"]
    Turn --> Mask["Observation Masking & UI Projection<br/>SurfaceProjector -> LimitedWriter (64 KiB) -> FsArtifactStore CAS"]

    Ticker["60s Idle Hibernation Reaper<br/>apps/daemon/src/bootstrap/coordinators.rs"] -->|"idle_hibernate_minutes (default 10m)"| Children["MCP Stdio · Python Kernels (+ GPU Lease Release)<br/>PTY Sessions · LiveRun Buffers · Local LlamaCpp Models"]
    Pruner["Storage & Worktree Reaper<br/>apps/daemon/src/bootstrap/reaper.rs"] -->|"cas_quota_mb (2048 MiB) & worktree_ttl_hours (24h)"| Disk["LRU CAS Eviction · 24h Scratch Prune<br/>Clean-Only CoW Worktree Archival"]
```

### Summary of Enforced Efficiency Budgets

| Axis | Mechanism | Default Bound / Policy | Implementation Owner |
| :--- | :--- | :--- | :--- |
| **UI State Sync** | Cursor SSE + `v1.governance.snapshot` | `0` periodic polling timers | `apps/daemon/src/application/governance.rs` |
| **Repo Structural Map** | `RepoMapCompiler` in KV-cached prefix | `<= 1,800` chars, `<= 12` files, depth `<= 3` | `platform/engine/src/context/pack/repo_map.rs` |
| **Tool Output Buffer** | `LimitedWriter<W>` + CAS spillover | `64 KiB` inline UTF-8 cap | `platform/engine/src/execution/runtime_port/writer.rs` |
| **MCP Tool Schemas** | Progressive `mcp_search_tools` / `mcp_call_tool` | Collapse schemas when `> 12` tools (`300s` TTL) | `apps/daemon/src/tool_executor/mcp_tool_search.rs` |
| **Child Runtimes & VRAM** | Unified 60-second idle reaper | `10` min (`1..=10_080` min configurable) | `apps/daemon/src/bootstrap/coordinators.rs` |
| **CAS & Worktree Disk** | `reap_stale_runtime_storage` & `v1.system.storage.prune` | `2048` MiB CAS, `24h` scratch & clean worktrees | `apps/daemon/src/bootstrap/reaper.rs` |

---

## 2. Coalesced Zero-Polling SSE and Governance Snapshot

Desktop Studio (`GovernanceContext.tsx`) and Mobile Companion (`MobileCoreProvider.tsx`) do not run `setInterval` polling loops against task, approval, outbox, or metric tables, and Desktop UI telemetry observers enforce `document.hidden` visibility guards when the studio window is hidden or minimized. State synchronization combines two primitives:

1. **Cursor-Resumable Global SSE (`GET /api/events/global`):** Every state transition in `custos-daemon` emits an `EventEnvelope` with a monotonically increasing `cursor: u64`. Clients subscribe once and trigger targeted invalidations only when matching domain events arrive.
2. **Coalesced Atomic Governance Snapshot (`v1.governance.snapshot`):** Implemented in `apps/daemon/src/application/governance.rs`, `LocalApiDispatcher::build_governance_snapshot` replaces ten separate startup/refresh RPCs with a single read transaction offloaded via `tokio::task::spawn_blocking`.

```json
{
  "pending_hooks": [],
  "bot_escalations": [],
  "bot_handled_items": [],
  "memory_proposals": [],
  "outbox_actions": [],
  "active_grants": [],
  "personas": [],
  "recent_runs": [],
  "automations": [],
  "global_metrics": {
    "session_id": null,
    "tokens_in": 18420,
    "tokens_out": 2410,
    "total_tokens": 20830,
    "estimated_cost_usd": 0.0914,
    "active_runs": 1,
    "pending_approvals": 0
  }
}
```

In one blocking pool acquisition, `build_governance_snapshot` gathers `pending_hooks`, `bot_escalations` (`PersonaItemBucket::NeedsYou`, limit 30), `bot_handled_items` (`PersonaItemBucket::Handled`, limit 20), pending `memory_proposals` (limit 20), sorted `outbox_actions`, `active_grants`, `personas`, `recent_runs` (limit 15), headless `automations`, and `global_metrics` computed against real `custos_integrations::catalog::lookup_model_pricing` tables. Unknown token counts or unpriced local runs remain explicitly `null` rather than fabricating zero-cost telemetry.

Similarly, the background PTY output broadcaster in `apps/daemon/src/bootstrap/coordinators.rs` inspects `pty_term.list_sessions(None)`: whenever zero interactive terminals are open, it clears its sequence map and sleeps without waking the event bus or allocating buffers.

---

## 3. Prefix-Cache Safe Prompt Layout and Repository Structural Map

Modern cloud codecs (`AnthropicCodec`, `OpenAiCodec`, `GeminiCodec`, `DeepSeekCodec`) and local `LlamaCppBackend` KV caches achieve dramatic latency and input-cost reductions only when the leading token prefix of consecutive turns is byte-identical.

### 3.1 Deterministic Prefix Ordering
Custos structures every model request so invariant tokens precede volatile tokens:
1. **Static Role & Safety Contract:** Persona role prompt, active workbench invariants, and deterministic tool declarations (sorted alphabetically).
2. **Deterministic `[Repository Structural Map]`:** Compiled once over workspace structure without injecting wall-clock timestamps or random UUIDs.
3. **Sealed `ContextPack` Items:** Deduplicated, secret-redacted file excerpts compiled by `ContextCompiler`.
4. **Volatile Turn Suffix:** Append-only conversation turns, tool observations, and live human steering notes.

### 3.2 `RepoMapCompiler` (`platform/engine/src/context/pack/repo_map.rs`)
To prevent Ring 2 from performing raw filesystem I/O (`INV-01`), `RepoMapCompiler::compile` operates strictly over `WorkspaceFilesPort` and `ExecutionWorkspace`:
- **Bounded Traversal:** Queries `get_file_tree` up to `max_tree_depth = 3`, strips vendor and lock paths (`node_modules/`, `target/`, `dist/`, `vendor/`, `.git/`, `__pycache__/`, `.next/`, `*.lock`), and filters to source files (`.rs`, `.ts`, `.tsx`, `.py`, `.go`, `.js`).
- **Focus-Aware Deterministic Ranking:** Scores entrypoints (`lib.rs`, `main.rs`, `ports.rs`, `App.tsx`, `daemon_client.ts` `+75`; `mod.rs`, `index.ts` `+55`), boosts files matching the task's `focus_query` (`+180`), penalizes directory depth (`-12` per level), suppresses unmentioned test files on large trees, and breaks ties lexicographically (`ea.path.cmp(&eb.path)`) before truncating to `max_files = 12`.
- **Signature Extraction & Hard Cap:** Reads at most `max_file_bytes = 24_576` per file, extracts up to 6 public declarations via `StructuralExtractor::extract_rust_declarations` or language prefix parsers, and clips total output strictly at `max_output_chars = 1_800` (~450 tokens).

### 3.3 Eight-Step `ContextCompiler` (`platform/engine/src/context/pack/mod.rs`)
Candidate file reads pass through: (1) `PathSandbox` containment, (2) `StructuralExtractor`, (3) `AnchorRetriever` goal ranking, (4) `is_tainted` untrusted-input tagging, (5) `HashDeduplicator` SHA-256 chunk deduplication, (6) `ProgressiveCompactor` budget pruning, (7) `SecretRedactor` credential masking, and (8) immutable `sha256:` `context_digest` sealing.

---

## 4. Tool Output Observation Masking and CAS Spillover

Unbounded tool outputs (such as `cargo test` logs, DOM snapshots, or CSV dumps) can exhaust a 128k context window in a single turn. Custos decouples **human UI richness** from **model prompt compactness** in three ordered stages:

1. **Pre-Truncation UI Surface Projection (`SurfaceProjector`):** Before any output bytes are clipped for the LLM, `platform/engine/src/orchestration/surface_projector.rs` deterministically projects structured tool outputs (`present_ui`, `publish_artifact`, MCP `_meta.ui.resourceUri` apps, workspace diffs, and metrics) into `UiSurfaceEnvelope` records attached to `LiveRunSnapshot.ui_surfaces` (`SurfaceTaint::UntrustedData`). Even small 3B-7B local models render rich interactive artifacts in Desktop and Mobile without emitting raw HTML/JSX.
2. **Bounded Streaming Serialization (`LimitedWriter<W>`):** In `platform/engine/src/execution/runtime_port/writer.rs`, `LimitedWriter` wraps `std::io::Write` during tool output serialization (`loop_turn.rs`, default `64 KiB`). Bytes beyond `limit` set `capped = true` and are discarded on the fly without heap reallocation, followed by `truncate_to_char_boundary` to guarantee valid UTF-8.
3. **Content-Addressed Spillover (`FsArtifactStore`):** Full unclipped payloads and binary blobs are persisted once by SHA-256 digest in `FsArtifactStore` (`platform/storage/src/artifacts/filesystem.rs` under `~/.custos/artifacts`). The model observation receives only the bounded head/tail preview and the immutable `sha256:<digest>` handle for targeted follow-up inspection.

---

## 5. Progressive MCP Tool Disclosure

Connected MCP ecosystems easily expose 50-200 tools whose verbose JSON schemas would consume 15,000-40,000 input tokens on every turn. `apps/daemon/src/tool_executor/mcp_tool_search.rs` and `McpFederationHub` (`platform/integrations/src/protocols/mcp/federation.rs`) enforce progressive disclosure:

- **Schema Cache:** `McpFederationHub` caches upstream `list_tools` responses per namespace prefix for `TOOL_SCHEMA_CACHE_TTL = 300` seconds and sorts federated `prefix__tool` definitions deterministically so prompt prefixes never thrash.
- **Small-Setup Fast Path (`<= 12` Tools):** When `tools.len() <= MCP_PROGRESSIVE_DISCLOSURE_THRESHOLD` (`12`), `compile_mcp_tool_declarations` injects full function schemas directly, adding zero extra discovery turns.
- **Large-Hub Meta-Tool Collapse (`> 12` Tools):** Full schemas are replaced by two compact meta-tools:
  - `mcp_search_tools`: Embeds an inline index preview of up to `MAX_INDEX_SUMMARY_NAMES = 48` `server__tool` identifiers and scores queries across exact name (`+120`), substring (`+60`), server prefix (`+35`), tool token (`+40`), and description (`+10`), returning full JSON schemas for the top `MAX_SEARCH_RESULTS = 8` matches.
  - `mcp_call_tool`: Dispatches a discovered `server__tool` with typed `arguments`.

> [!WARNING]
> Progressive disclosure never weakens authority mediation. `unwrap_mcp_call_tool` unwraps `mcp_call_tool` into `(namespaced_tool_name, arguments)` *before* `is_mcp_mutation_tool` evaluation, `AuthorityEngine` permit issuance, and `OutboxRepository` logging. A mutating MCP tool invoked via `mcp_call_tool` faces the exact same `ExecutionPermit` and HITL gate as a direct tool call.

### 5.1 Measured Task Routing & Orchestration (`FastPathFilter` and Pareto `T0..T6`)

`platform/engine/src/orchestration/` eliminates wasted reasoning tokens before any multi-agent topology is launched:
- **Zero-Token `FastPathFilter`:** Direct capability commands and deterministic status queries bypass S2 LLM planning altogether.
- **`S1Scout` / `S1Judge` Calibration & Pareto Topology Selector (`T0..T6`):** Evaluates task complexity against real model pricing tables to select the Pareto-optimal execution topology (`T0` direct single-turn through `T5` parallel DAG and `T6` iterative `Coder <-> Reviewer` verification), tracked live via `DualLedgerSnapshot` (`dual_ledger.rs`).
- **Bounded `T6` Repair Loops & Quiet Patrols:** `room_guard.rs` enforces hard iteration ceilings on `T6` repair loops and Group Room `@mention` chains (`max 3 hops`), while background `LookAround` patrols run at `reasoning_effort = "low"` and short-circuit on `[[CUSTOS_QUIET]]`.

---

## 6. Idle Child-Process Reaper and Automatic GPU Lease Release

`apps/daemon/src/bootstrap/coordinators.rs` spawns a unified 60-second hibernation supervisor governed by the live SQLite setting `runtime.idle_hibernate_minutes` (default `10` minutes, clamped to `1..=10_080` minutes and editable at runtime via `v1.system.storage.quota.set`):

| Managed Runtime | Reaper Entrypoint | Hibernation & Resume Behavior |
| :--- | :--- | :--- |
| **Python Notebook Kernels** | `PythonKernelCoordinator::reap_idle_kernels(idle_ttl)` | Skips `KernelStatus::Busy` cells; interrupts idle Python workers and invokes `admission.release_lease(&lease_id)` to immediately free shared GPU/VRAM admission leases. Respawns lazily on the next cell execution. |
| **MCP Stdio Servers** | `McpFederationHub::reap_idle_connections(idle_ttl)` | Calls `CustosMcpClient::hibernate_if_idle`, terminating idle child stdio processes while keeping server registration and cached schemas intact for transparent cold-start on next call. |
| **Interactive PTY Sessions** | `TerminalCoordinator::reap_exited_and_idle(idle_ttl)` | Reaps exited shells and idle PTY file descriptors; Desktop `TerminalWorkbenchPane.tsx` spawns a PTY only upon explicit operator interaction. |
| **Local `llama.cpp` Models** | `LocalInference::evict_idle_models(idle_ttl)` | Unloads idle `LlamaCppBackend` GGUF weights and `llama-server` sidecars from unified memory or dedicated GPU VRAM (`SingleResident` policy by default on model switch when `active_requests == 0`, releasing `lease_id`; cleanly stopped on daemon `SIGINT`/`SIGTERM` shutdown). |
| **Native Child WebViews** | `BrowserRegistry` (`apps/desktop/native/src/browser.rs`) | Enforces an LRU cap on concurrent child `WKWebView`/`WebView2` instances and unmounts/hibernates idle heavy tabs (`OrcaTabbedContainer` `TabResidencyPolicy`). |
| **Live Replay Buffers** | `LiveRunStore::evict_expired()` | Frees completed in-memory run streaming rings once durable SQLite/CAS records are sealed. |

```mermaid
sequenceDiagram
    participant Tick as 60s Hibernation Supervisor
    participant Store as SqliteTaskStore (settings)
    participant Py as PythonKernelCoordinator
    participant GPU as GPU Admission Controller
    participant MCP as McpFederationHub

    Tick->>Store: spawn_blocking read runtime.idle_hibernate_minutes (default 10)
    Store-->>Tick: idle_ttl = 600s
    Tick->>Py: reap_idle_kernels(idle_ttl)
    Note over Py: Skip KernelStatus::Busy; drain kernels with last_used_at > 600s
    Py->>Py: worker.interrupt()
    Py->>GPU: release_lease(&active_lease_id)
    GPU-->>Py: Shared VRAM / compute slot freed
    Tick->>MCP: reap_idle_connections(idle_ttl)
    MCP->>MCP: CustosMcpClient::hibernate_if_idle(600s) -> terminate stdio child
    Note over Py,MCP: Next cell run or MCP tool call cold-spawns worker transparently
```

---

## 7. Copy-on-Write Git Worktrees and Bounded Storage Quotas

### 7.1 Conditional Copy-on-Write Worktrees (`room_isolation.rs`)
Custos never imposes Git worktrees on Copilot, Research, or Quant tasks (`AGENTS.md` Rule 1). Even inside Team Group Rooms (`apps/daemon/src/application/personas/room_isolation.rs`), `provision_room_bot_workspace` provisions a dedicated per-bot Git worktree (`~/.custos/worktrees/<repo>/room-<room>-<bot>-<task>` on branch `room/<room>/<bot>-<task>`) **only** when `concurrent_targets >= 2` and the target profile or workbench is `coding` (`engineering`), serializing creation behind `candidate_mutation` mutex and recording parent `WorkspaceLineage`. Solo turns reuse the primary bound workspace with zero filesystem duplication.

### 7.2 Dirty-Safe Storage Reaper and Storage Prune RPC
At bootstrap and on demand via `v1.system.storage.prune` (`MobileScopePolicy::Allowed`), `reap_stale_runtime_storage` (`apps/daemon/src/bootstrap/reaper.rs`) enforces three bounded quotas and returns a typed `RuntimeReapReport`:

```json
{
  "scratch_entries_removed": 4,
  "worktrees_reaped": 2,
  "dirty_worktrees_skipped": 1,
  "cas_bytes_reclaimed": 134217728
}
```

1. **CAS Artifact Quota (`storage.cas_quota_mb`, default `2048` MiB):** `FsArtifactStore::enforce_quota_bytes` evicts least-recently-used unpinned blobs across `~/.custos/artifacts` and `<profile>/cas`, with transactional `pin_count` decrement + unlink via `CasReferenceLedger` on session/task/artifact cascade deletion.
2. **Ephemeral Scratch TTL (`24` hours) & Incomplete Models:** `prune_stale_scratch_children` cleans stale directories under `~/.custos/runtime/scratch`, and the reaper sweeps abandoned `*.incomplete` model downloads past TTL.
3. **Clean-Only Worktree TTL (`storage.worktree_ttl_hours`, default `24` hours):** Both registered and orphaned directories up to depth 3 under `~/.custos/worktrees` (including candidate worktrees) are cross-checked against active owners and `git_ops::is_working_tree_clean`, running `git worktree prune` after removal. Dirty worktrees are preserved in `dirty_worktrees_skipped`.

Operators inspect and tune all three policy knobs (`cas_quota_mb`, `worktree_ttl_hours`, `idle_hibernate_minutes`) at runtime through `StorageManagementSection.tsx` backed by `v1.system.storage.quota.get` (`MobileScopePolicy::Allowed`) and `v1.system.storage.quota.set` (`MobileScopePolicy::OwnerOnly`).

---

## 8. Lazy Frontend Bundles and Modular Topic Hibernation

Efficiency extends into the React 19 Desktop Studio bundle (`apps/desktop/ui`):
- **On-Demand KaTeX Loading:** `ConversationMarkdown.tsx` declares `const LazyMathMarkdownView = React.lazy(() => import('./MathMarkdownView'))` and loads `katex.min.css`, `remark-math`, and `rehype-katex` (`trust: false`, `maxExpand: 1000`) exclusively when a message contains LaTeX math syntax.
- **1-Click Modular Topic Profiles:** `WorkbenchTopicOnboardingCard.tsx` exposes three live hibernation presets—`Minimal (Copilot Only)`, `Developer (Copilot + Coding)`, and `Full Suite (All 4 Topics)`—aligned with `DistributionPreset` (`platform/contracts/src/contributions/packages/mod.rs`). Toggling an unused domain off invokes `packages.disable`, immediately unregistering its `DomainPack` from `DomainPackRegistry`, shutting down associated Python/compute workers via `release_workbench_resources`, and removing its tool schemas from every subsequent LLM turn.

---

## 9. Honest Host Telemetry and Empirical Footprint Benchmarking

Custos forbids fabricated or zero-padded hardware gauges (`INV-11`):

- **Process-Tree & GPU Telemetry (`host_metrics.rs`):** `platform/integrations/src/host/telemetry/host_metrics.rs` (`SystemTelemetrySnapshot`, `ResourceMetrics`, `GpuTelemetry`, `GpuDeviceMetric`) measures the Custos process tree's actual CPU percentage, RSS bytes, listening ports, NVIDIA per-process VRAM where supported, and Apple Silicon unified GPU memory via `v1.system.metrics.resources`. Desktop `ResourceUsagePopover.tsx` renders timestamped, scope-labeled values and leaves unavailable sensors nullable rather than coercing unknown metrics to `0`.
- **Empirical Footprint Benchmark (`benchmark-footprint`):** Run `cargo run -p xtask -- benchmark-footprint` to execute `tests/e2e/tests/sade_r7_footprint_benchmark.rs` alongside per-workbench source and `.tar.gz` bundle byte accounting, verifying idle RAM, cold admission latency, and zero-leak workbench deactivation against reproducible assertions.

---

## 10. Runtime Efficiency Verification Commands

Operators and CI pipelines can audit every resource-governance subsystem headlessly without launching the GUI:

```bash
# 1. Verify single-RPC coalesced governance snapshot & real pricing catalog accounting
custos request v1.governance.snapshot

# 2. Inspect active CAS quota, worktree TTL, and idle hibernation settings
custos request v1.system.storage.quota.get

# 3. Tune idle child-process hibernation to 10 minutes & CAS quota to 2048 MiB
custos request v1.system.storage.quota.set --params '{
  "cas_quota_mb": 2048,
  "worktree_ttl_hours": 24,
  "idle_hibernate_minutes": 10
}'

# 4. Trigger dirty-safe storage, scratch, and clean-worktree reclamation
custos request v1.system.storage.prune --params '{}'

# 5. Execute the SADE R7 empirical footprint and cold-admission benchmark
cargo run -p xtask -- benchmark-footprint
```
