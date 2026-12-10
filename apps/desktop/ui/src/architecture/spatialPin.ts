import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';

export interface SpatialAnchorContext {
  workbench: 'quant' | 'research' | 'coding' | 'copilot';
  sourceTitle: string;
  sectionLabel?: string;
  quote: string;
  resourceId?: string;
  targetTab?: OrcaTabId;
  targetUrl?: string;
  targetTitle?: string;
  askDraft?: string;
}

export function buildSpatialAskPrompt(ctx: SpatialAnchorContext): string {
  const quoteClean = ctx.quote.trim().slice(0, 1200);
  if (ctx.askDraft?.trim()) return ctx.askDraft.trim();
  const loc = ctx.sectionLabel ? `${ctx.sourceTitle} (${ctx.sectionLabel})` : ctx.sourceTitle;
  return `Reviewing ${loc}:\n> ${quoteClean.replace(/\n+/g, '\n> ')}\n\nPlease analyze this passage, verify any numbers or edge cases, and propose actionable next steps.`;
}

export function buildBlackboardPinPayload(ctx: SpatialAnchorContext) {
  const kind =
    ctx.workbench === 'research'
      ? 'research_evidence'
      : ctx.workbench === 'quant'
        ? 'dataset_handle'
        : ctx.workbench === 'coding'
          ? 'interface_contract'
          : 'plan_spec';
  const title = ctx.sectionLabel ? `${ctx.sourceTitle} · ${ctx.sectionLabel}` : ctx.sourceTitle;
  const quote = ctx.quote.trim();
  return {
    kind,
    title: title.slice(0, 120),
    summary: quote.slice(0, 180),
    content: quote,
  };
}
