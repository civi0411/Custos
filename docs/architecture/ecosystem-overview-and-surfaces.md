# Custos Ecosystem Atlas and Multi-Surface Architecture

> [!IMPORTANT]
> This document synthesizes the end-to-end Custos Supervised Agent Development Environment (SADE): the concentric Ring 0-4 crate topology, the three non-negotiable execution pillars, the three spatial operator rooms, the four domain workbenches, and the five runtime and client surfaces. Normative invariants trace directly to [`../../Custos.md`](../../Custos.md) and [`../reference/system-invariants.md`](../reference/system-invariants.md).

---

## 1. The Supervised Agent Development Environment Paradigm

Custos is a local-first, evidence-bound, human-governed operating environment for autonomous agents. Rather than treating agent execution as an unconstrained chat loop with raw shell and network access, Custos separates reasoning from physical side effects inside a deterministic control plane.

Every subsystem in the ecosystem enforces three non-negotiable pillars:

1. **Task as a First-Class Durable Aggregate (`INV-06`):** Conversations and UI tabs are projections, never the unit of execution. Every unit of autonomous work is anchored to a `Task` (`platform/contracts/src/task/`) governed by an explicit `TaskContract`, monotonic optimistic-concurrency `Revision`, bounded `TokenBudget`, workspace lease, and crash-recoverable `ContinuationPacket`.
2. **Proposal != Decision != Effect (`INV-02`, `INV-03`, `INV-04`):** Models and external CLI harnesses have zero ambient authority. Every tool call or external mutation enters the control plane as an untrusted `ActionIntent` (proposal), is evaluated by `AuthorityEngine` against active `Scope` and `Grant` policies to mint a single-use cryptographic `ExecutionPermit` bound to the SHA-256 argument digest (decision), and is committed atomically to the single-writer SQLite `OutboxQueue` before producing an `ExecutionReceipt` (effect).
3. **Evidence-Backed Completion (`INV-05`):** No agent can self-certify completion. Advancing a `Task` to `TaskStatus::Succeeded` requires passing `CompletionGate` (`platform/engine/src/evidence/`), which evaluates independent `PackVerifier` oracles against immutable content-addressed artifacts stored in `FsArtifactStore` (`platform/storage/src/artifacts/`). Foreign-task or unverified claims are deterministically rejected.

---

## 2. Concentric Ring Architecture and Workspace Topology

The Rust monorepo comprises **19 Cargo workspace packages** (`Cargo.toml`, including `platform/continuity-core`) plus the TypeScript/React Desktop Studio (`apps/desktop/ui`), Mobile Companion (`apps/mobile`), and Documentation Website (`apps/website`). Dependencies flow strictly inward toward Ring 0, enforced continuously by `cargo run -p xtask -- check-boundaries`.

```mermaid
flowchart TD
    subgraph Ring4["Ring 4: Applications, Surfaces and Client SDK"]
        Desktop["Desktop Studio<br/>apps/desktop/{native,ui} (Tauri v2 + React 19)"]
        Mobile["Mobile Companion<br/>apps/mobile/{core,ui,app} (Clean OOP + Expo)"]
        CLI["Headless CLI<br/>apps/cli (custos)"]
        SDK["Rust Client SDK<br/>sdk/client-rust (custos-sdk)"]
        Cloud["Zero-Knowledge Cloud<br/>apps/cloud (custos-cloud)"]
        Daemon["Sole Composition Root<br/>apps/daemon (custos-daemon)"]
    end

    subgraph CrossRing["Cross-Ring Wire Contract"]
        Proto["Neutral Protocol Schemas<br/>sdk/protocol (custos-protocol)"]
    end

    subgraph Ring3["Ring 3: Sovereign Domain Workbenches"]
        WB_A["workbenches/assistant<br/>Copilot (Built-in)"]
        WB_C["workbenches/coding<br/>Coding (On-Demand)"]
        WB_R["workbenches/research<br/>Research (On-Demand)"]
        WB_Q["workbenches/quant<br/>Quant (On-Demand)"]
    end

    subgraph Ring2["Ring 2: Supervised Control Plane"]
        Engine["platform/engine (custos-engine)<br/>GovernedAgentLoop · AuthorityEngine · Pareto OI · CompletionGate"]
    end

    subgraph Ring1["Ring 1: Persistence and Perimeter Adapters"]
        Storage["platform/storage (custos-storage)<br/>Single-Writer SQLite WAL · Outbox · FsArtifactStore"]
        Integrations["platform/integrations (custos-integrations)<br/>LLM Codecs · Harnesses · Sandboxes · PTY · MCP · Compute"]
    end

    subgraph Ring0["Ring 0: Pure Domain Core"]
        Contracts["platform/contracts (custos-contracts)<br/>Zero-I/O Aggregates · State Machines · Port Traits"]
    end

    Desktop --> Proto
    Mobile --> Proto
    CLI --> SDK
    SDK --> Proto
    Cloud --> Proto
    Proto --> Daemon
    Daemon --> WB_A
    Daemon --> WB_C
    Daemon --> WB_R
    Daemon --> WB_Q
    Daemon --> Engine
    Daemon --> Integrations
    Daemon --> Storage
    WB_A --> Contracts
    WB_C --> Contracts
    WB_R --> Contracts
    WB_Q --> Contracts
    Engine --> Contracts
    Integrations --> Contracts
    Storage --> Contracts
```

### Complete 18-Package Cargo Workspace Registry

| Package | Path | Ring | Responsibility | Primary Invariant |
| :--- | :--- | :--- | :--- | :--- |
| `custos-contracts` | `platform/contracts` | Ring 0 | Pure domain entities, state machines, and hexagonal port traits | `INV-01` Zero I/O (`no tokio/rusqlite/reqwest/fs`) |
| `custos-storage` | `platform/storage` | Ring 1 | Single-writer SQLite WAL (`0001..0057`), Outbox, `FsArtifactStore` | `INV-07` Single-writer connection pool |
| `custos-integrations` | `platform/integrations` | Ring 1 | LLM codecs, `LlamaCppBackend`, CLI harnesses, OS sandboxes, PTY, MCP, GPU relays | `INV-12` Process-group isolation (`ProcessDropGuard`) |
| `custos-engine` | `platform/engine` | Ring 2 | `GovernedAgentLoop`, `AuthorityEngine`, S1/S2 OI, `CompletionGate`, `DomainPackRegistry` | Zero direct dependency on `custos-workbench-*` |
| `custos-workbench-assistant` | `workbenches/assistant` | Ring 3 | Built-in Copilot drafts, Outbox lifecycle, standing grants, automations | 5-part workbench symmetry |
| `custos-workbench-coding` | `workbenches/coding` | Ring 3 | Git worktree orchestration, diff synthesis, patch bundles, test verifiers | Scoped worktree write isolation |
| `custos-workbench-research` | `workbenches/research` | Ring 3 | DOI/arXiv lookup, `ResearchClaim` passage anchors, 4-step ALCE verifier | Saga rollback on batch synthesis failure |
| `custos-workbench-quant` | `workbenches/quant` | Ring 3 | `PublicMarketFeedPort`, walk-forward backtests, PBO, `DeflatedSharpeVerifier` | `INV-11` Real-Data (no simulated outputs) market data & paper/live gate |
| `custos-protocol` | `sdk/protocol` | Cross-Ring | `ApiRequest`, `ApiResponse`, `CommandEnvelope`, `EventEnvelope`, `MethodSpec` | Transport-neutral serde wire contracts |
| `custos-sdk` | `sdk/client-rust` | Ring 4 | `LocalApiClient`, `ProfileResolver`, TCP/HTTP/`ProcessTransport` transports | Zero direct SQLite access |
| `custos-daemon` | `apps/daemon` | Ring 4 | Sole composition root, Local API server, reapers, blackboard, LAN/QR pairing | Thin transport; all writes emit domain events |
| `custos-app-cli` | `apps/cli` | Ring 4 | Pure-Rust headless `custos` terminal binary for operators and CI agents | Pure RPC via `custos-sdk` (zero Tauri deps) |
| `custos-cloud` | `apps/cloud` | Ring 4 | 1-binary, 4-role (`relay`, `push`, `webhook`, `policy`) Zero-Knowledge Cloud | Zero plaintext payload or credential storage |
| `custos-app-desktop` | `apps/desktop/native` | Ring 4 | Thin Tauri v2 native window host and deep-link bridge | Zero domain business logic in host wrapper |
| `custos-tests-contract` | `tests/contract` | Verification | Wire compatibility, schema migration resilience, and boundary tests | Offline deterministic execution |
| `custos-tests-e2e` | `tests/e2e` | Verification | Golden acceptance suites (`G01..G07`) and SADE R7 footprint benchmarks | Real disk/SQLite verification |
| `custos-testkit` | `tests/testkit` | Verification | Deterministic fixtures and isolated harness builders | Guarded behind test targets |
| `xtask` | `xtask` | Tooling | Layering checks, kernel-leak scanner, pack packager, `<= 600` LOC gate | Automated CI failure on boundary drift |

---

## 3. Three Spatial Operator Rooms

Desktop Studio organizes human-agent interaction into three dedicated spatial rooms rather than crowding deep work, multi-agent delegation, and security auditing into one screen:

| Spatial Room | Route | Cognitive Mode | Primary UI Surfaces and Daemon Backing |
| :--- | :--- | :--- | :--- |
| **Work** | `/studio` | Deep single-operator execution within an active Project -> Workspace -> Worktree scope | `OrcaTabbedContainer` split panes, Universal Chat Intelligence (`IntelligenceTurnView`), active Workbench tabs (`TabQuickLaunchMenu`), and shared `RightSidebar` (`CodingDockPanel`, `ResearchDockPanel`, `OperationalDockPanels`). |
| **Team** | `/bots` | Asynchronous multi-agent command across the singleton `Boss` and specialist `Bots` | `BotRoomChat`, `BossIntelligenceStrip`, `BotDelegationCluster`, `BlackboardAndWorktreeMatrix`, and `BotApprovalDock`, backed by migrations `0053..0057`, `DualLedgerSnapshot` (`T0..T6`), `blackboard.rs`, and automatic CoW Git worktrees (`room_isolation.rs`). |
| **Supervision** | `/dashboard` | Fleet-wide authority triage, telemetry waterfall auditing, and budget governance | Zero-polling `GovernanceContext` hydrated by `v1.governance.snapshot` (`governance.rs`), `StepSpan` execution waterfalls, pending HITL permission hooks (`triage_resume.rs`), Outbox dispatch queue, memory proposals, and storage/VRAM quotas. |

> [!NOTE]
> Both **Work (`/studio`)** and **Team (`/bots`)** share the exact same Chat Intelligence rendering pipeline (`apps/desktop/ui/src/components/chat/intelligence/`) wrapped inside `SecuritySurface` and `ErrorBoundary`, ensuring tool cards, diff previews, MCP sandboxed widgets (`McpAppSandboxFrame`), and inline approval gates behave identically across solo and multi-agent turns.

---

## 4. Four Sovereign On-Demand Workbenches

Custos ships **Copilot** (`assistant`) as the always-available base shell (`PackageState::Builtin`) and delivers **Coding**, **Research**, and **Quant** as modular Ring 3 workbenches (`workbenches/*`). Each workbench follows a symmetrical 5-part directory contract (`manifest/`, `migrations/`, `recipes/`, `schemas/`, `src/`) and contributes domain schemas, `WorkbenchJob` workflows, `WorkerRole` subagents, `PackVerifier` completion oracles, and lazy UI panes without leaking domain tables into Ring 0 or Ring 2.

| Workbench (`ComponentId`) | Activation State | Core Domain Entities | Required Capabilities | Verification Oracles (`CompletionGate`) |
| :--- | :--- | :--- | :--- | :--- |
| **Copilot** (`assistant`) | Built-in (`Builtin`) | `AssistantDraft`, `OutboxEntry`, standing `Grant`, personal memory proposals, cron jobs | `documents`, `credentials`, `mcp` | Outbox digest match, receipt verification, memory schema validation |
| **Coding** (`coding`) | On-Demand (`Installed` / `Disabled`) | `ExecutionWorkspace` (Git worktree), `WorkspaceDiffSummary`, candidate worktree races, `PatchBundle` | `workspace`, `terminal`, `mcp` | Compiler/linter exit status, test suite oracle, clean diff digest binding |
| **Research** (`research`) | On-Demand (`Installed` / `Disabled`) | `LiteratureMetadata` (DOI/arXiv), `ResearchClaim`, passage anchors, `NotebookCell`, `ResearchSynthesisProposal` | `notebook`, `documents`, `compute` | 4-step ALCE citation grounding verifier, reproducible cell execution lineage |
| **Quant** (`quant`) | On-Demand (`Installed` / `Disabled`) | `PublicMarketFeedBatch`, strategy definitions, walk-forward grids, tearsheets, paper/live orders | `notebook`, `compute` | `LookaheadBiasChecker`, `DeflatedSharpeVerifier`, Probability of Backtest Overfitting (`v1.quant.pbo.compute`) |

When an optional workbench is hibernated via `packages.disable` or `WorkbenchTopicOnboardingCard`, `custos-daemon` unregisters its `DomainPack` from `DomainPackRegistry`, stops idle Python or PTY workers, and omits its domain tool schemas from model prompts—reducing both RAM overhead and per-turn prompt token footprint to zero while preserving historical SQLite rows and CAS artifacts.

### 4.1 Two-Tier Autonomous Team: Singleton Boss, Specialist Bots, Rooms, and Blackboard

Multi-agent orchestration in **Team (`/bots`)** avoids peer-to-peer swarm chaos by enforcing a two-tier hierarchy (`0053_boss_and_bots.sql`, `0055_persona_room_interactions.sql`, `0056_persona_room_handoff.sql`):

- **Tier 1 — Singleton `Boss` (`role_tier = "boss"`):** The executive orchestrator (`apps/daemon/src/tool_executor/boss_delegation/`) holding exclusive access to `delegate_to_bot`, `spawn_worker`, `spawn_candidate_race`, `list_team_bots`, and `run_verifier`.
- **Tier 2 — On-Demand Specialist `Bots` (`role_tier = "bot"`):** Domain specialists bound strictly to **installed and enabled Workbenches** (hibernating a workbench suspends dispatch to its bots).
- **Opt-In `@mention` Group `Rooms` (`max 3 hops`):** Rooms route human `@mention` turns (`GroupMentionParser`) and opt-in bot-to-bot handoffs (`allow_bot_handoff = true`) capped at **`max 3 hops`** (`max_handoff_depth` in `room_guard.rs`) with bounded `T6` `Coder <-> Reviewer` repair cycles.
- **Typed Shared Artifact Blackboard & CoW Git Worktrees:** Bots exchange typed artifacts (`v1.blackboard.artifacts.{list,publish}` in `blackboard.rs`) instead of raw chat dumps, while concurrent Coding bots automatically receive isolated Copy-on-Write (CoW) Git worktrees (`room_isolation.rs`).

---

## 5. Five Runtime and Client Surfaces

All client surfaces act as untrusted or scope-bounded projections over `custos-daemon` via the **Custos Local API** (`sdk/protocol`). No client surface opens SQLite directly or bypasses `TrustedKernel`.

### 5.1 `custos-daemon` (Sole Composition Root)
`apps/daemon` owns process bootstrap (`apps/daemon/src/bootstrap/`), binds hexagonal adapters (`LocalWorkspaceFilesAdapter`, `HttpLiteratureLookupAdapter`, `HttpOhlcvFeedClient`, `NativePtyDriver`, `LocalPythonDriver`), runs single-writer SQLite WAL persistence, and exposes three transport bindings over the same `LocalApiDispatcher`:
- **Local HTTP + SSE:** `POST /api/rpc` for JSON-RPC commands, `GET /api/events/global` and `GET /api/events` for cursor-resumable `EventEnvelope` streams, and `GET /api/health` for readiness probes.
- **Authenticated Loopback TCP:** Line-delimited JSON-RPC guarded by `CUSTOS_IPC_TOKEN` (`_ipc_token`) and per-profile port discovery via `ProfileResolver`.
- **Child Stdio-JSONL:** Ephemeral parent-bound transport used by `ProcessTransport` in deterministic automated tests and embedded SDK workflows.

### 5.2 Desktop Studio (`apps/desktop/{native,ui}`)
The primary operator workstation pairs a minimal Tauri v2 native shell (`custos-app-desktop`) with a React 19, TypeScript, and Tailwind CSS v4 frontend styled in Graphite JetBlack tokens. Components are prohibited by `xtask` (`check_ui_facade_encapsulation`) from invoking raw `daemonClient.request` calls; all traffic flows through typed facades (`daemon_client.ts`, `shared_capabilities_client.ts`, and `workbenches/{assistant,coding,models,quant,remote,research}_client.ts`) backed by declarative `transport.ts` read/mutation classification.

### 5.3 Mobile Spatial Companion (`apps/mobile/{core,ui,app}`)
Designed for out-of-band human supervision on iOS, Android, and mobile web, `apps/mobile` mirrors Desktop's separation of concerns:
- **`apps/mobile/native/core/`:** Zero-React TypeScript Clean Architecture (`MobileCoreContainer`) orchestrating domain services (`PairingService`, `GuardService`, `PersonaService`, `WorkspaceService`, `TerminalAndOpsService`, `SetupAndSettingsService`) over `CustosDirectRpcTransport`.
- **Pairing & Least-Privilege Scope:** Pairs via zero-dependency ISO/IEC 18004 QR SVG (`pairing_qr.rs`, `v1.pairing.exchange`) over runtime-togglable LAN Wi-Fi (`pairing_lan.rs`) or `custos-cloud` relay. Every incoming mobile RPC is filtered against `METHOD_SPECS` (`sdk/protocol/src/local_api/method_specs.rs`): mobile callers can batch-resolve HITL items (`v1.personas.items.batch_resolve`), stream PTY sessions, inspect diffs, and trigger `v1.quant.kill_switch` (`MobileScopePolicy::Allowed`), whereas administrative mutations such as `v1.authority.grants.create`, `v1.quant.orders.approve`, and `v1.workspace.files.delete` are hard-blocked (`MobileScopePolicy::OwnerOnly`).

### 5.4 `custos` Headless CLI and `custos-sdk` (`apps/cli`, `sdk/client-rust`)
`custos` provides full headless parity for SSH sessions, CI pipelines, and outer supervisor agents (`custos tasks`, `custos supervision`, `custos worktrees`, `custos browser`, `custos memory`, `custos mcp`, `custos outbox`, `custos automation`, and `custos request`). Underneath, `custos-sdk` exposes `ProfileResolver` and `ensure_daemon_client_async` to auto-discover or cold-spawn a profile-isolated `custos-daemon` within a 30-second readiness window without leaving zombie processes.

### 5.5 `custos-cloud` Zero-Knowledge Relay (`apps/cloud`)
`custos-cloud` is an optional, self-hostable 1-binary server partitioned into four isolated roles (`CloudRole`: `relay`, `push`, `webhook`, `policy`) inside `CloudRuntime`:
- **Encrypted WebSocket Splice (`relay`):** Bridges `GET /ws/host` and `GET /ws/mobile` across NAT boundaries through explicit `SpliceState` transitions (`PreAuthAdmitted` -> `CredentialLeaseReserved` -> spliced ciphertext frames) without terminating end-to-end session encryption.
- **Zero-PII Push Gateway (`push`):** Delivers `ZeroPiiPushCommand` (`device_id`, `PushCategory`, `badge_count`) via `POST /v1/push` so mobile devices wake to fetch details over the encrypted tunnel—never leaking task titles, file paths, or prompts to APNs/FCM.
- **Deduplicated Webhook Wake Router (`webhook`):** Queues external event triggers (`WebhookWakeSignal` keyed by `host_id`, `workbench_id`, `source`, `event_key`) for sleeping or behind-NAT hosts.

---

## 6. Cross-Surface Task Continuity

Because `Task`, `Session`, `ExecutionPermit`, `OutboxEntry`, and `EventEnvelope` live exclusively in `custos-daemon`, an operator can start work on one surface, supervise from a second, and verify from a third without state drift or implicit privilege escalation.

```mermaid
sequenceDiagram
    participant Desk as Desktop Studio (/studio & /bots)
    participant Daemon as custos-daemon (TrustedKernel)
    participant Cloud as custos-cloud (Relay + Zero-PII Push)
    participant Mob as Mobile Companion (CallerScope::Mobile)
    participant CLI as custos Headless CLI

    Desk->>Daemon: POST /api/rpc (v1.tasks.create + Boss delegate_to_bot)
    Daemon->>Daemon: Provision CoW Git worktree + start GovernedAgentLoop
    Daemon-->>Desk: SSE EventEnvelope (cursor=41, run.started)
    Daemon->>Daemon: Bot proposes high-risk ActionIntent -> Hook Pending
    Daemon->>Cloud: POST /v1/push (ZeroPiiPushCommand: PermitApproval, badge=1)
    Cloud-->>Mob: Silent/Badge Wake Notification (Zero PII)
    Mob->>Cloud: Encrypted WS RPC (v1.governance.snapshot)
    Cloud->>Daemon: Forward RPC over /ws/host splice
    Daemon-->>Mob: Coalesced pending_hooks + bot_escalations
    Mob->>Daemon: v1.personas.items.batch_resolve (MobileScopePolicy::Allowed)
    Daemon->>Daemon: Mint single-use ExecutionPermit -> Outbox -> Receipt
    Daemon->>Daemon: Run PackVerifier -> CompletionGate -> TaskStatus::Succeeded
    Daemon-->>Desk: SSE EventEnvelope (cursor=48, task.succeeded)
    CLI->>Daemon: custos supervision inspect <run_id>
    Daemon-->>CLI: Full StepSpan waterfall + EvidenceRecord SHA-256 digests
```

### Cross-Surface Continuity Guarantees

| Guarantee | Mechanism |
| :--- | :--- |
| **Zero Reconnect Polling** | Every surface tracks its last seen `EventEnvelope.cursor` and resumes `/api/events/global` seamlessly after sleep or network handoff. |
| **Zero Privilege Bleed** | Switching workbenches in Desktop or reconnecting via Mobile never widens `TaskContract` grants; `AuthorityEngine` and `MobileScopePolicy` evaluate every command independently. |
| **Single-Writer Convergence** | Desktop facades, Mobile services, and CLI subcommands serialize mutations through `CommandEnvelope` (`command_id`, `expected_revision`) into the single-writer SQLite ledger. |

---

## 7. Storage Partitioning and Canonical Schema Lineage

Custos enforces strict schema isolation between the **Ring 1 Platform Control Plane** (`platform/storage/migrations/0001..0057`) and **Ring 3 Domain Workbenches** (`workbenches/{assistant,coding,research,quant}/migrations/`):

| Schema Tier | Migration Scope | Canonical Tables & Aggregates | Boundary Gate |
| :--- | :--- | :--- | :--- |
| **Core Task & Ledger** | `platform/storage/migrations/0001..0049` | `tasks`, `runs`, `worker_runs`, `sessions`, `grants`, `permits`, `outbox_entries`, `evidence_records`, `workspaces` | Single-writer `StoragePool` (`INV-07`); crash-recovered via `ReconciliationPass`. |
| **Personas, Pairing & Team** | `platform/storage/migrations/0050..0057` | `personas` (`role_tier`, `autonomy_level`, `default_topology`), `mobile_pairings`, `persona_rooms` (`allow_bot_handoff`, `max_handoff_depth`), `persona_room_messages`, `persona_pending_payloads` | Scales multi-agent Team (`/bots`) and Mobile HITL triage without workbench coupling. |
| **Copilot Domain** | `workbenches/assistant/migrations/` | `assistant_drafts`, personal facts, contact book entries, standing automation schedules | Guarded by `xtask check-boundaries` against leaking into `platform/storage`. |
| **Coding Domain** | `workbenches/coding/migrations/` | Candidate race records, patch bundle metadata, worktree verification summaries | Scoped to `WorkspaceKind::Git` and `WorkspaceLineage`. |
| **Research Domain** | `workbenches/research/migrations/` | Research studies, `literature_sources`, `research_claims`, passage anchors, `notebook_cells`, `synthesis_proposals` | Isolated from core DB; binary/large artifacts stored by SHA-256 in `FsArtifactStore`. |
| **Quant Domain** | `workbenches/quant/migrations/` | OHLCV market bars, strategy specs, walk-forward grids, tearsheets, task-scoped paper/live positions and orders | Enforces `INV-11` Real-Data (no simulated outputs) provenance and Task-owned position uniqueness. |

---

## 8. Ecosystem Verification and Six-Stage Quality Gate

Every change across the 19 Cargo crates, Desktop Studio, and Mobile Companion is validated through the single deterministic quality gate command `cargo run -p xtask -- gate` (`xtask/src/main.rs`):

1. **Stage 1 — Workbench and Capability Manifest Invariants (`validate-packs`):** Verifies every `workbenches/*/manifest/manifest.json` against exported Ring 1 capability modules (`platform/integrations/src/`) and confirms domain migration directories exist.
2. **Stage 2 — Desktop Studio Typecheck and Production Bundle:** Runs `npm --prefix apps/desktop/ui run build` (strict TypeScript + Vite production build).
3. **Stage 3 — Mobile Companion Build, Unit Tests and Smoke Suite:** Runs `npm --prefix apps/mobile/ui run build`, `npm --prefix apps/mobile/ui test`, and `node tests/mobile/mobile-smoke.mjs`.
4. **Stage 4 — Deterministic Canvas and Catalog Smoke Suites:** Executes `tests/desktop/canvas-smoke.mjs`, `tests/desktop/model-catalog-smoke.mjs`, and `xtask/scripts/checks-smoke.mjs`.
5. **Stage 5 — Architectural Boundaries, Layering and Contract Suites (`check-boundaries`):** Enforces inward Ring 0-4 dependencies (`check_deps.sh`, `check_layering.sh`), naming rules (`check_naming.sh`), zero kernel-workbench leaks, 100% UI facade encapsulation, the `<= 600` LOC source ceiling, and offline contract tests (`custos-testkit`, `custos-tests-contract`).
6. **Stage 6 — Full Workspace Offline Compilation:** Runs `cargo check --workspace --all-targets --offline` across all 18 Rust packages.
