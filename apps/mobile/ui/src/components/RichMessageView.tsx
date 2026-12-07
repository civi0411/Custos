import React, { useState } from 'react';
import type { SessionRunStep, ThreadMessage } from '@mobile-core/index';
import { ChevronDownIcon, ChevronRightIcon, CopyIcon } from './MobileIcons';

interface Segment {
  kind: 'prose' | 'code';
  lang?: string;
  content: string;
}

function splitMarkdownFences(raw: string): Segment[] {
  const out: Segment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(raw)) !== null) {
    if (m.index > last) {
      out.push({ kind: 'prose', content: raw.slice(last, m.index) });
    }
    out.push({ kind: 'code', lang: m[1] || 'code', content: m[2].replace(/\n$/, '') });
    last = regex.lastIndex;
  }
  if (last < raw.length) {
    out.push({ kind: 'prose', content: raw.slice(last) });
  }
  return out.length > 0 ? out : [{ kind: 'prose', content: raw }];
}

const CodeFenceCard: React.FC<{ lang: string; code: string; onCopied?: () => void }> = ({
  lang,
  code,
  onCopied,
}) => {
  const [wrap, setWrap] = useState(false);
  const lines = code.split('\n');

  const copy = () => {
    void navigator.clipboard?.writeText(code);
    onCopied?.();
  };

  return (
    <div className="mob-code-card">
      <div className="mob-code-header">
        <span className="mob-mono" style={{ fontWeight: 600 }}>{lang}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setWrap((v) => !v)}
            style={{
              border: 0,
              background: wrap ? 'var(--accent-soft)' : 'transparent',
              color: wrap ? 'var(--accent)' : 'var(--fg-muted)',
              fontSize: 11,
              padding: '2px 6px',
              borderRadius: 5,
              cursor: 'pointer',
            }}
          >
            Wrap
          </button>
          <button
            type="button"
            aria-label="Copy code"
            onClick={copy}
            style={{
              border: 0,
              background: 'transparent',
              color: 'var(--fg-subtle)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            <CopyIcon size={12} />
            <span>Copy</span>
          </button>
        </div>
      </div>
      <div
        className="mob-mono"
        style={{
          display: 'flex',
          padding: '8px 10px',
          fontSize: 11.5,
          lineHeight: 1.55,
          overflowX: wrap ? 'hidden' : 'auto',
        }}
      >
        {!wrap && (
          <div
            aria-hidden="true"
            style={{
              userSelect: 'none',
              paddingRight: 10,
              marginRight: 10,
              borderRight: '1px solid var(--border-subtle)',
              color: 'var(--fg-muted)',
              textAlign: 'right',
              flexShrink: 0,
            }}
          >
            {lines.map((_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
        )}
        <pre
          style={{
            margin: 0,
            flex: 1,
            whiteSpace: wrap ? 'pre-wrap' : 'pre',
            wordBreak: wrap ? 'break-word' : 'normal',
          }}
        >
          {code}
        </pre>
      </div>
    </div>
  );
};

export const RunStepsDisclosure: React.FC<{ runs: SessionRunStep[] }> = ({ runs }) => {
  const [open, setOpen] = useState(false);
  const activeRuns = runs.filter((r) => r.status === 'active' || r.status === 'running');
  if (activeRuns.length === 0) return null;
  const label = `Working · ${activeRuns.length} active`;

  return (
    <div
      className="mob-card"
      style={{ padding: '8px 11px', borderRadius: 11, background: 'var(--surface-0)' }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          border: 0,
          background: 'transparent',
          padding: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 12,
          color: 'var(--accent)',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <span>{label}</span>
        {open ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
      </button>
      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {activeRuns.slice(0, 6).map((r) => (
            <div
              key={r.runId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11.5,
                color: 'var(--fg-subtle)',
                paddingTop: 4,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.taskTitle || r.model || 'Working…'}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--accent)', fontWeight: 600 }}>
                Running
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

function humanizeSystemText(raw: string): string {
  return raw
    .replace(/\bRun\s+run_[0-9a-f]{8,}\s+failed\b/gi, "Couldn't finish that reply. Try again.")
    .replace(/\bRun\s+run_[0-9a-f]{8,}\s+cancel+ed\b/gi, 'Stopped.')
    .replace(/\b(?:run|task|ses)_[0-9a-f]{8,}\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function renderInlineMarkdown(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) tokens.push(line.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith('`')) {
      tokens.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="mob-mono"
          style={{
            fontSize: '0.88em',
            padding: '1px 5px',
            borderRadius: 5,
            background: 'var(--surface-2)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      tokens.push(
        <strong key={`${keyPrefix}-b-${idx++}`} style={{ fontWeight: 650 }}>
          {tok.slice(2, -2)}
        </strong>,
      );
    }
    last = match.index + tok.length;
  }
  if (last < line.length) tokens.push(line.slice(last));
  return tokens;
}

const ProseSegment: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.trim().split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} style={{ height: 4 }} />;
        if (/^[-•*]\s+/.test(trimmed)) {
          return (
            <div key={i} style={{ display: 'flex', gap: 7, paddingLeft: 2 }}>
              <span style={{ color: 'var(--fg-muted)' }}>•</span>
              <span style={{ flex: 1 }}>{renderInlineMarkdown(trimmed.replace(/^[-•*]\s+/, ''), `l${i}`)}</span>
            </div>
          );
        }
        return <div key={i}>{renderInlineMarkdown(line, `p${i}`)}</div>;
      })}
    </div>
  );
};

export const RichMessageBubble: React.FC<{
  message: ThreadMessage;
  accentColor?: string;
  softBg?: string;
  onCopied?: () => void;
}> = ({ message, accentColor = 'var(--accent)', softBg = 'var(--accent-soft)', onCopied }) => {
  const isUser = message.role === 'user';
  const cleanedText = isUser ? message.text : humanizeSystemText(message.text);
  const segments = splitMarkdownFences(cleanedText);

  if (isUser) {
    return (
      <div
        style={{
          alignSelf: 'flex-end',
          maxWidth: '82%',
          background: softBg,
          border: `1px solid color-mix(in srgb, ${accentColor} 30%, transparent)`,
          borderRadius: '18px 18px 5px 18px',
          padding: '9px 13px',
          fontSize: 14,
          lineHeight: 1.5,
          wordBreak: 'break-word',
        }}
      >
        <div style={{ whiteSpace: 'pre-wrap' }}>{cleanedText}</div>
      </div>
    );
  }

  return (
    <div
      style={{
        alignSelf: 'stretch',
        width: '100%',
        padding: '4px 2px',
        fontSize: 14.5,
        lineHeight: 1.62,
        wordBreak: 'break-word',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 4,
          fontSize: 11.5,
          color: 'var(--fg-muted)',
        }}
      >
        <span style={{ fontWeight: 650, color: 'var(--fg-editor)' }}>{message.author}</span>
        {cleanedText && (
          <button
            type="button"
            aria-label="Copy message"
            onClick={() => {
              void navigator.clipboard?.writeText(cleanedText);
              onCopied?.();
            }}
            style={{
              border: 0,
              background: 'transparent',
              color: 'var(--fg-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              padding: '2px 4px',
              cursor: 'pointer',
            }}
          >
            <CopyIcon size={12} />
          </button>
        )}
      </div>
      {segments.map((seg, i) =>
        seg.kind === 'code' ? (
          <CodeFenceCard key={i} lang={seg.lang || 'code'} code={seg.content} onCopied={onCopied} />
        ) : (
          <ProseSegment key={i} text={seg.content} />
        ),
      )}
    </div>
  );
};
