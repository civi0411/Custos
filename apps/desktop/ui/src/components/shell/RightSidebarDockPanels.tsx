import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CodingDockPanel } from './right-sidebar/CodingDockPanel';
import { ResearchDockPanel } from './right-sidebar/ResearchDockPanel';
import { OperationalDockPanels } from './right-sidebar/OperationalDockPanels';
import { BotScopeMemoryPanel } from './right-sidebar/BotScopeMemoryPanel';
import { DockHeaderBar } from './right-sidebar/DockPrimitives';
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
  inspectedTab?: import('@/components/workbenches/OrcaTabbedContainer').OrcaTab;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  activeTask?: Task | null;
  workspaces?: ExecutionWorkspace[];
  onSelectWorkspace?: (workspaceId: string) => void;
  onOpenTab?: DockOpenTabFn;
}

export const RightSidebarDockPanels: React.FC<DockProps> = ({
  tabId,
  inspectedTab,
  activeWorkspace,
  activeSession,
  activeTask,
  workspaces = [],
  onSelectWorkspace,
  onOpenTab,
}) => {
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
  const [notes, setNotes] = useState<Array<{ id: string; title: string }>>([]);
  const [drafts, setDrafts] = useState<Array<{ id: string; title: string; kind?: string }>>([]);
  const [pendingHooks, setPendingHooks] = useState<Array<{ request_id: string; tool_name: string; tool_input?: Record<string, unknown>; cwd?: string | null }>>([]);
  const [memoryProposals, setMemoryProposals] = useState<Array<{ proposal_id: string; subject: string; predicate: string; object: string; confidence: number; status: string }>>([]);
  const [memoryFacts, setMemoryFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string; confidence: number }>>([]);
  const [authorityGrants, setAuthorityGrants] = useState<Array<{ id: string; capability: string; grantee: string; task_id: string }>>([]);

  // Quant
  const [positions, setPositions] = useState<Array<{ symbol: string; direction: string; quantity: number; unrealized_pnl?: number }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; symbol: string; direction: string; quantity: number; status: string; permit_id?: string }>>([]);
  const refreshSequence = useRef(0);
  const scopeKey = [tabId, activeWorkspace?.id ?? '', activeWorkspace?.active_branch ?? '', activeTask?.id ?? '', activeSession?.id ?? '', relativeDir, inspectedTab?.url ?? ''].join('\u0000');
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
    const isCurrentRequest = () => requestId === refreshSequence.current && currentScopeKey.current === requestScopeKey;
    setLoading(true);
    setError(null);
    try {
      const loader = INSPECTOR_LOADERS[tabId as RightSidebarTab];
      if (loader) {
        await loader({
          activeWorkspace,
          activeTask,
          inspectedTab,
          relativeDir,
          gov,
          isCurrentRequest,
          setters: {
            setDiffFiles, setDiffBranch, setDiffStats, setFileEntries, setFileTreeTruncated,
            setReviews, setSources, setClaims, setOutbox, setNotes, setDrafts,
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
  }, [tabId, activeWorkspace?.id, activeWorkspace?.active_branch, relativeDir, activeTask?.id, activeSession?.id, inspectedTab?.url, scopeKey]);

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
    setNotes([]);
    setDrafts([]);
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
    setCommitMsg('');
  }, [activeWorkspace?.id]);

  useEffect(() => {
    const onMutated = () => { void refresh(); };
    const unsubGlobal = daemonClient.subscribeGlobalEvents((ev) => {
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
    window.addEventListener('focus', onMutated);
    return () => {
      unsubGlobal();
      window.removeEventListener('custos:workspace-mutated', onMutated);
      window.removeEventListener('focus', onMutated);
    };
  }, [refresh, tabId]);

  const runDockAction = useCallback(async (action: () => Promise<unknown>) => {
    const actionScopeKey = scopeKey;
    setError(null);
    setLoading(true);
    try {
      await action();
      await refresh();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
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
  const approveQuantOrder = useCallback((orderId: string, permitId: string) => {
    if (!activeTask?.id) { setError('Select the Task that owns this order before approving it.'); return; }
    void runDockAction(() => daemonClient.approveQuantOrder({ order_id: orderId, permit_id: permitId, task_id: activeTask.id }));
  }, [activeTask?.id, runDockAction]);
  const resolveBotItem = useCallback((id: string, resolution: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => {
    void runDockAction(() => daemonClient.personas.resolvePersonaItem(id, resolution, selectedOptions));
  }, [runDockAction]);
  const resolveHookPermission = useCallback((requestId: string, allow: boolean) => {
    void runDockAction(() => daemonClient.resolveHookPermission(requestId, allow));
  }, [runDockAction]);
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
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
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
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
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
    const errorMessage = (tabId === 'library' || tabId === 'claims') && error.startsWith('pack_disabled:')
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
    return <CodingDockPanel
      tabId={tabId}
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
      handleCommit={handleCommit}
    />;
  }

  if (tabId === 'library' || tabId === 'claims') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return <ResearchDockPanel
      tabId={tabId}
      activeTask={activeTask}
      onOpenTab={onOpenTab}
      loading={loading}
      hasCurrentData={dataIsCurrent}
      refresh={refresh}
      sources={dataIsCurrent ? sources : []}
      claims={dataIsCurrent ? claims : []}
      onHandoffClaim={handoffClaim}
    />;
  }

  if (tabId === 'bot_scope') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return (
      <BotScopeMemoryPanel
        inspectedTabUrl={inspectedTab?.url}
        botItems={dataIsCurrent ? botItems : []}
        loading={loading}
        onRefresh={() => { void refresh(); }}
      />
    );
  }

  if (tabId === 'inbox' || tabId === 'vault' || tabId === 'live_risk' || tabId === 'bot_activity') {
    const dataIsCurrent = loadedScopeKey === scopeKey;
    return <OperationalDockPanels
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
      notes={dataIsCurrent ? notes : []}
      drafts={dataIsCurrent ? drafts : []}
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
      onResolveBotItem={resolveBotItem}
      onResolveHookPermission={resolveHookPermission}
      onResolveMemoryProposal={resolveMemoryProposal}
      onDeleteMemoryFact={deleteMemoryFact}
      onRevokeAuthorityGrant={revokeAuthorityGrant}
    />;
  }

  return null;
};
