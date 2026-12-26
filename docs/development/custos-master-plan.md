# Custos · Kiến Trúc Đích Toàn Hệ Thống và Kế Hoạch Refactor Tổng Thể

Tài liệu đặc tả **bản sắc sản phẩm, kiến trúc thiết kế đích từ dữ liệu đến lõi thực thi và giao diện tương tác**, cùng **kế hoạch refactor và nghiệm thu tổng thể** của Custos. Đây là đầu mối kiến trúc và triển khai duy nhất; [Custos.md](../../Custos.md) giữ các bất biến gốc, [codebase-architecture.md](codebase-architecture.md) định vị file vật lý, và [custos-implementation-plan.md](custos-implementation-plan.md) lưu hồ sơ kiểm thử nền.

[Bản sắc & 5 quyết định cắt gọt](#vision) · [Kiến trúc 5 vòng & Pod Zero-Footprint](#architecture) · [Dữ liệu, 4 tầng trí nhớ & Phục hồi](#data-storage) · [Lõi Zero-Trust, Hub giao thức, Compute & Song song](#kernel-security) · [Thiết kế 4 Workbench chuyên sâu](#workbenches) · [Lịch sử Delta & Đồng bộ](#sync) · [Git, GitHub & Đa nhà cung cấp](#git-providers) · [Hạ tầng & Cloud tùy chọn](#hosting) · [Giao diện 3 phòng & Tương tác Calm-to-Power](#ui-ux) · [Lộ trình refactor & 53 task nền](#base-tasks) · [36 ca Delta](#delta-tests) · [14 gói tích hợp](#packages) · [Nghiệm thu](#release)

---

<a id="vision"></a>

# PHẦN 0 — BẢN SẮC SẢN PHẨM, MONG MUỐN BẮT BUỘC VÀ NĂM QUYẾT ĐỊNH CẮT GỌT

## 0.1. Bối cảnh thị trường và vị thế độc tôn của Custos

Các công cụ AI hiện nay đều rất mạnh ở một lát cắt nhưng bỏ ngỏ những khoảng trống cấu trúc nghiêm trọng khi bước vào công việc đòi hỏi độ tin cậy cao:

| Nhóm công cụ hiện nay | Điểm mạnh nổi bật | Điểm mù cấu trúc mà Custos giải quyết tận gốc |
|---|---|---|
| **AI Code Editors** *(Cursor, Zed + DeltaDB, Windsurf)* | Soạn code nhanh, CoW Git worktrees cho agent nền, giao thức ACP, lịch sử thao tác mức dòng. | **Mù ngoài miền Code** (không hiểu Point-in-Time tài chính, không chặn đốt tập OOS, không kiểm số liệu nghiên cứu ALCE/Half-ULP, không có Outbox đối soát hiệu ứng thật) và **verifier nằm chung không gian ghi với agent** (agent có thể sửa test/config để tự báo đạt). |
| **CLI Agent Harnesses** *(Claude Code, Codex, OpenCode)* | Vòng lặp suy luận và gọi tool sắc bén, tận dụng tối đa khả năng native của model từng hãng. | **Thiếu bề mặt thẩm định bằng chứng thị giác**, chạy trực tiếp với quyền người dùng nếu không có lớp bọc hạt nhân, không chia sẻ bộ nhớ âm (`failed_attempts`) hay đồ thị nhân quả xuyên phiên và xuyên hãng model. |
| **Agent Runtime Sandboxes** *(NVIDIA OpenShell)* | Cách ly kernel, tắt mạng mặc định, bơm credential ở tầng L7 (agent không thấy API key), kiểm policy trước khi áp. | **Chỉ là hạ tầng thực thi trần:** không có lịch sử Delta/Blame gắn với hội thoại, không có giao diện duyệt theo hunk/claim/tearsheet, không có trọng tài ngữ nghĩa theo miền. |
| **Chat Workspaces & Notebooks** *(Claude/ChatGPT Artifacts, Jupyter, các tool Quant AI lẻ)* | Trải nghiệm 5 giây đầu cực gọn (1 khung hội thoại + 1 bề mặt xem kết quả), dễ tiếp cận. | **Không có trọng tài vật lý trên dữ liệu cục bộ:** Jupyter `.ipynb` mang trạng thái ẩn làm agent tự phá tính tái lập; các công cụ Quant AI tự sinh chiến lược dễ dính lookahead bias, survivorship bias, bỏ qua chi phí tác động thị trường và làm rò tập holdout. |

**Định vị cốt lõi của Custos:** Custos **không cố thay thế model hay CLI chính hãng của các nhà cung cấp**, mà là **Sovereign Agentic Development Environment (SADE)** — **Trọng Tài Vật Lý Chủ Quyền & Bàn Làm Việc Nhân Quả** nơi mọi nguồn trí tuệ (Cloud, Local Apple Silicon/GPU, LAN Enclave, Remote GPU) và mọi agent harness (Native, ACP, Claude Code, Codex, OpenCode) buộc phải đi qua để làm việc nghiêm túc trên bốn miền **Copilot · Coding · Research · Quant**:

```mermaid
flowchart TB
    Models["Mọi Nguồn Trí Tuệ & Phổ Compute\nCloud Frontier APIs (BYOK) · Local Apple Silicon / GPU (LlamaCpp -ot / safemlx) · LAN Enclave (PAIR) · Remote GPU / RFT (Colab · Kaggle · SSH · Unsloth)"]
    Harnesses["Mọi Agent Harness Qua Protocol Hub\nCustos UnifiedTurnEngine · ACP Agents (WarmAcpPool) · Claude Code · Codex · OpenCode · A2A Remote Agents"]
    subgraph Custos["CUSTOS — TRỌNG TÀI VẬT LÝ CHỦ QUYỀN & BÀN LÀM VIỆC NHÂN QUẢ"]
        direction TB
        Top["Tầng Đỉnh (UX): 3 Phòng Không Gian (Work · Team · Supervision) & Calm-to-Power Studio\nCalm 1-Col Chat <-> 40/60 Live Proof Split · 1 UnifiedComposer · 1 SubthreadHost · 1 SovereignStage"]
        Mid["Tầng Giữa (State & Proof): Đồ Thị Nhân Quả Trước Git + Verifier Ngoài Tầm Tay Agent\nURR Lineage DAG · 4-Tier MemoryPort · Hunk Git Ship · Clean-Tree Oracle · ALCE/Half-ULP + Reactive .py DAG · PIT/OOS + PreTradeFirewall"]
        Bot["Tầng Đáy (Security & Storage): OpenShell-Grade Host Trên Máy Cá Nhân + Zero-Footprint Pods\n1 HostSandboxSpec · L7 Blind Credential Proxy · 3-Gate SecretGate · AgentBlueprint · SQLite WAL FULL + 2-Phase CAS"]
    end

    Models --> Harnesses --> Custos
```

## 0.2. Sáu mong muốn bắt buộc của sản phẩm Custos (Non-Negotiable Product Desires)

Mọi thiết kế module, schema, giao thức và màn hình UI trong Custos bắt buộc phục vụ trực tiếp 6 mong muốn cốt lõi sau:

1. **Chủ quyền tuyệt đối, Cloud chỉ là tùy chọn (`Local-Sovereign, Cloud-Optional`):** Rút dây mạng ra, 100% hồ sơ, lịch sử Delta, tìm kiếm hybrid, verifier, Git Ship và model cục bộ vẫn vận hành trọn vẹn. Không tồn tại tài khoản, máy chủ, cơ sở dữ liệu hay relay bắt buộc của Custos. Khi cần làm việc nhóm, duyệt trên điện thoại hoặc mở rộng doanh nghiệp, người dùng tự chọn LAN/VPN, relay bản mã `wss://` E2E, GitHub/GHES/GitLab/Forgejo và storage riêng.
2. **Vườn địa đàng cho mọi LLM và Agent Harness từ Cloud đến Local & Remote GPU:** Hỗ trợ liền mạch từ API đám mây (BYOK lưu Keychain), suy luận nội bộ trên máy cá nhân (`LlamaCppBackend` với `OffloadPlacementPlanner` tràn trọng số MoE/FFN để giữ KV-cache trên VRAM, `safemlx` trên Apple Silicon, `PAIR` trên LAN), tới điều phối tính toán và huấn luyện/RFT trên GPU từ xa (`ColabRelay`, `KaggleRelay`, `SshGpuFleetAdapter`, `UnslothExecutionDriver`), đồng thời nâng đỡ cả vòng lặp nội bộ lẫn external CLI qua **ACP + Custos Harness Bus (MCP)**.
3. **Kinh tế học đo lường thực — Cấm bầy đàn agent mù quáng (`Measured Orchestration Intelligence`):** Mặc định luôn là **một Pinned Baseline mạnh, đơn giản và ít tốn kém nhất**. Các cấu trúc đa agent (`T1..T6`), định tuyến hai tầng (`S1Scout`/`S1Judge`) hay đua song song trên worktree (`T4_CandidateRace`) chỉ được kích hoạt khi `OptimizationEvaluator` chứng minh lợi ích ròng trên **Tổng Chi Phí Kinh Tế Thực** ($\text{Chi phí API trực tiếp} + \text{Chi phí retry/phục hồi} + \text{Chi phí thời gian con người can thiệp}$).
4. **Trọng tài vật lý nằm ngoài tầm tay Agent & Không hành động tự phát (`Out-of-Reach Referees & Zero Unsolicited Action`):** Mọi bộ kiểm thử, rubric, cấu hình phí/rủi ro và tập holdout `oos_vault/` đều nằm ngoài tập quyền ghi/đọc của worker và được kiểm định trên cây mã sạch tách biệt (`Clean-Tree Oracle`). Việc mở tab, chuyển workbench, cài gói miền hay phục hồi bản sao lưu **không bao giờ** tự khởi chạy tác vụ, tự hồi sinh quyền cũ hay tự phát sinh kết nối mạng.
5. **Nhẹ tuyệt đối ở lõi, sâu tới tận gốc toán học khi bật miền (`5% Sovereign Spine + 95% Zero-Footprint Data Pods`):** Người dùng phổ thông mở Copilot để hỏi đáp, quản lý tài liệu và duyệt nháp chỉ chạy vi hạt nhân nhẹ (`0` file `wb_coding/research/quant.sqlite`, `0` tiến trình Python, `0` hộp thoại quyền macOS TCC). Khi bật bất kỳ Pod chuyên môn nào, Pod đó cung cấp độ chính xác cấp tổ chức (`SemanticReviewUnit` xếp theo rủi ro bảo mật, `ALCE/Half-ULP` + Reactive Python DAG cho khoa học, `FixedDecimal` + `BiTemporalWindow` + `oos_vault/` vật lý + `PreTradeFirewall` cho tài chính định lượng) và trao đổi kết quả xuyên miền qua **`HandoffCapsule` tự chứa (`<= 1 KB`)**.
6. **Giao diện "Calm-to-Power" xuyên 3 Phòng Không Gian (`Work · Team · Supervision`):** Mở lên trong 3 giây đầu êm và thoáng như một khung chat hiện đại (1 cột, nền `Warm Paper` / `Warm Obsidian`, tối đa 3 lớp chrome, 1 hành động chính khi trống), nhưng khi chạm vào bất kỳ vật chứng nào sẽ trượt mượt sang bố cục thẩm định **`40% Đối thoại sống | 60% Bề mặt bằng chứng`**, kết nối đồng nhất với phòng phối hợp đội ngũ **Boss & Specialist Bots (`/bots`)** và trung tâm giám sát hiệu năng **Supervision (`/dashboard`)**.

## 0.3. Năm quyết định cắt gọt kiến trúc để giữ độ sắc gọn

Để không tự lún vào độ phức tạp của một monorepo lớn, Custos khóa cứng 5 quyết định cắt gọt sau:

1. **Hội tụ mật mã và đồng bộ về chuẩn mở đã kiểm toán:** Không tiếp tục mở rộng định dạng container tự chế `CSTB` hay tự viết thuật toán CRDT riêng — chuẩn hóa lộ trình đóng gói/relay về envelope chuẩn mở đã kiểm toán (`age` / `XChaCha20-Poly1305` + chữ ký `Ed25519`) và dùng **`Yrs / Yjs`** chuẩn cho tài liệu đồng chỉnh sửa.
2. **Đầu tư chiều sâu vào 5 Harness hạng nhất thay vì dàn trải 45 parser CLI:** Tập trung làm mượt tuyệt đối 5 đường hạng nhất (**`UnifiedTurnEngine` nội bộ · chuẩn `ACP` (`WarmAcpPool`) · `Claude Code` · `Codex` · `OpenCode`**); gom toàn bộ các CLI phụ còn lại vào một tầng **`PTY Best-Effort`** duy nhất có gắn nhãn khả năng trung thực.
3. **Chuẩn hóa Reactive Pure-Python Notebook (`.py` DAG) làm định dạng thực nghiệm ưu tiên cho Agent:** Trong Research và Quant, ưu tiên biểu diễn thực nghiệm của agent dưới dạng đồ thị `.py` thuần văn bản (kiểu Marimo) để triệt tiêu lỗi trạng thái ẩn theo thứ tự chạy ô, cho Git diff sạch từng dòng và cho phép Clean-Tree Oracle chạy kiểm chứng tất định; giữ `.ipynb` Jupyter làm lớp nhập/xuất tương thích có kiểm soát phạm vi.
4. **Tách hẳn Live Trading OMS khỏi nhân `custosd` v1:** Giữ Quant Workbench là **trọng tài nghiên cứu định lượng, kiểm định walk-forward OOS và Paper OMS nguyên tử chuẩn tổ chức**; mọi kết nối đặt lệnh sàn tiền thật bắt buộc tách thành tiến trình adapter độc lập ở giai đoạn sau khi toàn bộ tường lửa Wave 2 đã vượt nghiệm thu.
5. **Xóa sạch mọi chủ sở hữu trùng lặp (`0 Duplicate Owners`):** Toàn hệ thống chỉ giữ đúng **1 `UnifiedTurnEngine`**, **1 `HostSandboxSpec`**, **1 `PreTradeFirewall`**, **1 `workbenchRegistry.ts`**, **1 `UnifiedComposer.tsx`**, **1 `SovereignStagePanel.tsx` (`canvas | zen`)**, **1 `studioBus.ts`**, và **1 `prefsStore.ts`**.

**Quy ước mã định danh xuyên suốt tài liệu:** **`SB1–SB10`** (10 điểm chẻ đôi nội bộ cần hợp nhất), **`T-1.1..T4.5`** (53 task refactor nền), **`H01..H14`** (14 gói tích hợp xuyên tầng), **`D01..D36`** (36 ca đối chiếu hành vi chuẩn Delta), **`G01..G12`** (12 tiêu chí triển khai Git/GitHub/DeltaDB). Một hạng mục chỉ đóng khi hoàn tất đủ 4 bước: định vị owner & toàn bộ caller → viết test tái hiện → nối xuyên tầng → xác minh hành vi thực.

---

<a id="architecture"></a>

# PHẦN I — KIẾN TRÚC TỔNG THỂ: VI HẠT NHÂN 5 VÒNG, POD ZERO-FOOTPRINT VÀ BA VÙNG TIN CẬY

## 1. Hiến pháp `1 Spine — 5 Rings — 3 Belts`

```mermaid
flowchart TB
    subgraph Belt2["BELT 2 — BỀ MẶT HỢP NHẤT (Desktop React 19 / Tauri v2 · CLI Thuần Rust · Mobile MIT Tùy Chọn)"]
        direction LR
        Rooms["3 Phòng Không Gian\nWork (/studio) · Team (/bots Boss & Bots) · Supervision (/dashboard)\n+ StudioHandoffRouter (1-click Step-In)"]
        Reg["1 SSOT Registry & 4 Tầng State UI\nworkbenchRegistry.ts + DomainLabelAdapter\nProjections+SSE seq · StudioLayoutStore · studioBus · prefsStore"]
        Morph["Ngữ Pháp Calm-to-Power Liên Tục\nCalm 1-Col <-> 40/60 Proof Split <-> Pro Studio\n1 UnifiedComposer · 1 AgentActionCard · 1 SovereignStage + McpAppSandboxFrame"]
    end

    subgraph Belt0["BELT 0 — VI HẠT NHÂN CHỦ QUYỀN 5% (100% người dùng · custosd lite · store.db <=80 hướng ~40 bảng)"]
        Ingress["Protocol Hub & Cửa Vào Xác Thực\nCUSTOS_IPC_TOKEN · CallerScope · Command Ledger\nLocal IPC/HTTP + Real SSE /v1/* + ACP Client + MCP Bus + A2A"]
        Turn["1 UnifiedTurnEngine & 4-Tier MemoryPort\nSteerMailbox · Checkpoint trần round · CanonicalTurnEnvelope + OpaqueSidecar\n3-Block KV-Cache · ContextCompiler + EpochCompactor · Working/Core/Recall/Archival"]
        Par["Động Cơ Song Song Kinh Tế Học (Measured OI)\nOiEngine (F11 Pareto + Total Economic Cost) -> GraphRuntime & CoW T4 Race\nLanePolicy (Cloud 4-8 vs Local 1+Interactive) · Early Pruning · Active Watchdog"]
        Sec["OpenShell-Grade Zero-Trust Host\n3 Trust Zones · TaintLevel · AgentBlueprint · Permit INV-04\n1 HostSandboxSpec (5 launcher) · Keyring+AEAD · L7 Blind Proxy · 3-Gate SecretGate"]
        Store["Lưu Trữ Vi Hạt Nhân & Phục Hồi Sạch\nSQLite >= 3.51.3 WAL FULL · 2-Phase CAS · Outbox Reconcile · Scrubbed Snapshot"]
    end

    subgraph Belt1["BELT 1 — POD CHUYÊN MÔN 95% ZERO-FOOTPRINT (DomainPack + WorkbenchDataPod · Tắt = 0 DB · 0 RAM · 0 Tool)"]
        Assistant["Pod A: assistant (wb_assistant.sqlite + Personal Brokers tách tiến trình)\nNotes · Drafts (parent_draft_id) · Outbox Reconcile · Runbooks · Calendar/Mail/Browser LocalOnly"]
        Coding["Pod B: coding (wb_coding.sqlite)\nCSI1 Symbol Pod · ShadowGitPort (gitfile + hunk tree) · ReviewUnits · Clean-Tree Oracle · PR Dossier"]
        Research["Pod C: research (wb_research.sqlite)\nstudies + study_id · flate2 PDF · RVI2 · L0-L3 + Half-ULP · Reactive .py DAG + .ipynb · Remote Compute/RFT"]
        Quant["Pod D: quant (wb_quant.sqlite + <profile>/oos_vault/)\nFixedDecimal · BiTemporal PIT · QTS2 · FactorAst + Impact Cost · Purged CSCV/DSR · PreTradeFirewall + Atomic Fill"]
        Roam["Add-on E/F: Continuity (continuity.sqlite) · Fleet (fleet.sqlite) · Local AI (LlamaCpp -ot / safemlx / PAIR)"]
    end

    Belt2 <-->|"Typed Domain Client Facades + EventSource SSE seq"| Ingress
    Ingress --> Turn & Par & Sec & Store
    Belt0 <-->|"DomainPack + WorkbenchDataPod + HandoffCapsule (<=1KB) + <=12 Tool/Lens + Reaper 10p"| Belt1
```

### 1.1. Năm vòng phụ thuộc hướng tâm trên 19 gói Cargo workspace

Mọi phụ thuộc chỉ chảy vào tâm (`Ring 4 → Ring 3 → Ring 2 → Ring 1 → Ring 0`) và được kiểm tra tự động qua `cargo run -p xtask -- check-boundaries`:

| Vòng | Gói / Bề mặt | Đường dẫn | Chủ sở hữu chuẩn | Bất biến biên giới (`xtask`) |
|---|---|---|---|---|
| **Ring 0** *(Zero-I/O)* | `custos-contracts` | `platform/contracts` | Aggregate thuần, port traits (`KernelPort`, `AgentRuntimePort`, `ModelPort`, `MemoryPort`, `OutboxPort`, `ShadowGitPort`, `WorkspaceFilesPort`, `NotebookDriverPort`, `ExecutionTargetPort`), `DomainPack`, `WorkbenchDataPod`, `HandoffCapsule`, `ActionIntent`, `Permit` (`INV-04`), `AgentBlueprint`, `TaintLevel`, `ContextPack`, `ContextReceipt`, `ContinuationPacket`, `ResourceRef` (`URR`), `CausalBlameHunk`, `KernelGroundingChecker`, `ColumnarFrame` (`CCF1`/`QTS2`), `DenseVectorIndex` (`CVI1`/`RVI2`). | **0** workspace dep; **0** `rusqlite`, `reqwest`, `std::fs`, `std::net`, `tokio::spawn`; **0** module miền `quant`/`research`. |
| **Ring 0** *(Pure Crypto)* | `custos-continuity-core` | `platform/continuity-core` | Primitives mã hóa thuần (`XChaCha20-Poly1305`, `Ed25519`/`X25519`, `BLAKE3`, `zeroize`), envelope chuẩn mở và `SecretGate` thuần. | **0 bắc cầu** `rusqlite`, `sqlx`, `tokio`, `reqwest`, `axum`, `hyper`, `tauri`, `daemon`, `cli`, `workbenches/*`. |
| **Cross-Ring** | `custos-protocol` | `sdk/protocol` | Wire DTO, danh mục hằng RPC (`local_api/methods.rs`), bảng phân loại quyền (`method_specs.rs`, `rpc_classification.rs`), `KeeperSpec`. | Chỉ phụ thuộc `custos-contracts`. |
| **Ring 1** *(Persistence)* | `custos-storage` | `platform/storage` | SQLite WAL `FULL` single-writer / multi-reader (`StoragePool`, `ScopedSqlitePool`), Core migrations, `MemoryRepository`, `PersonaRepository`, 2-phase `FsArtifactStore` & `CasReferenceLedger`, `dataset_store.rs`, `OutboxQueue`, `CrashRecoveryEngine`, `profile_backup.rs`. | Cấm phụ thuộc `engine`, `integrations`, `workbenches/*`, `apps/*`. Mọi bảng migration phải có đường gọi production. |
| **Ring 1** *(Host & I/O)* | `custos-integrations` | `platform/integrations` | LLM codecs (`RouterModelProvider`, `FallbackRouter`, `HealingModelProviderDecorator`, `LlamaCppBackend`, `OffloadPlacementPlanner`, `safemlx`), `WarmAcpPool` + CLI harnesses, 1 `HostSandboxSpec` (`seatbelt`, `bubblewrap`, `windows_job`, `developer`), `KeyringCredentialVault` + AEAD fallback, MCP (`rmcp`, `CredentialInjectingToolProxy`), `ConnectionCard` (`iroh`), `net_guard.rs`, `HttpOhlcvFeedClient`, `LocalShadowGitAdapter`, `CleanTreeOracleRunner`, `WorktreeManager`, `PtySessionManager`, `LocalPythonDriver`, Remote Compute (`ColabRelay`, `KaggleRelay`, `SshGpuFleetAdapter`, `UnslothExecutionDriver`), Personal Brokers. | **0** dep `apps/*`, `engine`, `workbenches/*`. Mọi tiến trình con bắt buộc `setpgid(0)` / `ProcessDropGuard` + `HostSandboxSpec`. |
| **Ring 2** *(Cognitive Kernel)* | `custos-engine` | `platform/engine` | `TrustedKernel`, `CompletionGate`, `UnifiedTurnEngine`, `OiEngine` (`T0..T6`, `ParetoSelector`, `OptimizationEvaluator`, `S1Scout`, `S1Judge`, `PlanCompiler`, `WriteSetConflictChecker`, `PersonaPlanRunner`, `T4WorktreeCoordinator`), `GraphRuntime`, `ContextCompiler`, `EpochCheckpointCompactor`, `RepoMap`, `GroundedReportUpdater`, `SupervisionCoordinator`, `PackRegistry`. | **0** `storage`, `integrations`, `daemon`, `protocol`, `workbenches/*`, `rusqlite`, `reqwest`, `(std\|tokio)::process::Command::new`. |
| **Ring 3** *(Vertical Pods)* | `custos-workbench-{assistant,coding,research,quant}` | `workbenches/*` | Cấu trúc đối xứng 5 phần (`manifest/`, `migrations/`, `recipes/`, `schemas/`, `src/`). Triển khai cả `DomainPack` lẫn `WorkbenchDataPod`, sở hữu model, verifier, DB miền `wb_*.sqlite` và tool theo lens. | `*/src/domain` cấm `rusqlite`, `reqwest`, `std::fs`, `tokio::fs`, `tokio::process` (**đặt `oos_vault.rs` ở `quant/src/repository/`**). `quant/src` cấm `reqwest`. |
| **Ring 4** *(Composition Root)* | `custos-daemon` (`custosd` + `custos-worker`) | `apps/daemon` | Điểm lắp ráp server duy nhất: Protocol Hub (HTTP/SSE/TCP Local API, `/v1/*` Gateway, MCP inbound, A2A), `CallerScopePolicy`, `ToolExecutor`, `Personas` (`PersonaRoom`), `governance.rs`, `git_projection.rs`, `reaper.rs`, `custos-worker`. | **Cấm** `Command::new` trong `application/`; **cấm** `(std\|tokio)::fs` & `reqwest` trong `application/research` và `application/workspaces/inspection`; **cấm** `reqwest` trong `application/quant`; phải biên dịch `--no-default-features --features lite`. |
| **Ring 4** *(CLI & SDK)* | `custos-sdk`, `custos-app-cli` | `sdk/client-rust`, `apps/cli` | `LocalApiClient` + CLI thuần Rust (`custos start`, `custos mcp-serve`, `tasks`, `ship`, `continuity`). | Cấm `tauri*`, `storage`, `integrations`, `daemon` (`custos mcp-serve` proxy JSON-RPC qua `custos-sdk`, **0** `rmcp`). |
| **Ring 4** *(Blind Relay)* | `custos-cloud` | `apps/cloud` | Relay bản mã tùy chọn, push wake không nội dung, webhook wake router. | `--no-default-features` cấm crate giải mã/KDF (`age`, `chacha20*`, `aes-gcm`, `x25519-dalek`, `argon2`, `hkdf`, `continuity-core`, `storage`) và **0** `SigningKey` trong `src/` prod. |
| **Ring 4** *(Surfaces)* | `custos-app-desktop`, `apps/desktop/ui`, `apps/mobile`, `apps/website` | `apps/{desktop,mobile,website}` | Tauri v2 + React 19 UI; Mobile Companion (MIT/Apache-2.0); Website tài liệu. | `src/components/` cấm `daemonClient.request(` & `window.confirm(`; cấm CDN ngoài trong `artifactSandboxDocs.ts`; mọi file `.rs/.ts/.tsx/.css` **`<= 600` LOC**; cấm `.unwrap()`/`.expect()`/`panic!()` trong code Rust production. |
| **Kiểm thử** | `custos-tests-{contract,e2e}`, `custos-testkit`, `xtask` | `tests/*`, `xtask` | Kiểm boundary, pack, contract, e2e, storage benchmark 20 agent. | Cổng bắt buộc cho mọi thay đổi. |

---

## 2. Ba Vùng Tin Cậy, Taint Tracking và Giao Thức `WorkbenchDataPod`

### 2.1. Ba Vùng Tin Cậy (`Trust Zones`), Nhãn Đảm Bảo và Suy Giảm Quyền Ủy Quyền

| Vùng tin cậy | Thành phần nằm trong vùng | Mức đảm bảo (`Assurance Label`) | Quy tắc kiểm soát bắt buộc |
|---|---|---|---|
| **Zone 0 — Kernel / Verified** | `TrustedKernel`, `CompletionGate`, `Permit` FSM, `WorkspaceWriteCoordinator`, `Clean-Tree Oracle`, `PreTradeFirewall`, `SecretGate`, `OutboxQueue`. | **`Verified`** (được Kernel thực thi hoặc xác minh độc lập trên bản sao sạch ngoài quyền ghi của agent). | Không một tool, skill, extension, prompt hay subagent nào có thể ghi đè quyết định của Zone 0. |
| **Zone 1 — Sandboxed / Observed** | Tiến trình con dưới `HostSandboxSpec` (`developer_bash`, `UnifiedTurnEngine` tool runs, `WarmAcpPool`, `Claude Code`/`Codex`/`OpenCode` bọc sandbox, `LocalPythonDriver`, MCP stdio local, `custos-worker`). | **`Observed`** (quan sát được command, exit code, file diff, network policy, nhưng suy luận nội bộ của CLI ngoài có thể ẩn một phần). | `env_clear()`, tắt mạng mặc định, chặn đọc đường dẫn nhạy cảm, mọi output lớn đẩy CAS, không cầm khóa bí mật thô. |
| **Zone 2 — External / Provider-Governed** | Cloud LLM APIs, remote MCP servers, A2A external agents, GitHub/GitLab/Forgejo webhooks & CI, dữ liệu web/PDF bên ngoài, Colab/Kaggle/SSH runners từ xa. | **`Provider-Governed` / `Untrusted`** (phần không quan sát được phải gắn nhãn `unknown`, cấm tuyệt đối đổi thành `0` hay `verified`). | Đầu vào từ Zone 2 mặc định gắn `TaintLevel::Untrusted`; không bao giờ được nâng thẳng thành lệnh hệ thống hay policy. |

- **Lan truyền vết bẩn (`TaintLevel`: `Clean | Untrusted | HighlySensitive`) & Cắt Confused Deputy:**
  - Mọi dữ liệu từ web fetch, comment issue/PR của người lạ, tài liệu PDF ngoài hoặc MCP ngoài mang `TaintLevel::Untrusted`; dữ liệu từ Personal Brokers, Vault hoặc dữ liệu hạn chế mang `TaintLevel::HighlySensitive` + `PrivacyTier::LocalOnly`.
  - **Suy giảm quyền khi ủy quyền (`Delegation Diminishment` / IBCT):** Subagent con hoặc Bot được `@mention` chỉ nhận tập con hẹp hơn hoặc bằng quyền, thư mục `write_set`, `PrivacyTier` và trần ngân sách của phiên cha. Mọi `Permit` (`INV-04`) là đơn dụng (`max_uses = 1`) và khóa cứng `argument_digest` để chống tấn công đánh tráo tham số sau khi duyệt.

### 2.2. Hợp đồng `DomainPack` + `WorkbenchDataPod` và `HandoffCapsule` tự chứa

Để giữ đúng tỷ lệ **`5% Spine + 95% Pods`**, mỗi workbench triển khai đồng thời **`DomainPack`** (khai báo roles, jobs, verifiers, tools theo lens) và **`WorkbenchDataPod`** (`activate`, `hibernate`, `footprint`, `reclaim_rebuildable_indexes`, `resolve_capsule` — hiện `CodingSymbolPod` đã có, cần hoàn tất đồng bộ cho `Research`, `Quant`, `Assistant`):

- **Giao tiếp xuyên Pod bằng `HandoffCapsule` (`<= 1 KB`):** Khi một Bot hoặc Pod hoàn tất công việc và bàn giao sang Copilot hay `/bots`, nó phát ra `HandoffCapsule` bất biến gồm `urr` (`urr://<pod>/<kind>/<id>#<sha256>`), `summary_markdown <= 1024 B`, `verifier_seal` của Zone 0, và `cas_preview_hash` tùy chọn.
- **Tách bảng vật lý, chống gãy lịch sử khi gỡ Pod:** `HandoffCapsule` lưu trong bảng `blackboard_artifacts` (tách biệt hoàn toàn khỏi `notes` cá nhân của người dùng). Nhờ capsule tự chứa tóm tắt và con dấu xác minh, ngay cả khi Pod nguồn đang ngủ đông (`hibernate` sau 10 phút rảnh bởi `reaper.rs`) hoặc đã gỡ cài đặt, Copilot và `/bots` vẫn hiển thị đầy đủ kết quả xác thực mà không cần mở lại `wb_*.sqlite`.

---

## 3. Mười điểm chẻ đôi nội bộ cần hợp nhất triệt để (`SB1–SB10`)

Đối chiếu trực tiếp mã nguồn hiện tại với kiến trúc chuẩn ở trên xác định 10 điểm chẻ đôi phải hợp nhất về một chủ sở hữu duy nhất:

| ID | Tầng | Hiện trạng chẻ đôi trong mã nguồn | Kiến trúc chuẩn đích sau refactor | Task đóng |
|---|---|---|---|---|
| **SB1** | Engine · Vòng lặp Agent | `GovernedAgentRuntime` (đăng ký harness giả `"governed-agent-runtime"` ở `coordinators.rs`) chạy song song `TaskRuntime::execute_model_turn` (`model.rs`). `provider.rs` làm phẳng `structured_messages`; chạm trần round bỏ dở tool call và đánh `Completed`. | **1 `UnifiedTurnEngine`** duy nhất với `SteerMailbox` chung cho mọi mode, `CanonicalTurnEnvelope` + `OpaqueProviderSidecar`, và suspend/resume checkpoint có chủ đích ở trần round. | **T1.7, T1.7b, T1.8, T3.9** |
| **SB2** | Engine · Context & Cache | `ContextCompiler`, `TokenAwareContextCompiler`, `EpochCheckpointCompactor`, `SecretRedactor` chưa nối vào đường chạy chính; `model.rs` ghép chuỗi thủ công và truyền token budget vào tham số đếm ký tự (`max_history_chars`, lệch 4x); `ContextReceipt` hardcode `"no-redaction-applied"` còn `native.rs` bỏ sót receipt ở nhánh có prompt. | **1 pipeline context 3 khối** nối `ContextCompiler` + `EpochCheckpointCompactor` + `SecretRedactor` chuẩn `SecretGate`, khóa Block 1 bất biến KV-cache, thống nhất đơn vị từ catalog thật và phát `ContextReceipt` + `ContextDelta` cho cả model & native. | **T1.7b, T1.8, T1.9, T3.9** |
| **SB3** | Integrations · Bảo mật & Ingress | 5 launcher tiến trình riêng (`developer.rs`, `adapter.rs`, `transports.rs`, `notebook/driver.rs`, `keeper.rs`) với chính sách lệch nhau (`CliHarness` rỗng `denied_read_paths` & thiếu `env_clear()`; MCP stdio, Notebook, `keeper` chưa bọc OS sandbox); loopback thiếu `CUSTOS_IPC_TOKEN` mặc định `Owner`; `path_policy` lọt dangling symlink; `SecretGate` chưa chặn đủ 3 cửa; `FileCredentialVault` còn base64. | **1 `HostSandboxSpec`** cho cả 5 launcher; `CUSTOS_IPC_TOKEN` tự sinh per-profile (`0600`/Keychain) đồng bộ ở daemon + Tauri + SDK; `path_policy` dùng `symlink_metadata`/`read_link`; AEAD file fallback; `CredentialInjectingToolProxy` + 3-Gate `SecretGate`; khóa chặt `MethodSpec` & Mobile scopes. | **T0.1, T0.8, T1.1–T1.6** |
| **SB4** | Engine & Daemon · Song song | `OiEngine` + `GraphRuntime` chạy song song `boss_delegation/*`, bị ép `.with_preferred_mode("model")` ở 12 điểm điều phối; thiếu `CancellationToken` xuyên bước; `T4WorktreeCoordinator` hardcode `"t4_task"`, rò lease khi lỗi và tắt kiểm prefix (`None`); watchdog chỉ ghi log thụ động. | **Bộ lập kế hoạch 3 tín hiệu** (`WriteSet` × Hardware `LanePolicy` × `S1Judge`) mở đa harness thật, `CancellationToken` xuyên suốt, `T4` giữ `task_id`/rollback/prefix check trên candidate cách ly, early pruning `SIGKILL`, và watchdog chủ động auto-pause. | **T1.15–T1.17** |
| **SB5** | Storage & Thực thể Pod | Core `store.db` chứa 102 bảng ròng (lẫn 22 bảng Coding/Research/Continuity/Fleet); `WorkbenchDataPod` mới có `CodingSymbolPod`; `research_studies`/`study_id` chưa nối hết Rust (UI lưu `localStorage`); Quant `oos_vault/`, `ExecutionCostModel`, `calculate_pbo_cscv_purged`, `RiskPermitConfig`, `AgentBlueprint` chưa nối trọn đường chính; `profile_backup` chưa vô hiệu grant/outbox/job khi restore. | **Zero-Footprint thật:** Core `<= 80` hướng `~40` bảng; hoàn tất `WorkbenchDataPod` cho 4 Pod; `Study` hạng nhất trong `wb_research.sqlite`; `oos_vault/` vật lý chỉ mở qua burn RPC; nối đủ cost model, purged CSCV, `PreTradeFirewall` 2 đầu & atomic fill; restore sạch quyền/hiệu ứng. | **T-1.1, T2.1–T2.8, T3.6–T3.7, T4.1–T4.4** |
| **SB6** | Protocol & UI · Registry & ID | Nhiều bí danh mỗi miền (`copilot/assistant/chat`, `engineering/coding/code`) và 4 registry UI chồng lấn (`workbenchRegistry.ts`, `workbenches/registry.tsx`, `StageRegistry.ts`, `workbenchResources.tsx` > 1.100 LOC); lẫn nhãn Git/Worktree vào Research & Copilot. | Chuẩn hóa nội bộ `CanonicalPodId` (`assistant \| coding \| research \| quant`), **1 `workbenchRegistry.ts` SSOT** duy nhất + `DomainLabelAdapter` ánh xạ nhãn hiển thị theo từng miền. | **T3.8, T3.11** |
| **SB7** | Desktop UX · Chồng chrome & `tabScope` | Quá nhiều lớp thanh điều hướng thu hẹp vùng giữa; `sanitizeScopeTabs` (`canvas_layout.ts`) tự xóa tab bằng chứng chéo miền khi mở từ Copilot. | Ngân sách tối đa 3 lớp chrome + hình học liên tục `Calm 1-Col ↔ 40/60 Proof Split ↔ Pro Studio`, cho phép companion Proof tab chéo miền và tự thu Left Rail khi `< 960px`. | **T3.8, T3.11** |
| **SB8** | Desktop UX · Trùng triage & N+1 RPC | 4 bề mặt triage chồng chéo (`CopilotLiveDesk`, Right `Inbox/Team`, `/bots`, `/dashboard`); `/dashboard` bắn 25 RPC (5 list + 20 `listSessionRuns`) kèm `120s` `setInterval`; `AppTopBar` ghi comment Back/Forward nhưng thiếu điều khiển thật. | Phân định dứt khoát **5 bề mặt điều phối**; `/dashboard` và `/bots` tiêu thụ projection gộp phân trang từ `governance.rs` + SSE (`<= 2` RPC, 0 polling nền). | **T3.12** |
| **SB9** | Desktop UX · Hai chat & hai Stage | `/studio` dùng `UnifiedComposer.tsx` còn `/bots` giữ riêng `BotRoomComposer.tsx` (400 LOC) lặp `@mention`, `/slash`, skills và split Stage riêng; trace chat phân mảnh qua nhiều thẻ nhỏ. | **1 `UnifiedComposer`** duy nhất (xóa `BotRoomComposer.tsx`), **1 `AgentActionCard`**, **1 `SubthreadHostContext`**, **1 `SovereignStagePanel`** 2 bề mặt (`canvas` \| `zen`) dùng chung cho cả `/studio` và `/bots`. | **T3.8–T3.10** |
| **SB10** | Desktop State, Bus & Theme | `AppContextType` phình tới 140 trường; `studioBus.ts` và `prefsStore.ts` chưa được nối làm chuẩn duy nhất; `custos:workspace-mutated` phát tán diện rộng (59 điểm); 143 lượt `localStorage.` và 16 `setInterval(`. | **4 tầng sở hữu state rõ ràng:** Daemon Projections + SSE `seq` → `StudioLayoutStore` (0 thêm trường vào `AppContext`) → `studioBus` theo topic → `prefsStore` (`custos.prefs.v2`), tuân thủ tuyệt đối token `theme.css` (`Warm Paper / Warm Obsidian`). | **T0.0, T3.8, T3.12** |

---

<a id="data-storage"></a>

# PHẦN II — KIẾN TRÚC DỮ LIỆU, BỐN TẦNG TRÍ NHỚ (`MEMORYPORT`) VÀ PHỤC HỒI

## 4. Mô hình thực thể cốt lõi, phân vùng lưu trữ và 4 tầng trí nhớ

### 4.1. Đồ thị thực thể cốt lõi và thang nâng cấp `Query → Candidate → Task`

```mermaid
erDiagram
    PROJECT ||--o{ WORKSPACE : groups
    WORKSPACE ||--o{ SESSION : scopes
    WORKSPACE ||--o{ TASK : binds
    SESSION ||--o{ TURN : appends
    TURN o|--o{ TURN : parent_of
    TURN o|--o| TASK_CANDIDATE : proposes
    TASK_CANDIDATE o|--o| TASK : promotes_to
    TASK ||--o{ RUN : executes
    TURN o|--o{ RUN : triggers
    RUN ||--o{ ARTIFACT_VERSION : produces
    ARTIFACT_VERSION ||--o{ LINEAGE_EDGE : derived_from
    ARTIFACT_VERSION ||--o{ EVIDENCE : supports
    TASK ||--o{ EVIDENCE : verifies
    RUN ||--o{ ACTION_INTENT : requests
    ACTION_INTENT ||--o| PERMIT : authorizes
    ACTION_INTENT ||--o| OUTBOX_ENTRY : queues
    OUTBOX_ENTRY ||--o| RECEIPT : settles
```

- **Thang chuyển tiếp tự nhiên từ hỏi đáp nhẹ sang công việc có kiểm chứng (`Session FSM` tách bạch `Task FSM`):**
  1. *Ephemeral Query:* Hỏi nhanh trong `Session` — trả lời ngay, không sinh thẻ `Task` rác hay tạo worktree.
  2. *Implicit Task Candidate:* Khi lượt chạy bắt đầu sửa file, đề xuất kế hoạch nhiều bước hoặc sinh artifact đáng lưu, hệ thống ghi nhận ứng viên nhẹ mà không làm gián đoạn mạch chat.
  3. *Governed Task:* Khi cần ngân sách riêng, chạy nền đa bước, đua song song, kiểm chứng `CompletionGate` hoặc xin `Permit`/Ship, công việc mới mang đầy đủ `TaskContract`, `Run`, `EvidenceBundle` và `ContinuationPacket`.
- **Định danh tài nguyên xuyên miền (`URR`):** Mọi vật chứng mang định danh bất biến `urr://<pod>/<kind>/<id>@v<N>` (hoặc kèm `#<sha256>` trong `HandoffCapsule`), nối qua `artifact_lineage_edges` để khi một nguồn gốc thay đổi, chỉ đúng các nút hậu duệ bị đánh dấu `stale`.

### 4.2. Phân vùng lưu trữ đa kho Zero-Footprint

```mermaid
flowchart LR
    Core[("Core store.db (SQLite >=3.51.3 WAL FULL)\nMục tiêu: <=80 -> ~40 bảng lõi\nTask · Run · Session · Permit · Outbox · Command Ledger · Blackboard")]
    CAS[("Local CAS (<profile>/cas)\n2-phase hard-link bất biến · Pin Ledger · BLAKE3/SHA-256")]
    Coding[("wb_coding.sqlite\nCSI1 · causal_blame_hunks · review_subthreads · git_ship_intents")]
    Research[("wb_research.sqlite\nstudies + study_id · sources · claims · experiments · notebook · evaluator_registry")]
    Quant[("wb_quant.sqlite\nPIT · QTS2 strips · trial_ledger · risk_state · paper fills")]
    OOS[("<profile>/oos_vault/\nHoldout tách vật lý · deny-read sandbox · burn 1 lần")]
    Assistant[("wb_assistant.sqlite\ndrafts (parent_draft_id) · contacts · notes")]
    Opt[("Kho tùy chọn khi bật tính năng\ncontinuity.sqlite · fleet.sqlite")]
    Backup["Scrubbed Profile Snapshot (profile_backup.rs)\nVACUUM INTO + CAS + Datasets + Manifest SHA-256\nTự vô hiệu token, grant, permit, outbox pending & cron job"]

    Core -.->|"Ref ID & Pin (cấm ATTACH ghi chéo)"| CAS
    Core --- Coding & Research & Quant & Assistant & Opt
    Quant -.->|"Chỉ mở qua v1.quant.holdout.burn"| OOS
    Core & CAS & Coding & Research & Quant & Assistant --> Backup
```

| Kho lưu trữ | Dữ liệu thuộc quyền sở hữu | Bất biến vận hành bắt buộc |
|---|---|---|
| **Core `store.db`** | Lifecycle (`projects`, `workspaces`, `tasks`, `runs`, `sessions`), `command_ledger`, `authority` (`capability_grants`, `execution_permits`), `outbox_entries`, `artifact_versions`, `artifact_lineage_edges`, `blackboard_artifacts`, `cas_blobs`, `continuations`. | SQLite bundled `>= 3.51.3`, `journal_mode = WAL`, `synchronous = FULL`, single-writer lock + multi-reader pool. Di trú sạch 22 bảng domain/add-on ra đúng kho (**T4.1**). |
| **Local CAS** | Payload bất biến lớn (diff, tool output tràn `> 8 KiB`, file snapshot, artifact bytes, tearsheet). | Ghi 2 pha no-overwrite hard-link + kiểm hash/size khi replay; chỉ GC khi hết pin; lỗi prune bắt buộc fail-closed (cấm nuốt lỗi SQL thành `0`). |
| **Domain DB (`wb_*.sqlite`)** | Trạng thái nghiệp vụ riêng của `assistant`, `coding`, `research`, `quant`. | **Lazy init:** cài mới chỉ bật `assistant`, tạo `0` file `wb_coding/research/quant.sqlite`, `continuity.sqlite`, `fleet.sqlite` hay `oos_vault/`. Nâng cấp DB cũ luôn chạy `ensure_column` trước `CREATE INDEX`. |
| **Dataset Store & Binary Containers** | `<profile>/workbenches/<wb>/datasets/<id>.dat` + `.meta.json` (bất biến, chống ghi đè); `indexes/` tái dựng được: **`CCF1`/`QTS2`** (columnar time-series strips), **`CVI1`/`RVI2`** (hybrid FTS5 + dense vector), **`CSI1`** (AST/symbol graph). | Dataset đã seal cấm ghi đè ID (chỉ chấp nhận idempotent replay cùng digest); `indexes/` không đưa vào gói backup lõi để giữ kích thước gọn và tái dựng khi restore. |
| **Quant `oos_vault/`** | Dữ liệu holdout out-of-sample tại `<profile>/oos_vault/` kèm manifest SHA-256. | Tách vật lý khỏi vùng đọc của sandbox (`Seatbelt`/`Bubblewrap`) và bị loại khỏi `quant_bars_read`; chỉ giải phóng qua `v1.quant.holdout.burn` trừ quota nguyên tử trước khi đọc byte. |
| **Credentials** | OS Keychain (`KeyringCredentialVault`) mặc định; fallback file mã hóa AEAD `XChaCha20-Poly1305` (xóa hoàn toàn base64 plaintext). | Không lưu secret trong Core SQLite, Git, log hay URL; chỉ tham chiếu qua `secret_ref`. |

### 4.3. Kiến trúc 4 tầng trí nhớ (`MemoryPort`) và `ContinuationPacket`

Custos không nhồi toàn bộ lịch sử cũ vào prompt và cũng không dùng RAG mù xuyên dự án. Mọi truy xuất trí nhớ đi qua `MemoryPort` được khóa chặt theo **`MemoryScope`** (`tenant / project / workspace / study / persona`) trên 4 tầng rõ rệt:

1. **`Working Memory` (Bộ nhớ lượt đang chạy):** Trạng thái công việc hiện hành, biến trung gian và danh sách `cas://` handles vừa sinh trong phiên thực thi.
2. **`Core Memory` (Bộ nhớ ghim bất biến):** Hiến pháp dự án (`AGENTS.md`), ràng buộc miền, phong cách của người dùng và hồ sơ `AgentPersonaProfile` — được ghim ổn định để bảo toàn tỷ lệ trúng KV-cache.
3. **`Recall Memory` (Hồi tưởng hội thoại an toàn theo nhánh — `conv_archive_fts`):** Khi phiên dài bị nén cơ học bởi `EpochCheckpointCompactor`, toàn bộ đoạn hội thoại gốc vẫn tìm lại được tức thì qua công cụ `conv_recall` (FTS5 lọc đúng `scope_id` và tổ tiên nhánh fork hiện tại, không bao giờ rò sang workspace hoặc nhánh song song khác).
4. **`Archival Memory` (Tri thức bền có thời hiệu & Corpus miền):** Lưu các sự kiện/sở thích có cấu trúc (`Fact` gồm `subject, predicate, object, confidence, source` có thời hiệu temporal, yêu cầu đề xuất/xác nhận rõ ràng, gắn `PrivacyTier` & hạn lưu giữ `retention`) cùng kho tài liệu/code/thị trường chỉ mục hóa cục bộ (`CSI1`, `RVI2`, `QTS2`).
- **Di chuyển và tiếp tục không mất trạng thái (`ContinuationPacket`):** Mọi mốc tạm dừng (chạm trần tool round, watchdog auto-pause, ngủ máy, chuyển sang máy khác) đều kết tinh thành `ContinuationPacket` có băm canonical JSON xác thực để khôi phục chính xác trạng thái mà không phải chạy lại từ đầu.

### 4.4. Kỷ luật giao dịch liên kho và Scrubbed Snapshot / Restore

1. **Trong cùng file SQLite dùng 1 transaction; xuyên kho dùng Durable Intent + Reconcile:** Không dùng `ATTACH` để giả định atomic xuyên nhiều file WAL. Mọi thao tác chạm đồng thời Core DB + Domain DB / CAS / Git / mạng đều ghi intent bền trước hiệu ứng, thực thi kèm `idempotency_key` + `payload_digest`, rồi chốt receipt (nếu đứt kết nối sau khi gửi thì giữ `uncertain` chờ đối soát có chứng cứ).
2. **Backup & Restore toàn profile (`profile_backup.rs`):** Giữ barrier nhất quán giữa Core, `wb_*.sqlite` và CAS; xuất DB bằng `VACUUM INTO` + kiểm `PRAGMA integrity_check` & `foreign_key_check` + manifest SHA-256 từng blob CAS/dataset. Mặc định `include_secrets = false` tẩy toàn bộ bảng khóa/token, **và khi restore vào profile mới bắt buộc tự động vô hiệu mọi `capability_grants`, `execution_permits`, `outbox_entries` (pending/approved/dispatching) cùng `automation_jobs`** để bản khôi phục tuyệt đối yên lặng, không tự phát hiệu ứng cũ.

---

<a id="kernel-security"></a>

# PHẦN III — LÕI THỰC THI, ZERO-TRUST HOST, HUB GIAO THỨC, PHỔ COMPUTE VÀ SONG SONG KINH TẾ HỌC

## 5. OpenShell-Grade Zero-Trust Host trên máy cá nhân

### 5.1. Chuỗi kiểm soát từ cửa vào đến tiến trình thực thi

```mermaid
sequenceDiagram
    actor C as Client / Harness (Desktop · CLI · Mobile · ACP · MCP · Gateway)
    participant IN as Protocol Hub Ingress (CUSTOS_IPC_TOKEN + CallerScope)
    participant ADM as Admission & Command Ledger
    participant POL as MethodSpec · PathPolicy · AgentBlueprint · Permit INV-04
    participant ENG as UnifiedTurnEngine (3-Block KV-Cache · ContextCompiler)
    participant SBX as 1 HostSandboxSpec (5 launcher) + L7 Blind Proxy + SecretGate
    participant DB as SQLite WAL FULL · CAS · Outbox
    participant SSE as SSE seq -> studioBus

    C->>IN: Request + Per-profile Token (constant-time) + Scope
    IN->>ADM: Kiểm MethodSpec (Read vs Mutation, OwnerOnly vs Mobile)
    ADM->>DB: Kiểm command_id & payload_digest (idempotent replay / conflict)
    ADM->>POL: Kiểm dangling-symlink path, Lethal Trifecta Blueprint, Permit digest & hạn
    alt Rủi ro cao hoặc thiếu Permit
        POL-->>C: Trả yêu cầu Permit có cấu trúc (scope, target, digest, hạn)
    end
    POL->>ENG: Cấp phát turn (Block 1 bất biến · Block 2 nén 0-token · Block 3 delta/steer)
    ENG->>SBX: Chạy tool / CLI / ACP / MCP / Python / keeper (env_clear, net OFF, {{secret:REF}})
    SBX-->>ENG: Output <= 8 KiB (tràn đẩy cas://sha) + evidence
    ENG->>DB: Ghi ArtifactVersion, ContextReceipt, Evidence, Outbox intent/receipt
    DB-->>SSE: Phát sự kiện có seq & topic (tự resync khi lagged)
    SSE-->>C: Cập nhật đúng bề mặt liên quan
```

### 5.2. Bảy rào chắn bảo mật bắt buộc

1. **Xác thực `CUSTOS_IPC_TOKEN` per-profile (`T1.5`):** `custosd` tự sinh và lưu token riêng theo profile (`0600` / Keychain), đồng bộ cơ chế đọc tại `custosd`, `apps/desktop/native/src/lib.rs` và `sdk/client-rust/src/local_api/transport.rs`. Mọi kết nối HTTP/TCP/MCP/stdio thiếu token hợp lệ (so sánh constant-time) đều bị từ chối `401 Unauthorized` — **xóa bỏ hoàn toàn mặc định `CallerScope::Owner` trên loopback không token**. Tách `POST /v1/hooks/permission` khỏi nhóm route chấp nhận khóa gateway `sk-custos-`.
2. **Chuẩn hóa `MethodSpec` và phạm vi Mobile (`G01`, `T1.5`):** Sửa phân loại `v1.workspace.git.account` và `v1.terminal.write` thành **`Mutation`**. Thu hẹp `MOBILE_ALLOWED_NAMESPACE_PREFIXES` (`rpc_classification.rs`) để thiết bị Mobile mặc định không thể tự gọi `v1.github.prs.create`, `v1.authority.grants.*`, `v1.hooks.permission.resolve`, `git.push/discard/commit`, `activate_defaults`, hay `quant.kill_switch` khi thiếu grant/permit. Mở kênh đọc SSE `/api/events/global` có lọc phạm vi cho paired Mobile trên LAN.
3. **Một `HostSandboxSpec` duy nhất cho cả 5 launcher tiến trình (`T1.2`, `T1.3`, `T0.8`):**
   - Hợp nhất `developer.rs` (bash), `harnesses/adapter.rs` (CLI/ACP harness), `mcp/adapters/client/transports.rs` (MCP stdio), `notebook/driver.rs` (Python kernel), và `custos_worker_mod/keeper.rs` (worker recipe) đi qua **một builder `HostSandboxSpec`**.
   - Cưỡng chế `env_clear()` + allowlist tối thiểu (`HOME`, `TMPDIR`, `LANG`, `LC_ALL`, `TERM`, `PATH` sạch), `process_group(0)` + `kill_on_drop(true)`, `allow_network: false` mặc định, và truyền đủ `default_developer_denied_read_paths()` (cả đường dẫn gốc lẫn `fs::canonicalize()` cho `~/.custos`, `oos_vault/`, `~/Documents`, browser profiles) vào cả `developer_bash` lẫn `cli_harness` (macOS Seatbelt `sandbox-exec`, Linux `bwrap --ro-bind` + `--tmpfs`).
   - `keeper.rs`: gỡ `sh`, `bash`, `/usr/bin/env` khỏi allowlist mặc định, chặn symlink trong `verify_frozen_digests` bằng `symlink_metadata`, ghi `endpoint.json` với mode `0600` và so sánh token constant-time.
4. **Chống leo thang qua dangling symlink (`T1.4`):** `path_policy` dùng `fs::symlink_metadata` + `fs::read_link` cho `write_file`, `edit_file`, `patch_preview` để mọi symlink (kể cả trỏ tới đích chưa tồn tại) hướng vào `.git/hooks/`, `.git/config`, `.vscode/`, `.custos/`, `oos_vault/`, `.env*` đều bắt buộc `RiskLevel::High` Permit.
5. **Chống SSRF, DNS Rebinding & Prompt Injection web (`T1.6`):** Dùng `net_guard::resolve_and_vet_host`, ghim trực tiếp IP đã duyệt vào `reqwest::Client::builder().resolve(...)`, tắt redirect (`Policy::none()`), và bọc toàn bộ dữ liệu ngoài bằng `fence_untrusted_web_content` (`TaintLevel::Untrusted`).
6. **Bơm khóa mù tầng L7 (`CredentialInjectingToolProxy`) & 3-Gate `SecretGate` (`T1.5`):** Tiến trình agent không bao giờ nhận API key/secret thô; chỉ cầm tham chiếu `{{secret:REF}}` được `CredentialInjectingToolProxy` bơm ở tầng L7 khi gọi tới đúng domain đã ghim trong allowlist. Quét `SecretGate` thống nhất tại cả 3 cửa: **LLM egress**, **HTTP/MCP tool egress**, và **Git Ship / Continuity export** (`AllowlistWithPermit` bắt buộc kiểm `permit_id` còn hiệu lực trong SQLite).
7. **Kiểm chứng hình thức `AgentBlueprint` cắt Lethal Trifecta (`T4.4`):** Mọi Bot, Pack, Automation và Runbook Preset đều đi qua bước `AgentBlueprint::plan_diff` → `apply`. Nếu cấu hình bật đồng thời cả 3 chân *(đọc dữ liệu riêng/nhạy cảm + tiêu thụ nguồn không tin cậy + quyền gửi ra ngoài)* mà không bị chặn bởi `Outbox + Human Permit`, Kernel bác bỏ ngay từ bước lập kế hoạch.

---

## 6. Một `UnifiedTurnEngine`, Pipeline KV-Cache 3 Khối, Hub Giao Thức và Phổ Compute Toàn Diện

### 6.1. Một `UnifiedTurnEngine` và khóa cứng KV-Cache Prefix (`T1.7–T1.9`)

- **Hợp nhất vòng lặp:** Xóa đăng ký harness giả `"governed-agent-runtime"` tại `coordinators.rs`, gộp `GovernedAgentRuntime` và `TaskRuntime::execute_model_turn` thành **1 `UnifiedTurnEngine`** duy nhất trong `platform/engine/src/execution/`.
- **Điều hướng tức thì & Checkpoint trần vòng lặp:** Dùng chung 1 `SteerMailbox` theo run cho cả Cloud API, Local LLM và CLI/ACP harness. Khi chạm `MAX_TOOL_ROUNDS` mà còn tool call chờ, giữ nguyên tool call trong `checkpoint_messages`, chuyển sang trạng thái tạm dừng `round_limit_reached` (cấm đánh dấu `Completed` giả) và cho phép resume sạch.
- **Đổi model an toàn ở ranh giới turn:** `RouterModelProvider` bảo toàn `CanonicalTurnEnvelope` (`Text | Image | ToolUse | ToolResult`) và tách riêng `OpaqueProviderSidecar` (chữ ký thinking/reasoning chỉ phát lại cho đúng họ model sinh ra nó, tự động bỏ sidecar khi người dùng chuyển sang hãng khác hoặc model local ở ranh giới turn không còn tool call treo).
- **Streaming Healer & Định tuyến riêng tư:** `HealingModelProviderDecorator` giữ holdback 24 byte và luôn xả phần văn bản đứng trước thẻ `<tool_call` / `<function=` trước khi xóa buffer; nối `FallbackRouter` + `PrivacyRouter` (`PrivacyTier::LocalOnly` cấm tuyệt đối fallback lên đám mây); đọc `context_window` thật từ catalog model.
- **Pipeline Context 3 khối tối đa hóa KV-Cache:**
  - **Block 1 (Bất biến từng byte qua mọi lượt):** `System Policy Pin` + Core Memory ghim + danh sách `<= 12` tool của miền đang mở theo thứ tự cố định.
  - **Block 2 (Nén cơ học 0 token LLM):** `ContextCompiler` + `EpochCheckpointCompactor` (`sticky_drop_index`, đẩy output lớn `> 8 KiB` ra `cas://{sha}`) + `SecretRedactor` chuẩn `SecretGate`; sửa dứt điểm lỗi lệch 4x giữa token budget và `max_history_chars`.
  - **Block 3 (Đuôi động lượt cuối):** `RepoMap`, `Steering` từ `SteerMailbox`, và `ContextDelta` (`Untrusted`).
  - **Biên nhận ngữ cảnh (`ContextReceipt` & `ContextDelta`):** Cả nhánh `model` lẫn `native` (kể cả khi `cmd.prompt.is_some()`) đều xuất `ContextReceipt` có kiểu rõ ràng (nguồn thực tế, phần bị cắt/lọc, `redaction_digest` thật, giới hạn quan sát của CLI ngoài và `ContextDelta` so với lượt trước).

### 6.2. Unified Protocol Hub (`Local API · ACP · MCP · Roaming/A2A`) (`T1.10–T1.14`)

Thay vì dựng nhiều máy chủ rời rạc, `custosd` vận hành **một Protocol Hub thống nhất** phục vụ cả bề mặt người dùng lẫn hệ sinh thái agent:

1. **Local IPC/HTTP + Real SSE Gateway (`/v1/*`):** Phục vụ Desktop/CLI/Mobile và phát stream SSE tăng dần thật (`Chunk`, `Thinking`, `ToolCall`, multimodal, `system`/`instructions`) với kiểm ngân sách trước khi mở stream và ghi usage receipt khi đóng.
2. **Hỗ trợ hạng nhất `ACP Client` (`WarmAcpPool`) & 5 Harness chủ lực:** Dừng chạy đua hàng chục parser CLI mỏng; đầu tư sâu cho **5 Harness hạng nhất** (`UnifiedTurnEngine`, chuẩn mở **`ACP`** qua `WarmAcpPool`/`StreamProtocol::AcpJsonRpc`, **`Claude Code`**, **`Codex`**, **`OpenCode`**) và gom phần còn lại vào **`PTY Best-Effort`** gắn nhãn minh bạch.
3. **`Custos Harness Bus` (MCP Server nội bộ — 7 Primitive dưới trần `<= 12` tool mặc định):** Cấp siêu năng lực của Custos cho mọi harness kết nối vào:
   - *(1)* `cas_slice_read(hash, offset, lines)` & `cas_grep(hash, pattern)` — đọc đúng lát dữ liệu lớn mà không làm tràn cửa sổ ngữ cảnh.
   - *(2)* `custos_list_failed_attempts(scope_id)` (`<= 400` token) — bộ nhớ âm ngăn agent mới đi lại vào nhánh vừa thất bại.
   - *(3)* `blackboard_read/write(key, urr)` + `conv_recall` cách ly theo `scope_id`.
   - *(4)* `custos_blame_resolve(file, line)` + `v1.scout.plan` thật (`<= 600` token RepoMap/Study map, thay hẳn stub `v1.workspaces.list`).
   - *(5)* `system_decide` mặc định gọi họ model độc lập (`ReviewerLineage::is_diverse`) để chấm chéo.
   - *(6)* `ask_human`, `request_permit`, `checkpoint_rewind`.
   - *(7)* `skill_read`, `skills_list`, `mcp_search_tools` (nạp tool mở rộng theo nhu cầu) kèm chuẩn hóa giao diện MCP Apps qua `UiSurfaceEnvelope` -> `McpAppSandboxFrame` cô lập CSP.
   - *Layer-2 Optional Connectors* (`http_fetch`/`web_extract`, `WebSearchPort` BYOK/SearXNG, `search_hybrid` lọc `study_id`, `dataset_query_slice`, `browser_*`) chỉ phát sinh tool schema khi được `AgentBlueprint` bật.
4. **Peer Roaming (`ConnectionCard` / `iroh`) & Ủy quyền `A2A`:** Kết nối ngang hàng có xác minh vân tay khóa công khai giữa các thiết bị tin cậy và gọi agent từ xa theo chuẩn A2A dưới vùng tin cậy Zone 2 (`Untrusted`, bắt buộc qua cổng policy & ngân sách của Kernel).

### 6.3. Phổ Compute Liên Tục: Cloud API ↔ Local Apple Silicon / GPU ↔ Remote Compute & Training/RFT

Custos điều phối thống nhất cả **suy luận (Inference)** lẫn **thực nghiệm tính toán / huấn luyện tinh chỉnh (Compute & RFT)** mà không trói người dùng vào một hạ tầng:

| Tầng Compute | Thành phần trong Custos | Năng lực kỹ thuật cốt lõi |
|---|---|---|
| **1. Cloud Frontier APIs** | `RouterModelProvider`, `FallbackRouter`, BYOK Keychain | Gọi trực tiếp từ máy người dùng (0 proxy trung gian của Custos), theo dõi quota đa tài khoản, huy hiệu minh bạch `External API`. |
| **2. Local AI trên Laptop / Máy trạm & LAN Enclave** | `LlamaCppBackend`, `OffloadPlacementPlanner`, `safemlx` (Apple Silicon), LAN `PAIR` | **Tối ưu phần cứng thực thụ:** `OffloadPlacementPlanner` ước lượng KV-cache căn chỉnh 256-cell cho cả **Standard GQA**, **Sliding-Window (SWA)** và **DeepSeek MLA**, tự sinh cờ `-ot` đẩy các tensor FFN/MoE nặng sang RAM hệ thống để **giữ trọn KV-cache trên VRAM GPU**, kết hợp thu hồi slot `LRU` khi thiếu bộ nhớ. Mọi dữ liệu `PrivacyTier::LocalOnly` chỉ chạy tại tầng này (huy hiệu `Fully Local` / `LAN Enclave`). |
| **3. Remote Experiment & Training / RFT Plane** | `ExecutionTargetPort`: `LocalProcessComputeDriver`, `ColabRelay`, `KaggleRelay`, `SshGpuFleetAdapter`, `UnslothExecutionDriver` | Gửi bài chạy thực nghiệm hoặc job fine-tuning/LoRA/DPO lên GPU từ xa theo gói công thức tái lập (`EnvReceipt`, khóa SSH ID chống injection, tripwire giám sát treo/lệch loss, thu thập metric về `wb_research.sqlite`). |
| **4. Curation Dữ Liệu SFT / Race-DPO Có Sự Đồng Ý** | `v1.datasets.curate_from_runs` + `corpus_evaluator_registry` | Tuyệt đối không tự thu thập lịch sử chat ngầm. Chỉ trích xuất cặp thắng/thua từ các lượt đua `T4` hoặc run đã qua kiểm định khi có **consent tường minh của người dùng**, khóa digest bản ghi, xác minh revision của evaluator/grader trong `corpus_evaluator_registry` và cấm tuyệt đối dữ liệu từ `oos_vault/`. |

---

## 7. Động Cơ Song Song Kinh Tế Học (`Measured OI`), Ba Tín Hiệu Điều Phối và Watchdog Chủ Động

- **Nguyên tắc Kinh tế học đo lường (`F11` / `G12`):** `ParetoSelector` tối ưu hàm hữu dụng $U = w_q Q - w_c C - w_t T$ và `OptimizationEvaluator` luôn so sánh mọi topology phức tạp với **1 Pinned Baseline đơn lẻ** trên Tổng Chi Phí Kinh Tế Thực (gồm cả token API, chi phí chạy lại khi lỗi và thời gian con người phải vào sửa/duyệt; yêu cầu cỡ mẫu tối thiểu, biên chất lượng và biên tiết kiệm chi phí rõ ràng trước khi thăng hạng cấu hình mới).
- **Mở khóa đa harness thật (`T1.15`):** Gỡ toàn bộ 12 điểm ép cứng `.with_preferred_mode("model")` trong các module điều phối để một kế hoạch DAG hoặc một cuộc đua `T4` có thể phối hợp song song `Claude Code` + `Codex` + `UnifiedTurnEngine` (Cloud hoặc Local MLX/Llama), kế thừa đúng `parent_effort` và `PrivacyTier`.
- **Bộ lập kế hoạch 3 tín hiệu (`T1.16`):**
  1. *Write-set rời nhau (`WriteSetConflictChecker` disjoint)* → thực thi song song theo đợt trên `GraphRuntime` (`JoinSet` có `CancellationToken`).
  2. *Write-set chồng lấn + độ bất định cao (`S1Judge < 0.70`)* → mở `T4_CandidateRace` trên các **CoW Git worktrees** cô lập (chia sẻ `linked_caches` chỉ đọc, cấp dải cổng riêng `CUSTOS_PORT_BASE = 10000 + slot * 100`, giữ `task_id` thật, tự rollback lease khi lỗi, kiểm `permitted_prefix` và ghép thử trong candidate cách ly trước khi chạm nhánh đích). Ngay khi nhánh đầu tiên vượt qua **`CompletionGate` + Clean-Tree Oracle + cross-model reviewer**, hệ thống **Early Pruning (`SIGKILL` process group)** các nhánh chậm hơn để tiết kiệm chi phí.
  3. *Write-set chồng lấn + bài toán tất định* → chạy tuần tự `T2_Pipeline`.
- **Kỷ luật làn phần cứng (`LanePolicy`):** Cloud API cho phép `4–8` làn song song; máy 1 GPU / Apple Silicon cục bộ khóa `1` làn suy luận/tính toán nặng + dành riêng **`1 Interactive Lane`** ưu tiên để thao tác chat và điều khiển của người dùng luôn phản hồi tức thì.
- **Watchdog chủ động (`SupervisionCoordinator`, `T1.17`):** Khi phát hiện vòng lặp vô ích (`RepeatedToolRule`, `RepeatedErrorRule`, `NoActivityRule`, `PossibleLoopRule`) hoặc chạm trần ngân sách USD, watchdog chủ động bắn `CancellationToken` để tạm dừng run, kết tinh `ContinuationPacket`, và đẩy đúng **1 mục `NeedsYou`** kèm bằng chứng để con người quyết định.

---

<a id="workbenches"></a>

# PHẦN IV — THIẾT KẾ CỐT LÕI CỦA BỐN WORKBENCH CHUYÊN SÂU

Cả bốn workbench vận hành trên cùng vòng lặp hạt nhân `Mục tiêu → Scope → Context & Quyền → Thực thi cách ly → ArtifactVersion & Bằng chứng → Review/Compare → Approve/Ship/Dispatch → Receipt & Provenance`, nhưng mỗi workbench sở hữu một **trọng tài vật lý chuyên ngành** giải quyết đúng nỗi đau hàng ngày của nghề đó:

## 8. Bốn trọng tài chuyên ngành và chuỗi nhân quả xuyên miền

### 8.1. Copilot (`assistant` — Sảnh điều phối cá nhân & Bàn giấy chủ quyền)
- **Công việc hàng ngày:** Hỏi đáp nhanh, tổng hợp ghi chú, tóm tắt tài liệu cục bộ, lên kế hoạch ngày, soạn thảo thư/tin nhắn/tài liệu hành động, chạy các quy trình định kỳ và duyệt kết quả bàn giao từ các Studio hoặc Bot khác mà không buộc người dùng phải hiểu Git hay mở repository code.
- **Thiết kế lõi & bất biến:**
  - **Không gian sạch nhẹ:** Khởi động mặc định chỉ mở `assistant` (Zero-Footprint), gom công việc về 3 hàng đợi rõ ràng (`Needs You · Running · Verified`), `Notes`, `Drafts`, `Outbox`, và **Runbook Presets** 1 chạm.
  - **Chuỗi `Drafts (v1 ↔ v2) → Outbox → Permit`:** `AssistantDraft` lưu `parent_draft_id` để hiển thị rõ từng chữ agent vừa sửa (`DraftBlueprintDeltaLens`) trước khi đẩy sang `Outbox`; bất kỳ chỉnh sửa nào sau khi duyệt đều tự động hủy hiệu lực phê duyệt cũ.
  - **Đối soát hiệu ứng ngoài (`Outbox Reconciliation`):** Mọi hành động gửi ra thế giới thực (email, webhook, thông báo, cập nhật hệ thống ngoài) nếu rớt mạng sau khi phát lệnh sẽ chuyển sang `uncertain` kèm chứng cứ lỗi trong CAS; giao diện và API `v1.assistant.outbox.reconcile` buộc người dùng/adapter phân định rõ `Delivered` / `Not Delivered` / `Keep Unresolved` kèm bằng chứng, tuyệt đối không gửi lặp mù quáng.
  - **Personal Brokers tách tiến trình (Opt-in):** Kết nối Lịch, Thư nháp, Thư mục cá nhân có chọn lọc và Trình duyệt cô lập chạy ở tiến trình riêng trong `platform/integrations` (tắt = 0 tiến trình, 0 hộp thoại TCC); toàn bộ dữ liệu đọc vào tự động mang `PrivacyTier::LocalOnly` + `AgentBlueprint` khóa cứng chống rò rỉ.

### 8.2. Coding (`coding` — Trọng tài mã nguồn trước Git & GitHub)
- **Công việc hàng ngày:** Mở repo hoặc monorepo, giao nhiệm vụ cho một hay nhiều coding agent (Native, ACP, Claude Code, Codex), xem thay đổi theo mức độ rủi ro thay vì đọc hàng nghìn dòng diff theo thứ tự bảng chữ cái, chất vấn trực tiếp trên một đoạn code, chọn đúng các hunk tốt để đóng thành commit sạch và mở PR có hồ sơ kiểm chứng thật.
- **Thiết kế lõi & bất biến:**
  - **Đồ thị ký hiệu `CSI1` & 4 ống kính `TurnReviewLensBar`:** Duyệt tức thì từ CAS theo 4 góc nhìn (`working_tree`, `since_last_review`, `turn`, `candidate A ↔ B`) với mốc lưu bền theo ID/revision trên daemon; tua ngược `rewind` giữ khóa `WorkspaceWriteCoordinator` và bảo vệ mọi dòng `HumanEdit` người dùng tự gõ.
  - **Đơn vị duyệt xếp theo rủi ro (`SemanticReviewUnit`):** `v1.review.units.list` phân tích toàn bộ diff workspace và luôn đẩy các thay đổi nhạy cảm lên đầu theo thứ tự **`TrustAndAuthority` > `TestIntegrity` > `BehaviorChange` > `RefactorAndFormatting`**, tự gắn cờ `tampering_flags` nếu agent chạm vào migration, cấu hình quyền, xóa assert hay thêm `#[ignore]`; trạng thái `reviewed` gắn chặt với `tree_oid`.
  - **Chất vấn và sửa tại chỗ (`SubthreadHostContext`):** Bôi chọn một khối diff mở nhánh trao đổi riêng, áp bản vá 3 chiều có kiểm khớp `parent_root`/`subthread_path` trong DB và giữ nguyên dấu vết `CausalBlameHunk` của subagent.
  - **Cổng vật lý trước khi Ship (`ShadowGitPort` + `Clean-Tree Oracle`):** Hỗ trợ đầy đủ cả linked worktree (`.git` dạng file), dựng cây commit chọn lọc từng hunk qua `GIT_INDEX_FILE` tạm (không làm bẩn `.git/index` đang làm việc), chặn `frozen_control_globs` + `SecretGate` + review unit chưa duyệt, chạy **Clean-Tree Polyglot Oracle** trên checkout tách biệt của đúng `<reviewed_tree_oid>`, rồi mới xuất **`build_pr_dossier`** xác định 100% từ bằng chứng chạy thật.

### 8.3. Research (`research` — Phòng thí nghiệm khoa học có nguồn gốc, kiểm định số liệu & Reactive DAG)
- **Công việc hàng ngày:** Quản lý từng công trình nghiên cứu (`Study`) độc lập với Git, đọc hàng chục bài báo PDF, ghim đoạn trích và hình vẽ, xây dựng lập luận (`Claims`) có kiểm chứng phản biện, chạy thực nghiệm Python/GPU trên máy hoặc Colab/Kaggle/SSH, đối chiếu các lần chạy và tổng hợp báo cáo không có một con số hay trích dẫn bịa đặt nào.
- **Thiết kế lõi & bất biến:**
  - **Thực thể `Study` hạng nhất trong `wb_research.sqlite`:** Bảng `research_studies` và khóa `study_id` cô lập hoàn toàn nguồn tài liệu, đoạn trích, claim, thực nghiệm, notebook, artifact và tìm kiếm hybrid `RVI2` (FTS5 + dense vector) giữa các đề tài; nâng cấp DB cũ luôn bảo đảm `ensure_column` trước khi tạo index.
  - **Đọc PDF tọa độ thật thuần Rust (`flate2`) & Khóa chặt `(artifact_id, version, digest)`:** Giải nén luồng `/FlateDecode` trực tiếp trong `pdf_extract.rs` để trích văn bản `BT..ET` cùng tọa độ hộp `Td`/`Tm` cho passage anchor (phân biệt trung thực tài liệu scan `needs_ocr`). Mọi thao tác mở, chú thích và so sánh Artifact từ Library, Inspector, Chat hay Stage đều khóa theo bộ ba `(artifact_id, version, digest)` bất biến.
  - **Thang kiểm định bằng chứng `L0..L3` & Tự sửa số liệu Half-ULP:** Tín hiệu từ vựng (`alce_lexical_signal_v1`) bị chặn trần tối đa ở **`L1Cited`** (muốn lên `L2Supported` / `L3Verified` bắt buộc qua verifier ngữ nghĩa/thực nghiệm và ghi vết kiểm toán vào `claim_level_transitions`). Báo cáo tổng hợp đi qua `KernelGroundingChecker` và `GroundedReportUpdater` (Half-ULP 1 lượt), hiển thị trực diện từng con số lệch (`claimed` vs `verified`) ngay trên `SynthesisAuditBar`.
  - **Chuẩn thực nghiệm Reactive Pure-Python DAG (`.py`) + Tương thích `.ipynb`:** Ưu tiên lưu và chạy thực nghiệm của agent dưới dạng đồ thị `.py` phản ứng tất định qua `NotebookDriverPort` (không còn lỗi trạng thái ẩn do chạy ô nhảy cóc, diff sạch và kiểm chứng được bởi Clean-Tree Oracle), đồng thời giữ khả năng nhập/xuất `.ipynb` có lọc sạch secret/đường dẫn máy; kết nối trực tiếp với `ExecutionTargetPort` (Local/Colab/Kaggle/SSH/Unsloth) và bảng đối chiếu định lượng `CompareToParentChart`.

### 8.4. Quant (`quant` — Trọng tài nghiên cứu định lượng, Chống rò OOS & Paper OMS chuẩn tổ chức)
- **Công việc hàng ngày của một Quant & Quant Agent trong Custos:**
  1. *Buổi sáng / Kiểm toán dữ liệu:* Nạp và đối soát chuỗi giá/cổ tức/chia tách, kiểm tra rổ cổ phiếu Point-in-Time (bao gồm cả mã đã hủy niêm yết) và kiểm tra hạn mức rủi ro / trạng thái Paper book.
  2. *Trong ngày / Khám phá & Phản biện Alpha:* Agent đề xuất biểu thức nhân tố trên `FactorAst` hoặc kịch bản thực nghiệm `.py` DAG, chạy backtest/sweep với mô hình chi phí tác động bậc hai sát thực tế, tự động bị trọng tài khấu trừ mọi lần thử vào sổ cái `quant_trial_ledger` để tính **Deflated Sharpe Ratio (DSR)** và **Purged/Embargoed CSCV PBO** (ngăn agent thử 500 biến thể rồi khoe 1 đường cong đẹp do ăn may).
  3. *Cổng thăng hạng Walk-Forward:* Chỉ khi ứng viên vượt ngưỡng DSR/PBO và chi phí thanh khoản, Quant mới chủ động ký đốt **1 lượt hạn mức duy nhất** trên kho vật lý `<profile>/oos_vault/` để xem Tearsheet kiểm định ngoài mẫu và so sánh `vA ↔ vB`.
  4. *Mô phỏng vận hành lệnh (Paper OMS):* Đẩy tín hiệu đã duyệt sang bàn lệnh mô phỏng đi qua tường lửa 2 đầu `PreTradeFirewall` và khớp lệnh nguyên tử 1 transaction với một nút `Kill-Switch` toàn cục duy nhất.
- **Thiết kế lõi & bất biến toán học/tài chính:**
  - **Số học chính xác & Dữ liệu Bi-Temporal không thiên lệch:** Dùng `FixedDecimal` (`i128 × 10^{-12}` — không sai số dấu phẩy động cho giá/vị thế/NAV), `BiTemporalWindow` (`available_at >= valid_at` chặn lookahead báo cáo tài chính) và kho cột nhị phân `QTS2`. `ohlcv_feed.rs` áp `adj_factor = adj_close / close` đồng nhất trên OHLC khi tính tín hiệu nhưng giữ giá `close` thô cho quy mô lệnh/bước giá; lọc thành phần rổ PIT tại từng `bar_ts` kèm `delisting_return` ở thanh cuối của mã hủy niêm yết; `FactorAst` thuần từ chối thẳng công thức lỗi (0 substring fallback).
  - **Chi phí thực thi & Thống kê chống Overfitting:** Nối `ExecutionCostModel` (flat bps hoặc tác động căn bậc hai `k * sigma * sqrt(qty / adv)` + cảnh báo trần `%` thanh khoản) vào toàn bộ `engine.rs`, `backtest.rs`, `sweep.rs`. Nối `calculate_pbo_cscv_purged` (`purge_bars` + `embargo_bars = ceil(0.01 * T)`) và tính DSR bằng độ lệch thực nghiệm, **Pearson kurtosis** (`m4/m2^2`, chuẩn Gauss `= 3.0`), `periods_per_year` và tổng số phép thử `N_trials` từ `quant_trial_ledger`.
  - **Kho vật lý `<profile>/oos_vault/` đốt 1 lần:** Tách hẳn tập dữ liệu holdout ra ngoài `quant_bars_read` và chặn đọc ở tầng OS sandbox; chỉ RPC `v1.quant.holdout.burn` mới được trừ hạn mức nguyên tử trong SQLite trước khi mở đọc byte để sinh Tearsheet OOS.
  - **Tường lửa lệnh Zero-TOCTOU (`PreTradeFirewall`) & Paper Fill nguyên tử:** Một hàm `PreTradeFirewall::evaluate()` duy nhất chạy đồng bộ ở **cả hai thời điểm tạo nháp (`create_orders`) lẫn phê duyệt/đóng vị thế (`approve_order`/`close_position`)** theo đúng thứ tự: `Kill-Switch bền một chiều → strict is_reducing (chặn lệnh quá cỡ lật chiều vị thế) → symbol allowlist → FatFingerPriceCollar → order rate-limit → RiskPermitConfig`. Toàn bộ tham số kinh tế được băm vào `argument_digest` và đóng băng sau khi tạo nháp; kích hoạt Kill-Switch gọi ngay `OutboxPort::cancel_pending` (agent chỉ có quyền bật Kill-Switch, mở khóa lại bắt buộc Owner Permit). Khớp lệnh Paper gộp `save_fill` + cập nhật vị thế + `update_order_ticket(Filled)` + snapshot `Δ position / Δ NAV` vào **1 SQLite transaction** (`settle_paper_fill_atomic`). Không nhồi Live OMS tiền thật vào nhân daemon v1.

### 8.5. Chuỗi nhân quả xuyên 4 Workbench qua `URR` & `HandoffCapsule`
Một luồng công việc thực tế có thể đi xuyên cả 4 miền mà vẫn giữ trọn phả hệ: **Research** trích xuất quy định phí sàn mới từ PDF (`urr://research/claim/c1@v1`) → **Quant** kiểm định tác động lên chiến lược (`urr://quant/tearsheet/t4@v1`) → **Coding** cập nhật module tính phí và vượt Clean-Tree Oracle (`urr://coding/commit/9a1f@v1`) → **Copilot** nhận `HandoffCapsule` tự chứa để soạn thông báo vận hành qua `Outbox` (`urr://assistant/draft/d2@v1`). Khi tài liệu gốc ở Research cập nhật lên `@v2`, đồ thị `artifact_lineage_edges` tự động báo `stale` đúng các nút phụ thuộc ở Quant, Coding và Copilot.

---

<a id="sync"></a>

# PHẦN V — LỊCH SỬ THAO TÁC (DELTADB), GIT ĐA NHÀ CUNG CẤP VÀ CHỦ QUYỀN HẠ TẦNG

## 9. Kiến trúc lịch sử thao tác nhân quả, đồng bộ và chia sẻ chọn lọc

### 9.1. Mô hình thẩm quyền, ngoại tuyến và mở rộng có điều kiện

Mỗi workspace tại một thời điểm có **một host chịu trách nhiệm về quyền và hiệu ứng bên ngoài**. Thiết bị khách giữ bản dữ liệu được cấp phép để đọc, soạn và góp ý khi offline. Git, SQLite và turn checkpoint đủ để phục hồi tại mốc; đồ thị lịch sử thao tác (kiểu DeltaDB) bổ sung định danh thao tác ổn định, quan hệ cha–con và đồng bộ phần thiếu. Với công cụ ngoài chỉ quan sát được lần lưu file, giới hạn độ chi tiết hiển thị trung thực trong lịch sử.

| Trách nhiệm | Thiết kế chuẩn cho cá nhân & nhóm nhỏ | Mở rộng có điều kiện khi có số đo |
|---|---|---|
| Điều phối thread | Daemon Rust lập hàng đợi hữu hạn cho thread đang mở, lưu bền rồi báo nhận, dỡ RAM khi rảnh. Một writer theo file DB. | Phân vùng theo workspace trên nhiều host khi tranh chấp vượt ngân sách. |
| Lưu byte lớn | CAS local theo miền tin cậy, payload bất biến, đồng bộ theo nhu cầu, kiểm digest và quota. | Object storage do khách hàng tự vận hành. |
| Metadata, quyền & tìm kiếm | SQLite WAL local, chỉ mục tái dựng được, lọc quyền trước truy vấn và trước trả kết quả. | Đánh giá PostgreSQL nếu thực sự cần nhiều writer (không chia sẻ file SQLite WAL qua ổ mạng). |
| Kết nối | IPC cùng máy; từ xa qua LAN/VPN riêng xác thực từng thiết bị (`ConnectionCard` / `iroh`); ghép nhiều đăng ký trên 1 kênh. | Direct peer ưu tiên, relay bản mã tùy chọn (`wss://` E2E) do chủ host chọn. |
| Thực thi | Native sandbox hoặc runner riêng trên máy tin cậy có giới hạn tài nguyên. | Docker Compose (máy đơn) hoặc Kubernetes Job (nhiều máy, vẫn bắt buộc đối soát idempotency). |
| Danh tính & thông báo | Profile OS, ghép thiết bị, inbox local, push mặc định không mang nội dung. | IAM tổ chức và audit theo tenant; không bắt đăng nhập cloud để phục hồi offline. |

```mermaid
flowchart TD
    Device["Desktop, CLI, Web hoặc Mobile"] -->|IPC hoặc kết nối ngang hàng đã xác thực| Host["Daemon của chủ workspace"]
    Device -.->|Chuyển tiếp bản mã E2E khi cần| Relay["Blind Relay tùy chọn (wss://)"]
    Relay -.-> Host
    Host --> Policy["Kiểm người, thiết bị, quyền và revision"]
    Policy --> Sync["Đồng bộ tài liệu theo phạm vi"]
    Policy --> Kernel["TrustedKernel quyết định thực thi"]
    Sync --> DB["SQLite và CAS riêng"]
    Kernel --> DB
    Kernel -->|Đầu vào đã duyệt| Runner["Runner đã chọn"]
    Runner -->|Kết quả và bằng chứng| Kernel
    Kernel -->|Chỉ khi chính sách cho phép| Provider["Provider ngoài"]
    Kernel -->|Chỉ tree đã duyệt| Git["Git local rồi remote nếu được phép"]
```

**Ba mức hoạt động khi mất kết nối:** *(1) Máy cá nhân* chạy đầy đủ 100% khả năng local khi ngắt mọi dịch vụ ngoài; *(2) Máy cộng tác offline* đọc bản đã cấp, viết nháp/comment/fork cục bộ, khi nối lại kiểm quyền mới trước khi nhập (bị thu hồi quyền thì giữ trong nháp riêng); *(3) Host tắt/mất mạng* không tự bầu host khác để Ship/gửi thư/đặt lệnh, kết quả chưa rõ bắt buộc đối soát trước khi retry.

### 9.2. Hai kiểu nhất quán (`Yrs/Yjs` CRDT + Kernel Journal) và chống rò chia sẻ chọn lọc

- **Hai kiểu nhất quán tách bạch:** Tài liệu văn bản đồng chỉnh sửa dùng **`Yrs / Yjs` CRDT** chuẩn mở ở phạm vi tài liệu (so với Automerge nếu cần fork cấu trúc; kiểm round-trip Unicode, bộ gõ IME tiếng Việt, undo theo tác nhân, relative positions; tuyệt đối không tự viết CRDT). Journal nghiệp vụ lưu mốc liên kết, quyết định, checkpoint và receipt. Quyền, ngân sách, Git ref và hiệu ứng ngoài luôn đi qua `TrustedKernel` trên host có thẩm quyền.
- **Chu trình đồng bộ 7 bước:** *(1)* Ghi thao tác cục bộ với ID ổn định, phân biệt rõ `nháp / đã lưu máy / host đã nhận / đã kiểm chứng`; *(2)* Ghép nối xác minh thiết bị, lọc quyền cả ở metadata, tên file, kết quả tìm kiếm và backlink; *(3)* Journal dùng cursor tăng đơn điệu theo luồng được phép, CRDT dùng state vector theo tài liệu (không dùng cursor thay vector); *(4)* Thiếu lịch sử cũ thì nạp snapshot đúng phạm vi kiểm digest rồi áp phần sau; *(5)* Hàng đợi có backpressure, ưu tiên lệnh hủy/quyền/quyết định trước log; *(6)* Ghim bản đã duyệt, nhánh chưa nhập, comment mở và evidence trước khi compact; *(7)* Backup & restore sạch quyền theo Mục 4.4.
- **Chia sẻ chọn lọc không rò lịch sử:** Khi chỉ chia sẻ 3 hunk trong 2 file cho một reviewer, hệ thống xuất gói tối thiểu chỉ chứa đúng nội dung đã duyệt, mốc so sánh, ngữ cảnh đã xem trước và bằng chứng được phép — không đính kèm replica CRDT gốc, lịch sử update cũ, Git pack, log hay CAS locator có thể mở lại phần còn lại.
- **Chuẩn hóa lớp Continuity & Blind Relay:**
  - `capsule_builder.rs`: chốt đúng 1 base `head_oid` và 1 snapshot, chỉ tạo delta trên các đường dẫn thuộc phạm vi (xóa lời gọi `git.diff_head(root)` toàn repo trong vòng lặp làm rò diff ngoài scope như `oos_vault/`), fail-closed khi lỗi đọc/diff và lọc đường dẫn cấm trước khi dựng manifest.
  - `relay_client.rs` & `apps/cloud`: cấm hoàn toàn `ws://` plaintext từ xa và mask WebSocket tĩnh; bắt buộc `wss://` + envelope mã hóa đầu-cuối chuẩn mở (`age` / `XChaCha20-Poly1305` + chữ ký `Ed25519`, dừng mở rộng container tự chế `CSTB`) + CSPRNG mask; thay `RelayVaultStore` (`HashMap` RAM) và `WebhookWakeRouter` (`seen_keys` `HashSet` RAM) bằng kho lưu bền có TTL và trần dung lượng.

---

<a id="git-providers"></a>

## 10. Kiến trúc Git, GitHub và DeltaDB xuyên bốn workbench

**Quyết định thiết kế:** Hỗ trợ độc lập 3 chế độ làm việc: **workspace không có Git repo**, **Git thuần**, và **Git kèm dịch vụ cộng tác**. **GitHub** là adapter đầu tiên; người dùng hoặc tổ chức tự do chọn **GitHub Enterprise Server**, **GitLab**, **Forgejo** hoặc **Git server riêng** theo từng repository khi adapter tương ứng vượt bộ kiểm tương thích **G10**. Lựa chọn Git độc lập hoàn toàn với lựa chọn host, database, runner và model ở Mục 11.

### 10.1. Bốn nguồn thẩm quyền độc lập

| Câu hỏi | Nguồn có thẩm quyền duy nhất | Mốc đối soát bắt buộc |
|---|---|---|
| Ai thay đổi gì và vì sao? | Thread, operation journal, `ArtifactVersion` và `Evidence` trên host | ID thao tác, tác nhân đã xác minh, cha, frontier, turn, attempt, bản nguồn, phạm vi quan sát |
| Đã duyệt chính xác nội dung gì? | Review và `TrustedKernel` | Repo, target ref, base OID, digest lựa chọn, candidate tree OID, policy revision, kết quả Clean-Tree Oracle, người duyệt, thời hạn |
| Đã tạo hoặc đẩy commit nào? | Git object và ref đọc lại trực tiếp từ đúng repo | Thuật toán object, commit OID, parent, tree OID, ref trước/sau, `GitShipIntent` và receipt |
| PR/MR đã merge hay CI đã đạt chưa? | API của đúng instance dịch vụ đã chọn | Định danh instance/repo, số PR/MR, head & base, **đúng SHA được test**, run/attempt, kết luận, thời điểm đọc |

Tách bạch rõ thư mục clone vật lý, `git-common-dir`, linked worktree, tên remote, tài khoản dịch vụ và repo ID từ xa. Không cắt cứng OID 40 ký tự; không lấy email trong Git commit làm bằng chứng người cấp phép; mặc định không chèn prompt, transcript, tên máy, secret, ref nội bộ hay ID riêng vào commit message, Git note hay mô tả PR.

```mermaid
flowchart TD
    Thread["Thread và Artifact revision"] --> Frontier["Mốc thao tác Delta đã chọn"]
    Frontier --> Draft["Bản xuất chỉ gồm nội dung được phép"]
    Draft --> Review["Review theo rủi ro & Kiểm chứng"]
    Review --> Local["Artifact local hoặc gói review tối thiểu"]
    Review --> Tree["Candidate Git tree theo từng repo (GIT_INDEX_FILE riêng)"]
    Tree --> Verify["Clean-Tree Oracle kiểm đúng <reviewed_tree_oid>"]
    Verify --> Ship["Commit local đã duyệt (CAS update-ref + intent ref)"]
    Ship --> Push["Push đúng <approved_oid>:refs/heads/<target_branch>"]
    Push --> Request["Mở PR hoặc MR (fork/upstream & --head tường minh)"]
    Request --> CI["Review & CI checks gắn đúng SHA"]
    CI --> Merge["Merge có điều kiện khóa SHA"]
    CI --> Feedback["Đề xuất sửa gắn revision"]
    Feedback --> Thread
```

### 10.2. Tách lớp Git chung khỏi GitHub, chống rò credential và đa nhà cung cấp

1. **Tách sạch trách nhiệm:** Đưa toàn bộ thao tác Git thuần (`repository`, `switch_branch`, `fetch_remote`, `pull_remote`, `push_remote`, `read/set_git_identity`, `attach_remote_auth`) ra khỏi `github.rs`/`github_hub.rs` và `github_client.ts` về owner workspace Git chung (`v1.workspace.git.*`). Giữ `v1.github.*` chỉ phục vụ nghiệp vụ riêng của GitHub; UI tuyệt đối không gọi `gh` trực tiếp.
2. **Kiểm tra URL hiệu lực theo hướng truyền (`G02`):** Thay lệnh `git remote get-url -- <remote>` (chỉ đọc fetch URL) bằng kiểm tra toàn bộ URL đẩy thực tế gồm **`git remote get-url --push --all`** cùng các quy tắc viết lại (`url.<base>.insteadOf`, `url.<base>.pushInsteadOf`), đối chiếu đủ protocol, host, port, SSH user, namespace và tên repo. Chặn lệnh push đơn lẻ trên remote cấu hình nhiều đích nếu người dùng chưa chọn đích tường minh; giữ `http.followRedirects=false` và cấp credential qua helper giới hạn đúng đích.
3. **Ma trận đa nhà cung cấp và chuyển đổi an toàn:**

| Chế độ / Nhà cung cấp | Khả năng chuẩn | Hành vi khi thiếu dịch vụ hoặc API |
|---|---|---|
| Không repo / Git local | Lịch sử Delta, review, export, commit local | Xuất gói offline đã lọc, không bật cảnh báo lỗi đăng nhập vô nghĩa |
| Git SSH / HTTPS riêng | Clone, fetch, branch, `ff-only` pull, push có permit | Sinh patch hoặc link mẫu, không giả lập trạng thái PR |
| GitHub.com & GHES | Binding theo từng instance, fork/upstream, PR, inline review, checks, Actions, rulesets, merge queue | Không bao giờ gửi nhầm request của Enterprise về `github.com`; tự chuyển sang polling có ETag khi không có webhook |
| GitLab | Project theo subgroup, MR theo project & IID, pipeline gắn head SHA, quyền merge | Hiển thị đúng thuật ngữ MR; không suy diễn pipeline xanh thành đã merge |
| Forgejo | Dò capability thực của từng instance (repo, issue, PR, commit status) | Tự hạ xuống chế độ Git thuần ở các API instance không hỗ trợ |

Khi **chuyển nhà cung cấp Git**: xem trước ánh xạ → dừng intent ghi cũ & đối soát → mở binding mới ở chế độ chỉ đọc → kiểm OID/LFS/submodule → tăng thế hệ binding & xóa hiệu lực cache/token/số PR cũ (rollback cấu hình không tự xóa ref đã đẩy lên remote).

### 10.3. Chu trình 9 bước từ chỉnh sửa cục bộ đến Git Ship & Push

1. **Khám phá repo:** Hỗ trợ thư mục không Git, bare repo, unborn HEAD, detached HEAD, linked worktree (`.git` là file trỏ gitdir, giải quyết bằng `rev-parse --git-path`), submodule và sparse checkout; yêu cầu xác nhận tin cậy với repo lạ trước khi chạy hook/build/setup; không nuốt mã lỗi ở `diff_head`.
2. **Làm việc song song:** Ghim base OID theo từng repo, cấp lease gắn đúng `task_id`/`attempt_id`/generation, khóa theo `git-common-dir` và ref đích khi cập nhật, ghép thử trong candidate cách ly trước khi kiểm chứng tổng.
3. **Chụp mốc trạng thái:** Tách rõ saved, unsaved editor buffer, staged, unstaged, untracked và ignored; nếu file đang mở bị gõ sửa trong lúc xem preview Ship thì đánh dấu bản duyệt cũ `stale` ngay lập tức.
4. **Dựng cây Git chọn lọc theo hunk:** Tạo `GIT_INDEX_FILE` tạm nạp từ base OID (hoặc empty tree), chỉ áp các hunk/file đã duyệt qua `git apply --cached` (xóa bỏ lối `git add -A` trên `.git/index` thật của người dùng); xử lý tường minh binary, rename, symlink, xóa file, cờ executable và gitlink.
5. **Kiểm chứng trên cây sạch:** Materialize đúng `<reviewed_tree_oid>` ra thư mục kiểm chứng cô lập, kiểm `frozen_control_globs`, quét `SecretGate`, xác nhận mọi `SemanticReviewUnit` nhóm bảo mật/test đã được duyệt và chạy Clean-Tree Polyglot Oracle.
6. **Phê duyệt & tạo commit CAS:** Bắt buộc `approval_grant_id` khóa chặt `{actor, workspace, base_oid, target_ref, tree_oid, message, evidence_id, policy_rev, expires_at}`. Tạo commit qua `commit-tree` và cập nhật ref đích kèm `refs/custos/ship-intents/<intent_id>` trong một giao dịch `update-ref --stdin` compare-and-swap (chặn đổi nhánh trỏ cùng OID; giữ nguyên `.git/index` và working tree chưa chọn của người dùng).
7. **Đối soát sau commit:** Nếu mất kết nối trước khi nhận biên nhận, tra lại `ship-intents` ref, parent và tree OID để trả lại đúng commit đã tạo thay vì sinh commit trùng.
8. **Đẩy lên remote (Push):** Yêu cầu permit riêng; đẩy bằng refspec đầy đủ **`<approved_oid>:refs/heads/<target_branch>`** (`set_upstream = false` mặc định, chỉ fast-forward mặc định, tuyệt đối không đẩy `"HEAD"` trần hay đẩy kèm tag ngầm).
9. **Hoàn tác & Đa repo:** Thay đổi chưa công bố hoàn tác bằng thao tác bù cục bộ; commit đã đẩy hoàn tác bằng revert commit qua luồng review chuẩn; hiển thị rõ trạng thái Continue/Abort của merge/rebase/cherry-pick và báo cáo trung thực kết quả từng repo khi thao tác trên monorepo/multi-repo.

### 10.4. Cách cả 4 Workbench khai thác chung nền tảng Git

| Workbench | Mức gắn kết Git & Worktree | Đơn vị Delta & Nội dung xuất ra Git | Phép thử bắt buộc |
|---|---|---|---|
| **Coding** | Gắn trực tiếp repo/monorepo; tạo CoW worktree cho các nhánh ghi song song. | Symbol, hunk, patch, mã nguồn, test, lockfile và cấu hình đã qua `SecretGate`. | 2 agent sửa chung 1 file; Ship đúng 3 hunk trên 2 file giữ nguyên phần còn lại; rebase làm stale bản duyệt cũ. |
| **Research** | Study hoạt động trọn vẹn không cần Git; chỉ xuất ra repo khi công bố bài báo/thực nghiệm. | Claim, passage, `.py` DAG / notebook đã tẩy output nhạy cảm, recipe và manifest nguồn có bản quyền hợp lệ. | Sửa passage gốc làm stale đúng claim phụ thuộc; file thực nghiệm xuất ra sạch token và đường dẫn cá nhân. |
| **Quant** | Version hóa mã chiến lược, `FactorAst`, cấu hình phí/rủi ro, test và manifest dữ liệu chỉ đọc. | Tham số, universe, khung thời gian, chỉ số tổng hợp được phép công bố (**cấm tuyệt đối xuất `oos_vault/`, feed thương mại hạn chế hay ticket lệnh**). | Kiểm PIT, seed, phí tác động và biên holdout; đổi dataset làm stale bằng chứng; merge PR không cấp quyền đặt lệnh. |
| **Assistant** | Không dùng Git mặc định; chỉ liên kết khi người dùng muốn quản lý phiên bản cho sổ tay/runbook/tài liệu nhóm. | Đoạn văn bản, quyết định, biểu mẫu workflow/runbook đã duyệt (loại bỏ hội thoại riêng, danh bạ, memory cá nhân, inbox). | Sửa nháp sau duyệt hủy quyết định cũ; commit file workflow không tự gửi email hay chạy hiệu ứng ngoài. |

### 10.5. Chu trình GitHub từ Issue đến Merge & 12 tiêu chí triển khai (`G01–G12`)

- **Chu trình GitHub an toàn:** Cá nhân dùng `gh`, tổ chức ưu tiên GitHub App installation token quyền tối thiểu và luôn hiển thị rõ danh tính tài khoản trước lần ghi đầu. Comment trên Issue/PR từ người ngoài luôn mang `TaintLevel::Untrusted`. Khi mở PR trên mô hình fork, tách bạch remote push (`origin`) với repo đích (`upstream`), truyền tường minh `--head <owner>:<branch>` và `--base`, dùng hồ sơ xác định `build_pr_dossier` có xem trước và permit (cấm tự tạo fork hay push ngầm). Liên kết kết quả Actions/check runs theo **đúng commit SHA** (phân biệt rõ head SHA, merge-preview SHA và `merge_group`), merge kèm điều kiện khóa `sha`, và lưu bền webhook delivery ID có TTL (xác thực HMAC-SHA256 trên raw body tại endpoint tin cậy, bù sự kiện thiếu qua ETag/polling).

| ID | Gói `H` & Ưu tiên | Phụ thuộc | Yêu cầu thiết kế & phép thử quyết định |
|---|---|---|---|
| G01 | H02 · P0 | — | Khóa ma trận caller từ SDK, daemon, desktop, CLI, mobile tới Git/gh; chuyển `git.account` & `terminal.write` sang `Mutation`; chặn mọi lệnh ghi thiếu đích hoặc thiếu permit. |
| G02 | H03 · P0 | G01 | Tách fetch / push / PR binding; kiểm `get-url --push --all` + URL rewrite + SSH port/user; đích ngoài phạm vi không bao giờ nhận credential. |
| G03 | H03 · P0 | G01 | Chuẩn hóa `T4WorktreeCoordinator` (`task_id` thật, rollback lease, `permitted_prefix`) và linked worktree `.git` file; kiểm 2 task cùng repo, nhánh trùng OID và bảo toàn diff bẩn. (D09) |
| G04 | H05 · P0 | G03 | Nối frontier Delta với file snapshot và `ArtifactVersion`; kiểm rename, delete, sửa từ editor ngoài, compact, offline, rebase và blame chưa rõ tác nhân. (D10–D12) |
| G05 | H07 · P0 | G04 | Hunk tree qua `GIT_INDEX_FILE` riêng, review anchor trên daemon, Clean-Tree Oracle, `frozen_control_globs`, `SecretGate` và grant khóa đủ `{scope, tree, HEAD, ref}`. (D13–D16) |
| G06 | H07 · P0 | G02, G05 | Push exact `<approved_oid>:refs/heads/<branch>`, `set_upstream=false`, chặn PR push ngầm, đối soát lỗi chèn sau commit/push/note và giữa 2 repo. |
| G07 | H07 · P1 | G06 | Luồng Issue → Task → Fork → PR (`--head` tường minh) → Inline review; kiểm thu hồi tài khoản, đảo head/base, PR trùng và comment mất neo. |
| G08 | H10 · P1 | G07 | Webhook lưu bền TTL + polling bù, checks gắn đúng SHA, merge queue và merge khóa `sha`; kiểm duplicate sau restart, sai chữ ký, `403/409/429` và SHA đổi ngay lúc bấm duyệt. |
| G09 | H12 · P0 | G05 | Chạy đủ 4 bài thử Mục 10.4 khi ngắt mạng ngoài; kiểm điều khiển bàn phím/chuột phải Desktop, Mobile đọc/duyệt, Light/Dark mode và màn hình hẹp. |
| G10 | H13 · P1 | G06 | Chuyển đổi binding nhà cung cấp, rollback an toàn, giữ nguyên Delta/provenance; vượt bộ kiểm tương thích trên GHES, GitLab, Forgejo và tự hạ về Git thuần khi thiếu API. |
| G11 | H12 · P2 | G09 | Đồ thị lịch sử, stash, interactive rebase, cherry-pick, Continue/Abort, submodule, Git LFS và ký GPG/SSH commit; báo rõ giới hạn ở tính năng chưa bật. |
| G12 | H14 · P0 phát hành | G06, G09 | Kịch bản tổng duyệt cuối: ngắt GitHub, làm việc offline, đổi remote sang máy chủ nội bộ, kiểm quyền, Ship đúng artifact đã duyệt và truy ngược trọn vẹn về bằng chứng gốc trên host. |

---

<a id="hosting"></a>

## 11. Chủ quyền hạ tầng (`Cloud-by-Choice`), Chuyển đổi không Dual-Write và Chỉ tiêu vận hành

| Vai trò hạ tầng | Mặc định trên máy cá nhân | Lựa chọn mở rộng tự chủ | Hành vi an toàn khi mất kết nối |
|---|---|---|---|
| **Authority Host** | `custosd` trên máy sở hữu workspace | VM nội bộ, máy chủ đám mây tự chọn | Tiếp tục soạn thảo/review offline, giữ intent chờ, không tự cấp quyền mới cần host |
| **Metadata Store** | SQLite WAL `FULL` 1 writer trên đĩa cục bộ | SQLite trên VM riêng; PostgreSQL chỉ mở sau khi đạt kiểm tương đương **H13** | Dừng thao tác ghi đòi hỏi cam kết bền, giữ nháp độc lập, cấm tự tạo DB rỗng thay thế |
| **CAS & Backup** | `<profile>/cas` và ổ lưu trữ do chủ máy chọn | S3/Object storage tương thích qua adapter đã kiểm chứng | Giữ hàng đợi chờ blob, đối chiếu digest khi nối lại, không đánh dấu hoàn tất cho bản sao thiếu |
| **Sync & Relay** | IPC cục bộ hoặc LAN/VPN ngang hàng | Blind Relay (`wss://` E2E) tự vận hành hoặc trên Cloudflare/hạ tầng riêng | Backoff có giới hạn, nối lại theo cursor, cho phép đổi địa chỉ relay không mất trạng thái |
| **Compute Runner** | Sandbox cục bộ (`HostSandboxSpec`) | Máy trạm LAN, Colab, Kaggle, cụm SSH GPU / container được cấp phép | Thu hồi lease hết hạn hoặc chờ đối soát, tuyệt đối không chạy lặp hiệu ứng |
| **Inference & Tools** | Model local (`LlamaCpp`/`safemlx`) hoặc BYOK | Endpoint nội bộ doanh nghiệp, LAN `PAIR`, API cloud, ACP/MCP đã duyệt | Dừng lượt gọi, bảo toàn ngữ cảnh; đổi đích bắt buộc kiểm lại `PrivacyTier` và chi phí |
| **Identity & Wake** | OS Profile, ghép đôi thiết bị, Inbox cục bộ | IdP doanh nghiệp, thông báo đẩy rỗng (0 nội dung nhạy cảm) | Cho đọc dữ liệu cục bộ còn hạn quyền, khóa thao tác đòi xác thực trực tuyến |

- **Quy tắc đánh giá chính sách (Từ chối luôn thắng Cho phép):** `Xác thực tác nhân & thiết bị → Kiểm project/workspace/revision → Giao quyền dữ liệu × hành động × đích → Trừ vùng cấm & quyền đã thu hồi → Kiểm ngân sách & hạn → Yêu cầu Permit → Kiểm lại ngay sát thời điểm phát hiệu ứng`. Dữ liệu `LocalOnly` chặn mọi đường rò rỉ ra ngoài (kể cả tóm tắt phụ, auto-title, embedding, telemetry, crash log, DNS ngoài và bản sao lưu đám mây).
- **Quy trình 5 bước đổi Host hoặc Backend (Cấm tuyệt đối Dual-Write):** *(1) Dry-run* đối chiếu capability, schema, quyền và dung lượng → *(2) Quiesce & Snapshot* dừng nhận ghi mới, drain/đối soát outbox, xuất snapshot nhất quán từ writer → *(3) Staging Verify* nạp vào môi trường cô lập, kiểm digest/khóa ngoại, dựng lại index, chạy thử 1 luồng đọc và xác nhận grant/job cũ đã tắt → *(4) Fence & Cutover* khóa cứng quyền ghi ở nguồn trước khi mở thế hệ ghi mới ở đích → *(5) Rollback / Dọn dẹp* có biên nhận rõ ràng, không bao giờ chép đè ngược backup cũ làm mất ghi nhận mới.
- **Chỉ tiêu hiệu năng vận hành:** Kiểm định trên tải thực `1 / 6 / 20` agent đồng thời, `1 / 5` reviewer, `100.000` thao tác Delta, file lớn, `24 giờ` mất mạng và phục hồi vào profile trắng; độ trễ gõ phím `p95 < 50 ms`, đồng bộ LAN `< 250 ms`, kiểm soát chặt RSS/CPU khi rảnh (sau khi `reaper.rs` ngủ đông Pod sau 10 phút) cùng chỉ số RPO/RTO đo thực tế.

---

<a id="ui-ux"></a>

# PHẦN VI — KIẾN TRÚC GIAO DIỆN BA PHÒNG KHÔNG GIAN VÀ TƯƠNG TÁC CALM-TO-POWER

## 12. Thiết kế trải nghiệm tổng thể (Desktop · Mobile · CLI)

Giao diện Custos được thiết kế để người mới mở lên dùng được ngay trong **3 giây đầu không ngợp**, đồng thời khi bước vào thẩm định chuyên sâu, người điều phối trả lời tức thì 6 câu hỏi ngay trên một màn hình: *(1) Đang làm việc gì, ở phạm vi/phiên nào? (2) Agent nhận dữ liệu gì, mang quyền và giới hạn nào? (3) Có mục nào đang chờ con người quyết định không? (4) Cái gì vừa thay đổi so với bản trước và bằng chứng nằm ở đâu? (5) Bấm nút duyệt/Ship sẽ tác động chính xác lên đối tượng nào? (6) Xem lại biên nhận (`Receipt`) và phả hệ (`Provenance`) ở đâu?*

### 12.1. Ba Phòng Không Gian (`Work · Team · Supervision`) và Cầu Nối 1 Chạm (`StudioHandoffRouter`)

```mermaid
flowchart LR
    subgraph Work["PHÒNG 1: WORK (/studio)\nKhông gian làm việc & thẩm định chính"]
        Calm["Calm 1-Col Chat\n(Mặc định thoáng · 1 hành động chính)"] <-->|"Chạm vào Artifact / Diff / Claim / Tearsheet / Draft"| Split["40% Đối thoại sống | 60% Bề mặt bằng chứng\n1 Thanh hành động: [Lens] · [Audit] · [Ask Why/Steer] · [Approve/Ship]"]
        Split <-->|"Mở rộng đa panel chuyên gia"| Pro["Pro Studio\n(Editor · Terminal · Inspector · Run Logs)"]
    end

    subgraph Team["PHÒNG 2: TEAM (/bots)\nPhối hợp Boss & Specialist Bots"]
        Boss["2 Tầng: Boss Điều Phối + Specialist Bots\n(@risk-sentinel · @execution-desk · @experiment-runner · @integrity-reviewer)\nPersonaRoom (max_handoff_depth=3) · Blackboard · DelegationExecutionProof"]
    end

    subgraph Sup["PHÒNG 3: SUPERVISION (/dashboard)\nGiám sát đa luồng & Kinh tế học"]
        Dash["1 Projection Phân Trang (<=2 RPC, 0 Polling)\nWaterfall chạy song song · Multi-account Quota & Cost · Active Watchdog"]
    end

    Team <-->|"StudioHandoffRouter (1-click Step-In đúng scope + artifact version)"| Work
    Sup <-->|"Nhảy thẳng tới Run / NeedsYou đang chọn"| Work
```

1. **Phòng 1 — `Work (/studio)`:** Không gian sáng tạo và kiểm định xuyên 4 workbench (`Copilot · Coding · Research · Quant`) trên cùng **một trục hình học co giãn liên tục (`Calm 1-Col ↔ 40/60 Proof Split ↔ Pro Studio`)** với ngân sách **tối đa 3 lớp chrome thường trực**. Khi mở vật chứng sang khung 60% trên màn hình dưới `960 px`, Rail trái tự động thu gọn để vùng làm việc chính không bao giờ bị bóp nghẹt.
2. **Phòng 2 — `Team (/bots)` (Mô hình 2 tầng Boss & Specialist Bots):**
   - Loại bỏ sự rối rắm của hàng loạt khái niệm chồng chéo; người dùng làm việc trực tiếp với **Boss** (người điều phối kế hoạch) và các **Specialist Bots** có hồ sơ `AgentBlueprint` rõ ràng (như `@risk-sentinel`, `@execution-desk`, `@experiment-runner`, `@integrity-reviewer`) trong các phòng `PersonaRoom`.
   - **Chống vòng lặp tán gẫu giữa các Bot:** Trong `PersonaRoom`, tính năng chuyển tiếp `@mention` giữa các bot mặc định tắt (`allow_bot_handoff = false`), khi bật bị khóa cứng trần **`max_handoff_depth = 3`** (clamped `1..=4`) cho mỗi yêu cầu gốc, và nếu hai bot cùng ghi vào một repo sẽ tự động được cấp CoW worktree riêng.
   - **Chống báo cáo láo (`DelegationExecutionProof`):** Hệ thống thu thập bằng chứng lệnh chạy thật của subagent/bot; nếu lệnh kiểm cuối thất bại hoặc chưa từng chạy lệnh xác minh nào mà bot viết tóm tắt báo "đã hoàn tất thành công", thẻ giao việc tự động gắn cảnh báo mâu thuẫn bằng chứng.
   - **Dùng chung công cụ & Step-In 1 chạm:** `/bots` dùng chung đúng **1 `UnifiedComposer`** và **1 `SovereignStagePanel`** với `/studio`, lưu kết quả vào `blackboard_artifacts` (`HandoffCapsule`), và bấm **`Step In`** sẽ đi qua `StudioHandoffRouter` mở thẳng đúng workspace, workbench và phiên bản artifact đó trong `/studio`.
3. **Phòng 3 — `Supervision (/dashboard)`:** Bảng điều hành tổng hợp toàn bộ các nhánh chạy song song, hạn mức/chi phí đa tài khoản và cảnh báo của `SupervisionCoordinator` thông qua **1 projection gộp có phân trang** từ `governance.rs` kết hợp SSE (`<= 2` RPC khi mở trang, xóa bỏ hoàn toàn vòng lặp 25 RPC N+1 và `setInterval` 120 giây).

### 12.2. Ngữ pháp 4 vùng trong `/studio` và phân vai 5 bề mặt điều phối

| Vùng không gian | Copilot (`assistant`) | Coding (`coding`) | Research (`research`) | Quant (`quant`) | Quy tắc thiết kế bắt buộc |
|---|---|---|---|---|---|
| **Thanh trên (`AppTopBar`)** | Scope hiện tại, Back/Forward thật, `⌘K`, đóng/mở Trái·Dưới·Phải, Chuông | + nhánh/repo khi có Git | Scope `Study` đang mở | Scope `Strategy` + huy hiệu **`PAPER`** (hoặc `LIVE` adapter ngoài) liên tục | Không lặp tiêu đề ở nhiều tầng; không để nút hoặc comment giả chưa nối lệnh. |
| **Rail trái (`WorkspaceSidebar`)** | `Space` · Task, hội thoại | `Project → Repo → Worktree` · Session | `Study` · Collection | `Strategy Book` · Dataset, trial | Qua `DomainLabelAdapter`: ẩn hoàn toàn nhãn Git/Worktree khỏi Copilot và Research; không nhân bản cây Files ở Rail trái. |
| **Vùng giữa (Canvas 1-Col / 40-60)** | Hội thoại, bản nháp, tài liệu | Hội thoại/agent, editor, terminal, diff theo rủi ro | Hội thoại, PDF tọa độ, bảng thực nghiệm, synthesis | Hội thoại, biểu đồ, tearsheet OOS, bàn lệnh Paper | Trạng thái trống chỉ có **1 tiêu đề + 1 hành động chính**; đỉnh vùng 60% cố định 1 thanh 4 cụm **`[Lens ▾] · [Audit] · [Ask Why / Steer] · [Approve / Ship ▾]`**. |
| **Inspector phải (`RightSidebar`, đóng mặc định)** | Context, người nhận, quyền, `Vault` | `Files`, `Changes`, review units, `Team` | `Evidence`, citation, phả hệ `URR`, `Study Files`, `Team` | `Live Risk` (**1 nút Kill-Switch duy nhất**), tham số, data, `Team` | Luôn ghi rõ phạm vi của đối tượng đang ghim; giữ dữ liệu thành công một phần khi 1 nhánh RPC lỗi (cấm nuốt lỗi thành mảng rỗng `[]`). |
| **Panel dưới (`DownSidebar`, đóng mặc định)** | Log automation của 1 run | Run logs / test / Oracle của 1 run | Log xử lý PDF / thực nghiệm của 1 run | Log backtest / khớp lệnh của 1 run | Chỉ hiển thị log và **`ContextReceipt / ContextDelta` của đúng 1 `run_id` đang chọn** (xóa sạch state cũ ngay khi đổi run). |
| **Thanh đáy (`AppStatusBar`)** | Usage trái · Tài nguyên phải | Usage trái · Tài nguyên phải | Usage trái · Tài nguyên phải | Usage trái · Tài nguyên phải | Ghi nhãn chính xác `Custos CPU / RAM` tách biệt với `Device GPU`; thiếu số đo hiện dấu gạch `—` kèm lý do, cấm hiện `0` giả. |

**Năm bề mặt điều phối không chồng lấn:** **`Bell`** (thông báo sự kiện mới + điều hướng có nút quay lại) · **Right `Inbox / Team`** (duyệt quyền/câu hỏi của đúng đối tượng đang mở) · **`/bots`** (giao việc & thảo luận với Boss/Bots) · **`/dashboard`** (giám sát đội hình chạy song song & chi phí) · **`DownSidebar`** (nhật ký kỹ thuật & `ContextReceipt` của 1 run).

### 12.3. Bốn tầng sở hữu State UI, Hợp nhất Component, MCP Sandbox Apps và Hệ màu Kép

| Tầng State UI | Chủ sở hữu duy nhất | Kỷ luật khóa cứng |
|---|---|---|
| **1. Sự thật miền & Thực thi** | `custosd` → Typed Domain Client Facades + SSE `seq` | Chuẩn hóa DTO một lần tại facade (xóa `Promise<any[]>`); tự động resync khi SSE báo `lagged`; cấm sao chép dữ liệu nghiệp vụ vào `AppContext` hay `localStorage`. |
| **2. Hình học Shell & Điều hướng vùng** | `src/studio/StudioLayoutStore.ts` + `SubthreadHostContext` | Cấm thêm bất kỳ trường mới nào vào `AppContextType` (đang 140 trường); quản lý trạng thái morph `1-Col / 40-60 / Pro` tại store riêng. |
| **3. Tín hiệu liên thành phần** | `src/studio/events/studioBus.ts` (Union Type chặt kèm `scope_id`) | Mọi sự kiện giao diện đi qua `studioBus` theo đúng topic và phạm vi; dẹp bỏ bão phát tán toàn cục `custos:workspace-mutated` (59 điểm), kéo `new CustomEvent('custos:` xuống `<= 25`. |
| **4. Tùy chọn cá nhân** | `src/studio/prefsStore.ts` (`custos.prefs.v2`) | Gom toàn bộ 143 điểm gọi `localStorage.` rời rạc về một store có schema phiên bản; cấm lưu thực thể nghiệp vụ (`Study`, mốc review) trong `localStorage`. |

- **Hợp nhất các thành phần tương tác cốt lõi:**
  - **1 `workbenchRegistry.ts` SSOT:** Hợp nhất cả 4 file đăng ký đang trùng lặp (`workbenchRegistry.ts`, `workbenches/registry.tsx`, `StageRegistry.ts`, `workbenchResources.tsx`).
  - **1 `UnifiedComposer.tsx` & 1 `AgentActionCard.tsx`:** Đưa đủ `@mention`, `/slash`, kỹ năng và đính kèm ngữ cảnh về `UnifiedComposer.tsx` rồi **xóa hẳn `BotRoomComposer.tsx`**; gỡ cổng chặn `session.nativeHarnessId` để gửi steer ở mọi chế độ; đọc `context_window` thật từ catalog; gộp các khối suy nghĩ/chuẩn bị rời rạc vào `AgentActionCard`, ẩn `TaskAnchorBanner` ở hội thoại thường và giữ `ModelRow` gọn trong 3 chip (`Local/Enclave/External` · `Context` · `Effort`).
  - **1 `SubthreadHostContext` xuyên 4 miền:** Bôi chọn dòng code diff, đoạn văn PDF, điểm trên biểu đồ/bảng thực nghiệm hay vùng sụt giảm drawdown đều mở chung một trải nghiệm **`Ask Why`** (nhánh hỏi đáp không làm loãng luồng chính) hoặc **`Queue Note`** (gom nhiều nhận xét gửi đi trong một lượt steer).
  - **1 `SovereignStagePanel` (`canvas | zen`) + `UiSurfaceEnvelope`:** Xóa bỏ kiểu `'dock'` thứ ba; giữ khối mã/văn bản hiển thị tự nhiên ngay trong dòng chat kèm nút mở nhanh sang Stage 1 chạm; hỗ trợ so sánh phiên bản tô màu `ArtifactDiffView` (`vA ↔ vB`), các thẻ `GroundedPill` tương tác (`<claim/>`, `<metric/>`, `<file/>`), vẽ sơ đồ Mermaid & icon Lucide **100% offline không gọi CDN ngoài**, và bọc mọi widget tương tác từ MCP/ACP qua `UiSurfaceEnvelope` -> `McpAppSandboxFrame` cô lập quyền chặt chẽ.
- **Hệ màu chế độ kép duy nhất (`src/styles/theme.css`):** Nền sáng **`Warm Paper (#faf9f6)`** và nền tối **`Warm Obsidian (#171716)`** qua bộ biến ngữ nghĩa `bg-canvas`, `bg-surface-0..3`, `border-border-*`, `text-fg-*`, `--color-workbench-accent` (cấm tuyệt đối hardcode màu tối cứng như `bg-white/[0.04]`, `text-white/60`, `#0D0E11`).

### 12.4. Các bất biến đúng đắn trên giao diện từng miền, Bàn phím & Mobile Companion

- **Quant UI (Chặn tuyệt đối dữ liệu gây hiểu nhầm tài chính):** Xóa hẳn mọi giá khởi tạo giả kiểu `$500.00` — khi chưa có dữ liệu thị trường phải hiển thị trạng thái trống rõ lý do; tách bạch giá thị trường (kèm mã, khung giờ, nguồn, dấu thời gian và sequence/abort guard khi đổi mã nhanh) với giá giới hạn người dùng tự nhập; `AlphaStudioPane` khởi tạo `loading = false` và không tự kích hoạt chạy khám phá khi chưa đủ dữ liệu; **chỉ giữ duy nhất 1 luồng xác nhận Kill-Switch toàn cục** (xóa hộp xác nhận kép và nút trùng ghi sai `"for this session"`); bảng `Live Risk` phân biệt tường minh 5 trạng thái (`chưa chọn task / đang tải / lỗi truy vấn / đã kiểm tra không có vị thế / đang có vị thế`).
- **Research UI:** Định danh và mở Artifact nhất quán bằng bộ ba **`(artifact_id, version, digest)`** (bỏ ép kiểu sai trường version cũ, bỏ dùng `path` làm khóa chọn hàng, thêm epoch guard chống ghi đè chú thích muộn); không yêu cầu tạo Git Worktree trước bước người dùng chủ động bàn giao sang Coding; bỏ thanh 2px giả trên biểu đồ `CompareToParentChart` khi thiếu số đo.
- **Coding UI:** Mở repository xong đưa thẳng vào công việc đang dở (file/diff/terminal/review units) thay vì màn hình hướng dẫn chiếm chỗ; `FilesCommitBar` cập nhật theo digest nội dung thực, luôn cho xem trước đúng nhánh + tập hunk sắp ghi, **tắt hành vi bấm `Enter` là Ship ngay**, và tách rạch ròi các nút `Apply`, `Commit`, `Push`, `Open PR`, `Merge`.
- **Phê duyệt, Bàn phím & Khả năng truy cập:** Thẻ xin quyền `Allow 7d` hiển thị đầy đủ chủ thể thực (không hardcode `'copilot'`), tên công cụ, phạm vi đường dẫn/domain, thời hạn và nơi thu hồi; chuột phải, nút `⋯` và phím tắt (`Shift+F10` mở menu, `Escape` đóng lớp trên cùng và trả focus về đúng chỗ, sự kiện SSE nền không bao giờ cướp focus đang gõ) dùng chung một bảng lệnh; hiển thị chuẩn ở `1024 / 1280 / 1440 px` và mức phóng `200%`.
- **Mobile Companion (`apps/mobile`, giấy phép MIT/Apache-2.0):** Nhận luồng sự kiện LAN qua `/api/events/global` có lọc scope cho paired token, chỉ đóng vai trò đọc tóm tắt bằng chứng đã kiểm định và ký xác nhận `Permit` có thời hạn host-clock; dọn dẹp hoặc nối dứt điểm các module `continuity` nội bộ đang không có caller.

---

<a id="source-map"></a>
<a id="base-tasks"></a>

# PHẦN VII — KẾ HOẠCH REFACTOR TỔNG THỂ VÀ CỔNG NGHIỆM THU

## 13. Chiến lược thứ tự triển khai và 53 Task Refactor Nền (`T-1.1` → `T4.5`)

### 13.1. Chiến lược ưu tiên triển khai và đồ thị phụ thuộc Wave

Để sớm đạt trải nghiệm sản phẩm sắc gọn nhất mà vẫn cho phép thi công song song an toàn trên nhiều worktree:
- **Mũi nhọn ưu tiên số 1 (Trục Xương Sống + Copilot/Coding Core Slice):** Đóng **`Wave 0 → Wave 1A + 1B → Wave 3A + 3C`** trước để khóa bền dữ liệu, nâng bảo mật lên chuẩn OpenShell (`1 HostSandboxSpec` + `CUSTOS_IPC_TOKEN` + `L7 Blind Proxy`), hợp nhất **`1 UnifiedTurnEngine`** khóa KV-cache, mở luồng **`Hunk Git Ship + Clean-Tree Oracle`** và hoàn thiện giao diện **`Calm-to-Power 40/60`** không còn N+1 RPC.
- **Các mũi chuyên môn chạy song song độc lập sau `Wave 0` / `Wave 1B`:** **`Wave 2`** (Trọng tài Quant `PreTradeFirewall` + `oos_vault/`), **`Wave 1C + 1D + Wave 3B`** (`Custos Harness Bus` 7 Primitives + Song song 3 tín hiệu + Research `Study` DB, `flate2` PDF & Reactive `.py` DAG), và khép lại ở **`Wave 4`** (tách 22 bảng khỏi Core DB, hoàn tất `WorkbenchDataPod` cho 4 Pod, khóa vĩnh viễn `xtask`, `AgentBlueprint`, Blind Relay E2E & Personal Brokers).

```mermaid
flowchart LR
    W0["Wave 0: T-1.1, T0.0-T0.8\nNền Storage · Hiến pháp · Tách file <=600 · Sandbox gốc"] --> W1A["Wave 1A: T1.1-T1.6\nZero-Trust Host · IPC Token · 5 Launcher · Mobile Scopes"]
    W0 --> W1B["Wave 1B: T1.7-T1.11\n1 UnifiedTurnEngine · KV-Cache · ACP/Harness Tiers · Real SSE"]
    W0 --> W2["Wave 2: T2.1-T2.8\nQuant PreTradeFirewall · Cost · PIT · oos_vault · Alpha UX"]
    W1A --> W1C["Wave 1C: T1.12-T1.14\nCustos Harness Bus 7 Primitives + Connectors"]
    W1B --> W1C
    W1B --> W1D["Wave 1D: T1.15-T1.17\nSong song 3 tín hiệu · T4 Worktree · Watchdog chủ động"]
    W1C --> W3A["Wave 3A: T3.1-T3.4\nDelta Review · Hunk Ship · Clean-Tree Oracle · Git/GitHub"]
    W1C --> W3B["Wave 3B: T3.5-T3.7\nStudies DB · flate2 PDF · Half-ULP · Reactive .py DAG · Artifact (id,ver,digest)"]
    W1B --> W3C["Wave 3C: T3.8-T3.12\n40/60 Split · 1 Composer · 0 N+1 · studioBus · prefsStore"]
    W1A & W1D & W2 & W3A & W3B & W3C --> W4["Wave 4: T4.1-T4.5\nTách 22 bảng Core · 4 WorkbenchDataPod · Khóa xtask · Relay Envelope · Blueprint · Brokers"]
```

**Kỷ luật bắt buộc trước khi sửa mã nguồn:**
- **Tách submodule trước khi thêm dòng cho mọi file sát trần `>= 570` LOC** (giữ tuyệt đối luật `<= 600` LOC trên mọi nhánh): `platform/engine/.../execution/model.rs` (`-> UnifiedTurnEngine` submodules), `apps/daemon/src/tool_executor/executor.rs` (`-> path_policy.rs`), `workbenches/quant/src/services/orders.rs` (`-> paper_fill.rs, kill_switch.rs`), `workbenches/quant/src/pack_tools.rs`, `workbenches/quant/src/services/sweep.rs`, `workbenches/quant/src/domain/engine.rs`, `workbenches/quant/src/repository/mod.rs`, `platform/integrations/src/harnesses/adapter.rs`, `platform/integrations/src/sandbox/developer.rs`, `platform/integrations/src/filesystem/workspace/github_hub.rs`, `apps/daemon/src/api/builder.rs`, `apps/desktop/ui/src/components/shell/AppWorkspaceShell.tsx`, `apps/desktop/ui/src/api/daemon_client.ts`, `ExecutionView.tsx`, `ArtifactsWorkbenchPane.tsx`, `ResearchSynthesisView.tsx`, `AppContext.tsx` (cấm thêm trường), `StageContext.tsx`, `app/dashboard/page.tsx`.
- **Xóa sạch điểm gây panic trong đường chạy production:** Thay thế toàn bộ `.unwrap()` / `.expect()` / `unreachable!()` còn sót ngoài test (như `openai/messages.rs`, `local_profiles.rs`, `cstb.rs`, `header.rs`) bằng `Result<T, DomainError>` và chuyển các helper test nằm ngoài `#[cfg(test)]` (`warm_acp.rs`, `tls.rs`) vào đúng khối test.
- **Không để tồn tại thành phần chết `0 caller`:** Mọi module đã định nghĩa (`AgentBlueprint`, `WorkbenchDataPod` trên 4 Pod, `RiskPermitConfig`, `ExecutionCostModel`, `calculate_pbo_cscv_purged`, `ContextCompiler`, `EpochCheckpointCompactor`, `SecretRedactor`, `FallbackRouter`, `CredentialInjectingToolProxy`, `studioBus.ts`, `prefsStore.ts`, `research_studies`/`study_id`, `apps/mobile/native/core/continuity/*`) phải được nối xuyên luồng thật hoặc dọn bỏ dứt khoát.

### 13.2. Wave -1 & Wave 0 — Nền lưu trữ, hiến pháp nội bộ và rào chắn tối thiểu

| ID | File / Chủ sở hữu chính | Yêu cầu kiến trúc & refactor | Tiêu chí nghiệm thu |
|---|---|---|---|
| **T-1.1** | `platform/storage/src/connection/{mod,pragmas,workbench,profile_backup}.rs`, `repositories/maintenance.rs`, `application/system.rs`, `bootstrap/reaper.rs`, `StorageManagementSection.tsx` | SQLite bundled `>= 3.51.3`, WAL `synchronous=FULL`, fail-closed prune, CAS pin ledger, backup/restore toàn profile bằng `VACUUM INTO` có scrub secret. **Bắt buộc:** giữ barrier nhất quán Core/WB/CAS khi export và **tự vô hiệu toàn bộ `capability_grants`, `execution_permits`, `outbox_entries` pending/dispatching cùng `automation_jobs` khi restore**. | Restore cô lập vào profile mới vượt kiểm integrity, foreign key, mất blob, chéo phiên bản; không tự kích hoạt grant/job/outbox cũ (**H01**). |
| **T0.0** | `.agents/rules/desktop_ui_architecture_standards.md`, `docs/development/codebase-architecture.md`, `docs/development/custos-master-plan.md`, `docs/architecture/*.md` | Đồng bộ bộ tài liệu kiến trúc và rule: token kép `Warm Paper / Warm Obsidian` (`theme.css`), đủ 19 gói Cargo, 0 đường dẫn ma, khớp 100% owner và ranh giới kiến trúc đích. | `git diff --check` và `xtask check-boundaries` xanh; 0 link gãy; 0 class tối cứng mâu thuẫn rule. |
| **T0.1** | `platform/integrations/src/sandbox/{mod,developer,seatbelt/mod,bubblewrap/mod}.rs` | `handle_bash` tắt mạng mặc định, `env_clear()` + allowlist 6 biến, deny-read `oos_vault`, `~/.custos`, `~/Documents`, browser profiles (raw + canonical); bwrap `--tmpfs`. | Toàn bộ unit test sandbox xanh. |
| **T0.2** | `workbenches/quant/src/services/market.rs` | `is_reducing` tính tổng vị thế đối ứng đang mở và chặn lệnh oversize lật chiều (`0 < qty <= net_closing_held + 1e-9`). | `is_reducing_rejects_position_flip_oversize_order` xanh. |
| **T0.3** | `apps/desktop/ui/src/components/workbenches/quant/RiskAuditPane.tsx` | Giữ nguyên ma trận `M candidates x T sub-periods` khớp `pbo.rs` (không transpose sai chiều). | Build & smoke xanh. |
| **T0.4** | `audit_client.ts`, `ResearchSynthesisView.tsx`, `SynthesisAuditBar.tsx`, `synthesis_audit.rs` | Tách `SynthesisAuditBar.tsx` và hiển thị từng dòng vi phạm số liệu (`claimed` vs `verified`) ngay dưới thanh Audit thay vì chỉ báo tổng số qua toast. | Số bịa trong `report_body` hiện dòng vi phạm rõ ràng. |
| **T0.5** | `platform/integrations/src/compute/rented_gpu/mod.rs`, `apps/daemon/src/bin/custos-worker.rs` | Ràng buộc SSH ID `^[a-zA-Z0-9_-]{1,128}$` và chuẩn hóa parser đối số `execute-recipe`. | Test CLI & chống command injection xanh. |
| **T0.6** | `workbenches/quant/src/domain/factor_dsl.rs` | Loại bỏ substring fallback; trả `Err(DomainError::Validation)` khi công thức AST không hợp lệ. | Test từ chối công thức lỗi xanh. |
| **T0.7** | `build-stage-vendor.mjs`, `public/stage-vendor/{lucide-fallback.mjs, mermaid.mjs}`, `artifactSandboxDocs.ts` | Cung cấp icon SVG Lucide và renderer SVG Mermaid 100% offline (0 CDN ngoài) + utility CSS cục bộ trong sandbox iframe. | Stage render Mermaid offline ra `<svg>`, tuân thủ CSP & 2 theme. |
| **T0.8** | `apps/daemon/src/bin/custos_worker_mod/keeper.rs` | Bọc thực thi qua `HostSandboxSpec`, loại bỏ `sh`/`bash`/`/usr/bin/env` khỏi allowlist mặc định, chặn symlink trong `verify_frozen_digests` (`symlink_metadata`), ghi `endpoint.json` mode `0600` và so sánh token constant-time. | File frozen bị sửa hoặc binary ngoài allowlist / symlink đều bị hủy fail-closed. |

### 13.3. Wave 1 — OpenShell-Grade Host, `UnifiedTurnEngine`, Hub Giao Thức (`ACP + MCP`) và Song Song 3 Tín Hiệu

| ID | File / Chủ sở hữu chính | Yêu cầu kiến trúc & refactor | Tiêu chí nghiệm thu |
|---|---|---|---|
| **T1.1** | `apps/daemon/src/runtime.rs`, `oauth_callback/server.rs`, `platform/integrations/src/credentials/keyring_vault.rs` | Mặc định `KeyringCredentialVault`; thay fallback `FileCredentialVault` base64 plaintext bằng file mã hóa AEAD `XChaCha20-Poly1305` (dùng `chacha20poly1305` có sẵn). | 0 file secret base64 plaintext trên đĩa. |
| **T1.2** | `sandbox/mod.rs`, `developer.rs`, `harnesses/adapter.rs`, `mcp/adapters/client/transports.rs`, `notebook/driver.rs`, `keeper.rs` | Gom cả **5 launcher tiến trình** qua 1 builder `HostSandboxSpec` duy nhất (`env_clear()` + allowlist, `process_group(0)`, tắt mạng mặc định trừ khi khai báo `egress_domains`). | Biến bí mật môi trường cha bị xóa và mạng tắt mặc định ở cả 5 loại tiến trình con. |
| **T1.3** | `seatbelt/mod.rs`, `bubblewrap/mod.rs`, `harnesses/adapter.rs` | Nối `default_developer_denied_read_paths(cwd)` và `env_clear()` vào `CliHarness::build_command_resumable`; xóa preset chết hoặc hợp nhất trực tiếp; giới hạn `CUSTOS_CLI_SANDBOX=0` vào opt-in debug + audit bền. | Cả `developer_bash` và `cli_harness` đều chặn đọc `~/.custos`, `oos_vault/`, `~/Documents`, browser profiles. |
| **T1.4** | `tool_executor/{parsing.rs, path_policy.rs, executor.rs}` | Tách sạch `path_policy.rs` khỏi `executor.rs` (`< 560` LOC); sửa bypass dangling symlink bằng `symlink_metadata` + `read_link`; mở rộng kiểm sang `patch_preview`; gắn provenance cho `quant_market_fetch_public`. | Symlink treo trỏ `.git/hooks` bắt buộc `RiskLevel::High` Permit. |
| **T1.5** | `credential_proxy.rs`, `http_server/{security,handler,caller_scope,openai_gateway}.rs`, `main.rs`, `apps/desktop/native/src/lib.rs`, `sdk/client-rust/src/local_api/transport.rs`, `sdk/protocol/src/local_api/{method_specs,rpc_classification}.rs` | Tự sinh `CUSTOS_IPC_TOKEN` (`0600`/Keychain) theo profile (đọc đồng bộ ở daemon, Desktop native & Rust SDK); fail-closed `401` (cấm mặc định `Owner`); constant-time compare ở TCP; tách `POST /v1/hooks/permission` khỏi gateway key; mở SSE `/api/events/global` có lọc scope cho paired Mobile trên LAN; nối L7 `CredentialInjectingToolProxy` + 3-Gate `SecretGate`; sửa `git.account` & `terminal.write` thành `Mutation` và khóa chặt `MOBILE_ALLOWED_NAMESPACE_PREFIXES`. | Loopback không token -> `401`; `sk-custos-` không chạm permission hook; Mobile LAN SSE hoạt động an toàn; domain ngoài allowlist bị chặn. |
| **T1.6** | `platform/integrations/src/protocols/net_guard.rs`, `application/integrations/browser/inspection.rs` | Ghim IP đã duyệt trên `reqwest::Client::builder().resolve(...)` + `Redirect::none()` + bọc `fence_untrusted_web_content` xuyên suốt đường fetch/inspect. | `127.0.0.1`, `169.254.169.254` và DNS rebinding bị chặn; text web được rào chắn. |
| **T1.7** | `platform/engine/src/execution/`, `orchestration/task_runtime/execution/{model,model_helpers,runner}.rs` | Tạo `SteerMailbox` thống nhất theo run cho Cloud/Local/CLI/ACP; tại `MAX_TOOL_ROUNDS` giữ nguyên tool call đang chờ, lưu `checkpoint_messages` / `ContinuationPacket`, suspend ở trạng thái `round_limit_reached` (không chuyển `Completed`) và bổ sung RPC resume. | Steer giữa lượt chạy được ở `model`; chạm trần round có checkpoint resume chuẩn. |
| **T1.7b** | `execution/runtime_port/`, `apps/daemon/src/bootstrap/coordinators.rs`, `runner.rs`, `model.rs` | Xóa đăng ký harness giả `"governed-agent-runtime"`; hợp nhất 2 vòng lặp về **1 `UnifiedTurnEngine`** (`< 560` LOC/file); khóa Block 1 bất biến byte-for-byte và đẩy `Steering`/`RepoMap`/`ContextDelta` xuống Block 3. | Chỉ còn 1 vòng lặp LLM trong `platform/engine`; byte Block 1 giống hệt qua các lượt. |
| **T1.8** | `models/routing/{router/provider.rs, fallback.rs, healing.rs}`, `model_context_window.rs` | Flush prose trước `holdback.clear()` trong `healing.rs` (holdback 24B, nêu đúng các họ hỗ trợ); giữ `CanonicalTurnEnvelope` + `OpaqueProviderSidecar` trong `provider.rs`; nối `FallbackRouter` và tạo `PrivacyRouter` (`LocalOnly` cấm fallback cloud); đọc `context_window` thật từ catalog. | Tag chia đôi không rò ký tự và không mất prose; đổi provider thả sidecar sạch; `LocalOnly` từ chối cloud. |
| **T1.9** | `platform/engine/src/context/{compiler.rs, epoch_compactor.rs, pack/{mod.rs,redaction.rs,delta.rs}}`, `model.rs`, `native.rs` | Sửa lệch 4x đơn vị token/char tại `model.rs` ↔ `compile_session_history`; nối `ContextCompiler`, `EpochCheckpointCompactor` và `SecretRedactor` chuẩn `SecretGate`; ghi `ContextReceipt` thật (`redaction_digest` thật + `ContextDelta`) cho cả `model` và `native` (`cmd.prompt.is_some()`). | Model 128k không bị bóp còn 12k; receipt phản ánh đúng nguồn gửi và digest lọc bí mật. |
| **T1.10** | `apps/daemon/src/http_server/openai_gateway.rs` (tách `sse`, `mcp`) | Stream SSE tăng dần thật (`Chunk`, `Thinking`, `ToolCall`, multimodal, `system`/`instructions`), kiểm ngân sách trước khi mở stream, ghi usage receipt khi đóng. | Nhận `>= 2` chunk tăng dần trước `[DONE]` kèm `tool_calls`. |
| **T1.11** | `harnesses/spec.rs`, `harnesses/transport/warm_acp.rs`, `harnesses.json`, UI chọn harness | Chốt **5 Harness hạng nhất** (`custos-native`, chuẩn **`acp`** qua `WarmAcpPool`, `claude-code`, `codex`, `opencode`, đưa helper test trong `warm_acp.rs` vào `#[cfg(test)]`) và gom phần còn lại vào tầng **PTY Best-Effort** gắn nhãn trung thực trên catalog & UI. | ACP JSON-RPC + stdin `ClaudeJson` xanh; badge phân hạng trung thực trên UI. |
| **T1.12** | `openai_gateway.rs`, `caller_scope.rs`, `apps/cli/src/{lib,start,mcp_serve}.rs` | Thay stub `custos_plan_scout -> v1.workspaces.list` bằng `v1.scout.plan` (`<= 600` token); đồng bộ mô tả tool (bỏ nhắc `custos_agent` không tồn tại); thêm `env_clear()` + allowlist cho `custos start` `exec=true`; giữ `custos mcp-serve` thuần `custos-sdk`. | Stdio MCP round-trip + `env_clear()` + `xtask` xanh. |
| **T1.13** | `tool_executor/harness_bus_tools.rs` (mới), `conv_recall_tool.rs`, `blackboard.rs`, `mcp_tool_search.rs`, `copilot_schemas.rs` | Hoàn thiện đủ **7 Universal Cross-Harness Primitives** (`cas_slice_read`/`cas_grep`, `custos_list_failed_attempts`, `blackboard_*`/`conv_recall`, `custos_blame_resolve`/`v1.scout.plan`, `system_decide` đa họ, `ask_human`/`request_permit`/`checkpoint_rewind`, `skill_read`/`skills_list`/`mcp_search_tools`) dưới trần `<= 12` tool mặc định. | Đạt kiểm `PathSandbox`, cách ly `scope_id`, giới hạn token và trần `<= 12` tool. |
| **T1.14** | `fetch_url.rs`, `web_extract.rs`, `workbenches/research/src/pack_tools.rs`, `vector_index.rs` | Bọc Layer-2 Optional Connectors (`http_fetch`/`web_extract`, `WebSearchPort`, `search_hybrid` lọc `study_id`, `dataset_query_slice`, `browser_*`) sau `AgentBlueprint` và feature flag. | Connector tắt phát ra `0` tool schema; SSRF fail-closed. |
| **T1.15** | 11 file điều phối (`personas/*`, `boss_delegation/*`, `automation.rs`, `review_anchor.rs`, `background.rs`, `outbox.rs`) | Gỡ toàn bộ 12 điểm ép cứng `.with_preferred_mode("model")`; tôn trọng harness trong `NodePlacement`/Bot/race (gồm cả ACP/CLI/Local) và truyền `parent_effort`, `PrivacyTier`. | Race chạy song song `claude-code` + `codex` + `model` cùng ghi `Blackboard`. |
| **T1.16** | `oi/{persona_executor,write_set,topologies/t4_worktree_integrator}.rs`, `graph_runtime.rs`, `race_dispatch.rs` | Truyền `CancellationToken` vào `GraphRuntime` & `TaskRuntimeStepExecutor`; sửa `T4WorktreeCoordinator` (`task_id` thật, rollback lease, truyền `permitted_prefix`, merge trên candidate cách ly); áp bộ lập kế hoạch 3 tín hiệu + `OptimizationEvaluator` (Total Economic Cost), `LanePolicy`, `linked_caches`, `CUSTOS_PORT_BASE` và early pruning `SIGKILL`. | DAG 3 node ~1x độ trễ; winner hủy loser `<= 1s`; local GPU không làm nghẹt chat. |
| **T1.17** | `platform/contracts/src/task/run/watchdog.rs`, `platform/engine/src/supervision/{coordinator,processor}.rs` | Nâng cấp watchdog từ thụ động sang chủ động: rule nặng hoặc chạm trần USD kích hoạt pause/hủy run, lưu `ContinuationPacket` và sinh đúng 1 `NeedsYou` kèm bằng chứng. | 5 tool call lỗi lặp lại tự pause run và tạo 1 `NeedsYou`. |

### 13.4. Wave 2 — Quant & Fintech: Tường lửa Zero-TOCTOU, Chi phí thật, PIT và `oos_vault/` vật lý

| ID | File / Chủ sở hữu chính | Yêu cầu kiến trúc & refactor | Tiêu chí nghiệm thu |
|---|---|---|---|
| **T2.1** | `application/quant/orders.rs`, `workbenches/quant/src/services/orders.rs` (tách `paper_fill.rs`, `kill_switch.rs`) | Cấm `"auto_issue"` non-paper; băm đầy đủ `{order_id, symbol, side, qty, order_type, limit_price, mode, task_id, strategy_id}` vào `argument_digest`, đóng băng ticket sau draft và đối chiếu lại khi duyệt. | Đổi `qty`/`limit_price` sau draft bị từ chối ở bước duyệt. |
| **T2.2** | `0047_quant_risk_state.sql`, `risk_state.rs`, `orders.rs`, `authority/ports.rs`, `pack_tools.rs`, `OperationalDockPanels.tsx`, `RightSidebarDockPanels.tsx`, `ExecutionView.tsx` | Khóa Kill-Switch bền một chiều cho tool agent (tắt cần Owner Permit); bổ sung `OutboxPort::cancel_pending` hủy lệnh cục bộ đang chờ; gom UI về 1 luồng Kill-Switch duy nhất (xóa double-confirm và nút trùng `"for this session"`). | Kill-Switch bền qua restart; agent không tự tắt được; chỉ còn 1 confirm đúng phạm vi global. |
| **T2.3** | `workbenches/quant/src/domain/{risk,gate}.rs`, `services/{market,orders}.rs`, `ExecutionView.tsx`, `AlphaStudioPane.tsx` | Gom 1 hàm `PreTradeFirewall::evaluate()` nối `RiskPermitConfig` chạy đồng bộ ở **cả `create_orders` lẫn `approve_order`/`close_position`**; xóa giá khởi tạo giả `$500.00`, tách giá thị trường khỏi giá nhập tay và thêm sequence/abort guard cho `loadMarketBars`; sửa `AlphaStudioPane` khởi tạo `loading = false` (không tự bắn khám phá khi thiếu dữ liệu). | Chặn TOCTOU draft → drift → approve; không bao giờ hiện giá giả khi thiếu feed; Alpha Studio bấm được ngay lúc mở. |
| **T2.4** | `workbenches/quant/src/services/orders.rs`, `workbenches/quant/src/repository/mod.rs` (tách `paper_settlement.rs`) | Thêm `QuantPort::settle_paper_fill_atomic` thực hiện `save_fill` + position upsert/delete + `update_order_ticket(Filled)` + snapshot Δ position / Δ NAV trong **1 SQLite transaction**. | Tiêm lỗi ở bước update ticket hoàn tác 100% fill, position và NAV delta. |
| **T2.5** | `platform/integrations/src/protocols/ohlcv_feed.rs`, `application/quant/materialize.rs`, `pit_catalog.rs` | Đọc `events=div,splits` & `adjclose`, áp `adj_factor` đồng nhất OHLC cho signal và giữ `close` gốc cho notional/tick; kiểm PIT theo từng `bar_ts` + `delisting_return`. | Split 2:1 không tạo sụt giả; mã vào rổ 2024 không lọt vào backtest 2022. |
| **T2.6** | `deflated_sharpe.rs`, `sweep.rs`, `pbo.rs`, `study_ledger.rs`, `backtest.rs` | Nối `calculate_pbo_cscv_purged` vào `sweep.rs` (hết code chết); tính DSR với empirical skewness, Pearson kurtosis (`m4/m2^2`, Gaussian `= 3.0`), `periods_per_year` và `N_trials`/phương sai từ `quant_trial_ledger`; áp `purge_bars` + `embargo_bars`. | Trial nhiều & đuôi dày giảm DSR; biên CSCV được purge/embargo. |
| **T2.7** | `workbenches/quant/src/repository/oos_vault.rs` (mới), `application/quant/study_ledger.rs`, `RiskAuditPane.tsx` | Lưu vật lý bar holdout trong `<profile>/oos_vault/` kèm manifest SHA-256 (chặn đọc bởi sandbox và `quant_bars_read`), chỉ đọc qua `v1.quant.holdout.burn` trừ quota nguyên tử trước khi đọc; thêm Tearsheet diff `vA ↔ vB` và chẩn đoán lệch field/bar. | `quant_bars_read` trả 0 bar holdout; burn lần 2 bị chặn `quota exhausted`. |
| **T2.8** | `workbenches/quant/src/domain/execution_cost.rs`, `domain/engine.rs`, `services/{backtest,sweep}.rs` | Nối `ExecutionCostModel` (flat bps hoặc square-root impact `k * sigma * sqrt(qty / adv)` + trần `%` volume) vào engine/backtest/sweep thay cho `slippage_bps: 2.0` cứng. | Lệnh lớn trên volume thấp tăng chi phí tác động và phát cảnh báo thanh khoản. |

### 13.5. Wave 3 — Delta Review & Git Ship, Research `studies` DB + Reactive `.py` DAG và Hội tụ UI/UX 3 Phòng

| ID | File / Chủ sở hữu chính | Yêu cầu kiến trúc & refactor | Tiêu chí nghiệm thu |
|---|---|---|---|
| **T3.1** | `TurnReviewLensBar.tsx`, `file_history_diff.rs`, `session_rewind.rs` | Nối đủ 4 lens từ CAS (`working_tree`, `since_last_review`, `turn`, `candidate A ↔ B`); chuyển mốc review từ `localStorage` index sang ID/revision trên daemon; giữ khóa `WorkspaceWriteCoordinator` và không nuốt lỗi CAS/blame trong `execute_conflict_safe_rewind`; repo mở rồi bỏ trang hướng dẫn thừa. | Đổi lens từ CAS; rewind T1 → HumanEdit → T2 chặn đúng path; không mất anchor sau fork. |
| **T3.2** | `DiffReviewBlameBar.tsx`, `review_units.rs`, `review_subthread.rs`, `review_subthread_apply.rs`, `pty_blame.rs` | Nối full diff workspace vào `v1.review.units.list` + lưu `reviewed` theo `tree_oid`; đối chiếu `parent_root`/`subthread_path` từ DB trong `handle_subthread_apply/discard`; giữ actor blame subagent; thay `sleep(2s)` ở `pty_blame.rs` bằng output-quiescence debounce. | `migrations/` & `#[ignore]` xếp đầu; apply giữ blame con; từ chối path giả từ request. |
| **T3.3** | `contracts/src/resources/shadow_git.rs`, `integrations/src/filesystem/workspace/{shadow_git.rs, git_port.rs, oracle_runner.rs}`, `application/git_projection.rs` | Sửa `commit_shadow_snapshot` hỗ trợ `.git` file (linked worktree); sửa `git_port::diff_head` nuốt lỗi; thêm `build_hunk_tree_oid` qua `GIT_INDEX_FILE` riêng; thêm `CleanTreeOraclePort`; bắt buộc `approval_grant_id` gắn chặt scope/tree/HEAD/ref + `frozen_control_globs` + `SecretGate` + kiểm review units. | Stage chọn lọc hunk không chạm `.git/index`; đụng `tests/**`, lộ secret, đổi nhánh cùng OID hay unit chưa duyệt đều chặn Ship. |
| **T3.4** | `integrations/src/filesystem/workspace/{github.rs, github_hub.rs}`, `application/workspaces/{github.rs, inspection/repository_git.rs}`, `FilesCommitBar.tsx`, `github_client.ts` | Tách Git chung khỏi GitHub; `attach_remote_auth` kiểm `get-url --push --all` + rewrite + SSH port/user; `push_remote` đẩy exact `<oid>:refs/heads/<branch>` (`set_upstream=false`); `create_repo_pr` truyền `--head` tường minh và tách fork/upstream; `build_pr_dossier` xác định từ evidence + permit; `FilesCommitBar` bỏ Ship bằng `Enter`, refresh theo digest nội dung & có preview diff. | PR body khớp evidence; push/PR thiếu permit fail-closed; không rò credential sang URL push khác. |
| **T3.5** | `workbenches/research/src/{domain/claim.rs, verifiers/alce.rs}`, `synthesis_audit.rs`, `grounded_report.rs` | Giữ trần `L1Cited` cho `alce_lexical_signal_v1` và vòng tự sửa Half-ULP 1 lượt (`update_with_one_retry`); bổ sung bảng/log kiểm toán `claim_level_transitions` khi nâng/hạ cấp groundings. | Điểm lexical 0.95 giữ `L1Cited`; mọi chuyển cấp đều có vết kiểm toán. |
| **T3.6** | `research_schema.sql`, `workbenches/research/src/{repository/, services/pdf_extract.rs}`, `application/research/{sources,synthesis_audit}.rs`, `useSidebarLifecycle.ts` | Nối `research_studies` & `study_id` xuyên toàn bộ repository Rust, RPC và hybrid search (nâng cấp DB cũ luôn `ensure_column` trước `CREATE INDEX`); di trú 1 lần từ `localStorage` của `useSidebarLifecycle.ts`; triển khai `pdf_extract.rs` giải nén `/FlateDecode` bằng `flate2` có sẵn. | Study A không rò Study B; PDF text vs PDF scan phân loại chính xác. |
| **T3.7** | `contracts/src/execution/notebook.rs`, `integrations/src/notebook/driver.rs`, `workbenches/research/router.tsx`, `shared_capabilities_client.ts`, `ArtifactsWorkbenchPane.tsx`, `ArtifactInspector.tsx`, `CompareToParentChart.tsx`, `SynthesisStudioForm.tsx` | Khóa Artifact theo `(artifact_id, version, digest)` kiểu hóa (xóa `Promise<any[]>`, bỏ key bằng `path`, thêm epoch guard cho `onSaveAnnotation` và list generation guard); hỗ trợ định dạng thực nghiệm **Reactive Pure-Python `.py` DAG** làm chuẩn ưu tiên cho Agent trên `NotebookDriverPort` bên cạnh nhập/xuất `.ipynb`; nối `v1.experiment.submit` và `v1.datasets.curate_from_runs` (consent + `corpus_evaluator_registry`); bỏ thanh 2px giả ở `CompareToParentChart`; gom tiêu đề `Synthesis & Handoff` lặp và không hỏi Worktree quá sớm. | Mở `v2` khi mới nhất là `v4` khớp 100% từ mọi lối vào; thực nghiệm `.py` DAG chạy lại tất định 100% không dính hidden state. |
| **T3.8** | `canvas_layout.ts`, `AppWorkspaceShell.tsx` (tách `useShellMorph.ts`), `BotsRoomPage.tsx`, `SovereignStagePanel.tsx`, `StudioLayoutStore.ts` | Cho phép companion Proof tab chéo miền (`Calm 1-Col ↔ 40/60 Split`, tự thu Rail trái `< 960px`, 1 thanh hành động 4 cụm); xóa `'dock'` khỏi type `SovereignStagePanel`; thống nhất split Stage + `StudioHandoffRouter` Step-In cho `/bots` và `/studio`; chuyển layout state sang `StudioLayoutStore.ts`. | Mở Stage/Diff/PDF từ Copilot hoặc Step-In từ `/bots` giữ nguyên mạch làm việc; test 2-Surface xanh. |
| **T3.9** | `UnifiedComposer.tsx`, `BotRoomComposer.tsx` (**xóa**), `ConversationMessageRow.tsx`, `TaskAnchorBanner.tsx`, `ModelRow.tsx`, `AgentActionCard.tsx`, `DownSidebar.tsx`, `watchdog.rs` | Gộp tính năng vào `UnifiedComposer.tsx` và xóa `BotRoomComposer.tsx`; bỏ cổng `session.nativeHarnessId`; thay regex `contextBudget` bằng catalog thật; gộp trace vào `AgentActionCard`; reset `setContextReceipt(null)` khi đổi run trong `DownSidebar` và gắn trường `context_receipt` có kiểu vào `SupervisionRunRecord`. | 0 import `BotRoomComposer`; đổi run không dính receipt cũ; steer chạy đều mọi mode. |
| **T3.10** | `artifactTypes.ts`, `SovereignStagePanel.tsx`, `McpAppSandboxFrame.tsx`, `StageCodeViewWithEdit.tsx`, `StageContext.tsx` (tách `useStageCompare.ts`) | Giữ inline fenced block song song `publish_artifact`; thêm "Open in Stage" 1 chạm cho Markdown/Code dài; giữ Grounded Pills tương tác trong Stage; thay `<pre>` compare bằng colored `ArtifactDiffView` (`vA ↔ vB`); bọc widget MCP/ACP qua `UiSurfaceEnvelope` -> `McpAppSandboxFrame`; inline ảnh study an toàn; kiểm đủ 4 `SpatialSelectionAdapter`. | Diff màu `v1 ↔ v3`, pill tương tác, MCP sandbox frame và Mermaid offline xanh smoke test. |
| **T3.11** | `RightSidebar.tsx`, `workbenchRegistry.ts`, `workbenches/registry.tsx`, `StageRegistry.ts`, `workbenchResources.tsx`, `AppTopBar.tsx`, `AppStatusBar.tsx`, `inspectorLoaders.ts` | Hợp nhất 4 registry về **1 `workbenchRegistry.ts` SSOT** + `DomainLabelAdapter`; thêm Back/Forward thật ở `AppTopBar`; sửa nhãn `Custos CPU / RAM` vs `Device GPU` ở `AppStatusBar`; sửa `inspectorLoaders` Library không nuốt lỗi RPC về `[]`. | 1 registry SSOT; Research/Copilot ẩn nhãn Git/Worktree; Library hiện lỗi rõ khi RPC hỏng. |
| **T3.12** | `application/governance.rs`, `app/dashboard/page.tsx`, `BotsRoomPage.tsx`, `GovernanceContext.tsx`, `src/studio/{events/studioBus.ts, prefsStore.ts}` | Nối `/dashboard` vào 1 projection phân trang từ `governance.rs` (bỏ vòng lặp 25 RPC + `120s` `setInterval`); nối `/bots` vào `GovernanceContext`; nối toàn bộ sự kiện sang `studioBus.ts` + SSE theo topic (dẹp bão `custos:workspace-mutated`); gom toàn bộ `localStorage.` vào `prefsStore.ts` (`custos.prefs.v2`). | `/dashboard` `<= 2` RPC, 0 polling nền; `CustomEvent` giảm `<= 25`. |

### 13.6. Wave 4 — Tách 22 bảng Core DB, Hoàn tất `WorkbenchDataPod`, Khóa `xtask`, Envelope Relay, `AgentBlueprint` & Personal Brokers

| ID | File / Chủ sở hữu chính | Yêu cầu kiến trúc & refactor | Tiêu chí nghiệm thu |
|---|---|---|---|
| **T4.1** | `platform/storage/migrations/0001..0076`, `connection/workbench.rs`, `workbenches/{assistant,coding,research,quant}/`, `api/builder.rs` | Di trú idempotent (backup trước) **22 bảng domain/add-on** khỏi Core `store.db` (`102 → 80`, hướng tới `~40`) sang `wb_coding.sqlite` (3 bảng), `wb_research.sqlite` (8 bảng), `continuity.sqlite` (9 bảng), `fleet.sqlite` (2 bảng); đồng thời hoàn tất triển khai trait **`WorkbenchDataPod`** (`activate`, `hibernate`, `footprint`, `reclaim_rebuildable_indexes`, `resolve_capsule`) cho đủ cả `Research`, `Quant` và `Assistant` tương xứng với `CodingSymbolPod`. | Profile chỉ bật Copilot tạo `0` file `wb_*.sqlite`, `continuity.sqlite`, `fleet.sqlite`, `oos_vault/`; ngủ đông Pod vẫn đọc nguyên vẹn `HandoffCapsule` trong `blackboard_artifacts`. |
| **T4.2** | `xtask/src/{main.rs, anti_cosmetic.rs}`, `apps/daemon/src/bootstrap/reaper.rs` | Khóa vĩnh viễn trong `xtask`: trần bảng Core `<= 80` + cấm prefix domain mới trong Core migration; cấm hồi sinh `BotRoomComposer.tsx` hoặc `"governed-agent-runtime"`; hạ trần `new CustomEvent('custos:` xuống `<= 25`; kiểm `uninstall(purge_data=true)` sạch byte và idle reaper 10 phút thu hồi RAM/VRAM. | Test âm tính bắt được mọi vi phạm boundary và ratchet. |
| **T4.3** | `workbenches/assistant/migrations/assistant_schema.sql`, `application/assistant/{outbox,outbox_dispatch,outbox_reconcile}.rs`, `DraftsPane.tsx`, `OutboxPane.tsx` | Bổ sung `parent_draft_id` cho `assistant_drafts` (`v1 ↔ v2` diff trước duyệt); nối hoàn chỉnh UI đối soát `uncertain` với `v1.assistant.outbox.reconcile` (cấm thoát `uncertain` nếu thiếu evidence record). | Sửa draft sau duyệt yêu cầu duyệt lại; không thể resend mù `uncertain`. |
| **T4.4** | `platform/contracts/src/authority/blueprint.rs`, `application/{personas/, packs/, integrations/automation.rs}`, `application/continuity/{capsule_builder,secret_gate_runtime}.rs`, `relay_client.rs`, `apps/cloud/src/{relay/store,webhook/mod}.rs` | Nối `AgentBlueprint` (`plan/apply` cắt lethal trifecta + Runbook Presets) vào đường thực thi thật; đóng trọn refactor Continuity/Relay (`capsule_builder` 1 snapshot + per-path diff + fail-closed, `AllowlistWithPermit` kiểm SQLite, `relay_client` `wss://` + envelope mã hóa chuẩn mở `age`/`XChaCha20-Poly1305` + Ed25519 dừng phình `CSTB` + CSPRNG mask, cloud relay/webhook lưu bền TTL, xử lý dứt điểm `apps/mobile/native/core/continuity/*`). | Blueprint trifecta không cổng bị chặn; relay chỉ thấy bản mã chuẩn; marker ngoài scope không lọt capsule. |
| **T4.5** | `platform/integrations/Cargo.toml`, `apps/daemon/Cargo.toml`, `safemlx/backend.rs`, `platform/integrations/src/host/` | Thêm opt-in separate-process Personal Brokers (Calendar, Mail Drafts, Scoped Folders, Isolated Browser — spawn tại `platform/integrations`, không trong `application/`; tắt = 0 TCC prompt, output `LocalOnly`, ghi ngoài qua Outbox+Permit); hoàn thiện LAN `PAIR` và nối feature `safemlx`/`mlx` trên macOS Apple Silicon (sau duyệt dependency riêng). | Broker tắt = 0 tiến trình; `LocalOnly` không lọt cloud; `local-inference-mlx` biên dịch sạch khi bật. |

---

<a id="delta-tests"></a>

## 14. 36 Ca đối chiếu hành vi chuẩn Delta (`D01–D36`)

Mỗi `D` là một ca nghiệm thu hành vi người dùng cuối và agent (cột Gói là gói tích hợp chủ trì tại Mục 15):

| ID | Gói | Hành vi cần đối chiếu | Bài nghiệm thu bắt buộc cho Custos |
|---|---|---|---|
| D01 | H04 | Thread trống hoặc nhiều project | Thêm hai repo và một study. Mỗi thao tác có đích rõ. Tách repo vẫn đọc được lịch sử theo quyền. |
| D02 | H04 | Thread gắn hội thoại và thay đổi chưa commit | Mở lại từ CLI và Desktop sau restart, cùng turn và đúng version. Thread là góc nhìn trên Session, Task và binding hiện hữu. |
| D03 | H04 | Điều hướng agent đang chạy, sửa và gửi lại tin cũ | Chỉ thị tới đúng attempt. Sửa tin cũ tạo nhánh mới, giữ receipt cũ. |
| D04 | H05 | Fork lồng nhau, giao việc sang thread khác | Tạo từ một mốc bất kỳ, không tự nhận sửa đổi sau đó từ cha. Cho nhập lại phần đã chọn. |
| D05 | H05 | Revert cả conversation và worktree | Preview file bị ảnh hưởng, giữ chỉnh sửa tay, ghi sự kiện khôi phục mới. Cảnh báo thao tác đã gửi ra ngoài không thể tua ngược. |
| D06 | H04 | Ghim, tag, lọc, tìm toàn văn, archive và mở lại | Tìm theo repo, người, thời gian, nội dung và nguồn dòng. Không trả tiêu đề hay trích đoạn đã mất quyền. |
| D07 | H06 | Mention file, thư mục, thread, người, agent, terminal và model | Cho xem nguồn nào là liên kết và nguồn nào thật sự được đưa vào prompt. |
| D08 | H04 | Deep link đến tin nhắn, vùng chọn, file hoặc commit | Đi từ link đến đúng bản, quay lại đúng vị trí. Link đơn thuần không cấp quyền. |
| D09 | H03 | Worktree quản lý riêng, checkout đang dùng hoặc Git worktree có sẵn | Hai candidate từ cùng base chạy đồng thời, không đổi staging gốc. Báo xung đột khi dùng chung checkout. |
| D10 | H05 | DeltaDB theo dõi từng thao tác | Hai người cùng sửa offline và nối lại theo thứ tự ngược. Nội dung hội tụ, lịch sử giữ nguồn gốc từng thao tác có thể quan sát. |
| D11 | H05 | File tree, rename, move, delete, file mới và Git | Di chuyển và sửa đồng thời giữ identity. Xung đột xóa với sửa, trùng tên, khác hoa thường và binary hiện cả hai bản. |
| D12 | H05 | Agent Blame và truy ngược thread | Từ dòng sang turn, ngược lại tới bản cũ và bản mới. Qua squash hoặc rebase chỉ gắn khi có bằng chứng. Không rõ tác nhân thì ghi không rõ. |
| D13 | H07 | Comment trên chat, file, diff, ảnh và reply | Gom nhiều góp ý gửi một lượt, trả lời riêng từng góp ý, tách một góp ý ra fork. Dòng đã xóa vẫn mở được bản gốc. |
| D14 | H07 | Changes theo upstream, commit cuối, turn cuối, turn cũ và commit cụ thể | So cùng dữ liệu từ Desktop và CLI. Bổ sung từ lần review gần nhất và so hai candidate. Đánh dấu đã xem khác với đã duyệt. |
| D15 | H07 | Review thread, hướng dẫn xem thay đổi, approve hoặc yêu cầu sửa | Gắn verdict vào snapshot. Khi reviewer sửa thêm, thao tác lấy thay đổi chỉ nhận snapshot đã nộp. |
| D16 | H07 | Merge nhánh con, chọn worktree, xử lý xung đột và đưa về Git | Hiện base, source, target và conflict. Tách Apply, commit, push và PR. Hiện trạng thái PR có nguồn và thời điểm. |
| D17 | H08 | Subagent Worker, Scout, Reviewer và vai trò tùy chỉnh | Kiểm quyền thực của shell, giới hạn đồng thời, mô hình và ngân sách. Xem, điều hướng và hủy từng con. |
| D18 | H06 | Model và provider (hosted, subscription, API key, local, helper, compaction) | Đổi model không mất nội dung đã ghim. Auto-title, tóm tắt, embedding và fallback tuân cùng chính sách dữ liệu với lượt chính. |
| D19 | H08 | ACP, Claude Code, Codex và agent ngoài | Đổi harness, hiển thị phần context quan sát được, phần ẩn (`unknown`), cách cấp quyền và mức hỗ trợ hủy tiến trình thật. |
| D20 | H08 | Terminal trong hội thoại và nhiều tiến trình nền | Chọn đúng repo và host. Người xem output không tự có quyền nhập lệnh. Reconnect phân biệt process còn sống và log lịch sử. |
| D21 | H08 | Monitor một lần hoặc lặp và tiếp tục khi lệnh kết thúc | Job build hoàn tất kích hoạt đúng một lần tiếp tục, không cần user nhắc. Máy ngủ không tạo hàng loạt lần chạy bù. |
| D22 | H03 | Chuẩn bị checkout, setup, liên kết file local và môi trường song song | Hiện script trước lần tin cậy đầu tiên, phân biệt file chỉ có ở host, tách port và cache theo workload. |
| D23 | H11 | Personal và Cloud / Remote GPU Runner | Chuyển lượt tiếp theo sang máy khác, hiển thị dependency thiếu. Máy offline giữ draft, không tự đổi đích. |
| D24 | H10 | Cộng tác trực tiếp (share, cursor, follow, draft, mention) | Mời reviewer chỉ đọc ba hunk, đồng tác giả được sửa tài liệu. Không rò phần còn lại qua tìm kiếm, blame hoặc link. |
| D25 | H12 | Web và điện thoại, Inbox, deep link và thông báo | Mở notification đúng vị trí, review trên máy hẹp. Tách quyền xem, yêu cầu agent và điều khiển máy. Push mặc định chỉ báo có cập nhật. |
| D26 | H12 | Widget, HTML/MCP artifact, attachment và browser tab | Xem cạnh chat (`40/60`), toàn trang (`zen`), nguồn và phiên bản cũ. Preview nội dung không tin cậy trong `McpAppSandboxFrame` không có quyền host, mạng hoặc token mặc định. |
| D27 | H08 | Skills cá nhân, theo project, gọi trực tiếp và merge | Xem nguồn, phiên bản và phạm vi. Skill là hướng dẫn, không tự mở quyền. |
| D28 | H08 | MCP, tìm tool và quản lý kết nối | Kiểm quyền và đích dữ liệu từng tool. Server lỗi không làm mất khả năng đọc lịch sử. |
| D29 | H08 | Extensions thử nghiệm thêm lệnh và xét tool trước khi chạy | Thử một extension chặn tool. Cho phép cài theo phiên bản, tắt và rollback. Extension không thể vượt quyết định `TrustedKernel`. |
| D30 | H12 | CLI tìm và hỏi thread cũ, blame, archive, export | Điều khiển headless qua cùng Local API và kiểm quyền như UI. Trả lỗi có cấu trúc khi thiếu quyền. |
| D31 | H08 | Plugin / session agent ngoài (ACP, Claude Code, Codex) | Nhập session, subagent và sửa đổi offline, nhận lại hoạt động chung. Nhập lại không nhân đôi. Có preview trước sync. |
| D32 | H12 | Settings, keymap, ngôn ngữ | Theme `Warm Paper / Warm Obsidian`, font prose/code/UI, palette, chuột phải, split, resize, xem Markdown và nguồn, tìm trong panel. Tách preference máy và tài khoản. |
| D33 | H02 | Sandbox và permissions | Xem quyền thực tế từng host, từ chối khi không đáp ứng. Thêm thành viên không tự mở rộng quyền cho lệnh hiện tại. |
| D34 | H06 | Usage, giới hạn chi tiêu và tình trạng provider | Nhiều account, quota còn lại, chi phí ước lượng và thực trả tách riêng. Dữ liệu thiếu hiện `—`, không hiện thành `0`. |
| D35 | H09 | Quyền riêng tư, retention và xóa | Hiện bản sao đang ở đâu, ai có thể đọc, thời hạn, dữ liệu còn trong backup, xóa thiết bị khác gì xóa host. |
| D36 | H12 | Release notes, onboarding, import, trợ giúp trong app | Import chỉ tạo dữ liệu có nguồn. Trợ giúp local đọc capability bản cài. Cập nhật không làm mất profile hoặc tự mở kết nối. |

---

<a id="packages"></a>

## 15. 14 Gói tích hợp xuyên tầng (`H01–H14`) và 5 Hợp đồng mở rộng

| Gói và wave | Phụ thuộc | Phạm vi & thứ tự tích hợp xuyên tầng | Điều kiện đóng (gắn `D`, `G`, `T`) |
|---|---|---|---|
| H01 · -1 | T-1.1 | Từ `system` → `profile_backup` → writer & repository từng workbench. Chốt barrier nhất quán, scrub secret/grant/outbox/job và restore vào profile mới. | Thử DB cũ, CAS thiếu, hết đĩa, path traversal, symlink, digest sai, restore ngắt giữa chừng; không hồi sinh quyền hay tự mở mạng. |
| H02 · 0 và 1A | T0.8, T1.1–T1.6 | Vá `capsule_builder`, `path_policy` (dangling symlink), `CUSTOS_IPC_TOKEN` (daemon + Desktop + SDK), 1 `HostSandboxSpec` cho 5 launcher, `SecretGate`, L7 `CredentialInjectingToolProxy` và `MethodSpec`/`MobileScopePolicy`. | Marker ngoài scope không xuất hiện trong byte gửi/audit/metadata; lỗi scan không biến thành rỗng; grant thu hồi giữa chừng chặn ngay (**G01, D33**). |
| H03 · 1A | H01, H02 | `ShadowGit`, `workspace_write_lock`, setup, `T4WorktreeCoordinator` và vòng đời worktree (hỗ trợ `.git` file). | Hai agent và editor ngoài cùng đổi; giữ staged/unstaged/untracked/rename; setup cần permit; không tạo worktree cho task không đụng repo (**G02, G03, D09, D22**). |
| H04 · 1B | H01, T1.7, T1.7b | Dùng `sessions`, `task`, `run` và `UnifiedTurnEngine`. Thread là góc nhìn trên Session/Task/binding theo project, workspace và revision. | Thread rỗng, hai repo, đổi tab, sửa tin cũ, steer đúng attempt và mở từ thiết bị khác; mất quyền repo B phải mất cả kết quả tìm kiếm B (**D01–D03, D06, D08**). |
| H05 · 1B và 3A | H03, H04 | Dựng lịch sử thao tác từ `turn_committer`, file snapshots, `causal_blame` và journal; nối `Yrs/Yjs` tách biệt cho tài liệu đồng sửa; fork từ mốc cha bất biến, rewind tạo thay đổi bù. | Dữ liệu đảo thứ tự, trùng, mất mạng, compact, undo, Unicode/IME và file ngoài; không tự đảo ngược hiệu ứng đã gửi (**G04, D04, D05, D10–D12**). |
| H06 · 1B | H02, H04, T1.8–T1.11 | Nối `ContextCompiler`, `EpochCheckpointCompactor`, `SecretRedactor` và `ContextReceipt` cho model, native, ACP/CLI harness và fallback; đo payload lọc ngay ở adapter. | Đổi model giữa turn, timeout trước/sau send, hết quota, đổi quyền; không dùng cache chéo scope (**D07, D18, D34**). |
| H07 · 3A | H05, H06, T3.1–T3.4 | `review.subthread`, `reviews`, `review_anchor`, `artifact_versions`, `git_projection`, `GitShipIntent` và GitHub adapter tách bạch khỏi Git chung. | 3 hunk trên 2 file + 1 file cấm; diff stale, comment mất anchor, crash sau `update-ref` trước receipt; push đúng OID, PR tường minh `--head` (**G05–G07, D13–D16**). |
| H08 · 1C và 1D | H02, H04, H06, T1.12–T1.17 | CLI, ACP & Tier-1 harness adapters, worker, `GraphRuntime`, 7 primitive Harness Bus, `OptimizationEvaluator` và watchdog chủ động. | Steer/hủy khi tool đang chờ, runner rớt mạng, job xong lúc UI tắt, monitor trùng; tách quyền đọc output và nhập lệnh (**D17, D19–D21, D27–D29, D31**). |
| H09 · 3 | H01, H02, H05 | `continuity.export/inspect/resume`, devices, grants, keys/epochs và pairing; tách gói review tối thiểu khỏi replica đầy đủ. | Hai thiết bị, một khách, thu hồi khi offline; thiết bị cũ không tải được bản mới; xóa theo retention cả cache/index (**D35**). |
| H10 · 3 | H07, H09 | Nối auth, sync tài liệu, `relay_client` (`wss://` E2E envelope chuẩn mở), `apps/cloud` (lưu bền TTL), và webhook/polling Git provider. | Hai host trực tiếp và qua relay, đổi relay, restart relay, replay, revoke, sai tenant; relay không đọc được payload (**G08, D24**). |
| H11 · 3 | H08, H09 | `keeper`, `custos-worker`, Remote Compute (`ExecutionTargetPort`) và scheduling: đầu vào tối thiểu, ngân sách, lease, heartbeat và generation. | Laptop ngủ, runner mất heartbeat, runner cũ quay lại, timeout sau hiệu ứng; xóa vùng làm việc và secret sau kết thúc (**D23**). |
| H12 · 3B và 3C | H07, H08, T3.5–T3.12 (H10–H11 cho remote) | Hội tụ toàn bộ UI/UX 3 Phòng Mục 12 qua SDK, `workbenchRegistry` SSOT, `studioBus`, `prefsStore`, Reactive `.py` DAG, Mobile LAN SSE và lựa chọn hạ tầng theo capability. | Kiểm đủ 4 workbench, light/dark, chuột/phím, offline, lỗi permission, resume và 6 agent; deep link mất quyền không lộ preview cũ (**G09, G11, D25–D26, D30, D32, D36**). |
| H13 · 4 | H01, H09, T4.1–T4.3 | Tách 22 bảng Core DB (`102 → 80`), hoàn tất `WorkbenchDataPod` cho 4 Pod và chứng minh đổi máy/bucket/provider Git + quay về local; driver DB thay thế chỉ bật sau bộ kiểm tương đương. | Xuất → nhập → xuất lại trên host khác khớp dữ liệu logic; host cũ bị fence; ngủ đông Pod không vỡ `HandoffCapsule` (**G10**). |
| H14 · 4 | H10–H13, T2.1–T2.8, T4.4–T4.5 | Khóa `xtask`, đo tải Mục 11, audit đủ 4 workbench (gồm Quant `PreTradeFirewall`/`oos_vault/`), `AgentBlueprint`, Personal Brokers và chạy trọn bộ cổng phát hành Mục 16. | Tắt toàn bộ dịch vụ ngoài vẫn mở đủ profile; công bố ma trận tính năng, chi phí kinh tế thực, RPO và RTO thực đo (**G12**). |

### Chuỗi phụ thuộc tối thiểu giữa các gói tích hợp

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

### Năm hợp đồng bắt buộc trước khi mở rộng thêm tính năng

1. **Hợp đồng RPC:** Mọi phương thức phải khai báo đầy đủ trong [methods.rs](../../sdk/protocol/src/local_api/methods.rs) và [method_specs.rs](../../sdk/protocol/src/local_api/method_specs.rs) (phân loại `Read` / `Mutation`, chính sách `MobileScopePolicy`, yêu cầu auth, mã lỗi có cấu trúc và compatibility test với typed client); cấm mở đường vòng qua route tổng quát.
2. **Hợp đồng Ghi bền:** Kiểm tra actor đã xác thực, `scope_id`, `expected_revision`, `command_id` và `payload_digest`; trùng khóa nhưng khác payload trả conflict; cùng file DB đi trong 1 transaction, khác kho đi qua durable intent + reconcile; sự kiện lặp không bao giờ gây hiệu ứng lần hai.
3. **Hợp đồng DB thay thế:** Chạy cùng bộ fixture kiểm atomicity, isolation 2 writer, uniqueness, cursor, pagination, migration, đứt kết nối sau commit, retention và export/restore trên cả SQLite lẫn backend ứng viên; cấm để lọt cú pháp SQL riêng vào tầng domain.
4. **Hợp đồng Bằng chứng:** Ghi đủ input revision, `run_id`, `attempt_id`, `scope_id`, revision của verifier, digest của artifact và kết luận; tài liệu/widget không tin cậy chỉ mở trong sandbox; claim thiếu bằng chứng giữ nguyên trạng thái chưa xác minh; dữ liệu Quant `oos_vault/` cấm tham gia chia sẻ hay huấn luyện RFT tự động.
5. **Hợp đồng Tương tác:** Từ bất kỳ tin nhắn nào đều mở được đúng phiên bản artifact, bôi chọn vùng, hỏi tiếp (`Ask Why`), so bản (`vA ↔ vB`), đề xuất, duyệt rồi quay lại đúng vị trí; phím `Enter` và menu ngữ cảnh gọi chung command; `Shift+F10` mở menu, `Escape` đóng lớp gần nhất và trả focus, sự kiện nền không cướp focus; hiển thị đạt chuẩn trên `1024 / 1280 / 1440 px` và zoom `200%`.

---

<a id="release"></a>

## 16. Cổng kiểm chứng và tiêu chuẩn phát hành

### 16.1. Bộ lệnh kiểm chứng bắt buộc

```bash
# Cổng kiến trúc, phân tầng bắc cầu, trần <= 600 LOC & tính hợp lệ của các Domain Pack
cargo run -p xtask -- check-boundaries
cargo run -p xtask -- validate-packs

# Cổng biên dịch (gồm cả lite Zero-Footprint profile), format, clippy & toàn bộ test Rust
cargo check -p custos-daemon --no-default-features --features lite --offline
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --offline -- -D warnings
cargo test --workspace --offline

# Cổng Desktop UI, Mobile UI & bộ kiểm thử kiến trúc bề mặt
npm --prefix apps/desktop/ui run build
node --test tests/desktop/canvas-smoke.mjs tests/desktop/model-catalog-smoke.mjs tests/desktop/stage-architecture.test.mjs xtask/scripts/checks-smoke.mjs
npm --prefix apps/mobile/ui run build && npm --prefix apps/mobile/ui test
git diff --check
```

### 16.2. Ma trận 6 cổng nghiệm thu phát hành và danh mục hoãn chủ đích

| Cổng nghiệm thu | Bằng chứng bắt buộc trước khi đóng |
|---|---|
| **1. Local Sovereignty** | Khởi chạy trên cả profile trắng lẫn profile nâng cấp từ bản cũ khi ngắt hoàn toàn mạng Internet; tạo và phục hồi bản sao lưu; kiểm scratch repo bẩn trước/sau; `0` kết nối ra ngoài trái phép. |
| **2. Cộng tác & Lịch sử Delta** | Trace kiểm chứng 2 thiết bị sửa song song, rẽ nhánh `fork`, giải quyết xung đột, thu hồi quyền khi offline và đứt kết nối relay; bảng đối chiếu trọn vẹn `D01..D36`. |
| **3. Toàn vẹn Dữ liệu & Phục hồi** | Biên bản đối chiếu logic trước/sau export–restore, xác nhận `0` marker ngoài phạm vi, `0` grant/permit/outbox/cron job tự sống lại sau restore, cùng kịch bản mất khóa và rollback. |
| **4. Runtime, Bảo mật & Kinh tế học** | Trace khép kín `intent → blueprint check → permit → sandboxed attempt → clean-tree evidence → receipt`, kèm retry, cancel, watchdog auto-pause và báo cáo `OptimizationEvaluator`; `0` secret trong log/prompt/PR. |
| **5. Giao diện & Khả năng truy cập** | Desktop build, toàn bộ smoke tests xanh, kiểm tra thực tế bằng cả chuột và bàn phím trên 3 Phòng (`Work · Team · Supervision`) và cả 4 Workbench, Mobile LAN SSE, ảnh đối chiếu `Warm Paper` & `Warm Obsidian` ở `1024–1440 px`. |
| **6. Phát hành** | Toàn bộ lệnh ở Mục 16.1 thoát mã `0`; công bố minh bạch danh sách test bỏ qua kèm lý do, giới hạn hiện hành, hướng dẫn rollback và ma trận khả năng thực tế của từng adapter/provider. |

**Danh mục hoãn có chủ đích (chỉ mở khi có quyết định sản phẩm và duyệt dependency riêng):** tự sinh mã `ts-rs` kèm `contracts.lock`; Win32 `CreateJobObjectW` FFI (`windows-sys`); gói npm `mermaid` đầy đủ hoặc `lopdf` nếu nhu cầu vượt quá bộ renderer SVG offline và bộ giải nén `flate2` thuần Rust hiện có; adapter đặt lệnh tiền thật kết nối sàn giao dịch / broker (chỉ xét sau khi toàn bộ tường lửa Quant ở Wave 2 vận hành ổn định).
