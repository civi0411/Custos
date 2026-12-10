import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { PersonaThreadSummary } from '@/api/personas_client';
import { useAppContext } from '@/context/AppContext';
import type { LiveRunSnapshot } from '@/types/domain';
import { getActiveWorkbenchIds } from '../registry';
import type { OrcaTabId } from '../workbenchResources';
import type { WorktreeCandidateInput } from './BlackboardAndWorktreeMatrix';
import type { BotProposalData } from './BotDelegationRow';
import { BotEditor, defaultCapabilitiesForTemplate } from './BotEditor';
import { BotRoomChat } from './BotRoomChat';
import { BotsStarterGrid } from './BotsStarterGrid';

function mapAskOiExplain(res: any) {
  if (!res?.oi_explain && !res?.topology) return null;
  const ex = res?.oi_explain;
  const rejected = Array.isArray(ex?.candidates)
    ? ex.candidates
        .filter((c: any) => c && c.admissible === false)
        .map((c: any) => ({
          topology: String(c.topology ?? ''),
          reason: Array.isArray(c.rejection_reasons) ? c.rejection_reasons.join('; ') : String(c.rejection_reason ?? 'pruned'),
        }))
    : [];
  return {
    selected_topology: String(ex?.chosen_topology || ex?.selected_topology || res?.topology || 'T1SingleWorker'),
    estimated_tokens: typeof ex?.estimated_tokens === 'number' ? ex.estimated_tokens : Array.isArray(ex?.cost_range_tokens) ? ex.cost_range_tokens[1] : undefined,
    estimated_usd: typeof ex?.estimated_cost_usd === 'number' ? ex.estimated_cost_usd : Array.isArray(ex?.cost_range_usd) ? ex.cost_range_usd[1] : undefined,
    candidate_count: Array.isArray(ex?.candidates) ? ex.candidates.length : undefined,
    rationale: typeof ex?.reasoning === 'string' ? ex.reasoning : typeof ex?.summary === 'string' ? ex.summary : undefined,
    rejected,
  };
}

export function BotsWorkbenchPane({
  targetUrl,
  onShowToast,
  onSelectTarget,
  onConsumeUrlPrompt,
  onOpenWorkspaceInStudio,
  onOpenTab,
}: {
  targetUrl?: string;
  onShowToast?: (msg: string) => void;
  onSelectTarget?: (type: 'persona' | 'room', id: string, threadId?: string) => void;
  onConsumeUrlPrompt?: () => void;
  onOpenWorkspaceInStudio?: (workspaceId?: string) => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
}) {
  const { installedWorkbenches, selectedModel, selectedModelAccountId, selectedReasoningEffort } = useAppContext();
  const [personas, setPersonas] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [threads, setThreads] = useState<PersonaThreadSummary[]>([]);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [pendingItems, setPendingItems] = useState<any[]>([]);

  const [selectedType, setSelectedType] = useState<'persona' | 'room'>('persona');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeThreadId, setActiveThreadId] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [editingTarget, setEditingTarget] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeRuns, setActiveRuns] = useState<
    Record<string, { runId: string; sessionId: string; personaId: string; targetKey: string }>
  >({});
  const [snapshotsByRunId, setSnapshotsByRunId] = useState<Record<string, LiveRunSnapshot>>({});
  const [lastOiExplain, setLastOiExplain] = useState<any | null>(null);
  const [escalatePrompt, setEscalatePrompt] = useState<string | null>(null);
  const loadEpochRef = useRef(0);
  const watchersRef = useRef<Map<string, AbortController>>(new Map());
  const selectedRef = useRef<{ type: 'persona' | 'room'; id: string | null; threadId?: string }>({ type: 'persona', id: null });
  selectedRef.current = { type: selectedType, id: selectedId, threadId: activeThreadId };

  const { urlWorkspaceId, urlPrompt } = useMemo(() => {
    if (!targetUrl || !targetUrl.includes('?')) return { urlWorkspaceId: null, urlPrompt: null };
    const params = new URLSearchParams(targetUrl.slice(targetUrl.indexOf('?') + 1));
    return { urlWorkspaceId: params.get('workspace') || null, urlPrompt: params.get('prompt') || null };
  }, [targetUrl]);

  const loadConversation = useCallback(async (type: 'persona' | 'room', id: string, threadId?: string) => {
    const epoch = ++loadEpochRef.current;
    const isNewThread = type === 'persona' && threadId === 'new';
    const historyRoomId = type === 'persona' ? (threadId || `dm:${id}`) : id;
    const isBoss = type === 'persona' && id === 'boss';
    try {
      const [histRes, itemsRes, threadsRes] = await Promise.all([
        isNewThread
          ? Promise.resolve({ messages: [] })
          : daemonClient.personas.listPersonaRoomHistory(historyRoomId, 60).catch(() => ({ messages: [] })),
        type === 'persona' && !isBoss
          ? daemonClient.personas.listPersonaItems(id, 'needs_you', 20).catch(() => ({ items: [] }))
          : daemonClient.personas.listPersonaItems(undefined, 'needs_you', 20).catch(() => ({ items: [] })),
        type === 'persona'
          ? daemonClient.personas.listPersonaThreads(id).catch(() => ({ threads: [] }))
          : Promise.resolve({ threads: [] }),
      ]);
      if (epoch !== loadEpochRef.current) return;
      setRoomMessages(histRes.messages ?? []);
      setPendingItems((itemsRes.items ?? []).filter((i: any) => !i.resolved_at));
      setThreads(threadsRes.threads ?? []);
    } catch {
      if (epoch !== loadEpochRef.current) return;
      setRoomMessages([]);
      setPendingItems([]);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [pRes, rRes, tRes] = await Promise.all([
        daemonClient.personas.listPersonas(),
        daemonClient.personas.listPersonaRooms(),
        daemonClient.personas.listPersonaTemplates(),
      ]);
      const pList = pRes.personas ?? [];
      const rList = rRes.rooms ?? [];
      setPersonas(pList);
      setRooms(rList);
      setTemplates(tRes.templates ?? []);
      setSelectedId((prev) => {
        if (prev && (pList.some((p: any) => p.id === prev) || rList.some((r: any) => r.id === prev))) return prev;
        if (pList[0]?.id) { setSelectedType('persona'); return pList[0].id; }
        if (rList[0]?.id) { setSelectedType('room'); return rList[0].id; }
        return null;
      });
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const onMutated = () => {
      void refreshAll();
      const cur = selectedRef.current;
      if (cur.id) void loadConversation(cur.type, cur.id, cur.threadId);
    };
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      const cur = selectedRef.current;
      if (ev.type === 'lagged' || ev.type === 'persona_item_updated') {
        onMutated();
        return;
      }
      if (ev.type === 'persona_room_message_added' && cur.id) {
        const expectedRoomId = cur.type === 'persona' ? (cur.threadId || `dm:${cur.id}`) : cur.id;
        if (!ev.room_id || ev.room_id === expectedRoomId) {
          void loadConversation(cur.type, cur.id, cur.threadId);
        }
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      unsub();
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [refreshAll, loadConversation]);

  // Clean up all background SSE watchers on unmount
  useEffect(() => {
    const map = watchersRef.current;
    return () => {
      for (const ctrl of map.values()) ctrl.abort();
      map.clear();
    };
  }, []);

  const removeWatchedRuns = useCallback((runIds: string[]) => {
    for (const rid of runIds) {
      watchersRef.current.get(rid)?.abort();
      watchersRef.current.delete(rid);
    }
    setActiveRuns((prev) => {
      const next = { ...prev };
      for (const rid of runIds) delete next[rid];
      return next;
    });
    setSnapshotsByRunId((prev) => {
      const next = { ...prev };
      for (const rid of runIds) delete next[rid];
      return next;
    });
  }, []);

  const attachRunWatcher = useCallback(
    (entry: { runId: string; sessionId: string; personaId: string; targetKey: string }) => {
      if (watchersRef.current.has(entry.runId)) return;
      const controller = new AbortController();
      watchersRef.current.set(entry.runId, controller);
      setActiveRuns((prev) => ({ ...prev, [entry.runId]: entry }));
      void daemonClient
        .watchRun(
          entry.sessionId,
          entry.runId,
          (snap) => {
            setSnapshotsByRunId((prev) => ({ ...prev, [entry.runId]: snap }));
            if (['completed', 'failed', 'cancelled', 'interrupted', 'suspended'].includes(snap.status)) {
              const cur = selectedRef.current;
              const curKey = cur.id ? `${cur.type}:${cur.id}:${cur.threadId || 'home'}` : '';
              if (cur.id && curKey === entry.targetKey) {
                void loadConversation(cur.type, cur.id, cur.threadId).finally(() => removeWatchedRuns([entry.runId]));
              } else {
                removeWatchedRuns([entry.runId]);
              }
            }
          },
          controller.signal,
        )
        .catch(() => removeWatchedRuns([entry.runId]));
    },
    [loadConversation, removeWatchedRuns],
  );

  useEffect(() => {
    if (!targetUrl) return;
    if (!targetUrl.includes('?')) {
      setEditing(false);
      return;
    }
    const params = new URLSearchParams(targetUrl.slice(targetUrl.indexOf('?') + 1));
    const personaId = params.get('persona');
    const roomId = params.get('room');
    const threadParam = params.get('thread') || undefined;
    const assignModel = params.get('assignModel');
    if (personaId) {
      setSelectedType('persona');
      setSelectedId(personaId);
      setActiveThreadId(threadParam);
      setEditing(false);
    } else if (roomId) {
      setSelectedType('room');
      setSelectedId(roomId);
      setActiveThreadId(undefined);
      setEditing(false);
    } else if (params.get('new') === '1' || assignModel) {
      setEditingTarget(assignModel ? { preferred_model: assignModel } : null);
      setEditing(true);
    }
  }, [targetUrl]);

  useEffect(() => {
    if (!selectedId) return;
    setRoomMessages([]);
    void loadConversation(selectedType, selectedId, activeThreadId);
  }, [selectedType, selectedId, activeThreadId, loadConversation]);

  const selectedTarget =
    selectedType === 'persona'
      ? personas.find((p) => p.id === selectedId) ?? null
      : rooms.find((r) => r.id === selectedId) ?? null;

  const activeThreadTitle = useMemo(() => {
    if (!activeThreadId || activeThreadId === 'new') return undefined;
    return threads.find((t) => t.id === activeThreadId)?.title;
  }, [activeThreadId, threads]);

  const threadCandidates = useMemo<WorktreeCandidateInput[]>(() => {
    const activeThread = activeThreadId ? threads.find((t) => t.id === activeThreadId) : threads.find((t) => t.is_home);
    const workers = activeThread?.active_workers ?? threads.flatMap((t) => t.active_workers ?? []);
    return workers
      .filter((w) => Boolean(w.workspace_id))
      .map((w) => ({
        workspaceId: w.workspace_id!,
        label: w.workspace_name || w.title,
        branch: w.branch || undefined,
      }));
  }, [activeThreadId, threads]);

  const scopedPendingItems = useMemo(() => {
    if (!selectedTarget) return [];
    if (selectedType === 'persona') {
      const isBossTarget = selectedTarget.role_tier === 'boss' || selectedTarget.id === 'boss';
      return isBossTarget
        ? pendingItems
        : pendingItems.filter((item) => item.persona_id === selectedTarget.id);
    }
    const members = new Set<string>(selectedTarget.member_persona_ids ?? []);
    return pendingItems.filter((item) => item.persona_id && members.has(item.persona_id));
  }, [pendingItems, selectedTarget, selectedType]);

  const currentTargetKey = selectedId ? `${selectedType}:${selectedId}:${activeThreadId || 'home'}` : '';
  const activeStreamsForTarget = useMemo(() => {
    if (!currentTargetKey) return [];
    return Object.values(activeRuns)
      .filter((r) => r.targetKey === currentTargetKey && snapshotsByRunId[r.runId])
      .map((r) => ({
        runId: r.runId,
        sessionId: r.sessionId,
        personaId: r.personaId,
        snapshot: snapshotsByRunId[r.runId],
      }));
  }, [activeRuns, snapshotsByRunId, currentTargetKey]);

  const handleSaveBot = async (profile: Record<string, unknown>) => {
    await daemonClient.personas.upsertPersona(profile);
    const savedId = String(profile.id);
    setEditing(false);
    setEditingTarget(null);
    setSelectedType('persona');
    setSelectedId(savedId);
    onSelectTarget?.('persona', savedId);
    await refreshAll();
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    onShowToast?.(`Saved bot @${savedId}.`);
  };

  const handleQuickCreateFromTemplate = async (tpl: any) => {
    try {
      await handleSaveBot({
        id: tpl.id, name: tpl.name, role: tpl.role,
        role_tier: tpl.role_tier ?? 'specialist', autonomy_level: tpl.autonomy_level ?? 'l4_approver',
        avatar: tpl.avatar ?? null,
        default_workbench: tpl.workbench ?? getActiveWorkbenchIds(installedWorkbenches)[0] ?? 'assistant',
        preferred_model: tpl.preferred_model ?? null, preferred_account_id: tpl.preferred_account_id ?? null, preferred_effort: tpl.preferred_effort ?? null,
        memory_scope: `persona:${tpl.id}`, allowed_triggers: { type: 'owner_only' },
        acts_for: {
          allowed_workbenches: tpl.role_tier === 'boss' ? getActiveWorkbenchIds(installedWorkbenches) : [tpl.workbench ?? 'assistant'],
          allowed_capabilities: defaultCapabilitiesForTemplate(tpl),
          max_autonomous_risk: tpl.max_autonomous_risk ?? 'low',
          require_biometric_for_mutations: tpl.require_biometric_for_mutations ?? true,
          allow_mobile_dispatch: true,
        },
        sovereign_instructions: tpl.sovereign_instructions ?? '', look_around_job_id: null, max_up_next_items: 5, enabled: true,
      });
    } catch (err) {
      onShowToast?.(`Could not create bot: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAcceptBotProposal = async (proposal: BotProposalData) => {
    const wb = proposal.workbench || getActiveWorkbenchIds(installedWorkbenches)[0] || 'coding';
    const isCodeWb = wb === 'coding' || wb === 'engineering';
    try {
      await handleSaveBot({
        id: proposal.id, name: proposal.name, role: proposal.role, role_tier: 'specialist', autonomy_level: 'l4_approver', avatar: null,
        default_workbench: wb, memory_scope: `persona:${proposal.id}`, allowed_triggers: { type: 'owner_only' },
        acts_for: {
          allowed_workbenches: [wb],
          allowed_capabilities: defaultCapabilitiesForTemplate({ id: proposal.id, workbench: wb }),
          max_autonomous_risk: isCodeWb ? 'medium' : 'low',
          require_biometric_for_mutations: !isCodeWb,
          allow_mobile_dispatch: true,
        },
        sovereign_instructions: proposal.description || `Specialist Bot for ${proposal.role}.`,
        look_around_job_id: null, max_up_next_items: 5, enabled: true,
      });
    } catch (err) {
      onShowToast?.(`Could not create bot: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSend = async (text: string) => {
    if (!selectedId) return;
    const routedModel = selectedModel || undefined;
    const routedAccount =
      routedModel && selectedModelAccountId && !selectedModelAccountId.startsWith('ai-local')
        ? selectedModelAccountId
        : undefined;
    const routedEffort = routedModel && selectedReasoningEffort ? selectedReasoningEffort : undefined;
    try {
      if (selectedType === 'persona') {
        const usePinned = Boolean(selectedTarget?.preferred_model);
        const res = await daemonClient.personas.askPersona({
          persona_id: selectedId,
          prompt: text,
          workspace_id: urlWorkspaceId || undefined,
          workbench: selectedTarget?.default_workbench,
          thread_id: activeThreadId,
          model: usePinned ? undefined : routedModel,
          provider_account_id: usePinned ? undefined : routedAccount,
          reasoning_effort: usePinned ? undefined : routedEffort,
        });
        const resolvedThreadId = typeof res?.thread_id === 'string' && res.thread_id.startsWith('thread:')
          ? res.thread_id
          : activeThreadId === 'new'
            ? undefined
            : activeThreadId;
        const effectiveTargetKey = `${selectedType}:${selectedId}:${resolvedThreadId || 'home'}`;
        if (resolvedThreadId && resolvedThreadId !== activeThreadId) {
          setActiveThreadId(resolvedThreadId);
          onSelectTarget?.('persona', selectedId, resolvedThreadId);
          window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        }
        const mappedExplain = mapAskOiExplain(res);
        if (mappedExplain) setLastOiExplain(mappedExplain);
        if (res?.status === 'awaiting_biometric_approval') {
          onShowToast?.(`@${selectedId} requires your approval before executing.`);
        } else if (res?.run_id && res?.session_id) {
          attachRunWatcher({
            runId: res.run_id,
            sessionId: res.session_id,
            personaId: selectedId,
            targetKey: effectiveTargetKey,
          });
        }
        await loadConversation('persona', selectedId, resolvedThreadId);
      } else {
        const targetKey = `${selectedType}:${selectedId}:home`;
        const res = await daemonClient.personas.postPersonaRoomMessage(selectedId, text, {
          workspace_id: urlWorkspaceId || undefined,
          model: routedModel,
          provider_account_id: routedAccount,
          reasoning_effort: routedEffort,
        });
        const dispatchedRuns: any[] = Array.isArray(res?.dispatched_runs) ? res.dispatched_runs : [];
        const dispatchedCount = Array.isArray(res?.dispatched_tasks) ? res.dispatched_tasks.length : dispatchedRuns.length;
        for (const dr of dispatchedRuns) {
          if (dr?.run_id && (dr?.session_id || res?.session_id)) {
            attachRunWatcher({
              runId: dr.run_id,
              sessionId: dr.session_id || res.session_id,
              personaId: dr.persona_id || 'bot',
              targetKey,
            });
          }
        }
        if (dispatchedCount === 0) {
          onShowToast?.('Posted to room. Mention @bot_id to dispatch a bot reply.');
        }
        await loadConversation('room', selectedId);
      }
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const handleClearConversation = async () => {
    if (!selectedId) return;
    if (activeThreadId === 'new') {
      setRoomMessages([]);
      return;
    }
    const roomId = selectedType === 'persona' ? (activeThreadId || `dm:${selectedId}`) : selectedId;
    try {
      await daemonClient.personas.clearPersonaRoom(roomId);
      setRoomMessages([]);
      setLastOiExplain(null);
      await loadConversation(selectedType, selectedId, activeThreadId);
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      onShowToast?.('Conversation cleared.');
    } catch (err) {
      onShowToast?.(`Could not clear conversation: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleStopLiveRun = async () => {
    const runsForTarget = Object.values(activeRuns).filter((r) => r.targetKey === currentTargetKey);
    if (runsForTarget.length === 0) return;
    try {
      for (const r of runsForTarget) {
        await daemonClient.cancelRun({ run_id: r.runId, reason: 'Stopped by owner in Bot chat' });
      }
      removeWatchedRuns(runsForTarget.map((r) => r.runId));
      if (selectedId) await loadConversation(selectedType, selectedId, activeThreadId);
      onShowToast?.('Stopped active bot run.');
    } catch (err) {
      onShowToast?.(`Could not stop run: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAfterItemResolution = async (res: any) => {
    if (res?.started_run_id && res?.session_id && selectedId) {
      attachRunWatcher({
        runId: res.started_run_id,
        sessionId: res.session_id,
        personaId: selectedType === 'persona' ? selectedId : 'boss',
        targetKey: currentTargetKey,
      });
    }
    if (selectedId) await loadConversation(selectedType, selectedId, activeThreadId);
    await refreshAll();
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-fg-muted gap-2">
        <RefreshCw className="size-4 animate-spin" /><span>Loading Team…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-task-failed">{error}</p>
        <button type="button" onClick={() => void refreshAll()} className="rounded-md border border-border-default px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 cursor-pointer">Retry</button>
      </div>
    );
  }
  if (editing) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-canvas">
        <BotEditor
          key={editingTarget?.id ?? 'new'}
          templates={templates}
          initialPersona={editingTarget}
          onSave={handleSaveBot}
          onCancel={() => { setEditing(false); if (selectedId) onSelectTarget?.(selectedType, selectedId); }}
        />
      </div>
    );
  }
  if (!selectedTarget) {
    return <BotsStarterGrid templates={templates} onQuickCreate={(tpl) => void handleQuickCreateFromTemplate(tpl)} onCustomCreate={() => { setEditingTarget(null); setEditing(true); }} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <BotRoomChat
        mode={selectedType}
        target={selectedTarget}
        personas={personas}
        rooms={rooms}
        messages={roomMessages}
        pendingItems={scopedPendingItems}
        activeStreams={activeStreamsForTarget}
        oiExplain={selectedType === 'persona' && (selectedTarget?.role_tier === 'boss' || selectedId === 'boss') ? lastOiExplain : null}
        activeThreadId={activeThreadId}
        activeThreadTitle={activeThreadTitle}
        threadCandidates={threadCandidates}
        workspaceId={urlWorkspaceId || undefined}
        onSelectTarget={(type, id) => {
          setSelectedType(type); setSelectedId(id); setActiveThreadId(undefined); setEditing(false);
          onSelectTarget?.(type, id);
        }}
        onNewThread={selectedType === 'persona' && selectedId ? () => {
          setActiveThreadId('new'); setRoomMessages([]); onSelectTarget?.('persona', selectedId, 'new');
        } : undefined}
        onSelectHomeThread={selectedType === 'persona' && selectedId ? () => {
          setActiveThreadId(undefined); onSelectTarget?.('persona', selectedId);
        } : undefined}
        onRenameThread={activeThreadId && activeThreadId !== 'new' && selectedId ? async (nextTitle: string) => {
          if (!nextTitle.trim()) return;
          await daemonClient.personas.updatePersonaRoom({ room_id: activeThreadId, title: nextTitle.trim() });
          await loadConversation('persona', selectedId, activeThreadId);
          window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
        } : undefined}
        onDeleteThread={activeThreadId && activeThreadId !== 'new' && selectedId ? async () => {
          if (!window.confirm(`Delete topic thread "${activeThreadTitle || activeThreadId}"?`)) return;
          await daemonClient.personas.deletePersonaRoom(activeThreadId);
          setActiveThreadId(undefined); onSelectTarget?.('persona', selectedId);
          window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
          onShowToast?.('Topic thread deleted.');
        } : undefined}
        onOpenWorkspace={onOpenWorkspaceInStudio ? (wsId) => onOpenWorkspaceInStudio(wsId || urlWorkspaceId || undefined) : undefined}
        onAcceptBotProposal={(proposal) => void handleAcceptBotProposal(proposal)}
        onOpenTab={onOpenTab}
        onCreateNewBot={() => { setEditingTarget(null); setEditing(true); }}
        onSend={handleSend}
        onClearConversation={handleClearConversation}
        initialPrompt={escalatePrompt || urlPrompt || undefined}
        onConsumeInitialPrompt={() => { setEscalatePrompt(null); onConsumeUrlPrompt?.(); }}
        onStopLiveRun={activeStreamsForTarget.length > 0 ? handleStopLiveRun : undefined}
        onEscalateToBoss={(summary) => {
          const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
          if (!boss) return;
          setEscalatePrompt(`Follow up on @${selectedTarget.id}'s report:\n\n${summary}`);
          setSelectedType('persona'); setSelectedId(boss.id); setActiveThreadId('new'); setEditing(false);
          onSelectTarget?.('persona', boss.id, 'new');
        }}
        onEditPersona={() => { setEditingTarget(selectedTarget); setEditing(true); }}
        onDeletePersona={async () => {
          if (!selectedTarget || (typeof window !== 'undefined' && !window.confirm(`Delete bot @${selectedTarget.id}?`))) return;
          try {
            const deletedId = selectedTarget.id;
            await daemonClient.personas.deletePersona(deletedId);
            const fallbackBoss = personas.find((p) => (p.role_tier === 'boss' || p.id === 'boss') && p.id !== deletedId)?.id || 'boss';
            setSelectedType('persona'); setSelectedId(fallbackBoss); setActiveThreadId(undefined); onSelectTarget?.('persona', fallbackBoss);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
            onShowToast?.(`Deleted bot @${deletedId}.`);
          } catch (err) {
            onShowToast?.(`Could not delete bot: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onResolveItem={async (itemId, decision, selectedOptions) => {
          try {
            const res = await daemonClient.personas.resolvePersonaItem(itemId, decision, selectedOptions);
            await handleAfterItemResolution(res);
          } catch (err) {
            onShowToast?.(`Could not resolve item: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onBatchResolved={handleAfterItemResolution}
      />
    </div>
  );
}
