# Monorepo Topology, Crate Boundaries & Physical Codebase Catalog

> **Classification:** Definitive Monorepo Physical Catalog & Architecture Map 
> **Source of Truth:** Authoritatively governed by [Custos Master Specification](../../Custos.md). 
> **Documentation Triad:** Synchronized with [`../../Custos.md`](../../Custos.md) and [`../architecture/README.md`](../architecture/README.md).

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
3. **INV-11 (Zero-Mock in Production):** Production paths execute genuine logic. Mocks and synthetic stubs are restricted to `#[cfg(any(test, feature = "test-support"))]`.
4. **INV-12 (Process Group & Zombie Elimination):** Subprocesses spawned by harnesses or sandboxes in `platform/integrations` mandate `setpgid(0)` and are terminated cleanly via `SIGKILL` on `-pid` upon drop.
5. **Thin Daemon Composition:** `apps/daemon` serves strictly as the Sole Composition Root and thin Local API transport adapter; domain-specific business logic is isolated within vertical workbenches.

---

## 2. Monorepo Crate Registry (17 Workspace Packages)

The workspace manifest (`Cargo.toml`) defines 17 canonical crates:

| Package Name | Physical Path | Ring | Architectural Role | Key Invariants |
|---|---|---|---|---|
| `custos-contracts` | `platform/contracts` | Ring 0 | Pure domain entities, port traits, event schemas | Zero-I/O, deterministic math, no async |
| `custos-storage` | `platform/storage` | Ring 1 | SQLite WAL persistence, partition engine, Outbox, CAS | Single-writer connection pool |
| `custos-integrations`| `platform/integrations`| Ring 1 | Model providers, sandbox, harnesses, compute relays | Process group isolation, secure credentials |
| `custos-engine` | `platform/engine` | Ring 2 | Task execution loop, S1/S2 OI, Completion Gate | Budgeted execution, verifier isolation |
| `custos-workbench-assistant` | `workbenches/assistant` | Ring 3 | Assistant drafts, contact books, outbox actions | Workbench isolation, 5-part layout |
| `custos-workbench-coding` | `workbenches/coding` | Ring 3 | Code editing, AST parsing, Git worktree isolation | Git worktree sandboxing, test verifiers |
| `custos-workbench-quant` | `workbenches/quant` | Ring 3 | Financial models, backtest engine, order execution | Zero-Mock market data, Sharpe verifiers |
| `custos-workbench-research` | `workbenches/research` | Ring 3 | Claim synthesis, passage anchors, ALCE verifiers | Compensating saga rollback in batch creation |
| `custos-daemon` | `apps/daemon` | Ring 4 | Sole server composition root, Local API dispatcher | Thin transport, no direct SQLite mutations |
| `custos-app-cli` | `apps/cli` | Ring 4 | Pure Rust headless terminal CLI | Communicates strictly via `custos-sdk` RPC |
| `custos-desktop` | `apps/desktop/native` | Ring 4 | Thin Tauri v2 native desktop wrapper | Zero business logic, thin host |
| `custos-protocol` | `sdk/protocol` | Cross-Ring | Wire protocol envelopes, RPC methods, DTO schemas | Transport-neutral, Serde symmetric |
| `custos-sdk` | `sdk/client-rust` | Ring 4 | Typed Rust client over Local API transport | Reusable client library |
| `tests-contract` | `tests/contract` | Test | Invariant and contract validation test suites | Automated compile and runtime checks |
| `tests-e2e` | `tests/e2e` | Test | End-to-end integration workflows | Full daemon lifecycle validation |
| `tests-testkit` | `tests/testkit` | Test | Test harnesses, factories, and assertion tools | Isolated test helpers |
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
 - `apps/desktop/ui`: React 19 UI styled with Graphite JetBlack design tokens and the Project -> Workspace -> Worktree hierarchy, including `MobilePairingPane.tsx` for QR pairing, LAN Wi-Fi gateway toggling, and device revocation. All UI components communicate exclusively through typed Domain Client Facades (`src/api/daemon_client.ts`, `src/api/shared_capabilities_client.ts`, and `src/api/workbenches/{assistant,coding,models,quant,remote,research}_client.ts`) backed by `src/api/transport.ts` declarative RPC classification (`READ_EXACT_METHODS`, `READ_SUFFIXES`, `RETRY_SAFE_SUFFIXES`); direct `daemonClient.request` calls inside `src/components/` are prohibited by `xtask` and smoke gates. `shell/AppTopBar.tsx` owns compact navigation, the active-resource caption, magnifier-only Quick Open and titlebar overlay placement; `shell/NotificationInbox.tsx` owns the bounded terminal-run notification projection, local read markers and exact Supervision deep links. `workbenches/TabQuickLaunchMenu.tsx` groups the active lens resources and retains remaining catalog-visible resources under More surfaces; `shell/AppStatusBar.tsx` presents workspace, workload, provider limits and session-scoped tokens; `shell/UsagePopover.tsx` owns quota popover composition and account projections, while `shell/QuotaStatus.tsx` owns quota status language and diagnostic disclosure; `shell/ResourceUsagePopover.tsx` renders timestamped, scope-labeled CPU/RAM/GPU details and provider availability without converting unknown metrics to zero. `api/system_metrics.ts` defines the versioned `v1.system.metrics.resources` response contract, consumed by `api/daemon_client.ts`. `workbenches/OrcaTabbedContainer.tsx` owns tab/split layout; `components/common/context-menu/` owns context action state, contracts, keyboard/focus behavior and command error feedback; `shell/RightSidebar.tsx` resolves its selected object against live workspace/session/task projections and measures inline sidebar versus accessible drawer presentation. See [the desktop core interaction map](../architecture/desktop-core-interaction-map.md) for the canonical 3-Room interaction contract and desktop QA gates.
 - The Right Sidebar shares one workspace Files tree across Coding, Research, Assistant, and Quant when a workspace is bound; Research Sources does not duplicate the tree. `coding/TerminalWorkbenchPane.tsx` attaches to its scoped terminal binding and starts a PTY only after an explicit user action. Right Sidebar assembly/queries live in `shell/RightSidebarDockPanels.tsx` (372 LOC); scoped views live in `shell/right-sidebar/CodingDockPanel.tsx` (376), `ResearchDockPanel.tsx` (130), `OperationalDockPanels.tsx` (351), and shared `DockPrimitives.tsx` (52). Mutations are dispatched by the composition and failures remain visible.
 - `workbenches/shared/NotesWorkbenchPane.tsx` (550 LOC) owns note/session state, drafts and persistence; `NotesEditorSurface.tsx` (85 LOC) is its controlled editor/preview view with no daemon access.
 - `workbenches/ResourceContent.tsx` resolves each pane's explicit session binding before rendering domain views; `shell/useWorkspaceTabRouter.ts` deduplicates addressed resources by exact URL and scope, preserving separate Notes/Drafts/Outbox target identities. `workbenches/coding/FilesChangesPane/FilesChangesView.tsx` preserves an explicitly addressed file path while its workspace list resolves and only resets file selection when the workspace binding changes.
 - `workbenches/quant/quantSelectionStore.ts` is the scoped in-memory selection projection for strategy, symbol, timeframe and mutation revision; Quant panes use the same Task/workspace/session key, while daemon records remain authoritative. Quant position persistence includes Task ownership in its uniqueness and query scopes; legacy rows without provable ownership are left unassigned.
 - Quant paper approval is mediated by an exact Task/action permit. Live/non-paper approval remains blocked without a governed human-approval flow; the local kill-switch does not claim broker dispatch or cancel approved/routed Outbox work.
- **`apps/cloud` (`custos-cloud`):** Zero-knowledge relay (`GET /ws/host`, `GET /ws/mobile`), Zero-PII push gateway (`POST /v1/push`, `POST /v1/push/register`), and webhook wake router.
- **`apps/mobile` (`custos-mobile`):** Mobile Companion Clean Architecture split into `apps/mobile/native/core/{domain,application,infrastructure}` (transport-agnostic pairing, session state, and RPC ports) and `apps/mobile/ui` (responsive mobile web and native companion UI bundle).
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

Notification ownership: `apps/desktop/ui/src/components/shell/NotificationInbox.tsx` projects bounded terminal runs and canonical Persona Triage notifications, deduplicates linked runs, keeps local read markers and deep-links to Supervision. The optional list limit is carried by `sdk/protocol/src/local_api/persona_params.rs` and enforced in the persona storage query; callers omitting it retain existing semantics.

2-Tier `Boss` & `Bots` catalog: `platform/storage/migrations/0053_boss_and_bots.sql` adds `role_tier`, `autonomy_level`, `avatar_json`, and `default_topology` to `personas`; `platform/storage/migrations/0055_persona_room_interactions.sql` adds `persona_room_messages.metadata_json`, `idx_persona_room_messages_run_id`, and `persona_pending_payloads.workspace_id`; `platform/storage/migrations/0056_persona_room_handoff.sql` adds `persona_rooms.allow_bot_handoff` and `max_handoff_depth`; `platform/engine/src/context/pack/repo_map.rs` compiles prefix-cached `[Repository Structural Map]` projections over `WorkspaceFilesPort`; `platform/engine/src/orchestration/oi/dual_ledger.rs` projects `DualLedgerSnapshot` and `DualLedgerNode` across `T0..T6` topologies calibrated with `S1Scout` and `S1Judge` alongside bounded `Coder <-> Reviewer` repair cycles in `room_guard.rs`; `apps/daemon/src/application/personas/room_isolation.rs` provisions isolated CoW Git worktrees for concurrent coding bots in Group Rooms; `apps/daemon/src/tool_executor/boss_delegation/` (`mod.rs`, `child_runner.rs`, `worker_dispatch.rs`, `race_dispatch.rs`, `verifier.rs`) exposes Boss-only `delegate_to_bot`, `spawn_worker`, `spawn_candidate_race`, `list_team_bots`, and `run_verifier`, alongside `ask_user` and `publish_blackboard_artifact` in `copilot_tools.rs`; `apps/desktop/ui/src/components/chat/MathMarkdownView.tsx` lazy-loads KaTeX only when LaTeX syntax is present, and `apps/desktop/ui/src/components/modals/setup/WorkbenchTopicOnboardingCard.tsx` manages modular topic hibernation presets; `apps/desktop/ui/src/components/workbenches/bots/` organizes the multi-agent command surfaces into `BotRoomChat.tsx`, `BotRoomHeader.tsx`, `BotMessageList.tsx`, `BotDelegationCluster.tsx`, `BotDelegationRow.tsx`, `BlackboardAndWorktreeMatrix.tsx`, `BotTurnActionBar.tsx`, `BotApprovalDock.tsx`, `BotRoomComposer.tsx`, and `BossIntelligenceStrip.tsx`, while `BotCompanionPanel.tsx` and `BotScopeMemoryPanel.tsx` provide persona- and room-aware right-sidebar companions. See [`../architecture/boss-and-bots-architecture.md`](../architecture/boss-and-bots-architecture.md).

Universal Chat Intelligence UI: `platform/contracts/src/inference/ui_surface.rs` defines zero-I/O `UiSurfaceEnvelope`, `UiSurfacePayload`, and `StructuredOutputSpec`; `platform/engine/src/orchestration/surface_projector.rs` projects tool outputs into bounded `LiveRunSnapshot.ui_surfaces` with CAS spillover; `platform/integrations/src/harnesses/stream/acp.rs` adds `StreamProtocol::AcpJsonRpc`; `apps/desktop/ui/src/architecture/chatIntelligenceRegistry.ts` and `src/components/chat/intelligence/` (`IntelligenceTurnView.tsx`, `gates.tsx`, `widgets.tsx`, `traceSteps.tsx`, `streamingMarkdown.ts`, `McpAppSandboxFrame.tsx`) unify Room 1 and Room 2 chat intelligence rendering inside `SecuritySurface` and `ErrorBoundary`. See [`../architecture/chat-intelligence-ui.md`](../architecture/chat-intelligence-ui.md).
