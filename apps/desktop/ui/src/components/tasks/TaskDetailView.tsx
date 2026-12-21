import React, { useEffect, useState } from 'react';
import { Task, TaskStatus, ExecutionWorkspace } from '@/types/domain';
import { Session } from '@/types';
import { getPackInfo, getTaskBucket } from './types';
import { TaskDeliverables } from './TaskDeliverables';
import { useAppContext } from '@/context/AppContext';
import { confirmDialog } from '@/components/common/ConfirmModal';
import {
  ArrowLeft,
  Check,
  CircleDot,
  CheckCircle2,
  MessageSquare,
  FolderGit2,
  ListChecks,
  Pencil,
  Plus,
  ExternalLink,
  Trash2,
  X,
} from 'lucide-react';

interface TaskDetailViewProps {
  task: Task;
  sessions: Session[];
  workspaces: ExecutionWorkspace[];
  onBack: () => void;
  onOpenSession: (sessionId: string) => void;
  onNewSessionForTask: (taskId: string) => void;
  onAdvanceStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  onCompleteTask: (taskId: string, summary?: string) => Promise<void>;
  onCancelTask: (taskId: string, reason?: string) => Promise<void>;
  onAttachWorkspace?: (taskId: string, workspaceId: string) => Promise<void>;
  onDeleteTask?: (taskId: string) => Promise<void>;
}

export const TaskDetailView: React.FC<TaskDetailViewProps> = ({
  task,
  sessions,
  workspaces,
  onBack,
  onOpenSession,
  onNewSessionForTask,
  onAdvanceStatus,
  onCompleteTask,
  onCancelTask,
  onAttachWorkspace,
  onDeleteTask,
}) => {
  const bucket = getTaskBucket(task.status);
  const packInfo = getPackInfo(task.contract?.pack_id || task.metadata?.pack_id);
  const criteria = task.contract?.criteria || (task as any).active_contract_revision?.criteria || [];
  const taskSessions = sessions.filter((s) => (s.task_id || s.taskId) === task.id);

  const { updateTask } = useAppContext();
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title || '');
  const [isEditingDesc, setIsEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(task.contract?.description || '');
  const [newCriterion, setNewCriterion] = useState('');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>(
    task.metadata?.workspace_id || ''
  );

  useEffect(() => {
    setSelectedWorkspaceId(task.metadata?.workspace_id || '');
    setTitleDraft(task.title || '');
    setIsEditingTitle(false);
    setDescDraft(task.contract?.description || '');
    setIsEditingDesc(false);
    setNewCriterion('');
  }, [task.id, task.metadata?.workspace_id, task.title, task.contract?.description]);

  const commitTitleRename = async () => {
    const trimmed = titleDraft.trim();
    setIsEditingTitle(false);
    if (!trimmed || trimmed === task.title) return;
    try {
      await updateTask(task.id, { title: trimmed });
    } catch {}
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) {
        if (isEditingTitle) return;
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, isEditingTitle]);

  const boundWorkspace = workspaces.find(
    (w) => w.id === (task.metadata?.workspace_id || selectedWorkspaceId)
  );

  const handleStatusChange = async (newStatus: string) => {
    setIsUpdatingStatus(true);
    try {
      if (newStatus === 'Done' || newStatus === 'succeeded') {
        await onCompleteTask(task.id, 'Task verified and completed');
      } else if (newStatus === 'Cancelled' || newStatus === 'cancelled') {
        await onCancelTask(task.id, 'Cancelled by user');
      } else {
        await onAdvanceStatus(task.id, newStatus as TaskStatus);
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleWorkspaceChange = async (wsId: string) => {
    setSelectedWorkspaceId(wsId);
    if (onAttachWorkspace) {
      await onAttachWorkspace(task.id, wsId);
    }
  };

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-y-auto pr-1 scrollbar-sleek">
      {/* Top Header Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border-default/80">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-3 py-1.5 text-xs font-medium text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Tasks</span>
          </button>

          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${packInfo.badgeClass}`}
          >
            {packInfo.label}
          </span>
        </div>

        {/* Status Dropdown & Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-2.5 py-1 text-xs">
            <span className="text-[11px] text-fg-muted mr-1">Status:</span>
            <select
              aria-label="Task status"
              value={(() => {
                const s = String(task.status || 'draft').toLowerCase();
                if (s === 'active') return 'running';
                if (s === 'done') return 'succeeded';
                return s;
              })()}
              disabled={isUpdatingStatus}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="wb-select-bare bg-transparent font-medium text-fg-editor cursor-pointer"
            >
              <option value="draft">Draft</option>
              <option value="queued">Queued</option>
              <option value="running">In Progress</option>
              <option value="blocked">Needs Review</option>
              <option value="succeeded">Done</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => onNewSessionForTask(task.id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3 py-1.5 text-xs font-semibold text-on-accent shadow-xs hover:opacity-90 active:scale-98 transition-all"
          >
            <MessageSquare className="size-3.5" />
            <span>Start Conversation</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 @[680px]:grid-cols-3 gap-6 pt-5">
        {/* Left Column: Spec, Criteria, Conversations (Span 2) */}
        <div className="@[680px]:col-span-2 space-y-6">
          {/* Title & Description Box */}
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-xs">
            {isEditingTitle ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitTitleRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setTitleDraft(task.title || '');
                      setIsEditingTitle(false);
                    }
                  }}
                  onBlur={() => void commitTitleRename()}
                  className="flex-1 rounded-lg border border-border-default bg-canvas px-2.5 py-1 text-lg font-semibold text-fg-editor outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void commitTitleRename()}
                  className="p-1.5 rounded-lg text-task-active hover:bg-surface-2 cursor-pointer"
                  aria-label="Save task title"
                >
                  <Check className="size-4" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setTitleDraft(task.title || '');
                    setIsEditingTitle(false);
                  }}
                  className="p-1.5 rounded-lg text-fg-muted hover:bg-surface-2 cursor-pointer"
                  aria-label="Cancel rename"
                >
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <div className="group/title flex items-center gap-2">
                <h1
                  onClick={() => setIsEditingTitle(true)}
                  title="Click to rename task"
                  className="text-xl font-semibold tracking-tight text-fg-editor cursor-pointer hover:underline"
                >
                  {task.title}
                </h1>
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  className="inline-flex size-6 items-center justify-center rounded text-fg-subtle opacity-0 group-hover/title:opacity-100 focus-visible:opacity-100 hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                  aria-label="Rename task"
                >
                  <Pencil className="size-3.5" />
                </button>
              </div>
            )}

            {isEditingDesc ? (
              <div className="mt-3 space-y-2">
                <textarea
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  rows={3}
                  placeholder="Describe task goal & constraints…"
                  className="w-full rounded-lg border border-border-default bg-canvas px-2.5 py-1.5 text-xs text-fg-editor focus:outline-none focus:border-border-focus"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void updateTask(task.id, { description: descDraft });
                      setIsEditingDesc(false);
                    }}
                    className="rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => { setDescDraft(task.contract?.description || ''); setIsEditingDesc(false); }}
                    className="rounded px-2 py-1 text-[11px] text-fg-muted hover:bg-surface-2 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="group/desc mt-3 flex items-start justify-between gap-2">
                {task.contract?.description &&
                !/^(?:engineering|assistant|coding|copilot|research|quant)\s+conversation\s+task$/i.test(
                  task.contract.description.trim(),
                ) ? (
                  <div className="text-xs leading-relaxed text-fg-muted whitespace-pre-wrap">
                    {task.contract.description}
                  </div>
                ) : (
                  <p className="text-xs italic text-fg-muted/60">No description.</p>
                )}
                <button
                  type="button"
                  onClick={() => setIsEditingDesc(true)}
                  className="opacity-0 group-hover/desc:opacity-100 rounded p-1 text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer shrink-0"
                  title="Edit description"
                >
                  <Pencil className="size-3" />
                </button>
              </div>
            )}
          </div>

          {/* Acceptance Criteria Checklist (Orca Criteria Supervision) */}
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-border-muted/50">
              <div className="flex items-center gap-2">
                <ListChecks className="size-4 text-workbench-accent" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-editor">
                  Acceptance Criteria
                </h2>
              </div>
              {criteria.length > 0 && (
                <span className="font-mono text-[11px] text-fg-muted tabular-nums">
                  {criteria.length} {criteria.length === 1 ? 'criterion' : 'criteria'}
                </span>
              )}
            </div>

            {criteria.length === 0 ? (
              <p className="py-4 text-xs text-fg-muted text-center italic">
                No acceptance criteria defined yet. Add criteria to verify task outcome.
              </p>
            ) : (
              <ul className="divide-y divide-border-muted/30 pt-1">
                {criteria.map((c: any, i: number) => (
                  <li
                    key={`${c.name}-${i}`}
                    className="flex items-start justify-between gap-3 py-3 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5">
                        {bucket === 'done' ? (
                          <CheckCircle2 className="size-4 text-task-active" />
                        ) : (
                          <CircleDot className="size-4 text-fg-muted" />
                        )}
                      </div>
                      <div className="space-y-0.5">
                        <div className="font-medium text-fg-editor">{c.name || (c as any).rubric || (c as any).criterion_id}</div>
                        {c.description && (
                          <div className="text-[11px] text-fg-muted">{c.description}</div>
                        )}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider ${
                        c.mandatory
                          ? 'bg-task-blocked/10 text-task-blocked border border-task-blocked/30'
                          : 'bg-surface-3 text-fg-muted'
                      }`}
                    >
                      {c.mandatory ? 'Required' : 'Optional'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const rubric = newCriterion.trim();
                if (!rubric) return;
                const next = [
                  ...criteria.map((c: any) => ({
                    ...c,
                    criterion_id: c.criterion_id,
                    rubric: c.rubric || c.name,
                    pack: c.pack || task.contract?.pack_id || 'assistant',
                  })),
                  { rubric, pack: task.contract?.pack_id || 'assistant' },
                ];
                void updateTask(task.id, { criteria: next });
                setNewCriterion('');
              }}
              className="mt-3 flex items-center gap-2 pt-3 border-t border-border-muted/40"
            >
              <input
                type="text"
                value={newCriterion}
                onChange={(e) => setNewCriterion(e.target.value)}
                placeholder="Add acceptance criterion…"
                className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-fg-editor focus:outline-none focus:border-border-focus"
              />
              <button
                type="submit"
                disabled={!newCriterion.trim()}
                className="shrink-0 rounded-lg border border-border-muted bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-fg-editor hover:bg-surface-3 disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>

          <TaskDeliverables taskId={task.id} />

          {/* Linked Conversations Section (Orca Continuity Trace) */}
          <div className="rounded-xl border border-border-default bg-surface-1 p-5 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-border-muted/50">
              <div className="flex items-center gap-2">
                <MessageSquare className="size-4 text-workbench-accent" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-editor">
                  Conversations
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNewSessionForTask(task.id)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-workbench-accent hover:underline"
              >
                <Plus className="size-3" />
                <span>New Conversation</span>
              </button>
            </div>

            {taskSessions.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-xs text-fg-muted">No conversation has been attached to this task yet.</p>
                <button
                  type="button"
                  onClick={() => onNewSessionForTask(task.id)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:border-border-emphasis transition-colors"
                >
                  <MessageSquare className="size-3.5" />
                  <span>Start First Conversation</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-border-muted/30 pt-1">
                {taskSessions.map((session) => (
                  <button
                    type="button"
                    key={session.id}
                    onClick={() => onOpenSession(session.id)}
                    className="w-full text-left group flex items-center justify-between gap-3 py-3 cursor-pointer hover:bg-surface-2/60 rounded-lg px-2.5 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MessageSquare className="size-3.5 text-workbench-accent shrink-0" />
                      <div className="truncate">
                        <div className="text-xs font-medium text-fg-editor group-hover:text-workbench-accent truncate">
                          {session.title || 'Untitled conversation'}
                        </div>
                        {session.preview && !/^status:\s*/i.test(session.preview.trim()) && (
                          <div className="text-[10.5px] text-fg-muted truncate">
                            {session.preview}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {(() => {
                        const raw = session.created_at || session.time;
                        if (!raw) return null;
                        const d = new Date(raw);
                        if (Number.isNaN(d.getTime())) return null;
                        return (
                          <span className="text-[10px] text-fg-muted">
                            {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          </span>
                        );
                      })()}
                      <span className="inline-flex items-center gap-1 rounded bg-surface-3 px-2 py-0.5 text-[11px] text-fg-editor group-hover:bg-workbench-accent group-hover:text-on-accent transition-colors">
                        <span>Open</span>
                        <ExternalLink className="size-2.5" />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Execution Workspace, Metadata, Budget (Span 1) */}
        <div className="space-y-6">
          {/* Workspace Card */}
          <div className="rounded-xl border border-border-default bg-surface-1 p-4 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-fg-editor">
              <FolderGit2 className="size-4 text-workbench-accent" />
              <span>Workspace</span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`task-repo-${task.id}`} className="text-[10px] uppercase tracking-wider text-fg-muted">Repository</label>
              <select
                id={`task-repo-${task.id}`}
                value={selectedWorkspaceId}
                disabled={!onAttachWorkspace}
                title={!onAttachWorkspace ? 'Workspace binding is read-only in this view' : undefined}
                onChange={(e) => handleWorkspaceChange(e.target.value)}
                className="w-full rounded-lg border border-border-default bg-surface-2 px-2.5 py-1.5 text-xs text-fg-editor focus:border-border-emphasis focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="">(No specific workspace)</option>
                {workspaces.map((w) => {
                  const br = w.active_branch || w.activeBranch || w.branch;
                  return (
                    <option key={w.id} value={w.id}>
                      {w.name} {br ? `(${br})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {boundWorkspace && (
              <div className="rounded-lg bg-surface-2 p-2.5 text-[11px] space-y-1">
                <div className="flex items-center justify-between text-fg-muted">
                  <span>Branch:</span>
                  <span className="font-mono text-fg-editor">
                    {boundWorkspace.active_branch || boundWorkspace.activeBranch || boundWorkspace.branch || 'main'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-fg-muted">
                  <span>Base commit:</span>
                  <span className="font-mono text-fg-editor">
                    {boundWorkspace.base_commit_hash?.slice(0, 7) || 'HEAD'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Budget (only when explicitly configured) */}
          {(task.contract?.budget_tokens || task.contract?.max_cost_usd) && (
            <div className="rounded-xl border border-border-default bg-surface-1 p-4 shadow-xs space-y-3">
              <h3 className="text-xs font-semibold text-fg-editor">Limits</h3>
              <div className="space-y-2 text-xs">
                {task.contract?.budget_tokens && (
                  <div className="flex items-center justify-between text-fg-muted">
                    <span>Token Limit:</span>
                    <span className="font-mono text-fg-editor">
                      {(task.contract.budget_tokens / 1000).toFixed(0)}k tokens
                    </span>
                  </div>
                )}
                {task.contract?.max_cost_usd && (
                  <div className="flex items-center justify-between text-fg-muted">
                    <span>Max Cost:</span>
                    <span className="font-mono text-fg-editor">${task.contract.max_cost_usd}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Task Info & Timestamps */}
          <div className="rounded-xl border border-border-default bg-surface-1 p-4 shadow-xs space-y-2 text-[11px] text-fg-muted">
            <div className="flex items-center justify-between">
              <span>Created:</span>
              <span className="text-fg-editor tabular-nums">
                {new Date(task.created_at).toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Updated:</span>
              <span className="text-fg-editor tabular-nums">
                {new Date(task.updated_at || task.created_at).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Danger zone: Cancel or Delete Task */}
          <div className="pt-2 space-y-2">
            {!['cancelled', 'canceled', 'succeeded', 'failed', 'completed', 'done'].includes(task.status.toLowerCase()) && (
              <button
                type="button"
                onClick={() => void onCancelTask(task.id, 'User cancelled task')}
                className="w-full rounded-lg border border-border-default bg-surface-1 px-3 py-2 text-xs font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              >
                Cancel Task
              </button>
            )}
            {onDeleteTask && (
              <button
                type="button"
                onClick={async () => {
                  const confirmed = await confirmDialog({
                    title: 'Delete Task',
                    message: `Delete task "${task.title || task.id}"? This cannot be undone.`,
                    confirmLabel: 'Delete',
                    danger: true,
                  });
                  if (confirmed) void onDeleteTask(task.id);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-task-failed/20 bg-task-failed/5 px-3 py-2 text-xs font-medium text-task-failed hover:bg-task-failed/10 hover:border-task-failed/30 transition-colors cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>Delete Task</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
