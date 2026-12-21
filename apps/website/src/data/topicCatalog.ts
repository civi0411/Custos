import type { DeepWorkbenchEntry, LocalizedText } from '../i18n/types';
import type { MascotAccent } from './productDocsTypes';

export type WorkbenchTopicId = 'copilot' | 'coding' | 'research' | 'quant';
export type HubItemCategory = 'workbench' | 'bot' | 'connection';
export type HubRoleId = 'daily' | 'engineering' | 'research' | 'quant';

export interface AccentStyleTokens {
  pill: string;
  softCard: string;
  activeRing: string;
  dot: string;
  text: string;
  bar: string;
}

export const ACCENT_TOKENS: Record<MascotAccent, AccentStyleTokens> = {
  sky: {
    pill: 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-bg)] text-[var(--accent-sky-text)]',
    softCard: 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-soft)]',
    activeRing: 'border-[var(--accent-sky-ring)] bg-[var(--accent-sky-bg)] shadow-xs',
    dot: 'bg-[var(--accent-sky-text)]',
    text: 'text-[var(--accent-sky-text)]',
    bar: 'bg-[var(--accent-sky-text)]',
  },
  mint: {
    pill: 'border-[var(--accent-mint-border)] bg-[var(--accent-mint-bg)] text-[var(--accent-mint-text)]',
    softCard: 'border-[var(--accent-mint-border)] bg-[var(--accent-mint-soft)]',
    activeRing: 'border-[var(--accent-mint-ring)] bg-[var(--accent-mint-bg)] shadow-xs',
    dot: 'bg-[var(--accent-mint-text)]',
    text: 'text-[var(--accent-mint-text)]',
    bar: 'bg-[var(--accent-mint-text)]',
  },
  lavender: {
    pill: 'border-[var(--accent-lavender-border)] bg-[var(--accent-lavender-bg)] text-[var(--accent-lavender-text)]',
    softCard: 'border-[var(--accent-lavender-border)] bg-[var(--accent-lavender-soft)]',
    activeRing: 'border-[var(--accent-lavender-ring)] bg-[var(--accent-lavender-bg)] shadow-xs',
    dot: 'bg-[var(--accent-lavender-text)]',
    text: 'text-[var(--accent-lavender-text)]',
    bar: 'bg-[var(--accent-lavender-text)]',
  },
  amber: {
    pill: 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] text-[var(--accent-amber-text)]',
    softCard: 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)]',
    activeRing: 'border-[var(--accent-amber-ring)] bg-[var(--accent-amber-bg)] shadow-xs',
    dot: 'bg-[var(--accent-amber-text)]',
    text: 'text-[var(--accent-amber-text)]',
    bar: 'bg-[var(--accent-amber-text)]',
  },
  peach: {
    pill: 'border-[var(--accent-peach-border)] bg-[var(--accent-peach-bg)] text-[var(--accent-peach-text)]',
    softCard: 'border-[var(--accent-peach-border)] bg-[var(--accent-peach-soft)]',
    activeRing: 'border-[var(--accent-peach-ring)] bg-[var(--accent-peach-bg)] shadow-xs',
    dot: 'bg-[var(--accent-peach-text)]',
    text: 'text-[var(--accent-peach-text)]',
    bar: 'bg-[var(--accent-peach-text)]',
  },
};

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

/** Safe fallback 4-workbench catalog if `DEEP_WORKBENCHES` is empty during parallel sync */
export const FALLBACK_WORKBENCHES: DeepWorkbenchEntry[] = [
  {
    id: 'copilot',
    mascot: '/mascots/owl-copilot.png',
    accent: 'sky',
    isDefault: true,
    docSlug: 'copilot-guide',
    name: L('Copilot', 'Copilot', 'Copilot', 'Copilot'),
    tagline: L(
      'Công việc, ghi chú & hộp thư nháp hằng ngày',
      'Everyday notes, outbox drafts & calm routines',
      'Tägliche Notizen, Entwürfe & ruhige Routinen',
      '日常笔记、草稿信箱与轻柔例程'
    ),
    statusBadge: L('Mở sẵn mặc định', 'Ready by default', 'Standardmäßig aktiv', '默认开启'),
    bestFor: L(
      'Mọi người dùng cá nhân — ghi chú, soạn thư và lịch việc mỗi ngày.',
      'Everyday personal work — notes, email drafts, and daily routines.',
      'Tägliche Arbeit — Notizen, E-Mail-Entwürfe und Tagesplanung.',
      '适合所有日常办公——本地笔记、邮件草稿与每日工作安排。'
    ),
    slides: [
      {
        slotId: 'copilot-outbox',
        iconKey: 'inbox',
        title: L('Hộp chờ duyệt gửi đi (Outbox)', 'Safe Outbox Drafts', 'Sichere Entwürfe', '安全发件草稿箱'),
        summary: L(
          'Soạn sẵn phản hồi lịch sự, chỉ gửi khi bạn duyệt.',
          'Drafts replies first and sends only after your sign-off.',
          'Bereitet Antworten vor und sendet erst nach Ihrer Freigabe.',
          '预先拟好回复草稿，仅在您确认后才发送。'
        ),
      },
      {
        slotId: 'copilot-memory',
        iconKey: 'brain',
        title: L('Ghi chú & Trí nhớ máy', 'Local Notes & Memory', 'Lokales Gedächtnis', '本地笔记与记忆'),
        summary: L(
          'Lưu ngữ cảnh riêng trên ổ cứng để không phải nhắc lại.',
          'Recalls local Markdown context stored privately on your drive.',
          'Merkt sich lokalen Kontext privat auf Ihrer Festplatte.',
          '在本地硬盘私密保存背景记忆，无需重复交代。'
        ),
      },
      {
        slotId: 'copilot-routines',
        iconKey: 'calendar',
        title: L('Lịch việc tự động', 'Daily Routines', 'Tägliche Routinen', '每日自动例程'),
        summary: L(
          'Điểm việc ưu tiên buổi sáng và tóm tắt gọn cuối ngày.',
          'Prepares calm morning briefings and afternoon wrap-ups.',
          'Erstellt ruhige Morgen-Briefings und Tageszusammenfassungen.',
          '清晨自动梳理重点事项，傍晚清晰汇总当日进展。'
        ),
      },
    ],
    capabilities: [
      {
        iconKey: 'inbox',
        title: L('Hộp thư nháp chờ duyệt', 'Human-Gated Outbox', 'Postausgang mit Freigabe', '受控发件草稿箱'),
        desc: L('Mọi thư và tin nhắn đều dừng ở trạng thái nháp chờ bạn kiểm tra.', 'Messages stay staged as clean drafts until you explicitly approve.', 'Nachrichten bleiben Entwürfe, bis Sie diese ausdrücklich freigeben.', '所有外发消息均先生成草稿，等待您亲自审核确认。'),
      },
      {
        iconKey: 'file-text',
        title: L('Sổ tay Markdown trên ổ cứng', 'Plain Local Markdown', 'Lokale Markdown-Notizen', '纯本地 Markdown 笔记'),
        desc: L('Tệp ghi chú chuẩn mở được bằng mọi trình soạn thảo bất kỳ lúc nào.', 'Standard Markdown files on disk that you own and search forever.', 'Reine Markdown-Dateien auf Ihrem Laufwerk, jederzeit frei zugänglich.', '保存在硬盘上的标准 Markdown 文件，随时可用任意编辑器打开。'),
      },
      {
        iconKey: 'brain',
        title: L('Trí nhớ theo từng chủ đề', 'Topic-Scoped Memory', 'Themengebundenes Gedächtnis', '按主题隔离的记忆库'),
        desc: L('Tách riêng trí nhớ công việc và cá nhân để không bao giờ lẫn ngữ cảnh.', 'Keeps work and personal context cleanly separated per project.', 'Trennt beruflichen und privaten Kontext sauber nach Projekten.', '将工作项目与个人笔记的记忆严格隔离，绝不串味。'),
      },
      {
        iconKey: 'calendar',
        title: L('Điểm việc sáng & chiều', 'Morning & Evening Briefs', 'Morgen- & Abend-Briefings', '早晚工作简报'),
        desc: L('Tự gom các đầu việc ưu tiên mà không bật thông báo làm phiền.', 'Summarizes priorities on schedule with zero intrusive pop-ups.', 'Fasst Prioritäten planmäßig zusammen – ganz ohne störende Pop-ups.', '定时整理优先任务与收尾小结，零弹窗打扰。'),
      },
      {
        iconKey: 'search',
        title: L('Tìm nhanh tài liệu máy', 'Instant Local Search', 'Schnelle Lokalsuche', '本地文档秒级检索'),
        desc: L('Tra cứu tức thì ghi chú, PDF và lịch sử trao đổi ngay ngoại tuyến.', 'Finds notes, PDFs, and past decisions instantly offline.', 'Findet Notizen, PDFs und Entscheidungen sofort auch offline.', '离线状态下也能瞬间检索历史笔记、PDF 与讨论纪要。'),
      },
      {
        iconKey: 'lock',
        title: L('100% riêng tư tại máy', 'Zero Cloud Lock-In', 'Kein Cloud-Zwang', '零云端绑定与隐私保护'),
        desc: L('Chạy mượt với khóa AI sẵn có của bạn hoặc mô hình Ollama nội bộ.', 'Works with your own AI keys or 100% offline Ollama models.', 'Nutzt Ihre eigenen KI-Schlüssel oder 100 % lokale Ollama-Modelle.', '支持自有 AI 账号直连或 100% 离线 Ollama 本地模型。'),
      },
    ],
  },
  {
    id: 'coding',
    mascot: '/mascots/owl-coding.png',
    accent: 'mint',
    isDefault: false,
    docSlug: 'coding-guide',
    name: L('Coding', 'Coding', 'Coding', 'Coding'),
    tagline: L(
      'Nhánh worktree tách biệt, đua giải pháp & kiểm thử xanh',
      'Isolated Git worktrees, solution races & verified diffs',
      'Isolierte Git-Worktrees, Lösungsvergleich & geprüfte Diffs',
      '隔离 Git 工作树、多方案竞速与测试门禁'
    ),
    statusBadge: L('Bật khi cần · 0% CPU khi đóng', 'On demand · 0% idle CPU', 'Bei Bedarf · 0 % Ruhe-CPU', '按需启用 · 关闭即 0% CPU'),
    bestFor: L(
      'Kỹ sư phần mềm & phát triển web — sửa mã an toàn trên nhánh nháp.',
      'Software & web engineers — safe multi-file builds in isolated worktrees.',
      'Software-Entwickler — sichere Code-Änderungen in isolierten Worktrees.',
      '软件与前端工程师——在独立工作树中安全编写与验证代码。'
    ),
    slides: [
      {
        slotId: 'coding-worktree',
        iconKey: 'git-branch',
        title: L('Nhánh nháp tách biệt', 'Isolated Draft Worktrees', 'Isolierte Worktrees', '独立草稿工作树'),
        summary: L('Sửa mã trên bản sao riêng, giữ nhánh chính luôn sạch.', 'Runs edits in isolated Git worktrees so main stays spotless.', 'Führt Edits in eigenen Worktrees aus, main bleibt sauber.', '在独立 Git 工作树中试跑修改，主目录始终安然无恙。'),
      },
      {
        slotId: 'coding-race',
        iconKey: 'trophy',
        title: L('Đua phương án tối ưu', 'Parallel Solution Race', 'Paralleler Patch-Vergleich', '并行方案竞速'),
        summary: L('So sánh song song các bản vá để chọn hướng gọn nhất.', 'Compares candidate implementations side by side.', 'Vergleicht mehrere Lösungswege nebeneinander.', '并行运行多个候选实现，直观挑选最干净的补丁。'),
      },
      {
        slotId: 'coding-diff-test',
        iconKey: 'file-diff',
        title: L('So sánh Diff & Kiểm thử', 'Visual Diff & Test Gate', 'Visuelles Diff & Tests', '可视化 Diff 与测试门禁'),
        summary: L('Vượt qua bộ kiểm thử xanh trước khi mở Diff gộp mã.', 'Verifies local tests before presenting clean visual diffs.', 'Prüft lokale Tests vor der übersichtlichen Diff-Freigabe.', '先跑通本地测试套件，再展示清晰的变更对比供合并。'),
      },
    ],
    capabilities: [
      {
        iconKey: 'git-branch',
        title: L('Git Worktree tự động', 'Automatic Git Worktrees', 'Automatische Git-Worktrees', '自动 Git 工作树隔离'),
        desc: L('Mỗi nhiệm vụ mở một nhánh nháp riêng, không đụng tệp đang gõ.', 'Every coding task runs in its own sandboxed Git worktree.', 'Jede Aufgabe arbeitet in einem eigenen isolierten Worktree.', '每项编码任务均在独立沙盒工作树中进行，不干扰当前编辑。'),
      },
      {
        iconKey: 'trophy',
        title: L('Đua nhiều hướng giải', 'Multi-Agent Patch Race', 'Mehrwege-Patch-Rennen', '多代理补丁竞速'),
        desc: L('Thử 2–3 cách tiếp cận cùng lúc và chấm điểm theo độ gọn sạch.', 'Evaluates 2–3 approaches in parallel and highlights the cleanest diff.', 'Testet 2–3 Ansätze parallel und hebt das schlankste Diff hervor.', '同时验证 2–3 种解法，按最小改动与测试结果择优呈现。'),
      },
      {
        iconKey: 'terminal',
        title: L('Cổng kiểm thử tự động', 'Automated Test Gates', 'Automatische Test-Gates', '自动化测试门禁'),
        desc: L('Tự chạy build, lint và unit test cục bộ trước khi báo hoàn tất.', 'Runs local build, lint, and test suites before asking for review.', 'Führt Build, Lint und Tests lokal aus, bevor um Review gebeten wird.', '在提请审阅前自动执行本地编译、语法检查与单元测试。'),
      },
      {
        iconKey: 'file-diff',
        title: L('Khung duyệt Diff song song', 'Side-by-Side Diff Studio', 'Side-by-Side-Diff-Ansicht', '双栏可视化 Diff 审阅'),
        desc: L('Xem rõ từng dòng thêm bớt và gộp hoặc hoàn tác chỉ với 1 nhấp.', 'Inspect line-by-line changes and merge or discard in one click.', 'Zeilenweise Änderungen prüfen und per Klick übernehmen oder verwerfen.', '逐行审阅新增与删改，一键合并或无痕回滚。'),
      },
      {
        iconKey: 'shield-check',
        title: L('Bảo vệ lệnh hệ thống', 'Command Safety Guard', 'Befehls-Schutzschild', '终端命令安全护栏'),
        desc: L('Chặn lệnh xóa nguy hiểm và luôn hỏi phép trước khi đẩy mã lên mạng.', 'Blocks destructive shell actions and asks before any remote push.', 'Blockiert destruktive Befehle und fragt vor jedem Remote-Push.', '拦截高危破坏性命令，任何远程推送均须事先获得您的许可。'),
      },
      {
        iconKey: 'feather',
        title: L('Ngủ đông 0% CPU khi đóng', 'Zero-CPU Hibernation', '0-%-CPU-Ruhezustand', '关闭即零占用休眠'),
        desc: L('Giải phóng toàn bộ bộ nhớ công cụ lập trình ngay khi bạn khép thẻ.', 'Releases language watchers and workers as soon as the tab closes.', 'Gibt Prozesse sofort frei, sobald Sie den Coding-Tab schließen.', '关闭标签页后立即释放所有后台进程，保持笔记本冰凉省电。'),
      },
    ],
  },
  {
    id: 'research',
    mascot: '/mascots/owl-research.png',
    accent: 'lavender',
    isDefault: false,
    docSlug: 'research-guide',
    name: L('Research', 'Research', 'Research', 'Research'),
    tagline: L(
      'Đọc sâu PDF, ghim trích dẫn tận trang & sổ tay Python',
      'Source-pinned PDF citations, Python notebooks & clean synthesis',
      'Seitengenaue PDF-Belege, Python-Notebooks & Literatur-Synthese',
      'PDF 页码精准溯源、Python 笔记本与可信综述'
    ),
    statusBadge: L('Bật khi cần · 0% CPU khi đóng', 'On demand · 0% idle CPU', 'Bei Bedarf · 0 % Ruhe-CPU', '按需启用 · 关闭即 0% CPU'),
    bestFor: L(
      'Nhà nghiên cứu, sinh viên & chuyên viên phân tích tài liệu chuyên sâu.',
      'Researchers, students & analysts working with dense PDFs and data.',
      'Forschende, Studierende & Analysten mit umfangreichen PDF-Quellen.',
      '学者、学生与行业分析师——高效精读多篇 PDF 并校验数据。'
    ),
    slides: [
      {
        slotId: 'research-citations',
        iconKey: 'book-marked',
        title: L('Đối chiếu trích dẫn gốc', 'Source-Pinned Citations', 'Seitengenaue Zitate', '原文页码精准溯源'),
        summary: L('Bấm vào ý tóm tắt để nhảy thẳng tới đúng đoạn PDF gốc.', 'Click any claim to jump straight to its exact PDF passage.', 'Jede These führt per Klick direkt zur Original-PDF-Stelle.', '点击任一摘要观点即可直达原始 PDF 对应页码与段落。'),
      },
      {
        slotId: 'research-notebook',
        iconKey: 'terminal',
        title: L('Sổ tay phân tích Python', 'Live Python Notebook', 'Lokales Python-Notebook', '交互式 Python 分析本'),
        summary: L('Chạy kiểm chứng thống kê và vẽ biểu đồ ngay trên máy.', 'Run local statistics and charts inside your study notes.', 'Statistiken und Diagramme lokal im Studien-Notizbuch berechnen.', '在本地研究空间直接运行统计脚本并生成高清图表。'),
      },
      {
        slotId: 'research-synthesis',
        iconKey: 'sparkles',
        title: L('Tổng hợp báo cáo sạch', 'Verified Study Synthesis', 'Geprüfte Synthese', '多文献可信综述'),
        summary: L('Đúc kết hàng chục tài liệu thành báo cáo không bịa nguồn.', 'Distills dozens of papers with zero fabricated references.', 'Fasst Dutzende Arbeiten ohne erfundene Quellen zusammen.', '将数十篇文献凝练为结构化报告，严格杜绝幻觉引用。'),
      },
    ],
    capabilities: [
      {
        iconKey: 'book-marked',
        title: L('Trích dẫn ghim tận trang', 'Page-Exact PDF Pinning', 'Seitengenaue PDF-Anker', '页码级 PDF 原文锚点'),
        desc: L('Mỗi luận điểm đều gắn kèm số trang và đoạn trích nguyên văn để kiểm chứng.', 'Every takeaway links to the exact page and quote for instant verification.', 'Jede Erkenntnis ist mit exakter Seitenzahl und Originalzitat verknüpft.', '每条结论均附带精确页码与原文摘录，方便随时核查。'),
      },
      {
        iconKey: 'file-search',
        title: L('Kiểm định chống bịa nguồn', 'Zero-Hallucination Audit', 'Quellen-Echtheitsprüfung', '引用真实性核验'),
        desc: L('Tự động gắn cờ cảnh báo nếu một nhận định chưa có đoạn nguồn đỡ lưng.', 'Automatically flags any statement lacking direct documentary evidence.', 'Markiert automatisch Aussagen ohne direkten Beleg im Quelltext.', '自动识别并标记缺乏原文依据的陈述，确保学术严谨性。'),
      },
      {
        iconKey: 'terminal',
        title: L('Phòng thí nghiệm Python máy', 'Local Python Sandbox', 'Lokale Python-Sandbox', '本地 Python 数据沙盒'),
        desc: L('Phân tích CSV/Excel và xuất biểu đồ sạch mà không cần đẩy dữ liệu lên mây.', 'Analyze CSV/Excel tables and render clean charts 100% locally.', 'CSV/Excel-Tabellen analysieren und Diagramme komplett lokal erstellen.', '100% 在本地解析 CSV/Excel 数据表并绘制出版级图表。'),
      },
      {
        iconKey: 'layers',
        title: L('Bảng đối chiếu nhiều bài', 'Cross-Paper Matrix', 'Literatur-Vergleichsmatrix', '多文献横向对比矩阵'),
        desc: L('So sánh phương pháp, cỡ mẫu và kết quả xuyên suốt hàng chục bài báo.', 'Compares methods, sample sizes, and findings across dozens of papers.', 'Vergleicht Methoden, Stichproben und Ergebnisse über viele Studien.', '横向对比数十篇论文的方法论、样本量与核心发现。'),
      },
      {
        iconKey: 'book-open',
        title: L('Đọc song song hai khung', 'Split Reader & Notes', 'Geteilte Lese- & Notizansicht', '原文与笔记双栏共读'),
        desc: L('Mở PDF bên trái, viết sổ tay Markdown bên phải trong không gian tĩnh.', 'Read original PDFs beside your clean Markdown synthesis canvas.', 'Original-PDFs ruhig neben Ihrem Markdown-Notizblatt lesen.', '左侧阅读 PDF 原文，右侧同步撰写结构化 Markdown 笔记。'),
      },
      {
        iconKey: 'hard-drive',
        title: L('Thư viện lưu trọn tại máy', 'Private Reference Vault', 'Privates Quellenarchiv', '私密本地文献库'),
        desc: L('Tài liệu mật và bản thảo nghiên cứu nằm nguyên trên ổ cứng cá nhân.', 'Confidential manuscripts and datasets never leave your local drive.', 'Vertrauliche Manuskripte verlassen niemals Ihr lokales Laufwerk.', '未发表手稿与敏感研究数据始终留在您的个人硬盘中。'),
      },
    ],
  },
  {
    id: 'quant',
    mascot: '/mascots/owl-quant.png',
    accent: 'amber',
    isDefault: false,
    docSlug: 'quant-guide',
    name: L('Quant', 'Quant', 'Quant', 'Quant'),
    tagline: L(
      'Kiểm thử lịch sử chuẩn thời điểm, đo rủi ro & cầu dao dừng',
      'Point-in-time backtests, overfit diagnostics & hard risk gates',
      'Point-in-Time-Backtests, Overfit-Prüfung & feste Risikogrenzen',
      '严格时点回测、过拟合诊断与硬性风控门禁'
    ),
    statusBadge: L('Bật khi cần · 0% CPU khi đóng', 'On demand · 0% idle CPU', 'Bei Bedarf · 0 % Ruhe-CPU', '按需启用 · 关闭即 0% CPU'),
    bestFor: L(
      'Chuyên gia phân tích số liệu & mô hình định lượng cần rào chắn an toàn cứng.',
      'Data & quantitative analysts running disciplined historical simulations.',
      'Daten- & Quant-Analysten für disziplinierte historische Simulationen.',
      '数据分析师与量化研究者——在严格风控边界内验证历史策略。'
    ),
    slides: [
      {
        slotId: 'quant-backtest',
        iconKey: 'line-chart',
        title: L('Kiểm thử chống nhìn trước', 'Point-in-Time Backtest', 'Point-in-Time-Backtest', '无未来泄漏历史回测'),
        summary: L('Mô phỏng dữ liệu quá khứ trung thực, chặn rò rỉ tương lai.', 'Simulates historical series free of look-ahead data leakage.', 'Simuliert Zeitreihen ehrlich ohne Look-Ahead-Leakage.', '严格按历史截面回放数据，杜绝未来信息偷看偏差。'),
      },
      {
        slotId: 'quant-risk-pbo',
        iconKey: 'shield-alert',
        title: L('Đo rủi ro & chống Overfit', 'Overfit & Drawdown Guard', 'Overfit- & Drawdown-Check', '过拟合与回撤风控'),
        summary: L('Cảnh báo sớm kịch bản quá khớp trước khi đưa vào dùng.', 'Measures PBO overfitting and tail drawdowns upfront.', 'Misst Overfitting-Wahrscheinlichkeit und Drawdown-Risiken vorab.', '提前测算过拟合概率（PBO）与尾部回撤压力。'),
      },
      {
        slotId: 'quant-killswitch',
        iconKey: 'power',
        title: L('Duyệt lệnh & Cầu dao dừng', 'Order Gate & Kill-Switch', 'Freigabe-Gate & Not-Stopp', '指令审批与一键急停'),
        summary: L('Giữ hạn mức cứng do bạn đặt kèm nút tạm dừng tức thì.', 'Enforces hard user limits plus an instant 1-click pause switch.', 'Setzt feste Limits durch – inklusive sofortigem 1-Klick-Stopp.', '执行用户设定的硬性限额，并配备毫秒级一键暂停开关。'),
      },
    ],
    capabilities: [
      {
        iconKey: 'line-chart',
        title: L('Mô phỏng chuẩn thời điểm', 'Leak-Free Backtest Engine', 'Leckfreier Backtest-Kern', '零泄漏时点回测引擎'),
        desc: L('Khóa chặt dấu thời gian dữ liệu để kết quả kiểm thử sát thực tế.', 'Enforces strict timestamp snapshots so future rows never leak in.', 'Erzwingt strikte Zeitstempel, damit Zukunftsdaten nie einfließen.', '严格锁定数据时间戳快照，确保历史模拟真实可信。'),
      },
      {
        iconKey: 'shield-alert',
        title: L('Chẩn đoán quá khớp (PBO)', 'Overfitting Diagnostics', 'Overfitting-Diagnose (PBO)', '过拟合概率（PBO）诊断'),
        desc: L('Kiểm tra độ bền tham số qua nhiều lát cắt thời gian độc lập.', 'Tests parameter stability across out-of-sample walk-forward folds.', 'Prüft Parameterstabilität über unabhängige Out-of-Sample-Fenster.', '通过多段样本外滚动窗口检验参数稳健性，识别脆弱策略。'),
      },
      {
        iconKey: 'bar-chart',
        title: L('Tính đủ phí & độ trượt', 'Realistic Cost Modeling', 'Reale Kosten- & Slippage-Modelle', '真实手续费与滑点建模'),
        desc: L('Trừ sẵn phí giao dịch và độ trễ khớp lệnh trong mọi báo cáo.', 'Accounts for fees, spread, and execution slippage in every report.', 'Berücksichtigt Gebühren, Spread und Slippage in jedem Bericht.', '在每次模拟报告中计入手续费、点差与冲击成本。'),
      },
      {
        iconKey: 'sliders',
        title: L('Hạn mức rủi ro cứng', 'Hard Exposure Caps', 'Harte Positionslimits', '硬性敞口与回撤上限'),
        desc: L('Tự động chặn mọi đề xuất vượt ngưỡng sụt giảm hoặc tỷ trọng bạn khóa.', 'Rejects any proposal exceeding your max drawdown or size limits.', 'Blockiert Vorschläge oberhalb Ihrer Drawdown- oder Größenlimits.', '自动拦截任何超出最大回撤或仓位上限的指令建议。'),
      },
      {
        iconKey: 'shield-check',
        title: L('Cổng duyệt người thật', 'Mandatory Human Sign-Off', 'Pflicht-Freigabe durch Sie', '强制人工签批门禁'),
        desc: L('Không một tác vụ thực thi nào được chạy nếu thiếu chữ ký duyệt của bạn.', 'Live actions wait politely for explicit human confirmation.', 'Reale Aktionen starten niemals ohne Ihre ausdrückliche Bestätigung.', '任何实盘或外部执行动作均须等待您明确授权。'),
      },
      {
        iconKey: 'power',
        title: L('Cầu dao dừng 1 chạm', '1-Tap Desktop & Mobile Pause', '1-Tipp-Sofortstopp', '桌面与手机一键急停'),
        desc: L('Đóng băng toàn bộ luồng định lượng tức thì từ máy tính hoặc điện thoại.', 'Freeze all active runs immediately from desktop or Custos Mobile.', 'Alle aktiven Läufe sofort vom Desktop oder Smartphone einfrieren.', '支持从电脑或 Custos 手机端随时一键冻结所有运行任务。'),
      },
    ],
  },
];
