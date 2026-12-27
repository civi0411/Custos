# Điều phối nhiều agent và harness trên bốn workbench

Bản đối chiếu kỹ thuật tại `vi / 18b311b0`. [Master Plan](../development/custos-master-plan.md) giữ thứ tự triển khai. [Báo cáo nguồn](../development/custos-source-audit-and-refactor.md) mô tả platform và baseline trước đó. Tài liệu này giải thích phần cần thay ở T1.7–T1.17, T2, T3, H03–H12 và G03–G09. Các quyết định thiết kế bên dưới là đề xuất. Chưa phát hành tính năng hay sửa runtime.

## Quyết định trọng tâm

Giữ một host Rust quản trị các phiên model, harness và worker. Mỗi workbench sở hữu cách chia việc, miền dữ liệu, điều kiện tiếp nhận kết quả và thao tác người dùng. Platform giữ danh tính, ngân sách, quan hệ phụ thuộc, quyền, cách ly, ghi nhận, hủy và phục hồi. Mỗi harness vẫn điều khiển vòng làm việc riêng trong phạm vi được cấp. Một CLI chỉ có terminal không được gắn nhãn có đầy đủ khả năng kiểm soát tool.

Trước khi thêm agent, phải trả lời được bốn câu cho từng nhánh. Nó được xem và thay đổi gì? Nó đang chạy ở đâu và dùng ngân sách của ai? Bằng chứng nào cho phép nhận kết quả? Khi dừng giữa chừng, hiệu ứng nào thực sự đã xảy ra? Thiếu câu trả lời thì chỉ cho lập kế hoạch hoặc đọc trong phạm vi đã kiểm chứng. Đặc biệt, tạm khóa tự hợp nhất từ T4 và không nâng số worker ghi mặc định cho tới khi vượt cổng cách ly và kiểm chứng.

## Bằng chứng mới từ đường thực thi

Đã kiểm tra lại bộ file, đối chiếu hash CodeGraph, dùng explore cho năm cụm runtime và workbench, tìm caller ở cả daemon và engine. Cần phân biệt helper được export, code chỉ thấy caller ở test, nhánh được bootstrap và hành vi thực sự tái hiện. Không suy phiên chạy ngoài đời từ tên topology.

### Các ca đã tái hiện

| Tầng | Thử nghiệm cục bộ | Kết quả ở phiên bản khảo sát | Kết quả bắt buộc sau sửa |
|---|---|---|---|
| Workspace | Tạo Git repo tạm có commit chứa marker.txt. Gọi đúng constructor của bootstrap, cấp lease rồi chạy git rev-parse từ lease | Không có marker. Git nhận root của repo gốc. Thư mục mới không phải checkout Git độc lập | Root khớp đúng lease, baseline khớp OID đã ghim, sửa file và index ở A không đổi B hoặc repo gốc |
| T4 | Đưa vào IntegrationOracle đúng một kết quả Abstain, sau đó thử riêng Partial | Cả hai được Approved với payload rỗng | Chưa đủ bằng chứng. Không gọi merge, không đánh dấu hoàn thành |
| Độ phủ | Cần A và B, A đạt, B thất bại. Ngưỡng 75%. Gửi lại A hai lần | A,B bị từ chối. A,A,A,B lại được duyệt | Retry không thay đổi độ phủ. Tính trên danh sách công việc đã chốt, chỉ một kết quả hợp lệ trên mỗi mục |
| T5 | Gọi synthesise với một kết quả gồm 210 chữ ế | Panic khi cắt chuỗi ở byte 300 giữa ký tự. Đã bắt panic trong probe | Tóm tắt tại biên UTF-8 hợp lệ, giữ liên kết bản đầy đủ. Kiểm thêm emoji và dấu kết hợp |
| Research | Chạy schema thật trên SQLite bộ nhớ, chèn nguồn vào hai Study, thực thi câu SELECT của list_sources | Trả cả hai ID không phân biệt study | Chọn study A chỉ trả nguồn của A và các bản liên kết có quyền. Truy vấn toàn thư viện phải là chức năng tường minh |
| Assistant | Chạy SQL upsert của save_draft_sync trên schema thật. Lần lượt ghi bản 1, 3 rồi 2 cùng ID | Bản 2 thay bản 3 | Kiểm expected revision và trạng thái khóa cùng transaction. Giữ bản muộn thành nhánh có thể so sánh |

Bốn ca đầu dùng thư viện Rust thật. Hai ca SQL chỉ kiểm repository ở cấp câu lệnh, không chứng minh người dùng đã đọc chéo dữ liệu, vượt authorization hoặc gửi nhầm tài liệu. Phép thử ngân sách A giữ 100, B giữ 300 đã ghi ở báo cáo trước là cổng độc lập. Không tính lỗi được probe bắt vào số test chuẩn đã qua.

### Tính toàn vẹn của task qua nhiều lần chạy

<a id="task-integrity"></a>

**Mức ưu tiên P0 trước khi tăng số worker.** Đối chiếu lại 2.532 file tại mốc khảo sát, 1.985 file code và script có cùng SHA-256 với lần kiểm kê trước. CodeGraph khớp 1.889 file code, 96 file còn lại được kiểm kê ngoài index. Phần dưới dựa trên phép thử trực tiếp với Rust engine, repository SQLite trong bộ nhớ và đọc đường gọi. Không đại diện thử toàn bộ RPC hay UI.

#### Bốn ca kiểm độc lập

| Điều kiện | Quan sát ở bản hiện tại | Điều kiện đạt sau sửa |
|---|---|---|
| Task Running, chỉ đặt required_verifiers trong metadata rồi thử thêm active_contract_revision với hai tiêu chí, vẫn thiếu task.contract | [CompletionGate](../../platform/engine/src/task/completion.rs#L76) cho qua bộ claim rỗng ở cả hai lần. [Job runner](../../apps/daemon/src/application/packs/job_runner.rs#L151) có đường tạo task với metadata và contract trống | Job có yêu cầu kiểm chứng phải có hợp đồng chuẩn trước dispatch. Chưa tạo được thì chặn công nhận. Giữ đường chat thuần không có yêu cầu nghiệp vụ |
| Đặt contract có TestResult bắt buộc và hai criterion A, B đều cần TestResult | Rỗng và Z bị từ chối. A riêng, B riêng và A+B đều qua. Hàm kiểm membership của criterion và tìm một claim theo loại, không duyệt từng nghĩa vụ của từng criterion | Phải thỏa từng cặp tiêu chí và loại bằng chứng bắt buộc trên cùng revision. Kiểm cả nghĩa vụ chung. Không đếm retry hoặc claim trùng thành tiêu chí khác |
| [Tạo hai revision](../../platform/contracts/src/task/task.rs#L185) với nguồn v1 rồi v2, không đặt source_version dự phòng trong metadata. Lưu rồi gọi riêng get_task và list_tasks | Trước lưu, state_version 2, một revision cũ, còn cả hai trường active. Sau đọc, state_version 0, lịch sử rỗng, mất cả hai trường active, vẫn còn contract. Z trên v2 và A trên v1 từ bị từ chối thành được chấp nhận. A+B đúng v2 luôn qua | Giữ nguyên verdict trước và sau save, get, list, restart, import và replay. Kiểm cả trường hợp metadata mâu thuẫn revision. Không tự lấy phiên bản bất kỳ để thay thế |
| Đọc hai bản Running epoch 0. Bản mới chuyển Blocked epoch 1 và lưu. Bản cũ đổi title rồi lưu | [save_task](../../platform/storage/src/repositories/task.rs#L244) nhận cả hai và ghi ngược về Running epoch 0. Tái hiện tuần tự, không cần tranh chấp luồng | Từ chối ghi lỗi thời hoặc áp lại riêng thay đổi tiêu đề hợp lệ trên phiên bản mới. Trạng thái và epoch không lùi, lịch sử không phân kỳ |

Hai phép thử đầu đo hàm kiểm độc lập. Hai phép thử sau sử dụng [SqliteTaskStore](../../platform/storage/src/store/mod.rs#L138) và [TaskRepository](../../platform/storage/src/repositories/task.rs#L21). Đây là lỗi ngay khi đọc lại trong cùng tiến trình. Chưa có bằng chứng dữ liệu người dùng thực tế đã bị ghi đè.

#### Các đường tạo sai lệch cần khóa cùng nhau

- [tasks.update](../../apps/daemon/src/application/tasks.rs#L286) dựng criterion với required_evidence rỗng, có thể thay danh sách ngay trên revision hiện tại, lưu snapshot rồi trả object trong bộ nhớ. [get](../../platform/storage/src/repositories/task.rs#L59) và [list](../../platform/storage/src/repositories/task.rs#L315) khởi tạo lại một số trường. So sánh trực tiếp phản hồi update với get sau đó trong test RPC. Thay rubric phải tạo revision mới và giữ yêu cầu bằng chứng tương ứng.
- [TaskService](../../platform/engine/src/task/service.rs#L115) từ chối chuyển thẳng sang Succeeded qua advance. [Resume](../../platform/engine/src/orchestration/task_runtime/execution/resume.rs#L54) gặp receipt lại gọi [transition_task](../../platform/engine/src/task/trusted.rs#L91) tới Succeeded và bỏ qua lỗi. Trên đường này chưa thấy kiểm trạng thái receipt trước khi báo run thành công. Kiểm thêm receipt lỗi, thiếu bản ghi, lỗi đọc outbox và mất kết nối. Phân biệt hiệu ứng đã xảy ra với nhiệm vụ đã đủ bằng chứng.
- [Observer](../../apps/daemon/src/application/personas/observer.rs#L254) suy tác vụ ngắn hạn từ metadata, tiêu đề, persona hoặc actor rồi sửa status và save trực tiếp. Khi đọc run lỗi, phép xác định node cũng có thể cho kết quả như run không có node. Cần kiểm task có contract, task cha và nhánh bị hủy. Thiếu thông tin thì truy vấn lại, không đóng task cha dựa trên suy đoán.
- [Runner](../../platform/engine/src/orchestration/task_runtime/execution/runner.rs#L264) xét có session và actor khi kết thúc lượt. [JobRegistry](../../apps/desktop/ui/src/context/JobRegistryContext.tsx#L46) nhận sự kiện theo task. Thử cùng một job từ SDK không session và từ Studio có session, đối chiếu run, task, artifact và verdict từng bước. Chỉ mở quyền chuyển giao khi revision cần dùng đã được duyệt.

Ba nhận định về resume, observer và UI là rủi ro từ mã, chưa tái hiện toàn tuyến. Không tự phát lại thao tác bên ngoài để sửa trạng thái thiếu receipt.

#### Thứ tự sửa và nghiệm thu

1. **H01, dữ liệu.** Bổ sung regression test bốn ca trên trước migration. Kiểm mapper đọc và ghi chung, giữ đủ trạng thái và lịch sử trong transaction của single writer. Phân biệt epoch chuyển trạng thái với phiên bản chỉnh nội dung. Kiểm phiên bản mong đợi ngay khi ghi. Thử hai chỉnh sửa cùng epoch. Dữ liệu cũ thiếu lịch sử chỉ khôi phục từ sự kiện đáng tin cậy. Nếu không đủ thì yêu cầu kiểm lại trước khi công nhận.
2. **H02, hợp đồng.** Chuẩn hóa nghĩa vụ khi tạo job. Kiểm nguồn, gắn đúng task, revision, criterion, loại, verifier được chấp nhận và bằng chứng còn hiệu lực. Giữ test âm cho task khác, nguồn cũ, phủ định, thiếu kết quả, thêm tiêu chí sau khi chạy và thay verifier. Không suy quyền xác nhận từ nhãn hay chuỗi ID.
3. **H04, vòng đời.** Tập trung quyết định kết thúc task qua TaskService, giữ ghi sự kiện và snapshot nhất quán. Resume chỉ xác nhận đúng action và attempt. Receipt không rõ chuyển sang đối soát. Đảm bảo callback lặp không tạo thành công lần hai. Chỉ phát trạng thái cuối sau commit. Sau lỗi ghi phải đọc lại trước khi tiếp tục.
4. **H08 và H12, song song.** Mở hai client, một client sửa mục tiêu trong lúc agent cũ trả kết quả. Giữ kết quả cũ để so sánh, không dùng cho mục tiêu mới. Lặp lại khi reconnect giữa chừng. So sánh trạng thái ở SDK, Studio, Supervision và sau khởi động lại.

Áp dụng cùng bộ kiểm cho bốn miền. Assistant chặn dùng duyệt cũ sau khi sửa người nhận. Coding không dùng test của commit cũ để ship. Research cần riêng bằng chứng nguồn và kết quả tái lập khi cả hai là bắt buộc. Quant không chuyển đánh giá sang snapshot thị trường khác. Các tình huống này là test cần xây, chưa phải sự cố đã quan sát.

### Lần từ Studio xuống worker và ngược lại

| Đường nối | Hành vi hiện tại | Sửa tại owner |
|---|---|---|
| [Compiler](../../platform/engine/src/orchestration/oi/compiler.rs#L88) → [RevisionNode](../../platform/contracts/src/task/workflow.rs#L132) | T3 tạo hai reader src và tests. T4 chia src và tests. Đây là mẫu Coding cứng, không biểu diễn nhiều nguồn, cụm nghiên cứu hay fold dữ liệu. ID lease dự kiến được tạo khi lập placement | Mỗi DomainPack đóng góp danh sách partition và tiêu chí theo job. Compiler kiểm DAG, quyền, chi phí và khả năng thực hiện. Không dùng ID dự kiến như bằng chứng lease đã sẵn sàng |
| [PersonaPlanRunner](../../platform/engine/src/orchestration/oi/persona_executor.rs#L103) → [execute_step](../../platform/engine/src/orchestration/oi/persona_executor.rs#L42) | build_dag đưa harness_id và budget_tokens vào JSON. Executor đọc persona_id và step_prompt nếu có. Read set, write set và required capabilities không được mang qua JSON đó. Thông tin upstream được stringify vào prompt | Kiểm đường truyền từ revision tới command bằng typed contract sẵn có. Mỗi node có đề bài, input refs, quyền tối đa, budget và kết quả yêu cầu. Kiểm scope lại tại điểm thực thi. Không suy mọi ràng buộc đã mất chỉ từ JSON |
| [Persona dispatch](../../apps/daemon/src/application/personas/model_routing.rs#L425) và [resume](../../apps/daemon/src/application/personas/triage.rs#L275) | Hai đường bắt Err. [GraphRuntime](../../platform/engine/src/orchestration/graph_runtime.rs#L232) còn có thể trả Ok với success=false, failed, waiting hoặc uncertain. Resume dùng mặc định khi đọc placement lỗi | Xử lý cả report chưa thành công. Tạo trạng thái chờ duyệt, cần đối soát, bị chặn hoặc thất bại đúng nguyên nhân. Thiếu placement bắt buộc thì dừng. Không dựng lại lệnh ít quyền kiểm soát hơn |
| [Kiểm xung đột](../../platform/engine/src/orchestration/oi/write_set.rs#L66) → [bootstrap](../../apps/daemon/src/bootstrap/coordinators.rs#L140) → [manager](../../platform/engine/src/resources/workspace/lease.rs#L119) | Hai ID khác nhau có thể qua kiểm tra lập kế hoạch. Bootstrap gọi new rồi gắn manager ở dòng 238. new dùng NoopGitPort, chỉ tạo thư mục .git. Còn có đường WorkspaceCoordinator khác | Kiểm lease thật theo repo của task, không lấy mặc định root của daemon. Dùng [adapter Git thật](../../platform/integrations/src/filesystem/workspace/git_port.rs#L17), bổ sung baseline rõ ràng, kiểm tra sau tạo. Đường không Git chỉ cấp scratch đã xác định nội dung. Noop chỉ dùng fixture |
| [TaskRuntime](../../platform/engine/src/orchestration/task_runtime/execution/mod.rs#L239) → [native](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L67) | Lỗi acquire bị chuyển thành None bằng .ok(). Không lease thì native chọn shared_live_checkout | Tách yêu cầu shared được cho phép khỏi isolated bắt buộc. Không thể cấp thì nhả claim, ghi lỗi và chặn launch. Cả model tool và harness phải thấy cùng effective root. Xác minh cả đường fallback, resume và hủy |
| [T4](../../platform/engine/src/orchestration/oi/topologies/t4_worktree_integrator.rs#L68) → [merge_lease](../../platform/engine/src/resources/workspace/lease.rs#L216) | Đánh giá danh sách kết quả rồi lần lượt nhập từng lease. Quét file và copy chưa thể hiện đúng trạng thái xóa, rename, mode hoặc rollback toàn nhóm | Dựng candidate riêng từ base và diff từng nhánh. Kiểm đủ tập worker, scope, conflict và tree sau merge. Chỉ đổi ref sau khi oracle đạt. Không copy dần vào working tree đang dùng |
| [Boss worker](../../apps/daemon/src/tool_executor/boss_delegation/worker_dispatch.rs#L323), [Boss race](../../apps/daemon/src/tool_executor/boss_delegation/race_dispatch.rs) và [candidate race](../../platform/engine/src/orchestration/task_runtime/execution/candidate_race.rs) | Có lối tạo workspace, background run, watcher và xác minh riêng | Giữ UI và nghiệp vụ Boss, đưa cấp tài nguyên, mapping attempt, hủy, kiểm chứng và quyết toán qua cùng đường với persona. Phải đo cả ba lối trước khi xóa một lối |
| [Runner](../../platform/engine/src/orchestration/task_runtime/execution/runner.rs#L97) | Trường hợp không ép mode có thể đổi native sang model theo chuỗi lỗi spawn. Một số caller ép mode model | Phân loại lỗi có kiểu, kiểm lại policy đích và scope. CLI thiếu không có nghĩa người dùng đồng ý gửi source tới cloud. Khóa đích theo attempt và giải thích lựa chọn |

**Quy tắc chuyển đổi.** Dùng một đường điều phối production qua WorkflowRevision, placement đã kiểm chứng, TaskRuntime và report. Trước tiên ghi lại trace hiện hành không chứa nội dung nhạy cảm. Chạy so sánh dry-run chỉ phần lập kế hoạch, không chạy hai lần lệnh có hiệu ứng. Mọi lối cũ phải có caller và fixture tương đương trước khi xóa. Không tạo một engine mới đứng cạnh GraphRuntime.

### T0–T6 cần phân loại lại

| Topology | Dấu hiệu trong mã | Đích hoạt động |
|---|---|---|
| [T0](../../platform/engine/src/orchestration/oi/topologies/t0_direct.rs), [T1](../../platform/engine/src/orchestration/oi/topologies/t1_single_worker.rs), [T2](../../platform/engine/src/orchestration/oi/topologies/t2_staged_pipeline.rs) | Các helper dựng chuỗi, token hoặc chi phí cố định. T1 tạo nhãn evidence từ ID | Cô lập phần minh họa vào test. Nhận usage từ attempt thật hoặc ghi unknown. Chi phí ước tính có nhãn riêng, không dùng làm settlement |
| [T3](../../platform/engine/src/orchestration/oi/topologies/t3_read_fanout.rs#L31) | Vòng for await từng packet. ContextPack có items rỗng, chuỗi hướng dẫn nằm ở đối số digest. Ok(intents) thành Sufficient với số intent và mức token tự tính | Tạo item đúng scope, digest từ nội dung, điều phối reader qua cùng lịch hữu hạn. Ưu tiên partition không trùng. Chỉ công nhận sau khi có output và evidence đúng mục tiêu |
| [T4](../../platform/engine/src/orchestration/oi/topologies/t4_worktree_integrator.rs) | Đã có rollback khi một lease cấp lỗi, nhưng verdict chưa chứng minh tree tích hợp | Giữ rollback. Tách trường hợp nhiều phần bổ sung cần merge khỏi nhiều phương án cạnh tranh chỉ chọn một |
| [T5](../../platform/engine/src/orchestration/oi/topologies/t5_lead_worker.rs#L171) | Có thứ tự topo. execute_with_runtime chạy tuần tự và ghi số intent. synthesise ghép payload kể cả nội dung thất bại khi qua ngưỡng | Mở nhánh độc lập theo readiness. Lead nhận facts, nguồn, mâu thuẫn, chi phí và phần thiếu. Giữ lỗi trong kênh chẩn đoán. Không coi nối chuỗi là tổng hợp đã kiểm |
| [T6](../../platform/engine/src/orchestration/oi/topologies/t6_repair_loop.rs) | Đánh giá iteration trên một kết quả | Chỉ sửa phần sai, giữ baseline và verifier cố định. Giới hạn vòng, tiền và thời gian. Dừng khi lặp cùng lỗi, hết quyền hoặc chưa rõ hiệu ứng |

Đã thấy caller thật tới PersonaPlanRunner và GraphRuntime. Chưa thấy bằng chứng tất cả helper T0–T6 đều được gọi trên đường người dùng. Không suy mọi run hiện đang hiển thị số liệu giả. Thêm test dispatch per entrypoint và feature, cấm trả kết quả mẫu từ RPC production.

## Một host điều phối nhiều harness

[Delta Subagents](https://delta.dev/docs/agents/subagents) cho phép giao việc theo profile, đi vào thread con để điều hướng và nhận kết quả ở thread cha. Worker và Reviewer mặc định có bản riêng, Scout dùng checkout cha. [Delta Worktrees](https://delta.dev/docs/concepts/worktrees) mô tả bản logic trong DeltaDB và checkout được materialize riêng. Managed checkout của Delta không dùng git worktree. [Delta và Git](https://delta.dev/docs/concepts/delta-and-git) giải thích quan hệ giữa hai biểu diễn. Custos nên giữ lựa chọn cách ly theo loại tài nguyên và mức tin cậy.

- **Không gian logic** gồm nhiệm vụ, frontier, quyền, context, participant và phiên bản tài nguyên. Thread con có hội thoại riêng. Có thể chia sẻ cùng một tài liệu, tách nhánh hoặc chỉ đọc snapshot. Người tạo chọn tắt giao việc, chỉ khi yêu cầu hoặc tự động trong hạn mức.
- **Nơi thực thi** có thể là Git worktree thật, bản sao CoW nếu môi trường hỗ trợ, sandbox tạm, runner ở máy khác, dữ liệu chỉ đọc hoặc phiên không file. Agent đọc cùng thư mục chỉ được dùng quyền read-only thực thi được. Không dựa vào tên Scout. CLI không kiểm soát được quyền ghi phải cách ly.
- **Điểm tiếp nhận** tùy domain. Không tự merge file, công bố kết luận, gửi thư, chạy giao dịch hoặc ghi đè artifact chỉ vì thread con xong. Người dùng có thể nhận một phần và yêu cầu bổ sung mà không chạy lại toàn bộ.
- **Vòng đời dài** theo [Cloud và Personal Runner](https://delta.dev/docs/agents/cloud-runners) và [monitor của Delta](https://delta.dev/docs/whats-in-the-latest). Monitor chỉ đánh thức job có hạn và kiểm lại trạng thái. Lưu mốc, lần thử, thời điểm tiếp, deadline và khóa chống phát lại. Khi laptop ngủ chỉ runner đã nhận ủy quyền và còn chạy mới có thể tiếp tục.

### Giao thức và quyền

| Kiểu đối tác | Điều host có thể yêu cầu | Điều không tự suy ra |
|---|---|---|
| Model API local hoặc cloud | Request có schema, stream, sử dụng tool qua kernel, token và giá nếu có | Model khác cùng tên có context cache hoặc quyền nhận dữ liệu tương đương |
| Harness điều khiển qua [ACP](https://agentclientprotocol.com/protocol/v1/prompt-turn) | Khởi tạo, phiên, prompt, cancel và cập nhật theo khả năng đã thương lượng | Resume trên máy khác hay quan sát mọi tool ngoài giao thức |
| CLI, PTY và agent có runtime riêng | Môi trường làm việc, deadline, process tree, output giới hạn, diff sau chạy | Mỗi dòng terminal là token thật, mọi thao tác đã qua hook hay có thể tiếp tục chính xác |
| [MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) | Công cụ được giới hạn theo actor và task, kiểm đối số ở runtime | Một tool được khám phá là được thực thi hoặc server được phép đọc cả repo |
| [A2A](https://a2a-protocol.org/latest/specification/) và worker từ xa | Khi đã hỗ trợ, liên kết task ngoài, trạng thái, kết quả và bên thực thi | Thông báo hoàn tất từ bên ngoài tự thỏa điều kiện của host hoặc cấp quyền Ship |

Chọn đường chạy theo thứ tự ràng buộc dữ liệu → khả năng kiểm soát → năng lực cần có → thiết bị, thời gian và chi phí. Công ty đặt trần. Task chỉ được thu hẹp. Harness con không được cấp tiếp quyền dài hơn cha. Đặt trần độ sâu, tổng số node, số node đồng thời, token, chi phí và thời hạn cho cả cây. Khi không kiểm soát được subagent nội bộ của harness, tính nó là một tiến trình chưa quan sát hết và chặn công việc đòi chứng cứ chi tiết. Không tự dựng hai tầng lập kế hoạch cùng chia lại một task.

**Hợp đồng mỗi nhánh.** Mở rộng hợp đồng hiện có nếu thiếu. ID task, revision, node, packet, attempt, parent và generation phải liên kết được. Chốt yêu cầu cụ thể, scope đọc/ghi, phiên bản input, câu trả lời mong đợi, quyền ngoài, đích, trần tài nguyên và điều kiện hoàn thành. Giao tiếp giữa nhánh dưới dạng yêu cầu hoặc bàn giao có nguồn. Một tin nhắn của agent không thay được permit. Agent khác muốn đọc thêm phải qua host với quyền của chính nó.

**Thu kết quả.** Kết quả gồm trạng thái, phiên bản output, evidence đã kiểm, điều chưa chắc, lỗi, usage có nguồn và hiệu ứng chờ đối soát. Coi output bên ngoài là dữ liệu. Không tự nhúng chỉ dẫn của worker vào system prompt. Một context mỗi nhánh chứa mục tiêu, snapshot tối thiểu và phần chênh sau mốc bên nhận đã có. Model chưa có mốc phải được cấp nền lại. Chỉ lưu session provider trong phạm vi đúng tenant, thiết bị và quyền.

## Chuyển một coding agent sang đúng nghiệp vụ

<a id="workbench-specialization"></a>

**Đề xuất cho H02, H04, H06, H08 và H12.** Giữ khả năng duyệt tệp, viết chương trình, chạy thử và đọc log của coding agent. Thay đổi câu hỏi nó phải giải, dữ liệu được xem, công cụ được phép, nơi lưu kết quả và người có quyền công nhận kết quả. Một agent viết được script tái lập chưa đủ căn cứ để kết luận bài báo sai. Với cùng một model, đổi từ kiểm tra giả thuyết sang triển khai sản phẩm là đổi nhiệm vụ và quyền. Đổi từ CLI sang model local để giải tiếp cùng câu hỏi là đổi phương tiện thực thi.

### Học gì từ OpenResearch

[OpenResearch](https://openresearch.sh/docs) mô tả một cây thí nghiệm dùng mã đã commit và lưu lại các lần chạy. [Danh sách harness của dự án](https://github.com/alphaXiv/OpenResearch) bao gồm các coding agent phổ biến và cấu hình model local qua OpenCode. Bảng dưới đối chiếu bản mã tại thư mục cùng cấp `OpenResearch/`, không có metadata Git ở bản khảo sát. Các số dòng chỉ áp dụng cho bản local. Không suy tính năng Custos từ khả năng của dự án khác.

| Cơ chế | Bằng chứng trong OpenResearch | Quyết định đề xuất ở Custos |
|---|---|---|
| Khởi tạo theo phiên | `SYSTEM_PROMPT.md`, `src/local/opencode.rs:209,356–396` ghép trạng thái project, chuẩn bị worktree, playbook và skill theo session | Dựng lại phần chỉ dẫn từ phiên bản job và các tham chiếu đã cấp quyền. Chỉ tạo checkout khi công việc có repo cần sửa. Không sửa AGENTS.md hoặc cấu hình cá nhân của user |
| Cùng nghiệp vụ qua nhiều harness | `src/local/harness/codex.rs:2940` dùng developer instructions, `src/local/claude.rs:939` dùng tệp system prompt bổ sung. OpenCode có kênh instructions | Từng adapter dịch cùng một tập yêu cầu sang kênh nó thực sự hỗ trợ. Không giả định mọi CLI hiểu cùng cờ hoặc cùng thứ tự ưu tiên chỉ dẫn |
| Kỹ năng đúng lúc | `src/local/agent_skills.rs:42–71`, `agent-skills/orx-lit-review`, `orx-experiment-runs`, `orx-results` | Đưa tên và điều kiện dùng phù hợp vào bước hiện tại. Chỉ nạp quy trình chi tiết đã ghim phiên bản khi chọn bước đó. Tách tài liệu hướng dẫn với skill Rust thực thi I/O |
| Chuyển việc | `src/local/chat/delegation.rs:41,96,140–149,226` cấu hình MCP theo phiên, giới hạn mode của con, định danh yêu cầu và tham chiếu thông điệp | Con chỉ nhận phần quyền cần dùng. Bảo toàn định danh logic khi retry. Chuyển tham chiếu tới artifact đã kiểm phạm vi, không gửi cả hội thoại mặc định |
| Quản lý nhóm | `src/local/swarm.rs:837,1909,2055,2728` và `agent-skills/orx-swarm-director` có thành viên, đổi agent và lượt kiểm tra lại | Điều phối viên có thể phân lại việc còn thiếu. Chỉ host được giữ ngân sách và quyết định quyền. Đổi tiêu chí nghiên cứu tạo revision mới. Không tự nâng quyền hoặc đổi nơi xử lý dữ liệu |
| Kết quả còn dùng sau phiên | `src/commands/exp.rs:317,374`, `src/store/runs.rs` và quy ước artifact của playbook | Tách tài liệu, số đo và log khỏi vòng đời checkout. Gắn kết quả với commit hoặc snapshot bất biến, môi trường và đầu vào. Thử mở lại sau khi dọn worker |

Đối chiếu thêm [cách Codex nạp skill](https://learn.chatgpt.com/docs/build-skills), [subagent của Claude Code](https://code.claude.com/docs/en/sub-agents) và [khởi tạo ACP](https://agentclientprotocol.com/protocol/initialization). Danh sách skill, mô tả tool và năng lực được công bố là dữ liệu lập kế hoạch. Phải kiểm khả năng cưỡng chế giới hạn ở host. Một adapter đọc được danh sách tool chưa chắc chặn được lệnh shell của agent con.

### Lần theo một lần bấm Reproduce

| Đường hiện tại | Quan sát tại mốc khảo sát | Điều kiện sửa |
|---|---|---|
| [Job Research](../../workbenches/research/src/jobs.rs#L70) và [Methods](../../apps/desktop/ui/src/components/workbenches/research/ResearchMethodsPane.tsx#L278) | Job cần `code_repo, config_yaml, seeds`. Methods gửi chuỗi workspace, command vào ô config và luôn dùng 42 | Recipe có command vẫn phải tìm đúng repo, cấu hình và seed từ nguồn. Seed do người dùng chọn khác bản gốc tạo biến thể có nhãn |
| [Runs](../../apps/desktop/ui/src/components/workbenches/research/RunsLedgerPane.tsx#L305) | Cùng job lại nhận `run_id, command, source_digest, lockfile_digest`. Analyze Results gửi baseline_run_id bằng chính run đang chọn và thiếu baseline_claims | Nhận tham chiếu run hoặc recipe có phiên bản. Daemon resolve thành cùng đầu vào chuẩn, so lại digest. Chặn tự so sánh trong phân tích đối chứng |
| [Hook](../../apps/desktop/ui/src/hooks/useWorkbenchJob.ts#L91) và [RPC](../../apps/desktop/ui/src/api/workbenches/remote_client.ts#L252) | Object khác null đủ để hook coi là sẵn sàng. Lệnh gửi job, session, workspace và inputs. Không có lựa chọn harness tường minh tại RPC này | Kiểm dữ liệu cả ở UI và daemon, kể cả SDK gọi thẳng. Hiển thị nơi chạy và phần còn thiếu trước khi tốn tài nguyên |
| [Job runner](../../apps/daemon/src/application/packs/job_runner.rs#L150) | `required_verifiers` và `recommended_topology` vào metadata, `CreateTask.contract` là None. Hàm dựng prompt liệt kê đầu ra. Không thấy kiểm required_inputs hoặc chuyển T4 thành yêu cầu lease tại đây | Dựng [TaskContract](../../platform/contracts/src/task/task.rs#L46) trước khi chạy. Kiểm lại revision có giữ tiêu chí vì `to_revision` khởi tạo criteria rỗng. Chỉ cho chạy bước ghi sau khi có đủ quyền, dữ liệu và cách ly |
| [Tạo run](../../apps/daemon/src/application/packs/job_runner.rs#L195) và [workflow](../../apps/daemon/src/application/workflow/mod.rs#L319) | Job gắn system prompt từ role và phần tóm tắt từ pack. Đường workflow còn gọi `resolve_skill_and_agents_overlay`. Chưa thấy job áp dụng đầy đủ read_only, allowed_skills và default_budget_tokens của role | Dùng chung bước chuẩn bị lần chạy cho job, chat có job và resume. Không chép nguyên chỉ dẫn từ repo chưa tin cậy vào phần có quyền cao |
| [Chọn kênh](../../platform/engine/src/orchestration/task_runtime/execution/mod.rs#L35), [model](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L145), [native](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L91) | Khi chưa chỉ định mode, thêm workspace có thể đổi từ model sang native nếu có harness. Model dùng system prompt, native ghép lịch sử, prompt và overlay vào chuỗi gửi đi. Chuỗi có tên role từ job nhưng không thấy chuyển nguyên `cmd.system_prompt` ở lệnh gọi native này | Kiểm tại biên adapter cả hai kênh. Khi fallback phải đánh giá lại quyền, riêng tư, ngân sách và mức kiểm soát. Chặn nếu không đáp ứng |
| [Phản hồi](../../apps/daemon/src/application/packs/job_runner.rs#L247), [registry UI](../../apps/desktop/ui/src/context/JobRegistryContext.tsx#L46) | Có thể trả created mà chưa chạy, như [test daemon](../../apps/daemon/src/api/tests/tasks/packs.rs#L181). Hook đổi thành started, đặt thời gian kết thúc và có thể chuyển tab sau 1,5 giây. Registry ghép sự kiện theo task rồi coi run thành công là done | Phân biệt tạo việc, chạy, có kết quả, kiểm chứng, được chấp nhận. Theo dõi đúng task, run và lần thử. Sau reconnect đọc lại trạng thái. Chỉ mở đúng artifact khi đã có tham chiếu, không tự giành focus |

Đây là phân tích riêng đường `v1.packs.jobs.run`. Hệ thống còn có [kiểm soát tool theo actor](../../apps/daemon/src/tool_executor/executor.rs#L416), permit, verifier và những lối thực thi khác. Không suy rằng mọi run đều bỏ qua kiểm soát. Cần chứng minh từng điều kiện đi theo đúng job từ ingress tới kết quả.

### Kiểm tra registry bằng bốn crate thật

Đã build offline và đăng ký lần lượt Quant rồi ba pack còn lại qua constructor mặc định, gọi [DomainPackRegistry](../../platform/engine/src/components/registry.rs#L32). Với mỗi job gọi `get_role`, `get_pack_for_lens`, `profile().supports_topology` và tra từng verifier. Đo cấu hình đăng ký, chưa khởi chạy provider hoặc tác vụ thật.

| Pack | Job | Role | Job có role chính chỉ đọc | Job không khai báo verifier |
|---|---:|---:|---:|---:|
| [Assistant](../../workbenches/assistant/src/lib.rs#L179) | 5 | 4 | 4 | 3 |
| [Coding](../../workbenches/coding/src/lib.rs#L174) | 7 | 4 | 3 | 2 |
| [Research](../../workbenches/research/src/jobs.rs) | 8 | 4 | 6 | 4 |
| [Quant](../../workbenches/quant/src/jobs.rs) | 4 | 4 | 2 | 0 |
| Tổng | 24 | 16 | 15 | 9 |

Cả 24 job tìm được role và có topology được profile khai báo hỗ trợ. Khi đăng ký cả bốn pack, tất cả tên verifier được yêu cầu đều tra được. Ba trường hợp cần kiểm riêng trước khi xem một job là khả dụng.

1. **Định danh.** Lookup trực tiếp trả về pack cho `coding`, không có cho `engineering`. [Manifest](../../workbenches/coding/src/lib.rs#L150) dùng coding. [Kiểm enabled](../../apps/daemon/src/application/packs/workbench_catalog.rs) chuẩn hóa tên, nhưng [job runner](../../apps/daemon/src/application/packs/job_runner.rs#L60) và [workflow](../../apps/daemon/src/application/workflow/mod.rs#L334) lại dùng engineering khi tìm pack. Như vậy có thể qua kiểm enabled rồi mất phần context của Coding. Giải alias tại đầu vào, dùng lens đã xác nhận để tìm pack và role trong pack đó, bảo toàn ID job `engineering__*` cũng như khả năng đọc dữ liệu cũ. Từ chối trùng tên không xác định được chủ sở hữu.
2. **Phụ thuộc.** [Quant execution plan](../../workbenches/quant/src/jobs.rs#L52) đòi `user_acceptance_oracle`. Đăng ký một mình Quant trả về không có verifier này. Với đủ pack thì có qua Assistant. Kiểm availability trên registry thực tế và grant store thật. Dùng cơ chế duyệt của platform cho yêu cầu chung, để Quant giữ tiêu chí rủi ro riêng. Không tự bật Assistant để giải quyết phụ thuộc. Không biến duyệt kế hoạch thành quyền đặt lệnh.
3. **Chỉ đọc và xuất bản.** [Job prompt](../../apps/daemon/src/application/packs/job_runner.rs#L88) yêu cầu ghi kết quả qua công cụ, kể cả với role chỉ đọc. Tách đề xuất do worker trả về, host kiểm rồi lưu bản nháp qua single writer, và thao tác sửa đối tượng thật cần permit riêng. Chín job thiếu verifier tường minh cần khai báo phép kiểm hoặc dừng ở bản nháp chờ người kiểm. Không mặc định cả chín đã vượt được CompletionGate.

### Một đường chuẩn bị chung, bốn cách làm việc

```mermaid
flowchart TD
    Request["Chat, nút trên artifact, SDK hoặc resume"] --> Scope["Xác định project, workspace, lens và đối tượng đã chọn"]
    Scope --> Job["DomainPack chọn job, role và kiểm đầu vào"]
    Job --> Revision["TaskContractRevision và bằng chứng phải có"]
    Revision --> Check{"Quyền, nơi xử lý, tài nguyên và harness phù hợp?"}
    Check -->|Thiếu| Block["Giữ nháp, chỉ ra điều kiện còn thiếu"]
    Check -->|Đủ| Context["Chọn tài liệu, skill, tool và giới hạn cho từng bước"]
    Context --> Model["Model do Custos điều khiển"]
    Context --> Adapter["Harness qua adapter có khả năng phù hợp"]
    Model --> Candidate["Đề xuất kèm provenance"]
    Adapter --> Candidate
    Candidate --> Test["Kiểm tra theo workbench và revision"]
    Test -->|Thiếu bằng chứng| Block
    Test -->|Đạt| Review["Xem thay đổi và chấp nhận theo phạm vi"]
    Review -->|Chuyển nghiệp vụ| Scope
```

**Trách nhiệm khi triển khai.** Mở rộng [WorkerRole, WorkbenchJob và DomainPack](../../platform/contracts/src/contributions/pack.rs#L19) theo nhu cầu thực tế. Các quy tắc kiểm đầu vào và đầu ra nằm trong workbench. Hàm thuần chỉ nhận dữ liệu đã resolve. [Daemon](../../apps/daemon/src/application/packs/workbench_ports.rs#L300) nối repository, host và transport. Engine điều phối nhiệm vụ, kiểm quyền và giữ ngân sách. [StartRunCommand](../../platform/contracts/src/task/run/command.rs#L7) truyền định danh và chỉ dẫn đã chọn. Không tạo scheduler, registry, hệ lưu trữ hay runtime LLM riêng cho Research.

**Quy tắc chuyển hướng.** Ý định do model suy ra chỉ là gợi ý. Ưu tiên lệnh rõ ràng của người dùng, sau đó là hành động từ artifact, rồi mới tới lens hiện hành. Nếu hành động và vật thể không khớp, hiển thị đích và dữ liệu sẽ chuyển trước khi thực hiện. Chuyển tab chỉ đổi cách xem. Chuyển worker trong cùng nhiệm vụ tạo attempt mới trên revision cũ. Chuyển đích công việc tạo task con với tiêu chí, đầu vào tối thiểu và quyền mới. Thay câu hỏi, metric hay baseline tạo revision mới. Khi đó kết quả cũ vẫn đọc được và không thỏa yêu cầu mới.

| Workbench | Worker cần biết và làm | Phép kiểm và giới hạn | Lỗi cụ thể cần xử lý ở UI |
|---|---|---|---|
| Assistant | Tra thông tin ở các nguồn đã cấp, liên kết yêu cầu với draft và phiên bản người nhận | Trích nguồn và thời điểm. Kiểm xung đột bản nháp, xác nhận payload trước khi gửi một lần | [Drafts](../../apps/desktop/ui/src/components/workbenches/assistant/DraftsPane.tsx#L393) đưa tiêu đề hoặc current_draft làm nguồn. Chuyển bản định danh và revision, tách đánh giá draft khỏi xử lý inbox |
| Coding | Lần caller và test, chốt base OID, tạo patch trong checkout riêng khi cần | Kiểm diff, test tương ứng stack và lại trên bản hợp nhất. Không áp Cargo cho repo khác ngôn ngữ | [Review](../../apps/desktop/ui/src/components/workbenches/coding/EvidenceWorkbenchPane/ReviewInspectorDetail.tsx#L124) đưa ID vào diff và HEAD vào base. Resolve cặp OID, từ chối khi không còn đúng phiên bản |
| Research | Dùng code để trích số liệu, tái lập, kiểm kê hoặc phân tích phản chứng | Xác minh phiên bản nguồn, passage, phương pháp và sai lệch. Có thể trả kết luận chưa đủ dữ kiện | [Claim detail](../../apps/desktop/ui/src/components/workbenches/research/ActiveClaimDetailCard.tsx#L40) dùng claim.id làm source_locator. Tách tìm nguồn cho claim và hỏi một tài liệu đã biết |
| Quant | Kiểm dữ liệu có tại thời điểm xét, dựng kịch bản và kiểm thử ngoài mẫu | Chốt snapshot, chi phí và danh sách thử nghiệm trước khi dùng holdout. Duyệt riêng cho hiệu ứng bên ngoài | [Alpha](../../apps/desktop/ui/src/components/workbenches/quant/AlphaStudioPane.tsx#L516) đưa symbol vào market_data_path. [Risk](../../apps/desktop/ui/src/components/workbenches/quant/RiskAuditPane.tsx#L338) dùng latest và 100000. Resolve đúng snapshot, audit và vốn do người dùng chọn |

**Định tuyến harness.** So [HarnessProfile](../../platform/contracts/src/execution/harness.rs#L53) với yêu cầu từng bước, gồm kiểm soát tool, chủ checkout, hủy, steer, quan sát chi phí. Trước hết loại ứng viên không đáp ứng ràng buộc. Sau đó ưu tiên lựa chọn của user, chất lượng trên loại việc tương ứng, chi phí và thời gian. Không so model chỉ bằng số token hoặc danh hiệu coding. Model local có thể đọc tài liệu riêng và xuất các số liệu đã được phép để bước sau xử lý. Gửi tài liệu hay bản tóm tắt ra cloud đều cần kiểm đích và quyền. CLI chỉ thấy đầu vào và đầu ra thì chỉ giao công việc có thể giới hạn bằng cách ly bên ngoài. Nếu không đảm bảo được thì chặn. Không ghi nhận hoạt động tool không quan sát được như đã kiểm.

**Ngữ cảnh.** [Research](../../workbenches/research/src/pack.rs#L158) bỏ qua cả workspace và task, đếm nguồn và claim, dùng danh sách rỗng khi đọc lỗi. [Quant](../../workbenches/quant/src/pack.rs#L169) lấy strategy đầu tiên và thay Sharpe thiếu bằng 0. [Assistant](../../workbenches/assistant/src/lib.rs#L385) và [Coding](../../workbenches/coding/src/lib.rs#L412) cũng có đường mặc định khi lỗi. Cả bốn summary giới hạn 512 ký tự. Giữ summary làm thông tin định hướng, lấy bằng chứng chi tiết theo ref sau khi kiểm phạm vi. Phân biệt không có dữ liệu, chưa được cấp quyền, lỗi đọc và đã đo bằng 0. Ghi vào biên nhận context các phiên bản, mục bị bỏ và lý do, kênh giao chỉ dẫn, mức quan sát. Không coi băm prompt là bằng chứng agent đã đọc hoặc tuân thủ.

### Bài thử xuyên suốt Research

Người dùng đang ở Coding, chọn một hàm xếp hạng rồi yêu cầu kiểm tra liệu cách làm trong một bài báo có cải thiện độ chính xác trên tập dữ liệu của nhóm. Kết quả tốt có thể là xác nhận, bác bỏ trong điều kiện đã đo hoặc chưa thể kết luận. Không tự động thay code sản phẩm.

1. **Đóng phạm vi.** Coding gửi ref tới hàm, test, baseline OID và giới hạn dữ liệu. Research tạo Study được liên kết, lưu câu hỏi và điều kiện so sánh. Không chép repository vào hội thoại. Không tự chuyển tài liệu nội bộ sang nhà cung cấp model khác.
2. **Tìm và sàng lọc.** Chia theo câu hỏi độc lập, gồm phương pháp gốc, công trình đối chứng và các kết quả trái chiều. [Tool tra cứu](../../workbenches/research/src/pack_tools.rs#L11) nhận identifier. Không suy từ tra DOI thành khả năng tìm theo chủ đề. Nếu thiếu chỉ mục hoặc quyền truy cập, ghi rõ phạm vi đã tìm. Hợp nhất theo định danh và phiên bản, giữ riêng bản sửa và bản rút. Ghi truy vấn và lý do loại.
3. **Đọc phản biện.** Mỗi worker đọc một phần tài liệu, trả claim cùng ref tới đúng snapshot và đoạn văn, đơn vị, điều kiện và bằng chứng trái chiều. DOI chỉ định danh. [ALCE lexical](../../workbenches/research/src/verifiers/alce.rs#L20) chỉ là tín hiệu từ vựng. Thử hai câu giống nhau trừ phủ định. [Citation coverage](../../workbenches/research/src/verifiers/citation_coverage_oracle.rs#L84) cần đối chiếu với tập claim bắt buộc do host chốt từ trước. Không cho agent tự bỏ một claim khó để tăng tỷ lệ.
4. **Chốt thử nghiệm.** Nêu metric, sai số có thể chấp nhận, split, seed, phiên bản code, dữ liệu, môi trường, lệnh, thời gian và trần compute. Chưa đủ thì cho chỉnh protocol. Phân biệt tái chạy bản gốc, tái triển khai độc lập và thử biến thể. Chỉ job thực sự cần thực thi mới được xin compute.
5. **Giao code có giới hạn.** Khi cần sửa thử thuật toán, tạo task Coding con trên snapshot đã ghim. Agent con nhận interface và test chứ không nhận dữ liệu riêng ngoài phạm vi. Patch là artifact ứng viên. Chạy baseline và ứng viên theo cặp trên cùng split và danh sách seed, giới hạn bằng tài nguyên do host cấp. Đưa cả lần lỗi vào báo cáo. Reviewer xem đầu vào và phép đo độc lập với nhận xét của tác giả patch.
6. **Trả kết quả theo bằng chứng.** Mỗi ô trong bảng dẫn tới run, dữ liệu đã cấp, script, log và hình liên quan. Cho phép chọn ô để giải thích, gửi phản biện hoặc chạy lại đúng nhánh. Nếu đổi cách tính metric thì đánh dấu kết quả phụ thuộc cần tính lại. Nếu chỉ sửa lời mô tả, giữ nguyên phép đo. Khi thiếu dữ liệu hoặc môi trường, ghi rõ giới hạn tái lập.
7. **Quyết định chuyển giao.** Dùng [SynthesisService](../../workbenches/research/src/services/synthesis.rs#L104) và [handoff có chống tạo task trùng](../../apps/daemon/src/application/research/reviews/handoff.rs#L141) để đưa kết luận đã duyệt sang Coding. Task triển khai có phép kiểm tích hợp riêng. Nếu giao Assistant soạn báo cáo thì chỉ cấp bảng và nguồn đã chọn. Nếu chuyển sang Quant thì chạy lại các kiểm tra dữ liệu theo thời gian. Quyền gửi, merge và đặt lệnh không đi theo artifact.

**Điều phối song song.** [Kinh nghiệm hệ nghiên cứu đa agent của Anthropic](https://www.anthropic.com/research/multi-agent-research-system) gợi ý chia theo những phần có thể khảo sát độc lập. Đo trên chính Custos. Một câu hỏi về một đoạn văn chỉ cần một lượt đọc. Chỉ tách nhánh khi có nguồn, giả thuyết hoặc phép thử khác biệt. Chặn dispatch trùng theo work item, phiên bản đầu vào và phương pháp. Phép lặp độc lập có seed hoặc ID lặp riêng. Khi hết ngân sách, dừng cấp việc mới và công bố phạm vi còn thiếu. Khi đổi agent, giữ kết quả đã kiểm, thu hồi quyền của attempt cũ và chặn ghi muộn.

**Studio.** Học từ [Open Science](https://github.com/ai4s-research/open-science) mối liên hệ giữa notebook, file, hình, run và review. Bên trái chọn Study, câu hỏi và nhánh. Giữa hiển thị hội thoại hoặc artifact đang chỉnh. Bên phải mở passage, diff, cấu hình hoặc lịch sử của mục chọn. Phía dưới chỉ hiện log và tiến trình đang xem. Supervision tiếp tục phụ trách tổng quan nhiều run. Một lần chuyển sang Coding giữ link quay về đúng ô, revision và lựa chọn. Không sinh tab khi từng worker hoàn thành.

### Kiểm chứng trước khi mở rộng

| Thứ tự | Việc cần giao | Bằng chứng đạt |
|---|---|---|
| H02, H04 | Chuẩn hóa ID ở ingress, kiểm độc lập và liên pack, xác thực input cả khi gọi trực tiếp | Chạy 15 tổ hợp bật pack không rỗng và trạng thái tắt hết. Alias cũ tìm đúng context, pack tắt không được gọi ngầm, thiếu verifier hiển thị lý do đúng, lỗi input không cấp worker |
| H06, H08 | Dùng chung bước chuẩn bị job ở chat, action, SDK và resume. Giữ role, ràng buộc và phiên bản trên model và native | Cùng một Study chạy qua hai adapter có cùng tập ref hợp lệ, không rò nguồn Study khác. Đổi model hoặc chèn nội dung lệnh vào bài báo không mở thêm quyền. Với adapter thiếu khả năng, UI giải thích bước bị chặn |
| H08, T3.5–T3.7 | Chạy lát cắt Research từ nguồn, phản chứng đến tái lập rồi handoff | Hai nút cùng resolve một bản gốc. Thay seed tạo nhánh. Thiếu seed, config, nguồn hoặc lockfile không được gắn nhãn tái lập chính xác. Thử crash trước và sau khi lưu, retry vẫn chỉ có một handoff |
| H12 | Kiểm vòng đời UI và truy vết theo đối tượng | created không hiển thị đã chạy. Event đến trước RPC, sự kiện lặp, run cũ kết thúc muộn hoặc reload đều không đóng nhầm job. Mọi artifact mở đúng revision sau khi xóa checkout |
| Trước tăng số worker | So trực tiếp cùng model và bộ dữ liệu với ba cấu hình gồm chỉ prompt, job chuyên biệt một worker, job chuyên biệt nhiều worker | Ghim phiên bản harness, corpus, ngân sách tổng và tiêu chí trước khi chạy. Chấm mù độ đúng, claim có bằng chứng, phản chứng bị bỏ sót, khả năng chạy lại, chi phí mỗi kết quả được chấp nhận, p95 và công sửa của người dùng. Tách số liệu theo miền và nơi chạy. Chưa có số đo thì không tuyên bố nhanh hoặc tốt hơn |

Mọi cấu hình phải có số lần ghi ngoài quyền, lẫn phạm vi và công nhận kết quả sai revision bằng 0 trong bộ kiểm. Khi so sánh song song phải đếm cả token của điều phối viên, worker lỗi và lượt kiểm. Giữ mặc định một worker nếu lợi ích chưa vượt chi phí theo mục tiêu người dùng chọn.

## Cách chạy song song và quyết định khi nào dừng

### Tách ba câu hỏi trước khi cấp worker

1. **Việc có chia được không?** Vẽ quan hệ phụ thuộc trên tài nguyên, kể cả input đọc trong khi nhánh khác ghi. Hai đường dẫn khác nhau vẫn có thể chạm cùng API, schema, lockfile, notebook kernel hoặc tài khoản. Read-only trên snapshot được ghim không bị chặn bởi tác vụ tạo revision mới.
2. **Kết quả cần ghép theo cách nào?** Bổ sung nhau thì kiểm đủ tập bắt buộc. Cạnh tranh cùng mục tiêu thì so sánh trên cùng baseline. Hai người cùng sửa một tài liệu cần quy tắc đồng biên tập. Giao dịch với hệ thống ngoài phải tuần tự tại điểm cam kết. Không dùng một ngưỡng 80% cho cả bốn trường hợp.
3. **Có đáng chia không?** Ước lượng đường găng gồm thời gian chờ, dựng môi trường, context lặp, thời gian nhánh chậm nhất, kiểm bằng chứng và ghép kết quả. Dùng [hard filters](../../platform/engine/src/orchestration/oi/hard_filters.rs) trước [selector](../../platform/engine/src/orchestration/oi/selector.rs). Không dùng score cao để vượt quyền, scope dữ liệu hoặc điều kiện đóng. So sánh cả chất lượng và chi phí với một agent tốt dùng cùng bộ công cụ.

[Anthropic mô tả hệ thống nghiên cứu nhiều agent](https://www.anthropic.com/engineering/multi-agent-research-system) hữu ích cho việc tìm kiếm theo chiều rộng với context độc lập. Không lấy kết quả benchmark của hãng làm dự báo cho Custos. Câu hỏi ngắn, sửa một dòng, dữ liệu nhỏ hoặc nhiều bước phụ thuộc nhau có thể rẻ và nhanh hơn khi chạy một lượt.

### Điều phối có giới hạn

- Kiểm admission trước khi đánh dấu running. Giữ chỗ cho toàn cây task gồm số worker đang chạy, lời gọi công cụ, byte đang chờ, VRAM/RAM, token, chi phí và ngân sách bước tổng hợp. Giao việc tiếp chỉ từ phần còn dư của cha. Có hạn mức theo workspace và mức ưu tiên cho tương tác người dùng. Không nhân số slot theo số tab hoặc tài khoản được kết nối.
- Model nội bộ ưu tiên một phiên tương tác, đo bộ nhớ trước khi mở thêm. Nhiều tác vụ CPU vẫn có thể cùng đọc, parse hoặc chạy kiểm tra trong khi inference chờ. Với remote API, điều tiết theo account, đích và giới hạn request/token. Throttle một provider không dừng hàng đợi độc lập. Shared endpoint có thể trùng quota dù có nhiều credential.
- Cho chạy node ngay khi đủ cha và đủ tài nguyên, trừ khi job đòi barrier. Ví dụ A mất 2 giây, B mất 60 giây, C chỉ phụ thuộc A và mất 15 giây. Nếu đủ slot, thời gian lý thuyết là 60 giây thay vì 75 giây khi chờ toàn đợt. Đo lại thực tế và tính chi phí điều phối. Không sử dụng con số minh họa này làm SLA.
- Mỗi nhánh có heartbeat và hạn. Khi cancel, chặn việc mới, báo runner, chờ có giới hạn, xử lý tiến trình thuộc chính attempt, đối soát chi phí và hiệu ứng rồi giải phóng. Kết quả đến trễ từ generation cũ chỉ dùng để đối soát. Khi một nhánh thất bại, chỉ chặn những node phụ thuộc, giải thích phần có thể giữ và phần phải chạy lại.
- Ghi tiến độ theo sự kiện có cursor và snapshot nhỏ. Lưu stdout theo chunk. Kênh điều khiển có ngân sách độc lập để cancel không xếp sau 100 MiB log. Client chậm được bỏ frame tiến độ thừa, không bỏ câu hỏi, lỗi cuối, yêu cầu quyền và receipt.

### Phép kiểm kết quả tại điểm hội tụ

Chốt manifest trước dispatch gồm tập packet, điều kiện bắt buộc, trọng số, revision, nguồn được phép và phép kiểm. Trên mỗi kết quả, kiểm danh tính và kỳ chạy trước, kiểm đủ bằng chứng sau. Bỏ bản gửi lại trùng digest. Cùng key nhưng digest khác chuyển sang conflict. Giữ toàn bộ chi phí của những lần thử thật dù chỉ một kết quả được nhận. Không cộng lại chi phí vì giao nhận lặp.

| Cách hợp nhất | Điều kiện | Khi chưa đạt |
|---|---|---|
| Đủ toàn bộ | Mỗi packet bắt buộc có đúng một verdict còn hiệu lực, đúng baseline. Worker trả Sufficient là tín hiệu để kiểm tiếp | Chờ, yêu cầu làm lại hoặc hủy từng mục. Không coi tập kết quả trả về là tập dự kiến |
| Bao phủ | Tổng trọng số mục đã kiểm trên tổng trọng số mục đã lên kế hoạch. Mọi mục bắt buộc phải đạt riêng. Không tính nguồn trùng hoặc ngoài phạm vi | Công bố bản nháp có phần thiếu và giới hạn. Chủ trì có thể thu hẹp mục tiêu bằng revision mới |
| Chọn phương án | Cùng bài kiểm độc lập, cùng môi trường và dữ liệu. Loại ứng viên không thỏa điều kiện cứng, cho thấy trade-off giữa phần còn lại | Nếu không phương án nào đạt thì không chọn. Tránh mặc định nhanh nhất là tốt nhất |
| Tích hợp | Áp thay đổi lên bản dùng thử, kiểm lại kết quả tổng và đối chiếu phiên bản ngay trước ghi | Giữ từng nhánh và lý do xung đột. Không tự ghi một phần |
| Phản biện | Reviewer có đầu vào và tiêu chí độc lập, không có quyền tự sửa verifier. Giữ cả bằng chứng phản bác | Không dùng biểu quyết nhiều model để xóa bất đồng |
| Sửa có giới hạn | Mỗi vòng chỉ nhận phần chưa đạt, ràng buộc giữ nguyên và tín hiệu tiến bộ | Dừng khi lặp lỗi, vượt số vòng, hết ngân sách hoặc trạng thái tác động chưa rõ |

## Thiết kế bốn workbench theo công việc thực

Các ví dụ sau là quy trình đích, không phải tuyên bố các luồng đó đã hoạt động. Chỉ thêm một kiểu job khi có đầu vào, đầu ra, phép kiểm và lối mở từ Studio. Mỗi job phải chạy headless qua cùng contract.

### Assistant · nhiều nguồn, một quyết định cuối

**Ca chuẩn.** Soạn bản cập nhật dự án từ tài liệu, tiến độ Git và lịch. Người dùng muốn nhận bản nháp đã kiểm chứng trước khi chọn nơi gửi.

- Ghim danh sách nguồn có quyền, thời điểm cắt và người nhận dự kiến. Ba nhánh đọc độc lập theo quyền riêng. Chỉ giao cho nhánh lịch dữ liệu lịch cần thiết. Mỗi nhánh trả fact, thời điểm, nguồn và mức chắc chắn. Không trao quyền gửi cho nhánh đọc.
- Ghép theo từng việc và người phụ trách. Mâu thuẫn giữa một PR đã đóng và tài liệu ghi đang làm phải thành câu hỏi có hai nguồn. Tạo draft, kiểm thông tin không phù hợp người nhận, cho so sánh với bản cũ và sửa từng đoạn.
- [Draft handler](../../apps/daemon/src/application/assistant/drafts.rs#L68) đã khóa phạm vi và bản duyệt nhưng có bước đọc trước [upsert](../../workbenches/assistant/src/repository.rs#L85). Thêm đối chiếu revision trong cùng transaction, từ chối khi trạng thái đã khóa thay đổi trong lúc lưu. Hai cửa sổ cùng sửa phải giữ được cả hai phiên bản. Có thể dùng delta cho phần thân, còn người nhận và hành động luôn theo revision đã duyệt.
- [Outbox](../../apps/daemon/src/application/assistant/outbox.rs#L152) lưu recipient riêng, tính digest từ payload. Rà qua [oracle](../../workbenches/assistant/src/verifiers/user_acceptance_oracle.rs#L151) và dispatcher để chứng minh toàn bộ hành động đã gắn cả kênh, đích, file đính kèm, tài khoản gửi và expiry. Không kết luận bypass từ một hàm. Retry cùng yêu cầu chỉ tạo một tác động. Gửi xong mất phản hồi phải vào [đối soát](../../apps/daemon/src/application/assistant/outbox_reconcile.rs).
- Giao diện ưu tiên nội dung, phần chưa chắc, người nhận và nút duyệt. Chọn fact mở nguồn gốc. Trước gửi hiện đúng thay đổi kể từ lần duyệt cuối. Không cần repo hoặc tự tạo branch khi chỉ soạn văn bản.

### Coding · nhiều phương án và nhiều phần bổ sung

**Ca chuẩn.** Thay đổi cấu trúc API, nâng client, giữ tương thích dữ liệu cũ và bảo đảm không làm mất phần người dùng đang sửa.

1. Scout chỉ đọc lập bản đồ caller và kiểm chứng bằng source. Chốt contract trước. Chia branch cho server, client và migration trên cùng revision. Một nhánh độc lập viết kiểm thử tương thích dựa trên đặc tả. Nếu hai phương án triển khai cùng hàm, chuyển riêng nút đó sang race. Không merge cả hai lời giải.
2. Ghi scope tới mức repo, path, symbol, schema, tệp sinh và tài nguyên ngoài. Mặc định một owner cho lockfile và codegen. Kiểm HEAD, base chưa commit, index, file mới và quyền trước khi tạo checkout. Tách thay đổi người dùng thành lớp nền có quyền, không tự mang secret hay toàn bộ untracked sang worker.
3. Mỗi worker trả patch, base, tree, test log, điều chưa đạt và tác động tương thích. Không nhận kết quả từ nhánh thiếu lease. Dùng [Git worktree](https://git-scm.com/docs/git-worktree) hoặc checkout riêng kiểm chứng được. [Git merge-tree](https://git-scm.com/docs/git-merge-tree) có thể giúp đánh giá xung đột trước khi thay đổi nhánh người dùng. Kiểm thêm regression ngữ nghĩa dù Git merge sạch.
4. Tách [Cargo test oracle](../../workbenches/coding/src/verifiers/cargo_test_oracle.rs#L49) khỏi việc lựa chọn verifier theo loại repo. Trong monorepo Rust và TypeScript, phải chạy suite bị tác động trên chính tree tích hợp. Không đủ bộ công cụ thì báo chưa kiểm. Giữ lại kiểm tra hiện có về filter và số test, bổ sung kết quả có cấu trúc do runner tin cậy ghi.
5. [Candidate UI](../../apps/desktop/ui/src/components/workbenches/bots/BlackboardAndWorktreeMatrix.tsx#L250) đã có so sánh file và preview. [Daemon integrate](../../apps/daemon/src/application/workspaces/changes/integrate.rs#L232) đọc expected heads. Giữ hai chốt này, bổ sung trạng thái lease, baseline, tree cuối, kiểm thử và quyền. Chỉ hiện Merge Winner với race. Công việc bổ sung cần chọn phần và xem tích hợp.
6. Ship chọn lọc theo G05–G08. Push theo OID và đích đã duyệt. [GitHub PR](https://docs.github.com/en/rest/pulls/pulls) kiểm head, base, checks và queue trên đúng instance. Nhận review thành subthread gắn revision. Không cho thay provider kéo theo mất Delta. Với Git thuần có bundle duyệt hoặc export theo phạm vi.

**Kiểm cuối.** A sửa API, B sửa giao diện đúng theo bản cũ, cả hai suite riêng đạt nhưng contract test tổng thất bại. Hệ thống phải giữ nguyên working tree, trỏ đúng chỗ lỗi, chỉ chạy lại nhánh phụ thuộc và giải thích vì sao chưa thể Ship.

### Research · chia việc theo câu hỏi và độ độc lập của bằng chứng

**Ca chuẩn.** So sánh hai phương pháp trên nhiều tập dữ liệu, xác minh số liệu, tái lập kết quả và ghi rõ bằng chứng trái chiều. [research__deep_research](../../workbenches/research/src/jobs.rs#L33) hiện khai báo T2, còn reproduce dùng T4. Không ánh xạ mọi lần tìm tài liệu sang hai reader source và tests.

| Đợt | Phần có thể chạy đồng thời | Mốc phải chốt trước đợt sau |
|---|---|---|
| Đề cương | Đề xuất câu hỏi con, tiêu chí chọn loại, thước đo, nguồn và phản ví dụ | Chủ trì duyệt protocol, phạm vi thời gian, ngân sách và điều kiện dừng |
| Tìm | Phân theo câu hỏi, kho có quyền, từ khóa, ngôn ngữ hoặc chiều thời gian. Lưu query, cursor, lần tìm, lỗi và lý do dừng | Gộp DOI, ID gốc, bản preprint và bản xuất bản theo nhóm. Phân biệt nhiều báo cáo cùng thí nghiệm |
| Sàng lọc | Chia tập sau khử trùng. Hai người hoặc agent đọc độc lập với mục quan trọng. Ghi lý do loại | Danh sách đã xét, chưa xét, không truy cập được và bất đồng. Không quy nguồn thiếu toàn văn thành bằng chứng phủ định |
| Trích xuất | Một worker cho một bài hoặc cụm nhỏ. Trả passage, anchor, phiên bản, đơn vị, mẫu số, phương pháp, điều kiện và giới hạn | Từ mọi số liệu đi ngược được đến trích dẫn đúng bản. Không tính hai bài trùng cohort là hai phép xác nhận độc lập |
| Kiểm lại | Nhánh phản chứng tìm bằng chứng ngược. Nhánh tái lập chạy notebook trong môi trường ghim. Nhánh số học đối chiếu đơn vị, CI và làm tròn | Trạng thái ủng hộ, phản bác, chưa đủ, không thể tái lập. Giữ cả kết quả âm |
| Tổng hợp | Soạn từng mục từ tập claim đã được xét. Chạy kiểm nguồn riêng với soạn lời văn | Bản báo cáo có nguồn, khoảng trống, giới hạn và điều kiện kết luận. Đổi phiên bản nguồn chỉ vô hiệu các claim và ô phụ thuộc |

Tham khảo [hướng dẫn chọn nghiên cứu của Cochrane](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-04) và [PRISMA](https://www.prisma-statement.org/prisma-2020-statement) cho hồ sơ tìm, sàng lọc và báo cáo khi phù hợp. Hai agent cùng dùng một model không được ghi là hai chuyên gia độc lập. Tách tỷ lệ câu hỏi đã có bằng chứng, tỷ lệ tài liệu đã xét và tỷ lệ worker hoàn tất.

**Phần phải sửa xuyên tầng.** [Sidebar](../../apps/desktop/ui/src/components/shell/sidebar/useSidebarLifecycle.ts#L12) còn danh sách Study trong localStorage. [Schema](../../workbenches/research/migrations/research_schema.sql#L18) có study_id. [Dispatcher](../../apps/daemon/src/application/research/sources.rs#L9) gọi [list_sources](../../workbenches/research/src/repository/sources.rs#L130) không truyền Study. Chọn ID bền qua SDK, ràng buộc cả query, ghi, đếm, [FTS](../../workbenches/research/src/repository/sources.rs#L290), cache và event. Khi một nguồn dùng chung, tách bản nội dung có digest khỏi quan hệ nguồn với Study và quyền truy cập. Di trú bản cũ về phạm vi xác định, không nhân bản tùy tiện.

**Trải nghiệm.** Mở Study thấy đề cương, nguồn, claim, lần chạy và báo cáo trong cùng phiên. Chọn một ô so sánh mở hai đoạn gốc và lý do khác nhau. Người dùng chọn kiểm lại ô hoặc tái lập hình. [Citation coverage](../../workbenches/research/src/verifiers/citation_coverage_oracle.rs#L119) và [ALCE](../../workbenches/research/src/verifiers/alce.rs#L108) là tín hiệu riêng. Có trích dẫn không đồng nghĩa kết luận đúng. Test đổi đơn vị, đảo quan hệ nhân quả, đổi năm, cùng từ khóa nhưng kết luận trái ngược.

### Quant · chạy song song thí nghiệm, tuần tự hóa quyết định có tác động

**Ca chuẩn.** Đánh giá một giả thuyết trên nhiều cửa sổ thời gian và giả định chi phí. [Danh mục job](../../workbenches/quant/src/jobs.rs) có discovery, backtest, risk audit và kế hoạch thực thi. Không dùng cùng quy tắc cho điều tra dữ liệu, chạy mô phỏng và thay đổi danh mục.

1. Chốt family, snapshot dữ liệu, universe, thời điểm có thể biết dữ liệu, split, seed, metrics, giới hạn số lần thử, giả định khớp và chính sách truy cập. [PIT ledger](../../workbenches/quant/src/repository/pit_ledger.rs#L38) là điểm khởi đầu cho universe và fundamentals. Tách dữ liệu dùng chọn tham số khỏi phần chưa được phép đọc.
2. Dùng [sweep](../../workbenches/quant/src/services/sweep.rs#L426) làm baseline. Mã hiện lặp từng candidate rồi stress theo multiplier. Chia theo candidate và fold độc lập, giữ chung snapshot chỉ đọc. Không chia diễn biến trong một chuỗi có trạng thái danh mục tùy thuộc bước trước. Nếu có carry-over thì nối các fold theo checkpoint. [TimeSeriesSplit](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html) là tham khảo cho thứ tự thời gian và gap, không tự xử lý mọi dạng leakage.
3. Worker không được sửa ledger, phí, seed hoặc điều kiện đánh giá. Trả kết quả định danh theo candidate, fold và kịch bản. Reducer ghép theo thứ tự cố định, lưu cả lần thất bại, loại retry trùng và bảo toàn số lần thử thật. Không chọn theo thời gian trả kết quả. So với chạy tuần tự về dữ liệu, số trial và kết quả theo dung sai đã đăng ký.
4. Chọn ứng viên trên validation. Gọi [consume_holdout_burn](../../workbenches/quant/src/repository/study_ledger.rs#L91) tại host theo đúng family và revision. Tận dụng transaction sẵn có, test hai yêu cầu tranh lượt cuối, mất phản hồi sau commit và gửi lại burn ID. Tuyệt đối không cấp quyền đọc holdout cho cả pool. Không tự dùng kết quả cuối để tiếp tục tối ưu cùng family.
5. [Paper fill](../../workbenches/quant/src/services/orders.rs#L16) tính từ estimated_slippage_bps và commission cố định, rồi ghi fill, đọc vị thế, ghi lại position và ticket qua nhiều bước. Kiểm failure giữa các bước và hai lệnh trên cùng tài khoản. Đưa ghi sổ trong cùng DB vào một transaction, khác DB dùng intent và đối soát. Thử thay đổi thanh khoản để kiểm [ExecutionCostModel](../../workbenches/quant/src/domain/execution_cost.rs) có thực sự ảnh hưởng phép tính. Không cho agent suy ra quyền giao dịch thật.
6. Người dùng xem bảng ma trận candidate × fold, chi phí, lần bị loại và lý do. Mở một ô đi tới dữ liệu được phép, config, seed và log. Nút chạy lại tạo trial khi thay đổi điều kiện, còn retry lỗi kỹ thuật giữ identity. Chỉ hiển thị số đo có bằng chứng, luôn phân biệt mô phỏng.

## Delta cho kết quả lớn, đồng biên tập và chuyển giao

**Mẫu kiến trúc.** Chỉ dùng CRDT với văn bản hoặc dữ liệu thực sự cần nhiều người sửa đồng thời. Dùng đồ thị nhân quả cho nguồn gốc và điểm fork, transaction cho quyền và quyết định, CAS cho dữ liệu lớn, Git cho nội dung đã chọn. [Cộng tác thread](https://delta.dev/docs/collaboration/collaborate-thread) là tham khảo cho việc cùng xem và điều hướng. [Lịch sử DeltaDB](https://delta.dev/blog/fine-grained-version-control-for-agents) gợi ý tách quan hệ nhân quả khỏi phần nội dung. Không bắt Custos dùng hạ tầng của Delta.

```mermaid
flowchart TD
    Goal["Thread cha và tiêu chí"] --> Plan["Revision và manifest packet"]
    Plan --> Gate["Quyền, ngân sách, năng lực và lease"]
    Gate --> Read["Nhánh đọc trên snapshot"]
    Gate --> Write["Nhánh ghi có bản riêng"]
    Gate --> Compute["Nhánh tính trên dữ liệu ghim"]
    Read --> Refs["Kết quả có phiên bản và scope"]
    Write --> Refs
    Compute --> Refs
    Refs --> Validate["Đối chiếu tập dự kiến và bằng chứng"]
    Validate --> Review["Chọn, ghép hoặc phản biện"]
    Validate --> Missing["Thiếu, cũ hoặc mâu thuẫn"]
    Missing --> Revision["Đề xuất revision tiếp theo"]
    Review --> Preview["Bản xem trước trong Studio"]
    Preview --> Consent["Quyết định của chủ sở hữu"]
    Consent --> Publish["Công bố đúng phiên bản"]
```

### Mảnh dữ liệu được chuyển theo mỗi thay đổi

| Loại | Ghi như thế nào | Gửi tới nhánh tiếp theo |
|---|---|---|
| Tin nhắn, đoạn văn, chú thích | ID bền, mốc cha, anchor và revision | Đoạn thay đổi và nguồn mà người nhận được xem |
| File, code và thư mục | Base, patch, blob, move/delete, độ chi tiết quan sát | Diff có context cần thiết. Không phát Git pack hoặc toàn bộ CRDT gốc cho reviewer chỉ được xem ba hunk |
| Claim, bảng nghiên cứu, hình | Phiên bản, passage, quan hệ dẫn xuất, recipe và run | Claim được phép, chỉ số đổi, phản chứng, lý do stale |
| Dataset, ma trận, binary, output lớn | Manifest bất biến, checksum, kích thước, chunk và pin | Schema, số hàng, thông tin chọn lọc và quyền đọc range. Không phát toàn bộ payload cho mỗi consumer |
| Run và công cụ | Journal bền cho lifecycle và receipt, log theo offset, telemetry có hạn | Trạng thái, lỗi liên quan, URI nội bộ kiểm quyền. Không dùng log thô làm bộ nhớ |
| Quyền và tác động ngoài | Host xác nhận theo revision, intent và generation | Receipt có phạm vi. Không sao chép quyền cha qua fork và không replay tự động |

**Đồng bộ.** Client đăng ký theo tài nguyên được phép. Giữ cursor cho event, frontier cho tài liệu và offset cho log. Khi thiếu mốc, lấy snapshot mới đúng scope. Nhánh offline đã sửa có thể giữ đề xuất riêng nếu quyền cho phép. Không tự ghi ngược dữ liệu đã thu hồi. Chỉ compact sau khi giữ được mốc đang review, pin artifact, bằng chứng và bản phục hồi. Phân biệt tạm mất kết nối, replica cũ và bản đã được host nhận.

**Vô hiệu hóa theo quan hệ.** Khi input đổi, lần từ ID phiên bản sang các consumer thực sự đọc nó. Đánh dấu kết quả phụ thuộc cần xem lại. Nếu fingerprint đầu vào ngữ nghĩa và chính sách vẫn khớp thì cho phép tái sử dụng có ghi nhận. Khi mất quyền phải kiểm cả bản tóm tắt, preview, tìm kiếm, cache model và nội dung log. Công việc chỉ đọc có thể tự tính lại trong ngân sách. Gửi thư, burn holdout, push, merge và publish luôn theo quyền và quyết định riêng.

**Ví dụ xuyên bốn miền.** Research đổi một nguồn về biểu phí. Quant chỉ tính lại các kịch bản dùng mức phí đó. Coding mở patch tại hàm chuyển đổi có liên quan. Assistant cập nhật đoạn giải thích đang chờ duyệt. Phần văn bản do người dùng đang sửa được giữ. Nếu hai kết quả đều dựa trên nguồn cũ thì không coi chúng xác nhận lẫn nhau. Một báo cáo đã công bố cần bản đính chính có chủ đích, không âm thầm sửa lịch sử.

### Studio để con người điều phối

- **Thread cha** hiển thị mục tiêu, quyết định cần người dùng, nhánh đang chặn, tóm tắt phần mới và chi phí theo nguồn. Chọn xem việc đã giao và giới hạn. Mở nhánh con cùng tab hoặc bên cạnh. Cho hỏi thêm, chuyển tác vụ, dừng một nhánh, dừng cây và giữ kết quả đã đạt. Đóng tab không hủy run.
- **Trung tâm** giữ chat khi chỉ trao đổi, chuyển sang chat cạnh artifact khi cần. Chọn một đoạn để giao kiểm tra hoặc đề xuất sửa. Phân biệt bản đóng băng đang duyệt và bản đang cập nhật. Khi có hàng nghìn kết quả, mặc định nhóm theo mục tiêu và chỉ hiện thay đổi từ lần xem cuối, có đường mở lại dữ liệu gốc.
- **Bên trái** lưu project, workspace, Study, thread, fork và công việc đang chờ. **Bên phải** hiện nguồn, phạm vi, bằng chứng hoặc thay đổi tùy đối tượng. **Bên dưới** là log hay terminal của attempt được chọn. **Team** nhận bàn giao và so sánh. **Supervision** theo dõi toàn bộ đồ thị, lỗi và chi phí. Không nhân bản timeline đầy đủ ở mỗi chỗ.
- **Tương tác** dùng chung command cho click, menu chuột phải và bàn phím. Đổi revision khi menu đang mở phải kiểm lại quyền và đích. Một người dừng nhánh không được vô tình dừng công việc của cộng tác viên khác. Trạng thái chưa có usage ghi chưa biết, không hiện 0.
- **Khi hệ thống gián đoạn** có thể mở thread và artifact đã lưu. Sau reconnect, lấy trạng thái đang có thay vì tạo lại turn. Người dùng thấy lời cuối của agent, dữ liệu đã lưu, phần cần kiểm lại, và loại việc có thể chạy tiếp.

## Trình tự refactor và bằng chứng để chấp nhận thay đổi

| Thứ tự | Task liên quan | Phần giao được | Cổng đóng |
|---|---|---|---|
| 1 | H03, G01–G03, T1.16 | Cấp đúng lease, chặn hạ cách ly, sửa reservation và quyết định ghép, sửa panic UTF-8 | Probe trong tài liệu đảo sang kết quả an toàn. Test thật từ bootstrap tới marker, Git root, fail acquire, giữ staged diff và không tác động repo gốc |
| 2 | T1.7–T1.15, H04, H06 | Một đường dispatch cho model và harness, receipt theo attempt, gỡ helper tạo số liệu khỏi đường production | Test cùng nhiệm vụ từ CLI, Work và Team. Không tính intent thành output, không đổi đích ngoài policy, report waiting và uncertain được giữ |
| 3 | T1.16–T1.17, H05, H08 | Điều phối theo readiness, giới hạn byte và ngân sách cả cây, dedup packet và stream output bằng ref | Thử nhánh chậm, duplicate, thiếu packet, lỗi sau ghi, restart và cancel. Không kẹt lease, không nhân phí, không mất bằng chứng |
| 4 | T3.6, T3.9–T3.12, T4.3, H12 | Study qua SDK và FTS, draft có revision, xem nguồn và nhận từng phần | Hai Study, hai cửa sổ, hai account. Không trộn hit hoặc cache. Bản cũ không ghi đè bản mới. Chỉ người có quyền gửi |
| 5 | T3.1–T3.4, H07, G04–G09 | Coding race và tích hợp, ghép kết quả Research và phản biện có nguồn | Thử diff tích hợp lỗi dù từng nhánh đạt. Phân biệt bất đồng, thiếu dữ liệu, chưa xác minh và đã bác bỏ |
| 6 | T2.1–T2.8, H08, H13 | Quant song song trên validation, tiếp nhận tuần tự với holdout và paper ledger | Đối chiếu tuần tự với song song, hai lượt tranh quota, không có fill mồ côi sau crash. Chưa mở giao dịch thật |
| 7 | H09–H14, G10–G12 | Hai client, host và runner riêng, đổi provider, rollback, benchmark và giới hạn sản phẩm | Chỉ công bố khả năng đã chứng minh trên đúng backend. Tắt dịch vụ ngoài vẫn mở được bản local |

Thứ tự trên là lát cắt ưu tiên. Tuân thủ phụ thuộc T và H của master. Mỗi lần thay một đường ghi. Không chạy hai engine đồng thời trên lệnh có tác động. Nếu phải rollback, giữ dữ liệu đã ghi và quay về một worker hoặc chế độ chỉ đọc. Không quay lại đường hạ cách ly đã phát hiện.

### Ma trận benchmark trước khi mở rộng mặc định

Chạy cùng tập việc trên một agent mạnh, một agent có tool và các phương án chia nhánh có trần 2, 6, 20. Mức 20 là kiểm tải theo hàng đợi, không mặc định giữ 20 model resident. Ghim version model, tình trạng cache, hardware, snapshot đầu vào, tiêu chí và trần chi phí. Lặp với thứ tự ngẫu nhiên, báo số lần thử, độ phân tán và thất bại. Đo riêng thời gian chờ người duyệt. Không dùng tiền ước tính làm chi phí đã tiêu.

| Phép thử | Đo | Rào chắn |
|---|---|---|
| Một nguồn lớn cho 20 nhánh, nhiều output quay về một lead | Byte đọc thật, token gửi lại, RSS đỉnh, thời gian có kết quả đầu, độ trễ UI và cancel | Không clone trọn payload khi chỉ cần ref. Không mất receipt khi client chậm |
| Coding | Tỷ lệ tree hợp nhất qua test, số hunk người dùng sửa lại, thời gian đến bản duyệt được | Không sửa ngoài lease, không đổi index gốc, không Ship sai OID |
| Research | Tỷ lệ claim quan trọng có nguồn trực tiếp, độ bao phủ corpus, phát hiện phản chứng, chi phí mỗi claim đạt | Không tăng điểm do đếm trùng hoặc bỏ nguồn thất bại khỏi mẫu số |
| Assistant | Thời gian tới draft có thể gửi, tỷ lệ sửa, số quyết định không cần thiết | Không gửi trùng, không đổi người nhận, không ghi mất bản |
| Quant | Lần thử hợp lệ mỗi phút, độ lệch so với baseline, chi phí và tỷ lệ tái lập | Không chạm holdout trước quyền, không tính trùng trial, không lẫn tài khoản |
| Cộng tác | Thời gian bắt kịp sau đứt mạng, byte sync, conflict và bản cũ được bảo toàn | Không lấy lại quyền đã thu hồi hoặc replay tác động cũ |

Chỉ tăng số nhánh mặc định trong workload có lợi ích đo được so với baseline sau khi tính cả thời gian hợp nhất, số lần sửa và chi phí kiểm tra. Điểm mạnh cần theo đuổi là người dùng nhận được kết quả có thể sử dụng, biết chính xác vì sao đáng tin và chỉ phải quyết định ở đúng chỗ.

## Phạm vi kiểm chứng

Kiểm kê trước khi viết tài liệu có 2.531 file, gồm 1.985 file mã và script. 1.939 file có hash trùng CodeGraph, 96 file mã ngoài chỉ mục được quét trực tiếp. Đây là kiểm kê tự động toàn phạm vi và đọc sâu theo đường gọi, chưa review thủ công từng dòng.

- `cargo test --locked --offline --workspace --lib --no-fail-fast` đạt 1.598 test, không có test thất bại. Hai test bị đánh dấu bỏ qua là kiểm keyring hệ điều hành và Ollama live yêu cầu model cài sẵn.
- `cargo test -p custos-tests-contract --tests --locked --offline --no-fail-fast` đạt 8 test. Không bao gồm toàn bộ E2E, browser hoặc các tổ hợp feature.
- Các chương trình thăm dò riêng dùng Git fixture cục bộ, engine thật và SQLite bộ nhớ. Chúng phát hiện sáu nhóm vấn đề ở đầu tài liệu dù các bộ test hiện tại đạt. Cần chuyển các ca này thành regression test trước khi thay runtime.
- Chưa đo hiệu năng 20 agent, chưa kiểm provider tính phí, giao dịch thật, nhiều máy cùng biên tập hoặc khả năng resume của mọi CLI. Không suy production readiness từ kết quả trên.
