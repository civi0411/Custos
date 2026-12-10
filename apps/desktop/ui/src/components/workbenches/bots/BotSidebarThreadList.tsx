import React, { useState } from 'react';
import { Check, GitBranch, Loader2, MessageSquare, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { PersonaThreadSummary } from '@/api/personas_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

export interface BotSidebarThreadListProps {
  personaId: string;
  threads: PersonaThreadSummary[];
  activePersonaId?: string;
  activeThreadId?: string;
  onSelectThread: (personaId: string, threadId?: string) => void;
  onOpenWorkspaceInStudio?: (workspaceId: string) => void;
  onRefresh: () => void;
}

export const BotSidebarThreadList: React.FC<BotSidebarThreadListProps> = ({
  personaId,
  threads,
  activePersonaId,
  activeThreadId,
  onSelectThread,
  onOpenWorkspaceInStudio,
  onRefresh,
}) => {
  const isOwnerSelected = activePersonaId === personaId;
  const homeId = `dm:${personaId}`;
  const homeThread = threads.find((t) => t.is_home || t.id === homeId);
  const topicThreads = threads.filter((t) => !t.is_home && t.id !== homeId);
  const isHomeActive = isOwnerSelected && (!activeThreadId || activeThreadId === homeId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const commitRename = async (id: string) => {
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (!trimmed) return;
    await daemonClient.personas.updatePersonaRoom({ room_id: id, title: trimmed });
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    onRefresh();
  };

  return (
    <div className="ml-4 pl-2 border-l border-border-subtle/70 space-y-0.5 py-0.5">
      <button
        type="button"
        onClick={() => onSelectThread(personaId, undefined)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          contextMenuService.open(
            e.clientX,
            e.clientY,
            [
              { id: 'open-home', label: 'Open Home Chat', execute: () => onSelectThread(personaId, undefined) },
              {
                id: 'clear-home',
                label: 'Clear Home Chat',
                separatorBefore: true,
                execute: () =>
                  daemonClient.personas
                    .clearPersonaRoom(homeId)
                    .then(() => {
                      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                      onRefresh();
                    })
                    .catch(() => {}),
              },
            ],
            { id: homeId },
            e.currentTarget,
          );
        }}
        className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] transition cursor-pointer ${
          isHomeActive
            ? 'bg-surface-2 text-fg-editor font-medium'
            : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
        }`}
      >
        <MessageSquare className="size-3 shrink-0 opacity-75" />
        <span className="truncate flex-1">Home Chat</span>
        {homeThread && homeThread.active_workers.length > 0 && (
          <Loader2 className="size-2.5 animate-spin text-task-active shrink-0" />
        )}
      </button>

      {topicThreads.map((th) => {
        const selected = isOwnerSelected && activeThreadId === th.id;
        const isEditing = editingId === th.id;
        const deleteThread = () => {
          void daemonClient.personas
            .deletePersonaRoom(th.id)
            .then(() => {
              if (selected) onSelectThread(personaId, undefined);
              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
              onRefresh();
            })
            .catch(() => {});
        };
        return (
          <div key={th.id} className="space-y-0.5">
            {isEditing ? (
              <div className="flex items-center gap-1 px-1.5 py-0.5">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitRename(th.id);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingId(null);
                    }
                  }}
                  onBlur={() => void commitRename(th.id)}
                  className="min-w-0 flex-1 rounded border border-border-default bg-canvas px-1.5 py-0.5 text-[11px] text-fg-editor outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void commitRename(th.id)}
                  className="inline-flex size-6 items-center justify-center rounded text-task-active hover:bg-surface-2 cursor-pointer"
                  aria-label="Save thread title"
                >
                  <Check className="size-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setEditingId(null)}
                  className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-surface-2 cursor-pointer"
                  aria-label="Cancel rename"
                >
                  <X className="size-3" />
                </button>
              </div>
            ) : (
              <div
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  contextMenuService.open(
                    e.clientX,
                    e.clientY,
                    [
                      { id: 'open-th', label: 'Open Thread', execute: () => onSelectThread(personaId, th.id) },
                      {
                        id: 'rename-th',
                        label: 'Rename Thread…',
                        execute: () => {
                          setEditingId(th.id);
                          setDraftTitle(th.title);
                        },
                      },
                      {
                        id: 'clear-th',
                        label: 'Clear Messages',
                        execute: () =>
                          daemonClient.personas
                            .clearPersonaRoom(th.id)
                            .then(() => {
                              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                              onRefresh();
                            })
                            .catch(() => {}),
                      },
                      {
                        id: 'delete-th',
                        label: 'Delete Thread',
                        danger: true,
                        separatorBefore: true,
                        execute: deleteThread,
                      },
                    ],
                    th,
                    e.currentTarget,
                  );
                }}
                className={`group/th flex w-full items-center gap-0.5 rounded-md px-1 py-0.5 transition ${
                  selected
                    ? 'bg-surface-2 text-fg-editor font-medium'
                    : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectThread(personaId, th.id)}
                  onDoubleClick={() => {
                    setEditingId(th.id);
                    setDraftTitle(th.title);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-0.5 text-left text-[11px] cursor-pointer"
                >
                  <Sparkles className="size-3 shrink-0 opacity-70" />
                  <span className="truncate flex-1">{th.title}</span>
                  {th.needs_you_count > 0 ? (
                    <span className="size-1.5 rounded-full bg-task-blocked shrink-0" title="Needs your approval" />
                  ) : th.active_workers.length > 0 ? (
                    <Loader2 className="size-2.5 animate-spin text-task-active shrink-0" />
                  ) : null}
                </button>
                <div className="flex items-center gap-0.5 opacity-0 group-hover/th:opacity-100 group-focus-within/th:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(th.id);
                      setDraftTitle(th.title);
                    }}
                    title="Rename thread"
                    aria-label={`Rename ${th.title}`}
                    className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-3 cursor-pointer"
                  >
                    <Pencil className="size-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={deleteThread}
                    title="Delete thread"
                    aria-label={`Delete ${th.title}`}
                    className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-task-failed hover:bg-surface-3 cursor-pointer"
                  >
                    <Trash2 className="size-2.5" />
                  </button>
                </div>
              </div>
            )}

            {th.active_workers.map((w) => (
              <button
                key={w.item_id}
                type="button"
                onClick={() => w.workspace_id && onOpenWorkspaceInStudio?.(String(w.workspace_id))}
                title={w.workspace_name ? `Open ${w.workspace_name} in Studio` : w.title}
                className="ml-3 flex w-[calc(100%-0.75rem)] items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[10px] text-fg-subtle hover:bg-surface-2/60 hover:text-fg-editor cursor-pointer transition"
              >
                <GitBranch className="size-2.5 shrink-0 text-task-active" />
                <span className="truncate flex-1">{w.branch || w.workspace_name || w.title}</span>
              </button>
            ))}
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => onSelectThread(personaId, 'new')}
        className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[10.5px] transition cursor-pointer ${
          isOwnerSelected && activeThreadId === 'new'
            ? 'bg-surface-2 text-fg-editor font-medium'
            : 'text-fg-subtle hover:bg-surface-2/60 hover:text-fg-editor'
        }`}
      >
        <Plus className="size-3 shrink-0" />
        <span>New Topic Thread</span>
      </button>
    </div>
  );
};
