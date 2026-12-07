import React, { useMemo } from 'react';
import { hljs } from '../HighlightedCodeBlock';
import type { ArtifactKind } from './artifactTypes';

function resolveHighlightLang(kind: ArtifactKind, language?: string): string | undefined {
  if (language && hljs.getLanguage(language)) return language;
  switch (kind) {
    case 'html':
    case 'svg':
      return 'xml';
    case 'react':
      return hljs.getLanguage('tsx') ? 'tsx' : 'typescript';
    case 'markdown':
      return 'markdown';
    default:
      return undefined;
  }
}

export const ArtifactCodeView: React.FC<{
  content: string;
  kind: ArtifactKind;
  language?: string;
}> = ({ content, kind, language }) => {
  const lines = useMemo(() => {
    const rawLines = content.split('\n');
    const lang = resolveHighlightLang(kind, language);
    if (content.length > 120_000) {
      return rawLines.map((line) => ({ html: null as string | null, raw: line }));
    }
    try {
      const highlighted = lang
        ? hljs.highlight(content, { language: lang, ignoreIllegals: true }).value
        : hljs.highlightAuto(content, ['typescript', 'javascript', 'xml', 'python', 'rust', 'json', 'css', 'sql', 'bash']).value;
      // Split highlighted HTML safely per newline while preserving open span styling on single lines
      const htmlLines = highlighted.split('\n');
      if (htmlLines.length === rawLines.length) {
        return htmlLines.map((h, idx) => ({ html: h, raw: rawLines[idx] }));
      }
    } catch {
      /* fallback to plain lines */
    }
    return rawLines.map((line) => ({ html: null as string | null, raw: line }));
  }, [content, kind, language]);

  return (
    <div className="h-full w-full overflow-auto bg-surface-0 font-mono text-[12px] leading-[1.65]">
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, idx) => (
            <tr key={idx} className="hover:bg-surface-2/40">
              <td className="w-11 select-none border-r border-border-subtle/60 px-2.5 text-right text-[10.5px] text-fg-subtle tabular-nums align-top">
                {idx + 1}
              </td>
              <td className="px-3.5 whitespace-pre text-fg-editor align-top">
                {line.html !== null ? (
                  <span className="chat-highlight hljs" dangerouslySetInnerHTML={{ __html: line.html || ' ' }} />
                ) : (
                  line.raw || ' '
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

interface DiffLine {
  type: 'same' | 'add' | 'del';
  oldNo?: number;
  newNo?: number;
  text: string;
}

function computeLineDiff(before: string, after: string): { rows: DiffLine[]; added: number; removed: number } {
  const a = before.split('\n');
  const b = after.split('\n');
  // Cap DP matrix for huge files to stay instantaneous
  if (a.length * b.length > 400_000) {
    const rows: DiffLine[] = [
      ...a.map((text, i) => ({ type: 'del' as const, oldNo: i + 1, text })),
      ...b.map((text, i) => ({ type: 'add' as const, newNo: i + 1, text })),
    ];
    return { rows, added: b.length, removed: a.length };
  }
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rows.push({ type: 'same', oldNo: i + 1, newNo: j + 1, text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'del', oldNo: i + 1, text: a[i] });
      removed += 1;
      i += 1;
    } else {
      rows.push({ type: 'add', newNo: j + 1, text: b[j] });
      added += 1;
      j += 1;
    }
  }
  while (i < m) {
    rows.push({ type: 'del', oldNo: i + 1, text: a[i] });
    removed += 1;
    i += 1;
  }
  while (j < n) {
    rows.push({ type: 'add', newNo: j + 1, text: b[j] });
    added += 1;
    j += 1;
  }
  return { rows, added, removed };
}

export const ArtifactDiffView: React.FC<{
  previousVersion: number;
  currentVersion: number;
  previousContent: string;
  currentContent: string;
}> = ({ previousVersion, currentVersion, previousContent, currentContent }) => {
  const { rows, added, removed } = useMemo(
    () => computeLineDiff(previousContent, currentContent),
    [previousContent, currentContent],
  );
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-surface-0 font-mono text-[12px]">
      <div className="flex items-center justify-between border-b border-border-subtle bg-surface-1/80 px-3 py-1.5 text-[11px] text-fg-muted shrink-0">
        <span>Changes from v{previousVersion} → v{currentVersion}</span>
        <span className="flex items-center gap-2">
          <span className="text-emerald-500">+{added}</span>
          <span className="text-task-failed">-{removed}</span>
        </span>
      </div>
      <div className="flex-1 overflow-auto leading-[1.6]">
        <table className="w-full border-collapse">
          <tbody>
            {rows.map((r, idx) => (
              <tr
                key={idx}
                className={
                  r.type === 'add'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : r.type === 'del'
                      ? 'bg-task-failed/10 text-task-failed'
                      : 'text-fg-muted'
                }
              >
                <td className="w-9 select-none border-r border-border-subtle/50 px-1.5 text-right text-[10px] opacity-60 tabular-nums align-top">
                  {r.oldNo ?? ''}
                </td>
                <td className="w-9 select-none border-r border-border-subtle/50 px-1.5 text-right text-[10px] opacity-60 tabular-nums align-top">
                  {r.newNo ?? ''}
                </td>
                <td className="w-5 select-none px-1 text-center align-top">
                  {r.type === 'add' ? '+' : r.type === 'del' ? '-' : ' '}
                </td>
                <td className="px-2 whitespace-pre align-top">{r.text || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
