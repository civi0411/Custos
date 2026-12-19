import type { DeepWorkbenchEntry } from '../i18n/types';

export const WORKBENCHES_DEEP_PART1: [DeepWorkbenchEntry, DeepWorkbenchEntry] = [
  {
    id: 'copilot',
    mascot: '/mascots/owl-copilot.png',
    accent: 'sky',
    isDefault: true,
    docSlug: 'copilot-guide',
    name: {
      vi: 'Copilot',
      en: 'Copilot',
      de: 'Copilot',
      zh: 'Copilot',
    },
    tagline: {
      vi: 'Trợ lý ghi chú, thư nháp và lịch việc êm nhẹ mỗi ngày',
      en: 'Calm daily notes, safe message drafts, and personal routines',
      de: 'Ruhige Alltagsnotizen, sichere Entwürfe und persönliche Routinen',
      zh: '温润顺手的日常笔记、安全信件草稿与每日例程空间',
    },
    statusBadge: {
      vi: 'Mở sẵn mặc định · Lưu 100% trên máy',
      en: 'Ready by default · 100% local notes',
      de: 'Standardmäßig bereit · 100% lokale Notizen',
      zh: '默认开箱即用 · 100% 本地笔记存储',
    },
    bestFor: {
      vi: 'Quản lý ghi chú cá nhân, soạn phản hồi lịch sự và sắp xếp ưu tiên hằng ngày.',
      en: 'Personal notes, polished email or message drafts, and calm daily planning.',
      de: 'Persönliche Notizen, höfliche Nachrichtenentwürfe und entspannte Tagesplanung.',
      zh: '个人知识记录、得体邮件与消息起草，以及从容有序的每日优先事项规划。',
    },
    slides: [
      {
        slotId: 'copilot-outbox',
        iconKey: 'inbox',
        title: {
          vi: 'Hộp thư nháp chờ bạn duyệt',
          en: 'Safe Outbox Drafts',
          de: 'Sichere Postausgangs-Entwürfe',
          zh: '安全待审发件草稿箱',
        },
        summary: {
          vi: 'Soạn sẵn phản hồi rõ ràng trong hộp nháp, không bao giờ tự gửi khi chưa duyệt.',
          en: 'Stages polished message replies inside your outbox and never sends without your nod.',
          de: 'Bereitet höfliche Antworten im Entwurfsfach vor und sendet niemals ohne Ihre Freigabe.',
          zh: '在草稿箱中预先拟好得体回复，未经您亲自点头确认绝不自动发送。',
        },
      },
      {
        slotId: 'copilot-memory',
        iconKey: 'brain',
        title: {
          vi: 'Ghi chú & Trí nhớ trên ổ cứng',
          en: 'Local Notes & Memory',
          de: 'Lokale Notizen & Gedächtnis',
          zh: '本地笔记与持久记忆',
        },
        summary: {
          vi: 'Ghi nhớ thói quen và tài liệu Markdown ngay trên máy tính mà không đồng bộ đám mây lạ.',
          en: 'Remembers preferences and Markdown notes directly on your drive without external cloud sync.',
          de: 'Merkt sich Kontext und Markdown-Notizen direkt auf Ihrer Festplatte ohne fremde Cloud.',
          zh: '直接在个人硬盘上记住偏好与 Markdown 笔记，无需同步至第三方云端。',
        },
      },
      {
        slotId: 'copilot-routines',
        iconKey: 'calendar',
        title: {
          vi: 'Lịch việc tự động sáng chiều',
          en: 'Calm Daily Routines',
          de: 'Ruhige Tagesroutinen',
          zh: '晨晚静谧自动例程',
        },
        summary: {
          vi: 'Điểm nhanh việc quan trọng đầu ngày và gom tóm tắt tiến độ gọn gàng mỗi chiều.',
          en: 'Prepares gentle morning priority briefings and tidy afternoon wrap-ups automatically on schedule.',
          de: 'Erstellt morgens klare Prioritätenübersichten und fasst nachmittags erledigte Schritte ordentlich zusammen.',
          zh: '清晨自动梳理当日重点事项，傍晚将完成的进展汇总为清爽简报。',
        },
      },
    ],
    capabilities: [
      {
        iconKey: 'inbox',
        title: {
          vi: 'Hộp chờ duyệt gửi đi (Outbox)',
          en: 'Safe Outbox Drafts',
          de: 'Sichere Postausgangs-Entwürfe',
          zh: '安全发件草稿箱',
        },
        desc: {
          vi: 'Mọi thư và tin nhắn đều nằm ở ngăn nháp chờ bạn xem lại rồi mới gửi.',
          en: 'Every outgoing email or message waits cleanly as a draft until you approve sending.',
          de: 'Jede ausgehende Nachricht wartet als sauberer Entwurf, bis Sie das Senden bestätigen.',
          zh: '所有外发邮件与消息均先存入草稿格，待您审阅确认后才会真正发出。',
        },
      },
      {
        iconKey: 'notebook',
        title: {
          vi: 'Ghi chú & Trí nhớ máy',
          en: 'Local Notes & Memory',
          de: 'Lokale Notizen & Gedächtnis',
          zh: '本地笔记与记忆库',
        },
        desc: {
          vi: 'Lưu sổ tay dưới dạng tệp Markdown thuần túy trên máy để mở xem bất cứ lúc nào.',
          en: 'Stores notes as plain local Markdown files so you never repeat project background twice.',
          de: 'Speichert Notizen als offene Markdown-Dateien lokal, damit Kontext dauerhaft erhalten bleibt.',
          zh: '以纯文本 Markdown 文件保存在本地硬盘，随时可查且无需重复交代背景。',
        },
      },
      {
        iconKey: 'calendar',
        title: {
          vi: 'Lịch việc hằng ngày',
          en: 'Daily Routines',
          de: 'Tägliche Routinen',
          zh: '每日定时例程',
        },
        desc: {
          vi: 'Hẹn giờ tổng hợp ghi chú và nhắc việc định kỳ êm nhẹ, không thông báo dồn dập.',
          en: 'Schedules quiet recurring check-ins and note cleanups without noisy pop-up interruptions.',
          de: 'Plant wiederkehrende Zusammenfassungen und Aufräumschritte ganz ohne störende Pop-up-Hektik.',
          zh: '按日程安静执行定期整理与温和提醒，绝不弹出嘈杂打扰的通知窗口。',
        },
      },
      {
        iconKey: 'sparkles',
        title: {
          vi: 'Điểm việc ưu tiên buổi sáng',
          en: 'Morning Triage Summary',
          de: 'Morgendliche Prioritäten-Übersicht',
          zh: '晨间重点事项梳理',
        },
        desc: {
          vi: 'Gom các việc dang dở thành danh sách 3–5 bước rõ ràng để bắt đầu ngày mới.',
          en: 'Distills open threads and deadlines into three to five calm priorities each morning.',
          de: 'Verdichtet offene Aufgaben jeden Morgen zu drei bis fünf klaren, machbaren Schwerpunkten.',
          zh: '每天清晨将未尽事项与截止节点提炼为三到五项清晰从容的优先步骤。',
        },
      },
      {
        iconKey: 'shield',
        title: {
          vi: 'Quyền hạn định sẵn minh bạch',
          en: 'Standing Permissions',
          de: 'Klare Dauerberechtigungen',
          zh: '透明常设权限规则',
        },
        desc: {
          vi: 'Cho phép sẵn các thao tác đọc quen thuộc và giữ cổng hỏi ý kiến ở bước nhạy cảm.',
          en: 'Pre-approves routine folder reads while keeping strict confirmation gates on sensitive actions.',
          de: 'Erlaubt vertraute Lesezugriffe dauerhaft und schützt sensible Aktionen durch klare Rückfragen.',
          zh: '对常规文件夹读取授予常设许可，同时在敏感写入与外发环节保留严格审批。',
        },
      },
      {
        iconKey: 'search',
        title: {
          vi: 'Tìm nhanh xuyên dự án',
          en: 'Cross-Project Search',
          de: 'Projektübergreifende Suche',
          zh: '跨项目极速检索',
        },
        desc: {
          vi: 'Tra cứu tức thì ghi chú, bản nháp và quyết định cũ trên toàn bộ kho lưu trữ máy.',
          en: 'Finds notes, past decisions, and draft snippets across all local workspaces in milliseconds.',
          de: 'Findet Notizen, frühere Entscheidungen und Entwürfe über alle lokalen Projekte hinweg sofort.',
          zh: '毫秒级检索本地所有工作区中的历史笔记、关键决策与草稿片段。',
        },
      },
    ],
  },
  {
    id: 'coding',
    mascot: '/mascots/owl-coding.png',
    accent: 'mint',
    isDefault: false,
    docSlug: 'coding-guide',
    name: {
      vi: 'Coding',
      en: 'Coding',
      de: 'Coding',
      zh: 'Coding',
    },
    tagline: {
      vi: 'Nhánh nháp tách biệt, đua phương án và kiểm thử xanh trước khi gộp',
      en: 'Isolated draft branches, parallel solution races, and verified diffs',
      de: 'Isolierte Entwurfszweige, parallele Lösungsrennen und geprüfte Diffs',
      zh: '隔离草稿分支、多方案并行竞速与通过测试门禁的可视化合并',
    },
    statusBadge: {
      vi: 'Tự nhận diện / Tải 1 chạm · 0% CPU khi đóng',
      en: 'Auto-detected / 1-click download · 0% CPU when closed',
      de: 'Auto-Erkennung / 1-Klick-Download · 0% CPU wenn geschlossen',
      zh: '自动识别 / 一键下载 · 关闭即 0% CPU 休眠',
    },
    bestFor: {
      vi: 'Xây dựng phần mềm, tái cấu trúc nhiều tệp an toàn và kiểm thử giao diện di động.',
      en: 'Software engineering, safe multi-file refactors, and side-by-side patch verification.',
      de: 'Softwareentwicklung, sichere Mehrdatei-Refactorings und saubere Patch-Prüfung.',
      zh: '软件研发、安全的多文件重构，以及合并前的自动化测试与移动端界面预览。',
    },
    slides: [
      {
        slotId: 'coding-worktree',
        iconKey: 'git-branch',
        title: {
          vi: 'Nhánh nháp Worktree tách biệt',
          en: 'Isolated Draft Branches',
          de: 'Isolierte Worktree-Entwürfe',
          zh: '独立 Worktree 草稿分支',
        },
        summary: {
          vi: 'Mỗi trợ lý sửa mã trên nhánh bản sao riêng để nhánh chính của bạn luôn sạch sẽ.',
          en: 'Helpers build inside lightweight copy-on-write worktrees so your main branch stays untouched.',
          de: 'Helfer arbeiten in isolierten Worktrees, damit Ihr Hauptzweig jederzeit sauber bleibt.',
          zh: '每位助手在独立的轻量工作树中编写代码，确保您的主分支始终干净无损。',
        },
      },
      {
        slotId: 'coding-race',
        iconKey: 'trophy',
        title: {
          vi: 'Đua phương án song song',
          en: 'Parallel Solution Race',
          de: 'Paralleler Lösungsvergleich',
          zh: '多方案并行寻优竞速',
        },
        summary: {
          vi: 'Thử nghiệm đồng thời hai đến ba hướng giải trên các nhánh riêng để chọn bản gọn nhất.',
          en: 'Runs candidate approaches side by side in separate sandboxes and highlights the cleanest patch.',
          de: 'Erprobt mehrere Lösungswege parallel in getrennten Zweigen und zeigt den saubersten Patch.',
          zh: '在独立沙箱中并行尝试多种实现路径，对比测试结果后挑选最简洁的补丁。',
        },
      },
      {
        slotId: 'coding-diff-test',
        iconKey: 'file-diff',
        title: {
          vi: 'So sánh Diff & Cổng kiểm thử',
          en: 'Visual Diff & Test Gate',
          de: 'Visueller Diff & Test-Schranke',
          zh: '可视化 Diff 与测试门禁',
        },
        summary: {
          vi: 'Tự động chạy bộ kiểm thử xanh trước khi trình bản so sánh dòng sửa để bạn gộp.',
          en: 'Verifies local builds and unit tests automatically before presenting crisp diffs for merge.',
          de: 'Prüft Builds und Tests lokal vorab und präsentiert erst danach übersichtliche Diffs.',
          zh: '提交审阅前自动跑通本地构建与单元测试，再呈现清晰的逐行对比供您合并。',
        },
      },
    ],
    capabilities: [
      {
        iconKey: 'git-branch',
        title: {
          vi: 'Nhánh nháp tách biệt',
          en: 'Isolated Draft Branches',
          de: 'Isolierte Entwurfszweige',
          zh: '隔离草稿分支',
        },
        desc: {
          vi: 'Tạo worktree riêng cho từng tác vụ giúp thử nghiệm tự do và hoàn tác tức thì.',
          en: 'Spins up dedicated Git worktrees per task for fearless edits and instant one-click rollback.',
          de: 'Erstellt eigene Git-Worktrees pro Aufgabe für risikofreie Änderungen und sofortiges Zurücksetzen.',
          zh: '为每项任务创建专属 Git 工作树，支持大胆重构与一键无痕回滚。',
        },
      },
      {
        iconKey: 'trophy',
        title: {
          vi: 'Đua phương án tối ưu',
          en: 'Parallel Solution Race',
          de: 'Paralleles Lösungsrennen',
          zh: '并行方案竞速',
        },
        desc: {
          vi: 'So sánh trực tiếp độ gọn và tốc độ của nhiều hướng giải trước khi chốt.',
          en: 'Compares multiple implementation strategies in parallel so you pick the simplest passing diff.',
          de: 'Vergleicht mehrere Implementierungen parallel, damit Sie die schlankste getestete Lösung wählen.',
          zh: '横向对比多种编码方案的改动规模与测试表现，轻松选出最精炼的实现。',
        },
      },
      {
        iconKey: 'file-diff',
        title: {
          vi: 'Đối chiếu Diff trực quan',
          en: 'Visual Diff Review',
          de: 'Visuelle Diff-Prüfung',
          zh: '直观 Diff 审阅',
        },
        desc: {
          vi: 'Xem rõ từng dòng thêm bớt song song và nhận xét trực tiếp ngay trên khung duyệt.',
          en: 'Inspects clean side-by-side file changes with inline explanations before touching main code.',
          de: 'Zeigt alle Dateiänderungen übersichtlich nebeneinander, bevor Code in den Hauptzweig fließt.',
          zh: '并排高亮展示每一处增删改动与说明，确认无误后再合入主干代码。',
        },
      },
      {
        iconKey: 'terminal',
        title: {
          vi: 'Terminal tích hợp tại chỗ',
          en: 'Built-in Terminal',
          de: 'Integriertes Terminal',
          zh: '内置本地终端',
        },
        desc: {
          vi: 'Theo dõi nhật ký lệnh trực tiếp trong phòng và đồng bộ tức thì sang Custos Mobile.',
          en: 'Streams build logs and shell commands live inside the room and mirrors cleanly to Mobile.',
          de: 'Zeigt Build-Logs und Befehle live im Arbeitsraum und spiegelt sie auf Wunsch mobil.',
          zh: '在工作间内实时查看构建日志与命令行输出，并可同步至手机端远程检视。',
        },
      },
      {
        iconKey: 'check-shield',
        title: {
          vi: 'Cổng kiểm thử tự động',
          en: 'Test Gate Verification',
          de: 'Automatische Test-Prüfung',
          zh: '自动化测试门禁',
        },
        desc: {
          vi: 'Chặn các bản vá lỗi biên dịch hoặc rớt kiểm thử để bạn chỉ duyệt kết quả sạch.',
          en: 'Catches compile errors and failing test suites early so only verified patches request review.',
          de: 'Fängt Kompilier- und Testfehler vorab ab, sodass nur geprüfte Patches zur Freigabe landen.',
          zh: '提前拦截编译报错与失败用例，确保只有通过验证的干净补丁进入人工审阅。',
        },
      },
      {
        iconKey: 'smartphone',
        title: {
          vi: 'Trình mô phỏng Mobile sẵn có',
          en: 'Built-in Mobile Simulator',
          de: 'Integrierter Mobil-Simulator',
          zh: '内置移动端模拟器',
        },
        desc: {
          vi: 'Khởi chạy và kiểm tra giao diện ứng dụng di động một chạm ngay bên cạnh khung mã.',
          en: 'Launches live mobile app previews in one click right alongside your active draft branch.',
          de: 'Startet mobile App-Vorschauen mit einem Klick direkt neben Ihrem aktiven Entwurfszweig.',
          zh: '在当前草稿分支旁一键启动移动应用实时预览，边改代码边验交互。',
        },
      },
    ],
  },
];
