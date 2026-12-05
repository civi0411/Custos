import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { LiveRunSnapshot } from '@/types/domain';
import { getActiveWorkbenchIds } from '../registry';
import type { OrcaTabId } from '../workbenchResources';
import { BotAvatar } from './BotAvatar';
import { BotEditor } from './BotEditor';
import { BotRoomChat } from './BotRoomChat';

export function BotsWorkbenchPane({
  targetUrl,
  onShowToast,
  onSelectTarget,
  onOpenWorkspaceInStudio,
  onOpenTab,
}: {
  targetUrl?: string;
  onShowToast?: (msg: string) => void;
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onOpenWorkspaceInStudio?: (workspaceId?: string) => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
}) {
  const { activeWorkspaceId, workspaces, installedWorkbenches } = useAppContext();
  const [personas, setPersonas] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [pendingItems, setPendingItems] = useState<any[]>([]);

  const [selectedType, setSelectedType] = useState<'persona' | 'room'>('persona');
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const selectedRef = useRef<{ type: 'persona' | 'room'; id: string | null }>({ type: 'persona', id: null });
  selectedRef.current = { type: selectedType, id: selectedId };

  const { urlWorkspaceId, urlPrompt } = useMemo(() => {
    if (!targetUrl || !targetUrl.includes('?')) return { urlWorkspaceId: null, urlPrompt: null };
    const params = new URLSearchParams(targetUrl.slice(targetUrl.indexOf('?') + 1));
    return {
      urlWorkspaceId: params.get('workspace') || null,
      urlPrompt: params.get('prompt') || null,
    };
  }, [targetUrl]);
  const effectiveWorkspaceId = urlWorkspaceId || activeWorkspaceId || undefined;

  const loadConversation = useCallback(async (type: 'persona' | 'room', id: string) => {
    const epoch = ++loadEpochRef.current;
    const historyRoomId = type === 'persona' ? `dm:${id}` : id;
    const isBoss = type === 'persona' && id === 'boss';
    try {
      const [histRes, itemsRes] = await Promise.all([
        daemonClient.personas.listPersonaRoomHistory(historyRoomId, 60).catch(() => ({ messages: [] })),
        type === 'persona' && !isBoss
          ? daemonClient.personas.listPersonaItems(id, 'needs_you', 20).catch(() => ({ items: [] }))
          : daemonClient.personas.listPersonaItems(undefined, 'needs_you', 20).catch(() => ({ items: [] })),
      ]);
      if (epoch !== loadEpochRef.current) return;
      setRoomMessages(histRes.messages ?? []);
      setPendingItems((itemsRes.items ?? []).filter((i: any) => !i.resolved_at));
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
        if (prev && (pList.some((p: any) => p.id === prev) || rList.some((r: any) => r.id === prev))) {
          return prev;
        }
        if (pList[0]?.id) {
          setSelectedType('persona');
          return pList[0].id;
        }
        if (rList[0]?.id) {
          setSelectedType('room');
          return rList[0].id;
        }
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
      if (cur.id) void loadConversation(cur.type, cur.id);
    };
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      const cur = selectedRef.current;
      if (ev.type === 'lagged' || ev.type === 'persona_item_updated') {
        onMutated();
        return;
      }
      if (ev.type === 'persona_room_message_added' && cur.id) {
        const expectedRoomId = cur.type === 'persona' ? `dm:${cur.id}` : cur.id;
        if (!ev.room_id || ev.room_id === expectedRoomId) {
          void loadConversation(cur.type, cur.id);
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
            if (['completed', 'failed', 'cancelled', 'interrupted'].includes(snap.status)) {
              controller.abort();
              watchersRef.current.delete(entry.runId);
              const cur = selectedRef.current;
              const curKey = cur.id ? `${cur.type}:${cur.id}` : '';
              const finishCleanup = () => {
                setActiveRuns((prev) => {
                  const next = { ...prev };
                  delete next[entry.runId];
                  return next;
                });
                setSnapshotsByRunId((prev) => {
                  const next = { ...prev };
                  delete next[entry.runId];
                  return next;
                });
              };
              if (cur.id && curKey === entry.targetKey) {
                void loadConversation(cur.type, cur.id).finally(finishCleanup);
              } else {
                finishCleanup();
              }
            }
          },
          controller.signal,
        )
        .catch(() => {
          watchersRef.current.delete(entry.runId);
          setActiveRuns((prev) => {
            const next = { ...prev };
            delete next[entry.runId];
            return next;
          });
          setSnapshotsByRunId((prev) => {
            const next = { ...prev };
            delete next[entry.runId];
            return next;
          });
        });
    },
    [loadConversation],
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
    if (personaId) {
      setSelectedType('persona');
      setSelectedId(personaId);
      setEditing(false);
    } else if (roomId) {
      setSelectedType('room');
      setSelectedId(roomId);
      setEditing(false);
    } else if (params.get('new') === '1') {
      setEditingTarget(null);
      setEditing(true);
    }
  }, [targetUrl]);

  useEffect(() => {
    if (!selectedId) return;
    setRoomMessages([]);
    void loadConversation(selectedType, selectedId);
  }, [selectedType, selectedId, loadConversation]);

  const selectedTarget =
    selectedType === 'persona'
      ? personas.find((p) => p.id === selectedId) ?? null
      : rooms.find((r) => r.id === selectedId) ?? null;

  const activeWorkspaceName = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId)?.name,
    [workspaces, activeWorkspaceId],
  );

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

  const currentTargetKey = selectedId ? `${selectedType}:${selectedId}` : '';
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
    setEditing(false);
    setEditingTarget(null);
    setSelectedType('persona');
    setSelectedId(String(profile.id));
    await refreshAll();
    window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    onShowToast?.(`Saved bot @${String(profile.id)}.`);
  };

  const handleQuickCreateFromTemplate = async (tpl: any) => {
    try {
      await handleSaveBot({
        id: tpl.id,
        name: tpl.name,
        role: tpl.role,
        role_tier: tpl.role_tier ?? 'specialist',
        autonomy_level: tpl.autonomy_level ?? 'l4_approver',
        avatar: tpl.avatar ?? null,
        default_workbench: tpl.workbench ?? getActiveWorkbenchIds(installedWorkbenches)[0] ?? 'assistant',
        memory_scope: `persona:${tpl.id}`,
        allowed_triggers: { type: 'owner_only' },
        acts_for: {
          allowed_workbenches: tpl.role_tier === 'boss' ? getActiveWorkbenchIds(installedWorkbenches) : [tpl.workbench ?? 'assistant'],
          allowed_capabilities: ['fs_read'],
          max_autonomous_risk: tpl.max_autonomous_risk ?? 'low',
          require_biometric_for_mutations: tpl.require_biometric_for_mutations ?? true,
          allow_mobile_dispatch: true,
        },
        sovereign_instructions: tpl.sovereign_instructions ?? '',
        look_around_job_id: null,
        max_up_next_items: 5,
        enabled: true,
      });
    } catch (err) {
      onShowToast?.(`Could not create bot: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSend = async (text: string) => {
    if (!selectedId) return;
    const targetKey = `${selectedType}:${selectedId}`;
    try {
      if (selectedType === 'persona') {
        const res = await daemonClient.personas.askPersona({
          persona_id: selectedId,
          prompt: text,
          workspace_id: effectiveWorkspaceId,
          workbench: selectedTarget?.default_workbench,
        });
        if (res?.oi_explain || res?.topology) {
          const ex = res?.oi_explain;
          const rejected = Array.isArray(ex?.candidates)
            ? ex.candidates
                .filter((c: any) => c && c.admissible === false)
                .map((c: any) => ({
                  topology: String(c.topology ?? ''),
                  reason: Array.isArray(c.rejection_reasons)
                    ? c.rejection_reasons.join('; ')
                    : String(c.rejection_reason ?? 'pruned'),
                }))
            : [];
          setLastOiExplain({
            selected_topology: String(ex?.chosen_topology || ex?.selected_topology || res?.topology || 'T1SingleWorker'),
            estimated_tokens:
              typeof ex?.estimated_tokens === 'number'
                ? ex.estimated_tokens
                : Array.isArray(ex?.cost_range_tokens)
                  ? ex.cost_range_tokens[1]
                  : undefined,
            estimated_usd:
              typeof ex?.estimated_cost_usd === 'number'
                ? ex.estimated_cost_usd
                : Array.isArray(ex?.cost_range_usd)
                  ? ex.cost_range_usd[1]
                  : undefined,
            candidate_count: Array.isArray(ex?.candidates) ? ex.candidates.length : undefined,
            rationale: typeof ex?.reasoning === 'string' ? ex.reasoning : typeof ex?.summary === 'string' ? ex.summary : undefined,
            rejected,
          });
        }
        if (res?.status === 'awaiting_biometric_approval') {
          onShowToast?.(`@${selectedId} requires your approval before executing.`);
        } else if (res?.run_id && res?.session_id) {
          attachRunWatcher({
            runId: res.run_id,
            sessionId: res.session_id,
            personaId: selectedId,
            targetKey,
          });
        }
        await loadConversation('persona', selectedId);
      } else {
        const res = await daemonClient.personas.postPersonaRoomMessage(selectedId, text);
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

  const handleStopLiveRun = async () => {
    const runsForTarget = Object.values(activeRuns).filter((r) => r.targetKey === currentTargetKey);
    if (runsForTarget.length === 0) return;
    try {
      for (const r of runsForTarget) {
        await daemonClient.cancelRun({ run_id: r.runId, reason: 'Stopped by owner in Bot chat' });
        watchersRef.current.get(r.runId)?.abort();
        watchersRef.current.delete(r.runId);
      }
      setActiveRuns((prev) => {
        const next = { ...prev };
        for (const r of runsForTarget) delete next[r.runId];
        return next;
      });
      setSnapshotsByRunId((prev) => {
        const next = { ...prev };
        for (const r of runsForTarget) delete next[r.runId];
        return next;
      });
      if (selectedId) await loadConversation(selectedType, selectedId);
      onShowToast?.('Stopped active bot run.');
    } catch (err) {
      onShowToast?.(`Could not stop run: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-fg-muted gap-2">
        <RefreshCw className="size-4 animate-spin" />
        <span>Loading Team…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-task-failed">{error}</p>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className="rounded-md border border-border-default px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          Retry
        </button>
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
          onCancel={() => {
            setEditing(false);
            if (selectedId) onSelectTarget?.(selectedType, selectedId);
          }}
        />
      </div>
    );
  }

  if (!selectedTarget) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-canvas p-6">
        <div className="w-full max-w-2xl space-y-5 text-center">
          <div className="mx-auto flex justify-center -space-x-2">
            <BotAvatar botId="pr-guardian" size={40} rounded="full" className="ring-2 ring-canvas" />
            <BotAvatar botId="paper-analyst" size={40} rounded="full" className="ring-2 ring-canvas" />
            <BotAvatar botId="alpha-scout" size={40} rounded="full" className="ring-2 ring-canvas" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-fg-editor">Start with a Super-Bot</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Pick a starter template across Coding, Research, Copilot, or Quant—or create a custom bot.
            </p>
          </div>
          {templates.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {templates.slice(0, 6).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => void handleQuickCreateFromTemplate(tpl)}
                  className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-surface-1 p-3 hover:border-border-emphasis hover:bg-surface-2 transition cursor-pointer"
                >
                  <BotAvatar botId={tpl.id} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-fg-editor">{tpl.name}</span>
                      <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] text-fg-muted">
                        {tpl.workbench}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-fg-muted">{tpl.description}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => { setEditingTarget(null); setEditing(true); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 cursor-pointer"
          >
            <Plus className="size-3.5" />
            Create Custom Bot
          </button>
        </div>
      </div>
    );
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
        activeWorkspaceName={
          workspaces.find((w) => w.id === effectiveWorkspaceId)?.name ?? activeWorkspaceName
        }
        onSelectTarget={(type, id) => {
          setSelectedType(type);
          setSelectedId(id);
          setEditing(false);
          onSelectTarget?.(type, id);
        }}
        onOpenWorkspace={
          onOpenWorkspaceInStudio
            ? () => onOpenWorkspaceInStudio(effectiveWorkspaceId)
            : undefined
        }
        onOpenTab={onOpenTab}
        onCreateNewBot={() => {
          setEditingTarget(null);
          setEditing(true);
        }}
        onSend={handleSend}
        initialPrompt={escalatePrompt || urlPrompt || undefined}
        onStopLiveRun={activeStreamsForTarget.length > 0 ? handleStopLiveRun : undefined}
        onEscalateToBoss={(summary) => {
          const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
          if (!boss) return;
          setEscalatePrompt(`Follow up on @${selectedTarget.id}'s report:\n\n${summary}`);
          setSelectedType('persona');
          setSelectedId(boss.id);
          setEditing(false);
          onSelectTarget?.('persona', boss.id);
        }}
        onStopRoom={async (roomId) => {
          try {
            await daemonClient.personas.stopPersonaRoom(roomId);
            await refreshAll();
            onShowToast?.('Stopped active room turns.');
          } catch (err) {
            onShowToast?.(`Could not stop room: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onDeleteRoom={async (roomId) => {
          if (typeof window !== 'undefined' && !window.confirm('Delete this room and its history?')) return;
          try {
            await daemonClient.personas.deletePersonaRoom(roomId);
            setSelectedId(null);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
            onShowToast?.('Room deleted.');
          } catch (err) {
            onShowToast?.(`Could not delete room: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onEditPersona={() => {
          setEditingTarget(selectedTarget);
          setEditing(true);
        }}
        onDeletePersona={async () => {
          if (!selectedTarget) return;
          if (typeof window !== 'undefined' && !window.confirm(`Delete bot @${selectedTarget.id}?`)) return;
          try {
            await daemonClient.personas.deletePersona(selectedTarget.id);
            setSelectedId(null);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
            onShowToast?.(`Deleted bot @${selectedTarget.id}.`);
          } catch (err) {
            onShowToast?.(`Could not delete bot: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onResolveItem={async (itemId, decision, selectedOptions) => {
          try {
            await daemonClient.personas.resolvePersonaItem(itemId, decision, selectedOptions);
            if (selectedId) await loadConversation(selectedType, selectedId);
            await refreshAll();
            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
          } catch (err) {
            onShowToast?.(`Could not resolve item: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
      />
    </div>
  );
}
