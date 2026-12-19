import React, { useEffect } from 'react';
import { BookOpen, CheckCircle2, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import type { HubAddonItem } from '../../data/hubAddons';

interface PackInspectorModalProps {
  item: HubAddonItem | null;
  onClose: () => void;
  onOpenDocs: () => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const MODAL_UI = {
  highlights: L('Điểm nổi bật', 'Highlights', 'Highlights', '核心亮点'),
  safetyTitle: L('An toàn & riêng tư', 'Safety & privacy', 'Sicherheit & Datenschutz', '安全与隐私边界'),
  readGuide: L('Xem hướng dẫn', 'Read guide', 'Handbuch lesen', '查看指南'),
  openInCustos: L('Mở trong Custos', 'Open in Custos', 'In Custos öffnen', '在 Custos 中打开'),
  closeLabel: L('Đóng', 'Close', 'Schließen', '关闭'),
};

export const PackInspectorModal: React.FC<PackInspectorModalProps> = ({
  item,
  onClose,
  onOpenDocs,
}) => {
  const { t, locale } = useI18n();

  useEffect(() => {
    if (!item) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const tokens = ACCENT_TOKENS[item.accent];
  const installUri = `custos://hub/install/${item.id}`;
  const itemName = pickLocale(locale, item.name);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--c-backdrop)] p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={itemName}
    >
      <div
        className="custos-page-enter w-full max-w-lg overflow-hidden rounded-3xl border border-[var(--c-border)] bg-[var(--c-card)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex items-start justify-between gap-4 border-b border-[var(--c-border)] p-5 sm:p-6 ${tokens.softCard}`}
        >
          <div className="group flex items-center gap-3.5">
            <div className="custos-mascot-well grid size-15 shrink-0 place-items-center rounded-2xl p-2 shadow-2xs">
              <img
                src={item.mascot}
                alt={itemName}
                width={50}
                height={50}
                className="custos-mascot-wiggle h-full w-full object-contain"
              />
            </div>
            <div>
              <span
                className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${tokens.pill}`}
              >
                {item.includedByDefault
                  ? t.downloadUi.defaultBadge
                  : t.downloadUi.onDemandBadge}
              </span>
              <h3 className="mt-1.5 text-lg font-extrabold text-[var(--c-ink)] sm:text-xl">
                {itemName}
              </h3>
              <p className="text-xs font-medium text-[var(--c-body)]">
                {pickLocale(locale, item.subtitle)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={pickLocale(locale, MODAL_UI.closeLabel)}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-body)] transition hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <p className="text-sm leading-relaxed text-[var(--c-body)]">
            {pickLocale(locale, item.desc)}
          </p>

          <div>
            <h4 className="text-[11px] font-bold tracking-wide text-[var(--c-muted)] uppercase">
              {pickLocale(locale, MODAL_UI.highlights)}
            </h4>
            <ul className="mt-2 space-y-2">
              {item.adds.map((point, idx) => (
                <li
                  key={idx}
                  className="flex items-center gap-2.5 text-xs font-semibold text-[var(--c-ink)] sm:text-sm"
                >
                  <CheckCircle2
                    className={`size-4 shrink-0 ${tokens.text}`}
                    aria-hidden="true"
                  />
                  <span>{pickLocale(locale, point)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-[var(--accent-mint-border)] bg-[var(--accent-mint-bg)] p-3.5">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-[var(--accent-mint-text)]"
              aria-hidden="true"
            />
            <div>
              <div className="text-xs font-bold text-[var(--accent-mint-text)]">
                {pickLocale(locale, MODAL_UI.safetyTitle)}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--c-ink)]">
                {pickLocale(locale, item.safety)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--c-border)] pt-4">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDocs();
              }}
              className="custos-btn-secondary custos-btn-sm"
            >
              <BookOpen className="size-3.5 text-[var(--c-body)]" aria-hidden="true" />
              <span>{pickLocale(locale, MODAL_UI.readGuide)}</span>
            </button>

            <a href={installUri} className="custos-btn-primary custos-btn-sm">
              <span>{pickLocale(locale, MODAL_UI.openInCustos)}</span>
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
