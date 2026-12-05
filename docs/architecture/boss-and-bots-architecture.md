# 2-Tier `Boss` & `Bots` Architecture (SADE Team Model)

> **Source of Truth:** Synchronized with [`../../Custos.md`](../../Custos.md) and [`desktop-core-interaction-map.md`](desktop-core-interaction-map.md).

## 1. Installed-Workbench-First OOP Model

In Custos, **Workbenches are optional installed plugins** (`Copilot` is built-in; `Coding`, `Research`, and `Quant` are installed on demand). The **Team (`/bots`)** room derives its entire coordination scope dynamically from the active workbench catalog (`getActiveContributions(installedWorkbenches)` / `getActiveWorkbenchIds(installedWorkbenches)` in `components/workbenches/registry.tsx`):

- **`Boss` (`role_tier = "boss"`, Singleton):** The **only** persona seeded on first daemon boot (`apps/daemon/src/runtime.rs`). `Boss` is the cross-workbench Chief-of-Staff coordinator whose `allowed_workbenches` dynamically tracks the user's installed Workbenches.
  - Simple asks execute directly at `T1`.
  - Cross-domain, parallel, or verifiable goals escalate through `OiEngine` + `ExplainService` (`v1.oi.explain`), `delegate_to_bot` (bounded 1-hop/parallel delegation), or `GraphRuntime` with `WriteSetConflictChecker` and delta replanning (never retrying `OutboxStatus::Uncertain` per `INV-03`).
- **`Bots` (`role_tier = "specialist"`, On-Demand):** Specialist single-worker personas (`T1SingleWorker`) bound to **one primary Workbench**, an isolated memory scope (`persona:<id>`), a persistent DM thread (`dm:<id>`), and optional read-only `LookAround` patrol.
  - **Zero first-boot clutter:** Custos does **not** pre-seed specialist bots for uninstalled workbenches. Users create bots on demand via `New Bot / Templates` filtered strictly to installed Workbenches.
  - **Dormant preservation:** If a user disables/uninstalls a workbench, its existing bots keep their memory and collapse cleanly into `Other Workbenches` (`defaultOpen={false}`) until re-enabled.
- **`Rooms` (Optional Multi-Bot Group Threads):** Progressive-disclosure channels (`defaultOpen={false}` when empty) for users who want 2+ bots collaborating directly in a shared topic thread without routing through `Boss`.

## 2. Security, Authority & Deterministic Verification

- **Delegation Diminishment (`INV-08`):** `delegate_to_bot` is restricted to `role_tier == Boss` and `delegation_depth == 0`, spawns a fresh child `Task` with a `Drop` cancel guard, narrows child budget/capabilities, inherits `local_only`, and propagates `Suspended` approvals to `Boss`.
- **Prompt Injection Fencing (`INV-04`):** Sub-bot output returned to `Boss` is fenced as `[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY]` and cannot issue `ExecutionPermit`s (`INV-03`).
- **Deterministic Proof Receipts (`INV-05`):** Enabled workbench pack verifiers (`CargoTestOracle`, `CitationCoverageOracle`, `UserAcceptanceOracle`, `DeflatedSharpeVerifier`, `PboOverfittingVerifier`, `LookaheadBiasChecker`, `quant_evidence_assess`) register into `EvidencePipeline` at daemon bootstrap and project verified `VerificationClaim`s into `CompletionGate` and `PersonaItem.payload_json["proof_receipts"]`.

## 3. Background Patrol & Sleep-Time Consolidation

- **Proactive `LookAround` (`L3 Consultant`):** Scheduled jobs prefixed with `look_around:` are mechanically restricted to read-only operations by `LookAroundSandboxPolicy::enforce_read_only`, emitting deduplicated `Up Next` suggestions.
- **Nightly `TidyUp`:** `NightlyTidyUpService::run_nightly_tidy` prunes stale `Handled` items and consolidates duplicate active memory facts atomically via `ConsolidationValidator` + `MemoryRepository::apply_consolidation`.

## 4. Durable Room Runtime & 7 Desktop Interaction Surfaces

- **Durable Turn Metadata (`0055_persona_room_interactions.sql`):** `persona_room_messages.metadata_json` persists `oi_explain`, `delegations`, `proofs`, and `ui_surfaces` across reloads; `persona_pending_payloads` stores `workspace_id` for biometric resume parity.
- **Opt-In Bounded Bot-to-Bot Handoffs (`0056_persona_room_handoff.sql`):** `PersonaRoom` stores `allow_bot_handoff` (default `false`) and `max_handoff_depth` (default `3`, clamped `1..=4`). `GroupMentionParser::evaluate_handoff_guarded` enforces Tabu `visited_senders` anti-ping-pong (`A -> B -> A` rejected), `[[CUSTOS_QUIET]]` suppression, and `stopped_through_seq` fencing.
- **Dedicated Team Shell (`/bots`):**
  - Left Sidebar (`BotsRoomSidebar.tsx`): Fixed 3-section hierarchy (**Boss** → **Bots** grouped flat by installed Workbenches with quick filter chips → **Rooms** folded when empty).
  - Center Canvas (`BotsWorkbenchPane.tsx`): `BotRoomHeader`, `BossIntelligenceStrip`, `BotDelegationCluster`, `IntelligenceTurnView`, `BotTurnActionBar`, `BotApprovalDock` (`SecuritySurface`), and `BotRoomComposer` (`@bot` autocomplete).
  - Right Companion (`BotCompanionPanel` / `BotScopeMemoryPanel`): 2-tab inline inspector (`Command` + `Scope`) + `DownSidebar` logs for child traces.
