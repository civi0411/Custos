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

export function renderQuantPane(ctx: DomainPaneContext): React.ReactNode | null {
  const { tabType, session, frameTabResource, onShowToast, onAskAgent, onOpenTab } = ctx;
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
    ctx.onSelectTask?.(created.id);
    return created.id;
  };

  if (tabType === 'alpha' || tabType === 'alphastudio') {
    return frameTabResource(
      <AlphaStudioPane taskId={taskId} scopeKey={scopeKey} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  }

  if (tabType === 'tearsheet') {
    const query = ctx.tab.url.includes('?') ? new URLSearchParams(ctx.tab.url.slice(ctx.tab.url.indexOf('?') + 1)) : null;
    return frameTabResource(
      <TearsheetPane
        taskId={taskId}
        scopeKey={scopeKey}
        initialStrategyId={query?.get('strategy') || undefined}
        onEnsureTask={ensureQuantTask}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'risk_audit' || tabType === 'riskaudit') {
    return frameTabResource(
      <RiskAuditPane
        taskId={taskId}
        scopeKey={scopeKey}
        onEnsureTask={ensureQuantTask}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'execution') {
    return frameTabResource(
      <ExecutionPane taskId={taskId} scopeKey={scopeKey} onEnsureTask={ensureQuantTask} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  }

  return null;
}
