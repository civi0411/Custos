import type { RawProductDocGuide } from './productDocsViPart1';

export const PRODUCT_DOCS_VI_PART2: RawProductDocGuide[] = [
  {
    slug: 'boss-and-specialist-bots',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Đội ngũ Boss & Bots',
    title: 'Boss & Đội ngũ Bots chuyên trách',
    summary:
      'Cách Snowy Owl Boss tiếp nhận mục tiêu lớn, chia nhỏ kế hoạch và phân công nhịp nhàng cho các Bots chuyên môn theo đúng những chủ đề bạn đã bật.',
    mascot: '/mascots/barn-owl.webp',
    accent: 'amber',
    readMinutes: 5,
    markdown: `Khi công việc vượt quá một câu hỏi ngắn — ví dụ vừa phải đối chiếu tài liệu, vừa phải sửa mã nguồn rồi tóm tắt lại báo cáo — việc tự tay copy kết quả giữa nhiều cửa sổ chat rất mất thời gian. Trong phòng [Team](#/docs/three-calm-rooms), Custos mang đến cho bạn một đội ngũ gọn gàng do **Boss** điều phối.

## Boss là ai và giúp gì cho bạn?

**Boss** (biểu tượng Cú Tuyết) là người quản lý công việc tận tâm của riêng bạn:

- **Lắng nghe mục tiêu tổng thể**: Bạn chỉ cần nói rõ kết quả mong muốn bằng ngôn ngữ đời thường, không cần chia sẵn từng lệnh kỹ thuật nhỏ.
- **Lập kế hoạch từng bước minh bạch**: Trước khi bắt tay vào làm, Boss trình bày danh sách các bước dự kiến để bạn góp ý hoặc điều chỉnh ngay từ đầu.
- **Giao đúng người, đúng việc**: Boss tự động chuyển từng phần việc cho đúng trợ lý chuyên môn (\`Bot\`) phù hợp nhất và tổng hợp lại kết quả gọn gàng cho bạn.

## Đội ngũ Bots chỉ xuất hiện theo chủ đề bạn bật

Custos không làm rối danh bạ của bạn bằng hàng chục nhân vật ảo không dùng tới. Các \`Bots\` chuyên trách chỉ được tạo ra tương ứng với những chủ đề công việc bạn đã bật:

| Chủ đề đang bật | Các Bots chuyên trách điển hình | Vai trò và trí nhớ riêng |
| --- | --- | --- |
| **Copilot** | Trợ lý Kế hoạch, Trợ lý Biên tập | Nhớ văn phong viết thư ưa thích, cấu trúc ghi chú và lịch trình tuần của bạn. |
| **Coding** | Kỹ sư Triển khai, Kỹ sư Kiểm thử | Nắm vững quy ước đặt tên, cấu trúc thư mục và cách chạy bộ kiểm thử của dự án. |
| **Research** | Chuyên viên Tư liệu, Chuyên viên Số liệu | Lưu giữ danh mục tài liệu nguồn, quy chuẩn trích dẫn và sổ tay phân tích. |
| **Quant** | Nhà Thiết kế Tín hiệu, Kiểm soát viên Rủi ro | Ghi nhớ quy tắc phí giao dịch, ngưỡng sụt giảm tối đa và danh mục theo dõi. |

## Trí nhớ tách biệt để không bị lẫn ngữ cảnh

Mỗi Bot chuyên trách sở hữu sổ ghi nhớ và phạm vi công việc riêng. Nhờ vậy, quy ước viết mã của dự án phần mềm không bao giờ bị trộn lẫn vào giọng văn viết thư khách hàng trong [Copilot](#/docs/copilot-guide).

## Khi nào nên nhắn trực tiếp cho Bot, khi nào nên nhắn cho Boss?

1. **Nhắn cho Boss** khi đầu việc liên quan đến nhiều bước hoặc kết hợp hai chủ đề khác nhau (ví dụ: đọc báo cáo trong [Research](#/docs/research-guide) rồi cập nhật kế hoạch tuần trong Copilot).
2. **Nhắn trực tiếp 1-1 cho từng Bot** khi bạn đã biết rõ việc nhỏ cần làm nhanh, chẳng hạn nhờ Kỹ sư Kiểm thử viết thêm hai bài kiểm tra cho hàm vừa sửa.
3. **Mời nhiều Bots vào chung một phòng** khi bạn muốn cả nhóm cùng thảo luận trên một bảng chung — xem tiếp tại [Phòng họp nhóm & Bảng ghim chung](#/docs/group-rooms-and-shared-board).

> [!TIP]
> Bạn có thể tùy chỉnh tên gọi, hướng dẫn phong cách làm việc hoặc đổi mô hình AI riêng cho từng Bot bất cứ lúc nào ngay trong thẻ hồ sơ của Bot đó.`,
  },
  {
    slug: 'group-rooms-and-shared-board',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Đội ngũ Boss & Bots',
    title: 'Phòng họp nhóm & Bảng ghim chung',
    summary:
      'Phối hợp nhiều Bots trong cùng một phòng thảo luận bằng thao tác nhắc tên @mention, giới hạn vòng trao đổi thông minh để không bao giờ lặp vô tận và ghim sản phẩm lên bảng chung.',
    mascot: '/mascots/red-panda.webp',
    accent: 'peach',
    readMinutes: 5,
    markdown: `Đôi khi những ý tưởng tốt nhất đến từ việc để hai góc nhìn chuyên môn phản biện lẫn nhau — chẳng hạn để người viết đề xuất tính năng trao đổi trực tiếp với người kiểm tra bảo mật. **Phòng họp nhóm (Group Rooms)** trong Custos giúp buổi làm việc chung đó diễn ra trật tự, tiết kiệm và luôn đi tới kết quả cụ thể.

## Gọi đúng trợ lý bằng thao tác nhắc tên \`@mention\`

Trong một phòng họp nhóm, các Bots sẽ không nói leo hay trả lời chồng chéo lên nhau. Mọi lượt trao đổi đều rõ ràng như trong ứng dụng nhắn tin công việc quen thuộc:

- Gõ \`@\` kèm tên Bot (ví dụ \`@Coding\` hoặc \`@Research\`) khi bạn muốn hỏi đích danh một chuyên viên.
- Gõ \`@Boss\` khi bạn muốn trợ lý trưởng đứng ra tóm tắt cuộc thảo luận và chốt phương án tiếp theo.
- Đính kèm tệp tài liệu, nhánh mã nguồn hoặc biểu đồ ngay vào tin nhắn để mọi thành viên trong phòng cùng nhìn vào một nguồn dữ liệu thống nhất.

## Thảo luận có điểm dừng — Không bao giờ tự nói chuyện vô tận

Một vấn đề thường gặp ở các hệ thống nhiều AI là các trợ lý cứ qua lại khen nhau hoặc tranh luận vòng tròn làm tốn thời gian và chi phí tài khoản AI của bạn. Custos ngăn chặn hoàn toàn tình trạng này bằng cơ chế **Vòng trao đổi có giới hạn**:

| Quy tắc vận hành trong phòng | Lợi ích thiết thực cho bạn |
| --- | --- |
| **Giới hạn số lượt phản hồi liên tiếp** | Các Bots chỉ trao đổi qua lại trong số lượt ngắn gọn đã định để hoàn tất mục tiêu rồi tự động dừng lại chờ ý kiến của bạn. |
| **Chỉ tiếp tục khi có thông tin mới** | Nếu hai Bots đã thống nhất phương án, \`Boss\` sẽ chốt kết luận ngay thay vì kéo dài hội thoại. |
| **Nút tạm dừng tức thì** | Bạn luôn có thể xen vào đổi hướng hoặc nhấn dừng cuộc thảo luận bất cứ giây nào. |

## Bảng ghim chung (Shared Board): Không lo trôi kết quả quan trọng

Trong một cuộc trò chuyện sôi nổi, bản kế hoạch cuối cùng hay bảng số liệu quan trọng rất dễ bị trôi lên phía trên. Vì vậy, mỗi phòng họp nhóm đều có một **Bảng ghim chung** nằm gọn bên cạnh khung hội thoại:

1. **Ghim tài liệu bàn giao**: Mọi bản nháp hoàn chỉnh, danh sách việc cần làm, bảng tổng hợp trích dẫn hoặc bản so sánh mã nguồn đều được ghim thành từng thẻ ngăn nắp trên bảng.
2. **Luôn thấy phiên bản mới nhất**: Khi một Bot cập nhật lại bản báo cáo theo góp ý của bạn, thẻ trên bảng ghim sẽ cập nhật phiên bản mới kèm lịch sử thay đổi rõ ràng.
3. **Chuyển thẳng sang phòng Work**: Nhấp vào bất kỳ thẻ sản phẩm nào trên bảng ghim để mở trực tiếp trong không gian [Work](#/docs/three-calm-rooms) và tự tay chỉnh sửa chi tiết cuối cùng.

> [!NOTE]
> Bạn có thể theo dõi các phòng họp nhóm và đọc toàn bộ thẻ trên bảng ghim ngay từ tab \`Chats\` và \`Team\` trên [Ứng dụng Custos Mobile](#/docs/mobile-on-the-go) khi đang di chuyển.`,
  },
  {
    slug: 'approvals-and-privacy',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Đội ngũ Boss & Bots',
    title: 'Phê duyệt & Quyền riêng tư',
    summary:
      'Cách Custos giữ bạn luôn ở vị trí cầm lái với thẻ phê duyệt dễ hiểu, quyền tin cậy cho các thao tác quen thuộc, thu hồi quyền bất cứ lúc nào và lưu trữ dữ liệu 100% trên máy.',
    mascot: '/mascots/pine-bear.webp',
    accent: 'mint',
    readMinutes: 5,
    markdown: `Sự tự động chỉ thực sự hữu ích khi bạn cảm thấy hoàn toàn yên tâm. Custos được thiết kế với triết lý rõ ràng: AI là người chuẩn bị tận tụy, còn bạn luôn là người nắm quyền quyết định cuối cùng đối với tài sản, tệp tin và uy tín cá nhân của mình.

## Thẻ phê duyệt rõ ràng trước mọi hành động quan trọng

Custos phân biệt rạch ròi giữa các thao tác đọc/nháp an toàn và các thao tác tạo ra thay đổi thật bên ngoài:

| Nhóm hành động | Cách Custos xử lý mặc định | Ví dụ cụ thể |
| --- | --- | --- |
| **Đọc & Chuẩn bị nháp** | Chạy êm ái không làm phiền bạn | Đọc tệp trong thư mục dự án, tìm kiếm ghi chú, viết bản nháp vào Outbox hoặc chạy thử trên nhánh cô lập. |
| **Thay đổi cục bộ quan trọng** | Hiện thẻ phê duyệt tóm tắt rõ nội dung | Gộp mã vào nhánh chính, xóa hoặc di chuyển hàng loạt tệp tin, cài đặt công cụ mới. |
| **Tác động ra bên ngoài** | Luôn yêu cầu bạn xác nhận tường minh | Gửi email thật, đẩy mã lên GitHub, kết nối dịch vụ mới hoặc kích hoạt bước giao dịch trong [Quant](#/docs/quant-guide). |

Mỗi **Thẻ phê duyệt** đều viết bằng ngôn ngữ dễ hiểu — nêu rõ *Ai đang xin phép*, *Muốn làm việc gì*, *Ảnh hưởng tới tệp hay tài khoản nào* — kèm bản xem trước để bạn kiểm tra trong vài giây trước khi bấm **Chấp thuận** hoặc **Từ chối**.

## Cấp quyền tin cậy cho việc quen thuộc & Thu hồi bất cứ lúc nào

Để không làm gián đoạn mạch làm việc của bạn với những thao tác lặp lại mà bạn đã hoàn toàn tin tưởng (chẳng hạn cho phép chạy bộ kiểm thử dự án trong [Coding](#/docs/coding-guide)):

1. Khi thẻ phê duyệt hiện ra, bạn có thể chọn **Duyệt một lần này** hoặc **Cho phép cho phiên làm việc / thư mục dự án này**.
2. Mọi quyền bạn từng cấp đều được liệt kê minh bạch tại một bảng quản lý duy nhất trong phòng [Supervision](#/docs/three-calm-rooms).
3. Bạn có thể **thu hồi bất kỳ quyền nào chỉ bằng một cú nhấp** — hiệu lực áp dụng ngay lập tức.

## Dữ liệu của bạn nằm gọn trên máy tính cá nhân

Quyền riêng tư trong Custos không phải là một tùy chọn ẩn sâu trong cài đặt mà là cách ứng dụng vận hành mặc định ngay từ đầu:

- **Lưu trữ cục bộ trên ổ cứng**: Cơ sở dữ liệu ghi chú, lịch sử trò chuyện, bộ sưu tập PDF và mã nguồn đều nằm trực tiếp trong thư mục máy tính của bạn.
- **Khóa kết nối nằm trong két bảo mật hệ điều hành**: Các khóa tài khoản AI hay dịch vụ ngoài được cất giữ an toàn trong Keychain (macOS), Credential Locker (Windows) hoặc Secret Service (Linux), không bao giờ lưu dạng văn bản thô trong tệp cấu hình dự án.
- **Chỉ gửi đúng ngữ cảnh cần thiết**: Khi bạn dùng mô hình AI đám mây, chỉ đoạn văn bản liên quan tới câu hỏi hiện tại mới được gửi tới nhà cung cấp AI mà bạn đã chọn — hoặc không gửi một byte nào ra ngoài nếu bạn chọn mô hình ngoại tuyến.

> [!IMPORTANT]
> Ngay cả khi bạn ghép đôi điện thoại để duyệt việc từ xa, toàn bộ nội dung giữa máy tính và điện thoại đều được mã hóa đầu cuối. Đọc tiếp cách kết nối an toàn tại [Ghép đôi điện thoại của bạn](#/docs/pair-your-phone).`,
  },
  {
    slug: 'pair-your-phone',
    chapterId: 'mobile-companion',
    chapterTitle: '04. Ứng dụng Custos Mobile',
    title: 'Ghép đôi điện thoại của bạn',
    summary:
      'Kết nối điện thoại với máy tính chỉ trong vài giây bằng mã QR trên cùng mạng Wi-Fi hoặc truy cập an toàn từ xa mà không để lộ dữ liệu cá nhân, kèm nút gỡ thiết bị tức thì.',
    mascot: '/mascots/star-shiba.webp',
    accent: 'amber',
    readMinutes: 4,
    markdown: `**Custos Mobile** không phải là một bản sao thu nhỏ tách biệt mà là chiếc điều khiển từ xa an toàn nối trực tiếp với không gian Custos đang chạy trên máy tính của bạn. Nhờ đó, bạn có thể rời bàn làm việc đi uống cà phê mà vẫn nắm trọn tiến độ hoặc duyệt nhanh một đầu việc đang chờ.

## Ghép đôi trong 10 giây bằng mã QR

Bạn không cần tạo tài khoản đám mây trung gian hay cấu hình mạng phức tạp trên bộ phát Wi-Fi ở nhà. Quy trình ghép đôi diễn ra gọn nhẹ trong ba bước:

1. Trên máy tính, mở Custos và nhấn nút **Ghép đôi điện thoại (Pair Mobile)** ở góc trên màn hình để hiển thị mã QR dùng một lần.
2. Mở ứng dụng **Custos Mobile** trên iOS hoặc Android và hướng camera quét mã QR đó.
3. Xác nhận tên thiết bị (ví dụ: *iPhone của Minh*) hiển thị trên màn hình máy tính để hoàn tất liên kết bảo mật giữa hai thiết bị.

Nếu đang mở sẵn cửa sổ dòng lệnh, bạn cũng có thể gọi nhanh bảng mã QR bằng lệnh:

\`\`\`bash
custos pair mobile --qr
\`\`\`

## Tự động chuyển mượt giữa Wi-Fi nội bộ và mạng di động 4G/5G

Sau khi ghép đôi xong, Custos tự động chọn đường truyền tối ưu nhất tùy theo vị trí của bạn:

| Tình huống sử dụng | Cách điện thoại kết nối với máy tính | Độ riêng tư dữ liệu |
| --- | --- | --- |
| **Ở cùng nhà hoặc văn phòng** | Truyền trực tiếp qua mạng Wi-Fi nội bộ với tốc độ tức thì, không cần đi vòng qua Internet. | Mã hóa đầu cuối trực tiếp giữa hai thiết bị. |
| **Khi bạn ra ngoài (4G / 5G / Wi-Fi quán cà phê)** | Tự động chuyển sang cầu nối chuyển tiếp được mã hóa kín mà không cần bạn mở cổng mạng tại nhà. | Máy chủ chuyển tiếp chỉ chuyển các gói tin đã khóa kín — hoàn toàn không lưu và không thể đọc nội dung tệp hay tin nhắn của bạn. |

> [!NOTE]
> Ngay cả thông báo đẩy gửi tới màn hình khóa điện thoại cũng được giữ kín đáo: thông báo chỉ báo hiệu có mục mới chờ bạn xem, và nội dung chi tiết chỉ được giải mã trực tiếp bên trong điện thoại của bạn.

## Quản lý và gỡ quyền thiết bị chỉ với một cú nhấp

Bạn luôn kiểm soát hoàn toàn danh sách các thiết bị được phép kết nối vào máy tính của mình:

- Mở mục **Thiết bị đã ghép đôi** trên máy tính để xem danh sách điện thoại hoặc máy tính bảng đang có quyền truy cập cùng thời điểm kết nối gần nhất.
- Nếu bạn đổi điện thoại mới hoặc làm thất lạc máy, chỉ cần bấm **Gỡ thiết bị (Unpair)** trên máy tính. Khóa kết nối của chiếc điện thoại đó sẽ bị vô hiệu hóa ngay lập tức.

> [!TIP]
> Sau khi ghép đôi thành công, hãy xem bài [Làm việc linh hoạt trên điện thoại](#/docs/mobile-on-the-go) để khám phá cách sử dụng 5 tab gọn gàng trên Custos Mobile.`,
  },
  {
    slug: 'mobile-on-the-go',
    chapterId: 'mobile-companion',
    chapterTitle: '04. Ứng dụng Custos Mobile',
    title: 'Làm việc linh hoạt trên điện thoại',
    summary:
      'Khám phá 5 tab trực quan (Feed, Team, Chats, Work, Ops), duyệt công việc chờ xử lý chỉ bằng một chạm, xem thay đổi mã nguồn và mở cửa sổ dòng lệnh từ xa.',
    mascot: '/mascots/arctic-fox.webp',
    accent: 'sky',
    readMinutes: 5,
    markdown: `Giao diện của **Custos Mobile** được thiết kế đặc biệt cho thao tác một tay khi bạn đang di chuyển: chữ rõ ràng, không nhồi nhét bảng biểu rối mắt và đưa những quyết định quan trọng nhất lên ngay tầm ngón cái.

## Năm tab gọn gàng cho mọi nhu cầu từ xa

Thanh điều hướng dưới cùng của ứng dụng chia thành 5 không gian rõ rệt:

| Tab trên Mobile | Dùng để làm gì nhanh nhất? | Tương ứng với không gian nào trên máy tính? |
| --- | --- | --- |
| **Feed** | Xem tóm tắt tiến độ mới nhất và xử lý các thẻ phê duyệt đang chờ bạn quyết định. | Hàng đợi duyệt trong [Supervision](#/docs/three-calm-rooms) & Outbox của [Copilot](#/docs/copilot-guide) |
| **Team** | Xem trạng thái của \`Boss\` cùng các \`Bots\` chuyên trách đang rảnh hay đang làm việc. | Danh bạ đội ngũ trong [Boss & Đội ngũ Bots](#/docs/boss-and-specialist-bots) |
| **Chats** | Nhắn tin giao việc mới cho Boss hoặc tham gia thảo luận trong các phòng họp nhóm. | Hội thoại & Bảng ghim trong [Phòng họp nhóm](#/docs/group-rooms-and-shared-board) |
| **Work** | Duyệt cây thư mục dự án, đọc tài liệu báo cáo và xem khung so sánh thay đổi Git. | Không gian [Work](#/docs/three-calm-rooms) trên máy tính |
| **Ops** | Mở cửa sổ dòng lệnh trực tiếp từ xa, kiểm tra sức khỏe máy tính hoặc bấm nút dừng khẩn cấp. | Giám sát hệ thống & an toàn vận hành |

## Duyệt nhanh các mục đang chờ chỉ bằng một chạm

Khi một trợ lý hoàn tất bản nháp email quan trọng hoặc đã chạy xong bộ kiểm thử cho nhánh mã mới, thẻ phê duyệt sẽ xuất hiện ngay đầu tab **Feed**:

1. Chạm vào thẻ để đọc bản tóm tắt ngắn gọn và xem trước nội dung thay đổi (ví dụ: nội dung bức thư trong Outbox hoặc các tệp mã nguồn vừa được cập nhật).
2. Chọn **Chấp thuận** (có thể bật xác thực Face ID / vân tay trên điện thoại để tránh bấm nhầm trong túi quần) hoặc chọn **Yêu cầu chỉnh lại** kèm một dòng ghi chú nhanh.
3. Nếu có nhiều bước kiểm tra nhỏ cùng loại đang chờ, bạn có thể xem danh sách tóm tắt và duyệt gọn trong vài giây để đội ngũ AI trên máy tính tiếp tục làm việc không bị ngắt quãng.

## Xem tệp tin, đối chiếu Git và mở dòng lệnh từ xa

Bạn không cần mở laptop giữa đường chỉ để kiểm tra một chi tiết nhỏ:

- **Trong tab Work**: Mở đọc trọn vẹn báo cáo nghiên cứu vừa xuất xong, hoặc lướt xem từng đoạn thay đổi màu xanh/đỏ của nhánh [Coding](#/docs/coding-guide) được căn chỉnh vừa vặn cho màn hình dọc của điện thoại.
- **Trong tab Ops**: Mở trực tiếp cửa sổ dòng lệnh kết nối về máy tính để kiểm tra trạng thái dịch vụ, khởi động lại một tiến trình hoặc kích hoạt nút **Tạm dừng khẩn cấp** cho chiến lược trong [Quant](#/docs/quant-guide).

> [!TIP]
> Nếu kết nối mạng di động chập chờn khi bạn đi vào thang máy hay tàu điện, Custos Mobile sẽ tự động nối lại phiên làm việc ngay khi có sóng mà không làm mất dở dòng lệnh hay tin nhắn bạn đang gõ.`,
  },
  {
    slug: 'workbenches-and-addons',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Mở rộng, Nhẹ máy & Hỏi đáp',
    title: 'Chủ đề & Tiện ích mở rộng',
    summary:
      'Bật hoặc tắt các chủ đề công việc bất cứ lúc nào mà không mất dữ liệu cũ, kết nối thêm công cụ ngoài như GitHub, Linear và mượn GPU đám mây khi cần sức mạnh tính toán lớn.',
    mascot: '/mascots/amethyst-owl.webp',
    accent: 'lavender',
    readMinutes: 5,
    markdown: `Nhu cầu công việc của bạn luôn thay đổi theo từng giai đoạn: tháng này bạn chỉ cần viết tài liệu và quản lý kế hoạch, tháng sau bạn lại bắt đầu một dự án phân tích dữ liệu lớn. Custos cho phép bạn mở rộng hoặc thu gọn không gian làm việc linh hoạt như lắp ghép những khối mô-đun sạch sẽ.

## Bật tắt chủ đề bất cứ lúc nào — Không bao giờ mất dữ liệu

Bạn có thể mở mục **Quản lý Chủ đề (Workbenches)** trong phần Cài đặt để bật thêm hoặc tạm ẩn đi bất kỳ chủ đề nào trong bốn chủ đề ([Copilot](#/docs/copilot-guide), [Coding](#/docs/coding-guide), [Research](#/docs/research-guide), [Quant](#/docs/quant-guide)):

- **Khi tạm tắt một chủ đề**: Các nút điều hướng, công cụ chuyên biệt và \`Bots\` của chủ đề đó sẽ ẩn đi ngay lập tức để giao diện gọn nhẹ tuyệt đối, đồng thời giải phóng bộ nhớ nền.
- **Dữ liệu vẫn nguyên vẹn 100%**: Toàn bộ dự án, ghi chú, bộ sưu tập PDF và lịch sử trò chuyện của chủ đề đó vẫn nằm an toàn trên ổ cứng máy bạn. Khi bạn bật lại sau vài tuần hay vài tháng, mọi thứ tiếp tục đúng ngay vị trí bạn từng dừng lại.

## Kết nối các công cụ quen thuộc bên ngoài

Thay vì buộc bạn từ bỏ những dịch vụ đang dùng hằng ngày, Custos hỗ trợ kết nối có kiểm soát với hệ sinh thái công cụ phổ biến:

| Nhóm tiện ích | Ví dụ dịch vụ kết nối | Cách hỗ trợ công việc của bạn |
| --- | --- | --- |
| **Quản lý mã nguồn & dự án** | GitHub, GitLab, Linear | Đọc danh sách đầu việc được giao, đối chiếu lỗi và chuẩn bị yêu cầu gộp mã chờ bạn duyệt. |
| **Kho tài liệu & học thuật** | ArXiv, OpenAlex, PubMed, thư mục tài liệu nội bộ | Tìm kiếm bài báo khoa học thật, tải bản PDF mở và kiểm tra thông tin xuất bản cho Research. |
| **Giao tiếp & lịch trình** | Lịch làm việc, Hộp thư điện tử | Đọc lịch trống để gợi ý khung giờ họp và chuẩn bị thư trả lời vào Outbox của Copilot. |

> [!NOTE]
> Mọi tiện ích kết nối ngoài đều tuân thủ đúng quy tắc của [Phê duyệt & Quyền riêng tư](#/docs/approvals-and-privacy): tiện ích chỉ được truy cập những quyền bạn cho phép và luôn hỏi ý kiến trước khi ghi hay gửi dữ liệu ra ngoài.

## Mượn sức mạnh GPU đám mây cho các tác vụ nặng

Chiếc laptop mỏng nhẹ của bạn rất tuyệt vời cho công việc thường ngày, nhưng đôi khi một sổ tay phân tích trong **Research** hoặc một bài kiểm thử dữ liệu lớn trong **Quant** cần sức mạnh tính toán vượt trội:

1. Kết nối phiên tính toán từ xa tới tài khoản **Google Colab**, **Kaggle** hoặc máy trạm GPU riêng của bạn ngay trong phần Tiện ích tính toán.
2. Khi chạy một ô tính nặng, Custos gửi phần việc tính toán đó lên GPU từ xa và đồng bộ kết quả, biểu đồ trực tiếp về lại sổ tay trên máy bạn.
3. Custos tự động lưu điểm khôi phục định kỳ trong lúc chạy — nếu phiên GPU miễn phí trên đám mây hết giờ giữa chừng, bạn có thể nối tiếp công việc từ bước lưu gần nhất thay vì phải chạy lại từ con số không.`,
  },
  {
    slug: 'quiet-and-battery-friendly',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Mở rộng, Nhẹ máy & Hỏi đáp',
    title: 'Vận hành êm ái & Tiết kiệm pin',
    summary:
      'Vì sao Custos luôn giữ máy tính mát mẻ và bền pin: cập nhật tức thì theo sự kiện không quét nền liên tục, tự ngủ đông sau 10 phút nghỉ và dọn bộ nhớ đệm an toàn 1 chạm.',
    mascot: '/mascots/sage-owl.webp',
    accent: 'mint',
    readMinutes: 4,
    markdown: `Một công cụ mở suốt ngày trên laptop không được phép làm quạt tản nhiệt kêu vù vù hay ngốn cạn pin chỉ sau một buổi sáng ở quán cà phê. Ngay từ nền tảng cốt lõi, Custos được chăm chút để trở thành một người bạn đồng hành nhẹ nhàng, tôn trọng tài nguyên chiếc máy tính của bạn.

## Cập nhật tức thì mà không quét nền liên tục

Nhiều ứng dụng làm chậm máy vì cứ mỗi vài giây lại chạy vòng lặp hỏi xem có tệp nào mới hay có tin nhắn nào vừa xong không. Custos vận hành theo hướng hoàn toàn ngược lại:

- **Chỉ thức dậy khi có việc thật**: Khi bạn không gõ lệnh và không có tác vụ AI nào đang chạy, ứng dụng đứng yên hoàn toàn, gần như không tiêu tốn xung nhịp vi xử lý.
- **Phản hồi ngay khi có thay đổi**: Ngay khoảnh khắc một bài kiểm thử vừa chạy xong hay một bản nháp vừa hoàn tất, thông báo được đẩy thẳng lên màn hình [Supervision](#/docs/three-calm-rooms) và [Custos Mobile](#/docs/mobile-on-the-go) mà không có độ trễ.

## Tự động ngủ đông phiên nhàn rỗi sau 10 phút

Khi bạn mở nhiều nhánh làm việc trong [Coding](#/docs/coding-guide) hoặc nhiều sổ tay tính toán Python trong [Research](#/docs/research-guide), việc giữ tất cả luôn thức trong bộ nhớ RAM là không cần thiết:

| Trạng thái phiên làm việc | Chuyện gì diễn ra phía sau? | Trải nghiệm của bạn khi quay lại |
| --- | --- | --- |
| **Đang sử dụng tích cực** | Cửa sổ dòng lệnh và sổ tay tính toán sẵn sàng phản hồi tức thì. | Làm việc mượt mà không có bất kỳ gián đoạn nào. |
| **Nghỉ quá 10 phút không chạm tới** | Custos tự động lưu trạng thái hiện tại và đưa các tiến trình phụ về chế độ ngủ đông để trả lại RAM cho máy. | Máy tính mát mẻ, nhường bộ nhớ cho trình duyệt và các ứng dụng khác của bạn. |
| **Khi bạn nhấp mở lại** | Phiên làm việc thức dậy êm ái trong chớp mắt với đầy đủ lịch sử và biến số đang dở. | Bạn tiếp tục công việc liền mạch như chưa từng tạm nghỉ. |

## Dọn dẹp bộ nhớ đệm 1 chạm — Không bao giờ chạm vào việc đang làm dở

Sau nhiều tuần biên dịch dự án lớn hoặc tải hàng trăm tài liệu tham khảo, các tệp tạm trên máy có thể chiếm kha khá dung lượng ổ cứng. Trong mục **Chăm sóc hệ thống**, Custos cung cấp nút **Dọn bộ nhớ đệm an toàn**:

1. Hệ thống quét và thống kê rõ dung lượng có thể giải phóng từ các tệp tạm cũ, nhật ký đã hết hạn và các nhánh thử nghiệm đã hủy từ lâu.
2. **Bảo vệ tuyệt đối công việc chưa lưu**: Custos tự động khóa bảo vệ mọi nhánh đang có thay đổi chưa gộp, mọi bản nháp trong Outbox, sổ tay đang mở và toàn bộ cơ sở dữ liệu dự án chính của bạn.
3. Bạn xem trước bảng thống kê dung lượng rồi nhấn xác nhận một lần để lấy lại hàng gigabyte ổ cứng sạch sẽ.

> [!TIP]
> Bạn có thể kiểm tra nhanh mức RAM và dung lượng ổ cứng mà Custos đang sử dụng ngay tại góc dưới phòng **Supervision** hoặc trong tab \`Ops\` trên điện thoại.`,
  },
  {
    slug: 'recording-product-clips',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Mở rộng, Nhẹ máy & Hỏi đáp',
    title: 'Quay video minh họa sản phẩm',
    summary:
      'Hướng dẫn đơn giản để tự quay các đoạn video lặp mượt mà (tỷ lệ 16:10 cho máy tính và 9:19.5 cho điện thoại) và thả tệp .webm / .mp4 vào đúng khung hiển thị trên website.',
    mascot: '/mascots/blossom-owl.webp',
    accent: 'peach',
    readMinutes: 4,
    markdown: `Trang giới thiệu của Custos có sẵn các khung trình chiếu video được căn chỉnh chuẩn xác cho cả màn hình máy tính lẫn điện thoại. Khi chưa có tệp video thật, website hiển thị bản mô phỏng trực quan; ngay khi bạn thả tệp video đã quay vào đúng thư mục, khung hình sẽ tự động phát đoạn quay thực tế của bạn.

## Chuẩn bị khung hình trước khi bấm máy

Để đoạn video ngắn (thường dài từ 8 đến 15 giây) trông sắc nét, đồng bộ và dễ theo dõi nhất, bạn nên thống nhất vài thiết lập nhỏ trước khi quay:

| Loại khung hình | Tỷ lệ chuẩn | Độ phân giải khuyến nghị | Mẹo giúp hình ảnh đẹp mắt |
| --- | --- | --- | --- |
| **Máy tính (Desktop)** | \`16:10\` | \`1920 x 1200\` ở 60 khung hình/giây | Bật giao diện tối mặc định của Custos, ẩn thanh dấu trang trình duyệt và các biểu tượng lộn xộn trên màn hình nền. |
| **Điện thoại (Mobile)** | \`9:19.5\` | \`886 x 1920\` ở 60 khung hình/giây | Quay trực tiếp từ trình mô phỏng điện thoại hoặc chế độ quay màn hình gốc trên iPhone / Android ở chiều dọc. |

## Ba bước quay một đoạn lặp tự nhiên

1. **Chọn đúng một câu chuyện ngắn cho mỗi clip**: Ví dụ một clip chỉ tập trung quay cảnh chuyển giữa ba phòng [Work, Team, Supervision](#/docs/three-calm-rooms), một clip khác quay cảnh duyệt thẻ phê duyệt 1 chạm trên [Custos Mobile](#/docs/mobile-on-the-go).
2. **Thao tác chậm rãi, dứt khoát**: Di chuyển chuột theo đường thẳng nhẹ nhàng và dừng lại khoảng 1 giây ở bước kết quả (khi bài kiểm thử báo đạt hoặc khi thẻ phê duyệt chuyển sang màu xanh) để người xem kịp nhìn rõ.
3. **Kết thúc gần giống cảnh mở đầu**: Đưa màn hình về lại trạng thái cân đối ở giây cuối để khi video tự động phát lặp lại sẽ không bị giật khung hình.

## Xuất tệp gọn nhẹ và thả vào thư mục website

Website hỗ trợ phát tự động không tiếng (muted loop) với hai định dạng phổ biến là \`.webm\` (ưu tiên vì dung lượng rất nhẹ) và \`.mp4\` (tương thích rộng trên mọi thiết bị Safari/iOS). Nếu có sẵn công cụ \`ffmpeg\`, bạn có thể chuyển đổi tệp quay gốc \`.mov\` bằng lệnh mẫu sau:

\`\`\`bash
# Xuất video khung máy tính 16:10 (1920x1200)
ffmpeg -y -i raw-recording.mov -vf "fps=60,scale=1920:1200" -an public/clips/rooms-spatial-trio.webm
ffmpeg -y -i raw-recording.mov -vf "fps=60,scale=1920:1200" -an public/clips/rooms-spatial-trio.mp4
\`\`\`

Sau đó, bạn chỉ cần đặt cặp tệp \`.webm\` và \`.mp4\` đúng theo tên mã khung hình vào thư mục \`public/clips/\` của website (ví dụ \`rooms-spatial-trio\`, \`wb-coding-worktree-race\`, \`mobile-qr-pair-batch-hitl\`).

> [!TIP]
> Bạn có thể mở trang **Showcase** trên website để xem danh sách đầy đủ tên các khung video cùng gợi ý kịch bản 3 bước cho từng cảnh quay.`,
  },
  {
    slug: 'faq-and-tips',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Mở rộng, Nhẹ máy & Hỏi đáp',
    title: 'Câu hỏi thường gặp & Mẹo nhanh',
    summary:
      'Giải đáp ngắn gọn những thắc mắc phổ biến nhất về chế độ dùng không cần mạng, đổi nhà cung cấp AI, sao lưu dữ liệu cá nhân, hủy ghép đôi điện thoại và bảng phím tắt.',
    mascot: '/mascots/amber-owl.webp',
    accent: 'amber',
    readMinutes: 5,
    markdown: `Dưới đây là lời giải đáp nhanh cho những câu hỏi thường gặp nhất trong quá trình sử dụng Custos hằng ngày, kèm bảng phím tắt giúp bạn thao tác nhanh hơn trên bàn phím.

## Dùng ngoại tuyến & Đổi nhà cung cấp AI

### Tôi có thể dùng Custos khi không có kết nối Internet không?

Hoàn toàn được. Vì toàn bộ tài liệu, mã nguồn và lịch sử làm việc đều lưu ngay trên ổ cứng máy bạn, bạn luôn mở đọc và chỉnh sửa được mọi dự án khi không có mạng. Nếu bạn cài thêm một mô hình ngoại tuyến trên máy (qua Ollama hoặc LM Studio — xem lại bài [Cài đặt & Lần chạy đầu tiên](#/docs/install-and-first-run)), cả các trợ lý AI cũng hoạt động bình thường trên chuyến bay hay ở nơi mất sóng.

### Tôi có bị khóa chặt vào một hãng AI duy nhất không?

Không hề. Bạn có thể đổi giữa Claude, OpenAI, Gemini hoặc mô hình ngoại tuyến bất cứ lúc nào mà vẫn giữ nguyên toàn bộ lịch sử trò chuyện, ghi chú dự án và trí nhớ của đội ngũ [Boss & Bots](#/docs/boss-and-specialist-bots). Bạn thậm chí có thể dùng hai hãng AI cùng lúc để chạy đua phương án trong [Coding](#/docs/coding-guide).

## Sao lưu dữ liệu & Quản lý thiết bị từ xa

### Làm thế nào để tôi sao lưu toàn bộ dữ liệu làm việc trong Custos?

Rất đơn giản: mọi dự án và cơ sở dữ liệu không gian làm việc của bạn đều nằm gọn trong thư mục Custos cục bộ mà bạn đã chọn trên máy tính. Bạn chỉ cần đưa thư mục đó vào công cụ sao lưu quen thuộc của mình (như Time Machine trên macOS, ổ cứng rời hoặc bản sao lưu mã hóa cá nhân). Khi sang máy tính mới, chỉ cần trỏ Custos về lại thư mục đó là mọi ghi chú và lịch sử đều trở lại nguyên vẹn.

### Nếu tôi làm mất điện thoại đã ghép đôi thì phải làm sao?

Mở Custos trên máy tính, vào phần **Cài đặt > Thiết bị đã ghép đôi** và nhấn **Gỡ thiết bị (Unpair)** bên cạnh tên chiếc điện thoại đó. Quyền kết nối từ xa sẽ bị cắt đứt ngay lập tức — xem chi tiết tại [Ghép đôi điện thoại của bạn](#/docs/pair-your-phone).

## Bảng phím tắt hữu ích hằng ngày

| Thao tác nhanh | Phím tắt trên macOS | Phím tắt trên Windows / Linux |
| --- | --- | --- |
| Mở bảng tìm kiếm & gọi lệnh nhanh | \`Cmd + K\` | \`Ctrl + K\` |
| Chuyển sang phòng **Work** | \`Cmd + 1\` | \`Ctrl + 1\` |
| Chuyển sang phòng **Team** | \`Cmd + 2\` | \`Ctrl + 2\` |
| Chuyển sang phòng **Supervision** | \`Cmd + 3\` | \`Ctrl + 3\` |
| Mở nhanh hàng đợi thẻ phê duyệt | \`Cmd + Shift + A\` | \`Ctrl + Shift + A\` |
| Mở / ẩn cửa sổ dòng lệnh tích hợp | \`Cmd + J\` | \`Ctrl + J\` |

> [!TIP]
> Bất cứ khi nào quên vị trí một tính năng hay một tài liệu hướng dẫn, bạn chỉ cần nhấn \`Cmd + K\` (hoặc \`Ctrl + K\`) và gõ vài chữ cái đầu để nhảy tới đúng nơi mình cần trong tích tắc.`,
  },
];
