import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, ArrowLeft, FolderGit2, ShieldCheck, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import {
  buildBossRoomRoute,
  parseBossRoomSearch,
  toBotsPaneUrl,
  type BossRoomTarget,
} from '@/architecture/bossNavigation';
import { BotsRoomSidebar } from '@/components/workbenches/bots/BotsRoomSidebar';
import { BotsWorkbenchPane } from '@/components/workbenches/bots/BotsWorkbenchPane';
import { BotCompanionPanel } from '@/components/shell/right-sidebar/BotCompanionPanel';
import { BotScopeMemoryPanel } from '@/components/shell/right-sidebar/BotScopeMemoryPanel';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { useResizableWidth } from '@/hooks/useSpatialLayout';

type CompanionTab = 'command' | 'scope';

/**
 * Dedicated Room 2 ("Boss & Bots") — separated cleanly from Room 1 (Workspaces)
 * to eliminate Maker/Manager attention residue and workspace sidebar clutter.
 */
export const BotsRoomPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { workspaces, setActiveWorkspaceId, isSidebarCollapsed, isInspectorOpen, showToast } = useAppContext();
  const { personas, rooms, refresh: refreshGov } = useGovernance();
  const companionAsideRef = useRef<HTMLElement>(null);
  const companionSeqRef = useRef(0);
  const { width: companionWidth, startResize: startCompanionResize, resetWidth: resetCompanionWidth } = useResizableWidth(
    'custos.right-sidebar-width',
    300,
    260,
    480,
    'left',
  );

  const activeTarget = useMemo(() => {
    const parsed = parseBossRoomSearch(location.search);
    if (!parsed.createNew && !parsed.roomId && !parsed.personaId) {
      const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
      if (boss) return { ...parsed, personaId: boss.id };
    }
    return parsed;
  }, [location.search, personas]);

  const paneUrl = useMemo(() => toBotsPaneUrl(activeTarget), [activeTarget]);
  const [companionTab, setCompanionTab] = useState<CompanionTab>('command');
  const [botItems, setBotItems] = useState<any[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  const boundWorkspace = useMemo(
    () => (activeTarget.workspaceId ? workspaces.find((w) => w.id === activeTarget.workspaceId) ?? null : null),
    [activeTarget.workspaceId, workspaces],
  );

  const isBossSelected = useMemo(() => {
    if (!activeTarget.personaId) return false;
    const p = personas.find((item) => item.id === activeTarget.personaId);
    return activeTarget.personaId === 'boss' || p?.role_tier === 'boss';
  }, [activeTarget.personaId, personas]);

  const activeRoom = useMemo(
    () => (activeTarget.roomId ? rooms.find((r) => r.id === activeTarget.roomId) ?? null : null),
    [activeTarget.roomId, rooms],
  );

  const loadCompanionItems = useCallback(async () => {
    const seq = ++companionSeqRef.current;
    if (activeTarget.createNew) {
      setBotItems([]);
      setLoadingItems(false);
      return;
    }
    setLoadingItems(true);
    try {
      const personaFilter =
        activeTarget.roomId || isBossSelected ? undefined : activeTarget.personaId;
      const res = await daemonClient.personas.listPersonaItems(personaFilter, undefined, 50);
      if (seq !== companionSeqRef.current) return;
      const rawItems = res?.items ?? [];
      if (activeTarget.roomId) {
        const members = new Set<string>(activeRoom?.member_persona_ids ?? []);
        setBotItems(rawItems.filter((i: any) => i.persona_id && members.has(i.persona_id)));
      } else {
        setBotItems(rawItems);
      }
    } catch {
      if (seq !== companionSeqRef.current) return;
      setBotItems([]);
    } finally {
      if (seq === companionSeqRef.current) setLoadingItems(false);
    }
  }, [activeTarget.createNew, activeTarget.roomId, activeTarget.personaId, isBossSelected, activeRoom]);

  useEffect(() => {
    void loadCompanionItems();
  }, [loadCompanionItems]);

  useEffect(() => {
    const onMutated = () => {
      void loadCompanionItems();
      void refreshGov();
    };
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (
        ev.type === 'persona_item_updated' ||
        ev.type === 'memory_proposal_resolved' ||
        ev.type === 'lagged'
      ) {
        onMutated();
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      unsub();
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [loadCompanionItems, refreshGov]);

  const handleSelectTarget = useCallback(
    (next: BossRoomTarget) => {
      navigate(buildBossRoomRoute(next));
    },
    [navigate],
  );

  const handleResolveBotItem = useCallback(
    async (itemId: string, decision: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => {
      try {
        await daemonClient.personas.resolvePersonaItem(itemId, decision, selectedOptions);
        await Promise.all([loadCompanionItems(), refreshGov()]);
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      } catch (err) {
        showToast?.(`Could not resolve item: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [loadCompanionItems, refreshGov, showToast],
  );

  const handleReturnToWorkspace = () => {
    if (boundWorkspace) setActiveWorkspaceId(boundWorkspace.id);
    navigate('/studio');
  };

  return (
    <div className="flex h-full w-full min-h-0 overflow-hidden bg-canvas">
      {/* Column 1: Dedicated Boss & Bots Roster (toggled via PanelLeft / Cmd+B) */}
      {!isSidebarCollapsed && (
        <BotsRoomSidebar activeTarget={activeTarget} onSelectTarget={handleSelectTarget} />
      )}

      {/* Column 2: Clean Boss / Bot / Room Chat Canvas */}
      <div className="flex flex-1 min-w-0 min-h-0 flex-col">
        {boundWorkspace && (
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-1/80 px-3 py-1.5 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0 text-fg-editor">
              <FolderGit2 className="size-3.5 shrink-0 text-emerald-500 dark:text-amber-400" />
              <span className="text-fg-muted">Scoped workspace:</span>
              <span className="truncate font-mono font-medium">{boundWorkspace.name}</span>
              {boundWorkspace.active_branch && (
                <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
                  {boundWorkspace.active_branch}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleReturnToWorkspace}
                className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10.5px] text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                <ArrowLeft className="size-3" />
                <span>Open in Workspaces</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTarget({ ...activeTarget, workspaceId: undefined })}
                title="Clear workspace scope"
                aria-label="Clear workspace scope"
                className="rounded p-0.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0">
          <BotsWorkbenchPane
            targetUrl={paneUrl}
            onShowToast={showToast}
            onSelectTarget={(type, id) =>
              handleSelectTarget({
                ...activeTarget,
                personaId: type === 'persona' ? id : undefined,
                roomId: type === 'room' ? id : undefined,
                createNew: false,
              })
            }
            onOpenWorkspaceInStudio={(wsId) => {
              if (wsId) setActiveWorkspaceId(wsId);
              navigate('/studio');
            }}
          />
        </div>
      </div>

      {/* Column 3: Standardized Right Companion (same shell geometry as /studio RightSidebar) */}
      {isInspectorOpen && (
        <aside
          ref={companionAsideRef}
          aria-label="Boss and Bot Companion"
          style={{ width: `min(${companionWidth}px, max(260px, 36vw))` }}
          className="relative flex h-full shrink-0 flex-col overflow-hidden border-l border-border-subtle bg-canvas-subtle text-fg-editor"
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Right Sidebar"
            className="absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize hover:bg-workbench-accent/70"
            title="Resize Right Sidebar (double-click to reset)"
            onDoubleClick={resetCompanionWidth}
            onPointerDown={(e) => startCompanionResize(e, companionAsideRef.current)}
          />
          <header role="tablist" className="flex h-9 shrink-0 items-stretch gap-1 border-b border-border-subtle bg-canvas-subtle px-2">
            <button
              type="button"
              role="tab"
              aria-selected={companionTab === 'command'}
              onClick={() => setCompanionTab('command')}
              className={`relative flex flex-1 items-center justify-center gap-1.5 px-2 text-[11.5px] transition cursor-pointer ${
                companionTab === 'command'
                  ? 'font-medium text-fg-editor after:absolute after:inset-x-1 after:bottom-0 after:h-[2px] after:rounded-full after:bg-workbench-accent'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <Activity className={`size-3.5 ${companionTab === 'command' ? 'text-fg-editor' : 'text-fg-subtle'}`} />
              <span>Command</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={companionTab === 'scope'}
              onClick={() => setCompanionTab('scope')}
              className={`relative flex flex-1 items-center justify-center gap-1.5 px-2 text-[11.5px] transition cursor-pointer ${
                companionTab === 'scope'
                  ? 'font-medium text-fg-editor after:absolute after:inset-x-1 after:bottom-0 after:h-[2px] after:rounded-full after:bg-workbench-accent'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <ShieldCheck className={`size-3.5 ${companionTab === 'scope' ? 'text-fg-editor' : 'text-fg-subtle'}`} />
              <span>Scope</span>
            </button>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto p-2">
            {companionTab === 'command' ? (
              <BotCompanionPanel
                inspectedTabUrl={paneUrl}
                botItems={botItems.filter((i) => i.bucket === 'needs_you' || i.bucket === 'up_next')}
                isWaitingForScope={false}
                loading={loadingItems}
                onRefresh={() => { void loadCompanionItems(); }}
                onResolveBotItem={(id, decision, opts) => { void handleResolveBotItem(id, decision, opts); }}
              />
            ) : (
              <BotScopeMemoryPanel
                inspectedTabUrl={paneUrl}
                botItems={botItems}
                loading={loadingItems}
                onRefresh={() => { void loadCompanionItems(); }}
              />
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
