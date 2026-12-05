import React from 'react';
import { Edit3, FolderGit2, Plus, ShieldAlert, Square, Trash2 } from 'lucide-react';
import { PaneHeader } from '@/components/common/PaneHeader';
import { BotAvatar, BotGroupFaces } from './BotAvatar';

export interface BotRoomHeaderProps {
  mode: 'persona' | 'room';
  target: any;
  isBoss: boolean;
  personas: any[];
  roomMembers: any[];
  activeRunPersonaIds: Set<string>;
  pendingItems: any[];
  activeWorkspaceName?: string;
  hasLiveRun: boolean;
  onInsertMention: (handle: string) => void;
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onOpenWorkspace?: () => void;
  onCreateNewBot?: () => void;
  onEditPersona?: () => void;
  onDeletePersona?: () => Promise<void>;
  onStopLiveRun?: () => Promise<void>;
  onStopRoom?: (roomId: string) => Promise<void>;
  onDeleteRoom?: (roomId: string) => Promise<void>;
  onScrollToApprovals?: () => void;
}

export const BotRoomHeader: React.FC<BotRoomHeaderProps> = ({
  mode,
  target,
  isBoss,
  personas,
  roomMembers,
  activeRunPersonaIds,
  pendingItems,
  activeWorkspaceName,
  hasLiveRun,
  onInsertMention,
  onSelectTarget,
  onOpenWorkspace,
  onCreateNewBot,
  onEditPersona,
  onDeletePersona,
  onStopLiveRun,
  onStopRoom,
  onDeleteRoom,
  onScrollToApprovals,
}) => {
  const enabledSpecialistCount = personas.filter(
    (p) => p.id !== target.id && p.role_tier !== 'boss' && p.enabled !== false,
  ).length;
  const pendingByPersona = new Set<string>(
    pendingItems.map((i) => String(i.persona_id || '')).filter(Boolean),
  );

  const overflowItems = [
    ...(onCreateNewBot
      ? [{ id: 'new-bot', label: 'New Specialist Bot', icon: <Plus size={12} />, onClick: onCreateNewBot }]
      : []),
    ...(mode === 'persona' && onEditPersona
      ? [{ id: 'edit', label: isBoss ? 'Edit Boss Settings' : 'Edit Bot Settings', icon: <Edit3 size={12} />, onClick: onEditPersona }]
      : []),
    ...(mode === 'persona' && !isBoss && onDeletePersona
      ? [{ id: 'delete-bot', label: 'Delete Bot', icon: <Trash2 size={12} />, danger: true, separatorBefore: true, onClick: () => void onDeletePersona() }]
      : []),
    ...(mode === 'room' && onDeleteRoom
      ? [{ id: 'delete-room', label: 'Delete Room', icon: <Trash2 size={12} />, danger: true, separatorBefore: true, onClick: () => void onDeleteRoom(target.id) }]
      : []),
  ];

  return (
    <PaneHeader
      leading={
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'persona' ? (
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
          ) : (
            <BotGroupFaces memberIds={target.member_persona_ids ?? []} size={20} />
          )}
          <span className="truncate text-xs font-semibold text-fg-editor">
            {mode === 'persona' ? target.name : `# ${target.title}`}
          </span>
          {isBoss && (
            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-emerald-600 dark:bg-amber-400/15 dark:text-amber-300">
              Boss
            </span>
          )}
          {mode === 'persona' ? (
            <span className="hidden sm:inline text-[11px] text-fg-muted truncate">
              {isBoss
                ? `Chief of Staff · ${enabledSpecialistCount} Bots ready`
                : `${target.default_workbench} · ${target.enabled ? 'Active' : 'Paused'}`}
            </span>
          ) : (
            <div className="hidden sm:flex items-center gap-1 min-w-0 overflow-hidden">
              {roomMembers.slice(0, 5).map((m) => {
                const isWorking = activeRunPersonaIds.has(m.id);
                const needsYou = pendingByPersona.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => (needsYou && onScrollToApprovals ? onScrollToApprovals() : onInsertMention(m.id))}
                    onDoubleClick={() => onSelectTarget?.('persona', m.id)}
                    title={
                      isWorking
                        ? `@${m.id} is running`
                        : needsYou
                          ? `@${m.id} needs your approval (click to review)`
                          : `Click to mention @${m.id}`
                    }
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] cursor-pointer shrink-0 transition ${
                      needsYou
                        ? 'bg-task-blocked/15 text-task-blocked border border-task-blocked/35'
                        : isWorking
                          ? 'bg-task-active/15 text-task-active border border-task-active/35'
                          : 'bg-surface-2 text-fg-muted hover:text-fg-editor'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        needsYou
                          ? 'bg-task-blocked'
                          : isWorking
                            ? 'bg-task-active animate-pulse'
                            : m.enabled === false
                              ? 'bg-fg-subtle'
                              : 'bg-emerald-500/70'
                      }`}
                    />
                    @{m.id}
                  </button>
                );
              })}
            </div>
          )}
          {activeWorkspaceName && (
            <button
              type="button"
              onClick={onOpenWorkspace}
              disabled={!onOpenWorkspace}
              title={`Active workspace: ${activeWorkspaceName}${onOpenWorkspace ? ' (click to open Studio)' : ''}`}
              className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-2 border border-border-subtle font-mono text-[10px] text-fg-muted hover:text-fg-editor hover:border-border-emphasis disabled:cursor-default cursor-pointer shrink-0 transition"
            >
              <FolderGit2 className="size-2.5" />
              <span className="truncate max-w-[120px]">{activeWorkspaceName}</span>
            </button>
          )}
        </div>
      }
      actions={
        <div className="flex items-center gap-1.5">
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
          {mode === 'persona' && hasLiveRun && onStopLiveRun && (
            <button
              type="button"
              onClick={() => void onStopLiveRun()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-task-failed/15 border border-task-failed/40 text-[11px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
            >
              <Square className="size-3" />
              Stop
            </button>
          )}
          {mode === 'room' && onStopRoom && (
            <button
              type="button"
              onClick={() => void onStopRoom(target.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-task-failed/15 border border-task-failed/40 text-[11px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
            >
              <Square className="size-3" />
              Stop Room
            </button>
          )}
        </div>
      }
      overflow={overflowItems}
    />
  );
};
