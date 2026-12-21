import type { ChangelogReleaseEntry } from '../i18n/types';

export const CHANGELOG_RELEASES: ChangelogReleaseEntry[] = [
  {
    version: '0.6.0',
    date: '2026-12',
    accent: 'sky',
    mascot: '/mascots/custos-owl.png',
    tag: {
      vi: 'Giao diện Sáng & Studio · Mobile 2.0',
      en: 'Day & Studio Themes · Mobile 2.0',
      de: 'Day- & Studio-Themes · Mobile 2.0',
      zh: '日间与 Studio 双主题 · Mobile 2.0',
    },
    title: {
      vi: 'Hệ giao diện hài hòa, Mobile 2.0 và 4 ngôn ngữ',
      en: 'Harmonized Day & Studio themes, Mobile 2.0, and four languages',
      de: 'Harmonisiertes Day- & Studio-Design, Mobile 2.0 und vier Sprachen',
      zh: '和谐双主题系统、Mobile 2.0 空间伴侣与四语种体验',
    },
    summary: {
      vi: 'Đồng bộ sắc độ ấm áp giữa giao diện Sáng và Studio, nâng cấp điều khiển từ xa trên Mobile 2.0 cùng chế độ ngủ đông 0% CPU.',
      en: 'Unifies warm Day and crisp Studio palettes, expands remote developer controls in Custos Mobile 2.0, and ships full four-language support.',
      de: 'Vereint warme Day- und präzise Studio-Farbwelten, erweitert Custos Mobile 2.0 um Fernzugriffe und bietet volle Viersprachigkeit.',
      zh: '统一温润日间与深邃 Studio 配色体系，升级 Mobile 2.0 远程操控抽屉，并全面支持中英越德四语种。',
    },
    items: [
      {
        category: 'performance',
        text: {
          vi: 'Hệ giao diện Day và Studio đồng nhất độ tương phản dịu mắt xuyên suốt cả ba phòng làm việc.',
          en: 'Harmonized Day and Studio theme system delivering balanced contrast across every room and topic card.',
          de: 'Abgestimmtes Day- und Studio-Theme-System für ruhigen, augenschonenden Kontrast in allen Arbeitsräumen.',
          zh: '焕新调校的日间与 Studio 双主题系统，在所有房间与卡片间呈现柔和均衡的视觉对比度。',
        },
      },
      {
        category: 'mobile',
        text: {
          vi: 'Custos Mobile 2.0 bổ sung mở Simulator một chạm, duyệt thẻ hàng loạt và ngăn kéo xem Tệp, Git, Terminal từ xa.',
          en: 'Mobile 2.0 Spatial Companion adds 1-click Simulator launch, batch approvals, and a remote File, Git, and Terminal drawer.',
          de: 'Mobile 2.0 Spatial Companion ergänzt 1-Klick-Simulatorstart, Sammelfreigaben sowie Datei-, Git- und Terminal-Ansicht.',
          zh: 'Mobile 2.0 空间伴侣新增一键启动模拟器、卡片批量审批，以及远程文件、Git 与终端检视抽屉。',
        },
      },
      {
        category: 'workbenches',
        text: {
          vi: 'Trải nghiệm sản phẩm và kho hướng dẫn hỗ trợ trọn vẹn 4 ngôn ngữ: Tiếng Việt, Tiếng Anh, Tiếng Đức và Tiếng Trung.',
          en: 'Four-language product website and topic catalog supporting Vietnamese, English, German, and Simplified Chinese.',
          de: 'Viersprachige Produkt-Website und Themenübersicht auf Vietnamesisch, Englisch, Deutsch und Vereinfachtem Chinesisch.',
          zh: '产品官网与工作台目录完整支持越南语、英语、德语和简体中文四种语言无缝切换。',
        },
      },
      {
        category: 'performance',
        text: {
          vi: 'Cơ chế ngủ đông thông minh đưa các Workbench không mở về đúng 0% CPU nền để giữ laptop mát và bền pin.',
          en: 'Zero-idle workbench hibernation suspends closed specialist tabs cleanly to 0% background CPU and memory overhead.',
          de: 'Zero-Idle-Ruhezustand versetzt geschlossene Spezial-Workbenches sofort auf 0% Hintergrund-CPU für längere Akkulaufzeit.',
          zh: '零闲置工作台休眠机制在关闭专业标签后立即降至 0% 后台 CPU 占用，保持机身清凉省电。',
        },
      },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11',
    accent: 'peach',
    mascot: '/mascots/red-panda.webp',
    tag: {
      vi: 'Đội ngũ Boss & Bots · Phòng nhóm',
      en: 'Boss & Bots Team · Group Rooms',
      de: 'Boss & Bots Team · Gruppenräume',
      zh: 'Boss & Bots 团队 · 群组协作间',
    },
    title: {
      vi: 'Phòng Đội ngũ hai tầng, @mention trật tự và nhánh nháp song song',
      en: 'Two-tier Boss & Bots teamwork, bounded @mention rooms, and draft branches',
      de: 'Zweistufiges Boss-&-Bots-Team, begrenzte @mention-Räume und Entwurfszweige',
      zh: '双层 Boss & Bots 团队间、受限 @mention 接力与并行草稿分支',
    },
    summary: {
      vi: 'Ra mắt mô hình 1 Snowy Owl Boss cố định điều phối các Specialist Bot tự tạo theo nhu cầu, giới hạn lượt thảo luận gọn gàng và bảng thành phẩm chung.',
      en: 'Introduces Snowy Owl Boss coordination with specialist Specialist Bots, turn-bounded group threads, and isolated helper branches.',
      de: 'Führt die Koordination durch Schneeeule Boss samt Spezial-Bots, begrenzten Gesprächsrunden und eigenen Entwurfszweigen ein.',
      zh: '推出由雪鸮 Boss 统筹六位专业森林伙伴的双层协作模式，配备轮次受限讨论与共享成果看板。',
    },
    items: [
      {
        category: 'bots',
        text: {
          vi: 'Phòng Đội ngũ hai tầng giúp Snowy Owl Boss tách mục tiêu lớn và phân việc chính xác cho từng Bot theo chủ đề.',
          en: 'Two-tier Boss & Bots Team Room where Snowy Owl Boss breaks down goals and delegates to topic-scoped specialists.',
          de: 'Zweistufiger Teamraum, in dem Schneeeule Boss Ziele aufteilt und gezielt an themengebundene Fach-Bots übergibt.',
          zh: '双层 Boss & Bots 团队房间让雪鸮 Boss 自动拆解复杂目标，精准指派给对应主题的专业助手。',
        },
      },
      {
        category: 'bots',
        text: {
          vi: 'Cơ chế phối hợp @mention giới hạn số lượt phản hồi giúp các Bot chốt việc nhanh mà không nói lặp vòng.',
          en: 'Turn-bounded @mention collaboration lets helpers consult one another concisely with zero runaway conversation loops.',
          de: 'Rundenbegrenzte @mention-Zusammenarbeit ermöglicht präzise Bot-Abstimmungen ganz ohne endlose Gesprächsschleifen.',
          zh: '轮次受限的 @mention 群组机制让多位助手高效接力会商，从根本上杜绝无限循环对话。',
        },
      },
      {
        category: 'workbenches',
        text: {
          vi: 'Bảng thành phẩm chung ghim mọi bản nháp, bảng Diff và ghi chú hoàn thiện ngay đầu phòng để dễ tra cứu.',
          en: 'Shared Deliverable Board pins completed notes, diffs, and reports neatly at the top of every topic room.',
          de: 'Gemeinsames Ergebnis-Board heftet fertige Notizen, Diffs und Berichte übersichtlich oben in jedem Themenraum an.',
          zh: '共享交付成果看板将定稿笔记、代码 Diff 与总结报告统一置顶展示，随时一目了然。',
        },
      },
      {
        category: 'workbenches',
        text: {
          vi: 'Nhánh nháp sao chép nhẹ cho phép nhiều trợ lý làm việc song song mà không chạm vào thư mục chính của bạn.',
          en: 'Isolated copy-on-write draft branches let parallel helpers build simultaneously while keeping your main workspace spotless.',
          de: 'Isolierte Copy-on-Write-Entwurfszweige erlauben paralleles Arbeiten mehrerer Helfer bei unberührtem Hauptordner.',
          zh: '写时复制隔离草稿分支支持多位助手并行尝试改动，同时确保您的主工作目录纤尘不染。',
        },
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-10',
    accent: 'lavender',
    mascot: '/mascots/owl-research.png',
    tag: {
      vi: 'Chủ đề Research & Quant',
      en: 'Research & Quant Workbenches',
      de: 'Research- & Quant-Workbenches',
      zh: 'Research 与 Quant 专业工作台',
    },
    title: {
      vi: 'Kiểm chứng trích dẫn PDF, sổ tay Python tự dọn và rào chắn Quant',
      en: 'Source-pinned citation auditing, scoped Python notebooks, and Quant guardrails',
      de: 'Quellengenaue Zitatprüfung, lokale Python-Notebooks und Quant-Risikoschutz',
      zh: 'PDF 原文引文核验、自动回收算力的 Python 笔记与 Quant 风控护栏',
    },
    summary: {
      vi: 'Mở rộng hai chủ đề chuyên sâu cho nghiên cứu học thuật và phân tích định lượng với chuẩn đối chiếu nguồn và kiểm soát rủi ro chặt chẽ.',
      en: 'Brings verifiable PDF citation tracking and auto-cleaned Python notebooks to Research alongside zero-lookahead Quant backtesting.',
      de: 'Ergänzt nachvollziehbare PDF-Zitate und saubere Python-Notebooks für Research sowie Lookahead-freie Quant-Backtests.',
      zh: '为 Research 带来直达页码的引文核查与自动清理算力的笔记本，并为 Quant 引入零前视偏差回测护栏。',
    },
    items: [
      {
        category: 'workbenches',
        text: {
          vi: 'Research Workbench gắn từng nhận định tóm tắt về đúng trang và đoạn trích gốc trên tệp PDF tại máy.',
          en: 'Research Workbench source-pinned citation auditing links every synthesized claim straight to its exact PDF passage.',
          de: 'Quellengenaue Zitatprüfung in der Research-Workbench verknüpft jede Aussage direkt mit der exakten PDF-Textstelle.',
          zh: 'Research 工作台支持逐句引文溯源审计，将每条综述论断直接锚定至本地 PDF 的精确页码与段落。',
        },
      },
      {
        category: 'performance',
        text: {
          vi: 'Sổ tay Python cô lập theo từng chuyên đề tự động giải phóng bộ nhớ và phiên GPU ngay khi chạy xong.',
          en: 'Scoped Python study notebooks run charts locally and release memory or remote GPU leases automatically afterward.',
          de: 'Abgegrenzte Python-Notebooks berechnen Analysen lokal und geben Speicher sowie GPU-Ressourcen danach automatisch frei.',
          zh: '按课题隔离的 Python 分析笔记可在本地绘制图表，并在执行完毕后自动释放内存与远程 GPU 租约。',
        },
      },
      {
        category: 'workbenches',
        text: {
          vi: 'Quant Workbench mô phỏng dữ liệu lịch sử chuẩn từng mốc thời điểm, ngăn chặn hoàn toàn lỗi nhìn trước tương lai.',
          en: 'Quant Workbench point-in-time backtest engine simulates historical series cleanly with zero look-ahead leakage.',
          de: 'Point-in-Time-Backtest-Engine der Quant-Workbench simuliert historische Zeitreihen garantiert ohne Zukunftslecks.',
          zh: 'Quant 工作台内置严格时点对齐的历史回测引擎，彻底阻断未来数据泄漏带来的失真收益。',
        },
      },
      {
        category: 'bots',
        text: {
          vi: 'Tự động đo xác suất quá khớp (PBO), khóa trần vị thế và yêu cầu duyệt mô phỏng trước mọi bước nâng cấp.',
          en: 'Overfit probability scoring, hard exposure limits, and mandatory human sign-off cards protect every Quant workflow.',
          de: 'Overfitting-Prüfung, feste Positionslimits und verpflichtende Freigabekarten sichern jeden Quant-Ablauf zuverlässig ab.',
          zh: '自动核算过拟合概率（PBO）、锁定硬性仓位红线，并在每次策略晋级前强制要求人工审批签字。',
        },
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-09',
    accent: 'mint',
    mascot: '/mascots/owl-copilot.png',
    tag: {
      vi: '3 Phòng Không gian · Lưu tại máy',
      en: 'Three Spatial Rooms · Local-First',
      de: 'Drei Arbeitsräume · Lokal gespeichert',
      zh: '三间静谧空间 · 纯本地存储',
    },
    title: {
      vi: 'Ba căn phòng tĩnh tại, hộp thư nháp Copilot và lưu trữ 100% trên ổ cứng',
      en: 'Three calm spatial rooms, Copilot Safe Outbox, and 100% local storage',
      de: 'Drei ruhige Arbeitsräume, sicherer Copilot-Postausgang und 100% lokale Speicherung',
      zh: '三间清爽工作空间、Copilot 安全草稿箱与 100% 本地优先存储',
    },
    summary: {
      vi: 'Đặt nền móng cho ngôi nhà Custos với bố cục Làm việc · Đội ngũ · Giám sát, quyền hạn minh bạch và dữ liệu nằm trọn trên máy cá nhân.',
      en: 'Establishes the calm Work, Team, and Supervision room layout alongside safe message drafts and private on-drive storage.',
      de: 'Legt das Fundament mit Arbeits-, Team- und Aufsichtsraum, sicheren Nachrichtenentwürfen und privater lokaler Datenhaltung.',
      zh: '确立“工作 · 团队 · 监督”三间清爽空间布局，奠定安全外发草稿箱与纯本地硬盘存储架构。',
    },
    items: [
      {
        category: 'workbenches',
        text: {
          vi: 'Ba phòng Làm việc, Đội ngũ và Giám sát tách riêng góc viết tập trung khỏi luồng giao việc và hộp chờ duyệt.',
          en: 'Three calm spatial rooms separate distraction-free writing from helper delegation and 1-click supervision sign-off.',
          de: 'Drei klar getrennte Räume für Arbeit, Team und Aufsicht halten konzentriertes Schreiben frei von Chat-Unruhe.',
          zh: '工作、团队与监督三间独立空间将沉浸创作、助手委派与一键审阅清晰分离，界面从此告别拥挤。',
        },
      },
      {
        category: 'workbenches',
        text: {
          vi: 'Hộp chờ duyệt gửi đi (Outbox) của Copilot giữ mọi thư và tin nhắn ở trạng thái xem trước cho đến khi bạn đồng ý gửi.',
          en: 'Copilot Safe Outbox Drafts stage every outgoing reply for calm human inspection before anything leaves your machine.',
          de: 'Sichere Copilot-Postausgangsentwürfe halten jede Nachricht zur ruhigen Prüfung bereit, bevor etwas gesendet wird.',
          zh: 'Copilot 安全发件草稿箱将所有待发回复暂存预览，未经您确认绝不向外发送任何一条消息。',
        },
      },
      {
        category: 'mobile',
        text: {
          vi: 'Quyền hạn định sẵn rõ ràng kết hợp ghép đôi QR đầu tiên giúp bạn kiểm soát thẻ xin phép ngay từ điện thoại.',
          en: 'Transparent standing permissions pair with encrypted QR phone check-ins for effortless remote approval control.',
          de: 'Transparente Dauerberechtigungen und erste verschlüsselte QR-Kopplung ermöglichen entspannte Freigaben per Smartphone.',
          zh: '透明的常设权限规则配合初代加密二维码手机连接，让您离开书桌也能从容掌控每一张审批卡。',
        },
      },
      {
        category: 'performance',
        text: {
          vi: 'Lưu trữ cục bộ 100% bằng Markdown và cơ sở dữ liệu ngay trên ổ cứng máy bạn, không cần đăng ký tài khoản.',
          en: '100% local-first workspace storage keeps Markdown notes and project history on your drive with zero account required.',
          de: '100% lokale Speicherung sichert Markdown-Notizen und Projektverlauf direkt auf Ihrer Festplatte ohne Konto-Zwang.',
          zh: '100% 本地优先存储将 Markdown 笔记与项目历史完整保留在您的个人硬盘上，无需注册云端账号。',
        },
      },
    ],
  },
];
