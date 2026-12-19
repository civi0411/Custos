import type { DeepBotPersona, DeepTeamPillar, LocalizedText } from '../i18n/types';
import type { ShowcaseSlotId } from './showcaseClips';
import type { MascotAccent } from './productDocsTypes';

export interface DeepTeamSlide {
  slotId: ShowcaseSlotId;
  accent: MascotAccent;
  iconKey: string;
  title: LocalizedText;
  summary: LocalizedText;
}

export const DEEP_BOT_PERSONAS: DeepBotPersona[] = [
  {
    id: 'red-panda',
    mascot: '/mascots/red-panda.webp',
    accent: 'peach',
    workbench: 'Copilot',
    name: {
      vi: 'Red Panda · Lập kế hoạch',
      en: 'Red Panda Planner',
      de: 'Roter Panda Planer',
      zh: '小熊猫日程官',
    },
    role: {
      vi: 'Chia nhỏ mục tiêu hằng ngày',
      en: 'Daily step-by-step planner',
      de: 'Täglicher Schritt-für-Schritt-Planer',
      zh: '每日目标拆解与排程',
    },
    specialty: {
      vi: 'Tách mục tiêu lớn thành 3–5 bước nhỏ rõ thứ tự ưu tiên cùng Snowy Owl Boss.',
      en: 'Breaks broad goals into three to five calm daily checklists alongside Snowy Owl Boss.',
      de: 'Zerlegt große Ziele gemeinsam mit Schneeeule Boss in drei bis fünf ruhige Tagesschritte.',
      zh: '配合雪鸮 Boss 将宏大目标拆解为三到五项清晰从容的每日清单步骤。',
    },
    safetyBoundary: {
      vi: 'Chỉ lập kế hoạch nháp, không bao giờ tự sửa lịch hẹn hay tệp gốc của bạn.',
      en: 'Drafts checklists only and never alters calendars or project files without permission.',
      de: 'Erstellt ausschließlich Planungsentwürfe und ändert niemals Kalender oder Dateien ungefragt.',
      zh: '仅生成待确认的计划草稿，绝不擅自改动您的日历日程或项目源文件。',
    },
  },
  {
    id: 'barn-owl',
    mascot: '/mascots/barn-owl.webp',
    accent: 'amber',
    workbench: 'Coding',
    name: {
      vi: 'Barn Owl · Rà mã',
      en: 'Barn Owl Reviewer',
      de: 'Schleiereule Prüfer',
      zh: '仓鸮审阅官',
    },
    role: {
      vi: 'Đọc soát mã & bản nháp',
      en: 'Read-only code & draft reviewer',
      de: 'Sorgfältiger Code- & Entwurfsprüfer',
      zh: '只读代码与文稿审校',
    },
    specialty: {
      vi: 'Soi kỹ từng bản Diff và tài liệu để bắt lỗi tiềm ẩn trước khi bạn gộp nhánh.',
      en: 'Inspects pull diffs and technical drafts carefully to catch subtle edge cases early.',
      de: 'Prüft Code-Diffs und Entwürfe gründlich, um subtile Fehler vor dem Zusammenführen aufzuspüren.',
      zh: '在合并前细致审阅代码 Diff 与技术草稿，提前揪出隐蔽的边界问题。',
    },
    safetyBoundary: {
      vi: 'Hoạt động hoàn toàn ở chế độ chỉ đọc, không ghi đè bất kỳ tệp nào trong kho.',
      en: 'Operates strictly in read-only review mode and never overwrites repository files.',
      de: 'Arbeitet strikt im schreibgeschützten Prüfmodus und überschreibt niemals Projektdateien.',
      zh: '全程严格运行于只读审阅模式，绝不直接写入或覆盖仓库中的任何文件。',
    },
  },
  {
    id: 'cloud-bunny',
    mascot: '/mascots/cloud-bunny.webp',
    accent: 'sky',
    workbench: 'Copilot',
    name: {
      vi: 'Cloud Bunny · Ghi chú',
      en: 'Cloud Bunny Scribe',
      de: 'Wolkenhäschen Schreiber',
      zh: '云朵兔书记官',
    },
    role: {
      vi: 'Biên tập sổ tay Markdown',
      en: 'Meeting & Markdown scribe',
      de: 'Protokoll- & Markdown-Schreiber',
      zh: '纪要提炼与 Markdown 整理',
    },
    specialty: {
      vi: 'Gom chuỗi thảo luận dài thành trang Markdown sáng sủa, tách rõ quyết định và việc cần làm.',
      en: 'Distills long room threads into tidy Markdown pages with clear decisions and next steps.',
      de: 'Verdichtet lange Diskussionen zu klaren Markdown-Seiten mit Entscheidungen und nächsten Schritten.',
      zh: '将冗长讨论提炼为排版清爽的 Markdown 笔记，清晰列出结论与待办事项。',
    },
    safetyBoundary: {
      vi: 'Luôn hiển thị bản xem trước để bạn gật đầu trước khi lưu vào thư mục ghi chú.',
      en: 'Shows a clean note preview first and waits for confirmation before saving to disk.',
      de: 'Zeigt jede Notiz vorab als Vorschau und speichert erst nach Ihrer Bestätigung im Ordner.',
      zh: '保存前始终先展示完整笔记预览，经您确认后才写入指定的本地文件夹。',
    },
  },
  {
    id: 'star-shiba',
    mascot: '/mascots/star-shiba.webp',
    accent: 'lavender',
    workbench: 'Research',
    name: {
      vi: 'Star Shiba · Tìm nguồn',
      en: 'Star Shiba Scout',
      de: 'Stern-Shiba Späher',
      zh: '星辰柴犬寻源官',
    },
    role: {
      vi: 'Tra cứu & ghim trang nguồn',
      en: 'Reference & citation scout',
      de: 'Quellen- & Zitat-Späher',
      zh: '文献检索与页码溯源',
    },
    specialty: {
      vi: 'Tập hợp tài liệu liên quan và đính kèm dấu trang PDF chính xác cho từng nhận định.',
      en: 'Collects relevant papers and pins exact PDF page bookmarks onto every cited finding.',
      de: 'Sammelt passende Fachliteratur und heftet exakte PDF-Seitennachweise an jeden Befund.',
      zh: '搜集课题相关文献，并为每一条摘录结论钉上精确到页的 PDF 书签出处。',
    },
    safetyBoundary: {
      vi: 'Chỉ ghi vào kệ tham khảo riêng của phiên học, giữ nguyên mọi thư mục cá nhân khác.',
      en: 'Writes solely inside your dedicated reference shelf while leaving personal folders untouched.',
      de: 'Schreibt ausschließlich in Ihr Literaturfach und lässt alle anderen Ordner unberührt.',
      zh: '仅在当前课题的专属参考书架内写入资料，绝不触碰其他个人目录。',
    },
  },
  {
    id: 'pine-bear',
    mascot: '/mascots/pine-bear.webp',
    accent: 'mint',
    workbench: 'Quant',
    name: {
      vi: 'Pine Bear · Kiểm soát rủi ro',
      en: 'Pine Bear Guardian',
      de: 'Kiefern-Bär Wächter',
      zh: '松林熊守门官',
    },
    role: {
      vi: 'Canh giữ hạn mức & xin phép',
      en: 'Safety & permission keeper',
      de: 'Sicherheits- & Freigabewächter',
      zh: '权限边界与风控守卫',
    },
    specialty: {
      vi: 'Kiểm soát hạn mức rủi ro và trình thẻ xin phép bằng lời dễ hiểu trước thao tác nhạy cảm.',
      en: 'Enforces hard risk caps and presents plain-language approval cards before sensitive actions.',
      de: 'Überwacht harte Risikolimits und legt verständliche Freigabekarten vor sensiblen Aktionen vor.',
      zh: '严格执行硬性风险上限，并在任何敏感操作执行前递上通俗易懂的审批卡片。',
    },
    safetyBoundary: {
      vi: 'Luôn bật mặc định để tạm dừng mọi bước vượt quyền cho tới khi chính bạn phê duyệt.',
      en: 'Active by default to pause out-of-scope steps immediately until you explicitly approve.',
      de: 'Standardmäßig aktiv, um jede Grenzüberschreitung sofort bis zu Ihrer Freigabe anzuhalten.',
      zh: '默认常驻守护，一旦发现越界请求立即暂停流程，直至您本人明确放行。',
    },
  },
  {
    id: 'amethyst-owl',
    mascot: '/mascots/amethyst-owl.webp',
    accent: 'lavender',
    workbench: 'Research',
    name: {
      vi: 'Amethyst Owl · Tổng hợp',
      en: 'Amethyst Owl Synthesizer',
      de: 'Amethyst-Eule Synthese',
      zh: '紫晶鸮综研官',
    },
    role: {
      vi: 'Kết nối mạch ý nhiều tài liệu',
      en: 'Cross-document pattern synthesizer',
      de: 'Dokumentübergreifender Synthese-Helfer',
      zh: '跨文献脉络洞察与综述',
    },
    specialty: {
      vi: 'Đối chiếu hàng chục bản ghi chú để nối điểm chung và chỉ ra khoảng trống còn thiếu.',
      en: 'Connects recurring themes and highlights contradictions across weeks of study documents.',
      de: 'Verbindet wiederkehrende Muster und deckt Widersprüche über dutzende Studiennotizen hinweg auf.',
      zh: '贯通数周积累的数十份研究文档，提炼共性脉络并标出相互矛盾或空白之处。',
    },
    safetyBoundary: {
      vi: 'Chỉ đọc đúng các tệp được mở cho phiên hiện tại và tự nghỉ ngay khi tổng hợp xong.',
      en: 'Reads only folders opened for the active study session and hibernates right after finishing.',
      de: 'Liest nur für die Sitzung freigegebene Ordner und ruht sofort nach Abschluss der Synthese.',
      zh: '仅读取当前研究会话显式授权的目录，完成综述报告后立即进入零占用休眠。',
    },
  },
];

export const DEEP_TEAM_SLIDES: DeepTeamSlide[] = [
  {
    slotId: 'team-boss-plan',
    iconKey: 'network',
    accent: 'amber',
    title: {
      vi: 'Snowy Owl Boss cố định điều phối chung',
      en: 'Fixed Snowy Owl Boss Coordinator',
      de: 'Fester Koordinator Schneeeule Boss',
      zh: '固定统筹官雪鸮 Boss 拆解目标',
    },
    summary: {
      vi: 'Một Boss duy nhất luôn trực sẵn: nhận mục tiêu một lần, tách việc và điều phối mọi Bot bạn tạo.',
      en: 'One permanent Chief of Staff receives your goal once, plans steps, and delegates across your Bots.',
      de: 'Ein fester Koordinator nimmt Ihr Ziel entgegen, plant Schritte und verteilt sie an Ihre Bots.',
      zh: '唯一常驻总协调官接收目标、拆解步骤，并调度您创建的各位专业 Bot。',
    },
  },
  {
    slotId: 'team-custom-bot',
    iconKey: 'sparkles',
    accent: 'peach',
    title: {
      vi: 'Tự do tạo Specialist Bot theo nhu cầu',
      en: 'Create Unlimited Custom Specialist Bots',
      de: 'Beliebig viele eigene Spezial-Bots anlegen',
      zh: '按需自由创建无限专属专业 Bot',
    },
    summary: {
      vi: 'Không bị bó trong danh sách cố định: tạo mới bao nhiêu Bot tùy ý với 16 mascot, Workbench, model AI và quyền hạn riêng.',
      en: 'Never limited to presets — create as many custom Bots as you need with 16 mascots, workbenches, models, and permissions.',
      de: 'Nicht auf Vorlagen begrenzt: Erstellen Sie beliebig viele Bots mit 16 Maskottchen, Workbenches und eigenen Rechten.',
      zh: '不受固定预设限制——可按需无限创建专业 Bot，自由搭配 16 款吉祥物、工作台、模型与细粒度权限。',
    },
  },
  {
    slotId: 'team-group-room',
    iconKey: 'at-sign',
    accent: 'peach',
    title: {
      vi: 'Phòng nhóm @mention giới hạn 3 lượt',
      en: 'Bounded @mention Group Room',
      de: 'Geordneter @mention-Gruppenraum',
      zh: '有序受限的 @mention 协作间',
    },
    summary: {
      vi: 'Các Bot trao đổi tối đa 3 lượt @mention gọn gàng để chốt kết quả, tuyệt đối không lặp vô tận.',
      en: 'Bots collaborate in at most three focused @mention turns so threads never spiral into runaway chatter.',
      de: 'Bots stimmen sich in maximal drei gezielten @mention-Runden ab — ganz ohne Endlos-Schleifen.',
      zh: 'Bot 之间最多进行三轮聚焦的 @mention 接力协作，彻底杜绝无休止的循环空谈。',
    },
  },
  {
    slotId: 'team-approval-gate',
    iconKey: 'shield',
    accent: 'mint',
    title: {
      vi: 'Thẻ xin phép lịch sự trước bước lớn',
      en: 'Polite Human Approval Cards',
      de: 'Höfliche Freigabekarten vor großen Schritten',
      zh: '关键操作前的礼貌审批卡',
    },
    summary: {
      vi: 'Mọi thao tác gửi thư, gộp mã hay chạy lệnh nhạy cảm đều dừng lại chờ bạn bấm duyệt.',
      en: 'Sending messages, merging branches, or running sensitive actions pauses cleanly for your 1-click nod.',
      de: 'Vor dem Senden, Zusammenführen oder sensiblen Befehlen wartet eine klare Karte auf Ihren Klick.',
      zh: '无论是外发信件、合并分支还是执行敏感命令，都会先礼貌暂停并等待您一键放行。',
    },
  },
  {
    slotId: 'room-supervision',
    iconKey: 'inbox',
    accent: 'mint',
    title: {
      vi: 'Bảng giám sát tiến độ & quản lý Agent',
      en: 'Agent Supervision & Live Run Console',
      de: 'Agenten-Aufsicht & Live-Laufkonsole',
      zh: '智能体运行督导与全局管控台',
    },
    summary: {
      vi: 'Theo dõi mọi agent đang chạy, nhật ký bước thực thi, chi phí và duyệt hàng loạt ngay tại một màn hình.',
      en: 'Monitor every running agent, inspect step logs and touched files, and batch-approve pending actions in one view.',
      de: 'Alle laufenden Agenten, Schritt-Logs, betroffene Dateien und Sammel-Freigaben zentral im Blick.',
      zh: '集中监控每个正在运行的智能体、执行日志、涉及文件与批量审批队列。',
    },
  },
  {
    slotId: 'mobile-qr-remote',
    iconKey: 'qr',
    accent: 'sky',
    title: {
      vi: 'Quét QR 5 giây duyệt nhanh từ xa',
      en: '5-Second Encrypted Mobile QR Link',
      de: 'Verschlüsselte Mobile-QR-Kopplung in 5 Sekunden',
      zh: '5 秒扫码加密配对手机端',
    },
    summary: {
      vi: 'Đưa điện thoại quét mã QR trên màn hình máy tính để theo dõi tiến độ và duyệt hàng loạt mọi nơi.',
      en: 'Scan your desktop QR code once to inspect live diffs, batch-approve cards, or pause runs anywhere.',
      de: 'Scannen Sie den Desktop-QR-Code, um unterwegs Diffs zu prüfen und Freigaben mit einem Tipp zu erteilen.',
      zh: '用手机扫描桌面二维码即可建立端到端加密直连，随时随地审阅 Diff 与批量批准卡片。',
    },
  },
];

export const DEEP_TEAM_PILLARS: DeepTeamPillar[] = [
  {
    iconKey: 'network',
    accent: 'amber',
    title: {
      vi: 'Snowy Owl Boss điều phối trung tâm',
      en: 'Snowy Owl Boss Coordinator',
      de: 'Koordinator Schneeeule Boss',
      zh: '雪鸮 Boss 核心统筹官',
    },
    desc: {
      vi: 'Một đầu mối duy nhất nhận yêu cầu, lập kế hoạch mạch lạc và gom kết quả gọn về cho bạn.',
      en: 'One calm point of contact breaks down multi-step goals, routes tasks, and summarizes outcomes.',
      de: 'Ein zentraler Ansprechpartner strukturiert mehrstufige Ziele, koordiniert Helfer und bündelt Ergebnisse.',
      zh: '统一的沟通入口负责拆解多步骤目标、调度专业助手并为您汇总最终成果。',
    },
  },
  {
    iconKey: 'sparkles',
    accent: 'lavender',
    title: {
      vi: 'Tạo Bot không giới hạn theo nhu cầu',
      en: 'Create Unlimited Custom Bots',
      de: 'Unbegrenzt eigene Bots erstellen',
      zh: '按需无限创建定制 Bot',
    },
    desc: {
      vi: 'Boss là cố định, còn Bots bạn tự tạo bao nhiêu cũng được: chọn 1 trong 16 mascot, Workbench, model AI và quyền chỉ đọc/ghi riêng.',
      en: 'Boss is your fixed coordinator, while Specialist Bots are freely created on demand with 16 mascots, models, and strict tool scopes.',
      de: 'Boss bleibt fest, während Sie Spezial-Bots frei nach Bedarf erstellen — mit 16 Maskottchen, Wunsch-Modell und festen Grenzen.',
      zh: '雪鸮 Boss 固定常驻，专业 Bot 则可随时按需新建：16 款吉祥物、指定工作台、偏好模型与权限边界全部自定义。',
    },
  },
  {
    iconKey: 'at-sign',
    accent: 'peach',
    title: {
      vi: 'Phòng @mention tối đa 3 lượt',
      en: 'Bounded @mention Rooms (max 3 turns)',
      de: 'Begrenzte @mention-Räume (max. 3 Runden)',
      zh: '上限 3 轮的 @mention 协作间',
    },
    desc: {
      vi: 'Giới hạn cứng tối đa 3 lượt chuyển tiếp giúp cuộc trao đổi luôn ngắn gọn và tiết kiệm token.',
      en: 'Hard three-turn handoff caps keep multi-bot discussions crisp, predictable, and free of token waste.',
      de: 'Ein festes Limit von drei Übergaberunden hält Gruppenarbeit präzise, planbar und ressourcenschonend.',
      zh: '硬性限制最多三轮助手接力对话，让多智能体协作简洁高效、绝不空耗算力与额度。',
    },
  },
  {
    iconKey: 'notebook',
    accent: 'sky',
    title: {
      vi: 'Bảng thành phẩm chung trong phòng',
      en: 'Shared Room Deliverable Board',
      de: 'Gemeinsames Ergebnis-Board im Raum',
      zh: '房间共享交付成果看板',
    },
    desc: {
      vi: 'Ghim toàn bộ bản nháp, bảng Diff và báo cáo hoàn chỉnh lên một bảng chung không trôi theo chat.',
      en: 'Pins finished drafts, code diffs, and verified study briefs onto one clean board above the chat stream.',
      de: 'Heftet fertige Entwürfe, Diffs und Berichte übersichtlich an ein Board statt sie im Chat zu begraben.',
      zh: '将完成的文稿、代码 Diff 与研究简报固定在置顶看板上，重要产出永不被聊天刷屏淹没。',
    },
  },
  {
    iconKey: 'shield',
    accent: 'mint',
    title: {
      vi: 'Thẻ xin phép con người dễ hiểu',
      en: 'Polite Human Approval Cards',
      de: 'Verständliche menschliche Freigabekarten',
      zh: '通俗透明的人工审批卡片',
    },
    desc: {
      vi: 'Giải thích rõ tệp sắp chạm và tác động thực tế bằng lời đời thường trước khi bạn bấm duyệt.',
      en: 'Explains exact file touches and side effects in plain everyday words before requesting your sign-off.',
      de: 'Erklärt betroffene Dateien und Auswirkungen in klarer Sprache, bevor Sie per Klick zustimmen.',
      zh: '在请求签字放行前，用直白语言列明即将触碰的文件路径与实际影响。',
    },
  },
  {
    iconKey: 'qr',
    accent: 'sky',
    title: {
      vi: 'Kết nối QR Mobile mã hóa 5 giây',
      en: 'Encrypted 5-Second Mobile QR Link',
      de: 'Verschlüsselter 5-Sekunden-QR-Link',
      zh: '5 秒端到端加密手机 QR 直连',
    },
    desc: {
      vi: 'Ghép đôi trực tiếp điện thoại với máy tính qua khóa mã hóa đầu cuối mà không cần mở cổng mạng.',
      en: 'Pairs your phone directly with desktop via end-to-end encryption without port forwarding or accounts.',
      de: 'Koppelt Ihr Smartphone Ende-zu-Ende-verschlüsselt mit dem Desktop ohne Portfreigabe oder Benutzerkonto.',
      zh: '无需配置端口映射或注册账号，扫码五秒即在手机与电脑间建立端到端加密通道。',
    },
  },
];
