import React, { useMemo, useState } from 'react';
import {
  Apple,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  HardDrive,
  Laptop,
  Monitor,
  QrCode,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { handleCardSpotlight } from '../../theme/ThemeContext';

type OsTarget = 'macos' | 'windows' | 'linux' | 'mobile';

interface PlatformDownloadsDeckProps {
  onOpenMobileGuide: () => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

function detectVisitorOs(): OsTarget {
  if (typeof navigator === 'undefined') return 'macos';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod|android/.test(ua)) return 'mobile';
  if (ua.includes('win')) return 'windows';
  if (ua.includes('linux')) return 'linux';
  return 'macos';
}

interface DownloadCardSpec {
  id: OsTarget;
  title: string;
  reqPill: string;
  subtitle: LocalizedText;
  cta: LocalizedText;
  icon: React.ReactNode;
}

const CARDS: DownloadCardSpec[] = [
  {
    id: 'macos',
    title: 'macOS',
    reqPill: 'macOS 13+ · Universal',
    subtitle: L(
      'Apple Silicon (M1–M4) & Intel',
      'Apple Silicon (M1–M4) & Intel',
      'Apple Silicon (M1–M4) & Intel',
      'Apple Silicon (M1–M4) 与 Intel'
    ),
    cta: L('Tải macOS (.dmg)', 'Download macOS (.dmg)', 'macOS laden (.dmg)', '下载 macOS (.dmg)'),
    icon: <Apple className="size-4 text-[var(--c-ink)]" aria-hidden="true" />,
  },
  {
    id: 'windows',
    title: 'Windows',
    reqPill: 'Windows 10/11 · 64-bit',
    subtitle: L(
      'Bộ cài .msi 64-bit ký số chuẩn',
      'Signed 64-bit .msi installer',
      'Signierter 64-Bit-.msi-Installer',
      '官方签名 64 位 .msi 安装程序'
    ),
    cta: L('Tải Windows (.msi)', 'Download Windows (.msi)', 'Windows laden (.msi)', '下载 Windows (.msi)'),
    icon: <Monitor className="size-4 text-[var(--c-ink)]" aria-hidden="true" />,
  },
  {
    id: 'linux',
    title: 'Linux',
    reqPill: 'Ubuntu / Fedora · x64 & ARM64',
    subtitle: L(
      '.AppImage chạy liền & gói .deb',
      'Portable .AppImage & native .deb',
      'Portables .AppImage & natives .deb',
      '免安装 .AppImage 与原生 .deb'
    ),
    cta: L('Tải Linux (.AppImage)', 'Download Linux (.AppImage)', 'Linux laden (.AppImage)', '下载 Linux (.AppImage)'),
    icon: <Laptop className="size-4 text-[var(--c-ink)]" aria-hidden="true" />,
  },
  {
    id: 'mobile',
    title: 'Custos Mobile',
    reqPill: 'iOS & Android · QR',
    subtitle: L(
      'Đồng hành từ xa qua mã QR 5 giây',
      'Remote companion via 5s QR pair',
      'Mobiler Begleiter per 5s-QR-Kopplung',
      '5 秒扫码直连的掌上远程伴侣'
    ),
    cta: L('Cách ghép đôi QR', 'How QR pairing works', 'QR-Kopplung ansehen', '查看扫码配对指南'),
    icon: <Smartphone className="size-4 text-[var(--c-ink)]" aria-hidden="true" />,
  },
];

const GITHUB_RELEASES_URL = 'https://github.com/civi0411/Custos/releases';

const RELEASE_NOTICE: LocalizedText = L(
  'Đang mở trang GitHub Releases chính thức (AGPL-3.0). Bạn cũng có thể chạy trực tiếp từ mã nguồn mở bên dưới.',
  'Opening official GitHub Releases (AGPL-3.0). You can also run directly from open source below.',
  'Offizielle GitHub Releases (AGPL-3.0) werden geöffnet. Sie können Custos auch direkt aus dem Quellcode starten.',
  '正在打开官方 GitHub Releases（AGPL-3.0）。你也可以在下方直接从开源代码启动。'
);

const DEV_UI = {
  toggle: L(
    'Chạy từ mã nguồn mở (Dành cho nhà phát triển)',
    'Run from open source (For developers)',
    'Aus dem Quellcode starten (Für Entwickler)',
    '从开源代码本地启动（开发者选项）'
  ),
  copy: L('Sao chép', 'Copy', 'Kopieren', '复制'),
  copied: L('Đã chép', 'Copied', 'Kopiert', '已复制'),
};

const SOURCE_SNIPPET = `cargo run -p custos-daemon
npm --prefix apps/desktop/ui install && npm --prefix apps/desktop/ui run dev
# CLI (45 harnesses) & Continuity capsules:
cargo run -p custos-app-cli -- start claude
cargo run -p custos-app-cli -- continuity export --help`;

const TRUST_ICONS = [
  <Clock className="size-3.5 shrink-0 text-[var(--accent-sky-text)]" aria-hidden="true" />,
  <ShieldCheck className="size-3.5 shrink-0 text-[var(--accent-mint-text)]" aria-hidden="true" />,
  <HardDrive className="size-3.5 shrink-0 text-[var(--accent-amber-text)]" aria-hidden="true" />,
];

export const PlatformDownloadsDeck: React.FC<PlatformDownloadsDeckProps> = ({
  onOpenMobileGuide,
}) => {
  const { t, locale } = useI18n();
  const detectedOs = useMemo(detectVisitorOs, []);
  const [selectedNotice, setSelectedNotice] = useState<Exclude<OsTarget, 'mobile'> | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCardAction = (id: OsTarget) => {
    if (id === 'mobile') {
      onOpenMobileGuide();
      return;
    }
    if (typeof window !== 'undefined') {
      window.open(GITHUB_RELEASES_URL, '_blank', 'noopener,noreferrer');
    }
    setSelectedNotice(id);
  };

  const copySnippet = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(SOURCE_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section aria-labelledby="downloads-heading">
      {/* Symmetric 4-Column Equal-Height OS Cards */}
      <div className="grid grid-cols-1 items-stretch gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {CARDS.map((card) => {
          const recommended = card.id === detectedOs;
          const justSelected = selectedNotice === card.id;

          return (
            <div
              key={card.id}
              onMouseMove={handleCardSpotlight}
              className={`custos-interactive-card custos-card-lift flex h-full flex-col justify-between rounded-2xl border p-4 transition ${
                recommended
                  ? 'border-[var(--accent-sky-ring)] bg-[var(--c-card)] shadow-md ring-1 ring-[var(--accent-sky-bg)]'
                  : 'custos-card'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)]">
                    {card.icon}
                  </div>
                  {recommended && (
                    <span className="accent-pill-sky rounded-full px-2 py-0.5 text-[10px] font-bold">
                      {t.downloadUi.forYourDevice}
                    </span>
                  )}
                </div>

                <h2
                  id={card.id === 'macos' ? 'downloads-heading' : undefined}
                  className="mt-3 text-base font-extrabold text-[var(--c-ink)]"
                >
                  {card.title}
                </h2>

                <span className="font-mono-soft mt-1 inline-block rounded-full border border-[var(--c-border)] bg-[var(--c-bg)] px-2 py-0 text-[10px] font-semibold text-[var(--c-muted)]">
                  {card.reqPill}
                </span>

                <p className="mt-2 text-xs leading-snug text-[var(--c-body)]">
                  {pickLocale(locale, card.subtitle)}
                </p>
              </div>

              <div className="mt-4 border-t border-[var(--c-border)] pt-3">
                <button
                  type="button"
                  onClick={() => handleCardAction(card.id)}
                  className={`w-fit max-w-full ${
                    recommended ? 'custos-btn-primary' : 'custos-btn-secondary'
                  } custos-btn-sm`}
                >
                  {justSelected ? (
                    <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : card.id === 'mobile' ? (
                    <QrCode className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{pickLocale(locale, card.cta)}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Single Clean 3-Column Trust Strip */}
      <div className="custos-card mt-3.5 grid grid-cols-1 divide-y divide-[var(--c-border)] rounded-2xl md:grid-cols-3 md:divide-x md:divide-y-0">
        {t.downloadUi.trustItems.map((item, idx) => (
          <div
            key={idx}
            className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[var(--c-ink)]"
          >
            {TRUST_ICONS[idx % TRUST_ICONS.length]}
            <span>{item}</span>
          </div>
        ))}
      </div>

      {/* Collapsible Developer Source Build Strip */}
      <div className="mt-3 text-center">
        <button
          type="button"
          aria-expanded={showSource}
          onClick={() => setShowSource((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--c-muted)] transition hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]"
        >
          <Terminal className="size-3.5" aria-hidden="true" />
          <span>{pickLocale(locale, DEV_UI.toggle)}</span>
          <ChevronDown
            className={`size-3.5 transition-transform duration-150 ${showSource ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {showSource && (
          <div className="custos-card mx-auto mt-2 flex max-w-2xl items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left">
            <pre className="font-mono-soft overflow-x-auto text-[11px] leading-relaxed text-[var(--c-ink)]">
              <code>{SOURCE_SNIPPET}</code>
            </pre>
            <button
              type="button"
              onClick={copySnippet}
              className="custos-btn-secondary custos-btn-sm shrink-0"
            >
              {copied ? (
                <Check className="size-3.5 text-[var(--accent-mint-text)]" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5 text-[var(--c-body)]" aria-hidden="true" />
              )}
              <span>{pickLocale(locale, copied ? DEV_UI.copied : DEV_UI.copy)}</span>
            </button>
          </div>
        )}
      </div>

      {selectedNotice && (
        <div className="mt-3 rounded-2xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)] px-4 py-2.5 text-center text-xs font-medium text-[var(--c-ink)]">
          {pickLocale(locale, RELEASE_NOTICE)}
        </div>
      )}
    </section>
  );
};
