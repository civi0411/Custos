import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';
import { synthesisClaimFromUrl } from '../workbenchResources';

const LiteraturePane = React.lazy(() =>
  import('./LiteraturePane').then((module) => ({ default: module.LiteraturePane }))
);
const ArtifactsWorkbenchPane = React.lazy(() =>
  import('./ArtifactsWorkbenchPane').then((module) => ({ default: module.ArtifactsWorkbenchPane }))
);
const ResearchSynthesisPane = React.lazy(() =>
  import('./ResearchSynthesisPane').then((module) => ({ default: module.ResearchSynthesisPane }))
);
const FindingsPane = React.lazy(() =>
  import('./FindingsPane').then((module) => ({ default: module.FindingsPane }))
);
const LabPane = React.lazy(() =>
  import('./LabPane').then((module) => ({ default: module.LabPane }))
);

type ResearchPaneRenderer = (ctx: DomainPaneContext, effectiveWorkspaceId?: string) => React.ReactNode;

const RESEARCH_PANES: Record<string, ResearchPaneRenderer> = {
  literature: ({ tab, session, frameTabResource, onShowToast, onAskAgent, onOpenTab }) => {
    const initialSourceId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('source') || undefined
        : undefined;
    return frameTabResource(
      <LiteraturePane sessionId={session?.id} initialSourceId={initialSourceId} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  },
  findings: ({ tab, session, frameTabResource, onShowToast, onAskAgent, onOpenTab }) => {
    const initialClaimId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('claim') || undefined
        : undefined;
    return frameTabResource(
      <FindingsPane sessionId={session?.id} initialClaimId={initialClaimId} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  },
  lab: ({ tab, session, workspaces, frameTabResource, onShowToast, onAskAgent, onOpenTab }, effectiveWorkspaceId) => {
    const resolvedWorkspace = workspaces?.find((w) => w.id === effectiveWorkspaceId) || null;
    const rawKind = tab.type || tab.id;
    const labView =
      rawKind === 'runs' || tab.url?.includes('view=runs') || tab.url?.includes('attempt=')
        ? 'runs'
        : rawKind === 'training' || tab.url?.includes('view=training')
          ? 'training'
          : rawKind === 'knowledge' || tab.url?.includes('view=methods')
            ? 'methods'
            : 'notebook';
    return frameTabResource(
      <LabPane workspace={resolvedWorkspace} sessionId={session?.id} initialView={labView} onAskAgent={onAskAgent} onShowToast={onShowToast} onOpenTab={onOpenTab} />
    );
  },
  synthesis: ({ tab, frameTabResource, onShowToast, onAskAgent, onHandoffToCoding }, effectiveWorkspaceId) =>
    frameTabResource(
      <ResearchSynthesisPane
        initialWorkspaceId={effectiveWorkspaceId}
        initialClaimId={synthesisClaimFromUrl(tab.url)}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onNavigateToTask={
          onHandoffToCoding ? (taskId, receipt) => onHandoffToCoding([], { ...receipt, task_ids: [taskId] }) : undefined
        }
      />
    ),
  artifacts: ({ tab, frameTabResource, onShowToast, onAskAgent }, effectiveWorkspaceId) =>
    frameTabResource(
      <ArtifactsWorkbenchPane workspaceId={effectiveWorkspaceId} workbenchId="research" selectedArtifactPath={tab.artifactId} onShowToast={onShowToast} onAskAgent={onAskAgent} />
    ),
};
RESEARCH_PANES.claims = RESEARCH_PANES.findings;

export function renderResearchPane(ctx: DomainPaneContext): React.ReactNode | null {
  const effectiveWorkspaceId = ctx.tab.workspaceId || ctx.activeWorkspaceId;
  return RESEARCH_PANES[ctx.tabType]?.(ctx, effectiveWorkspaceId) ?? null;
}
