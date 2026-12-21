import type { TranslationDictionary } from '../types';

export const vi: TranslationDictionary = {
  nav: {
    overview: 'Tổng quan',
    workbenches: 'Workbenches',
    bots: 'Boss & Bots',
    docs: 'Hướng dẫn',
    changelog: 'Nhật ký',
    download: 'Tải về',
    quickSearch: 'Tìm nhanh',
    themeDay: 'Sáng',
    themeStudio: 'Studio',
  },
  hero: {
    greetingPill: 'Lưu trên máy bạn · Ngăn nắp · Êm nhẹ cả ngày',
    title: 'Ngôi nhà ấm áp cho công việc và đội ngũ AI',
    subtitle:
      'Gom 4 Workbench chuyên sâu, đội ngũ Boss & Bots và bảng giám sát quản lý Agent ngay trên máy bạn.',
    ctaPrimary: 'Tải Custos miễn phí',
    ctaSecondary: 'Khám phá Workbenches',
    metaLine:
      'Miễn phí & Mã nguồn mở · macOS · Windows · Linux · iOS & Android · Không cần tài khoản',
    worksWithLabel: 'Dùng ngay với AI bạn sẵn có — không khóa gói thuê bao',
    offlineBadge: 'Ngoại tuyến',
  },
  whyCustos: {
    kicker: 'Vì sao chọn Custos?',
    heading: 'Từ hàng chục tab rời rạc về một nhà tĩnh tại',
    subheading:
      'Giữ trọn ngữ cảnh dự án trên ổ cứng, làm thử trên nhánh nháp và tự nghỉ khi đóng thẻ.',
    beforeTitle: 'Khi dùng nhiều công cụ rời rạc',
    beforePoints: [
      'Trôi mất ngữ cảnh dự án sau vài cuộc trò chuyện ngắn.',
      'Trợ lý sửa đè trực tiếp làm hỏng tệp gốc lúc nào không hay.',
      'Nhiều tiến trình chạy ngầm liên tục gây nóng máy và hao pin.',
    ],
    afterTitle: 'Bên trong ngôi nhà Custos',
    afterPoints: [
      'Dự án, ghi chú và trí nhớ lưu bền vững ngay trên ổ cứng máy bạn.',
      'Mọi thay đổi chạy trên nhánh nháp và luôn xin phép trước bước lớn.',
      'Chỉ bật đúng chủ đề đang mở, đóng thẻ tự nghỉ hoàn toàn ở 0% CPU.',
    ],
    metrics: [
      {
        value: '100%',
        label: 'Lưu trữ cục bộ ngay trên ổ cứng máy bạn',
        accent: 'sky',
      },
      {
        value: '0',
        label: 'Thao tác nhạy cảm tự ý chạy khi chưa duyệt',
        accent: 'amber',
      },
      {
        value: '0% CPU',
        label: 'Tiêu thụ nền khi đóng các thẻ chủ đề',
        accent: 'mint',
      },
    ],
  },
  overviewSections: {
    roomsKicker: '5 không gian & trung tâm vận hành',
    roomsHeading: 'Từ làm việc, điều phối đội ngũ tới giám sát Agent',
    roomsSubheading:
      'Đi qua trọn bộ 5 không gian: Làm việc, Đội ngũ Boss & Bots, Giám sát Agent, Lệnh ⌘K và Trung tâm Kết nối.',
    wbTeaserKicker: '4 Workbench chuyên sâu',
    wbTeaserHeading: 'Sẵn 4 nút chuyển ngay thanh trên — tải 1 chạm mở tức thì',
    wbTeaserSubheading:
      'Copilot mở sẵn mỗi ngày; Coding, Research và Quant tự nhận diện nếu đã có trên máy hoặc tải 1 chạm mở ngay.',
    wbExploreCta: 'Khám phá chi tiết cả 4 Workbenches',
    botsTeaserKicker: 'Boss & Bots · Quản lý Agent · Custos Mobile',
    botsTeaserHeading: 'Điều phối Boss, giám sát toàn bộ Agent và duyệt từ điện thoại',
    botsTeaserSubheading:
      'Giao mục tiêu cho Snowy Owl Boss, phân luồng đúng Bot chuyên môn và quét QR để duyệt việc từ xa.',
    botsExploreCta: 'Gặp gỡ đội ngũ Boss & Bots',
    stepsKicker: 'Bắt đầu trong vài phút',
    stepsHeading: 'Ba bước nhẹ nhàng để dọn vào Custos',
    steps: [
      {
        num: '01',
        title: 'Tải về và mở phòng Copilot',
        desc: 'Cài gọn trong một phút mà không cần đăng ký tài khoản hay cấu hình đám mây.',
      },
      {
        num: '02',
        title: 'Nối mô hình AI bạn tin dùng',
        desc: 'Kết nối khóa Claude, OpenAI, Gemini, Copilot sẵn có hoặc chạy Ollama ngoại tuyến.',
      },
      {
        num: '03',
        title: 'Bật thêm chủ đề và ghép QR',
        desc: 'Mở Coding, Research hoặc Quant khi cần và quét mã QR để duyệt nhanh trên điện thoại.',
      },
    ],
  },
  closing: {
    pill: 'Miễn phí · Lưu tại máy · Minh bạch quyền hạn',
    heading: 'Sẵn sàng dọn gọn góc làm việc cùng Custos?',
    subheading:
      'Tải miễn phí, giữ trọn dữ liệu trên ổ cứng cá nhân và luôn nắm quyền phê duyệt cuối cùng.',
    ctaPrimary: 'Tải Custos miễn phí',
    ctaSecondary: 'Đọc hướng dẫn bắt đầu',
  },
  faq: {
    kicker: 'Hỏi đáp nhanh',
    heading: 'Bốn điều cần biết trước khi bắt đầu',
    items: [
      {
        q: 'Không rành kỹ thuật có dùng Custos dễ không?',
        a: 'Rất dễ. Custos mở sẵn phòng Copilot thân thiện cho ghi chú và thư nháp hằng ngày; các chủ đề chuyên sâu chỉ hiện khi bạn bật.',
      },
      {
        q: 'Mình được tự chọn mô hình AI riêng không?',
        a: 'Có. Bạn kết nối trực tiếp tài khoản Claude, OpenAI, Gemini, GitHub Copilot sẵn có hoặc chạy Ollama 100% ngoại tuyến trên máy.',
      },
      {
        q: 'Bật thêm chủ đề Coding hay Research có nặng máy không?',
        a: 'Không. Ngay khi bạn đóng thẻ chủ đề, toàn bộ tiến trình liên quan tự ngủ đông ở mức 0% CPU để tiết kiệm RAM và pin.',
      },
      {
        q: 'Custos Mobile kết nối với máy tính bằng cách nào?',
        a: 'Bạn chỉ cần mở điện thoại quét mã QR trực tiếp trên màn hình máy tính để theo dõi tiến độ và bấm duyệt một chạm.',
      },
    ],
  },
  docsUi: {
    searchPlaceholder: 'Tìm trong hướng dẫn sản phẩm...',
    onThisPage: 'Trong bài này',
    readMinutesSuffix: 'phút đọc',
    prevLabel: 'Bài trước',
    nextLabel: 'Bài tiếp theo',
    selectGuideLabel: 'Chọn bài hướng dẫn',
  },
  changelogUi: {
    kicker: 'Nhật ký phát hành',
    heading: 'Những bước tiến mới trong ngôi nhà Custos',
    subheading:
      'Theo dõi lịch sử nâng cấp rõ ràng của Workbenches, đội ngũ Boss & Bots, Custos Mobile và hiệu năng.',
    allFilter: 'Tất cả',
    filters: {
      workbenches: 'Workbenches',
      bots: 'Boss & Bots',
      mobile: 'Custos Mobile',
      performance: 'Hiệu năng & Giao diện',
    },
    howToUpdateHint:
      'Đang dùng Custos? Mở Cài đặt > Kiểm tra cập nhật để nâng cấp tại chỗ mà vẫn giữ nguyên mọi dự án.',
  },
  downloadUi: {
    kicker: 'Tải Custos miễn phí',
    heading: 'Đưa Custos về máy tính và điện thoại',
    subheading:
      'Cài đặt gọn trong một phút với Copilot mở sẵn; bật thêm chủ đề chuyên sâu bất cứ khi nào cần.',
    forYourDevice: 'Cho máy bạn',
    trustItems: [
      'Cài đặt gọn dưới 1 phút',
      'Không bắt buộc đăng ký tài khoản',
      'Tắt chủ đề không bao giờ xóa tệp cá nhân',
    ],
    addonsKicker: 'Kho Chủ đề & Tiện ích',
    addonsHeading: 'Bật đúng công cụ bạn dùng, phần còn lại tự nghỉ',
    searchPlaceholder: 'Tìm Coding, PDF, Ollama, Barn Owl...',
    defaultBadge: 'Có sẵn',
    onDemandBadge: 'Tải 1 chạm',
    detailsCta: 'Chi tiết & Cài đặt',
  },
  footer: {
    tagline: 'Ngôi nhà ấm áp, ngăn nắp trên máy cá nhân cho công việc và đội ngũ trợ lý AI.',
    note: 'Ưu tiên sự tĩnh tại, riêng tư tại chỗ và quyền phê duyệt rõ ràng của con người.',
    copyright: 'Custos 2026 · Chăm chút cho góc làm việc bình yên của bạn.',
  },
};
