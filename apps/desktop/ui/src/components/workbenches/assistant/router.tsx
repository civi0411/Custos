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

type AssistantPaneRenderer = (ctx: DomainPaneContext) => React.ReactNode;

const ASSISTANT_PANES: Record<string, AssistantPaneRenderer> = {
  drafts: ({ tab, frameTabResource, onShowToast, onAskAgent, onOpenTab }) => {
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
  },
  outbox: ({ tab, tabResource, frameTabResource, onShowToast, onAskAgent, onOpenTab }) => {
    const params = tab.url.includes('?') ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)) : new URLSearchParams();
    return frameTabResource(
      <OutboxPane
        taskId={params.get('task') || undefined}
        initialActionId={params.get('action') || undefined}
        supportedOperations={tabResource?.supportedOperations || []}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  },
  automations: ({ frameTabResource, onShowToast, onAskAgent }) =>
    frameTabResource(<AutomationsPane onShowToast={onShowToast} onAskAgent={onAskAgent} />),
};
ASSISTANT_PANES.calendar = ASSISTANT_PANES.automations;

export function renderAssistantPane(ctx: DomainPaneContext): React.ReactNode | null {
  return ASSISTANT_PANES[ctx.tabType]?.(ctx) ?? null;
}

export const renderCopilotPane = renderAssistantPane;
