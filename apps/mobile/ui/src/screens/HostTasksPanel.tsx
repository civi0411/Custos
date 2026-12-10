import React, { useState } from 'react';
import type { MobileTask, MobileWorkbenchId } from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../components/MobileBotAvatar';
import { CheckIcon, CloseIcon, TrashIcon } from '../components/MobileIcons';

export const HostTasksPanel: React.FC<{
  tasks: MobileTask[];
  taskMode: 'list' | 'board';
  onStartTask: (task: MobileTask) => void;
  onCompleteTask: (task: MobileTask) => Promise<void>;
  onDeleteTask: (task: MobileTask) => Promise<void>;
}> = ({ tasks, taskMode, onStartTask, onCompleteTask, onDeleteTask }) => {
  const { palette } = useMobileCore();
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);

  if (taskMode === 'board') {
    const columns = [
      {
        label: 'Draft',
        color: 'var(--fg-muted)',
        rows: tasks.filter((t) =>
          ['draft', 'queued', 'pending', 'backlog', 'created'].includes(t.status.toLowerCase()),
        ),
      },
      {
        label: 'In Progress',
        color: 'var(--accent)',
        rows: tasks.filter((t) =>
          ['running', 'active', 'in_progress'].includes(t.status.toLowerCase()),
        ),
      },
      {
        label: 'Needs Review',
        color: 'var(--task-blocked)',
        rows: tasks.filter((t) =>
          ['blocked', 'verifying', 'review', 'needs_review'].includes(t.status.toLowerCase()),
        ),
      },
      {
        label: 'Completed',
        color: 'var(--task-done)',
        rows: tasks.filter((t) =>
          ['completed', 'succeeded', 'done', 'cancelled'].includes(t.status.toLowerCase()),
        ),
      },
    ];

    return (
      <div className="mob-scroll-x mob-snap-x" style={{ alignItems: 'stretch', gap: 10, paddingBottom: 6 }}>
        {columns.map((col) => (
          <div
            key={col.label}
            style={{
              minWidth: 250,
              maxWidth: 250,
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, padding: '0 2px' }}>
              <span style={{ color: col.color }}>{col.label}</span>
              <span className="mob-mono" style={{ color: 'var(--fg-muted)' }}>{col.rows.length}</span>
            </div>
            {col.rows.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', padding: '12px 4px' }}>Empty</div>
            ) : (
              col.rows.map((t) => (
                <div key={t.id} className="mob-card" style={{ padding: 11, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 650, lineHeight: 1.35 }}>{t.title}</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 11.5, color: palette.workbenches[t.workbench].accent, fontWeight: 600 }}>
                      {palette.workbenches[t.workbench].label}
                    </span>
                    <button
                      type="button"
                      onClick={() => onStartTask(t)}
                      className="mob-btn"
                      style={{ minHeight: 34, fontSize: 11.5, padding: '0 10px' }}
                    >
                      Start
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ))}
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <div className="mob-group">
        <div className="mob-row-static" style={{ justifyContent: 'center', color: 'var(--fg-muted)', fontSize: 13, padding: 24 }}>
          No tasks yet. Tap + Task below to create one.
        </div>
      </div>
    );
  }

  return (
    <div className="mob-group">
      {tasks.map((t) => {
        const wb = palette.workbenches[t.workbench];
        const st = t.status.toLowerCase();
        const isDone = ['completed', 'succeeded', 'done'].includes(st);
        const armed = confirmDeleteTaskId === t.id;
        return (
          <div key={t.id} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 9 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 650, textDecoration: isDone ? 'line-through' : undefined, opacity: isDone ? 0.65 : 1 }}>
                {t.title}
              </div>
              <div style={{ fontSize: 11.5, marginTop: 2, color: 'var(--fg-muted)' }}>
                <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                {` · ${t.status}`}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => onStartTask(t)}
                className="mob-btn"
                style={{ minHeight: 38, fontSize: 12.5, flex: 1 }}
              >
                Start Session
              </button>
              {!isDone && (
                <button
                  type="button"
                  aria-label={`Complete ${t.title}`}
                  onClick={() => void onCompleteTask(t)}
                  className="mob-btn"
                  style={{ minHeight: 38, width: 42, padding: 0, color: 'var(--task-done)' }}
                >
                  <CheckIcon size={15} />
                </button>
              )}
              <button
                type="button"
                aria-label={`Delete ${t.title}`}
                onClick={() => {
                  if (!armed) {
                    setConfirmDeleteTaskId(t.id);
                    return;
                  }
                  setConfirmDeleteTaskId(null);
                  void onDeleteTask(t);
                }}
                className="mob-btn mob-btn-danger"
                style={{ minHeight: 38, padding: armed ? '0 10px' : 0, width: armed ? undefined : 42, fontSize: 12 }}
              >
                {armed ? 'Confirm?' : <TrashIcon size={15} />}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const NewTaskSheet: React.FC<{
  onCreate: (title: string, workbench: MobileWorkbenchId) => Promise<void>;
  onClose: () => void;
}> = ({ onCreate, onClose }) => {
  const { palette, workbenchStates, isWorkbenchEnabled, showToast } = useMobileCore();
  const [title, setTitle] = useState('');
  const [wb, setWb] = useState<MobileWorkbenchId>(() =>
    isWorkbenchEnabled('coding') ? 'coding' : 'copilot',
  );

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="mob-grabber" />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 16.5, fontWeight: 700 }}>New Task</span>
          <button type="button" aria-label="Close new task" onClick={onClose} className="mob-icon-btn">
            <CloseIcon size={18} />
          </button>
        </div>
        <input
          type="text"
          className="mob-input"
          placeholder="Task goal…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="mob-scroll-x">
          {(['copilot', 'coding', 'research', 'quant'] as const).map((id) => {
            const enabled = isWorkbenchEnabled(id);
            const state = workbenchStates[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (!enabled) {
                    const label = palette.workbenches[id].label;
                    showToast(
                      state === 'disabled'
                        ? `${label} is turned off on host. Enable it from ${label} tab or Settings → Storage on Custos Desktop.`
                        : `${label} is not installed on host. Download & enable it on Custos Desktop.`,
                    );
                    return;
                  }
                  setWb(id);
                }}
                className="mob-pill"
                style={{
                  opacity: enabled ? 1 : 0.52,
                  borderColor: wb === id ? palette.workbenches[id].accent : undefined,
                  color: wb === id ? palette.workbenches[id].accent : undefined,
                  background: wb === id ? palette.workbenches[id].softBg : undefined,
                }}
              >
                <WorkbenchOwlImage workbench={id} size={14} />
                <span>{palette.workbenches[id].label}</span>
                {!enabled && (
                  <span style={{ fontSize: 10, color: 'var(--fg-muted)' }}>
                    {state === 'disabled' ? '· Off' : '· Not installed'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={!title.trim() || !isWorkbenchEnabled(wb)}
          onClick={() => void onCreate(title, wb)}
          className="mob-btn mob-btn-primary"
          style={{ minHeight: 44 }}
        >
          Create Task
        </button>
      </div>
    </div>
  );
};
