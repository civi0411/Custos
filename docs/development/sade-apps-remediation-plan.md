# Kế hoạch củng cố Custos SADE từ giao diện đến hạ tầng

Bản đề xuất ngày 01/12/2026. Mốc khảo sát là working tree trên HEAD `2a4ef053`, gồm cả thay đổi đang phát triển. Đích sản phẩm là người dùng nhìn được mình đang làm việc gì, ở đâu, agent được phép làm gì và bằng chứng nào xác nhận kết quả.

## Chốt thiết kế desktop và chỉ dẫn triển khai

Phần này là đề xuất cuối cho desktop sau khi đối chiếu mã đang làm việc. Dùng phần này để quyết định bố cục, quyền sở hữu và thứ tự sửa desktop. Các mục bên dưới lưu bằng chứng khảo sát, tiến độ cũ và các cổng liên ứng dụng. Mục nào từng báo lỗi cần đối chiếu với tiến độ và chạy lại trên đúng revision trước khi mở lại.

### Quyền sở hữu trên giao diện

| Vùng | Công việc của người dùng | Quyết định |
|---|---|---|
| Rail | Chọn nơi làm việc hoặc nơi giám sát | Workspaces vào Studio. Nút thứ hai Supervision vào dashboard tổng hợp theo project hoặc toàn hệ thống. Connections, Settings và Account giữ vai trò quản lý ứng dụng. |
| Thanh trên | Quay lại, đổi chuyên môn, tìm kiếm và chỉnh bố cục | Giữ hai nút Back/Forward và một kính lúp Quick Open. Dùng một nhóm tùy chọn bố cục phía phải với nút trái và phải độc lập. Tên resource đang focus ở vùng giữa khi đủ chỗ. Nút đổi bố cục dùng được ngay trong Studio và giữ focus hợp lý. Hàng tab tài nguyên nằm trong canvas. |
| Sidebar trái | Chọn đối tượng gốc và quay lại công việc | Coding chọn Project → Repo → Worktree, có thể thu gọn tầng trùng root về mặt trình bày. Research chọn study. Assistant chọn task hoặc chat. Quant chọn strategy hoặc dataset. Recent Activity là truy cập lại chat/task gần đây. Bots có lối vào rõ trong Studio và mở đúng bot hoặc room. |
| Canvas | Đọc, sửa, đối chiếu, hội thoại và làm việc với kết quả | File, diff, terminal, notebook, evidence, so sánh và các trang nghiệp vụ dùng tab hoặc split. Mở cùng resource và binding thì focus tab hiện hữu. Hai binding khác nhau có thể mở hai tab dù trùng tên. Giữ khả năng khôi phục bố cục cũ. |
| Right Sidebar | Duyệt tập tài nguyên và thao tác trên đối tượng đang làm việc | Files dùng chung cả bốn lens. Panel chuyên môn cung cấp danh sách có thể lọc, thông tin ngữ cảnh và hành động tại dòng. Mục cần không gian mở đúng record ra canvas. Ghim cho phép giữ đối tượng khi canvas chuyển focus. |
| Thanh status | Liếc trạng thái và mở chi tiết | Workspace/branch khi có, hoạt động đang chạy, CPU/RAM/GPU và quota. Badge mở đúng run khi xác định được hoặc vào Supervision khi là tổng hợp. Chỉ đưa lỗi kết nối vào bối cảnh đang ảnh hưởng công việc. |
| Down Sidebar | Xem telemetry logs của run đang chọn cạnh nội dung canvas | Nút titlebar nằm giữa hai sidebar; mặc định đóng. Chỉ hiện log của run đang chọn, không tạo bảng Agent Activity hoặc vòng đời run thứ hai. |

Đối chiếu Orca cục bộ cho thấy terminal nằm ở vùng làm việc chính, dock phải lọc Explorer/Source Control/Checks/Bots/Ports theo loại workspace và status bar cao 24 px. Phần nên học là cách phân biệt phạm vi, khả năng hiển thị và vị trí công cụ. Với Custos, nút Supervision đã mở một dashboard có runs/findings/tasks và inspector, do đó cơ chế dưới chỉ có lý do tồn tại khi cần xem một run ngay cạnh tài liệu đang mở. [Bản đối chiếu Orca](orca-desktop-interaction-plan.md), [Activity rail](../../apps/desktop/ui/src/components/shell/ActivityRail.tsx), [dashboard](../../apps/desktop/ui/src/app/dashboard/page.tsx).

### Files dùng chung và Right Sidebar chuyên môn

| Lens | Root mà Files hiển thị | Công việc riêng ở Right Sidebar | Mở đầy đủ ở canvas |
|---|---|---|---|
| Coding | Checkout đã chọn hoặc checkout mà tab đang tham chiếu | Changes có file đổi/stage và mở diff. Evidence có trạng thái kiểm chứng gắn với task/run đúng scope. | File, diff theo revision, terminal, review evidence. |
| Research | Study folder hay repo đã liên kết tường minh | Sources cho nguồn đã đăng ký và trích dẫn. Evidence đi từ claim tới nguồn, dataset hoặc artifact đúng phiên bản. Bỏ mục Study Files khỏi Library sau khi Files thay thế. | Paper, notebook, experiment, artifact, synthesis. |
| Assistant / Copilot | Workspace được task/session liên kết hoặc được người dùng chọn cho việc duyệt file | Task Context cho yêu cầu, tiêu chí và tài liệu liên kết. Mở bản nháp, yêu cầu đang chờ hoặc biên nhận bằng link đúng record. Outbox tiếp tục sở hữu quy trình duyệt và dispatch. | Chat, draft, Outbox, receipt. |
| Quant | Thư mục được liên kết với strategy hoặc phân tích | Context cho strategy/data version/giả định và risk summary có scope. Đưa chi tiết vị thế và lệnh về Execution. | Backtest, tearsheet, risk review và execution. |

Dùng chung một explorer với cùng hành vi mở, mở cạnh bên, copy đường dẫn và reveal trong cây. Tải theo nhánh, giữ trạng thái mở thư mục theo root ID, chỉ báo kết quả bị cắt và dùng API workspaces hiện có. Khi thiếu root thì hiển thị hành động chọn/liên kết workspace theo quyền của bối cảnh. Git là điều kiện cho các thao tác Git. Một paper, artifact hay dataset có metadata/phiên bản riêng vẫn mở qua resource nghiệp vụ. Nút file không tự phơi bày toàn bộ kho dữ liệu nội bộ. [Quy tắc binding](../architecture/workspace-binding-rules.md).

### Phát hiện trong mã cần xử lý trước

| Vấn đề | Bằng chứng đọc được | Việc cần làm |
|---|---|---|
| P1. Right Sidebar trộn trách nhiệm và dễ đè dữ liệu khi đổi scope | `RightSidebarDockPanels.tsx` có 372 dòng hiện tại. Một `refresh` chung gọi nhiều domain, quản filter/path, lỗi và mutation. Kết quả async cập nhật trực tiếp. Reset path và refresh chạy qua effects riêng. | Tách theo trách nhiệm thực tế. Chặn kết quả cũ theo scope/query key, dùng cancellation nếu transport hỗ trợ. Clear hoặc gắn nhãn stale đúng scope. Bỏ đường refresh thứ hai nếu mutation đã kích hoạt invalidation. |
| P1. Files và nghiệp vụ có nhiều bề mặt gọi cùng dữ liệu | Coding Right Sidebar và FilesChangesView đều đọc cây. Research Library ghép list nguồn với file tree và cắt danh sách file ở 12 dòng. Outbox và Quant Execution có cả truy vấn riêng trong canvas lẫn trong Right Sidebar. | Chốt chủ sở hữu action và projection. Giữ danh sách dẫn đường hoặc tóm tắt có link ở Right Sidebar. Dùng một luồng đọc khi cùng scope/param. Kiểm reachability và giữ link đã lưu trước khi bỏ instance UI cũ. |
| P1. Context ghim có nguy cơ lệch lens | RightSidebar lấy workspace/task/session từ tab focus hoặc snapshot đã ghim, nhưng danh mục Right Sidebar lấy từ mode bên ngoài và Bot context. | Tính ngữ cảnh một lần từ binding thật. Khi ghim qua lens, hiển thị rõ object/lens của pin và danh mục tương ứng. Khi link mất, báo unavailable và cho bỏ ghim. |
| P1. Run tổng hợp, snapshot và dữ liệu live có khả năng bị coi là một | Dashboard hợp nhất session runs với telemetry theo run_id. Scope project dựa vào tập session cục bộ. RunWaterfallInspector đọc snapshot khi đổi run và refresh sau cancel. Status bar cộng system active_runs với job count. | Kiểm semantics của từng nguồn. Chốt tie-break theo dữ liệu authoritative và cố định case thiếu mapping project. Kiểm overlap trước khi cộng. Hiện snapshot và thời điểm cập nhật đến khi chứng minh được cơ chế follow/reconnect. |
| P1. Quy tắc docs cũ lệch mô hình hiện tại | Chuẩn desktop cũ nhắc ScreenContext và buộc worktree rộng hơn binding policy. Mã hiện có `context/app/canvas_layout.ts` và registry canonical IDs. | Tra owner vật lý và schema restore hiện hành trước khi sửa. Đồng bộ tài liệu theo AGENTS.md. Giữ Git checkout cho nghiệp vụ cần Git, workspace vật lý cho file/PTY tùy đích và logical binding cho chat/task phù hợp. |
| P2. Chỉ số hạ tầng cần giữ đúng đơn vị và phạm vi | UI có GPU memory attribution và GPU utilization toàn thiết bị, đọc quota theo account. Inspector và status là hai nhịp cập nhật khác nhau. | Tách workload trực tiếp khỏi số toàn host. GPU memory của Custos và % tải thiết bị là hai phép đo độc lập. Thiếu attribution thì ghi unavailable. Quota giữ account, cửa sổ, thời điểm, scope và nguồn. |

### Trạng thái triển khai theo yêu cầu desktop mới

- Đã chuyển toggle sidebar trái sang cạnh Right Sidebar, đổi biểu tượng và nhãn theo trạng thái đóng/mở, giữ shortcut Cmd/Ctrl+B. Đã thêm chuông mở Supervision để tới luồng Needs you/Runs hiện có. Không hiện badge chưa đọc vì Custos chưa có nguồn trạng thái unread tổng quát.
- Status bar đã dành toàn bộ phần trái cho active runs/jobs và token/cost của session. CPU, RAM, GPU nằm trong control tài nguyên gọn. Provider quotas chỉ chiếm một chip hiển thị số account, toàn bộ account và trạng thái của chúng xem trong popover. Cách này hỗ trợ nhiều provider mà không để hãng thứ năm trở đi tràn thanh.
- `npm --prefix apps/desktop/ui run build` đạt. `node tests/desktop/canvas-smoke.mjs` đạt 67/67. Chưa nghiệm thu trực quan trên Tauri ở các cỡ cửa sổ và scale chữ.

### Tiến độ triển khai tiếp theo

- Terminal không tự tạo PTY khi tab mở/restore; trạng thái trống chỉ có một nút Start. Các nút toolbar thừa đã bỏ, việc attach chọn đúng workspace, và kết quả tải session cũ không được ghi đè lựa chọn mới.
- Right Sidebar Files xuất hiện trong Coding, Research, Assistant và Quant, đọc cây qua `v1.workspace.files.tree` với `workspace_id` thật; khi chưa có workspace được bind, người dùng chọn workspace hiện có ngay trong Files. Research Sources không nhúng cây Files lần thứ hai. Kết quả Right Sidebar cũ bị bỏ theo sequence và scope key; dữ liệu của scope cũ được ẩn trong khi truy vấn scope mới. UI cho biết cây bị giới hạn. Các lỗi `read_dir`/`next_entry` tại integration giờ trả lỗi thay vì biến thành folder trống.
- Tab Bots được registry nhận đúng Coding router, Quick Open có lối mở Bots/Agents/Activity. Dòng nhãn Quant không còn tự khẳng định PAPER/SIMULATION khi nguồn hiện tại không cung cấp execution mode.
- Quick Launch giờ giữ các nhóm ưu tiên theo workbench nhưng vẫn liệt kê mọi resource còn lại đang được catalog bật trong “More surfaces”; tab Files/Terminal/Run/Training/Fleet không còn biến mất chỉ vì thiếu trong danh sách nhóm viết tay.
- Assistant resource URLs giữ ID đích: Notes/Drafts gắn lại session của tab, Drafts query giữ session/task, các tab được deduplicate bằng URL + scope, và Inbox cho phép mở đúng Outbox action/task theo kiểu chỉ đọc. Record không còn trong scope được báo unavailable, không rơi sang item đầu tiên.
- Right Sidebar monolith đã tách thành composition/refresh (`RightSidebarDockPanels`, dưới 600 dòng), Coding, Research, Operations cho Assistant/Quant/Bots và primitives dùng chung. Mutations Outbox, Quant approvals, Bot triage, Research handoff, stage/commit được dispatch từ composition; panel chỉ nhận callback, thao tác lặp bị khóa khi đang chạy và lỗi không còn bị nuốt.
- Notes vượt ngưỡng component đã tách editor/preview thành `NotesEditorSurface` dạng controlled view (85 dòng); `NotesWorkbenchPane` còn 550 dòng và vẫn sở hữu session, draft, autosave, persistence cùng daemon calls.
- Right Sidebar dạng drawer ở cửa sổ hẹp có backdrop theo token overlay; lần kiểm tra Studio live đã tái hiện canvas bị che và chỉ ra lớp backdrop trước đó trong suốt. Chưa xong đánh giá tất cả breakpoint/theme.
- Đã qua desktop build, canvas smoke 67/67, kiểm thử Rust mục tiêu `file_tree_reports_a_missing_directory` và `cargo check --workspace --all-targets --offline` (có bảy cảnh báo dead-code sẵn có ở persona observer/tidy-up).
- Chưa hoàn tất: cần kiểm tra trực quan Tauri sáng/tối, kích thước/scale chữ, và tiếp tục CA1–CA5 cho Assistant, Research, Quant, Supervision cùng các lối restore/deep link. `cargo xtask check-boundaries` hiện fail hai file ngoài phạm vi UI này: `apps/daemon/src/tool_executor/executor.rs` (605) và `apps/mobile/ui/src/components/mermaid/mermaid-page-engine.generated.ts` (2752). Notes và các file Right Sidebar vừa kiểm đều dưới 600 dòng. Không coi đây là nghiệm thu toàn plan.

### Thiết kế hệ thống để code không chắp vá

1. **Identity đi theo object.** Mở resource từ URL, click, menu, palette hay restore đều đi qua cùng entry routing hiện hữu. Resolve thứ tự theo binding tường minh của target, ngữ cảnh được chọn hợp lệ, rồi trạng thái chưa chọn. Khi ID tường minh mất, kết thúc tại unavailable. Mọi thao tác đọc/ghi file, diff/terminal và mutation giữ target ID tại thời điểm gọi. Khi response về, kiểm identity trước khi commit vào state. Tab lưu descriptor và key, lệnh side effect có hậu điều kiện riêng. Bố cục persistence thuộc layout slice, dữ liệu vận hành thuộc daemon và projection đã có.
2. **Composition thay cho lớp UI lớn.** Shell lắp vị trí, kích thước và focus. Registry/contribution hiện có xác định lens, resource và renderer. Chỉ thêm metadata contribution nếu bảng panel dùng chung thực sự cần. Panel trình bày props và state tạm. Hook hoặc controller chuyên miền điều phối I/O, invalidation và lỗi. Adapter ánh xạ wire shape tại cạnh API. Dùng discriminated union khi các trạng thái có dữ liệu khác nhau, chẳng hạn loading, ready, empty, unavailable và error. Cache nếu cần phải có key và owner cụ thể. Tránh trộn các filter khác scope vào cùng state. Tách theo lý do thay đổi, giữ giới hạn 600 dòng theo chuẩn desktop.
3. **Giữ đường phụ thuộc một chiều.** React → daemonClient và adapter → daemon dispatcher/application → port hiện có → integration hoặc store. Luồng Files đã truy được từ `coding_client.ts` qua `v1.workspace.files.tree` tới handler resolve workspace, rồi `env.files.get_file_tree` và filesystem integration. Port nằm ở contracts. Dùng đường đó cho folder thường và Git khi backend xác nhận khả năng. Kiểm semantics lỗi đọc, giới hạn traversal, truncation và quyền tại backend. UI không dùng filesystem trực tiếp để bù hợp đồng còn thiếu.
4. **Tách quyền, lệnh và biên nhận.** Domain thuần I/O, SQLite một writer, daemon là composition root. Hành động có tác động dùng admission/permit/outbox phù hợp với nghiệp vụ đang có. UI gửi ID đích và command identity khi contract hỗ trợ, hiển thị pending, từ chối, lỗi, uncertain hoặc receipt theo phản hồi thật. Retry lệnh có tác động chỉ theo hợp đồng đối soát/idempotency. Mở/đóng tab, đổi lens hay ghim không làm thay đổi vòng đời run, terminal hoặc kernel.
5. **Một hành động nghiệp vụ, nhiều lối vào.** Chuột phải, menu bằng phím và nút trực tiếp dùng cùng callback, scope và khả năng khả dụng. Đổi đối tượng khi menu đang mở thì đóng hoặc tái xác nhận target. Dùng ContextMenuHost/Service hiện có. Giữ menu copy/paste của editor, terminal và input. Drag/drop có lệnh bàn phím tương đương, focus có đích khi đóng drawer hoặc dialog.

### Thứ tự giao việc cho coding agent

| Pha | Sửa ở đâu và làm gì | Điều kiện đóng pha |
|---|---|---|
| 0. Baseline và entry inventory | Đọc AGENTS, master spec, architecture map và mục tiến độ hiện tại. Ghi HEAD, dirty tree, runtime. Lập danh mục route, nút, tab, alias, context menu, restore key và RPC. Mỗi dòng có owner, scope key, source, hành động, trạng thái, entry thay thế và bằng chứng. Tách regression hiện hành khỏi lỗi lịch sử. Áp dụng quy trình đồng bộ tài liệu theo AGENTS trước khi đổi boundary. | Có bản đồ từ click tới source, ánh xạ entry giữ/gộp và baseline 4 lens, Studio/Supervision, web/Tauri, sáng/tối. |
| 1. Identity, tabs và race | Bắt đầu từ `context/app/workspaces.ts`, `canvas_layout.ts`, `useWorkspaceTabRouter.ts`, `RightSidebar.tsx` và registry. Giữ tương thích key/URL đã lưu. Sửa context pin/focus, alias và open in split. Thêm guard stale ở đường đọc được chạm. | Hai repo cùng relative path, hai tab, đổi A/B lúc phản hồi chậm. Mọi đường mở đúng object. Binding bị mất có UI phục hồi. Back/Forward và draft sống qua restore. |
| 2. Lát cắt Coding và Files chung | Tách phần Files/Changes ra khỏi Right Sidebar tổng hợp. Tận dụng FileTreeNavigator và FilesChangesView khi phù hợp. Lập hành vi chuẩn cho expand/reveal/open/diff/refresh. Chuyển menu sang cùng lệnh. Đối chiếu tree/read/diff đến daemon và adapter. | Từ worktree → mở file/diff → terminal → checks. Stage/unstage kiểm đúng checkout và chỉ invalidation cần thiết. Kiểm folder thường, Git, thiếu root, root không đọc được, cây bị cắt và mất kết nối. |
| 3. Right Sidebar chuyên môn | Research tách Sources khỏi Files, link claim tới evidence. Assistant đưa approve/dispatch về đúng action owner, giữ scope task. Quant cho summary đúng strategy/data version, dẫn tới Execution. Bots giữ room lifecycle và link từ badge tới item thật. Bỏ các bản sao sau khi chuyển đủ action, restore và deep link. | Mỗi lens chạy trọn journey ở bảng dưới và có Files dùng chung. Không xuất hiện hồ sơ thuộc project/task/strategy khác trong Right Sidebar. |
| 4. Shell, theme và chuột | Trong AppTopBar/AppWorkspaceShell/AppStatusBar, đồng bộ vùng Back/Forward, search, layout toggle, caption. Gỡ xung đột CSS theo computed style ở `styles/theme.css`, canvas và các stylesheet đang tham gia. Pane Right Sidebar nằm cùng layout flow, có divider chung. Drawer phủ chỉ khi thiếu chiều rộng; popover tài nguyên/quota dùng dismissal trong suốt. | Giao diện sáng/tối, 1280×720 và 1440×900, cửa sổ hẹp, scale chữ lớn. Kéo, bàn phím, focus, nhập liệu và mở menu đúng target. Có ảnh cùng dữ liệu trước/sau và ghi kiểm Tauri riêng. |
| 5. Supervision và dữ liệu hạ tầng | Chuẩn hóa việc ghép run/session/task của dashboard và badge; đối chiếu run ID qua inspector và nguồn daemon. Phân biệt trạng thái block, finding, yêu cầu duyệt và action nghiệp vụ. Usage kiểm CPU/RAM của Custos, GPU host/process, session cost/quota, refresh, offline và unsupported. So sánh client CLI cùng profile. | Một run có cùng scope và status khi mở lại từ Studio, Supervision và CLI theo capability. Không cộng hai nguồn khi overlap chưa rõ. Nguồn lỗi không hiển thị thành 0 hoặc success. |
| 6. Run Logs ở Down Sidebar | Tái hiện ca cần giữ nội dung canvas và xem telemetry logs của một run. Supervision giữ tổng hợp và vòng đời; inspector giữ timeline/findings/errors; Down Sidebar là nơi duy nhất xem structured logs, lọc bằng `StructuredLogStream`. State được sở hữu bởi `DownSidebarProvider`, không dùng event string toàn cục. | Kiểm reconnect, đổi run khi request đang chạy, near-tail/autoscroll, capability lỗi, refresh, sáng/tối. Toggle titlebar có trạng thái accessible và mở target run đang được chọn. |
| 7. Nghiệm thu liên ứng dụng | Desktop/Tauri và CLI dùng cùng hồ sơ để đối chiếu ID và kết quả. Kiểm mobile LAN/relay scope và resume nếu contract đổi. Cloud xác minh relay/upstream tương ứng khi thay đổi đường transport. Chạy kiểm tra backend theo crate thực sự bị chạm. | Có bảng kết quả theo client, runtime và revision. Release ghi rõ phần chưa xác minh trên thiết bị, provider hoặc host thực; dùng mô phỏng có nhãn cho Quant QA. |

Down Sidebar chỉ cần **định danh run**, **trạng thái**, và **structured telemetry logs** có timestamp/severity. Giữ panel read-only; thao tác hủy hoặc review vẫn thuộc inspector/Supervision. Supervision sở hữu tổng hợp nhiều run và lịch sử. Đóng panel chỉ đóng view.

### Kịch bản nghiệm thu và chuẩn bàn giao

| Hành trình | Tình huống bắt buộc |
|---|---|
| Coding | Repo A/B có file cùng tên. Mở diff A, đổi sang terminal B, ghim Right Sidebar A, quay lại run A từ Supervision. Khi checkout A biến mất, không được đổi đích stage. |
| Research | Study folder không có Git vẫn duyệt Files. Chọn source → claim → artifact đúng phiên bản. Handoff hiện đúng receipt và task đích nếu capability có. |
| Assistant | Task có và không có workspace. Mở draft/pane khác rồi quay lại giữ nội dung. Mất phản hồi sau dispatch thì đối soát theo contract, tránh effect lặp. |
| Quant | Hai backtest khác data version hoặc strategy. Mở kết quả độc lập, thấy mode mô phỏng và nguồn. Xem risk rồi đi đúng đến execution receipt khi có. |
| Supervision / trạng thái | Kiểm cả project và all, run không có mapping, trạng thái mục chờ đã đổi, refresh lỗi một phần, daemon ngắt rồi kết nối lại. Verify badge đếm đúng phạm vi. |
| Native / tương tác | Cửa sổ hẹp chuyển Right Sidebar thành drawer. Escape trả focus. Click phải, Shift+F10 và nút menu dùng cùng đích. Kính lúp, Back/Forward, split, scale chữ và theme hoạt động trên bản Tauri. |

Mỗi đợt sửa desktop phải chạy từ root Custos: `npm --prefix apps/desktop/ui run build`, `node tests/desktop/canvas-smoke.mjs` và kiểm tra diff theo phạm vi. Khi đổi boundary hoặc backend, thêm `cargo xtask check-boundaries` và test phần handler/adapter đã sửa theo protocol dự án. Báo lệnh, revision, pass/fail hiện tại và phân biệt lỗi baseline. Khi bàn giao, ghi route đã chạy, object ID không nhạy cảm, API/handler đối chiếu, ảnh hoặc kết quả quan sát, limitation và đường rollback. Bằng chứng build, smoke, browser và Tauri được ghi riêng.

### Canvas giữa: danh mục tab và kế hoạch rút gọn

Phần này mở rộng pha 0–4 ở trên. Quyết định về vị trí tab và toolbar ở đây ưu tiên hơn các bản bố cục lịch sử bên dưới. Phạm vi rà là catalog hiện tại, alias, contribution, menu mở, router của bốn lens, canvas shell và các pane liên quan trực tiếp đến đề xuất. Đây là kết quả rà source. Mỗi quyết định ẩn hoặc gộp cần được kiểm ở viewport thật trước khi bỏ entry cũ.

#### Những gì đang làm canvas rối

| Điều quan sát được trong mã | Hệ quả | Sửa tại nguồn |
|---|---|---|
| `workbenchResourceIds` lọc danh mục lần đầu, `TabQuickLaunchMenu` lại dùng danh sách riêng cho từng lens, `CommandPalette` có entry riêng, contribution có `panes` và `supportedTabTypes`. Ví dụ Research có Runs/Training/Terminal/Files/Fleet trong inventory nhưng menu tìm kiếm chỉ tìm trong các nhóm nó dựng. | Search, menu và restore có thể cho ba kết quả khác nhau, kể cả khi renderer tồn tại. | Dùng catalog và registry hiện có. Tách quyết định discoverability khỏi renderer, quyền và capability. Giữ alias/URL cũ ở một điểm phân giải. |
| `OrcaTabbedContainer` giữ pane đã từng mở trong DOM sau khi ẩn, có hàng tab/nhóm nút split và lệnh Arrange full desk tự gom nhiều resource. Empty canvas dùng nhãn Copilot cho Quant ở nhánh fallback. | Người dùng dễ mở quá nhiều nhóm. Pane bị ẩn có thể tiếp tục chạy effect nếu không dùng visibility. Màn hình trống không luôn nhận diện đúng lens. | Hạ preset nhiều pane xuống menu Layout, mặc định một nhóm. Dùng nhãn từ contribution. Audit nhìn thấy/focus/mount riêng biệt. Giữ state cần khôi phục và vòng đời runtime do owner quản. |
| Một hàng tab 36 px đã có sẵn. Nhiều pane thêm toolbar, status, danh sách hoặc bộ lọc ngay bên dưới. `workbenches.css` có quy tắc wrap rồi nowrap theo container, override rộng lên radius, shadow và text; tab body dùng offset 36 px. | Chiều rộng thực của split và chrome cố định dễ tranh chỗ với nội dung, đặc biệt khi chữ lớn. | Đo box model theo từng pane, gỡ selector gây xung đột sau khi có bằng chứng. Tab strip và panel dùng chung kích thước nguồn, ưu tiên layout flow hoặc token đo được. Kiểm overflow của toolbar, portal menu và xterm resize. |
| `resolveResources` dùng alias như Activity → Kanban, Training → Knowledge và đánh dấu một số pane phục vụ Contacts/Calendar/Quant là available từ phía UI. | Hình thức có thể cho cảm giác nghiệp vụ chạy được dù backend hoặc native host chưa xác nhận. | Rà từng alias theo semantics và từng thao tác theo dữ liệu thật. Tách “mở được view” khỏi “gọi được thao tác”. Restore được phép mở màn giải thích khi thiếu capability. |

Nguồn kiểm tra: [catalog](../../apps/desktop/ui/src/components/workbenches/workbenchResources.tsx), [menu +](../../apps/desktop/ui/src/components/workbenches/TabQuickLaunchMenu.tsx), [canvas shell](../../apps/desktop/ui/src/components/workbenches/OrcaTabbedContainer.tsx), [resource routing](../../apps/desktop/ui/src/components/workbenches/ResourceContent.tsx), [styles](../../apps/desktop/ui/src/styles/workbenches.css).

#### Quy tắc quyết định tab và chrome

- **Tab độc lập** dành cho tài nguyên có danh tính riêng, cần đọc/sửa lâu, giữ trạng thái khi quay lại hoặc đối chiếu cạnh tab khác. Ví dụ file, diff, hội thoại, PTY, draft, paper, notebook, backtest và receipt. Tab ưu tiên tên đối tượng thật. Khi trùng tên, thêm scope ngắn. ID tab là danh tính trình bày, target key chứa các ID nghiệp vụ cần thiết.
- **Chế độ xem trong cùng tab** dùng cho nhiều cách đọc cùng một đối tượng. Ví dụ timeline và DAG trên cùng run, lịch tháng và agenda của cùng bộ milestones. Giữ mode và selection khi restore. Hai record khác nhau vẫn có quyền mở hai tab.
- **Điều hướng và tóm tắt** nằm ở sidebar/Right Sidebar. Danh sách bên trong canvas được giữ khi là một phần của quy trình đọc/duyệt của tab và hiển thị được theo chiều rộng. Khi hẹp, cho chuyển list ↔ detail thay vì cố ép thêm cột. Metadata, provenance và tác vụ hiếm vào Details hoặc menu có đường truy cập rõ.
- **Menu +** chỉ ưu tiên một nhóm nhỏ theo ngữ cảnh. Quick Open tìm toàn bộ tài nguyên được phép mở của lens, cả công cụ ít dùng. Gọi từ menu ngữ cảnh mượn binding của dòng, không mượn tab đang focus. Lối mở nâng cao giữ được bằng bàn phím. Một tab đã mở được focus lại theo identity, trừ thao tác chủ động tạo PTY mới hoặc mở bản xem bên cạnh.
- **Chrome mặc định** gồm tên ở hàng tab và nội dung chính. Chỉ thêm một toolbar bên trong khi cần control thao tác liên tục, như address bar của browser hoặc Run Cell của notebook. Mỗi trạng thái trống có một bước kế tiếp phù hợp. Lỗi hiển thị sát chức năng gặp lỗi, không nhân banner giữa shell, pane và card. Cảnh báo mất kết nối, dữ liệu cũ, trạng thái pending, đích gửi và Simulation/Live vẫn phải thấy tại điểm ra quyết định.

#### Quyết định theo từng nhóm tài nguyên

| Lens / route hiện tại | Hiển thị mặc định và vị trí sau khi gọn | Điều kiện giữ trước khi gộp hoặc ẩn |
|---|---|---|
| Chung · Conversation/Chat | Tab chính theo cuộc hội thoại. Transcript và composer chiếm canvas. Chọn model, agent, scope tại composer hoặc một điểm gọn, trạng thái run gần nội dung liên quan. | Alias chat giữ cùng journal. Trạng thái stream, câu hỏi chờ người dùng và lỗi gửi phải thấy. Đổi tab giữ draft/scroll. |
| Chung · Tasks / Task / Kanban | Task ở sidebar và có tab chi tiết cho object được mở. Tasks là trang quản lý mở theo yêu cầu. List/Board là mode của cùng tập task. | Giữ lọc, đường mở task cụ thể, command theo state và capability. Supervision mở cùng task/run qua link. |
| Chung · Bots, Browser, Emulator, Fleet, Tools | Bots vào từ lối dễ thấy trong Studio rồi mở đúng room. Browser và Simulator là tab nâng cao; giữ controls cần thiết của chính công cụ. Fleet từ runtime/host. Tools trở thành picker, giữ entry cũ có đường sang picker. | Kiểm host native, browser fallback, đóng/ẩn webview và quyền. Fleet giữ host/compute scope. Mở picker hoặc bố cục không kích hoạt runtime. |
| Coding · Terminal | Tab Terminal ưu tiên toàn bộ vùng PTY, chi tiết bên dưới. | Mỗi tab có PTY identity và workspace vật lý đúng. New Terminal và Split có semantics khác nhau. |
| Coding · Files / Changes | Right Sidebar cho cây và danh sách file đổi. Canvas mở thẳng file hoặc diff cụ thể; dùng list Changes đầy đủ khi chủ động review nhiều file. | Giữ revision, compare base, staged/working và exact path. Explorer và diff không tranh nhau về selection. Alias changes mang đúng mode diff. |
| Coding · Activity / DAG / Evidence | Mở từ run/task hoặc Quick Open. Timeline/DAG là hai mode nếu cùng run và cùng dữ liệu. Evidence là tab riêng khi đọc và duyệt hồ sơ. | Giữ deep link, lifecycle và dữ liệu riêng nếu DAG hiện mô tả workflow khác scope. Đảm bảo tiêu chí, revision, receipt và trạng thái verification đúng run. |
| Coding · Worktrees / Agents | Worktree Manager vào từ cây checkout. Agent launch/attach vào từ picker hoặc workspace. Chỉ mở tab riêng cho quản lý nhiều checkout hoặc phiên agent cụ thể. | Không làm mất thao tác quản lý checkout, so sánh candidate, hoặc thông tin harness unavailable. |
| Copilot · Conversation / Tasks / Drafts / Outbox | Chat mặc định. Menu + ưu tiên New chat, New draft và mở task theo ngữ cảnh. Draft editor giữ tiêu đề, nội dung và một hành động review. Outbox là trang review/biên nhận mở từ mục chờ, draft hoặc Quick Open. Task board mở khi cần quản lý nhiều task. | Draft và Outbox là hai trạng thái nghiệp vụ, không gộp API. Danh sách đầy đủ mở khi cần, còn mở theo ID đi thẳng record. Trước ẩn entry cũ, bổ sung lookup/link Outbox cho đúng item vì router hiện chỉ truyền task ID. Giữ người nhận, payload và receipt tại điểm duyệt. |
| Copilot · Contacts / Calendar / Notes | Contacts là thao tác chọn người nhận hoặc công cụ nâng cao. Calendar hiện là milestones có list/month, đưa vào Quick Open với nhãn phản ánh khả năng. Notes mở từ session, ghi chú được chọn hoặc Quick Open. | ContactsCalendarPane dùng chung code nhưng hai dữ liệu khác nghĩa. Kiểm local fallback và draft-backed records, ghi rõ phạm vi sync. Khi mở Notes/Draft đã pin, giữ session/task gốc. |
| Research · Literature / Findings / Artifacts | Right Sidebar Sources/Evidence duyệt và điều hướng. Canvas mở paper, claim hoặc artifact đã chọn. Library và ledger đầy đủ mở theo yêu cầu. | Đúng source/claim/artifact ID và version. List/detail ở split hẹp có cách quay lại, không nhân cây Files. |
| Research · Lab / Notebook / Runs / Experiments / Training | Một Lab theo study/kernel, gồm Notebook, Runs, Training theo capability. Ba nhánh router đang dựng cùng LabPane với initialView khác nhau. Giữ tab riêng khi mở một notebook, run hay artifact có ID để đối chiếu. | Legacy alias khôi phục đúng subview. Replay link không thực thi cell hay tạo training attempt. Kernel/attempt, output và checkpoint giữ binding riêng. |
| Research · Knowledge / Synthesis | Knowledge là Methods, mở khi cần từ kết quả hay Quick Open. Synthesis mở từ claim/nhóm evidence khi cần soạn và duyệt handoff. | Giữ lựa chọn claim, quyền gửi và receipt đích. URL chỉ chuẩn bị ngữ cảnh. |
| Quant · Alpha / Tearsheet | Alpha làm việc theo strategy; Tearsheet mở một backtest cụ thể hoặc compare hai bản. Trên pane giữ biểu đồ, chỉ số cần quyết định và nhãn dataset/version. | Quant router hiện truyền chủ yếu sessionId, cần xác minh scope record trước khi route theo strategy/run. Giữ alias alphastudio và deep link cũ. |
| Quant · Risk Audit / Execution | Risk Audit đi từ strategy hoặc kết quả. Execution mở chủ động, giữ lệnh/vị thế ở nơi thực hiện. Dashboard card và chỉ số phụ gập theo mục. | Giữ rủi ro, authority, Simulation/Live, kích thước lệnh và trạng thái thực thi tại điểm hành động. Xác nhận đích trước thao tác có hậu quả. Giữ alias riskaudit. |

#### Terminal: đặc tả cho lát cắt đầu tiên

[TerminalWorkbenchPane](../../apps/desktop/ui/src/components/workbenches/coding/TerminalWorkbenchPane.tsx) đang hiển thị workspace/status/refresh/clear/new/split/start-stop ở toolbar, hàng chọn session khi có dữ liệu và thêm Start ở trạng thái trống. Effect còn tự gọi start khi pane active, có workspace và chưa có session. Cần kiểm đường restore trước khi giữ hành vi đó. [useTerminalSession](../../apps/desktop/ui/src/hooks/useTerminalSession.ts) đã có binding key theo tab/workspace/command, nối lại theo terminal ID và dedup spawn đang chờ. Tái sử dụng owner này. Orca có container terminal trong canvas với framing riêng theo visibility, phù hợp để tham khảo cách nhường diện tích cho PTY.

| Trạng thái | Thiết kế |
|---|---|
| Chưa có workspace | Một action chọn workspace. |
| Chưa có PTY | Một action Start shell. Attach hiện khi có session hợp lệ trong workspace. Lệnh New Terminal tường minh được thiết kế để tạo mới đúng một lần. |
| Đang chạy | Xterm chiếm toàn bộ thân pane. Tên hoặc dấu phân biệt checkout ở nhãn/tab tooltip. Hàng chọn session chuyển vào menu tab hoặc switcher theo nhu cầu. Refresh/reconnect, clear display, attach, split và terminate có trong menu đúng scope. Copy/paste và selection trong PTY giữ hành vi riêng. |
| Mất kết nối hoặc spawn chưa xác nhận | Một thông báo ngắn có Reconnect/Retry đúng hợp đồng. Tra binding và command identity hiện có trước khi tạo tiến trình mới. |
| Shell đã thoát | Giữ output còn truy cập được, báo exit gần terminal và một action Restart. |

Tách rõ ba command khi triển khai. **Split pane** đổi layout. **Split with New Terminal** tạo tab/PTY mới trong group cạnh bên. **Attach Existing Terminal** dùng cùng PTY ID theo quy tắc hiện có. Close tab xử lý theo lifecycle đã công bố và khác Terminate. Kiểm lần mở/restore có hoặc không có PTY, khi chuyển checkout, khi cùng bấm lệnh hai lần và khi response spawn thất lạc. Chỉ một lớp đọc danh sách session khi switcher cần. Giữ hủy request cũ theo scope nếu bổ sung lazy list.

#### Thứ tự vá canvas và bằng chứng cần giao

1. **CA1 — Kiểm kê entry.** Lập bảng đối chiếu từng ID canonical/alias trong catalog, contribution, picker, palette, route, Right Sidebar, menu và storage. Ghi người sở hữu, scope, lúc được hiển thị, trạng thái thiếu capability và renderer thật. Chốt các entry dùng chung và sửa sai nhãn Quant. Kiểm search tìm được cả tài nguyên nâng cao đã cho phép.
2. **CA2 — Làm Terminal trước.** Dùng pane terminal làm lát cắt cho chrome ít nhất và phân biệt mở tab với khởi chạy. Ghi ảnh PTY đang chạy, trạng thái mất kết nối và split hẹp. Đối chiếu số lần spawn cùng workspace/command ID. Giữ scrollback, copy/paste và resize.
3. **CA3 — Gọn Assistant.** Sửa thứ tự xuất hiện trong menu. Truy luồng chat → Draft → Outbox và task detail. Lấy item đúng ID, giữ draft chưa lưu, giữ scope người nhận và receipt. Mở tab Assistant từ menu mới và link/restore cũ trước khi bỏ bản sao trong Right Sidebar. Contacts, Calendar và Notes vẫn tra được trong Quick Open.
4. **CA4 — Áp dụng sang Coding, Research, Quant và các pane chung.** Migrate alias theo cặp object/mode, không gộp trên title. Entry khó phân biệt ưu tiên đổi nhãn và vị trí trước. Kiểm trải nghiệm full width, ngang/dọc split, hai Right Sidebar mở, cửa sổ hẹp và chữ lớn. Không đổi transport hay schema chỉ để dời nút.
5. **CA5 — So chi phí khi chạy và bằng chứng UX.** Đếm số hàng chrome, điểm lặp thao tác, số query ở tab ẩn và số bước mở đúng object trước/sau. Kiểm hidden pane chỉ giữ state cần thiết, các cơ chế refresh/observer biết khi view bị ẩn, runtime do lifecycle owner quản lý. Dùng layout đã lưu có alias cũ và so snapshot sau restore. Chạy hai quality gate desktop khi có sửa mã, rồi kiểm Tauri riêng cho PTY, browser/emulator, menu và focus.

Điều kiện hoàn tất: trong trạng thái chạy bình thường Terminal không có hàng điều khiển nội dung cố định ngoài khung xterm; Assistant mở draft/task/receipt theo đúng record; cả bốn lens có màn hình trống và tìm kiếm đúng ngữ cảnh; mọi alias đã lưu mở đúng object/mode hoặc báo unavailable có lối sửa; cửa sổ hẹp giữ được hành động chính và focus. Báo cụ thể entry nào chuyển xuống menu, phần state nào giữ khi ẩn, cổng đã chạy và lỗi nào thuộc baseline.

## 1. Kết luận và phạm vi bằng chứng

Custos có nền tảng để phát triển thành SADE. Bốn workbench có contribution và router riêng, Rust tách contracts, engine, storage và integrations. Một đường đọc workspace truy được từ TypeScript tới repository SQLite. Tuy nhiên còn những control mà đường render đứt, RPC trả dữ liệu rỗng cố định, adapter báo thành công dù không giao việc và mobile chưa qua typecheck. Chưa đủ cơ sở ký nghiệm thu toàn sản phẩm.

| Phạm vi trong apps | Đã khảo sát trong đợt này | Ý nghĩa đối với phát hành |
|---|---|---|
| desktop/ui | Inventory 306 file src, entry routes, shell, registry, bốn router, Files, transport, CSS và Studio chạy trong browser ở trạng thái offline | Build đạt. Có đường tới pane bị đứt và lỗi đọc bị trình bày thành rỗng |
| desktop/native | Tauri entry, lifecycle, cầu nối custos_request và cấu hình đóng gói | Cần kiểm chứng native window, IPC, browser con, quit/reopen trên bản đóng gói |
| mobile/ui và mobile/native | Expo routes, home tabs, Guard, translator, response adapter, alias tới native/core, cấu hình TS | Typecheck thất bại. Chưa chứng minh parity LAN/relay hay hành vi trên thiết bị |
| daemon | API contexts, admission, application handlers, workspace, outbox và experiment | Từng phương thức cần đối chiếu ngữ nghĩa, shape, authority và trạng thái trả về |
| cli | Entry Rust dùng SDK LocalApiClient, nhóm lệnh task, worktree, supervision, outbox | Dùng làm client đối chiếu cùng profile, cùng ID với desktop. Chưa chạy lifecycle CLI trong đợt này |
| cloud | Binary chọn push adapter, implementation push, vai trò relay | Chỉ xác nhận được wiring trong mã. Delivery và reconnect cần bằng chứng riêng |
| website | Website local có route Features, Bots, Plugins, Docs và build đồng bộ docs | Git bỏ qua cả apps/website, không có file tracked ở đường dẫn này. Cần xác định nguồn phát hành trước khi đưa cổng kiểm thử website vào CI |

Đây là khảo sát toàn bộ **các ứng dụng và ranh giới giữa chúng**, đọc sâu theo luồng có rủi ro. Mobile riêng đã có hơn 5.000 mục trong inventory UI của rg, bao gồm cả test và tài nguyên. Chưa kiểm từng control thủ công hoặc chạy mọi nền tảng. Bản inventory 4.448 control trong docs hiện có mô tả Orca/Open Science, nên cần lập inventory cho chính Custos. [Inventory tham chiếu](workbench-control-inventory-panels.md)

## 2. Những phát hiện quyết định thứ tự sửa

| Ưu tiên | Bằng chứng ở working tree | Tác động và cách đóng vấn đề |
|---|---|---|
| P0 mobile build | TS2307 ở MobileHomeGuardTab, hai transport HTTP/SSE và relay WS, rpc-params-catalog.part5. TS2322 ở rpc-operation-compile-fence. WorkbenchModels và TransportPorts hiện nằm trong native/core/domain, TS alias trỏ tới native/core | Khôi phục import đúng owner và tìm nguồn thật của reference-params. Giữ kiểm tra exhaustiveness. Chạy typecheck production, typecheck tests và khởi động bundle |
| P0 dữ liệu giám sát | Daemon compute.rs nhánh v1.experiment.list luôn trả attempts rỗng. Mobile Guard dùng chiều dài làm số experiment. Mobile response adapter trả stats.summary với token, cost, activeRuns đều bằng 0 và host.platform cố định darwin | Trả dữ liệu từ projection thật có scope, hoặc trạng thái unavailable. Test phân biệt số 0 thực, chưa tải, dữ liệu cũ, thiếu capability và lỗi đọc |
| P0 nếu phát hành push | apps/cloud/src/main.rs khởi tạo NoopPushAdapter. send trả Ok. Cùng crate có EnvConfiguredPushAdapter | Công bố rõ khả năng giao thông báo theo cấu hình. Kiểm chứng accepted, failed, suppressed và biên nhận upstream riêng. Chỉ tuyên bố delivered khi có bằng chứng tương ứng |
| P1 tab không tới pane | Super-Bots có trong DEFAULT_RESOURCES, danh sách panes của Coding và có nhánh render trong coding/router.tsx. supportedTabTypes của Coding thiếu bots. ResourceContent chỉ gọi domain router khi registry tìm được owner, rồi rơi về UnavailableResource | Chốt owner Personas/Bots dựa trên phạm vi cross-workbench. Cho menu, command palette, restore và link dùng cùng bảng phân giải. Regression bắt buộc mở được tab qua entry thực |
| P1 dữ liệu cũ và scope | FilesChangesView.loadWorkspaces tự tải, giữ list riêng, fallback phần tử đầu và catch thành []. AppContext cũng sở hữu registry. Trong coding/router, Files và Agents có thứ tự fallback workspace khác nhau | Dùng registry chung cho lựa chọn. Tab đã pin theo checkout giữ ID vật lý. Stale/error có nút retry và chặn mutation khi binding không xác định. Kiểm hai repo có file trùng tên |
| P1 lệnh có vẻ thành công | ResourceContent cấp callback async rỗng cho advance/complete/cancel khi thiếu handler và trả object ép any cho create | Sửa ở contract của TasksPane. Nếu thiếu command thì UI hiển thị lý do. Test cả entry được cấp handler và entry thiếu handler. Chưa xác nhận mọi entry đều gặp nhánh fallback |
| P1 biên dịch nghĩa giữa mobile và daemon | Translator ánh xạ terminal.clearBuffer sang terminal.read, automation.update sang jobs.toggle, project/repo/worktree list cùng sang workspaces.list. Adapter còn xử lý một số domain disabled bằng danh sách rỗng | Lập cặp yêu cầu/kết quả cho từng call site. Chỉ giữ alias có cùng hậu điều kiện hoặc có projection tường minh. Toggle, edit và thao tác local trên buffer cần test riêng |
| P1 phân cấp thông tin | Quan sát Studio offline tại 1280×720 thấy banner “Saved work could not be loaded”, sidebar “No projects currently open”, canvas mời “New conversation”, status bar có “AgentHub” và “Idle”. Header sidebar bị cắt thành “Project W…” trong khi badge MONOREPO còn đủ | Khi nguồn chính offline, giữ layout, ưu tiên một hành động phục hồi. Project và Idle phải có nguồn hoặc nhãn stale/unknown. Nhường chỗ cho tên trước badge. Đo lại khi online và khi chỉ một nguồn lỗi |
| P2 CSS và bàn phím | index.css nạp hai sheet workbench.css và workbenches.css cùng layer với components, forms, canvas. Có override tooltip và quy tắc tắt outline/box-shadow của composer. Resource tabs đã có aria-selected, phím điều hướng và splitter điều khiển bằng phím | Kiểm computed style trên phần tử focus và container thực tế. Hợp nhất theo selector có xung đột đã đo. Bảo toàn reduced-motion, thao tác phím và theme |
| P2 ngôn ngữ điều hướng | TopBar đặt Workbench Lens cạnh ScreenSwitcherBar. Rail có Workspaces/Supervision. Canvas có resource tabs. Lab, Runs và Training lại mở cùng LabPane với initialView khác nhau. Quant có alias alphastudio/riskaudit ở router nhưng getTabType không liệt kê hai alias trong nhóm bổ sung | Phân biệt rõ đích điều hướng, screen khôi phục, tài nguyên và chế độ xem bên trong pane. Test từng alias cũ ở điểm restore thực, kể cả khi lớp trước đã normalize |

Điểm đối chiếu trong mã: [resource catalog](../../apps/desktop/ui/src/components/workbenches/workbenchResources.tsx), [registry](../../apps/desktop/ui/src/components/workbenches/registry.tsx), [render và callbacks](../../apps/desktop/ui/src/components/workbenches/ResourceContent.tsx), [Files](../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesChangesView.tsx), [mobile adapter](../../apps/mobile/ui/src/transport/custos/custos-response-adapter.ts), [mobile translator](../../apps/mobile/ui/src/transport/custos/custos-rpc-translator.ts), [compute handler](../../apps/daemon/src/application/compute.rs), [cloud binary](../../apps/cloud/src/main.rs).

## 3. Bố cục đề xuất và quyền sở hữu mỗi khung

| Thành phần | Câu hỏi người dùng cần trả lời | Nội dung và hành vi đề xuất |
|---|---|---|
| Rail toàn ứng dụng | Tôi đang làm việc hay đang giám sát? | Studio, Supervision, truy cập History và Settings. History cho phép quay đúng task/session/run. Connections mở đúng mục trong Settings |
| Workbench lens | Tôi đang dùng công cụ chuyên môn nào? | Hiển thị tên lens đang chọn. Dùng một nhãn sản phẩm nhất quán cho mỗi canonical ID. Mở lens khôi phục lựa chọn gần nhất của lens. “Mở cuộc trò chuyện này trong…” giữ journal. Tạo bước công việc hoặc fork là lệnh riêng |
| Sidebar | Công việc gắn với đối tượng nào? | Coding hiển thị Project → Repository → Worktree. Assistant ưu tiên hội thoại/task, Research ưu tiên nguồn/corpus, Quant ưu tiên chiến lược và dataset. Chỉ yêu cầu checkout ở thao tác thật sự cần file vật lý |
| Screen | Tôi muốn trở lại cách bố trí nào? | Screen lưu nhóm tab, split, tab focus và binding. Dồn tạo, pin và preset vào menu layout. Một screen mặc định chỉ cần tên ngữ cảnh. Người dùng vẫn mở thêm screen được |
| Resource tab | Tôi đang mở đối tượng nào? | Tab đặt tên theo đối tượng, có chỉ dẫn scope khi trùng tên. Hai cách mở cùng resource và cùng binding focus tab hiện hữu. Cho phép mở bản nhìn thứ hai khi người dùng chủ động split |
| Canvas | Tôi phải xem hoặc làm gì tiếp? | Một nội dung chính và một thao tác phù hợp trạng thái. Search/filter áp dụng cho danh sách ngay bên dưới. Đưa lịch sử, metadata và thao tác hiếm ra khỏi toolbar chính |
| Inspector và composer | Agent nhắm tới đâu, vì sao cần tôi? | Composer ghi đích session/task/worktree. Inspector theo selection, cho xem scope, quyền, nguồn, criteria, evidence, chi phí, quyết định pending và receipt. Đóng inspector giữ run tiếp tục |
| Status và overlay | Hạ tầng có phản hồi không? | Status tóm tắt host/daemon, thời điểm đồng bộ. Lỗi cục bộ nằm cạnh content phụ thuộc nó. Modal dành cho quyết định hoặc nhập liệu ngắn, focus trở lại nút gọi |

### Nội dung mặc định từng workbench

| Workbench | Hành trình chính | Chuyển vị trí các tab/chế độ đang chồng nhau |
|---|---|---|
| Assistant | Conversation → Draft → Review recipient/content → Outbox → Receipt | Notes là tài liệu theo session. Contacts/Calendar phục vụ chọn nguồn hay đối tượng. Outbox phân biệt nháp, đang chờ, đã duyệt, đang gửi, uncertain và có receipt |
| Coding | Chọn checkout → mở file/diff → chạy agent hoặc terminal → xem run → review evidence | Files/Changes là hai chế độ theo cùng path/revision. Activity là timeline run, DAG là cách xem quan hệ, Evidence là nơi quyết định. Worktree Manager cho quản lý checkout, tree là nơi chọn checkout. Giữ deep link tới từng mode |
| Research | Literature → chọn nguồn → Findings/Claims → Lab → Artifacts → Synthesis | Lab dùng một ngữ cảnh experiment. Notebook, runs, training chuyển view trong ngữ cảnh ấy. Mở run/artifact riêng khi người dùng chọn đối tượng cụ thể. Handoff ghi nguồn, claim và ID task đích |
| Quant | Dataset + strategy → Backtest → Tearsheet → Risk review → Execution | Gắn strategy ID, data version và run vào từng kết quả. Gắn nhãn simulation tại điểm đọc và điểm duyệt. Execution có target, authority và receipt riêng |
| Dùng chung | Mở resource hoặc điều tra một run từ nhiều lens | Browser/simulator, terminal, fleet, bots và run inspector cần một owner cho lifecycle. Mỗi lens được phép mở theo capability. Supervision tổng hợp across-workbench và trả người dùng về đúng resource/run |

Ví dụ nghiệm thu desktop. Mở diff của file ở checkout A, chuyển sang checkout B, vào Supervision rồi mở lại run A. Người dùng phải đọc được cả checkout lẫn revision của diff A. Terminal của B vẫn mang binding B. Nếu checkout A bị xóa, hiển thị nguyên nhân và hành động chọn lại. Không tự gán diff cũ cho B.

## 4. Thiết kế hệ thống và tiêu chí OOP thực dụng

Luồng đọc đã truy được trong mã là Files → DaemonClient.listWorkspaces → Tauri custos_request hoặc HTTP → v1.workspaces.list → daemon workspace lifecycle → coordinator → workspace store. Handler trả lỗi riêng khi coordinator chưa cấu hình. Files hiện có thể xóa danh sách ở nhánh catch. Đây là ví dụ hạ tầng đã có ngữ nghĩa lỗi nhưng UI làm mất thông tin. [Client](../../apps/desktop/ui/src/api/daemon_client.ts), [handler](../../apps/daemon/src/application/workspaces/lifecycle.rs), [coordinator](../../platform/engine/src/resources/workspace/coordinator.rs), [storage](../../platform/storage/src/repositories/workspace.rs).

- **Encapsulation.** AppContext giữ danh tính và projection chung. ScreenContext giữ layout, selection và restore. Pane sở hữu trạng thái trình bày tạm thời. Daemon sở hữu trạng thái thực thi và receipt. Viết quy tắc theo từng ID, ai tạo, ai đổi, ai được cache, lúc nào hết hạn.
- **Trách nhiệm đơn nhất.** Contribution mô tả tài nguyên. Router chọn renderer. Application handler kiểm tra điều kiện nghiệp vụ và gọi port. Adapter làm I/O. Chỉ tách component/service ở điểm có hai lý do thay đổi độc lập, ví dụ Files vừa quản registry vừa đọc file.
- **Thay thế được adapter.** Native IPC, HTTP, relay và CLI có thể khác giao thức vận chuyển, nhưng cùng một nghiệp vụ phải thống nhất scope, kiểu lỗi, hậu điều kiện và quy tắc lặp lệnh. Một adapter disabled phải biểu diễn được unavailable. Một lệnh mất phản hồi cần tra lại theo command ID trước khi cho thử lại.
- **Phụ thuộc hướng vào contract.** Tận dụng các nhóm KernelServices, EnvironmentServices, ProviderServices, WorkbenchServices và port hiện có. Giữ domain thuần, SQLite single-writer và effect qua permit. Kiểm qua command → admission → handler → durable event/receipt → subscription/refetch → UI. Không suy ra permit từ nút đang enabled.
- **Vòng đời.** Unmount pane hủy subscription/read đã lỗi thời. Run, PTY, notebook kernel và lệnh gửi ra ngoài có vòng đời riêng do owner quản lý. Đóng tab, đổi lens, mất mạng, restart phải có test riêng. Mỗi thao tác có tác động phải xác định rõ ai reconcile trạng thái uncertain.

Mẫu sổ hợp đồng cần hoàn thành ở đợt 0. Mỗi dòng ghi entry, resource ID, owner, scope bắt buộc, action/capability, RPC và dạng reply, handler, nguồn lưu, trạng thái lỗi, đường quay lại, test và mức bằng chứng. Ghi riêng “có mã”, “đã chạy tích hợp” và “đã chạy từ UI đóng gói”. Ví dụ:

| Entry | Binding và đường thực thi | Kiểm chứng cần bổ sung |
|---|---|---|
| Coding / Files | workspace_id → list/read/diff → workspace coordinator + Git adapter | Đổi A/B lúc đọc chậm, daemon ngắt, không hiển thị file hoặc cho stage sai checkout |
| Assistant / Outbox | task_id + item ID → list/approve/dispatch → OutboxPort | Mất phản hồi sau dispatch, reopen cùng item, chỉ một effect, trạng thái uncertain hoặc receipt xác thực |
| Research / Guard | host + experiment → experiment.list → compute handler | Có một attempt thật trong kho test, refresh trên mobile thấy đúng identity và count |
| Quant / Execution | strategy + order + authority → orders.create/approve → handler chuyên miền | Dùng chế độ mô phỏng có nhãn, thiếu permit phải bị từ chối, không phát lệnh thật trong QA |
| Mobile / relay | paired host + session → translator → HTTP/SSE hoặc WS relay → daemon | Hai đường trả cùng kết quả và lý do từ chối. Đổi host giữa request, replay event, thiết bị offline rồi resume |
| Cloud / push | device + wake → adapter → upstream → trạng thái | Phân biệt chưa cấu hình, upstream đã nhận, upstream từ chối, thiết bị nhận khi có xác nhận |

## 5. Thứ tự thực hiện và điều kiện kết thúc từng đợt

| Đợt | Chủ trì đề xuất và đầu việc | Phụ thuộc và điều kiện nghiệm thu |
|---|---|---|
| 0. Chốt baseline | Product + desktop + daemon. Lập inventory từ routes, DEFAULT_RESOURCES, contribution, alias, palette, menu, IPC/RPC và từng mobile route. Chụp fresh/returning/offline ở cửa sổ hẹp và rộng. Đánh dấu giữ, gộp, đổi nhãn, bỏ entry, hoặc chờ capability cho từng control | Có dòng cho mọi entry reachable. Bất đồng về Bots, lens/rail, scope Assistant/Research và nguồn website có quyết định rõ. Đổi ranh giới đã thống nhất phải cập nhật Custos.md, topic spec và catalog theo AGENTS.md |
| 1. Khôi phục độ tin cậy | Mobile + daemon/cloud. Sửa 5 lỗi compiler, số liệu cố định và push no-op. Desktop xử lý fallback lệnh rỗng, lỗi registry, owner Bots. Đưa mỗi lỗi vào regression nhỏ trước khi sửa | Có thể làm song song với inventory. Mobile build/typecheck hoạt động. Mỗi trạng thái empty/success đều có nguồn. Chạy lại bản ghi có dữ liệu và thiếu capability |
| 2. Chuẩn hóa identity và điều hướng | Desktop shell + workbench owners. Đồng bộ catalog–contribution–renderer, alias restore, scope key và selection. Tách lệnh mở lens, bind session, add step, fork. Chốt nơi đặt từng action rail/sidebar/tab/inspector | Sau đợt 0. Restore layout cũ, deep link, back/forward, split, zoom và mở lại tab đúng object. Điều hướng không phát mutation. Không mất draft khi migrate |
| 3. Làm trọn một lát cắt Coding | Shell + Coding + runtime. Xử lý đường từ chọn worktree, Files/Diff, agent/terminal, run, evidence, quyết định và receipt. Dùng lát cắt này để chốt pane header, list/detail, inspector, hiệu lực action, thông báo lỗi và focus | Sau lỗi scope đợt 1 và identity đợt 2. Hai checkout trùng tên file, đối tác phản hồi chậm, mất kết nối giữa lệnh, restart trong lúc run. Kiểm cùng ID từ desktop và CLI |
| 4. Hoàn thiện ba miền còn lại | Chủ sở hữu từng pack. Assistant đi hết Draft→Receipt. Research đi hết Source→Claim→Artifact→Coding handoff. Quant đi hết Dataset→Backtest→Risk→Execution mô phỏng. Chuyển các panel phụ vào đúng vị trí theo bảng trên | Sau lát cắt tham chiếu. Mỗi miền có hành trình dùng được khi có dữ liệu, khi chưa có, khi quyền bị từ chối và khi reopen. Không để mất nguồn hoặc scope khi chuyển lens |
| 5. Đồng bộ các ứng dụng | Mobile + native + cloud + CLI + website. Lọc tab theo host/capability, rà ngữ nghĩa từng translator, reconnect và pairing, chạy native lifecycle, xác minh push, so kết quả CLI, đối chiếu website với tính năng thực có trong gói | Sau khi contract liên quan đã chốt. Chạy trên bản desktop đóng gói và thiết bị mobile. Website từ nguồn phát hành xác định, deep links tài liệu hoạt động, feature chỉ dẫn đúng khả năng |
| 6. Nghiệm thu phát hành | QA + product. Test bằng bàn phím, screen reader, thu hẹp cửa sổ, scale chữ, dark/light; đo thời gian mở lens đến dùng được, số RPC khi đổi selection, số subscriber sau close/reopen. Test upgrade bằng snapshot phiên bản trước | Chốt budget hiệu năng theo baseline đợt 0 trên máy tham chiếu. Không còn lỗi sai scope, mất draft, tác động lặp hoặc trạng thái thành công giả. Mọi capability quảng bá có bằng chứng runtime hoặc được gắn trạng thái chính xác |

Mỗi đợt chia PR theo hành trình người dùng. Đưa alias và bộ đọc layout cũ vào trước thay đổi ghi format mới. Fixture từ layout cũ phải khả dụng xuyên suốt quá trình chuyển đổi. Khi rollback, bản cũ cần đọc lại layout hoặc có snapshot phục hồi, và việc rollback giao diện không được phát lại lệnh nghiệp vụ.

## 6. Ma trận nghiệm thu UX và kỹ thuật

- **Người mới và người quay lại.** Nhờ người dùng thực hiện lần lượt chọn checkout, tìm bằng chứng run, trở lại một draft và giải thích vì sao một thao tác bị khóa. Ghi lần bấm nhầm, thời gian tìm đích, lúc phải hỏi trợ giúp. Đối chiếu cùng kịch bản và dataset trước/sau. Các kết luận về mức dễ hiểu hiện là đánh giá chuyên môn, cần xác nhận qua quan sát này.
- **Hình ảnh.** So Studio, History, Supervision, Settings và mỗi workbench ở 1280×720, 1440×900, split hẹp, zoom chữ 200%, dark/light. Kiểm tên dài, nhiều tab, tiếng Việt và trạng thái focus. Với chữ thường dùng ngưỡng tương phản 4.5:1, chữ lớn 3:1 theo phạm vi áp dụng. Kiểm tablist/tab/tabpanel, phím mũi tên, focus sau đóng tab và dialog. [W3C Contrast Minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [WAI-ARIA Tabs Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
- **Tích hợp.** Dùng daemon thật với profile và thư mục thử riêng cho luồng có ghi. Đối chiếu cùng task/run/command ID qua desktop, CLI, mobile với receipt của daemon. Chạy lại sau kill/restart daemon giữa request và response, resume sau mất event, đổi host/worktree liên tiếp, thiếu pack/provider và permission bị thu hồi.
- **Các cổng sẵn có.** Desktop build + canvas smoke; model catalog + xtask checks; mobile typecheck, typecheck:tests và vitest; Rust contract schema/provider; E2E three_lenses, daemon_process_slice, controlled_effects_proof_closure và từng vertical golden; browser-native-smoke trên Tauri. Test engine dùng in-memory SQLite cung cấp bằng chứng nghiệp vụ, cần ghép với tương tác UI đóng gói và kho bền trên đĩa.
- **Điều kiện gọi ổn định.** Người dùng xác định đúng task, đích thao tác và authority trước khi gửi. Mọi success quan trọng truy về được receipt hoặc dữ liệu nguồn. Refresh/reopen cho kết quả nhất quán. Bên cạnh từng hành trình có phiên bản, môi trường, kết quả và lỗi còn mở.

### Kết quả đã chạy ngày khảo sát

Desktop TypeScript/Vite build đạt. Bộ canvas, model catalog và xtask smoke đạt 80/80. Hai script check_layering và check_deps đạt trong phạm vi rule hiện có. Mobile production typecheck có 5 lỗi. Studio offline đã quan sát trực tiếp trong browser. Native Tauri E2E, thiết bị mobile, Rust golden suite, upstream push và các thao tác provider/kernel chưa được chạy lại trong đợt lập kế hoạch. Các tiêu chí đợt 0–6 là tiêu chí nghiệm thu đề xuất.

Tham chiếu nội bộ: [đặc tả sản phẩm](../../Custos.md), [hợp đồng SADE và hành trình workbench](../architecture/sade-agent-system-design.md), [catalog kiến trúc](codebase-architecture.md), [đợt xác minh desktop trước](desktop-ui-verification.md).

## 7. Tiến độ vá tiếp sau khảo sát — 01/12/2026

### Đã xử lý trong working tree

- Desktop: sửa owner/routing Bots và Notebook, lỗi đồng bộ workspace Files, trạng thái lỗi đọc và mutation stale, callback tác vụ giả, Outbox và focus style. Header sidebar giữ được tên workspace. Chi tiết các thay đổi UI trước đó nằm trong [desktop UI verification](desktop-ui-verification.md).
- Mobile build: sửa import theo owner thật ở `native/core`, loại các import reference params không tồn tại và ghi rõ hai RPC chưa có shared schema vào danh sách gap. Production typecheck và test typecheck đã chạy lại.
- Research/Guard: `v1.experiment.list` đọc `ExecutionAttempt` từ repository SQLite theo `created_at`; test API tạo attempt rồi đọc lại cùng ID. Lỗi thiếu store hoặc đọc/deserialize thất bại được trả về, không bị biến thành danh sách rỗng.
- Host status: `v1.health` trả protocol version, app version và OS đã chuẩn hóa từ daemon; `host.platform` dùng kết quả health. Client không tự gắn `darwin`, version, machine name hay capability cố định.
- Stats: daemon không còn nuốt lỗi task/automation store thành số không. Mobile bỏ các trường không có nguồn thật và phép gán sai pending permission thành số PR; khi daemon chưa cung cấp metric tương ứng, Home không dựng tổng giả.
- RPC: bỏ alias `terminal.clearBuffer → terminal.read`, `automation.update → jobs.toggle`, `worktree.show → tasks.get`, `worktree.create → workspaces.create`, cùng các alias inventory project/repo/group/folder/setup/worktree/automation sang một endpoint chung. Các catalog legacy này chưa có endpoint Custos có cùng owner và shape, nên giờ không báo thành công với dữ liệu sai. Bỏ adapter sinh list automation/worktree giả và success rỗng cho connector, accounts, stats, host platform.
- Cloud push: binary dùng `EnvConfiguredPushAdapter`. Adapter gửi token tới `CUSTOS_PUSH_UPSTREAM_URL`, trả lỗi nếu thiếu token/upstream, HTTP ngoài loopback, request lỗi hoặc upstream non-2xx. Chỉ ghi nhận “upstream accepted”; đây chưa phải biên nhận thiết bị đã nhận.
- Mobile QA plumbing: sửa Vitest include glob theo `src/`, ánh xạ alias TS và dùng stub test-only cho Expo Crypto / SVG. Sản phẩm mobile không dùng các stub này.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| Desktop `npm run build` | Pass; 3.072 module được build |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 72/72 |
| Mobile production typecheck | Pass |
| Mobile test typecheck | Pass |
| Mobile Vitest | Pass, 59 suite / 210 test |
| `cargo test -p custos-storage --lib experiment_attempt --offline` | Pass, 5/5 |
| `cargo test -p custos-daemon --lib --offline` | Pass, 118/118; cần quyền loopback và thư mục staging tạm trong sandbox |
| Cloud tests | Pass, 8/8; gồm upstream accepted, thiếu cấu hình và chặn HTTP ngoài loopback |

### Còn mở, cần bằng chứng ngoài unit/build

- Chưa có nghiệm thu trực quan native trên macOS/Windows/Linux, bàn phím/screen reader, cửa sổ hẹp và scale chữ. Build + canvas smoke không chứng minh app window hoạt động end-to-end.
- Chưa chạy app mobile trên iOS/Android thật, pairing LAN/relay, reconnect và đồng bộ host với dữ liệu thực.
- Chưa có endpoint push thật hoặc APNs/FCM xác nhận thiết bị; môi trường QA chỉ xác nhận HTTP 2xx của upstream giả.
- Các journey provider, GPU/kernel, Quant execution và website nguồn phát hành chưa có credentials/runtime hoặc nguồn website tracked để chứng minh. Không được coi API list rỗng là tính năng đã hỗ trợ.
- `cargo fmt --all -- --check` đang thất bại ở nhiều file đã tồn tại trong working tree. Chưa áp dụng formatter toàn workspace vì sẽ sửa hàng loạt file ngoài phạm vi và ghi đè định dạng của thay đổi người dùng.

Vì các cổng này phụ thuộc máy/thiết bị, dịch vụ có cấu hình hoặc quan sát người dùng, chưa thể gọi toàn bộ sản phẩm đã nghiệm thu ổn định. Các lỗi có thể sửa và xác minh cục bộ ở đợt tin cậy đã được vá; các cổng còn mở phải được đóng bằng bằng chứng runtime cụ thể, không bằng suy luận từ build.

## 8. Tiếp tục triển khai Quant và kiểm tra hợp đồng lỗi — 03/12/2026

### Đã sửa trong working tree

- Quant UI dùng identity Task + strategy cho lựa chọn, backtest, tearsheet, risk review và execution. API không còn tự dựng Task giả; order/position/fill truy vấn theo Task, migration `0044_quant_position_task_scope.sql` để lại position cũ ở trạng thái không gán thay vì suy đoán ownership.
- Gate rủi ro lấy fill, position, tearsheet và notional từ repository, dùng ngưỡng chuẩn phía server, bỏ qua risk state và ngưỡng client gửi lên. Khi Task có lịch sử thực thi mà streak/drawdown chưa thể chứng minh, gate từ chối thay vì giả định bằng không.
- Close position xác nhận Task, strategy, direction `long|short`, vị thế đúng scope và quantity không vượt số đang giữ trước khi xin permit. Bài kiểm thử gate cố tình gửi ngưỡng client thấp và cao để xác nhận giới hạn server không bị thay đổi; lifecycle có ca direction sai.
- Order/close API giờ kiểm chứng và tiêu thụ permit với đúng Task, capability và digest payload; chuỗi permit giả, sai Task, sai thao tác hoặc replay không được chấp nhận. `auto_issue` chỉ phát permit cho hành động mô phỏng paper do server xác định; live/high-risk vẫn cần đường human approval chuyên biệt và hiện fail-closed.
- RPC kill-switch và orderbook trả lỗi payload không hợp lệ thay vì chạy với DTO fallback. Kill-switch chỉ hủy draft/awaiting-permit local; approved/routed giữ nguyên và được đếm riêng vì OutboxPort chưa có transition hủy. Reply/UI nói rõ broker không được gọi; không còn outbox tới broker với permit giả. Lỗi đọc market bars, đọc strategy và ghi strategy trong Quant được truyền lên thay vì biến thành dữ liệu rỗng hoặc thao tác thành công một phần không báo lỗi.
- QuantPack không còn giữ một OutboxPort không dùng; daemon chỉ cấp repository Quant cho pack. Mutations cần outbox vẫn do application/service owner gọi sau khi kiểm chứng permit.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `cargo check --workspace --all-targets --offline` | Pass; còn các cảnh báo dead-code persona đã có từ trước |
| `cargo test -p custos-workbench-quant --offline` | Pass, 38/38; gồm migration legacy và kiểm tra chạy lặp |
| `cargo test -p custos-daemon --offline api::tests::quant::` | Pass, 18/18 sau kill-switch local và bỏ QuantPack OutboxPort không dùng |
| Desktop `npm --prefix apps/desktop/ui run build` | Pass, 3.076 module |
| `node Custos/tests/desktop/canvas-smoke.mjs` | Pass, 67/67 |
| `git diff --check` | Pass |
| `cargo xtask check-boundaries` | Fail đúng hai giới hạn file tồn tại ngoài phần Quant: daemon executor 605 dòng và generated Mermaid 2.752 dòng |
| `cargo test -p custos-daemon --offline` | Pass, 120/120 |

### Còn mở

- Chưa có live/native Quant execution hoặc broker integration; các thử nghiệm hiện tại chỉ chứng minh local daemon và paper settlement.
- Risk history của Task đã có execution fill còn fail-closed khi chưa có đủ dữ liệu để tính streak/drawdown; cần một nguồn risk evidence có provenance và test cho các chuỗi thắng/thua, nhiều symbol và mở vị thế trước khi nới gate.
- Các sửa lỗi giao diện và state scope khác trong kế hoạch vẫn cần ma trận visual/native, keyboard, light/dark, cửa sổ hẹp và restore/deep-link; các cổng build/smoke không chứng minh các trường hợp đó.

## 9. Right Sidebar không che tối canvas khi chuyển sang drawer — 03/12/2026

Khi chiều rộng vùng canvas nhỏ hơn ngưỡng sidebar + Right Sidebar, RightSidebar chuyển sang drawer để giữ nội dung đọc được. Backdrop giờ trong suốt, bỏ blur/overlay tối; vùng ngoài panel vẫn nhận click để đóng, còn Escape, focus trap và focus trả về nút mở được giữ nguyên. Kết quả kiểm trực tiếp ở Studio tại viewport 933×928: canvas phía sau vẫn sáng và outside-click đóng drawer. Production build pass; canvas smoke 68/68, gồm regression xác nhận drawer dùng backdrop trong suốt và giữ Escape/outside-close.

## 10. Chuẩn hóa trạng thái quota provider — 03/12/2026

Parser giữ nguyên từng cửa sổ quota, đơn vị phần trăm đã chuẩn hóa, thời điểm reset và trạng thái chưa biết; Copilot chấp nhận cả schema compatibility snake_case và schema `quotaSnapshots` camelCase được tài liệu hóa, gồm unlimited `entitlementRequests: -1`. Quota unlimited không còn bị biểu diễn như một giới hạn hữu hạn còn 100%. Usage Monitor và status-bar popover đều hiện `Unlimited`, không vẽ thanh tiến độ hữu hạn hoặc coi cửa sổ đó là cạn. Mọi quota hiện được đọc qua các endpoint tương thích theo provider nên nguồn được đánh dấu `provider_compatibility`; giao diện nói rõ endpoint có thể thay đổi. Account key không có quota endpoint phù hợp vẫn giữ trạng thái unsupported/unavailable, không được biến thành 0.

Đây chưa phải chứng nhận quota live ổn định: các đường hiện tại gồm endpoint `wham/usage`, `api/oauth/usage`, `copilot_internal/user` và Google `v1internal` (xem [quota probe](../../platform/integrations/src/models/routing/probe/quota.rs)). GitHub hiện tài liệu hóa quota qua Copilot SDK `account.getQuota`, còn Google mô tả `cloudcode-pa.googleapis.com` là API nội bộ và các metric Code Assist chính thức là metric project-level; vì vậy cần adapter chính thức/được hỗ trợ cho từng nguồn trước khi quảng bá bảo đảm lâu dài. [GitHub Copilot usage and billing](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing), [Google Code Assist monitoring](https://docs.cloud.google.com/gemini/docs/codeassist/monitor-gemini-code-assist), [Google Code Assist setup](https://docs.cloud.google.com/gemini/docs/codeassist/set-up-gemini)

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `cargo test -p custos-integrations --offline probe::tests::quota_and_copilot` | Pass, 6/6; gồm Copilot unlimited và hai schema quota |
| `cargo test -p custos-integrations --offline` | Pass, 1.052 passed / 2 ignored; doc-test cũng pass (1 ignored) |
| Desktop `npm --prefix apps/desktop/ui run build` | Pass; 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 68/68 |
| `git diff --check` (các file quota) | Pass |

Không gọi endpoint live bằng credential người dùng trong đợt này; độ đúng với tài khoản/provider thật vẫn cần nghiệm thu riêng.

## 11. Thu gọn Terminal workbench — 03/12/2026

Session picker trước đây chiếm riêng một hàng context dưới toolbar, đẩy terminal xuống dù đây là màn hình có một mục đích. Picker đã chuyển lên toolbar của terminal; shell, chọn/attach session, trạng thái chạy và các lệnh refresh/stop/clear giữ nguyên. Terminal không còn thêm hàng điều khiển riêng trước canvas. Build desktop và canvas smoke 68/68 pass; chưa có session terminal thật trong UI để kiểm chứng tương tác attach/run.

## 12. Mouse và keyboard cho strategy list — 03/12/2026

Quant Strategy Explorer dùng `div` có `onClick` cho mỗi strategy nên chỉ tương tác chuột trái và không có hành vi semantic cho keyboard/screen reader. Row hiện là button thật với `aria-pressed`, vẫn mở đúng Tearsheet khi chọn; right-click và phím Context Menu / Shift+F10 mở menu có hành động Open Strategy Tearsheet và Copy Strategy ID. Desktop build pass; canvas smoke 68/68.

## 13. Loại trạng thái rỗng gây hiểu nhầm — 03/12/2026

Workflow DAG không còn ghi `Idle` khi chưa chọn run mà ghi `No run selected`; Agents bỏ badge `Ready` khi chưa có run thực. Trạng thái Keep Machine Awake hiện nêu đúng `Off`, `Waiting for agent`, `Active` hoặc `Not active` theo cấu hình và telemetry. Config sidebar cũng bỏ các badge/status không được render, trong đó có chuỗi tĩnh `Ready`, `No Active Deployments` và giả định mặc định `MONOREPO`; không còn giữ các nhãn này như trạng thái ngầm.

Các trạng thái diện mạo chung cũng được làm chính xác hơn: agent runtime dùng `Available` thay vì `Ready`; Remote Fleet phân biệt `Online`, `SSH available` (khả năng lệnh có sẵn nhưng chưa xác minh host reachable) và `Unavailable`. Artifact card bỏ nhãn `Ready` tĩnh, còn watchdog mô tả no-activity bằng câu chờ input cụ thể.

Những badge còn lại ở cấp agent cũng không dùng chữ `Idle`; state nội bộ vẫn giữ nguyên để không đổi contract, còn tooltip hiện `No active run`. Phần code đã xử lý trước đây các chuỗi badge tĩnh không render trong sidebar được dọn khỏi config để tránh chúng quay lại như trạng thái giả.

## 14. Không biến lỗi đọc Files/Diff thành canvas trống — 03/12/2026

`FilesChangesView.loadData()` trước đây bắt lỗi tree/diff rồi xóa selection và summary, khiến người dùng thấy empty canvas như thể workspace không có file. Lỗi giờ giữ lại snapshot cùng workspace cuối cùng, ghi rõ đang dùng dữ liệu đã tải trước đó, có Retry; nếu scope workspace đổi thì snapshot cũ được xóa. Read file và read diff không còn nuốt lỗi; view phân biệt lỗi đọc file với lỗi diff và cho Retry tải lại. Khi tree/diff không đáng tin, thao tác stage/unstage/discard bị khóa cho tới khi refresh thành công. Desktop build pass; canvas smoke 68/68, gồm regression cho hành vi stage khi workspace đổi giữa request.

## 15. Không để Right Sidebar hiện dữ liệu sai scope — 03/12/2026

`RightSidebarDockPanels` đã có sequence để chặn nhiều response đọc cũ, nhưng vẫn truyền arrays của workspace/task/session trước đó trong lúc query scope mới đang chạy. Mỗi query nay gắn với một scope key gồm panel, workspace, branch, task, session và thư mục. Khi key đổi, dữ liệu cũ được xóa; panel chỉ nhận dữ liệu nếu key của snapshot trùng scope hiện tại. Trước khi cập nhật state, request cũng so key với scope hiện hành để callback cũ không thể ghi dữ liệu, lỗi hoặc trạng thái loading lên scope mới. Đổi workspace cũng xóa commit message chưa gửi để tránh áp nội dung cũ sang checkout khác.

Kiểm tra live Research cho thấy panel Files trả cây workspace thật, còn Sources/Claims trả `pack_disabled` vì Research chưa được cài hoặc bật trong profile hiện tại. Không có dữ liệu giả; thông báo giờ giải thích trạng thái bằng câu cho người dùng thay vì đưa nguyên mã lỗi.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `npm --prefix apps/desktop/ui run build` | Pass, TypeScript và Vite; 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 69/69; gồm regression scope và thông báo unavailable của Right Sidebar |
| `git diff --check` | Pass |
| Preview `http://localhost:1420/#/studio` | Render Research trong browser; shell, resource canvas, notifications, Usage và CPU/RAM/GPU controls hiện |
| Tauri native | Chưa nghiệm thu: cửa sổ AX chỉ có HTML container, ảnh trống. Lần khảo sát đầu có cả debug và bundle release cùng lúc nên chưa nhận diện chắc cửa sổ; kiểm tra tiếp theo đã xác định cửa sổ đang chụp là Custos bundle release cũ. Không thay CSP repo khi chưa có bằng chứng violation |

Đợt này xử lý tính đúng scope của Right Sidebar và chưa khép CA1–CA5. Cần tách/xác định tiến trình native đang focus, rồi nghiệm thu Tauri trực tiếp ở light/dark, scale chữ và kích thước hẹp/rộng.

## 16. Sửa hợp đồng Diff và trạng thái chờ của Right Sidebar — 03/12/2026

Live Coding cho thấy daemon trả 303 mục thay đổi (1 staged, 302 working), nhưng status bar trong Right Sidebar trước đó báo `+0 / -0`. `fromDaemon` camelize key của response trong khi các DTO `WorkspaceDiffSummary`, `WorkspaceDiffEntry` và `WorkspaceFileDiff` ở UI vẫn dùng snake_case. `CodingClient` nay chuẩn hóa response tại biên adapter về đúng contract mà pane dùng, gồm `total_additions`, `total_deletions`, `old_path`, `is_staged` và workspace identity. Không sửa nguồn daemon vì payload backend vốn đã đúng.

Đối chiếu giao diện live sau bản vá: Changes hiện 303 mục, chia 1 staged và 302 working; totals có số liệu thật (giá trị thay đổi theo checkout đang được sửa); Files hiển thị cây repo thực. Refresh vẫn đọc trạng thái hiện tại từ daemon. Khi đổi scope, Right Sidebar vốn ẩn snapshot cũ; trong lúc chờ response, trạng thái rỗng trước đây lại bị gọi nhầm là cây sạch hoặc không có kết quả. Coding Right Sidebar giờ phân biệt đang tải với working tree sạch, thư mục rỗng và filter không có kết quả. Checks cũng hiện trạng thái đang tải riêng.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `npm run build` trong `apps/desktop/ui` | Pass; TypeScript và Vite, 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 71/71; gồm regression DTO Diff và phân biệt loading/empty |
| `git diff --check` | Pass |
| Preview `http://localhost:1420/#/studio` | Live Changes: 303 tổng (1 staged + 302 working), additions/deletions khác 0; Files trả cây repo thật |

Native Tauri, viewport hẹp/light theme và CA1–CA5 vẫn là cổng còn mở. Con số Diff trong bản kiểm tra là ảnh chụp checkout tại thời điểm đó, không phải giá trị cố định.

## 17. Dừng listener run ở tab hội thoại đang ẩn — 03/12/2026

Canvas chỉ mount resource sau lần được mở đầu tiên rồi giữ component trong DOM (ẩn tab không active) để bảo toàn draft, selection và trạng thái của pane. `OrcaTabbedContainer` đã tính chính xác `isResourceActive`, nhưng chưa chuyển cờ này vào `ConversationPane`; vì vậy mỗi chat ẩn có thể tiếp tục subscribe vào `ScopedLiveRunRegistry` khi session có run đang hoạt động. Listener nay chỉ đăng ký ở tab/pane đang hiển thị. Khi tab được focus lại, hook đọc snapshot mới nhất từ registry trước khi subscribe; draft vẫn ở store theo session như cũ. Đây là listener UI cục bộ, không phải một RPC hay subscription mạng thêm.

Phần canvas này chưa được gọi là xong: phần lớn các pane giữ mount sau khi mở để bảo toàn trạng thái; cần tiếp tục phân loại từng effect theo vòng đời (đọc một lần, autosave cần tiếp tục, stream/poll có thể tạm dừng) trước khi thay đổi mount behavior chung. Native blank-window issue được điều tra riêng tại mục 22.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `npm run build` trong `apps/desktop/ui` | Pass; 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 72/72; gồm điều kiện pause/resume live-run listener |
| `git diff --check` | Pass |

### Cập nhật kiểm tra native tiếp theo

Lần kiểm tra lúc viết mục này chỉ xác nhận bundle release cũ đang trống; các thử nghiệm sau đó đã tách bundle ID để quan sát đúng WebKit và chốt nguyên nhân tại mục 22. Bản release mà người dùng đang chạy không bị dừng, ghi đè hay thay thế.

Viewport browser hiện là 933×928: khi Right Sidebar mở, layout đúng ngưỡng chuyển sang drawer vì vùng sau sidebar nhỏ hơn `600px + 260px`. Drawer để nền trong suốt theo quyết định đã chọn. Nội dung phía sau bị che trong phần panel chiếm; đây là hành vi overlay ở cửa sổ hẹp, chưa chứng minh được bố cục Right Sidebar inline tại 1280 px trở lên vì viewport override không được host cấp trong phiên này. Giao diện đã được trả về tùy chọn theme `System` sau kiểm tra Light.

## 19. Giữ đúng tab Right Sidebar trong render đầu khi đổi workbench — 03/12/2026

Right Sidebar giữ tab chọn theo từng lens. Khi Right Sidebar đang mở và người dùng đổi workbench, props `tabs` chuyển đồng bộ trong render nhưng effect đọc lựa chọn theo `tabStorageKey` chỉ chạy sau commit. Vì vậy render đầu có thể dùng tab cuối của lens trước (ví dụ Changes khi chuyển sang Research), tạo query sai miền thoáng qua. Render nay suy ra ngay một `renderedTabId` hợp lệ theo danh sách tab của lens hiện tại; effect vẫn đồng bộ lựa chọn đã lưu sau đó. Tab, aria-labelledby và panel query dùng cùng ID đã kiểm tra.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `npm run build` trong `apps/desktop/ui` | Pass; TypeScript và Vite, 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 73/73; regression xác nhận tab render thuộc lens mới |
| `git diff --check` | Pass |

Live preview tại `http://localhost:1420/#/studio` xác nhận chuyển Research chọn Claims và báo pack unavailable; quay lại Coding hiển thị `Loading changes…` trong lúc đọc, sau đó đúng 303 mục và totals daemon. Trạng thái được trả về Engineering, Right Sidebar Changes và theme `System`.

## 20. Đồng bộ điều hướng thư mục với workspace đang focus — 03/12/2026

Files Right Sidebar trước đây giữ `relativeDir` độc lập với workspace rồi xóa nó bằng một effect sau render. Khi đổi workspace lúc đang ở thư mục con, render đầu đã bắt đầu query cây theo workspace mới nhưng kèm đường dẫn thuộc workspace cũ; effect reset tạo thêm request đúng scope sau đó. Sequence bảo vệ không để response cũ ghi đè, nhưng vẫn phát sinh I/O thừa và có thể cho ra lỗi tạm thời vô nghĩa nếu hai workspace có cây khác nhau.

Lựa chọn thư mục nay mang theo `workspaceId`. Đường dẫn hiệu lực được suy ra ngay trong render và trở thành rỗng khi binding khác, nên request đầu của workspace mới luôn đọc root của chính nó; setter tiếp tục giữ API đơn giản cho CodingDockPanel. Không đổi contract daemon hay format resource tab.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| Desktop `npm run build` | Pass; TypeScript và Vite, 3.076 module |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 74/74; gồm regression path được scope theo workspace |
| `git diff --check` | Pass |

## 21. Chạy lại cổng TypeScript và regression của mobile — 03/12/2026

Vì kế hoạch chạm các hợp đồng Mobile ↔ daemon và translator, đã chạy lại cả production typecheck, test typecheck và Vitest từ `apps/mobile/ui` sau các thay đổi đang có trong working tree. Cả hai typecheck kết thúc exit code 0; Vitest pass 59 files / 210 tests. Không có thay đổi source mobile phát sinh trong lượt xác minh này. Đây là kiểm tra mã và test runner, chưa thay thế build/signing hay pairing/reconnect trên iOS/Android thật; log Vitest còn cảnh báo cấu hình React `act(...)` và Vite config loader, dù suite pass.

## 22. Khắc phục cửa sổ native trắng do chunk parser Markdown — 03/12/2026

Đã dựng app debug cô lập với tên và bundle ID riêng để phân biệt nó khỏi `Custos.app` release đang chạy. Web Inspector trên bản có cấu hình chunk cũ cho thấy `#root` trống và lỗi JavaScript `TypeError: l is not a function`; đồng thời CSP báo Google Fonts stylesheet và font KaTeX `data:` không được phép. Google Fonts là tài nguyên không cần thiết vì giao diện đã dùng font stack của hệ điều hành. Lỗi font là lỗi phụ, không giải thích được `#root` trống.

Đổi từng cấu hình bundle trong các app probe cô lập đã thu hẹp lỗi: bỏ nhóm `vendor` tổng quát khiến dependency parser của Markdown bị tách qua các chunk không tương thích trong WebKit production runtime; nhóm `remark-math`/`rehype-katex` riêng cũng gây lại lỗi. Giữ parser cùng app entry, chỉ tách renderer `katex` thành chunk riêng làm UI render ổn định. Cấu hình cuối đã được đóng gói thêm lần nữa thành `Custos Native Fixed Probe` với CSP mới; accessibility tree của đúng app probe có đầy đủ titlebar, các nút điều hướng/workbench, canvas hội thoại và status bar. App release hiện hữu không bị kill hoặc ghi đè.

Sửa nguồn trong `vite.config.ts` bằng cách bỏ vendor catch-all và giới hạn math chunk chỉ cho `katex`. Gỡ tải Google Fonts ngoài mạng khỏi `index.html`, vì không còn dùng và native CSP đã chặn nó; thêm `font-src 'self' data:` vào CSP để KaTeX dùng font nhúng. Kết quả JS entry chính là 586.74 KB (159.45 KB gzip), có cảnh báo Vite trên 500 KB. Không thêm chunk Markdown thủ công vì probe cho thấy cách đó làm lỗi parser tái diễn.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `npm run build` trong `apps/desktop/ui` | Pass; TypeScript và Vite, 3.076 module; entry 586.74 KB / 159.45 KB gzip |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 74/74 |
| `git diff --check` | Pass |
| `cargo check --workspace --all-targets --offline` | Pass; reports seven existing dead-code warnings in persona observer/tidy-up services |
| `cargo xtask check-boundaries` | Dependency/layering/topic checks pass; line ceiling still fails on pre-existing `apps/daemon/src/tool_executor/executor.rs` (605) and generated Mermaid output (2,752) |
| Tauri debug app có bundle ID riêng | Render đầy đủ nội dung; AX xác nhận titlebar, workbench, canvas và status bar |
| App release người dùng đang mở | Không bị dừng hoặc ghi đè; chưa cài bản sửa vào release |

Native smoke đã đóng được lỗi khởi động trắng, nhưng chưa nghiệm thu đầy đủ CA1–CA5, light/dark, cửa sổ hẹp, scale chữ, thao tác bàn phím/screen reader hay vòng đời đóng/mở bản release. Cần cài/chạy build mới có chủ đích để người dùng xem; probe này chỉ chứng minh nguyên nhân và tính đúng của cấu hình bundle cô lập.

## 23. Thu gọn quota và chuẩn hóa đóng popover bằng bàn phím — 03/12/2026

Trong native probe, quota popover trả trạng thái đúng là unavailable khi provider không có credential hoặc dịch vụ quota không đáp ứng, nhưng nội dung lỗi thô của mọi account được render mở ngay. Với nhiều provider/account, danh sách dài lặp lại thông tin kết nối và đẩy phần quota hữu dụng khỏi vùng đầu. Giữ phân biệt rõ quota do provider báo và chi phí session ước tính; mỗi account nay hiện tóm tắt theo tình trạng (cần kết nối lại, dịch vụ không khả dụng, provider không hỗ trợ, không áp dụng hoặc chưa có cửa sổ quota), còn lỗi gốc được mở theo yêu cầu trong `<details>` bằng bàn phím cũng như chuột. Không sửa nội dung bản ghi quota hoặc hợp đồng daemon.

Kiểm tra native tiếp theo phát hiện Escape không đóng hai popover status, dù click ngoài đóng được. Usage và Compute & Resources nay đều xử lý Escape, giữ semantics `aria-haspopup`/`aria-expanded`, rồi trả focus về trigger sau khi popover đóng. Không áp dụng focus restoration cho click ngoài để không cướp focus khỏi control vừa được người dùng chọn.

Architecture boundary sau đó báo `UsagePopover.tsx` dài 610 dòng. Tách thông điệp trạng thái và diagnostics thành `QuotaStatus.tsx`, giữ component chính ở 590 dòng và không đổi contract hay nội dung quota.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| Desktop `npm run build` | Pass; TypeScript và Vite, 3.076 modules; entry 588.06 KB / 159.73 KB gzip |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 76/76; có kiểm tra trạng thái quota, disclosure chẩn đoán, Escape và trả focus |
| `git diff --check` | Pass |
| Tauri debug app có bundle ID riêng | Pass; kiểm lại quota tóm tắt và hai đường Escape/focus; không thay bundle release của người dùng |

Native interaction check đã mở Workbench Library, Files/Inbox/Vault và quota popover. Library và Right Sidebar render ổn; quota trả đúng unavailable và không có số quota giả.

Đã kiểm tra Light theme trên cùng native probe ở interface scale 100%. Workspace rail, sidebar, canvas và Right Sidebar còn phân tách bằng surface/border rõ ràng; không thấy pane chồng màu hoặc mất ranh giới trong ảnh kiểm tra. Probe được trả về `System` rồi đóng. Đây là một kích thước cửa sổ trên máy kiểm tra, chưa phải ma trận viewport/scale đầy đủ của pha 4.

## 24. Giữ đúng file được mở từ Files Right Sidebar — 03/12/2026

Kiểm tra trực tiếp Studio ở viewport 1280×800 cho thấy nhấn `README.md` trong Files Right Sidebar mở tab tên `README.md`, nhưng viewer lại hiển thị `.agents/rules/desktop_ui_architecture_standards.md`. Sau vá, preview hiển thị đúng `README.md` (208 dòng) và tab thử đã đóng. Mở thường và `Open File` từ menu chuột phải cùng hội tụ vào tab file cụ thể, vì vậy lỗi không nằm ở menu. Luồng router đã chuyển exact path và workspace ID đúng; lỗi ở `FilesChangesView`: effect đồng bộ initial workspace chạy sau khi danh sách workspace tải xong, xóa `initialFilePath`, rồi `loadData` chọn file đầu tiên trong repo.

Effect nay chỉ xóa selection/content/diff khi workspace thực sự đổi. Khi tab đã được khởi tạo đúng workspace, URL path được giữ nguyên cho đến lệnh đọc file tương ứng. Thêm regression vào canvas smoke để ngăn việc effect initial-workspace xóa đường dẫn được address. Đây là sửa lỗi tương tác, không thay schema resource hoặc thêm store/service mới.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| Studio 1280×800 | Đã tái hiện sai file bằng direct click và menu chuột phải; trạng thái desktop khôi phục về Engineering, Right Sidebar đóng, viewport host mặc định |
| `npm --prefix apps/desktop/ui run build` | Pass; TypeScript/Vite, 3.076 modules; entry 588.06 KB / 159.73 KB gzip. Vite vẫn cảnh báo entry vượt 500 KB |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 77/77; gồm regression giữ nguyên path file được address |
| `git diff --check` | Pass |
| `cargo check --workspace --all-targets --offline` | Pass; có bảy cảnh báo dead-code hiện hữu ở persona observer/tidy-up |
| `cargo xtask check-boundaries` | Dependency/layer/topic checks pass; line ceiling còn hai mục: daemon executor (605) và Mermaid generated (2.752). `UsagePopover.tsx` nay còn 590 dòng |

## 25. Chuẩn hóa tên Right Sidebar — 03/12/2026

Tên người dùng nhìn thấy trong titlebar, screen reader, nút đóng/mở, vùng resize, thông báo lỗi và tài liệu thiết kế nay gọi vùng làm việc bên phải là **Right Sidebar**. Khi cửa sổ hẹp, cùng thành phần chuyển cách trình bày thành drawer; đây là responsive mode của Right Sidebar, không phải một sản phẩm hay vùng điều hướng khác. Các identifier nội bộ giữ nguyên để tránh đổi state/layout contract khi chỉ sửa thuật ngữ.

Canvas smoke được bổ sung để bắt nhãn cũ `Workbench Dock`, `Workspace Dock`, `Dock Error` và `Refresh dock`. Nút ghim resource cũng gọi đúng Right Sidebar. Shortcut `⌥I`, cơ chế resize, backdrop, focus trap, Escape và bố cục không đổi.

### Bằng chứng

| Cổng | Kết quả |
|---|---|
| Preview accessibility tree | Toggle, dialog, sections, resize, close và refresh dùng tên Right Sidebar; trạng thái preview đã được khôi phục đóng sidebar |
| `npm --prefix apps/desktop/ui run build` | Pass; 3.077 modules; còn cảnh báo bundle chính 588 KB vượt 500 KB |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 77/77 |
| `git diff --check` | Pass |


## 26. Giữ Right Sidebar trong luồng layout — 03/12/2026

Right Sidebar luôn chiếm cột riêng ở cạnh phải của canvas. Khi mở, canvas tự thu hẹp theo flex layout; sidebar trái vẫn giữ vị trí của nó. Ở cửa sổ hẹp, chiều rộng Right Sidebar được giới hạn theo viewport nhưng vẫn nằm trong document flow. Không chuyển thành drawer/dialog, không có backdrop, không chặn click hay focus của canvas. Người dùng có thể đóng bằng nút/sidebar toggle hoặc Escape khi focus đang ở trong panel.

Quy tắc này thay cho responsive drawer ở các ghi chú trước: không có breakpoint nào khiến panel phủ lên canvas.

### Bằng chứng

| Cổng | Kết quả |
|---|---|
| `npm --prefix apps/desktop/ui run build` | Pass; 3.077 modules; Vite còn cảnh báo entry 586.57 KB vượt ngưỡng 500 KB |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 77/77; regression xác nhận Right Sidebar ở flow, không drawer/modal/backdrop |
| Preview | Pass tại 720×800 (canvas 404 px, sidebar 260 px) và 1280×800 (canvas 924 px, sidebar 300 px); overlap 0 px ở cả hai. Khôi phục viewport mặc định, đóng sidebar. |
| `git diff --check` | Pass |

## 27. Không tạo run monitor thứ hai ở Down Sidebar — 03/12/2026

Đối chiếu trực tiếp với Supervision Console cho thấy nơi này đã có Active Runs, Needs Attention, Running, Results to review, History, cùng waterfall, anomaly và log inspection. Down Sidebar kiểu Agent Activity sẽ lặp vòng đời run; JobRegistry cũng không phải cùng nguồn dữ liệu. Shell không thêm danh sách run hay Agent Activity thứ hai. Supervision giữ vai trò duy nhất cho giám sát vòng đời run xuyên workbench. Down Sidebar là vùng telemetry logs của run đang được chọn trong inspector, có thể bật/tắt từ titlebar. Inspector không còn tab Correlated Logs; Timeline, Findings và Errors vẫn nằm ở inspector.

### Bằng chứng

| Cổng | Kết quả |
|---|---|
| `npm --prefix apps/desktop/ui run build` | Pass; 3.077 modules; bundle chính còn cảnh báo vượt 500 KB |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 79/79; regression đảm bảo shell không thêm bản Agent Activity thứ hai |
| `git diff --check` | Pass |

## 28. Run Logs theo một run cụ thể ở Down Sidebar — 03/12/2026

Down Sidebar có nút bật/tắt trên titlebar, đặt giữa nút sidebar trái và Right Sidebar. Nút chỉ điều khiển vùng Run Logs, không hiện danh sách run hoặc agent. `RunWaterfallInspector` chọn execution qua React context; **View logs** mở panel trực tiếp. Target giữ run ID, session và task. Panel đọc tối đa 300 log theo đúng `run_id`, dùng `StructuredLogStream` duy nhất trong sản phẩm để lọc level/từ khóa, poll 5 giây khi run còn chạy và panel còn mở. Inspector giữ Timeline, Findings và Errors, không lặp tab log. Nếu chưa chọn run, panel hướng dẫn mở inspector; nếu run chưa ghi log, hiện trạng thái rỗng rõ ràng. Nút Supervision mở dashboard với run ID và session để chọn đúng execution. Đóng panel chỉ ẩn view, target vẫn là run được chọn gần nhất. State/commands thuộc `DownSidebarProvider`; các view không phát `CustomEvent` toàn cục.

### Bằng chứng

| Cổng | Kết quả |
|---|---|
| `npm --prefix apps/desktop/ui run build` | Pass; 3.077 modules; entry chunk 593.91 KB vẫn có cảnh báo Vite trên 500 KB |
| `node tests/desktop/canvas-smoke.mjs` | Pass, 79/79; kiểm trigger titlebar, host trong RootLayout, run scoping, log cap, cập nhật lifecycle, route Supervision và không trùng tab log |
| Preview | Pass ở Studio: panel nằm trong canvas, theme sáng/tối dùng token semantic, Run Logs chỉ hiện hướng dẫn khi chưa chọn run; theme `System` được khôi phục sau kiểm tra. |
| `git diff --check` | Pass trên các file thuộc thay đổi này |

## 29. Khung canvas cho bốn workbench

Giữ một khung canvas dùng chung: thanh tab ở trên, resource hiện hành ở giữa, Right Sidebar theo ngữ cảnh resource, Down Sidebar chỉ dành cho Run Logs. Mỗi canvas rỗng nêu đúng nhóm resource của Engineering, Research, Copilot hoặc Quant; nút `+` trên thanh tab là điểm mở resource duy nhất, tránh lặp nút Open resource ở giữa. Right Sidebar chỉ nhận session/task đã gắn với tab hoặc tab tương ứng; canvas rỗng và tab file/terminal không kế thừa conversation/task khác đang hoạt động. Tab chat/task mới chưa có ID vẫn dùng selection hiện hành trong lúc được tạo.

## 30. Thống nhất Copilot, Bots & Action Inbox (Phases 1–5) — 03/12/2026

- **Execution & feedback loop closure**: `TaskRuntime` hoàn tất turn và gọi `RunCompletionHook` (`DaemonRunCompletionHook`) để đẩy 2-way `PersonaRoom` replies (tôn trọng `stopped_through_seq`), cập nhật trạng thái `HeadlessAutomationJob`, đồng bộ `WorkflowScheduler` + webhook dispatch, sửa `sessions.rs` `pending_approvals` thực tế, gộp `PushDeviceRegistry` duy nhất trong Cloud, và đồng bộ Mobile SSE/RPC.
- **Shared Bots & resource ownership**: Tách `bots`, `notes`, `fleet`, `kanban` thành shared host resources (`getWorkbenchForTabType` trả `null`), thêm persistence & live SSE cho `BotsWorkbenchPane`, member picker & Delete Room trong `SidebarBotsSection`, sửa `RemoteFleetWorkbenchView`/`NodesTabView` `last_ping_ms`, bỏ dead files (`BotRoster.tsx`, `BotTriageInbox.tsx`, `SubAgentsPane.tsx`).
- **Copilot Personal Workspace & Unified Action Inbox**: Mở khóa `Notes` và `Drafts` khỏi bắt buộc `sessionId`, thêm `v1.notes.delete`, hoàn thiện `Drafts -> Outbox` (bao gồm `sandbox://` internal tool dispatch và nút `Reject`), thay `ContactsCalendarPane` giả bằng `AutomationsPane` + `ConnectionsPane` (giữ export `localStorage` sang Note), đưa Unified Action Inbox (Hooks + Bot Triage + Outbox + Memory Proposals) lên tab đầu tiên của Copilot Right Sidebar, lưu `GrantStore` bền vững qua SQLite `grants` (`v1.authority.grants.{list,revoke}`) + `v1.memory.facts.{list,delete}`, và nối `UserAcceptanceOracle` với `GrantStore` thực tế.

### Bằng chứng chạy lại

| Cổng | Kết quả |
|---|---|
| `custos-contracts`, `custos-engine`, `custos-storage`, `custos-workbench-assistant` | Pass (`107`, `256`, `59`, `14` passed; `0` failed) |
| `custos-daemon --lib`, `custos-cloud --lib` | Pass (`123`, `8` passed; `0` failed) |
| `custos-testkit --test architecture_invariants` | Pass (`5` passed; `0` failed) |
| `custos-tests-e2e` (`assistant_vertical_golden_test`, `controlled_effects_proof_closure`) | Pass (`4`, `3` passed; `0` failed) |
| `npm --prefix apps/desktop/ui run build` & `node tests/desktop/canvas-smoke.mjs` | Pass (3.080 modules built; `81/81` smoke tests passed) |
