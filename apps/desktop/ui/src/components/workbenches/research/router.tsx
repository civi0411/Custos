import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';
import { synthesisClaimFromUrl } from '../workbenchResources';

const LiteraturePane = React.lazy(() =>
  import('./LiteraturePane').then((module) => ({ default: module.LiteraturePane }))
);
const ResearchMethodsPane = React.lazy(() =>
  import('./ResearchMethodsPane').then((module) => ({ default: module.ResearchMethodsPane }))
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

export function renderResearchPane(ctx: DomainPaneContext): React.ReactNode | null {
  const {
    tab,
    tabType,
    session,
    activeWorkspaceId,
    workspaces,
    frameTabResource,
    onShowToast,
    onAskAgent,
    onOpenTab,
    onHandoffToCoding,
  } = ctx;
  const effectiveWorkspaceId = tab.workspaceId || activeWorkspaceId;
  const resolvedWorkspace = workspaces?.find((w) => w.id === effectiveWorkspaceId) || null;

  if (tabType === 'literature') {
    const initialSourceId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('source') || undefined
        : undefined;
    return frameTabResource(
      <LiteraturePane sessionId={session?.id} initialSourceId={initialSourceId} onShowToast={onShowToast} onAskAgent={onAskAgent} onOpenTab={onOpenTab} />
    );
  }

  if (tabType === 'findings' || tabType === 'claims') {
    const initialClaimId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('claim') || undefined
        : undefined;
    return frameTabResource(
      <FindingsPane
        sessionId={session?.id}
        initialClaimId={initialClaimId}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'lab' || tabType === 'notebook') {
    return frameTabResource(
      <LabPane
        workspace={resolvedWorkspace}
        sessionId={session?.id}
        initialView="notebook"
        onAskAgent={onAskAgent}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'runs') {
    return frameTabResource(
      <LabPane
        workspace={resolvedWorkspace}
        sessionId={session?.id}
        initialView="runs"
        onAskAgent={onAskAgent}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'experiments' || tabType === 'training') {
    return frameTabResource(
      <LabPane
        workspace={resolvedWorkspace}
        sessionId={session?.id}
        initialView="training"
        onAskAgent={onAskAgent}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'knowledge') {
    return frameTabResource(<ResearchMethodsPane onShowToast={onShowToast} onAskAgent={onAskAgent} />);
  }

  if (tabType === 'synthesis') {
    return frameTabResource(
      <ResearchSynthesisPane
        initialWorkspaceId={effectiveWorkspaceId}
        initialClaimId={synthesisClaimFromUrl(tab.url)}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onNavigateToTask={
          onHandoffToCoding
            ? (taskId, receipt) => onHandoffToCoding([], { ...receipt, task_ids: [taskId] })
            : undefined
        }
      />
    );
  }

  if (tabType === 'artifacts') {
    return frameTabResource(
      <ArtifactsWorkbenchPane
        workspaceId={effectiveWorkspaceId}
        selectedArtifactPath={tab.artifactId}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
      />
    );
  }

  return null;
}
