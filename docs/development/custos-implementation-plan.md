# Custos · Kế hoạch triển khai và nghiệm thu hợp nhất

Kế hoạch này gộp backlog 01–13, bằng chứng rà source, chuẩn Desktop và Workbench, cùng trình tự thi công vào một tài liệu. [Đặc tả kiến trúc hợp nhất](../architecture/custos-unified-architecture.md) định nghĩa mô hình đích. Mốc đối chiếu là `9b57aef0` cộng working tree của lượt rà, với phạm vi và kết quả kiểm tra ở [Mục 10](#10-đối-chiếu-source-và-bằng-chứng).

| Nhu cầu | Nơi tra |
|---|---|
| Bắt đầu từ rủi ro nâng cấp và lỗi test | [G0, G1 và các patch đầu tiên](#24-điều-kiện-trước-khi-phát-hành) · [Bằng chứng](#đối-chiếu-bổ-sung-từ-source-và-thử-nghiệm) |
| Chọn patch và biết điều kiện đóng | [Backlog và trình tự A–F](#2-backlog-triển-khai-theo-phụ-thuộc) |
| Chốt UI, Canvas và bốn miền | [Desktop](#3-desktop-và-tương-tác) · [Workbench](#4-lõi-riêng-và-công-việc-của-các-workbench) · [Artifact](#8-chuẩn-workbench-và-artifact) |
| Chốt Git, checkpoint, Delta và recovery | [Master Handoff](#7-chi-tiết-thi-công-bổ-sung-từ-master-handoff) · [Điều kiện chịu lỗi](#9-điều-kiện-chịu-lỗi-trước-nghiệm-thu) |
| Xem chứng cứ và giới hạn | [Đối chiếu source](#10-đối-chiếu-source-và-bằng-chứng) |

## 1. Quyết định sản phẩm và ranh giới hệ thống

- Custos là SADE local-first. Luồng chính đi từ yêu cầu của người dùng đến Task, Run, Artifact có phiên bản, Evidence và quyết định chấp nhận. Chat, Terminal và Files mở các đối tượng trong luồng đó.
- Dùng Project → Workspace → Worktree với ID ổn định, path vật lý đã resolve và quyền do backend xác định. Folder ngoài Git vẫn dùng các capability phù hợp. Route, tab và request giữ binding của đối tượng đang mở.
- Contracts sở hữu kiểu dữ liệu và invariant, Engine điều phối qua ports, Integrations sở hữu I/O, Storage sở hữu transaction và migration, Daemon ghép các phần và xử lý ingress. Mỗi workbench sở hữu aggregate và policy miền. Desktop đi qua typed client, dùng read model và capability trả từ backend.
- Core SQLite giữ lifecycle, authority, workspace, command ledger và tham chiếu chung. Domain store giữ trạng thái riêng. CAS giữ bytes bất biến. Ghi nhiều store dùng intent, tiến độ và đối soát. UI lấy read model từ dữ liệu đã ghi hoặc trạng thái runtime có nguồn rõ.
- Context là đầu vào có phiên bản và có thể review. Delta lưu nguồn tham chiếu, thay đổi, câu hỏi, bằng chứng và phần đã gửi giữa các lượt. Checkpoint và worktree cục bộ hỗ trợ làm việc trước commit. Git giữ lịch sử code và phần người dùng chủ động công bố.
- Các tài liệu tham chiếu sản phẩm được áp vào quyết định cụ thể ở Mục 6: Orca cho thao tác repo, diff và worktree; VS Code hoặc Anti cho cách điều khiển vùng làm việc; OpenResearch và Open Science cho provenance và thực nghiệm; QuantDinger cho thao tác trên dataset và thử nghiệm. Hợp đồng và layout Custos được xác định trong các mục dưới.

## 2. Backlog triển khai theo phụ thuộc

| ID audit | Trạng thái đối chiếu | Công việc còn lại và điều kiện đóng |
|---|---|---|
| 01 · CAS | Intent bền vững, GC transaction, concurrent publisher/GC, append rollback và reopen đã có test | `put` trước append vẫn được pin qua file-backed DB reopen; lỗi transaction không mất intent, retry commit được. Hai publisher cùng GC giữ bytes cũ/mới và loser intent. Có thể mở lại intent cùng hash/size mà không tăng pin count. Fixture expiry đóng/mở lại DB trước khi chạy reaper. Test tiến trình con thoát ngay trước/sau atomic no-overwrite hard-link publication: trước publish destination vắng và retry được; sau publish snapshot đọc được, retry không ghi đè. |
| 02 · Artifact | Expected version, immutable append, concurrent stale fencing, publication receipt và metadata phái sinh đã nối | Storage regression xác nhận replay cùng publication ID trả đúng version, payload khác bị fence và replay không tăng CAS pin count. Append chặn trùng artifact ID hoặc path qua workspace, kể cả workspace thiếu. Tool publish cấp ID ổn định theo workspace nếu tên đã dùng bên khác. Stage giữ bản đã chọn khi có artifact live mới và bỏ hydration đến muộn. Còn fixture thao tác publish → hydrate → backfill end-to-end có chứng cứ. |
| 03 · Candidate Race | Preflight fail-closed và workspace write lock advisory liên tiến trình đã nối các mutation path của daemon | Hai `WorkspaceWriteCoordinator` độc lập cùng nhận OS file lock; integrated file save, rewind, review apply và daemon writes dùng lock. Oracle chỉ chạy sau run hoàn tất, xác nhận cùng workspace path trước/sau và loại kết quả nếu digest của dirty files/HEAD đổi khi oracle chạy. Unit regression kiểm nội dung đổi. Còn giữ immutable snapshot/lease để chặn thay đổi rồi phục hồi trong cùng oracle window. |
| 04 · Quant sweep | Holdout đã tách khỏi scoring/report và có regression test | Test đổi mạnh toàn bộ bars trong vùng holdout vẫn giữ nguyên kết quả selection, validation, PBO và cost stress. Còn evaluation riêng nhận candidate đã khóa, dataset/split revision và quyền; đối chiếu RPC/tool/UI. |
| 05 · Admission | Replay hiện so sánh caller/method-family/workspace scope cùng payload | HTTP gắn agent principal key ID vào scope; scope mismatch và legacy row thiếu scope bị từ chối. Gateway và MCP chuyển key ID đã xác thực vào admission. Startup giữ command chưa rõ hiệu ứng dưới trạng thái uncertain. Prune chỉ xóa receipt đã hoàn tất và hết hạn. Relay dùng scope mobile như HTTP. Webhook dùng scope gắn với job đã nhận. Còn resolve workspace từ resource và kiểm replay xuyên transport. |
| 06 · Permit | MCP kiểm cả hạn grant và hạn permit khi consume | Chốt record bền vững cho policy allow và grant cho approval. Dùng đúng permit đã được consume trong receipt. Kiểm tra scope, digest, expiry, revoke và consume đồng thời. |
| 07 · Outbox | Đã chặn event trước khi lưu trạng thái; API dispatch có test lỗi ghi receipt; file-backed restart test xác nhận dispatching → uncertain, reconcile idempotent và chặn dispatch lần hai | Còn fault injection riêng cho triage; MCP và sandbox MCP cần chung nhánh dispatch để receipt giữ permit thực thi; Desktop cần báo lỗi theo đúng item và chờ refresh trạng thái trước khi cho thao tác lại; còn luồng đối soát thủ công sau outcome không xác định. |
| 08 · Verify/Ship | Expected HEAD, durable intent/receipt và startup reconciliation đã nối vào Git Ship | SQLite ghi intent trước Git effect; retry và startup trả receipt đã hoàn tất hoặc tìm commit bằng trailer + parent rồi khôi phục receipt/note sau crash. Payload reuse bị fence; intent không đủ chứng cứ vẫn pending. Đối soát tìm trong refs và reflogs cục bộ, từ chối khi có nhiều commit khớp. Còn binding approval/tree pin và đối soát khi cả refs lẫn reflogs mất dấu. |
| 09 · Context | Digest semantic của ContextPack đã được đưa về contract chung | Hai compiler dùng chung `ContextPack::digest_items`; digest version v2 bao phủ source/content/provenance/trust label với length-prefix để tránh nhập nhằng. Model và native ghi digest ở biên adapter cùng attempt ID và trạng thái quan sát được. Còn nối compiler với ContextReceipt đầy đủ và đối chiếu delta. Ghi source/version, thực tế đã gửi và giới hạn quan sát. Kiểm delta khi nguồn thay đổi và handoff giữa runner. |
| 10 · Run Logs | Owner UI rõ ràng; workspace binding đã nối qua Dashboard, Research, Inspector và DownSidebar, daemon kiểm run thuộc workspace trước khi trả waterfall | Canvas smoke xác nhận contract gọi có scope; daemon suite 210/210. Stale response bị bỏ theo run/workspace generation và khi unmount. Còn AbortSignal xuyên Tauri/HTTP, workspace cho các run legacy không có binding, cùng deep-link/reconnect end-to-end. |
| 11 · Usage | TTL riêng, last-good trên lỗi, coalesce refresh và credential fingerprint đã nối | Cache key thay đổi theo generation credentials; API integration test rotate credential rồi gửi hai caller đồng thời và dựng dispatcher mới sau restart, không dùng quota cache cũ. Mọi Usage refresh xác minh lại generation trước khi giữ quota cũ hoặc cache kết quả, fail-closed nếu credential đã đổi. Probe lỗi giữ sample tốt cùng timestamp gốc. API test mới giữ quota probe đang chờ, rotate credential, rồi xác nhận response cũ bị từ chối và cache không gắn sample cũ sang credential mới. |
| 12 · Research handoff | Handoff có ID xác định từ task plan; task metadata là ledger resume | Test chèn lỗi ở item thứ hai: retry tái sử dụng item đầu, tạo phần còn thiếu và hoàn tất proposal. Fixture retry sau khi mở lại Core và Research độc lập. Từ chối plan khác cho proposal đã có task. Mỗi item mới dùng task ID dẫn xuất ổn định từ handoff + item; hai request khởi tạo đồng thời trả cùng task IDs, còn va chạm nội dung bị từ chối. Proposal được snapshot trước khi lập plan, xác minh lại trước dispatch và settle bằng một UPDATE có so sánh toàn bộ nội dung; revision cũ không thể bị đánh dấu hoàn tất, retry cùng revision idempotent. Còn test API inject edit đúng giữa task creation và settle để chứng minh task IDs được trả kèm trạng thái reconcile chính xác. |
| 13 · Corpus/RFT | Curation yêu cầu consent tường minh và record được chọn; session history không tự thu thập | Caller agent không được gọi RPC curate; storage/path/lineage failure không trả giả thành công. Còn lưu consent + provenance manifest đầy đủ, ghim grader/eval revision, đo baseline và kiểm scope ở export. |

**Kiểm chứng lượt hiện tại.** `cargo test --workspace --locked --offline --quiet` đạt 1.712 test, 0 lỗi và 3 test được đánh dấu ignored; test storage nhắm vào Artifact đạt 10/10. `cargo clippy --workspace --all-targets --locked --offline -- -D warnings`, `cargo fmt --all -- --check` và `git diff --check` đều đạt sau các assertion Artifact mới. Test riêng cho proposal revision và API handoff lifecycle cũng đạt. Desktop build và Canvas Smoke đạt 104/104. Ca Research handoff qua hai SQLite file sau reopen; hai request cạnh tranh cùng proposal trả cùng task IDs. Snapshot SQLite qua WAL đã kiểm integrity/foreign keys và cấm ghi đè; injected failure và process-exit trước/sau publish xác nhận destination absence hoặc snapshot recovery, retry/no-overwrite. Artifact storage tests cover replay, no extra pin and workspace ID/path fences, including missing workspace; full publish → hydrate → backfill fixture remains open. Registry test xác nhận disable pack của một runtime không sửa runtime khác, kể cả disable X song song với enable Y khi Y đang khởi tạo inventory và restart Y. Candidate Race revalidates workspace path và digest dirty files/HEAD trước/sau oracle; unit test đổi file và e2e API test pass. Usage kiểm tra credential rotation, request đồng thời, dispatcher mới sau restart và probe đang chờ khi credential bị xoay; response cũ bị chặn. Outbox có regression ghi receipt lỗi qua RPC triage và restart. Các kết quả này xác nhận diff hiện tại, các điều kiện còn lại vẫn được giữ trong từng hàng.

### 2.1 Trình tự thi công A–F

Dùng [bằng chứng rà source hiện tại](#10-đối-chiếu-source-và-bằng-chứng) để chọn entrypoint, caller và phạm vi migration. Các lát cắt độc lập có thể triển khai song song. Điều kiện ghép luồng đầy đủ nằm trong cột điểm bàn giao.

| Lát cắt | Chủ sở hữu và phụ thuộc | Điểm bàn giao |
|---|---|---|
| A · Ledger theo caller | Daemon ingress + Storage command ledger. Kiểm HTTP, TCP/stdio, relay, Gateway/MCP và webhook riêng. | Ma trận ingress x identity x workspace. Cùng owner retry qua hai transport khi hợp lệ; replay ngoài binding bị từ chối. Legacy và pending effect có đường đối soát, không mất dấu khi prune. |
| B · Bytes → Version → Stage | Storage CAS + artifact repository; daemon publish/save; Desktop Stage. | Sau race GC, hai publish, stale save và A→B hydration, version đã nhận receipt vẫn đọc đúng bytes, metadata phái sinh có provenance đúng. Research figure là fixture giao diện đầu tiên. |
| C · Quyền và hiệu ứng | Engine Authority + daemon Assistant dispatch/triage + Storage. | Receipt gắn permit thực. Lỗi DB trước claim không gọi adapter. Lỗi DB sau effect giữ trạng thái chờ đối soát trên cả main và triage. |
| D · Candidate → Ship | Engine runtime + workspace ownership + Git adapter + CLI, dùng contract A/B/C. | Pilot hai worktree, oracle ghim tree, ref đổi phải reverify, phục hồi sau cập nhật ref và thiếu note/receipt. |
| E · Context và read models | Engine, model/harness adapters, daemon telemetry/providers, xong hDesktop. | Delta/receipt cho một lane mỗi loại; panel chỉ đọc đúng workspace/run; quota phân biệt sample và probe theo generation; UI test late response và đổi phiên. |
| F · Vòng lặp domain | Research handoff, Quant trial/evaluation, Copilot draft/receipt và corpus. | Mỗi domain có một lát cắt giữ provenance, không lặp effect/task sau restart. Corpus local eval có manifest và consent. |

**Ưu tiên G0 và G1 ở Mục 2.4 trước khi phát hành A–F.** B có một patch UI riêng cho stale hydration dùng contract hiện có, sau đó mới thêm expected version và canonical lineage. Với E, đo số lần đọc log và chi phí snapshot hiện tại trước khi chọn cursor paging hoặc streaming. Không cần thay toàn bộ desktop shell để sửa binding.

**Nghiệm thu theo CI thực tế.** Bổ sung `validate-packs`, Rust all-targets check/Clippy và các script Desktop/UI tương ứng vào baseline khi triển khai. Đụng Mobile thì chạy group typecheck, lint, build và smoke Mobile. Đụng Website thì chạy build/verify của Website. Ghi kết quả riêng cho fixture cục bộ, thiết bị thật và điểm tích hợp cần dữ liệu hoặc dịch vụ bên ngoài.

### 2.2 Quy trình giao từng patch

1. Ghi ID backlog, entrypoint thật, owner, caller phụ thuộc và invariant cần giữ. Làm rõ dữ liệu legacy, nguồn identity và hành vi khi đọc hoặc ghi thất bại.
2. Chốt thay đổi nhỏ có đường đi hoàn chỉnh từ caller tới dữ liệu và read model. Khi đổi wire hoặc schema, ghi rõ khả năng đọc revision trước, cách nhận diện dữ liệu chưa migrate, điều kiện bật đường mới và bước khôi phục.
3. Gắn fixture cho hành vi đúng và lỗi của lát cắt. Với đường có ghi nhiều store hoặc effect ngoài, kiểm tại ranh giới commit/restart trước khi đánh dấu xong. Với Desktop, kiểm cả payload muộn, mở lại tab và binding của deep link.
4. Chạy gate theo bề mặt bị tác động. Ghi revision đã kiểm, lệnh và kết quả. Trước khi chốt toàn bộ, chạy lại nhóm CI thực tế trên cùng revision. Cập nhật kết quả ngay cạnh ID backlog và bằng chứng ở Mục 10.

### 2.3 Fixture có sẵn để mở rộng

| Lát cắt | Điểm bắt đầu | Trường hợp cần thêm |
|---|---|---|
| A | [Command admission API](../../apps/daemon/src/api/tests/workspaces/commands_and_outbox.rs#L58) | Actual caller binding và retention qua restart |
| B | [Append transaction](../../platform/storage/src/repositories/artifact_versions.rs#L503), [artifact reads](../../apps/daemon/src/api/tests/shared_capabilities.rs#L447) | CAS cạnh tranh với GC, canonical lineage, expected version và response A→B trong Stage |
| C | [Receipt write failure](../../apps/daemon/src/api/tests/assistant.rs#L502) | Cùng lỗi ở triage và kiểm đối soát |
| D | [Candidate Race end-to-end](../../apps/daemon/src/api/tests/workspaces/races.rs#L77) | Lease/revoke, verified snapshot và Ship repair |
| E | [Canvas smoke](../../tests/desktop/canvas-smoke.mjs#L63), [out-of-order workspace refresh](../../tests/desktop/canvas-smoke.mjs#L1056) | Run Logs theo workspace, cache theo credential và context parity |
| F | [Quant validation sweep](../../workbenches/quant/src/services/sweep.rs#L327), [Research handoff lifecycle](../../apps/daemon/src/api/tests/research/notebooks_and_reviews.rs#L14) | Giữ output validation khi holdout đổi và resume batch khi dừng giữa chừng |

### 2.4 Điều kiện trước khi phát hành

**Thứ tự ưu tiên.** Chặn nguy cơ mất dữ liệu khi nâng cấp trước, cô lập lỗi lifecycle để có kết quả kiểm thử đáng tin, sau đó khóa hợp đồng caller và version. Giữ nguyên ID 01–13 cho các tính năng. G0 và G1 là điều kiện phát hành chung. Có thể viết test A, B và sửa hydrate độc lập trong lúc xử lý G0, G1. Chỉ cho phép chuyển dữ liệu thật sau khi diễn tập khôi phục thành công.

| Patch | Nơi thay đổi trước | Bàn giao có thể kiểm chứng |
|---|---|---|
| G0a · Giữ nguồn | Storage và builder Quant/Research | Bỏ việc tự xóa bảng nguồn sau copy. Trả lỗi có tên miền, bảng và bước, che nội dung record. Chặn công bố repo chưa sẵn sàng. Thử DDL lỗi, DB chỉ đọc và lần mở thứ hai sau crash. |
| G0b · Chuyển và đối soát | Migration hiện có của từng miền, writer Storage | Ánh xạ cột theo revision. Kiểm khóa, nội dung và liên kết qua từng bước bên dưới. Thử bản trống, bản cũ, đích một phần, xung đột và restart hai lần. |
| G0c · Bật lại | Daemon builder, inventory và client | Chỉ bật ghi sau khi kiểm tra đạt. Thử phục hồi bản sao trên profile tạm, kiểm dữ liệu qua API thật, khả năng tiếp tục công việc và khả năng tắt riêng miền lỗi. |
| G1a · Tái hiện | Engine registry, tests daemon | Ghi ID module trước và sau từng thay đổi, profile, test và thời điểm chụp danh sách. Dùng barrier điều khiển hai dispatcher cùng tiến trình. So sánh chạy đơn, cặp và cả suite. |
| G1b · Cô lập | Daemon composition, package management, fixture | Dùng danh sách module biên dịch làm nguồn tạo registry cho từng runtime. Trạng thái bật/tắt và repo gắn với profile. Disable tại X không đổi manifest, quyền hoặc job tại Y. |
| A1 · Phân loại | Protocol, Desktop native/UI, Mobile | Khóa bảng hành vi RPC bằng test dùng chung. Ghi rõ cách xử lý khi mất phản hồi từng loại thao tác. |
| A2 · Admission | Daemon, Storage, ingress | Áp dụng 05 sau A1. Tái hiện retry xuyên transport, replay sau khi đổi quyền, pending đã có effect và dữ liệu legacy. |
| B1 → B2 → B3 | Stage → CAS và GC → append và client | B1 khóa kết quả về muộn. B2 kiểm pin sống qua GC. B3 ghim expected version và cùng một receipt khi retry qua A2. |

#### G0 · Nâng cấp dữ liệu không bỏ sót hàng

**Tiến độ G0.** Startup giữ nguồn và xác minh các hàng trong transaction của DB đích trước khi ghi dấu hoàn tất. Nếu có xung đột thì rollback và báo lỗi trước khi builder gắn repo. Lần mở sau thử lại kể cả khi file đích tồn tại. Quant cũ thiếu task ID giữ trạng thái chưa xác định chủ sở hữu. `DbConnection::backup_to_file` nay dùng SQLite online backup cho từng DB, kiểm integrity/foreign keys và publish file đã xác minh theo kiểu không ghi đè; test bao gồm dữ liệu còn trong WAL cùng lỗi inject trước/sau atomic publish. Lỗi trước publish không để lại destination; lỗi sau publish giữ snapshot hợp lệ và retry không ghi đè. Đây chưa phải process-kill thực tế. Còn cần phối hợp khoảng dừng ghi và snapshot mọi DB của profile, restore/reopen profile tạm qua API, inventory degraded, process-kill và ma trận các revision đã phát hành.

1. **Kiểm kê trước ghi.** Đọc schema và khóa thực ở Core lẫn file miền, kể cả khi file đích đã tồn tại. Phân biệt cài mới, chỉ có legacy, đang chuyển, đã khớp và xung đột. Dùng danh sách bảng thuộc từng revision. Bảng thiếu ngoài dự kiến phải dừng. Tạm chặn ghi liên quan qua owner hiện có trước khi chụp dữ liệu.
2. **Khôi phục được trước khi chuyển.** Chụp từng DB ở cùng khoảng ngừng ghi bằng cơ chế sao lưu SQLite phù hợp, mở thử bản sao, kiểm integrity và quan hệ. Giữ bản gốc cùng revision ứng dụng. Không sao chép riêng file chính khi WAL còn dữ liệu. Xem [SQLite Online Backup](https://www.sqlite.org/backup.html).
3. **Sao chép có kiểm tra.** Dùng transaction của writer đích. Chọn cột tường minh, chuyển bảng cha trước bảng con. Với Quant cũ thiếu task, giữ quy ước chủ sở hữu chưa xác định của migration 0044. Không tự gán vị thế cho task hiện tại. Với Research kiểm nguồn → passage → claim/link và recipe → execution → proposal. Khóa trùng cùng nội dung cho phép tiếp tục. Khóa trùng khác nội dung giữ hai bản để xử lý.
4. **Xác minh rồi mới chuyển quyền ghi.** Đối chiếu từng khóa nguồn và giá trị sau chuyển đổi, tổng số theo nhóm, khóa ngoại và bản ghi đích phát sinh độc lập. Kiểm lại sau khi đóng và mở file. Dùng tiến độ migration hiện có nếu phù hợp, nếu thiếu thì xác định lại từ dữ liệu hai phía mỗi lần mở. Việc file tồn tại chưa đủ để kết luận đã xong.
5. **Phục hồi.** Ngắt sau tạo file, giữa hai bảng, sau commit đích và trước khi công bố repo. Chạy lại phải hội tụ, không nhân đôi hoặc làm mất dữ liệu. Trước khi nhận ghi mới có thể phục hồi đồng bộ từ bản sao. Sau khi nhận ghi mới phải dừng ghi, lưu phần chênh và đối soát trước khi lùi phiên bản. Tách dọn nguồn khỏi startup, chỉ xét sau thời hạn khôi phục và phê duyệt riêng.

[SQLite ATTACH](https://www.sqlite.org/lang_attach.html) giới hạn tính nguyên tử khi WAL ghi nhiều file. [SQLite ON CONFLICT](https://www.sqlite.org/lang_conflict.html) giải thích trường hợp IGNORE bỏ qua hàng mà câu lệnh vẫn thành công. Áp dụng cùng nguyên tắc phục hồi theo từng store cho Research handoff ở 12.

#### G1 · Khả năng sử dụng workbench

Disable và uninstall chỉ gỡ pack khỏi runtime hiện tại. Catalog module biên dịch vẫn dùng được để khởi tạo runtime khác. Engine unit test và API barrier test xác nhận disable tại dispatcher/profile X không làm Quant biến mất khỏi Y khi Y đang tải inventory; dispatcher Y dựng registry từ inventory thật và sau khi mở lại SQLite vẫn giữ Quant cùng manifest, roles, jobs, required capabilities và tool declarations. Còn đối chiếu repository, quyền/grants thực tế giữa hai profile và lỗi khởi tạo.

Tách rõ module có trong bản build, pack được bật tại profile, repo khởi tạo thành công và capability thực sự sẵn sàng. Kiểm theo thứ tự này khi lập catalog, nhận RPC, cấp tool và hiển thị UI. Với phiên đang chạy, chặn nhận việc mới khi disable, hoàn tất hoặc hủy việc đang giữ tài nguyên theo policy, rồi mới nhả repo. Enable lại phải dựng đúng một tập handler và subscription. Giữ alias engineering/coding và copilot/assistant nhất quán.

- Trước tiên thêm test đối chứng snapshot khi Quant tắt tại X trong lúc Y đang khởi tạo. Kiểm cả chiều Y khởi tạo có làm X thấy Quant trở lại hay không. Khóa test chỉ dùng để chẩn đoán, giữ nguyên assertion bốn pack trên cấu hình full.
- Kiểm lite có Assistant, từng cluster chuyên biệt có thêm miền tương ứng, full có cả bốn khi mọi pack mặc định được bật. So sánh tập ID, job, tool và lý do degraded. Kiểm lần lượt cài mới, restart, disable/enable và lỗi schema. Không dựa vào số lượng manifest đơn thuần.

#### A1 · Một quyết định retry xuyên transport

**Tiến độ A1 và B1.** Desktop từ chối retry Terminal write khi mất kết nối, kể cả khi request chứa command ID. Protocol đồng bộ hai RPC đọc đã phát hiện. Stage bỏ kết quả tải đến muộn sau khi đổi lựa chọn hoặc đóng khung. Còn cần test tương tác end-to-end, đồng bộ chính sách Mobile và xác nhận một ngân sách retry chung qua native và HTTP.

| Loại thao tác | Quy tắc thực thi và kiểm thử |
|---|---|
| Đọc dữ liệu | Xác nhận handler không ghi nghiệp vụ. Khai báo tường minh hai RPC lệch ở Mục 10. Kiểm đọc lặp không tạo row ledger. Chọn retry riêng với truy vấn mạng có chi phí. |
| Ghi có ledger | Tạo một command ID hợp lệ trước lần gửi đầu, giữ nguyên qua reconnect, thay request ID khi cần. Kiểm method, digest, principal, workspace và quyền hiện hành. Nếu mất kết quả sau effect, đối soát trước khi cho thực thi lại. |
| Stream tương tác | Terminal write đang đi ngoài ledger. Cấm tự gửi lại input khi không biết kết quả, kể cả khi payload vô tình có command ID. Resize dùng kích thước mới nhất, bỏ phản hồi phiên cũ. |
| Phương thức chưa biết hoặc chưa cài | Server quyết định khả năng gọi. Client dừng retry tự động, báo rõ thiếu capability hoặc phiên bản. Không suy quyền Mobile từ việc một tên RPC khớp hậu tố. |

Dùng MethodSpec và test contract hiện có làm chuẩn. Đối chiếu từng phương thức của client với kết quả thực của hàm Rust và chính sách tương ứng trên TypeScript. Ghi ngoại lệ có lý do. Đo số lần gọi từ thao tác UI qua native reconnect và HTTP fallback. Đặt ngân sách thử lại chung, phân biệt lỗi nghiệp vụ với mất transport. Một hiệu ứng chỉ có một receipt hợp lệ. Đừng dùng sự hiện diện của khóa JSON làm bằng chứng đã vào ledger.

### 2.5 Ghép luồng và phát hành

| Luồng | Điều kiện ghép | Tín hiệu phải dừng hoặc thu hẹp rollout |
|---|---|---|
| C · Permit, Outbox | Sau A2, thực hiện consume đúng permit, claim trước gọi, settle rồi mới phát event. Dùng chung quy tắc cho main và triage. | Không đối chiếu được effect thì giữ pending, khóa gửi lại, cho phép tra cứu theo ID. |
| D · Coding | Sau B3 và C, tách lease → snapshot → oracle → cập nhật ref có điều kiện → note/receipt. | Ref hoặc tree đổi thì dừng Ship, giữ candidate. Sau khi cập nhật ref chỉ sửa phần còn thiếu theo intent. |
| E · Context, log, quota | Có thể đo độc lập. Ghép context với version B3, read model với scope A2. Kiểm khi chuyển workspace và đổi tài khoản trong lúc reconnect. | Khi không chứng minh được binding thì bỏ mẫu, xóa dữ liệu sai scope khỏi view và tải lại snapshot đúng. |
| F · Bốn miền | G0/G1 đạt trước khi ghi store miền. Research dùng B3 và A2, Quant khóa split trước evaluation, Assistant cần C, Coding cần D. Cuối cùng mới xét 13. | Dừng riêng miền hỏng. Giữ artifact đã xác minh và lịch sử. Không xuất corpus khi thiếu consent hoặc không tái lập được grader. |

Chạy trên profile tạm mới, profile nâng cấp từ fixture cũ, rồi profile có nhiều workspace với hai client đồng thời. Ghi build, feature, revision dữ liệu, điều kiện lỗi, hành vi mong đợi, kết quả sau restart và kiểm tra rollback cho từng lần. Chỉ mở rộng khi không còn sai scope, mất hàng, effect lặp hoặc receipt trỏ sai version trong ma trận đã chạy. Lỗi không ổn định phải có test tái hiện và bản sửa được kiểm lại.

## 3. Desktop và tương tác

| Khu vực | Hợp đồng |
|---|---|
| Top bar | Giữ Back/Forward, tên ngữ cảnh hiện tại và kính lúp. Cụm nút bên phải theo thứ tự đóng/mở Trái → Dưới → Phải, kế bên là chuông. Hover, tooltip, focus và trạng thái bật dùng cùng token. |
| Sidebar trái | Điều hướng project, workspace, checkout, session và mục gần đây. Team là nơi quản lý Boss & Bots, phân công và bàn giao. Project tree điều hướng checkout, Files chi tiết thuộc sidebar phải. |
| Canvas | Mỗi tab mở một đối tượng làm việc. Conversation mở theo session. Terminal chỉ hiển thị PTY với tên phiên, đường dẫn và thao tác cần thiết. File, Diff, Notebook, Draft, Tearsheet và Artifact có view theo loại dữ liệu. Gộp hoặc dọn mục mở trùng và các tab không có use case rõ. |
| Sidebar phải | Nằm trong layout, mở và resize làm Canvas đổi kích thước. Files dùng chung cho cả bốn workbench khi có quyền và workspace. Các tab còn lại phụ thuộc resource đã chọn. Mở file, diff hoặc artifact lớn vào Canvas, giữ selection của sidebar. |
| Panel dưới | Run Logs kỹ thuật cho một run. Chọn từ Run Inspector hoặc deep link, hỗ trợ follow/pause, lọc, copy và mở Supervision. Supervision sở hữu queue, history, waterfall và mục cần người dùng xử lý. |
| Status bar | Usage bên trái và tài nguyên bên phải. Gom nhiều account/provider qua popover, ưu tiên số đo có nguồn, phạm vi và độ mới. Gắn nhãn GPU của thiết bị khi đó là số đo toàn thiết bị, hiển thị unavailable nếu thiếu số đo riêng của Custos. CPU và RSS ghi phạm vi process. Bỏ Idle khỏi chrome khi không có hành động tương ứng. |
| Thông báo | Các sự kiện như job hoàn tất, cần phê duyệt, lỗi cần xử lý và bản cập nhật thực sự có sẵn. Dedupe theo entity/revision, read/unread theo profile, deep link dẫn về owner. Giữ lịch sử và điều hướng; thao tác quyền thực hiện tại bề mặt sở hữu. |

- Chuột và bàn phím dùng chung command registry. Click chọn/preview, double click hoặc Pin giữ tab, middle click đóng qua dirty guard. Chuột phải lấy lệnh từ target và capability: Open, Open beside, Copy link/path, Reveal, Ask Why, Run Logs khi phù hợp. Menu mở được từ bàn phím, Escape đóng và trả focus. Drag và resize luôn có thao tác tương đương bằng bàn phím.
- Light và Dark dùng cùng token theo vai trò. Dùng vạch chia cho layout, dành elevation cho overlay. Kiểm typography Sans/Mono, icon, focus, selection, disabled, error và contrast tại kích thước hẹp. Một pane giữ mỗi nguồn trạng thái và một header. Điều khiển loading, empty, stale, partial, offline và error qua read model rõ ràng.
- Nghiệm thu bằng kịch bản thực với bốn workbench, hai workspace, response đổi thứ tự, restart layout, back/forward, dirty draft, split/resize và 5–6 account Usage. Kiểm cả sáng và tối. Desktop build và canvas smoke bổ sung cho thao tác native.

## 4. Lõi riêng và công việc của các workbench

| Workbench | Dữ liệu và luồng nghiệm thu | Sidebar phải |
|---|---|---|
| Coding | Task → change proposal → candidate worktree → Diff Artifact → test evidence → Verify → Ship. Review anchor giữ snapshot/hunk. Tạo lại evidence khi base đổi. | Files, Changes, Evidence, PR/CI khi có kết nối. |
| Research | Study → Source revision/Passage → Claim → Recipe/Attempt → Synthesis. Freeze input, seed, cấu hình và metrics theo attempt. Handoff tạo Task có provenance và resume. | Files, Sources, Inputs hoặc Claims theo đối tượng. |
| Quant | Strategy revision + PIT dataset + split plan → trial → tearsheet → candidate lock → holdout có quyền → risk verdict. Tái lập từ input và giả định đã ghim. | Files, dataset version, experiment config hoặc risk. |
| Copilot | Conversation → Draft/Document version → review payload → Outbox → receipt. Chỉnh sửa có expected version, quyền và payload chính xác trước dispatch. | Files, attachments, draft details hoặc receipt theo đối tượng. |

## 5. Điều kiện hoàn tất

- Mỗi mục backlog có thay đổi qua entrypoint thật, bằng chứng dương tính và trường hợp lỗi theo tiêu chí. Với migration hoặc schema, ghi đường đọc legacy, dữ liệu cần backfill và cách khôi phục.
- Chạy Rust workspace suite, boundary gate, formatting, diff check, Desktop build và canvas smoke trên cùng revision cuối. Nghiệm thu riêng các đường native, Mobile pairing, nhà cung cấp, broker hoặc compute khi chúng thuộc phạm vi và có môi trường tương ứng.
- Đo theo baseline trên cùng fixture: tỷ lệ đạt criteria, thời gian tới artifact dùng được, số lượt sửa của người dùng, token đã gửi trên kết quả được chấp nhận, độ chính xác của citation/version và khả năng resume. Ghi giới hạn quan sát khi harness tự quản context.
- Cập nhật trạng thái tại Mục 2 và Mục 10 sau khi kiểm chứng. Việc mới chỉ có patch hoặc đã qua một test hẹp vẫn phải giữ điều kiện nghiệm thu còn thiếu.

## 6. Đối chiếu sản phẩm và quyết định áp dụng

| Nguồn | Khả năng quan sát được | Quyết định cho Custos và bài kiểm |
|---|---|---|
| [Orca Worktrees](https://orca.dev/docs/model/worktrees), [File Explorer](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/editing/file-explorer.mdx) | Files nằm bên phải workspace; worktree có checkout, terminal và diff đối chiếu với ref khởi tạo. Drag/drop có đích cụ thể, gồm đúng pane terminal. | Hồ sơ lệnh mang cả target và binding vật lý. Context menu trên file của checkout A vẫn mở A khi focus đang ở B. Drag/drop kiểm capability ở đích. Dùng chung Files cho bốn miền và giữ review diff ở Canvas. |
| [Codex Worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees), [Cursor Agent](https://cursor.com/blog/agent-best-practices) | Chạy song song với Git worktree, review ở luồng source control. | Handoff Local ↔ Worktree có preview trạng thái đích và diff đang chuyển. Test dirty đích, untracked files, hai ứng viên cùng base và base đổi. Giữ port/build output theo candidate vì các checkout vẫn có tài nguyên dùng chung. |
| [VS Code Layout](https://code.visualstudio.com/docs/configure/custom-layout), [JupyterLab Interface](https://jupyterlab.readthedocs.io/en/v4.5.x/user/interface.html) | Controls vùng độc lập, editor groups và bố cục có thể lưu. Context menu gắn vào đối tượng tương tác. | Giữ ba toggle ở thanh trên theo thứ tự đã chốt. Layout chỉ lưu geometry, focus, preview/pin và resource keys. Test toggle khi cửa sổ hẹp, restore sau restart, menu chuột phải trên tab không focus và tải nội dung từ từ. |
| [Antigravity Agent](https://antigravity.google/docs/agent/), [Walkthrough](https://antigravity.google/docs/walkthrough/?app=antigravity) | Agent trao đổi bằng task và artifact, walkthrough có thể gắn ảnh hoặc video để review. | Conversation trỏ sang artifact bằng ID/version. Stage render preview, diff và evidence ở cùng binding. Chuông điều hướng đúng item. Bài kiểm mở lại một kết quả từ thông báo sau khi đổi workspace và sau khi một version mới xuất hiện. |
| [MLflow Tracking](https://mlflow.org/docs/latest/tracking/index.html), [MLflow Datasets](https://mlflow.org/docs/latest/dataset/) | Run theo dõi parameters, code version, metrics, datasets và output artifacts. | Research dùng Attempt manifest có input, recipe, môi trường, seed, metric schema, outputs và coverage. Chỉ so sánh nhóm tương thích hoặc yêu cầu xác nhận khác biệt. Study thay phiên bản nguồn thì claim và synthesis liên quan cần thể hiện trạng thái lỗi thời. |
| [QuantConnect Optimization](https://www.quantconnect.com/docs/v2/cloud-platform/optimization/getting-started) | Khuyến cáo đánh giá ngoài mẫu vì tối ưu tham số có thể khớp quá sát lịch sử. | Custos đặt khóa trong service. Holdout nằm ngoài input và context của sweep. Evaluation dùng candidate, dataset và split đã ghim kèm approval. Khóa lại usage count theo study family và tách trạng thái validation, holdout, shadow và live. |
| [WAI Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), [WAI Window Splitter](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/) | Tab có focus, trạng thái chọn và quan hệ với panel. Separator điều chỉnh được bằng bàn phím. | Mũi tên di chuyển focus trong tablist, Enter/Space kích hoạt tab tải chậm. Resize có separator focusable và tên vùng. Kiểm Escape trả focus, focus sau đóng tab và điều khiển layout khi dùng bàn phím. |

Đối chiếu thêm các checkout cục bộ tại [Orca](/Users/mac/Project/AgentHub/orca/src/renderer/src), [OpenResearch](/Users/mac/Project/AgentHub/OpenResearch/README.md), [open-science](/Users/mac/Project/AgentHub/open-science/README.md) và [QuantDinger](/Users/mac/Project/AgentHub/QuantDinger/README.md). OpenResearch mô tả experiment lưu cục bộ. open-science liên kết artifact với code, input và run. QuantDinger phân tách strategy, backtest, paper/live và risk. Dùng chúng để đặt đường mở từ kết quả về Inputs và Evidence, và giữ quyền thực thi ở domain owner. Phần đối chiếu checkout này dùng README và điểm vào liên quan, chưa phải nghiệm thu từng tương tác của các ứng dụng tham chiếu.

## 7. Chi tiết thi công bổ sung từ Master Handoff

### 7.1 Quyền, dữ liệu, verifier

- Xác định một owner cho typed Evidence sau migration 0069. Mỗi verdict chỉ rõ run, artifact version, criterion, evidence kind, verifier revision, outcome và coverage. CLI phân biệt kiểm trailer với kiểm bundle và xác minh chữ ký theo định dạng đã chọn. Agent có thể chuẩn bị proposal. Approval, Ship và truy cập holdout qua giao diện người dùng đi qua capability và quyền riêng tại daemon. Giữ error code, hướng khắc phục và correlation ID qua typed facade.
- Dùng ba thời điểm commit rõ ràng cho mutation có hiệu ứng: admission, claim kèm permit/intent, rồi settlement. Khi ghi settlement thất bại, giữ entry ở trạng thái đang bị chặn retry và trả kết quả cần đối soát. Recovery chuyển trạng thái khi ghi được bằng chứng bền vững. Kiểm qua SQLite thật ở các điểm failure injection.
- Bảo vệ input kiểm chứng và cấu hình CI/runner. Pilot chốt Base Test Manifest và chạy verifier trên snapshot của candidate. Fixture gồm test inline, config, lockfile, generated output và checkout có con trỏ Git. Kiểm materialization và cache/port tách riêng trên hệ điều hành hỗ trợ. Kết quả phân biệt pass, fail, skipped, missing và not_run. Đánh dấu provenance khi evidence chỉ có coverage một phần.
- Khóa các ranh giới tĩnh bằng xtask và kiểm behavioral invariant bằng integration test. Tĩnh gồm dependency production của Contracts và chiều phụ thuộc crate. Runtime gồm single writer của Core, replay, authority, effect settlement và binding của Evidence. Kiểm gates trên checkout sạch sau migration từ fixture cũ.

### 7.2 Context, checkpoint và handoff

- Compiler resolve quyền, ghim revision, chọn refs, dedupe, áp budget, kiểm egress rồi ghi receipt. Policy pin có version. Nội dung repo, tool output và log giữ trust label riêng. Nội dung dài lưu thành ref có preview UTF-8, số byte/token và provenance. Mốc 8 KiB và 400 token từ spec là giá trị khởi điểm để đo.
- Sidecar riêng của provider lưu tách khỏi transcript dùng chung. Chỉ chuyển tiếp theo quy tắc adapter và đúng phiên; khi đổi provider hoặc harness, chỉ chuyển bản chiếu context dùng chung với mức quan sát thực tế. Nối policy egress và công cụ quét sẵn có tại điểm gửi ra ngoài. Kiểm prompt, artifact/export và nguồn được phép dùng bằng fixture.
- Dùng một host cho selection code, claim, figure, metric, draft và artifact span. Use selection ghim ref vào composer. Ask Why mở subthread theo ref. Continue from here tạo nhánh hội thoại từ turn đã chọn. Queue Note giao ở ranh giới turn và có trạng thái queued/delivered/rejected.
- Checkpoint ghi tại các mốc có ý nghĩa, lọc file ignored và generated, có giới hạn dung lượng và ref pin. Revert file cho xem preview, đối chiếu revision hiện tại, tạo checkpoint trước khi ghi và giữ thay đổi nằm ngoài phạm vi. Fork hội thoại chỉ tạo tip mới. External effects vẫn theo receipt và quy trình đối soát riêng.
- Giữ ba dạng Git projection trong thiết kế đích: mốc làm việc theo turn, mốc nghiên cứu đã freeze và commit bàn giao. Tích hợp tree mới tạo verification subject mới khi base đổi. Dùng điều kiện expected old tip khi cập nhật ref. Ghi một intent đủ để đối soát commit và receipt sau restart.

### 7.3 Kịch bản nghiệm thu xuyên sản phẩm

1. Tạo một Task Coding và hai ứng viên trong hai worktree thật, ở repo chưa cấu hình remote. Chạy phép kiểm trên từng candidate và tạo hai Diff Artifact có version. Chọn một hunk để Ask Why rồi đổi workspace và mở lại đúng evidence.
2. Chọn candidate và Verify đúng tree. Mô phỏng ref đích đổi sau khi review, thực hiện xác minh lại nếu tích hợp thành công. Mô phỏng thiếu receipt sau thao tác Git rồi khôi phục bằng intent. Đọc bundle từ checkout khác.
3. Freeze một Research Attempt rồi làm lỗi giữa handoff batch. Restart và kiểm mỗi task chỉ tạo một lần. Chạy Quant sweep với holdout thay đổi và đối chiếu output validation đã chuẩn hóa. Chạy vòng draft → approve → receipt và thử lỗi settlement trước khi kiểm UI.
4. Lặp luồng điều hướng trên Light/Dark, cửa sổ hẹp/rộng và bằng bàn phím. Mở đúng run từ Supervision, đổi checkout trong khi log stream đang phát, kiểm stale quota khi một trong sáu account lỗi hoặc đổi credential. Ghi thao tác và version dùng để kiểm.

**Rà lại các giả định từ Master Handoff trước khi giao patch.** Audit hiện ghi SweepService đã loại holdout khỏi scoring và DTO. Mục 04 cần hồi quy trên source và fixtures hiện tại trước khi sửa lại logic sweep. HTTP đã ghi nhãn scope, còn hiệu lực so sánh scope khi replay là phần mở của mục 05. Cổng ghép nhánh yêu cầu các dependency bắt buộc đạt nghiệm thu; các hạng mục độc lập có thể phát triển và kiểm tra riêng. Chuẩn đóng mục vẫn theo bảng 01–13.

## 8. Chuẩn Workbench và Artifact

OpenScience minh họa việc mở figure cạnh script sinh ra nó và các file đầu vào. OpenResearch lưu bản ghi từng experiment cùng logs, code và artifact để agent có thể tiếp tục từ lần chạy trước. Custos áp dụng hai hành vi này qua Stage, sidebar phải và Run Inspector hiện có. [OpenScience README](/Users/mac/Project/AgentHub/open-science/README.md#L113) · [OpenResearch README](/Users/mac/Project/AgentHub/OpenResearch/README.md#L90)

### 8.1 Khung làm việc chung

| Vùng | Trách nhiệm và hành vi |
|---|---|
| Sidebar trái | Chọn project, checkout và session. Mở lại mục gần đây với đúng binding. Team và Supervision là các điểm điều hướng riêng cho phân công và vận hành. |
| Canvas | Mở đối tượng chính qua renderer của loại dữ liệu. Renderer dùng chung header hiển thị tên, version và trạng thái cần thiết. Nội dung dài, diff, notebook, figure và tài liệu đọc trong Canvas. Cho phép mở cạnh Chat hoặc mở cạnh một artifact khác. |
| Sidebar phải | Hai điểm mở chung là Files và ngữ cảnh của đối tượng đang chọn. Files bám checkout và capability. Ngữ cảnh chứa đầu vào, nguồn, lịch sử phiên bản hoặc bằng chứng có ý nghĩa với đối tượng. Chọn một nguồn tại đây có thể mở tài nguyên lớn ở Canvas. |
| Panel dưới | Hiển thị log kỹ thuật của đúng run đang được xem. Link tới run và mốc log liên quan từ artifact. Terminal mở thành tab PTY trong Canvas. |

| Workbench | Đối tượng chính trong Canvas | Ngữ cảnh bên phải |
|---|---|---|
| Coding | File, Diff Artifact, Review, Terminal | Files, Changes, base/candidate tree, bằng chứng test theo đúng diff |
| Research | Paper, Notebook, Figure, Compare Attempts, Synthesis | Files, nguồn và passage, recipe, inputs, metrics hoặc provenance của figure |
| Quant | Dataset, Strategy, Tearsheet, Compare Trials | Files, dataset/split revision, tham số, giả định, phạm vi validation hoặc evaluation |
| Copilot | Conversation, Draft, Document, Receipt detail | Files, nguồn đã dùng, lịch sử chỉnh sửa, payload đang review hoặc receipt tương ứng |

Workbench đăng ký loại đối tượng, renderer, lệnh được phép và các công cụ bên phải qua registry hiện có. Shell quản lý tab, split, focus, resize và menu. Workbench quản lý semantics nội dung. Không tạo thêm thanh tab ngang bên trong pane chỉ để lặp điều hướng của Canvas. Tabs tải chậm kích hoạt có chủ đích và giữ focus khi mở, đóng hoặc chuyển panel.

### 8.2 Hợp đồng Artifact

- **Định danh.** Link chuẩn mang artifact ID và version cụ thể. Backend kiểm workspace và quyền dựa trên record. Path và tên là dữ liệu hiển thị. Khi có version mới, viewer báo phiên bản mới và cho người dùng mở hoặc so sánh. Link cũ tiếp tục mở đúng phiên bản.
- **Nguồn gốc.** Mỗi phiên bản mang kind, producer và liên kết input đã biết. Kết quả của run trỏ đúng Task/Run hoặc Attempt. Figure trỏ recipe/script, dataset và thông số nếu hệ thống thu được. Import thủ công ghi nguồn import, phần thiếu hiện rõ. Một lần chạy chỉ được gọi là có thể tái lập khi có đủ input, recipe và môi trường theo tiêu chí của miền.
- **Vòng đời.** Tách trạng thái phiên bản, kết quả Verify và tình trạng đồng bộ bytes. Ghi version mới khi chỉnh sửa nội dung, dùng expected version với bản đang sửa. Task acceptance và approval có binding cấp use case. Một phiên bản mới không thừa hưởng verdict cũ nếu subject thay đổi.
- **Hiển thị.** Dùng một Stage host và các renderer theo kind. Cung cấp Preview, Compare, Open Source, Open Run và Use as Context khi phù hợp. Export có preview dữ liệu sẽ công bố. Artifact thực thi được dùng capability và môi trường render hiện có. Khi thiếu renderer, dùng preview an toàn và metadata theo quyền.
- **Lưu trữ.** Metadata, lineage và pin dùng transaction theo owner. CAS giữ bytes đầu vào/đầu ra khi cần đọc lại chính xác. Bàn giao miền dùng ID/version và provenance. Git xuất phần đã chọn theo chuẩn từng workbench trong mục 7.2.

### 8.3 Bài nghiệm thu chuẩn

1. **Research pilot.** Từ notebook hoặc run cục bộ tạo một figure. Mở figure cạnh Chat, chọn Inputs để thấy đúng dataset và script đã sinh hình, mở Run Logs đúng attempt và dùng figure làm context. Tạo phiên bản mới rồi so sánh, mở lại link cũ và xác minh ảnh, nguồn cùng log vẫn thuộc phiên bản ban đầu.
2. **Tái sử dụng theo miền.** Dùng cùng Stage host để mở Diff Artifact cùng evidence, Tearsheet cùng split và Draft cùng payload được duyệt. Kiểm việc xem một bản nháp mới không hiển thị receipt của bản cũ như receipt hiện hành.
3. **Tính ổn định.** Mở hai workspace có artifact trùng tên, đổi focus khi request cũ còn chạy, sau đó kiểm dark/light, menu chuột phải, bàn phím và restore. Tiếp tục kiểm payload bị thiếu, pack bị vô hiệu và nguồn chưa có provenance. Các trường hợp lỗi giữ tab có trạng thái và điểm khôi phục phù hợp.

Pilot Research dùng để khóa hợp đồng UI của Artifact. Phần publish và scope vẫn phụ thuộc các mục 01–02, còn bằng chứng, context và logs phụ thuộc 08–10. Khi các contract này đạt điều kiện, mở rộng renderer theo nhu cầu của từng workbench.

## 9. Điều kiện chịu lỗi trước nghiệm thu

Phần này bổ sung cổng nghiệm thu cho backlog 01–13. Các quyết định bên dưới thay thế những giả định tương ứng trong bản góp ý chiều sâu. Ngưỡng hiệu năng là giá trị pilot và phải ghi lại cấu hình máy, dữ liệu, lệnh chạy và số đo.

| Hạng mục | Quyết định triển khai | Bằng chứng nghiệm thu |
|---|---|---|
| **01–02 · CAS và WAL** | Stage bytes ngoài vùng GC. Dùng cùng cơ chế phối hợp writer/GC để bảo vệ blob từ trước promote cho đến khi transaction pin/version commit. GC lấy pin nhất quán và giữ quyền thu gom qua bước xóa. Áp dụng cho publish và checkpoint, kể cả khi blob đã tồn tại do dedupe. Khi restart có thể dọn orphan sau khi đối soát pin và intent. Wall clock chỉ dùng cho chính sách dọn rác. Giới hạn phạm vi reader/transaction vào hàm truy vấn, trả DTO hoặc trang dữ liệu trước network I/O, SSE hay subprocess. Đo kích thước WAL, thời gian giữ reader và tiến độ checkpoint. | Tạm dừng writer tại các ranh giới stage/promote/commit, xen GC đúng lúc, kiểm rollback và restart. Blob có receipt phải đọc được. Fixture reader giữ lâu rồi giải phóng chứng minh WAL có thể checkpoint tiếp. Stress test bổ sung sau kiểm xen kẽ xác định. [SQLite WAL](https://sqlite.org/wal.html) |
| **03 · Hết lease** | Kiểm epoch dưới cùng cơ chế phối hợp với thao tác ghi do Custos quản lý. Quản lý nhóm tiến trình theo nền tảng. Khi hết lease, xác nhận runner cũ đã dừng trước khi tái cấp checkout. Nếu không xác nhận được, cách ly checkout và dùng checkout mới. Writer ngoài Custos phải được tính vào giới hạn cô lập. | Test revoke, daemon restart và lỗi dừng runner. Writer cũ bị từ chối tại các API ghi. Checkout chưa xác nhận dừng không được tái sử dụng. |
| **05–08 · Admission, Outbox và Ship** | Ghi intent trước I/O. Ship ghim workspace, ref đích, expected tip, tree đã Verify và OID dự kiến trước khi cập nhật ref. Đối soát ref đích và OID đã lưu, dùng metadata làm thông tin hỗ trợ. Nếu ref đã đi tiếp và không đủ bằng chứng lịch sử, giữ trạng thái cần đối soát. Outbox xử lý theo effect ID nếu adapter hỗ trợ hoặc quyết định có chứng cứ từ người có quyền, có nhật ký. Trường hợp đã xác nhận chưa gửi vẫn cần lệnh và quyền riêng để gửi. | Dừng daemon sau effect trước settlement. Khởi động lại giữ nguyên số lần thực thi, chỉ hoàn tất receipt khi đủ bằng chứng. Test ref đổi, ref bị xóa và trạng thái bên nhận chưa biết. [Git update-ref](https://git-scm.com/docs/git-update-ref) |
| **03, 08 · Git, materializer và offline verification** | Dùng adapter riêng theo operation, chạy với quyền tối thiểu và cấu hình kiểm soát được. Materialize subject bất biến trong sandbox, giới hạn file types, links, submodules, đường truy cập và mạng theo policy. Kiểm bundle bằng thư viện chuẩn với trust policy được cung cấp độc lập. Attestation gắn base, tree đã kiểm, tree bàn giao, policy và phiên bản môi trường/verifier. Chỉ rerun theo policy, giữ kết quả tất cả lần chạy. | Dùng fixture vô hại kiểm filesystem containment, cấu hình ngoài phạm vi, policy signer, sai tree/base và trạng thái test thiếu hoặc flaky. Chạy các nền tảng materialization được hỗ trợ. |
| **04 · Quant** | Lưu toàn bộ lịch sử trial/revision của study family và mức coverage. DSR/PBO dùng tập trial đủ điều kiện với dữ liệu, lịch, split và metric tương thích. Báo thiếu coverage hoặc insufficient data khi cần. Fit preprocessing chỉ trên train, hoặc dùng rolling có quy tắc causal đã khai báo. Ghi và consume quota truy cập bền vững trước khi cấp quyền đọc holdout. Lỗi sau cấp quyền vẫn tính lượt. Sổ giao dịch dùng số thập phân hoặc fixed-point với scale/currency. Thống kê có thể dùng floating point với tolerance khai báo. | Chạy hai sweep cùng family, kiểm coverage và nhóm tương thích. Thay đổi holdout giữ nguyên kết quả validation sau khi loại ID và timestamp của run. Test lỗi trước/sau khi cấp quyền, và đối chiếu số dư theo currency/scale. |
| **09 · Context và đa phương tiện** | Policy pin, tool schema và anchors có thứ tự ổn định khi adapter cho phép. Ưu tiên phần ổn định trước dữ liệu biến thiên trong các adapter hỗ trợ caching. Compaction có ranh giới và receipt. Dữ liệu có trust label được serialize đúng kiểu của adapter. Quyền được thực thi tại Engine/daemon. Figure gửi dưới dạng ref và metadata theo mặc định, gửi ảnh khi người dùng chọn hoặc job cần và còn ngân sách. Handoff ghi phần đã quan sát, đã gửi và giới hạn của harness. | So sánh prefix khi đầu vào ổn định và tách số đo cache do provider báo. Test compaction, chuyển runner, tài liệu có ký tự đặc biệt và figure qua nhiều lượt. Kiểm budget và quyền qua hợp đồng runtime. [Prompt caching](https://platform.openai.com/docs/guides/prompt-caching) |
| **10–11 · Run Logs và Usage** | Chặn response muộn bằng binding và generation của từng view/query, kết hợp hủy request. Server vẫn kiểm scope. Gom log theo byte/thời gian, dùng cursor để đọc lại và bộ nhớ UI có giới hạn theo bytes và số dòng. Báo gap và khả năng replay. Pause chỉ dừng auto-follow. Quota dùng generation từ metadata hiện có, tách mẫu tốt với kết quả probe, chỉ giữ mẫu cũ cùng generation. | Burst log lúc chuyển scope, đo bộ nhớ và độ trễ UI; kiểm reconnect, cursor và dấu hiệu gap. Đổi credential một trong sáu account, trả lỗi hoặc response cũ, xác nhận account đó không hiện quota của generation trước. Các account khác vẫn cập nhật độc lập. |
| **12 · Research handoff** | Intent có proposal revision, danh sách item IDs bền vững, mapping task IDs và fingerprint nội dung. Core tạo task và lưu mapping cùng transaction. Retry đọc mapping và xác minh binding; conflict khác nội dung cần đối soát. Research store cập nhật tiến độ theo receipt. | Dừng sau task thứ ba trong batch năm task và trước khi Research đánh dấu xong. Restart tạo đủ năm task đúng scope. Kiểm retry sau khi item bị đổi hoặc sắp lại. |
| **13 · Corpus và RFT** | Bắt đầu bằng eval local có consent, provenance và eligibility kiểm lại khi export. Giữ cả kết quả pass/fail và selection bias. Ship của người dùng chỉ là một tín hiệu bổ sung. Giữ cùng task family/artifact ancestry trong một split, cách ly giữ nguyên eval và holdout. Ghim grader, policy, môi trường, nguồn và phiên bản nhãn. Export có bước làm sạch và review manifest. | Kiểm thu hồi consent, duplicate xuyên split, và chênh lệch grader version. So sánh baseline trên tập eval đã khóa. Mở pilot RFT khi dữ liệu, quyền và grader đều qua nghiệm thu. |

### Các giả định được điều chỉnh

- Epoch trong DB giúp ghi nhận thứ tự nhưng chưa khép khoảng hở giữa quyết định GC và pin mới. Cơ chế phối hợp phải bao trùm cả lúc xóa. Monotonic clock dùng cho timeout khi process đang chạy. Recovery dựa trên intent và pin bền vững.
- Dấu vết Ship dùng OID dự kiến và ref cụ thể, tránh dựa vào HEAD của checkout đang mở. Không chọn ID task theo vị trí phần tử hoặc coi mọi conflict khi insert đều là replay hợp lệ.
- Prompt caching là mục tiêu đo theo adapter. Prefix ổn định tạo điều kiện reuse, còn cache hit phụ thuộc dịch vụ. Ranh giới dữ liệu và quyền thực thi độc lập với nội dung prompt.
- Phân biệt kịch bản lỗi xác định để chạy trong CI, thử tải có baseline và thao tác native cần nghiệm thu thủ công. Mốc 50 ms, 64 KiB, 10.000 dòng hoặc burst 50.000 dòng là cấu hình thử nghiệm ban đầu, không phải cam kết độ mượt hay giữ toàn bộ log trên mọi thiết bị.

## 10. Đối chiếu source và bằng chứng

Mốc đối chiếu là `9b57aef0` cộng working tree tại lượt rà này. Kiểm kê Git cho 2.475 mục tracked, gồm cả mục đang bị xóa trong working tree. Cargo metadata offline cho 19 package workspace. Sau khi đồng bộ 13 tệp thay đổi, CodeGraph có 1.898 tệp, 34.224 node và 92.341 edge. CodeGraph định vị entrypoint, caller, tests và đường dispatch. Các phát hiện dưới đây đối chiếu thêm thân hàm và câu SQL. Các số đếm mô tả phạm vi kiểm kê, không phải tỷ lệ đọc code.

Giả định vận hành là một daemon mỗi profile, vài checkout và agent chạy đồng thời, desktop có thể mở hoặc chuyển workspace trong khi CLI, Mobile hoặc một runner vẫn làm việc. Kế hoạch thử tải dùng thêm 5–6 account và burst log. Chưa có số đo để đặt SLO chung cho mọi máy.

```mermaid
flowchart LR
  D["Desktop · Studio / Team / Supervision"]
  C["CLI · native / JSON"]
  M["Paired Mobile"]
  G["Gateway / Agent tools"]
  A["Daemon · ingress / method specs"]
  E["Engine · Task / Run / Context / Authority"]
  W["4 workbenches · use cases"]
  AD["Integrations · harness / Git / compute"]
  S["Storage · Core DB / Domain DB / CAS"]
  U["Read models · scoped identity / history"]
  D --> A
  C --> A
  M --> A
  G --> A
  A --> E
  A --> W
  W --> E
  E --> AD
  A --> S
  W --> S
  AD -->|output và receipt| A
  S --> U
  U --> D
  U --> C
  U --> M
```

| Bề mặt | Đường đã lần theo | Phạm vi áp dụng |
|---|---|---|
| Desktop | [App/Routes](../../apps/desktop/ui/src/App.tsx) → Workspace shell/Stage/DownSidebar → [typed client](../../apps/desktop/ui/src/api/shared_capabilities_client.ts) → [Tauri invoke](../../apps/desktop/native/src/lib.rs#L58) hoặc HTTP → Daemon | Độ đúng của binding và restore phụ thuộc ID/version phía server, cộng guard ở request UI. |
| CLI và SDK | [CLI](../../apps/cli/src/lib.rs) → LocalApiClient → [TCP/stdio](../../apps/daemon/src/main.rs#L135); [verify-commit](../../apps/cli/src/sovereign.rs#L135) chỉ kiểm cú pháp trailer | Giữ hành vi reconnect, wire IDs và mức xác minh được báo. |
| Mobile, Cloud, Gateway | [Mobile transport](../../apps/mobile/native/core/infrastructure/CustosDirectRpcTransport.ts) → [HTTP](../../apps/daemon/src/http_server/handler.rs) hoặc [daemon relay](../../apps/daemon/src/relay_client.rs) → dispatcher; [Gateway/MCP](../../apps/daemon/src/http_server/openai_gateway.rs) có ingress riêng; [Cloud](../../apps/cloud/src/lib.rs) ghép relay, push và webhook | Phải kiểm từng nhánh authenticated context khi đổi admission. Website có luồng build/verify riêng. |
| Platform | Bootstrap composition → contracts/engine hoặc workbenches → integrations và SQLite/CAS. [Cargo metadata](../../Cargo.toml) xác nhận Coding còn dùng Integrations, Research còn dùng Protocol | Tiếp tục refactor qua ports tại use case liên quan và giữ tương thích caller. |
| Data và build | Storage writer/reader pool, migrations, command/authority/outbox, artifact versions, telemetry; CI Rust, Desktop, Mobile và Website có lệnh khác nhau | Gate source/module không xác nhận provider đã kết nối hoặc app native đã chạy. |

### Phát hiện xếp theo mức ảnh hưởng

Các hàng dưới đây ghi lại bằng chứng tại thời điểm audit ban đầu. Trạng thái sau patch và cổng nghiệm thu mới nhất nằm ở phần “Kết quả và giới hạn” và các mục “Thay đổi đã có” bên dưới.

| Mức / ID | Điều kiện và hành vi đọc được trong code | Quyết định cho plan |
|---|---|---|
| Khóa trước rollout · **05** | HTTP thường đã ghi nhãn caller/namespace. [Ledger](../../platform/storage/src/repositories/command_ledger.rs#L65) đọc method/digest/state khi replay nhưng bỏ scope đã lưu. [Relay](../../apps/daemon/src/relay_client.rs#L98) và [Gateway](../../apps/daemon/src/http_server/openai_gateway.rs#L292) vẫn đi qua entry chung. Reconciliation và maintenance có nhánh xóa pending theo tuổi/expiry. | Đưa authenticated identity riêng khỏi payload vào từng ingress đã được xác thực. Tách owner retry tương đương giữa HTTP và TCP khỏi các context giới hạn. Resolve workspace từ bản ghi hoặc từ use case. Kiểm đúng scope trước replay. Giữ row cần đối soát và định nghĩa tương thích legacy trước khi đổi cleanup. |
| Khóa trước rollout · **01–02** | [Publish](../../apps/daemon/src/tool_executor/publish_artifact.rs#L189) và [save version](../../apps/daemon/src/application/shared_capabilities/artifact_versions.rs#L185) ghi CAS trước khi có pin. [Reaper](../../apps/daemon/src/bootstrap/reaper.rs#L49) lấy tập pin trước eviction. Append đã atomic cho version và pin lineage, nhưng [allocator](../../platform/storage/src/repositories/artifact_versions_append.rs#L19) còn lấy head từ legacy path và publish còn ghi edge sau append. | Dùng pin/publish protocol chung với GC, kiểm cả hai writers và hai CAS roots. Migrate legacy alias khi có binding, ghi canonical head theo ID, bảo vệ version immutable. Không kết luận đang trộn mọi artifact cùng tên vì producer chính dùng path phát sinh từ ID. |
| Khóa trước rollout · **03, 08** | [Race](../../platform/engine/src/orchestration/task_runtime/execution/candidate_race.rs#L84) đã chặn checkout trùng và yêu cầu oracle để thắng. Oracle vẫn làm việc trên checkout được resolve. [Ship](../../apps/daemon/src/application/git_projection.rs#L108) tạo commit từ workspace path rồi ghi note, DTO chưa mang verified tree hay expected ref. | Giữ binding đã có, phân lease cho writers được quản lý, chạy test trên subject bất biến, và gắn kết quả oracle vào tree. Đồng bộ workflow Ship với intent/receipt và expected ref. Coi CLI trailer-only là trạng thái độc lập. |
| Khóa trước rollout · **06–07** | [Dispatch](../../apps/daemon/src/application/assistant/outbox_dispatch.rs#L13) có nhiều nhánh lấy permit, trong khi [triage receipt](../../apps/daemon/src/application/assistant/outbox_dispatch.rs#L413) dùng permit từ entry. Bản sửa trước phát event sau khi ghi được trạng thái. Fault injection mới đi qua chính API dispatch. | Một kết quả authority dùng xuyên adapter và receipt, kiểm cả selected permit và argument binding. Thêm triage case, restart và đường đối soát. Giữ nhãn lời gọi đã chạy nhưng chưa lưu kết quả. |
| Cần sửa · **02, 09** | [Stage.open](../../apps/desktop/ui/src/components/stage/StageContext.tsx#L246) cập nhật active ref trước, rồi sau await gán artifact/history thiếu kiểm generation trong nhánh này. [Save Artifact](../../apps/daemon/src/application/shared_capabilities/artifact_versions.rs#L152) append từ head hiện tại mà chưa nhận expected version, đồng thời sao chép structured metadata/digest từ bản trước trong khi bytes đổi. | Kiểm binding sau hydrate/save, chặn response cũ tác động tới Canvas. Bắt buộc expected version cho edit từ UI. Tách metadata kế thừa khỏi evidence/derived metadata cần tính lại. Pilot Research figure và áp lại cho Diff, Tearsheet, Draft. |
| Cần sửa · **04** | [Sweep](../../workbenches/quant/src/services/sweep.rs#L184) còn dùng tổng chiều dài bars để tính ranh giới. Sau khi slice, validation/PBO dùng validation bars, trường holdout là `None`. | Khóa regression đổi giá trị holdout cùng split. Sau đó tách input bằng split manifest bất biến cho hành vi thêm/bớt dữ liệu. Ghi scope số liệu và thử thống kê liên phiên trước khi mở lệnh holdout riêng. |
| Cần sửa · **09** | [Model](../../platform/engine/src/orchestration/task_runtime/execution/model.rs#L144) có repo map, overlay và cache key. [Native](../../platform/engine/src/orchestration/task_runtime/execution/native.rs#L215) đưa ContextPack rỗng vào adapter ở nhánh này. | Dùng chung một tập refs có quyền với projection theo khả năng runner. Receipt ghi những gì thực sự được gửi, giữ rõ lớp harness tự quản. |
| Cần sửa · **10–11** | [Run Logs](../../apps/desktop/ui/src/components/shell/DownSidebar.tsx#L86) giới hạn 16 run và 300 log/lần, sequence guard theo run/workspace; daemon từ chối inspection khi workspace truyền vào không sở hữu run. Recent run list và global-event invalidation còn chưa được kiểm theo workspace/cursor. [Usage](../../apps/daemon/src/application/providers/usage.rs#L158) tách TTL, key gồm store/repo/service identity và fingerprint generation credentials. Probe chạy tối đa bốn account **mỗi request**, coalesce nằm trong cache/provider services. | Run Logs còn deep-link/reconnect end-to-end, hủy I/O thật và cursor/gap/backpressure. Usage cần coverage theo thời gian và thử tải với sáu account; status bar ghi GPU cấp thiết bị theo số đo hiện có. |
| Cần sửa · **12–13** | [Research](../../apps/daemon/src/application/research/reviews/handoff.rs#L73) hiện snapshot proposal, kiểm tra lại trước dispatch và settle bằng compare-and-update nguyên tử; task IDs theo handoff item ổn định. Chưa có API fault injection đúng lúc task tạo xong nhưng proposal đổi trước settle. [Corpus](../../apps/daemon/src/application/dataset_curator.rs#L58) vẫn cần kiểm đường nguồn và manifest ở toàn bộ flow. | Handoff giữ task IDs và trả trạng thái reconcile khi CAS settle thất bại. Corpus bỏ fallback nguồn ngầm cho training/export, yêu cầu consent, revision và split kiểm được. Làm eval local trước pilot RFT. |

### Đối chiếu bổ sung từ source và thử nghiệm

**Độ phủ.** Đọc tự động các file hiện hữu do Git liệt kê bằng `git ls-files -co --exclude-standard` trong apps, platform, workbenches, sdk, tests, xtask và evals. Lọc đuôi rs, ts, tsx, js, jsx, py, mjs, cjs, mts, css, sql, sh, html. Tổng 1.922 file, 389.865 dòng tính cả test và dòng trắng. Phân bố lần lượt 854, 825, 132, 49, 47, 11 và 4. Đây là kiểm kê độc lập với chỉ mục CodeGraph. Đọc sâu các đường dưới đây theo caller, hàm xử lý, SQL và fixture. Phần cấu hình và CI được đối chiếu riêng.

| Ưu tiên | Bằng chứng | Ý nghĩa và giới hạn |
|---|---|---|
| G0 · Có thể tái hiện | [Builder](../../apps/daemon/src/api/builder.rs#L218) chỉ gọi copy khi file mới. [Storage](../../platform/storage/src/connection/workbench.rs#L87) dùng INSERT OR IGNORE với SELECT *, bỏ qua nhiều lỗi và dọn bảng nguồn khi câu lệnh thành công. [Quant](../../workbenches/quant/src/repository/mod.rs#L28) và [Research](../../workbenches/research/src/repository/mod.rs#L52) log lỗi khởi tạo rồi vẫn trả repo. | Mô phỏng SQLite dưới đây chứng minh lỗi khác số cột. Khi copy lỗi, bảng đó còn ở nguồn nhưng không tự thử lại qua nhánh is_new. Rủi ro khác là câu lệnh thành công dù bỏ hàng, rồi dọn nguồn. Chưa xác nhận mất dữ liệu trên profile người dùng. |
| G1 · Thất bại không ổn định | [Test lifecycle](../../apps/daemon/src/api/tests/tasks/packs.rs#L38) nhận 3 manifest thay vì 4 trong suite. [Engine](../../platform/engine/src/components/mod.rs#L21) lấy danh sách từ registry toàn tiến trình. [Daemon](../../apps/daemon/src/api/mod.rs#L169) đăng ký và gỡ module tại đó. [Disable](../../apps/daemon/src/application/packs/package_management.rs#L469) sửa cả pack registry lẫn module global. | Đúng binary đó chạy riêng test đạt, chạy lại 197 test daemon đạt, chạy cặp với [test bật tắt Quant](../../apps/daemon/src/api/tests/quant/pipeline.rs#L77) trên hai thread đạt 12/12 lượt. Chưa xác định được module nào thiếu hay test nào gây ra. Registry dùng chung là giả thuyết cần kiểm bằng barrier. |
| A1 · Sai khác tĩnh | [Desktop](../../apps/desktop/ui/src/api/transport.ts#L9) xếp v1.artifacts.list_scoped và v1.local_models.hub.files vào read. [Daemon](../../apps/daemon/src/api/commands.rs#L10) theo [Protocol](../../sdk/protocol/src/local_api/method_specs.rs#L474) rơi vào Mutation. Handler [artifact](../../apps/daemon/src/application/shared_capabilities/artifact_versions.rs#L119) đọc store, [hub](../../apps/daemon/src/application/providers/local_models/hub.rs#L25) lấy danh sách từ xa. | Đối chiếu 452 chuỗi literal v1.* kể cả fixture và prefix tìm được 2 lệch Desktop và 11 ứng viên lệch phía [Mobile](../../apps/mobile/native/core/domain/TransportPorts.ts#L130) theo hướng Mobile thêm ID cho read. Ví dụ v1.research.sources.lookup. Đây là bộ lọc tĩnh, chưa chứng minh 11 phương thức đều được gọi hoặc được cấp quyền. |
| A1 · Retry | [TS](../../apps/desktop/ui/src/api/daemon_client.ts#L176) có fallback HTTP, [Tauri](../../apps/desktop/native/src/lib.rs#L99) có retry khi khôi phục và kiểm sự hiện diện của command_id. [Admission](../../apps/daemon/src/api/admission.rs#L18) cần chuỗi không rỗng và mutation mới dùng ledger. | Thử thiếu ID, null, rỗng, ID hợp lệ, mất phản hồi sau commit và lỗi ứng dụng. Đếm số lần gọi adapter. Terminal write là trường hợp biên, chưa có bằng chứng đã gửi lặp trong thực tế. |
| B1/E · Dữ liệu biến mất trên UI | [SQL danh sách](../../platform/storage/src/repositories/artifact_versions.rs#L191) lấy max version theo artifact trước khi lọc, bỏ hàng decode lỗi. [Stage](../../apps/desktop/ui/src/components/stage/StageContext.tsx#L151) ghép hai nguồn, dùng mảng rỗng khi lỗi và gán version 1 cho fallback blackboard. [Deliverables](../../apps/desktop/ui/src/components/tasks/TaskDeliverables.tsx#L10) xóa danh sách khi lỗi. | Khóa chủ sở hữu artifact qua các version. Test trường hợp legacy thay binding. Phân biệt chưa có, chưa tải, lỗi một nguồn và dữ liệu cũ. Chỉ giữ mẫu cũ cùng scope. Không dùng version suy diễn để lưu hoặc duyệt. |
| E · Sau reconnect | [Global events](../../apps/desktop/ui/src/api/global_events.ts#L36) đã chia sẻ EventSource và phát lagged khi kết nối lại. Deliverables chỉ theo dõi domain_data_updated. | Dùng lại subscription hiện có, gộp invalidation theo scope và tài nguyên. Kiểm một lần reconnect khi Stage, Deliverables và Run Logs cùng mở. Đảm bảo tải bù, bỏ kết quả về muộn và không tạo thêm stream toàn cục. |

**Tái hiện G0 trên dữ liệu tạm.** Dùng SQLite trong bộ nhớ, chạy SQL [0042](../../workbenches/quant/migrations/0042_quant_live_pipeline.sql) và [0043](../../workbenches/quant/migrations/0043_quant_production_schema.sql). Attach DB bộ nhớ thứ hai tên legacy_main, sao chép cấu trúc quant_positions cũ sang đó bằng CREATE TABLE AS SELECT. Chạy [0044](../../workbenches/quant/migrations/0044_quant_position_task_scope.sql) trên main, sau đó chạy đúng câu copy của Storage. SQLite báo `table main.quant_positions has 10 columns but 9 values were supplied`. Đây là kiểm tra SQL cô lập. Bổ sung test nâng cấp qua builder trên đĩa có WAL và hàng dữ liệu thật trong fixture, đối chiếu lượt mở tiếp theo. Thử thêm hai bảng cùng cấu trúc 0044 với cùng ID, quantity nguồn 8 và đích 3. Câu copy trả thành công, số dòng thay đổi bằng 0, đích vẫn là 3. Không thực hiện dọn bảng trong phép thử này. Đưa cả hai ca vào test chống hồi quy G0b.

### Ranh giới cần giữ khi refactor

- **Composition.** Cargo metadata xác nhận Engine và Storage chỉ khai báo Contracts trong nhóm dependency nội bộ thông thường. Daemon ghép runtime. Coding còn dùng [SandboxedProcess](../../workbenches/coding/src/verifiers/cargo_test_oracle.rs) và [lexical search](../../workbenches/coding/src/skills/ast/ast_search.rs) từ Integrations. Khi làm D, kiểm reuse port cho process và search, giữ thực thi trong sandbox và hủy theo run. Research [claim](../../workbenches/research/src/domain/claim.rs) và [synthesis](../../workbenches/research/src/domain/synthesis.rs) re-export kiểu Protocol. Kiểm round-trip wire trước khi đổi owner, tránh nhân đôi DTO.
- **Persistence.** Phân biệt writer theo file và quyền sở hữu nghiệp vụ. Builder hiện cấp writer riêng cho Quant và Research, init schema riêng cho Coding, truyền writer Core cho Assistant. Không di chuyển Outbox chung chỉ để đối xứng tên thư mục. Trước khi đổi đường ghi phải chứng minh claim và receipt vẫn cùng phạm vi transaction dự kiến.
- **Biến thể sản phẩm.** [Feature ledger](optional-features-status.md) ghi local-inference-native mặc định bật trong Integrations. [Manifest](../../platform/integrations/Cargo.toml#L11) chỉ mặc định rustls-tls. [Daemon](../../apps/daemon/Cargo.toml#L23) ghép local-inference riêng. Khi làm G1 đối chiếu lại tài liệu và kiểm capability trên binary thực. Biên dịch thành công chưa chứng minh model đã sẵn sàng.
- **Ngoài đường chính.** Với CLI/SDK kiểm cùng ID qua reconnect, với Mobile/Cloud kiểm ghép thiết bị, thu hồi rồi reconnect, với compute kiểm checkpoint và resume qua [fixture relay](../../tests/e2e/tests/gpu_checkpoint_relay_golden_test.rs), với notebook kiểm [binding](../../tests/e2e/tests/notebook_binding_golden_test.rs). Với Website kiểm riêng build và nội dung mô tả so với capability được phát hành. Chỉ thay API khi có ca sử dụng và bằng chứng thiếu hành vi.

### Kết quả và giới hạn

Kết quả dưới đây là lượt nghiệm thu trên working tree hiện tại sau các bản vá migration, Stage, RPC, Clippy và giới hạn file. Module phân loại Protocol được tách ra file sibling để tránh trùng tên file/thư mục. Các cổng tự động được chạy lại sau thay đổi đó.

**Chưa đạt điều kiện phát hành.** Kết quả dưới đây gắn với working tree đã rà. Mốc HEAD không bao gồm các thay đổi chưa commit.

| Phạm vi | Kết quả đo được |
|---|---|
| Rust workspace | `cargo test --workspace --locked --offline --quiet`: 1.710 passed, 0 failed, 3 ignored. Bao gồm daemon, storage, protocol, workbenches và E2E targets. |
| Rust lint/architecture | `cargo fmt --all --check` và `cargo clippy --workspace --all-targets --locked --offline -- -D warnings` pass. `check_deps.sh`, `check_layering.sh`, `check_naming.sh`, `check-boundaries`, `validate-packs` và 5 architecture invariants pass. Boundary gate xác nhận source files nằm trong trần 600 dòng. |
| Desktop | `npm run build` pass. `canvas-smoke.mjs` pass 104/104. `model-catalog-smoke.mjs` cùng `checks-smoke.mjs` pass 8/8 khi Cargo có trong process PATH. |
| Chưa được xác nhận bằng thiết bị/dịch vụ thật | Native UI interaction trên thiết bị, đa hệ điều hành, provider readiness, writer workspace ngoài tiến trình daemon và tải CAS/WAL chưa có bằng chứng mới từ lượt này. |

- Pack validation xác nhận manifest/migration của bốn workbench và tám capability descriptors; chưa đánh giá khả năng cài hoặc sẵn sàng runtime của provider.
- Không có bằng chứng runtime mới về native desktop, Mobile trên thiết bị, Apple/Windows/Linux parity, brokering hoặc hiệu năng CAS/WAL dưới tải. Kết quả test tự động không xác nhận các tích hợp vật lý này.
- Đã kiểm kê toàn cây và lần sâu các chức năng trọng yếu của backlog. Chưa đọc từng dòng trong mọi renderer, adapter từng provider, connector, market feed, native driver, Website và fixture sinh tự động. Không kết luận repo đã ổn định toàn diện.

### Thay đổi đã có trong working tree

- CAS pin queries nay trả lỗi nếu một row lỗi. Reaper bỏ qua quota eviction ở cả hai CAS roots nếu một trong hai nguồn pin không đọc trọn vẹn.
- Quant sweep chỉ dùng train/validation cho candidate metrics, cost stress, PBO và DSR. Response không có điểm holdout; Desktop ghi rõ holdout chưa được đánh giá.
- Candidate Race preflight toàn bộ workspace trước dispatch. Thiếu coordinator/binding, workspace không sẵn sàng, path không resolve, checkout trùng hoặc trùng base đều bị từ chối. Oracle chỉ chấp nhận khi binding path và digest của dirty files/HEAD còn giống snapshot ở cả trước và sau lệnh. Không có oracle, snapshot thay đổi hoặc oracle lỗi thì không candidate nào thắng. Advisory lock chưa chặn writer ngoài Custos hoặc mutation đổi rồi phục hồi trong khi oracle chạy.
- `artifact_versions_append.rs` cấp version, ghi metadata và pin lineage trong cùng Core SQLite transaction. API append không cập nhật đè version cũ.
- CAS writer tạo durable publication intent trước khi lưu bytes; `append_prepared_artifact_version` kiểm hash/size, so sánh expected head trong transaction rồi consume intent cùng version và lineage. Reaper lấy pin từ blob rows, lineage và intents; giữ SQLite `IMMEDIATE` writer transaction xuyên suốt dọn intent, snapshot pin và eviction trên các CAS roots. Stage gửi `expected_version`; stale edit bị từ chối và structured metadata/digest cũ không được gắn nhầm lên bytes mới.
- Durable mutation bị chặn trước dispatch khi command ledger không cấu hình. Test dispatcher mặc định và hai golden test Assistant draft đều gắn SQLite ledger in-memory cùng bốn built-in package IDs, nên test kiểm tra đúng đường admission thay vì bỏ qua invariant.
- Quant golden test khớp manifest hiện hành với tám verifier và kiểm tra lookahead bằng công thức thật; test không còn tin cờ `lookahead_clean` tự khai.
- Usage cache hiện thuộc ProviderServices và khóa theo store/provider repository/credential service; dispatcher clone chia sẻ cache, các composition khác không nhận nhầm cache. Mốc local usage và quota riêng; local-only refresh giữ mẫu quota và giữ nguyên tuổi mẫu.
- Usage cache dùng TTL 30 giây khi có quota probe lỗi, so với 300 giây khi không có lỗi. UsageMonitor ghi rõ thời điểm lần kiểm tra thất bại.
- Usage cache fingerprint theo các credential generation hiện hành; trước khi giữ quota cũ hoặc cache kết quả, mọi Usage refresh kiểm tra lại generation và từ chối nếu credential đổi giữa request. Probe lỗi giữ `last_good.windows` cùng timestamp/source; concurrent refresh được tuần tự hóa. API regression đổi credential rồi gửi hai caller đồng thời và dispatcher mới sau restart, không trả quota cache cũ. Còn cần test với probe bị chặn để quan sát trực tiếp rotation giữa lúc gửi và hoàn tất request. UsageMonitor đánh dấu rõ khi đang hiển thị mẫu cũ.
- UsageMonitor buộc lấy snapshot mới khi nhận `run_updated`, `grant_updated` hoặc `lagged`; polling theo phút vẫn dùng cache.
- Outbox chỉ phát `OutboxUpdated` sau khi trạng thái kết quả được ghi. Cả dispatcher chính và triage handoff đều trả degraded rõ khi settle lỗi, không giả vờ trạng thái đã commit. SQLite trigger trong test API tái hiện lỗi ghi receipt sau khi effect thành công. Test xác nhận entry vẫn dispatching, không phát event receipted và từ chối dispatch lại.
- Outbox có thêm file-backed restart test: dispatching chuyển thành uncertain sau reopen, reconcile lặp lại không đổi trạng thái và entry không thể dispatch lần hai.
- Artifact publication receipt được ghi nguyên tử cùng version và lineage ở schema 74. Cùng publication ID/payload trả về đúng record khi retry; payload khác bị từ chối. Human save dùng command ID làm publication ID ổn định; API response và tool output đều mang publication ID.
- Dataset curation không còn quét session mặc định: cần `consent_granted=true` và records được chọn rõ ràng; caller agent bị chặn khỏi RPC này. Dataset store, payload path hoặc provenance edge lỗi đều trả degraded/error thay vì đường dẫn giả hoặc `urr: null` success. Thiếu manifest consent/eval revision vẫn còn mở.
- Research handoff dùng digest của plan làm `handoff_id`, gắn khóa item vào task metadata và resume bằng các task đã tồn tại thay vì đánh dấu task tạo trước đó là Failed khi batch bị gián đoạn. Fault injection làm item thứ hai thất bại; retry reuse item đầu và tạo item còn thiếu. Lỗi cập nhật proposal vẫn được trả kèm ID task.
- Command ledger replay so sánh `scope` bền vững ngoài method và payload digest. Daemon scope gồm caller identity, method family và workspace/project ID; Gateway agent dùng key ID riêng. Legacy entry không có scope không replay sang scope đã xác thực. Storage và API test từ chối replay xuyên caller.

Candidate Race đã kiểm binding và tách checkout. WorkspaceWriteCoordinator nay kết hợp per-process async mutex với OS advisory file lock theo canonical workspace path; guard giữ file descriptor tới hết mutation và các coordinator độc lập va chạm fail-closed. Candidate Race chụp digest của dirty files và HEAD ngay trước oracle, recheck binding cùng digest sau oracle và loại kết quả nếu khác. Writer adapter hoặc external editor không dùng protocol vẫn có thể sửa candidate checkout; thay đổi rồi phục hồi trước lần kiểm sau vẫn chưa bị chặn, nên đây chưa phải immutable snapshot isolation.

### Kiểm chứng các bản vá quyền thực thi, Git và Context

- Outbox MCP lưu grant và permit trong một transaction, giữ permit phê duyệt đã tồn tại, ghi permit thực thi vào receipt và trả lỗi nếu không ghi được vào store. Fixture lifecycle dùng cùng store với Task, Outbox và Authority; ca replay permit và lifecycle pass trong full workspace run.
- Ship báo commit OID đã tạo nếu bước ghi provenance note lỗi. Test khóa note ref đạt. Intent bền vững, expected ref và tree đã verify vẫn còn mở.
- Git Ship nhận `expected_head_oid` từ client sau snapshot HEAD; daemon fence ref trước commit và kiểm parent sau commit để không gắn provenance vào một ref base khác. SQLite lưu intent, message, note payload và state trước Git effect. Retry hoặc daemon startup tìm commit đơn-parent qua `Custos-Ship-Intent`, ghi lại note/receipt và không tạo commit thứ hai. Intent chưa tạo commit giữ nguyên prepared; workspace mất hoặc Git không đủ chứng cứ được ghi lỗi và giữ pending, không tự tuyên bố thành công. Test cover replay, crash-gap recovery, ref đã đi tiếp và intent chưa thực thi. Git Ship tìm bằng refs lẫn reflogs và từ chối nhiều kết quả khớp. Approval/tree pin và trường hợp commit đã mất khỏi cả refs lẫn reflogs vẫn cần xử lý.
- Storage tests dùng file-backed SQLite cho hai publisher cùng expected version và GC đồng thời: chỉ một append thắng; bytes version cũ và version thắng đọc nguyên vẹn; loser CAS intent vẫn giữ blob khỏi GC. Test khác tiêm lỗi vào insert lineage để buộc rollback, đóng/mở DB, xác nhận intent còn pin và retry từ cùng payload thành công. Full workspace test pass với migration/schema mới.
- Native harness nhận phần context workbench qua cùng hàm giới hạn với model lane. ContextPack digest nay do contract chung tính bằng trường length-prefixed, có version domain separator, source/content/provenance và trust label; test xác nhận không va chạm theo dấu phân cách, đổi trust label đổi digest, và cùng input cho digest ổn định. Hai compiler đã chuyển sang helper này. Compiler dùng chung xuyên runner, receipt thực tế đã gửi và Delta vẫn còn mở.

Profile backup fixtures verify independent snapshots of Core and workbench SQLite databases reopen with integrity, migration markers and persisted rows intact. This validates snapshot recovery in tests; it does not define a user-facing profile restore workflow.
