import React, { useState } from 'react';
import {
  BellOff,
  CheckCircle2,
  Command,
  Cpu,
  FileSearch,
  FileText,
  FolderKanban,
  Inbox,
  MessageSquare,
  QrCode,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import type { MascotAccent } from '../../data/productDocsTypes';
import type { ShowcaseSlotId } from '../../data/showcaseClips';
import { handleCardSpotlight } from '../../theme/ThemeContext';
import { LoopingClipStage } from '../showcase/LoopingClipStage';
import { Reveal } from '../ui/Reveal';

type RoomId = 'work' | 'team' | 'supervision' | 'command' | 'setup';

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

interface RoomChip {
  icon: React.ReactNode;
  text: LocalizedText;
}

interface RoomStory {
  id: RoomId;
  step: string;
  mascot: string;
  accent: MascotAccent;
  clipSlot: ShowcaseSlotId;
  tab: LocalizedText;
  badge: LocalizedText;
  title: LocalizedText;
  desc: LocalizedText;
  chips: [RoomChip, RoomChip, RoomChip];
}

const ROOMS: RoomStory[] = [
  {
    id: 'work',
    step: '01',
    mascot: '/mascots/snowy-owl.webp',
    accent: 'sky',
    clipSlot: 'room-work',
    tab: L('Làm việc', 'Work', 'Arbeit', '工作室'),
    badge: L('01 · Phòng Làm việc', '01 · Work Room', '01 · Arbeitsraum', '01 · 专注工作室'),
    title: L(
      'Góc đọc, viết và hoàn thiện sản phẩm',
      'Calm canvas for reading & crafting',
      'Ruhige Arbeitsfläche zum Lesen & Gestalten',
      '阅读、撰写与打磨作品的静谧空间'
    ),
    desc: L(
      'Màn hình thoáng rộng để tập trung vào tài liệu và dự án, không bị khung chat che lấp.',
      'Keep documents and drafts wide open without noisy chat sidebars crowding your view.',
      'Dokumente und Entwürfe weit geöffnet halten – ganz ohne überladene Chat-Leisten.',
      '宽敞展开文档与项目草稿，不被喧闹的聊天侧栏挤压视线。'
    ),
    chips: [
      {
        icon: <FileText className="size-3.5" aria-hidden="true" />,
        text: L(
          'Khung soạn thảo thoáng rộng',
          'Distraction-free document canvas',
          'Ablenkungsfreie Dokumentfläche',
          '无干扰宽幅文档画布'
        ),
      },
      {
        icon: <Sparkles className="size-3.5" aria-hidden="true" />,
        text: L(
          'So sánh bản sửa trực quan',
          'Side-by-side draft edits',
          'Direkter Entwurfsvergleich',
          '直观并排对比修改草稿'
        ),
      },
      {
        icon: <BellOff className="size-3.5" aria-hidden="true" />,
        text: L(
          'Không thông báo làm giật mình',
          'Zero pop-up chat noise',
          'Null störende Pop-up-Meldungen',
          '零突发弹窗打断思路'
        ),
      },
    ],
  },
  {
    id: 'team',
    step: '02',
    mascot: '/mascots/red-panda.webp',
    accent: 'peach',
    clipSlot: 'room-team',
    tab: L('Đội ngũ', 'Team', 'Team', '团队室'),
    badge: L('02 · Phòng Đội ngũ', '02 · Team Room', '02 · Teamraum', '02 · 协同团队室'),
    title: L(
      'Nhắn việc tự nhiên cùng Boss & Bots',
      'Natural delegation with Boss & Bots',
      'Natürliche Delegation mit Boss & Bots',
      '用日常语言向 Boss 与专业 Bot 委派任务'
    ),
    desc: L(
      'Giao mục tiêu cho Snowy Owl Boss hoặc gọi đúng Specialist Bot bạn tạo vào từng chủ đề.',
      'Brief Snowy Owl Boss or invite specialist Bots into clean, topic-pinned threads.',
      'Snowy Owl Boss einweisen oder Spezial-Bots gezielt in Themen-Threads rufen.',
      '向雪鸮 Boss 交代目标，或按主题邀请对应的专业 Bot 有序协作。'
    ),
    chips: [
      {
        icon: <MessageSquare className="size-3.5" aria-hidden="true" />,
        text: L(
          'Giao việc bằng lời đời thường',
          'Delegate in plain language',
          'Aufgaben in Alltagssprache übergeben',
          '自然语言交代目标即可开动'
        ),
      },
      {
        icon: <FolderKanban className="size-3.5" aria-hidden="true" />,
        text: L(
          'Tách luồng theo từng chủ đề',
          'Threads pinned per topic',
          'Sauber nach Themen getrennte Threads',
          '按项目主题清晰分流上下文'
        ),
      },
      {
        icon: <Users className="size-3.5" aria-hidden="true" />,
        text: L(
          'Trợ lý trao đổi theo lượt trật tự',
          'Turn-by-turn helper etiquette',
          'Geordnete Zusammenarbeit ohne Schleifen',
          '受控轮次交接，绝不混乱刷屏'
        ),
      },
    ],
  },
  {
    id: 'supervision',
    step: '03',
    mascot: '/mascots/sage-owl.webp',
    accent: 'mint',
    clipSlot: 'room-supervision',
    tab: L('Giám sát', 'Supervision', 'Aufsicht', '督导室'),
    badge: L('03 · Phòng Giám sát', '03 · Supervision Room', '03 · Aufsichtsraum', '03 · 全局督导室'),
    title: L(
      'Nắm tiến độ và duyệt việc 1 chạm',
      'At-a-glance progress & 1-click approval',
      'Fortschritt im Blick & 1-Klick-Freigabe',
      '全局进度一目了然，关键节点一键签批'
    ),
    desc: L(
      'Biết ngay việc nào đang chạy, việc nào đã xong và mục nào đang chờ bạn cho phép.',
      'See active runs, completed drafts, and polite permission requests in one calm view.',
      'Aktive Läufe, fertige Entwürfe und Freigabekarten ruhig an einem Ort prüfen.',
      '在同一视图内清晰查看运行中任务、已就绪草稿与待批准请求。'
    ),
    chips: [
      {
        icon: <Inbox className="size-3.5" aria-hidden="true" />,
        text: L(
          'Hộp chờ xin phép tập trung',
          'Unified approval inbox',
          'Zentraler Freigabe-Posteingang',
          '统一汇总的待审批收件箱'
        ),
      },
      {
        icon: <FileSearch className="size-3.5" aria-hidden="true" />,
        text: L(
          'Chỉ rõ tệp sắp chạm tới',
          'Clear file-touch preview',
          'Klare Vorschau betroffener Dateien',
          '提前列明将触及的具体文件'
        ),
      },
      {
        icon: <CheckCircle2 className="size-3.5" aria-hidden="true" />,
        text: L(
          'Duyệt hoặc tạm dừng tức thì',
          '1-click approve or pause',
          'Sofort per Klick freigeben oder pausieren',
          '一键批准放行或随时暂停'
        ),
      },
    ],
  },
  {
    id: 'command',
    step: '04',
    mascot: '/mascots/custos-owl.png',
    accent: 'lavender',
    clipSlot: 'studio-command-palette',
    tab: L('Lệnh ⌘K', 'Cmd ⌘K', '⌘K Zentrale', '命令 ⌘K'),
    badge: L('04 · Trung tâm lệnh ⌘K', '04 · ⌘K Command Center', '04 · ⌘K Befehlszentrale', '04 · ⌘K 命令中心'),
    title: L(
      'Nhảy tức thì tới mọi Workbench & hộp duyệt',
      'Jump straight to any workbench or inbox',
      'Direkt zu jeder Workbench oder Freigabe springen',
      '键盘一键直达任意工作台与审批箱'
    ),
    desc: L(
      'Nhấn ⌘K để đổi Workbench, mở Action Inbox, gọi Boss hoặc chuyển nhánh dự án chỉ trong một nhịp phím.',
      'Press ⌘K to switch workbenches, open the Action Inbox, summon Boss, or jump workspaces.',
      'Mit ⌘K blitzschnell Workbenches wechseln, den Posteingang öffnen oder Boss rufen.',
      '按下 ⌘K 即可瞬间切换工作台、打开操作收件箱、召唤 Boss 或切换工作区。'
    ),
    chips: [
      {
        icon: <Command className="size-3.5" aria-hidden="true" />,
        text: L('Phím tắt toàn cục ⌘K & ⌥1–4', 'Global ⌘K & ⌥1–4 shortcuts', 'Globale ⌘K- & ⌥1–4-Kürzel', '全局 ⌘K 与 ⌥1–4 快捷键'),
      },
      {
        icon: <Inbox className="size-3.5" aria-hidden="true" />,
        text: L('Bật nhanh Action Inbox bên phải', 'Toggle Right Action Inbox', 'Aktions-Posteingang einblenden', '快速展开右侧操作收件箱'),
      },
      {
        icon: <Sparkles className="size-3.5" aria-hidden="true" />,
        text: L('Gọi Boss nhận ngữ cảnh tức thì', 'Hand active workspace to Boss', 'Aktiven Workspace an Boss geben', '一键将当前工作区交给 Boss'),
      },
    ],
  },
  {
    id: 'setup',
    step: '05',
    mascot: '/mascots/owl-copilot.png',
    accent: 'amber',
    clipSlot: 'setup-hibernation-ai',
    tab: L('Kết nối', 'Setup Hub', 'Setup-Hub', '配置中心'),
    badge: L('05 · Trung tâm Kết nối', '05 · Setup & Connections', '05 · Setup & Verbindungen', '05 · 配置与连接中心'),
    title: L(
      'Ngủ đông 0% CPU, nối AI, MCP & ghép đôi QR',
      'Hibernation profiles, AI, MCP & QR pairing',
      'Ruhemodus-Profile, KI, MCP & QR-Kopplung',
      '休眠档位、多款 AI、MCP 与手机扫码'
    ),
    desc: L(
      'Bật tắt từng Workbench theo hồ sơ, kết nối Claude/OpenAI/Gemini/Ollama, MCP và mã QR Mobile tại một chỗ.',
      'Switch hibernation profiles, connect cloud or offline Ollama models, manage MCP, and pair Mobile.',
      'Workbenches nach Bedarf aktivieren, KI & MCP anbinden und Mobile direkt per QR koppeln.',
      '按需启停四大工作台、接入云端或本地 Ollama 模型、管理 MCP 并扫码配对手机。'
    ),
    chips: [
      {
        icon: <Cpu className="size-3.5" aria-hidden="true" />,
        text: L('Hồ sơ Minimal / Developer / Full', 'Minimal / Developer / Full profiles', 'Minimal-, Dev- & Voll-Profile', '极简 / 开发 / 全能三档休眠'),
      },
      {
        icon: <SlidersHorizontal className="size-3.5" aria-hidden="true" />,
        text: L('Quản lý AI Models & Tools MCP', 'AI Models, GitHub & MCP tools', 'KI-Modelle, GitHub & MCP-Tools', '统一管理 AI 模型、GitHub 与 MCP'),
      },
      {
        icon: <QrCode className="size-3.5" aria-hidden="true" />,
        text: L('Ghép đôi Custos Mobile 5 giây', '5-second Mobile QR pairing', '5-Sekunden-Mobile-QR-Kopplung', '5 秒扫码直连 Custos 手机端'),
      },
    ],
  },
];

export const RoomsSection: React.FC = () => {
  const { t, locale } = useI18n();
  const [activeId, setActiveId] = useState<RoomId>('work');
  const [paused, setPaused] = useState(false);

  const activeIdx = Math.max(
    0,
    ROOMS.findIndex((r) => r.id === activeId)
  );
  const current = ROOMS[activeIdx] ?? ROOMS[0];
  const tokens = ACCENT_TOKENS[current.accent];

  const selectRoom = (nextId: RoomId) => {
    setActiveId(nextId);
  };
  const stepRoom = (delta: number) => {
    const next = ROOMS[(activeIdx + delta + ROOMS.length) % ROOMS.length];
    if (next) selectRoom(next.id);
  };

  return (
    <section id="rooms" className="scroll-mt-20 py-12 sm:py-16">
      <div
        className="mx-auto max-w-7xl px-4 sm:px-6"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div className="custos-divider mb-12" aria-hidden="true" />
        <Reveal className="mx-auto max-w-2xl text-center">
          <span className="accent-pill-sky inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
            {t.overviewSections.roomsKicker}
          </span>
          <h2 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {t.overviewSections.roomsHeading}
          </h2>
          <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
            {t.overviewSections.roomsSubheading}
          </p>
        </Reveal>

        {/* Compact Symmetric 5-Pill Room & Studio Switcher */}
        <Reveal delay={70}>
          <div
            className="mx-auto mt-6 flex max-w-3xl flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-[var(--c-border-frame)] bg-[var(--c-surface)]/80 p-1.5 sm:rounded-full"
            role="tablist"
            aria-label={t.overviewSections.roomsKicker}
          >
            {ROOMS.map((room) => {
              const selected = room.id === activeId;
              const tabLabel = pickLocale(locale, room.tab);
              return (
                <button
                  key={room.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => selectRoom(room.id)}
                  className={`group relative flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition sm:text-xs ${
                    selected
                      ? 'border-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-ink)] shadow-2xs'
                      : 'border-transparent text-[var(--c-body)] hover:bg-[var(--c-card)]/60 hover:text-[var(--c-ink)]'
                  }`}
                >
                  <span className="custos-mascot-well grid size-5 shrink-0 place-items-center rounded-full p-0.5">
                    <img
                      src={room.mascot}
                      alt=""
                      width={16}
                      height={16}
                      className="custos-mascot-wiggle h-full w-full object-contain"
                    />
                  </span>
                  <span className="truncate">
                    <span className="font-mono-soft mr-1 text-[10px] opacity-70">
                      {room.step}
                    </span>
                    {tabLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </Reveal>

        {/* Wide 16:10 Stage LEFT (8-col) + Concise Visual Card RIGHT (4-col) */}
        <Reveal delay={120} className="mt-6 grid items-stretch gap-5 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <LoopingClipStage
              slotId={current.clipSlot}
              autoAdvance={!paused}
              onCycleComplete={() => stepRoom(1)}
              onPrev={() => stepRoom(-1)}
              onNext={() => stepRoom(1)}
            />
          </div>

          <div
            onMouseMove={handleCardSpotlight}
            className="custos-card custos-interactive-card custos-card-lift group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl p-5 pt-5.5 lg:col-span-4"
          >
            <span
              className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-85 ${tokens.bar}`}
              aria-hidden="true"
            />
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="custos-mascot-well grid size-10 shrink-0 place-items-center rounded-full p-1.5">
                    <img
                      src={current.mascot}
                      alt={pickLocale(locale, current.tab)}
                      width={32}
                      height={32}
                      className="custos-mascot-wiggle h-full w-full object-contain"
                    />
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tokens.pill}`}>
                    {pickLocale(locale, current.badge)}
                  </span>
                </div>
                <span className="font-mono-soft text-[11px] font-semibold text-[var(--c-muted)]">
                  {current.step}/0{ROOMS.length}
                </span>
              </div>

              <h3 className="mt-4 text-lg leading-snug font-extrabold text-[var(--c-ink)]">
                {pickLocale(locale, current.title)}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-[13px]">
                {pickLocale(locale, current.desc)}
              </p>
            </div>

            <div className="mt-4 grid gap-2 border-t border-[var(--c-border)] pt-4">
              {current.chips.map((chip, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-stage)] px-3 py-2 text-xs font-semibold text-[var(--c-ink)]"
                >
                  <span className={tokens.text}>{chip.icon}</span>
                  <span>{pickLocale(locale, chip.text)}</span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
