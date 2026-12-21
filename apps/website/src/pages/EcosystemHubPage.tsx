import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, Search, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n/context';
import { pickLocale, type LocalizedText } from '../i18n/types';
import { type HubItemCategory } from '../data/topicCatalog';
import { HUB_ADDON_ITEMS, type HubAddonItem } from '../data/hubAddons';
import { PlatformDownloadsDeck } from '../components/hub/PlatformDownloadsDeck';
import { PackInspectorModal } from '../components/hub/PackInspectorModal';
import type { WebsiteRoute } from '../components/sections/Navbar';
import { handleCardSpotlight } from '../theme/ThemeContext';

interface EcosystemHubPageProps {
  initialItemId?: string;
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const CATEGORY_TABS: { id: 'all' | HubItemCategory; label: LocalizedText }[] = [
  { id: 'all', label: L('Tất cả', 'All', 'Alle', '全部') },
  { id: 'workbench', label: L('Workbenches', 'Workbenches', 'Workbenches', '专业工作台') },
  { id: 'bot', label: L('Mẫu Specialist Bots', 'Bot Templates', 'Bot-Vorlagen', '专业 Bot 模板') },
  {
    id: 'connection',
    label: L('Kết nối AI & Công cụ', 'AI & Connections', 'KI & Verbindungen', 'AI 与工具连接'),
  },
];

const EMPTY_UI = {
  noMatch: L(
    'Chưa tìm thấy mục nào khớp từ khóa hiện tại.',
    'No items match your current search.',
    'Keine Einträge für diese Suche gefunden.',
    '当前搜索条件下暂无匹配项。'
  ),
  reset: L('Đặt lại bộ lọc', 'Reset filters', 'Filter zurücksetzen', '重置筛选'),
};

export const EcosystemHubPage: React.FC<EcosystemHubPageProps> = ({
  initialItemId,
  onNavigate,
}) => {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<'all' | HubItemCategory>('all');
  const [query, setQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<HubAddonItem | null>(null);

  useEffect(() => {
    if (!initialItemId) return;
    const found = HUB_ADDON_ITEMS.find((it) => it.id === initialItemId);
    if (found) setSelectedItem(found);
  }, [initialItemId]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HUB_ADDON_ITEMS.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      const haystack = [
        item.id,
        pickLocale(locale, item.name),
        pickLocale(locale, item.subtitle),
        pickLocale(locale, item.desc),
        item.name.en,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [category, locale, query]);

  const countForCategory = (cat: 'all' | HubItemCategory) =>
    cat === 'all'
      ? HUB_ADDON_ITEMS.length
      : HUB_ADDON_ITEMS.filter((it) => it.category === cat).length;

  return (
    <div className="custos-page-enter py-7 sm:py-9">
      <div className="mx-auto max-w-7xl space-y-9 px-4 sm:px-6">
        {/* Section A: Compact 4-Column OS Downloads */}
        <div>
          <div className="mx-auto mb-5 max-w-2xl text-center">
            <span className="accent-pill-mint inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
              <Download className="size-3" aria-hidden="true" />
              <span>{t.downloadUi.kicker}</span>
            </span>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
              {t.downloadUi.heading}
            </h1>
          </div>

          <PlatformDownloadsDeck
            onOpenMobileGuide={() => onNavigate('docs', 'pair-your-phone')}
          />
        </div>

        {/* Section B: Visual App-Store Catalog (Click Any Tile for Full Inspector) */}
        <section
          className="border-t border-[var(--c-border)] pt-8"
          aria-labelledby="hub-catalog-heading"
        >
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
            <div>
              <span className="accent-pill-amber inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                <Sparkles className="size-3" aria-hidden="true" />
                <span>{t.downloadUi.addonsKicker}</span>
              </span>
              <h2
                id="hub-catalog-heading"
                className="mt-2 text-xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-2xl"
              >
                {t.downloadUi.addonsHeading}
              </h2>
            </div>

            <div className="relative w-full lg:w-64">
              <Search
                className="pointer-events-none absolute top-2 left-3 size-3.5 text-[var(--c-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={t.downloadUi.searchPlaceholder}
                placeholder={t.downloadUi.searchPlaceholder}
                className="h-7.5 w-full rounded-full border border-[var(--c-border)] bg-[var(--c-card)] pr-3 pl-8.5 text-xs text-[var(--c-ink)] placeholder-[var(--c-muted)] shadow-2xs outline-none focus:border-[var(--accent-sky-text)]"
              />
            </div>
          </div>

          <div
            className="mt-4 flex flex-wrap gap-1.5"
            role="tablist"
            aria-label={t.downloadUi.addonsKicker}
          >
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(tab.id)}
                  className={
                    active
                      ? 'custos-btn-primary custos-btn-sm'
                      : 'custos-btn-secondary custos-btn-sm'
                  }
                >
                  <span>{pickLocale(locale, tab.label)}</span>
                  <span
                    className={`font-mono-soft rounded-full px-1.5 py-0 text-[10px] ${
                      active
                        ? 'bg-[var(--c-btn-fg)]/20 text-[var(--c-btn-fg)]'
                        : 'bg-[var(--c-surface)] text-[var(--c-body)]'
                    }`}
                  >
                    {countForCategory(tab.id)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Visual Whole-Card Clickable Tiles */}
          {visibleItems.length === 0 ? (
            <div className="custos-card mt-5 rounded-2xl p-8 text-center">
              <p className="text-xs font-semibold text-[var(--c-body)] sm:text-sm">
                {pickLocale(locale, EMPTY_UI.noMatch)}
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory('all');
                  setQuery('');
                }}
                className="custos-btn-secondary custos-btn-sm mt-3.5"
              >
                {pickLocale(locale, EMPTY_UI.reset)}
              </button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleItems.map((item) => {
                const itemName = pickLocale(locale, item.name);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseMove={handleCardSpotlight}
                    onClick={() => setSelectedItem(item)}
                    className="custos-card custos-interactive-card custos-card-lift group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl p-3.5 text-left"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="custos-mascot-well grid size-11 shrink-0 place-items-center rounded-xl p-1.5 shadow-2xs">
                        <img
                          src={item.mascot}
                          alt={itemName}
                          width={34}
                          height={34}
                          className="custos-mascot-wiggle h-full w-full object-contain"
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-[var(--c-ink)]">
                            {itemName}
                          </span>
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0 text-[9px] font-bold ${
                              item.includedByDefault
                                ? 'accent-pill-mint'
                                : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]'
                            }`}
                          >
                            {item.includedByDefault
                              ? t.downloadUi.defaultBadge
                              : t.downloadUi.onDemandBadge}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--c-muted)]">
                          {pickLocale(locale, item.subtitle)}
                        </p>
                      </div>
                    </div>

                    <ArrowRight
                      className="size-4 shrink-0 text-[var(--c-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--c-ink)]"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <PackInspectorModal
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        onOpenDocs={() => onNavigate('docs', selectedItem?.docSlug)}
      />
    </div>
  );
};
