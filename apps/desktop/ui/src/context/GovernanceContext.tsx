import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { daemonClient } from '@/api/daemon_client';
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

  const refresh = useCallback(async () => {
    if (inFlightRef.current) {
      dirtyRef.current = true;
      return;
    }
    inFlightRef.current = true;
    dirtyRef.current = false;
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        daemonClient.listPendingHooks(),
        daemonClient.personas.listPersonaItems(undefined, 'needs_you', 30),
        daemonClient.personas.listPersonaItems(undefined, 'handled', 20),
        daemonClient.listMemoryProposals('pending', 20),
        daemonClient.listOutbox(),
        daemonClient.listAuthorityGrants(),
        daemonClient.personas.listPersonas(),
        daemonClient.personas.listPersonaRooms(),
        daemonClient.listSupervisionRuns({ limit: 15 }),
        daemonClient.listHeadlessJobs(),
        daemonClient.getSessionMetrics(),
      ]);

      if (results[0].status === 'fulfilled') setPendingHooks(results[0].value || []);
      if (results[1].status === 'fulfilled') setBotEscalations(results[1].value?.items || []);
      if (results[2].status === 'fulfilled') setBotHandledItems(results[2].value?.items || []);
      if (results[3].status === 'fulfilled') setMemoryProposals(results[3].value?.proposals || []);
      if (results[4].status === 'fulfilled') setOutboxActions(results[4].value || []);
      if (results[5].status === 'fulfilled') setActiveGrants(results[5].value?.grants || []);
      if (results[6].status === 'fulfilled') setPersonas(results[6].value?.personas || []);
      if (results[7].status === 'fulfilled') setRooms(results[7].value?.rooms || []);
      if (results[8].status === 'fulfilled') setRecentRuns(results[8].value?.runs || []);
      if (results[9].status === 'fulfilled') setAutomations(results[9].value || []);
      if (results[10].status === 'fulfilled') setGlobalMetrics(results[10].value || null);
      setHasLoadedOnce(true);
    } catch {
      // Preserve last real snapshot if daemon is still starting.
    } finally {
      inFlightRef.current = false;
      setLoading(false);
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
      }, 300);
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
    ]);
    const unsubscribeGlobal = daemonClient.subscribeGlobalEvents((ev) => {
      if (!ev?.type || GOVERNANCE_EVENTS.has(ev.type)) scheduleRefresh();
    });
    const onMutated = () => scheduleRefresh();
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('custos:workspace-mutated', onMutated);
    document.addEventListener('visibilitychange', onVisible);
    const safetyTimer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30_000);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      unsubscribeGlobal();
      window.removeEventListener('custos:workspace-mutated', onMutated);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(safetyTimer);
    };
  }, [refresh]);

  const withResolving = useCallback(async (key: string, fn: () => Promise<void>) => {
    setResolvingIds((prev) => ({ ...prev, [key]: true }));
    try {
      await fn();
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

  const pendingCount = useMemo(
    () => pendingHooks.length + botEscalations.length + memoryProposals.length + pendingOutbox.length,
    [pendingHooks.length, botEscalations.length, memoryProposals.length, pendingOutbox.length]
  );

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
