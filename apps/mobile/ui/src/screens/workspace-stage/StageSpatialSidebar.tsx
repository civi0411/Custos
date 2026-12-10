import React from 'react';
import type { MobileWorkbenchId, MobileWorkspace } from '@mobile-core/index';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../../components/MobileBotAvatar';
import {
  ChevronRightIcon,
  CloseIcon,
  FileIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  PlusIcon,
  TerminalIcon,
} from '../../components/MobileIcons';

export type StageTab =
  | {
      kind: 'chat';
      id: string;
      sessionId: string;
      title: string;
      workbench: MobileWorkbenchId;
      taskId?: string;
    }
  | { kind: 'terminal'; id: string; terminalId: string; title: string };

const WORKBENCH_PILLS: Array<{ id: MobileWorkbenchId; label: string }> = [
  { id: 'copilot', label: 'Copilot' },
  { id: 'coding', label: 'Coding' },
  { id: 'research', label: 'Research' },
  { id: 'quant', label: 'Quant' },
];

export const StageSpatialSidebar: React.FC<{
  workspace: MobileWorkspace | null;
  workbenchLabel: string;
  currentWorkbench: MobileWorkbenchId;
  diffCounts: { add: number; del: number; dirty: number } | null;
  filesCount: number;
  tabs: StageTab[];
  activeTabId: string;
  siblingWorkspaces: MobileWorkspace[];
  onSelectTab: (id: string) => void;
  onCloseTab: (tab: StageTab) => void;
  onSpawnChat: (wb: MobileWorkbenchId) => void;
  onSwitchWorkbench: (wb: MobileWorkbenchId) => void;
  onSpawnTerminal: () => void;
  onOpenSourceControl: () => void;
  onOpenFiles: () => void;
  onOpenGitHub: () => void;
  onSwitchWorkspace: (ws: MobileWorkspace) => void;
}> = ({
  workspace,
  workbenchLabel,
  currentWorkbench,
  diffCounts,
  filesCount,
  tabs,
  activeTabId,
  siblingWorkspaces,
  onSelectTab,
  onCloseTab,
  onSpawnChat,
  onSwitchWorkbench,
  onSpawnTerminal,
  onOpenSourceControl,
  onOpenFiles,
  onOpenGitHub,
  onSwitchWorkspace,
}) => {
  const { workbenchStates, isWorkbenchEnabled, showToast } = useMobileCore();
  return (
  <aside className="mob-stage-sidebar" aria-label="Workspace drawer">
    <div>
      <div style={{ fontSize: 19, fontWeight: 750, letterSpacing: -0.3 }}>
        {workspace ? workspace.name : workbenchLabel}
      </div>
      {workspace?.branch && (
        <div
          style={{
            fontSize: 12,
            color: 'var(--fg-muted)',
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            marginTop: 2,
          }}
        >
          <GitBranchIcon size={12} color="var(--accent)" />
          <span className="mob-mono">{workspace.branch}</span>
        </div>
      )}
      {workspace?.githubRepo && (
        <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-subtle)', marginTop: 2 }}>
          {workspace.githubRepo}
        </div>
      )}
    </div>

    {/* Compact 4-Pill Workbench Switcher */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="mob-section-label">Workbench</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {WORKBENCH_PILLS.map((wb) => {
          const active = currentWorkbench === wb.id;
          const enabled = isWorkbenchEnabled(wb.id);
          const state = workbenchStates[wb.id];
          return (
            <button
              key={wb.id}
              type="button"
              onClick={() => {
                if (!enabled) {
                  showToast(
                    `${wb.label} is ${state === 'disabled' ? 'turned off' : 'not installed'} on host — enable or download it on Custos Desktop`,
                  );
                  return;
                }
                onSwitchWorkbench(wb.id);
              }}
              className="mob-pill"
              style={{
                minHeight: 38,
                justifyContent: 'center',
                borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                color: active ? 'var(--accent)' : 'var(--fg-subtle)',
                background: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                fontWeight: active ? 650 : 500,
                opacity: enabled ? 1 : 0.52,
              }}
            >
              <WorkbenchOwlImage workbench={wb.id} size={15} />
              <span>{wb.label}</span>
              {!enabled && (
                <span style={{ fontSize: 9.5, opacity: 0.85 }}>
                  {state === 'disabled' ? 'Off' : 'N/A'}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>

    {/* Inset Grouped Places */}
    {workspace && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="mob-section-label">Workspace Places</div>
        <div className="mob-group">
          <button type="button" onClick={onOpenSourceControl} className="mob-row" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 600 }}>
              <GitBranchIcon size={16} color="var(--accent)" />
              <span>Source Control</span>
            </span>
            {diffCounts && diffCounts.dirty > 0 ? (
              <span className="mob-mono" style={{ fontSize: 11.5 }}>
                <span style={{ color: 'var(--task-done)' }}>+{diffCounts.add}</span>{' '}
                <span style={{ color: 'var(--task-failed)' }}>-{diffCounts.del}</span>
              </span>
            ) : (
              <ChevronRightIcon size={15} color="var(--fg-muted)" />
            )}
          </button>

          <button type="button" onClick={onOpenFiles} className="mob-row" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 600 }}>
              <FileIcon size={16} color="var(--wb-copilot)" />
              <span>Files</span>
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--fg-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {filesCount > 0 ? filesCount : ''}
              <ChevronRightIcon size={15} color="var(--fg-muted)" />
            </span>
          </button>

          <button type="button" onClick={onOpenGitHub} className="mob-row" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 600 }}>
              <GitPullRequestIcon size={16} color="var(--wb-coding)" />
              <span>PR &amp; CI Checks</span>
            </span>
            <ChevronRightIcon size={15} color="var(--fg-muted)" />
          </button>
        </div>
      </div>
    )}

    {/* Active Tabs */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="mob-section-label">Tabs ({tabs.length})</div>
      <div className="mob-group">
        {tabs.map((t) => {
          const isSel = t.id === activeTabId;
          return (
            <div
              key={t.id}
              className="mob-row-static"
              style={{
                padding: '6px 8px 6px 12px',
                background: isSel ? 'var(--accent-soft)' : undefined,
              }}
            >
              <button
                type="button"
                onClick={() => onSelectTab(t.id)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 34,
                  textAlign: 'left',
                  border: 0,
                  background: 'transparent',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {t.kind === 'chat' ? (
                  <WorkbenchOwlImage workbench={t.workbench} size={20} />
                ) : (
                  <TerminalIcon size={16} color="var(--accent)" />
                )}
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: isSel ? 700 : 550,
                    color: isSel ? 'var(--accent)' : 'var(--fg-editor)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t.title}
                </span>
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  aria-label="Close tab"
                  onClick={() => onCloseTab(t)}
                  style={{
                    border: 0,
                    background: 'transparent',
                    color: 'var(--fg-muted)',
                    minWidth: 38,
                    minHeight: 38,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 4,
                    cursor: 'pointer',
                  }}
                >
                  <CloseIcon size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: workspace ? '1fr 1fr' : '1fr', gap: 6, marginTop: 2 }}>
        <button type="button" onClick={() => onSpawnChat(currentWorkbench)} className="mob-btn mob-btn-primary">
          <PlusIcon size={15} />
          <span>Chat</span>
        </button>
        {workspace && (
          <button type="button" onClick={onSpawnTerminal} className="mob-btn">
            <TerminalIcon size={15} />
            <span>Terminal</span>
          </button>
        )}
      </div>
    </div>

    {siblingWorkspaces.length > 0 && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 'auto' }}>
        <div className="mob-section-label">Other Workspaces</div>
        <div className="mob-group">
          {siblingWorkspaces.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => onSwitchWorkspace(w)}
              className="mob-row"
              style={{ justifyContent: 'space-between' }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {w.name}
                </div>
                <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                  {w.branch}
                </div>
              </div>
              <ChevronRightIcon size={14} color="var(--fg-muted)" />
            </button>
          ))}
        </div>
      </div>
    )}
  </aside>
  );
};
