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

export function renderAssistantPane(ctx: DomainPaneContext): React.ReactNode | null {
  const {
    tab,
    tabType,
    tabResource,
    frameTabResource,
    onShowToast,
    onAskAgent,
    onOpenTab,
  } = ctx;

  if (tabType === 'drafts') {
    const initialDraftId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('draft') || undefined
        : undefined;
    return frameTabResource(
      <DraftsPane
        initialDraftId={initialDraftId}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'outbox') {
    const params = tab.url.includes('?') ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)) : new URLSearchParams();
    return frameTabResource(
      <OutboxPane
        initialActionId={params.get('action') || undefined}
        supportedOperations={tabResource?.supportedOperations || []}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'automations' || tabType === 'calendar') {
    return frameTabResource(
      <AutomationsPane onShowToast={onShowToast} onAskAgent={onAskAgent} />
    );
  }

  return null;
}

export const renderCopilotPane = renderAssistantPane;
