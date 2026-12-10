import React, { useEffect, useState } from 'react';
import { Check, Edit3, MessageSquarePlus, RotateCcw, ShieldAlert, Square, Trash2, X } from 'lucide-react';
import { PaneHeader } from '@/components/common/PaneHeader';
import { BotAvatar } from './BotAvatar';

export interface BotRoomHeaderProps {
  mode: 'persona' | 'room';
  target: any;
  isBoss: boolean;
  personas: any[];
  activeThreadId?: string;
  activeThreadTitle?: string;
  pendingItems: any[];
  hasLiveRun: boolean;
  onNewThread?: () => void;
  onSelectHomeThread?: () => void;
  onRenameThread?: (nextTitle: string) => Promise<void>;
  onDeleteThread?: () => Promise<void>;
  onCreateNewBot?: () => void;
  onEditPersona?: () => void;
  onClearConversation?: () => Promise<void>;
  onDeletePersona?: () => Promise<void>;
  onStopLiveRun?: () => Promise<void>;
  onScrollToApprovals?: () => void;
}

export const BotRoomHeader: React.FC<BotRoomHeaderProps> = ({
  target,
  isBoss,
  personas,
  activeThreadId,
  activeThreadTitle,
  pendingItems,
  hasLiveRun,
  onNewThread,
  onSelectHomeThread,
  onRenameThread,
  onDeleteThread,
  onCreateNewBot,
  onEditPersona,
  onClearConversation,
  onDeletePersona,
  onStopLiveRun,
  onScrollToApprovals,
}) => {
  const enabledSpecialistCount = personas.filter(
    (p) => p.id !== target.id && p.role_tier !== 'boss' && p.enabled !== false,
  ).length;
  const isTopicThread = Boolean(activeThreadId && activeThreadId.startsWith('thread:'));
  const isNewThreadDraft = activeThreadId === 'new';
  const [editingThread, setEditingThread] = useState(false);
  const [threadDraft, setThreadDraft] = useState(activeThreadTitle || '');

  useEffect(() => {
    setEditingThread(false);
    setThreadDraft(activeThreadTitle || '');
  }, [activeThreadId, activeThreadTitle]);

  const commitThreadRename = async () => {
    const trimmed = threadDraft.trim();
    setEditingThread(false);
    if (!trimmed || !onRenameThread) return;
    await onRenameThread(trimmed);
  };

  const overflowItems = [
    ...(onNewThread
      ? [{ id: 'new-thread', label: 'New Topic Thread', icon: <MessageSquarePlus size={12} />, onClick: onNewThread }]
      : []),
    ...(isTopicThread && onRenameThread
      ? [{ id: 'rename-thread', label: 'Rename Thread…', icon: <Edit3 size={12} />, onClick: () => { setThreadDraft(activeThreadTitle || ''); setEditingThread(true); } }]
      : []),
    ...(onEditPersona
      ? [{ id: 'edit', label: isBoss ? 'Edit Boss Settings' : 'Edit Bot Settings', icon: <Edit3 size={12} />, onClick: onEditPersona }]
      : []),
    ...(onCreateNewBot
      ? [{ id: 'new-bot', label: 'New Specialist Bot', icon: <MessageSquarePlus size={12} />, onClick: onCreateNewBot }]
      : []),
    ...(onClearConversation && !isNewThreadDraft
      ? [{ id: 'clear-conv', label: isTopicThread ? 'Clear Thread Messages' : 'Clear Home Chat', icon: <RotateCcw size={12} />, separatorBefore: true, onClick: () => void onClearConversation() }]
      : []),
    ...(isTopicThread && onDeleteThread
      ? [{ id: 'delete-thread', label: 'Delete Topic Thread', icon: <Trash2 size={12} />, danger: true, separatorBefore: true, onClick: () => void onDeleteThread() }]
      : []),
    ...(!isBoss && onDeletePersona
      ? [{ id: 'delete-bot', label: 'Delete Bot', icon: <Trash2 size={12} />, danger: true, separatorBefore: !isTopicThread, onClick: () => void onDeletePersona() }]
      : []),
  ];

  return (
    <PaneHeader
      leading={
        <div className="flex items-center gap-2 min-w-0">
          <BotAvatar
            botId={target.id}
            config={target.avatar}
            isBoss={isBoss}
            size={22}
            badge={
              hasLiveRun
                ? 'working'
                : pendingItems.length > 0
                  ? 'attention'
                  : !target.enabled
                    ? 'paused'
                    : null
            }
          />
          <button
            type="button"
            onClick={onSelectHomeThread}
            className="truncate text-xs font-semibold text-fg-editor hover:underline cursor-pointer"
          >
            {target.name}
          </button>
          {!isBoss && target.default_workbench && (
            <span className="hidden sm:inline-block shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted capitalize">
              {target.default_workbench === 'engineering' || target.default_workbench === 'coding'
                ? 'Coding'
                : target.default_workbench === 'assistant' || target.default_workbench === 'copilot'
                  ? 'Copilot'
                  : target.default_workbench}
            </span>
          )}
          {isTopicThread || isNewThreadDraft ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-fg-subtle text-xs">/</span>
              {editingThread ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={threadDraft}
                    onChange={(e) => setThreadDraft(e.target.value)}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void commitThreadRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingThread(false);
                      }
                    }}
                    onBlur={() => void commitThreadRename()}
                    className="w-40 rounded border border-border-default bg-canvas px-1.5 py-0.5 text-xs text-fg-editor outline-none"
                  />
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void commitThreadRename()} aria-label="Save thread title" className="inline-flex size-6 items-center justify-center rounded text-task-active hover:bg-surface-2 cursor-pointer">
                    <Check className="size-3" />
                  </button>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setEditingThread(false)} aria-label="Cancel rename" className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-surface-2 cursor-pointer">
                    <X className="size-3" />
                  </button>
                </div>
              ) : (
                <span
                  onClick={isTopicThread && onRenameThread ? () => { setThreadDraft(activeThreadTitle || ''); setEditingThread(true); } : undefined}
                  title={isTopicThread ? 'Click to rename thread' : 'New independent topic thread'}
                  className={`truncate text-xs font-medium text-fg-editor max-w-[220px] ${
                    isTopicThread && onRenameThread ? 'hover:underline cursor-pointer' : ''
                  }`}
                >
                  {isNewThreadDraft ? 'New Topic Thread' : activeThreadTitle || 'Topic Thread'}
                </span>
              )}
            </div>
          ) : (
            <span className="hidden sm:inline text-[11px] text-fg-muted truncate">
              {isBoss
                ? `Chief of Staff · ${enabledSpecialistCount} Bots ready`
                : target.role || (target.enabled ? 'Active' : 'Paused')}
            </span>
          )}
        </div>
      }
      actions={
        <div className="flex items-center gap-1.5">
          {onNewThread && !isNewThreadDraft && (
            <button
              type="button"
              onClick={onNewThread}
              title={isBoss ? 'Start a new Boss campaign thread' : `Start a new topic thread with @${target.id}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border-subtle bg-surface-1 text-[10.5px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer transition"
            >
              <MessageSquarePlus className="size-3" />
              <span className="hidden sm:inline">New Thread</span>
            </button>
          )}
          {pendingItems.length > 0 && onScrollToApprovals && (
            <button
              type="button"
              onClick={onScrollToApprovals}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-task-blocked/15 border border-task-blocked/35 text-[10.5px] font-medium text-task-blocked hover:bg-task-blocked/25 cursor-pointer"
            >
              <ShieldAlert className="size-3" />
              {pendingItems.length} Needs You
            </button>
          )}
          {hasLiveRun && onStopLiveRun && (
            <button
              type="button"
              onClick={() => void onStopLiveRun()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-task-failed/15 border border-task-failed/40 text-[11px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
            >
              <Square className="size-3" />
              Stop
            </button>
          )}
        </div>
      }
      overflow={overflowItems}
    />
  );
};
