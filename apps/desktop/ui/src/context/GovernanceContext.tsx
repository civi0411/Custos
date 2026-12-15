import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { captureLiveRevision, isStaleFetch, markLiveRevision } from '@/api/live_revision';
import type { PersonaInboxItem } from '@/api/personas_client';
import type { OutboxActionItem } from '@/types/domain/harness';
import type { HeadlessAutomationJob } from '@/types/domain/fleet';
import type { SupervisionRunRecord } from '@/types/workflow_telemetry';

export interface PendingHookApprovalItem {
  request_id: string;
  tool_name: string;
  tool_input?: Record<string, unknown>;
  cwd?: string | null;
  session_id?: string | null;
  created_at: number;
}

export interface MemoryProposalItem {
  proposal_id: string;
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
  status: string;
  created_at: string;
  persona_scope?: string;
}

export interface AuthorityGrantItem {
  id: string;
  task_id: string;
  grantee: string;
  capability: string;
  constraints?: Record<string, unknown>;
  granted_at: string;
  expires_at?: string | null;
}

export interface PersonaSummaryItem {
  id: string;
  name: string;
  role?: string;
  role_tier?: 'specialist' | 'boss' | string;
  autonomy_level?: string;
  avatar?: { mascot: string; color: string; outfit?: string | null } | null;
  default_workbench?: string;
  preferred_model?: string | null;
  preferred_account_id?: string | null;
  preferred_effort?: string | null;
  memory_scope?: string;
  enabled?: boolean;
}

export interface PersonaRoomSummaryItem {
  id: string;
  title: string;
  member_persona_ids?: string[];
  default_workbench?: string;
  allow_bot_handoff?: boolean;
  max_handoff_depth?: number;
}

export interface GovernanceMetrics {
  tokens_in?: number | null;
  tokens_out?: number | null;
  total_tokens?: number | null;
  estimated_cost_usd?: number | null;
  active_runs?: number;
  pending_approvals?: number;
}

export interface GovernanceState {
  loading: boolean;
  hasLoadedOnce: boolean;
  pendingHooks: PendingHookApprovalItem[];
  botEscalations: PersonaInboxItem[];
  botHandledItems: PersonaInboxItem[];
  memoryProposals: MemoryProposalItem[];
  outboxActions: OutboxActionItem[];
  pendingOutbox: OutboxActionItem[];
  activeGrants: AuthorityGrantItem[];
  personas: PersonaSummaryItem[];
  rooms: PersonaRoomSummaryItem[];
  recentRuns: SupervisionRunRecord[];
  automations: HeadlessAutomationJob[];
  globalMetrics: GovernanceMetrics | null;
  pendingCount: number;
  resolvingIds: Record<string, boolean>;
  refresh: () => Promise<void>;
  resolveHook: (requestId: string, allow: boolean, reason?: string) => Promise<void>;
  resolveMemory: (proposalId: string, accept: boolean) => Promise<void>;
  resolvePersonaItem: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
  approveOutbox: (id: string, expectedDigest?: string) => Promise<void>;
  rejectOutbox: (id: string, reason?: string) => Promise<void>;
  dispatchOutbox: (id: string) => Promise<void>;
  createGrant: (params: { task_id?: string; grantee: string; capability: string; constraints?: Record<string, unknown>; ttl_seconds?: number }) => Promise<void>;
  revokeGrant: (id: string) => Promise<void>;
}

const GovernanceContext = createContext<GovernanceState | null>(null);

function unwrapSnapshotList<T>(raw: unknown, nestedKey?: string): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (nestedKey && raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>)[nestedKey])) {
    return (raw as Record<string, unknown>)[nestedKey] as T[];
  }
  return [];
}

export const GovernanceProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [pendingHooks, setPendingHooks] = useState<PendingHookApprovalItem[]>([]);
  const [botEscalations, setBotEscalations] = useState<PersonaInboxItem[]>([]);
  const [botHandledItems, setBotHandledItems] = useState<PersonaInboxItem[]>([]);
  const [memoryProposals, setMemoryProposals] = useState<MemoryProposalItem[]>([]);
  const [outboxActions, setOutboxActions] = useState<OutboxActionItem[]>([]);
  const [activeGrants, setActiveGrants] = useState<AuthorityGrantItem[]>([]);
  const [personas, setPersonas] = useState<PersonaSummaryItem[]>([]);
  const [rooms, setRooms] = useState<PersonaRoomSummaryItem[]>([]);
  const [recentRuns, setRecentRuns] = useState<SupervisionRunRecord[]>([]);
  const [automations, setAutomations] = useState<HeadlessAutomationJob[]>([]);
  const [globalMetrics, setGlobalMetrics] = useState<GovernanceMetrics | null>(null);
  const [resolvingIds, setResolvingIds] = useState<Record<string, boolean>>({});
  const inFlightRef = useRef(false);
  const dirtyRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);
  const lastSnapshotSigRef = useRef('');

  const refresh = useCallback(async () => {
    if (inFlightRef.current) {
      dirtyRef.current = true;
      return;
    }
    inFlightRef.current = true;
    dirtyRef.current = false;
    const isInitialLoad = !hasLoadedOnceRef.current;
    if (isInitialLoad) setLoading(true);
    const rev = captureLiveRevision('governance:snapshot');
    try {
      const snap = await daemonClient.shared.getGovernanceSnapshot();
      if (isStaleFetch('governance:snapshot', rev)) return;
      if (snap && typeof snap === 'object') {
        const sig = JSON.stringify(snap);
        if (sig !== lastSnapshotSigRef.current) {
          lastSnapshotSigRef.current = sig;
          setPendingHooks(unwrapSnapshotList<PendingHookApprovalItem>(snap.pending_hooks ?? snap.pendingHooks, 'hooks'));
          setBotEscalations(
            unwrapSnapshotList<PersonaInboxItem>(
              snap.bot_escalations ?? snap.needs_you_items ?? snap.escalations ?? snap.botEscalations,
              'items',
            ),
          );
          setBotHandledItems(
            unwrapSnapshotList<PersonaInboxItem>(
              snap.bot_handled_items ?? snap.handled_items ?? snap.botHandledItems,
              'items',
            ),
          );
          setMemoryProposals(
            unwrapSnapshotList<MemoryProposalItem>(snap.memory_proposals ?? snap.memoryProposals, 'proposals'),
          );
          setOutboxActions(
            unwrapSnapshotList<OutboxActionItem>(snap.outbox_actions ?? snap.outbox ?? snap.outboxActions, 'items'),
          );
          setActiveGrants(
            unwrapSnapshotList<AuthorityGrantItem>(
              snap.active_grants ?? snap.authority_grants ?? snap.grants ?? snap.activeGrants,
              'grants',
            ),
          );
          setPersonas(unwrapSnapshotList<PersonaSummaryItem>(snap.personas, 'personas'));
          setRooms(unwrapSnapshotList<PersonaRoomSummaryItem>(snap.rooms, 'rooms'));
          setRecentRuns(unwrapSnapshotList<SupervisionRunRecord>(snap.recent_runs ?? snap.runs ?? snap.recentRuns, 'runs'));
          setAutomations(unwrapSnapshotList<HeadlessAutomationJob>(snap.automations ?? snap.headless_jobs, 'jobs'));
          const metricsRaw = snap.global_metrics ?? snap.session_metrics ?? snap.metrics ?? null;
          setGlobalMetrics(metricsRaw && typeof metricsRaw === 'object' ? (metricsRaw as GovernanceMetrics) : null);
        }
      }
      if (!hasLoadedOnceRef.current) {
        hasLoadedOnceRef.current = true;
        setHasLoadedOnce(true);
      }
    } catch {
      // Preserve last real snapshot if daemon is still starting.
    } finally {
      inFlightRef.current = false;
      if (isInitialLoad) setLoading(false);
      if (dirtyRef.current) {
        dirtyRef.current = false;
        void refresh();
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    let debounceTimer: number | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void refresh();
      }, 250);
    };
    const GOVERNANCE_EVENTS = new Set([
      'hook_permission_requested',
      'hook_permission_resolved',
      'persona_item_updated',
      'outbox_updated',
      'memory_proposal_resolved',
      'grant_updated',
      'run_updated',
      'automation_job_dispatched',
      'blackboard_updated',
      'lagged',
    ]);
    const unsubscribeGlobal = daemonClient.subscribeGlobalEvents((ev) => {
      if (!ev?.type || GOVERNANCE_EVENTS.has(ev.type)) {
        markLiveRevision('governance:snapshot');
        scheduleRefresh();
      }
    });
    const onMutated = () => scheduleRefresh();
    const onVisible = () => {
      if (!document.hidden) scheduleRefresh();
    };
    window.addEventListener('custos:workspace-mutated', onMutated);
    document.addEventListener('visibilitychange', onVisible);
    const reconciliationTimer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 180_000);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      unsubscribeGlobal();
      window.removeEventListener('custos:workspace-mutated', onMutated);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(reconciliationTimer);
    };
  }, [refresh]);

  const withResolving = useCallback(async (key: string, fn: () => Promise<void>) => {
    setResolvingIds((prev) => ({ ...prev, [key]: true }));
    try {
      await fn();
      lastSnapshotSigRef.current = '';
      await refresh();
    } finally {
      setResolvingIds((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }, [refresh]);

  const resolveHook = useCallback((requestId: string, allow: boolean, reason?: string) =>
    withResolving(`hook:${requestId}`, async () => {
      await daemonClient.resolveHookPermission(requestId, allow, reason);
      setPendingHooks((prev) => prev.filter((item) => item.request_id !== requestId));
    }), [withResolving]);

  const resolveMemory = useCallback((proposalId: string, accept: boolean) =>
    withResolving(`memory:${proposalId}`, async () => {
      await daemonClient.resolveMemoryProposal(proposalId, accept);
      setMemoryProposals((prev) => prev.filter((item) => item.proposal_id !== proposalId));
    }), [withResolving]);

  const resolvePersonaItem = useCallback((itemId: string, decision: string, selectedOptions?: string[]) =>
    withResolving(`persona:${itemId}`, async () => {
      await daemonClient.personas.resolvePersonaItem(itemId, decision, selectedOptions);
      setBotEscalations((prev) => prev.filter((item) => item.id !== itemId));
    }), [withResolving]);

  const approveOutbox = useCallback((id: string, expectedDigest?: string) =>
    withResolving(`outbox:${id}`, async () => {
      await daemonClient.approveOutbox(id, expectedDigest);
    }), [withResolving]);

  const rejectOutbox = useCallback((id: string, reason?: string) =>
    withResolving(`outbox:${id}`, async () => {
      await daemonClient.rejectOutbox(id, reason);
    }), [withResolving]);

  const dispatchOutbox = useCallback((id: string) =>
    withResolving(`outbox:${id}`, async () => {
      await daemonClient.dispatchOutbox(id);
    }), [withResolving]);

  const createGrant = useCallback((params: { task_id?: string; grantee: string; capability: string; constraints?: Record<string, unknown>; ttl_seconds?: number }) =>
    withResolving(`grant:create:${params.capability}`, async () => {
      await daemonClient.createAuthorityGrant(params);
    }), [withResolving]);

  const revokeGrant = useCallback((id: string) =>
    withResolving(`grant:${id}`, async () => {
      await daemonClient.revokeAuthorityGrant(id);
      setActiveGrants((prev) => prev.filter((item) => item.id !== id));
    }), [withResolving]);

  const pendingOutbox = useMemo(
    () => outboxActions.filter((item) => item.status === 'pending_approval'),
    [outboxActions]
  );

  const pendingCount = useMemo(() => {
    // Deduplicate Bot escalations that mirror an already-counted hook permission or memory proposal.
    const uniqueBotEscalations = botEscalations.filter((item) => {
      const k = String(item.kind || '').toLowerCase();
      return !(k === 'hook_permission' || k === 'memory_proposal');
    });
    return pendingHooks.length + uniqueBotEscalations.length + memoryProposals.length + pendingOutbox.length;
  }, [pendingHooks.length, botEscalations, memoryProposals.length, pendingOutbox.length]);

  const value = useMemo<GovernanceState>(() => ({
    loading,
    hasLoadedOnce,
    pendingHooks,
    botEscalations,
    botHandledItems,
    memoryProposals,
    outboxActions,
    pendingOutbox,
    activeGrants,
    personas,
    rooms,
    recentRuns,
    automations,
    globalMetrics,
    pendingCount,
    resolvingIds,
    refresh,
    resolveHook,
    resolveMemory,
    resolvePersonaItem,
    approveOutbox,
    rejectOutbox,
    dispatchOutbox,
    createGrant,
    revokeGrant,
  }), [
    loading,
    hasLoadedOnce,
    pendingHooks,
    botEscalations,
    botHandledItems,
    memoryProposals,
    outboxActions,
    pendingOutbox,
    activeGrants,
    personas,
    rooms,
    recentRuns,
    automations,
    globalMetrics,
    pendingCount,
    resolvingIds,
    refresh,
    resolveHook,
    resolveMemory,
    resolvePersonaItem,
    approveOutbox,
    rejectOutbox,
    dispatchOutbox,
    createGrant,
    revokeGrant,
  ]);

  return <GovernanceContext.Provider value={value}>{children}</GovernanceContext.Provider>;
};

export function useGovernance(): GovernanceState {
  const ctx = useContext(GovernanceContext);
  if (!ctx) throw new Error('useGovernance must be used within GovernanceProvider');
  return ctx;
}
