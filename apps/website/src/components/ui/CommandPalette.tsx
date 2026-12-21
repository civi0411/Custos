import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Compass,
  Download,
  Globe,
  Home,
  Moon,
  Search,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type Locale, type LocalizedText } from '../../i18n/types';
import { useTheme } from '../../theme/ThemeContext';
import type { WebsiteRoute } from '../sections/Navbar';
import { getProductDocs } from '../../data/productDocsCatalog';
import { SHOWCASE_CLIPS } from '../../data/showcaseClips';
import { HUB_ADDON_ITEMS } from '../../data/hubAddons';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

interface CommandAction {
  id: string;
  label: string;
  keywords: string;
  hint: string;
  mascot?: string;
  icon?: React.ReactNode;
  run: () => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const PALETTE_UI = {
  placeholder: L(
    'Tìm 6 trang, giao diện Day / Studio, ngôn ngữ, Workbench, Bot...',
    'Search 6 pages, Day / Studio theme, language, workbenches, bots...',
    'Suche nach 6 Seiten, Day/Studio-Theme, Sprache, Workbenches, Bots...',
    '搜索 6 大页面、Day / Studio 主题、多语言、工作台或 Bot...'
  ),
  empty: L(
    'Chưa tìm thấy mục nào phù hợp.',
    'No matching items found.',
    'Keine passenden Einträge gefunden.',
    '未找到匹配项。'
  ),
  pageHint: L('Trang', 'Page', 'Seite', '页面'),
  themeHint: L('Giao diện', 'Theme', 'Theme', '外观主题'),
  activeHint: L('Đang bật', 'Active', 'Aktiv', '当前启用'),
  langHint: L('Ngôn ngữ', 'Language', 'Sprache', '语言'),
  addonHint: L('Tiện ích', 'Add-on', 'Erweiterung', '扩展组件'),
  reelHint: L('Trình diễn', 'Walkthrough', 'Rundgang', '功能演示'),
};

const LANG_OPTIONS: { code: Locale; title: string; keywords: string }[] = [
  { code: 'vi', title: 'Tiếng Việt (VI)', keywords: 'language tieng viet vietnamese vi' },
  { code: 'en', title: 'English (EN)', keywords: 'language english en' },
  { code: 'de', title: 'Deutsch (DE)', keywords: 'language deutsch german de' },
  { code: 'zh', title: '中文 (ZH)', keywords: 'language chinese zhongwen zh' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
}) => {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const { guides } = getProductDocs(locale);
    const pageHint = pickLocale(locale, PALETTE_UI.pageHint);
    const activeBadge = pickLocale(locale, PALETTE_UI.activeHint);
    const themeBadge = pickLocale(locale, PALETTE_UI.themeHint);
    const langBadge = pickLocale(locale, PALETTE_UI.langHint);
    const addonBadge = pickLocale(locale, PALETTE_UI.addonHint);
    const reelBadge = pickLocale(locale, PALETTE_UI.reelHint);

    return [
      {
        id: 'route-home',
        label: t.nav.overview,
        keywords: 'home overview trang chu tong quan uebersicht 概览',
        hint: pageHint,
        icon: <Home className="size-4 text-[var(--c-body)]" aria-hidden="true" />,
        run: () => onNavigate('home'),
      },
      {
        id: 'route-workbenches',
        label: t.nav.workbenches,
        keywords: 'workbenches copilot coding research quant chu de 工作台',
        hint: pageHint,
        icon: <Compass className="size-4 text-[var(--accent-mint-text)]" aria-hidden="true" />,
        run: () => onNavigate('workbenches'),
      },
      {
        id: 'route-bots',
        label: t.nav.bots,
        keywords: 'boss bots team mobile qr specialist 团队',
        hint: pageHint,
        icon: <Users className="size-4 text-[var(--accent-peach-text)]" aria-hidden="true" />,
        run: () => onNavigate('bots'),
      },
      {
        id: 'route-docs',
        label: t.nav.docs,
        keywords: 'docs guide manual huong dan handbuch 文档 指南',
        hint: pageHint,
        icon: <BookOpen className="size-4 text-[var(--accent-lavender-text)]" aria-hidden="true" />,
        run: () => onNavigate('docs'),
      },
      {
        id: 'route-changelog',
        label: t.nav.changelog,
        keywords: 'changelog release updates cap nhat 更新日志 版本',
        hint: pageHint,
        icon: <Sparkles className="size-4 text-[var(--accent-amber-text)]" aria-hidden="true" />,
        run: () => onNavigate('changelog'),
      },
      {
        id: 'route-download',
        label: t.nav.download,
        keywords: 'download macos windows linux mobile tai ve 下载',
        hint: pageHint,
        icon: <Download className="size-4 text-[var(--accent-sky-text)]" aria-hidden="true" />,
        run: () => onNavigate('download'),
      },
      {
        id: 'theme-day',
        label: `${themeBadge}: ${t.nav.themeDay}`,
        keywords: 'theme day light sang hell 日间 浅色',
        hint: theme === 'day' ? activeBadge : themeBadge,
        icon: <Sun className="size-4 text-[var(--c-honey)]" aria-hidden="true" />,
        run: () => setTheme('day'),
      },
      {
        id: 'theme-studio',
        label: `${themeBadge}: ${t.nav.themeStudio}`,
        keywords: 'theme studio dark graphite toi dunkel 工作室 深色',
        hint: theme === 'studio' ? activeBadge : themeBadge,
        icon: <Moon className="size-4 text-[var(--c-honey)]" aria-hidden="true" />,
        run: () => setTheme('studio'),
      },
      ...LANG_OPTIONS.map((lang) => ({
        id: `lang-${lang.code}`,
        label: `${langBadge}: ${lang.title}`,
        keywords: lang.keywords,
        hint: locale === lang.code ? activeBadge : langBadge,
        icon: <Globe className="size-4 text-[var(--accent-sky-text)]" aria-hidden="true" />,
        run: () => setLocale(lang.code),
      })),
      ...HUB_ADDON_ITEMS.map((item) => ({
        id: `hub-${item.id}`,
        label: pickLocale(locale, item.name),
        keywords: `${item.id} ${item.name.vi} ${item.name.en} ${item.name.de} ${item.name.zh}`,
        hint: addonBadge,
        mascot: item.mascot,
        run: () => onNavigate('download', item.id),
      })),
      ...SHOWCASE_CLIPS.map((clip) => ({
        id: `clip-${clip.slotId}`,
        label: pickLocale(locale, clip.title),
        keywords: `${clip.slotId} ${clip.title.vi} ${clip.title.en} ${clip.title.de} ${clip.title.zh}`,
        hint: reelBadge,
        mascot: clip.mascot,
        run: () => onNavigate(clip.targetRoute, clip.targetSub),
      })),
      ...guides.map((guide) => ({
        id: `doc-${guide.slug}`,
        label: guide.title,
        keywords: `${guide.slug} ${guide.title} ${guide.chapterTitle} ${guide.summary}`,
        hint: guide.chapterTitle,
        mascot: guide.mascot,
        run: () => onNavigate('docs', guide.slug),
      })),
    ];
  }, [locale, onNavigate, setLocale, setTheme, t, theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 22);
    return actions.filter((a) => `${a.label} ${a.hint} ${a.keywords}`.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].run();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--c-backdrop)] px-4 pt-20 backdrop-blur-xs sm:pt-24"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.nav.quickSearch}
    >
      <div
        className="custos-page-enter w-full max-w-xl overflow-hidden rounded-3xl border border-[var(--c-border)] bg-[var(--c-card)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--c-border)] bg-[var(--c-bg)] px-4 py-3.5">
          <Search className="size-4 shrink-0 text-[var(--c-muted)]" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={pickLocale(locale, PALETTE_UI.placeholder)}
            className="w-full bg-transparent text-sm text-[var(--c-ink)] placeholder-[var(--c-muted)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--c-muted)] transition hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--c-muted)]">
              {pickLocale(locale, PALETTE_UI.empty)}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left text-xs transition ${
                    selected
                      ? 'bg-[var(--c-surface)] font-semibold text-[var(--c-ink)]'
                      : 'text-[var(--c-body)] hover:bg-[var(--c-bg)] hover:text-[var(--c-ink)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    {item.mascot ? (
                      <span className="custos-mascot-well grid size-6 shrink-0 place-items-center rounded-lg p-0.5">
                        <img
                          src={item.mascot}
                          alt=""
                          width={18}
                          height={18}
                          className="h-full w-full object-contain"
                        />
                      </span>
                    ) : (
                      <span className="grid size-6 shrink-0 place-items-center">{item.icon}</span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 rounded-full border border-[var(--c-border)] bg-[var(--c-card)] px-2.5 py-0.5 text-[10px] text-[var(--c-muted)]">
                    {item.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
