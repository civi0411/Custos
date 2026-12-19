import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, ShieldCheck, Sparkles } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import {
  buildBossRoomRoute,
  parseBossRoomSearch,
  toBotsPaneUrl,
  type BossRoomTarget,
} from '@/architecture/bossNavigation';
import { studioHandoffRouter } from '@/architecture/studioHandoff';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { BotsRoomSidebar } from '@/components/workbenches/bots/BotsRoomSidebar';
import { BotsWorkbenchPane } from '@/components/workbenches/bots/BotsWorkbenchPane';
import { BotCompanionPanel } from '@/components/shell/right-sidebar/BotCompanionPanel';
import { BotScopeMemoryPanel } from '@/components/shell/right-sidebar/BotScopeMemoryPanel';
import { SovereignStagePanel } from '@/components/stage/SovereignStagePanel';
import { useStage } from '@/components/stage/StageContext';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { useResizableWidth, useSpatialLayout } from '@/hooks/useSpatialLayout';

import { emitAppEvent } from '@/lib/appEvents';
type CompanionTab = 'command' | 'scope';

/**
 * Dedicated Room 2 ("Boss & Bots") — separated cleanly from Room 1 (Workspaces)
 * to eliminate Maker/Manager attention residue and workspace sidebar clutter.
 */
export const BotsRoomPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    setActiveWorkspaceId,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isInspectorOpen,
    setIsInspectorOpen,
    setActiveWorkbench,
    showToast,
  } = useAppContext();
  useSpatialLayout({
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    isInspectorOpen,
    setIsInspectorOpen,
  });
  const { personas, refresh: refreshGov } = useGovernance();
  const companionAsideRef = useRef<HTMLElement>(null);
  const companionSeqRef = useRef(0);
  const { width: companionWidth, startResize: startCompanionResize, resetWidth: resetCompanionWidth } = useResizableWidth(
    'custos.right-sidebar-width',
    300,
    260,
    860,
    'left',
  );

  const activeTarget = useMemo(() => {
    const parsed = parseBossRoomSearch(location.search);
    if (!parsed.createNew && !parsed.roomId && !parsed.personaId && !parsed.assignModel) {
      const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
      if (boss) return { ...parsed, personaId: boss.id };
    }
    return parsed;
  }, [location.search, personas]);

  const paneUrl = useMemo(() => toBotsPaneUrl(activeTarget), [activeTarget]);
  const [companionTab, setCompanionTab] = useState<CompanionTab>('command');
  const [isStageSplitOpen, setIsStageSplitOpen] = useState(false);
  const stage = useStage();
  const prevStageArtifactRef = useRef<typeof stage.artifact>(stage.artifact);
  const [botItems, setBotItems] = useState<any[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  useEffect(() => {
    if (prevStageArtifactRef.current && !stage.artifact) {
      setIsStageSplitOpen(false);
    }
    prevStageArtifactRef.current = stage.artifact;
  }, [stage.artifact]);

  useEffect(() => {
    if (isStageSplitOpen && stage.artifact) {
      stage.markStageViewed();
    }
  }, [isStageSplitOpen, stage.artifact, stage.markStageViewed]);

  const isBossSelected = useMemo(() => {
    if (!activeTarget.personaId) return false;
    const p = personas.find((item) => item.id === activeTarget.personaId);
    return activeTarget.personaId === 'boss' || p?.role_tier === 'boss';
  }, [activeTarget.personaId, personas]);

  const loadCompanionItems = useCallback(async () => {
    const seq = ++companionSeqRef.current;
    if (activeTarget.createNew) {
      setBotItems([]);
      setLoadingItems(false);
      return;
    }
    setLoadingItems(true);
    try {
      const personaFilter = isBossSelected ? undefined : activeTarget.personaId;
      const [needsRes, workingRes, upNextRes, handledRes] = await Promise.all([
        daemonClient.personas.listPersonaItems(personaFilter, 'needs_you', 30).catch(() => ({ items: [] })),
        daemonClient.personas.listPersonaItems(personaFilter, 'working', 20).catch(() => ({ items: [] })),
        daemonClient.personas.listPersonaItems(personaFilter, 'up_next', 20).catch(() => ({ items: [] })),
        daemonClient.personas.listPersonaItems(personaFilter, 'handled', 20).catch(() => ({ items: [] })),
      ]);
      if (seq !== companionSeqRef.current) return;
      setBotItems([
        ...(needsRes?.items ?? []).filter((i: any) => !i.resolved_at),
        ...(workingRes?.items ?? []).filter((i: any) => !i.resolved_at),
        ...(upNextRes?.items ?? []).filter((i: any) => !i.resolved_at),
        ...(handledRes?.items ?? []),
      ]);
    } catch {
      if (seq !== companionSeqRef.current) return;
      setBotItems([]);
    } finally {
      if (seq === companionSeqRef.current) setLoadingItems(false);
    }
  }, [activeTarget.createNew, activeTarget.personaId, isBossSelected]);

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
        emitAppEvent('custos:workspace-mutated');
      } catch (err) {
        showToast?.(`Could not resolve item: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [loadCompanionItems, refreshGov, showToast],
  );

  useEffect(() => {
    const findPending = (art: { runId?: string; taskId?: string; authorPersonaId?: string }) =>
      botItems.find(
        (it) =>
          (it.status === 'pending' || it.status === 'needs_you' || !it.resolved_at) &&
          ((art.runId && it.run_id === art.runId) ||
            (art.taskId && it.task_id === art.taskId) ||
            (art.authorPersonaId && it.persona_id === art.authorPersonaId)),
      );

    return stage.registerScopeBridge({
      roomId: activeTarget.roomId,
      isDockStageActive: isStageSplitOpen,
      onActivateBotsStage: () => {
        setIsStageSplitOpen(true);
        stage.markStageViewed();
        if (typeof window !== 'undefined' && window.innerWidth <= 1360) {
          setIsSidebarCollapsed(true);
        }
      },
      canApproveDeliverable: (art) => Boolean(findPending(art)),
      onApproveDeliverable: async (art) => {
        const target = findPending(art);
        if (!target?.id) return;
        await handleResolveBotItem(target.id, 'accept');
      },
    });
  }, [activeTarget.roomId, botItems, handleResolveBotItem, isStageSplitOpen, setIsSidebarCollapsed, stage.markStageViewed, stage.registerScopeBridge]);

  const handleOpenWorkspaceInStudio = useCallback(
    (wsId?: string) => {
      if (wsId) setActiveWorkspaceId(wsId);
      setActiveWorkbench('engineering');
      navigate('/studio');
    },
    [setActiveWorkspaceId, setActiveWorkbench, navigate],
  );

  return (
    <div className="flex h-full w-full min-h-0 overflow-hidden bg-canvas">
      {/* Column 1: Dedicated Boss & Bots Roster (toggled via PanelLeft / Cmd+B) */}
      {!isSidebarCollapsed && (
        <BotsRoomSidebar
          activeTarget={activeTarget}
          onSelectTarget={handleSelectTarget}
          onOpenWorkspaceInStudio={handleOpenWorkspaceInStudio}
        />
      )}

      {/* Column 2: Clean Boss / Specialist Bot Chat Canvas + 38/62 Center Split Stage */}
      <div className="flex flex-1 min-w-0 min-h-0 flex-row">
        <div
          className={
            isStageSplitOpen
              ? 'flex min-w-[320px] w-[38%] max-w-[540px] shrink-0 min-h-0 flex-col border-r border-border-subtle'
              : 'flex flex-1 min-w-0 min-h-0 flex-col'
          }
        >
          <BotsWorkbenchPane
            targetUrl={paneUrl}
            onShowToast={showToast}
            onSelectTarget={(type, id, threadId) =>
              handleSelectTarget({
                ...activeTarget,
                personaId: type === 'persona' ? id : undefined,
                roomId: type === 'room' ? id : undefined,
                threadId: type === 'persona' ? threadId : undefined,
                workspaceId: undefined,
                prompt: undefined,
                createNew: false,
                edit: undefined,
              })
            }
            onConsumeUrlPrompt={() => {
              if (activeTarget.prompt) {
                navigate(buildBossRoomRoute({ ...activeTarget, prompt: undefined }), { replace: true });
              }
            }}
            onOpenWorkspaceInStudio={handleOpenWorkspaceInStudio}
            onOpenTab={(tabType, url, title) => {
              const ownerWb = workbenchRegistry.resolveOwnerForTab(tabType) ?? 'engineering';
              studioHandoffRouter.dispatch({
                workbench: ownerWb,
                tab: tabType,
                url,
                title: title || tabType,
                workspaceId: activeTarget.workspaceId,
                placement: 'split',
              });
              navigate('/studio');
            }}
          />
        </div>
        {isStageSplitOpen && (
          <div className="flex-1 min-w-[400px] min-h-0 flex flex-col bg-canvas">
            <SovereignStagePanel
              variant="canvas"
              onClose={() => {
                setIsStageSplitOpen(false);
                if (stage.artifact) stage.closeStage();
              }}
            />
          </div>
        )}
      </div>

      {/* Column 3: Utility Inspector (Command & Scope — Stage now lives cleanly in Center 38/62 Split) */}
      {isInspectorOpen && (
        <aside
          ref={companionAsideRef}
          aria-label="Boss and Bot Companion"
          style={{ width: `min(${Math.min(companionWidth, 420)}px, max(260px, 34vw))` }}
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
          <div className="flex h-9 shrink-0 items-stretch gap-1 border-b border-border-subtle bg-canvas-subtle px-2">
            <div role="tablist" className="flex flex-1 items-stretch gap-1">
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
              aria-pressed={isStageSplitOpen}
              onClick={() => {
                setIsStageSplitOpen((v) => !v);
                stage.markStageViewed();
              }}
              title={isStageSplitOpen ? 'Hide Sovereign Stage split pane' : 'Open Sovereign Stage in Center Split'}
              className={`relative flex flex-1 items-center justify-center gap-1 px-2 text-[11.5px] transition cursor-pointer ${
                isStageSplitOpen
                  ? 'font-medium text-workbench-accent after:absolute after:inset-x-1 after:bottom-0 after:h-[2px] after:rounded-full after:bg-workbench-accent'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <Sparkles className="size-3.5" />
              <span>Stage</span>
              {stage.unreadUpdate && !isStageSplitOpen && (
                <span className="size-1.5 rounded-full bg-workbench-accent" />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={companionTab === 'scope'}
              onClick={() => setCompanionTab('scope')}
              className={`relative flex flex-1 items-center justify-center gap-1.5 px-2 text-[11.5px] transition cursor-pointer ${
                companionTab === 'scope'
                  ? 'font-medium text-fg-editor after:absolute after:inset-x-1 after:bottom-0 after:rounded-full after:h-[2px] after:bg-workbench-accent'
                  : 'text-fg-muted hover:text-fg-editor'
              }`}
            >
              <ShieldCheck className={`size-3.5 ${companionTab === 'scope' ? 'text-fg-editor' : 'text-fg-subtle'}`} />
              <span>Scope</span>
            </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-2">
            {companionTab === 'command' ? (
              <BotCompanionPanel
                inspectedTabUrl={paneUrl}
                botItems={botItems}
                isWaitingForScope={false}
                loading={loadingItems}
                onRefresh={() => { void loadCompanionItems(); }}
                onResolveBotItem={(id, decision, opts) => { void handleResolveBotItem(id, decision, opts); }}
                onOpenWorkspaceInStudio={handleOpenWorkspaceInStudio}
                onEditBot={(personaId) => handleSelectTarget({ ...activeTarget, personaId, edit: true })}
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
