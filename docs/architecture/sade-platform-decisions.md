# Kiến trúc dùng chung, đội agent và bốn workbench của Custos

Đây là phần quyết định thiết kế của [Master Plan](../development/custos-master-plan.md). Phạm vi nguồn là nhánh `vi` tại `18b311b0`. Mục có nhãn **Đã đo** ghi kết quả kiểm thử riêng. Mục **Đọc mã** mô tả đường gọi có thật. Các bảng còn lại là thiết kế đích và điều kiện nghiệm thu. Đọc cùng [audit từ UI tới storage](parallel-agent-workbenches.md) và [bản đồ module](../development/codebase-architecture.md). Giữ nguyên mã T, H, D và G của kế hoạch để theo dõi việc thực hiện.

[Thiết kế dài hạn, kiểm chứng tương thích và lộ trình 5–6 năm](#durability)

## Quyết định sản phẩm

Người dùng có thể hỏi một câu, làm việc trực tiếp trên một đối tượng hoặc giao một mục tiêu cho cả đội. Cả ba cách đều dẫn tới cùng lịch sử có thể kiểm lại. Đối tượng người dùng muốn giữ là bản nháp, thay đổi mã, kết quả nghiên cứu hoặc chiến lược có nguồn gốc rõ ràng. Việc chọn agent, model, môi trường và số worker chỉ xuất hiện khi chúng làm thay đổi chi phí, độ tin cậy, quyền hoặc kết quả.

1. Một host Rust quản trị nhiệm vụ và quyết định có hiệu lực. Desktop, CLI, mobile và tích hợp ngoài đi qua cùng dịch vụ ứng dụng. Mục tiêu là cho phép bật từng workbench độc lập trên host, kể cả khi không bật Assistant. Boss dùng dịch vụ chung. Agent không được truy cập dữ liệu chỉ nhờ cài một workbench.
2. Work, Team và Supervision là ba cách xem. Assistant, Coding, Research và Quant là bốn miền nghiệp vụ. Model, CLI, ACP và worker từ xa là các cách thực thi. Không nhân ba nhóm này thành các ứng dụng riêng.
3. Dùng hai vai trò lâu dài là Boss và Specialist. SuperAgent mô tả khả năng của hệ thống phối hợp chúng. SuperBot là tên template tương thích trong mã. Không thêm cấp quản trị hay một loại tài khoản riêng.
4. Delta là kinh nghiệm thiết kế lịch sử thay đổi, cộng tác và kiểm tra trước khi công bố. Custos phải giữ lịch sử cả khi không có Git, không có kết nối và không sử dụng dịch vụ của Delta. Git vẫn quyết định commit, ref và lịch sử repo.
5. Refactor theo đường công việc hoàn chỉnh. Giữ workspace Rust, các port, workbench crate, UI và SQLite hiện hữu. Ưu tiên sửa tính đúng đắn tại đường ghi chung trước khi tách tiến trình hoặc tăng số worker.

## Quyền sở hữu và biên mã

```mermaid
flowchart TD
    User["Desktop, mobile, CLI, tích hợp"] --> API["SDK và Local API"]
    API --> App["Daemon · chuẩn hóa danh tính, scope và mục tiêu"]
    App --> Query["Hỏi nhanh hoặc mở đối tượng"]
    App --> Team["Boss, Specialist, phòng nhóm, automation"]
    Query --> Job["Chọn hành động và kiểm đầu vào"]
    Team --> Job
    Job --> Packs["DomainPack theo workbench"]
    Packs --> A["Assistant · bản nháp và quyết định"]
    Packs --> C["Coding · thay đổi và kiểm thử"]
    Packs --> R["Research · nguồn, claim và thí nghiệm"]
    Packs --> Q["Quant · dữ liệu, mô hình và rủi ro"]
    A & C & R & Q --> Kernel["Task, revision, quyền và ngân sách"]
    Kernel --> Plan["Kế hoạch và đồ thị phụ thuộc"]
    Plan --> Route["Chọn model hoặc harness cho từng node"]
    Route --> Local["Local hoặc API model"]
    Route --> Harness["CLI, ACP hoặc worker từ xa"]
    Local & Harness --> Results["Kết quả ứng viên và bằng chứng"]
    Results --> Verify["Verifier chuyên môn và CompletionGate"]
    Verify --> Review["Người dùng xem thay đổi theo phiên bản"]
    Review -->|Yêu cầu sửa| Job
    Review -->|Duyệt| Effect["Lưu bản chấp nhận hoặc yêu cầu hiệu ứng riêng"]
    Effect --> Publish["Outbox, Git, xuất tài liệu hoặc bàn giao"]
    Kernel & Results & Review & Publish --> Storage["Nhật ký, snapshot và CAS theo phạm vi"]
    Storage --> Views["Thread, artifact, bảng việc và Supervision"]
```

Sơ đồ biểu diễn luồng điều khiển. Phụ thuộc mã đi qua interface, tránh để engine import trực tiếp các triển khai nghiệp vụ. Lượt hỏi thuần có thể kết thúc sau khi trả lời. Chỉ lập task có hợp đồng khi cần hiệu ứng, xác minh, ngân sách riêng, chạy nền hoặc bàn giao.

| Thành phần hiện có | Trách nhiệm duy nhất | Quy tắc khi mở rộng |
|---|---|---|
| [Contracts](../../platform/contracts/src/contributions/pack.rs) | ID, trạng thái, yêu cầu bằng chứng, port và quy tắc thuần | Không I/O. Giữ tương thích dữ liệu cũ và kiểm schema tại biên |
| [Engine](../../platform/engine/src/task/service.rs) | Admission, TaskService, phân bổ ngân sách, DAG, context, phiên và kết thúc | Không chọn chân lý nghiệp vụ bằng tên bot. Chỉ gọi port đã đăng ký |
| [Integrations](../../platform/integrations/src) | Model, harness, môi trường, Git, terminal, notebook, compute, connector | Công bố khả năng đo được. Kiểm giới hạn tại nơi thực thi, trả receipt hoặc trạng thái chưa rõ |
| [Storage](../../platform/storage/src) | Ghi tuần tự theo DB, kiểm phiên bản, sự kiện, snapshot, CAS và phục hồi | Không để UI hay worker ghi thẳng. Mọi projection phải dựng lại được hoặc công bố dữ liệu không thể dựng lại |
| [Workbenches](../../workbenches) | Job, vai trò theo bước, nghiệp vụ, schema riêng, kiểm chứng, thao tác với artifact | Tương tác qua ref và dịch vụ có quyền. Không đọc bảng riêng của miền khác |
| [Daemon](../../apps/daemon/src/application) | Ghép port tại runtime, xác thực và điều phối use case | Cùng hàm chuẩn bị cho chat, job, Boss, phòng và resume. Không tạo bộ lập lịch thứ hai trong tool handler |
| [SDK](../../sdk) và [Studio](../../apps/desktop/ui/src) | Yêu cầu có định danh, hiển thị trạng thái thật, thao tác và phục hồi liên kết | Không suy thành công từ timeout, tên model, số tin nhắn hay chuyển tab |

### Định danh phải giữ qua mọi kênh

| Khái niệm | Quan hệ và tuổi thọ | Khi nào tạo mới |
|---|---|---|
| Profile, Project, Workspace, Worktree | Profile là biên dữ liệu. Project tập hợp tài nguyên. Workspace giữ ngữ cảnh làm việc. Worktree là checkout tùy chọn bên dưới | Chỉ cấp checkout khi cần repo. Một thread có thể gắn nhiều project, mỗi thao tác ghi phải chỉ rõ một đích |
| Thread, Session, Room, Turn | Thread là góc nhìn ổn định trên phiên, liên kết và lịch sử. Room quản lý người tham gia. Session giữ diễn tiến hội thoại. Turn là một lượt | Mở tab, đổi lens, chuyển thiết bị không tạo bản sao lịch sử. Fork tạo nhánh có mốc cha. Session của provider có thể thay độc lập |
| Task, task revision, contract revision, workflow revision | Mục tiêu, phiên bản đầu vào, điều kiện nghiệm thu và cách chạy là bốn dữ kiện khác nhau | Đổi câu hỏi, nguồn, rubric hay cách chạy phải ghi đúng loại thay đổi. Retry cùng đầu vào không tạo mục tiêu khác |
| Node, run, attempt, lease | Node có thể chạy lại. Attempt ràng buộc worker, quyền, môi trường và hạn. Lease chỉ hợp lệ trong thời hạn và thế hệ đã cấp | Đổi worker tạo lần thử mới. Kết quả muộn chỉ tham khảo. Mỗi yêu cầu hiệu ứng logic giữ nguyên khóa chống lặp khi đối soát |
| Artifact, version, review, receipt | Một đối tượng có nhiều phiên bản bất biến và bằng chứng riêng. Review gắn đúng phiên bản và vùng chọn. Receipt mô tả điều đã xảy ra | Sửa nội dung tạo version mới. Không kế thừa phê duyệt khi đích, payload hoặc căn cứ đổi. Xuất bản có receipt riêng |

Dùng [ScopeEnvelope và HandoffCapsule](../../platform/contracts/src/task/pipeline/data_pod.rs#L27) cùng ID hiện có. Đây là quan hệ logic cần kiểm qua các bản ghi, không thêm tất cả trường vào mọi message. Scope thiếu không đồng nghĩa với toàn cục. Chỉ host giải tham chiếu sau khi kiểm cả người nhận, tài nguyên và phiên bản.

## Boss, Bot và SuperAgent

### Điều đã kiểm tra trong mã

**Đã đo.** Khởi tạo toàn bộ [template Rust](../../platform/contracts/src/task/oi/superbot_template.rs#L127), tạo profile, lưu và đọc qua [PersonaRepository](../../platform/storage/src/repositories/persona/registry.rs#L57) trên SQLite trong bộ nhớ. Biểu diễn Debug trước và sau giống nhau ở 15/15 mẫu. Có 1 Boss và 14 Specialist. Theo constructor, tất cả khởi tạo với T1, OwnerOnly, cờ cho phép dispatch từ mobile và không có `look_around_job_id`. Đây là mặc định dữ liệu, không chứng minh thiết bị đã được ghép hoặc lịch đã bật. [Daemon](../../apps/daemon/src/runtime.rs#L153) có đường tạo Boss mặc định và [catalog](../../apps/daemon/src/application/packs/workbench_catalog.rs#L214) giữ template Boss khi lọc miền. Không suy ra cả 15 bot đang chạy.

| Phát hiện | Bằng chứng và giới hạn | Quyết định |
|---|---|---|
| Trần quyền không thống nhất | **Đã đo** [ActsForTrustGuard](../../platform/engine/src/orchestration/oi/persona.rs#L84) trên profile giới hạn Low, yêu cầu Medium. L2 và L3 trả requires_biometric_approval=false, L4 trả true. **Đọc mã** [executor](../../apps/daemon/src/tool_executor/executor.rs#L239) lại lấy trần chặt hơn. Không chứng minh tool trái phép đã chạy | Tính một quyết định dùng chung cho preview, dispatch và kiểm lại tại bước thực thi. Hiển thị phân biệt cấm, cần duyệt, đã cấp, hết hạn. Không để thiết lập tự chủ nâng mức cho phép |
| Cảnh báo diễn giải sai | **Đã đo** [evaluate_contradiction](../../platform/contracts/src/evidence/delegation_proof.rs#L49) cảnh báo cả “No tests passed”, bỏ sót “Tất cả kiểm thử đã đạt” và “Compilation successful” khi verifier thất bại | Câu chữ chỉ giải thích. Phán quyết dùng kết quả verifier có định danh và receipt đã kiểm. Cảnh báo ngôn ngữ tách khỏi gate |
| Bằng chứng có thể bị gán nhầm | **Đọc mã** [proof collector](../../apps/daemon/src/tool_executor/boss_delegation/proof_collector.rs#L52) lấy outbox theo task, suy loại từ chuỗi action_id, quy trạng thái Receipted thành exit_code 0, sau đó đọc activities của run | Gắn đúng attempt, action, verifier và digest. Nếu thiếu exit code, giữ unknown. Không lấy lệnh lần trước làm chứng cứ lượt này. Chỉ lưu log đã lọc |
| Đường giao việc phân kỳ | **Đọc mã** [ask](../../apps/daemon/src/application/personas/mod.rs#L486), [room](../../apps/daemon/src/application/personas/rooms.rs#L352), [child](../../apps/daemon/src/tool_executor/boss_delegation/child_runner.rs#L270) và [race](../../apps/daemon/src/tool_executor/boss_delegation/race_dispatch.rs#L457) ưu tiên model ở nhiều điểm. [DAG callback](../../apps/daemon/src/application/personas/model_routing.rs#L411) chỉ xét Err ở lời gọi, trong khi [GraphRuntime](../../platform/engine/src/orchestration/graph_runtime.rs#L233) có trường success riêng | Dùng cùng đường lập kế hoạch và chọn harness cho từng node. Phân biệt lỗi gọi, báo cáo không thành công, chờ duyệt, bị hủy và đã xác minh |
| Cách ly có thể bị hạ ngầm | **Đọc mã** [child runner](../../apps/daemon/src/tool_executor/boss_delegation/child_runner.rs#L160) giữ workspace nền khi tạo bản riêng thất bại. [Room](../../apps/daemon/src/application/personas/room_isolation.rs#L243) có fallback về binding cũ | Chặn node có quyền ghi khi thiếu cách ly. Chỉ tiếp tục bằng snapshot chỉ đọc nếu thực sự cưỡng chế được. Kiểm cả Research và Quant có code |
| UI và host cùng dựng profile | **Đọc mã** [helper](../../apps/desktop/ui/src/components/workbenches/bots/botsProfileHelpers.ts#L26), [editor](../../apps/desktop/ui/src/components/workbenches/bots/BotEditor.tsx#L46) và [Rust](../../platform/contracts/src/task/oi/superbot_template.rs#L57) có mặc định riêng. ID boss còn được dùng khi chọn màn hình | Host trả bản xem trước quyền thực tế và phần thay đổi. Client chỉ gửi lựa chọn. Quyền dựa trên policy đã resolve. Giữ alias cũ để đọc và điều hướng |

### Mô hình vận hành chốt

| Tên | Nhiệm vụ | Giới hạn |
|---|---|---|
| Boss | Nhận mục tiêu liên miền, làm rõ kết quả, chọn việc tự trả lời, chia việc và tổng hợp mâu thuẫn | Không tự cấp quyền, không tự duyệt kết quả của chính mình. Người dùng có thể gọi trực tiếp một Specialist mà không qua Boss |
| Specialist Bot | Persona bền vững có tên, lĩnh vực, chỉ dẫn, bộ nhớ theo scope, mô hình ưu tiên và mức tự chủ | Có thể được gọi trong nhiều thread. Không mang toàn bộ ký ức và quyền giữa project |
| WorkerRole | Vai trò của một bước trong WorkbenchJob, có tiêu chí, skill và giới hạn | Không đồng nhất với persona. Một bot có thể đảm nhiệm nhiều role tương thích nhưng không được tự phản biện khi yêu cầu độc lập |
| Worker hoặc subagent | Lần thực thi hữu hạn của một node trên model, harness hoặc compute được chọn | Có thời hạn, budget, lease, cancellation, đầu ra và trạng thái đối soát. Hết lượt không còn quyền |
| SuperAgent | Cách hệ thống tổ chức một mục tiêu phức tạp qua nhiều bước có kiểm chứng | Không tạo thêm tab, bảng danh tính, quyền cao nhất hoặc scheduler |
| SuperBotTemplate, AgentBlueprint | Template mô tả cấu hình khởi đầu. Blueprint là cơ chế dự kiến ở T4.4 để xem và áp thay đổi cấu hình | Không biến preset, import hoặc đề nghị của Boss thành grant hay lịch tự chạy |
| Room, Blackboard, Inbox | Room tổ chức trao đổi. Blackboard công bố ref kết quả. Inbox chứa việc cần xử lý | Không sao chép nội dung artifact vào từng nơi và không dùng chat như hàng đợi lệnh |

### Toàn bộ mẫu tích hợp và đích nghiệp vụ

Bảng ánh xạ thiết kế dưới đây dựa vào ID mẫu đang có và [24 job đã kiểm](parallel-agent-workbenches.md#workbench-specialization). Cột kết quả là điều kiện sử dụng mục tiêu. Tên gần nhau không tự tạo binding. Nếu chưa có job tương ứng thì chỉ cho đề xuất hoặc gọi use case hiện hữu đã được kiểm.

| Mẫu | Đầu việc | Đầu ra người dùng cần xem | Điều không tự làm |
|---|---|---|---|
| boss | Điều phối công việc có nhiều đích | Kế hoạch, ngân sách, phần còn thiếu, kết quả từng nhánh và quyết định cần người dùng | Tự duyệt, tự tăng trần hoặc lặp vô hạn |
| daily-brief | Tóm tắt theo khoảng thời gian và nguồn được chọn | Bản tin có link và thời điểm cập nhật | Đọc chéo tài khoản |
| inbox-drafter | Phân loại và chuẩn bị trả lời | Draft, người nhận, nguồn và diff | Gửi thư |
| repo-scout | Khảo sát codebase | Caller, symbol, test và đường dẫn đúng OID | Sửa repo |
| pr-guardian | Review thay đổi | Finding theo hunk và kiểm tra còn thiếu | Approve hoặc merge thay người dùng |
| bug-hunter | Tái hiện và sửa lỗi trong checkout cách ly | Ca lỗi, patch, kết quả trước và sau | Ghi vào checkout chính |
| ci-watch | Theo dõi check trên commit | Run URL, nguyên nhân, lần thử và đề xuất | Retry vô hạn |
| incident-commander | Tập hợp tín hiệu sự cố | Timeline, phạm vi ảnh hưởng, phương án xử lý | Deploy hoặc rollback production |
| paper-analyst | Đọc, so sánh tài liệu | Passage, claim, đối chứng và điểm bất định | Nâng mức tin cậy từ DOI đơn thuần |
| docs-drift | So tài liệu với nguồn đã ghim | Đoạn lệch, phiên bản nguồn và đề xuất | Công bố tài liệu |
| experiment-runner | Thực hiện protocol | Manifest, log, số đo, kết quả âm và chi phí | Đổi metric, seed hay compute ngoài phạm vi |
| integrity-reviewer | Kiểm tính toàn vẹn độc lập | Claim thiếu nguồn, kết quả không tái lập, vấn đề phương pháp | Tự xác nhận phần đã tạo |
| alpha-scout | Khảo sát giả thuyết định lượng | Tập giả thuyết, số lần thử, dữ liệu và giới hạn | Xem holdout trước lựa chọn |
| risk-sentinel | Theo dõi và kiểm rủi ro | Vi phạm ngưỡng, snapshot và tác động | Thay chính sách hoặc vốn |
| execution-desk | Chuẩn bị phương án thực hiện | Kế hoạch, giới hạn, audit, giả định chi phí và paper ticket | Tạo giao dịch thật từ một cuộc trò chuyện |

### Giao việc, trao đổi và tự động hóa

1. Hỏi trực tiếp, @mention, tin phòng và trigger đều phải xác định người gọi, đích, project, workspace, tài nguyên, version và ngân sách. [WhoCanAskPolicy](../../platform/contracts/src/task/oi/persona.rs#L32) kiểm ai được hỏi. Quyền thực hiện là phần giao giữa quyền người dùng, scope dữ liệu, policy host, grant cha, profile, job và khả năng cưỡng chế của runner. Phân biệt danh sách trống với cấu hình kế thừa trước khi di trú profile cũ.
2. Boss chỉ lập kế hoạch khi công việc cần chia. Mỗi node nêu câu hỏi, căn cứ, artifact phải trả, người kiểm, phụ thuộc, quyền đọc và ghi, thời hạn và lý do dừng. Đặt trần tổng chi phí, token, thời gian, số node, độ sâu, CPU, GPU, RAM và byte kết quả. Trừ reservation trước dispatch và trả lại phần chưa dùng khi đã đối soát. Chi phí chưa quan sát được hiển thị chưa rõ.
3. [delegate_to_bot](../../apps/daemon/src/tool_executor/boss_delegation/mod.rs#L415) hiện chặn quá bốn phần tử mỗi batch và sử dụng JoinSet. Đây là giới hạn một lần gọi. Dùng một bộ kiểm soát tổng cho nhiều batch, room, DAG và automation. Giữ giao diện delegate_to_bot, spawn_worker và spawn_candidate_race như thao tác tạo node. Engine sở hữu hàng đợi và lần thử. Không tính một lần chạy hai lần khi worker có subagent nội bộ.
4. [Topology](../../platform/contracts/src/task/oi/topology.rs) chỉ là lựa chọn kế hoạch. T0 trả lời trực tiếp, T1 worker đơn, T2 chuỗi bước, T3 chia đọc, T4 tách phần ghi rồi tích hợp, T5 điều phối nhóm, T6 sửa có giới hạn. T7 là chọn ứng viên cạnh tranh, T8 là phản ứng theo sự kiện. Hai tên cuối xuất hiện trong enum, không suy rằng [thư mục topology](../../platform/engine/src/orchestration/oi/topologies) cung cấp executor hoàn chỉnh. Dùng cùng DAG, cơ chế race và scheduler nếu đáp ứng hợp đồng. Với T4 cần đủ các phần bắt buộc, với T7 so trên cùng bài kiểm đã khóa.
5. Chỉ thị mới có thể xếp hàng, sửa khi chưa gửi, ngắt hoặc tạo nhánh. Hiện rõ đã lưu, đã chuyển và agent đã xác nhận. Nếu adapter không steer được, cho dừng an toàn và tạo lần tiếp tục. Không chuyển bí mật hoặc giả định có thể tái tạo lịch sử ẩn của provider. Hủy cha dừng cấp việc mới, thu hồi lease, báo từng con và đối soát hiệu ứng đang dở.
6. [Room](../../apps/daemon/src/application/personas/rooms.rs) lưu thành viên, lượt và mention. Chủ động gọi một bot hoặc danh sách có giới hạn. Bot nhắc tên bot khác chỉ tạo đề xuất trừ khi kế hoạch đã cho phép. Dùng ID gốc và node để chống vòng lặp. Nhận kết quả theo thứ tự hoàn thành, trình bày theo nhánh. Bot bị tạm dừng không nhận việc mới. Người dùng chọn xử lý lượt đang chạy và lịch gắn với nó.
7. [Blackboard](../../apps/daemon/src/application/personas/blackboard.rs#L42) giữ ref tới artifact, phần tóm tắt đã kiểm phạm vi, đích bàn giao, ai tạo và bằng chứng. Xem chi tiết phải kiểm lại quyền. [Triage](../../platform/contracts/src/task/oi/persona_triage.rs) dùng NeedsYou cho quyết định, Working cho việc đang chạy, UpNext cho đề xuất, Handled cho lịch sử. Batch approve kiểm từng payload hiện hành, nêu rõ mục lỗi và không làm lại mục đã thành công.
8. OnDemand, OnCommit, Webhook, Cron, LookAround và GroupRoom là nguồn kích hoạt. Hiển thị riêng mẫu hỗ trợ, đã cấu hình, đang bật, lần chạy cuối và hạn. Mỗi trigger có người sở hữu, phạm vi, điều kiện, khóa chống lặp, chính sách khi bỏ lỡ, trần chi phí và ngày hết hạn. [Look Around](../../apps/daemon/src/application/personas/look_around.rs) tạo đề xuất. Monitor theo dõi đúng một việc có điểm dừng. Automation tạo các lần chạy độc lập. Không biến thông báo thành nguồn kích hoạt ngầm.

## Bốn platform nghiệp vụ

Chỉ bật hành động khi đã kiểm nguồn, port, quyền, phiên bản và khả năng thực thi. Phân biệt chưa cài, tắt, thiếu kết nối, chỉ đọc, chưa đủ đầu vào, cần duyệt và sẵn sàng. Tắt pack phải dừng cấp việc mới, xử lý worker, giữ ref đã xuất theo retention. Mở lại không tự chạy lịch cũ. [Ma trận job, input và adapter](parallel-agent-workbenches.md#workbench-specialization) bổ sung chi tiết cho bảng dưới.

| Miền và job hiện có | Đối tượng và luồng sở hữu | Năng lực chạy song song và phép kiểm |
|---|---|---|
| [Assistant](../../workbenches/assistant/src/lib.rs#L224) · personal_qa, inbox_triage, schedule_proposal, reminder_automation, mutate_execution | Space, nguồn cá nhân, liên hệ, draft, lịch, việc nhắc và biên nhận. Từ câu hỏi đến bản nháp có nguồn, sửa từng đoạn, khóa payload rồi gửi khi được cấp quyền | Đọc nhiều nguồn có giới hạn thời gian. Phát hiện người nhận mơ hồ, thông tin cũ và lịch chồng. Một hiệu ứng cho một lần xác nhận. Khi mất mạng sau gửi, đối soát trước khi thử lại |
| [Coding](../../workbenches/coding/src/lib.rs#L219) · repo_explain, diagnose, bugfix, feature, refactor, review, migration | Repo, symbol, issue, baseline, patch, test, review và PR. Từ xác định tác động đến tái hiện lỗi, patch, kiểm tra bản tích hợp, chấp nhận và ship | Chia module theo tập ghi hoặc đua nhiều giải pháp trên cùng baseline. Kiểm checkout của từng bên, file mới, migration, API dùng chung, test thật theo stack. Bản thắng vẫn cần kiểm lại sau ghép |
| [Research](../../workbenches/research/src/jobs.rs) · source_qa, compare, deep_research, dataset_audit, experiment_design, reproduce, result_analysis, research_to_code | Study, thư viện, nguồn có version, passage, claim, tiêu chí chọn, giả thuyết, protocol, notebook, run, figure, báo cáo. Tách tìm nguồn, đọc, phản biện, thử nghiệm và quyết định | Chia câu hỏi, tài liệu và phép lặp độc lập. Hợp nhất trùng nguồn, ghi kết quả âm, phân biệt trích dẫn và hỗ trợ ngữ nghĩa. Không dùng seed tùy ý cho chạy lại bản gốc. Thiếu bằng chứng được trả chưa kết luận |
| [Quant](../../workbenches/quant/src/jobs.rs) · alpha_discover, backtest_full, risk_audit, execution_plan | Universe, dữ liệu theo thời điểm, giả thuyết, phiên bản chiến lược, sweep, fold, tearsheet, risk audit và kế hoạch paper. Ghi cả lần thử bị loại | Chia ứng viên, giai đoạn và kịch bản. Kiểm availability time, chi phí, leakage và selection bias. Host quản lý holdout theo family, kiểm rủi ro tại lúc hành động. Tách mô phỏng và lệnh thật |

### Chuẩn tương tác giữa các miền

- **Hỏi trên dữ liệu.** Chọn đoạn code, passage, ô kết quả hoặc câu trong draft để hỏi. Trả lời gắn đúng anchor và phiên bản. Chuyển view giữ vùng chọn, lịch sử quay lại và bản nháp đang gõ.
- **Sửa cùng đối tượng.** Agent đề xuất thay đổi trên base đã thấy. Người dùng xem diff, chỉnh tiếp, nhận một phần, từ chối hoặc tạo nhánh. Nếu nhận một phần, sinh phiên bản mới và tính lại bằng chứng bị ảnh hưởng. Thảo luận ở version cũ vẫn đọc được.
- **Chuyển mục tiêu.** Giữ task khi chỉ đổi cách xem hoặc nơi chạy. Tạo task con khi đổi tiêu chí nghiệp vụ. Người gửi thấy bản xem trước nội dung, phạm vi chia sẻ, ngân sách và việc chưa được phép. Người nhận xác nhận ref còn hợp lệ rồi mới dùng. Giữ ID bàn giao khi retry. Không chuyển token truy cập, quyền gửi hay quyền Git.
- **Ví dụ xuyên bốn miền.** Research chọn phương pháp và nguồn. Coding nhận đặc tả để dựng bản thử, trả commit và phép kiểm. Quant đánh giá trên snapshot được phép, trả cả kết quả không đạt. Assistant chỉ nhận các bảng đã duyệt để soạn báo cáo. Boss tổng hợp kết luận, giới hạn và câu hỏi cần quyết định. Thay dữ liệu Quant làm cũ đánh giá và đoạn báo cáo phụ thuộc, không tự làm mất hiệu lực kiểm thử đơn vị độc lập.
- **Khả năng mở rộng.** Workbench mới cần khai báo manifest, job, role, kiểm đầu vào, verifier, quyền, loại artifact, trình xem, giới hạn dữ liệu, cách đóng và phục hồi. Chứng minh dùng được qua headless trước khi thêm UI. Không thêm nhánh điều kiện mới vào mọi client theo tên pack.

## Delta, DeltaDB và lịch sử trước Git

### Phân định theo tài liệu gốc

[DeltaDB](https://delta.dev/deltadb) mô tả thay đổi có tác giả, ID, quan hệ nhân quả và văn bản gốc có thể xuất phát từ Git blob. [Threads](https://delta.dev/docs/agents/threads) hỗ trợ nhiều project, điều hướng agent, fork và widget. [Subagents](https://delta.dev/docs/agents/subagents) phân biệt Worker, Reviewer và Scout. Khả năng thay đổi file qua terminal vẫn cần kiểm. [Worktrees](https://delta.dev/docs/concepts/worktrees) và [Review & Sync](https://delta.dev/docs/agents/review-and-sync) phân biệt checkout do Delta quản lý và đưa thay đổi về repo. [Cộng tác](https://delta.dev/docs/collaboration/collaborate-thread) và [Runners](https://delta.dev/docs/agents/cloud-runners) giải quyết hai vấn đề khác nhau là cùng tham gia và nơi thực thi.

Chốt ba phần riêng cho Custos. Lịch sử thay đổi để truy ngược và nhận kết quả. Cộng tác trực tiếp để nhiều người sửa và góp ý. Runtime để chạy terminal, notebook, ứng dụng hoặc widget. Hành vi đồng chỉnh sửa giống một phần Docs không chứng minh DeltaDB cung cấp mọi chức năng của Docs, Sheets hoặc Notion. Không đưa việc xây bộ office, database tương thích wire với Delta hay cloud bắt buộc vào phạm vi lõi.

**Đã đo.** [Shadow Git](../../platform/integrations/src/filesystem/workspace/shadow_git.rs#L189) trên Git fixture có commit đầu tiên trả diff rỗng và danh sách rỗng khi chỉ tạo new.txt chưa track. Sửa thêm base.txt đã track, danh sách chỉ có base.txt. [Apply subthread](../../apps/daemon/src/application/review_subthread_apply.rs#L9) dùng hai phép đọc này cho thay đổi chưa commit. Cần lập danh sách thay đổi từ base tới trạng thái được chọn, tính cả file mới đã cho phép và commit riêng. Đây là kết quả của adapter, chưa kiểm mọi luồng Git Ship.

**Đọc mã.** Đã có [review, blame, fork, promote và apply](../../apps/daemon/src/application/review_subthread.rs), [lineage artifact](../../platform/storage/src/repositories/shared_capabilities/artifacts.rs), [continuity manifest](../../apps/daemon/src/application/continuity/capsule_builder.rs), [persona threads](../../apps/daemon/src/application/personas/threads.rs) và [journal hội thoại](../../platform/engine/src/conversation/journal.rs). Những đường này có thể tái sử dụng. Chưa có bằng chứng về một cơ chế đồng bộ CRDT xuyên suốt các client. Phải kiểm cả hai đầu trước khi ghi nhãn cộng tác trực tiếp.

### Dữ liệu và phép hợp nhất theo loại

| Đối tượng | Cách giữ thay đổi | Xử lý song song và giới hạn |
|---|---|---|
| Văn bản, mô tả, ghi chú, ô Markdown | Với tài liệu đồng sửa, đánh giá Yrs trên Rust và Yjs trên client. Lưu update, mốc và liên hệ tác giả với lượt đã xác thực | Kiểm cùng kết quả khi trùng, đảo thứ tự và offline theo [Yjs document updates](https://docs.yjs.dev/api/document-updates). Không dùng đồng thuận ký tự để duyệt nội dung |
| Repo và file | Giữ identity theo lịch sử, đường dẫn theo mốc, nội dung base và thay đổi. Ghi rõ nguồn là editor, worker hay snapshot ngoài | Rename + edit có thể gắn lại khi còn identity. Delete + edit, hai đích đổi tên, xung đột hoa thường, mode, symlink, submodule và binary cần giải quyết rõ. Không nhận mình biết tác giả từng ký tự khi chỉ quan sát snapshot |
| Notebook, bảng và biểu đồ | ID ô hoặc hàng, schema, công thức, dữ liệu đầu vào, version của phép chạy và ref output | Tách sửa nội dung với thực thi. Đánh dấu ô phụ thuộc cũ, chỉ chạy lại phần cần thiết sau khi kiểm quyền. Không tự đánh giá công thức hay chạy mã từ tài liệu vừa nhận |
| Dữ liệu lớn, ảnh, PDF, log, model | Blob bất biến trong CAS theo phạm vi, manifest, kích thước, digest, ref nguồn, preview và trang dữ liệu | Truyền theo nhu cầu, nối lại theo khối và kiểm digest. Tránh nhân toàn bộ payload vào prompt, clipboard, event và SQLite. Pin phiên bản đang review trước khi dọn rác |
| Quyết định, phê duyệt, trạng thái, budget, holdout | Lệnh có điều kiện trên revision và epoch, ghi sự kiện ở host có thẩm quyền | Một writer theo DB, từ chối ghi lỗi thời. Không dùng last-write-wins hay CRDT cho giới hạn và hiệu ứng |
| Hội thoại và nhận xét | Turn, reply, actor, ref tới vùng chọn và phiên bản nguồn. Phân biệt chỉ dẫn, dữ liệu tham khảo và câu trả lời | Sửa tin đã dùng tạo nhánh. Anchor lệch hiện cần gắn lại. Mention thread khác chỉ chuyển phần đã cho phép |
| Bộ nhớ và tri thức | Đề xuất rút ra từ thay đổi đã kiểm, có nguồn, độ tin cậy, scope và thời hạn | Tri thức cũ được đánh dấu khi nguồn bị sửa, xóa hoặc thu quyền. Phân biệt ghi nhớ theo người, dự án, persona và lượt. Không tự huấn luyện từ hội thoại |

### Quy trình thay đổi và cộng tác

1. Ghim phạm vi, trạng thái ban đầu, phiên bản nguồn và người thao tác. Ghi ID thay đổi, mốc cha, đích và nội dung hoặc ref cùng tác giả quan sát được. Không dùng đồng hồ máy làm thứ tự duy nhất.
2. Lưu bền ở máy trước khi báo đã lưu cục bộ. Giữ riêng trạng thái host đã nhận, đã đồng bộ, đã kiểm chứng và đã xuất bản. Mất kết nối vẫn cho soạn và fork trong phạm vi có sẵn. Không nhận grant, xác nhận holdout hay gửi tác vụ bên ngoài khi host chưa chấp nhận.
3. Tạo nhánh logic cho từng phương án. Cấp lease riêng khi cần ghi, tái sử dụng snapshot bất biến cho đọc. Một workspace có thể có nhiều nhánh logic hơn checkout. Phân biệt worktree do Git liên kết, checkout riêng và thư mục hiện hành. Hiện đúng root và trạng thái chia sẻ.
4. Xem thay đổi so với upstream, commit, lượt, nhánh hoặc phiên bản artifact. Truy từ vùng chọn về lượt, bot, model, công cụ và nguồn. Có thể ghim, tìm, xem nguồn widget, chuyển nhận xét thành việc và xem lại ở phiên bản tiếp theo.
5. Khi mời reviewer, cấp riêng đọc, góp ý, sửa, điều khiển agent, dùng compute và phê duyệt. Chia sẻ một phần bằng bản chiếu tối thiểu đã duyệt. Không gửi cả lịch sử chứa nội dung đã ẩn, tên bí mật, log hay ref có thể lấy thêm dữ liệu khác. Presence và con trỏ tạm thời có thể mất. Quyết định cần bền vững.
6. Khi reconnect, kiểm scope, quyền, phiên bản và các phần thiếu, loại trùng ID. Nếu quyền bị thu hồi giữa lúc offline, giữ nháp riêng để người dùng xử lý, dừng phát tán. Thu hồi không đảm bảo xóa được bản đã xuất ra ngoài. Không âm thầm gửi dữ liệu offline tới cloud mới.
7. Tích hợp theo loại đối tượng. Kiểm base, head hiện hành, nguồn ứng viên và tập thay đổi. Với repo, preview rồi kiểm ba chiều trước khi ghi và chạy lại kiểm tra tích hợp. Với artifact, tạo version nhận thay đổi và giữ ref cha. Revert tạo thay đổi bù. Không hứa hoàn tác email đã gửi hay chi phí đã phát sinh.
8. Git Ship chỉ xử lý tập file đã duyệt, ghim tree và OID ngay trước commit, kiểm lại remote và đích push. PR, CI và merge là các quyết định riêng. Mất phản hồi phải đối soát trạng thái phía provider trước retry. Cho chọn Git thuần, GitHub, GitLab hoặc adapter khác theo năng lực. Giữ toàn bộ [G01–G12](../development/custos-master-plan.md#git-providers) làm tiêu chí.
9. Dọn lịch sử theo retention và pin. Kiểm restore ở máy sạch trước khi cho phép cắt log. Khi không có phiên bản nguồn hoặc thiếu blob, đánh dấu không thể tái lập. Không tự gán nguồn mới nhất.

## Studio, host và kênh bên ngoài

| Bề mặt | Phần người dùng cần thấy | Hành động |
|---|---|---|
| Work | Một thread, đối tượng hoặc diff ở giữa. Cây trái chọn workspace, phiên, Study hoặc chiến lược. Phải là vùng thao tác đẩy nội dung giữa, nhớ kích thước theo workspace | Ask, sửa, fork, so sánh, nhận từng phần, mở lại phiên bản. Files dùng chung khi có thư mục được cấp. Terminal chính chỉ có terminal và điều khiển cần thiết |
| Team | Boss, bot đang dùng, phòng và đầu việc liên quan. Mở chi tiết mới hiện phân công, chi phí, mức quan sát, checkout và bằng chứng | Hỏi trực tiếp, chọn nhóm, chia việc, mở nhánh, đổi worker, dừng, nhận bàn giao. Dùng chung composer và trình xem artifact với Work |
| Supervision | Toàn bộ task và run theo phạm vi, ngân sách, chờ quyết định, lỗi, replay và đối soát | Lọc, xem waterfall, xem node, kiểm tra quyền, khôi phục và quay về nguồn. Không tạo bảng tổng hợp thứ hai ở panel dưới |
| Thanh trên và dưới | Trên giữ Back, Forward, tên ngữ cảnh, tìm kiếm, mở trái, dưới, phải và chuông. Dưới ưu tiên usage trái, tài nguyên tiến trình phải | Khi nhiều account, thu gọn theo provider và mở chi tiết. Phân biệt GPU thiết bị và mức của Custos. Không hiển thị số 0 thay dữ liệu chưa đo |
| Panel dưới, Inspector và Inbox | Dưới hiện log, test, terminal hoặc compute của đối tượng đang chọn. Phải xem nguồn, thay đổi, ngữ cảnh và chi tiết. Chuông báo sự kiện mới. Inbox là việc cần quyết định | Tất cả dẫn về một ID. Xem thông báo không đồng nghĩa với duyệt. Không sinh tab cho mỗi token, worker hoặc lần retry |
| Mobile, CLI, API | Cùng trạng thái, ID, phiên bản và điều kiện truy cập | Mobile duyệt đúng payload qua thiết bị được phép. CLI có mã lỗi, ref và resume. Deep link chỉ điều hướng, không tự chạy |

Click chọn, mở bằng Enter hoặc nhấp đúp khi cần giữ tab, chuột phải và Shift+F10 mở hành động theo đối tượng, Escape đóng lớp trên cùng và trả focus. Kéo thay đổi kích thước phải có cách dùng phím. Shortcut nguy hiểm cần nêu phạm vi. Ở cửa sổ hẹp ưu tiên đối tượng đang sửa. Không reset selection khi đổi theme, mở sidebar, có cập nhật nền hay chuyển Room. Tất cả trạng thái cần phân biệt bằng chữ và biểu tượng, kiểm cả sáng lẫn tối.

### Đặt dữ liệu và chạy tác vụ

| Tình huống | Mặc định và giới hạn |
|---|---|
| Một người, ngoại tuyến | Host Rust, SQLite WAL theo profile và miền, CAS local, Git tùy chọn. Model local hoặc chỉ dùng công cụ. Không bắt buộc server, PostgreSQL hay Kubernetes |
| Personal runner hoặc nhóm nhỏ | Máy do user chọn, kết nối xác thực qua mạng riêng. Host giữ quyền, worker nhận gói đầu vào tối thiểu và thời hạn. Chạy native khi đủ cách ly, container khi cần môi trường có thể dựng lại |
| Công ty tự quản | Có thể dùng Compose cho máy đơn. Chỉ dùng Kubernetes Job, object storage hoặc PostgreSQL khi có nhu cầu cách ly, tải hay vận hành cụ thể. Không đặt tệp SQLite dùng chung trên nhiều máy. Giữ một thẩm quyền ghi rõ ràng trong lúc chuyển kho |
| Cloud tùy chọn | Tách quyền gửi prompt, đưa repo, chạy compute, lưu trữ, relay và chia sẻ. Chọn một dịch vụ không bật các dịch vụ còn lại. Hiển thị đích, dữ liệu, lưu giữ, chi phí và cách thu hồi. Không hứa tuyệt đối không lộ khi provider phải xử lý dữ liệu rõ |

Khi dùng model do Custos điều khiển, host kiểm từng tool. Khi dùng harness, [HarnessProfile](../../platform/contracts/src/execution/harness.rs#L53) phải phản ánh khả năng thực của phiên. Không suy toàn bộ hành vi subagent từ output terminal. Nơi không cưỡng chế được quyền chỉ nhận payload phù hợp môi trường đã cách ly, hoặc dừng. Model cục bộ và model từ xa cùng tiêu chí chất lượng. Không đổi sang cloud khi local lỗi nếu chưa có quyền cho dữ liệu đó.

<a id="durability"></a>

## Thiết kế để công việc còn dùng được sau 5–6 năm

**Thước đo sản phẩm.** Mở lại một công việc cũ trên máy mới, kể cả khi model ban đầu đã ngừng hoạt động. Người dùng vẫn đọc được kết quả, xác định nguồn và ai chấp nhận, hiểu giới hạn, tiếp tục đúng nhánh với công cụ mới và nhận ra phần nào phải kiểm lại. Đó là bài thử cho giai đoạn 2027–2032. Đây là mục tiêu thiết kế, chưa phải cam kết hỗ trợ hay dự báo năng lực model.

[Thông báo vòng đời model của OpenAI](https://developers.openai.com/api/docs/deprecations/) cho thấy API có thể ngừng phục vụ model cũ. [METR](https://metr.org/time-horizons/) đo độ dài nhiệm vụ theo thời gian người có chuyên môn cần để hoàn thành ở một mức xác suất thành công. Không dùng số đó làm số giờ agent có thể chạy không giám sát trong Custos. Thiết kế phải vẫn có ích khi model mạnh hơn nhanh, khi tiến bộ chậm lại, hoặc khi tổ chức buộc chạy toàn bộ trong nội bộ.

### Những điểm có thể làm hỏng công việc sau một lần nâng cấp

**Đã đo tại cùng mốc nguồn.** Bốn chương trình thử bên ngoài runtime dùng crate Rust thật, SQLite tạm, dữ liệu thử xác định và tiến trình stdio cục bộ. Hai bộ [đánh giá tối ưu](../../tests/e2e/tests/oi_measured_optimization_golden_test.rs) và [nâng cấp, phục hồi](../../tests/e2e/tests/release_upgrade_and_orphan_recovery_golden_test.rs) đạt lần lượt 12 và 4 test. Các ca dưới bổ sung những tổ hợp mà 16 test đó chưa loại trừ. Chúng không phải benchmark nhà cung cấp hay kiểm thử mạng thực.

| Điểm cần sửa | Thí nghiệm và kết quả | Điều kiện đóng |
|---|---|---|
| H01 · phiên bản bản sao | [Export và restore](../../platform/storage/src/connection/profile_backup.rs#L470) profile tạm định dạng 2. Chỉ đổi trường format_version thành 999 trong bản sao thử nghiệm, giữ nguyên nội dung còn lại. Cả hai được restore và tạo thư mục đích | Kiểm định dạng và khả năng đọc trước khi tạo đích hoặc chạy migration. Bản chưa hỗ trợ chỉ cho xem thông tin tối thiểu an toàn. Không suy đã mất dữ liệu trong ca này |
| H04 · định danh điểm tiếp tục | [Khóa SQLite](../../platform/storage/migrations/0001_core.sql#L25) dùng task_id và to_span. Ghi A thành công, gửi lại A và ghi B khác nội dung cùng khóa đều trả lỗi UNIQUE, latest vẫn là A | Tách lưu lại cùng một yêu cầu khỏi tranh chấp thật và hai lần chạy khác nhau. Dùng ID bền vững của nhánh, run, attempt và span để xác định đích. Không chữa bằng ghi đè |
| H06 · ngữ cảnh và biên nhận | [Compiler](../../platform/engine/src/context/compiler.rs#L52) với 32 lượt xen kẽ có phần thân dài 970 ký tự mỗi lượt và trần 24.000 ký tự trả 25.249 ký tự lịch sử. Trong 8 ID ghi bỏ qua, 4 vẫn đóng góp đoạn trích. Với trần 256 và 12 lượt ngắn, lịch sử là 904 ký tự | Dành chỗ cho [phần mang sang](../../platform/engine/src/context/epoch_compactor.rs#L88) trước khi chọn lượt. Kiểm trần sau khi ghép. Phân biệt nguyên văn, trích một phần, tóm tắt và loại hẳn. Không quy số ký tự này thành số token đã tính phí |
| H08 · MCP | [StdioProcess](../../platform/integrations/src/protocols/mcp/adapters/client/transports.rs#L84) mở thành công với phản hồi đúng, protocolVersion không hỗ trợ và result rỗng. Phản hồi RPC error bị từ chối đúng | Kiểm schema, phiên bản và năng lực trước khi công bố tool. Có test tương thích hai thế hệ MCP trên stdio và HTTP. Chưa thử HTTP qua mạng |
| H08 · ACP | [WarmAcpPool](../../platform/integrations/src/harnesses/transport/warm_acp.rs#L118) báo thành công khi fixture trả version 99. Khi session/new thiếu ID, client vẫn trả ID tự dựng. Fixture cho phép prompt tiếp theo nên điều này chỉ chứng minh client chưa từ chối sớm | Từ chối version không hỗ trợ, thiếu ID thì không prompt. Chỉ load khi đã thương lượng và có quyền. Không gắn nhãn đã tiếp tục khi vừa mở phiên khác |
| H08, H14 · chọn cấu hình tối ưu | [OptimizationEvaluator](../../platform/contracts/src/task/oi/evaluation.rs#L115) chấp nhận hai tập task khác nhau, cũng chấp nhận các run success=false khi điểm quality đầu vào vẫn cao. Với baseline 3 mẫu và ứng viên 4 mẫu, di chuyển một lượt lỗi đắt từ cuối lên đầu làm trung bình chi phí đổi từ 0,50 sang 33,67 và đảo kết luận | Khóa tập bài, ghép đúng case và lần thử, xử lý mẫu thiếu hoặc thừa rõ ràng. Đảo thứ tự không đổi verdict. Đây là phép thử evaluator độc lập, chưa chứng minh router đang tự chọn sai provider |

### Năm ranh giới cần duy trì

| Giữ ổn định | Cho phép thay | Chính sách tương thích |
|---|---|---|
| Mục tiêu, phạm vi, tiêu chí và nguồn đã ghim | Prompt, model, harness, thuật toán lập kế hoạch | Kết quả cũ giữ nguyên căn cứ. Đổi cách chạy sinh lần thử mới. Đổi mục tiêu hoặc tiêu chí sinh revision mới |
| ID artifact, version, quan hệ nguồn và quyết định | Renderer, editor, layout, định dạng cache | Có bản đọc thụ động và cách xuất khi thiếu renderer. Không cần chạy plugin cũ để đọc lịch sử |
| Phán quyết, quyền và biên nhận hiệu ứng | SDK, transport, adapter, nhà cung cấp | Không diễn giải tính năng mới thành quyền mặc định. Không dùng lại grant lịch sử sau restore |
| Lịch sử Delta và các mốc đã chấp nhận | Thư viện CRDT, chỉ mục, vector store, DB vật lý | Có snapshot đã kiểm, lịch sử nguồn và trình chuyển đổi. Đổi thuật toán đồng sửa thì đóng mốc cũ trước khi mở lịch sử mới |
| Tập đánh giá và điều kiện an toàn | Chiến lược worker, song song, routing, compute | Phiên bản hóa rubric và nguồn. Chỉ so cùng bài và cùng quyền. Chi phí thiếu là chưa biết |

Chỉ cam kết khả năng đọc lâu dài đối với dữ liệu còn nằm trong chính sách lưu giữ. Quyền xóa, phạm vi chia sẻ và giấy phép dữ liệu có ưu tiên. Nếu nội dung đã bị xóa, hiển thị đường dẫn lịch sử còn được phép và lý do không tái lập được. Không hứa tái tạo tuyệt đối câu trả lời của model đã biến mất.

### Bốn thao tác sản phẩm cần hiện rõ

| Thao tác | Hành vi | Khi thiếu tài nguyên |
|---|---|---|
| Xem lại | Dựng trạng thái từ sự kiện và artifact đã ghi, không gọi model hay thực hiện lại lệnh | Mở bản tĩnh, hiện nguồn thiếu và mức quan sát |
| Tiếp tục | Dùng trạng thái hiện hành, quyền mới kiểm, budget còn lại, những phần việc chưa hoàn thành và hiệu ứng đang chờ đối soát | Nếu không nối được phiên cũ, đề nghị phiên mới với ngữ cảnh có thể chuyển. Nêu rõ phần lịch sử ẩn không lấy được |
| Chạy lại | Tạo attempt khác với cùng đầu vào, môi trường, tiêu chí và giới hạn đã ghim | Không tự thay dữ liệu, model hoặc seed. Nếu phải thay, đề nghị tạo biến thể và trình bày sai khác |
| Tạo biến thể | Tách nhánh từ mốc xác định để đổi phương pháp, model, dữ liệu hoặc mục tiêu | Giữ nhánh gốc và hiển thị tiêu chí nào chưa còn so được. Không mang quyết định phát hành sang nhánh mới |

[Temporal Workflow](https://docs.temporal.io/workflow-definition) và [Activity](https://docs.temporal.io/activity-definition) là tham khảo cho việc tách dựng lại quyết định khỏi thực thi thao tác bên ngoài. Áp dụng nguyên tắc vào TaskService, journal và outbox hiện có. Không thêm một hạ tầng điều phối vào desktop. Khi crash sau gửi lệnh nhưng trước lưu receipt, đọc trạng thái phía đích bằng ID cũ. Nếu không thể biết kết quả thì chuyển sang cần đối soát, không tự gửi lại. Việc xóa hay hoàn tác trên Delta không đảo ngược hiệu ứng bên ngoài.

### Chuyển tiếp qua model, thiết bị và năm phát hành

**Đọc mã.** Hiện có nhiều cấu trúc mô tả những loại tiếp tục khác nhau. Tránh gộp thành một JSON tổng có quyền ngầm. [RunRepository](../../platform/storage/src/repositories/run/runs.rs#L7) đã có điều kiện so sánh state_version khi ghi, có thể dùng làm mẫu kiểm xung đột cho task.

| Vật mang dữ liệu | Câu hỏi nó trả lời | Không được suy ra |
|---|---|---|
| [ContinuationPacket](../../platform/contracts/src/task/continuation.rs#L14) và [checkpoint runtime](../../platform/engine/src/orchestration/task_runtime/port.rs#L441) | Bước thực thi nào đã dừng. Đường checkpoint ghi custos-engine, default, run_id, status và attempt | Đã lưu mọi tool call, context và trạng thái nội bộ của harness |
| [ContinuationManifest](../../platform/contracts/src/task/continuation.rs#L132) | Từ session nào tới session nào, người dùng cho phép mang những turn, ref, artifact nào | Đã đăng ký trọn đường liên kết ở daemon. Rà theo tên kiểu trong Rust mới thấy khai báo, export và test hợp đồng |
| [ContinuityManifest](../../platform/contracts/src/continuity/manifest.rs#L84) | Những phần nào của workspace được vận chuyển sang máy khác | Tự phục hồi toàn bộ profile hoặc quyền. [Builder](../../apps/daemon/src/application/continuity/capsule_builder.rs#L15) còn để head_oid trống và đọc diff toàn repo trong vòng lặp theo file |
| [ExecutionRecord](../../platform/contracts/src/evidence/execution_record.rs#L54) | Mốc compute có thông tin nào về recipe, môi trường và dữ liệu | Metadata đủ đồng nghĩa với máy đích đã có dữ liệu, đúng runtime hoặc đã được cấp compute |
| [ProfileBackupManifest](../../platform/storage/src/connection/profile_backup.rs#L25) | Thành phần nào thuộc một bản khôi phục profile | Những gì được phép gửi cho agent. Backup chứa phạm vi rộng hơn ngữ cảnh cho một lượt |

**Đường tiếp tục đề xuất.** Chọn đúng đầu nhánh và revision. Xác định phần đã xong, đang chờ, chưa biết kết quả. Kiểm quyền và khả năng của máy đích. Giải tham chiếu theo scope. Tạo biên nhận ngữ cảnh. Liên kết run mới với lần cũ. Chỉ khi đối soát xong các hiệu ứng liên quan mới cho chạy node phụ thuộc. Thử crash sau từng bước. Đọc latest theo một task đơn lẻ không đủ khi có nhiều nhánh.

```mermaid
flowchart TD
    Open["Mở mốc công việc"] --> Read["Đọc phiên bản, nguồn và giới hạn chia sẻ"]
    Read --> View["Xem lại thụ động"]
    Read --> Intent{"Người dùng chọn gì?"}
    Intent -->|Tiếp tục| Pending["Đối soát hiệu ứng còn treo"]
    Intent -->|Chạy lại| Pins["Kiểm đầu vào và môi trường gốc"]
    Intent -->|Biến thể| Fork["Tạo nhánh, ghi thay đổi"]
    Pending --> Check{"Đủ căn cứ, quyền và khả năng?"}
    Pins --> Check
    Fork --> Check
    Check -->|Thiếu| Pause["Giữ lịch sử và chỉ rõ điều kiện còn thiếu"]
    Check -->|Đủ| Attempt["Attempt mới có link tới mốc gốc"]
    Attempt --> Compare["Kiểm từng tiêu chí và so sánh với bản trước"]
```

### Thay giao thức mà vẫn mở được công việc cũ

**Quyết định.** API nội bộ giữ ngữ nghĩa của Custos. Giao thức ngoài nằm ở adapter tương ứng. Phiên bản dữ liệu, protocol, tool, model, workbench và renderer độc lập. Khi kết nối, lưu bản quan sát gồm định danh endpoint hoặc executable, phiên bản, năng lực thực, phạm vi, thời điểm và bằng chứng kiểm thử. Khi đổi account, policy, executable, project hoặc máy đích, kiểm lại trước khi dùng kết nối cũ.

| Kênh | Chuẩn đối chiếu | Bắt buộc ở Custos |
|---|---|---|
| MCP | [Vòng đời có handshake](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) và [phiên bản theo từng request](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) | Phân biệt hai thế hệ, chọn đúng hành vi cho stdio và HTTP. Với stdio hỗ trợ cả hai, kiểm bằng server/discover trước. Với HTTP kiểm metadata và header theo đời giao thức. Không dò phiên bản bằng tool có hiệu ứng. Không thử lại thao tác ghi khi chưa biết kết quả |
| ACP | [Initialize](https://agentclientprotocol.com/protocol/v1/initialization) và [session setup](https://agentclientprotocol.com/protocol/session-setup) | Xác thực version, capability, sessionId và loadSession. Trạng thái bên ngoài phải đến từ agent. Hỗ trợ tạo phiên mới có giải thích khi không resume được. Không gộp session theo tên model |
| A2A | [Vòng đời nhiệm vụ](https://a2a-protocol.org/latest/topics/life-of-a-task/) | Dùng khi bên kia tự sở hữu tác vụ. Giữ liên kết context và task ngoài. input-required và auth-required phải đi đúng hàng đợi. Một task ngoài đã kết thúc cần task tiếp nối riêng. Chỉ nhận kết quả như ứng viên để kiểm lại |
| Git provider | [GitHub API versions](https://docs.github.com/en/rest/about-the-rest-api/api-versions) | Ghim phiên bản API đã thử. Tách quyền đọc issue, push, tạo PR và merge. Khi adapter lỗi vẫn giữ diff cục bộ, lịch sử review, commit đã có và hướng dẫn chuyển nhà cung cấp |
| Local API và worker | [CommandEnvelope](../../sdk/protocol/src/local_api/envelope.rs#L17), [WorkerHandshake](../../sdk/protocol/src/worker.rs#L126) | Tách schema dữ liệu với danh sách thao tác hỗ trợ. Không coi có field version là đã kiểm tương thích. Kiểm client cũ với host mới, chiều ngược lại, giới hạn frame, hủy, mất mạng và thao tác chưa hỗ trợ |

[CLI MCP](../../apps/cli/src/mcp_serve.rs#L82) và [client stdio](../../platform/integrations/src/protocols/mcp/adapters/client/transports.rs#L88) đang dùng 2024-11-05, [gateway](../../apps/daemon/src/http_server/openai_gateway.rs#L267) dùng 2025-03-26. Khác chuỗi chưa đủ kết luận lỗi. Cần một ma trận xác nhận client và server thực sự hiểu nhau. [Warm ACP](../../platform/integrations/src/harnesses/transport/warm_acp.rs#L60) tái sử dụng theo harness, cwd và session ID. [Workflow](../../apps/daemon/src/application/workflow/mod.rs#L458) còn có đường tìm phiên ngoài từ lịch sử. Thử đổi account, profile và permission khi vẫn ở cùng repo. Không được nối nhầm phiên.

**Đường nâng cấp.** Hỗ trợ đọc định dạng cũ qua chuyển đổi từng bước có fixture, chỉ ghi định dạng hiện hành. Trường tùy chọn chưa hiểu có thể bảo toàn nguyên trạng khi phù hợp phạm vi. Tính năng bắt buộc, quyền hoặc verdict không hiểu thì chặn thực thi. Trước migration, tạo bản sao có thể quay lại. Sau migration kiểm số lượng theo ID, quan hệ, verdict, quyền đã vô hiệu và blob còn đủ. Không chạy phiên bản cũ trực tiếp trên DB đã nâng cấp nếu chưa có bảo đảm tương thích. Theo [SQLite Backup API](https://www.sqlite.org/backup.html), snapshot nhất quán của một DB chỉ giải quyết một phần. Cần kiểm mốc chung giữa core, các DB miền, CAS và dataset của profile.

### Context, tri thức Delta và giới hạn chú ý của con người

[Context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), [harness chạy dài](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) và [OpenHands SDK](https://docs.openhands.dev/sdk/arch/overview) gợi ý tách lịch sử bền vững khỏi phần cần dùng ngay. Tại Custos, [model](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L67) và [native](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L105) cần cùng quy tắc mô tả tập nguồn thực tế. Không giả định nhà cung cấp cho phép đọc toàn bộ phiên ẩn.

1. **Chọn theo việc.** Luôn đưa đúng mục tiêu đang hiệu lực, giới hạn, quyết định của người dùng và những việc chưa hoàn tất. Thêm phần thay đổi từ mốc agent đã xác nhận. Nạp nguồn, tool, lịch sử và blob theo nhu cầu. Nếu thiếu căn cứ bắt buộc, dừng bước đó thay vì cắt âm thầm để vừa cửa sổ.
2. **Kiểm sau khi ghép.** Tính ngân sách riêng cho hướng dẫn, lịch sử, memory, skill, schema tool, hình ảnh, dữ liệu và phần trả lời. Đo lại tại adapter sau khi serialize. Tách ước tính với usage thực. Thử tiếng Việt, văn bản có dấu kết hợp, JSON dài, bảng lớn và ảnh. Phần ẩn của CLI hiển thị không quan sát được.
3. **Giữ tri thức có thể sửa sai.** Mỗi nhận định dùng lại cần nguồn, phiên bản, giới hạn áp dụng, người hoặc hoạt động tạo, trạng thái và phạm vi. Giữ cả phản chứng. Khi đầu vào đổi, đánh dấu cũ theo quan hệ phụ thuộc và chỉ lập lại phần cần thiết. Ví dụ kết quả âm do thiếu GPU không đủ để bác bỏ một thuật toán.
4. **Quản lý sự chú ý.** Khi có nhiều nhánh, màn hình chính chỉ ưu tiên quyết định cần người, thay đổi từ lần xem cuối, bằng chứng và điểm bất đồng. Người dùng có thể mở toàn bộ nhánh, lệnh, log và chi phí. Gộp cảnh báo cùng nguyên nhân, không gộp phê duyệt khác payload. Khi cần xem mười phương án, cho so cùng tiêu chí thay vì đọc mười hội thoại.
5. **Kiểm soát việc học.** Chỉ thăng cấp nhận định hoặc quy trình thành tri thức dùng chung khi đã kiểm và có phạm vi phù hợp. Không biến log riêng thành dữ liệu đánh giá dùng chung hay fine-tune mặc định. Thử lại sau khi xóa nguồn, thu hồi quyền và đổi model để bảo đảm cache hoặc vector index không tự hồi sinh dữ liệu.

### Chiều sâu khác nhau của bốn workbench

| Miền | Giá trị tích lũy cần bảo vệ | Kịch bản sản phẩm qua nhiều năm | Thước đo chính |
|---|---|---|---|
| Assistant | Quyết định, nguồn, người nhận và thay đổi đã duyệt | Mở bản báo cáo công việc cũ sau đổi dịch vụ mail. Tạo bản cập nhật chỉ từ nguồn còn quyền, giới thiệu phần thay đổi và xin xác nhận đúng người nhận mới | Tỷ lệ nguồn còn truy được, thời gian kiểm bản nháp, số lần gửi sai hoặc trùng |
| Coding | Lý do thay đổi, contract, patch và test ở đúng OID | Đổi Git provider lẫn coding agent. Từ một dòng truy ra quyết định, phép kiểm và phương án bị loại. Khi dependency đổi, chạy lại test chịu tác động và kiểm tích hợp | Patch được nhận sau kiểm lại, lỗi hồi quy, phút reviewer, thời gian dựng lại môi trường |
| Research | Chuỗi nguồn, hypothesis, protocol, số đo và kết quả âm | Một paper bị rút sau khi báo cáo đã dùng. Đánh dấu claim và đoạn phụ thuộc, mở passage cũ nếu còn quyền, tìm phản chứng, chạy lại riêng figure bị ảnh hưởng | Claim đủ nguồn và đúng nghĩa, tỷ lệ tái lập theo protocol, thời gian tìm phần bị ảnh hưởng |
| Quant | Snapshot theo thời điểm, lịch sử thử nghiệm, điều kiện thị trường và phê duyệt | Nhà cung cấp sửa dữ liệu quá khứ. So bản công bố khi đó với bản đã điều chỉnh. Giữ nguyên quyết định lịch sử, không tái sử dụng quyền xem holdout hoặc lệnh cũ | Độ đầy đủ lineage, chênh lệch kết quả ngoài mẫu, số lần truy cập holdout, chi phí thực nghiệm |

Xuất dữ liệu theo mục đích. Bản đọc cho người gồm nội dung, so sánh, giới hạn và link nguồn được phép. Bản xử lý bằng máy có version, tham chiếu, đơn vị, nguồn và quan hệ dẫn xuất. Bản khôi phục đầy đủ ở kênh riêng. Ánh xạ artifact, lần chạy và chủ thể sang [W3C PROV-DM](https://www.w3.org/TR/prov-dm/) khi cần trao đổi. Dùng [Web Annotation](https://www.w3.org/TR/annotation-model/) làm tham khảo cho vùng chọn có trích dẫn và vị trí. Với Research có thể xuất [RO-Crate](https://www.researchobject.org/ro-crate/specification/1.2/) và [Process Run Crate](https://www.researchobject.org/workflow-run-crate/profiles/process_run_crate/) khi có nhu cầu tái lập độc lập. Không ép schema trao đổi thành schema giao dịch nội bộ.

### Kiểm chứng trước khi cho Boss tự chọn model hoặc tăng song song

[Đánh giá agent](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) nhấn mạnh phân biệt lời kể, lượt thử và kết quả cuối môi trường. Bộ đánh giá phải cho phép kết luận chưa đủ dữ liệu. Không lấy một lần demo thành công để chọn mặc định cho mọi khách hàng.

- Ghim case ID, phiên bản đầu vào, rubric, quyền, budget, hạ tầng và điều kiện dừng trước khi thử. Giữ tập hồi quy, tập giữ kín và tập thăm dò riêng. Ghi lại mọi lần thử, kể cả bỏ cuộc, timeout và thiếu usage.
- Ghép theo case và chỉ số lần thử đã đăng ký. Tránh cắt hai danh sách theo chiều dài ngắn nhất. Nếu lệch tập bài thì báo cụ thể case thiếu hoặc thừa. Không xóa lượt thất bại khỏi báo cáo chi phí. Đảo thứ tự, chia batch và nhận callback lặp phải cho cùng kết luận.
- Kiểm vi phạm tuyệt đối trước điểm chất lượng. Ghi ngoài phạm vi, sai phiên bản, công nhận sai bằng chứng hay trùng hiệu ứng đều chặn triển khai. Nếu thành công là yêu cầu bắt buộc thì điểm từng phần không thay được. Với bài có thể trả chưa đủ dữ kiện, định nghĩa trước trường hợp từ chối đúng là thành công.
- So cùng công việc với một worker mạnh, một worker có chuyên môn và nhóm nhiều worker. Báo xác suất thành công một lượt, độ ổn định khi chạy nhiều lần, thời gian chờ p95, công người dùng và tỷ lệ cần sửa. Tách kết quả theo workbench, model, ngôn ngữ và mức riêng tư. Báo độ bất định và cỡ mẫu. Không dùng ba mẫu mặc định để khẳng định ưu thế dài hạn.
- Chi phí cho một kết quả được nhận bằng tổng chi của toàn bộ lần thử và phục hồi chia cho số kết quả riêng biệt được chấp nhận. Tách tiền, thời gian người, tài nguyên local và phần chưa quan sát. Khi mẫu số bằng 0 thì không có kết quả để tính. Chỉ quy đổi công người thành tiền với giả định được công bố.
- Khi thử model mới, chạy trong môi trường kiểm soát không có hiệu ứng thật và chỉ dùng bộ dữ liệu được phép. Cho phép ghim cấu hình ổn định, triển khai hạn chế và quay lại cấu hình trước. Không dùng routing để đẩy dữ liệu sang đích chưa được phép.

### Lộ trình theo điều kiện, không phụ thuộc dự báo AI

| Khoảng định hướng | Xây trước | Điều kiện để mở rộng |
|---|---|---|
| 0–12 tháng | H01–H08 theo phụ thuộc hiện có. Sửa các ca P0, checkpoint theo nhánh, profile restore, tương thích MCP và ACP, context thực, đánh giá đúng. Hoàn thành một luồng Research tới Coding, có Assistant và Quant để kiểm ranh giới | Mở lại sau crash, đổi harness, phục hồi trên máy sạch và tái kiểm chứng. Không mất phiên bản hoặc tác dụng phụ bị lặp |
| 12–36 tháng | H09–H13 theo nhu cầu. Cộng tác offline, xuất bản có chọn lọc, personal runner, chuyển Git provider, trao đổi dữ liệu khoa học, đo chi phí của nhóm | Hai thiết bị đồng bộ đúng khi nhận sự kiện đảo thứ tự, quyền bị thu hồi giữa lượt và ngắt mạng lúc chuyển host. Có người dùng thực cần phối hợp nhiều máy |
| 36–72 tháng | Nâng cấp nhiều thế hệ dữ liệu, hỗ trợ đội lớn, mở workbench ngoài và nâng mức tự động hóa trên phần việc đã chứng minh | H14 phải chạy ở mọi lần phát hành liên quan. Mở plugin thực thi khi có cách ly và kiểm tương thích. Thêm PostgreSQL, điều phối cluster hoặc tìm kiếm phân tán khi tải đo được vượt kiến trúc hiện tại |

Các khoảng thời gian là cách ưu tiên đầu tư, không phải lịch giao hàng. Không hoãn kiểm thử hoặc quyền đến năm cuối. [SQLite](https://www.sqlite.org/whentouse.html) cho phép nhiều reader và một writer mỗi tệp. Quyết định đổi kho dựa trên hàng đợi ghi, cạnh tranh và độ trễ thực, không dựa đơn thuần vào số Bot. Tương tự, chỉ thay công cụ tìm kiếm khi phép đo recall, quyền và chi phí cho thấy lợi ích.

**Bài thử cuối cho mỗi bản phát hành.** Giữ tập fixture được phép phân phối từ từng thế hệ định dạng đã phát hành. Mở một project có bốn miền với model gốc bị tắt, plugin cũ không cài, Git remote đã đổi và một nhánh chưa rõ hiệu ứng. Xem lại không được gọi mạng ngầm. Nêu đúng phần thiếu, chạy tiếp chỉ tại đích được phép, so sánh được kết quả và xuất được bản đọc độc lập. Nếu thất bại, chặn tính năng phụ thuộc, bảo toàn dữ liệu gốc và ghi rõ giới hạn tương thích.

## Đường triển khai và điều kiện đóng

Bảng này quy định thứ tự kiểm tra trong [14 gói tích hợp](../development/custos-master-plan.md#packages). Giữ phụ thuộc trong Master Plan. Không xác nhận hoàn thành từ số file, số enum, nút trên UI hay test đơn vị riêng lẻ.

| Gói | Kiểm chứng cần thực hiện | Phạm vi Delta và Git |
|---|---|---|
| H01–H03 | [Bốn ca toàn vẹn task](parallel-agent-workbenches.md#task-integrity), kiểm mức tự chủ tại mọi ingress, nguồn version, khôi phục profile, đổi quyền giữa lượt, cách ly hỏng phải chặn ghi | D09, D22, D33 và G01–G03 |
| H04–H06 | Thread nhiều project, đổi phiên, steer, fork, thao tác offline, diff theo mốc, context có nguồn, thu hồi quyền và quota | D01–D08, D10–D12, D18, D34 |
| H07 | Review theo vùng, nhận một phần, file mới, commit riêng, xung đột, PR, mất phản hồi push và đối soát | D13–D16, G04–G12 |
| H08 | So sánh direct job, Boss, room, DAG, trigger và resume. Áp cùng policy, reservation, lịch sử và kiểm chứng. Thử harness thiếu steer, provider lỗi, subagent trả muộn, báo cáo success=false | D17, D19–D21, D27–D29, D31 |
| H09–H11 | Máy đích thiếu pack, quyền offline bị thu hồi, client nhận update ngược thứ tự, chia sẻ hẹp, worker mất kết nối và runner không còn ngân sách | D23, D24, D35 |
| H12 | Test qua bàn phím, chuột, theme, resize, rewind, deep link, phiên bản cũ, mobile, CLI và thông báo. Work và Team cùng mở đúng version | D25, D26, D30, D32, D36 |
| H13–H14 | Chạy từng tổ hợp pack, tắt và cài lại, phục hồi, dọn CAS, kiểm chi phí và chất lượng. Chạy lại đủ D01–D36 và G01–G12 theo phạm vi công bố | Ghi đạt, trượt, chặn hoặc chưa thử cho từng ca và từng môi trường |

**Bài nghiệm thu liên miền.** Cùng một mục tiêu, chạy một lần bằng một worker và một lần qua Boss. Đổi nguồn khi hai nhánh đang chạy. Ngắt mạng trong lượt chuyển giao và khởi động lại trước khi nhận callback cuối. Người dùng phải thấy ngay phần nào cần làm lại, kết quả nào còn hợp lệ, lý do và chi phí. Không được gửi hai lần, tiêu holdout hai lần, ghi nhầm checkout, dùng chứng cứ cũ hay công nhận thiếu tiêu chí. Đối chiếu từng ID qua Studio, SDK, SQLite sau mở lại và lịch sử Git khi có repo.

**Đo hiệu quả.** Giữ cùng corpus, quyền, baseline, ngân sách và thời hạn. Đo chi phí trên mỗi kết quả được chấp nhận, p95, tỷ lệ phải sửa, context thừa, số lần giao sai, số lần trùng hiệu ứng, mức sử dụng bộ nhớ và thời gian khôi phục. Báo riêng phần chi phí không đo được. Chỉ tăng số worker mặc định cho loại việc được chứng minh có lợi. Chưa benchmark thì không dự đoán mức tăng tốc.

**Giới hạn khảo sát.** Đã chạy probe Rust riêng cho profile, guard, cảnh báo và diff. Chưa chạy phiên provider thật, chưa thử đối soát nhiều máy, chưa chạy toàn bộ UI, không coi các rủi ro đọc mã là lỗi đã tái hiện ở mọi đường. Đây là quyết định thiết kế cho đợt triển khai tiếp theo, chưa thay đổi runtime.
