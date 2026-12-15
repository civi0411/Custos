import { daemonClient } from '@/api/daemon_client';
import type { RightSidebarTab } from '@/architecture/workbenchRegistry';
import type { OrcaTab } from '@/components/workbenches/OrcaTabbedContainer';
import type { GovernanceState } from '@/context/GovernanceContext';
import type { Session } from '@/types';
import type {
  ExecutionWorkspace,
  OutboxActionItem,
  ReviewerRecord,
  Task,
  WorkspaceDiffEntry,
  WorkspaceFileEntry,
} from '@/types/domain';

export interface InspectorLoadContext {
  workbenchMode?: string;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  activeTask?: Task | null;
  inspectedTab?: OrcaTab;
  relativeDir: string;
  gov: GovernanceState;
  isCurrentRequest: () => boolean;
  setters: {
    setDiffFiles: (v: WorkspaceDiffEntry[]) => void;
    setDiffBranch: (v: string | null) => void;
    setDiffStats: (v: { add: number; del: number }) => void;
    setFileEntries: (v: WorkspaceFileEntry[]) => void;
    setFileTreeTruncated: (v: boolean) => void;
    setReviews: (v: ReviewerRecord[]) => void;
    setSources: (v: Array<{ id: string; title: string; sourceType: string }>) => void;
    setClaims: (v: Array<{ id: string; statement: string; level: string }>) => void;
    setOutbox: (v: OutboxActionItem[]) => void;
    setNotes: (v: Array<{ id: string; title: string }>) => void;
    setDrafts: (v: Array<{ id: string; title: string; kind?: string }>) => void;
    setPendingHooks: (v: Array<{ request_id: string; tool_name: string; tool_input?: Record<string, unknown>; cwd?: string | null }>) => void;
    setMemoryProposals: (v: Array<{ proposal_id: string; subject: string; predicate: string; object: string; confidence: number; status: string }>) => void;
    setMemoryFacts: (v: Array<{ id: string; subject: string; predicate: string; object: string; confidence: number }>) => void;
    setAuthorityGrants: (v: Array<{ id: string; capability: string; grantee: string; task_id: string }>) => void;
    setPositions: (v: Array<{ symbol: string; direction: string; quantity: number; unrealized_pnl?: number }>) => void;
    setOrders: (v: Array<{ id: string; symbol: string; direction: string; quantity: number; status: string; permit_id?: string }>) => void;
    setBotItems: (v: Array<{ id: string; title?: string; summary?: string; bucket?: string; status?: string; persona_id?: string; ask_questions?: any[] }>) => void;
  };
}

export type InspectorLoader = (ctx: InspectorLoadContext) => Promise<void>;

/**
 * Polymorphic Strategy Registry for Right Sidebar Inspector panels.
 * Replaces the monolithic if/else chain in RightSidebarDockPanels.
 */
export const INSPECTOR_LOADERS: Record<RightSidebarTab, InspectorLoader> = {
  async changes({ activeWorkspace, isCurrentRequest, setters }) {
    if (!activeWorkspace?.id) {
      setters.setDiffFiles([]);
      setters.setDiffBranch(null);
      setters.setDiffStats({ add: 0, del: 0 });
      return;
    }
    const res = await daemonClient.getWorkspaceDiff(activeWorkspace.id);
    if (!isCurrentRequest()) return;
    setters.setDiffFiles(res.files || []);
    setters.setDiffBranch(res.branch ?? activeWorkspace.active_branch ?? null);
    setters.setDiffStats({ add: res.total_additions ?? 0, del: res.total_deletions ?? 0 });
  },

  async files({ activeWorkspace, relativeDir, isCurrentRequest, setters }) {
    if (!activeWorkspace?.id) {
      setters.setFileEntries([]);
      setters.setFileTreeTruncated(false);
      setters.setDiffFiles([]);
      return;
    }
    const [treeRes, diffRes] = await Promise.allSettled([
      daemonClient.getWorkspaceFileTree(activeWorkspace.id, relativeDir || undefined, 1),
      daemonClient.getWorkspaceDiff(activeWorkspace.id),
    ]);
    if (!isCurrentRequest()) return;
    if (treeRes.status === 'rejected') throw treeRes.reason;
    const sorted = [...(treeRes.value.entries || [])].sort(
      (a, b) => Number(Boolean(b.is_dir ?? b.isDir)) - Number(Boolean(a.is_dir ?? a.isDir)) || a.name.localeCompare(b.name)
    );
    setters.setFileEntries(sorted);
    setters.setFileTreeTruncated(treeRes.value.truncated);
    if (diffRes.status === 'fulfilled') {
      setters.setDiffFiles(diffRes.value.files || []);
      setters.setDiffBranch(diffRes.value.branch ?? activeWorkspace.active_branch ?? null);
      setters.setDiffStats({ add: diffRes.value.total_additions ?? 0, del: diffRes.value.total_deletions ?? 0 });
    }
  },

  async checks({ activeTask, isCurrentRequest, setters }) {
    const res = await daemonClient.listReviews(activeTask?.id ? { target_id: activeTask.id } : undefined);
    if (!isCurrentRequest()) return;
    setters.setReviews(res || []);
  },

  async library({ activeWorkspace, activeTask, isCurrentRequest, setters }) {
    if (!activeWorkspace?.id && !activeTask?.id) {
      if (!isCurrentRequest()) return;
      setters.setSources([]);
      setters.setClaims([]);
      return;
    }
    const [srcRes, claimRes] = await Promise.allSettled([
      daemonClient.listResearchSources(),
      daemonClient.listResearchClaims(),
    ]);
    if (!isCurrentRequest()) return;
    setters.setSources(srcRes.status === 'fulfilled' ? (srcRes.value || []) : []);
    setters.setClaims(claimRes.status === 'fulfilled' ? (claimRes.value || []) : []);
  },

  async inbox({ activeTask, gov, isCurrentRequest, setters }) {
    await gov.refresh();
    if (!isCurrentRequest()) return;
    setters.setOutbox(activeTask?.id ? gov.outboxActions.filter((o) => o.task_id === activeTask.id) : gov.outboxActions);
    setters.setPendingHooks(gov.pendingHooks);
    setters.setMemoryProposals(gov.memoryProposals);
    setters.setBotItems(gov.botEscalations);
  },

  async vault({ activeSession, activeTask, isCurrentRequest, setters }) {
    const [nRes, dRes, factsRes, grantsRes] = await Promise.allSettled([
      daemonClient.listNotes(activeSession?.id),
      daemonClient.listDrafts(activeSession?.id, activeTask?.id),
      daemonClient.listMemoryFacts(30),
      daemonClient.listAuthorityGrants(activeTask?.id),
    ]);
    if (!isCurrentRequest()) return;
    setters.setNotes(nRes.status === 'fulfilled' ? (nRes.value || []) : []);
    setters.setDrafts(dRes.status === 'fulfilled' ? (dRes.value || []) : []);
    setters.setMemoryFacts(factsRes.status === 'fulfilled' ? (factsRes.value.facts || []) : []);
    setters.setAuthorityGrants(grantsRes.status === 'fulfilled' ? (grantsRes.value.grants || []) : []);
  },

  async live_risk({ activeTask, isCurrentRequest, setters }) {
    if (!activeTask?.id) {
      setters.setOrders([]);
      setters.setPositions([]);
      return;
    }
    const [oRes, pRes] = await Promise.all([
      daemonClient.listQuantOrders({ task_id: activeTask.id }),
      daemonClient.listQuantPositions({ task_id: activeTask.id }),
    ]);
    if (!isCurrentRequest()) return;
    setters.setOrders(oRes?.orders || []);
    setters.setPositions(pRes?.positions || []);
  },

  async bot_activity({ workbenchMode, inspectedTab, gov, isCurrentRequest, setters }) {
    const query = inspectedTab?.url?.includes('?')
      ? new URLSearchParams(inspectedTab.url.slice(inspectedTab.url.indexOf('?') + 1))
      : null;
    if (query?.get('new') === '1') {
      setters.setBotItems([]);
      return;
    }
    const roomId = query?.get('room') || undefined;
    const personaId = query?.get('persona') || undefined;
    const matchedPersona = personaId ? gov.personas.find((p: any) => p.id === personaId) : null;
    const isBoss = personaId === 'boss' || matchedPersona?.role_tier === 'boss';
    const res = await daemonClient.personas.listPersonaItems(
      roomId || isBoss ? undefined : personaId,
      undefined,
      50,
    );
    if (!isCurrentRequest()) return;
    let items = (res?.items || []).filter((i: any) => i.bucket === 'needs_you' || i.bucket === 'up_next');
    if (roomId) {
      const room = gov.rooms?.find((r: any) => r.id === roomId);
      const members = new Set<string>(room?.member_persona_ids ?? []);
      items = items.filter((i: any) => i.persona_id && members.has(i.persona_id));
    } else if (!personaId && workbenchMode) {
      const canonicalWb = workbenchMode === 'engineering' ? 'coding' : workbenchMode === 'copilot' ? 'assistant' : workbenchMode;
      const personaById = new Map(gov.personas.map((p: any) => [p.id, p]));
      items = items.filter((i: any) => {
        if (!i.persona_id) return true;
        const p: any = personaById.get(i.persona_id);
        if (!p) return true;
        return p.default_workbench === canonicalWb || p.acts_for?.allowed_workbenches?.includes(canonicalWb);
      });
    }
    setters.setBotItems(items);
  },

  async bot_scope({ inspectedTab, gov, isCurrentRequest, setters }) {
    const query = inspectedTab?.url?.includes('?')
      ? new URLSearchParams(inspectedTab.url.slice(inspectedTab.url.indexOf('?') + 1))
      : null;
    if (query?.get('new') === '1') {
      setters.setBotItems([]);
      return;
    }
    const roomId = query?.get('room') || undefined;
    const personaId = query?.get('persona') || undefined;
    const matchedPersona = personaId ? gov.personas.find((p: any) => p.id === personaId) : null;
    const isBoss = personaId === 'boss' || matchedPersona?.role_tier === 'boss';
    const res = await daemonClient.personas.listPersonaItems(
      roomId || isBoss ? undefined : personaId,
      undefined,
      50,
    );
    if (!isCurrentRequest()) return;
    let items = res?.items || [];
    if (roomId) {
      const room = gov.rooms?.find((r: any) => r.id === roomId);
      const members = new Set<string>(room?.member_persona_ids ?? []);
      items = items.filter((i: any) => i.persona_id && members.has(i.persona_id));
    }
    setters.setBotItems(items);
  },
  stage: async () => {},
};
