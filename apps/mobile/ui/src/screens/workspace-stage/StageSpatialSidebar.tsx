import React from 'react';
import type { MobileWorkbenchId, MobileWorkspace } from '@mobile-core/index';
import { WorkbenchOwlImage } from '../../components/MobileBotAvatar';
import {
  CloseIcon,
  FileIcon,
  GitBranchIcon,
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
  onSwitchWorkspace,
}) => (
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
    </div>

    {/* Compact 4-Pill Workbench Switcher */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 650,
          color: 'var(--fg-muted)',
          textTransform: 'uppercase',
          letterSpacing: 0.6,
        }}
      >
        Workbench
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        {WORKBENCH_PILLS.map((wb) => {
          const active = currentWorkbench === wb.id;
          return (
            <button
              key={wb.id}
              type="button"
              onClick={() => onSwitchWorkbench(wb.id)}
              className="mob-pill"
              style={{
                minHeight: 34,
                justifyContent: 'center',
                borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                color: active ? 'var(--accent)' : 'var(--fg-subtle)',
                background: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                fontWeight: active ? 650 : 500,
              }}
            >
              <WorkbenchOwlImage workbench={wb.id} size={14} />
              <span>{wb.label}</span>
            </button>
          );
        })}
      </div>
    </div>

    {workspace && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button
          type="button"
          onClick={onOpenSourceControl}
          className="mob-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            padding: '10px 12px',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
            <GitBranchIcon size={16} color="var(--accent)" />
            <span>Source Control</span>
          </span>
          {diffCounts && diffCounts.dirty > 0 && (
            <span className="mob-mono" style={{ fontSize: 11.5 }}>
              <span style={{ color: 'var(--task-done)' }}>+{diffCounts.add}</span>{' '}
              <span style={{ color: 'var(--task-failed)' }}>-{diffCounts.del}</span>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenFiles}
          className="mob-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            padding: '10px 12px',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600 }}>
            <FileIcon size={16} color="var(--wb-copilot)" />
            <span>Files</span>
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{filesCount || ''}</span>
        </button>
      </div>
    )}

    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          fontSize: 11,
          fontWeight: 650,
          color: 'var(--fg-muted)',
          textTransform: 'uppercase',
          letterSpacing: 0.6,
        }}
      >
        Tabs
      </div>
      {tabs.map((t) => {
        const isSel = t.id === activeTabId;
        return (
          <div
            key={t.id}
            className="mob-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 11px',
              borderColor: isSel ? 'var(--accent)' : 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => onSelectTab(t.id)}
              style={{
                flex: 1,
                minWidth: 0,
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
                  fontWeight: 600,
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
                  minWidth: 32,
                  minHeight: 32,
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

      <div style={{ display: 'grid', gridTemplateColumns: workspace ? '1fr 1fr' : '1fr', gap: 6, marginTop: 4 }}>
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
        <div
          style={{
            fontSize: 11,
            fontWeight: 650,
            color: 'var(--fg-muted)',
            textTransform: 'uppercase',
            letterSpacing: 0.6,
          }}
        >
          Other Workspaces
        </div>
        {siblingWorkspaces.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => onSwitchWorkspace(w)}
            className="mob-card"
            style={{ textAlign: 'left', cursor: 'pointer', padding: '8px 11px' }}
          >
            <div style={{ fontSize: 13, fontWeight: 600 }}>{w.name}</div>
            <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
              {w.branch}
            </div>
          </button>
        ))}
      </div>
    )}
  </aside>
);
