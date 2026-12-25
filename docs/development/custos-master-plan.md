# Custos · Master Internal Architecture & Coding-Agent Execution Plan

Bản hợp nhất từ Master Plan v4, đối chiếu DeltaDB, Threads, vận hành tự quản và cloud do khách hàng chọn. Đây là đầu mối thực thi. [Custos.md](../../Custos.md) giữ các bất biến, [catalog](codebase-architecture.md) định vị mã và [backlog trước](custos-implementation-plan.md) lưu hồ sơ kiểm thử. Các quyết định dưới đây là thiết kế đích. Chưa chứng nhận tương đương Delta hoặc hỗ trợ mọi cơ sở dữ liệu.

[Mã hiện hữu](#source-map) · [Wave nền](#base-tasks) · [36 ca Delta](#delta-tests) · [Đồng bộ và lịch sử](#sync) · [Cloud theo lựa chọn](#hosting) · [Gói triển khai](#packages) · [Nghiệm thu](#release) · [Git, GitHub và DeltaDB](#git-providers)

## Cách thực thi

1. Đọc [quy tắc repo](../../AGENTS.md), kiểm tra HEAD và diff gồm file chưa track. Bắt đầu bằng H01 và H02. Tra task T ở mục 5–10, D ở mục 13 và H ở mục 20. T là yêu cầu nền, H là lát cắt tích hợp, D là ca nghiệm thu. Gắn cả ba trên cùng thay đổi nếu cùng phạm vi.
2. Bảng đối chiếu ngay dưới và mục 16 thay thế trạng thái, đường dẫn cũ hoặc chỉ dẫn tạo mới trùng owner trong bản gốc. Mục 19–21 quyết định thứ tự tích hợp và điều kiện phát hành. Mục 22 cụ thể hóa T3.1–T3.4 và H03/H05/H07 cho Git. Bảng G là tiêu chí con của các gói H. Các số dòng, số bảng, số test và nhãn trong phần I–II là mốc lịch sử. Khi đã có code, viết phép kiểm tái hiện rồi chỉ sửa phần thiếu. Đừng xóa dữ liệu hay test để khớp con số cũ.
3. Mọi H khởi đầu ở trạng thái mở. Ghi nhận theo thứ tự đã định vị → có test tái hiện → đã nối xuyên tầng → đã xác minh trên revision cụ thể. Tên symbol hoặc build xanh riêng lẻ chưa đóng được hành vi. Không tự commit, push, dùng credential thật, bật cloud hay tạo chi phí khi chạy bộ kiểm.
4. Mỗi thay đổi có một owner. Kiểm tra caller, đường lỗi, sự kiện, client và test. Cập nhật bộ ba tài liệu khi đổi boundary. Không tạo crate, RPC, bảng hoặc backend thứ hai chỉ vì kế hoạch có tên khái niệm mới.

<a id="source-map"></a>

## Đối chiếu working tree

Mốc khảo sát `vi` tại `660b742f`, trước khi sửa tài liệu có 76 file tracked thay đổi và 14 file untracked theo `git status --porcelain -uall`. Quét tĩnh 2.008 file mã, script và cấu hình từ `git ls-files -co --exclude-standard` với đuôi rs, ts, tsx, sql, js, mjs, kt, swift, css, py, sh, go, jsx, html, vue và toml. Phạm vi gồm 19 thành viên Cargo, cả desktop, mobile, website, SDK, bốn workbench, tests và xtask. Đọc sâu các đường dữ liệu dưới đây. Đây là kiểm kê và đối chiếu nguồn, chưa kiểm chứng mọi nhánh runtime.

| Task | Điểm bắt đầu đã kiểm tra | Phần cần chứng minh trước khi đóng |
|---|---|---|
| T-1.1, T4.1 | [system.rs](../../apps/daemon/src/application/system.rs) gọi export và restore trong [profile_backup](../../platform/storage/src/connection/profile_backup.rs). Có scrub, checksum, CAS và dataset. | Thử restore giữa phiên bản, thiếu blob và mất nguồn. Xác minh dữ liệu thực có theo manifest, key và quyền sau restore. Đo lại schema theo từng bộ feature. |
| T0.4, T0.7 | [SynthesisAuditBar](../../apps/desktop/ui/src/components/workbenches/research/ResearchSynthesisPane/SynthesisAuditBar.tsx) đã được import và render. [mermaid.mjs](../../apps/desktop/ui/public/stage-vendor/mermaid.mjs) là renderer cục bộ giới hạn. | Test báo cáo thật, lỗi và hủy. Kiểm subset sơ đồ, fallback văn bản an toàn, offline, theme và CSP. |
| T0.8, T1.2 | [keeper](../../apps/daemon/src/bin/custos_worker_mod/keeper.rs) gọi allowlist hai đường và kiểm digest trước/sau recipe. | Kiểm hành vi với đầu vào đổi sau kiểm, argv rỗng, executable qua symlink và chính sách sandbox thực tế của mỗi launcher. |
| T1.7–T1.14 | [CLI](../../apps/cli/src/lib.rs) gọi [mcp_serve](../../apps/cli/src/mcp_serve.rs). Hai đường tạo receipt nằm ở mục 16. | Kiểm quyền từng tool qua stdio, đổi model và hủy stream. Chưa thấy định danh UnifiedTurnEngine, SteerMailbox hoặc PrivacyRouter trong lượt quét. Tìm tương đương hành vi trước refactor. |
| T2.2, T2.8 | [Risk state](../../workbenches/quant/src/repository/risk_state.rs) và migration được đăng ký. [Cost model](../../workbenches/quant/src/domain/execution_cost.rs) đã tồn tại. | Kiểm đường gọi thật qua order, replay, risk controls, đóng/mở DB và hai lệnh cạnh tranh. Định nghĩa kiểu chưa chứng minh đã chi phối fill. |
| T3.1–T3.4 | [SemanticReviewUnit](../../platform/contracts/src/evidence/causal_blame.rs), [apply_with_three_way_check](../../apps/daemon/src/application/review_subthread_apply.rs), [rewind](../../apps/daemon/src/application/session_rewind.rs) và [GitShipRepository](../../platform/storage/src/repositories/git_ship.rs) đã có. | Kiểm lineage, sửa tay, hunk chọn lọc, retry sau crash, nhánh đã di chuyển và review stale. |
| T3.6 | [Research schema](../../workbenches/research/migrations/research_schema.sql) đã có research_studies và study_id. | Kiểm nâng cấp DB cũ trước khi tạo index, backfill idempotent và hai study cùng nguồn nhưng không trộn claim, query hoặc cache. |
| T3.8–T3.12 | [studioBus](../../apps/desktop/ui/src/studio/events/studioBus.ts) và [prefsStore](../../apps/desktop/ui/src/studio/prefsStore.ts) tồn tại, BotRoomComposer vẫn được tham chiếu. | Đo caller thực, một lần chuyển tab có bao nhiêu RPC, test khôi phục layout và một lần gửi chỉ tạo một turn. |
| T4.4 | [AgentBlueprint](../../platform/contracts/src/authority/blueprint.rs) được export trong authority. | Kiểm plan/apply chung policy theo revision và vô hiệu hóa khi quyền đổi. |
| H04–H11 | [Session](../../platform/storage/src/repositories/session.rs), [device/cursor](../../platform/storage/src/repositories/continuity/devices_cursors.rs), [bundle/grant](../../platform/storage/src/repositories/continuity/bundles_grants.rs) và [relay store](../../apps/cloud/src/relay/store.rs) là các owner khác nhau. | Cursor mailbox theo thiết bị không thay được frontier tài liệu. RelayVaultStore dùng HashMap trong bộ nhớ. Kiểm mất relay khi restart. Chưa xác nhận engine CRDT đồng sửa trong checkout. |


# PART I — FORENSIC DIAGNOSIS & CANONICAL INTERNAL ARCHITECTURE (CORE TO UI/UX)

## 0. Historical observations from the supplied plan (`vi`)

### 0.1. Sixteen original findings to recheck against the source ledger above

| # | Earlier Claim / Assumption | Original observations (`Custos` on `vi`) | Plan Action |
|---|---|---|---|
| 1 | `ExecutionView.tsx:35` defaults price to `500.0` | **Already fixed** (`useState<number \| null>(null)`). | Closed prior to Wave 0. |
| 2 | "`GraphRuntime` has 0 callers in `apps/`" | Called **indirectly** via `PersonaPlanRunner::execute_plan` (`persona_executor.rs:132`) `<-` `spawn_multi_node_persona_dag` (`model_routing.rs:416`) `<-` `personas/mod.rs:519`. Crippled by `.with_preferred_mode("model")` across 10 sites and missing step `CancellationToken`. | **T1.15–T1.16** unlock heterogeneous harnesses, cancellation & 3-signal scheduling. |
| 3 | "`safemlx` is a stub" | **Real 340-LOC backend** (`platform/integrations/src/models/local/safemlx/backend.rs`), but `platform/integrations/Cargo.toml:15-18` declares empty `mlx = []` / `safemlx = []` and `apps/daemon/Cargo.toml:49` omits `local-inference-mlx`. | **T4.5** wires optional feature after human dep approval (Rule 3.2). |
| 4 | "`HealingModelProviderDecorator` unwired" | **Wired** (`apps/daemon/src/runtime.rs:86-90`). On `vi`, `healing.rs` buffers once `<tool_call` / `<function=` appears, **but** cross-chunk tag splits (`"<tool"` + `"_call>"`) still require a 24-byte trailing prefix holdback FSM. | **T1.8** completes the 24-byte trailing prefix FSM (`0ms` TTFT on prose). |
| 5 | "`custos_blame_resolve` & `custos_list_failed_attempts` missing" | **Exist internally** across 4 files (`workbench_tools.rs`, `parsing.rs`, `workbench_dispatch.rs`, `boss_delegation/mod.rs`); only **unexposed on inbound MCP** (`openai_gateway.rs`). | **T1.12–T1.13** expose them on `Custos Harness Bus`. |
| 6 | Inbound MCP catalog (`openai_gateway.rs`) | `"datasets_curate"` removed on `vi` (``); `"custos_plan_scout"` at `openai_gateway.rs:403` still maps to `"v1.workspaces.list"`. `rmcp` lives in `platform/integrations/Cargo.toml:49` (forbidden in `apps/cli` by `check_deps.sh`!). | **T1.12** wires real `v1.scout.plan` & zero-`integrations` CLI stdio proxy. |
| 7 | `pdf_ocr_router.rs` exists in daemon | **Phantom entry in `codebase-architecture.md:208`.** `inspect_pdf_ocr_route` lives in `apps/daemon/src/application/research/synthesis_audit.rs:149-174` and runs `from_utf8_lossy` on raw FlateDecode bytes. `flate2` is **already in `Cargo.lock`**! | **T0.0 & T3.6** fix docs and decode `/FlateDecode` via existing `flate2`. |
| 8 | `ArtifactsWorkbenchPane.tsx` DTO/version/guard bugs | **Already fixed** (`mapArtifactDetailToInspectorData`, `workbench_id`, `listEpochRef` at L54-198). Only `study_id` filter remains. | **T3.7** wires `study_id`, `experiment.submit`, `curate_from_runs`, `CompareToParentChart`. |
| 9 | `harnesses.json` & Core `custos.db` counts | `harnesses.json`: **45 entries = 1 `claude_json` + 1 `codex_json` + 1 `open_code_json` + 42 `plain_text`** (0 `acp_json_rpc`, while `StreamProtocol::AcpJsonRpc` exists in `stream/acp.rs`). Core `0001..0076`: **103 net tables** (**22 leaked domain/add-on tables**; keep core `effect_attempts`, `launch_attempts`). | Locked in **T1.11** & **T4.1–T4.2**. |
| 10 | `frozen_control_globs` & `git_rebuild.rs` | `frozen_control_globs` enforced in Research (`archive_sealer.rs:22-103`), **NOT** yet in Coding `git_projection.rs` or `keeper.rs`. `git_rebuild.rs` -> `continuity/mod.rs:116` **already** scopes `WHERE attached_to = ?1`. | **T0.8** (`keeper.rs`) & **T3.3** (Coding `Ship`). |
| 11 | `ContextReceipt` & `SecretRedactor` | `model.rs:514-525` populates `included_source_refs` but hardcodes `digest(b"no-redaction-applied")`. `ContextCompiler` (`context/compiler.rs`, 578 LOC) has **0 prod callers**; `SecretRedactor` lacks PEM/12-prefix rules that `SecretGate` (`continuity-core/src/secret_gate.rs`) already implements. | **T1.9** wires `ContextCompiler` + `SecretGate`-grade redaction. |
| 12 | `EpochCheckpointCompactor` (`epoch_compactor.rs`) | **0 production callers** (only unit tests at L164/175). Sticky epoch truncation + `elide_completed_tool_arg(>= 1024 chars)` sits unwired. | **T1.9** wires it into `UnifiedTurnEngine` for 0-LLM-token compaction & KV-cache hits. |
| 13 | `GroundedReportUpdater` (`grounded_report.rs`) | **0 production callers** (only unit tests at L66/97). `synthesis_audit.rs:58-70` ignores `_previous` and skips 1-shot Half-ULP self-repair. | **T3.5** wires `update_with_one_retry` into synthesis audit. |
| 14 | `custos start <agent>` (`apps/cli/src/start.rs`) | `"v1.harness.list"` typo and dynamic `ProfileResolver::read_http_port()` **fixed on `vi`** (``); `exec = true` child env/sandbox hygiene remains. | **T1.12** finishes `exec = true` env/sandbox hygiene. |
| 15 | `calculate_dsr` kurtosis contract (`backtest.rs:342`) | Formula `((kurt - 1.0) / 4.0) * sharpe^2` with guard `kurt >= 1.0` expects **Pearson kurtosis** (`m4 / m2^2`, `= 3.0` Gaussian, NOT excess kurtosis `0.0`). | Locked in **T2.6**. |
| 16 | `placement.ts`, `governance.rs` & `theme.css` | `placement.ts` implements 2-Surface (`canvas` `>= 1024px`, `zen` `< 1024px`) while `stage-architecture.test.mjs:198` still asserts legacy `'dock'`. `governance.rs` (276 LOC) already serves a coalesced snapshot (`getGovernanceSnapshot`), yet `BotsRoomPage` (4 RPCs) and `DashboardPage` (21-RPC N+1 loop) bypass it. `457/458` UI files use `theme.css` `Warm Paper / Warm Obsidian` semantic tokens while `.agents/rules/desktop_ui_architecture_standards.md` still prescribes legacy `#0D0E11` / `bg-white/[0.04]`. | **T0.0, T3.8, T3.12** synchronize docs, test `P2`, and coalesced projections. |


## 1. Ten Internal Split-Brains Uncovered Across Full Source Code (`SB1–SB10`)

Multiple historical waves added new subsystems *alongside* older ones instead of converging onto single owners. Every task in Part II directly eliminates one or more of these 10 root split-brains:

| ID | Layer | Internal Split-Brain Verified in Live Code | Product / Runtime Consequence | Eliminated By |
|---|---|---|---|---|
| **SB1** | **Engine · Agent Loop** | `coordinators.rs:189-215` wraps `GovernedAgentRuntime` (`execution/runtime_port/loop_turn.rs`) and registers it as a fake harness `"governed-agent-runtime"`, while `coordinators.rs:219` creates `TaskRuntime` (`orchestration/task_runtime/execution/{runner,model,native}.rs`) running a second loop `execute_model_turn`. | `model` mode lacks a `steer` mailbox -> `UnifiedComposer.tsx:208` & `ConversationMessageRow.tsx:189` branch on `if (session.nativeHarnessId)` (Enter mid-run cannot steer Copilot/Research/Quant!). `provider.rs:208` flattens `structured_messages`, dropping images, native tool blocks & reasoning signatures. | **T1.7, T1.7b, T1.8, T3.9** |
| **SB2** | **Engine · Context & Cache** | 4 disconnected context paths: unwired `ContextCompiler` (`compiler.rs`, 0 prod callers) + unwired `EpochCheckpointCompactor` (`epoch_compactor.rs`, 0 prod callers) vs ad-hoc prompt building in `model.rs` (`"no-redaction-applied"`) & `loop_turn.rs` vs `model_context_window.rs` (`8k/128k`) vs regex guess in `UnifiedComposer.tsx:226-235`. | Broken KV-cache prefixes across turns, incomplete `ContextReceipt` in `DownSidebar`, and inaccurate UI Context Budget ring. | **T1.7b, T1.8, T1.9, T3.9** |
| **SB3** | **Integrations · Security** | 5 separate child-process spawners (`developer.rs`, `harnesses/adapter.rs`, `mcp/transports.rs`, `notebook/driver.rs`, `keeper.rs`). `SeatbeltSandbox::cli_harness` (`seatbelt/mod.rs:43-53`) misses denying `~/.custos`, `~/Documents`, browser profiles; tokenless loopback defaults to `Owner`; `SecretGate` not yet unified across all 3 egress gates. | Uneven security perimeter: an external CLI, MCP server, or worker recipe can bypass guards enforced on `bash`. | **T0.1, T0.8, T1.1–T1.6** |
| **SB4** | **Engine & Daemon · Parallelism** | `OiEngine` (`T0..T6`) + `WriteSetConflictChecker` + `PersonaPlanRunner` + `GraphRuntime` (`JoinSet`) runs alongside `boss_delegation/{worker_dispatch,race_dispatch}`, locked to `.with_preferred_mode("model")` at 10 sites, missing step `CancellationToken`, and passive `watchdog.rs`. | Cannot run heterogeneous multi-harness races (Claude Code vs Codex vs Local MLX on CoW worktrees) or auto-prune/auto-pause runaway loops. | **T1.15, T1.16, T1.17** |
| **SB5** | **Storage & Domain Entities** | Core `platform/storage/migrations/0001..0076` creates **103 net tables** for all users (leaking **22** Coding/Research/Continuity/Fleet tables into `custos.db`), while Research **`Study`** lacks a `studies` table / `study_id` column in `wb_research.sqlite` and lives in browser `localStorage` (`useSidebarLifecycle.ts:10-27` `custos.research.studies-list`), and Quant `oos_vault` is only a counter. | Copilot-only users carry 103 tables; Research studies leak sources/claims across studies and vanish if webview storage resets; Quant holdout bars remain readable by normal bar queries. | **T2.7, T3.6, T3.7, T4.1, T4.2** |
| **SB6** | **Protocol & UI · Domain IDs & Registries** | 3–4 aliases per domain (`'copilot' \| 'assistant' \| 'chat' \| 'personal'`; `'engineering' \| 'coding' \| 'code'`) and 4 overlapping UI registries (`architecture/workbenchRegistry.ts`, `components/workbenches/registry.tsx` + `*/contribution.ts`, `workbenchResources`, `StageRegistry.ts`). Dead `'stage'` remains in `RightSidebarTab`; `SovereignStagePanel` defaults to `variant='dock'`, breaking `stage-architecture.test.mjs:198`. | Constant ID-translation glue (`canonicalWorkbenchId`, `resolvePodId`, `taskPackId`) and scope-mismatch bugs. | **T3.8, T3.11** |
| **SB7** | **Desktop UX · Chrome Stack & `tabScope` Wall** | 4–5 simultaneous navigation layers (`ActivityRail` + `AppTopBar` + `WorkspaceSidebar` header/filter + `OrcaTabbedContainer` tabbar/Cockpit + inner pane sub-tabs) squeeze 13–14" screens, while `sanitizeScopeTabs` (`canvas_layout.ts:18-45`) deletes cross-domain tabs opened from Copilot. | Cramped center viewport (~521px in Research audit) and abrupt workbench jumps instead of a smooth 40/60 Copilot-to-Proof split. | **T3.8, T3.11** |
| **SB8** | **Desktop UX · Duplicate Triage & N+1 Polling** | 4 overlapping triage surfaces (`CopilotLiveDesk`, `RightSidebar` `Inbox`/`Team`, `/bots`, `/dashboard` + Copilot `TasksPane`). Despite `governance.rs` (276 LOC) already serving a coalesced snapshot, `BotsRoomPage.tsx:96-108` fires 4 bucket RPCs and `DashboardPage.tsx:95-145` fires **21 N+1 RPCs (`listSessions` + `20 x listSessionRuns` + 4 list RPCs) + `120s` `setInterval`**. | User confusion over where to approve/monitor work, plus avoidable RPC bursts on every view switch or mutation. | **T3.12** |
| **SB9** | **Desktop UX · Dual Chat & Dual Stage Stack** | `/studio` uses `ConversationPane` + `UnifiedComposer` (489 LOC) + `OrcaTabbedContainer` Stage tab, whereas `/bots` (`BotsRoomPage.tsx:205`) uses a bespoke `w-[38%]` Stage flex split + `BotRoomComposer.tsx` (400 LOC). Chat turns split traces across `ThinkingGhostBlock` + `TurnPreExecutionRail` + `AgentActionCard` + 36px `TaskAnchorBanner`. | Inconsistent typing/chip behavior between Studio and Boss/Bots, and multi-box visual noise inside chat turns. | **T3.8, T3.9, T3.10** |
| **SB10** | **Desktop State, Event Bus & Theme Docs** | `AppContext.tsx` (579 LOC) aggregates 7 global slices; untyped `custos:workspace-mutated` fires at **58 sites** causing global refetch storms alongside `global_events.ts` SSE; **25 `localStorage` keys** mix `custos_*` and `custos.*`; `.agents/rules/desktop_ui_architecture_standards.md` prescribes `#0D0E11` / `bg-white/[0.04]` while `457/458` UI files use `theme.css` `Warm Paper (#faf9f6)` / `Warm Obsidian (#171716)` semantic tokens. | Broad re-renders and risk of AI coding agents introducing dark-only `text-white/60` classes that break Light (`Warm Paper`) mode. | **T0.0, T3.8, T3.12** |

---

## 2. Canonical Internal Architecture Constitution (`1 Spine — 5 Rings — 3 Belts — 0 Duplicate Owners`)

```mermaid
flowchart TB
    subgraph Belt2["BELT 2 — UNIFIED SURFACES (React 19 / Tauri v2 Desktop · Headless CLI · Optional MIT Mobile)"]
        direction LR
        Reg["Single SSOT Registry\nworkbenchRegistry.ts\n+ DomainLabelAdapter"]
        UIState["4 Strict UI State Owners\n1. Coalesced Daemon Projections + SSE seq\n2. StudioLayoutStore (0 AppContext growth)\n3. Topic-Scoped studioBus (retires 58x mutated storm)\n4. prefsStore (custos.prefs.v2)"]
        Morph["Continuous 4-Zone Spatial Grammar\nCalm 1-Col Copilot <-> 40/60 Proof Split <-> Pro Studio\nShared UnifiedComposer + AgentActionCard + SovereignStage\nacross BOTH Work (/studio) & Team (/bots)"]
    end

    subgraph Belt0["BELT 0 — LEAN BASE KERNEL (100% Users · custosd lite + Core store.db <=81 -> ~35-45 tables)"]
        Ingress["Authenticated Ingress & Coalesced Read Projections\nMandatory IPC Token · CallerScope · Command Ledger\nLocal API + Real SSE OpenAI/Anthropic Gateway + Custos Harness Bus (MCP)\n1 GovernanceSnapshot + 1 Paginated SupervisionQueuePage (0 N+1)"]
        Turn["Single UnifiedTurnEngine (platform/engine)\nRetires fake 'governed-agent-runtime' harness wrapper\nUniversal SteerMailbox · Round-8 Checkpoint · CanonicalTurnEnvelope + OpaqueProviderSidecar\nImmutable Block-1 KV Prefix · ContextCompiler + EpochCheckpointCompactor · 24B Stream Healer"]
        Par["3-Signal Parallel Engine & Active Watchdog\nOiEngine (T0-T6) + WriteSetConflictChecker -> GraphRuntime Waves & CoW CandidateRace\nHardware LanePolicy (Cloud 4-8 vs Local 1+Interactive) · Early Pruning · Auto-Pause Watchdog"]
        Sec["Unified Zero-Trust Host & Egress Spine\nSingle HostSandboxSpec across all 5 child launchers (Net OFF, Raw+Canonical Deny)\nKeyringVault (XChaCha20-Poly1305 fallback) · L7 CredentialInjectingToolProxy · 3-Gate SecretGate"]
        Store["Microkernel Storage & Recovery Spine\nSQLite 3.51.3+ WAL FULL · 2-Phase CAS · 2-Phase Outbox Reconcile · Scrubbed Profile Snapshot"]
    end

    subgraph Belt1["BELT 1 — ZERO-FOOTPRINT DOMAIN PODS & HIBERNATING SIDECARS (Disabled = 0 DB · 0 RAM · 0 Tools · 0 UI)"]
        Brokers["Add-on A: Separate-Process Personal Brokers\nCalendar · Mail Drafts · Scoped Folders · Isolated Browser -> LocalOnly + Drafts/Outbox"]
        Coding["Pack B: coding (UI: Coding · wb_coding.sqlite)\nCSI1 · ShadowGitPort · Repo-Wide SemanticReviewUnits · Hunk Tree · Clean-Tree Oracle · PR Dossier"]
        Research["Pack C: research (UI: Research · wb_research.sqlite)\nFirst-Class studies Table + study_id · flate2 PDF · L0-L3 + 1-Shot Half-ULP Repair · Hibernating Python/GPU"]
        Quant["Pack D: quant (UI: Quant · wb_quant.sqlite + <profile>/oos_vault/)\nQTS2 · Adj/PIT Bars · Pure FactorAst + Impact Cost · Purged PBO & Ledger DSR · PreTradeFirewall + Atomic Paper OMS"]
        Roam["Add-ons E/F: Continuity (continuity.sqlite) · Fleet (fleet.sqlite) · Local AI (MLX / llama-server / LAN PAIR)"]
    end

    Belt2 <-->|"Typed Domain Client Facades + EventSource SSE seq"| Ingress
    Ingress --> Turn & Par & Sec & Store
    Belt0 <-->|"DomainPack Trait + <=12 Lens-Scoped Tools + 10m Idle Reaper"| Belt1
```

---

### 2.1. Five Concentric Rings, 19 Cargo Workspace Packages & Automated `xtask` Traps

Dependencies flow strictly inward (`Ring 4 -> Ring 3 -> Ring 2 -> Ring 1 -> Ring 0`). Coding agents MUST respect every prohibition enforced by `cargo run -p xtask -- check-boundaries`:

| Ring | Package / Surface | Physical Path | Canonical Ownership | Automated `xtask` Prohibitions & Traps (Violating Any Fails CI Immediately) |
|---|---|---|---|---|
| **Ring 0** *(Zero-I/O)* | `custos-contracts` | `platform/contracts` | Pure domain aggregates, port traits (`AgentRuntimePort`, `ModelPort`, `OutboxPort`, `ShadowGitPort`, `WorkspaceFilesPort`), `ActionIntent`, `ExecutionPermit`, `AgentBlueprint`, `ContextPack`, `ContextReceipt`, `ResourceRef` (`URR`), `CausalBlameHunk`, `KernelGroundingChecker` (Half-ULP), `ColumnarFrame` (`CCF1`/`QTS2`), `DenseVectorIndex` (`CVI1`/`RVI2`). | **0** workspace crate dependencies; **0** `rusqlite`, `reqwest`, `std::fs`, `std::net`, `tokio::spawn`; **0** `pub mod quant;` or `pub mod research;`. |
| **Ring 0** *(Pure Crypto/Gate)* | `custos-continuity-core` | `platform/continuity-core` | Pure `XChaCha20-Poly1305` (`chacha20poly1305` in `Cargo.lock`), `Ed25519`/`X25519`, `BLAKE3`, `zeroize`, pure `SecretGate` (`secret_gate.rs`). | **0 transitive** `rusqlite`, `sqlx`, `tokio`, `reqwest`, `axum`, `hyper`, `tauri`, `custos-daemon`, `custos-app-cli`, or `custos-workbench-*`. |
| **Cross-Ring** | `custos-protocol` | `sdk/protocol` | Wire DTOs, 250 RPC constants (`local_api/methods.rs`), `MethodSpec` registry (`method_specs.rs`), `KeeperSpec`. | May depend **only** on `custos-contracts` among workspace crates. |
| **Ring 1** *(Persistence)* | `custos-storage` | `platform/storage` | Single-writer / multi-reader SQLite WAL `FULL` (`StoragePool`, `ScopedSqlitePool`), Core migrations, 2-phase `FsArtifactStore` & `CasReferenceLedger`, `dataset_store.rs`, `OutboxQueue`, `CrashRecoveryEngine`, `profile_backup.rs`. | Cannot depend on `custos-engine`, `custos-integrations`, `custos-workbench-*`, or `apps/*`. Every migration table must be referenced in production Rust (`anti_cosmetic.rs`). |
| **Ring 1** *(Host & I/O Adapters)* | `custos-integrations` | `platform/integrations` | LLM codecs (`RouterModelProvider`, `FallbackRouter`, `HealingModelProviderDecorator`, `LlamaCppBackend`, `safemlx`), CLI harnesses, single `HostSandboxSpec` (`seatbelt`, `bubblewrap`, `windows_job`, `developer`), `KeyringCredentialVault` + AEAD file fallback, MCP (`rmcp`, `CredentialInjectingToolProxy`), pinned-IP `net_guard.rs`, `HttpOhlcvFeedClient`, `LocalShadowGitAdapter`, `CleanTreeOracleRunner`, `WorktreeManager`, `PtySessionManager`, `JupyterKernelAdapter`, GPU drivers, Personal Broker spawners. | **0** dependencies on `apps/*`, `custos-engine`, or `custos-workbench-*`. Every child process uses `setpgid(0)` / `ProcessDropGuard` + `HostSandboxSpec` (`env_clear()`). |
| **Ring 2** *(Cognitive Kernel)* | `custos-engine` | `platform/engine` | Single `UnifiedTurnEngine`, `OiEngine` (`T0..T6`, `S1Scout`, `S1Judge`, `PlanCompiler`, `WriteSetConflictChecker`, `PersonaPlanRunner`), `GraphRuntime` (`JoinSet`), `ContextCompiler`, `EpochCheckpointCompactor`, `RepoMap`, `GroundedReportUpdater`, `SupervisionCoordinator`, `PackRegistry`. | **0** `custos-storage`, `custos-integrations`, `custos-daemon`, `custos-protocol`, `custos-workbench-*`, `rusqlite`, `reqwest`, or `(std\|tokio)::process::Command::new`. |
| **Ring 3** *(Vertical Domains)* | `custos-workbench-{assistant,coding,research,quant}` | `workbenches/{assistant,coding,research,quant}` | 5-part packs (`manifest/`, `migrations/`, `recipes/`, `schemas/`, `src/`). Own domain models, verifiers, domain SQLite repositories (`wb_*.sqlite`), and lens-scoped tools. | `workbenches/*/src/domain` forbids `rusqlite`, `reqwest`, `std::fs`, `tokio::fs`, `tokio::process` (**put `oos_vault.rs` in `quant/src/repository/`, NOT `domain/`!**). `workbenches/quant/src` forbids `reqwest`. |
| **Ring 4** *(Composition Root)* | `custos-daemon` (`custosd` + `custos-worker`) | `apps/daemon` | Sole server composition root: HTTP/SSE/TCP Local API, `/v1/*` Gateway, `/mcp`, `CallerScopePolicy`, `ToolExecutor`, `Personas` (`Boss & Bots`, `Blackboard`), `governance.rs`, `git_projection.rs`, `reaper.rs`, `custos-worker`. | **TRAP 1:** `apps/daemon/src/application` forbids `(std\|tokio)::process::Command::new`!<br>**TRAP 2:** `application/research` & `application/workspaces/inspection` forbid `(std\|tokio)::fs` & `reqwest`!<br>**TRAP 3:** `application/quant` forbids `reqwest`!<br>**TRAP 4:** `--no-default-features --features lite` must compile (`#[cfg(feature = "cluster-...")]`). |
| **Ring 4** *(CLI & SDK)* | `custos-sdk`, `custos-app-cli` | `sdk/client-rust`, `apps/cli` | `LocalApiClient` + pure-Rust headless CLI (`custos start`, `custos mcp-serve`, `tasks`, `ship`). | **TRAP 5:** `apps/cli` & `custos-sdk` forbid `tauri*`, `custos-storage`, `custos-integrations`, `custos-daemon` (`custos mcp-serve` proxies JSON-RPC stdio over `custos-sdk`, **0** `rmcp` import in `apps/cli`!). |
| **Ring 4** *(Blind Relay)* | `custos-cloud` | `apps/cloud` | Target only under H09 and H10. Opaque relay and content-free wake, with documented routing metadata. | `--no-default-features` forbids decrypt/KDF crates (`age`, `chacha20*`, `aes-gcm`, `x25519-dalek`, `argon2`, `hkdf`, `custos-continuity-core`, `custos-storage`) & **0** `SigningKey` in non-test `src/`. |
| **Ring 4** *(UI & Portal)* | `custos-app-desktop` + `apps/desktop/ui`, `apps/mobile`, `apps/website` | `apps/desktop`, `apps/mobile`, `apps/website` | Tauri v2 + React 19 UI; MIT/Apache-2.0 Mobile Companion; Docs/Showcase Portal. | `src/components/` forbids `daemonClient.request(` & `window.confirm(` (`0`); `new CustomEvent('custos:` `<= 68` (ratcheting down via `studioBus`); `artifactSandboxDocs.ts` forbids external CDNs; `src/{lib,api}` forbids zero-importer `.ts`; all `.rs/.ts/.tsx/.css` `<= 600` LOC. |
| **Verification** | `custos-tests-{contract,e2e}`, `custos-testkit`, `xtask` | `tests/*`, `xtask` | Automated boundary, pack, contract, e2e, and 20-agent storage/footprint benchmarks. | Mandatory gate on every PR. |

---

### 2.2. Canonical Internal Rules Across Backend, Domains & Desktop UI/UX

1. **Canonical Domain Vocabulary (`CanonicalPodId` + `DomainLabelAdapter`):**
   - Internal storage, Rust crates, RPC payloads, and stores standardize on `'assistant' | 'coding' | 'research' | 'quant'`.
   - `DomainLabelAdapter` in `workbenchRegistry.ts` maps display names (`Copilot`, `Coding`, `Research`, `Quant`) and left-rail `ScopeId` labels (`Space`, `Project -> Repo -> Worktree`, `Study`, `Strategy Book`) so non-coding users never see Git/Worktree terminology.
   - Cross-domain provenance uses `URR` (`urr://<pod>/<kind>/<id>@v<N>`) stored in `artifact_lineage_edges`.
2. **Single `UnifiedTurnEngine` & Append-Only KV-Cache Pipeline (`SB1`, `SB2`):**
   - Collapse `TaskRuntime::execute_model_turn` and `GovernedAgentRuntime` into one `UnifiedTurnEngine` (removing the fake `"governed-agent-runtime"` entry from `HarnessRegistry` in `coordinators.rs`).
   - Universal per-run `SteerMailbox` + explicit `"round_limit_reached"` resumable checkpoint at round 8 + structured `CanonicalTurnEnvelope` (`Text | Image | ToolUse | ToolResult`) + `OpaqueProviderSidecar` + 24-byte trailing prefix streaming healer + probed catalog `context_window` + `PrivacyRouter` (`LocalOnly` locked to MLX/Ollama/`llama-server`/trusted LAN `PAIR`).
   - Prompt layout locks **Block 1** (`System Policy Pin` + sorted `<= 12` active-pod tools) byte-identical across turns, compacts **Block 2** via `ContextCompiler` + `EpochCheckpointCompactor` + `cas://` handles (0 LLM tokens), and appends dynamic `RepoMap` / `Steering` / `ContextDelta` (`untrusted`) strictly at **Block 3 (tail user turn)**.
3. **Single `HostSandboxSpec` & 3-Boundary `SecretGate` (`SB3`):**
   - Route all 5 child launchers (`bash`, CLI harnesses, MCP stdio, Python notebook, `keeper`) through one `HostSandboxSpec` (`env_clear()` allowlist, network OFF default, raw + `fs::canonicalize()` deny-read on `~/.custos`, `oos_vault`, `~/Documents`, browser profiles for **both** `developer_bash` and `cli_harness`).
   - Enforce mandatory per-profile `CUSTOS_IPC_TOKEN`, `KeyringCredentialVault` default (`XChaCha20-Poly1305` file fallback), pinned-IP `net_guard` + `fence_untrusted_web_content`, and `SecretGate` across LLM egress, L7 `CredentialInjectingToolProxy`, and `Git Ship`.
4. **`Custos Harness Bus` & 3-Signal Parallel Engine (`SB4`):**
   - Expose 7 Universal Cross-Harness Primitives (`<= 12` default tools + progressive `mcp_search_tools` / `skill_read`) across Native + `/v1/*` real SSE Gateway + `/mcp` HTTP/SSE + `custos mcp-serve` stdio.
   - Unlock heterogeneous harnesses in `OiEngine` / `GraphRuntime` / `BossDelegation` driven by 3 signals (`WriteSetConflictChecker` x Hardware `LanePolicy` x `S1Judge` uncertainty), with CoW worktree `linked_caches`, `CUSTOS_PORT_BASE`, early loser pruning (`SIGKILL`), and active auto-pausing `SupervisionCoordinator` watchdog.
5. **Four Domain Referee Cores (`SB5`):**
   - **Copilot (`assistant`):** `AgentBlueprint` (`plan/apply` cutting at least 1 leg of the lethal trifecta) + separate-process read-first Personal Brokers (`LocalOnly`) + `AssistantDraft` (`parent_draft_id` v1<->v2 diff) + Outbox evidence-based operator reconciliation + 1-click Runbook Presets.
   - **Coding (`coding`):** Local Delta Plane (`TurnReviewLensBar` 4 lenses -> `file_history.diff`, `[target..latest]` rewind, repo-wide risk-ordered `SemanticReviewUnit` + `Reviewed` state, unified `SubthreadHostContext` 3-way Apply/Discard preserving subagent blame, PTY quiescence debounce) -> Pre-Ship Physical Gate (`ShadowGitPort::build_hunk_tree_oid` via ephemeral `GIT_INDEX_FILE`, `frozen_control_globs`, `SecretGate`, 0 pending `Queue Notes`, detached clean-tree Polyglot Oracle) -> Clean `Ship` & deterministic GitHub PR Dossier (`Permit`).
   - **Research (`research`):** First-class `studies` table + `study_id` across all 8 `wb_research.sqlite` tables (auto-migrating legacy `localStorage` studies) + pure `&[u8]` `flate2` `/FlateDecode` PDF text/bbox extractor + lexical ALCE capped at `L1Cited` + `GroundedReportUpdater::update_with_one_retry` 1-shot Half-ULP self-repair + numeric `CompareToParentChart` & consent-gated `curate_from_runs`.
   - **Quant (`quant`, Research-First + Paper OMS):** Corporate-action `adj_factor` + per-`bar_ts` PIT + `delisting_return` + pure `FactorAst` + `ExecutionCostModel` (square-root impact & participation cap) + Pearson-kurtosis & `quant_trial_ledger` DSR + purged/embargoed CSCV PBO + physical `<profile_root>/oos_vault/` single-burn RPC + synchronous zero-TOCTOU `PreTradeFirewall` at BOTH draft & approve (full economic `argument_digest`, durable one-way Kill-Switch, single-tx atomic paper fill + session Δ NAV).
6. **Desktop UI/UX Internal Architecture (`SB6–SB10`):**
   - **4-Tier State Ownership:** *(1)* Coalesced daemon projections (`governance.rs` + paginated supervision queue, retiring `DashboardPage` 21-RPC N+1 & `BotsRoomPage` 4-RPC fan-out) + `global_events.ts` SSE (`seq` + topic-scoped invalidation retiring the 58-site `custos:workspace-mutated` storm); *(2)* `StudioLayoutStore.ts` (`0` new fields in `AppContext.tsx`); *(3)* single `workbenchRegistry.ts` SSOT; *(4)* single `prefsStore.ts` (`custos.prefs.v2` consolidating 25 `localStorage` keys).
   - **Max-3-Layer Chrome Budget & Continuous `Calm Copilot <-> 40/60 Proof Split <-> Pro Studio` Morphing:** Allow pinned companion proof tabs in `canvas_layout.ts` (`40%` live chat left and `60%` Stage/Diff/PDF/Tearsheet right, `< 960px` auto-collapsing Left Rail, single 4-cluster Proof Action Bar `[Lens ▾] · [Audit] · [Ask Why / Steer] · [Approve / Ship ▾]`). Unify `/studio` and `/bots` onto 1 `UnifiedComposer`, 1 `AgentActionCard` trace, 1 `SubthreadHostContext`, and 1 2-Surface `SovereignStagePanel` (`canvas` | `zen`).
   - **5 Non-Overlapping Coordination Surfaces:** TopBar `Bell` = new-event deep-links; Right Inspector `Inbox/Team` = in-context approvals/questions; `/bots` = Boss & Specialist Bot delegation rooms; `/dashboard` = global multi-run waterfall & queues; `DownSidebar` = single selected `run_id` technical log tail + `ContextReceipt / ContextDelta` pill.
   - **Dual-Mode Theme Sync:** Align `.agents/rules/desktop_ui_architecture_standards.md` with `src/styles/theme.css` (`Warm Paper #faf9f6` Light & `Warm Obsidian #171716` Dark semantic tokens).

---

## 3. 1:1 Traceability Matrix, Global Guardrails & Original `600-LOC` Pre-Split Register

### 3.1. Complete Report (`§0–§14`) & Split-Brain (`SB1–SB10`) Traceability Matrix

| Source Requirement (`Report` & `Split-Brain`) | Mapped Plan Tasks |
|---|---|
| **Report §0–§2** · Proven Storage Phase 1–5 baseline & Documentation Triad / `.agents/rules` internal design sync (`SB10`) | **T-1.1, T0.0** |
| **Report §3.1** · Unified `HostSandboxSpec` across 5 launchers, raw+canonical Seatbelt/bwrap deny-read (both `bash` & `cli_harness`), Keychain + AEAD fallback, symlink-safe `High` write paths, mandatory `CUSTOS_IPC_TOKEN`, L7 `CredentialInjectingToolProxy` + `SecretGate`, pinned-IP `net_guard` (`SB3`) | **T0.1, T0.8, T1.1–T1.6** |
| **Report §3.2, §10.1** · Single `UnifiedTurnEngine` (retire fake `"governed-agent-runtime"`), universal `SteerMailbox`, round-8 checkpoint, structured `CanonicalTurnEnvelope` + `OpaqueProviderSidecar`, Block-1 KV-cache stability, `ContextCompiler` + `EpochCheckpointCompactor`, 24B streaming healer, catalog `context_window`, `FallbackRouter` + `PrivacyRouter` (`LocalOnly` / LAN `PAIR`), `safemlx` (`SB1, SB2`) | **T1.7, T1.7b, T1.8, T1.9, T4.5** |
| **Report §10.2, §10.3** · Real incremental SSE + native `tool_calls` Gateway, bidirectional `ClaudeJson` stdin & honest Tier-1 vs PTY labels, `custos start` + `custos mcp-serve` stdio, 7 Universal Harness Bus Primitives (`<= 12` default tools) + Layer-2 Optional Connectors | **T1.10, T1.11, T1.12, T1.13, T1.14** |
| **Report §10.4** · Heterogeneous multi-harness dispatch, 3-signal `OiEngine`/`GraphRuntime` waves (`WriteSetConflictChecker` x Hardware `LanePolicy` x `S1Judge`), CoW race `linked_caches` + early loser pruning, active auto-pausing `SupervisionCoordinator` watchdog (`SB4`) | **T1.15, T1.16, T1.17** |
| **Report §4.3, §6 W2, §12.2** · Strict `is_reducing`, PBO matrix fix, delete `FactorExpr` substring fallback, full economic permit digest, durable one-way Kill-Switch + `OutboxPort::cancel_pending`, zero-TOCTOU `PreTradeFirewall`, atomic single-tx paper fill + session Δ NAV, `adj_factor` + per-`bar_ts` PIT + `delisting_return`, Pearson-kurtosis/ledger DSR + purged/embargoed CSCV, physical `<profile>/oos_vault/` single-burn RPC + Tearsheet `vA<->vB` diff, `ExecutionCostModel` (`SB5`) | **T0.2, T0.3, T0.6, T2.1–T2.8** |
| **Report §4.1, §12.1** · Pre-Git Local Delta Plane (`TurnReviewLensBar` 4 lenses, `[target..latest]` rewind, repo-wide `SemanticReviewUnit` + `Reviewed` state, 3-way Subthread Apply/Discard keeping subagent blame, PTY quiescence debounce) -> ephemeral `GIT_INDEX_FILE` hunk `Ship` + `frozen_control_globs` + `SecretGate` + 0 pending `Queue Notes` + detached clean-tree Polyglot Oracle -> deterministic GitHub PR Dossier + Permit | **T3.1, T3.2, T3.3, T3.4** |
| **Report §4.2, §12.2** · Rented GPU <-> `custos-worker` fix, `SynthesisAuditBar` violation rows, lexical ALCE capped at `L1Cited` + `claim_level_transitions` + 1-shot Half-ULP `GroundedReportUpdater`, first-class SQLite `studies` + `study_id` across 8 tables (migrating `localStorage` studies), pure `&[u8]` `flate2` `/FlateDecode` PDF extractor, UI for `experiment.submit`, `curate_from_runs`, numeric `CompareToParentChart` (`SB5`) | **T0.4, T0.5, T3.5, T3.6, T3.7** |
| **Report §11.1–§11.2, §12.2** · Offline SVG `mermaid.mjs` + real `lucide-fallback.mjs` + utility CSS; continuous `Calm Copilot <-> 40/60 Proof Split <-> Pro Studio` (shared across `/studio` & `/bots`, fixing `stage-architecture.test.mjs:198`); single `UnifiedComposer` (delete `BotRoomComposer`), inline `@persona`, merged `AgentActionCard`, preloaded `katex` CSS, `DownSidebar` `ContextDelta`; Stage Markdown/Code pin, interactive Grounded Pills, colored `vA<->vB` diff, 4-domain `SpatialSelection`; single `workbenchRegistry.ts` SSOT + `DomainLabelAdapter`; retire `/dashboard` 21-RPC N+1 & 58x `custos:workspace-mutated` storm + `prefsStore` `custos.prefs.v2` (`SB6–SB10`) | **T0.7, T3.8, T3.9, T3.10, T3.11, T3.12** |
| **Report §5, §9.1–§9.5, §13, §14** · Move 22 leaked tables out of Core `custos.db` (`103 -> 81`), lock 5 Zero-Footprint & single-owner laws in `xtask`, `assistant_drafts.parent_draft_id` + Outbox operator reconciliation, declarative `AgentBlueprint` (`plan/apply`, Option C) + Runbook Presets, separate-process Personal Brokers (`LocalOnly`) + approved `safemlx` (`SB5`) | **T4.1, T4.2, T4.3, T4.4, T4.5** |

### 3.2. Global Guardrails & Original `600-LOC` Pre-Split Register on `vi`

- **Documentation Triad (`Custos/AGENTS.md` Rule 2):** Execute **T0.0** first and keep `Custos.md` -> `docs/architecture/*.md` -> `docs/development/codebase-architecture.md` synchronized whenever files/ports/boundaries change.
- **Rust & Dependency Discipline (Rules 3 & 3.2):** Zero `unwrap()`/`expect()`/`panic!()`/`unreachable!()` in production; `CancellationToken` on long loops; **0 new external Cargo crates or npm packages without explicit human sign-off** (`flate2`, `chacha20poly1305`, and `rmcp` are **already** in `Cargo.lock`; `mermaid`, `ts-rs`, `windows-sys`, `lopdf`, `safemlx_lm` require sign-off).
- **Git Discipline (Rule 5):** Never `git reset --hard`, never `git push --force`, never commit/push without explicit human authorization.
- **Mandatory Pre-Split Register (Split Cohesive Submodule BEFORE Adding Lines):**
  - **600 LOC:** `workbenches/quant/src/pack_tools.rs` (`-> pack_tools/{market,order,research}_tools.rs`), `apps/desktop/ui/src/components/shell/AppWorkspaceShell.tsx` (`-> useShellMorph.ts`), `apps/daemon/src/api/tests/sessions.rs` (`-> sessions_rewind_tests.rs`).
  - **597–599 LOC:** `ResearchSynthesisView.tsx` (599 `-> SynthesisAuditBar.tsx`), `workbenches/quant/src/services/sweep.rs` (599 `-> sweep_ledger.rs`), `platform/engine/.../execution/model.rs` (599 `-> UnifiedTurnEngine` submodules), `daemon_client.ts` (599 — barrel only), `package_management.rs` (599), `compute.rs` (599), `ExecutionView.tsx` (598 `-> ExecutionRiskControls.tsx`), `personas/mod.rs` (598), `workbenches/quant/src/services/orders.rs` (597 `-> paper_fill.rs, kill_switch.rs`), `harnesses/adapter.rs` (597 `-> adapter_sandbox.rs`), `api/builder.rs` (597), `CommandPalette.tsx` (597).
  - **575–595 LOC:** `quant/src/domain/engine.rs` (595 `-> execution_cost.rs`), `personas/rooms.rs` (595), `ArtifactsWorkbenchPane.tsx` (594), `sandbox/developer.rs` (593 `-> developer_bash.rs`), `quant_client.ts` (593), `tool_executor/executor.rs` (593 `-> path_policy.rs`), `model_helpers.rs` (588), `research/sources.rs` (586), `research/src/pack_tools.rs` (582), `AgentActionCard.tsx` (582), `workflow/mod.rs` (581), `assistant/outbox.rs` (581), `AppContext.tsx` (579 — **0 new fields!**), `context/compiler.rs` (578 `-> context/pack/delta.rs`), `copilot_tools.rs` / `boss_delegation/mod.rs` (577 `-> harness_bus_tools.rs`), `BotsWorkbenchPane.tsx` / `vector_index.rs` (576), `StageContext.tsx` / `outbox_dispatch.rs` (575 `-> useStageCompare.ts`), `DashboardPage.tsx` (572), `quant/src/repository/mod.rs` (570 `-> oos_vault.rs, paper_settlement.rs`), `materialize.rs` / `openai_gateway.rs` (559 / 558).

### 3.3. Standard PR Verification Commands

```bash
cargo run -p xtask -- check-boundaries
cargo run -p xtask -- validate-packs
cargo check -p custos-daemon --no-default-features --features lite --offline
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --offline -- -D warnings
cargo test -p custos-contracts -p custos-continuity-core -p custos-storage -p custos-integrations -p custos-engine -p custos-daemon -p custos-cloud -p custos-app-cli -p custos-sdk --lib --offline

# When Desktop / Mobile UI or smoke tests change:
npm --prefix apps/desktop/ui run build
node --test tests/desktop/canvas-smoke.mjs tests/desktop/model-catalog-smoke.mjs tests/desktop/stage-architecture.test.mjs xtask/scripts/checks-smoke.mjs
npm --prefix apps/mobile/ui run build && npm --prefix apps/mobile/ui test
```

---

## 4. Wave Dependency DAG & Disjoint Parallel Worktree Execution

```mermaid
flowchart LR
    Wm1["Wave -1: T-1.1 Storage Phase 1-5\n( Recheck recovery before rollout)"] --> W0["Wave 0: T0.0 + T0.1-T0.8\n(Docs Sync + Finish T0.4, T0.7, T0.8)"]
    W0 --> W1A["Wave 1A: T1.1-T1.6\n(HostSandboxSpec, AEAD Vault, IPC Token, Pinned SSRF)"]
    W0 --> W1B["Wave 1B: T1.7-T1.11\n(Single UnifiedTurnEngine, KV-Cache, 24B Healer, Real SSE)"]
    W1A --> W1C["Wave 1C: T1.12-T1.14\n(Custos Harness Bus 7 Primitives + Connectors)"]
    W1B --> W1C
    W1B --> W1D["Wave 1D: T1.15-T1.17\n(3-Signal Parallel OiEngine/GraphRuntime + Watchdog)"]
    W1A --> W2["Wave 2: T2.1-T2.8\n(Quant PreTradeFirewall, Cost, PIT, Physical oos_vault)"]
    W1C --> W3A["Wave 3A: T3.1-T3.4\n(Pre-Git Hunk Ship, Clean-Tree Oracle, PR Dossier)"]
    W1C --> W3B["Wave 3B: T3.5-T3.7\n(First-Class Study DB, FlateDecode PDF, Half-ULP Repair)"]
    W1B --> W3C["Wave 3C: T3.8-T3.12\n(40/60 Split, UnifiedComposer, 0 N+1, studioBus, prefsStore)"]
    W1A --> W4["Wave 4: T4.1-T4.5\n(22-Table Core Split, xtask Locks, Blueprints, Brokers, safemlx)"]
    W1D --> W4
    W2 --> W4
    W3A --> W4
    W3B --> W4
    W3C --> W4
```

Follow the dependencies above plus the H gates below. Serialize shared migration numbers, public contracts and registry edits. Worktree isolation does not authorize a remote action.

---

# PART II — DETAILED CODING-AGENT EXECUTION TASKS (`WAVE -1` → `WAVE 4`)

<a id="base-tasks"></a>

## 5. Wave -1 — Storage Phase 1–5 Baseline

| ID | Input status | Exact Files | Specification & Exit Gate |
|---|---|---|---|
| **T-1.1** | `reported complete, retest` *(uncommitted)* | 21 modified + 4 untracked files (`Cargo.toml`, `Cargo.lock`, `platform/storage/...`, `system.rs`, `reaper.rs`, `shared_capabilities_client.ts`, `StorageManagementSection.tsx`, `storage_benchmark.rs`, `custos-implementation-plan.md` §11). | Bundled SQLite `>= 3.51.3`, WAL `synchronous=FULL`, fail-closed prune, CAS snapshot pins, secret-scrubbed full-profile backup/restore, 20-agent benchmark (historical result 3,595 ops/s, rerun under H01 and H14). |

---

## 6. Wave 0 — Internal Constitution Doc Sync, Critical P0 Fixes, Worker Hardening & Stage Vendor

| ID | Input status | Files (baseline LOC) | Detailed Specification & Original acceptance scope | Acceptance Gate |
|---|---|---|---|---|
| **T0.0** | `open` | `.agents/rules/desktop_ui_architecture_standards.md` (123), `docs/architecture/{custos-unified-architecture.md, desktop-core-interaction-map.md}`, `docs/development/codebase-architecture.md` (227) | Lock the **Part I Canonical Internal Architecture** directly inside the repo before further refactors:<br>1. Update `.agents/rules/desktop_ui_architecture_standards.md` to replace legacy `#0D0E11` / `bg-white/[0.04]` / `text-white/60` rules with the live `src/styles/theme.css` dual-mode `Warm Paper (#faf9f6)` / `Warm Obsidian (#171716)` semantic tokens (`bg-canvas`, `bg-surface-0..3`, `text-fg-editor/muted/subtle`, `border-border-subtle/default`), plus the 4-Tier UI State Ownership (`StudioLayoutStore`, `studioBus`, `prefsStore`) and 40/60 Proof Split contract.<br>2. Remove phantom `pdf_ocr_router.rs` at `codebase-architecture.md:208` and document `UnifiedTurnEngine`, `HostSandboxSpec`, and `CanonicalPodId` + `DomainLabelAdapter`. | `git diff --check` + `xtask check-boundaries` green; 0 stale dark-only token rules in `.agents/rules/`. |
| **T0.1** | `reported complete, retest` | `sandbox/{mod.rs, developer.rs (593), seatbelt/mod.rs, bubblewrap/mod.rs}` | `handle_bash` defaults `allow_network: false`, `cmd.env_clear()` + 6-var allowlist, `default_developer_denied_read_paths()` (`oos_vault`, `~/.custos`, `~/Documents`, Chrome/Firefox/Arc/Safari); Seatbelt emits raw + `fs::canonicalize()` paths; bwrap masks `.custos` via `--tmpfs`. | `12/12` sandbox unit tests green. |
| **T0.2** | `reported complete, retest` | `workbenches/quant/src/services/market.rs` (547) | `is_reducing` sums `net_closing_held` across matching opposite-side open positions and enforces `0.0 < req.quantity <= net_closing_held + 1e-9` (blocks oversize position-flip `BypassExitImmunity`). | `is_reducing_rejects_position_flip_oversize_order` green. |
| **T0.3** | `reported complete, retest` | `RiskAuditPane.tsx` (498) | Removed transpose loop so `score_matrix` is `M candidates (rows) x T sub-periods (columns)` matching `pbo.rs:68`. | Desktop build + `canvas-smoke.mjs` green. |
| **T0.4** | `reported partial` | `audit_client.ts`, `ResearchSynthesisView.tsx` (599 -> split `SynthesisAuditBar.tsx`), `synthesis_audit.rs` (208) | **Prior observation.** `report_body` added to `audit_client.ts`; `evidenceLinks[].passageAnchorId` mapped into `source_ids` and `[title, summary]` sent as `report_body`.<br>**Target to recheck.** Extract `SynthesisAuditBar.tsx` (dropping `ResearchSynthesisView.tsx` `< 560` LOC) and render concrete `grounding_violations` table rows (`claimed value` vs `verified source number`) inline beneath the Audit button instead of toast-only counts. | Fabricated number in `report_body` renders visible violation row in `SynthesisAuditBar`. |
| **T0.5** | `reported complete, retest` | `rented_gpu/mod.rs`, `custos-worker.rs` (286) | Added `^[a-zA-Z0-9_-]{1,128}$` SSH ID validation and `resolve_execute_recipe_dir` accepting `<run_dir>`, `--run-dir`, `--attempt-id`, `--recipe-id`. | `custos-worker` CLI & injection tests green (`3/3`). |
| **T0.6** | `reported complete, retest` | `workbenches/quant/src/domain/factor_dsl.rs` (218) | Deleted substring fallback (`contains("rsi")`, `"sma"`, `"mom"`, etc.) and `extract_numbers`; returns `Err(DomainError::Validation(...))` on any AST parse error. | `"rsi_broken((("` and `"sma(close, 5"` rejection tests green. |
| **T0.7** | `reported partial` | `build-stage-vendor.mjs`, `public/stage-vendor/{lucide-fallback.mjs, mermaid.mjs}`, `artifactSandboxDocs.ts` (207) | **Prior observation.** Real SVG icon geometry (198.4 KB, 30 core icons + `<rect>` fallback) generated in `lucide-fallback.mjs`.<br>**Target to recheck.** *(1)* Emit zero-dependency offline SVG `mermaid.mjs` (`flowchart TD/LR`, `sequenceDiagram`, `stateDiagram-v2`) from `build-stage-vendor.mjs` so `import('/stage-vendor/mermaid.mjs')` (`artifactSandboxDocs.ts:186`) renders crisp offline `<svg>` diagrams today with 0 new npm packages (or bundle full `mermaid` if human approves adding it under Rule 3.2); *(2)* expand offline utility CSS (`grid-cols-*`, `bg-*`, `text-*`, `shadow-*`, tables, SVG charts) in `artifactSandboxDocs.ts`. | `public/stage-vendor/mermaid.mjs` exists (0 CDN URLs); Stage renders Mermaid offline to `<svg>` without `<pre>` fallback. |
| **T0.8** | `reported partial` | `apps/daemon/src/bin/custos_worker_mod/keeper.rs` (~335) | **Prior observation.** `cmd.env_clear()` + 6-var allowlist in `run_keeper` and `run_execute_recipe`.<br>**Target to recheck.** Validate `spec.program` / `launch.json` `argv[0]` allowlist, wrap execution through `HostSandboxSpec`, and verify `frozen_control_globs` hash before executing AND before writing exit receipt. | Modified frozen file aborts `run_execute_recipe` fail-closed; non-allowlisted binary rejected. |

---

## 7. Wave 1 — Zero-Trust Host Spine, Single `UnifiedTurnEngine`, `Custos Harness Bus` & 3-Signal Parallel Engine

### Wave 1A — Laptop Zero-Trust Host & Egress Spine (`SB3`)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T1.1** | `reported partial` | `apps/daemon/src/runtime.rs`, `oauth_callback/server.rs`, `platform/integrations/src/credentials/` | **Prior observation.** Shared `CustosRuntime::build_default_vault()` defaults to `KeyringCredentialVault`.<br>**Target to recheck.** Replace base64 `FileCredentialVault` fallback with `XChaCha20-Poly1305` AEAD-encrypted file vault (reusing `chacha20poly1305` already in `Cargo.lock` / `custos-continuity-core`); 0 base64 plaintext secret files on disk. | Default selects OS Keychain; explicit file fallback writes authenticated ciphertext only. |
| **T1.2** | `reported partial` | `sandbox/mod.rs`, `developer_bash.rs`, `mcp/adapters/client/transports.rs`, `adapter_sandbox.rs`, `notebook/driver.rs`, `keeper.rs` | **Prior observation.** `env_clear()` + allowlist in `developer.rs`, `mcp/transports.rs`, `keeper.rs`.<br>**Target to recheck.** Route all 5 subprocess launchers (`developer`, `harnesses/adapter`, `mcp/transports`, `notebook/driver`, `keeper`) through ONE canonical `HostSandboxSpec` builder (`allow_network: false` default on MCP stdio unless server config declares `egress_domains`). | Parent `SECRET_TOKEN=xyz` absent and network OFF by default across all 5 child types. |
| **T1.3** | `reported partial` | `seatbelt/mod.rs`, `bubblewrap/mod.rs`, `harnesses/adapter.rs` (597 -> `adapter_sandbox.rs`) | **Prior observation.** `developer_bash` denies `~/.custos`, `oos_vault`, `~/Documents`, browser profiles (raw + canonical); `adapter.rs` logs warning on `CUSTOS_CLI_SANDBOX=0`.<br>**Target to recheck.** *(1)* Wire `default_developer_denied_read_paths()` into `SeatbeltSandbox::cli_harness` (`seatbelt/mod.rs:43-53`) and `BubblewrapSandbox::cli_harness` (`bubblewrap/mod.rs:34-43`) too (keeping `deny_keychain: false` only where CLI OAuth requires it); *(2)* restrict `CUSTOS_CLI_SANDBOX=0` to explicit debug/unsafe profile opt-in + durable audit event. | Both `developer_bash` AND `cli_harness` profiles deny `~/.custos`, `oos_vault`, `~/Documents`, and browser dirs. |
| **T1.4** | `reported partial` | `tool_executor/parsing.rs` (370), `path_policy.rs` (split from `executor.rs` 593) | **Prior observation.** `is_high_risk_write_path()` escalates `.git/hooks`, `.git/config`, `.vscode/`, `.custos/`, `oos_vault/`, `.env*` to `RiskLevel::High`; price/PIT ingest tools raised to `Medium`.<br>**Target to recheck.** Split `path_policy.rs` from `executor.rs` to canonicalize target & parent directories before write/edit so an in-workspace symlink pointing to `.git/hooks/pre-commit` is caught as `High`; attach source provenance metadata on `quant_market_fetch_public`. | In-workspace symlink -> `.git/hooks` requires `High` Permit; price ingest stores provenance. |
| **T1.5** | `reported partial` | `credential_proxy.rs`, `http_server/{security,caller_scope}.rs`, `apps/daemon/src/main.rs:132`, `global_events.ts:52`, `windows_job.rs` | **Prior observation.** `validate_egress_url(url, allowed_domains)` + subdomain-spoof tests.<br>**Target to recheck.** *(1)* Auto-generate & persist per-profile `CUSTOS_IPC_TOKEN` (`0600` / Keychain) so tokenless loopback requests return `401` (never `CallerScope::Owner`); scrub `?token=` from logs and issue short-lived SSE ticket on non-loopback/LAN; *(2)* wire `CredentialInjectingToolProxy` (`{{secret:REF}}` injection + 0 redirects + outbound `SecretGate` scan) into live HTTP/MCP egress; *(3)* add `shortcut:` comment on `windows_job.rs` (`windows-sys` deferred per Rule 3.2). | Prompt-injection suite: vault read blocked, `evil.test` egress blocked, `.git/hooks` needs Permit, tokenless loopback -> `401`. |
| **T1.6** | `reported partial` | `platform/integrations/src/protocols/net_guard.rs` (189), `application/integrations/browser/inspection.rs` | **Prior observation.** `inspection.rs` calls `resolve_and_vet_host(..., false)` + `redirect::Policy::none()`.<br>**Target to recheck.** Pin the vetted IP directly on `reqwest::Client::builder().resolve(&host, vetted_addr)` (zero DNS-rebinding TOCTOU) and wrap extracted `compact_text` with `net_guard::fence_untrusted_web_content`. | `127.0.0.1`, `169.254.169.254`, and DNS rebinding rejected; web text fenced. |

### Wave 1B — Single `UnifiedTurnEngine`, KV-Cache Prefix Stability & Real SSE Gateway (`SB1`, `SB2`)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T1.7** | `open` | `model.rs` (599 -> `UnifiedTurnEngine` submodules), `model_helpers.rs` (588) | Add universal per-run `SteerMailbox` polled between tool rounds in LLM/Local execution so `v1.sessions.steer` works identically across Cloud LLM, Local MLX/Ollama, and CLI harnesses. When `round == MAX_TOOL_ROUNDS` (8) with pending tool calls, emit `"status": "round_limit_reached"`, persist resumable `checkpoint_messages`, and surface UI "Continue". | Mid-run steer injects directive on round 2 in `model` mode; round 8 emits resumable checkpoint. |
| **T1.7b** | `reported partial` | `execution/runtime_port/{mod.rs, loop_turn.rs}`, `apps/daemon/src/bootstrap/coordinators.rs:189-215`, `runner.rs`, `model.rs` | **Prior observation.** Moved `--- Steering Guidance ---` after Context Items & Recalled Memory in `loop_turn.rs`.<br>**Target to recheck.** **Eliminate `SB1` completely:** merge `TaskRuntime::execute_model_turn` and `GovernedAgentRuntime` into ONE `UnifiedTurnEngine` in `platform/engine/src/execution/` and remove the fake `"governed-agent-runtime"` registration from `HarnessRegistry` (`coordinators.rs:189-215`). Lock **Block 1** (`System Policy Pin` + sorted `<= 12` active-pod tool schemas) byte-identical across turns; append dynamic `Steering` / `RepoMap` / `ContextDelta` (`untrusted`) strictly to **Block 3 (tail user turn)**. | Byte-comparison test proves Block 1 prefix is 100% identical across turns 1, 2, and steered turn 3; only 1 LLM turn loop exists in `platform/engine`. |
| **T1.8** | `reported partial` | `router/provider.rs:193-260`, `fallback.rs:132`, `healing.rs`, `model_context_window.rs` (28) | **Prior observation.** `healing.rs` buffers once `<tool_call` / `<function=` appears in `accumulated_text`.<br>**Target to recheck.** *(1)* Add 24-byte trailing partial-tag holdback FSM in `healing.rs::stream` so split tags (`"<tool"` + `"_call>"`) leak 0 XML chars while prose streams at `0ms` TTFT; *(2)* preserve structured `CanonicalTurnEnvelope` (`Text \| Image \| ToolUse \| ToolResult`) in `provider.rs` + `OpaqueProviderSidecar` (replay reasoning signatures only on matching provider family, drop cleanly on switch); *(3)* wire `FallbackRouter` + `PrivacyRouter` (`LocalOnly` routes strictly to MLX/Ollama/`llama-server`/trusted LAN `PAIR`, never Cloud); *(4)* resolve real catalog `context_window` in `model_context_window.rs` and expose it to UI. | Split `"<tool"` + `"_call>"` leaks 0 chars; cross-provider switch drops sidecar cleanly; `LocalOnly` refuses cloud fallback; catalog 32k/200k window honored. |
| **T1.9** | `open` | `context/pack/{mod.rs, redaction.rs, delta.rs (new)}`, `context/epoch_compactor.rs` (179), `UnifiedTurnEngine` receipt module | **Eliminate `SB2`:** Wire `ContextCompiler` + unwired `EpochCheckpointCompactor` (`sticky_drop_index` + `elide_completed_tool_arg >= 1024 chars`) into `UnifiedTurnEngine`. Upgrade `SecretRedactor` to `SecretGate` standard (12 prefixes, PEM keys, contextual ASCII entropy `> 4.5`, skipping 40/64-char Git OIDs, lockfiles, UTF-8 prose). Compute real SHA-256 `redaction_digest` + `ContextDelta(turn N vs N-1)`. | Secret input produces real `redaction_digest`; Git OIDs are not falsely redacted; epoch reset preserves `[turn_0, turn_1]` & Block-1 cache prefix. |
| **T1.10** | `open` | `openai_gateway.rs` (558 -> `openai_gateway_sse.rs`, `openai_gateway_mcp.rs`) | Replace unary-then-dump fake SSE with true incremental streaming (`Chunk`, `Thinking`, `ToolCall {id, type, function}`, multimodal `content`, `reasoning_effort`). Check budget before opening stream; record usage receipt on close. | Streaming test receives `>= 2` incremental SSE chunks before `[DONE]` + native `tool_calls`. |
| **T1.11** | `reported partial` | `harnesses/spec.rs`, `harnesses.json`, UI harness selector | **Prior observation.** `StreamProtocol::uses_interactive_stdin()` returns `true` for `ClaudeJson`.<br>**Target to recheck.** Expose honest 2-tier maturity classification in catalog/UI: **Tier-1 Native** (`custos-native`, `claude-code`, `codex`, `opencode`, `acp`) vs **Generic PTY Best-Effort** (42 `plain_text` entries). | `ClaudeJson` stdin test + UI Tier-1 vs PTY badge check. |

### Wave 1C — `Custos Harness Bus` (7 Universal Primitives + Layer-2 Optional Connectors)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T1.12** | `reported partial` | `openai_gateway_mcp.rs`, `caller_scope.rs`, `apps/cli/src/{lib.rs, commands.rs, start.rs, mcp_serve.rs (new)}` | **Prior observation.** Removed `"datasets_curate"` from agent MCP catalog; fixed `apps/cli/src/start.rs` `"v1.harness.list"` typo and dynamic `ProfileResolver::read_http_port()`.<br>**Target to recheck.** *(1)* Replace fake `"custos_plan_scout" => "v1.workspaces.list"` (`openai_gateway.rs:403`) with real writer-free `v1.scout.plan` (`<= 600` tokens RepoMap/Study map); *(2)* apply sanitized env/sandbox policy on `custos start` `exec = true`; *(3)* add `custos mcp-serve` stdio subcommand in `apps/cli` forwarding line-delimited JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`) over `custos-sdk::LocalApiClient` (**0 `custos-integrations` import in `apps/cli` — respects `check_deps.sh` Trap 5!**). | `custos mcp-serve` passes stdio `initialize`/`tools/list`/`tools/call` round-trip; `xtask check-boundaries` green. |
| **T1.13** | `open` | `tool_executor/harness_bus_tools.rs` (new), `conv_recall_tool.rs`, `blackboard.rs`, `mcp_tool_search.rs`, `copilot_schemas.rs` | Expose all **7 Universal Cross-Harness Primitives** across `UnifiedTurnEngine` + MCP (`<= 12` default visible tools):<br>1. `cas_slice_read(hash, offset, lines)` & `cas_grep(hash, pattern)`<br>2. `custos_list_failed_attempts(scope_id)` (`<= 400` tokens negative knowledge)<br>3. `blackboard_read/write(key, urr)` + `scope_id`-isolated cross-session `conv_recall`<br>4. `custos_blame_resolve(file, line)` + real `custos_plan_scout`<br>5. `system_decide` defaulting to a diverse provider family (`ReviewerLineage::is_diverse`)<br>6. `ask_human(question, options)`, `request_permit(intent_digest)`, `checkpoint_rewind(turn_id)`<br>7. `skill_read(skill_id)` alongside `skills_list` & `mcp_search_tools`. | Unit + MCP tests verify `PathSandbox`, `scope_id` isolation, token caps, and `<= 12` default tool ceiling. |
| **T1.14** | `open` | `fetch_url.rs`, `web_extract.rs`, `workbenches/research/src/pack_tools.rs` (582), `vector_index.rs` (576) | Wire Layer-2 Optional Retrieval Connectors behind `AgentBlueprint` + `#[cfg(feature = "cluster-...")]`: *(1)* `http_fetch` & `web_extract` via pinned-IP `net_guard` + `egress_domains`; *(2)* optional `WebSearchPort` (BYOK Tavily/Brave/Exa or local SearXNG); *(3)* `v1.research.index.search_hybrid` filtered by `study_id`; *(4)* bounded `dataset_query_slice` over `ColumnarFrame`/CSV/read-only SQLite; *(5)* hide `browser_*` tools when Browser connector is disabled. | Disabled connectors emit 0 tool schemas; SSRF URLs fail closed. |

### Wave 1D — 3-Signal Parallel Execution Core & Active Watchdog (`SB4`)

| ID | Input status | Exact Files (LOC) | Detailed Specification | Exit Criteria |
|---|---|---|---|---|
| **T1.15** | `open` | `personas/{mod.rs:493, rooms.rs:352}`, `boss_delegation/{worker_dispatch.rs:310, race_dispatch.rs:457, child_runner.rs:270}`, `observer.rs:207`, `triage.rs`, `outbox.rs`, `review_anchor.rs`, `automation.rs`, `background.rs` | Remove blind `.with_preferred_mode("model")` overrides across all 10 dispatch sites whenever `NodePlacement`, Bot profile, or race candidate specifies a concrete harness (`claude-code`, `codex`, `opencode`, `acp`, `native:mlx`). Propagate `parent_effort` and `PrivacyTier` to child runs. | `spawn_candidate_race` runs mixed `claude-code` + `codex` + `model` candidates concurrently reporting to `Blackboard`. |
| **T1.16** | `open` | `oi/{persona_executor.rs, write_set.rs}`, `graph_runtime.rs` (548), `model_helpers.rs:246`, `race_dispatch.rs` (549) | 1. Propagate shared `CancellationToken` through `TaskRuntimeStepExecutor::execute_step`.<br>2. **3-Signal Planner:** Disjoint `write_set` -> parallel `GraphRuntime` `JoinSet` wave; overlapping `write_set` + high `S1Judge` uncertainty (`< 0.70`) -> `T4_CandidateRace` on CoW worktrees (`room_isolation.rs`) with read-only `linked_caches` symlinks + isolated `CUSTOS_PORT_BASE = 10000 + slot * 100`; deterministic overlap -> `T2_Pipeline`.<br>3. **Early Pruning & 3-Way Join:** First branch passing Oracle + cross-model reviewer sends `SIGKILL` to loser process groups, reclaims CoW worktrees, and checks merge cleanly via `ShadowGitPort` (`git merge-tree --write-tree`).<br>4. **Hardware `LanePolicy`:** Cloud API = `4–8` lanes; Local Apple Silicon / single GPU = `1` heavy lane + `1` reserved `Interactive Lane` for chat. | Disjoint 3-node DAG completes in ~1x wave latency; winner cancels losers `<= 1s`; local GPU never starves interactive chat. |
| **T1.17** | `open` | `watchdog.rs` (547), `supervision/{coordinator.rs, processor.rs:311}`, `bootstrap/workbenches.rs:83` | When critical rules trip (`RepeatedToolRule`, `RepeatedErrorRule`, `NoActivityRule`, `PossibleLoopRule`) or USD budget hits cap, trigger run `CancellationToken` / pause hook, save checkpoint, and create 1 `NeedsYou` triage item with evidence. | 5x identical failing tool call auto-pauses run & emits 1 `NeedsYou` item. |

---

## 8. Wave 2 — Quant & Fintech Zero-TOCTOU Firewall, Execution Cost, PIT Data & Physical `oos_vault/` (`SB5`)

> **Lean Scope & Layering Lock:** Research-first + Paper OMS by default (live exchange connectors remain behind a separate post-Wave-2 opt-in gate). All HTTP stays in `platform/integrations/src/protocols/ohlcv_feed.rs`; `workbenches/quant/src/domain` stays 100% Zero-I/O; file/SQLite persistence lives in `workbenches/quant/src/repository/`. Gate daemon bindings with `#[cfg(feature = "cluster-quant")]`.

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T2.1** | `reported partial` | `application/quant/orders.rs`, `workbenches/quant/src/services/orders.rs` (597 -> `paper_fill.rs`, `kill_switch.rs`), `ExecutionView.tsx` (598 -> `ExecutionRiskControls.tsx`) | **Prior observation.** Blocked `"auto_issue"` when `!cmd.execute_paper` on `approve` and `close_position`.<br>**Target to recheck.** Hash full economic fields `{order_id, symbol, side, qty, order_type, limit_price, mode, task_id, strategy_id}` into permit `argument_digest`; freeze economic ticket fields after creation and re-verify digest at `approve_order`. | Mutated `qty` or `limit_price` post-draft fails approval; non-paper `"auto_issue"` returns `Unauthorized`. |
| **T2.2** | `open` | `kill_switch.rs`, `workbenches/quant/migrations/0047_quant_risk_state.sql` (new), `platform/contracts/src/authority/ports.rs` (`OutboxPort`), `pack_tools.rs` (600 -> split first!), `ExecutionRiskControls.tsx` | Persist `kill_switch_active`, `reason`, `triggered_by`, `triggered_at` in `0047_quant_risk_state.sql`. Add `OutboxPort::cancel_pending(entry_id, reason)` canceling `Draft`/`AwaitingPermit`/`Approved`/local `Routed` orders. Enforce **one-way** agent tool `quant_emergency_kill_switch` (`activate = true` only; disarm requires Owner Permit). Collapse duplicate UI Kill-Switch / Live Risk strips into one. | Kill-switch survives restart; agent cannot disarm it; approved orders cancelled locally. |
| **T2.3** | `open` | `workbenches/quant/src/domain/{risk.rs, gate.rs}`, `services/{market.rs, orders.rs}` | Unify into ONE pure `PreTradeFirewall::evaluate()` called synchronously at **BOTH `create_orders` AND `approve_order`**: *(1)* Durable Kill-Switch -> *(2)* Strict `is_reducing` -> *(3)* Symbol allowlist -> *(4)* Fat-finger price collar vs last verified bar close + max order notional -> *(5)* Sliding-window order rate-limit -> *(6)* `RiskPermitConfig` (max drawdown, leverage, daily notional). | Unit tests cover every breach + draft->drift->approve TOCTOU rejection. |
| **T2.4** | `open` | `paper_fill.rs`, `workbenches/quant/src/repository/mod.rs` (570 -> `paper_settlement.rs`) | Add `QuantPort::settle_paper_fill_atomic(...)` executing `save_fill` + position `upsert/delete` (including split close) + `update_order_ticket(Filled)` + **session Δ position & Δ NAV snapshot row** (`AlphaRiskDeltaLens`) inside **one SQLite transaction**. | Fault injection on ticket update rolls back fill, position, and NAV delta 100%. |
| **T2.5** | `open` | `platform/integrations/src/protocols/ohlcv_feed.rs` (526), `materialize_pit.rs` (split from `materialize.rs` 559), `pit_catalog.rs` | Parse Yahoo `events=div,splits` & `adjclose` in `ohlcv_feed.rs`; apply uniform `adj_factor = adj_close / close` across OHLC for signals/returns while keeping raw `close` for notional/tick execution. Replace single `get_universe_as_of(code, as_of_ts)` with per-`bar_ts` membership check + `delisting_return` on final bar of delisted symbols. | 2:1 split causes 0 fake crash; 2024 index entrant excluded from 2022 backtest bars. |
| **T2.6** | `open` | `deflated_sharpe.rs`, `sweep_ledger.rs` (split from `sweep.rs` 599), `pbo.rs`, `study_ledger.rs`, `backtest.rs:331-345` | Compute empirical `skewness`, **Pearson kurtosis** (`m4 / m2^2`, `= 3.0` Gaussian, matching `backtest.rs:342` `((kurt - 1.0) / 4.0)`), and timeframe `periods_per_year`; pull `N_trials` & trial Sharpe variance from `quant_trial_ledger`. Add `purge_bars` (label horizon) + `embargo_bars` (`ceil(0.01 * T)`) to `calculate_pbo_cscv`. | Heavy-tailed negative-skew series & higher `N_trials` lower DSR; boundary bars purged/embargoed in CSCV. |
| **T2.7** | `open` | `workbenches/quant/src/repository/oos_vault.rs` (new — **NOT in `domain/`!**), `application/quant/study_ledger.rs`, `0047_quant_risk_state.sql`, `RiskAuditPane.tsx` | Physically store holdout bar strips in `<profile_root>/oos_vault/` with SHA-256 manifest (denied by Seatbelt/bwrap in `T0.1`/`T1.3`; absent from normal `quant_bars_read`). Expose ONLY via owner-gated `v1.quant.holdout.burn` calling `consume_holdout_burn` atomically BEFORE reading bytes. Add Tearsheet `vA <-> vB` comparison (`Δ Sharpe`, `Δ MaxDD`, `Δ Turnover`, `Δ Stress 2x/3x`) + exact `evaluate_pinned` field/bar mismatch diagnostics. | `quant_bars_read` returns 0 holdout bars; second `burn` fails with `quota exhausted`; Tearsheet `vA <-> vB` renders deltas. |
| **T2.8** | `open` | `workbenches/quant/src/domain/execution_cost.rs` (split from `engine.rs` 595) | Replace flat `slippage_bps: 2.0` with pure `ExecutionCostModel`: flat bps preset OR square-root market-impact `k * sigma * sqrt(qty / adv)` + max `%` bar-volume participation cap / liquidity warning. | Large order vs low bar volume increases impact cost & emits participation-cap warning. |

---

## 9. Wave 3 — Pre-Git Delta Review, First-Class Research Studies & Unified Fluid Desktop UI/UX (`SB5–SB10`)

### Wave 3A — Coding Studio: Pre-Git / Pre-GitHub Local Delta Referee (`#[cfg(feature = "cluster-coding")]`)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T3.1** | `reported partial` | `TurnReviewLensBar.tsx`, `file_history_diff.rs`, `session_rewind.rs` | **Prior observation.** Rewind passes contiguous `[target..latest]` turn slice (`turns.slice(selectedTurnIdx)`).<br>**Target to recheck.** Wire `ReviewLensMode` (`working_tree`, `since_last_review`, `turn`, and `candidate` `A <-> B`) in `TurnReviewLensBar.tsx` to `v1.sessions.file_history.diff` / candidate diff RPC while preserving `HumanEdit` dirty-file conflict protection. When a repo is already open in Coding, land directly on active File/Diff + Chat/Terminal (skip full-page onboarding clutter). | Switching lenses updates diff canvas from CAS history; T1->T2 rewind succeeds; T1->HumanEdit->T2 blocks with exact path. |
| **T3.2** | `open` | `DiffReviewBlameBar.tsx`, `review_units.rs`, `review_subthread.rs` (537), `review_subthread_apply.rs`, `pty_blame.rs:94` | Pass full workspace diff into `v1.review.units.list` (`TrustAndAuthority > TestIntegrity > BehaviorChange > RefactorAndFormatting`), persist per-unit `reviewed` keyed by `tree_oid`, surface `tampering_flags`. Complete `SubthreadHostContext` `Promote to Fork -> 3-way Apply / Discard` preserving subagent `CausalBlameHunk` actor. Replace fixed `sleep(2s)` in `pty_blame.rs:94` with capped output-quiescence debounce. | `migrations/` & `#[ignore]` sort first; Apply keeps subagent blame; 3s CLI run attributes edits to CLI turn. |
| **T3.3** | `open` | `platform/contracts/src/resources/shadow_git.rs`, `platform/integrations/src/filesystem/workspace/{shadow_git.rs, oracle_runner.rs (new)}`, `apps/daemon/src/application/git_projection.rs` | **Respect `check_layering.sh` Trap 1 (0 `Command::new` in `apps/daemon/src/application`!):**<br>1. Add `ShadowGitPort::build_hunk_tree_oid(repo_dir, approved_patches)` & `diff_tree_paths` in `LocalShadowGitAdapter` (`GIT_INDEX_FILE` -> `git read-tree <approved-base-oid>` -> `git apply --cached with validated context` -> `git write-tree` — 0 `.git/index` mutation).<br>2. Add `CleanTreeOraclePort` in `platform/integrations/.../oracle_runner.rs` executing `pre_projection_checks` & Polyglot Oracle (`cargo`/`npm`/`pytest`) on a **clean checkout of a temporary commit with exactly the reviewed tree**.<br>3. In `git_projection.rs`, block `Ship` if: *(a)* `frozen_control_globs` changed, *(b)* `SecretGate` blocks the candidate diff, *(c)* unresolved `Queue Notes` exist or `TrustAndAuthority`/`TestIntegrity` units are unreviewed (unless Permit override), or *(d)* clean-tree Oracle fails. | Partial hunk stage commits exact reviewed tree without touching `.git/index`; touching `tests/**`, leaking a key, or unreviewed `TrustAndAuthority` unit blocks `Ship`. |
| **T3.4** | `open` | `apps/daemon/src/application/workspaces/github.rs`, `git_projection.rs`, `FilesCommitBar.tsx` | Build deterministic `build_pr_dossier(...)` from verified records (`SemanticReviewUnit` table, attribution with unknowns, clean-tree Oracle results and digests). Keep intent IDs and private evidence links local. Publish only approved fields after preview under §22.6. Gate `git push` & `METHOD_GITHUB_PRS_CREATE` behind Owner `Permit`. | PR body matches exact verified evidence; unpermitted PR creation fails closed. |

### Wave 3B — Research Studio: First-Class SQLite `Study`, `flate2` PDF & Half-ULP Repair (`#[cfg(feature = "cluster-research")]`)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T3.5** | `reported partial` | `workbenches/research/src/{domain/claim.rs, verifiers/alce.rs, pack_tools.rs}`, `synthesis_audit.rs`, `platform/engine/src/evidence/grounded_report.rs` | **Prior observation.** Capped `alce_lexical_signal_v1` at `ClaimGroundingLevel::L1Cited` (`claim.rs` & `alce.rs`).<br>**Target to recheck.** *(1)* Persist `claim_level_transitions` audit log on `L0<->L3` upgrades and source-hash-drift downgrades; *(2)* wire unwired `GroundedReportUpdater::update_with_one_retry` into `synthesis_audit.rs:58-70` for 1-shot Half-ULP self-repair before fail-closed rejection. | Lexical score 0.95 stays `L1Cited`; semantic/human reaches `L2Verified`; 1-shot retry repairs rounding slip or rejects fabricated figure. |
| **T3.6** | `open` | `workbenches/research/migrations/research_schema.sql` (143), `workbenches/research/src/{repository/, services/pdf_extract.rs (new)}`, `application/research/{sources.rs, synthesis_audit.rs}`, `useSidebarLifecycle.ts:10-27,79-135` | **Respect `check_layering.sh` Trap 2 (0 `std::fs` / `reqwest` in `apps/daemon/src/application/research`!) & eliminate `SB5` Research `localStorage` leak:**<br>1. Create first-class `studies` table (`study_id`, `title`, `root_path`, `created_at`, `archived_at`) + add `study_id TEXT NOT NULL DEFAULT 'default'` + indexes across all 8 tables in `research_schema.sql`; filter every query/RPC/hybrid-search by `study_id` and run a one-time lossless UI migration importing legacy `custos.research.studies-list` / `custos_project_research_path` into `wb_research.sqlite`.<br>2. Implement pure byte-slice `pdf_extract.rs` in `workbenches/research/src/services/` using **`flate2` already in `Cargo.lock`** (0 new crates!) to decompress `/FlateDecode` PDF streams, extract `BT..ET` text + `Td`/`Tm` coordinates for passage anchors, and mark image-only scanned PDFs honestly as `needs_ocr`. | Studies persist in `wb_research.sqlite` (legacy `localStorage` auto-imported); Study A never leaks Study B rows; FlateDecode text vs scanned PDFs classify accurately. |
| **T3.7** | `open` | `ArtifactsWorkbenchPane.tsx` (594), `CompareToParentChart.tsx`, `NotebookWorkbenchPane.tsx` (558) | Wire UI triggers to `v1.experiment.submit` and `v1.datasets.curate_from_runs` (with explicit consent modal + `corpus_evaluator_registry` check). Upgrade `CompareToParentChart.tsx` from 3 binary bars to numeric `hyperparams`, `metrics`, and `source_digest` diff (`EvidenceDeltaLens`). Filter `ArtifactsWorkbenchPane.tsx` by active `study_id` and collapse duplicate Synthesis headers. | Smoke tests cover experiment submit, consent-gated dataset curation, and numeric parent-vs-child experiment diff. |

### Wave 3C — Desktop UI/UX Full Internal Convergence (`SB6–SB10`)

| ID | Input status | Exact Files (LOC) | Detailed Specification & Original acceptance scope | Exit Criteria |
|---|---|---|---|---|
| **T3.8** | `open` | `canvas_layout.ts` (355), `useShellMorph.ts` (split from `AppWorkspaceShell.tsx` 600), `BotsRoomPage.tsx:205` (371), `SovereignStagePanel.tsx:31`, `placement.ts`, `tests/desktop/stage-architecture.test.mjs:198`, `src/studio/StudioLayoutStore.ts` (new) | **Eliminate `SB7` & unify Stage across `/studio` and `/bots`:**<br>1. Allow pinned cross-domain Proof tabs in `canvas_layout.ts` (`sanitizeScopeTabs` preserves Stage/Diff/PDF/Tearsheet companion split launched from Copilot): `40%` live chat left and `60%` Proof Surface right, auto-collapsing Left Rail when center `< 960px`, with single 4-cluster Proof Action Bar `[Lens ▾] · [Audit] · [Ask Why / Steer] · [Approve / Ship ▾]`.<br>2. Change `SovereignStagePanel` default `variant` from `'dock'` to `'canvas'`, unify `BotsRoomPage.tsx` onto the shared Stage split controller, and reconcile `stage-architecture.test.mjs:198` (`P2`) with the 2-Surface (`canvas` `>= 1024px` or `zen` `< 1024px`) contract.<br>3. Move layout/morph state into `StudioLayoutStore.ts` (`0` new fields in `AppContext.tsx`) and verify 1-click **Runbook Presets** from Copilot. | Opening an Artifact/Diff/Tearsheet in Copilot preserves chat scroll & 40/60 split; `stage-architecture.test.mjs` passes **122/122**. |
| **T3.9** | `open` | `UnifiedComposer.tsx` (489), `BotRoomComposer.tsx` (400 — **delete**), `BotsWorkbenchPane.tsx` (576), `ConversationMessageRow.tsx:188`, `TaskAnchorBanner.tsx`, `ModelRow.tsx`, `AgentActionCard.tsx` (582), `DownSidebar.tsx` | **Eliminate `SB1/SB2/SB9` in Chat UX:**<br>1. Merge BotRoom features into `UnifiedComposer.tsx` (`@file`, `/skill`, `@bot`, `#claim` inline chips) and **delete `BotRoomComposer.tsx`**.<br>2. Remove `if (session.nativeHarnessId)` steer gating in `UnifiedComposer.tsx:208` & `ConversationMessageRow.tsx:189` (using universal `SteerMailbox` from `T1.7`), and replace the regex `contextBudget` guess (`UnifiedComposer.tsx:226-235`) with probed catalog `context_window` (`T1.8`).<br>3. Render `@persona` delegations inline via `BotDelegationRow`; hide `TaskAnchorBanner` on plain chat; cap `ModelRow.tsx` to 3 chips (`Local/Enclave/External` · `Context` · `Effort`); merge `ThinkingGhostBlock` + `TurnPreExecutionRail` into `AgentActionCard` (split sub-view `< 600` LOC); preload `katex.min.css`; render `ContextReceipt` + `ContextDelta` pill (`+2 files · -1 trimmed · 0 secrets`) in `DownSidebar.tsx`. | `npm run build` + `canvas-smoke.mjs` green; 0 imports of `BotRoomComposer.tsx`; Enter mid-run steers both `model` and CLI runs; `DownSidebar` shows live `ContextDelta`. |
| **T3.10** | `reported partial` | `artifactTypes.ts`, `SovereignStagePanel.tsx`, `StageCodeViewWithEdit.tsx`, `useStageCompare.ts` (split from `StageContext.tsx` 575) | **Prior observation.** `artifactTypes.ts` keeps inline fenced `html/svg/mermaid/tsx/jsx` blocks alongside `publish_artifact`.<br>**Target to recheck.** Add 1-click "Open in Stage" on long Markdown/Code blocks; pass `buildMarkdownComponents` into `StageCodeViewWithEdit.tsx` so `<claim/>`, `<metric/>`, `<file/>` Grounded Token Pills stay interactive inside Stage; replace `<pre>` compare (`SovereignStagePanel.tsx:355`) with colored `ArtifactDiffView` supporting arbitrary `vA <-> vB`; inline local study SVG/PNG as safe `data:` URLs; verify all 4 domain `SpatialSelectionAdapter` paths open `SubthreadHostContext`. | `stage-architecture.test.mjs` covers `v1 <-> v3` colored diff, interactive Grounded Pills in Stage, and fenced Mermaid + `publish_artifact`. |
| **T3.11** | `reported partial` | `RightSidebar.tsx`, `src/architecture/workbenchRegistry.ts` (329), `components/workbenches/registry.tsx` (166), `registerStagePods.ts` | **Prior observation.** Removed dead `renderedTabId === 'stage'` branch in `RightSidebar.tsx`.<br>**Target to recheck.** **Eliminate `SB6`:** remove dead `'stage'` from `RightSidebarTab` union in `workbenchRegistry.ts:21`; make `workbenchRegistry.ts` the single SSOT feeding `registry.tsx`, `workbenchResources`, and `registerStagePods.ts`; expose `DomainLabelAdapter` rendering `ScopeId` as `Space` / `Repo · Worktree` / `Study` / `Strategy Book`. | `xtask check-boundaries` + `canvas-smoke.mjs` green; Copilot & Research hide Git/Worktree labels. |
| **T3.12** | `open` | `apps/daemon/src/application/governance.rs` (276), `DashboardPage.tsx` (572), `BotsRoomPage.tsx:96-108`, `GovernanceContext.tsx` (376), `src/studio/{events/studioBus.ts, prefsStore.ts}` (new) | **Eliminate `SB8` & `SB10` (N+1 RPC loops, 58-site `custos:workspace-mutated` storm & scattered `localStorage`):**<br>1. Consume/extend existing coalesced `governance.rs` (`getGovernanceSnapshot`) in `BotsRoomPage.tsx` (replacing 4 separate `listPersonaItems` bucket RPCs) and replace `DashboardPage.tsx:95-145`'s 21-RPC N+1 `loadSupervisionRuns` + `120s` `setInterval` with 1 server-side paginated supervision projection (`listSupervisionRuns` enriched with task/session titles) driven purely by SSE.<br>2. Introduce typed `studioBus.ts` + topic-scoped SSE `domain_data_updated { topic, scope_id }`, migrating callers off broad `custos:workspace-mutated` so raw `new CustomEvent('custos:` drops from `<= 68` to `<= 25`.<br>3. Consolidate UI preference keys (`custos_*` / `custos.*`) into versioned `prefsStore.ts` (`custos.prefs.v2`). | Opening `/dashboard` issues `<= 2` RPCs (down from ~25) with `0` background `setInterval` polling; `BotsRoomPage` reuses `GovernanceContext`; `CustomEvent` count `<= 25`. |

---

## 10. Wave 4 — Zero-Footprint Core DB Split, `xtask` Permanent Locks, `AgentBlueprint` & Personal Brokers

| ID | Input status | Exact Files (LOC) | Detailed Specification | Exit Criteria |
|---|---|---|---|---|
| **T4.1** | `open` | `platform/storage/migrations/0001..0076`, `connection/workbench.rs` (501), `workbenches/{coding,research}/migrations/`, `api/builder.rs` (597) | Backup-first idempotent migrator moving **22 leaked domain/add-on tables** out of Core `custos.db` (`103 -> 81` net tables; keep core `effect_attempts` & `launch_attempts`):<br>• **`wb_coding.sqlite` (3):** `causal_blame_hunks`, `review_subthreads`, `git_ship_intents`.<br>• **`wb_research.sqlite` (8):** `experiment_attempts`, `attempt_invocations`, `checkpoint_promotions`, `notebook_cells`, `notebook_kernel_sessions`, `experiment_attention_flags`, `attempt_collections`, `corpus_evaluator_registry`.<br>• **`continuity.sqlite` (9):** `continuity_bundles`, `continuity_devices`, `continuity_epochs`, `continuity_grants`, `continuity_mailbox_cursors`, `continuity_relay_ops`, `continuity_workspace_keys`, `mobile_paired_devices`, `mobile_pairing_state`.<br>• **`fleet.sqlite` (2):** `remote_fleet_nodes`, `remote_fleet_executions`. | Fresh Copilot-only profile creates **0** `wb_*.sqlite`, **0** `continuity.sqlite`, **0** `fleet.sqlite`, **0** `oos_vault/`; existing profiles migrate losslessly. |
| **T4.2** | `open` | `xtask/src/{main.rs (563), anti_cosmetic.rs (193)}`, `apps/daemon/src/bootstrap/reaper.rs` | Permanently lock the **Part I Internal Constitution** in `xtask`:<br>1. Core `store.db` table ceiling `<= 81` (ratcheting toward `~35–45`) + reject new Core migrations with prefixes `coding_`, `research_`, `quant_`, `notebook_`, `experiment_`, `continuity_`, `mobile_`, `remote_fleet_`.<br>2. Forbid resurrecting `BotRoomComposer.tsx` or `"governed-agent-runtime"`, and lower the `new CustomEvent('custos:` ratchet ceiling in `anti_cosmetic.rs` from `68` to `25`.<br>3. Verify `uninstall(purge_data=true)` is byte-clean and `reaper.rs` 10-min idle TTL reclaims sidecar RAM/VRAM. | `xtask check-boundaries` & `validate-packs` green; negative tests catch leaked table prefix, duplicate composer, or event ratchet regression. |
| **T4.3** | `open` | `workbenches/assistant/migrations/assistant_schema.sql`, `application/assistant/{outbox.rs, outbox_dispatch.rs}`, `DraftsPane.tsx`, `OutboxPane.tsx` | Add `parent_draft_id TEXT` to `assistant_drafts` (`DraftBlueprintDeltaLens` `v1 <-> v2` diff before Outbox approval). Add operator reconciliation UI/RPC for `uncertain` Outbox entries (`Mark Delivered [with evidence]` / `Mark Not Delivered [safe retry]` / `Keep Unresolved`), prohibiting blind resend. | Exiting `uncertain` without an evidence record fails closed. |
| **T4.4** | `open` | `platform/contracts/src/authority/blueprint.rs` (new), `apps/daemon/src/application/{personas/, packs/, integrations/automation.rs}` | Implement declarative `AgentBlueprint` (`{ id, read_scopes, write_scopes, egress_domains, secret_refs, privacy_tier: LocalOnly\|ScrubbedCloud\|Cloud, max_usd, lethal_trifecta_cut }`, OpenShell-mappable Option C) with `plan` (permission/egress/mount diff) -> `apply` enforcement across `T1.2–T1.5` and 1-click **Runbook Presets**. Block/warn when all 3 lethal-trifecta legs are active without human Outbox + Permit gate. | Morning Brief (no egress), Browser Research (no private reads), and Reply Drafter (Outbox+Permit) pass; unconstrained trifecta blocked. |
| **T4.5** | `open` | `platform/integrations/Cargo.toml:15-18`, `apps/daemon/Cargo.toml:49`, `safemlx/backend.rs` (340), `platform/integrations/src/host/` (broker spawner) | **Respect `check_layering.sh` Trap 1 (spawn broker in `platform/integrations`, NOT `apps/daemon/src/application`!):**<br>1. Add opt-in separate-process read-first Personal Brokers (`Calendar`, `Mail Drafts`, `Scoped Folders`, `Isolated Browser`): 0 macOS TCC prompts when disabled; outputs tagged `PrivacyTier::LocalOnly`; external mutations strictly via `Drafts -> Outbox -> Permit`.<br>2. Support optional trusted LAN `Personal-AI-Router` (`PAIR`) enclave target alongside MLX/Ollama/`llama-server`, and wire real `safemlx`/`mlx` Cargo feature on macOS Apple Silicon (**after human dependency approval per Rule 3.2**). | Disabled broker spawns 0 processes & 0 TCC prompts; `LocalOnly` stays strictly on local/trusted-enclave inference; `local-inference-mlx` compiles once approved. |

---

## 11. Base gates and explicit deferrals

Each gate also requires the H tasks in its wave. Table counts and test counts are historical observations. Check ownership, coverage and migration safety on the current revision.

- [ ] **Wave -1 (`T-1.1`)** Verify recovery using H01. Publication requires separate user authorization.
- [ ] **Wave 0** Revalidate T0.0 through T0.8 against this checkout, including the vendor renderer, synthesis UI, sandbox and frozen inputs.
- [ ] **Wave 1 (`T1.1–T1.17`):** AEAD file vault fallback + single `HostSandboxSpec` across 5 launchers (including `cli_harness` sensitive-dir deny-read) + symlink-safe high-risk path policy + mandatory `CUSTOS_IPC_TOKEN` & L7 `CredentialInjectingToolProxy`/`SecretGate` + pinned-IP `net_guard` + **single `UnifiedTurnEngine`** (fake `"governed-agent-runtime"` deleted, universal `SteerMailbox`, Block-1 KV-cache stability, `EpochCheckpointCompactor`, 24-byte streaming healer, `OpaqueProviderSidecar`, `PrivacyRouter`) + real SSE Gateway + `Custos Harness Bus` (7 primitives + `custos mcp-serve` stdio + Layer-2 connectors) + 3-signal parallel `OiEngine`/`GraphRuntime` + active auto-pausing watchdog.
- [ ] **Wave 2 (`T2.1–T2.8`):** Full economic permit digest + durable one-way Kill-Switch + zero-TOCTOU `PreTradeFirewall` + single-tx atomic paper fill & session Δ NAV + uniform `adj_factor` & per-`bar_ts` PIT + Pearson-kurtosis/ledger DSR & purged/embargoed CSCV + physical `<profile>/oos_vault/` + `ExecutionCostModel`.
- [ ] **Wave 3 (`T3.1–T3.12`):** Pre-Git 4-lens `TurnReviewLensBar` + repo-wide `SemanticReviewUnit` + 3-way Subthread Apply/Discard + PTY quiescence debounce + zero-dirty-index hunk `Ship` & detached clean-tree Polyglot Oracle + deterministic PR Dossier + first-class SQLite `studies` table & `study_id` across 8 Research tables (auto-migrating `localStorage`) + `flate2` `/FlateDecode` PDF extractor + Half-ULP 1-shot self-repair + continuous 40/60 Copilot/Bots Proof Split (`stage-architecture.test.mjs` `122/122`) + single `UnifiedComposer` (`BotRoomComposer` deleted) + single `workbenchRegistry.ts` SSOT + **0 N+1 RPC loops in `/dashboard` & `/bots`**, `CustomEvent` count `<= 25` via `studioBus`, and `prefsStore` (`custos.prefs.v2`).
- [ ] **Wave 4 (`T4.1–T4.5`):** 22 leaked tables moved out of Core `custos.db` (`103 -> 81`) + all single-owner & Zero-Footprint invariants locked permanently in `xtask` + Outbox operator reconcile & `parent_draft_id` + `AgentBlueprint` (`plan/apply`) + separate-process Personal Brokers & approved `safemlx`.
- [ ] **Explicit Deferrals (require separate human sign-off):** `ts-rs` codegen & `contracts.lock`; Windows `CreateJobObjectW` FFI (`windows-sys`); optional full npm `mermaid` / `lopdf` dependencies if needed beyond zero-dep `flate2` & offline SVG renderers; live exchange/broker connectors (gated behind Wave 2 completion).

## 12. Quyết định kiến trúc

Mỗi workspace tại một thời điểm có một host chịu trách nhiệm về quyền và hiệu ứng bên ngoài. Mỗi thiết bị có thể giữ bản dữ liệu được phép để đọc, soạn và góp ý khi offline. Mỗi tài liệu đang cùng sửa có lịch sử thay đổi riêng. Runner chỉ nhận dữ liệu cần thiết cho một lần thực hiện. Kế thừa host mặc định của profile và cho phép đổi có kiểm soát, chọn runner và đích inference khi giao việc. Đối với cá nhân, cả ba có thể là một máy. Không cần tài khoản nhà cung cấp Custos để mở dữ liệu local.

**Sửa một giả định của bản trước.** Git, SQLite và checkpoint theo turn đủ để phục hồi tại mốc. Để truy ngược từng thay đổi như DeltaDB cần bổ sung định danh thao tác, quan hệ nhân quả và khả năng đồng bộ phần thiếu. Với công cụ ngoài chỉ quan sát được lần lưu file, giới hạn độ chi tiết phải hiện ngay trong lịch sử.

<a id="delta-tests"></a>

## 13. Bản đồ tính năng và chuẩn đối chiếu

Mốc tham khảo [Delta 0.33.0](https://delta.dev/docs/whats-in-the-latest). Mỗi D là một ca nghiệm thu mở. Cột Gói chỉ chủ trì, phụ thuộc được ghi ở mục 20.

| ID | Gói | Hành vi Delta cần đối chiếu | Bài nghiệm thu cho Custos |
|---|---|---|---|
| D01 | H04 | [Thread](https://delta.dev/docs/agents/threads) trống hoặc có nhiều project | Thêm hai repo và một study. Mỗi thao tác có đích rõ. Tách repo vẫn đọc được lịch sử theo quyền. |
| D02 | H04 | Thread gắn hội thoại và thay đổi chưa commit | Mở lại từ CLI và Desktop sau restart, cùng turn và đúng version. Thread là góc nhìn trên Session, Task và binding hiện hữu. |
| D03 | H04 | Điều hướng agent đang chạy, sửa và gửi lại tin cũ | Chỉ thị tới đúng attempt. Sửa tin cũ tạo nhánh mới, giữ receipt cũ. |
| D04 | H05 | Fork lồng nhau, giao việc sang thread khác | Tạo từ một mốc bất kỳ, không tự nhận sửa đổi sau đó từ cha. Cho nhập lại phần đã chọn. |
| D05 | H05 | Revert cả conversation và worktree | Preview file bị ảnh hưởng, giữ chỉnh sửa tay, ghi sự kiện khôi phục mới. Cảnh báo thao tác đã gửi ra ngoài không thể tua ngược. |
| D06 | H04 | Ghim, tag, lọc, tìm toàn văn, archive và mở lại | Tìm theo repo, người, thời gian, nội dung và nguồn dòng. Không trả tiêu đề hay trích đoạn đã mất quyền. |
| D07 | H06 | Mention file, thư mục, thread, người, agent, terminal và model | Cho xem nguồn nào là liên kết và nguồn nào thật sự được đưa vào prompt. |
| D08 | H04 | Deep link đến tin nhắn, vùng chọn, file hoặc commit | Đi từ link đến đúng bản, quay lại đúng vị trí. Link đơn thuần không cấp quyền. |
| D09 | H03 | [Worktree](https://delta.dev/docs/concepts/worktrees) quản lý riêng, checkout đang dùng hoặc Git worktree có sẵn | Hai candidate từ cùng base chạy đồng thời, không đổi staging gốc. Báo xung đột khi dùng chung checkout. |
| D10 | H05 | [DeltaDB](https://delta.dev/deltadb) theo dõi từng thao tác | Hai người cùng sửa offline và nối lại theo thứ tự ngược. Nội dung hội tụ, lịch sử giữ nguồn gốc từng thao tác có thể quan sát. |
| D11 | H05 | File tree, rename, move, delete, file mới và [Git](https://delta.dev/docs/concepts/delta-and-git) | Di chuyển và sửa đồng thời giữ identity. Xung đột xóa với sửa, trùng tên, khác hoa thường và binary hiện cả hai bản. |
| D12 | H05 | [Agent Blame](https://delta.dev/docs/agents/agent-blame) và truy ngược thread | Từ dòng sang turn, ngược lại tới bản cũ và bản mới. Qua squash hoặc rebase chỉ gắn khi có bằng chứng. Không rõ tác nhân thì ghi không rõ. |
| D13 | H07 | [Comment](https://delta.dev/docs/agents/comments) trên chat, file, diff, ảnh và reply | Gom nhiều góp ý gửi một lượt, trả lời riêng từng góp ý, tách một góp ý ra fork. Dòng đã xóa vẫn mở được bản gốc. |
| D14 | H07 | [Changes](https://delta.dev/docs/agents/review-and-sync) theo upstream, commit cuối, turn cuối, turn cũ và commit cụ thể | So cùng dữ liệu từ Desktop và CLI. Bổ sung từ lần review gần nhất và so hai candidate. Đánh dấu đã xem khác với đã duyệt. |
| D15 | H07 | Review thread, hướng dẫn xem thay đổi, approve hoặc yêu cầu sửa | Gắn verdict vào snapshot. Khi reviewer sửa thêm, thao tác lấy thay đổi chỉ nhận snapshot đã nộp. |
| D16 | H07 | Merge nhánh con, chọn worktree, xử lý xung đột và đưa về Git | Hiện base, source, target và conflict. Tách Apply, commit, push và PR. Hiện trạng thái PR có nguồn và thời điểm. |
| D17 | H08 | [Subagent](https://delta.dev/docs/agents/subagents) Worker, Scout, Reviewer và vai trò tùy chỉnh | Kiểm quyền thực của shell, giới hạn đồng thời, mô hình và ngân sách. Xem, điều hướng và hủy từng con. |
| D18 | H06 | [Model và provider](https://delta.dev/docs/agents/models-and-providers), hosted, subscription, API key, local, helper và compaction | Đổi model không mất nội dung đã ghim. Auto-title, tóm tắt, embedding và fallback tuân cùng chính sách dữ liệu với lượt chính. |
| D19 | H08 | [Claude Agent](https://delta.dev/docs/agents/claude-agent), Codex và agent ngoài | Đổi harness, hiển thị phần context quan sát được, phần ẩn, cách cấp quyền và mức hỗ trợ hủy thật. |
| D20 | H08 | [Terminal](https://delta.dev/docs/agents/terminals) trong hội thoại và nhiều tiến trình nền | Chọn đúng repo và host. Người xem output không tự có quyền nhập lệnh. Reconnect phân biệt process còn sống và log lịch sử. |
| D21 | H08 | Monitor một lần hoặc lặp và tiếp tục khi lệnh kết thúc | Job build hoàn tất kích hoạt đúng một lần tiếp tục, không cần user nhắc. Máy ngủ không tạo hàng loạt lần chạy bù. |
| D22 | H03 | [Chuẩn bị checkout](https://delta.dev/docs/configuration/project-setup), setup, liên kết file local và môi trường song song | Hiện script trước lần tin cậy đầu tiên, phân biệt file chỉ có ở host, tách port và cache theo workload. |
| D23 | H11 | [Personal và Cloud Runner](https://delta.dev/docs/agents/cloud-runners) | Chuyển lượt tiếp theo sang máy khác, hiển thị dependency thiếu. Máy offline giữ draft, không tự đổi đích. |
| D24 | H10 | [Cộng tác trực tiếp](https://delta.dev/docs/collaboration/collaborate-thread), share, cursor, follow, draft và mention | Mời reviewer chỉ đọc ba hunk, đồng tác giả được sửa tài liệu. Không rò phần còn lại qua tìm kiếm, blame hoặc link. |
| D25 | H12 | [Web và điện thoại](https://delta.dev/docs/collaboration/delta-on-the-web), Inbox, deep link và thông báo | Mở notification đúng vị trí, review trên máy hẹp. Tách quyền xem, yêu cầu agent và điều khiển máy. Push mặc định chỉ báo có cập nhật. |
| D26 | H12 | [Widget, HTML artifact, attachment và browser tab](https://delta.dev/docs/agents/threads) | Xem cạnh chat, toàn trang, nguồn và phiên bản cũ. Preview nội dung không tin cậy không có quyền host, mạng hoặc token mặc định. |
| D27 | H08 | [Skills](https://delta.dev/docs/agents/skills) cá nhân, theo project, gọi trực tiếp và merge | Xem nguồn, phiên bản và phạm vi. Skill là hướng dẫn, không tự mở quyền. |
| D28 | H08 | [MCP](https://delta.dev/docs/agents/mcp), tìm tool và quản lý kết nối | Kiểm quyền và đích dữ liệu từng tool. Server lỗi không làm mất khả năng đọc lịch sử. |
| D29 | H08 | [Extensions thử nghiệm](https://delta.dev/docs/extensions/overview) thêm lệnh và xét tool trước khi chạy | Thử một extension chặn tool. Cho phép cài theo phiên bản, tắt và rollback. Extension không thể vượt quyết định Kernel. |
| D30 | H12 | [CLI](https://delta.dev/docs/cli/get-started), tìm và hỏi thread cũ, blame, archive, export | Điều khiển headless qua cùng Local API và kiểm quyền như UI. Trả lỗi có cấu trúc khi thiếu quyền. |
| D31 | H08 | [Claude Code plugin](https://delta.dev/docs/cli/claude-code), [Pi](https://delta.dev/docs/cli/pi), [plugin agent khác](https://delta.dev/docs/cli/build-a-plugin) | Nhập session, subagent và sửa đổi offline, nhận lại hoạt động chung. Nhập lại không nhân đôi. Có preview trước sync. |
| D32 | H12 | [Settings](https://delta.dev/docs/configuration/settings), [keymap](https://delta.dev/docs/configuration/keybindings), [ngôn ngữ](https://delta.dev/docs/agents/language-support) | Theme, font prose/code/UI, palette, chuột phải, split, resize, xem Markdown và nguồn, tìm trong panel. Tách preference máy và tài khoản. |
| D33 | H02 | [Sandbox và permissions](https://delta.dev/docs/privacy-and-security/sandboxing) | Xem quyền thực tế từng host, từ chối khi không đáp ứng. Thêm thành viên không tự mở rộng quyền cho lệnh hiện tại. |
| D34 | H06 | [Usage](https://delta.dev/docs/account/plans-and-pricing), giới hạn chi tiêu và tình trạng provider | Nhiều account, quota còn lại, chi phí ước lượng và thực trả tách riêng. Dữ liệu thiếu không hiện thành 0. |
| D35 | H09 | [Quyền riêng tư](https://delta.dev/docs/privacy-and-security/privacy), retention và xóa | Hiện bản sao đang ở đâu, ai có thể đọc, thời hạn, dữ liệu còn trong backup, xóa thiết bị khác gì xóa host. |
| D36 | H12 | [Release notes](https://delta.dev/docs/whats-in-the-latest), onboarding, import, trợ giúp trong app | Import chỉ tạo dữ liệu có nguồn. Trợ giúp local đọc capability bản cài. Cập nhật không làm mất profile hoặc tự mở kết nối. |

Bảng này theo nhóm hành vi công khai. Chưa chứng nhận tương đương từng bản build, phím tắt, giá, quyền theo tài khoản hoặc giới hạn nền tảng. Khi Delta đổi phiên bản, đối chiếu release notes rồi cập nhật hành vi và bằng chứng, không thêm màn hình cho từng hàng.

## 14. Điều cần học ở DeltaDB và quyền lựa chọn dịch vụ

Theo [bài kỹ thuật của nhóm DeltaDB](https://delta.dev/blog/fine-grained-version-control-for-agents), client lưu nhiều CRDT trong SQLite và nối thao tác thành đồ thị có hướng không chu trình. Thông tin tổ tiên tách khỏi payload. Một timeline trỏ tới tập mốc mới nhất đã biết. Fork có thể bắt đầu cùng mốc với cha. Khi nối lại, client tìm phần lịch sử chung rồi gửi phần còn thiếu. Mỗi thread được đồng bộ qua một Durable Object. Đó là cách Delta vận hành dịch vụ, không phải yêu cầu bắt buộc của thuật toán.

[Storage của Delta](https://delta.dev/docs/privacy-and-security/data-storage) dùng R2 cho nội dung, KV/D1 cho metadata, Durable Objects cho đồng bộ và cấu hình, E2B cho sandbox. [Security](https://delta.dev/docs/privacy-and-security/security) mô tả TLS, mã hóa lưu trữ bằng khóa do Cloudflare quản lý và che bí mật nhận diện được. Không suy ra đã có sự cố lộ dữ liệu. Câu hỏi thiết kế cho Custos là bên nào cần đọc được dữ liệu để làm việc.

| Trách nhiệm | Chọn cho Custos cá nhân và nhóm nhỏ | Chỉ mở rộng khi có số đo |
|---|---|---|
| Điều phối thread | Daemon Rust lập hàng đợi hữu hạn cho thread đang mở, lưu bền rồi báo nhận, dỡ bộ nhớ khi rảnh. Một writer theo file DB. | Phân vùng theo workspace trên nhiều host khi tranh chấp thực sự vượt ngân sách. |
| Lưu byte lớn | CAS local theo miền tin cậy, payload bất biến, đồng bộ theo nhu cầu, kiểm digest và quota. | Kho đối tượng do khách hàng vận hành khi dung lượng hoặc yêu cầu dự phòng đòi hỏi. |
| Metadata, danh sách, quyền và tìm kiếm | SQLite WAL local, chỉ mục dựng lại, lọc quyền trước truy vấn và trước trả kết quả. | Đánh giá PostgreSQL nếu cần nhiều writer. [Không chia sẻ file WAL qua mạng](https://sqlite.org/wal.html). |
| Kết nối | IPC cùng máy. Từ xa qua LAN/VPN riêng và kênh xác thực từng thiết bị. Một kết nối ghép nhiều đăng ký, không mở socket cho mọi tab. | Direct peer rồi relay tùy chọn do chủ host chọn. [Syncthing](https://docs.syncthing.net/users/relaying.html) là mẫu cho kết nối trực tiếp ưu tiên và relay dự phòng. |
| Chạy việc | Native sandbox hoặc runner riêng trên máy tin cậy, giới hạn tài nguyên. | [Docker Compose](https://docs.docker.com/compose/how-tos/production/) cho máy chủ đơn. [Kubernetes Job](https://kubernetes.io/docs/concepts/workloads/controllers/job/) cho hàng đợi runner nhiều máy, có thể khởi động lại cùng công việc nên vẫn cần đối soát. |
| Nhận dạng và thông báo | Tài khoản hệ điều hành, ghép thiết bị với host, inbox local, không gửi nội dung qua push mặc định. | IAM của tổ chức, audit theo tenant. Không bắt đăng nhập nhà cung cấp để phục hồi offline. |

### Đường dữ liệu

```mermaid
flowchart TD
    Device["Desktop, CLI, Web hoặc Mobile"] -->|IPC hoặc kết nối riêng| Host["Daemon của chủ workspace"]
    Device -.->|Chuyển tiếp bản mã khi cần| Relay["Relay tùy chọn"]
    Relay -.-> Host
    Host --> Policy["Kiểm người, thiết bị, quyền và revision"]
    Policy --> Sync["Đồng bộ tài liệu theo phạm vi"]
    Policy --> Kernel["Kernel quyết định thực thi"]
    Sync --> DB["SQLite và CAS riêng"]
    Kernel --> DB
    Kernel -->|Đầu vào đã duyệt| Runner["Runner đã chọn"]
    Runner -->|Kết quả và bằng chứng| Kernel
    Kernel -->|Chỉ khi chính sách cho phép| Provider["Provider ngoài"]
    Kernel -->|Chỉ tree đã duyệt| Git["Git local rồi remote nếu được phép"]
```

Host tham gia xử lý có thể đọc phần dữ liệu được giao. Relay chỉ vận chuyển bản mã khi đã có bảo vệ đầu cuối được kiểm chứng giữa client và host. Nếu cần giấu dữ liệu với cả quản trị viên server, chọn host trên máy cá nhân và chỉ dùng server làm relay hoặc kho bản mã. Tìm kiếm, lập chỉ mục, suy luận và kiểm chứng cần dữ liệu rõ phải chạy tại endpoint được tin cậy. Client web do một bên không tin cậy phân phối cũng là ranh giới cần xét. Mô hình nhạy cảm nhất dùng bản cài đã xác thực và host do người dùng quản lý.

### Ba mức hoạt động khi mất kết nối

1. **Máy cá nhân** có thể dùng đầy đủ khả năng local đã cài, kể cả khi dịch vụ nhà cung cấp Custos ngừng hoạt động. Model bên ngoài vẫn cần mạng.
2. **Máy cộng tác mất kết nối** đọc bản đã cấp phép, viết nháp, comment và fork cục bộ. Khi nối lại kiểm quyền mới trước khi nhận bản ghi. Nếu bị thu hồi, giữ thay đổi trong bản nháp riêng theo chính sách và từ chối nhập vào workspace. Không thể thu hồi tuyệt đối byte đã sao chép.
3. **Host mất kết nối hoặc tắt** không tự bầu host khác để Ship, gửi thư hoặc đặt lệnh. Runner đã nhận việc chỉ tiếp tục trong phạm vi và thời hạn đã cấp. Khi kết quả chưa rõ, đối soát trước retry. Muốn chạy qua đêm phải chọn máy còn hoạt động. Relay không giữ tiến trình.

<a id="sync"></a>

## 15. Cấu trúc lịch sử và thuật toán đồng bộ đề xuất

**Quyền sở hữu.** Session chứa đối thoại, Task giữ mục tiêu và criteria, Run và Attempt giữ việc đã chạy, Workspace định danh checkout vật lý nếu cần. Thread liên kết các đối tượng này. Một project có nhiều thread và một thread tham chiếu được nhiều project trong phạm vi được duyệt. Chuyển tab hay đổi model không tạo lại nhiệm vụ. Ánh xạ về contract hiện hữu trước khi bổ sung trường.

**Một thao tác có thể truy ngược.** Giữ ID ổn định qua retry, phạm vi dữ liệu, tác nhân do host xác thực, thiết bị, các mốc cha, tài nguyên, bản trước/sau, loại thao tác, tham chiếu payload và nguồn quan sát. Liên kết tới turn, attempt, công cụ và bằng chứng khi có. Thời gian hiển thị không quyết định quan hệ nhân quả. Quan sát file từ bên ngoài chỉ xác nhận thay đổi giữa hai lần đọc. Không tự quy tác giả cho agent đang chạy.

**Hai kiểu nhất quán.** Văn bản đang đồng chỉnh sửa dùng CRDT ở phạm vi tài liệu. Journal nghiệp vụ lưu mốc liên kết, quyết định, checkpoint và receipt. Không lưu toàn bộ lịch sử ký tự lần thứ hai. Quyền, số dư ngân sách, thay đổi Git ref và hiệu ứng ngoài phải qua Kernel trên host có thẩm quyền. Gộp văn bản thành công không chứng minh hai thay đổi tương thích về hành vi.

**Ứng viên kỹ thuật.** Thử [Yjs](https://docs.yjs.dev/api/document-updates) cho editor và [Yrs](https://docs.rs/yrs/latest/yrs/) cho Rust trước. Cố định phiên bản giao thức và kiểm round-trip Unicode, IME tiếng Việt, undo theo tác nhân, xóa đoạn, offline và compact. [Relative positions](https://docs.yjs.dev/api/relative-positions) giúp bám vùng chọn trong văn bản. Lưu thêm phiên bản gốc, đoạn tham chiếu đã được phép và vị trí cũ để xem lại khi mất anchor. So với [Automerge](https://automerge.org/automerge/automerge/sync/index.html) trên cùng workload nếu cần fork tài liệu có cấu trúc. Chọn một engine sau thử nghiệm. Chưa có căn cứ để tự viết CRDT hay B+ tree.

### Chu trình ghi, đồng bộ và khôi phục

1. Ghi thao tác cục bộ và ID ổn định. UI phân biệt bản nháp, đã lưu trên máy, đã được host chấp nhận và đã được kiểm chứng. Đóng tab không hủy run.
2. Khi ghép nối, xác minh thiết bị và phạm vi, đăng ký các tài liệu được đọc. Lọc cả metadata, tên file, ID, kết quả tìm kiếm và liên kết ngược. Mỗi loại quyền có thể được thu hồi riêng.
3. Với journal đã được host nhận, dùng cursor tăng theo luồng được phép. Với tài liệu CRDT, trao đổi state vector theo tài liệu và gửi phần thiếu. Không dùng cursor thay cho vector. Kiểm giới hạn byte, batch, thứ tự phụ thuộc và chống ghi lặp.
4. Nếu thiếu lịch sử cũ, tải snapshot đúng phạm vi đã kiểm digest rồi áp phần sau mốc. Xử lý draft offline chưa đồng bộ thành nhánh phục hồi khi không còn đủ lịch sử. Không bỏ lặng lẽ.
5. Chỉ xác nhận bền sau khi có đủ payload bắt buộc. Dùng hàng đợi có giới hạn và điều tiết tốc độ gửi. Ưu tiên hủy, quyền và quyết định trước log. Được bỏ mẫu cursor cũ, không bỏ quyết định. Khi tab rảnh giải phóng buffer, giữ cursor.
6. Ghim các bản đã duyệt, nhánh chưa nhập, comment chưa xử lý, evidence và snapshot đang xuất. Compact lịch sử còn lại theo chính sách. Chỉ dọn blob khi không còn tham chiếu hợp lệ. Cho người dùng thấy từ mốc nào chỉ có checkpoint.
7. Backup gồm DB, CAS, lịch sử riêng, metadata và cấu hình cần thiết theo §11 của [plan nội bộ](custos-implementation-plan.md). Restore thử khi ngắt mạng. Phục hồi dữ liệu không tự mở lại grant, chạy job hoặc gửi lại request có hiệu ứng.

### Không làm lộ lịch sử qua chia sẻ chọn lọc

Ví dụ người nhận chỉ được review ba hunk trong hai file. Tạo một gói mới có nội dung tối thiểu được duyệt, mốc so sánh, ID cục bộ của gói, context xung quanh đã xem trước và bằng chứng được cho phép. Không đưa replica CRDT gốc, update cũ, Git pack, ancestry, toàn bộ log hoặc CAS locator có thể tải lại nguồn. Nội dung đã xóa có thể tồn tại trong lịch sử. Không trông cậy vào ẩn UI hay lọc sau khi tải.

Phản hồi quay về dưới dạng comment hoặc đề xuất dựa trên phiên bản đã cấp. Host ánh xạ ngược ID, kiểm lại quyền và revision. Nếu nguồn đổi, giữ phản hồi tại bản cũ và mời đối chiếu. Quyền review không bao hàm quyền đọc file đầy đủ, chạy lệnh hay Ship. Kiểm riêng đường rò qua tên nhánh, tooltip, ảnh, lỗi, preview link, notification, blame, tìm kiếm, tổng số kết quả và cache sau thu hồi.

### Git và filesystem

- Dùng Git tree và checkout cách ly cho candidate. Tài liệu đang sửa có ID độc lập với tên file. Khi materialize, ghi nhận revision đã ghi xuống đĩa. Phân biệt thay đổi do Custos vừa ghi với chỉnh sửa mới từ IDE, formatter hoặc agent CLI bằng phiên bản và digest.
- Nếu buffer và file ngoài cùng đổi, so ba phía với bản chung. Rename và delete được xử lý tường minh. Binary giữ hai phiên bản. Xung đột không rõ thì dừng ghi đè. Git worktree giúp cách ly file, không tự giới hạn quyền process.
- Fork chia sẻ tham chiếu bất biến khi cùng phạm vi tin cậy. Mỗi nhánh giữ mốc riêng. Khi merge ghi quan hệ cha và bằng chứng đã cũ. Git giữ phần công bố. [Git mirror](https://git-scm.com/docs/git-push) có thể chuyển refs tùy chỉnh nên lịch sử nhạy cảm cần kho riêng ngoài repo người dùng.
- Ship dựng tree từ hunk được chọn trong index riêng, kiểm thử đúng tree, khóa đích theo quyền và expected HEAD, tạo commit rồi đối soát receipt. Không xuất transcript, đường dẫn máy, danh tính riêng hoặc ID nội bộ ngoài danh sách đã duyệt. Push và PR có phạm vi riêng.

## 16. Đối chiếu mã Custos trước khi mở cộng tác

Các phát hiện dưới đây là kết quả đọc mã tại working tree đã nêu. Chưa xác nhận sự cố rò dữ liệu hay chạy benchmark. Mốc dòng có thể thay đổi sau refactor.

| Ưu tiên | Bằng chứng và giới hạn | Công việc và phép thử |
|---|---|---|
| P0 | [Capsule builder](../../apps/daemon/src/application/continuity/capsule_builder.rs#L27) lọc path kể cả oos_vault rồi gắn diff_head(root) trong vòng lặp, head_oid trống, lỗi diff thành mặc định. [Secret gate](../../apps/daemon/src/application/continuity/service.rs#L115) chỉ kiểm sau đó. | Chốt base và snapshot một lượt. Chỉ tạo delta cho path được cấp. Lỗi đọc phải báo thiếu dữ liệu và chặn export. Thêm marker vô hại ngoài scope, trong file đã xóa, rename xuyên scope, untracked và binary. Kiểm cả payload lẫn metadata, số lần đọc diff không tăng theo số file. |
| P0 | [Shadow Git](../../platform/integrations/src/filesystem/workspace/shadow_git.rs#L189) dùng HEAD, index dưới .git và cập nhật ref. Linked worktree có thể có .git dạng file. | Xác định đường Git qua Git, index riêng mỗi attempt, cập nhật ref có điều kiện theo OID cũ. Thử unborn HEAD, hai writer cạnh tranh, checkout bẩn và crash giữa commit và receipt. Giữ nguyên stage của người dùng. |
| P0 | [Relay](../../apps/daemon/src/relay_client.rs#L20) có đường ws và giải mã JSON. [Bootstrap](../../apps/daemon/src/bootstrap/background.rs#L399) đọc cấu hình endpoint. Chưa đủ cơ sở gọi đây là chuyển tiếp bản mã đầu cuối. | Giữ opt-in, chặn plaintext từ xa, xác thực hai đầu, phân quyền từng thông điệp. Nếu triển khai relay, dùng giao thức đầu cuối đã kiểm chứng. Test relay chỉ thấy bản mã cùng metadata vận chuyển, thiết bị hết quyền không lấy được update mới. |
| P1 | [Git projection](../../apps/daemon/src/application/git_projection.rs#L166) đã có kiểm tra tree và HEAD. Cần chứng minh grant gắn với đúng thao tác. | Ràng buộc quyết định với workspace, base, candidate tree, target ref, hành động, phiên bản policy và hạn. Thay bất kỳ trường nào phải đánh giá lại. Tách kết quả commit local, push, tạo PR. |
| P1 | [Review anchor](../../apps/daemon/src/application/review_anchor.rs#L71) đã có resolver. [TurnReviewLensBar](../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/TurnReviewLensBar.tsx#L26) dùng chỉ số turn trong localStorage. | Lưu liên kết bằng ID và revision trong daemon, localStorage chỉ giữ tùy chọn nhìn. Test mở lại sau fork, reorder, xóa đoạn, đổi máy. Anchor mơ hồ phải hiện bản gốc. |
| P1 | [Native execution](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L250) có nhánh receipt rỗng. [Model execution](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L523) có nhãn tổng quát. | Phân biệt không dùng context, không quan sát được, đã cấp và đã gửi. Ghi loại dữ liệu, revision, đích, lý do chọn hoặc loại và chi phí đo được. Không suy diễn model đã đọc hay hiểu. |

## 17. Giá trị riêng cho bốn workbench

Một ví dụ xuyên suốt là thay đổi cách tính phí. Research xác minh nguồn, Quant đánh giá tác động, Coding đổi phần tính toán, Assistant soạn giải trình. Mỗi bước nhận một phiên bản artifact được cấp quyền. Nếu nguồn đổi, chỉ đánh dấu các kết luận phụ thuộc là cần kiểm lại. Giữ các quyết định cũ để tra cứu. Người dùng chọn chạy lại phần bị ảnh hưởng sau khi xem chi phí dự kiến.

| Workbench | Đơn vị người dùng có thể chọn trong thread | Bằng chứng và đích duyệt |
|---|---|---|
| Coding | Symbol, hunk, file, candidate tree | Test gắn với tree và môi trường. Ship phần đã chọn. |
| Research | Đoạn trích, claim, bảng, cell notebook | Phiên bản nguồn, vị trí trích, phản chứng, môi trường tái lập. Duyệt kết luận và bản báo cáo. |
| Quant | Phiên bản dataset, giả thuyết, tham số, lần chạy | Cửa sổ dữ liệu, seed, phí, kiểm tra rò dữ liệu tương lai. Chỉ xuất thống kê được phép. Duyệt báo cáo không cấp quyền giao dịch. |
| Assistant | Đoạn tài liệu, quyết định, tác vụ, bản nháp gửi đi | Nguồn, người nhận, nội dung cuối, biên nhận gửi riêng. Chỉnh bản nháp sau duyệt cần xác nhận lại. |

**Tương tác.** Bên trái chọn workspace và thread. Ở giữa mở chat hoặc artifact thành tab, chia đôi khi so sánh. Bên phải chọn Files, Changes hoặc nguồn và bằng chứng theo đối tượng. Chọn đoạn rồi dùng menu chuột phải hay bàn phím để hỏi, đề xuất sửa, fork hoặc yêu cầu review. Trước khi gửi, xem đúng lát dữ liệu và đích. Panel dưới theo run hiện tại, mở terminal, output hay phép kiểm khi cần. Supervision quản lý nhiều run, chuông dẫn tới đối tượng cần quyết định. Mọi lối mở cùng trỏ về một ID. Không nhân bản danh sách giám sát vào panel dưới.

**Giảm context thừa.** Khi tiếp tục hoặc đổi model, tính phần đã thay đổi từ mốc mà đích thực sự có thể dùng lại. Nếu đích chưa có mốc đó, cấp bản nền tối thiểu. Ưu tiên yêu cầu, quyết định còn hiệu lực, thay đổi, lỗi chưa giải quyết và nguồn liên quan. Cấp thêm theo yêu cầu có kiểm quyền. Cache phân vùng theo workspace, quyền, revision và đích. Đo số token, chi phí, tỷ lệ sửa đúng lần đầu và số kết luận thiếu nguồn so với gửi đầy đủ trong bộ thử được phép.

## 18. Thử nghiệm vận hành và quyết định đầu tư

**Bộ đo đề xuất, chưa phải kết quả.** Chạy cùng workload trên máy local, host đơn và host có relay. Thử 1, 6, 20 agent, 1 và 5 người duyệt, 100 nghìn thao tác, file lớn, 24 giờ mất mạng và khôi phục từ backup sạch. Đo p50/p95/p99 độ trễ gõ, lưu bền, nhận thay đổi, mở lịch sử, thời gian chờ runner, RSS, CPU khi rảnh, byte đồng bộ và dung lượng sau compact. Mục tiêu thử ban đầu là p95 phản hồi gõ dưới 50 ms, đồng bộ LAN dưới 250 ms khi ổn định. Chặn phát hành nếu mất thao tác đã xác nhận trong thử nghiệm crash tiến trình, sai phạm vi, lặp hiệu ứng hay duyệt nhầm revision. Hỏng cả ổ đĩa phụ thuộc lịch backup và bản sao độc lập. Đo riêng thời điểm dữ liệu mới nhất cứu được và thời gian phục hồi.

**Chi phí.** So chi phí tháng theo cùng độ sẵn sàng, số giờ chạy và số phiên review thành công. Cộng máy, điện, ổ đĩa, backup ngoài máy, băng thông, công trực vận hành, cập nhật, runner và inference. Đối chiếu với báo giá dịch vụ theo request, thời gian xử lý, dung lượng và lưu lượng thực đo. Không kết luận self-host rẻ hơn khi chưa có số liệu. Nếu chỉ cần review bất đồng bộ, gói review phiên bản cố định có thể loại bỏ nhu cầu host luôn bật. Nếu cần cùng sửa trực tiếp và chạy agent khi laptop ngủ, host riêng luôn bật là phương án đầu tiên nên đo.

<a id="hosting"></a>

## 19. Chọn hạ tầng và chuyển nhà cung cấp

**Quyết định sản phẩm.** Cloud là lựa chọn hợp lệ cho từng dịch vụ. Người dùng cá nhân có thể chọn nhà cung cấp. Tổ chức có thể đặt vùng dữ liệu, nhà cung cấp được phép và thời hạn lưu. Workspace chọn trong giới hạn đó. Một run chỉ thu hẹp quyền. Không có tài khoản, endpoint, database, bucket hay dịch vụ định danh độc quyền bắt buộc để khởi động local.

| Trách nhiệm | Mặc định | Lựa chọn được phép khi đã qua kiểm tra | Khi mất dịch vụ |
|---|---|---|---|
| Authority | Daemon trên máy chủ sở hữu workspace | Máy công ty, VM trên cloud tự chọn, dịch vụ quản lý được ủy quyền | Soạn offline, giữ intent chưa chạy, chặn cấp phép mới cần host |
| Metadata | SQLite WAL một writer trên ổ local của host | Chạy cùng daemon trên VM. Backend SQL quản lý như PostgreSQL chỉ sau kiểm tương đương H13 | Ngừng ghi cần bền, giữ draft độc lập. Không tạo DB rỗng thay thế |
| Nội dung và backup | CAS trên ổ riêng, bản sao do chủ máy chọn | Object storage tương thích qua adapter được kiểm tra, bản sao ngoài vùng nếu policy cho phép | Chờ blob, kiểm digest khi tiếp tục. Không xác nhận snapshot thiếu |
| Sync và relay | IPC hoặc kết nối riêng | Relay công ty, bên thứ ba, Cloudflare nếu chọn, hoặc kết nối trực tiếp đã xác thực | Reconnect có giới hạn, resume từ cursor, cho phép đổi relay |
| Thực thi | Runner đã cách ly trên máy | Máy khác, container, VM hoặc pool được duyệt | Hủy lease hoặc chờ đối soát, không chạy trùng |
| Inference và công cụ | Đích do người dùng cấu hình | Model cục bộ, endpoint công ty, API cloud, harness và MCP được duyệt riêng | Dừng lượt gọi, giữ dữ liệu. Đổi đích phải kiểm lại egress và giá |
| Danh tính và thông báo | Profile, ghép thiết bị, inbox local | IdP công ty, push tùy chọn, định danh ánh xạ theo tenant | Cho xem bản local còn quyền, hạn chế quyền cần xác thực trực tuyến |

**Cấu hình hiệu lực.** Giao diện đọc khả năng thực tế từ daemon. Với từng vai trò, hiện owner, vùng, endpoint đã che bí mật, phạm vi được đọc/ghi, loại dữ liệu, thời hạn lưu, giới hạn chi phí, lần kiểm cuối và lý do bị khóa. Secret chỉ qua tham chiếu vault. Không tự dò endpoint ngoài khi mở app. Nút kiểm kết nối dùng probe tối thiểu được phép, không gửi file thật. Preview thay đổi cho thấy dữ liệu nào sẽ đi đâu, ai có thể đọc và quyền nào mất hiệu lực. Ghi audit trước/sau bằng ID, không lưu token.

**Cách áp policy.** Resolve actor và thiết bị → kiểm tenant, project, workspace, revision → giao quyền cho từng loại dữ liệu, hành động và đích → trừ vùng cấm và dữ liệu đã thu hồi → kiểm ngân sách và hạn → xin duyệt khi cần → kiểm lại ngay trước hiệu ứng. Từ chối thắng cho phép. LocalOnly chặn mọi egress trái phạm vi kể cả telemetry, log, embedding, tool, crash report, DNS ngoài và backup. Không tự chuyển sang nhà cung cấp khác khi timeout. Tách quyền xem, góp ý, sửa, chạy, cấp bí mật, gửi ra ngoài, phê duyệt và công bố. Nội dung repo, prompt và plugin không được tự cấp quyền.

**Các cấu hình phải thử.** Cá nhân ngắt mạng hoàn toàn. Cá nhân giữ source local và cho phép một model ngoài nhận đoạn đã xem trước. Nhóm dùng Git riêng, VM công ty và bucket bên thứ ba. Tổ chức dùng identity nội bộ, chặn Internet và chạy runner nội bộ. Khách chỉ nhận gói review giới hạn. Với mỗi cấu hình, kiểm cả một thao tác thành công và một thao tác bị chặn cho đúng lý do.

### Quy trình đổi host hoặc backend

1. Đọc khả năng nguồn và đích, so mapping chủ thể, policy, phiên bản schema, dung lượng và tính năng không chuyển được. Mặc định dry-run. Không cho chuyển khi đích yếu hơn yêu cầu. Cho phép đổi riêng relay hoặc runner mà không di chuyển DB.
2. Đóng nhận intent mới cần ghi. Chốt mốc journal, drain outbox có thể đối soát, đóng lease, giữ draft. Xuất snapshot nhất quán từ writer gồm metadata, phiên bản, blob, quan hệ, lịch sử, receipt, policy và mốc compact. Không sao chép DB đang ghi bằng file copy. Không xuất secret theo mặc định. Bản xuất review và backup toàn quyền là hai luồng riêng.
3. Import vào vùng staging cô lập. Kiểm manifest, digest, số bản ghi theo tenant, khóa ngoại, quyền, artifact mở được, tìm kiếm dựng lại, refs Git liên quan và replay một thread. Không mang token đăng nhập, grant thực thi hoặc pending job sang trạng thái hoạt động.
4. Vô hiệu hóa quyền ghi của nguồn trước khi cấp thế hệ mới cho đích. Kiểm thế hệ ở writer và chỗ gây hiệu ứng. Nếu không thể xác nhận nguồn đã bị cô lập, giữ đích chỉ đọc. Đổi kết nối client, bắt xác thực lại, kiểm replica cũ kết nối lại không ghi được. Không dual-write.
5. Trước lần ghi đầu, rollback bằng đóng đích và tái cấp quyền cho nguồn. Sau lần ghi đầu, đóng ghi rồi đồng bộ phần mới ngược lại và xác minh trước khi đổi. Không ghi đè bằng backup cũ. Chỉ dọn nguồn sau thời hạn giữ và xác nhận của chủ dữ liệu. Xuất biên nhận những bản sao ngoài quyền kiểm soát.

<a id="packages"></a>

## 20. Gói triển khai liên kết với các wave

Mỗi hàng là một gói tích hợp có thể chia PR nhỏ. Hoàn thành kiểm thử cục bộ trước khi mở dịch vụ ngoài. Khi H và T cùng thay đổi một owner, thực hiện chung PR hoặc nối tiếp theo quan hệ bên dưới. T không phải chờ lại H của chính nó.

| Gói và wave | Cần trước | Phạm vi và thứ tự sửa | Điều kiện đóng bổ sung cho các D ở mục 13 |
|---|---|---|---|
| H01 · -1 | T-1.1 | Từ system → profile_backup → writer và repository từng workbench. Xác định điểm cắt nhất quán, xuất manifest và phục hồi vào profile mới. | Thử DB cũ, CAS thiếu, hết đĩa, path traversal, symlink, digest sai, restore ngắt giữa chừng. Profile đang dùng nguyên vẹn. Không hồi sinh quyền hoặc tự mở mạng. |
| H02 · 0 và 1A | T0.8 cho launcher, T1.1–T1.6 trước khi bật remote | Sửa capsule tại mục 16 ngay. Sau đó nối path policy, SecretGate, credential proxy, sandbox và authority vào các đường egress. Chạy bộ kiểm trên model, tool, relay, backup, preview và log. | Marker ngoài scope không xuất hiện trong byte gửi, audit, thông báo hay metadata. Lỗi scan không biến thành thành công rỗng. Thử endpoint đổi địa chỉ, redirect và grant bị thu hồi giữa hai bước. |
| H03 · 1A | H01, H02 | ShadowGit, workspace_write_lock, setup và worktree lifecycle. Khóa theo repo và ref liên quan, index riêng từng attempt, snapshot candidate trước khi chạy agent. | Hai agent và editor ngoài cùng đổi. Giữ staged, unstaged, untracked, thứ tự rename và file chưa lưu. Setup cần permit. Không mint worktree cho task không đụng repo. |
| H04 · 1B | H01, T1.7 và T1.7b | Dùng sessions.create/get/list/journal/message, task và run hiện có. Ban đầu thread là cách xem session theo mốc và liên kết. Chỉ thêm quan hệ khi chứng minh thiếu. Định danh liên kết theo project, workspace và revision. | Thread rỗng, hai repo, đổi tab, sửa tin cũ, steer đúng attempt và mở từ thiết bị khác. Xóa quyền repo B phải mất cả gợi ý tìm kiếm B. Truy cập khác host dùng tham chiếu có kiểm quyền riêng. |
| H05 · 1B và 3A | H03, H04 | Từ turn_committer, file snapshots, causal_blame và journal dựng lịch sử mục 15. Thử engine tài liệu tách biệt, chọn sau benchmark. Fork dùng mốc cha bất biến, rewind tạo thay đổi bù. | Dữ liệu tới đảo thứ tự, trùng, mất mạng, compact, undo, Unicode và file ngoài. So nội dung, mốc cha và provenance sau restart. Không tự đảo ngược hiệu ứng đã gửi. |
| H06 · 1B | H02, H04, T1.8–T1.11 | Nối context compiler và [ContextReceipt](../../platform/contracts/src/context/context.rs) cho native, model, harness và fallback. Đo payload đã lọc ngay ở adapter. Ghi chi phí quan sát riêng với ước lượng. | Đổi model giữa turn, timeout trước và sau send, quota hết, đổi quyền. Không dùng cache chéo scope. Không khẳng định provider đã nhận khi thiếu xác nhận. |
| H07 · 3A | H05, H06, T3.1–T3.4 | Dùng review.subthread, reviews, review_anchor, artifact_versions, git_projection và GitShipIntent. Kiểm candidate trong checkout tách biệt. Tách gói review và quyết định Ship. | Ba hunk, hai file, một file cấm. Thử diff stale, comment mất anchor, hai người duyệt, crash sau update-ref trước receipt. Retry trả đúng commit. Không tự push. |
| H08 · 1C và 1D | H02, H04, H06, T1.12–T1.17 | Dùng CLI, harness adapter, worker, graph runtime và watchdog. Chuẩn hóa cancel, quyền tool, input/output, terminal và monitor bền. Hook và extension phải qua policy. | Steer hoặc hủy khi tool đang chờ, runner rớt mạng, job xong lúc UI tắt, monitor trùng. Resume một lần, tách quyền đọc output khỏi quyền nhập lệnh. |
| H09 · 3 | H01, H02, H05 | Dùng continuity.export/inspect/resume, devices, grants, keys_epochs và pairing. Tách export tối thiểu khỏi replica đầy đủ. Thêm kiểm khả năng và hạn, ghi cursor theo đúng luồng được cấp. | Hai thiết bị, một khách, thu hồi khi offline. Thiết bị cũ không tải được bản mới. Nêu rõ bản đã tải có thể còn. Xóa theo retention cả cache/index và kiểm pin hợp lệ. |
| H10 · 3 | H07, H09 | Nối auth, sync tài liệu, relay_client và apps/cloud. Tách bundle ciphertext khỏi RPC. Kênh trực tiếp trước, relay tùy chọn sau. Phân biệt dữ liệu bền với presence. | Hai host thử riêng và qua relay, đổi relay khi mất phiên, restart relay rỗng, chậm, replay, revoke, sai tenant. Relay không đọc payload. Cấm remote RPC plaintext. |
| H11 · 3 | H08, H09 | Nối keeper, worker và scheduling. Cấp đầu vào tối thiểu, ngân sách, lease, heartbeat và generation. Kết quả chỉ được host nhận sau kiểm attempt và bằng chứng. | Laptop ngủ, runner mất heartbeat, runner cũ quay lại, timeout sau hiệu ứng. Đối soát trước retry. Tách runner khác tenant, xóa vùng làm việc và secret sau kết thúc. |
| H12 · 3B và 3C | H07, H08, T3.5–T3.12. H10 và H11 cho tùy chọn remote | Nối UI mục 17 qua SDK và registry. Thêm lựa chọn mục 19 theo capability. UI mobile và web chỉ hiện hành vi thực có. Portal giới thiệu sản phẩm không có quyền vào workspace. | Kiểm đủ bốn workbench, dark/light, chuột và bàn phím, phiên offline, lỗi permission, resume và 6 agent. Đường dẫn sâu bị thu hồi không hiện preview cũ. |
| H13 · 4 | H01, H09, T4.1–T4.3 | Tách khả năng lưu trữ theo trách nhiệm. Đầu tiên chứng minh đổi máy, bucket và quay về local. Chỉ triển khai driver DB khác sau khi có nhu cầu và test contract bên dưới. | Xuất → nhập → xuất lại trên host khác, so dữ liệu logic. Host cũ không ghi được. Chạy rollback cả trước và sau lần ghi mới. |
| H14 · 4 | H10–H13, T2.1–T2.8, T4.4–T4.5 | Khóa boundary, đo tải mục 18, audit per workbench và thử phục hồi. Chạy release suite mục 21. | Chứng minh tắt toàn bộ dịch vụ ngoài vẫn mở profile. Công bố ma trận tính năng và giới hạn từng backend, chi phí, RPO và RTO đo được. |

### Chuỗi tích hợp tối thiểu

```mermaid
flowchart TD
    H01 --> H03
    H02 --> H03
    H01 --> H04
    H03 --> H05
    H04 --> H05
    H02 --> H06
    H04 --> H06
    H05 --> H07
    H06 --> H07
    H06 --> H08
    H05 --> H09
    H07 --> H10
    H09 --> H10
    H08 --> H11
    H09 --> H11
    H07 --> H12
    H08 --> H12
    H10 -.-> H12
    H11 -.-> H12
    H09 --> H13
    H12 --> H14
    H13 --> H14
    H10 --> H14
    H11 --> H14
```

Đường nét đứt áp dụng cho UI remote. Bảng trên giữ đầy đủ các phụ thuộc T. Thứ tự có thể chạy theo nhóm H01/H02 → H03/H04 → H05/H06 → H07/H08/H09 → H10/H11/H13 → H12 → H14. Mỗi nhóm chỉ bắt đầu khi các T tương ứng đã đủ điều kiện. Bản local có thể nghiệm thu riêng H12 khi H07 và H08 đạt, với tính năng remote chưa khả dụng.

### Hợp đồng bắt buộc trước khi mở rộng

- **RPC.** Tra [methods](../../sdk/protocol/src/local_api/methods.rs), [method_specs](../../sdk/protocol/src/local_api/method_specs.rs), [review_specs](../../sdk/protocol/src/local_api/review_specs.rs) và [continuity_specs](../../sdk/protocol/src/local_api/continuity_specs.rs). Các tên rút gọn trên bỏ tiền tố v1. Đăng ký phân loại read/mutation, quyền mobile, auth, lỗi có kiểu và compatibility test cùng client. Client cũ thiếu khả năng an toàn được đọc phần hợp lệ hoặc từ chối rõ ràng. Không cho qua bằng route tổng quát.
- **Ghi bền.** Kiểm actor từ phiên đã xác thực, scope, expected revision, khóa idempotency và digest payload. Cùng khóa khác payload phải conflict. Ghi dữ liệu cùng outbox trong một transaction khi cùng DB. Khác DB dùng intent bền, reconcile và trạng thái chưa hoàn thành. Blob được xác minh trước khi công bố reference. Event đến lại không phát sinh mutation lần hai.
- **DB thay thế.** Test cùng fixture trên SQLite và từng backend ứng viên. Kiểm atomicity, isolation khi hai writer tranh cùng revision, uniqueness, thứ tự cursor, pagination, migration lên từ bản cũ, mất kết nối sau commit, retention, export, restore và recovery. Không lan SQL dialect vào domain. Schema riêng của workbench giữ owner hiện tại. Chưa vượt bộ kiểm thì UI không quảng bá backend đó.
- **Bằng chứng.** Với mỗi kết quả lưu liên kết input revision, run, attempt, scope, phương pháp kiểm, digest artifact và verdict. Attachment không tin cậy mở trong sandbox. Claim thiếu bằng chứng hiện chưa xác minh. Dữ liệu Quant OOS không tham gia chia sẻ hay huấn luyện tự động. Giữ kết quả mô phỏng tách rõ khỏi dữ liệu thật.
- **Khả năng tương tác.** Từ một tin nhắn mở đúng artifact, chọn vùng, hỏi tiếp, so bản, đề xuất, duyệt rồi quay lại vị trí trước. Enter và menu ngữ cảnh dùng cùng command, Shift+F10 mở menu, Escape trả focus. Hiện lỗi có hành động thử lại an toàn. Không giành focus khi nhận event. Test 1024, 1280, 1440 px và zoom 200% với panel mở, thu và resize.

<a id="release"></a>

## 21. Kiểm chứng và bàn giao

Chạy bộ kiểm ở mục 3.3 và các lệnh dưới từ root Custos với dependency đã chuẩn bị. Dùng profile tạm, Git remote cục bộ, dữ liệu tổng hợp được gắn nhãn cho kiểm thử và endpoint test do nhóm kiểm soát. Không dùng source khách hàng trong benchmark. Ghi lại feature flag, phiên bản và lỗi môi trường riêng.

```bash
git status --short --branch
git rev-parse HEAD
cargo metadata --no-deps --format-version 1 --offline
cargo test --workspace --offline
git diff --check
```

| Cổng | Bằng chứng cần lưu trong kết quả PR |
|---|---|
| Local | Mở profile sạch và cũ, ngắt mạng, phục hồi, scratch repo bẩn trước và sau. Không có egress ngoài dự kiến. |
| Cộng tác | Video hoặc trace đã làm sạch của hai thiết bị, fork, xung đột, thu hồi và mất relay. Danh sách D đã thử và D chưa chạy. |
| Dữ liệu | Manifest so sánh logic trước và sau export/import, kiểm không có marker cấm, tác động khi mất key và thử rollback. |
| Runtime | Trace intent → permit → attempt → evidence → receipt, kèm retry, lỗi và cancel. Không gửi secret vào báo cáo. |
| Giao diện | Desktop build, canvas smoke, kiểm trực tiếp bằng chuột và phím, mobile khi thay đổi, ảnh light/dark theo trạng thái. |
| Phát hành | HEAD và diff thực đo, lệnh và exit code, test bỏ qua cùng lý do, giới hạn còn lại, cách rollback và owner chịu trách nhiệm. |

Chỉ đánh dấu gói hoàn thành khi các ca D thuộc gói, tiêu chí G áp dụng ở [mục 22](#git-providers), điều kiện T liên quan và kiểm lỗi của H đều có bằng chứng. Trạng thái blocked ghi rõ phụ thuộc. Một backend tùy chọn chưa triển khai được ghi là chưa hỗ trợ. Không biến khả năng mở rộng tương lai thành cam kết đã chạy trong production.

<a id="git-providers"></a>

## 22. Git, GitHub và DeltaDB trong bốn workbench

**Quyết định.** Hỗ trợ ba cách sử dụng độc lập gồm workspace không cần repo, Git thuần và Git kèm dịch vụ cộng tác. GitHub là adapter triển khai đầu tiên. Cá nhân hoặc công ty có thể chọn GitHub Enterprise Server, GitLab, Forgejo hoặc remote Git riêng theo từng repo khi adapter tương ứng vượt kiểm tra. Lựa chọn này độc lập với host, database, runner và model ở mục 19. Không yêu cầu tài khoản GitHub, CLI gh, webhook công khai hay replica cloud cho việc local.

**Phạm vi.** G01–G12 đều mở. Mục 22.1 là quan sát tĩnh trên working tree vi tại 660b742f gồm thay đổi chưa commit. Từ mục 22.2 là yêu cầu triển khai. Các link bên trong trỏ tới owner hiện hữu. Chưa kiểm độc lập quyền thực tế trên server, chưa chứng nhận provider ngoài hoặc chạy lại test Rust. Dùng [mục 15](#sync) cho lịch sử và [mục 20](#packages) cho quyền, runner và backup.

### 22.1. Đối chiếu đường gọi và khoảng trống

| Luồng | Bằng chứng trong source | Điều cần sửa hoặc chứng minh |
|---|---|---|
| Desktop và mobile | [CodingGitSyncBar](../../apps/desktop/ui/src/components/shell/right-sidebar/CodingGitHubSection.tsx#L21) gọi [githubClient](../../apps/desktop/ui/src/api/github_client.ts#L94) cho fetch, pull và push với mặc định origin. [MobileGitHubTabPanel](../../apps/mobile/ui/src/screens/workspace-stage/MobileGitHubTabPanel.tsx) nhận PR, issue và run. | Tách thao tác Git chung khỏi phần GitHub. Đọc cùng binding từ daemon, hiển thị đích thật. Không suy quyền ghi từ khả năng xem. |
| SDK và daemon | [methods](../../sdk/protocol/src/local_api/methods.rs#L194) có v1.github.* và v1.workspace.git.*. [repository_git](../../apps/daemon/src/application/workspaces/inspection/repository_git.rs#L87) mặc định origin và set_upstream=true. [github handler](../../apps/daemon/src/application/workspaces/github.rs#L238) xử lý PR, issue và run. | Giữ tương thích đọc. Kiểm lại phân loại quyền trong [method_specs](../../sdk/protocol/src/local_api/method_specs.rs) kể cả push được đánh dấu MobileScopePolicy::Allowed. Kiểm API trực tiếp khi bỏ qua UI. |
| Remote và credential | [attach_remote_auth](../../platform/integrations/src/filesystem/workspace/github.rs#L411) dùng remote get-url thông thường để kiểm host của binding. [push_remote](../../platform/integrations/src/filesystem/workspace/github_hub.rs#L532) push HEAD theo tên remote. | P0. Fetch URL và push URL có thể khác. Kiểm toàn bộ đích push hiệu lực trước cấp credential và cố định OID nguồn. Đây là rủi ro cần test, chưa có bằng chứng lộ token. |
| Chọn repo cho PR | [resolve_workspace_github_target](../../platform/integrations/src/filesystem/workspace/github_hub.rs#L87) ưu tiên origin. [create_repo_pr](../../platform/integrations/src/filesystem/workspace/github_hub.rs#L404) truyền repo, title, body, base và draft, chưa chỉ định head. | P0. Với fork, đích PR thường khác đích push. Chọn cặp repo/ref tường minh. Cấm tạo fork hoặc push ngầm từ thao tác mở PR. |
| Review và Ship | [FilesCommitBar](../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesCommitBar.tsx#L73) gửi head, tree và grant tùy chọn. [ship_clean_commit_durable](../../apps/daemon/src/application/git_projection.rs#L149) kiểm grant có hiệu lực khi được cung cấp. [GitShipRepository](../../platform/storage/src/repositories/git_ship.rs) lưu intent. | Xác minh cả policy bên ngoài handler. Với hành động bắt buộc duyệt, thiếu grant hoặc sai đối tượng phải bị từ chối. Tránh thêm ledger thứ hai. |
| Git vật lý | [create_reviewed_commit](../../platform/integrations/src/filesystem/workspace/shadow_git.rs#L127) kiểm HEAD và tree, hỗ trợ ký rồi dùng commit-tree và update-ref kèm ref intent. [worktree_tree_oid](../../platform/integrations/src/filesystem/workspace/shadow_git.rs#L382) dùng index tạm và add -A. Đường create_clean_commit cũ có add -A trực tiếp. | Snapshot toàn cây chưa biểu diễn lựa chọn ba hunk. Giữ kiểm tra cạnh tranh, tách tree chọn lọc và rà mọi caller đường cũ. Test đổi nhánh cùng OID và tác động lên staged diff sau khi di chuyển HEAD. |
| Nhiều agent | [T4WorktreeCoordinator](../../platform/engine/src/orchestration/oi/topologies/t4_worktree_integrator.rs#L16) kiểm write set, lấy lease với chuỗi t4_task, đánh giá worker rồi gọi merge_lease tuần tự. [git_port](../../platform/integrations/src/filesystem/workspace/git_port.rs) thao tác worktree. | Gắn task/attempt thật, hoàn trả lease khi lỗi giữa chừng. Kiểm lại kết quả hợp nhất trong candidate cách ly trước khi thay đổi nhánh đích. |
| Đồng bộ ngoài | [WebhookWakeRouter](../../apps/cloud/src/webhook/mod.rs#L150) khử lặp trong bộ nhớ. Module có kiểm chữ ký GitHub. [Git projection tests](../../apps/daemon/src/application/git_projection_tests.rs) đã có ca stale và crash. | Phân biệt wake với bằng chứng server. Kiểm nhận lại event sau restart, thất lạc response, quyền thay đổi và server từ chối merge. Mở rộng test hiện hữu. |

### 22.2. Nguồn có thẩm quyền và định danh

[Delta và Git](https://delta.dev/docs/concepts/delta-and-git) mô tả file, cây thư mục, message và comment được ghi dần trong thread, có thể materialize ra checkout. [Thiết kế lịch sử của Delta](https://delta.dev/blog/fine-grained-version-control-for-agents) là tham chiếu cho fork theo mốc. Custos dùng mô hình ở mục 15 cho các tài nguyên được cấp quyền, kể cả artifact không có file. DeltaDB ở đây chỉ hành vi tham chiếu, không yêu cầu kết nối dịch vụ Delta.

| Câu hỏi | Nguồn trả lời | Mốc giữ để đối soát |
|---|---|---|
| Ai thay đổi gì và vì sao? | Thread, operation journal, artifact version và evidence trên host | ID thao tác, tác nhân đã xác minh, cha, frontier, turn, attempt, bản nguồn, phạm vi quan sát |
| Đã duyệt nội dung gì? | Review và Kernel | Repo, target ref, base OID, digest lựa chọn, candidate tree, policy revision, kiểm thử, người duyệt, thời hạn |
| Đã tạo hoặc đẩy commit nào? | Git object và ref được đọc lại từ đúng repo | Thuật toán object, commit OID, parent, tree OID, ref trước/sau, intent và receipt |
| PR đã merge, CI đã đạt hay chưa? | API của instance đã chọn | Định danh instance/repo, PR hoặc MR, head và base, SHA thực sự test, run/attempt, kết luận, thời điểm đọc |

Dùng lại workspace binding và ID repo ổn định. Tách clone vật lý, git common dir, worktree, remote name, danh tính dịch vụ và repo ID bên ngoài. URL, slug và đường dẫn có thể đổi. Hai clone cùng commit chưa đủ chứng minh cùng quyền. Cặp instance và namespace đầy đủ phải phân biệt hai dịch vụ có repo trùng tên. Không cắt OID cố định 40 ký tự. Không dùng email commit làm bằng chứng người cấp phép.

```mermaid
flowchart TD
    Thread["Thread và artifact revision"] --> Frontier["Mốc thao tác đã chọn"]
    Frontier --> Draft["Bản xuất chỉ gồm nội dung được phép"]
    Draft --> Review["Review và kiểm chứng"]
    Review --> Local["Artifact local hoặc gói review"]
    Review --> Tree["Candidate Git theo từng repo"]
    Tree --> Verify["Kiểm thử đúng tree"]
    Verify --> Ship["Commit local đã duyệt"]
    Ship --> Push["Push tới ref đã chọn"]
    Push --> Request["PR hoặc MR nếu hỗ trợ"]
    Request --> CI["Review và checks theo SHA"]
    CI --> Merge["Merge hoặc xếp hàng nếu được phép"]
    CI --> Feedback["Đề xuất sửa gắn với revision"]
    Feedback --> Thread
```

Một frontier có thể tạo nhiều commit hoặc chưa từng được công bố. Một commit có thể gom nhiều turn. Ghi quan hệ nhiều-nhiều trong lịch sử riêng bằng owner hiện có. Rebase, squash hay cherry-pick tạo ánh xạ mới sau khi kiểm nội dung, giữ lại bằng chứng gốc. Không chuyển phê duyệt cũ sang OID mới theo tên branch. Blame từ Git và thao tác quan sát được hiển thị riêng, cho phép trạng thái không rõ. Không chèn prompt, transcript, tên máy, secret, ref nội bộ hay ID riêng vào commit, note, log CI hoặc PR mặc định.

### 22.3. Chọn provider và quản lý quyền

1. Đọc giới hạn công ty → lựa chọn profile → binding của từng repo → lựa chọn hẹp hơn cho lần chạy. Tách remote đọc, remote ghi, repo nhận PR và repo chạy CI. Đề xuất origin khi tạo cấu hình, bắt buộc xác nhận đích ghi chưa biết hoặc đã thay đổi. Một thread có thể liên kết nhiều binding, mỗi repo có policy riêng.
2. Dùng [git remote get-url](https://git-scm.com/docs/git-remote) theo hướng truyền và lấy tất cả URL, gồm pushurl và URL sau rewrite. Nếu có nhiều đích push, mặc định dừng để chọn một đích độc lập. Không đưa một lệnh nhiều đích vào grant đơn. So sánh protocol, host, port, namespace, repo và identity. Kiểm lại ngay trước spawn, ràng buộc transport với endpoint đã duyệt. Chặn chuyển hướng mang credential sang đích khác.
3. Tách credential Git SSH/HTTPS, tài khoản API, tác giả commit, khóa ký và actor thực thi. Không đổi cấu hình global khi đổi workspace. Dùng vault và credential helper giới hạn theo đích, không đưa token vào URL, args, trace hoặc log lỗi. Giữ kiểm tra host key và TLS. Tách quyền đọc, push, PR, comment, chạy lại CI, merge, tag và release.
4. Daemon trả khả năng theo phiên bản instance, quyền thực, repo, ref và policy. Phân biệt hỗ trợ, không hỗ trợ, thiếu quyền, chưa xác minh và offline. UI hiển thị lý do. Luôn kiểm lại trên server khi ghi. Giữ mã trạng thái gốc cho chẩn đoán đã lọc. Không suy GitHub từ giao thức HTTPS.
5. Tách transport Git hiện đang nằm một phần trong github.rs và github_hub.rs về owner workspace hiện hữu. Đặt ánh xạ API từng dịch vụ ở integrations. Daemon điều phối permit, intent, retry và audit. Engine xử lý task cùng evidence. Workbench quyết định nội dung. SDK giữ DTO, phân loại và compatibility. Không thêm dependency provider vào domain hay gọi gh trực tiếp từ UI.
6. Giữ v1.workspace.git.* cho Git chung. v1.github.* chỉ gọi adapter GitHub. Tận dụng contract có sẵn trước khi đề xuất mở rộng. Client cũ thiếu binding cho mutation cần đích rõ phải dừng với hướng dẫn chọn lại. Đọc dữ liệu cũ không tự phát sinh network. Cập nhật method registry, SDK, desktop, mobile, CLI và contract test trong cùng thay đổi.

| Lựa chọn | Chức năng cần chứng minh | Phương án khi thiếu khả năng |
|---|---|---|
| Không repo hoặc Git local | Lịch sử, review, export, commit khi có repo | Gói offline được lọc, không hiện lỗi auth vô nghĩa |
| Git SSH/HTTPS riêng | Clone, fetch, branch, ff-only pull, push có quyền | Cung cấp patch hoặc link do người dùng cấu hình, không giả trạng thái PR |
| GitHub.com và GitHub Enterprise Server | Binding theo instance, fork, PR, review, checks, Actions, rules và queue theo khả năng server | Không chuyển request Enterprise về github.com. Dùng polling nếu không có webhook |
| [GitLab](https://docs.gitlab.com/api/merge_requests/) | Project có subgroup, MR theo project và IID, pipeline và SHA head, review và quyền merge | Giữ thuật ngữ MR, không coi pipeline thành công là đã được merge |
| [Forgejo](https://forgejo.org/docs/latest/user/api-usage/) | Xác minh API trên instance cụ thể, repo, issue, PR và status có hỗ trợ | Hạ xuống Git thuần khi API thiếu. Không mặc định API GitHub tương thích hoàn toàn |

**Đổi dịch vụ.** Preview mapping repo/ref, quyền, object còn thiếu và metadata không di chuyển được. Dừng intent ghi theo binding cũ, đối soát kết quả chưa rõ. Tạo binding mới ở chế độ đọc, kiểm OID, LFS và submodule trước khi duyệt ghi. Import issue, review hoặc link chỉ khi được phép, giữ namespace gốc. Không tái sử dụng số PR, token, verdict hay checks. Đổi thế hệ binding, vô hiệu cache và subscription cũ. Rollback binding không xóa ref đã đẩy. Delta, thread, artifact, quyết định và quan hệ nguồn phải mở lại được khi ngắt cả hai provider.

### 22.4. Chu trình local từ thao tác đến Git Ship

1. **Khám phá.** Phân biệt thư mục thường, bare repo, repo chưa có commit, detached HEAD, linked worktree, submodule và sparse checkout. Hiển thị trạng thái không xác định khi Git lỗi. Đọc đường dẫn qua Git, hỗ trợ gitfile. [Git worktree](https://git-scm.com/docs/git-worktree) chia sẻ một phần trạng thái repo. Khóa theo common dir và ref khi cập nhật, index riêng theo attempt. Repo lạ phải được xét tin cậy trước khi chạy hook, filter, build, LFS, submodule hoặc setup.
2. **Song song.** Ghim base cho từng repo. Cấp lease theo task, attempt và generation khi có nhu cầu ghi vật lý. Planner kiểm vùng ghi, gồm rename và file sinh tự động. Chỉ chia sẻ cache đọc đã phân vùng. Không chạy hai worker trong cùng checkout ghi. Khi hết lease giữ bản chưa xuất và yêu cầu giải quyết thay vì xóa. Ghép các nhánh trong candidate cách ly rồi chạy lại kiểm chứng trên kết quả tổng. Không suy kết quả chung từ hai bộ test chạy riêng.
3. **Chụp mốc.** Chốt frontier và revision của artifact, phân biệt saved, unsaved, staged, unstaged, untracked và ignored. Hiển thị thay đổi từ upstream, commit gần nhất, turn và mốc tùy chọn như D14. So sánh lịch sử nhánh dùng merge base thích hợp, review Ship dùng chính base được chọn. Nếu editor sửa trong khi preview, giữ hai phiên bản, đánh dấu bản cũ và yêu cầu xác nhận lại.
4. **Dựng tree.** Dùng index tạm từ base OID hoặc empty tree nếu tạo commit đầu có quyền. Áp lựa chọn file, hunk hoặc dòng đã kiểm tra trên blob gốc, giữ mode và đường dẫn hợp lệ. Dùng [git apply](https://git-scm.com/docs/git-apply) có context, không bật mặc định patch không context. Tách lựa chọn binary, rename, symlink, xóa, thay đổi executable và gitlink. Khi không phân tách an toàn thì chỉ cho chọn nguyên đơn vị. Chặn file ngoài scope. So diff base → tree với manifest cho phép trước khi duyệt.
5. **Kiểm chứng.** Materialize đúng tree trong checkout cách ly, ghi digest môi trường, dependency lock, toolchain và kết quả từng lệnh. Phân biệt test fail, không chạy, hủy và thiếu bằng chứng. Nếu formatter sinh thay đổi thì tạo candidate khác và review lại. Không chạy code từ PR ngoài với secret hoặc quyền ghi của host. Tác vụ bắt buộc ký phải dừng nếu thiếu khóa. Khi dùng plumbing, khai báo kiểm tra tương đương hook bắt buộc và không mặc định hook đã chạy.
6. **Phê duyệt và commit.** Khóa quyết định vào actor, repo, base, target ref, tree, message công khai, evidence, policy và hạn. Ghi intent bền trước hiệu ứng. Tạo commit từ tree đã duyệt theo [commit-tree](https://git-scm.com/docs/git-commit-tree). Cập nhật ref đích tường minh khi OID cũ khớp bằng [update-ref](https://git-scm.com/docs/git-update-ref), giữ receipt pin theo thiết kế hiện tại. Nếu HEAD chuyển sang nhánh khác cùng OID, dừng luồng theo nhánh hiện tại. Nếu có index bẩn, ưu tiên ref candidate riêng và để nguyên checkout người dùng. Chỉ tích hợp vào branch đang checkout khi chứng minh giữ được staged diff, unstaged diff và thay đổi ngoài lựa chọn. Không reset để dọn.
7. **Đối soát.** Mất response sau commit thì tra intent, pin, parent và tree. Nếu note lỗi, hiển thị commit đã tạo và retry riêng note. Không tạo lại commit đã thành công. Ref pin có retention, chỉ dọn sau khi giải quyết mọi tham chiếu. Cấm mirror toàn repo chứa refs riêng trong luồng công bố. Kiểm tập commit và object mà đích có thể nhận, kể cả lịch sử cha chứa file đã xóa. Khi chỉ chia sẻ hunk, dùng gói mục 15 tách khỏi Git history.
8. **Đẩy.** Kiểm danh tính đích cuối, quyền, OID từ xa mong đợi và tập lịch sử được phép. Dùng [refspec Git](https://git-scm.com/docs/git-push) với OID nguồn đã duyệt và ref đích đầy đủ. Mặc định chỉ fast-forward. Khi cần điều kiện chính xác cho OID cũ, yêu cầu cơ chế server/transport kiểm tra nguyên tử, giữ cả điều kiện fast-forward. Nếu không đảm bảo thì dừng. Không push tag, ref phụ hoặc submodule ngầm. Đọc lại remote sau khi mất kết nối. Khi remote đã tiến thêm, phân biệt commit đã có trong lịch sử với ref đang đúng OID.
9. **Phục hồi và lịch sử.** Hoàn tác chưa công bố bằng thay đổi bù có preview. Sau công bố ưu tiên revert qua review. Với stash, cherry-pick, merge, rebase, thay đổi nhánh và xử lý conflict, giữ trạng thái đang dở, cho Continue hoặc Abort đúng operation. Không bỏ conflict marker hàng loạt. Trước discard phải xem trước phạm vi và cách phục hồi. Không ép ghi đè lịch sử chia sẻ.

**Nhiều repo.** Gắn một nhóm công việc với danh sách repo, base, candidate, phụ thuộc và receipt riêng. Kiểm tất cả trước khi ghi, thực hiện theo thứ tự dependency. Git và các dịch vụ bên ngoài không có transaction chung giữa nhiều repo. Nếu repo A đã push và B thất bại, hiển thị partial, giữ bằng chứng A và chỉ thử lại B sau đối soát. Mọi revert hoặc đóng PR bù cần quyền mới. Không đánh dấu cả nhóm thành công khi còn một đích chưa rõ.

### 22.5. Bốn workbench dùng chung cơ chế, khác nội dung duyệt

| Workbench | Cách dùng Git và worktree | Đơn vị Delta, nội dung được đề xuất công bố | Bằng chứng và bài thử bắt buộc |
|---|---|---|---|
| Coding | Một repo hoặc monorepo, worktree riêng cho candidate ghi đồng thời. Duyệt từng vùng, xem diff, graph, blame và xử lý conflict. | Từ symbol/hunk tới patch, source, test, lockfile và cấu hình đã lọc. Giữ transcript, credential, checkpoint và dấu vết riêng trên host. | Hai agent sửa cùng file. Chọn ba hunk trên hai file, bỏ phần còn lại. Kiểm đúng tree và staged diff. Review đổi dòng sau rebase phải stale. |
| Research | Study và corpus dùng được khi không có Git. Chỉ materialize notebook, recipe hoặc báo cáo cần xuất. | Delta theo claim, passage, cell và hình. Đưa vào repo bản văn, citation, notebook đã lọc output, recipe và manifest nguồn có quyền. Giữ tài liệu hạn chế, index và dữ liệu cá nhân trong kho được cấp. | Đổi passage làm cũ đúng claim liên quan. Kiểm giấy phép, citation, phiên bản nguồn và khả năng tái lập. Xuất notebook không mang token, output riêng hoặc đường dẫn máy. |
| Quant | Version hóa strategy, feature definition, config, logic kiểm thử và manifest. Worktree cho code, dữ liệu gắn bằng snapshot chỉ đọc có policy. | Delta theo tham số, universe, cửa sổ thời gian và run. Chỉ công bố số đo tổng hợp được phép. Không xuất OOS vault, feed hạn chế, credential, lệnh thật hoặc dữ liệu có thể suy ngược bị cấm. | Xác minh thời điểm dữ liệu có sẵn, seed, phí, slippage, environment và phân tách tập kiểm. Đổi dataset phải làm cũ bằng chứng. Duyệt PR không cho phép giao dịch. |
| Assistant | Dùng không repo mặc định. Có thể liên kết tài liệu, runbook, template và automation với repo do người dùng chọn. | Delta theo đoạn, đề xuất, quyết định và draft. Xuất Markdown hoặc workflow đã duyệt. Loại chat, danh sách người nhận, memory riêng và nội dung inbox. | Preview bản xuất cạnh bản nguồn. Sửa sau duyệt làm mất hiệu lực quyết định. Commit workflow không tự gửi thư, kích hoạt tool hay cho phép chạy trên máy thật. |

**Kịch bản xuyên suốt.** Từ issue thay đổi cách tính phí, Research ghim nguồn và điều khoản, Quant chạy mô phỏng, Coding cập nhật hàm và test, Assistant tạo ghi chú phát hành. Mỗi artifact giữ input revision và owner. Chỉ đưa tài liệu được phép vào PR. Nếu nguồn bị thu hồi, ngừng xuất phần phụ thuộc, đánh dấu kết luận cần xem lại và báo rõ nội dung đã ra ngoài. Người có quyền xem PR không mặc nhiên có quyền đọc thread hoặc dataset. Kiểm lại đường dẫn ngược bằng tài khoản khách.

### 22.6. GitHub từ Issue tới merge

| Bước | Thao tác và điều kiện |
|---|---|
| Đăng nhập | Giữ gh cho cá nhân có cấu hình. Với tổ chức, ưu tiên [GitHub App installation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) theo repo và quyền cần dùng. Xử lý hết hạn, thu hồi và giới hạn instance. Hiện tài khoản thực dùng trước lần ghi đầu. |
| Nhận nhiệm vụ | Đọc [Issues](https://docs.github.com/en/rest/issues/issues) đúng repo, phân trang, phân biệt PR xuất hiện trong danh sách issue. Ghim bản mô tả và tiêu chí người dùng xác nhận. Một issue có thể có nhiều attempt. Comment hoặc nội dung do người ngoài nhập là dữ liệu chưa tin cậy, không được nâng thành lệnh. |
| Đề xuất PR | Tạo dossier T3.4 từ thay đổi, evidence, phần chưa test và rủi ro. Xem trước title, body, head repo/ref/OID, base repo/ref/OID, draft và tệp đính kèm. Kiểm head đã có trên server. Dùng API tường minh hoặc [gh pr create](https://cli.github.com/manual/gh_pr_create) với head và base cụ thể khi hỗ trợ. Không cho prompt tạo fork, push hoặc đổi upstream. Khi mất response, tìm PR đúng cặp head/base và intent trước khi tạo lại. |
| Review | Tách conversation, [inline review](https://docs.github.com/en/rest/pulls/comments), verdict của reviewer và quyết định nội bộ. Giữ ID ngoài, commit, path, side, vùng dòng và đoạn gốc được phép. Đổi diff thì re-anchor khi duy nhất, nếu mơ hồ mở bản cũ. Đề xuất sửa tạo draft trong thread. Reply, resolve và gửi review cần thao tác riêng. |
| CI | Liên kết [Actions runs](https://docs.github.com/en/rest/actions/workflow-runs) và [check runs](https://docs.github.com/en/rest/checks/runs) theo repo, app nguồn, SHA, workflow, run và attempt. Phân biệt head, test merge và SHA của [merge_group](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). Không lấy run xanh gần nhất của branch thay thế. Log được lọc, giới hạn kích thước và không tự thực thi. Retry CI cần quyền và ngân sách. |
| Merge | Đọc lại review, [rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets), required checks, draft, conflict, queue và quyền. Kiểm lại base khi thay đổi ảnh hưởng review. Dùng [điều kiện sha khi merge](https://docs.github.com/en/rest/pulls/pulls) để chặn head mới. Điều kiện đó không khóa base. Nếu policy cần khóa base mà server không đảm bảo, dừng tự động. Vào queue vẫn là đang chờ. Xác nhận kết quả thực tế từ server, giữ OID sau squash hoặc rebase. |
| Sau merge | Liên kết kết quả về thread. Tách đóng issue, xóa branch, cập nhật Projects, tag, release, package và deploy thành hành động được duyệt độc lập. Chỉ bật khi adapter hỗ trợ. Với cảnh báo bảo mật, giữ quyền đọc riêng và không chép chi tiết vào PR công khai. |

**Webhook và polling.** Dùng [kiểm chữ ký trên raw body](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) ở endpoint được tin cậy, giới hạn kích thước và xác minh installation/repo trước khi xử lý. Endpoint đọc payload phải được khai báo riêng với relay mù ở mục 14. Nếu chỉ có relay mù, dùng polling trên host. Ghi bền ID giao nhận theo instance và subscription trước khi xác nhận. [Redelivery](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks) có thể giữ nguyên ID. Retry xử lý nội bộ theo trạng thái, không tạo hiệu ứng mới. Event lệch thứ tự chỉ đánh thức việc đọc lại trạng thái. Khi thiếu sự kiện, dùng cursor, phân trang, ETag khi hỗ trợ và [Retry-After](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Thu hồi credential phải ngừng đồng bộ đúng binding.

**Ranh giới CI.** Tuân thủ [hướng dẫn bảo mật GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use). Không chạy mã PR chưa tin cậy trong context đặc quyền như pull_request_target cùng secret. Tách runner, cache và artifact theo mức tin cậy. Không cho agent tự sửa điều kiện nghiệm thu rồi dùng kết quả đó làm bằng chứng duy nhất. Các thay đổi workflow, quyền, hook, signing và frozen controls phải hiện riêng cho người duyệt.

### 22.7. UX và thao tác hàng ngày

- **Thanh trên và sidebar trái.** Chỉ hiện branch hoặc repo khi có ngữ cảnh Git. Nút chọn mở danh sách theo workspace, hiển thị đích đọc và ghi nếu khác. Sidebar trái giữ project, workspace, worktree và thread. Không nhân bản cây Files.
- **Trung tâm và bên phải.** Files, Changes, History và Review theo đối tượng. PR, MR, Issues và Checks chỉ xuất hiện theo khả năng. Mở diff, conflict, graph, notebook hoặc artifact thành tab, giữ chat và vị trí xem. Với repo trống, cung cấp khởi tạo có xác nhận hoặc tiếp tục làm việc không Git. Tách nút Apply, Commit, Push, Open PR và Merge. Không gộp thành một nút Sync gây nhiều hiệu ứng không rõ.
- **Bên dưới.** Output theo operation đang chọn, test và CI log theo attempt. Supervision tổng hợp nhiều task, chuông chỉ báo sự kiện cần xem. Giữ thanh usage và tài nguyên. Cùng lỗi CI không tạo thông báo trùng khi polling và webhook cùng đến.
- **Chuột và phím.** Click mở preview, nhấp đôi ghim tab, chuột phải hoặc Shift+F10 hiện lệnh đúng đối tượng, Escape trả focus. Hunk có chọn, bỏ chọn, so bản gốc, hỏi agent và yêu cầu review. Discard luôn có preview. Khi context đổi, đóng menu cũ và kiểm lại revision. Mobile hiển thị bản duyệt, đích và bằng chứng trước hành động được cấp quyền.
- **Hiệu năng.** Đọc theo trang, tải diff khi cần, hủy request lỗi thời và không gọi một RPC cho từng file. Với file lớn, LFS, binary và sparse checkout, báo rõ phần chưa tải. Hiển thị thời điểm đọc cache cuối. Phân biệt không có thay đổi, chưa đọc được, thiếu quyền, chờ đồng bộ và conflict.

### 22.8. Trình tự giao việc và cổng nghiệm thu

Các ID G là tiêu chí thuộc H, không thêm wave hoặc dependency ngược từ H sang G. Thực hiện phần local trước. Adapter ngoài chỉ được công bố khi vượt ca tương ứng. P0 chặn luồng ghi chịu ảnh hưởng. P1 hoàn thiện GitHub. P2 là tính năng nâng cao tùy trường hợp sử dụng.

| ID | H và ưu tiên | Cần G | Thay đổi và phép thử quyết định |
|---|---|---|---|
| G01 | H02 · P0 | — | Lập ma trận caller từ SDK, daemon, desktop, CLI, mobile tới Git/gh. Đóng đường ghi thiếu đích hoặc thiếu quyền. Test API trực tiếp, profile không gh và binding đổi sau preview. |
| G02 | H03 · P0 | G01 | Tách fetch/push/PR binding. Hai bare remote khác đường, nhiều push URL, URL rewrite, SSH và HTTPS. Đích ngoài phép không nhận request mang credential. |
| G03 | H03 · P0 | G01 | Worktree, write set và lease theo task. Test acquire lỗi giữa vòng, hai task cùng repo, branch trùng OID, editor ngoài, crash và giữ diff bẩn. D09. |
| G04 | H05 · P0 | G03 | Nối frontier với snapshot và artifact. Test rename, delete, thay đổi ngoài, compact, offline, rebase và attribution chưa rõ. D10–D12. |
| G05 | H07 · P0 | G04 | T3.1–T3.3. Hunk, review anchor, candidate, Oracle và grant. So OID đã test với tree của commit. Đổi một trường sau duyệt phải stale. D13–D16. |
| G06 | H07 · P0 | G02, G05 | T3.4. Đẩy chính xác OID, chặn PR có push ngầm. Tiêm lỗi sau commit, push, note và giữa hai repo. Kiểm remote cùng receipt trước retry. |
| G07 | H07 · P1 | G06 | GitHub issue → task → fork → PR → inline review. Test tài khoản bị thu hồi, head/base đảo, PR đã tồn tại và comment stale. |
| G08 | H10 · P1 | G07 | Webhook hoặc polling, checks, queue và merge. Test duplicate, sai chữ ký, thiếu event, 403, 409, 429, timeout và SHA đổi khi đang duyệt. |
| G09 | H12 · P0 | G05 | Chạy bốn bài thử mục 22.5 cả khi không có dịch vụ ngoài. Desktop, phím và chuột, mobile đọc, light/dark và panel hẹp. G07–G08 chỉ bắt buộc cho các nút tương ứng. |
| G10 | H13 · P1 | G06 | Thay binding, rollback, giữ Delta và provenance. Chạy lại bộ kiểm adapter với GitHub Enterprise Server, GitLab, Forgejo theo phạm vi hỗ trợ. Repo thiếu API vẫn dùng Git riêng. |
| G11 | H12 · P2 | G09 | History graph, stash, interactive rebase, cherry-pick, abort, submodule, LFS và ký. Test thay đổi không liên quan còn nguyên. Tính năng chưa qua test phải hiện giới hạn. |
| G12 | H14 · P0 cho phần phát hành | G06, G09 | Chạy mục 21 và các G của khả năng sắp công bố. Thử migration, mất mạng, thu hồi và audit. Không công bố đạt parity chỉ dựa trên unit test. |

**Bộ kiểm dùng lại.** Bắt đầu từ [git_detection](../../apps/daemon/src/api/tests/workspaces/git_detection.rs), [git_projection_tests](../../apps/daemon/src/application/git_projection_tests.rs), [git_ship](../../platform/storage/src/repositories/git_ship.rs) và [stage architecture](../../tests/desktop/stage-architecture.test.mjs). Dùng repo tạm với config Git cách ly, hai bare remote, hai worktree và hai actor. Bài kiểm tích hợp dịch vụ phải chạy trên instance thử được cho phép, lưu kết quả đã lọc. Không tạo PR vào repo thật để minh họa. Ghi rõ trường hợp chưa có môi trường thử.

**Bàn giao.** Mỗi gói ghi revision, ID T/H/D/G, provider và khả năng, quyền actor, OID trước/sau, bằng chứng, lỗi, cách phục hồi và phần chưa chạy. Kiểm bằng một tình huống cuối cùng gồm ngắt GitHub, mở thread offline, chuyển remote sang máy công ty, kiểm lại quyền, công bố đúng artifact đã duyệt và truy ngược từ commit về bằng chứng trên host.
