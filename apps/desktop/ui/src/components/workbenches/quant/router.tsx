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
  const { tabType, session, frameTabResource, onShowToast, onOpenTab } = ctx;
  const taskId = ctx.tab.taskId || session?.taskId || undefined;
  const workspaceId = ctx.tab.workspaceId || ctx.activeWorkspaceId;
  const sessionId = ctx.tab.sessionId || session?.id;
  const scopeKey = taskId
    ? `task:${taskId}`
    : workspaceId
      ? `workspace:${workspaceId}`
      : sessionId
        ? `session:${sessionId}`
        : 'global';

  if (tabType === 'alpha' || tabType === 'alphastudio') {
    return frameTabResource(
      <AlphaStudioPane taskId={taskId} scopeKey={scopeKey} onShowToast={onShowToast} onOpenTab={onOpenTab} />
    );
  }

  if (tabType === 'tearsheet') {
    const query = ctx.tab.url.includes('?') ? new URLSearchParams(ctx.tab.url.slice(ctx.tab.url.indexOf('?') + 1)) : null;
    return frameTabResource(
      <TearsheetPane
        taskId={taskId}
        scopeKey={scopeKey}
        initialStrategyId={query?.get('strategy') || undefined}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'risk_audit' || tabType === 'riskaudit') {
    return frameTabResource(
      <RiskAuditPane taskId={taskId} scopeKey={scopeKey} onShowToast={onShowToast} onOpenTab={onOpenTab} />
    );
  }

  if (tabType === 'execution') {
    return frameTabResource(
      <ExecutionPane taskId={taskId} scopeKey={scopeKey} onShowToast={onShowToast} onOpenTab={onOpenTab} />
    );
  }

  return null;
}
