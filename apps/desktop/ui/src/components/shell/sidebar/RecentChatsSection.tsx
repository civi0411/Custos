import React, { useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { Session } from '@/types';

export interface RecentChatsSectionProps {
  allSessions: Session[];
  activeSessionId?: string;
  filterQuery: string;
  onSelectSession?: (id: string) => void;
  onNewSession?: () => void;
  onDeleteSession?: (id: string) => void | Promise<void>;
  onRenameSession?: (id: string, title: string) => void | Promise<void>;
  onClearEmptySessions?: () => void | Promise<void>;
}

export const RecentChatsSection: React.FC<RecentChatsSectionProps> = ({
  allSessions,
  activeSessionId,
  filterQuery,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRenameSession,
  onClearEmptySessions,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [showAll, setShowAll] = useState(false);

  const visibleSessions = allSessions.filter((s) => !s.id.startsWith('subthread:'));
  const q = filterQuery.trim().toLowerCase();
  const filtered = q
    ? visibleSessions.filter((s) => (s.title || '').toLowerCase().includes(q))
    : visibleSessions;

  const emptyCount = visibleSessions.filter(
    (s) => !s.taskId && (s.messages?.length ?? 0) === 0 && (!s.title || s.title === 'New chat' || s.title === 'Untitled chat')
  ).length;

  const visible = showAll || q ? filtered : filtered.slice(0, 8);

  const startRename = (s: Session) => {
    setEditingId(s.id);
    setDraftTitle(s.title && s.title !== 'New chat' ? s.title : '');
  };

  const commitRename = async (id: string) => {
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (!trimmed || !onRenameSession) return;
    await onRenameSession(id, trimmed);
  };

  return (
    <CollapsibleSection
      title="Recent Chats"
      count={allSessions.length}
      storageKey="custos.copilot.recent-chats"
      actions={
        <div className="flex items-center gap-2">
          {emptyCount >= 2 && onClearEmptySessions && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onClearEmptySessions();
              }}
              title={`Delete ${emptyCount} empty "New chat" drafts`}
              className="text-[10px] text-fg-subtle hover:text-fg-editor cursor-pointer"
            >
              Clear empty
            </button>
          )}
          {onNewSession && (
            <button
              type="button"
              onClick={onNewSession}
              className="text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer font-medium"
            >
              + New
            </button>
          )}
        </div>
      }
      bodyClassName="space-y-0.5"
    >
      {filtered.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-fg-subtle">
          {q ? 'No chats match filter.' : 'No recent chats yet.'}
        </div>
      ) : (
        <>
          {visible.map((s) => {
            const isEditing = editingId === s.id;
            const isActive = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                data-sidebar-active={isActive ? 'true' : undefined}
                onClick={() => !isEditing && onSelectSession?.(s.id)}
                onDoubleClick={() => onRenameSession && startRename(s)}
                onContextMenu={(e) => {
                  if (isEditing) return;
                  e.preventDefault();
                  e.stopPropagation();
                  contextMenuService.open(
                    e.clientX,
                    e.clientY,
                    [
                      { id: 'open-chat', label: 'Open Chat', execute: () => onSelectSession?.(s.id) },
                      ...(onRenameSession
                        ? [{ id: 'rename-chat', label: 'Rename Chat…', execute: () => startRename(s) }]
                        : []),
                      ...(onDeleteSession
                        ? [{
                            id: 'delete-chat',
                            label: 'Delete Chat',
                            danger: true,
                            separatorBefore: true,
                            execute: () => void onDeleteSession(s.id),
                          }]
                        : []),
                    ],
                    s,
                    e.currentTarget,
                  );
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (isEditing || e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSession?.(s.id);
                  } else if (e.key === 'F2' && onRenameSession) {
                    e.preventDefault();
                    startRename(s);
                  }
                }}
                className={`group w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg text-left text-[11px] transition cursor-pointer ${
                  isActive
                    ? 'bg-surface-2 text-fg-editor font-medium rounded-l-none border-l-2 border-l-workbench-accent'
                    : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
                }`}
              >
                {isEditing ? (
                  <div className="flex flex-1 items-center gap-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      placeholder="Chat title…"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void commitRename(s.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingId(null);
                        }
                      }}
                      onBlur={() => void commitRename(s.id)}
                      className="min-w-0 flex-1 rounded border border-border-default bg-canvas px-1.5 py-0.5 text-[11px] text-fg-editor outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void commitRename(s.id)}
                      className="p-0.5 text-task-active hover:bg-surface-3 rounded cursor-pointer"
                      aria-label="Save chat title"
                    >
                      <Check className="size-3" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setEditingId(null)}
                      className="p-0.5 text-fg-subtle hover:text-fg-editor rounded cursor-pointer"
                      aria-label="Cancel rename"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="truncate flex-1">{s.title || 'Untitled chat'}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {(s.messages?.length ?? 0) > 0 && (
                        <span className="font-mono text-[9.5px] text-fg-subtle group-hover:hidden">
                          {s.messages?.length}
                        </span>
                      )}
                      {onRenameSession && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startRename(s);
                          }}
                          title="Rename chat"
                          aria-label={`Rename ${s.title || 'chat'}`}
                          className="p-0.5 rounded text-fg-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-fg-editor hover:bg-surface-3 transition cursor-pointer"
                        >
                          <Pencil className="size-2.5" />
                        </button>
                      )}
                      {onDeleteSession && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteSession(s.id);
                          }}
                          title="Delete chat"
                          aria-label={`Delete ${s.title || 'chat'}`}
                          className="p-0.5 rounded text-fg-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-task-failed hover:bg-surface-3 transition cursor-pointer"
                        >
                          <Trash2 className="size-2.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {!q && filtered.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAll((prev) => !prev)}
              className="w-full px-2 py-1 text-left text-[10.5px] text-fg-subtle hover:text-fg-editor transition cursor-pointer"
            >
              {showAll ? 'Show fewer chats' : `Show all ${filtered.length} chats…`}
            </button>
          )}
        </>
      )}
    </CollapsibleSection>
  );
};
