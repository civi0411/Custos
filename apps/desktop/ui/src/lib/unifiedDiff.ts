export type DiffLineKind = 'meta' | 'hunk' | 'context' | 'add' | 'del';

export interface ParsedDiffLine {
  idx: number;
  raw: string;
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  /** File line number to use for blame/annotation (prefers newLine, falls back to oldLine). */
  fileLine: number | null;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Parses a unified diff string with accurate per-hunk old/new file line numbers. */
export function parseUnifiedDiff(diff: string): ParsedDiffLine[] {
  if (!diff) return [];
  const rawLines = diff.split('\n');
  const out: ParsedDiffLine[] = [];
  let oldCursor = 0;
  let newCursor = 0;
  let inHunk = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx];
    const hunkMatch = HUNK_RE.exec(raw);
    if (hunkMatch) {
      oldCursor = Number(hunkMatch[1]);
      newCursor = Number(hunkMatch[2]);
      inHunk = true;
      out.push({ idx, raw, kind: 'hunk', oldLine: null, newLine: null, fileLine: newCursor });
      continue;
    }

    if (!inHunk || raw.startsWith('+++') || raw.startsWith('---') || raw.startsWith('diff ') || raw.startsWith('index ')) {
      out.push({ idx, raw, kind: 'meta', oldLine: null, newLine: null, fileLine: null });
      continue;
    }

    if (raw.startsWith('+')) {
      const n = newCursor++;
      out.push({ idx, raw, kind: 'add', oldLine: null, newLine: n, fileLine: n });
    } else if (raw.startsWith('-')) {
      const o = oldCursor++;
      out.push({ idx, raw, kind: 'del', oldLine: o, newLine: null, fileLine: o });
    } else if (raw.startsWith('\\')) {
      // "\ No newline at end of file"
      out.push({ idx, raw, kind: 'meta', oldLine: null, newLine: null, fileLine: null });
    } else {
      const o = oldCursor++;
      const n = newCursor++;
      out.push({ idx, raw, kind: 'context', oldLine: o, newLine: n, fileLine: n });
    }
  }
  return out;
}
