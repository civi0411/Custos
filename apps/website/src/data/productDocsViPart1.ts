import type { ProductDocGuide } from './productDocsTypes';

export type RawProductDocGuide = Omit<ProductDocGuide, 'toc'>;

export const PRODUCT_DOCS_VI_PART1: RawProductDocGuide[] = [
  {
    slug: 'what-is-custos',
    chapterId: 'getting-started',
    chapterTitle: '01. Bắt đầu cùng Custos',
    title: 'Custos là gì?',
    summary:
      'Không gian làm việc AI yên tĩnh ngay trên máy tính của bạn — nơi dữ liệu luôn thuộc về bạn, mọi hành động quan trọng đều xin phép trước và kết quả luôn được kiểm tra kỹ.',
    mascot: '/mascots/custos-owl.png',
    accent: 'sky',
    readMinutes: 4,
    markdown: `Custos là ứng dụng máy tính giúp bạn làm việc cùng AI một cách điềm tĩnh, có tổ chức và an toàn. Thay vì biến mọi công việc thành một cuộc trò chuyện dài dằng dặc dễ trôi mất thông tin, Custos sắp xếp công việc của bạn thành từng không gian rõ ràng với quy trình kiểm tra kết quả đàng hoàng.

## Custos dành cho ai?

Dù bạn chỉ cần một trợ lý gọn gàng để soạn thảo và lên kế hoạch mỗi ngày, hay bạn làm những công việc đòi hỏi độ chính xác cao, Custos đều thích nghi theo đúng nhu cầu của bạn:

- **Người đi làm & sáng tạo nội dung**: Lên lịch trình, ghi chú, tổng hợp tài liệu và chuẩn bị thư nháp an toàn với [Copilot](#/docs/copilot-guide).
- **Kỹ sư phần mềm**: Viết mã, chạy thử nghiệm trên nhánh riêng biệt và chỉ gộp thay đổi khi bộ kiểm thử đã xanh với [Coding](#/docs/coding-guide).
- **Nhà nghiên cứu & phân tích**: Đọc hàng chục tài liệu PDF, đối chiếu từng trích dẫn với nguồn gốc và chạy bảng tính phân tích với [Research](#/docs/research-guide).
- **Nhà giao dịch & phân tích định lượng**: Thiết kế chiến lược, kiểm thử dữ liệu lịch sử minh bạch và kiểm soát rủi ro chặt chẽ với [Quant](#/docs/quant-guide).

## Ba lời hứa cốt lõi của Custos

Mọi tính năng trong Custos đều xoay quanh ba nguyên tắc đơn giản giúp bạn luôn an tâm khi giao việc cho AI:

| Lời hứa | Ý nghĩa thực tế với công việc của bạn |
| --- | --- |
| **Dữ liệu nằm trên máy bạn** | Tài liệu, mã nguồn, ghi chú và lịch sử làm việc được lưu trực tiếp trên ổ cứng của bạn. Custos không âm thầm đồng bộ thư mục làm việc lên máy chủ bên thứ ba. |
| **Luôn hỏi trước việc quan trọng** | AI có thể đọc và chuẩn bị bản nháp, nhưng trước khi gửi email, xóa tệp, gộp mã nguồn hay đặt lệnh, Custos luôn hiện thẻ phê duyệt rõ ràng để bạn quyết định. |
| **Kiểm tra trước khi báo xong** | Custos không dừng ở câu trả lời nghe có vẻ hợp lý. Mã nguồn phải chạy qua bài kiểm thử, báo cáo phải khớp trích dẫn gốc và chiến lược phải qua bước đo rủi ro. |

## Chỉ bật đúng chủ đề bạn thực sự dùng

Bạn không bao giờ phải đối mặt với hàng chục nút bấm dư thừa. Khi mới cài đặt, bạn chỉ cần chọn những chủ đề công việc phù hợp nhất với mình. Nếu bạn chỉ dùng **Copilot** và **Research**, các công cụ lập trình hay tài chính sẽ hoàn toàn ẩn đi để màn hình luôn thoáng đãng.

> [!TIP]
> Bạn có thể bật thêm hoặc tắt bớt bất kỳ chủ đề nào trong phần cài đặt bất cứ lúc nào. Toàn bộ dự án và ghi chú cũ vẫn được giữ nguyên vẹn trên máy — xem thêm tại [Chủ đề & Tiện ích mở rộng](#/docs/workbenches-and-addons).

## Bước tiếp theo để bắt đầu

1. Tải ứng dụng và kết nối tài khoản AI yêu thích trong bài [Cài đặt & Lần chạy đầu tiên](#/docs/install-and-first-run).
2. Làm quen với bố cục màn hình trong bài [Ba không gian làm việc yên tĩnh](#/docs/three-calm-rooms).
3. Khám phá cách phối hợp cùng trợ lý trưởng Boss tại [Boss & Đội ngũ Bots chuyên trách](#/docs/boss-and-specialist-bots).`,
  },
  {
    slug: 'install-and-first-run',
    chapterId: 'getting-started',
    chapterTitle: '01. Bắt đầu cùng Custos',
    title: 'Cài đặt & Lần chạy đầu tiên',
    summary:
      'Hướng dẫn tải Custos trên macOS, Windows hoặc Linux, chọn chủ đề công việc ban đầu và kết nối tài khoản AI hoặc mô hình ngoại tuyến chỉ trong vài phút.',
    mascot: '/mascots/snowy-owl.webp',
    accent: 'sky',
    readMinutes: 5,
    markdown: `Bạn chỉ mất khoảng ba phút để cài đặt Custos và hoàn tất thiết lập lần đầu. Bạn không cần mở cổng mạng, không cần cấu hình máy chủ phức tạp và cũng không bắt buộc phải mua gói thuê bao riêng của Custos.

## Cài đặt trên máy tính của bạn

Custos hoạt động mượt mà trên cả ba hệ điều hành phổ biến:

| Hệ điều hành | Cách cài đặt khuyến nghị | Yêu cầu tối thiểu |
| --- | --- | --- |
| **macOS** | Tải tệp \`.dmg\`, kéo biểu tượng Custos vào thư mục **Applications**. | macOS 13 trở lên (Apple Silicon hoặc Intel), 8 GB RAM |
| **Windows** | Chạy bộ cài \`.msi\` và làm theo hướng dẫn trên màn hình. | Windows 10/11 (64-bit), 8 GB RAM |
| **Linux** | Dùng gói \`.AppImage\` hoặc \`.deb\` dành cho Ubuntu/Debian. | Ubuntu 22.04+, Fedora 39+ hoặc tương đương |

Nếu bạn quen dùng cửa sổ dòng lệnh để kiểm tra nhanh sau khi cài, bạn có thể khởi động ứng dụng bằng lệnh gọn nhẹ:

\`\`\`bash
custos up
\`\`\`

## Chọn chủ đề công việc trong lần mở đầu tiên

Ngay khi mở Custos lần đầu, màn hình chào mừng sẽ mời bạn thực hiện ba bước ngắn gọn:

1. **Chọn thư mục làm việc trên máy**: Chọn một thư mục quen thuộc (ví dụ \`~/Work\` hoặc \`Documents/Custos\`) để Custos lưu trữ dự án và ghi chú cục bộ.
2. **Chọn các chủ đề bạn muốn bật**: Đánh dấu vào một hoặc nhiều chủ đề gồm [Copilot](#/docs/copilot-guide), [Coding](#/docs/coding-guide), [Research](#/docs/research-guide) hoặc [Quant](#/docs/quant-guide).
3. **Chọn giao diện và ngôn ngữ**: Chọn Tiếng Việt hoặc Tiếng Anh cùng tông màu tối dịu mắt mặc định.

> [!NOTE]
> Custos chỉ khởi tạo đúng những trợ lý chuyên trách cho các chủ đề bạn đã chọn, giúp ứng dụng khởi động cực nhanh và tiết kiệm bộ nhớ ngay từ giây đầu tiên.

## Kết nối tài khoản AI hoặc chạy mô hình ngoại tuyến

Custos cho phép bạn tự do mang theo tài khoản AI sẵn có hoặc dùng mô hình chạy trực tiếp trên máy tính mà không bị khóa chặt vào một nhà cung cấp nào:

- **Tài khoản đám mây phổ biến**: Đăng nhập hoặc dán khóa kết nối của **Claude**, **OpenAI** hoặc **Google Gemini**. Bạn có thể gán mô hình mạnh nhất cho việc lập kế hoạch và mô hình nhanh nhẹ cho các bước tóm tắt thường ngày.
- **Công cụ dòng lệnh sẵn có**: Nếu máy bạn đã đăng nhập sẵn Claude Code hoặc Codex, Custos sẽ tự động nhận diện để bạn dùng ngay mà không cần nhập lại thông tin.
- **Mô hình ngoại tuyến trên máy (Ollama / LM Studio)**: Phù hợp khi bạn làm việc trên máy bay, ở nơi không có mạng hoặc xử lý tài liệu nội bộ cần bảo mật tuyệt đối.

> [!TIP]
> Bạn có thể kết hợp cả hai: dùng mô hình đám mây cho các bài toán phân tích sâu và chuyển sang mô hình ngoại tuyến chỉ bằng một cú nhấp chuột ở góc dưới màn hình. Xem tiếp [Ba không gian làm việc yên tĩnh](#/docs/three-calm-rooms) để nắm trọn bố cục ứng dụng.`,
  },
  {
    slug: 'three-calm-rooms',
    chapterId: 'getting-started',
    chapterTitle: '01. Bắt đầu cùng Custos',
    title: 'Ba không gian làm việc yên tĩnh',
    summary:
      'Làm chủ bố cục ba căn phòng tách biệt của Custos: Work để tự tay tập trung sâu, Team để giao việc cho đội ngũ AI, và Supervision để theo dõi tiến độ minh bạch.',
    mascot: '/mascots/cloud-bunny.webp',
    accent: 'peach',
    readMinutes: 4,
    markdown: `Nhiều ứng dụng AI nhồi nhét khung chat, tệp tin, nhật ký chạy lệnh và thông báo lỗi vào chung một màn hình khiến bạn nhanh chóng bị rối mắt. Custos giải quyết triệt để vấn đề này bằng cách chia ứng dụng thành ba không gian yên tĩnh, mỗi nơi phục vụ đúng một tâm thế làm việc.

## Tổng quan ba không gian chính

Bạn có thể chuyển đổi tức thì giữa ba không gian từ thanh điều hướng trên cùng:

| Không gian | Tâm thế của bạn | Những gì xuất hiện trên màn hình |
| --- | --- | --- |
| **Work (Làm việc)** | Tự tay sáng tạo và đi sâu vào chi tiết | Trình soạn thảo tài liệu, khung đối chiếu mã nguồn, sổ tay phân tích và một trợ lý AI ngồi ngay bên cạnh. |
| **Team (Đội ngũ)** | Giao mục tiêu lớn và phối hợp nhóm | Cuộc trò chuyện với \`Boss\`, danh sách các \`Bots\` chuyên trách, phòng họp nhóm và bảng ghim kết quả chung. |
| **Supervision (Giám sát)** | Kiểm tra tiến độ, lịch sử và phê duyệt | Dòng thời gian rõ ràng của mọi công việc đang chạy, hàng đợi thẻ phê duyệt và biên nhận kiểm chứng kết quả. |

## Phòng Work: Tập trung trọn vẹn, không xao nhãng

Khi mở phòng **Work**, toàn bộ thông báo từ các tác vụ chạy nền sẽ được giữ yên lặng để bạn tập trung tối đa. Giao diện tự động thay đổi theo đúng chủ đề công việc bạn đang mở:

- Trong [Copilot](#/docs/copilot-guide), bạn thấy trang ghi chú sạch sẽ, lịch trình trong ngày và hộp thư nháp Outbox.
- Trong [Coding](#/docs/coding-guide), bạn thấy cây thư mục dự án, khung so sánh thay đổi trực quan và cửa sổ dòng lệnh tích hợp sẵn.
- Trong [Research](#/docs/research-guide) và [Quant](#/docs/quant-guide), bạn thấy bộ sưu tập tài liệu, sổ tay tính toán và bảng tổng hợp chỉ số.

## Phòng Team: Giao việc rõ ràng như làm việc với đồng nghiệp

Khi bạn có một đầu việc gồm nhiều bước — chẳng hạn vừa cần tra cứu tài liệu, vừa cần viết bản nháp báo cáo — hãy bước sang phòng **Team**. Tại đây, bạn chỉ cần nêu mục tiêu cho trợ lý trưởng \`Boss\`, hoặc gọi trực tiếp từng trợ lý chuyên môn vào phòng thảo luận chung. Tìm hiểu sâu hơn trong bài [Boss & Đội ngũ Bots chuyên trách](#/docs/boss-and-specialist-bots).

## Phòng Supervision: Nắm trọn mọi diễn biến trong một ánh nhìn

Bạn không bao giờ phải đoán xem AI đang làm gì phía sau hậu trường. Phòng **Supervision** gom toàn bộ hoạt động về một dòng thời gian mạch lạc:

- **Hàng đợi chờ duyệt**: Xem và chấp thuận các hành động quan trọng chỉ với một cú nhấp chuột (hoặc duyệt từ điện thoại qua [Ứng dụng Custos Mobile](#/docs/mobile-on-the-go)).
- **Lịch sử & Kết quả đã kiểm chứng**: Mở lại bất kỳ đầu việc nào trong quá khứ để xem AI đã đọc tài liệu nào, sửa những dòng nào và vượt qua bài kiểm tra ra sao.

> [!TIP]
> Dùng phím tắt \`Cmd+1\`, \`Cmd+2\`, \`Cmd+3\` (trên macOS) hoặc \`Ctrl+1\`, \`Ctrl+2\`, \`Ctrl+3\` (trên Windows/Linux) để bước qua lại giữa **Work**, **Team** và **Supervision** ngay lập tức mà không cần rời tay khỏi bàn phím.`,
  },
  {
    slug: 'copilot-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Bốn Chủ đề Công việc',
    title: 'Copilot — Trợ lý cá nhân hằng ngày',
    summary:
      'Ghi chú nhanh, sắp xếp kế hoạch trong ngày, chuẩn bị email và tin nhắn an toàn qua hộp thư nháp Outbox, và tự động hóa các công việc lặp lại.',
    mascot: '/mascots/owl-copilot.png',
    accent: 'sky',
    readMinutes: 5,
    markdown: `**Copilot** là không gian nhẹ nhàng nhất trong Custos, được thiết kế cho nhịp công việc hằng ngày của mọi người: viết tài liệu, chuẩn bị nội dung họp, quản lý đầu việc và giữ cho hộp thư luôn gọn gàng mà không lo AI tự ý gửi nhầm tin nhắn.

## Màn hình Copilot được tổ chức như thế nào?

Khi mở Copilot trong phòng [Work](#/docs/three-calm-rooms), màn hình được chia thành ba khu vực trực quan:

- **Sổ tay & Kế hoạch hôm nay (Cột trái)**: Nơi lưu các ghi chú nhanh, danh sách việc cần làm và những tệp tài liệu bạn đang tham chiếu trong tuần.
- **Không gian soạn thảo chính (Ở giữa)**: Trình viết Markdown thoáng đãng để bạn cùng AI phác thảo kế hoạch, biên tập bài viết hoặc tóm tắt biên bản cuộc họp.
- **Hộp thư đi nháp — Outbox (Cột phải)**: Nơi tập kết mọi email, tin nhắn hoặc lịch hẹn mà AI đã chuẩn bị sẵn chờ bạn xem lại lần cuối.

## Quy trình Outbox an toàn: Soạn sẵn nhưng không bao giờ tự gửi

Một trong những nỗi lo lớn nhất khi dùng trợ lý AI là việc AI vô tình gửi đi một bức thư chưa đúng ý hoặc đặt nhầm lịch họp với khách hàng. Copilot loại bỏ hoàn toàn rủi ro này bằng cơ chế **Outbox**:

| Giai đoạn | Việc Copilot tự động giúp bạn | Quyền quyết định của bạn |
| --- | --- | --- |
| **1. Chuẩn bị bản nháp** | Đọc ngữ cảnh ghi chú, soạn tiêu đề, nội dung thư và tệp đính kèm đề xuất. | Không có bất kỳ dữ liệu nào được gửi ra ngoài ở bước này. |
| **2. Kiểm tra tại Outbox** | Đánh dấu rõ người nhận, giọng văn và những điểm cần lưu ý. | Bạn có thể sửa trực tiếp từng câu chữ hoặc yêu cầu viết lại gọn hơn. |
| **3. Duyệt & Gửi đi** | Chỉ thực hiện gửi hoặc lưu vào ứng dụng thư khi bạn bấm **Duyệt gửi**. | Bạn luôn là người nhấn nút cuối cùng — xem thêm tại [Phê duyệt & Quyền riêng tư](#/docs/approvals-and-privacy). |

## Lịch trình tự động cho các thói quen lặp lại

Thay vì mỗi sáng đều phải gõ lại cùng một yêu cầu, bạn có thể tạo các **Lịch trình định kỳ (Routines)** để Copilot chuẩn bị sẵn thông tin trước giờ làm việc:

1. **Bản tin đầu ngày (8:00 sáng)**: Tổng hợp các việc còn dang dở từ hôm qua, nhắc lịch họp quan trọng và gợi ý ba ưu tiên chính trong ngày.
2. **Tổng kết cuối tuần (Chiều thứ Sáu)**: Gom toàn bộ ghi chú và các đầu việc đã hoàn thành trong tuần thành một bản báo cáo ngắn gọn.
3. **Dọn dẹp thư mục tải về**: Đề xuất phân loại hóa đơn, tài liệu PDF và ảnh chụp màn hình vào đúng thư mục dự án (luôn hiển thị danh sách xem trước trước khi di chuyển tệp).

> [!TIP]
> Nếu bạn đang di chuyển bên ngoài, mọi bản nháp Outbox và bản tóm tắt buổi sáng đều hiển thị gọn gàng trên tab \`Feed\` của [Custos Mobile](#/docs/mobile-on-the-go) để bạn đọc và duyệt ngay trên điện thoại.`,
  },
  {
    slug: 'coding-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Bốn Chủ đề Công việc',
    title: 'Coding — Lập trình trên nhánh cô lập & kiểm thử',
    summary:
      'Viết mã an toàn trên các nhánh làm việc tách biệt, cho hai phương án chạy đua song song, xem đối chiếu trực quan và chỉ gộp vào dự án chính khi kiểm thử vượt qua.',
    mascot: '/mascots/owl-coding.png',
    accent: 'mint',
    readMinutes: 6,
    markdown: `**Coding** được xây dựng dành cho các lập trình viên muốn tận dụng tốc độ của AI nhưng không bao giờ chấp nhận việc AI làm hỏng thư mục mã nguồn đang làm dở hoặc gộp những thay đổi chưa qua kiểm thử.

## Nhánh làm việc cô lập: Thư mục chính của bạn luôn nguyên vẹn

Trong nhiều công cụ lập trình AI thông thường, khi AI đang sửa dở năm tệp tin thì chính bạn cũng không thể chạy thử hay chuyển nhánh trên thư mục đó. Custos giải quyết triệt để điều này:

- Mỗi nhiệm vụ bạn giao cho AI đều được tách ra một **nhánh làm việc riêng biệt** ngay trên máy tính.
- Thư mục chính mà bạn đang mở trên trình soạn thảo cá nhân hoàn toàn không bị đụng chạm trong suốt quá trình AI viết mã và chạy thử.
- Bạn có thể giao ba nhiệm vụ sửa lỗi khác nhau cùng lúc mà các trợ lý không bao giờ ghi đè lên tệp của nhau.

## Cho hai phương án chạy đua song song

Khi gặp một bài toán khó — ví dụ tối ưu tốc độ truy vấn hoặc tái cấu trúc một mô-đun cũ — bạn không cần đoán xem mô hình AI nào làm tốt hơn. Bạn có thể bật chế độ **Chạy đua phương án (Candidate Race)**:

| Tiêu chí so sánh | Phương án A (ví dụ: Claude) | Phương án B (ví dụ: Codex / Gemini) |
| --- | --- | --- |
| **Môi trường chạy** | Nhánh cô lập A riêng biệt | Nhánh cô lập B riêng biệt |
| **Kiểm tra tự động** | Tự động biên dịch và chạy bộ kiểm thử thật của dự án | Tự động biên dịch và chạy cùng bộ kiểm thử đó |
| **Cách chọn kết quả** | Hiển thị số bài kiểm thử đạt, số dòng thay đổi và bản so sánh trực quan | Bạn chọn phương án gọn sạch nhất bằng một cú nhấp và hủy nhánh còn lại |

## Xem đối chiếu trực quan và chạy cửa sổ dòng lệnh tích hợp

Ngay trong không gian **Coding**, bạn có đầy đủ công cụ để nghiệm thu công việc nhanh chóng:

1. **Khung đối chiếu thay đổi (Visual Diff)**: Xem rõ từng dòng thêm mới hoặc xóa bỏ theo dạng song song hai cột, kèm lời giải thích ngắn gọn vì sao AI thay đổi đoạn mã đó.
2. **Cửa sổ dòng lệnh tích hợp**: Mở trực tiếp dòng lệnh ngay bên trong nhánh của AI để tự tay chạy thử ứng dụng, kiểm tra giao diện hoặc gõ thêm lệnh Git quen thuộc.
3. **Cổng gộp an toàn**: Nút **Gộp vào nhánh chính (Merge)** chỉ sáng xanh khi bộ kiểm thử bạn yêu cầu đã vượt qua hoàn toàn.

> [!IMPORTANT]
> Trước khi thực hiện bất kỳ lệnh có tác động rộng nào như xóa thư mục, cài đặt gói thư viện lạ hoặc đẩy mã lên kho lưu trữ từ xa, Custos luôn dừng lại và hiển thị thẻ phê duyệt rõ ràng. Xem chi tiết tại [Phê duyệt & Quyền riêng tư](#/docs/approvals-and-privacy).

> [!TIP]
> Bạn cũng có thể phối hợp Coding cùng [Boss & Đội ngũ Bots chuyên trách](#/docs/boss-and-specialist-bots): giao cho một Bot viết tính năng mới và một Bot kiểm thử độc lập rà soát các trường hợp biên trước khi gửi thẻ duyệt cho bạn.`,
  },
  {
    slug: 'research-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Bốn Chủ đề Công việc',
    title: 'Research — Nghiên cứu có kiểm chứng trích dẫn',
    summary:
      'Quản lý tủ tài liệu PDF, đối chiếu từng luận điểm với đúng đoạn trích gốc để ngăn bịa đặt nguồn, chạy sổ tay Python tương tác và xuất báo cáo chuẩn xác.',
    mascot: '/mascots/owl-research.png',
    accent: 'lavender',
    readMinutes: 5,
    markdown: `Khi làm nghiên cứu chuyên sâu, rủi ro nguy hiểm nhất của AI thông thường là viết ra những đoạn tổng hợp rất trôi chảy nhưng lại trích dẫn sai số liệu hoặc bịa ra bài báo không hề tồn tại. **Research** trong Custos được thiết kế để mọi kết luận đều bám rễ vững chắc vào tài liệu thật.

## Tổ chức tủ tài liệu đọc theo từng chuyên đề

Bạn có thể xây dựng kho tri thức riêng trên máy tính cho từng dự án nghiên cứu dài hạn:

- **Nạp đa dạng nguồn tư liệu**: Kéo thả tệp PDF, báo cáo tài chính, bài báo khoa học, bảng dữ liệu CSV hoặc các ghi chú Markdown của riêng bạn vào một **Bộ sưu tập (Collection)**.
- **Tìm kiếm theo ý nghĩa**: Tra cứu nhanh một khái niệm hoặc câu hỏi xuyên suốt hàng trăm trang tài liệu mà không cần nhớ chính xác từ khóa xuất hiện ở trang nào.
- **Kết nối kho học thuật**: Tra cứu và tải thêm tài liệu mở từ các thư viện học thuật khi bạn bật tiện ích trong [Chủ đề & Tiện ích mở rộng](#/docs/workbenches-and-addons).

## Kiểm chứng từng trích dẫn — Nói không với nguồn bịa đặt

Mỗi khi Custos soạn một bản tổng hợp nghiên cứu hoặc trả lời câu hỏi từ bộ sưu tập của bạn, hệ thống tự động thực hiện quy trình đối chiếu nguồn chặt chẽ:

| Trạng thái trích dẫn | Ý nghĩa trên màn hình đọc | Hành động bạn có thể làm |
| --- | --- | --- |
| **Đã xác thực nguồn** | Luận điểm khớp trực tiếp với đoạn văn hoặc bảng số liệu trong tài liệu gốc. | Nhấp vào thẻ số trích dẫn để mở ngay trang PDF gốc có tô sáng đoạn văn đó. |
| **Cần xem lại ngữ cảnh** | Tài liệu gốc có nhắc đến chủ đề nhưng số liệu hoặc điều kiện đi kèm có khác biệt nhỏ. | Đọc khung so sánh hai bên để chỉnh lại câu chữ cho thật chính xác. |
| **Thiếu dẫn chứng** | Chưa tìm thấy nguồn trong bộ sưu tập đủ sức chứng minh cho câu nhận định. | Yêu cầu AI gỡ bỏ nhận định đó hoặc bổ sung thêm tài liệu nguồn mới. |

> [!IMPORTANT]
> Custos chỉ trích dẫn những tài liệu thực sự có mặt trong bộ sưu tập hoặc nguồn đã xác minh của bạn — tuyệt đối không tự sáng tác tên tác giả hay năm xuất bản.

## Sổ tay phân tích Python luôn đồng bộ với báo cáo

Nghiên cứu hiện đại thường kết hợp cả đọc tài liệu lẫn xử lý số liệu. Không gian **Research** tích hợp sẵn sổ tay Python ngay cạnh trang viết báo cáo:

1. Yêu cầu AI đọc tệp dữ liệu CSV/Excel, làm sạch số liệu và vẽ biểu đồ thống kê ngay trong sổ tay.
2. Đưa bảng kết quả hoặc biểu đồ vào bản báo cáo tổng hợp chỉ bằng một thao tác ghim.
3. **Tự động làm mới khi dữ liệu đổi**: Nếu bạn cập nhật tệp dữ liệu gốc hoặc sửa công thức ở ô tính phía trên, Custos sẽ đánh dấu ngay các biểu đồ cũ để chạy lại, đảm bảo báo cáo cuối cùng không bao giờ sót số liệu lỗi thời.

> [!TIP]
> Khi cần chạy các mô hình phân tích dữ liệu lớn vượt quá sức mạnh laptop, bạn có thể mượn tạm GPU đám mây trong vài cú nhấp mà vẫn giữ nguyên sổ tay trên máy — xem tại [Chủ đề & Tiện ích mở rộng](#/docs/workbenches-and-addons).`,
  },
  {
    slug: 'quant-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Bốn Chủ đề Công việc',
    title: 'Quant — Thiết kế chiến lược & kiểm soát rủi ro',
    summary:
      'Phát triển ý tưởng định lượng, chạy kiểm thử lịch sử minh bạch không rò rỉ dữ liệu tương lai, đọc báo cáo rủi ro dễ hiểu và phê duyệt từng bước an toàn.',
    mascot: '/mascots/owl-quant.png',
    accent: 'amber',
    readMinutes: 6,
    markdown: `**Quant** mang đến một môi trường nghiêm cẩn nhưng trực quan cho các nhà nghiên cứu định lượng và giao dịch hệ thống. Thay vì chạy theo những đường cong lợi nhuận đẹp mắt trên giấy nhưng thất bại ngoài thực tế, Custos tập trung giúp bạn phát hiện sớm sai sót dữ liệu và giữ toàn quyền kiểm soát rủi ro.

## Từ ý tưởng đến chiến lược có quy tắc rõ ràng

Bạn có thể bắt đầu bằng việc mô tả giả thuyết thị trường bằng ngôn ngữ tự nhiên hoặc mở trực tiếp tệp mã chiến lược Python sẵn có:

- **Soạn thảo tín hiệu & quy tắc vốn**: Định nghĩa rõ điều kiện vào lệnh, thoát lệnh, phí giao dịch thực tế, độ trượt giá và giới hạn tỷ trọng cho từng mã tài sản.
- **Môi trường tính toán tách biệt**: Khi chạy kiểm thử, quá trình tính toán được ngắt khỏi mạng bên ngoài để chiến lược chỉ làm việc thuần túy trên bộ dữ liệu lịch sử đã chốt của bạn.

## Kiểm thử lịch sử sạch — Chặn rò rỉ dữ liệu tương lai

Một lỗi rất phổ biến khi nhờ AI viết chiến lược là vô tình dùng giá đóng cửa của ngày mai để ra quyết định cho ngày hôm nay, hoặc tối ưu tham số quá mức vào quá khứ. Trước khi trình bày kết quả, **Quant** tự động rà soát ba lớp bảo vệ:

| Lớp kiểm tra | Vấn đề giúp bạn phát hiện sớm | Cách hiển thị trên bảng tóm tắt |
| --- | --- | --- |
| **Chống nhìn trước tương lai** | Phát hiện công thức vô tình sử dụng dữ liệu chưa xuất hiện tại thời điểm ra lệnh. | Cảnh báo đỏ ngay tại dòng quy tắc vi phạm để sửa lại trước khi tính hiệu suất. |
| **Kiểm thử cuốn chiếu theo thời gian** | Đánh giá chiến lược qua nhiều giai đoạn thị trường nối tiếp nhau thay vì chỉ một đoạn thuận lợi. | Biểu đồ so sánh hiệu suất trong giai đoạn huấn luyện và giai đoạn kiểm chứng độc lập. |
| **Đo nguy cơ học vẹt quá khứ** | Cảnh báo khi bạn thử quá nhiều biến thể tham số khiến kết quả đẹp chỉ do may mắn ngẫu nhiên. | Thang điểm độ tin cậy rõ ràng (Cao / Trung bình / Cần thận trọng). |

## Đọc bảng tóm tắt hiệu suất và rủi ro rõ ràng

Mỗi lần chạy kiểm thử hoàn tất, Custos trình bày một trang báo cáo sạch sẽ gồm đường cong vốn, mức sụt giảm tối đa (Max Drawdown), tỷ lệ lợi nhuận trên rủi ro, chi phí phí giao dịch ước tính và nhật ký từng lệnh mẫu để bạn kiểm chứng bằng mắt thường.

## Phê duyệt từng bước từ chạy thử đến vận hành thật

Trong Custos, không một mô hình AI nào được phép tự ý nâng cấp chiến lược hay tự động đẩy lệnh ra tài khoản thật:

1. **Nghiên cứu (Backtest)**: Thử nghiệm tự do trên dữ liệu lịch sử lưu trên máy.
2. **Chạy mô phỏng (Paper)**: Đề xuất nâng lên chạy theo dữ liệu thời gian thực trên tài khoản giả lập — yêu cầu bạn xác nhận qua thẻ phê duyệt.
3. **Vận hành thật & Nút dừng khẩn cấp**: Mọi thay đổi hạn mức hoặc kích hoạt vận hành đều cần bạn phê duyệt trực tiếp. Đặc biệt, bạn luôn có nút **Tạm dừng khẩn cấp** ngay trên máy tính và trên [Ứng dụng Custos Mobile](#/docs/mobile-on-the-go) để ngắt toàn bộ hoạt động chiến lược chỉ với một chạm.

> [!NOTE]
> Toàn bộ mã nguồn chiến lược và bộ dữ liệu thị trường riêng của bạn đều nằm kín đáo trên ổ cứng máy tính — xem thêm cam kết bảo mật tại [Phê duyệt & Quyền riêng tư](#/docs/approvals-and-privacy).`,
  },
];
