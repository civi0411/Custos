import type { DeepWorkbenchEntry } from '../i18n/types';

export const WORKBENCHES_DEEP_PART2: [DeepWorkbenchEntry, DeepWorkbenchEntry] = [
  {
    id: 'research',
    mascot: '/mascots/owl-research.png',
    accent: 'lavender',
    isDefault: false,
    docSlug: 'research-guide',
    name: {
      vi: 'Research',
      en: 'Research',
      de: 'Research',
      zh: 'Research',
    },
    tagline: {
      vi: 'Đọc sâu tài liệu PDF, ghim chuẩn trang nguồn và chạy sổ tay Python',
      en: 'Source-pinned PDF reading, verified citations, and scoped Python notebooks',
      de: 'Quellengenaues PDF-Studium, geprüfte Zitate und lokale Python-Notebooks',
      zh: '逐页溯源的 PDF 研读、零臆造引文核验与本地 Python 分析笔记',
    },
    statusBadge: {
      vi: 'Tự nhận diện / Tải 1 chạm · Đối chiếu nguồn gốc chuẩn xác',
      en: 'Auto-detected / 1-click download · Verified local sources',
      de: 'Auto-Erkennung / 1-Klick-Download · Geprüfte Originalquellen',
      zh: '自动识别 / 一键下载 · 严格锚定原始文献出处',
    },
    bestFor: {
      vi: 'Tổng hợp tài liệu học thuật, kiểm chứng trích dẫn gốc và phân tích số liệu tại máy.',
      en: 'Literature reviews, technical specification audits, and reproducible local data studies.',
      de: 'Literaturrecherchen, Prüfung technischer Dossiers und reproduzierbare Datenanalysen.',
      zh: '学术文献综述、长篇技术报告核查，以及可在本地完整复现的数据探索研究。',
    },
    slides: [
      {
        slotId: 'research-citations',
        iconKey: 'book-marked',
        title: {
          vi: 'Trích dẫn trỏ thẳng trang PDF',
          en: 'Source-Pinned Citations',
          de: 'Seitengenaue Quellenzitate',
          zh: '直达原文页码的引文锚点',
        },
        summary: {
          vi: 'Nhấp vào bất kỳ nhận định nào để mở ngay đúng đoạn văn gốc trong tệp PDF.',
          en: 'Click any summarized claim to jump straight to the exact highlighted paragraph in your PDF.',
          de: 'Klicken Sie auf jede Aussage, um direkt zur markierten Originalstelle im PDF zu springen.',
          zh: '点击任意摘要论断，即可直接跳转并高亮显示原始 PDF 文献中的对应段落。',
        },
      },
      {
        slotId: 'research-notebook',
        iconKey: 'terminal',
        title: {
          vi: 'Sổ tay Python cô lập gọn sạch',
          en: 'Scoped Python Notebooks',
          de: 'Abgegrenzte Python-Notebooks',
          zh: '隔离式本地 Python 笔记本',
        },
        summary: {
          vi: 'Chạy kiểm định thống kê và vẽ biểu đồ ngay trong bài đọc, tự trả tài nguyên khi đóng.',
          en: 'Runs local charts and statistical checks inside study notes and releases memory when closed.',
          de: 'Führt Diagramme und Statistik-Checks lokal aus und gibt Ressourcen nach Abschluss sofort frei.',
          zh: '在研究笔记内直接运行统计检验与图表绘制，关闭后自动释放内存与算力租约。',
        },
      },
      {
        slotId: 'research-synthesis',
        iconKey: 'sparkles',
        title: {
          vi: 'Tổng hợp báo cáo không bịa nguồn',
          en: 'Clean Study Synthesis',
          de: 'Fundierte Studien-Synthese',
          zh: '有据可查的研究综述合成',
        },
        summary: {
          vi: 'Đúc kết hàng chục tài liệu thành báo cáo sáng rõ, tách bạch dữ kiện gốc và nhận xét.',
          en: 'Combines dozens of papers into structured briefs that separate verified facts from open questions.',
          de: 'Verbindet dutzende Dokumente zu klaren Berichten mit sauberer Trennung von Fakten und offenen Fragen.',
          zh: '将数十篇文献提炼为结构清晰的报告，严格区分已核实原文证据与待探问题。',
        },
      },
    ],
    capabilities: [
      {
        iconKey: 'book-open',
        title: {
          vi: 'Tủ tài liệu & PDF tại máy',
          en: 'Paper & PDF Collections',
          de: 'Lokale PDF- & Textsammlungen',
          zh: '本地论文与 PDF 藏书架',
        },
        desc: {
          vi: 'Sắp xếp hàng trăm bài báo và báo cáo PDF theo từng kệ chủ đề trên ổ cứng.',
          en: 'Organizes hundreds of papers, manuals, and spreadsheets neatly inside local project shelves.',
          de: 'Ordnet hunderte Fachartikel, Handbücher und Tabellen übersichtlich in lokalen Projektregalen.',
          zh: '在本地项目书架中有序管理数百篇论文、技术手册与数据表格，无需上传外网。',
        },
      },
      {
        iconKey: 'book-marked',
        title: {
          vi: 'Kiểm chứng trích dẫn gốc',
          en: 'Source-Pinned Citations',
          de: 'Quellengenaue Zitatprüfung',
          zh: '逐句溯源引文核验',
        },
        desc: {
          vi: 'Gắn số trang và trích đoạn nguyên văn cho từng luận điểm để loại bỏ lỗi suy diễn.',
          en: 'Attaches exact page numbers and verbatim quotes to every point to prevent hallucinated claims.',
          de: 'Verknüpft jede Aussage mit exakter Seitenzahl und Originalzitat gegen erfundene Behauptungen.',
          zh: '为每条结论附上精确页码与原文摘录，从源头杜绝无根据的模型臆造。',
        },
      },
      {
        iconKey: 'terminal',
        title: {
          vi: 'Sổ tay Python theo phiên',
          en: 'Scoped Python Notebooks',
          de: 'Sitzungsgebundene Notebooks',
          zh: '按会话隔离的 Python 笔记',
        },
        desc: {
          vi: 'Môi trường phân tích dữ liệu riêng cho từng đề tài kèm cơ chế tự thu hồi GPU/RAM.',
          en: 'Provides isolated data environments per study with automatic GPU and memory lease cleanup.',
          de: 'Bietet isolierte Analyseumgebungen pro Studie inklusive automatischer Speicher- und GPU-Freigabe.',
          zh: '每个课题拥有独立数据分析环境，任务结束后自动回收内存与 GPU 算力资源。',
        },
      },
      {
        iconKey: 'bookmark',
        title: {
          vi: 'Ghim đoạn trích quan trọng',
          en: 'Passage Bookmarks',
          de: 'Textstellen-Lesezeichen',
          zh: '关键段落书签摘录',
        },
        desc: {
          vi: 'Lưu nhanh bảng biểu và đoạn văn đắt giá vào thẻ ghi nhớ để đối chiếu chéo.',
          en: 'Saves key tables, figures, and paragraphs onto reusable cards for instant cross-comparison.',
          de: 'Sichert wichtige Tabellen, Abbildungen und Absätze auf Karten für schnellen Quervergleich.',
          zh: '将核心图表与关键论述一键收藏为摘要卡片，方便跨多篇文献横向比对。',
        },
      },
      {
        iconKey: 'sparkles',
        title: {
          vi: 'Tổng hợp chuyên đề mạch lạc',
          en: 'Clean Study Synthesis',
          de: 'Strukturierte Gesamtsynthese',
          zh: '结构化专题综述',
        },
        desc: {
          vi: 'Xuất bản tóm tắt Markdown sạch đẹp chỉ rõ điểm đồng thuận và điểm mâu thuẫn giữa các nguồn.',
          en: 'Produces clean Markdown briefs highlighting consensus, contradictions, and open gaps across sources.',
          de: 'Erstellt saubere Markdown-Dossiers, die Konsens, Widersprüche und Lücken klar benennen.',
          zh: '输出排版整洁的 Markdown 报告，清晰标示多方文献的共识、分歧与空白点。',
        },
      },
      {
        iconKey: 'arrow-right',
        title: {
          vi: 'Chuyển tiếp mượt sang Coding',
          en: 'Direct Handoff to Coding',
          de: 'Nahtlose Übergabe an Coding',
          zh: '一键衔接至 Coding 工作台',
        },
        desc: {
          vi: 'Gửi thẳng đặc tả hoặc công thức đã kiểm chứng sang phòng Coding để dựng thành mã nguồn.',
          en: 'Passes verified findings and formulas straight into the Coding workbench for implementation.',
          de: 'Übergibt geprüfte Erkenntnisse und Formeln direkt an die Coding-Workbench zur Umsetzung.',
          zh: '将核验完毕的算法公式或技术规范直接移交至 Coding 工作台转化为工程代码。',
        },
      },
    ],
  },
  {
    id: 'quant',
    mascot: '/mascots/owl-quant.png',
    accent: 'amber',
    isDefault: false,
    docSlug: 'quant-guide',
    name: {
      vi: 'Quant',
      en: 'Quant',
      de: 'Quant',
      zh: 'Quant',
    },
    tagline: {
      vi: 'Kiểm thử lịch sử chuẩn thời điểm, đo rủi ro quá khớp và cầu dao một chạm',
      en: 'Zero-lookahead backtests, overfit guardrails, and strict human risk gates',
      de: 'Lookahead-freie Backtests, Overfit-Schutz und strikte Risiko-Schranken',
      zh: '零前视偏差历史回测、过拟合概率护栏与一键紧急暂停开关',
    },
    statusBadge: {
      vi: 'Tự nhận diện / Tải 1 chạm · Rào chắn rủi ro cứng',
      en: 'Auto-detected / 1-click download · Hard risk guardrails',
      de: 'Auto-Erkennung / 1-Klick-Download · Harte Risikogrenzen',
      zh: '自动识别 / 一键下载 · 内置硬性风控护栏',
    },
    bestFor: {
      vi: 'Kiểm định mô hình chuỗi thời gian, đánh giá chiến lược định lượng và quản trị hạn mức.',
      en: 'Time-series modeling, disciplined strategy validation, and strictly bounded risk management.',
      de: 'Zeitreihen-Modellierung, disziplinierte Strategieprüfung und streng begrenztes Risikomanagement.',
      zh: '时间序列建模、严谨的量化策略回测验证，以及受硬性额度约束的风险管理。',
    },
    slides: [
      {
        slotId: 'quant-alpha-studio',
        iconKey: 'sparkles',
        title: {
          vi: 'Alpha Studio · Quét nhân tố IC/IR',
          en: 'Alpha Studio · IC/IR Factor Scan',
          de: 'Alpha Studio · IC/IR-Faktor-Scan',
          zh: 'Alpha Studio · IC/IR 因子筛选',
        },
        summary: {
          vi: 'Khám phá công thức alpha và lọc nhiễu bằng kiểm định BH-FDR trước khi chạy backtest.',
          en: 'Screens candidate alpha formulas with IC, Information Ratio, and BH-FDR before backtesting.',
          de: 'Prüft Alpha-Formeln per IC, Information Ratio und BH-FDR vor dem eigentlichen Backtest.',
          zh: '在正式回测前通过 IC、信息比率（IR）与 BH-FDR 检验剔除伪因子。',
        },
      },
      {
        slotId: 'quant-backtest',
        iconKey: 'line-chart',
        title: {
          vi: 'Kiểm thử chống nhìn trước dữ liệu',
          en: 'Zero-Lookahead Backtests',
          de: 'Lookahead-freie Backtests',
          zh: '零前视偏差历史回测',
        },
        summary: {
          vi: 'Khóa chặt mốc thời gian dữ liệu từng bước để kết quả mô phỏng trung thực tuyệt đối.',
          en: 'Enforces strict point-in-time data snapshots so historical simulations stay free of future leakage.',
          de: 'Erzwingt exakte Point-in-Time-Datenstände, damit Simulationen frei von Zukunftslecks bleiben.',
          zh: '严格锁定逐时刻历史数据快照，从底层杜绝未来函数泄漏导致的虚高回测。',
        },
      },
      {
        slotId: 'quant-risk-pbo',
        iconKey: 'shield-alert',
        title: {
          vi: 'Đo xác suất quá khớp & sụt giảm',
          en: 'Overfit & PBO Guardrails',
          de: 'Overfit- & PBO-Schutzschranken',
          zh: '过拟合概率与回撤护栏',
        },
        summary: {
          vi: 'Tự động tính chỉ số PBO và mức sụt giảm tối đa trước khi chiến lược xin phê duyệt.',
          en: 'Scores Probability of Backtest Overfitting and tail drawdowns automatically before promotion.',
          de: 'Berechnet Overfitting-Wahrscheinlichkeit und maximale Drawdowns automatisch vor jeder Freigabe.',
          zh: '在策略申请晋级前自动核算回测过拟合概率（PBO）与极端尾部最大回撤。',
        },
      },
      {
        slotId: 'quant-killswitch',
        iconKey: 'power',
        title: {
          vi: 'Hạn mức cứng & Cầu dao 1 chạm',
          en: 'Risk Caps & 1-Tap Pause',
          de: 'Risikolimits & 1-Klick-Stopp',
          zh: '硬性额度上限与一键熔断',
        },
        summary: {
          vi: 'Giữ trần rủi ro độc lập với AI kèm nút tạm dừng tức thì trên máy tính và điện thoại.',
          en: 'Enforces deterministic exposure caps with an instant pause switch on desktop and mobile.',
          de: 'Setzt feste Positionslimits durch — inklusive sofortigem Stoppschalter am Desktop und Smartphone.',
          zh: '独立于模型之外强制执行仓位与风险上限，在桌面端与手机端均配有一键暂停开关。',
        },
      },
    ],
    capabilities: [
      {
        iconKey: 'line-chart',
        title: {
          vi: 'Kiểm thử chuẩn thời điểm',
          en: 'Zero-Lookahead Backtests',
          de: 'Point-in-Time-Backtests',
          zh: '时点对齐无偏回测',
        },
        desc: {
          vi: 'Mô phỏng khớp lệnh kèm phí trượt giá thực tế mà không rò rỉ dữ liệu tương lai.',
          en: 'Simulates realistic fees and slippage across point-in-time bars with zero future data leakage.',
          de: 'Simuliert Gebühren und Slippage auf exakten Zeitstempeln ohne schleichende Zukunftsdaten.',
          zh: '在严格对齐时点的行情上计入真实手续费与滑点，彻底消除未来数据泄漏。',
        },
      },
      {
        iconKey: 'shield-alert',
        title: {
          vi: 'Rào chắn chống quá khớp PBO',
          en: 'Overfit & PBO Guardrails',
          de: 'Overfit- & PBO-Prüfung',
          zh: '过拟合与 PBO 检验',
        },
        desc: {
          vi: 'Cảnh báo sớm các bộ tham số tối ưu ảo nhờ kiểm định chéo nhiều lát cắt thời gian.',
          en: 'Flags fragile curve-fitted parameters early through combinatorial cross-validation diagnostics.',
          de: 'Erkennt überangepasste Parameter frühzeitig durch kombinatorische Kreuzvalidierung über Zeiträume.',
          zh: '通过组合交叉验证诊断提前识别脆弱的参数拟合，筛除虚假繁荣的策略变体。',
        },
      },
      {
        iconKey: 'bar-chart',
        title: {
          vi: 'Báo cáo Tearsheet trực quan',
          en: 'Visual Tearsheets',
          de: 'Übersichtliche Tearsheets',
          zh: '可视化绩效诊断报告',
        },
        desc: {
          vi: 'Tổng hợp đường cong vốn, tỷ lệ Sharpe và biểu đồ sụt giảm trên một trang sáng rõ.',
          en: 'Renders crisp equity curves, rolling Sharpe ratios, and underwater drawdown charts in one view.',
          de: 'Zeigt Kapitalverlauf, rollierende Sharpe-Werte und Drawdown-Kurven auf einer klaren Übersichtsseite.',
          zh: '在一页清爽视图中呈现净值曲线、滚动夏普比率与水下回撤分布图表。',
        },
      },
      {
        iconKey: 'check-shield',
        title: {
          vi: 'Cổng duyệt mô phỏng Paper',
          en: 'Paper Approval Gate',
          de: 'Paper-Trading-Freigabeschranke',
          zh: '模拟盘准入审批门禁',
        },
        desc: {
          vi: 'Bắt buộc chạy thử nghiệm giả lập và có chữ ký duyệt của bạn trước khi nâng cấp độ.',
          en: 'Requires clean paper-run verification and explicit human sign-off before any live promotion.',
          de: 'Verlangt erfolgreiche Paper-Läufe und Ihre ausdrückliche Freigabe vor jedem Stufenwechsel.',
          zh: '任何策略晋级前均须先完成模拟盘验证，并经由您本人明确审批放行。',
        },
      },
      {
        iconKey: 'sliders',
        title: {
          vi: 'Trần vị thế & hạn mức lỗ',
          en: 'Position & Risk Caps',
          de: 'Positions- & Verlustlimits',
          zh: '仓位与日内风险上限',
        },
        desc: {
          vi: 'Khóa cứng quy mô lệnh tối đa và ngưỡng dừng lỗ ngày bằng quy tắc hệ thống cố định.',
          en: 'Locks maximum order size and daily drawdown thresholds inside deterministic system rules.',
          de: 'Verankert maximale Auftragsgrößen und Tagesverlustgrenzen fest in deterministischen Systemregeln.',
          zh: '通过确定性系统规则锁定单笔最大规模与单日回撤红线，任何助手均无法越权绕过。',
        },
      },
      {
        iconKey: 'power',
        title: {
          vi: 'Cầu dao tạm dừng 1 chạm',
          en: '1-Tap Pause Switch',
          de: '1-Klick-Pause-Schalter',
          zh: '一键全局暂停开关',
        },
        desc: {
          vi: 'Đóng băng ngay mọi tiến trình tự động từ thanh công cụ máy tính hoặc ứng dụng Mobile.',
          en: 'Freezes active automation immediately from your desktop header or paired Custos Mobile phone.',
          de: 'Friert laufende Automatisierungen sofort über die Kopfzeile oder per Custos Mobile ein.',
          zh: '无论是桌面端顶栏还是已配对的手机端，轻点一下即可立即冻结所有自动化运行。',
        },
      },
    ],
  },
];
