# Monorepo Topology, Crate Boundaries & Physical Codebase Catalog

[Điều phối nhiều harness, kiểm chứng kết quả và thiết kế song song theo từng workbench](../architecture/parallel-agent-workbenches.md).

[Đối chiếu source, đường thực thi và kiểm thử kiến trúc](custos-source-audit-and-refactor.md)

[Bản đồ owner Git và GitHub](custos-master-plan.md#git-providers) nối SDK, daemon, workspace integrations, Git Ship, storage, webhook và UI.

Đối chiếu các owner đang có với lịch sử thao tác, thread, relay và host tại [Custos Master Plan](custos-master-plan.md).

> **Classification:** Definitive Monorepo Physical Catalog & Architecture Map 
> **Source of Truth:** Authoritatively governed by [Custos Master Specification](../../Custos.md). 
> **Documentation Triad:** Synchronized with [`../../Custos.md`](../../Custos.md), [`../architecture/README.md`](../architecture/README.md), and [`../architecture/ecosystem-overview-and-surfaces.md`](../architecture/ecosystem-overview-and-surfaces.md).

The [unified Custos architecture](../architecture/custos-unified-architecture.md) maps the checkout, runtime, context compiler, artifact publication and workbench data seams to their current owners and refactor gates.

Current integrity-fix ownership: `apps/daemon/src/bootstrap/reaper.rs` gates every CAS root on complete pin reads; `platform/storage/src/repositories/shared_capabilities/artifacts.rs` and `platform/storage/src/repositories/sovereign_spine.rs` own strict pin queries; [`artifact_versions_append.rs`](../../platform/storage/src/repositories/artifact_versions_append.rs) (67 lines) adds `SovereignSpineRepository::append_artifact_version`, which atomically allocates an immutable version and its lineage pin, while `artifact_versions.rs` (554 lines) owns version reads, scoped queries, and strict direct insert; `workbenches/quant/src/services/sweep.rs` owns validation-only metrics plus content-addressed candidate/dataset/split fencing for pinned evaluation; `platform/engine/src/orchestration/task_runtime/execution/candidate_race.rs` owns pre-dispatch workspace and oracle handling. The [unified implementation plan](custos-implementation-plan.md) tracks the implementation sequence, source-level findings, and acceptance criteria.

The daemon routes authenticated Gateway and MCP calls into the same command ledger. Startup reconciliation retains uncertain command IDs. Storage owns CAS intent renewal and the workspace check on artifact append. Workflow telemetry verifies requested workspace scope against the Core run record. The Git adapter locates Ship commits using local refs and reflogs.

The [model execution lane](../../platform/engine/src/orchestration/task_runtime/execution/model.rs) and [native execution lane](../../platform/engine/src/orchestration/task_runtime/execution/native.rs) record context fingerprints at their adapter boundaries. The [Research handoff handler](../../apps/daemon/src/application/research/reviews/handoff.rs) resumes tasks from Core metadata across Research and Core reopen, and returns stable task IDs with `reconciliation_state` if a proposal changes before settlement. The [artifact publication tool](../../apps/daemon/src/tool_executor/publish_artifact.rs) resolves workspace-specific artifact IDs when a name is already owned by another workspace.



---

## 1. System Invariants & Architectural Rings

Custos is structured as a **Topic-Driven Monorepo** organized into four concentric architectural rings with strict inward dependency flow:

```
[ Ring 4: Applications & SDK ]
 apps/daemon, apps/cli, apps/desktop, sdk/client-rust
 
 
[ Ring 3: Vertical Workbenches ]
 workbenches/assistant, coding, quant, research
 
 
[ Ring 2: Platform Engine ]
 platform/engine (Governed loop, S1/S2 OI, verifiers)
 
 
[ Ring 1: Storage & Integrations ]
 platform/storage (SQLite WAL), platform/integrations (models, adapters)
 
 
[ Ring 0: Contracts & Pure Domain ]
 platform/contracts (Zero-I/O domain entities, traits, port interfaces)
```

### Inviolable Architectural Invariants

1. **INV-01 (Zero-I/O Domain Invariant):** `platform/contracts` (`custos-contracts`) has 0 I/O dependencies (no `tokio`, no `rusqlite`, no `reqwest`, no `std::fs`).
2. **INV-07 (Single-Writer SQLite WAL):** `platform/storage` (`custos-storage`) manages single-writer connection pooling with dedicated multi-reader pools to prevent WAL starvation and database contention.
3. **INV-11 (Real-Data (no simulated outputs) in Production):** Production paths execute genuine logic. Mocks and synthetic stubs are restricted to `#[cfg(any(test, feature = "test-support"))]`.
4. **INV-12 (Process Group & Zombie Elimination):** Subprocesses spawned by harnesses or sandboxes in `platform/integrations` mandate `setpgid(0)` and are terminated cleanly via `SIGKILL` on `-pid` upon drop.
5. **Thin Daemon Composition:** `apps/daemon` serves strictly as the Sole Composition Root and thin Local API transport adapter; domain-specific business logic is isolated within vertical workbenches.

---

## 2. Monorepo Crate Registry (19 Workspace Packages)

The workspace manifest (`Cargo.toml`) defines 19 workspace packages:

| Package Name | Physical Path | Ring | Architectural Role | Key Invariants |
|---|---|---|---|---|
| `custos-contracts` | `platform/contracts` | Ring 0 | Pure domain entities, port traits, event schemas | Zero-I/O, deterministic math, no async |
| `custos-continuity-core` | `platform/continuity-core` | Ring 0 | Pure continuity primitives, `SecretGate`, crypto envelopes | Zero transitive I/O, DB, or HTTP crates |
| `custos-storage` | `platform/storage` | Ring 1 | SQLite WAL persistence, partition engine, Outbox, CAS | Single-writer connection pool |
| `custos-integrations`| `platform/integrations`| Ring 1 | Model providers, sandbox, harnesses, compute relays | Process group isolation, secure credentials |
| `custos-engine` | `platform/engine` | Ring 2 | Task execution loop, S1/S2 OI, Completion Gate | Budgeted execution, verifier isolation |
| `custos-workbench-assistant` | `workbenches/assistant` | Ring 3 | Assistant drafts, contact books, outbox actions | Workbench isolation, 5-part layout |
| `custos-workbench-coding` | `workbenches/coding` | Ring 3 | Code editing, AST parsing, Git worktree isolation | Git worktree sandboxing, test verifiers |
| `custos-workbench-quant` | `workbenches/quant` | Ring 3 | Financial models, backtest engine, order execution | Real-Data (no simulated outputs) market data, Sharpe verifiers |
| `custos-workbench-research` | `workbenches/research` | Ring 3 | Claim synthesis, passage anchors, ALCE verifiers | Compensating saga rollback in batch creation |
| `custos-daemon` | `apps/daemon` | Ring 4 | Sole server composition root, Local API dispatcher | Thin transport, no direct SQLite mutations |
| `custos-app-cli` | `apps/cli` | Ring 4 | Pure Rust headless terminal CLI | Communicates strictly via `custos-sdk` RPC |
| `custos-cloud` | `apps/cloud` | Ring 4 | Zero-knowledge WebSocket relay, Zero-PII push, webhook wake | 1-binary 4-role isolation, zero plaintext storage |
| `custos-app-desktop` | `apps/desktop/native` | Ring 4 | Thin Tauri v2 native desktop wrapper | Zero business logic, thin host |
| `custos-protocol` | `sdk/protocol` | Cross-Ring | Wire protocol envelopes, RPC methods, DTO schemas | Transport-neutral, Serde symmetric |
| `custos-sdk` | `sdk/client-rust` | Ring 4 | Typed Rust client over Local API transport | Reusable client library |
| `custos-tests-contract` | `tests/contract` | Test | Invariant and contract validation test suites | Automated compile and runtime checks |
| `custos-tests-e2e` | `tests/e2e` | Test | End-to-end integration workflows | Full daemon lifecycle validation |
| `custos-testkit` | `tests/testkit` | Test | Test harnesses, factories, and assertion tools | Isolated test helpers |
| `xtask` | `xtask` | Tooling | Quality gate automation, boundary checks | Automated CI verification runner |

---

## 3. Subsystem Physical Layout & Module Inventory

### 3.1. `platform/contracts` (`custos-contracts`) — Ring 0

The foundational layer defining all domain aggregates, value objects, and abstract ports.

| Module | Source Path | Architectural Responsibility | Key Structs / Traits |
|---|---|---|---|
| `authority` | `platform/contracts/src/authority/` | Action intents, capability grants, execution permits | `ActionIntent`, `ExecutionPermit`, `Scope`, `Grant` |
| `context` | `platform/contracts/src/context/` | Context compilation contracts, token budgets | `ContextPack`, `ContextReceipt`, `TokenBudget` |
| `contributions`| `platform/contracts/src/contributions/`| Dynamic module and skill contribution metadata | `ContributionManifest`, `SkillDescriptor` |
| `conversation` | `platform/contracts/src/conversation/` | Session identities, turn models, messages | `SessionId`, `ConversationTurn`, `UserMessage` |
| `evidence` | `platform/contracts/src/evidence/` | Verification records, criteria evaluation, CAS hashes | `EvidenceRecord`, `CriterionStatus`, `CasHash` |
| `execution` | `platform/contracts/src/execution/` | Runtime ports, compute recipes, telemetry contracts | `AgentRuntimePort`, `ModelPort`, `ComputePort` |
| `identity` | `platform/contracts/src/identity/` | Actor attribution, signing keys, provenance | `ActorId`, `ProvenanceRecord` |
| `inference` | `platform/contracts/src/inference/` | Inference requests, streaming events, usage tracking | `ProviderRequest`, `ProviderEvent`, `UsageReceipt` |
| `resources` | `platform/contracts/src/resources/` | Unified Resource References (URR), workspaces, workspace file CRUD and repository search port | `ResourceRef`, `WorkspaceId`, `ExecutionWorkspace`, `WorkspaceFilesPort` |
| `task` | `platform/contracts/src/task/` | Task aggregate root, state machine, revisions | `Task`, `TaskContract`, `TaskStatus`, `Revision` |

### 3.2. `platform/storage` (`custos-storage`) — Ring 1

Durable relational persistence backed by SQLite WAL with dynamic database partitioning.

| Module | Source Path | Architectural Responsibility | Key Structs / Traits |
|---|---|---|---|
| `connection` | `platform/storage/src/connection/` | Connection pooling (single-writer / multi-reader) | `StoragePool`, `SingleWriterConnection` |
| `store` | `platform/storage/src/store/` | SQLite transaction orchestration, schema migrations | `SqliteStore`, `MigrationRunner` |
| `repositories`| `platform/storage/src/repositories/`| Specialized entity repositories | `TaskRepository`, `SessionRepository`, `EvidenceRepository` |
| `artifacts` | `platform/storage/src/artifacts/` | Content-addressed storage (CAS) file manager | `CasArtifactStore`, `ArtifactMetadata` |
| `transactions`| `platform/storage/src/transactions/`| Transactional Outbox pattern engine | `OutboxQueue`, `OutboxMessage` |
| `recovery` | `platform/storage/src/recovery/` | Crash reconciliation and state recovery | `ReconciliationPass`, `CrashRecoveryEngine` |

### 3.3. `platform/integrations` (`custos-integrations`) — Ring 1

External provider adapters, execution sandboxes, and hardware compute bridges.

| Module | Source Path | Architectural Responsibility | Key Structs / Traits |
|---|---|---|---|
| `models` | `platform/integrations/src/models/` | Cloud LLM provider codecs (OpenAI, Anthropic, Gemini, Groq, DeepSeek) & local `llama.cpp` | `OpenAiCodec`, `AnthropicCodec`, `LlamaCppBackend` |
| `harnesses` | `platform/integrations/src/harnesses/`| CLI agent supervisors (Claude Code, Codex, OpenCode) | `ClaudeCodeHarness`, `CodexHarness`, `OpenCodeHarness` |
| `sandbox` | `platform/integrations/src/sandbox/` | OS sandbox enforcement (macOS Seatbelt, Linux Bubblewrap) | `SeatbeltProfile`, `BubblewrapSandbox`, `ProcessDropGuard` |
| `protocols` | `platform/integrations/src/protocols/`| External protocol and public market feed adapters (MCP Federation, A2A Agent Cards, public OHLCV feed client in `protocols/ohlcv_feed.rs`) | `McpClientAdapter`, `A2aCardRouter`, `HttpOhlcvFeedClient`, `FetchedOhlcvBatch` |
| `compute` | `platform/integrations/src/compute/` | Accelerator relays (Google Colab, Kaggle, SSH GPU fleet) | `ColabRelay`, `KaggleRelay`, `SshGpuFleetAdapter` |
| `host::telemetry` | `platform/integrations/src/host/telemetry/host_metrics.rs` | Custos process-tree CPU/RSS, listening ports, NVIDIA per-process VRAM when available, Apple Silicon system-wide GPU/shared memory; unknown measurements remain nullable | `SystemTelemetrySnapshot`, `ResourceMetrics`, `GpuTelemetry`, `GpuDeviceMetric` |
| `credentials`| `platform/integrations/src/credentials/`| Credential storage, environment variable resolvers | `CredentialVault`, `ApiKeyResolver` |
| `filesystem` | `platform/integrations/src/filesystem/` | Safe filesystem operations, workspace file CRUD/search (`filesystem/workspace/files/`), and Git worktree provisioning | `WorktreeManager`, `SafeFileSystem`, `LocalWorkspaceFilesAdapter` |
| `terminal` | `platform/integrations/src/terminal/` | PTY driver and interactive terminal process handling | `PtySessionManager`, `PtyStream` |
| `notebook` | `platform/integrations/src/notebook/` | Scoped Jupyter Python kernel execution | `JupyterKernelAdapter`, `CellOutputBuffer` |

### 3.4. `platform/engine` (`custos-engine`) — Ring 2

Supervised execution loop, cognitive coordination, task scheduling, and verification.

| Module | Source Path | Architectural Responsibility | Key Structs / Traits |
|---|---|---|---|
| `execution` | `platform/engine/src/execution/` | Governed agent loop, step mediation, budget checks | `GovernedAgentLoop`, `StepExecutionPlan` |
| `orchestration`| `platform/engine/src/orchestration/`| S1 FastPathFilter, S2 Replanner, Pareto OI Selector, T0–T6 Topologies | `ParetoSelector`, `FastPathFilter`, `T5DagCoordinator` |
| `authority` | `platform/engine/src/authority/` | Authority mediation, permit signing, taint tracking | `AuthorityEngine`, `TaintTrackingEngine` |
| `evidence` | `platform/engine/src/evidence/` | Completion Gate evaluation, criterion verifiers | `CompletionGate`, `CriteriaEvaluator` |
| `components` | `platform/engine/src/components/` | Workbench pack registry and dynamic discovery | `PackRegistry`, `ModuleLifecycleManager` |
| `context` | `platform/engine/src/context/` | Lexical and semantic context compiler, budget compaction | `ContextCompiler`, `BudgetCompactor` |
| `task` | `platform/engine/src/task/` | Task FSM state machine transitions, lifecycle hooks | `TaskLifecycleCoordinator`, `StateTransitionEngine` |
| `supervision` | `platform/engine/src/supervision/` | Agent run supervision, error handling, retry policies | `RunSupervisor`, `CircuitBreaker` |

### 3.5. Vertical Workbenches (`workbenches/*`) — Ring 3

Sovereign vertical domains adhering to the symmetrical 5-part structure:
`manifest/` (metadata), `migrations/` (DB tables), `recipes/` (workflows), `schemas/` (JSON specs), `src/` (Rust code).

- **`workbenches/assistant`:** Conversational workflows, assistant draft management (`AssistantDraft`), outbox communications, personal facts.
- **`workbenches/coding`:** Isolated Git worktree execution, AST parsing, automated code generation, and test verification gates.
- **`workbenches/quant`:** Financial time-series ingestion, zero-HTTP `PublicMarketFeedPort` (`workbenches/quant/src/ports.rs`: `PublicMarketFeedPort`, `PublicMarketFeedBatch`), alpha discovery, backtesting engine, `DeflatedSharpeVerifier`, `LookaheadBiasChecker`.
- **`workbenches/research`:** Literature extraction, DOI and arXiv paper metadata lookup (`workbenches/research/src/lookup.rs`: `LiteratureLookupPort`, `HttpLiteratureLookupAdapter`, `LiteratureMetadata`), claim synthesis (`ResearchClaim`), 4-step ALCE verification, and compensating saga rollbacks.

### 3.6. Applications (`apps/*`) & SDK (`sdk/*`) — Ring 4 & Cross-Ring

- **`apps/daemon` (`custos-daemon`):** The Sole Composition Root. Assembles platform services, binds lazy Hexagonal adapters (`LocalWorkspaceFilesAdapter`, `HttpLiteratureLookupAdapter`, `HttpOhlcvFeedClient`), exposes the coalesced zero-polling governance snapshot (`apps/daemon/src/application/governance.rs`), enforces runtime CAS/scratch/clean-worktree quotas and idle child-process hibernation (`apps/daemon/src/bootstrap/reaper.rs`), mediates progressive MCP tool search (`apps/daemon/src/tool_executor/mcp_tool_search.rs`), persists stateful HITL checkpoints and batch resolutions (`apps/daemon/src/application/personas/triage_resume.rs`), hosts the typed multi-agent artifact blackboard (`apps/daemon/src/application/personas/blackboard.rs`), generates zero-dependency ISO/IEC 18004 pairing QR SVGs (`apps/daemon/src/application/pairing_qr.rs`), and manages the runtime-togglable LAN Wi-Fi Mobile Companion gateway (`apps/daemon/src/application/pairing_lan.rs`).
- **`apps/cli` (`custos-app-cli`):** Pure Rust headless CLI (`custos`) consuming `custos-sdk` over Local API RPC.
- **`apps/desktop`:**
 - `apps/desktop/native`: Thin Tauri v2 native desktop application wrapper.
 - `apps/desktop/ui`: React 19 UI styled with `Warm Paper / Warm Obsidian` dual-mode semantic tokens (`src/styles/theme.css`) and the Project -> Workspace -> Worktree hierarchy, including `MobilePairingPane.tsx` for QR pairing, LAN Wi-Fi gateway toggling, and device revocation. All UI components communicate exclusively through typed Domain Client Facades (`src/api/daemon_client.ts`, `src/api/shared_capabilities_client.ts`, and `src/api/workbenches/{assistant,coding,models,quant,remote,research}_client.ts`) backed by `src/api/transport.ts` declarative RPC classification (`READ_EXACT_METHODS`, `READ_SUFFIXES`, `RETRY_SAFE_SUFFIXES`); direct `daemonClient.request` calls inside `src/components/` are prohibited by `xtask` and smoke gates. `shell/AppTopBar.tsx` owns compact navigation, the active-resource caption, magnifier-only Quick Open and titlebar overlay placement; `shell/NotificationInbox.tsx` owns the bounded terminal-run notification projection, local read markers and exact Supervision deep links. `workbenches/TabQuickLaunchMenu.tsx` groups the active lens resources and retains remaining catalog-visible resources under More surfaces; `shell/AppStatusBar.tsx` presents workspace, workload, provider limits and session-scoped tokens; `shell/UsagePopover.tsx` owns quota popover composition and account projections, while `shell/QuotaStatus.tsx` owns quota status language and diagnostic disclosure; `shell/ResourceUsagePopover.tsx` renders timestamped, scope-labeled CPU/RAM/GPU details and provider availability without converting unknown metrics to zero. `api/system_metrics.ts` defines the versioned `v1.system.metrics.resources` response contract, consumed by `api/daemon_client.ts`. `workbenches/OrcaTabbedContainer.tsx` owns tab/split layout; `components/common/context-menu/` owns context action state, contracts, keyboard/focus behavior and command error feedback; `shell/RightSidebar.tsx` resolves its selected object against live workspace/session/task projections and measures inline sidebar versus accessible drawer presentation. See [the desktop core interaction map](../architecture/desktop-core-interaction-map.md) for the canonical 3-Room interaction contract and desktop QA gates.
 - The Right Sidebar shares one workspace Files tree across Coding, Research, Assistant, and Quant when a workspace is bound; Research Sources does not duplicate the tree. `coding/TerminalWorkbenchPane.tsx` attaches to its scoped terminal binding and starts a PTY only after an explicit user action. Right Sidebar assembly/queries live in `shell/RightSidebarDockPanels.tsx` (372 LOC); scoped views live in `shell/right-sidebar/CodingDockPanel.tsx` (376), `ResearchDockPanel.tsx` (130), `OperationalDockPanels.tsx` (351), and shared `DockPrimitives.tsx` (52). Mutations are dispatched by the composition and failures remain visible.
 - `workbenches/shared/NotesWorkbenchPane.tsx` (550 LOC) owns note/session state, drafts and persistence; `NotesEditorSurface.tsx` (85 LOC) is its controlled editor/preview view with no daemon access.
 - `workbenches/ResourceContent.tsx` resolves each pane's explicit session binding before rendering domain views; `shell/useWorkspaceTabRouter.ts` deduplicates addressed resources by exact URL and scope, preserving separate Notes/Drafts/Outbox target identities. `workbenches/coding/FilesChangesPane/FilesChangesView.tsx` preserves an explicitly addressed file path while its workspace list resolves and only resets file selection when the workspace binding changes.
 - `workbenches/quant/quantSelectionStore.ts` is the scoped in-memory selection projection for strategy, symbol, timeframe and mutation revision; Quant panes use the same Task/workspace/session key, while daemon records remain authoritative. Quant position persistence includes Task ownership in its uniqueness and query scopes; legacy rows without provable ownership are left unassigned.
 - Quant paper approval is mediated by an exact Task/action permit. Live/non-paper approval remains blocked without a governed human-approval flow; the local kill-switch does not claim broker dispatch or cancel approved/routed Outbox work.
- **`apps/cloud` (`custos-cloud`):** Zero-knowledge relay (`GET /ws/host`, `GET /ws/mobile`), Zero-PII push gateway (`POST /v1/push`, `POST /v1/push/register`), and webhook wake router.
- **`apps/mobile` (`custos-mobile`):** Mobile Companion Clean Architecture split into `apps/mobile/native/core/{domain,application,infrastructure}` (transport-agnostic pairing, host live-workspace overview, GitHub clone/PR/CI operations, session state, and RPC ports) and `apps/mobile/ui` (5 keep-alive tabs `Home | Host | Sessions | Team | Ops`, full-screen `WorkspaceSessionStage` and Team chat, `NewWorkspaceSheet` Host/GitHub launcher, and dedicated `MobileAccountSheet` separating Account/GitHub/Computers/Usage/Settings/Storage from operational triage; see [`../architecture/mobile-oop-architecture.md`](../architecture/mobile-oop-architecture.md)).
- **`apps/website`:** Public Ecosystem Portal, interactive product showcase (`apps/website/public/clips/` hot-swappable VP9/H.264 loop slots; see [`showcase-media-and-clip-playbook.md`](showcase-media-and-clip-playbook.md)), and Documentation Triad synchronization pipeline (`apps/website/docs-manifest.json` + `apps/website/scripts/sync-docs.mjs` -> `src/data/generatedDocs.json` and `src/data/generatedDocs.ts`), compiling curated specs across [`../architecture/ecosystem-overview-and-surfaces.md`](../architecture/ecosystem-overview-and-surfaces.md), [`../architecture/runtime-efficiency-and-hibernation.md`](../architecture/runtime-efficiency-and-hibernation.md), [`../architecture/ecosystem-marketplace-and-distribution.md`](../architecture/ecosystem-marketplace-and-distribution.md), and [`cli-sdk-and-mcp-guide.md`](cli-sdk-and-mcp-guide.md).
- **`sdk/protocol` (`custos-protocol`):** Serde wire envelopes, request/response DTOs, RPC method constants (`local_api/methods.rs`), and declarative `MethodSpec` RPC access, retry-safety, and mobile caller-scope policy registry (`local_api/method_specs.rs`: `MethodSpec`, `RpcAccessKind`, `MobileScopePolicy`, `METHOD_SPECS`, `classify_rpc_access`, `mobile_allows_rpc`).
- **`sdk/client-rust` (`custos-sdk`):** Strongly typed async client (`LocalApiClient`) for daemon communication.

---

## 4. Documentation Triad & 5-Step Synchronization Protocol

All AI coding assistants (Cursor, Claude Code, Antigravity, Windsurf) MUST follow this sequential pipeline before modifying code:

1. **Step 1 (Architectural Consensus):** Clarify target crate ownership and verify boundary invariants.
2. **Step 2 (Update `Custos.md`):** Synchronize the root Single Source of Truth.
3. **Step 3 (Update `docs/` Topic Specs):** Document functional requirements in the matching topical specification under `docs/architecture/`.
4. **Step 4 (Update `codebase-architecture.md`):** Register modified or newly created source files in this physical catalog.
5. **Step 5 (Code Implementation & Gate Verification):** Implement code and verify against all automated quality gates.

---

## 5. Mandatory Quality Gates & Verification Commands

Every change must satisfy the three automated quality gates prior to commit:

```bash
# Gate 1: Rust Workspace Compilation & Linting
cargo check --workspace --all-targets --offline

# Gate 2: Architectural Boundaries & Line Ceiling (<= 600 LOC)
cargo xtask check-boundaries

# Gate 3: Desktop UI Canvas Smoke Test Suite
node tests/desktop/canvas-smoke.mjs
```

Run Logs ownership: `apps/desktop/ui/src/components/shell/DownSidebar.tsx` owns the run URL, scope and log pages. `apps/desktop/ui/src/api/global_events.ts` publishes reconnect invalidation through the shared event stream. `StructuredLogStream.tsx` renders, filters and copies loaded entries.

Notification ownership: `apps/desktop/ui/src/components/shell/NotificationInbox.tsx` projects bounded terminal runs and canonical Persona Triage notifications, deduplicates linked runs, keeps local read markers and deep-links to Supervision. The optional list limit is carried by `sdk/protocol/src/local_api/persona_params.rs` and enforced in the persona storage query; callers omitting it retain existing semantics.

2-Tier `Boss` & `Bots` catalog: `platform/storage/migrations/0053_boss_and_bots.sql` adds `role_tier`, `autonomy_level`, `avatar_json`, and `default_topology` to `personas`; `platform/storage/migrations/0055_persona_room_interactions.sql` adds `persona_room_messages.metadata_json`, `idx_persona_room_messages_run_id`, and `persona_pending_payloads.workspace_id`; `platform/storage/migrations/0056_persona_room_handoff.sql` adds `persona_rooms.allow_bot_handoff` and `max_handoff_depth`; `platform/engine/src/context/pack/repo_map.rs` compiles prefix-cached `[Repository Structural Map]` projections over `WorkspaceFilesPort`; `platform/engine/src/orchestration/oi/dual_ledger.rs` projects `DualLedgerSnapshot` and `DualLedgerNode` across `T0..T6` topologies calibrated with `S1Scout` and `S1Judge` alongside bounded `Coder <-> Reviewer` repair cycles in `room_guard.rs`; `apps/daemon/src/application/personas/room_isolation.rs` provisions isolated CoW Git worktrees for concurrent coding bots in Group Rooms; `apps/daemon/src/tool_executor/boss_delegation/` (`mod.rs`, `child_runner.rs`, `worker_dispatch.rs`, `race_dispatch.rs`, `verifier.rs`) exposes Boss-only `delegate_to_bot`, `spawn_worker`, `spawn_candidate_race`, `list_team_bots`, and `run_verifier`, alongside `ask_user` and `publish_blackboard_artifact` in `copilot_tools.rs`; `apps/desktop/ui/src/components/chat/MathMarkdownView.tsx` lazy-loads KaTeX only when LaTeX syntax is present, and `apps/desktop/ui/src/components/modals/setup/WorkbenchTopicOnboardingCard.tsx` manages modular topic hibernation presets; `apps/desktop/ui/src/components/workbenches/bots/` organizes the multi-agent command surfaces into `BotRoomChat.tsx`, `BotRoomHeader.tsx`, `BotMessageList.tsx`, `BotDelegationCluster.tsx`, `BotDelegationRow.tsx`, `BlackboardAndWorktreeMatrix.tsx`, `BotTurnActionBar.tsx`, `BotApprovalDock.tsx`, `BotRoomComposer.tsx`, and `BossIntelligenceStrip.tsx`, while `BotCompanionPanel.tsx` and `BotScopeMemoryPanel.tsx` provide persona- and room-aware right-sidebar companions. See [`../architecture/boss-and-bots-architecture.md`](../architecture/boss-and-bots-architecture.md).

Universal Chat Intelligence UI: `platform/contracts/src/inference/ui_surface.rs` defines zero-I/O `UiSurfaceEnvelope`, `UiSurfacePayload`, and `StructuredOutputSpec`; `platform/engine/src/orchestration/surface_projector.rs` projects tool outputs into bounded `LiveRunSnapshot.ui_surfaces` with CAS spillover; `platform/integrations/src/harnesses/stream/acp.rs` adds `StreamProtocol::AcpJsonRpc`; `apps/desktop/ui/src/architecture/chatIntelligenceRegistry.ts` and `src/components/chat/intelligence/` (`IntelligenceTurnView.tsx`, `gates.tsx`, `widgets.tsx`, `traceSteps.tsx`, `streamingMarkdown.ts`, `McpAppSandboxFrame.tsx`) unify Room 1 and Room 2 chat intelligence rendering inside `SecuritySurface` and `ErrorBoundary`. See [`../architecture/chat-intelligence-ui.md`](../architecture/chat-intelligence-ui.md).

Ecosystem Documentation & Showcase Website Sync: [`../architecture/ecosystem-overview-and-surfaces.md`](../architecture/ecosystem-overview-and-surfaces.md), [`../architecture/runtime-efficiency-and-hibernation.md`](../architecture/runtime-efficiency-and-hibernation.md), [`../architecture/ecosystem-marketplace-and-distribution.md`](../architecture/ecosystem-marketplace-and-distribution.md), [`cli-sdk-and-mcp-guide.md`](cli-sdk-and-mcp-guide.md), and [`showcase-media-and-clip-playbook.md`](showcase-media-and-clip-playbook.md) synthesize the 5 surfaces, resource-governance engine, capability pack distribution model, headless CLI/SDK/MCP spine, and 13 looping clip slots; `apps/website/docs-manifest.json` and `apps/website/scripts/sync-docs.mjs` compile curated Markdown into `apps/website/src/data/generatedDocs.json` and typed `apps/website/src/data/generatedDocs.ts`.

Zero-Footprint On-Demand Workbenches: `platform/storage/migrations/0043_package_inventory.sql` and `0058_on_demand_workbench_isolation.sql` enforce `DistributionPreset::Base` (`assistant` only as `builtin`), converting legacy `coding`/`research`/`quant` rows out of `builtin` lock-in; `platform/storage/src/connection/workbench.rs` (`DbConnection::open_workbench_writer`, `migrate_legacy_workbench_tables`, `purge_workbench_sqlite`), `platform/storage/src/repositories/packages.rs` (`PackageRepository::uninstall`), and `platform/engine/src/components/module.rs` (`ModuleRegistry::unregister`) release inventory, static module registrations, and isolated per-workbench SQLite files (`workbenches/wb_<id>.sqlite`) cleanly; `apps/daemon/src/api/builder.rs` activates and closes per-workbench SQLite handles lazily; `platform/integrations/src/host/packages/mod.rs` (`run_worker_operation`) and `apps/daemon/src/application/packs/worker_supervisor.rs` (`WorkbenchWorkerSupervisor`) manage bounded `custos-worker` sidecar execution with idle auto-reaping; `apps/daemon/src/application/packs/package_management.rs` implements `packages.uninstall` (with optional `purge_data`) and local archive extraction via `LocalPackageTransferAdapter`; `apps/desktop/ui/src/components/viewer/MarkdownViewer.tsx` defers KaTeX loading until LaTeX syntax is detected, and `WorkbenchLibraryModal.tsx` exposes full Install, Disable, Enable, Uninstall, and Purge Data controls.

Unified Workbench Data & Microkernel Data Pods Architecture: `platform/contracts/src/task/pipeline/{contracts.rs,columnar.rs}` define zero-I/O `ScopeEnvelope`, `VisibilityScope`, `HandoffCapsule`, `WorkbenchDataPod`, `FixedDecimal`, `BiTemporalWindow`, `StorageArchetype`, `WorkbenchStorageManifest`, `DatasetFormat` (including distinct plain/Zstd JSONL), `DatasetHandle` with backwards-compatible optional `DatasetProvenance`, `WorkbenchDataPort`, `ColumnarFrame` (`CCF1`/`QTS2` partitioned columnar strips & vectorized scan), and `DenseVectorIndex` (`CVI1`/`RVI2` SQ8 quantized semantic index), composed onto `WorkbenchModule` and `DomainPack::compile_domain_context` alongside `ClusterPlacement` / `ClusterFootprintSnapshot` (`platform/contracts/src/contributions/pack.rs`); `platform/storage/src/artifacts/dataset_store.rs` enforces no-overwrite dataset publication, exact replay idempotency, and sidecar recovery; `platform/storage/migrations/0060_sovereign_scope_blackboard_and_cas.sql` adds first-class `projects`, `blackboard_artifacts` (separated from user `notes`), `cas_blobs` (ref-counted True LRU unified profile CAS), and `artifact_lineage_edges` (multi-parent provenance DAG) alongside `ScopedSqlitePool` (`platform/storage/src/connection/workbench.rs`), `ResilientFeedPipeline` per-venue circuit breaking (`platform/integrations/src/protocols/resilient_feed.rs`), Coding `CSI1` blob-hashed symbol index (`workbenches/coding/src/symbol_index.rs`), Research `RVI2` SQ8 hybrid FTS5+vector sync (`apps/daemon/src/application/research/vector_index.rs`, `workbenches/research/`), Quant `QTS2` monthly partitioned columnar strips + PIT as-of join + AST `FactorExpr` (`workbenches/quant/src/domain/{factor_dsl.rs,pit_catalog.rs,price_level_index.rs}`, `apps/daemon/src/application/quant/pit.rs`), Copilot branch-safe `conv_archive_fts` (`platform/engine/src/context/epoch_compactor.rs`), and real HMAC-SHA256 PII pseudonymization (`apps/daemon/src/application/pipeline.rs`). See [`../architecture/unified-workbench-data-and-oop-design.md`](../architecture/unified-workbench-data-and-oop-design.md).

`platform/contracts/src/evidence/causal_blame.rs` (`CausalBlameHunk`, `resolve_line_blame`, `SemanticReviewUnit`), `platform/storage/migrations/0065_causal_blame_and_keeper.sql` (`causal_blame_hunks`, `agent_keepers`, `attempt_collections`), `workbenches/coding/src/review_units.rs` (`build_semantic_review_units`), `apps/daemon/src/application/review_subthread.rs` (`v1.review.blame.resolve`, `v1.review.units.list`, `v1.review.subthread.{fork,apply,discard}`), `sdk/protocol/src/keeper.rs` (`KeeperSpec`, `KeeperRetain`), `apps/daemon/src/bin/custos_worker_mod/keeper.rs` (`custos-worker keep` & `execute-recipe`), `platform/engine/src/evidence/grounded_report.rs` (`GroundedReportUpdater::update_with_one_retry`),
`platform/contracts/src/evidence/grounding.rs` (`KernelGroundingChecker`, `GroundingLedger`, `GroundedNumber`, `parent_at`), `platform/contracts/src/evidence/review.rs` (`ReviewerLineage::is_diverse`), `platform/contracts/src/contributions/pack.rs` (`WorkbenchToolSpec`), `workbenches/coding/src/pipeline_invariant.rs` (`detect_test_tampering`), `apps/desktop/ui/src/api/live_revision.ts`, and `apps/desktop/ui/src/components/stage/StageLineageTab.tsx` (Causal Anchor + Verification Subthread + Rewind Check).
`platform/contracts/src/evidence/experiment_attempt/signals.rs` (`EnvReceipt`, `ProgressSignal`, `AttentionFlag`, `AttentionFlagKind`), `platform/storage/migrations/0064_experiment_provenance_and_signals.sql` (`source_digest`, `env_receipt_json`, `experiment_attention_flags`), `platform/integrations/src/compute/local_runner.rs` (`LocalProcessComputeDriver`, `capture_local_provenance`), `platform/engine/src/resources/compute/signals.rs` (`parse_progress_line`, `evaluate_tripwires`), `platform/engine/src/resources/compute/remote.rs` (`observe_attempt_with_target`), and `apps/daemon/src/bootstrap/background.rs` (`spawn_experiment_attempt_supervisor`). See [`../architecture/supervised-experiment-execution-and-recovery.md`](../architecture/supervised-experiment-execution-and-recovery.md).
Sovereign Clean-OOP Expansion: `platform/contracts/src/evidence/{delegation_proof.rs,typed_judgment.rs}` define zero-I/O `DelegationExecutionProof`, `TypedDecisionRequest`, `TypedDecisionQuestion`, `TypedDecisionAnswer`, and `TypedJudgmentPort`; `platform/storage/migrations/0059_gateway_skills_archive_and_snapshots.sql` adds `gateway_api_keys`, `session_file_snapshots`, `conv_archive_turns` (`conv_archive_fts`), and `external_import_marks`, backed by `platform/storage/src/repositories/{file_snapshots.rs,conv_archive.rs,gateway_keys.rs}`; `platform/integrations/src/protocols/net_guard.rs` enforces TOCTOU-free direct-dial anti-rebinding IP checks, `platform/integrations/src/sandbox/windows_job.rs` adds Windows Job-Object confinement, `platform/integrations/src/models/routing/healing/` provides `HealingModelProviderDecorator`, `platform/integrations/src/models/local/local_inference/planning/` implements 5-path KV-cache/`-ot` offload planning and LRU shortfall eviction, `platform/integrations/src/models/systemone_adapter.rs` implements `TypedJudgmentPort`, `platform/integrations/src/compute/unsloth_driver.rs` implements `UnslothExecutionDriver` (`ExecutionTargetPort`), and `platform/integrations/src/external_import/` imports Claude/Codex/Cursor transcripts; `platform/engine/src/context/epoch_compactor.rs` implements KV-preserving epoch compaction and live-branch conversation recall (`conv_archive_fts`); `apps/daemon/src/http_server/{identity.rs,openai_gateway.rs,mcp_endpoint.rs}`, `apps/daemon/src/application/{skills.rs,session_rewind.rs,gateway_keys.rs,system_decide.rs,external_import.rs,dataset_curator.rs,recipe_validators.rs}`, `apps/daemon/src/application/research/synthesis_audit.rs` (`inspect_pdf_ocr_route`, `audit_synthesis_claims`), `apps/daemon/src/tool_executor/{mcp_ranker.rs,conv_recall_tool.rs,boss_delegation/proof_collector.rs}`, and `apps/cli/src/start/` deliver loopback HMAC identity, `/v1/*` + `/mcp`, `custos start <agent>`, `v1.skills.*`, conflict-safe `v1.sessions.rewind`, SFT/Race-DPO curation, and Research synthesis audit; `apps/desktop/native/src/browser.rs` integrates anti-rebinding guards, `apps/desktop/ui/src/api/gateway_client.ts` and `DaemonPane.tsx` / `SkillsModal.tsx` expose typed Desktop surfaces, `apps/mobile/native/core/` adds live-run/rewind/race/governance parity, and `xtask/src/{supply_chain.rs,bench_rungs.rs}` enforce lockfile/supply-chain and 3-gate Null-Control performance checks. Local Model Stack & UX upgrades extend `platform/contracts/src/inference/provider/config.rs`, `platform/integrations/src/models/local/local_inference/{runtime/sidecar/,discovery/}`, `apps/daemon/src/application/providers/local_models/`, `apps/daemon/src/application/personas/model_routing.rs`, `apps/desktop/ui/src/components/{chat/ModelSelector/,modals/ai-setup/LocalAiUnifiedPane/}`, `apps/mobile/`, and `apps/cli/`. Thin Sovereign Spine & 4 Workbench Data Pods (`Waves P1–P4`) add `platform/contracts/src/task/pipeline/{data_pod.rs,vector_index.rs}`, `platform/storage/migrations/0060_sovereign_scope_blackboard_and_cas.sql`, `platform/storage/src/repositories/sovereign_spine.rs`, `workbenches/coding/src/symbol_index.rs` (`CSI1`), `workbenches/quant/src/domain/{qts2.rs,factor_ast.rs}` (`QTS2` + recursive-descent factor AST), `apps/daemon/src/application/quant/materialize.rs`, and `apps/daemon/src/tool_executor/conv_recall_tool.rs` (`search_conversation`). See [`../architecture/sovereign-oop-expansion-architecture.md`](../architecture/sovereign-oop-expansion-architecture.md) and [`../architecture/unified-workbench-data-and-oop-design.md`](../architecture/unified-workbench-data-and-oop-design.md).

Bi-Directional Human-Agent Workbench Co-Creation (`Waves W0–W4`): `workbenches/assistant/src/ports.rs` (`AssistantDomainPort`), `workbenches/coding/src/ports.rs` (`CodingInsightPort`), `workbenches/research/src/pack_tools.rs`, and `workbenches/quant/src/pack_tools.rs` decouple domain co-creation tools and `<= 512`-char context summaries strictly at Ring 2 (`<= 600` LOC per file); `apps/daemon/src/application/packs/job_runner.rs` (`PackJobExecutionService`), `apps/daemon/src/tool_executor/workbench_dispatch.rs` (`DomainDataUpdated` SSE emitter), and `apps/daemon/src/tool_executor/workbench_tools.rs` (`automation_*`, `notebook_*`, in-place `save_draft(draft_id)`) execute and broadcast governed workbench mutations cleanly through `bootstrap/workbenches.rs`; `apps/desktop/ui/src/components/common/ArtifactAgentBar.tsx`, `JobActionButton.tsx` (4-lens including `'quant'`), `JobRegistryContext.tsx` (SSE run completion tracking), `AppWorkspaceShell.tsx` (auto-creating/binding conversation on `onAskAgent`), and `workbenches/research/ActiveClaimDetailCard.tsx` bring contextual artifact steering and mid-run SSE live synchronization across Assistant, Research, Quant, and Coding.

Orca-Grade Spatial Workbenches & Boss-Bots-Studio Symbiosis (`Waves O0–O5`): `platform/contracts/src/task/oi/superbot_template.rs` adds balanced domain Specialist Bots (`@risk-sentinel`, `@execution-desk`, `@experiment-runner`, `@integrity-reviewer`); `workbenches/quant/src/services/sweep.rs` implements deterministic `# @param` Walk-Forward & Cost-Stress sweeps (`quant_strategy_sweep`) feeding `calculate_pbo_cscv` and `calculate_dsr`; `workbenches/research/` extends `LiteraturePane` sources with structured full-text sections; `apps/daemon/src/{api/contexts.rs,tool_executor/{workbench_dispatch.rs,copilot_tools.rs,boss_delegation/{work_items.rs,proof_collector.rs}},application/personas/observer_outcome.rs}` add `present_workbench_view` (`DaemonBroadcastEvent::PresentWorkbenchSurface`), actor-attributed `DomainDataUpdated`, full 4-workbench `enforce_persona_workbench_access`, domain-polymorphic `DelegationExecutionProof`, and clickable Bot `deliverables`; `apps/desktop/ui/src/architecture/{spatialPin.ts,studioHandoff.ts}` + `context/app/agentMutationStore.ts` + `components/common/{SpatialPinPopover.tsx,RedlineDiffView.tsx,TurnNavigatorRail.tsx,CsvTableChart.tsx}` + `components/workbenches/{CockpitPresetMenu.tsx,bots/DelegationDeliverablesMatrix.tsx,quant/{quantParamParser.ts,CohortAttributionCharts.tsx},research/TraceabilityReviewerCard.tsx}` wire 60/40 Split Co-Creation, tabbar Cockpits, universal `Team` Right-Dock tabs across all 4 workbenches, K-line indicator overlays & virtual signal slippage deviation, Tearsheet drawdown brushing, Research `Reproduce vN` & traceability/stats-integrity gating, and deterministic cross-room `/bots` & `/dashboard` <-> `/studio` Step-In.

Resource Optimization & Bounded Residency (`Phases P0–P3`): Extends existing platform owners without parallel subsystems—`platform/integrations/src/host/telemetry/` (`HostResourceProbe` unifying `metal_probe`, `gpu_metrics`, `host_metrics`), `platform/integrations/src/models/local/local_inference/` (wiring `set_model_settings_resolver`, `OffloadPlacementPlanner` into `preload`/`sidecar`, and `SingleResident` eviction), `apps/daemon/src/main.rs` (`ShutdownSequence` stopping sidecar/models), `platform/engine/src/conversation/manager.rs` (bounded LRU `SessionManager`), `platform/storage/src/repositories/{run/runs.rs,sovereign_spine.rs,maintenance.rs}` (scoped reader queries + `CasReferenceLedger` transactional unpin/unlink), `apps/daemon/src/bootstrap/reaper.rs` (depth-3 worktrees, `<profile>/cas`, `*.incomplete` models), `apps/desktop/native/src/browser.rs` (LRU `WebViewPool` cap), and `apps/desktop/ui/` (`TabResidencyPolicy` in `OrcaTabbedContainer.tsx`, `sucrase` Stage transpiler, streaming-gated `SovereignStagePanel.tsx`, memoized streaming markdown). See [`../architecture/runtime-efficiency-and-hibernation.md`](../architecture/runtime-efficiency-and-hibernation.md) and [`../architecture/gpu-workload-admission-and-coordination.md`](../architecture/gpu-workload-admission-and-coordination.md).

Dual-Track Git-Native Spine, Quiet Narrative Timeline & 2-Surface Artifact Unification (`Phases 1–6`): `platform/contracts/src/resources/shadow_git.rs` (`ShadowGitPort`, `ShadowMergeOutcome`) and `platform/integrations/src/filesystem/workspace/shadow_git.rs` (`LocalShadowGitAdapter` using private `GIT_INDEX_FILE`, `git merge-tree --write-tree`, `refs/notes/custos`, and headless `GIT_TERMINAL_PROMPT=0`) back `apps/daemon/src/application/{turn_committer.rs,git_projection.rs}` (`v1.git.turn.commit`, `v1.git.study.seal`, `v1.git.projection.ship`) and replace direct `git` subprocess calls in `review_subthread.rs` and `review_subthread_apply.rs`; `apps/desktop/ui/src/components/chat/intelligence/{buildTurnTimelineModel.ts,TurnPreExecutionRail.tsx,TurnPostVerdictStrip.tsx}` unify Quiet Narrative Timeline turn rendering; `apps/desktop/ui/src/components/stage/{StageContext.tsx,StageShelfMenu.tsx,stageBridge.ts}` unify Thread/Workspace/Blackboard Stage shelves with finite-rect spatial pin validation; and `apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/{TurnReviewLensBar.tsx,DiffReviewBlameBar.tsx,DiffViewerCanvas.tsx,reanchorComments.ts}` deliver Turn Review Lenses, Dirty-Human Rewind Guards, auto-loaded review units, and the `SentToAgent -> Updated — Verify | Pending -> Human Resolved` annotation lifecycle.
