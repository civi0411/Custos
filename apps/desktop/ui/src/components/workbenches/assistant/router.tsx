import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';

const DraftsPane = React.lazy(() =>
  import('./DraftsPane').then((module) => ({ default: module.DraftsPane }))
);
const OutboxPane = React.lazy(() =>
  import('./OutboxPane').then((module) => ({ default: module.OutboxPane }))
);
const AutomationsPane = React.lazy(() =>
  import('./AutomationsPane').then((module) => ({ default: module.AutomationsPane }))
);
const ConnectionsPane = React.lazy(() =>
  import('./ConnectionsPane').then((module) => ({ default: module.ConnectionsPane }))
);

export function renderAssistantPane(ctx: DomainPaneContext): React.ReactNode | null {
  const {
    tab,
    tabType,
    tabResource,
    frameTabResource,
    onShowToast,
    onOpenTab,
  } = ctx;

  if (tabType === 'drafts') {
    const initialDraftId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('draft') || undefined
        : undefined;
    return frameTabResource(
      <DraftsPane
        taskId={tab.taskId}
        sessionId={tab.sessionId}
        initialDraftId={initialDraftId}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'outbox') {
    const params = tab.url.includes('?') ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)) : new URLSearchParams();
    return frameTabResource(
      <OutboxPane
        taskId={params.get('task') || tab.taskId}
        initialActionId={params.get('action') || undefined}
        supportedOperations={tabResource?.supportedOperations || []}
        onShowToast={onShowToast}
      />
    );
  }

  if (tabType === 'automations' || tabType === 'calendar') {
    return frameTabResource(
      <AutomationsPane onShowToast={onShowToast} />
    );
  }

  if (tabType === 'connections' || tabType === 'contacts') {
    return frameTabResource(
      <ConnectionsPane onShowToast={onShowToast} onOpenTab={onOpenTab} />
    );
  }

  return null;
}

export const renderCopilotPane = renderAssistantPane;
