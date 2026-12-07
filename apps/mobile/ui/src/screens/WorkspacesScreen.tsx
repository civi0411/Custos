import React, { useCallback, useEffect, useState } from 'react';
import type {
  MobileSessionSummary,
  MobileTask,
  MobileWorkbenchId,
  MobileWorkspace,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../components/MobileBotAvatar';
import { BottomSearchBar } from '../components/BottomSearchBar';
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  GitBranchIcon,
  PinIcon,
  TrashIcon,
} from '../components/MobileIcons';

export const WorkspacesScreen: React.FC<{
  isActive?: boolean;
  onOpenWorkspace: (ws: MobileWorkspace) => void;
  onStartTaskSession: (session: MobileSessionSummary) => void;
}> = ({ isActive = true, onOpenWorkspace, onStartTaskSession }) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [subTab, setSubTab] = useState<'worktrees' | 'tasks'>('worktrees');
  const [taskMode, setTaskMode] = useState<'list' | 'board'>('list');
  const [workspaces, setWorkspaces] = useState<MobileWorkspace[]>([]);
  const [tasks, setTasks] = useState<MobileTask[]>([]);
  const [query, setQuery] = useState('');

  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newWb, setNewWb] = useState<MobileWorkbenchId>('coding');

  const loadAll = useCallback(async () => {
    const [ws, tk] = await Promise.all([
      core.work.listWorkspaces().catch(() => []),
      core.work.listTasks().catch(() => []),
    ]);
    setWorkspaces(ws);
    setTasks(tk);
  }, [core.work]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadAll();
  }, [isActive, loadAll, liveTick]);

  const q = query.trim().toLowerCase();
  const filteredWs = q
    ? workspaces.filter((w) => w.name.toLowerCase().includes(q) || w.branch.toLowerCase().includes(q))
    : workspaces;
  const pinnedWs = filteredWs.filter((w) => w.isPinned);
  const unpinnedWs = filteredWs.filter((w) => !w.isPinned);

  const filteredTasks = q ? tasks.filter((t) => t.title.toLowerCase().includes(q)) : tasks;

  const launchSessionForTask = async (task: MobileTask) => {
    try {
      const sid = await core.sessions.createSession(task.workbench, task.id);
      onStartTaskSession({
        id: sid,
        title: task.title,
        workbench: task.workbench,
        workspaceId: task.workspaceId,
        taskId: task.id,
        urgency: 'working',
        preview: 'Bound to task',
      });
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const renderWsRow = (ws: MobileWorkspace) => (
    <div key={ws.id} className="mob-card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px' }}>
      <button
        type="button"
        aria-label={ws.isPinned ? `Unpin ${ws.name}` : `Pin ${ws.name}`}
        onClick={() => {
          core.work.togglePinWorkspace(ws.id);
          void loadAll();
        }}
        style={{ border: 0, background: 'transparent', padding: 2, cursor: 'pointer', color: ws.isPinned ? 'var(--wb-quant)' : 'var(--fg-muted)', display: 'inline-flex' }}
      >
        <PinIcon size={15} />
      </button>
      <button
        type="button"
        onClick={() => onOpenWorkspace(ws)}
        style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
      >
        <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {ws.name}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, fontSize: 11.5, color: 'var(--fg-muted)' }}>
          <GitBranchIcon size={12} color="var(--accent)" />
          <span className="mob-mono">{ws.branch}</span>
        </div>
      </button>
      <ChevronRightIcon size={17} color="var(--fg-muted)" />
    </div>
  );

  const BOARD_COLUMNS = [
    {
      label: 'Draft',
      color: 'var(--fg-muted)',
      rows: filteredTasks.filter((t) => ['draft', 'queued', 'pending', 'backlog', 'created'].includes(t.status.toLowerCase())),
    },
    {
      label: 'In Progress',
      color: 'var(--accent)',
      rows: filteredTasks.filter((t) => ['running', 'active', 'in_progress'].includes(t.status.toLowerCase())),
    },
    {
      label: 'Needs Review',
      color: 'var(--task-blocked)',
      rows: filteredTasks.filter((t) => ['blocked', 'verifying', 'review', 'needs_review'].includes(t.status.toLowerCase())),
    },
    {
      label: 'Completed',
      color: 'var(--task-done)',
      rows: filteredTasks.filter((t) => ['completed', 'succeeded', 'done', 'cancelled'].includes(t.status.toLowerCase())),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 750, letterSpacing: -0.35 }}>Workspaces</h1>
          {subTab === 'tasks' && (
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                onClick={() => setTaskMode('list')}
                className="mob-pill"
                style={{ borderColor: taskMode === 'list' ? 'var(--accent)' : undefined, color: taskMode === 'list' ? 'var(--accent)' : undefined }}
              >
                List
              </button>
              <button
                type="button"
                onClick={() => setTaskMode('board')}
                className="mob-pill"
                style={{ borderColor: taskMode === 'board' ? 'var(--accent)' : undefined, color: taskMode === 'board' ? 'var(--accent)' : undefined }}
              >
                Board
              </button>
            </div>
          )}
        </div>

        {/* Segmented [Worktrees | Tasks] */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 4 }}>
          {(
            [
              { id: 'worktrees', label: workspaces.length > 0 ? `Worktrees (${workspaces.length})` : 'Worktrees' },
              { id: 'tasks', label: tasks.length > 0 ? `Tasks (${tasks.length})` : 'Tasks' },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                style={{
                  border: 0,
                  borderRadius: 9,
                  minHeight: 34,
                  fontSize: 12.5,
                  fontWeight: active ? 650 : 500,
                  background: active ? 'var(--surface-2)' : 'transparent',
                  color: active ? 'var(--fg-editor)' : 'var(--fg-muted)',
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {subTab === 'worktrees' ? (
          <>
            {pinnedWs.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--wb-quant)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                  Pinned ({pinnedWs.length})
                </span>
                {pinnedWs.map(renderWsRow)}
              </section>
            )}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {pinnedWs.length > 0 && (
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                  Other ({unpinnedWs.length})
                </span>
              )}
              {unpinnedWs.map(renderWsRow)}
            </section>
          </>
        ) : taskMode === 'board' ? (
          /* Horizontal Kanban Board */
          <div className="mob-scroll-x" style={{ alignItems: 'stretch', gap: 10, paddingBottom: 4 }}>
            {BOARD_COLUMNS.map((col) => (
              <div
                key={col.label}
                style={{
                  minWidth: 235,
                  maxWidth: 235,
                  background: 'var(--surface-0)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 14,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                  <span style={{ color: col.color }}>{col.label}</span>
                  {col.rows.length > 0 && (
                    <span className="mob-mono" style={{ color: 'var(--fg-muted)' }}>{col.rows.length}</span>
                  )}
                </div>
                {col.rows.map((t) => (
                  <div key={t.id} className="mob-card" style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <div style={{ fontSize: 13, fontWeight: 650 }}>{t.title}</div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 11, color: palette.workbenches[t.workbench].accent, fontWeight: 600 }}>
                        {palette.workbenches[t.workbench].label}
                      </span>
                      <button
                        type="button"
                        onClick={() => void launchSessionForTask(t)}
                        className="mob-pill"
                        style={{ fontSize: 10.5, padding: '2px 7px' }}
                      >
                        Start
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {filteredTasks.map((t) => {
              const wb = palette.workbenches[t.workbench];
              const st = t.status.toLowerCase();
              const isDone = ['completed', 'succeeded', 'done'].includes(st);
              const statusLabel =
                st === 'in_progress' || st === 'running' || st === 'active'
                  ? 'In Progress'
                  : st === 'blocked' || st === 'needs_review'
                    ? 'Needs Review'
                    : isDone
                      ? 'Done'
                      : st === 'cancelled'
                        ? 'Stopped'
                        : st === 'failed'
                          ? 'Needs Retry'
                          : '';
              return (
                <div key={t.id} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 650, textDecoration: isDone ? 'line-through' : undefined, opacity: isDone ? 0.65 : 1 }}>
                        {t.title}
                      </div>
                      <div style={{ fontSize: 11.5, marginTop: 3 }}>
                        <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                        {statusLabel && <span style={{ color: 'var(--fg-muted)' }}> · {statusLabel}</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        onClick={() => void launchSessionForTask(t)}
                        className="mob-btn"
                        style={{ minHeight: 30, fontSize: 11.5, padding: '0 9px' }}
                      >
                        Start
                      </button>
                      {!isDone && (
                        <button
                          type="button"
                          aria-label={`Complete ${t.title}`}
                          onClick={async () => {
                            try {
                              await core.work.completeTask(t.id, t.status);
                              showToast('Completed');
                              await loadAll();
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="mob-btn"
                          style={{ minHeight: 30, width: 30, padding: 0, color: 'var(--task-done)' }}
                        >
                          <CheckIcon size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete ${t.title}`}
                        onClick={async () => {
                          try {
                            await core.work.deleteTask(t.id);
                            showToast('Task deleted');
                            await loadAll();
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : String(err));
                          }
                        }}
                        className="mob-btn mob-btn-danger"
                        style={{ minHeight: 30, width: 30, padding: 0 }}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <BottomSearchBar
        value={query}
        onChange={setQuery}
        placeholder={subTab === 'worktrees' ? 'Search repositories & branches…' : 'Search tasks…'}
        primaryLabel={subTab === 'tasks' ? 'Task' : undefined}
        onPressPrimary={subTab === 'tasks' ? () => setNewTaskOpen(true) : undefined}
      />

      {newTaskOpen && (
        <div className="mob-sheet-backdrop" onClick={() => setNewTaskOpen(false)}>
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>New Task</span>
              <button type="button" onClick={() => setNewTaskOpen(false)} className="mob-btn" style={{ minHeight: 32, width: 32, padding: 0 }}>
                <CloseIcon size={15} />
              </button>
            </div>
            <input
              type="text"
              className="mob-input"
              placeholder="Task goal…"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <div className="mob-scroll-x">
              {(['copilot', 'coding', 'research', 'quant'] as const).map((wb) => (
                <button
                  key={wb}
                  type="button"
                  onClick={() => setNewWb(wb)}
                  className="mob-pill"
                  style={{
                    borderColor: newWb === wb ? palette.workbenches[wb].accent : undefined,
                    color: newWb === wb ? palette.workbenches[wb].accent : undefined,
                  }}
                >
                  <WorkbenchOwlImage workbench={wb} size={14} />
                  <span>{palette.workbenches[wb].label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!newTitle.trim()}
              onClick={async () => {
                try {
                  await core.work.createTask({
                    title: newTitle,
                    workbench: newWb,
                    workspaceId: workspaces[0]?.id,
                  });
                  setNewTitle('');
                  setNewTaskOpen(false);
                  showToast('Task created');
                  await loadAll();
                } catch (err) {
                  showToast(err instanceof Error ? err.message : String(err));
                }
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 42 }}
            >
              Create Task
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
