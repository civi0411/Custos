# Domain Packs & Multi-Workbench Workflows Specification

> **Classification:** Domain Packs & Multi-Workbench Architecture Specification  
> **Source of Truth:** Authoritatively governed by [Custos Master Specification](../../Custos.md).  
> **Directory Index:** See [Custos Architecture Overview](README.md).

---

## 1. Domain Pack Architecture & Shared Substrate

Custos organizes domain specialization into **Four Sovereign Workbenches** (`workbenches/{assistant, coding, quant, research}`), each adhering to the symmetrical 5-part structure:
`manifest/` (metadata), `migrations/` (DB tables), `recipes/` (workflows), `schemas/` (JSON specs), `src/` (Rust code).

### Shared Foundation vs. Pack Declaration

| Component | Pack Declaration | Shared Foundation Implementation |
|---|---|---|
| **Task Kinds** | Inputs, expected outputs, criteria, and rubrics | Task FSM, lifecycle revisions, session bindings (`platform/contracts`) |
| **Context Recipe** | Information sources, extraction prompts, coverage targets | Scope/privacy filters, CAS snapshots, context compiler (`platform/engine`) |
| **Capabilities / Skills** | Tool requirements, instructions, and rubrics | Registry availability, Two-Phase mediation, signed permits (`platform/engine`) |
| **Workflow Candidates** | Direct, sequential, or Lead-Worker DAG topologies | Hard filters, DAG compiler, topological scheduler (`platform/engine`) |
| **Verifier Profile** | Deterministic assertions, test commands, oracle checks | Independent verifiers, CAS digests, Completion Gate (`platform/engine`) |
| **Economics & Evals** | Domain benchmark fixtures and evaluation rubrics | Pareto selector, attempt ledger, token accounting (`platform/engine`) |
| **Product Views** | Domain-specific UI panels, tearsheets, inspectors | React 19 UI workbench views (`apps/desktop/ui`) |

---

## 2. Coding Workbench (`workbenches/coding`)

Specialized for software engineering, code refactoring, bug diagnosis, and test verification:
- **Task Kinds:** `repo_explain`, `diagnose`, `bugfix`, `feature_implementation`, `refactor`, `code_review`.
- **Git Worktree Isolation:** Autonomous coding agents execute inside isolated Git worktrees. Never mutate the primary checkout directory without human consent.
- **Verification Gates:** Automated compilation checks (`cargo check`), test suite execution (`cargo test`), syntax parsing, and 3-way worktree diff validation.

---

## 3. Research Workbench (`workbenches/research`)

Specialized for scientific research, academic paper exploration, and machine learning experiments:
- **Task Kinds:** `source_ingestion`, `claim_extraction`, `citation_grounding`, `alce_verification`, `experiment_run`.
- **Claim-Evidence Linking:** Scientific claims are backed by immutable passage locators and CAS hash digests. A citation without grounded passage support fails the Completion Gate.
- **4-Step ALCE Pipeline:** Retrieval -> Grounding -> Synthesizing -> Verifying.
- **Compensating Saga Rollbacks:** If an experiment batch fails intermediate review, `create_task_batch` executes compensating rollbacks to clean up orphaned downstream tasks.

---

## 4. Quantitative Workbench (`workbenches/quant`)

Specialized for financial modeling, factor discovery, and algorithmic trading:
- **Task Kinds:** `alpha_discovery`, `backtest_execution`, `risk_audit`, `order_planning`.
- **Real-Data (no simulated outputs) Financial Data:** Real market data (OHLCV bars) ingested from genuine feeds; synthetic or spoofed order books are strictly prohibited.
- **Statistical Bias Verifiers:**
  - `DeflatedSharpeVerifier`: Corrects for family-wise multiple testing bias and non-normal asset return distributions (Bailey & López de Prado).
  - `LookaheadBiasChecker`: Validates that trading signals at step $T$ depend exclusively on historical data available at $\le T$.
- **Outbox Integration:** Approved order tickets serialize into `OutboxActionItem` entries requiring single-use `ExecutionPermit` tokens.

---

## 5. Assistant Workbench (`workbenches/assistant`)

Specialized for personal productivity, communications, and scheduling:
- **Task Kinds:** `draft_email`, `schedule_event`, `contact_lookup`, `daily_briefing`.
- **Two-Phase Outbox Mediation:** Outgoing communications (emails, chat messages, external mutations) are held in `PendingApproval` state until explicitly confirmed by the operator.
- **Personal Facts Store:** Durable, temporal fact store preserving user preferences without prompt leakage.

---

## 6. Cross-Workbench Handoff & Saga Protocol

Workflows cascade seamlessly across workbenches via immutable Universal Resource References (URR):

```mermaid
sequenceDiagram
    participant Human as Human Operator
    participant Research as Research Workbench
    participant Coding as Coding Workbench
    participant Quant as Quant Workbench
    participant Assistant as Assistant Workbench
    participant Kernel as Task Kernel (Platform Engine)

    Human->>Research: Initiate Research Task (clm_8f9a)
    Research->>Kernel: Emit Verified Claim URR (urr://research/claim/clm_8f9a)
    Kernel->>Coding: Dispatch Algorithm Implementation
    Coding->>Coding: Execute within Isolated Git Worktree
    Coding->>Kernel: Emit Tested Code Patch URR (urr://coding/patch/ptch_102)
    Kernel->>Quant: Dispatch Strategy Backtest
    Quant->>Quant: Verify DSR > 0 & Zero Lookahead Bias
    Quant->>Assistant: Emit Execution Order Ticket
    Assistant->>Human: Present Outbox Action for Final Approval
    Human->>Kernel: Grant ExecutionPermit (Single-Use Token)
    Kernel->>Assistant: Dispatch Effect & Settle Receipt
```

---

## 7. Bi-Directional Execution Spine, Ports, Co-Creation & Symbiosis Tools

1. **Real `WorkbenchJob` Dispatch (`PackJobExecutionService`)**: `v1.packs.jobs.run` delegates to `apps/daemon/src/application/packs/job_runner.rs`. After creating the provenance-tracked `Task` (`source = "packs_job"`) and validating `job.required_inputs`, when `WorkflowPort` is attached (`auto_start != false`), it resolves the primary `WorkerRole` system prompt plus bounded `pack.compile_domain_context(workspace_id, task_id)` (`<= 512` chars) and invokes `workflow.start_run_background(...)`. Test dispatchers without a bound `WorkflowPort` preserve the deterministic `"status": "created"` contract.
2. **Centralized Actor-Tagged `DomainDataUpdated` & `PresentWorkbenchSurface` (`WorkbenchToolDispatcher`)**: `apps/daemon/src/tool_executor/workbench_dispatch.rs` dispatches pack/workbench tools, emits `DaemonBroadcastEvent::DomainDataUpdated { workbench_id, topic, workspace_id, task_id, actor }` for every mutating tool call, and handles `present_workbench_view` (`PresentWorkbenchSurface`) for agent-proactive split/primary workbench presentation.
3. **Balanced Specialist Bot Roster, Access Gates & Polymorphic Proofs**: `platform/contracts/src/task/oi/superbot_template.rs` provides balanced specialist coverage across all 4 workbenches (including `@risk-sentinel`, `@execution-desk`, `@experiment-runner`, `@integrity-reviewer`). `work_items::enforce_persona_workbench_access` strictly guards domain tools (`notebook_*`, `publish_artifact`, `research_*`, `quant_*`, `run_backtest`, `save_note/draft/outbox/automation`, `coding_*`), while `proof_collector.rs` and `observer_outcome.rs` project domain-polymorphic execution receipts and clickable `deliverables` for non-coding runs.
4. **Zero-I/O Domain Ports & Co-Creation Tool Parity**:
   - **Assistant (`workbenches/assistant`)**: `AssistantDomainPort` (`ports.rs`), bounded `compile_domain_context`, `automation_list_jobs`, `automation_schedule_job` (`workbench_tools.rs`), and in-place `save_draft(draft_id)`.
   - **Coding (`workbenches/coding`)**: `CodingInsightPort` (`ports.rs`) wired to `CodingSymbolPod` (`CSI1`), bounded `compile_domain_context`, and `coding_rank_symbols`.
   - **Research (`workbenches/research`)**: Split `pack_tools.rs`, full-text section storage/anchoring, `research_save_recipe`, `research_save_synthesis_proposal` (`Coding | Quant | @Boss` multi-target handoff), `notebook_list_cells`, and `notebook_upsert_cell`.
   - **Quant (`workbenches/quant`)**: Split `pack_tools.rs`, `PublicMarketFeedPort` wired into `QuantPack::with_ports` (`quant_market_fetch_public` with `QTS2` shard sync), `quant_pit_universe_save`, `quant_pit_fundamentals_save`, and `quant_strategy_sweep` (walk-forward & parameter-grid sweep + transaction-cost stress feeding `calculate_pbo_cscv` & `calculate_dsr`).

## 8. Automated Verification Commands

```bash
# 1. Run workspace boundary validation
cargo xtask check-boundaries

# 2. Run workbench unit & integration tests
cargo test --package custos-workbench-assistant --lib --offline
cargo test --package custos-workbench-coding --lib --offline
cargo test --package custos-workbench-quant --lib --offline
cargo test --package custos-workbench-research --lib --offline
```
