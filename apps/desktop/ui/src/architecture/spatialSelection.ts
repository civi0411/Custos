import type { ActiveWorkbench } from '@/types/workbench';

export type CausalAnchorPayload =
  | { kind: 'code_range'; rel_path: string; start_line: number; end_line: number; block_hash: number }
  | { kind: 'research_claim'; claim_id: string; source_hash: string; start_byte: number; end_byte: number }
  | { kind: 'quant_metric'; strategy_id: string; tearsheet_id: string; metric_key: string; slice_range?: [number, number] }
  | { kind: 'assistant_draft'; draft_id: string; payload_digest: string; start_offset?: number; end_offset?: number }
  | { kind: 'artifact_span'; artifact_id: string; version: number; start_offset: number; end_offset: number; exact_text: string }
  | { kind: 'figure_pin'; artifact_id: string; version: number; x_ratio_milli: number; y_ratio_milli: number };

export type SpatialIntent = 'ask_why' | 'edit_selection' | 'diagnose';

export interface SpatialSelectionAdapter<TSel> {
  readonly workbench: ActiveWorkbench;
  readonly sourceLabel: string;
  readonly supportsInlineEdit: boolean;
  toAnchorSelector: (sel: TSel) => CausalAnchorPayload;
  toExcerpt: (sel: TSel) => string;
  toPrompt: (sel: TSel, intent: SpatialIntent) => string;
}

export const codingSelectionAdapter: SpatialSelectionAdapter<{
  relPath: string;
  startLine: number;
  endLine: number;
  excerpt: string;
}> = {
  workbench: 'engineering',
  sourceLabel: 'Code Diff',
  supportsInlineEdit: false,
  toAnchorSelector: (s) => ({
    kind: 'code_range',
    rel_path: s.relPath,
    start_line: s.startLine,
    end_line: Math.max(s.startLine, s.endLine),
    block_hash: 0,
  }),
  toExcerpt: (s) => s.excerpt,
  toPrompt: (s, intent) =>
    intent === 'ask_why'
      ? `Explain why ${s.relPath}:${s.startLine}-${s.endLine} was changed and check for regressions:\n${s.excerpt}`
      : `Inspect ${s.relPath}:${s.startLine}-${s.endLine}:\n${s.excerpt}`,
};

export const researchSelectionAdapter: SpatialSelectionAdapter<{
  claimId: string;
  excerpt: string;
  startByte?: number;
  endByte?: number;
}> = {
  workbench: 'research',
  sourceLabel: 'Research Evidence',
  supportsInlineEdit: false,
  toAnchorSelector: (s) => ({
    kind: 'research_claim',
    claim_id: s.claimId,
    source_hash: '',
    start_byte: s.startByte ?? 0,
    end_byte: s.endByte ?? 0,
  }),
  toExcerpt: (s) => s.excerpt,
  toPrompt: (s) => `Verify grounding and counter-evidence for "${s.excerpt}"`,
};

export const quantBrushSelectionAdapter: SpatialSelectionAdapter<{
  strategyId: string;
  tearsheetId: string;
  metricKey: string;
  sliceRange: [number, number];
  summary: string;
}> = {
  workbench: 'quant',
  sourceLabel: 'Equity Curve Slice',
  supportsInlineEdit: false,
  toAnchorSelector: (s) => ({
    kind: 'quant_metric',
    strategy_id: s.strategyId,
    tearsheet_id: s.tearsheetId,
    metric_key: s.metricKey,
    slice_range: s.sliceRange,
  }),
  toExcerpt: (s) => s.summary,
  toPrompt: (s) =>
    `Diagnose drawdown/regime behavior over bars ${s.sliceRange[0]}..${s.sliceRange[1]} for ${s.strategyId}: ${s.summary}`,
};

export const copilotDocSelectionAdapter: SpatialSelectionAdapter<{
  draftId: string;
  excerpt: string;
  startOffset?: number;
  endOffset?: number;
}> = {
  workbench: 'copilot',
  sourceLabel: 'Document Selection',
  supportsInlineEdit: true,
  toAnchorSelector: (s) => ({
    kind: 'assistant_draft',
    draft_id: s.draftId,
    payload_digest: '',
    start_offset: s.startOffset,
    end_offset: s.endOffset,
  }),
  toExcerpt: (s) => s.excerpt,
  toPrompt: (s, intent) =>
    intent === 'edit_selection'
      ? `Refine and tighten this excerpt while preserving intent:\n"${s.excerpt}"`
      : `Review this draft excerpt:\n"${s.excerpt}"`,
};

export const stageSelectionAdapter: SpatialSelectionAdapter<{
  artifactId: string;
  version: number;
  exactText: string;
  startOffset?: number;
  endOffset?: number;
}> = {
  workbench: 'copilot',
  sourceLabel: 'Sovereign Stage',
  supportsInlineEdit: true,
  toAnchorSelector: (s) => ({
    kind: 'artifact_span',
    artifact_id: s.artifactId,
    version: s.version,
    start_offset: s.startOffset ?? 0,
    end_offset: s.endOffset ?? s.exactText.length,
    exact_text: s.exactText,
  }),
  toExcerpt: (s) => s.exactText,
  toPrompt: (s) => `Inspect artifact "${s.artifactId}" v${s.version} excerpt:\n${s.exactText}`,
};
