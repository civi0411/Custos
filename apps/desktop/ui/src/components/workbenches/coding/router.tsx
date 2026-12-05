import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';

const FilesChangesPane = React.lazy(() =>
  import('./FilesChangesPane').then((module) => ({ default: module.FilesChangesPane }))
);
const WorktreeManagerPane = React.lazy(() =>
  import('./WorktreeManagerPane').then((module) => ({ default: module.WorktreeManagerPane }))
);
const TerminalWorkbenchPane = React.lazy(() =>
  import('./TerminalWorkbenchPane').then((module) => ({ default: module.TerminalWorkbenchPane }))
);
const AgentsWorkbenchPane = React.lazy(() =>
  import('./AgentsWorkbenchPane').then((module) => ({ default: module.AgentsWorkbenchPane }))
);
const WorkflowDagWorkbenchPane = React.lazy(() =>
  import('./WorkflowDagWorkbenchPane').then((module) => ({ default: module.WorkflowDagWorkbenchPane }))
);
const EvidenceWorkbenchPane = React.lazy(() =>
  import('./EvidenceWorkbenchPane').then((module) => ({ default: module.EvidenceWorkbenchPane }))
);
const ActivityPane = React.lazy(() =>
  import('./ActivityPane').then((module) => ({ default: module.ActivityPane }))
);

export function renderCodingPane(ctx: DomainPaneContext): React.ReactNode | null {
  const {
    tab,
    tabType,
    tabResource,
    session,
    workspaces,
    activeWorkspaceId,
    initialAgentWorkspaceId,
    initialFilesWorkspaceId,
    initialTerminalWorkspaceId,
    setInitialAgentWorkspaceId,
    setInitialFilesWorkspaceId,
    setInitialTerminalWorkspaceId,
    isResourceActive,
    resourceTabs,
    frameTabResource,
    onShowToast,
    onAskAgent,
    onOpenTab,
    onSelectWorkspace,
  } = ctx;

  if (tabType === 'files' || tabType === 'changes') {
    const isDiffExplicit = Boolean(tab.url && tab.url.startsWith('custos://diff?path='));
    const isFileExplicit = Boolean(tab.url && tab.url.startsWith('custos://file?path='));
    let filePathFromUrl: string | undefined;
    if (tab.url && (tab.url.startsWith('custos://file?') || tab.url.startsWith('custos://diff?'))) {
      try {
        const qs = tab.url.slice(tab.url.indexOf('?') + 1);
        filePathFromUrl = new URLSearchParams(qs).get('path') || undefined;
      } catch {
        filePathFromUrl = undefined;
      }
    }
    const effectiveWorkspaceId = tab.workspaceId || activeWorkspaceId || initialFilesWorkspaceId;
    return frameTabResource(
      <FilesChangesPane
        key={`${tab.id}-${effectiveWorkspaceId}`}
        sessionId={session?.id}
        initialWorkspaceId={effectiveWorkspaceId}
        initialFilePath={filePathFromUrl}
        initialViewMode={isDiffExplicit ? 'diff' : isFileExplicit ? 'content' : undefined}
        activeWorkspaceId={effectiveWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'activity') {
    return frameTabResource(
      <ActivityPane
        sessionId={session?.id}
        initialRunId={tab.runId}
        canCancel={tabResource?.supportedOperations?.includes('runs.cancel') ?? false}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'dag') {
    return frameTabResource(
      <WorkflowDagWorkbenchPane
        sessionId={session?.id}
        initialRunId={tab.runId}
        canCancel={tabResource?.supportedOperations?.includes('runs.cancel') ?? false}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'evidence') {
    const reviewId =
      tab.url && tab.url.includes('?')
        ? new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('review') || undefined
        : undefined;
    return frameTabResource(<EvidenceWorkbenchPane initialRunId={reviewId || tab.runId} onShowToast={onShowToast} />);
  }

  if (tabType === 'worktrees') {
    return frameTabResource(
      <WorktreeManagerPane
        activeWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onShowToast={onShowToast}
        onOpenWorkspaceResource={(resource, workspaceId) => {
          onSelectWorkspace?.(workspaceId);
          if (resource === 'agents') setInitialAgentWorkspaceId(workspaceId);
          if (resource === 'files') setInitialFilesWorkspaceId(workspaceId);
          if (resource === 'terminal') setInitialTerminalWorkspaceId(workspaceId);
          const ws = workspaces?.find((w: import('@/types/domain').ExecutionWorkspace) => w.id === workspaceId);
          const wsLabel = ws?.kind?.type === 'git' ? ws.kind.branch : ws?.name;
          const resTitle = resource === 'terminal' ? 'Terminal' : resource === 'files' ? 'Files' : 'Agents';
          const customTitle = wsLabel ? `${resTitle} (${wsLabel})` : undefined;
          onOpenTab?.(resource, undefined, customTitle, 'primary', workspaceId);
        }}
      />
    );
  }

  if (tabType === 'agents') {
    const effectiveWorkspaceId = tab.workspaceId || activeWorkspaceId || initialAgentWorkspaceId;
    return frameTabResource(
      <AgentsWorkbenchPane
        key={tab.id}
        tabId={tab.id}
        initialHarnessId={tab.agentId}
        sessionId={session?.id}
        runId={tab.runId}
        isActive={isResourceActive}
        onRunStarted={(sessionId, run) =>
          resourceTabs.setTabs((previous) =>
            previous.map((item) =>
              item.id === tab.id
                ? { ...item, sessionId, taskId: run.task_id, runId: run.run_id }
                : item
            )
          )
        }
        initialWorkspaceId={effectiveWorkspaceId}
        activeWorkspaceId={effectiveWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  }

  if (tabType === 'terminal') {
    const effectiveWorkspaceId = tab.workspaceId || activeWorkspaceId || initialTerminalWorkspaceId;
    return frameTabResource(
      <TerminalWorkbenchPane
        key={tab.id}
        tabId={tab.id}
        isActive={isResourceActive}
        initialWorkspaceId={effectiveWorkspaceId}
        activeWorkspaceId={effectiveWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onOpenTab={onOpenTab}
      />
    );
  }

  return null;
}

export const renderEngineeringPane = renderCodingPane;
