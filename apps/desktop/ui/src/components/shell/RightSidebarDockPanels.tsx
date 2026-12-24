import React, { useCallback, useEffect, useRef, useState } from 'react';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { DockHeaderBar } from './right-sidebar/DockPrimitives';

const CodingDockPanel = React.lazy(() =>
  import('./right-sidebar/CodingDockPanel').then((m) => ({ default: m.CodingDockPanel })),
);
const ResearchDockPanel = React.lazy(() =>
  import('./right-sidebar/ResearchDockPanel').then((m) => ({ default: m.ResearchDockPanel })),
);
const OperationalDockPanels = React.lazy(() =>
  import('./right-sidebar/OperationalDockPanels').then((m) => ({ default: m.OperationalDockPanels })),
);
const BotScopeMemoryPanel = React.lazy(() =>
  import('./right-sidebar/BotScopeMemoryPanel').then((m) => ({ default: m.BotScopeMemoryPanel })),
);

const dockLazyFallback = (
  <div role="status" className="px-3 py-3 text-[11px] text-fg-muted">
    Loading inspector…
  </div>
);
import { daemonClient } from '@/api/daemon_client';
import { useGovernance } from '@/context/GovernanceContext';
import type { RightSidebarTab } from '@/architecture/workbenchRegistry';
import { INSPECTOR_LOADERS } from './right-sidebar/inspectorLoaders';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import type {
  ExecutionWorkspace,
  OutboxActionItem,
  ReviewerRecord,
  Task,
  WorkspaceDiffEntry,
  WorkspaceFileEntry,
} from '@/types/domain';
import type { Session } from '@/types';

import { emitAppEvent } from '@/lib/appEvents';
export interface DockOpenTabFn {
  (
    id: OrcaTabId,
    customUrl?: string,
    customTitle?: string,
    placement?: 'primary' | 'split',
    workspaceId?: string
  ): void;
}

interface DockProps {
  tabId: string;
  workbenchMode?: string;
  inspectedTab?: import('@/components/workbenches/OrcaTabbedContainer').OrcaTab;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  activeTask?: Task | null;
  tasks?: Task[];
  workspaces?: ExecutionWorkspace[];
  onSelectWorkspace?: (workspaceId: string) => void;
  onOpenTab?: DockOpenTabFn;
  onBadgeCountsChange?: (counts: { changes: number; liveRisk: number }) => void;
}

export const RightSidebarDockPanels: React.FC<DockProps> = ({
  tabId,
  workbenchMode,
  inspectedTab,
  activeWorkspace,
  activeSession,
  activeTask: rawActiveTask,
  workspaces = [],
  onSelectWorkspace,
  onOpenTab,
  onBadgeCountsChange,
}) => {
  const activeTask = rawActiveTask || null;
  const gov = useGovernance();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [committing, setCommitting] = useState(false);

  // Engineering
  const [diffFiles, setDiffFiles] = useState<WorkspaceDiffEntry[]>([]);
  const [diffBranch, setDiffBranch] = useState<string | null>(null);
  const [diffStats, setDiffStats] = useState<{ add: number; del: number }>({ add: 0, del: 0 });
  const [fileEntries, setFileEntries] = useState<WorkspaceFileEntry[]>([]);
  const [fileTreeTruncated, setFileTreeTruncated] = useState(false);
  const [directorySelection, setDirectorySelection] = useState<{ workspaceId: string | null; path: string }>({
    workspaceId: null,
    path: '',
  });
  const workspaceId = activeWorkspace?.id ?? null;
  const relativeDir = directorySelection.workspaceId === workspaceId ? directorySelection.path : '';
  const setRelativeDir = useCallback<React.Dispatch<React.SetStateAction<string>>>((nextPath) => {
    setDirectorySelection((previous) => {
      const currentPath = previous.workspaceId === workspaceId ? previous.path : '';
      return {
        workspaceId,
        path: typeof nextPath === 'function' ? nextPath(currentPath) : nextPath,
      };
    });
  }, [workspaceId]);
  const [reviews, setReviews] = useState<ReviewerRecord[]>([]);

  // Research
  const [sources, setSources] = useState<Array<{ id: string; title: string; sourceType: string }>>([]);
  const [claims, setClaims] = useState<Array<{ id: string; statement: string; level: string }>>([]);

  // Copilot
  const [outbox, setOutbox] = useState<OutboxActionItem[]>([]);
  const [pendingHooks, setPendingHooks] = useState<Array<{ request_id: string; tool_name: string; tool_input?: Record<string, unknown>; cwd?: string | null }>>([]);
  const [memoryProposals, setMemoryProposals] = useState<Array<{ proposal_id: string; subject: string; predicate: string; object: string; confidence: number; status: string }>>([]);
  const [memoryFacts, setMemoryFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string; confidence: number }>>([]);
  const [authorityGrants, setAuthorityGrants] = useState<Array<{ id: string; capability: string; grantee: string; task_id: string }>>([]);

  // Quant
  const [positions, setPositions] = useState<Array<{ symbol: string; direction: string; quantity: number; unrealized_pnl?: number }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; symbol: string; direction: string; quantity: number; status: string; permit_id?: string }>>([]);
  const refreshSequence = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const scopeKey = [tabId, workbenchMode ?? '', activeWorkspace?.id ?? '', activeWorkspace?.active_branch ?? '', activeTask?.id ?? '', activeSession?.id ?? '', relativeDir, inspectedTab?.url ?? ''].join('\u0000');
  const currentScopeKey = useRef(scopeKey);
  currentScopeKey.current = scopeKey;
  const [loadedScopeKey, setLoadedScopeKey] = useState<string | null>(null);

  // Bots (Orca-style Companion)
  const [botItems, setBotItems] = useState<Array<{ id: string; title?: string; summary?: string; bucket?: string; status?: string; persona_id?: string; ask_questions?: any[] }>>([]);

  useEffect(() => {
    contextMenuService.closeAll();
  }, [tabId, activeWorkspace?.id, activeTask?.id, activeSession?.id]);

  const refresh = useCallback(async () => {
    const requestScopeKey = scopeKey;
    if (currentScopeKey.current !== requestScopeKey) return;
    const requestId = ++refreshSequence.current;
    lastRefreshAtRef.current = Date.now();
    const isCurrentRequest = () => requestId === refreshSequence.current && currentScopeKey.current === requestScopeKey;
    setLoading(true);
    setError(null);
    try {
      const loader = INSPECTOR_LOADERS[tabId as RightSidebarTab];
      if (loader) {
        await loader({
          workbenchMode,
          activeWorkspace,
          activeSession,
          activeTask,
          inspectedTab,
          relativeDir,
          gov,
          isCurrentRequest,
          setters: {
            setDiffFiles, setDiffBranch, setDiffStats, setFileEntries, setFileTreeTruncated,
            setReviews, setSources, setClaims, setOutbox,
            setPendingHooks, setMemoryProposals, setMemoryFacts, setAuthorityGrants,
            setPositions, setOrders, setBotItems,
          },
        });
      }
      if (isCurrentRequest()) setLoadedScopeKey(requestScopeKey);
    } catch (err) {
      if (isCurrentRequest()) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [tabId, workbenchMode, activeWorkspace?.id, activeWorkspace?.active_branch, relativeDir, activeTask?.id, activeSession?.id, inspectedTab?.url, scopeKey]);

  const clearScopeData = useCallback(() => {
    setDiffFiles([]);
    setDiffBranch(null);
    setDiffStats({ add: 0, del: 0 });
    setFileEntries([]);
    setFileTreeTruncated(false);
    setReviews([]);
    setSources([]);
    setClaims([]);
    setOutbox([]);
    setPendingHooks([]);
    setMemoryProposals([]);
    setMemoryFacts([]);
    setAuthorityGrants([]);
    setPositions([]);
    setOrders([]);
    setBotItems([]);
  }, []);

  useEffect(() => {
    setFilter('');
    setError(null);
    setLoadedScopeKey(null);
    clearScopeData();
    void refresh();
    return () => { refreshSequence.current += 1; };
  }, [clearScopeData, refresh]);

  useEffect(() => {
    if (tabId !== 'inbox') return;
    setOutbox(activeTask?.id ? gov.outboxActions.filter((o) => o.task_id === activeTask.id) : gov.outboxActions);
    setPendingHooks(gov.pendingHooks);
    setMemoryProposals(gov.memoryProposals);
    setBotItems(gov.botEscalations);
  }, [tabId, activeTask?.id, gov.outboxActions, gov.pendingHooks, gov.memoryProposals, gov.botEscalations]);

  useEffect(() => {
    onBadgeCountsChange?.({
      changes: diffFiles.length,
      liveRisk: orders.length + positions.length,
    });
  }, [diffFiles.length, orders.length, positions.length, onBadgeCountsChange]);

  useEffect(() => {
    setCommitMsg('');
  }, [activeWorkspace?.id]);

  useEffect(() => {
    const onMutated = () => { void refresh(); };
    const onFocus = () => {
      if (document.hidden || Date.now() - lastRefreshAtRef.current < 5_000) return;
      void refresh();
    };
    const unsubGlobal = daemonClient.subscribeGlobalEvents((ev) => {
      if (
        ev.type === 'domain_data_updated' &&
        ((tabId === 'live_risk' && ev.workbench_id === 'quant') ||
          (tabId === 'changes' && ev.workbench_id === 'coding') ||
          (tabId === 'inbox' && ev.workbench_id === 'assistant') ||
          ((tabId === 'library' || tabId === 'vault') &&
            (ev.workbench_id === 'research' || ev.workbench_id === 'assistant')))
      ) {
        void refresh();
        return;
      }
      if (
        (tabId === 'bot_activity' && ev.type === 'persona_item_updated') ||
        (tabId === 'inbox' &&
          (ev.type === 'hook_permission_requested' ||
            ev.type === 'hook_permission_resolved' ||
            ev.type === 'persona_item_updated' ||
            ev.type === 'outbox_updated' ||
            ev.type === 'memory_proposal_resolved'))
      ) {
        void refresh();
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    window.addEventListener('focus', onFocus);
    return () => {
      unsubGlobal();
      window.removeEventListener('custos:workspace-mutated', onMutated);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, tabId]);

  const runDockAction = useCallback(async (action: () => Promise<unknown>) => {
    const actionScopeKey = scopeKey;
    setError(null);
    setLoading(true);
    try {
      await action();
      await refresh();
    } catch (reason) {
      if (currentScopeKey.current === actionScopeKey) {
        setError(reason instanceof Error ? reason.message : String(reason));
        setLoading(false);
      }
    }
  }, [refresh, scopeKey]);
  const approveOutbox = useCallback((id: string) => {
    const item = outbox.find((entry) => entry.id === id) ?? gov.outboxActions.find((entry) => entry.id === id);
    void runDockAction(() => daemonClient.approveOutbox(id, item?.payload_digest ?? item?.payloadDigest));
  }, [gov.outboxActions, outbox, runDockAction]);
  const rejectOutbox = useCallback((id: string) => { void runDockAction(() => daemonClient.rejectOutbox(id)); }, [runDockAction]);
  const dispatchOutbox = useCallback((id: string) => { void runDockAction(() => daemonClient.dispatchOutbox(id)); }, [runDockAction]);
  const approveQuantOrder = useCallback((orderId: string, permitId: string, orderTaskId?: string) => {
    const tid = orderTaskId || activeTask?.id;
    if (!tid) { setError('Select a Quant task in Alpha Studio before approving this order.'); return; }
    void runDockAction(() => daemonClient.approveQuantOrder({ order_id: orderId, permit_id: permitId, task_id: tid }));
  }, [activeTask?.id, runDockAction]);
  const triggerQuantKillSwitch = useCallback(() => {
    void (async () => {
      const confirmed = await confirmDialog({
        title: 'Trigger Kill-Switch?',
        message: 'Cancel all pending Draft/AwaitingPermit tickets across all Quant strategies? Approved/Routed orders are not cancelled automatically.',
        confirmLabel: 'Cancel Pending Tickets',
        danger: true,
      });
      if (!confirmed) return;
      await runDockAction(() => daemonClient.triggerQuantKillSwitch({ reason: 'Manual Kill-Switch from Live Risk Inspector (all pending local tickets)' }));
    })();
  }, [runDockAction]);
  const handleStageAll = useCallback(() => {
    if (!activeWorkspace?.id) return;
    const unstaged = diffFiles.filter((f) => !f.is_staged);
    if (!unstaged.length) return;
    // Run sequentially to avoid .git/index.lock contention across parallel git processes.
    void runDockAction(async () => {
      for (const f of unstaged) {
        await daemonClient.stageWorkspaceFile(activeWorkspace.id, f.path);
      }
    });
  }, [activeWorkspace?.id, diffFiles, runDockAction]);
  const handleUnstageAll = useCallback(() => {
    if (!activeWorkspace?.id) return;
    const staged = diffFiles.filter((f) => f.is_staged);
    if (!staged.length) return;
    void runDockAction(async () => {
      for (const f of staged) {
        await daemonClient.unstageWorkspaceFile(activeWorkspace.id, f.path);
      }
    });
  }, [activeWorkspace?.id, diffFiles, runDockAction]);
  const resolveBotItem = useCallback((id: string, resolution: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => {
    void runDockAction(() => daemonClient.personas.resolvePersonaItem(id, resolution, selectedOptions));
  }, [runDockAction]);
  const resolveHookPermission = useCallback(async (requestId: string, allow: boolean) => {
    const actionScopeKey = scopeKey;
    setError(null);
    setLoading(true);
    try {
      await daemonClient.resolveHookPermission(requestId, allow);
      await refresh();
    } catch (reason) {
      if (currentScopeKey.current === actionScopeKey) {
        setError(reason instanceof Error ? reason.message : String(reason));
        setLoading(false);
      }
      throw reason;
    }
  }, [refresh, scopeKey]);
  const resolveMemoryProposal = useCallback((proposalId: string, accept: boolean) => {
    void runDockAction(() => daemonClient.resolveMemoryProposal(proposalId, accept));
  }, [runDockAction]);
  const deleteMemoryFact = useCallback((id: string) => {
    void runDockAction(() => daemonClient.deleteMemoryFact(id));
  }, [runDockAction]);
  const revokeAuthorityGrant = useCallback((id: string) => {
    void runDockAction(() => daemonClient.revokeAuthorityGrant(id));
  }, [runDockAction]);

  const handoffClaim = useCallback((claimId: string, statement: string) => {
    void runDockAction(() => daemonClient.handoffClaimToCoding(claimId, statement));
  }, [runDockAction]);

  const handleToggleStage = async (e: React.MouseEvent, file: WorkspaceDiffEntry) => {
    e.stopPropagation();
    if (!activeWorkspace?.id) return;
    const actionScopeKey = scopeKey;
    setLoading(true);
    try {
      if (file.is_staged) {
        await daemonClient.unstageWorkspaceFile(activeWorkspace.id, file.path);
      } else {
        await daemonClient.stageWorkspaceFile(activeWorkspace.id, file.path);
      }
      await refresh();
      emitAppEvent('custos:workspace-mutated');
    } catch (err) {
      if (currentScopeKey.current === actionScopeKey) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (currentScopeKey.current === actionScopeKey) setLoading(false);
    }
  };

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace?.id || !commitMsg.trim()) return;
    const actionScopeKey = scopeKey;
    const message = commitMsg.trim();
    const workspaceId = activeWorkspace.id;
    setCommitting(true);
    try {
      await daemonClient.commitWorkspace(workspaceId, message);
      if (currentScopeKey.current === actionScopeKey) setCommitMsg('');
      await refresh();
      emitAppEvent('custos:workspace-mutated');
    } catch (err) {
      if (currentScopeKey.current === actionScopeKey) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCommitting(false);
    }
  };

  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
  );

  if (error) {
    const errorMessage = tabId === 'library' && error.startsWith('pack_disabled:')
      ? 'Research Sources and Claims are unavailable because the Research workbench is not installed or enabled for this profile.'
      : error;
    return (
      <div className="space-y-2">
        <HeaderBar title="Right Sidebar Error" />
        <p role="alert" className="rounded-md border border-task-failed/30 bg-task-failed/10 p-2 text-[11px] text-task-failed">
          {errorMessage}
        </p>
      </div>
    );
  }

  if (tabId === 'changes' || tabId === 'files' || tabId === 'checks') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return (
      <React.Suspense fallback={dockLazyFallback}>
        <CodingDockPanel
          tabId={tabId}
          inspectedTabUrl={inspectedTab?.url}
          activeWorkspace={activeWorkspace}
          workspaces={workspaces}
          onSelectWorkspace={onSelectWorkspace}
          activeTask={activeTask}
          onOpenTab={onOpenTab}
          loading={loading}
          hasCurrentData={dataIsCurrent}
          refresh={refresh}
          filter={filter}
          setFilter={setFilter}
          diffFiles={dataIsCurrent ? diffFiles : []}
          diffBranch={dataIsCurrent ? diffBranch : null}
          diffStats={dataIsCurrent ? diffStats : { add: 0, del: 0 }}
          fileEntries={dataIsCurrent ? fileEntries : []}
          fileTreeTruncated={dataIsCurrent && fileTreeTruncated}
          relativeDir={relativeDir}
          setRelativeDir={setRelativeDir}
          reviews={dataIsCurrent ? reviews : []}
          commitMsg={commitMsg}
          setCommitMsg={setCommitMsg}
          committing={committing}
          handleToggleStage={handleToggleStage}
          onStageAll={handleStageAll}
          onUnstageAll={handleUnstageAll}
          handleCommit={handleCommit}
        />
      </React.Suspense>
    );
  }

  if (tabId === 'library') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return (
      <React.Suspense fallback={dockLazyFallback}>
        <ResearchDockPanel
          tabId={tabId}
          inspectedTabUrl={inspectedTab?.url}
          activeTask={activeTask}
          onOpenTab={onOpenTab}
          loading={loading}
          hasCurrentData={dataIsCurrent}
          refresh={refresh}
          sources={dataIsCurrent ? sources : []}
          claims={dataIsCurrent ? claims : []}
          onHandoffClaim={handoffClaim}
        />
      </React.Suspense>
    );
  }

  if (tabId === 'bot_scope') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return (
      <React.Suspense fallback={dockLazyFallback}>
        <BotScopeMemoryPanel
          inspectedTabUrl={inspectedTab?.url}
          botItems={dataIsCurrent ? botItems : []}
          loading={loading}
          onRefresh={() => { void refresh(); }}
        />
      </React.Suspense>
    );
  }

  if (tabId === 'inbox' || tabId === 'vault' || tabId === 'live_risk' || tabId === 'bot_activity') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return (
      <React.Suspense fallback={dockLazyFallback}>
        <OperationalDockPanels
          tabId={tabId}
          inspectedTabUrl={inspectedTab?.url}
          activeTask={activeTask}
          activeWorkspace={activeWorkspace}
          activeSession={activeSession}
          onOpenTab={onOpenTab}
          loading={loading}
          hasCurrentData={dataIsCurrent}
          refresh={refresh}
          outbox={dataIsCurrent ? outbox : []}
          pendingHooks={dataIsCurrent ? pendingHooks : []}
          memoryProposals={dataIsCurrent ? memoryProposals : []}
          memoryFacts={dataIsCurrent ? memoryFacts : []}
          authorityGrants={dataIsCurrent ? authorityGrants : []}
          orders={dataIsCurrent ? orders : []}
          positions={dataIsCurrent ? positions : []}
          botItems={dataIsCurrent ? botItems : []}
          onApproveOutbox={approveOutbox}
          onRejectOutbox={rejectOutbox}
          onDispatchOutbox={dispatchOutbox}
          onApproveQuantOrder={approveQuantOrder}
          onTriggerQuantKillSwitch={triggerQuantKillSwitch}
          onResolveBotItem={resolveBotItem}
          onResolveHookPermission={resolveHookPermission}
          onResolveMemoryProposal={resolveMemoryProposal}
          onDeleteMemoryFact={deleteMemoryFact}
          onRevokeAuthorityGrant={revokeAuthorityGrant}
        />
      </React.Suspense>
    );
  }

  return null;
};
