import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, Loader2, RefreshCw } from 'lucide-react';
import { ConversationMarkdown } from '@/components/chat/ConversationMarkdown';
import { IntelligenceTurnView } from '@/components/chat/intelligence/IntelligenceTurnView';
import type { LiveRunSnapshot } from '@/types/domain';
import type { OrcaTabId } from '../workbenchResources';
import { BotAvatar } from './BotAvatar';
import { BossIntelligenceStrip, type BossOiExplainSummary, type ProofReceiptSummary } from './BossIntelligenceStrip';
import { BotDelegationCluster, extractPairedDelegations } from './BotDelegationCluster';
import { BotRoomEmptyState } from './BotRoomEmptyState';
import { BotTurnActionBar } from './BotTurnActionBar';

export interface ActiveBotStream {
  runId: string;
  sessionId: string;
  personaId: string;
  snapshot: LiveRunSnapshot;
}

export interface BotMessageListProps {
  mode: 'persona' | 'room';
  target: any;
  isBoss: boolean;
  personas: any[];
  roomMembers: any[];
  messages: any[];
  activeStreams: ActiveBotStream[];
  latestOiExplain?: BossOiExplainSummary | null;
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onOpenWorkspace?: () => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
  onOpenLogs: (target: { runId: string; taskId?: string; sessionId?: string; status?: string }) => void;
  onSend: (text: string) => Promise<void>;
  onPrefillPrompt: (text: string) => void;
  onInsertMention: (handle: string) => void;
  onEscalateToBoss?: (summary: string) => void;
}

function normalizeProofs(rawList: unknown): ProofReceiptSummary[] {
  if (!Array.isArray(rawList)) return [];
  const out: ProofReceiptSummary[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, any>;
    if (!obj.id && !obj.verifier_id) continue;
    const details =
      typeof obj.details === 'string'
        ? obj.details
        : obj.details && typeof obj.details === 'object'
          ? JSON.stringify(obj.details)
          : undefined;
    out.push({
      id: String(obj.id || obj.claim_id || 'proof'),
      verifier_id: String(obj.verifier_id || 'verifier'),
      status: String(obj.status ?? ''),
      passed: Boolean(obj.passed || obj.status === 'pass'),
      details,
    });
  }
  return out;
}

function extractLiveProofs(activities: any[]): ProofReceiptSummary[] {
  const proofs: ProofReceiptSummary[] = [];
  for (const act of activities) {
    if (act?.kind !== 'tool_output' && act?.kind !== 'proof_receipt') continue;
    const payload = act?.payload && typeof act.payload === 'object' ? act.payload : {};
    const toolName = String(payload.name || payload.tool || '').toLowerCase();
    if (act.kind === 'tool_output' && toolName !== 'run_verifier') continue;
    let out = payload.output ?? payload.result ?? payload;
    if (typeof out === 'string') {
      try {
        out = JSON.parse(out);
      } catch {
        continue;
      }
    }
    if (out && typeof out === 'object' && (out.id || out.verifier_id)) {
      proofs.push(...normalizeProofs([out]));
    }
  }
  return proofs;
}

function mapExplain(raw: any): BossOiExplainSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const topology = raw.chosen_topology || raw.selected_topology;
  if (!topology) return null;
  const rejected = Array.isArray(raw.candidates)
    ? raw.candidates
        .filter((c: any) => c && c.admissible === false)
        .map((c: any) => ({
          topology: c.topology,
          reason: Array.isArray(c.rejection_reasons) ? c.rejection_reasons.join('; ') : c.rejection_reason,
        }))
    : raw.rejected;
  return {
    selected_topology: topology,
    estimated_tokens: typeof raw.estimated_tokens === 'number' ? raw.estimated_tokens : undefined,
    estimated_usd: typeof raw.estimated_cost_usd === 'number' ? raw.estimated_cost_usd : raw.estimated_usd,
    candidate_count: Array.isArray(raw.candidates) ? raw.candidates.length : raw.candidate_count,
    rationale: raw.reasoning || raw.rationale || raw.summary,
    rejected,
  };
}

export const BotMessageList: React.FC<BotMessageListProps> = ({
  mode,
  target,
  isBoss,
  personas,
  roomMembers,
  messages,
  activeStreams,
  latestOiExplain,
  onSelectTarget,
  onOpenWorkspace,
  onOpenTab,
  onOpenLogs,
  onSend,
  onPrefillPrompt,
  onInsertMention,
  onEscalateToBoss,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickyBottomRef = useRef(true);
  const [showJumpBottom, setShowJumpBottom] = useState(false);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distFromBottom < 80;
    stickyBottomRef.current = isNearBottom;
    setShowJumpBottom(!isNearBottom);
  };

  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stickyBottomRef.current = true;
    setShowJumpBottom(false);
  };

  // Auto-scroll when target changes, new messages arrive, or live stream tokens update
  const streamSignature = activeStreams.map((s) => `${s.runId}:${s.snapshot.text.length}:${s.snapshot.activities?.length ?? 0}`).join('|');
  useEffect(() => {
    stickyBottomRef.current = true;
    scrollToBottom(false);
  }, [target.id]);

  useEffect(() => {
    if (stickyBottomRef.current) {
      scrollToBottom(false);
    }
  }, [messages.length, streamSignature]);

  const lastBotMsgIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].sender_kind !== 'owner') return i;
    }
    return -1;
  })();

  const workbenchMode =
    target?.default_workbench === 'coding' ||
    target?.default_workbench === 'research' ||
    target?.default_workbench === 'quant'
      ? target.default_workbench
      : 'copilot';

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-4"
      >
        <div className="max-w-[740px] mx-auto space-y-4">
          {messages.map((m, idx) => {
            const isOwner = m.sender_kind === 'owner';
            const senderId = m.sender || target.id;
            const senderPersona = personas.find((p) => p.id === senderId);
            const senderIsBoss = senderPersona?.role_tier === 'boss' || senderId === 'boss';
            const meta = m.metadata && typeof m.metadata === 'object' ? m.metadata : null;
            const persistedDelegations = meta?.delegations
              ? extractPairedDelegations([], personas, meta.delegations)
              : [];
            const persistedProofs = normalizeProofs(meta?.proofs);
            const persistedSurfaces = Array.isArray(meta?.ui_surfaces) ? meta.ui_surfaces : [];
            const turnExplain =
              mapExplain(meta?.oi_explain) ??
              (senderIsBoss && idx === lastBotMsgIndex && activeStreams.length === 0 ? latestOiExplain ?? null : null);

            return (
              <div key={m.id ?? idx} className={`group flex gap-2.5 ${isOwner ? 'justify-end' : 'justify-start'}`}>
                {!isOwner && (
                  <BotAvatar
                    botId={senderId}
                    config={senderPersona?.avatar ?? (senderId === target.id ? target.avatar : null)}
                    isBoss={senderIsBoss}
                    size={26}
                    className="mt-0.5 shrink-0"
                  />
                )}
                <div
                  className={
                    isOwner
                      ? 'max-w-[82%] rounded-2xl border border-border-subtle/80 bg-surface-2/80 px-4 py-2.5 text-[14px] leading-[1.6] text-fg-editor'
                      : 'max-w-[88%] flex-1 min-w-0 py-0.5 text-[14.5px] leading-[1.72] text-fg-editor space-y-2'
                  }
                >
                  {!isOwner && meta?.handoff_from && (
                    <div className="text-[10.5px] font-mono text-fg-subtle">
                      ↳ from @{meta.handoff_from} · step {meta.handoff_step ?? 1}/{meta.handoff_max ?? 3}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 text-[11px] text-fg-muted">
                    <span className="font-semibold text-fg-editor">{isOwner ? 'You' : `@${senderId}`}</span>
                    {m.created_at && (
                      <span className="font-mono text-[10px] text-fg-subtle">
                        {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>

                  {!isOwner && (turnExplain || persistedProofs.length > 0) && (
                    <BossIntelligenceStrip
                      explain={turnExplain}
                      proofs={persistedProofs}
                      autonomyLevel={senderPersona?.autonomy_level ?? target.autonomy_level}
                    />
                  )}

                  {!isOwner && persistedDelegations.length > 0 && (
                    <BotDelegationCluster
                      items={persistedDelegations}
                      onJumpToBot={(pid) => onSelectTarget?.('persona', pid)}
                      onOpenLogs={(runId, taskId, status) => onOpenLogs({ runId, taskId, status })}
                      onOpenWorkspace={onOpenWorkspace}
                    />
                  )}

                  {!isOwner && persistedSurfaces.length > 0 && (
                    <IntelligenceTurnView
                      uiSurfaces={persistedSurfaces}
                      runId={m.run_id ?? undefined}
                      runStatus="completed"
                      callbacks={{
                        mode: workbenchMode,
                        onOpenTab,
                        onJumpToBot: (pid) => onSelectTarget?.('persona', pid),
                        onOpenLogs: (runId, taskId) => {
                          if (runId) onOpenLogs({ runId, taskId, status: 'completed' });
                        },
                        onOpenWorkspace,
                        onSendAnswer: (answer) => { void onSend(answer); },
                      }}
                    />
                  )}

                  <div className="conversation-markdown text-fg-editor break-words [overflow-wrap:anywhere]">
                    <ConversationMarkdown text={m.content || ''} />
                  </div>

                  {!isOwner && (
                    <BotTurnActionBar
                      content={m.content || ''}
                      runId={m.run_id}
                      taskId={m.task_id}
                      isBoss={senderIsBoss}
                      onInspectRun={(runId, taskId) =>
                        onOpenLogs({ runId, taskId, status: 'completed' })
                      }
                      onOpenWorkspace={onOpenWorkspace}
                      onEscalateToBoss={onEscalateToBoss}
                    />
                  )}
                </div>
              </div>
            );
          })}

          {activeStreams.map((stream) => {
            const snap = stream.snapshot;
            const streamPersona = personas.find((p) => p.id === stream.personaId) ?? target;
            const streamIsBoss = streamPersona?.role_tier === 'boss' || stream.personaId === 'boss';
            const activities = Array.isArray(snap.activities) ? snap.activities : [];
            const liveDelegations = extractPairedDelegations(activities, personas);
            const liveProofs = extractLiveProofs(activities);
            // Filter out delegation & verifier activities already rendered in dedicated cluster/strip
            const nonDupActivities = activities.filter((act) => {
              const p = act?.payload && typeof act.payload === 'object' ? act.payload : {};
              const tn = String(p.name || p.tool || p.tool_name || '').toLowerCase();
              if (tn === 'delegate_to_bot' || tn === 'run_verifier') return false;
              if (act?.kind === 'tool_input' && Array.isArray(p.calls)) {
                return p.calls.some((c: any) => String(c?.name || '').toLowerCase() !== 'delegate_to_bot');
              }
              return true;
            });

            return (
              <div key={stream.runId} className="flex gap-2.5 justify-start">
                <BotAvatar
                  botId={stream.personaId}
                  config={streamPersona?.avatar}
                  isBoss={streamIsBoss}
                  size={26}
                  badge="working"
                  className="mt-0.5 shrink-0"
                />
                <div className="max-w-[88%] flex-1 min-w-0 space-y-2.5 py-0.5 text-[14.5px] leading-[1.72]">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-fg-muted">
                    <Loader2 className="size-3 animate-spin text-task-active" />
                    <span>@{stream.personaId} · {snap.status}</span>
                    {streamIsBoss && (
                      <span className="ml-auto rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[8.5px] uppercase text-emerald-600 dark:bg-amber-400/15 dark:text-amber-300">
                        Boss
                      </span>
                    )}
                  </div>

                  {snap.reconnecting && (
                    <div className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-600 dark:text-amber-300">
                      <RefreshCw className="size-3 animate-spin" />
                      <span>Reconnecting to live stream…</span>
                    </div>
                  )}

                  {snap.error && (
                    <div className="flex items-center gap-1.5 rounded-md border border-task-failed/35 bg-task-failed/10 px-2.5 py-1 text-[11px] text-task-failed">
                      <AlertTriangle className="size-3 shrink-0" />
                      <span className="truncate">{snap.error}</span>
                    </div>
                  )}

                  {streamIsBoss && (latestOiExplain || liveProofs.length > 0) && (
                    <BossIntelligenceStrip
                      explain={latestOiExplain}
                      proofs={liveProofs}
                      autonomyLevel={streamPersona?.autonomy_level}
                    />
                  )}

                  {liveDelegations.length > 0 && (
                    <BotDelegationCluster
                      items={liveDelegations}
                      onJumpToBot={(pid) => onSelectTarget?.('persona', pid)}
                      onOpenLogs={(runId, taskId, status) =>
                        onOpenLogs({ runId, taskId, sessionId: stream.sessionId, status })
                      }
                      onOpenWorkspace={onOpenWorkspace}
                    />
                  )}

                  {(nonDupActivities.length > 0 || (snap.ui_surfaces && snap.ui_surfaces.length > 0)) && (
                    <IntelligenceTurnView
                      activities={nonDupActivities}
                      uiSurfaces={snap.ui_surfaces}
                      runId={snap.run_id}
                      runStatus={snap.status}
                      callbacks={{
                        mode: workbenchMode,
                        onOpenTab,
                        onJumpToBot: (pid) => onSelectTarget?.('persona', pid),
                        onOpenLogs: (runId, taskId) => {
                          if (runId) {
                            onOpenLogs({
                              runId,
                              taskId,
                              sessionId: stream.sessionId,
                              status: snap.status === 'active' ? 'running' : snap.status,
                            });
                          }
                        },
                        onOpenWorkspace,
                        onSendAnswer: (answer) => { void onSend(answer); },
                      }}
                    />
                  )}

                  {snap.text ? (
                    <div className="conversation-markdown text-fg-editor break-words [overflow-wrap:anywhere]">
                      <ConversationMarkdown text={snap.text} isStreaming />
                    </div>
                  ) : (
                    <span className="text-[11px] text-fg-muted">Working on your request…</span>
                  )}
                </div>
              </div>
            );
          })}

          {messages.length === 0 && activeStreams.length === 0 && (
            <BotRoomEmptyState
              mode={mode}
              isBoss={isBoss}
              target={target}
              personas={personas}
              roomMembers={roomMembers}
              onSelectTarget={onSelectTarget}
              onPrefillPrompt={onPrefillPrompt}
              onInsertMention={onInsertMention}
            />
          )}
        </div>
      </div>

      {showJumpBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          aria-label="Jump to latest message"
          className="absolute bottom-3 right-5 z-10 inline-flex items-center gap-1 rounded-full border border-border-default bg-surface-1/95 px-2.5 py-1 text-[11px] font-medium text-fg-editor shadow-md hover:bg-surface-2 cursor-pointer transition"
        >
          <ArrowDown className="size-3" />
          Latest
        </button>
      )}
    </div>
  );
};
