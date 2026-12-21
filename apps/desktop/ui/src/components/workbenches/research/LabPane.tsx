import React, { useEffect, useState } from 'react';
import { NotebookWorkbenchPane, type NotebookWorkbenchPaneProps } from './NotebookWorkbenchPane';
import { RunsLedgerPane } from './RunsLedgerPane';
import { TrainingRunsPane } from './TrainingRunsPane';
import { ResearchMethodsPane } from './ResearchMethodsPane';
import type { OrcaTabId } from '../workbenchResources';

export type LabViewMode = 'notebook' | 'runs' | 'training' | 'methods';

export type LabPaneProps = Omit<NotebookWorkbenchPaneProps, 'onOpenTab'> & {
  initialView?: LabViewMode;
  onOpenTab?: (
    id: OrcaTabId,
    customUrl?: string,
    customTitle?: string,
    targetPane?: 'primary' | 'split',
    targetWorkspaceId?: string
  ) => void;
};

const LAB_MODES: Array<{ id: LabViewMode; label: string }> = [
  { id: 'notebook', label: 'Notebook' },
  { id: 'runs', label: 'Runs' },
  { id: 'training', label: 'Training' },
  { id: 'methods', label: 'Methods' },
];

/** Unified Research Lab: Notebook, Experiment Runs, Training & Methods in one single-header surface. */
export const LabPane: React.FC<LabPaneProps> = (props) => {
  const [view, setView] = useState<LabViewMode>(props.initialView ?? 'notebook');

  useEffect(() => {
    if (props.initialView) setView(props.initialView);
  }, [props.initialView]);

  const switcher = (
    <div
      role="tablist"
      aria-label="Lab surface mode"
      className="inline-flex items-center gap-0.5 rounded-lg bg-surface-2/80 border border-border-subtle p-0.5 mr-1 shrink-0"
    >
      {LAB_MODES.map((m) => {
        const active = view === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setView(m.id)}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer ${
              active
                ? 'bg-canvas text-fg-editor shadow-xs'
                : 'text-fg-muted hover:text-fg-editor'
            }`}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );

  if (view === 'notebook') {
    return <NotebookWorkbenchPane {...props} toolbarNavigation={switcher} onSwitchToMethods={() => setView('methods')} />;
  }
  if (view === 'runs') {
    return (
      <RunsLedgerPane
        sessionId={props.sessionId}
        workspaceId={props.workspace?.id}
        toolbarNavigation={switcher}
        onSwitchToNotebook={() => setView('notebook')}
        onAskAgent={props.onAskAgent}
        onShowToast={props.onShowToast}
        onOpenTab={props.onOpenTab}
      />
    );
  }
  if (view === 'training') {
    return (
      <TrainingRunsPane
        key={props.sessionId ?? 'no-session'}
        sessionId={props.sessionId}
        toolbarNavigation={switcher}
        onAskAgent={props.onAskAgent}
      />
    );
  }
  return (
    <ResearchMethodsPane
      toolbarNavigation={switcher}
      onShowToast={props.onShowToast}
      onAskAgent={props.onAskAgent}
    />
  );
};
