import React from 'react';
import type { DomainPaneContext } from '../shared/DomainPaneContext';

const FilesChangesPane = React.lazy(() =>
  import('./FilesChangesPane').then((module) => ({ default: module.FilesChangesPane }))
);
const TerminalWorkbenchPane = React.lazy(() =>
  import('./TerminalWorkbenchPane').then((module) => ({ default: module.TerminalWorkbenchPane }))
);
const AgentsWorkbenchPane = React.lazy(() =>
  import('./AgentsWorkbenchPane').then((module) => ({ default: module.AgentsWorkbenchPane }))
);
const EvidenceWorkbenchPane = React.lazy(() =>
  import('./EvidenceWorkbenchPane').then((module) => ({ default: module.EvidenceWorkbenchPane }))
);

type CodingPaneRenderer = (ctx: DomainPaneContext) => React.ReactNode;

const CODING_PANES: Record<string, CodingPaneRenderer> = {
  files: ({ tab, session, activeWorkspaceId, initialFilesWorkspaceId, resourceTabs, frameTabResource, onShowToast, onOpenTab, onAskAgent, onSelectWorkspace }) => {
    const isDiffExplicit = Boolean(tab.url && tab.url.startsWith('custos://diff?path='));
    const isFileExplicit = Boolean(tab.url && tab.url.startsWith('custos://file?path='));
    let filePathFromUrl: string | undefined;
    if (tab.url && (tab.url.startsWith('custos://file?') || tab.url.startsWith('custos://diff?'))) {
      try {
        filePathFromUrl = new URLSearchParams(tab.url.slice(tab.url.indexOf('?') + 1)).get('path') || undefined;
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
        onAskAgent={onAskAgent}
        onFileSelected={(filePath, isDiff) => {
          const shortTitle = filePath.split('/').pop() || filePath;
          const nextUrl = `custos://${isDiff ? 'diff' : 'file'}?path=${encodeURIComponent(filePath)}`;
          resourceTabs.setTabs((prev) =>
            prev.map((item) => (item.id === tab.id ? { ...item, title: shortTitle, url: nextUrl, isPreview: false } : item))
          );
        }}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  },
  evidence: ({ tab, frameTabResource, onShowToast, onAskAgent }) => {
    let reviewParam: string | undefined;
    if (tab.url) {
      try {
        reviewParam = new URL(tab.url).searchParams.get('review') || undefined;
      } catch {
        reviewParam = undefined;
      }
    }
    return frameTabResource(
      <EvidenceWorkbenchPane
        selectedRunId={reviewParam || tab.runId}
        initialRunId={reviewParam || tab.runId}
        onShowToast={onShowToast}
        onAskAgent={onAskAgent}
      />
    );
  },
  agents: ({ tab, session, activeWorkspaceId, initialAgentWorkspaceId, isResourceActive, resourceTabs, frameTabResource, onShowToast, onOpenTab, onSelectWorkspace }) => {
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
            previous.map((item) => (item.id === tab.id ? { ...item, sessionId, taskId: run.task_id, runId: run.run_id } : item))
          )
        }
        initialWorkspaceId={effectiveWorkspaceId}
        activeWorkspaceId={effectiveWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onShowToast={onShowToast}
        onOpenTab={onOpenTab}
      />
    );
  },
  terminal: ({ tab, activeWorkspaceId, initialTerminalWorkspaceId, isResourceActive, frameTabResource, onAskAgent, onOpenTab, onSelectWorkspace }) => {
    const effectiveWorkspaceId = tab.workspaceId || activeWorkspaceId || initialTerminalWorkspaceId;
    return frameTabResource(
      <TerminalWorkbenchPane
        key={tab.id}
        tabId={tab.id}
        isActive={isResourceActive}
        initialWorkspaceId={effectiveWorkspaceId}
        activeWorkspaceId={effectiveWorkspaceId}
        onSelectWorkspace={onSelectWorkspace}
        onAskAgent={onAskAgent}
        onOpenTab={onOpenTab}
      />
    );
  },
};
CODING_PANES.changes = CODING_PANES.files;

export function renderCodingPane(ctx: DomainPaneContext): React.ReactNode | null {
  return CODING_PANES[ctx.tabType]?.(ctx) ?? null;
}

export const renderEngineeringPane = renderCodingPane;
