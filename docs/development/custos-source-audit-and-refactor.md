# Custos · Đối chiếu kiến trúc với mã nguồn và quyết định refactor

[Điều phối nhiều harness, kiểm chứng kết quả và thiết kế song song theo từng workbench](../architecture/parallel-agent-workbenches.md).

**Kết luận cho người ra quyết định.** Giữ monorepo và runtime Rust đang có. Refactor theo đường chạy từ yêu cầu đến kết quả. Dừng mở rộng số agent mặc định cho tới khi cô lập ngân sách, giới hạn hàng đợi và kiểm soát dữ liệu đầu vào từng nhánh. Một workbench là một miền nghiệp vụ có thể bật riêng, có dữ liệu, công cụ, phép kiểm và giao diện riêng. Chỉ một platform quản lý danh tính, quyền, thực thi, lịch sử và khôi phục.

Tài liệu này là bằng chứng và đề xuất kỹ thuật cho [Master Plan](custos-master-plan.md), sử dụng lại các mã T, H, D, G. Xem thêm [hồ sơ kiểm thử trước](custos-implementation-plan.md#10-đối-chiếu-source-và-bằng-chứng). Chưa có thay đổi runtime trong đợt khảo sát này.

## Phạm vi và cách đọc kết quả

Mốc vi tại `18b311b0`. Bản gửi kèm trùng từng byte với Master Plan lúc bắt đầu. Working tree có thay đổi sẵn ở `apps/website/src/data/generatedDocs.json`. Đã dùng CodeGraph explore cho sáu nhóm về execution, workbench, model, Git, Studio và storage. Sau đó đối chiếu SHA-256 nội dung và quan hệ trong index với checkout và Cargo metadata.

| Phạm vi trước khi viết báo cáo | Kết quả |
|---|---|
| File theo Git gồm untracked không bị ignore | 2.531 file đã đọc bằng chương trình, 2.313 văn bản và 218 binary. Không tính target, node_modules hay dữ liệu bị ignore |
| Mã, script, SQL và giao diện | 1.985 file, 409.983 dòng tính cả test, tooling và mã sinh. Gồm 1.273 Rust, 214 TS và 350 TSX |
| CodeGraph | 1.939 file cùng hash, 34.851 node, 94.727 cạnh. Trong đó 1.889 file thuộc nhóm mã trên |
| Phần mã ngoài index | 75 SQL, 13 CSS, 3 HTML, 3 shell, 1 cmd, 1 PowerShell. Đã quét trực tiếp |
| Cargo | 19 package. Dùng metadata để đối chiếu dependency khai báo, kể cả optional và dev. Chưa chứng minh mọi tổ hợp feature |

Quét đủ file và đọc sâu các luồng được dẫn dưới đây có giới hạn khác nhau. Chưa review thủ công từng dòng hay chạy toàn bộ hệ thống phân tán. Cạnh đồ thị chỉ gợi ý. Ví dụ, trong 872 cạnh calls do CodeGraph gán từ daemon sang cloud có 852 đích tên get. Kiểm tra import thực ở [agent_port](../../apps/daemon/src/http_server/agent_port.rs#L8) và [webhooks](../../apps/daemon/src/http_server/webhooks.rs#L4) cho thấy daemon tái sử dụng hàm WebSocket và webhook. Không thể suy ra có 872 cuộc gọi mạng hoặc daemon cần tài khoản cloud.

## Những gì phải sửa trước khi mở rộng

### Ngân sách dùng chung có thể làm mất phần giữ chỗ của agent khác

**Đã tái hiện bằng chương trình Rust độc lập** dùng trực tiếp [BudgetGovernor](../../platform/engine/src/task/budget.rs#L25) và [Budget](../../platform/contracts/src/authority/budget.rs#L81). Phép thử có hai reservation cùng một governor, không cần tạo cạnh tranh luồng.

| Bước | Kết quả quan sát | Bất biến cần có |
|---|---|---|
| Cấp tổng 1.000 token. A giữ 100, B giữ 300 | Tổng giữ 400 | Mỗi khoản thuộc duy nhất một attempt |
| A quyết toán 250 | Thành công, tổng còn giữ 150 | Không động vào 300 của B. Xin thêm từ phần chưa phân bổ hoặc ghi vượt hạn mức có kiểm soát |
| B hoàn 300 | Lỗi vì tổng còn giữ 150 | B vẫn hoàn được đúng 300 |
| B thử lại | Không tìm thấy reservation | Thao tác lỗi giữ khả năng đối soát. Retry sau thành công trả kết quả cũ |

Nguyên nhân là kiểm actual theo pool sau khi đã xóa token khỏi map. Ngoài ra reserve giữ khóa budget rồi lấy map, settle và refund làm ngược lại. Đây là nguy cơ deadlock qua đọc mã, chưa tái hiện treo. Chỉ thấy lời gọi constructor trực tiếp trong test ở lượt quét. Chưa chứng minh lỗi đã tác động hóa đơn hay mọi luồng production.

**Cách sửa trước T1.16 và H08.** Đưa budget và map vào một trạng thái có một vùng cập nhật nguyên tử. Tính trạng thái dự kiến, kiểm từng reservation, kiểm tràn và commit khi toàn bộ hợp lệ. Không giữ khóa qua await. Phân biệt tiền dự trù với chi phí thực đã phát sinh. Nếu provider báo vượt dự trù, lưu lượng thực, chặn lượt mới và đối soát phần vượt khi không còn headroom. Không phủ nhận chi phí đã phát sinh. Gắn settlement với task, attempt, đích và idempotency key. Khôi phục từ ledger hiện hữu sau crash. Test thêm settle và cancel cùng lúc, duplicate receipt, overflow, timeout sau gửi, retry khác payload và hai task trùng model.

### Các đoạn nối cần quyết định

| Mức và owner | Quan sát có thể kiểm tra | Hành động và dấu hiệu hoàn tất |
|---|---|---|
| P0 · H02, G02 | [Capsule builder](../../apps/daemon/src/application/continuity/capsule_builder.rs#L50) gọi diff toàn repo trong vòng lặp path. [Auth](../../platform/integrations/src/filesystem/workspace/github.rs#L411) đọc URL fetch, [push](../../platform/integrations/src/filesystem/workspace/github_hub.rs#L532) dùng HEAD. | Dựng một snapshot, chọn đúng path và hunk, xác thực đích ghi và OID. Test marker cấm cả trong lịch sử và pushurl khác host. Chưa quan sát sự cố rò dữ liệu. |
| P0 · H05, H08 | [GraphRuntime](../../platform/engine/src/orchestration/graph_runtime.rs#L108) clone output của mỗi cha cho từng con, đưa toàn bộ ready node vào JoinSet. [Persona executor](../../platform/engine/src/orchestration/oi/persona_executor.rs#L65) pretty-print input vào prompt. | Đặt giới hạn trước mark_running, truyền tham chiếu và summary theo cạnh. Test một cha có 20 con và 20 cha cùng hội tụ, đo byte nhân bản và token gửi. |
| P0 · H08 | [Agent port](../../apps/daemon/src/http_server/agent_port.rs#L127) dùng kênh không giới hạn. [Inbound adapter](../../platform/integrations/src/harnesses/inbound_adapter.rs#L156) tạo entry theo run, chờ oneshot. | Giới hạn số message và byte, deadline, dọn entry khi disconnect. Tách cancel khỏi phần output chậm. Kiểm không mất terminal receipt ngay cả khi client đứng đọc. |
| P0 · H06 | [Native](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L252) có nhánh tạo context rỗng. [Model](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L514) dựng digest sau vòng gọi từ prompt và system. | Gắn receipt từng lần gửi, không dùng digest đầu vào làm bằng chứng bao trùm các lượt có tool result. Khi harness tự đọc file, hiện rõ Custos quan sát được đến đâu. |
| P1 · H04, H06 | [GovernedAgentRuntime](../../platform/engine/src/execution/runtime_port/loop_turn.rs#L51) và [model turn](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L260) cùng có vòng model và tool. [Bootstrap](../../apps/daemon/src/bootstrap/coordinators.rs#L189) có thay runtime thật. | Gộp điều phối và policy, giữ adapter giao thức riêng. Trace harness thực tại dispatch trước khi xóa đăng ký theo T1.7b. |
| P1 · H03 | [T4](../../platform/engine/src/orchestration/oi/topologies/t4_worktree_integrator.rs#L17) đã có API task thật và rollback khi lấy lease lỗi. Wrapper cũ suy từ node đầu. | Đi từ boss race và persona qua cùng nơi cấp lease. Tái dùng rollback, kiểm cleanup thất bại, không sinh task ID thay thế khi chạy production. |
| P1 · H01, H13 | [Builder](../../apps/daemon/src/api/builder.rs#L213) trực tiếp mở writer, khởi tạo và liệt kê bảng Quant, Research. [Storage](../../platform/storage/src/connection/workbench.rs#L89) đã có migration và kiểm xung đột. | Giữ writer ở platform, chuyển danh mục bảng và quy tắc chuyển đổi về chủ miền. Khởi tạo lỗi chỉ vô hiệu miền đó. Mở lại không ghi đè DB cũ. |
| P1 · H12 | [studioBus](../../apps/desktop/ui/src/studio/events/studioBus.ts) và [prefsStore](../../apps/desktop/ui/src/studio/prefsStore.ts) có file. Không thấy import trực tiếp hai module theo tên ở consumer trong lượt quét. | Trace một event từ mutation tới view. Chuyển từng consumer, đo RPC thực, bỏ kênh cũ sau khi không nhận event kép. Không dùng số lần xuất hiện chuỗi làm chuẩn nghiệm thu. |

## Một nền tảng chung với bốn miền độc lập

Giữ modular monolith trong một tiến trình host theo profile với worker cách ly theo quyền. Chỉ tách tiến trình khi cần sandbox, giới hạn tài nguyên, độ tin cậy hoặc host khác. Không tách bốn dịch vụ mạng, bốn bộ scheduler hoặc bốn bản sao context. Đừng khóa kiến trúc vào tỷ lệ 5/95 hay số bảng tuyệt đối. Đo chi phí khi tắt, khi bật và sau khi giải phóng.

```mermaid
flowchart TD
    Clients["Studio · CLI · Mobile · SDK"] --> API["Daemon · xác thực và chuyển lệnh"]
    API --> Core["Platform · task, policy, run, receipt, journal"]
    Core --> Dispatch["Xếp lịch, ngân sách, lease và hủy"]
    Core --> Context["Context theo quyền, revision và đích"]
    Dispatch --> Attempt["Attempt có giới hạn"]
    Context --> Attempt
    Attempt --> Mode["Model local hoặc cloud · harness · worker"]
    Mode --> Gate["Kiểm bằng chứng và hiệu ứng"]
    Gate --> Store["Writer · metadata, outbox và CAS"]
    Store --> View["Delta theo phạm vi và view có cursor"]
    View --> Clients
    Packs["Assistant · Coding · Research · Quant"] --> Registry["DomainPack và WorkbenchDataPod"]
    Registry --> Core
    Registry --> Gate
    Gate --> Publish["Xuất artifact · Git · PR · gửi có phép"]
```

Mũi tên là luồng dữ liệu và điều phối, không phải hướng import. Platform giữ contract, engine điều phối, adapter xử lý I/O, daemon lắp đặt implementation. [Engine](../../platform/engine/Cargo.toml) vẫn phụ thuộc storage và integrations. Khi sửa một use case, chuyển dependency cụ thể sau port hiện hữu ở biên đó. Chỉ xóa dependency khi không còn caller trong mọi feature. Không ép tách crate chỉ để biểu đồ đẹp.

| Chủ đề | Quyền sở hữu duy nhất | Không đặt ở đây |
|---|---|---|
| Identity, policy, authority | Profile, actor, tenant, capability, permit, scope, expiry, egress | Prompt hoặc frontend tự cấp quyền |
| Task và execution | Task, run, attempt, trạng thái, ngân sách và hiệu ứng chưa rõ | Loại claim, cách tính phí, cách render PDF |
| Thread và context | Hội thoại, fork, anchor, lựa chọn nguồn, provenance, receipt | Bản sao tất cả dataset, tool log hay store riêng của từng model |
| Dữ liệu | Writer, migration runner, blob, pin, bảo trì, export và restore | Quy tắc chuyên môn và lựa chọn kết luận |
| Workbench | Schema nghiệp vụ, tool, context contributor, validator, renderer và policy thu hẹp | Kết nối SQL chéo miền, credential dùng chung, scheduler tự trị |
| Studio | Tương tác, selection, trạng thái tab và cache dựng lại được | Sự thật về run, approval, giá, quota hay điều kiện hoàn thành |

**Đường kích hoạt.** Dùng [module registry](../../platform/engine/src/components/module.rs) cho đăng ký. Bật miền → kiểm feature và policy → mở writer đang được quản lý → migrate có checkpoint → đăng ký tool, verifier và view khi thành công. Khi ngủ, từ chối việc mới, đợi lease hoặc checkpoint, nhả cache. Tắt khác với xóa. Đang có job, pin hoặc review chưa xử lý thì chưa dọn dữ liệu. Đo số tool, kết nối, timer, file và RSS tăng thêm so với baseline. Không hứa RAM tuyệt đối bằng 0 cho code liên kết tĩnh.

**Chênh lệch với mục 2.2.** Có bốn implementation DomainPack. Chỉ thấy một implementation trực tiếp của [WorkbenchDataPod](../../platform/contracts/src/task/pipeline/data_pod.rs#L135). Trait này không có activate. Dùng đường activation của module, không thêm một lifecycle song song. [CodingSymbolPod](../../workbenches/coding/src/symbol_index.rs#L301) trả None khi resolve capsule và danh sách rỗng khi xóa scope. Nếu đây chỉ là cache, khai báo rõ trách nhiệm đó. Xác định owner dữ liệu Coding thật trước khi chứng nhận resolve, reclaim và delete. Không báo số byte đã giải phóng khi remove_file thất bại.

**Handoff.** [HandoffCapsule](../../platform/contracts/src/task/pipeline/data_pod.rs#L39) giới hạn 1.024 ký tự bằng chars, còn master yêu cầu byte. Đề xuất giới hạn 1.024 byte UTF-8 cho riêng summary, cắt ở biên hợp lệ, đo và giới hạn riêng toàn envelope. Thử tiếng Việt, emoji và metadata lớn. Thiếu seal thì trạng thái chưa xác minh. Khi chỉ được xem preview, không gửi locator cho phép đọc nguồn. [Blackboard](../../platform/storage/migrations/0060_sovereign_scope_blackboard_and_cas.sql#L14) có trường content. Chuyển payload lớn qua CAS ở đường ghi, kiểm pin và quyền trước khi đọc, tránh ghi hai bản nội dung.

## Tối ưu cho model, harness và tác vụ song song

### Một lượt có thể giải thích và khôi phục

1. Nhận yêu cầu, gắn thread, task nếu cần, baseline, người yêu cầu, chính sách dữ liệu và tiêu chí đạt. Câu hỏi chỉ đọc không cần dựng worktree. Khi phát sinh chạy lệnh hoặc công bố, yêu cầu thẩm quyền ở bước đó.
2. Lọc route theo khả năng và phạm vi trước khi xếp hạng. Xem xét loại input, tool calling, streaming, cancel, resume, khả năng lưu dữ liệu, vùng được phép, context window, giới hạn tiền và thời hạn. Không đẩy dữ liệu ra ngoài chỉ vì local đang bận. Thiếu route thì giữ draft và giải thích lựa chọn bị chặn.
3. Cố định đích cho từng attempt. Giữ ngân sách trước dispatch. Tạo pack theo scope đã duyệt. Đặt lịch, recheck quyền, ghi intent rồi mới gọi. Model có thể đề xuất thao tác. Mọi tool có hiệu ứng đều qua cùng nơi thực thi và ghi nhận. Receipt đã hoàn thành không được thực thi lại.
4. Chỉ tự retry khi chứng minh chưa phát sinh hiệu ứng hoặc có idempotency. Mất tín hiệu sau khi gửi thì chuyển sang cần đối soát. Đổi provider, model hoặc harness là attempt mới với chi phí và receipt mới. Giữ phần stream cũ, không nối câu trả lời của hai model thành một bản duy nhất.
5. Kết thúc bằng kết quả có phiên bản và bằng chứng độc lập. Tách ba trạng thái hoàn tất chạy, đạt tiêu chí và được phép công bố. Tắt UI không ngầm hủy công việc. Hủy phải dừng việc cấp mới, truyền xuống tiến trình, thu hồi lease và đối soát chi phí.

| Đường chạy | Phần phải tận dụng | Điều kiện cần đo và kiểm |
|---|---|---|
| Model local | [RouterModelProvider](../../platform/integrations/src/models/routing/router/provider.rs) và [local inference](../../platform/integrations/src/models/local) | Độ trễ nạp lần đầu, RAM/VRAM, tốc độ prefill và sinh, kích thước KV, context còn trống. Apple Silicon có bộ nhớ hợp nhất, tránh cộng hai lần. Không tải model khi chưa cần. |
| API cloud | [FallbackRouter](../../platform/integrations/src/models/routing/fallback.rs#L157) đã có cooldown và phân loại lỗi | Tách hạn mức account/model/tenant. Trước mọi fallback kiểm lại egress, giá, kích thước và secret. Không gửi lại request cũ nguyên trạng sang vùng khác. Ghi usage thực, ước lượng và chưa biết riêng. |
| Agent ngoài | [CliHarness](../../platform/integrations/src/harnesses/adapter.rs), [inbound](../../platform/integrations/src/harnesses/inbound_adapter.rs), [catalog](../../platform/integrations/data/harnesses.json) | 45 khai báo, 31 có headless positional. Phân biệt executable được tìm thấy, đăng nhập, protocol đã bắt tay và tính năng đã test. Ưu tiên nội bộ, ACP, Claude Code, Codex và OpenCode theo mục 0.3. PTY không tự có resume, cost hay file provenance. |
| Runner tách biệt | [Keeper](../../apps/daemon/src/bin/custos_worker_mod/keeper.rs), permit, lease, digest đầu vào | Runner trả output theo attempt, không có writer DB hoặc grant công bố. Đổi host khi máy ngủ chỉ khả thi nếu đã chuyển quyền hoặc job đã được giao đúng hạn. |

[ACP](https://agentclientprotocol.com/protocol/v1/prompt-turn) mô tả vòng prompt và hủy. [MCP tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools) phục vụ khám phá và gọi công cụ. Giữ tách biệt hai vai trò. Khi harness có khả năng gọi tool ngoài sự quan sát của Custos, hạ mức đảm bảo và cô lập bằng môi trường chạy. Không quảng bá sandbox đầy đủ chỉ dựa trên lựa chọn model.

### Context có chi phí và quyền truy cập rõ ràng

- Tái sử dụng [compiler](../../platform/engine/src/context/pack/mod.rs#L98), [MemoryPort](../../platform/storage/src/repositories/memory/mod.rs#L301) và cơ chế compact. Phân biệt nguồn thô, phiên bản đã lọc và digest payload cuối. Khi nén có thể cắt ngang thông tin nhạy cảm, lọc trước biến đổi và kiểm lại sau serialization. Kiểm lại ngân sách sau thêm schema tool, ảnh và token dự phòng đầu ra.
- Khối ổn định gồm policy, schema và tập tool cùng phiên bản. Khối công việc gồm mục tiêu, quyết định còn hiệu lực và checkpoint. Phần thay đổi gồm câu hỏi, lỗi và bằng chứng mới. Đưa thời gian, ID thay đổi và tiến độ ra khỏi prefix khi không ảnh hưởng ngữ nghĩa. [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) và [vLLM prefix caching](https://docs.vllm.ai/en/latest/features/automatic_prefix_caching/) là lý do để đo tỷ lệ tái sử dụng riêng từng adapter. Không xem cache là bộ nhớ bền. Cấm tái sử dụng trái phạm vi.
- Chỉ gửi delta khi bên nhận còn baseline đúng phiên bản. Provider stateless phải nhận đủ nền tối thiểu. Lấy thêm bằng read có giới hạn theo range, trang, cell, vùng ảnh hoặc symbol. Nguồn bị thu hồi thì loại cả summary và embedding dẫn xuất. Không gửi lịch sử riêng như một phần debug.
- [EpochCheckpointCompactor](../../platform/engine/src/context/epoch_compactor.rs) chỉ thấy lời gọi trực tiếp trong test khi khảo sát, còn ProgressiveCompactor đã được dùng. Kiểm khác biệt qua cùng fixture trước khi hợp nhất. Đo token trên mỗi việc đạt, tỷ lệ citation chính xác và số lượt hỏi lại. Tóm tắt làm mất quyết định chưa giải quyết phải bị loại.
- Ghi receipt cho mỗi call, kể cả bị chặn, lỗi trước send và chưa rõ sau send. Khi provider không báo usage thì giữ unknown. Receipt có thể xác nhận payload giao cho adapter, không chứng minh model hiểu nội dung.

### Lập lịch có giới hạn

Dùng một hàng đợi logic theo host. [WorkflowScheduler](../../platform/engine/src/orchestration/scheduler.rs#L155) khóa cùng job key, [WriteSetConflictChecker](../../platform/engine/src/orchestration/oi/write_set.rs) kiểm xung đột. Hai cơ chế chưa đủ để giới hạn toàn bộ CPU, GPU, chi phí hay dung lượng output.

- Mặc định một baseline. Chỉ mở nhánh khi có câu hỏi độc lập, vùng ghi cách ly, tiêu chí so sánh và ngân sách dự phòng cho bước hợp nhất. Không cho mỗi subagent tự nhân số nhánh. Tách workflow phân rã thành nhiều kết quả bổ sung khỏi race chỉ cần một candidate đạt.
- Kiểm đồng thời slot của host, quota provider, ước lượng RAM/VRAM, giới hạn task, lease và dung lượng lưu kết quả. Thiếu tín hiệu tài nguyên thì dùng mức bảo thủ. Cấp đồng bộ hoặc trả lại toàn bộ phần đã cấp. Khi chờ, không giữ writer, transaction hoặc GPU. Hàng tương tác có ưu tiên nhưng job nền cần thời gian chờ hữu hạn.
- Chuyển queued sang running khi đã có tài nguyên. Cho node tiếp theo chạy khi các tiền đề thực sự hoàn tất và không cần barrier chung. [Persona executor](../../platform/engine/src/orchestration/oi/persona_executor.rs#L87) trả thông tin handle của start_run. Test với handle còn chạy để tránh coi dispatch là kết quả cuối. Kiểm cancellation và dependency stale trước mỗi lần cấp.
- Khi kết quả mâu thuẫn, hiện phần khác biệt, chi phí và bằng chứng. Không dùng số phiếu model thay kiểm thử độc lập. Hủy nhánh thừa khi đạt tiêu chí và có quyền. Kiểm lại tree hoặc báo cáo hợp nhất. Lưu kết quả thua theo thời hạn để audit, không tự đưa chúng vào context mới.

**Ví dụ định lượng để dựng benchmark.** Một cha trả 16 MiB và 20 con cùng dùng có thể tạo 320 MiB dữ liệu đầu vào logic nếu sao chép trọn cho mỗi con, chưa tính JSON và prompt. Nếu gửi cho mỗi con tham chiếu cùng 2 KiB mô tả thì phần ban đầu là 40 KiB cộng bản gốc và dữ liệu đọc theo nhu cầu. Đây là phép tính, chưa đo RSS. Thử thêm trường hợp mọi con đều cần toàn bộ dữ liệu để tránh tối ưu chỉ có lợi cho ví dụ tốt nhất.

## Từ kết quả lớn tới Delta và cộng tác trực tiếp

Phân biệt sự kiện điều khiển, dữ liệu đầu ra và bản hiển thị. Không đưa từng token, cursor hoặc toàn bộ stdout vào CRDT. Không dùng Git làm bộ truyền phím gõ. Khi mất kết nối cần biết chính xác phần nào có thể tiếp tục.

| Loại | Ghi và truyền | Sau mất kết nối |
|---|---|---|
| Intent, permit, cancel, verdict và receipt | Bền, dedup, revision và thứ tự theo phạm vi host. Ưu tiên hơn log | Đọc trạng thái, không tự phát lại hành động |
| Chat, tài liệu, chú thích và block | Message đã gửi có revision. Văn bản cùng sửa dùng CRDT theo tài liệu. Gộp sửa body độc lập với quyền và trạng thái duyệt | Đồng bộ phần thiếu, nhận xét neo vào revision gốc. Draft hết quyền không đẩy lên |
| Run log, trace, stdout | Chia đoạn theo offset, giới hạn byte, nén khi cần. UI lấy tail và trang cũ. Tách stderr. Giữ chỗ cho lỗi cuối | Tải từ offset, báo khoảng đã hết hạn. Dừng ghi theo quota rõ ràng |
| Artifact lớn, notebook output, binary, dataset | Manifest bất biến, digest, MIME, kích thước, preview được lọc và blob trong CAS hoặc dataset store. Đọc range theo quyền | Resume theo phần đã kiểm, không xác nhận đủ khi thiếu chunk |
| Presence và progress | Gộp sự kiện theo nhịp vẽ, có TTL. Được bỏ mẫu cũ | Join lại từ snapshot hiện hành |

**Đường dữ liệu thực tế.** [publish_artifact](../../apps/daemon/src/tool_executor/publish_artifact.rs#L13) có trần 1 MiB văn bản, 256 KiB structured. [artifact_versions](../../apps/daemon/src/application/shared_capabilities/artifact_versions.rs#L165) kiểm expected_version, ghi CAS và trả content. [artifact_versions_append](../../platform/storage/src/repositories/artifact_versions_append.rs) có publication receipt. Giữ giới hạn RPC nhỏ và cơ chế version hiện có. Với payload lớn, bổ sung đường stream có kiểm quyền, hủy, kiểm digest và thu gom staging. Chỉ phát event metadata sau khi publication thành công. UI và tool tải vùng cần xem, không tự tải body khi cập nhật danh sách.

**Đường phục hồi.** Khi mất điện giữa CAS và SQL, tìm publication intent, kiểm digest rồi hoàn tất hoặc đánh dấu thiếu. Dọn blob chỉ khi không còn pin của version, backup, draft và branch. [SQLite ATTACH](https://sqlite.org/lang_attach.html) có giới hạn atomicity giữa nhiều DB khi dùng WAL. Giữ một writer cho từng DB. Không dùng transaction ghi chéo file để thay thế đối soát. Kiểm migration cũ bằng số hàng, scope, digest và restore vào profile trống, giữ đường quay lại sau khi đã ghi dữ liệu mới.

### Delta có runtime như Notion hay Google Docs tới đâu?

[DeltaDB](https://delta.dev/docs/concepts/delta-and-git) theo dõi message, comment, file và thay đổi worktree. [Thread cộng tác](https://delta.dev/docs/collaboration/collaborate-thread) cho phép nhiều người cùng xem, chỉnh và điều hướng agent. [Cloud và Personal Runner](https://delta.dev/docs/agents/cloud-runners) là nơi chạy agent. Các nguồn này không chứng minh Delta có toàn bộ mô hình block, trình tính bảng tính hay hệ thống ứng dụng tài liệu tương đương các bộ office.

Cho Custos, lấy [block có định danh của Notion](https://developers.notion.com/reference/block) và [batch update của Google Docs](https://developers.google.com/workspace/docs/api/how-tos/batch) làm tham khảo cho các thao tác người dùng. Bắt đầu từ một tài liệu có đoạn văn, vùng trích dẫn, bảng kết quả chỉ đọc và hình. Mỗi block tham chiếu phiên bản artifact, nguồn và run tạo nó. Sửa nhiều block trong cùng tài liệu nên có một thao tác undo. Đổi số liệu tạo đề xuất tính lại trên runner, không chạy mã lúc mở trang.

Ví dụ hai người cùng sửa báo cáo. Người A sửa diễn giải, người B đề nghị tính lại bảng. Agent chạy trên snapshot cũ và trả bản mới. Nếu inputs không đổi, hiển thị preview để nhận kết quả. Nếu nguồn đổi, giữ hai bản và đánh dấu cần đối chiếu. Không ghi đè lời người A. Chỉ công bố bản đã duyệt. Khi người B offline, comment giữ ở bản gốc. Thu hồi quyền có hiệu lực với lần đọc tiếp, không hứa xóa byte đã phát ra.

Chưa cần tự xây spreadsheet engine, server CRDT cho mọi loại dữ liệu hoặc nền tảng container riêng. Thử Yrs/Yjs theo mục 9 sau kiểm tra phiên bản, undo theo tác nhân, tiếng Việt, rename, xóa, history compaction và offline. Xem [cơ chế lịch sử của Delta](https://delta.dev/blog/fine-grained-version-control-for-agents) để tách quan hệ tổ tiên khỏi payload. Không phát replica gốc cho khách chỉ được review vài đoạn.

## Studio và bốn hợp đồng chuyên môn

Học từ [Orca](https://orca.dev/) cách cô lập phiên coding bằng worktree, [OpenResearch](https://github.com/alphaXiv/OpenResearch) cách đưa agent vào một quy trình nghiên cứu có ghi nhận và [Open Science](https://github.com/ai4s-research/open-science) cách đi từ kết quả về input và script. Đã đối chiếu README của các bản local. Không yêu cầu giao diện y hệt hoặc phụ thuộc runtime của họ.

| Workbench | Đầu vào và trạng thái riêng | Kết quả có thể bàn giao | Chỉ được gọi là đạt khi |
|---|---|---|---|
| [Assistant](../../workbenches/assistant/src/lib.rs#L157) | Hội thoại, tài liệu, draft, đích gửi, giới hạn riêng tư. Không cần Git | Bản nháp, quyết định, đề xuất hành động. Tách preview khỏi outbox | Revision và người nhận khớp. [Reconcile](../../apps/daemon/src/application/assistant/outbox_reconcile.rs) đã có đường xử lý kết quả chưa rõ, cần thử crash sau gửi. Không gửi lại tự động |
| [Coding](../../workbenches/coding/src/lib.rs#L150) | Repo, worktree, commit nền, vùng ghi, candidate. Index symbol tái dựng được | Hunk và candidate tree, test receipt, dossier công khai đã lọc | Tree đã kiểm chính là tree công bố. Đổi HEAD, policy hoặc hunk buộc đánh giá lại. Giữ nguyên staged diff của người dùng |
| [Research](../../workbenches/research/src/pack.rs#L92) | Study, nguồn, passage, claim, notebook, recipe và environment | Claim có anchor, biểu đồ cùng dữ liệu gốc được cấp, báo cáo tái lập | Không dùng riêng [độ trùng từ](../../workbenches/research/src/verifiers/alce.rs#L108) làm bằng chứng suy luận. Test đảo quan hệ, đơn vị, năm và phủ định. Tách kiểm số liệu, bằng chứng và kết luận |
| [Quant](../../workbenches/quant/src/pack.rs#L80) | Dataset point-in-time, policy OOS, strategy, phí, risk state và paper ledger | Báo cáo tổng hợp và version strategy được phép | [ExecutionCostModel](../../workbenches/quant/src/domain/execution_cost.rs) có test riêng, chưa thấy consumer khác theo tên kiểu. Kiểm qua hai lần chạy thay đổi thanh khoản và giá khớp. Kiểm kill switch sau restart, không bật giao dịch thật |

**Work** mở chat và đối tượng đang làm. Chọn kết quả để ghim bản cụ thể cạnh hội thoại. Tab có định danh workspace, loại tài nguyên, ID và revision hoặc chế độ theo bản mới nhất. Tách draft khỏi bản đã lưu. Thay đổi tab không tạo run, không đổi quyền. Khi agent cập nhật tài liệu đang sửa, hiện diff và thao tác nhận từng phần. Mở lại sau restart giữ anchor, không âm thầm nhảy từ bản đã duyệt sang bản mới nhất.

**Team** dành cho giao việc, câu hỏi cần người trả lời, ứng viên thay thế và bàn giao. Không tạo một composer hoặc cây task song song. **Supervision** có hàng đợi liên workspace và lịch sử xử lý. Pane dưới chỉ xem terminal, log, bằng chứng của run được chọn. Bên phải là công cụ và nguồn theo đối tượng, hỗ trợ Files khi có thư mục. Thanh trạng thái hiển thị usage theo account và tài nguyên đo được. Thiếu số đo GPU của Custos thì ghi rõ phạm vi toàn thiết bị hoặc chưa biết.

Khi có hàng nghìn kết quả, chỉ tải danh sách ảo hóa, phân trang theo cursor. Mặc định trả cho người dùng một quyết định, phần thay đổi từ lần xem cuối, kết quả không đồng thuận, kiểm tra thất bại và nguồn có thể mở. Lưu phần thô ở đúng owner. Thông báo gom theo task. Click, menu chuột phải và bàn phím gọi cùng lệnh. Kiểm event đến muộn sau đổi tab, quyền bị thu hồi và hai cửa sổ sửa cùng artifact.

## Git và host là hai quyết định độc lập

Git mốc hóa nội dung được phép công bố, Delta theo dõi lịch sử thao tác, host điều phối quyền và runner thực thi. Local có thể dùng cả ba trên một máy. Một nhóm luôn cần một nơi đang hoạt động để nhận kết nối và chạy công việc liên tục. GitHub không thay thế host điều phối phiên. Khách hàng chọn host cá nhân, máy trong VPN hoặc cloud riêng. Không ép dựng Kubernetes để review. Khi host tắt, còn soạn offline và xem gói đã tải theo quyền. Không bầu writer mới chỉ vì hết timeout.

- [Worktree](https://git-scm.com/docs/git-worktree) giúp cô lập file, còn quyền process thuộc sandbox. Từ frontier, dựng tree đã chọn bằng index riêng, kiểm trong checkout sạch, ký nếu bắt buộc, lưu intent trước hiệu ứng. Xác minh ref đích và OID. Duyệt commit khác với duyệt push.
- [Git Ship](../../apps/daemon/src/application/git_projection.rs) và [shadow_git](../../platform/integrations/src/filesystem/workspace/shadow_git.rs#L108) đã có giữ mốc và cập nhật ref theo OID, không viết lại. Kiểm đường legacy, linked worktree, URL ghi, repo nhận PR khác repo push. [Mobile scope](../../sdk/protocol/src/local_api/method_specs.rs#L257) hiện đặt push là OwnerOnly. Không lặp lại nhận định cũ về Allowed.
- Dịch vụ Git có thể thay đổi theo từng repo. Giữ nguyên lịch sử riêng khi đổi GitHub, GitLab hoặc remote thuần. Với [GitHub PR](https://docs.github.com/en/rest/pulls/pulls), xác nhận SHA head và checks thực, tự đánh giá lại khi base đổi. Trạng thái enqueue chưa phải merge. Không cấp thêm quyền vì nội dung issue hay CI log. Nhiều repo có receipt riêng và kết quả một phần.
- Host nhìn thấy dữ liệu cần xử lý. Relay chỉ gọi là mù sau kiểm chứng end-to-end. [Relay client](../../apps/daemon/src/relay_client.rs) và [kho bundle](../../apps/cloud/src/relay/store.rs) là hai luồng khác nhau. Hạn chế RPC từ xa cho đến khi có bài kiểm xác thực, thu hồi, restart và payload. Đổi Git provider không chuyển quyền host.

## Trình tự thi công và điều kiện dừng

Đây là thứ tự ưu tiên trong các task hiện hữu. Đặt cổng an toàn ngay trên đường thay đổi. Không đợi xong cả chương trình mới sửa nguy cơ lộ scope hay ngân sách.

| Thứ tự | Master Plan | Lát cắt giao được và cách quay lại |
|---|---|---|
| 1 | T1.16, H02, H08, G01–G02 | Test lỗi A/B, sửa reservation, chặn export sai scope và push sai đích. Tắt fan-out và đường ghi remote chưa đạt. Giữ việc local an toàn |
| 2 | T1.7–T1.11, H04, H06 | Một yêu cầu qua model local, cloud được phép và harness. So trace bằng fixture trước khi bỏ vòng lặp cũ. Chuyển route theo profile, không gọi hai lần để so |
| 3 | T1.15–T1.17, H03, H05, H08 | Admission, kênh hữu hạn, artifact qua ref, dừng nhánh và đối soát. Giới hạn concurrency về một nếu phát hiện drift |
| 4 | T3.1–T3.4, H07, G03–G07 | Một task, hai candidate, ba hunk, giữ index bẩn, Ship local, sau đó remote thử nghiệm. Khi service lỗi vẫn đọc receipt và retry đúng bước |
| 5 | T3.5–T3.12, T4.1, H01, H12 | Một vòng Study → Quant → Coding → draft. Bàn giao version, quyền, xóa scope, snapshot và restore. Chuyển một owner mỗi lần. Không drop nguồn trước khi thử rollback |
| 6 | H09–H14, G08–G12 | Một tài liệu hai người và một agent, cập nhật offline, chia sẻ chọn lọc, đổi host, runner và Git provider. Nếu sync không đạt, giữ review bằng gói và backup local |

**Bộ đo đề xuất.** Chạy cùng tập việc với 1, 6 và 20 agent, 1 và 5 người xem, đích local và cloud được phép. Ghi queue wait, thời gian có token đầu tiên, p95 cancel, số byte chờ mỗi kết nối, RSS đỉnh, độ trễ writer, chi phí mỗi kết quả vượt kiểm và tỷ lệ phải làm lại. Thử client chậm, hết đĩa, quyền đổi trong lúc chạy, kill sau hiệu ứng, offline 24 giờ và restart khi còn draft. Không lấy số mục tiêu trong master làm số đo. Chỉ tăng fan-out mặc định khi chi phí hoặc thời gian cải thiện với chất lượng không giảm trên từng nhóm workload. Chặn phát hành nếu mất sửa tay, trộn scope, quyết toán nhầm, nhân đôi hiệu ứng hoặc hiển thị sai bản đã duyệt.

## Kiểm tra đã chạy

- `cargo run -p xtask --locked --offline -- check-boundaries` đạt.
- `cargo test --locked --offline -p custos-engine --lib` đạt 287 test. Các bộ lib của contracts 128, continuity-core 5, storage 107, assistant 13, coding 12, quant 54 và research 38 đạt. Tổng cộng 644 test Rust. Phép thử riêng hai reservation ở trên phát hiện lỗi ngoài bộ này.
- `node --test tests/desktop/canvas-smoke.mjs tests/desktop/stage-architecture.test.mjs` đạt 116 test. Đây là kiểm tra tự động, chưa quan sát UI chạy thật.
- Chưa chạy full workspace, benchmark nhiều máy, provider thật, remote thật hoặc thử khôi phục sau mất điện. Không coi bất kỳ gói H hay G nào hoàn thành chỉ dựa trên kết quả này.
