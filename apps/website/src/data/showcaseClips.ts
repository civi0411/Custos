import type { MascotAccent } from './productDocsTypes';

export type ShowcaseSlotId =
  | 'hero-overview'
  | 'room-work'
  | 'room-team'
  | 'room-supervision'
  | 'studio-command-palette'
  | 'setup-hibernation-ai'
  | 'copilot-outbox'
  | 'copilot-memory'
  | 'copilot-routines'
  | 'coding-worktree'
  | 'coding-race'
  | 'coding-diff-test'
  | 'research-citations'
  | 'research-notebook'
  | 'research-synthesis'
  | 'quant-alpha-studio'
  | 'quant-backtest'
  | 'quant-risk-pbo'
  | 'quant-killswitch'
  | 'team-boss-plan'
  | 'team-custom-bot'
  | 'team-group-room'
  | 'team-approval-gate'
  | 'mobile-qr-remote';

export type ShowcaseGroupId = 'overview-rooms' | 'workbenches' | 'team-mobile';

export interface ClipLocaleMap {
  vi: string;
  en: string;
  de: string;
  zh: string;
}

const L = (vi: string, en: string, de: string, zh: string): ClipLocaleMap => ({ vi, en, de, zh });

export interface ShowcaseClipSpec {
  index: number;
  slotId: ShowcaseSlotId;
  groupId: ShowcaseGroupId;
  frameKind: 'desktop' | 'mobile';
  accent: MascotAccent;
  mascot: string;
  targetRoute: 'home' | 'workbenches' | 'bots';
  targetSub?: string;
  tag: ClipLocaleMap;
  title: ClipLocaleMap;
  moment: ClipLocaleMap;
  webmPath: string;
  mp4Path: string;
  dropInFile: string;
}

function defineClip(
  spec: Omit<ShowcaseClipSpec, 'webmPath' | 'mp4Path' | 'dropInFile'>
): ShowcaseClipSpec {
  return {
    ...spec,
    webmPath: `/clips/${spec.slotId}.webm`,
    mp4Path: `/clips/${spec.slotId}.mp4`,
    dropInFile: `public/clips/${spec.slotId}.mp4`,
  };
}

export const SHOWCASE_CLIPS: ShowcaseClipSpec[] = [
  defineClip({
    index: 1,
    slotId: 'hero-overview',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'sky',
    mascot: '/mascots/custos-owl.png',
    targetRoute: 'home',
    tag: L('Trên máy bạn', 'On-device', 'Lokal auf dem Gerät', '本地设备运行'),
    title: L('Tổng quan một ngày êm nhẹ trong Custos', 'A calm daily flow inside Custos', 'Ein ruhiger Arbeitsalltag in Custos', 'Custos 宁静高效的日常工作流'),
    moment: L('Điểm việc ưu tiên, nhắn trợ lý và duyệt bản nháp gọn một nơi.', 'Review daily tasks, brief a helper, and approve drafts in one window.', 'Tagesaufgaben prüfen, Helfer einweisen und Entwürfe in einem Fenster freigeben.', '在同一窗口内查看今日重点、委派助手并审批草稿。'),
  }),
  defineClip({
    index: 2,
    slotId: 'room-work',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'sky',
    mascot: '/mascots/snowy-owl.webp',
    targetRoute: 'home',
    targetSub: 'rooms',
    tag: L('Không gian tĩnh', 'Calm canvas', 'Ruhige Arbeitsfläche', '专注画布'),
    title: L('Phòng Làm việc — Khung soạn thảo thoáng đãng', 'Work Room — Distraction-free canvas', 'Arbeitsraum — Ablenkungsfreie Fläche', '工作室 — 无干扰创作画布'),
    moment: L('Đọc, viết và đối chiếu bản nháp rộng rãi, không vướng khung chat.', 'Read, write, and inspect draft edits without noisy chat sidebars.', 'Dokumente lesen, schreiben und Entwürfe ohne laute Chat-Leisten vergleichen.', '宽敞地阅读、撰写与对比修改草稿，不被嘈杂聊天栏遮挡。'),
  }),
  defineClip({
    index: 3,
    slotId: 'room-team',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'peach',
    mascot: '/mascots/red-panda.webp',
    targetRoute: 'home',
    targetSub: 'rooms',
    tag: L('Luồng theo chủ đề', 'Topic threads', 'Themen-Threads', '按主题分流'),
    title: L('Phòng Đội ngũ — Phối hợp theo chủ đề', 'Team Room — Topic-organized delegation', 'Teamraum — Nach Themen geordnete Delegation', '团队室 — 按主题井然有序地协作'),
    moment: L('Nhắn việc cho Boss và các Bot chuyên môn theo từng luồng gọn.', 'Collaborate with Boss and specialist Bots in tidy topic threads.', 'Mit Boss und Spezial-Bots in aufgeräumten Themen-Threads zusammenarbeiten.', '在清晰的主题线程中向 Boss 与专业 Bot 交代任务。'),
  }),
  defineClip({
    index: 4,
    slotId: 'room-supervision',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/sage-owl.webp',
    targetRoute: 'home',
    targetSub: 'rooms',
    tag: L('Duyệt 1 chạm', '1-click sign-off', '1-Klick-Freigabe', '一键审批'),
    title: L('Phòng Giám sát — Tiến độ & duyệt 1 chạm', 'Supervision Room — Progress & 1-click sign-off', 'Aufsichtsraum — Fortschritt & 1-Klick-Freigabe', '督导室 — 进度总览与一键签批'),
    moment: L('Nắm trọn tiến độ đang chạy và duyệt thẻ xin phép tập trung.', 'Track active runs and review pending permission cards in one place.', 'Aktive Aufgaben verfolgen und Freigabekarten gebündelt prüfen.', '集中掌握运行进度并审批待确认的权限卡片。'),
  }),
  defineClip({
    index: 5,
    slotId: 'copilot-outbox',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'sky',
    mascot: '/mascots/owl-copilot.png',
    targetRoute: 'workbenches',
    targetSub: 'copilot',
    tag: L('Hỏi trước bước lớn', 'Human-approved', 'Mit Freigabe', '人工确认后发送'),
    title: L('Copilot · Hộp chờ duyệt gửi đi (Outbox)', 'Copilot · Safe Outbox Drafts', 'Copilot · Sichere Postausgang-Entwürfe', 'Copilot · 安全发件草稿箱'),
    moment: L('Soạn sẵn phản hồi lịch sự, luôn chờ bạn duyệt trước khi gửi.', 'Prepares polished message drafts that wait for your review before sending.', 'Bereitet höfliche Antworten vor und wartet vor dem Senden auf Ihre Freigabe.', '预先拟好得体回复，始终等待您确认后再发送。'),
  }),
  defineClip({
    index: 6,
    slotId: 'copilot-memory',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'sky',
    mascot: '/mascots/owl-copilot.png',
    targetRoute: 'workbenches',
    targetSub: 'copilot',
    tag: L('Trên máy bạn', 'On-device', 'Lokal gespeichert', '本地存储'),
    title: L('Copilot · Ghi chú & Trí nhớ máy', 'Copilot · Local Notes & Memory', 'Copilot · Lokale Notizen & Gedächtnis', 'Copilot · 本地笔记与长期记忆'),
    moment: L('Ghi nhớ ngữ cảnh cá nhân trên ổ cứng để không phải nhắc lại.', 'Recalls private notes stored locally on your drive without cloud sync.', 'Erinnert sich an lokale Notizen auf Ihrer Festplatte ohne Cloud-Zwang.', '在本地硬盘保存个人背景记忆，无需反复解释。'),
  }),
  defineClip({
    index: 7,
    slotId: 'copilot-routines',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'sky',
    mascot: '/mascots/owl-copilot.png',
    targetRoute: 'workbenches',
    targetSub: 'copilot',
    tag: L('Lịch việc êm nhẹ', 'Calm routines', 'Ruhige Routinen', '轻柔日常例程'),
    title: L('Copilot · Lịch việc tự động', 'Copilot · Daily Routines', 'Copilot · Tägliche Routinen', 'Copilot · 每日自动例程'),
    moment: L('Tóm tắt việc ưu tiên mỗi sáng và gom kết quả cuối ngày.', 'Runs calm morning briefings and afternoon wrap-ups automatically.', 'Erstellt automatisch ruhige Morgen-Briefings und Tagesabschlüsse.', '每天清晨自动梳理优先事项，傍晚汇总当日成果。'),
  }),
  defineClip({
    index: 8,
    slotId: 'coding-worktree',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/owl-coding.png',
    targetRoute: 'workbenches',
    targetSub: 'coding',
    tag: L('Nhánh an toàn', 'Safe branch', 'Isolierter Branch', '隔离安全分支'),
    title: L('Coding · Nhánh nháp tách biệt', 'Coding · Isolated Draft Branches', 'Coding · Isolierte Entwurfs-Worktrees', 'Coding · 独立草稿工作树'),
    moment: L('Sửa mã trên nhánh worktree riêng, giữ thư mục chính luôn nguyên vẹn.', 'Helpers build inside isolated worktrees so your main branch stays clean.', 'Änderungen laufen in isolierten Worktrees, Ihr Hauptordner bleibt unberührt.', '在隔离的 Git worktree 中修改代码，保持主分支始终干净。'),
  }),
  defineClip({
    index: 9,
    slotId: 'coding-race',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/owl-coding.png',
    targetRoute: 'workbenches',
    targetSub: 'coding',
    tag: L('Đua phương án', 'Parallel race', 'Paralleler Vergleich', '并行方案竞速'),
    title: L('Coding · Đua phương án tối ưu', 'Coding · Parallel Solution Race', 'Coding · Paralleler Lösungsvergleich', 'Coding · 多方案并行比选'),
    moment: L('Chạy song song nhiều hướng giải và chọn bản vá gọn sạch nhất.', 'Explores candidate solutions in parallel and surfaces the cleanest patch.', 'Vergleicht Lösungsansätze parallel und zeigt den saubersten Patch.', '并行探索多种实现路径，筛选出最简洁稳健的补丁。'),
  }),
  defineClip({
    index: 10,
    slotId: 'coding-diff-test',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/owl-coding.png',
    targetRoute: 'workbenches',
    targetSub: 'coding',
    tag: L('Kiểm thử xanh', 'Verified diff', 'Geprüftes Diff', '测试通过后再合并'),
    title: L('Coding · So sánh Diff & Kiểm thử', 'Coding · Visual Diff & Test Gate', 'Coding · Visuelles Diff & Test-Gate', 'Coding · 可视化 Diff 与测试门禁'),
    moment: L('Tự chạy kiểm thử xanh rồi mở bản Diff sáng rõ để gộp.', 'Passes local test gates before presenting crisp visual diffs for merge.', 'Besteht lokale Tests, bevor übersichtliche Diffs zum Merge bereitstehen.', '先通过本地自动化测试，再呈现清晰的差异对比供您合并。'),
  }),
  defineClip({
    index: 11,
    slotId: 'research-citations',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'lavender',
    mascot: '/mascots/owl-research.png',
    targetRoute: 'workbenches',
    targetSub: 'research',
    tag: L('Nguồn chuẩn xác', 'Verified sources', 'Belegte Quellen', '精准溯源引用'),
    title: L('Research · Đối chiếu trích dẫn gốc', 'Research · Source-Pinned Citations', 'Research · Seitengenaue Quellenbelege', 'Research · 原文页码精准溯源'),
    moment: L('Mỗi ý tóm tắt đều trỏ thẳng về đúng trang tài liệu PDF.', 'Every claim links straight back to its exact source PDF passage.', 'Jede Aussage verweist direkt auf die exakte PDF-Textstelle.', '每条摘要结论均可一键跳转至原始 PDF 对应段落。'),
  }),
  defineClip({
    index: 12,
    slotId: 'research-notebook',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'lavender',
    mascot: '/mascots/owl-research.png',
    targetRoute: 'workbenches',
    targetSub: 'research',
    tag: L('Sổ tay tại máy', 'Local Python', 'Lokales Python', '本地 Python 笔记本'),
    title: L('Research · Sổ tay phân tích Python', 'Research · Live Python Notebook', 'Research · Lokales Python-Notebook', 'Research · 交互式 Python 分析本'),
    moment: L('Chạy thống kê và vẽ biểu đồ trực tiếp trong sổ tay máy.', 'Executes local Python charts and data checks inside your study notes.', 'Führt lokale Python-Diagramme und Datenprüfungen direkt im Notizbuch aus.', '在本地研究笔记中直接运行统计校验并绘制图表。'),
  }),
  defineClip({
    index: 13,
    slotId: 'research-synthesis',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'lavender',
    mascot: '/mascots/owl-research.png',
    targetRoute: 'workbenches',
    targetSub: 'research',
    tag: L('Nguồn chuẩn xác', 'Verified sources', 'Geprüfte Synthese', '零虚构文献综述'),
    title: L('Research · Tổng hợp báo cáo sạch', 'Research · Verified Study Synthesis', 'Research · Verifizierte Literatur-Synthese', 'Research · 多文献可信综述报告'),
    moment: L('Đúc kết nhiều tài liệu thành báo cáo mạch lạc, không bịa nguồn.', 'Synthesizes dozens of documents into clean reports with verified sources.', 'Fasst Dutzende Dokumente ohne erfundene Zitate sauber zusammen.', '将数十篇资料提炼为条理清晰的研究简报，杜绝虚构引用。'),
  }),
  defineClip({
    index: 14,
    slotId: 'quant-backtest',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'amber',
    mascot: '/mascots/owl-quant.png',
    targetRoute: 'workbenches',
    targetSub: 'quant',
    tag: L('Chuẩn thời điểm', 'Point-in-time', 'Point-in-Time', '无未来函数泄漏'),
    title: L('Quant · Kiểm thử chống nhìn trước', 'Quant · Clean Historical Backtest', 'Quant · Sauberer Point-in-Time-Backtest', 'Quant · 严格时点历史回测'),
    moment: L('Mô phỏng lịch sử chuẩn thời điểm, chặn lỗi nhìn trước dữ liệu.', 'Runs point-in-time historical simulations free of look-ahead leakage.', 'Simuliert historische Daten ehrlich ohne Look-Ahead-Verzerrung.', '按真实历史时点回放数据，彻底阻断未来数据泄漏。'),
  }),
  defineClip({
    index: 15,
    slotId: 'quant-risk-pbo',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'amber',
    mascot: '/mascots/owl-quant.png',
    targetRoute: 'workbenches',
    targetSub: 'quant',
    tag: L('Rào chắn rủi ro', 'Risk guardrails', 'Risiko-Leitplanken', '过拟合与风控护栏'),
    title: L('Quant · Đo rủi ro & chống Overfit', 'Quant · Overfit & Risk Guardrails', 'Quant · Overfit- & Drawdown-Schutz', 'Quant · 过拟合检测与回撤风控'),
    moment: L('Đo xác suất quá khớp và mức sụt giảm trước khi áp dụng.', 'Measures overfitting probability and drawdown limits before deployment.', 'Prüft Overfitting-Risiko und Drawdown-Grenzen vor dem Einsatz.', '在投入使用前量化评估过拟合概率（PBO）与最大回撤边界。'),
  }),
  defineClip({
    index: 16,
    slotId: 'quant-killswitch',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'amber',
    mascot: '/mascots/owl-quant.png',
    targetRoute: 'workbenches',
    targetSub: 'quant',
    tag: L('Hỏi trước bước lớn', 'Human-approved', 'Sofort-Stopp', '人工审批与急停开关'),
    title: L('Quant · Duyệt lệnh & Cầu dao dừng', 'Quant · Order Gate & Pause Switch', 'Quant · Freigabe-Gate & Sofort-Pause', 'Quant · 指令审批门与一键暂停'),
    moment: L('Giữ hạn mức an toàn cứng kèm cầu dao tạm dừng một chạm.', 'Enforces hard exposure limits with an instant 1-click pause switch.', 'Erzwingt feste Risikolimits samt sofortigem 1-Klick-Pausenschalter.', '严格执行敞口上限，并配备随时可按的一键急停开关。'),
  }),
  defineClip({
    index: 17,
    slotId: 'team-boss-plan',
    groupId: 'team-mobile',
    frameKind: 'desktop',
    accent: 'amber',
    mascot: '/mascots/custos-owl.png',
    targetRoute: 'bots',
    tag: L('Boss điều phối', 'Boss plan', 'Boss-Planung', 'Boss 拆解目标'),
    title: L('Đội ngũ · Snowy Owl Boss chia việc', 'Team · Boss Goal Breakdown', 'Team · Zielaufteilung durch Snowy Owl Boss', '团队 · 雪鸮 Boss 统筹拆解任务'),
    moment: L('Boss tách mục tiêu lớn thành bước nhỏ và giao đúng Bot.', 'Snowy Owl Boss breaks down your goal and assigns specialist Bots.', 'Snowy Owl Boss zerlegt Ihr Ziel und weist passende Spezial-Bots zu.', '雪鸮 Boss 将宏观目标拆解为清晰步骤，并指派对应专业 Bot。'),
  }),
  defineClip({
    index: 18,
    slotId: 'team-group-room',
    groupId: 'team-mobile',
    frameKind: 'desktop',
    accent: 'peach',
    mascot: '/mascots/red-panda.webp',
    targetRoute: 'bots',
    tag: L('Lượt @mention gọn', 'Bounded turns', 'Begrenzte Runden', '有序 @mention 协作'),
    title: L('Đội ngũ · Phòng nhóm @mention trật tự', 'Team · Bounded @mention Room', 'Team · Geordneter @mention-Gruppenraum', '团队 · 3 轮有界 @mention 协作室'),
    moment: L('Các Bot phối hợp theo lượt @mention gọn gàng, không lặp vô tận.', 'Bots collaborate in bounded @mention turns with zero noisy chatter loops.', 'Bots arbeiten in begrenzten @mention-Runden ohne Endlosschleifen.', '专业 Bot 按受控轮次有序交接，绝不陷入死循环闲聊。'),
  }),
  defineClip({
    index: 19,
    slotId: 'team-approval-gate',
    groupId: 'team-mobile',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/pine-bear.webp',
    targetRoute: 'bots',
    tag: L('Hỏi trước bước lớn', 'Human-approved', 'Menschliche Freigabe', '敏感操作礼貌请示'),
    title: L('Đội ngũ · Thẻ xin phép trước bước lớn', 'Team · Polite Human Approval', 'Team · Höfliche Freigabekarten', '团队 · 通俗易懂的权限审批卡'),
    moment: L('Trình thẻ xin phép rõ ràng trước thao tác nhạy cảm để bạn duyệt 1 chạm.', 'Pine Bear presents a plain-language card whenever your approval is needed.', 'Pine Bear zeigt eine verständliche Freigabekarte vor sensiblen Schritten.', '涉及关键文件或操作时，松果熊会递上清晰卡片等待您点头。'),
  }),
  defineClip({
    index: 20,
    slotId: 'mobile-qr-remote',
    groupId: 'team-mobile',
    frameKind: 'mobile',
    accent: 'sky',
    mascot: '/mascots/blossom-owl.webp',
    targetRoute: 'bots',
    tag: L('Đồng bộ QR', 'QR paired', 'QR-gekoppelt', '扫码端到端互联'),
    title: L('Mobile · Duyệt nhanh qua QR', 'Mobile · QR Pair & Check-in', 'Mobile · QR-Kopplung & Freigabe', 'Mobile · 扫码配对与掌上审批'),
    moment: L('Quét QR máy tính để xem tiến độ và bấm duyệt từ xa.', 'Scan the desktop QR code to monitor runs and approve anywhere.', 'Desktop-QR scannen, Fortschritt prüfen und unterwegs freigeben.', '扫描桌面二维码，随时随地查看进度并一键批准任务。'),
  }),
  defineClip({
    index: 21,
    slotId: 'team-custom-bot',
    groupId: 'team-mobile',
    frameKind: 'desktop',
    accent: 'peach',
    mascot: '/mascots/red-fox.webp',
    targetRoute: 'bots',
    tag: L('Tạo Bot tự do', 'Unlimited Bots', 'Eigene Bots', '自由创建 Bot'),
    title: L('Đội ngũ · Tạo Specialist Bot theo nhu cầu', 'Team · Create Unlimited Custom Bots', 'Team · Eigene Spezialisten-Bots erstellen', '团队 · 按需自由创建专属 Bot'),
    moment: L('Boss cố định, còn Bots tạo mới tự do với 16 mascot, Workbench và quyền hạn riêng.', 'Boss stays fixed while you create custom Bots with 16 mascots, workbenches, and scoped permissions.', 'Boss bleibt fest, während Sie beliebig viele Spezial-Bots mit 16 Maskottchen und Rechten anlegen.', '雪鸮 Boss 固定统筹，专业 Bot 按需无限创建，自由配置 16 款吉祥物、工作台与权限边界。'),
  }),
  defineClip({
    index: 22,
    slotId: 'quant-alpha-studio',
    groupId: 'workbenches',
    frameKind: 'desktop',
    accent: 'amber',
    mascot: '/mascots/owl-quant.png',
    targetRoute: 'workbenches',
    targetSub: 'quant',
    tag: L('Quét nhân tố', 'Factor scan', 'Faktor-Scan', '因子发掘'),
    title: L('Quant · Alpha Studio quét nhân tố IC/IR', 'Quant · Alpha Studio Factor Discovery', 'Quant · Alpha Studio Faktor-Suche', 'Quant · Alpha 因子发掘与检验'),
    moment: L('Quét công thức alpha với kiểm định BH-FDR trước khi đẩy sang Tearsheet.', 'Scans alpha hypotheses with IC/IR and BH-FDR control before running backtests.', 'Prüft Alpha-Hypothesen mit IC/IR und BH-FDR-Kontrolle vor dem Backtest.', '在进入回测前先通过 IC/IR 与 BH-FDR 检验筛选有效 Alpha 因子。'),
  }),
  defineClip({
    index: 23,
    slotId: 'studio-command-palette',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'lavender',
    mascot: '/mascots/custos-owl.png',
    targetRoute: 'home',
    targetSub: 'rooms',
    tag: L('Điều hướng ⌘K', '⌘K Command', '⌘K Zentrale', '⌘K 命令中心'),
    title: L('Trung tâm lệnh ⌘K — Nhảy nhanh mọi không gian', '⌘K Command Center — Jump Anywhere', '⌘K Befehlszentrale — Blitzschnell wechseln', '⌘K 命令中心 — 一键直达任意视图'),
    moment: L('Chuyển nhanh 4 Workbench, mở hộp duyệt hay gọi Boss ngay từ bàn phím.', 'Switch workbenches, open Action Inbox, or summon Boss right from your keyboard.', 'Zwischen Workbenches wechseln, Posteingang öffnen oder Boss direkt per Tastatur rufen.', '键盘一键切换四大工作台、呼出审批箱或随时召唤 Boss。'),
  }),
  defineClip({
    index: 24,
    slotId: 'setup-hibernation-ai',
    groupId: 'overview-rooms',
    frameKind: 'desktop',
    accent: 'mint',
    mascot: '/mascots/owl-copilot.png',
    targetRoute: 'home',
    targetSub: 'rooms',
    tag: L('0% CPU khi đóng', 'On-demand Hub', 'Bedarfs-Steuerung', '按需唤醒与互联'),
    title: L('Trung tâm Kết nối — Ngủ đông, AI, MCP & QR', 'Setup Hub — Hibernation, AI, MCP & QR', 'Setup-Zentrale — Ruhemodus, KI, MCP & QR', '配置中心 — 休眠档位、AI、MCP 与扫码'),
    moment: L('Chọn hồ sơ Workbench, nối Claude/OpenAI/Gemini/Ollama, MCP và ghép đôi Mobile.', 'Toggle workbench hibernation profiles, connect AI providers/MCP, and pair Mobile.', 'Workbench-Profile umschalten, KI/MCP verbinden und Mobile per QR koppeln.', '一键切换工作台休眠档位、连接多款 AI 与 MCP，并完成手机配对。'),
  }),
];

export function getShowcaseClip(slotId: ShowcaseSlotId): ShowcaseClipSpec {
  return SHOWCASE_CLIPS.find((c) => c.slotId === slotId) ?? SHOWCASE_CLIPS[0];
}
