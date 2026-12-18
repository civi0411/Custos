import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Crown, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { daemonClient } from '@/api/daemon_client';
import type { PersonaThreadSummary } from '@/api/personas_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { canonicalWorkbenchId, getActiveContributions } from '@/components/workbenches/registry';
import {
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MAX,
  LEFT_SIDEBAR_MIN,
  useResizableWidth,
} from '@/hooks/useSpatialLayout';
import type { BossRoomTarget } from '@/architecture/bossNavigation';
import { BotAvatar, BotGroupFaces } from './BotAvatar';
import { BotSidebarThreadList } from './BotSidebarThreadList';

import { emitAppEvent } from '@/lib/appEvents';
export interface BotsRoomSidebarProps {
  activeTarget: BossRoomTarget;
  onSelectTarget: (target: BossRoomTarget) => void;
  onOpenWorkspaceInStudio?: (workspaceId: string) => void;
}

export const BotsRoomSidebar: React.FC<BotsRoomSidebarProps> = ({
  activeTarget,
  onSelectTarget,
  onOpenWorkspaceInStudio,
}) => {
  const { installedWorkbenches } = useAppContext();
  const { personas, botEscalations, refresh } = useGovernance();
  const [query, setQuery] = useState('');
  const [needsYouOnly, setNeedsYouOnly] = useState(false);
  const [wbFilter, setWbFilter] = useState<string>('all');
  const [threads, setThreads] = useState<PersonaThreadSummary[]>([]);
  const [workingByPersona, setWorkingByPersona] = useState<Record<string, number>>({});
  const [expandedBots, setExpandedBots] = useState<Record<string, boolean>>({ boss: true });

  const loadThreadsAndWork = useCallback(async () => {
    try {
      const [thRes, workRes] = await Promise.all([
        daemonClient.personas.listPersonaThreads().catch(() => ({ threads: [] })),
        daemonClient.personas.listPersonaItems(undefined, 'working', 60).catch(() => ({ items: [] })),
      ]);
      setThreads(thRes?.threads ?? []);
      const counts: Record<string, number> = {};
      for (const item of workRes?.items ?? []) {
        const pid = String(item?.persona_id || '');
        if (pid) counts[pid] = (counts[pid] || 0) + 1;
      }
      setWorkingByPersona(counts);
    } catch {
      // Keep previous view on transient error
    }
  }, []);

  useEffect(() => {
    void loadThreadsAndWork();
    const onMutated = () => void loadThreadsAndWork();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (
        ev.type === 'persona_room_message_added' ||
        ev.type === 'persona_item_updated' ||
        ev.type === 'lagged'
      ) {
        void loadThreadsAndWork();
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      unsub();
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [loadThreadsAndWork]);

  // Auto-expand active bot when a specific topic thread is opened
  useEffect(() => {
    if (activeTarget.personaId && activeTarget.threadId) {
      setExpandedBots((prev) =>
        prev[activeTarget.personaId!] ? prev : { ...prev, [activeTarget.personaId!]: true },
      );
    }
  }, [activeTarget.personaId, activeTarget.threadId]);

  const activeWorkbenches = useMemo(
    () => getActiveContributions(installedWorkbenches),
    [installedWorkbenches],
  );
  const installedCanonicalSet = useMemo(
    () => new Set(activeWorkbenches.map((c) => c.canonicalId)),
    [activeWorkbenches],
  );

  const needsYouCount = botEscalations.length;
  const attentionCountByPersona = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of botEscalations as any[]) {
      if (e?.persona_id) map[e.persona_id] = (map[e.persona_id] || 0) + 1;
    }
    return map;
  }, [botEscalations]);

  const threadsByPersona = useMemo(() => {
    const map: Record<string, PersonaThreadSummary[]> = {};
    for (const th of threads) {
      (map[th.persona_id] ||= []).push(th);
    }
    return map;
  }, [threads]);

  const bossPersona = useMemo(
    () => personas.find((p) => p.role_tier === 'boss' || p.id === 'boss') ?? null,
    [personas],
  );

  const specialistPersonas = useMemo(() => {
    const q = query.trim().toLowerCase();
    return personas
      .filter((p) => p.id !== bossPersona?.id)
      .filter((p) => {
        if (needsYouOnly && !(attentionCountByPersona[p.id] > 0)) return false;
        if (!q) return true;
        const botThreads = threadsByPersona[p.id] ?? [];
        return (
          p.name.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          (p.role ?? '').toLowerCase().includes(q) ||
          (p.default_workbench ?? '').toLowerCase().includes(q) ||
          botThreads.some((t) => t.title.toLowerCase().includes(q))
        );
      });
  }, [personas, bossPersona?.id, query, needsYouOnly, attentionCountByPersona, threadsByPersona]);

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

  const asideRef = useRef<HTMLElement>(null);
  const { width: sidebarWidth, startResize, resetWidth } = useResizableWidth(
    'custos.left-sidebar-width',
    LEFT_SIDEBAR_DEFAULT,
    LEFT_SIDEBAR_MIN,
    LEFT_SIDEBAR_MAX,
  );

  const isBossSelected =
    !activeTarget.createNew &&
    (activeTarget.personaId === bossPersona?.id || (!activeTarget.personaId && Boolean(bossPersona)));

  const toggleExpand = (pid: string) => setExpandedBots((prev) => ({ ...prev, [pid]: !prev[pid] }));

  const clearRoomAction = (roomId: string) => ({
    id: `clear-${roomId}`,
    label: 'Clear Home Chat',
    separatorBefore: true,
    execute: () =>
      daemonClient.personas.clearPersonaRoom(roomId).then(() => {
        emitAppEvent('custos:workspace-mutated');
        void loadThreadsAndWork();
      }).catch(() => {}),
  });

  const renderBotRow = (p: (typeof specialistPersonas)[number], accentColor?: string) => {
    const attnCount = attentionCountByPersona[p.id] || 0;
    const workCount = workingByPersona[p.id] || 0;
    const botThreads = threadsByPersona[p.id] ?? [];
    const topicCount = botThreads.filter((t) => !t.is_home).length;
    const selected = !activeTarget.createNew && activeTarget.personaId === p.id;
    const expanded = Boolean(expandedBots[p.id]);
    const liveSubtitle = workCount > 0 || attnCount > 0
      ? [workCount > 0 ? `${workCount} working` : null, attnCount > 0 ? `${attnCount} needs you` : null].filter(Boolean).join(' · ')
      : topicCount > 0 ? `${topicCount} topic${topicCount > 1 ? 's' : ''} · ${p.role || `@${p.id}`}` : p.role || `@${p.id}`;

    return (
      <div key={p.id} className="space-y-0.5">
        <div
          style={selected && accentColor ? { borderLeftColor: accentColor } : undefined}
          className={`group flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1.5 transition ${
            selected && !activeTarget.threadId
              ? 'bg-surface-2 text-fg-editor font-medium border-l-2 border-l-workbench-accent rounded-l-none'
              : 'text-fg-editor hover:bg-surface-2/60 border-l-2 border-l-transparent'
          }`}
        >
          <button
            type="button"
            onClick={() => toggleExpand(p.id)}
            aria-label={expanded ? `Collapse ${p.name} threads` : `Expand ${p.name} threads`}
            className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer shrink-0"
          >
            {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          </button>
          <button
            type="button"
            onClick={() => onSelectTarget({ personaId: p.id })}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              contextMenuService.open(
                e.clientX,
                e.clientY,
                [
                  { id: 'open', label: 'Open Home Chat', execute: () => onSelectTarget({ personaId: p.id }) },
                  { id: 'new-thread', label: 'New Topic Thread', execute: () => onSelectTarget({ personaId: p.id, threadId: 'new' }) },
                  {
                    id: 'toggle',
                    label: p.enabled ? 'Pause Bot' : 'Enable Bot',
                    separatorBefore: true,
                    execute: () =>
                      daemonClient.personas
                        .setPersonaEnabled(p.id, !p.enabled)
                        .then(() => {
                          emitAppEvent('custos:workspace-mutated');
                          return refresh();
                        })
                        .catch(() => {}),
                  },
                  clearRoomAction(`dm:${p.id}`),
                  {
                    id: 'delete',
                    label: 'Delete Bot',
                    danger: true,
                    separatorBefore: true,
                    execute: async () => {
                      const ok = await confirmDialog({
                        title: 'Delete bot',
                        message: `Delete bot @${p.id}?`,
                        confirmLabel: 'Delete',
                        danger: true,
                      });
                      if (!ok) return;
                      await daemonClient.personas
                        .deletePersona(p.id)
                        .then(async () => {
                          if (selected) onSelectTarget({ personaId: bossPersona?.id || 'boss' });
                          emitAppEvent('custos:workspace-mutated');
                          await refresh();
                        })
                        .catch(() => {});
                    },
                  },
                ],
                p,
                e.currentTarget,
              );
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
          >
            <BotAvatar
              botId={p.id}
              config={p.avatar}
              size={24}
              badge={attnCount > 0 ? 'attention' : workCount > 0 ? 'working' : !p.enabled ? 'paused' : null}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11.5px]">{p.name}</div>
              <div
                className={`truncate text-[10px] ${
                  attnCount > 0 ? 'text-task-blocked' : workCount > 0 ? 'text-task-active' : 'text-fg-muted'
                }`}
              >
                {liveSubtitle}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              setExpandedBots((prev) => ({ ...prev, [p.id]: true }));
              onSelectTarget({ personaId: p.id, threadId: 'new' });
            }}
            title={`New topic thread with @${p.id}`}
            aria-label={`New topic thread with ${p.name}`}
            className="inline-flex size-6 items-center justify-center rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-fg-muted hover:bg-surface-3 hover:text-fg-editor cursor-pointer shrink-0 transition"
          >
            <Plus className="size-3" />
          </button>
        </div>

        {expanded && (
          <BotSidebarThreadList
            personaId={p.id}
            threads={botThreads}
            activePersonaId={activeTarget.personaId}
            activeThreadId={activeTarget.threadId}
            onSelectThread={(pid, tid) => onSelectTarget({ personaId: pid, threadId: tid })}
            onOpenWorkspaceInStudio={onOpenWorkspaceInStudio}
            onRefresh={() => void loadThreadsAndWork()}
          />
        )}
      </div>
    );
  };

  const totalWorking = Object.values(workingByPersona).reduce((a, b) => a + b, 0);
  const bossThreads = bossPersona ? threadsByPersona[bossPersona.id] ?? [] : [];
  const bossExpanded = bossPersona ? Boolean(expandedBots[bossPersona.id]) : false;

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
          <Crown className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate text-xs font-semibold text-fg-editor">Team</span>
        </div>
      </div>

      {/* Search & Needs You Filter */}
      <div className="space-y-1.5 border-b border-border-subtle px-2.5 py-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 size-3 text-fg-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter bots or topics…"
            aria-label="Filter bots or topics"
            className="w-full rounded-lg border border-border-subtle bg-surface-1/80 py-1 pl-6 pr-6 text-[11px] text-fg-editor placeholder:text-fg-subtle focus:border-border-emphasis focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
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
        {(needsYouCount > 0 || needsYouOnly) && (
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
        )}
      </div>

      {/* Clean 2-Tier Roster: 1. Boss (Chief of Staff + Campaigns) -> 2. Specialist Bots (+ Threads & Workers) */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-3 no-scrollbar">
        {bossPersona && (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-1.5">
              <span className="text-[11px] font-semibold text-fg-muted">Boss</span>
              <button
                type="button"
                onClick={() => {
                  setExpandedBots((prev) => ({ ...prev, [bossPersona.id]: true }));
                  onSelectTarget({ personaId: bossPersona.id, threadId: 'new' });
                }}
                title="New Boss Campaign Thread"
                aria-label="New Boss Campaign Thread"
                className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
              >
                <Plus className="size-3" />
              </button>
            </div>
            <div
              className={`flex w-full items-center gap-1.5 rounded-xl border px-2 py-2 transition ${
                isBossSelected && !activeTarget.threadId
                  ? 'border-workbench-accent/55 bg-surface-2 shadow-sm'
                  : 'border-border-subtle bg-surface-1/70 hover:bg-surface-2/80'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleExpand(bossPersona.id)}
                aria-label={bossExpanded ? 'Collapse Boss threads' : 'Expand Boss threads'}
                className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer shrink-0"
              >
                {bossExpanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              </button>
              <button
                type="button"
                onClick={() => onSelectTarget({ personaId: bossPersona.id })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  contextMenuService.open(
                    e.clientX,
                    e.clientY,
                    [
                      { id: 'open-boss', label: 'Open Boss Home Chat', execute: () => onSelectTarget({ personaId: bossPersona.id }) },
                      { id: 'new-boss-th', label: 'New Campaign Thread', execute: () => onSelectTarget({ personaId: bossPersona.id, threadId: 'new' }) },
                      clearRoomAction(`dm:${bossPersona.id}`),
                    ],
                    bossPersona,
                    e.currentTarget,
                  );
                }}
                className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
              >
                <BotAvatar
                  botId={bossPersona.id}
                  config={bossPersona.avatar}
                  isBoss
                  size={28}
                  badge={needsYouCount > 0 ? 'attention' : totalWorking > 0 ? 'working' : !bossPersona.enabled ? 'paused' : null}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-fg-editor">{bossPersona.name}</div>
                  <div className="truncate text-[10px] text-fg-muted mt-0.5">
                    {needsYouCount > 0 || totalWorking > 0
                      ? [
                          totalWorking > 0 ? `${totalWorking} working` : null,
                          needsYouCount > 0 ? `${needsYouCount} needs you` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : `${activeWorkbenches.length} workbenches · ${Math.max(0, personas.length - 1)} bots`}
                  </div>
                </div>
              </button>
            </div>

            {bossExpanded && (
              <BotSidebarThreadList
                personaId={bossPersona.id}
                threads={bossThreads}
                activePersonaId={activeTarget.personaId ?? bossPersona.id}
                activeThreadId={activeTarget.threadId}
                onSelectThread={(pid, tid) => onSelectTarget({ personaId: pid, threadId: tid })}
                onOpenWorkspaceInStudio={onOpenWorkspaceInStudio}
                onRefresh={() => void loadThreadsAndWork()}
              />
            )}
          </div>
        )}

        {/* 2. SPECIALIST BOTS — grouped by installed workbenches */}
        <CollapsibleSection
          title="Specialist Bots"
          count={specialistPersonas.length}
          storageKey="custos.bots.sidebar.specialists"
          actions={
            <button
              type="button"
              onClick={() => onSelectTarget({ createNew: true })}
              title="New Specialist Bot"
              aria-label="New Specialist Bot"
              className="p-0.5 rounded text-fg-subtle hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
            >
              <Plus className="size-3" />
            </button>
          }
          bodyClassName="space-y-2"
        >
          {activeWorkbenches.length > 1 && specialistPersonas.length > 0 && (
            <div className="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar px-0.5">
              <button
                type="button"
                onClick={() => setWbFilter('all')}
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] transition cursor-pointer ${
                  wbFilter === 'all' ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'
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
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] transition cursor-pointer ${
                      isSelected ? 'bg-surface-2 font-semibold' : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'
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
                  onClick={() => onSelectTarget({ createNew: true })}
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
                          <span className="font-mono text-[10px] text-fg-subtle">{group.bots.length}</span>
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
                  bodyClassName="space-y-0.5 opacity-80"
                >
                  {uninstalledBots.map((p) => renderBotRow(p))}
                </CollapsibleSection>
              )}
            </div>
          )}
        </CollapsibleSection>
      </div>
    </aside>
  );
};
