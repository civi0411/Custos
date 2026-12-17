import type { DiffLineAnnotation } from './DiffViewerCanvas';

export type ReviewAnnotationStatus =
  | 'draft'
  | 'sent_to_agent'
  | 'updated_verify'
  | 'pending'
  | 'human_resolved';

export interface AnchoredDiffAnnotation extends DiffLineAnnotation {
  lineHash?: string;
  prev2Hash?: string;
  next2Hash?: string;
  orphanedAtTurn?: string;
  status?: ReviewAnnotationStatus;
}

function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function buildAnchorSignature(lines: string[], startLine: number): Pick<AnchoredDiffAnnotation, 'lineHash' | 'prev2Hash' | 'next2Hash'> {
  const idx = Math.max(0, Math.min(lines.length - 1, startLine - 1));
  return {
    lineHash: hashText(lines[idx] ?? ''),
    prev2Hash: hashText(lines.slice(Math.max(0, idx - 2), idx).join('\n')),
    next2Hash: hashText(lines.slice(idx + 1, Math.min(lines.length, idx + 3)).join('\n')),
  };
}

/**
 * 3-tier Live Re-Anchoring for inline diff annotations after workspace mutations:
 * 1. Exact context match (lineHash + prev2Hash + next2Hash) closest to startLine
 * 2. Single-line hash fallback closest to startLine
 * 3. Mark orphaned while preserving original linePreview for inspection
 */
export function reanchorAnnotations(
  annotations: AnchoredDiffAnnotation[],
  newFileContent: string,
  turnLabel = 'latest',
): AnchoredDiffAnnotation[] {
  const lines = newFileContent.split('\n');
  return annotations.map((ann) => {
    const targetHash = ann.lineHash ?? hashText(ann.linePreview);
    const matches: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (hashText(lines[i]) === targetHash) matches.push(i + 1);
    }
    if (matches.length === 0) {
      return { ...ann, orphanedAtTurn: ann.orphanedAtTurn ?? turnLabel };
    }
    const exactMatch = matches.find((lineNo) => {
      const sig = buildAnchorSignature(lines, lineNo);
      return (!ann.prev2Hash || sig.prev2Hash === ann.prev2Hash)
        && (!ann.next2Hash || sig.next2Hash === ann.next2Hash);
    });
    const bestLine = exactMatch ?? matches.reduce((best, cur) =>
      Math.abs(cur - ann.startLine) < Math.abs(best - ann.startLine) ? cur : best, matches[0]);
    const span = Math.max(0, ann.endLine - ann.startLine);
    const nextStatus: ReviewAnnotationStatus | undefined =
      ann.status === 'sent_to_agent'
        ? bestLine !== ann.startLine || ann.orphanedAtTurn
          ? 'updated_verify'
          : 'pending'
        : ann.status;
    return {
      ...ann,
      startLine: bestLine,
      endLine: bestLine + span,
      orphanedAtTurn: undefined,
      status: nextStatus,
    };
  });
}
