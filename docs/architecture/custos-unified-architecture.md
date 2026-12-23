# Custos SADE · Kiến trúc hợp nhất từ Kernel đến Studio

> Chuẩn đích cho đợt refactor. Baseline là nhánh `vi`, commit `9b57aef0` cùng các thay đổi cục bộ từ đợt vá trước. [Custos.md](../../Custos.md) giữ vai trò đặc tả gốc. [Catalog codebase](../development/codebase-architecture.md) chỉ vị trí triển khai.

**Vòng lặp sản phẩm:** mở một đối tượng → giao việc với ngữ cảnh có nguồn → xem phần thay đổi → kiểm chứng → tiếp tục trên đúng phiên bản đã chọn. Kết quả mỗi lượt có thể là một câu trả lời ngắn, câu hỏi cần quyết định, artifact có thể mở, hoặc kết quả kiểm có scope rõ. Phần việc trước commit sống trên máy người dùng và dùng được cả khi project chưa có Git remote. Các mục 8–11 cụ thể hóa vòng lặp này và định nghĩa dữ liệu riêng của từng workbench.

[Kiến trúc tổng thể](#1-quyết-định-kiến-trúc) · [Baseline source](#2-baseline--code-nào-làm-được-đến-đâu) · [Desktop](#6-ux-desktop--bố-cục-sáu-vùng) · [Context](#8-context-là-giao-diện-làm-việc-của-con-người-và-agent) · [Checkpoint và worktree](#9-trước-git--checkpoint-cục-bộ-và-nhiều-worktree-có-kiểm-soát) · [Artifact và dữ liệu 4 miền](#10-artifact-là-đối-tượng-làm-việc-và-kết-quả-bàn-giao)

## 1. Quyết định kiến trúc

Custos là Studio local-first để giao việc cho agent, cùng xem xét kết quả và kiểm chứng trước khi chấp nhận hoặc thực hiện một hành động có hậu quả. Đơn vị xuyên suốt sản phẩm là **Workspace → Task → Run → Artifact → Evidence**. Session lưu đối thoại. Permit ràng buộc quyền theo hành động. Outbox lưu ý định gửi hiệu ứng và kết quả đối soát. Ba loại bản ghi phụ trợ này có vòng đời riêng.

1. **Một daemon cho mỗi profile.** Desktop, CLI, Mobile và agent API dùng chung use case và chính sách. Lệnh kiểm bundle ngoại tuyến có thể chạy trong CLI với đầu vào bất biến. Studio không truy cập DB trực tiếp.
2. **Core SQLite sở hữu trạng thái vận hành.** Dữ liệu nghiệp vụ thuộc từng workbench. CAS lưu payload theo nội dung. Git lưu snapshot và xuất provenance có chủ đích. Mỗi hệ có vòng đời và quy trình đối soát riêng.
3. **Engine sở hữu thẩm quyền và phán quyết.** Workbench cung cấp semantics, criteria và verifier đặc thù. Chỉ Engine kết luận tiêu chí nào đạt trên phiên bản cụ thể; con người thực hiện quyết định chấp nhận, Ship hoặc phê duyệt hành động theo policy.
4. **Bốn workbench, ba phòng.** Copilot, Coding, Research, Quant sở hữu công việc miền. Work là nơi làm việc, Team là nơi giao việc, Supervision là nơi kiểm tra vận hành. Bots giữ vị trí trong Team và có thể được gọi từ vật đang mở.
5. **Bốn góc nhìn về một đối tượng.** Sidebar trái điều hướng. Canvas mở đối tượng để làm việc. Sidebar phải chứa công cụ theo đối tượng. Panel dưới xem log của một run có scope. Shell giữ các thao tác toàn cục.
6. **Một ranh giới triển khai cho mỗi quyết định.** Trạng thái hữu hạn dùng enum và transition. Loại bất biến dùng value object. Trait dành cho I/O, provider, verifier hoặc chính sách thực sự cần hoán đổi. Bắt đầu với cấu trúc crate đang có.

### Sơ đồ chính · Từ thao tác người dùng đến đầu ra đã kiểm

Mũi tên trong sơ đồ biểu diễn luồng dữ liệu hoặc lời gọi ở runtime. Quy tắc Cargo nằm ngay dưới sơ đồ.

```mermaid
flowchart LR
  Human(("Người dùng"))
  Agent["Agent ngoài và CI<br/>quyền theo capability"]
  Remote["Optional Cloud<br/>relay · push · wake"]
  subgraph Client["Bề mặt sử dụng"]
    direction TB
    Top["Top bar · điều hướng · bố cục · thông báo"]
    Left["Trái · Project / Repo / Checkout"]
    Canvas["Canvas · Work / Team / Supervision"]
    Right["Phải · đối tượng và công cụ"]
    Bottom["Dưới · log của run đã chọn"]
    Status["Status · Usage / System resources"]
    Other["CLI · Mobile · MCP theo quyền"]
    Shell["Desktop scope + typed client"]
    Top --> Shell
    Left --> Shell
    Canvas --> Shell
    Right --> Shell
    Bottom --> Shell
    Status --> Shell
  end
  subgraph Host["Daemon · một profile"]
    direction TB
    Gateway["Local API · xác thực · admission"]
    UseCase["Use cases · scope · composition"]
    Projects["Read projections · snapshot + cursor"]
    Gateway --> UseCase
    Projects --> Gateway
  end
  subgraph Core["Platform · quyền và thực thi"]
    direction TB
    Kernel["Task · Run · Authority · Completion Gate"]
    Context["Context compiler · receipt · steering"]
    Worker["ModelPort / AgentRuntimePort / ComputePort"]
    Effect["Outbox claim · dispatch · reconcile"]
    Judge["Typed verifiers · evidence · verdict"]
    Kernel --> Context --> Worker
    Worker --> Judge --> Kernel
    Kernel --> Effect
  end
  subgraph Packs["Workbench · semantics của miền"]
    direction TB
    A["Copilot · draft · theo dõi gửi"]
    C["Coding · file · diff · test"]
    R["Research · source · claim · experiment"]
    Q["Quant · dataset · sweep · risk"]
    Port["DomainPack · typed domain use cases"]
    Port --- A
    Port --- C
    Port --- R
    Port --- Q
  end
  subgraph Persistence["Dữ liệu cục bộ"]
    direction TB
    DB[("Core SQLite WAL<br/>state · admission · durable effect records")]
    Domain[("Domain SQLite<br/>record nghiệp vụ")]
    CAS[("Artifact / CAS<br/>payload và version")]
    Vault[("Holdout · vùng dữ liệu riêng")]
  end
  subgraph Export["Git · projection"]
    direction TB
    TA["A · Turn snapshots"]
    TB["B · Frozen attempts"]
    TC["C · Ship commit + attestation"]
    Verify["CLI / CI · kiểm độc lập theo trust policy"]
    TC --> Verify
  end
  Human --> Top
  Human --> Canvas
  Human --> Other
  Agent --> Other
  Other --> Gateway
  Shell --> Gateway
  Other -. pairing .-> Remote
  UseCase --> Kernel
  UseCase --> Port
  Port --> Judge
  Port --> Domain
  Kernel --> DB
  Effect --> DB
  Worker --> CAS
  Judge --> CAS
  DB --> Projects
  Domain --> Projects
  CAS --> Projects
  Judge -->|lệnh Quant riêng sau phê duyệt| Vault
  UseCase --> TA
  UseCase --> TB
  Effect --> TC
```

### Phụ thuộc code và chủ sở hữu

| Vùng | Quyết định | Vị trí |
|---|---|---|
| Contracts | Kiểu dữ liệu, port, event và bất biến thuần. Async trait và stream trung lập runtime được phép; dependency production giữ ngoài Tokio và I/O. Continuity Core sở hữu primitives thuần cho bundle, epoch, quyền thiết bị. | [platform/contracts](../../platform/contracts/Cargo.toml), [platform/continuity-core](../../platform/continuity-core/Cargo.toml) |
| Shared spine | Engine gọi port. Storage và Integrations triển khai port. Không cho Engine phụ thuộc runtime vào app hoặc pack. Tránh tạo thêm bản canonical thứ hai cho sự kiện model. | [engine](../../platform/engine/Cargo.toml), [storage](../../platform/storage/Cargo.toml), [integrations](../../platform/integrations/Cargo.toml) |
| Workbench | Pack cắm qua hợp đồng contribution. Mỗi miền có service, dữ liệu, UI của mình. Handoff dùng IDs và lineage. Coding hiện phụ thuộc Integrations, Research phụ thuộc Protocol; chỉ rút vào port hoặc adapter khi sửa luồng liên quan. | [DomainPack](../../platform/contracts/src/contributions/pack.rs), [Coding manifest](../../workbenches/coding/Cargo.toml), [Research manifest](../../workbenches/research/Cargo.toml) |
| Host | Daemon dựng dependency, auth, dispatch, jobs và recovery. Cloud giữ vai trò relay tùy chọn. Xem từng adapter thực tế để xác nhận mức hỗ trợ, hạ khả năng theo profile khi dependency thiếu. | [daemon bootstrap](../../apps/daemon/src/bootstrap/mod.rs), [cloud](../../apps/cloud/Cargo.toml) |
| Wire và client | Protocol giữ method spec và DTO. SDK giữ transport, request ID, retry và mapping. Desktop native giữ cửa sổ, lifecycle và capability native. Mobile đi qua dịch vụ đã ghép cặp. MCP công bố allowlist riêng và tránh suy quyền từ tên tool. | [method specs](../../sdk/protocol/src/local_api/method_specs.rs), [SDK](../../sdk/client-rust/Cargo.toml), [Desktop native](../../apps/desktop/native/Cargo.toml), [Mobile](../../apps/mobile/native/core/domain/MobileModels.ts) |

### Đường thực thi chung

Trong source, `TaskRuntime` đi từ `dispatch_run` đến `execute_registered`, rồi chọn `execute_model_turn` hoặc `execute_native_turn`. Thiết kế đích giữ ID và trace xuyên đường này, kể cả khi gọi local inference hoặc compute từ xa. Worker khai rõ execution lane, quyền và coverage. Model routing dùng account, model và transport thực đã chạy. Tách policy chọn model khỏi codec và credential resolver. Các luồng OAuth còn trong code hiện tại cần quyết định sản phẩm riêng, có migration và capability tương ứng nếu thay đổi. [Dispatch](../../platform/engine/src/orchestration/task_runtime/execution/mod.rs), [runner](../../platform/engine/src/orchestration/task_runtime/execution/runner.rs), [model router](../../platform/integrations/src/models/routing/router/provider.rs)

| Trách nhiệm | Chủ sở hữu và kết quả |
|---|---|
| Planner và scheduler | Engine biến Task contract thành work có scope, budget và cancellation. Boss/Bots tạo yêu cầu giao việc qua application. Parent Task giữ links tới việc con, cả hai có phán quyết riêng. |
| Workspace, PTY và notebook | Platform sở hữu vòng đời tiến trình, workspace registry và attachment. Pack sở hữu use case miền và UI. PTY reattach theo ID phiên và checkout. Notebook output gắn cell revision, kernel và run. |
| Compute | Engine giữ admission, job identity và vòng đời. Adapter khai thiết bị, nguồn số đo, trạng thái mất kết nối và phép retry. Artifact đầu ra từ compute đi qua đăng ký phiên bản và provenance. |
| Packs và capabilities | Daemon compose pack theo profile. Registry và manifest công bố capability, availability và quyền. UI lười tải contribution khi mở, vẫn giữ deep link ở trạng thái unavailable nếu pack tắt hoặc thiếu. |
| Continuity | Mobile dùng device pairing và scoped host commands. Snapshot/resume nhận đúng epoch và workspace. Cloud phát relay event hoặc wake cho adapter host nếu cấu hình, với policy tuổi thọ và loại payload. |

## 2. Baseline · Code nào làm được đến đâu

Khảo sát phủ 19 thành viên Cargo và các bề mặt Desktop, Mobile, CLI, Cloud ở mức topology. Đối chiếu chi tiết theo các đường gọi có ảnh hưởng đến kiến trúc bằng CodeGraph, manifest, migration và call site. Repository có 2.475 tệp được Git theo dõi ở thời điểm đọc. Bảng dưới là kết luận từ source, chưa phải kết quả kiểm thử runtime hay chứng nhận từng dòng.

| Luồng | Source hiện có | Việc cần đóng trước khi công bố |
|---|---|---|
| Admission | Handler phân lớp method, tính fingerprint, ghi pending, dedupe/replay và settle quanh dispatch. Nhánh thiếu SQLite bỏ qua ghi ledger. Method spec có ngoại lệ cho terminal stream. | Phân lớp durable command, ephemeral control và read. Với durable command, thiếu store phải trả lỗi trước dispatch. Gắn scope actor/profile thực vào admission/replay; tab hoặc namespace không thay scope. [Admission](../../apps/daemon/src/api/admission.rs), [ledger](../../platform/storage/src/repositories/command_ledger.rs), [method specs](../../sdk/protocol/src/local_api/method_specs.rs) |
| Authority và Outbox | Local patch đã truyền lỗi khi issue/consume permit. Assistant MCP còn đường mint rồi fallback; cần kiểm tra từng nhánh và đặc biệt luồng cấp khi thiếu grant. Schema phép grant hiện có ràng buộc riêng. | Một quyết định permit bền vững cho mỗi hiệu ứng được quản. Xác định policy rõ cho hành động hợp lệ không cần grant và lỗi ghi receipt. Dùng lại các chuyển trạng thái hiện có sau kiểm kê. [PermitIssuer](../../platform/engine/src/authority/permits.rs), [authority storage](../../platform/storage/src/repositories/authority.rs), [MCP dispatch](../../apps/daemon/src/application/assistant/outbox_dispatch.rs) |
| Evidence | TrustedKernel có Verify và Complete. Completion Gate kiểm claim, criterion, version và phạm vi Task. Các bảng bằng chứng cũ đã bị bỏ trong migration 0069. | Chốt owner cho bản ghi evidence hiện hành, provenance và retention trước khi thêm bảng. Tạo attestation xuất ở boundary riêng. [TrustedKernel](../../platform/engine/src/task/trusted.rs), [completion](../../platform/engine/src/task/completion.rs), [0069](../../platform/storage/migrations/0069_drop_legacy_tables.sql) |
| SQLite và CAS | Writer lock, WAL reader pool, UnitOfWork, repository theo entity, storage per workbench, CAS và artifact lineage đều có. | Vẽ đường transaction thật. Kết quả admission, claim hiệu ứng, Git cập nhật ref và ghi file có các điểm lỗi riêng. Đo mức chờ reader pool từ bản vá trước khi nâng giới hạn. [connection](../../platform/storage/src/connection/mod.rs), [UnitOfWork](../../platform/storage/src/transactions/unit_of_work.rs), [artifact lineage](../../platform/storage/migrations/0060_sovereign_scope_blackboard_and_cas.sql) |
| Git | Track A/B và provenance Track C có code. A ghi `summary` vào commit message và note; ghi note có thể lỗi độc lập. B chụp cây vào ref. Ship tạo commit rồi ghi note và nhận metadata từ request. Có adapter merge-tree. | Dùng snapshot identity và allowlist payload. Chứng minh đường Verify → Ship và khả năng khôi phục nửa chừng. Chính sách replace/ref update phải được kiểm từ use case. [Turn committer](../../apps/daemon/src/application/turn_committer.rs), [Ship](../../apps/daemon/src/application/git_projection.rs), [Git adapter](../../platform/integrations/src/filesystem/workspace/shadow_git.rs) |
| Boundary contract | Tại HEAD, inference nhận `tokio::sync::mpsc::Receiver`. Working tree chuyển sang `EventReceiver` dùng `futures` và bridge tại Integrations. Tokio còn cho dev/test. | Wave 1 giữ đường mới và khóa dependency production bằng `xtask`. Kiểm phép hủy stream và thứ tự sự kiện trên adapter. [Contracts manifest](../../platform/contracts/Cargo.toml), [EventReceiver](../../platform/contracts/src/inference/stream.rs), [bridge](../../platform/integrations/src/models/contracts/stream_bridge.rs) |
| Candidate Race | Dispatch phân nhánh theo candidate ID. Candidate thiếu binding có thể dùng base workspace, lỗi resolve trả path `.` ở bước chuẩn bị oracle, và trạng thái test mặc định được suy từ kết quả run khi thiếu test command. | Chuẩn hóa cấp worktree riêng hoặc lane read-only trước dispatch. Oracle dùng subject cụ thể và `not_run` tường minh. Rank chỉ trên kết quả verifier có thể so sánh. [Candidate Race](../../platform/engine/src/orchestration/task_runtime/execution/candidate_race.rs) |
| Artifact publish | Tool ghi CAS rồi resolve scope từ run/task metadata. Current path dùng `artifact_path` để đọc lineage, mặc định rỗng nếu lỗi và ghi lineage trước bản ghi version. Stage UI đã có renderer registry và lineage view. | Resolve scope và kiểm quyền trước ghi. Cấp version theo Artifact ID có scope trong giao dịch canonical, cập nhật lineage và pin với cùng tính nhất quán. [Publish](../../apps/daemon/src/tool_executor/publish_artifact.rs), [Stage Registry](../../apps/desktop/ui/src/components/stage/StageRegistry.ts) |
| Context parity | Model lane gom session history, recall và tool observations. `execute_model_turn` nối repo map và `domain_context_overlay` vào `system_prompt`. Nhánh `harness.execute_turn` trong native runner dựng `ContextPack` rỗng. | Wave 4 giữ policy pin riêng, gửi dữ liệu động qua vùng context có nguồn và trust label, rồi ghi phần input thực nhận theo khả năng adapter. [Model runner](../../platform/engine/src/orchestration/task_runtime/execution/model.rs), [native runner](../../platform/engine/src/orchestration/task_runtime/execution/native.rs) |
| Context và Delta | Compiler, epoch compactor, live projection có giới hạn output. Có subthread host, spatial adapters, review lens, file rewind và numeric grounding. | Định nghĩa versioned context receipt, canonical turn ancestry và scope sidecar. Kiểm từng entrypoint trước khi hứa auto-spill hoặc replay xuyên provider. [Compiler](../../platform/engine/src/context/compiler.rs), [compactor](../../platform/engine/src/context/epoch_compactor.rs), [live projection](../../platform/engine/src/orchestration/live.rs), [rewind](../../apps/daemon/src/application/session_rewind.rs) |
| Research | PassageAnchor và synthesis handoff tạo Task cho Coding. Kết quả handoff giữ task IDs ổn định và nêu `reconciliation_state`; proposal đổi giữa tạo task và settle trả `proposal_changed` để yêu cầu review mà không làm mất ID task đã tạo. Schema thí nghiệm và freeze có các primitive riêng. | Handoff phải ghim đúng phiên bản source, claim và attempt. Track B chỉ được đánh dấu Frozen sau khi manifest, payload và hồ sơ attempt khớp. [Claim](../../workbenches/research/src/domain/claim.rs), [synthesis](../../workbenches/research/src/services/synthesis.rs) |
| Quant | Sweep chỉ xếp hạng trên train/validation; holdout chưa được đánh giá hoặc trả về. Pinned validation evaluation kiểm digest candidate, train/validation OHLCV input và split trước khi chạy lại; holdout bytes không tham gia digest. RPC có typed client và Cockpit. Chưa có study-family/trial ledger bền vững hay holdout permit. PIT và fenced ledger có migration riêng. | Ưu tiên P0 vì chưa có đường holdout được quản trị và trial coverage theo study family. Tiếp tục tách vault/input, lưu manifest và evaluation ledger, rồi khóa winner và cấp quyền riêng trước mọi lần đọc holdout. [Sweep](../../workbenches/quant/src/services/sweep.rs), [Quant RPC](../../apps/daemon/src/application/quant/backtest.rs), [PIT migration](../../workbenches/quant/migrations/0045_quant_pit_universe_and_fenced_ledger.sql) |
| Studio | Shell dựng panel trái/phải/dưới inline. Down Sidebar đọc gần nhất theo profile và giữ một log target. Quota patch giới hạn độ đồng thời, trả coverage cho giới hạn 2.500 run. | Chọn bằng identity scope. Panel dưới dùng một luồng log; Supervision giữ hàng đợi. Tách cache quota và local usage theo độ tươi; timestamp nguồn và GPU scope hiển thị rõ. [Shell](../../apps/desktop/ui/src/components/shell/AppWorkspaceShell.tsx), [Run Logs](../../apps/desktop/ui/src/components/shell/DownSidebar.tsx), [usage](../../apps/daemon/src/application/providers/usage.rs) |

## 3. Chủ sở hữu dữ liệu và đường ghi

```mermaid
erDiagram
  WORKSPACE ||--o{ TASK : binds
  WORKSPACE ||--o{ SESSION : scopes
  SESSION ||--o{ TURN : contains
  TURN o|--o{ TURN : parent_of
  TASK ||--o{ RUN : attempts
  TURN o|--o{ RUN : starts
  RUN ||--o{ ARTIFACT_VERSION : produces
  ARTIFACT_VERSION ||--o{ EVIDENCE : supports
  TASK ||--o{ EVIDENCE : evaluates
  RUN ||--o{ EFFECT_INTENT : requests
  EFFECT_INTENT ||--o| PERMIT : authorizes
  EFFECT_INTENT ||--o| EFFECT_RECEIPT : resolves
  ARTIFACT_VERSION ||--o{ LINEAGE_EDGE : derived_from
```

ERD mô tả quan hệ đích. Một phiên Copilot dùng scope global/profile khi hợp đồng cho phép. Workspace là bắt buộc cho thao tác có đường dẫn hoặc tiến trình. Các edge phụ thuộc nhiều nguồn dùng bản ghi lineage kiểu hóa, có phiên bản ở cả hai đầu.

| Dữ liệu | Nguồn sự thật và quy ước |
|---|---|
| Project, Repo, Checkout | Project gom repo theo nhu cầu điều hướng. Repo đại diện kho. Checkout là đường dẫn vật lý daemon quản lý, định danh vận hành bằng `workspace_id`. UI được phép đổi tên hiển thị, tuyệt đối giữ ID và scope khi đối chiếu. |
| Task và Run | Task ghim contract revision và criteria. Run ghim Task revision, scope, actor, inputs, requested/actual model và assurance. Re-run tạo Run mới. WorkerRun và step span là chi tiết thực thi, có sequence và identity riêng. |
| Session và Turn | Session giữ scope và active tip. Turn append-only có parent và provenance. Draft composer thuộc session/scope. Fork giữ prefix qua tham chiếu. Xóa một nhánh thực hiện theo chính sách retention, giữ audit và revision cần thiết. |
| Artifact và Evidence | Artifact version lưu media type, schema, content digest, owner, provenance, access scope. Evidence ghim kind, subject, source versions, criterion, policy/verifier revision, outcome và lý do. Một kết quả hiển thị giữ (run, artifact version, criterion) cùng nhau để tránh gắn nhầm. |
| Domain DB | Copilot giữ draft/note domain. Coding giữ metadata nghiệp vụ, review và references. Research giữ source, claim, notebook và experiment metadata. Quant giữ market dataset metadata, strategy, sweep trials và risk/order records. Read model tổng hợp bằng port và ID. |
| CAS | Ghi và xác nhận payload trước khi commit con trỏ. Giữ pin theo referenced versions, active runs, export và retention. GC theo reachability với grace period. Thiếu blob hiển thị thiếu dữ liệu có thể truy hồi. Mọi read kiểm access theo owner trước khi lấy bytes. |
| Projection | Supervision, log, notification, quota và status được dựng từ nguồn tương ứng. Snapshot có cursor, local state chỉ phục hồi UI. Stream mất khoảng sự kiện phải tải snapshot lại; client bỏ phản hồi lệch scope hoặc revision. |
| Git và Secret Store | Git giữ phần xuất đã qua schema và chính sách công bố. Secret store giữ credentials/khóa. CAS, SQLite, Git và Cloud có backup, retention, export policy riêng. |

### Command, Permit, Outbox và recovery

```mermaid
sequenceDiagram
  actor User as Người dùng
  participant API as Daemon admission
  participant DB as Core SQLite
  participant K as Engine
  participant X as Adapter
  User->>API: Command với ID ổn định và scope
  API->>DB: Kiểm admission và replay
  API->>K: Resolve actor, target, policy, revision
  K->>DB: Tx ghi quyết định hoặc intent chờ duyệt
  User->>API: Approve đúng payload và phiên bản
  API->>K: Kiểm policy và hiệu lực permit
  K->>DB: Tx dùng permit và claim hiệu ứng
  K->>X: Dispatch với effect ID
  alt Có kết quả xác định
    X-->>K: Receipt hoặc lỗi đã xác nhận
    K->>DB: Tx đóng hiệu ứng và cập nhật trạng thái
  else Mất kết nối hoặc lỗi sau dispatch
    K->>DB: Giữ Uncertain và thông tin đối soát
  end
  DB-->>API: Projection từ trạng thái đã lưu
  API-->>User: Snapshot và sự kiện có cursor
```

- **Một transaction theo thay đổi bất biến.** Các ghi cần commit cùng nhau nằm trong một file Core DB. Tx admission cho trạng thái lệnh, Tx claim cho permit và intent, Tx settle cho kết quả quan sát được. Với state thuần cục bộ có thể gộp admission và kết quả cùng giao dịch khi cùng owner. Việc gọi mạng, chạy Git, ghi CAS và cập nhật domain DB đi qua ranh giới riêng. SQLite WAL không đảm bảo atomic across attached DB files khi host crash. [SQLite ATTACH](https://www.sqlite.org/lang_attach.html)
- **Permit giữ quyết định cụ thể.** Ràng buộc effect kind, actor, scope, target, payload digest, revision, expiry và phép sử dụng. Cấp/tiêu thụ thất bại thì trả trạng thái có lý do. Với hiệu ứng nằm ngoài khả năng quan sát của Custos, dùng assurance rõ như provider-governed hoặc observe-only.
- **Outbox theo dõi vòng đời**, với lớp kết quả đã xác nhận, thất bại xác định và chưa thể đối soát. Lưu receipt ID và adapter identity. Sau crash, tra trạng thái theo effect ID hoặc công cụ đối soát có sẵn của adapter. Giữ `Uncertain` nếu kết quả chưa biết; thao tác lại cần chính sách kiểm tra riêng.
- **Thông báo và projection theo dữ liệu đã commit.** Event tạm trong stream phục vụ trải nghiệm thời gian thực với nhãn phù hợp. Sự kiện đổi kết quả Task, approval và xuất bản chỉ được công bố như trạng thái bền vững sau commit.
- **Migration có đường quay lại.** Thêm trường mới dạng additive, đọc được cả hai đời DTO, backfill record có thể chứng minh scope, ghi dấu trạng thái chưa xác định cho dữ liệu cũ, đo parity trước khi xóa cột hoặc route. Khôi phục project bằng backup phù hợp từng store.

### Hợp đồng API cho UI và CLI

| Contract | Dữ liệu tối thiểu |
|---|---|
| `Command` | Method version, `command_id`, authenticated actor, scope và target revision. Daemon resolve actor từ principal, dùng cùng kết quả admission khi gọi từ mọi client. |
| `RunScope` | Profile, `workspace_id` hoặc global scope được phép, `session_id`/`task_id` khi có, `run_id` khi inspect. Query log lấy scope từ binding đã xác minh, request list cần filter server-side khi mở ở Workspace. |
| `ResourceKey` | Workbench, resource kind, entity ID, artifact/revision, scope. Key chạy qua router, tab, Right Sidebar, context menu và notification. |
| `ProjectionPage` | Items, scope, snapshot revision/cursor, timestamp, coverage và lỗi theo nguồn nếu partial. Đọc dữ liệu cũ kèm compat flag; mở link cũ resolve lại quyền và version ở daemon. |
| `VerificationSummary` | Result theo từng criterion, subject version, danh sách evidence, signer/policy khi có, lý do không đủ dữ liệu. Các field mới additive trước khi đổi mặc định CLI hoặc UI. |

Các tên trên là vai trò hợp đồng. Reuse DTO và types hiện hành qua adapter ở ingress trước khi quyết định tạo kiểu mới. Với thay đổi log scope, backfill `workspace_id` từ run relation có bằng chứng, đánh dấu record OTLP/external không xác lập được scope và giữ trong truy vấn Supervision phù hợp. Log panel tránh suy workspace từ tên model hoặc workbench.

## 4. Git · Ba đường ray, ba miền

| Track | Chủ đích | Hợp đồng đích |
|---|---|---|
| A · Session | Review theo turn và resume | Snapshot từ checkout/candidate đã resolve. Index tạm riêng cho mỗi thao tác. Ghi identity và con trỏ tới turn payload cục bộ. Ref cập nhật có expected tip. Ref và note thiếu phải thấy trong repair status. |
| B · Study / Attempt | Freeze kết quả có thể tái lập | Manifest ghim source/dataset/config/verifier/đầu ra. Freeze một revision có receipt. Cùng ID với byte khác báo conflict; chạy lại tạo attempt mới. |
| C · Ship | Phát hành một kết quả được duyệt | Resolve workspace và base tại daemon. Capture candidate, kiểm policy và chạy verifier trên snapshot đã ghim. Nếu ref đích đổi, merge có kiểm tra rồi chạy lại verifier trên cây mới. Sau duyệt, update ref theo expected tip và settle receipt. |

```mermaid
flowchart LR
  A["Checkout hoặc managed bare repo"] --> B["Capture tree từ tập input cho phép"]
  B --> C["Snapshot + base + scope đã ghim"]
  C --> D["Verifier chạy trong môi trường đã khai báo"]
  D --> E{"Kết quả đạt và ref đích còn khớp?"}
  E -->|Không đạt| R["Review findings theo artifact version"]
  E -->|Ref đã đổi| M["Tạo cây tích hợp và kiểm conflict"]
  M -->|Sạch| D
  M -->|Conflict| R
  E -->|Có| H["Người dùng duyệt đúng subject"]
  H --> S["Cập nhật ref với expected tip"]
  S --> V["Receipt + attestation + đối soát"]
```

- **Git là phần xuất có chọn lọc.** Timeline trước commit sinh checkpoint local trong Core SQLite và CAS theo Mục 9. Ref chỉ phục vụ snapshot Git có chủ đích. Note version mới dùng allowlist định danh, policy version và con trỏ payload. Commit message tự sinh cho private track dùng metadata giới hạn. Reader tương thích note cũ giữ nguồn gốc và trạng thái legacy. Rebuild chỉ phục hồi projection trong scope, có dry-run và backup trước thao tác ghi. Full backup cần SQLite và CAS.
- **Git merge-tree tạo tree object.** Dùng output và exit status theo Git, dựa trên version đã probe. Git có primitive expected-old ref update. Queue theo repo/ref giới hạn tranh chấp trong daemon; expected tip bắt xung đột với tiến trình ngoài. Khi cây tích hợp đổi, tạo verification subject mới. [git merge-tree](https://git-scm.com/docs/git-merge-tree), [git update-ref](https://git-scm.com/docs/git-update-ref)
- **Verifier có filesystem riêng và bằng chứng môi trường.** Materialize snapshot bằng adapter phù hợp cho từng OS. Kiểm loại entry, includes, submodule, LFS, quyền truy cập workspace gốc và provenance của build cache. Chỉ mở capability Ship đã kiểm chứng khi đường materialize và isolation có conformance cho platform đang chạy.
- **Coding verifier giữ base rubric và inputs được bảo vệ.** Mặc định ghim policy `.custos/**`, cấu hình CI/runner, `build.rs`, `conftest.py`, lockfile và manifest của các test nội tuyến. Thay đổi hợp lệ ở các vùng này đi qua một review riêng. Báo required tests đã chạy, skipped, missing và chưa đo. Chỉ báo đủ coverage khi có report từ runner tương ứng. Materialization kiểm rằng verifier không có pointer `.git` hay quyền truy cập Git metadata của checkout gốc.
- **Egress có quyết định riêng theo đích.** Dùng policy và scan phần dữ liệu được chọn trước khi gửi prompt/tool payload ra model API, chuyển sang compute, xuất Continuity hoặc Publish Git. `SecretGate` đã có wrapper ở Continuity, dùng nó như một primitive tối thiểu. Scope, quyền theo destination và kiểm chính payload gửi đi thuộc application. [SecretGate](../../platform/continuity-core/src/secret_gate.rs), [Continuity wrapper](../../apps/daemon/src/application/continuity/secret_gate_runtime.rs)
- **Attestation kiểm ngoại tuyến.** in-toto Statement v1 gắn subject bất biến và predicate có schema. Envelope ký qua thư viện thiết lập sẵn, khóa và trust policy thuộc bên kiểm. Tách trailer format, kiểm chữ ký, kiểm subject/payload, và kiểm policy. Có thể dùng tree làm subject trong bundle để tránh phụ thuộc vòng giữa digest attestation và commit mang trailer. Bundle công bố evidence cần thiết hoặc báo tài liệu thiếu. Git AI là adapter attribution tùy chọn, có chính sách riêng đối với notes. [in-toto Statement](https://github.com/in-toto/attestation/blob/main/spec/v1/statement.md), [Envelope](https://github.com/in-toto/attestation/blob/main/spec/v1/envelope.md), [Git AI data privacy](https://github.com/git-ai-project/git-ai/blob/main/data-privacy.md)

| Miền | Git giữ | CAS / DB giữ | Đường kiểm và bàn giao |
|---|---|---|---|
| Coding | Source, policy được version hóa, snapshot turn và clean commit. | Diff lớn, test logs, Turn payload, review và receipt. | Base + candidate tree + write-set + policy version. Verifier có test manifest theo runner, kiểm cả suite và coverage yêu cầu. UI Review gắn vào đúng revision. |
| Research | Recipe, notebook được chọn, manifest, snapshot Frozen. Managed bare là tùy chọn cho nghiên cứu không có repo. | Tài liệu, passage anchor đã resolve, dataset, outputs và checkpoint. | Draft → Provisional → Frozen sau khi xác nhận đủ input/output theo schema. Handoff tạo Coding Task qua IDs và artifact version, giữ Study thuộc Research. |
| Quant | Strategy DSL, portfolio/cost/risk config, dataset manifest và seal cho batch. | Dataset PIT, trial rows, ma trận returns, tearsheet và order risk. Holdout ở vùng riêng. | Split manifest ghim chronology, dataset revision và điều kiện purge/embargo. Sweep và PBO/DSR nhìn dữ liệu được phép. Holdout đánh giá một subject đã khóa, ghi lần đánh giá theo study family. Shadow và live tách quyền, mode và UI. |
| Copilot | Export tài liệu nếu người dùng chọn và liên kết workspace. | Draft, note, nguồn, approval, Outbox và receipt. | Nháp là nội dung làm việc. Dispatch phụ thuộc đúng bản nháp đã duyệt; sửa payload tạo yêu cầu duyệt mới. |

Các thông số như 1.000 trials, cỡ batch, phí, warm-up, ngưỡng PBO/DSR, công thức effective trials và kích thước embargo thuộc recipe/version. Khi thiếu dữ liệu hoặc tập ứng viên chưa đủ, UI hiển thị `insufficient data` cùng phạm vi thay vì chấm kết quả mặc định. Báo cáo validation phải ghi rõ đây là tập được dùng để chọn ứng viên. Holdout chỉ công bố kết quả và coverage theo quyền, bao gồm cách xử lý khi run thất bại trước hoặc sau khi đã mở vault.

## 5. Delta · Ngữ cảnh, nhánh và review

Delta cung cấp mẫu tương tác để nối đối thoại, file và review ở cùng vị trí công việc. Custos giữ trạng thái vận hành bằng Core SQLite, gắn provenance bằng version/CAS và dùng năm cơ chế dưới đây cho cả bốn workbench. [DeltaDB](https://zed.dev/blog/introducing-deltadb), [Delta Threads](https://delta.dev/docs/agents/threads)

| Cơ chế | Hợp đồng đích | Nơi tiếp tục |
|---|---|---|
| Context có nguồn và compaction xác định | A là policy pin có phiên bản. B là nguồn dẫn có quyền và kết quả âm đã được ghi nhận. C là dialogue/tool results đã chuẩn hóa. D là dữ liệu opaque theo provider. E là subthread scope. Compiler ghi receipt gồm input refs, policy revision, phần bị cắt, tokenizer/budget và lý do. Compaction cơ học thay phần trùng bằng ref bền vững. | [compiler](../../platform/engine/src/context/compiler.rs), [epoch compactor](../../platform/engine/src/context/epoch_compactor.rs), [context contracts](../../platform/contracts/src/context/context.rs) |
| Fork / Rewind | Fork từ turn cụ thể, dùng chung prefix, tạo tip mới. Kết quả âm đính kèm theo evidence và quyền của người tạo. Rewind hội thoại và revert file là hai action riêng; file đi qua preview, kiểm phiên bản hiện tại và receipt. | [file rewind](../../apps/daemon/src/application/session_rewind.rs), [journal](../../platform/engine/src/conversation/journal.rs) |
| Một SubthreadHost | Dùng selector phiên bản cho CodeRange, ResearchClaim, FigurePin, QuantMetric, AssistantDraft, ArtifactSpan. `Ask Why` mở ngữ cảnh cô lập, có ghi nhận khi cần lưu hoặc pin. `Queue Note` xếp lệnh steer theo turn boundary và hiện Queued / Delivered / Rejected. Promote tạo reference được duyệt. | [host](../../apps/desktop/ui/src/components/common/SubthreadHostContext.tsx), [spatial adapters](../../apps/desktop/ui/src/architecture/spatialSelection.ts), [subthread use cases](../../apps/daemon/src/application/review_subthread.rs) |
| Review theo turn và Proof Card | Review mở diff theo cặp snapshot và nhóm đơn vị review. Cùng một card hiển thị nguồn, phiên bản, criterion, verdict và phần chưa có evidence. Numeric grounding gắn unit, source version và phương pháp làm tròn; đánh giá theo tolerance đã khai báo. | [TurnReviewLens](../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/TurnReviewLensBar.tsx), [grounding](../../platform/contracts/src/evidence/grounding.rs) |
| Notes dạng con trỏ | Cho phép export provenance metadata theo quyền. Turn payload và opaque sidecar dùng local CAS theo retention. Import tạo preview scope và chỉ nhập phiên bản đã xác thực phù hợp. | [Turn committer](../../apps/daemon/src/application/turn_committer.rs), [Git rebuild](../../apps/daemon/src/application/git_rebuild.rs) |

**Ngân sách context.** Dùng các mốc 8 KiB cho spill và 400 token cho một negative summary làm giá trị khởi đầu để đo. Giữ policy pin đầy đủ trong ngân sách đã cấp, báo lỗi nếu cấu hình khiến pin vượt context, áp preview theo byte/line budget và UTF-8, ghi `payload unavailable` nếu ghi hoặc đọc CAS thất bại. Nhà cung cấp sở hữu định dạng dữ liệu opaque; chỉ truyền lại khi adapter xác nhận đúng credential/session, provider/model/protocol và trạng thái turn. Khi chuyển model, chọn điểm an toàn với tool-call state đầy đủ. Cache hit là phép đo từ provider hoặc adapter có hỗ trợ.

## 6. UX Desktop · Bố cục sáu vùng

```mermaid
flowchart TB
  top["← → · Project / mục đang làm · Workbench · Trái / Dưới / Phải · Chuông · Tìm"]
  subgraph body["Workspace"]
    direction LR
    left["Trái<br/>Project → Repo → Checkout"]
    subgraph middle["Vùng làm việc"]
      direction TB
      canvas["Canvas · các đối tượng đang mở"]
      logs["Panel dưới · Run Logs của một run"]
      canvas ~~~ logs
    end
    right["Phải<br/>Files và công cụ theo đối tượng"]
    left ~~~ middle ~~~ right
  end
  status["Usage bên trái · CPU / RAM / GPU bên phải"]
  top ~~~ body ~~~ status
```

| Vùng | Việc của vùng | Hành vi chính |
|---|---|---|
| Top bar | Back/Forward, tên project và đối tượng, đổi workbench, kính lúp, nhóm trái/dưới/phải, chuông. | Ba nút layout cùng cụm bên phải, thứ tự trái → dưới → phải. Nhãn truy cập, tooltip, phím tắt và trạng thái nhấn. Chuông đưa tới bản ghi sự kiện bằng deep link đúng scope. |
| Trái | Project → Repo → Checkout, chuyển session và mục làm việc gần đây. | Mở workspace khôi phục selection hợp lệ. Thu gọn vẫn giữ rail. Cây Files chi tiết thuộc Sidebar phải; Project tree dùng cho điều hướng. |
| Canvas | Mở đối tượng có thể làm việc. | Tab là đối tượng có lifecycle, hỗ trợ preview, pin, split, dirty guard, keyboard focus và back/forward. Terminal là PTY trong canvas với tên phiên, path gọn và thao tác phiên; log là output runtime riêng. |
| Phải | Công cụ làm việc theo resource và workspace đã chọn. | Là sidebar inline, mở làm canvas đổi kích thước. Cho phép resize, giữ tab hợp lệ khi đổi workbench. Files dùng một implementation và một source; hành động dựa trên capability và role. Preview mở ngang ở Canvas. |
| Dưới | Tail log kỹ thuật của một Run. | Nút toggle giữa hai sidebar toggles. Mở trống nếu chưa có run đúng scope, có CTA mở chọn trong Supervision và nhận từ thao tác `Open Run Logs`. Giữ chiều cao vừa đọc, auto-follow có pause, lọc severity, copy và mở run inspector. URL Run Logs có scope riêng. Đổi run hoặc workspace hủy request cũ. Reconnect dùng lại global SSE, đọc bù theo cursor với giới hạn mỗi lượt và hiển thị khoảng trống chưa lấp. |
| Status | Usage, quota nhanh, đo tài nguyên host/process. | Trái có summary một dòng và popover nhiều account. Phải có CPU/RSS Custos và GPU theo loại số đo có thật. Chật thì gom bớt chip vào popover. Dùng nhãn device/process, timestamp và unavailable. |

| Workbench | Canvas mặc định | Sidebar phải, theo ngữ cảnh |
|---|---|---|
| Copilot | Conversation, Draft/Document khi mở, Outbox item khi xem. | Files nếu có workspace, nguồn đính kèm, Draft details hoặc receipt tùy đối tượng. Quản lý Outbox ở nơi có quyền thao tác. |
| Coding | Conversation, File, Diff, Terminal, Review. | Files, Changes, test/evidence phiên bản đang xem. PR/CI hiện theo kết nối và repo. |
| Research | Conversation, Paper/Source, Lab với notebook và experiment run, Synthesis. | Files cho repo/recipe, Sources/Passages khi xem tài liệu, Variables/Inputs khi ở Lab, Claims/Evidence khi review. |
| Quant | Strategy, Backtest/Tearsheet, Dataset, Order detail. | Files khi có workspace, Dataset version, Experiment config hoặc Risk phù hợp tài liệu đang xem. Holdout chưa mở chỉ hiện trạng thái và quyền. |

- **Điều phối có một nơi chính.** Team chứa Boss & Bots, cấu hình nhóm, assignment và công việc bàn giao. Supervision chứa Needs you, Running, Results to review, History, waterfall và trạng thái vận hành. Chuông giữ sự kiện cần chú ý hoặc đã hoàn tất có giá trị thông báo, dedupe theo entity/revision và đưa về nơi xử lý. Một run có nhiều điểm mở nhưng chỉ một owner cho log và một owner cho tác vụ phê duyệt.
- **Chuột có cùng nghĩa ở mọi workbench.** Click chọn hoặc preview; double click hoặc Pin giữ tab. Middle click đóng theo cùng dirty guard. Right click dùng command registry theo target, có Open, Open beside, Copy link/path, Show in sidebar, Ask Why hoặc Run Logs khi đủ dữ kiện. Kéo tab đổi group trong scope tương thích. Con trỏ resize có keyboard alternative. Context menu và shortcut dùng chung ID, policy và enabled reason.
- **Chrome dùng token theo vai trò.** Light theme dùng nền trung tính, phân panel bằng đường chia và độ tương phản, editor cần nền đọc lâu. Dark theme dùng Graphite với cùng token semantics. Viền cho cấu trúc, focus và selection có tương phản riêng. Layer nổi dành cho menu/popover/modal. Sans cho chrome, mono cho path, OID, shortcut, terminal và metric. Header các pane dùng cùng nhịp, layout inline có min-width, panel thấp nằm dưới canvas.
- **Trạng thái hiển thị có cùng schema.** Loading, empty, offline, stale, partial, error và có dữ liệu là các nhánh rõ. Empty chỉ khi query thành công. Status bar hiển thị stale sample có timestamp và nguồn. Khi đổi scope, xóa hoặc ngừng vẽ projection của scope trước ở view mới. Quyền còn phụ thuộc backend. [Chuẩn desktop của repo](../../.agents/rules/desktop_ui_architecture_standards.md), [VS Code layout reference](https://code.visualstudio.com/docs/configure/custom-layout)

| UI state | Quy tắc giữ và xóa |
|---|---|
| Window và layout | Lưu chiều rộng, chiều cao và phiên bản layout theo profile/window. Khi hẹp, giảm panel theo min-width, cho phép toggle bằng bàn phím. Canvas giữ đủ không gian mở đối tượng đang chọn. |
| Route và Canvas | Dùng một history cho tài nguyên và Back/Forward. Layout tree giữ group, tab, focus, preview và zoom. Restore dùng ResourceKey, giữ điểm mở hợp lệ và có fallback nếu pack hoặc entity mất. |
| AppContext và read models | Một nguồn `activeWorkspaceId` và session selection. Dữ liệu hiệu lực của tài nguyên đang mở lấy từ binding của tài nguyên. Di chuyển focus trong canvas cập nhật lens theo binding; đổi active workspace không âm thầm chuyển scope của terminal/agent đang chạy. |
| Inputs và editor | Draft giữ theo session hoặc editor document key. Save trả revision. Acknowledgement cũ chỉ dọn bản draft trùng revision đã gửi. View hiển thị trạng thái conflict và workflow recover. |
| Usage và quota | Usage local và mẫu quota remote có cache/timestamp riêng. Cache identity bao gồm credential generation; refresh được coalesce, lỗi probe giữ last-good theo account/generation kèm timestamp/source gốc và thời gian lỗi riêng. Period filter cần SQL coverage hoặc cảnh báo phạm vi. |

## 7. Refactor theo lát cắt có thể nghiệm thu

Mục 7 định nghĩa phạm vi kỹ thuật, owner và điều kiện hoàn tất của mỗi Wave. Mục 11 chọn hành trình đầu tiên để nghiệm thu xuyên qua các tầng trong cùng phạm vi.

| Wave | Owner và thay đổi | Điều kiện nghiệm thu |
|---|---|---|
| **0 · Chốt baseline** | Xác định base SHA và kiểm kê patch tracked/untracked theo owner. Đóng gói phần được chọn vào một commit hoặc một chuỗi commit đã rà soát. Ghi SHA của commit cuối làm mốc, có thể gắn tag để tiện tra cứu. Loại `.codegraph/`, output sinh tự động, bí mật và thay đổi ngoài phạm vi. Đo schema effective, API matrix, cold-start và hành trình bốn miền từ chính checkout mốc. | Một checkout sạch tái tạo đúng patch baseline, có báo cáo full gate và trạng thái các lỗi đã biết. Nhánh thực hiện P0 và Wave 1 bắt đầu từ mốc đã ghi. Mọi ảnh chụp và số liệu có build/profile. |
| **P0 · Quant holdout và Candidate Race** | Quant: loại holdout khỏi đầu vào sweep và mọi response, bao gồm `full_out` và PBO. Candidate Race: resolve workspace trước fan-out, dùng lease cho writer do runtime quản lý, và kiểm lại snapshot trước khi dùng verdict. Daemon mutation paths dùng thêm OS advisory lock theo checkout. Scope thiếu, base checkout writable, checkout trùng hoặc lỗi resolver bị từ chối; tiến trình ngoài protocol vẫn có thể thay file. Oracle chưa chạy trả `not_run`; chỉ xếp hạng khi có kết quả kiểm đạt và rubric phù hợp. | Thay riêng holdout giữ nguyên kết quả validation-only, kể cả metrics phụ. Race có binding sai dừng trước khi launch. Hai ứng viên hợp lệ chạy trên hai checkout khác nhau. Run thành công nhưng thiếu oracle cho winner rỗng. [Sweep](../../workbenches/quant/src/services/sweep.rs), [Candidate Race](../../platform/engine/src/orchestration/task_runtime/execution/candidate_race.rs), [daemon writer lock](../../apps/daemon/src/application/workspace_write_lock.rs) |
| **P0 · CAS pin integrity** | Reaper chỉ evict CAS khi đọc thành công toàn bộ pin sources; repository pin query trả lỗi nếu bất kỳ row nào hỏng. | Lỗi ở một pin source không chạy quota eviction trên bất kỳ CAS root nào. Query không âm thầm bỏ qua row. [Reaper](../../apps/daemon/src/bootstrap/reaper.rs), [legacy lineage pins](../../platform/storage/src/repositories/shared_capabilities/artifacts.rs), [spine pins](../../platform/storage/src/repositories/sovereign_spine.rs) |
| **1 · Immutable artifact append** | `platform/storage/src/repositories/artifact_versions_append.rs` phân bổ version và ghi `artifact_versions` cùng `artifact_lineage` trong một transaction core DB. Duplicate version không được cập nhật CAS hash. | Hai publish đồng thời nhận hai version tuần tự, lineage giữ đúng parent hash, và không có metadata được commit khi pin thất bại. CAS blob dư sau rollback có thể được thu gom sau. [Append repository](../../platform/storage/src/repositories/artifact_versions_append.rs), [version query repository](../../platform/storage/src/repositories/artifact_versions.rs), [publish](../../apps/daemon/src/tool_executor/publish_artifact.rs), [save version](../../apps/daemon/src/application/shared_capabilities/artifact_versions.rs) |
| **1 · Command, quyền và Evidence** | Daemon admission + engine authority + storage. Chốt mandatory storage, replay scope, permit và Outbox. Dùng chung policy theo principal đã xác thực. Ingress kiểm quyền trước replay, use case kiểm quyền trước đọc dữ liệu hoặc tạo hiệu ứng. Từ chối `approve`, `ship` và đọc holdout của agent ở mọi đường gọi. Phê duyệt của người dùng đi qua kênh độc lập và ghim đúng subject/payload. Chốt Evidence, lineage, artifact version và dependency production runtime-neutral. | Kiểm cả MCP, RPC, tool executor và đường delegate cho các thao tác thẩm quyền. Yêu cầu từ agent phải bị chặn ngay cả khi kết quả đã có trong ledger. Kênh người dùng hợp lệ vẫn chạy đúng scope. Crash giữa admit/claim/dispatch/settle có trạng thái quan sát được. Evidence của Wave 2 có đường ghi và đọc bền vững. |
| **2 · Snapshot và Ship** | Git adapter + daemon use case + Coding verifier. Resolve WorkspaceId, capture candidate, metadata allowlist, ref fencing, re-verify khi base đổi, receipt repair, CLI offline trust check. | OID đã review bằng OID được xuất. Hai run cùng base có thứ tự tích hợp, conflict quay về review. Bundle kiểm được từ checkout khác với đúng trust policy. Negative cases gồm thiếu note, thiếu evidence, sai scope và stale base. |
| **3 · Research/Quant data truth** | Research seal và handoff. Quant dựng vault và lệnh đánh giá riêng cho subject đã khóa, ghi trial ledger và holdout permit. Giới hạn lượt đánh giá, độ chi tiết phản hồi và quota theo study family. | Freeze giữ manifest đã chốt. Vault ghi được quyền và lần đánh giá của đúng subject. Missing blob có status rõ. Handoff mở đúng artifact/version ở Coding. |
| **4 · Context và review** | Engine compiler + journal + integrations codec + daemon subthread + UI host. Ghim context receipt, ancestry, anchor, steer ack, opaque scope, partial recovery. Chuyển repo map và domain context động vào vùng dữ liệu theo Mục 8. | Repo map, tool output và dữ liệu động giữ được trust label ở payload đã serialize. Fork giữ prefix. Đổi provider giữ opaque state đúng scope. Rewind preview khớp file revision. Ask Why/Queue Note giữ Task verdict hiện tại. |
| **5 · Studio và telemetry** | Shell + domain contribution + daemon read projection. Một nguồn selection, action registry, shared Files, log scope, bell routing, usage coverage/quota/metrics. | Chuyển workspace nhanh không hiện log cũ; layout trái/phải inline và panel dưới không chồng canvas. Test bằng chuột, keyboard, focus restore, light/dark, cửa sổ hẹp/rộng. |
| **6 · Parity và rollout** | CLI/Mobile/MCP/Cloud. Công bố capability grid từ chính sách Wave 1. Trả lỗi có mã, bước xử lý và correlation ID. Giữ trust label khi đưa các dữ liệu hợp lệ từ repo/tool qua adapter. | CLI, Desktop và Mobile có quyền trỏ về cùng entity/receipt. MCP opt-in theo allowlist đã kiểm. Gỡ API cũ sau parity và kiểm profile cũ. |

Sau Wave 0, hai hotfix P0 có thể chạy song song với Wave 1 khi tách được phạm vi sửa. Wave 2 dựa trên trạng thái effect, scope và evidence đã chốt trong Wave 1. Wave 4 dùng artifact identity từ Wave 1 và snapshot/domain revision từ Wave 2–3. Mỗi PR giữ dấu vết đường UI/CLI → daemon → repository/adapter và trạng thái migration.

### Checklist cho coding agent

1. Chọn một lát cắt trong bảng. Dùng CodeGraph đi từ entrypoint đến nơi đọc/ghi và quay lại DTO projection. Ghi file owner, cùng bảng nào được cập nhật, version nào được giữ và lỗi được trả ở đâu.
2. Giữ test dùng hành vi production hoặc fixture rõ ràng. Đối chiếu `cargo xtask check-boundaries`, Rust workspace checks, contract/e2e fixtures liên quan, desktop build và canvas smoke nếu sửa UI. Kiểm native/browser thủ công cho hành trình phụ thuộc PTY, OS sandbox, GPU hoặc focus.
3. Đo bằng dữ liệu thực đã được cấp quyền. Kiểm ít nhất các hành trình **Coding: Run → Diff → Verify → Ship**, **Research: Source → Claim → Freeze → Handoff**, **Quant: Sweep → Lock → Holdout → Tearsheet**, **Copilot: Draft → Approve → Dispatch → Receipt**. Mỗi hành trình có nhánh reload, cancel, lỗi I/O và đổi scope nếu áp dụng.
4. Giữ bằng chứng nghiệm thu theo trạng thái thiết kế, đã có source, đã nối production và đã kiểm. Dùng [Testing & Verification](../development/testing-and-verification.md) cho các lệnh hiện hành. Khi một wave thay đổi ranh giới, cập nhật đặc tả gốc, tài liệu topic và catalog trong cùng thay đổi.

## 8. Context là giao diện làm việc của con người và agent

### Đọc nghiên cứu tham chiếu vào đúng phần của Custos

| Tham chiếu | Hành vi đáng giữ | Quyết định cho Custos |
|---|---|---|
| **Delta** | Có thể đi từ thay đổi trong file đến cuộc trao đổi đã dẫn tới thay đổi, rồi hỏi tiếp tại đúng vị trí. DeltaDB đồng bộ edits và thread liên tục. | Giữ liên kết hai chiều Turn ↔ Snapshot ↔ Artifact version và review tại đúng chỗ. Custos dùng checkpoint cục bộ theo mốc có ý nghĩa và các thao tác có thể quan sát được. Trải nghiệm này hoạt động khi offline. [Delta & Git](https://delta.dev/docs/concepts/delta-and-git), [Delta Threads](https://delta.dev/docs/agents/threads) |
| **Orca** | Worktree là scope thực của phiên agent, editor và terminal. Lifecycle bao gồm tạo, mở lại và dọn dẹp. Bản source local tách chuẩn bị worktree và Git executor. | Giữ một controller reuse ở platform. Scope chốt trước khi chạy agent. Custos bổ sung lease writer, snapshot có thể kiểm lại và hàng đợi tích hợp theo ref. [Orca Worktrees](https://orca.dev/docs/model/worktrees), [Orca sessions](https://orca.dev/docs/model/agents-sessions) |
| **alphaXiv/OpenResearch** | Experiment tree có baseline, nhánh thử, command và commit đã chạy. Job holder có handle để đối soát sau restart. Trạng thái run và độ tươi kết nối là hai trục. | Dùng Study/Attempt của Research và runtime chung. Mất liên lạc chỉ đổi trạng thái quan sát. Một runner nhận snapshot và inputs phục vụ đúng attempt. [OpenResearch experiments](https://github.com/alphaXiv/OpenResearch/blob/main/arc/experiments.md) |
| **Open Science** | Provenance theo từng phiên bản artifact, có liên kết producer run, môi trường và cuộc trao đổi. Scope audit local tại `04b6481` có `ProvenancePanel.tsx` và Tauri `provenance.rs`. | Đặt Provenance trên đối tượng đang mở. Dùng ArtifactVersion + Run/Evidence của Custos cho lifecycle và gói xuất, giữ trạng thái thiếu dữ liệu ở từng trường. [Open Science](https://github.com/aipoch/open-science) |
| **QuantDinger** | Backtest công bố dataset coverage và execution assumptions. Snapshot local `e75f0cf` có `backtest_jobs.py` dùng chung đường chạy persisted job cho UI và Agent API. | Backtest UI và agent dùng cùng use case, khác quyền đọc. Kết quả hiện warm-up, phí, missings, run ID và cảnh báo có dữ liệu. Chặn promotion nếu thiếu các điều kiện của mode đích. [QuantDinger Backtest Center](https://github.com/OpenByteInc/QuantDinger/blob/main/docs/product/BACKTEST_CENTER.md) |

Orca và alphaXiv/OpenResearch được đối chiếu từ cây source local thiếu Git metadata và tài liệu upstream. Hai snapshot Open Science và QuantDinger có Git revision đọc được. Các mô hình trên cung cấp hành vi tham chiếu, còn tiêu chí “đã hoạt động trong Custos” phải có đường gọi và fixture riêng.

### Đầu vào chuẩn của một lượt

```mermaid
flowchart LR
  U["Người dùng chọn đoạn hoặc artifact version"] --> I["Intent + scope + success criteria"]
  I --> C["Context compiler<br/>resolve ID · revision · budget"]
  J["Journal · workspace snapshot · evidence"] --> C
  C --> P["Context receipt + phần input cần thiết"]
  P --> L["Local model"]
  P --> E["Egress gate"]
  E --> M["Model API được chọn"]
  P --> H["Harness<br/>quan sát theo capability"]
  L --> O["Kết quả và phần thay đổi"]
  M --> O
  H --> O
  O --> A["Artifact version / lời đáp / quyết định cần người"]
  A --> U
```

| Phần | Nội dung |
|---|---|
| **Luật cố định** | Policy pin chỉ biên dịch từ nguồn policy được xác thực và có version. Repo map, file contents, tool output, memory, và overlay có nguồn dữ liệu động mang nhãn `untrusted`. Các phần này nằm trong message/content block dành cho dữ liệu, có provenance và giới hạn. Adapter không nối các phần đó vào policy pin hoặc nâng chúng thành system instructions. Runtime kiểm quyền độc lập. [OWASP Prompt Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) |
| **Việc đang làm** | Intent, Task revision, tiêu chí hoàn thành, chính xác workspace/checkout, mode, deadline và ngân sách. Lệnh đang áp dụng được giữ ở vùng dễ thấy trong input. |
| **Ngữ cảnh của vật đang mở** | ID + version + đoạn chọn. Đọc phần cần thiết bằng resolver có scope. Không tự đính toàn bộ file, workspace hoặc hội thoại khi tab đổi. |
| **Sự kiện mới và bằng chứng** | Turn gần đây, thay đổi kể từ checkpoint, criteria còn thiếu, kết quả kiểm và negative finding có nguồn. Một kết quả âm cũ được đánh giá lại khi inputs hoặc policy đổi. |
| **Ngữ cảnh lấy theo nhu cầu** | Search snippets, passages, metric slices hoặc schema nhỏ trước. Khi cần, agent yêu cầu thêm phần cụ thể qua port. Không gian search bị giới hạn bởi quyền và phạm vi công việc. |
| **Dữ liệu provider tự quản** | Resume handle và transport-specific state có scope và expiry. Receipt ghi mức quan sát và phiên bản adapter. Khi không xem được input thực tế, UI hiện `Harness-managed context`. |

**Compiler có trình tự cố định.** Resolve → kiểm quyền/trust → ghim revision → chọn theo nhu cầu → dedupe → áp run budget → kiểm egress → ghi receipt của input thực được gửi. Dùng các nguồn hiệu lực ở vị trí quan trọng. Kết quả của *Lost in the Middle* từ các tác vụ retrieval/QA cho thấy vị trí thông tin có thể ảnh hưởng độ chính xác, nên Custos đo công thức chọn context theo từng loại nhiệm vụ. Compaction, memory và trợ lý con chỉ được bật khi benchmark cho thấy chất lượng, chi phí hoặc khả năng resume tốt hơn. [Liu et al.](https://aclanthology.org/2024.tacl-1.9/), [Anthropic context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)

Ranh giới block bảo toàn nguồn và vai trò trong payload. Kiểm fixture sau serialization cho từng adapter được công bố. Lane chỉ hỗ trợ chuỗi phẳng dùng chế độ quan sát phù hợp khi không biểu diễn được mức phân tách đã cam kết. Quyền thực thi và egress vẫn do backend kiểm trên đối tượng và action cụ thể.

**Ba nút điều khiển context là đủ ở bề mặt chính.** `Use selection` ghim anchor cho lượt kế tiếp. `Ask Why` mở nơi thảo luận quanh đúng đoạn hoặc số liệu. `Continue from here` tạo nhánh từ checkpoint xác định. Drawer Context chỉ mở khi cần để xem nguồn nào đã ghim, được bỏ qua hoặc cần quyền gửi. Pin do con người chọn, ledger sự thật và lời tóm tắt của model có nhãn khác nhau. Context panel chỉ hiển thị nguồn, chuẩn bị, output và activity có thể quan sát được.

### Một luồng giữa các loại runner

| Lane | Đầu vào và quyền | Kết quả thực tế |
|---|---|---|
| **Model API / local model** | Custos sở hữu loop, context compiler, tool catalog, budgets và validation trước tool call. Local và remote khác policy egress. | Text, proposal, usage theo dữ liệu adapter và artifact refs. |
| **Harness có protocol** | Adapter nhận context/refs theo phiên bản protocol. Negotiate event, resume, permission, cancel, steering, tool attribution và usage. Thao tác Custos quản lý dùng authority flow. | Structured events và output theo capability. Chỉ phần thực sự được mediation có assurance tương ứng. |
| **Harness subprocess hoặc PTY** | Workspace phải xác minh trước launch. Chỉ truyền file/env đã chọn và egress profile có thể áp dụng. Có thể để lane ở observe-only nếu không thể kiểm soát network/tool. | Bytes, log và snapshot quan sát được. Đo usage theo khả năng thật. Handoff dùng capsule do Custos lập từ refs đã quan sát và quyết định đã xác nhận. |

Capsule chuyển agent gồm intent, snapshot/version refs, các việc đã thử, kết quả đã kiểm, vấn đề còn mở và action được phép. Giữ phiên cũ riêng khi resume khác provider không có conformance. Bắt đầu với provider/harness đang chạy tốt trong workspace và mở rộng theo fixture chuẩn. [ACP Session Modes](https://agentclientprotocol.com/protocol/v1/session-modes), [AgentRuntime ports](../../platform/contracts/src/execution/ports.rs)

## 9. Trước Git · checkpoint cục bộ và nhiều worktree có kiểm soát

**Chốt mặc định:** daemon ghi checkpoint tại đầu việc, cuối lượt có thay đổi, trước/sau thao tác quan trọng và khi người dùng đặt bookmark. Checkpoint mang `workspace_id`, `session_id`, `turn_id`, parent, base revision, version các đối tượng đã đổi, mức độ đầy đủ của capture và receipt liên quan. SQLite lưu metadata đã commit. CAS giữ snapshots giới hạn phạm vi và giữ retention theo pin. Một watcher chỉ giúp phát hiện có sửa đổi, không tự xác nhận ai đã sửa. Nếu harness không báo source, attribution hiển thị theo mức quan sát.

- **Checkpoint có ngân sách capture.** Với Git, dùng ignore rules cho file chưa track. Áp thêm policy Custos cho secrets, `.git`, output sinh, cache và giới hạn kích thước ở cả file tracked. `target/`, `node_modules/`, `.venv/` mặc định nằm ngoài capture; thư mục không có Git áp trực tiếp policy Custos. Dataset lớn dùng reference đã được resolve. Manifest ghi đường dẫn hoặc reference bị loại, lý do và coverage. Nếu verifier cần một input bị thiếu, trạng thái checkpoint là partial và luồng Verify/Ship dừng cho tới khi có đủ dữ liệu. Đo dung lượng gia tăng, tái dùng blob cùng nội dung và áp retention theo pin/quota hiện có. [Git ignore](https://git-scm.com/docs/gitignore), [CAS quota](../../platform/storage/src/artifacts/filesystem.rs), [daemon reaper](../../apps/daemon/src/bootstrap/reaper.rs)
- **Build và test song song sở hữu tài nguyên riêng.** Mỗi ứng viên, verifier hoặc sandbox có scratch/build output writable riêng, kể cả khi config global đổi thư mục mặc định. Cargo dùng `CARGO_TARGET_DIR` riêng và kiểm build-dir hiệu lực nếu cấu hình tách riêng. Chỉ dùng cache chung theo trust scope và key đã xác thực. Với server test, ưu tiên bind listener loopback vào cổng `0` và giữ socket tới lúc sử dụng. Runner cần cổng cố định phải dùng allocation theo run với fence hoặc network namespace riêng. Giải phóng tài nguyên khi run kết thúc, hủy hay được đối soát sau restart. [Cargo build cache](https://doc.rust-lang.org/cargo/reference/build-cache.html), [Rust TcpListener::bind](https://doc.rust-lang.org/std/net/struct.TcpListener.html#method.bind)

```mermaid
sequenceDiagram
  actor H as Người dùng
  participant C as Custos daemon
  participant W as Worktree của ứng viên
  participant S as SQLite + CAS
  participant V as Verifier
  participant G as Git hiện có
  H->>C: Chọn Task, base và kiểu chạy
  C->>W: Resolve checkout + cấp lease
  W-->>C: Các thay đổi tại ranh giới turn
  C->>S: Commit checkpoint với artifact refs
  H->>C: Review, Ask Why hoặc Fork
  C->>V: Kiểm snapshot đã khóa
  V-->>S: Evidence chỉ cho đúng subject
  H->>C: Chấp nhận ứng viên và duyệt Ship
  C->>G: Cập nhật ref khi base vẫn khớp
  G-->>C: Commit/ref receipt
  C->>S: Đóng kết quả hoặc đối soát lỗi giữa chừng
```

| Tình huống | Cách chạy |
|---|---|
| **Chạy cùng người dùng trên checkout chính** | Read-only là mặc định cho agent phụ. Khi cho phép sửa, kiểm revision trên từng apply và báo conflict nếu người dùng sửa cùng phần. Việc giải thích hoặc review dùng snapshot, không cần cấp một worktree mới. |
| **Chạy nhiều agent sửa song song** | Mỗi ứng viên có workspace/worktree writable riêng, ghim cùng base nếu chọn Compare. Cấp lease writer theo workspace kèm epoch và quyền; từ chối binding trùng hoặc resolve path lỗi. Pause/close giữ lease hoặc release theo chính sách; xử lý orphan có đối soát và giữ thay đổi chưa review. |
| **Chia việc rồi hợp nhất** | Một parent Task và child Tasks có write scope, dependency và budget rõ. Mỗi child giao artifact version + evidence, parent tạo candidate integration mới. Hai thay đổi đụng nhau hiện conflict ở Canvas. Chỉ chọn winner giữa các ứng viên có cùng rubric, dataset/base và coverage phù hợp. |
| **Git đổi ở ngoài Custos** | Detect base/ref/index hoặc nội dung candidate đổi → invalidation theo subject. UI mở so sánh và reverify. Dùng expected tip ở bước cập nhật ref để kiểm race với IDE/CLI khác. |
| **Fork / rewind** | Fork tạo nhánh hội thoại với checkpoint hoặc artifact version được chọn. Rewind file là thao tác riêng có preview, tạo checkpoint trước sửa và giữ dirty changes phát sinh ngoài scope. Không rollback gửi mail, lệnh broker hoặc remote job bằng nút rewind. |
| **Mở thư mục chưa có Git** | Copilot/Research hoạt động với workspace folder và checkpoint phiên bản. Khi người dùng cần Git cho recipe/strategy, tạo hoặc attach repo. Repo managed nội bộ chỉ xuất hiện sau khi chốt chính sách retention và export. |

**Ranh giới kỹ thuật cần giữ.** Git worktree có checkout riêng và chia sẻ nhiều trạng thái repository. Worktree giúp cô lập công việc, môi trường chạy verifier cần chính sách native riêng. Private checkpoints mặc định nằm ngoài object/ref namespace của repo dự án và không yêu cầu push. Track A/B chỉ dựng Git projection cho dữ liệu người dùng chọn hoặc policy cho phép tại milestone. Session review trong Custos vẫn hoạt động sau khi Git notes thiếu. Nhóm nội bộ chia sẻ qua bundle được chọn, Git remote khi chủ động publish, hoặc host do người dùng quản lý có fence. Bản cloud relay hiện có không tham gia ghi lại timeline mặc định. [Git worktree](https://git-scm.com/docs/git-worktree), [Git update-ref](https://git-scm.com/docs/git-update-ref)

**Egress phải thấy được.** Local lane chỉ được gắn nhãn “Local only” khi provider, tool, plugin, harness và compute đều qua conformance của profile ấy. Khi người dùng chọn external API/harness, preview loại dữ liệu và destination, ghi receipt, và dùng cùng quyết định cho lần gửi lại đúng phiên bản. Secret scan giúp giảm rủi ro, policy danh sách cho phép theo scope và destination mới quyết định dữ liệu được gửi. Hồ sơ offline kiểm khả năng hoạt động khi relay và tài khoản từ xa không có.

## 10. Artifact là đối tượng làm việc và kết quả bàn giao

**Đơn vị review là Artifact Version.** Một record có scope và stable ID, payload ref, producer run, parents, kind, schema và bằng chứng có thể thiếu. Task progress, run status, human review và evidence verdict là các trường độc lập. Đề xuất sửa artifact tham chiếu base version, áp dụng dùng optimistic concurrency và tạo version mới. Quá trình chỉnh sửa tiêu biểu có revision riêng cho tài liệu, notebook, strategy hoặc code diff.

Save requests carry the version the editor opened. Storage compares that expected head inside the same SQLite transaction that allocates the next version; a stale request returns a conflict and writes neither a version nor a lineage pin. Human edits clear structured metadata derived from the previous payload and derive the new content digest from the edited bytes.

CAS publication creates a durable SQLite intent for the expected content hash before writing bytes. The intent participates in the authoritative pin query. Quota collection holds an immediate writer transaction while it snapshots pins and removes eligible CAS files, so a new intent cannot appear between that snapshot and deletion. Successful version append consumes the intent in the same transaction that writes version and lineage. Crash-left intents remain pinned until recovery expires an intent whose operation did not finish.

| Loại kết quả từ agent | Cách hiển thị |
|---|---|
| Trả lời trực tiếp | Một trả lời hướng đúng câu hỏi, có nguồn nếu cần. Gợi ý tiếp tục chỉ xuất hiện khi có một quyết định hoặc một thao tác thực sự liên quan. |
| Đã tạo hoặc thay đổi đối tượng | Một link theo version trong turn, mô tả thay đổi và action chính `Open` hoặc `Compare`. Các cập nhật nhiều lần trong một run gom vào cùng nhóm theo artifact ID. |
| Cần quyết định hoặc bị chặn | Lý do, đối tượng ảnh hưởng, điều cần từ người dùng và phạm vi thao tác. Hiện kết quả một phần nếu có và giữ link tới dữ liệu đã thu. |
| Đã thực hiện bước kiểm | Hiện criterion, evidence, coverage, kết quả và giới hạn. Browser lỗi, command xong, command exit 0, verifier pass và human accepted có dấu hiệu riêng. |
| Kết quả thô | Tool log, stream và lỗi dài nằm ở Run Logs hoặc chi tiết nguồn. Log quan trọng vẫn tìm được từ đúng run. Nội dung có thể lọc/dedupe cho projection; bản lưu tuân chính sách retention. |

**Vai trò của các vùng.** Canvas giữ viewer đối tượng và chế độ compare. Sidebar phải có một tập tab theo schema gồm Context, History, Evidence và công cụ chuyên ngành, chỉ hiện mục khả dụng. Stage shelf là một projection để tìm lại artifact theo workspace và filter. Chat mang link/new-version badges từ cùng version record. Reviewer có các lệnh chung Open, Compare, Ask Why, Pin as context, Approve/Reject khi policy cho phép, Export/Handoff có preview phạm vi. Khi chưa nhận diện media/schema, mở inspector metadata và download được kiểm quyền.

**Handoff có dữ liệu đủ dùng.** Bên gửi chọn Artifact version, tiêu chí mục tiêu và quyết định đã biết. Bên nhận mở Task có phần `Inputs` với refs bất biến, permissions và lý do chọn. Các đối tượng khác workbench được link theo phiên bản. Khi source cập nhật, UI cho phép đề nghị dùng bản mới, giữ kết quả cũ đọc được. Research chuyển claim/recipe sang Coding. Coding chuyển bản sửa hoặc benchmark harness sang Research. Quant chuyển strategy spec sang Coding để triển khai và giữ quyền đánh giá/PIT ở Quant. Copilot dùng report đã duyệt để soạn bản gửi với Outbox riêng.

### Schema, repository và UX riêng của bốn miền

| Miền | Aggregate và dữ liệu phiên bản | Kiểu song song và Git cụ thể | Vòng lặp tương tác |
|---|---|---|---|
| **Coding** | Change proposal gắn Task, base, candidate tree, write scope, diff artifact, test invocation và Evidence. ReviewUnit gắn line/hunk theo snapshot. Source in Git, pin output/logs/checkpoints ở CAS. | One writer per checkout. Worktree theo candidate cho sửa song song. Integration theo repo/ref và expected tip. Git giữ code và release projection. Shared Worktree controller phục vụ cả Research code path. | Ask trong diff → Task → candidate → so sánh → Review/Verify → chọn ứng viên → Ship. Lỗi test dẫn tới đúng file, run và artifact. |
| **Research** | Study → Claim version → Source revision/Passage → Recipe revision → Attempt. Attempt gắn dataset, environment identity, seed/inputs, metric schema, log cursor và artifact outputs. Freeze chỉ áp dụng đúng tập phiên bản đã duyệt. | Đọc tài liệu song song có scope; thực nghiệm code tách checkout theo attempt khi cần, hoặc materialize snapshot vào job directory. Các attempt chia sẻ input CAS chỉ đọc. Git track recipe/code và manifest được chọn. Domain store giữ cây thí nghiệm và kết quả. | Bôi passage → Ask Why/Link claim → lập recipe → run nhiều attempts → Compare với baseline → Freeze → Handoff. Right Sidebar chọn Sources, Run Inputs hoặc Evidence theo đối tượng đang mở. |
| **Quant** | Hypothesis → Strategy revision → Dataset manifest PIT với availability time và coverage → Split plan → Trial/Evaluation → Risk verdict, paper/shadow/live OrderTicket khi có. Input và report gắn assumptions/version. Metrics giữ unit và currency; giá trị giao dịch cần lấy precision theo hợp đồng miền. | Các trial dùng cùng inputs bất biến, output lưu riêng và có quota. Checkpoint theo batch/analysis revision. Git giữ DSL/recipe/config hoặc manifest đã duyệt. Holdout ngoài phạm vi sweep và context compiler. | Chọn dataset/version → so sánh baseline và phí → chạy job → đọc tearsheet với coverage → lock candidate → holdout có quyền → review shadow. `Open in Coding` mang spec, không mang vault data. |
| **Copilot** | Conversation, Draft/Document version, nguồn, proposal, exact Outbox intent và receipt. Có scope profile khi hợp đồng cho phép. Artifact là nội dung có thể sửa và bàn giao. | Drafts song song theo artifact version. Áp edits kiểm expected version, gửi dựa trên payload version đã duyệt. Workspace folder đủ cho công việc; xuất vào Git khi người dùng chọn corpus hoặc tài liệu cụ thể. | Ask/soạn → mở Draft → Compare → duyệt exact payload → dispatch qua Outbox → receipt. Một model response không tự biến thành hành động gửi. |

## 11. Thứ tự quyết định kỹ thuật và thước đo sản phẩm

Các lát cắt dưới đây dùng phạm vi kỹ thuật và mốc baseline từ Mục 7. Một lát cắt có thể nghiệm thu trước khi mọi tính năng trong Wave hoàn tất.

| Ưu tiên trong roadmap | Lát cắt đầu tiên | Tiêu chí dừng hoặc mở rộng |
|---|---|---|
| **P0 · Run và scope chính xác** | Hai fixture từ Mục 7. Một sweep validation-only với holdout thay đổi. Một Race có checkout resolve thất bại và một Race hai checkout hợp lệ với oracle chưa chạy. | Validation-only output giữ nguyên. Race scope sai dừng trước fan-out, case `not_run` không có winner. |
| **Wave 1 · Một artifact có version thật** | Chuẩn hóa `publish_artifact`, transaction cho metadata/lineage, scope-first authorization, pin GC phù hợp, producer/provenance từ runtime. Đọc được legacy và backfill khi scope chứng minh được. | Hai writers append cùng artifact không đè version. Rollback DB không sinh version giả. Link theo version mở đúng khi đổi workspace. |
| **Wave 2 · Một đường pre-commit đầy đủ** | Coding pilot với hai worktree thật, tài nguyên build/test riêng, checkpoint SQLite/CAS, review giữa hai turn, verifier snapshot và Ship expected tip. Tái dùng API shadow/rewind có sẵn khi semantics khớp. | Dùng cùng phiên bản end-to-end, checkpoint bỏ qua output sinh theo Mục 9. Fork/rewind sau sửa ngoài app cho đúng conflict. Luồng hoạt động khi remote tắt. |
| **Wave 3 · Một job domain tái lập** | Research chạy, mất liên lạc và resume một Attempt; Quant dùng validation reports chung cho UI/agent theo quyền. | Replay inputs giống nhau trong mức domain cam kết. Receipt thiếu công bố coverage. Hai lane dùng cùng semantics, mỗi lane giữ schema riêng. |
| **Wave 4–5 · Context parity và UI** | Context receipt cho một model lane và một harness, một viewer Stage dùng chung hành động theo schema, log panel theo scope. | Handoff giữ source và criteria, ít đọc lại hơn baseline. Renderer không làm người dùng nhận nhầm version, scope hoặc verdict. |
| **Wave 6 · Chia sẻ rõ chủ đích** | Export bundle có manifest và preview. Local/private là default cho pre-commit. File import giữ provenance, scan và policy. | Người nhận kiểm được dữ liệu công bố trong bundle. Quét fixture có nội dung hạn chế chứng minh export chỉ chứa payload đã chọn. |

Đo hiệu quả trên cùng fixture và tiêu chí chấp nhận, so với Custos hiện tại. Tách bốn nhóm đo:

- **Kết quả cho người dùng:** tỷ lệ hoàn thành đạt criteria, thời gian tới kết quả dùng được đầu tiên, số lượt người phải sửa hoặc hỏi lại, tỷ lệ artifact được mở và dùng tiếp. Tỷ lệ ít lời đáp dài chỉ có giá trị khi chất lượng giữ nguyên hoặc tăng.
- **Context:** token thực gửi trên mỗi kết quả được chấp nhận, số nguồn trùng, coverage của refs cần thiết, tỷ lệ citation trỏ đúng phiên bản, tỷ lệ handoff tiếp tục được mà không phải quét lại repo. Đo cache hit khi adapter trả được.
- **Worktree và data:** số conflict sau tích hợp, sự cố ghi lệch scope, thời gian từ diff tới verdict, tỷ lệ resume sau crash có đủ refs, dung lượng snapshot/CAS, thời gian GC và số payload orphan. Đo riêng local-only và network lanes.
- **UX:** thời gian từ chọn đoạn tới context card, thời gian từ turn tới artifact, số lần đi vòng qua tab, focus và keyboard parity, tỉ lệ mở nhầm run khi chuyển workspace. Kết quả screen recording dùng profile thật, dữ liệu minh họa ghi rõ.

Điểm nghiệm thu mẫu cho lát cắt đầu tiên là **cùng một Task chạy bởi hai agent, mỗi agent một worktree, hai kết quả xuất hiện dưới dạng Diff Artifact, người dùng hỏi tại một hunk rồi chọn một ứng viên, Custos kiểm đúng snapshot và giữ lịch sử trước commit trên máy**. Sau đó mở rộng cùng flow cho Paper/Claim, Experiment/Tearsheet và Draft/Receipt. Mỗi miền chỉ bổ sung semantics riêng.
