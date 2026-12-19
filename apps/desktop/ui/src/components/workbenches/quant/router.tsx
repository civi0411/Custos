import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';

const AlphaStudioPane = React.lazy(() =>
  import('./AlphaStudioPane').then((module) => ({ default: module.AlphaStudioPane }))
);
const TearsheetPane = React.lazy(() =>
  import('./TearsheetPane').then((module) => ({ default: module.TearsheetPane }))
);
const RiskAuditPane = React.lazy(() =>
  import('./RiskAuditPane').then((module) => ({ default: module.RiskAuditPane }))
);
const ExecutionPane = React.lazy(() =>
  import('./ExecutionPane').then((module) => ({ default: module.ExecutionPane }))
);

type QuantPaneRenderer = (ctx: DomainPaneContext, taskId: string | undefined, scopeKey: string, ensureQuantTask: (label: string) => Promise<string | undefined>) => React.ReactNode;

const QUANT_PANES: Record<string, QuantPaneRenderer> = {
  alpha: ({ frameTabResource, onShowToast, onAskAgent, onOpenTab }, taskId, scopeKey, ensureQuantTask) =>
    frameTabResource(<AlphaStudioPane taskId={taskId} scopeKey={scopeKey} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />),
  tearsheet: ({ tab, frameTabResource, onShowToast, onAskAgent, onOpenTab }, taskId, scopeKey, ensureQuantTask) => {
    const query = tab.url.includes('?') ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)) : null;
    return frameTabResource(
      <TearsheetPane taskId={taskId} scopeKey={scopeKey} initialStrategyId={query?.get('strategy') || undefined} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  },
  risk_audit: ({ frameTabResource, onShowToast, onAskAgent, onOpenTab }, taskId, scopeKey, ensureQuantTask) =>
    frameTabResource(<RiskAuditPane taskId={taskId} scopeKey={scopeKey} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />),
  execution: ({ frameTabResource, onShowToast, onAskAgent, onOpenTab }, taskId, scopeKey, ensureQuantTask) =>
    frameTabResource(<ExecutionPane taskId={taskId} scopeKey={scopeKey} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />),
};
QUANT_PANES.alphastudio = QUANT_PANES.alpha;
QUANT_PANES.riskaudit = QUANT_PANES.risk_audit;

export function renderQuantPane(ctx: DomainPaneContext): React.ReactNode | null {
  const { session } = ctx;
  const fallbackQuantTask = ctx.tasks?.find((t) =>
    String(t.contract?.pack_id || t.metadata?.pack_id || '').toLowerCase().includes('quant')
  );
  const taskId = ctx.tab.taskId || ctx.selectedTaskId || session?.taskId || fallbackQuantTask?.id || undefined;
  const workspaceId = ctx.tab.workspaceId || ctx.activeWorkspaceId;
  const sessionId = ctx.tab.sessionId || session?.id;
  const scopeKey = taskId
    ? `task:${taskId}`
    : workspaceId
      ? `workspace:${workspaceId}`
      : sessionId
        ? `session:${sessionId}`
        : 'global';

  const ensureQuantTask = async (label: string): Promise<string | undefined> => {
    if (taskId) return taskId;
    if (!ctx.onCreateTask) return undefined;
    const created = await ctx.onCreateTask({
      title: label,
      contract: {
        name: label,
        pack_id: 'quant',
        description: 'Quantitative strategy research, backtesting, and paper execution.',
        required_capabilities: [],
        evidence_requirements: [],
      } as any,
      metadata: workspaceId ? { workspace_id: workspaceId, pack_id: 'quant' } : { pack_id: 'quant' },
    });
    // Keep user inside Quant Studio instead of calling onSelectTask (which switches to Copilot Tasks).
    return created.id;
  };

  return QUANT_PANES[ctx.tabType]?.(ctx, taskId, scopeKey, ensureQuantTask) ?? null;
}
