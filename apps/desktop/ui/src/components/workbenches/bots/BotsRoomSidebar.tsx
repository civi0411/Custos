import React, { useMemo, useRef, useState } from 'react';
import { Crown, Hash, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { daemonClient } from '@/api/daemon_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import {
  canonicalWorkbenchId,
  getActiveContributions,
} from '@/components/workbenches/registry';
import {
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MAX,
  LEFT_SIDEBAR_MIN,
  useResizableWidth,
} from '@/hooks/useSpatialLayout';
import type { BossRoomTarget } from '@/architecture/bossNavigation';
import { BotAvatar, BotGroupFaces } from './BotAvatar';

export interface BotsRoomSidebarProps {
  activeTarget: BossRoomTarget;
  onSelectTarget: (target: BossRoomTarget) => void;
}

export const BotsRoomSidebar: React.FC<BotsRoomSidebarProps> = ({
  activeTarget,
  onSelectTarget,
}) => {
  const { installedWorkbenches, setIsWorkbenchLibraryOpen } = useAppContext();
  const { personas, rooms, botEscalations, refresh } = useGovernance();
  const [query, setQuery] = useState('');
  const [needsYouOnly, setNeedsYouOnly] = useState(false);
  const [wbFilter, setWbFilter] = useState<string>('all');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [allowBotHandoff, setAllowBotHandoff] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const activeWorkbenches = useMemo(
    () => getActiveContributions(installedWorkbenches),
    [installedWorkbenches],
  );
  const installedCanonicalSet = useMemo(
    () => new Set(activeWorkbenches.map((c) => c.canonicalId)),
    [activeWorkbenches],
  );

  const needsYouCount = botEscalations.length;
  const attentionPersonaIds = useMemo(
    () => new Set(botEscalations.map((e: any) => e.persona_id).filter(Boolean)),
    [botEscalations],
  );

  const bossPersona = useMemo(
    () => personas.find((p) => p.role_tier === 'boss' || p.id === 'boss') ?? null,
    [personas],
  );

  const specialistPersonas = useMemo(() => {
    const q = query.trim().toLowerCase();
    return personas
      .filter((p) => p.id !== bossPersona?.id)
      .filter((p) => {
        if (needsYouOnly && !attentionPersonaIds.has(p.id)) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          (p.role ?? '').toLowerCase().includes(q) ||
          (p.default_workbench ?? '').toLowerCase().includes(q)
        );
      });
  }, [personas, bossPersona?.id, query, needsYouOnly, attentionPersonaIds]);

  // Group bots strictly by installed/active workbenches (Copilot · Coding · Research · Quant order);
  // bots belonging to uninstalled workbenches collapse cleanly into `uninstalledBots`.
  const { installedGroups, uninstalledBots } = useMemo(() => {
    const normalizeWb = (raw?: string) => canonicalWorkbenchId(raw || 'assistant');
    const groups = activeWorkbenches
      .map((contrib) => ({
        key: contrib.canonicalId,
        label: contrib.label,
        color: contrib.color,
        icon: contrib.icon,
        bots: specialistPersonas.filter((p) => normalizeWb(p.default_workbench) === contrib.canonicalId),
      }))
      .filter((g) => g.bots.length > 0 && (wbFilter === 'all' || wbFilter === g.key));

    const extra =
      wbFilter === 'all'
        ? specialistPersonas.filter((p) => !installedCanonicalSet.has(normalizeWb(p.default_workbench)))
        : [];
    return { installedGroups: groups, uninstalledBots: extra };
  }, [activeWorkbenches, installedCanonicalSet, specialistPersonas, wbFilter]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (needsYouOnly) return [];
    if (!q) return rooms;
    return rooms.filter((r) => r.title.toLowerCase().includes(q) || r.id.toLowerCase().includes(q));
  }, [rooms, query, needsYouOnly]);

  const openCreateRoomForm = () => {
    setCreatingRoom((v) => {
      const next = !v;
      if (next) {
        setSelectedMembers(
          personas
            .filter((p) => p.enabled !== false && p.role_tier !== 'boss' && p.id !== 'boss')
            .map((p) => p.id),
        );
      }
      return next;
    });
    setRoomError(null);
  };

  const handleCreateRoom = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const title = roomTitle.trim();
    if (!title || isCreatingRoom) return;
    if (selectedMembers.length === 0) {
      setRoomError('Select at least one bot member for the room.');
      return;
    }
    setIsCreatingRoom(true);
    setRoomError(null);
    try {
      const res = await daemonClient.personas.createPersonaRoom(title, selectedMembers, {
        allow_bot_handoff: allowBotHandoff,
        max_handoff_depth: 3,
      });
      setRoomTitle('');
      setSelectedMembers([]);
      setAllowBotHandoff(false);
      setCreatingRoom(false);
      await refresh();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      if (res?.room?.id) onSelectTarget({ roomId: res.room.id, workspaceId: activeTarget.workspaceId });
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const asideRef = useRef<HTMLElement>(null);
  const { width: sidebarWidth, startResize, resetWidth } = useResizableWidth(
    'custos.left-sidebar-width',
    LEFT_SIDEBAR_DEFAULT,
    LEFT_SIDEBAR_MIN,
    LEFT_SIDEBAR_MAX,
  );

  const isBossSelected =
    !activeTarget.createNew &&
    !activeTarget.roomId &&
    (activeTarget.personaId === bossPersona?.id || (!activeTarget.personaId && Boolean(bossPersona)));

  const renderBotRow = (p: (typeof specialistPersonas)[number], accentColor?: string) => {
    const hasAttn = attentionPersonaIds.has(p.id);
    const selected = !activeTarget.createNew && !activeTarget.roomId && activeTarget.personaId === p.id;
    return (
      <button
        key={p.id}
        type="button"
        onClick={() => onSelectTarget({ personaId: p.id, workspaceId: activeTarget.workspaceId })}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          contextMenuService.open(e.clientX, e.clientY, [
            { id: 'open', label: 'Open Bot Chat', execute: () => onSelectTarget({ personaId: p.id, workspaceId: activeTarget.workspaceId }) },
            {
              id: 'toggle',
              label: p.enabled ? 'Pause Bot' : 'Enable Bot',
              execute: () =>
                daemonClient.personas
                  .setPersonaEnabled(p.id, !p.enabled)
                  .then(() => {
                    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                    return refresh();
                  })
                  .catch(() => {}),
            },
            {
              id: 'delete',
              label: 'Delete Bot',
              danger: true,
              separatorBefore: true,
              execute: () => {
                if (!window.confirm(`Delete bot @${p.id}?`)) return Promise.resolve();
                return daemonClient.personas
                  .deletePersona(p.id)
                  .then(() => {
                    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                    return refresh();
                  })
                  .catch(() => {});
              },
            },
          ], p, e.currentTarget);
        }}
        style={selected && accentColor ? { borderLeftColor: accentColor } : undefined}
        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition cursor-pointer ${
          selected
            ? 'bg-surface-2 text-fg-editor font-medium border-l-2 border-l-workbench-accent rounded-l-none'
            : 'text-fg-editor hover:bg-surface-2/60 border-l-2 border-l-transparent'
        }`}
      >
        <BotAvatar
          botId={p.id}
          config={p.avatar}
          size={24}
          badge={hasAttn ? 'attention' : !p.enabled ? 'paused' : null}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11.5px]">{p.name}</div>
          <div className="truncate text-[10px] text-fg-muted">{p.role || `@${p.id}`}</div>
        </div>
      </button>
    );
  };

  return (
    <aside
      ref={asideRef}
      aria-label="Boss and Bots directory"
      style={{ width: `${sidebarWidth}px` }}
      className="relative flex h-full shrink-0 flex-col overflow-hidden border-r border-border-subtle bg-canvas-subtle select-none"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Left Sidebar"
        className="absolute inset-y-0 right-0 z-40 w-1 cursor-col-resize hover:bg-workbench-accent/70"
        title="Resize Left Sidebar (double-click to reset)"
        onDoubleClick={resetWidth}
        onPointerDown={(e) => startResize(e, asideRef.current)}
      />

      {/* Header */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-b border-border-subtle bg-canvas-subtle px-3">
        <div className="flex items-center gap-1.5 min-w-0">
          <Crown className="size-3.5 shrink-0 text-emerald-500 dark:text-amber-400" />
          <span className="truncate text-xs font-semibold text-fg-editor">Team</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTarget({ createNew: true, workspaceId: activeTarget.workspaceId })}
            title="New Bot"
            aria-label="New Bot"
            className="inline-flex size-6 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <Plus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={openCreateRoomForm}
            title="New Room"
            aria-label="New Room"
            aria-expanded={creatingRoom}
            className="inline-flex size-6 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <Hash className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Search & Needs You Filter */}
      <div className="space-y-1.5 border-b border-border-subtle px-2.5 py-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3 text-fg-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter bots or rooms…"
            aria-label="Filter bots or rooms"
            className="w-full rounded-lg border border-border-subtle bg-surface-1/80 py-1 pl-6 pr-6 text-[11px] text-fg-editor placeholder:text-fg-subtle focus:border-border-emphasis focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear filter"
              className="absolute right-1.5 text-fg-muted hover:text-fg-editor cursor-pointer"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setNeedsYouOnly(false)}
            className={`flex-1 rounded-md px-2 py-1 text-[10.5px] font-medium transition cursor-pointer ${
              !needsYouOnly ? 'bg-surface-2 text-fg-editor' : 'text-fg-muted hover:text-fg-editor'
            }`}
          >
            All ({personas.length})
          </button>
          <button
            type="button"
            onClick={() => setNeedsYouOnly(true)}
            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium transition cursor-pointer ${
              needsYouOnly ? 'bg-task-blocked/20 text-task-blocked' : 'text-fg-muted hover:text-fg-editor'
            }`}
          >
            <ShieldAlert className="size-3" />
            <span>Needs You ({needsYouCount})</span>
          </button>
        </div>
      </div>

      {/* Inline Create Room Form */}
      {creatingRoom && (
        <form onSubmit={handleCreateRoom} className="space-y-1.5 border-b border-border-subtle bg-surface-1/60 px-2.5 py-2">
          <input
            value={roomTitle}
            onChange={(e) => setRoomTitle(e.target.value)}
            placeholder="Group room title…"
            className="w-full rounded-md border border-border-subtle bg-surface-1 px-2 py-1 text-[11px] text-fg-editor focus:border-border-focus focus:outline-none"
            required
          />
          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
            {personas
              .filter((p) => p.role_tier !== 'boss' && p.id !== 'boss')
              .map((p) => {
                const checked = selectedMembers.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setSelectedMembers((prev) =>
                        prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                      )
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] border cursor-pointer ${
                      checked
                        ? 'border-workbench-accent bg-surface-2 text-fg-editor'
                        : 'border-border-subtle text-fg-muted'
                    }`}
                  >
                    @{p.id}
                  </button>
                );
              })}
          </div>
          <label className="flex items-center gap-1.5 text-[10.5px] text-fg-muted cursor-pointer">
            <input
              type="checkbox"
              checked={allowBotHandoff}
              onChange={(e) => setAllowBotHandoff(e.target.checked)}
            />
            <span>Allow bot-to-bot @mentions (max 3 hops)</span>
          </label>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setCreatingRoom(false)}
              className="rounded px-2 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCreatingRoom || !roomTitle.trim()}
              className="rounded bg-workbench-accent px-2.5 py-0.5 text-[10px] font-medium text-on-accent disabled:opacity-50 cursor-pointer"
            >
              Create
            </button>
          </div>
          {roomError && <p role="alert" className="text-[10px] text-task-failed">{roomError}</p>}
        </form>
      )}

      {/* Fixed 3-section Roster: 1. Boss -> 2. Bots (installed workbenches) -> 3. Rooms (always visible) */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3 no-scrollbar">
        {/* 1. BOSS */}
        {bossPersona && (
          <div className="space-y-1">
            <div className="px-1.5 text-[11px] font-semibold text-fg-muted">Boss</div>
            <button
              type="button"
              onClick={() => onSelectTarget({ personaId: bossPersona.id, workspaceId: activeTarget.workspaceId })}
              className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition cursor-pointer ${
                isBossSelected
                  ? 'border-emerald-500/45 bg-surface-2 shadow-sm dark:border-amber-400/40'
                  : 'border-border-subtle bg-surface-1/70 hover:bg-surface-2/80'
              }`}
            >
              <BotAvatar
                botId={bossPersona.id}
                config={bossPersona.avatar}
                isBoss
                size={30}
                badge={needsYouCount > 0 ? 'attention' : !bossPersona.enabled ? 'paused' : null}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-fg-editor">{bossPersona.name}</span>
                  <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-emerald-600 dark:bg-amber-400/15 dark:text-amber-300">
                    Boss
                  </span>
                </div>
                <div className="truncate text-[10px] text-fg-muted mt-0.5">
                  {needsYouCount > 0
                    ? `${needsYouCount} team approval${needsYouCount > 1 ? 's' : ''}`
                    : `${activeWorkbenches.length} workbench${activeWorkbenches.length === 1 ? '' : 'es'} · ${Math.max(0, personas.length - 1)} bots`}
                </div>
              </div>
            </button>
          </div>
        )}

        {/* 2. BOTS — flat adaptive grouping by installed workbenches */}
        <CollapsibleSection
          title="Bots"
          count={specialistPersonas.length}
          storageKey="custos.bots.sidebar.specialists"
          actions={
            <button
              type="button"
              onClick={() => onSelectTarget({ createNew: true, workspaceId: activeTarget.workspaceId })}
              title="New Bot"
              aria-label="New Bot"
              className="p-0.5 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
            >
              <Plus className="size-3" />
            </button>
          }
          bodyClassName="space-y-2"
        >
          {/* Installed workbench quick filter pills (only shown when >1 workbench installed) */}
          {activeWorkbenches.length > 1 && specialistPersonas.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 px-0.5">
              <button
                type="button"
                onClick={() => setWbFilter('all')}
                className={`rounded-md px-1.5 py-0.5 text-[10px] transition cursor-pointer ${
                  wbFilter === 'all'
                    ? 'bg-surface-2 text-fg-editor font-medium'
                    : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'
                }`}
              >
                All
              </button>
              {activeWorkbenches.map((wb) => {
                const isSelected = wbFilter === wb.canonicalId;
                return (
                  <button
                    key={wb.canonicalId}
                    type="button"
                    onClick={() => setWbFilter(isSelected ? 'all' : wb.canonicalId)}
                    style={isSelected ? { color: wb.color } : undefined}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] transition cursor-pointer ${
                      isSelected
                        ? 'bg-surface-2 font-semibold'
                        : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'
                    }`}
                  >
                    {wb.label}
                  </button>
                );
              })}
            </div>
          )}

          {installedGroups.length === 0 && uninstalledBots.length === 0 ? (
            needsYouOnly || query.trim() ? (
              <p className="px-2 py-1.5 text-[10.5px] text-fg-muted">
                {needsYouOnly ? 'No bots waiting for approval.' : 'No bots match this filter.'}
              </p>
            ) : (
              <div className="rounded-xl border border-border-subtle/80 bg-surface-1/70 p-3 text-center space-y-2">
                <div className="flex justify-center">
                  <BotGroupFaces memberIds={['pr-guardian', 'daily-brief', 'paper-analyst']} size={22} />
                </div>
                <div className="space-y-0.5">
                  <div className="text-[11.5px] font-semibold text-fg-editor">Your specialist teammates</div>
                  <div className="text-[10.5px] text-fg-muted leading-relaxed">
                    Add bots tailored to your installed workbenches.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTarget({ createNew: true, workspaceId: activeTarget.workspaceId })}
                  className="inline-flex items-center gap-1 rounded-lg bg-surface-2 hover:bg-surface-3 border border-border-subtle px-2.5 py-1 text-[11px] font-medium text-fg-editor transition cursor-pointer"
                >
                  <Plus className="size-3" />
                  <span>New Bot / Templates</span>
                </button>
              </div>
            )
          ) : (
            <div className="space-y-2">
              {installedGroups.map((group) => {
                const WbIcon = group.icon;
                const showSubheader = activeWorkbenches.length > 1 && wbFilter === 'all';
                return (
                  <div key={group.key} className="space-y-0.5">
                    {showSubheader && (
                      <div className="flex items-center justify-between px-1.5 pt-0.5 text-[10px] font-medium text-fg-muted">
                        <span className="inline-flex items-center gap-1.5 min-w-0" style={{ color: group.color }}>
                          <WbIcon className="size-3 shrink-0" />
                          <span className="truncate">{group.label}</span>
                          <span className="font-mono text-[9.5px] text-fg-subtle">{group.bots.length}</span>
                        </span>
                      </div>
                    )}
                    <div className="space-y-0.5">
                      {group.bots.map((p) => renderBotRow(p, group.color))}
                    </div>
                  </div>
                );
              })}

              {uninstalledBots.length > 0 && (
                <CollapsibleSection
                  title="Other Workbenches"
                  count={uninstalledBots.length}
                  defaultOpen={false}
                  storageKey="custos.bots.wb.uninstalled"
                  actions={
                    <button
                      type="button"
                      onClick={() => setIsWorkbenchLibraryOpen(true)}
                      className="text-[10px] text-fg-muted hover:text-fg-editor underline cursor-pointer"
                    >
                      Manage
                    </button>
                  }
                  bodyClassName="space-y-0.5 opacity-80"
                >
                  {uninstalledBots.map((p) => renderBotRow(p))}
                </CollapsibleSection>
              )}
            </div>
          )}
        </CollapsibleSection>

        {/* 3. ROOMS — always visible with 1-click creation when empty */}
        {!needsYouOnly && (
          <CollapsibleSection
            title="Rooms"
            count={filteredRooms.length}
            defaultOpen={filteredRooms.length > 0}
            storageKey="custos.bots.sidebar.rooms"
            actions={
              <button
                type="button"
                onClick={openCreateRoomForm}
                title="New Room"
                aria-label="New Room"
                className="p-0.5 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
              >
                <Plus className="size-3" />
              </button>
            }
            bodyClassName="space-y-1"
          >
            {filteredRooms.length === 0 ? (
              <div className="rounded-xl border border-border-subtle/70 bg-surface-1/60 p-2.5 text-center space-y-1.5">
                <div className="text-[10.5px] text-fg-muted">
                  Group multiple bots into one shared thread.
                </div>
                <button
                  type="button"
                  onClick={openCreateRoomForm}
                  className="inline-flex items-center gap-1 rounded-md bg-surface-2 hover:bg-surface-3 px-2.5 py-1 text-[10.5px] font-medium text-fg-editor transition cursor-pointer"
                >
                  <Hash className="size-3" />
                  <span>New Room</span>
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {filteredRooms.map((room) => {
                  const selected = !activeTarget.createNew && activeTarget.roomId === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => onSelectTarget({ roomId: room.id, workspaceId: activeTarget.workspaceId })}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        contextMenuService.open(e.clientX, e.clientY, [
                          { id: 'open-room', label: 'Open Room', execute: () => onSelectTarget({ roomId: room.id, workspaceId: activeTarget.workspaceId }) },
                          {
                            id: 'copy-id',
                            label: 'Copy Room ID',
                            separatorBefore: true,
                            execute: async () => {
                              if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(room.id);
                            },
                          },
                          {
                            id: 'delete-room',
                            label: 'Delete Room',
                            danger: true,
                            separatorBefore: true,
                            execute: () => {
                              if (!window.confirm(`Delete room "${room.title}"?`)) return Promise.resolve();
                              return daemonClient.personas.deletePersonaRoom(room.id).then(() => refresh());
                            },
                          },
                        ], room, e.currentTarget);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] transition cursor-pointer ${
                        selected ? 'bg-surface-2 font-medium text-fg-editor' : 'text-fg-editor hover:bg-surface-2/60'
                      }`}
                    >
                      <BotGroupFaces memberIds={room.member_persona_ids ?? []} size={18} />
                      <span className="truncate flex-1">{room.title}</span>
                      <Hash className="size-3 shrink-0 text-fg-subtle" />
                    </button>
                  );
                })}
              </div>
            )}
          </CollapsibleSection>
        )}
      </div>
    </aside>
  );
};
