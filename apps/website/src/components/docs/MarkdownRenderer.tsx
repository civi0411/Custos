import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Info,
  Lightbulb,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';

export interface MarkdownRendererProps {
  content: string;
  onSelectSlug?: (slug: string) => void;
}

/** Matches `productDocsCatalog.ts` TOC heading ID generator 1:1 */
function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9\u00C0-\u024F\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function extractInternalDocSlug(href: string): string | null {
  const trimmed = href.trim();
  if (/^#\/?docs\//i.test(trimmed)) {
    const slug = trimmed.replace(/^#\/?docs\//i, '').split(/[?#]/)[0];
    return slug || null;
  }
  if (/^(https?:|mailto:|custos:|#)/i.test(trimmed)) return null;
  const [pathPart] = trimmed.split('#');
  const clean = pathPart.replace(/^(\.\/|\.\.\/)+/, '').replace(/\.md$/i, '');
  const stem = clean.split('/').pop() ?? '';
  return stem ? stem.toLowerCase() : null;
}

function renderInline(
  text: string,
  onSelectSlug?: (slug: string) => void
): React.ReactNode[] {
  const cleaned = text.replace(/<br\s*\/?>/gi, ' ');
  const tokens: React.ReactNode[] = [];
  const regex = /(\[(?:`[^`]+`|[^\]]+)\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > last) {
      tokens.push(cleaned.slice(last, match.index));
    }
    const token = match[0];
    const linkMatch = /^\[((?:`[^`]+`|[^\]]+))\]\(([^)]+)\)$/.exec(token);

    if (linkMatch) {
      const rawLabel = linkMatch[1];
      const rawHref = linkMatch[2].trim();
      const docSlug = extractInternalDocSlug(rawHref);
      const isExternal = /^https?:\/\//i.test(rawHref);
      const finalHref = docSlug ? `#/docs/${docSlug}` : rawHref;
      const labelNode =
        rawLabel.startsWith('`') && rawLabel.endsWith('`') ? (
          <code className="font-mono-soft rounded-md border border-[var(--accent-sky-border)] bg-[var(--accent-sky-bg)] px-1.5 py-0.5 text-[0.86em] font-medium text-[var(--accent-sky-text)]">
            {rawLabel.slice(1, -1)}
          </code>
        ) : (
          rawLabel
        );

      tokens.push(
        <a
          key={key++}
          href={finalHref}
          target={isExternal ? '_blank' : undefined}
          rel={isExternal ? 'noreferrer' : undefined}
          onClick={
            docSlug && onSelectSlug
              ? (e) => {
                  e.preventDefault();
                  onSelectSlug(docSlug);
                }
              : undefined
          }
          className="font-semibold text-[var(--accent-sky-text)] underline decoration-[var(--accent-sky-border)] decoration-2 underline-offset-3 transition hover:decoration-[var(--accent-sky-text)]"
        >
          {labelNode}
        </a>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="font-mono-soft rounded-md border border-[var(--c-border)] bg-[var(--c-surface)] px-1.5 py-0.5 text-[0.86em] font-medium text-[var(--c-ink)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-bold text-[var(--c-ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic text-[var(--c-ink)]">
          {token.slice(1, -1)}
        </em>
      );
    }
    last = regex.lastIndex;
  }

  if (last < cleaned.length) {
    tokens.push(cleaned.slice(last));
  }
  return tokens;
}

const WarmCodeSnippet: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="my-5 overflow-hidden rounded-2xl border border-[var(--c-border)] bg-[var(--c-stage)]">
      <div className="flex items-center justify-between border-b border-[var(--c-border)] bg-[var(--c-surface)] px-4 py-2">
        <span className="font-mono-soft text-[11px] font-semibold text-[var(--c-muted)]">
          {lang || 'snippet'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--c-border)] bg-[var(--c-card)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--c-body)] transition hover:bg-[var(--c-bg)] hover:text-[var(--c-ink)]"
        >
          {copied ? (
            <Check className="size-3 text-[var(--accent-mint-text)]" />
          ) : (
            <Copy className="size-3" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="font-mono-soft overflow-x-auto p-4 text-xs leading-relaxed text-[var(--c-ink)]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

type AlertKind = 'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION';

const ALERT_STYLES: Record<
  AlertKind,
  { box: string; badge: string; labelViEn: string; icon: React.ReactNode }
> = {
  NOTE: {
    box: 'border-[var(--accent-sky-border)] bg-[var(--accent-sky-bg)]',
    badge: 'text-[var(--accent-sky-text)]',
    labelViEn: 'NOTE',
    icon: <Info className="size-4 text-[var(--accent-sky-text)]" aria-hidden="true" />,
  },
  TIP: {
    box: 'border-[var(--accent-mint-border)] bg-[var(--accent-mint-bg)]',
    badge: 'text-[var(--accent-mint-text)]',
    labelViEn: 'TIP',
    icon: <Lightbulb className="size-4 text-[var(--accent-mint-text)]" aria-hidden="true" />,
  },
  IMPORTANT: {
    box: 'border-[var(--accent-lavender-border)] bg-[var(--accent-lavender-bg)]',
    badge: 'text-[var(--accent-lavender-text)]',
    labelViEn: 'IMPORTANT',
    icon: <Sparkles className="size-4 text-[var(--accent-lavender-text)]" aria-hidden="true" />,
  },
  WARNING: {
    box: 'border-[var(--accent-amber-border)] bg-[var(--accent-amber-bg)]',
    badge: 'text-[var(--accent-amber-text)]',
    labelViEn: 'WARNING',
    icon: <AlertTriangle className="size-4 text-[var(--accent-amber-text)]" aria-hidden="true" />,
  },
  CAUTION: {
    box: 'border-[var(--accent-peach-border)] bg-[var(--accent-peach-bg)]',
    badge: 'text-[var(--accent-peach-text)]',
    labelViEn: 'CAUTION',
    icon: <ShieldAlert className="size-4 text-[var(--accent-peach-text)]" aria-hidden="true" />,
  },
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  onSelectSlug,
}) => {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let skippedFirstH1 = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(<WarmCodeSnippet key={`code-${i}`} lang={lang} code={buf.join('\n')} />);
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-8 border-[var(--c-border)]" />);
      i++;
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const rawText = heading[2].trim();
      if (level === 1 && !skippedFirstH1) {
        skippedFirstH1 = true;
        i++;
        continue;
      }
      const id = slugifyHeading(rawText.replace(/[`*_]/g, ''));
      if (level === 2) {
        blocks.push(
          <h2
            key={`h2-${i}`}
            id={id}
            className="mt-9 mb-3 scroll-mt-24 border-b border-[var(--c-border)] pb-2 text-xl font-extrabold tracking-tight text-[var(--c-ink)]"
          >
            {renderInline(rawText, onSelectSlug)}
          </h2>
        );
      } else if (level === 3) {
        blocks.push(
          <h3
            key={`h3-${i}`}
            id={id}
            className="mt-6 mb-2 scroll-mt-24 text-base font-bold text-[var(--c-ink)]"
          >
            {renderInline(rawText, onSelectSlug)}
          </h3>
        );
      } else {
        blocks.push(
          <h4
            key={`h4-${i}`}
            id={id}
            className="mt-5 mb-1.5 text-sm font-bold text-[var(--c-ink)]"
          >
            {renderInline(rawText, onSelectSlug)}
          </h4>
        );
      }
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const alertMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(
        quoteLines[0] ?? ''
      );
      if (alertMatch) {
        const kind = alertMatch[1].toUpperCase() as AlertKind;
        const style = ALERT_STYLES[kind];
        const bodyText = [alertMatch[2], ...quoteLines.slice(1)]
          .filter(Boolean)
          .join(' ');
        blocks.push(
          <div
            key={`alert-${i}`}
            className={`my-5 rounded-2xl border px-4 py-3.5 text-sm leading-relaxed text-[var(--c-ink)] ${style.box}`}
          >
            <div className={`mb-1 flex items-center gap-1.5 text-xs font-extrabold ${style.badge}`}>
              {style.icon}
              <span>{style.labelViEn}</span>
            </div>
            <div className="text-[var(--c-body)]">{renderInline(bodyText, onSelectSlug)}</div>
          </div>
        );
      } else {
        blocks.push(
          <blockquote
            key={`bq-${i}`}
            className="my-5 space-y-1.5 rounded-2xl border border-[var(--c-border)] bg-[var(--c-bg)] px-4 py-3 text-sm leading-relaxed text-[var(--c-body)]"
          >
            {quoteLines.filter(Boolean).map((ql, qIdx) => (
              <div key={qIdx}>{renderInline(ql, onSelectSlug)}</div>
            ))}
          </blockquote>
        );
      }
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="my-5 overflow-x-auto rounded-2xl border border-[var(--c-border)]">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead className="bg-[var(--c-surface)] text-[var(--c-ink)]">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="border-b border-[var(--c-border)] px-4 py-3 font-bold">
                    {renderInline(h, onSelectSlug)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-body)]">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="hover:bg-[var(--c-bg)]">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-4 py-3 align-top leading-relaxed">
                      {renderInline(cell, onSelectSlug)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      const ordered = /^\s*\d+\./.test(line);
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
        i++;
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag
          key={`list-${i}`}
          className={`my-4 space-y-2 pl-5 text-sm leading-7 text-[var(--c-body)] ${
            ordered
              ? 'list-decimal marker:font-bold marker:text-[var(--c-ink)]'
              : 'list-disc marker:text-[var(--c-honey)]'
          }`}
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, onSelectSlug)}</li>
          ))}
        </Tag>
      );
      continue;
    }

    if (trimmed === '') {
      i++;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('>') &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i]) &&
      !/^---+$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${i}`} className="my-3.5 text-sm leading-7 text-[var(--c-body)] sm:text-[15px]">
          {renderInline(paraLines.join(' '), onSelectSlug)}
        </p>
      );
    }
  }

  return <div className="custos-markdown">{blocks}</div>;
};
