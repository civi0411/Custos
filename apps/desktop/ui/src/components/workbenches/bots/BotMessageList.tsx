import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, Loader2, RefreshCw } from 'lucide-react';
import { ConversationMarkdown } from '@/components/chat/ConversationMarkdown';
import { ArtifactChipCard, type ArtifactRecord } from '@/components/chat/artifacts';
import { IntelligenceTurnView } from '@/components/chat/intelligence/IntelligenceTurnView';
import type { LiveRunSnapshot } from '@/types/domain';
import type { OrcaTabId } from '../workbenchResources';
import { BotAvatar } from './BotAvatar';
import {
  BossIntelligenceStrip,
  extractLiveDualLedger,
  mapDualLedger,
  type BossOiExplainSummary,
  type ProofReceiptSummary,
} from './BossIntelligenceStrip';
import { BotDelegationCluster, extractPairedDelegations } from './BotDelegationCluster';
import type { BotProposalData } from './BotDelegationRow';
import { BotRoomEmptyState } from './BotRoomEmptyState';
import { BotTurnActionBar } from './BotTurnActionBar';
import { TurnNavigatorRail } from '@/components/common/TurnNavigatorRail';
import { useAppContext } from '@/context/AppContext';
import { useOptionalStage } from '@/components/stage/StageContext';
import type { SubthreadPeekTarget } from '@/components/common/SubthreadPeekDrawer';
import { useSubthreadHost } from '@/components/common/SubthreadHostContext';
import { stageSelectionAdapter } from '@/architecture/spatialSelection';
import type { GroundedTokenHost } from '@/components/chat/tokens/GroundedTokenRegistry';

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
  onOpenWorkspace?: (workspaceId?: string) => void;
  onAcceptBotProposal?: (proposal: BotProposalData) => void;
  artifactsByTurn?: Record<string, ArtifactRecord[]>;
  activeArtifactKey?: string | null;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split') => void;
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
  onAcceptBotProposal,
  artifactsByTurn,
  activeArtifactKey,
  onOpenArtifact,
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
  const { openSubthread: setPeekTarget } = useSubthreadHost();
  const { activeWorkspaceId, activeSessionId, workspaces } = useAppContext();
  const stage = useOptionalStage();
  const botWorkspaceRoot = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
  const botTokenHost: GroundedTokenHost = {
    openStageArtifact: (id, version) => void stage?.open({ source: 'version', id, version }),
    openTab: onOpenTab ? (id, url, title, targetPane) => onOpenTab(id, url, title, targetPane) : undefined,
    askWhyAnchor: (anchor, title) =>
      setPeekTarget({
        anchor: anchor as unknown as SubthreadPeekTarget['anchor'],
        sessionId: target?.active_session_id || activeSessionId,
        workspaceRoot: botWorkspaceRoot,
        initialPrompt: `Verify & explain: ${title}`,
      }),
  };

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
        className={`flex-1 overflow-y-auto px-5 pt-6 pb-8 ${messages.length >= 3 ? 'sm:pr-12' : ''}`}
      >
        <div className="max-w-[740px] mx-auto space-y-6">
          {messages.map((m, idx) => {
            const isOwner = m.sender_kind === 'owner';
            const senderId = m.sender || target.id;
            const senderPersona = personas.find((p) => p.id === senderId);
            const senderIsBoss = senderPersona?.role_tier === 'boss' || senderId === 'boss';
            const meta = m.metadata && typeof m.metadata === 'object' ? m.metadata : null;
            const rawContent = String(m.content || '');
            const isErrorTurn =
              !isOwner &&
              (meta?.is_error === true ||
                /^(Validation failed:|Provider error:|Provider credentials expired)/.test(rawContent.trim()));
            const prevOwnerPrompt = (() => {
              if (!isErrorTurn) return null;
              for (let j = idx - 1; j >= 0; j -= 1) {
                if (messages[j]?.sender_kind === 'owner' && String(messages[j]?.content || '').trim()) {
                  return String(messages[j].content);
                }
              }
              return null;
            })();
            const persistedDelegations = meta?.delegations
              ? extractPairedDelegations([], personas, meta.delegations)
              : [];
            const persistedProofs = normalizeProofs(meta?.proofs);
            const persistedSurfaces = Array.isArray(meta?.ui_surfaces) ? meta.ui_surfaces : [];
            const persistedActivities = Array.isArray(meta?.activities) ? meta.activities : [];
            const turnExplain = mapExplain(meta?.oi_explain);
            const turnDualLedger = mapDualLedger(
              meta?.dual_ledger ?? meta?.mission_ledger,
              meta?.usage,
              persistedDelegations,
              turnExplain?.selected_topology,
            );

            return (
              <div key={m.id ?? idx} data-turn-id={String(m.id ?? idx)} className={`group flex gap-2.5 ${isOwner ? 'justify-end' : 'justify-start'}`}>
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
                      ? 'conversation-user-message text-[14px] leading-[1.6] text-fg-editor'
                      : 'max-w-[88%] flex-1 min-w-0 py-0.5 text-[14.5px] leading-[1.72] text-fg-editor space-y-2'
                  }
                >
                  {!isOwner && (
                    <div className="flex items-center justify-between gap-3 text-[11px] text-fg-muted">
                      <span className="font-semibold text-fg-editor">{senderPersona?.name || `@${senderId}`}</span>
                      {m.created_at && (
                        <span className="font-mono text-[10px] text-fg-subtle">
                          {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  )}

                  {!isOwner && (Boolean(turnExplain) || Boolean(turnDualLedger) || persistedProofs.length > 0) && (
                    <BossIntelligenceStrip
                      explain={turnExplain}
                      dualLedger={turnDualLedger}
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
                      onOpenTab={onOpenTab}
                      onAcceptBotProposal={onAcceptBotProposal}
                    />
                  )}

                  {!isOwner && (persistedSurfaces.length > 0 || persistedActivities.length > 0) && (
                    <IntelligenceTurnView
                      activities={persistedActivities.filter((a: any) => {
                        if (a.type === 'proof_receipt') return false;
                        if (a.type !== 'tool_call') return true;
                        const name = String(a.tool_name || '').toLowerCase();
                        return ![
                          'delegate_to_bot',
                          'spawn_worker',
                          'propose_specialist_bot',
                          'publish_artifact',
                          'run_verifier',
                        ].some((k) => name.includes(k));
                      })}
                      uiSurfaces={persistedSurfaces}
                      turnId={m.id}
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

                  {isErrorTurn ? (
                    <div
                      role="alert"
                      className="rounded-xl border border-task-failed/35 bg-task-failed/10 px-3.5 py-2.5 text-[12.5px] text-task-failed space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                        <span className="break-words [overflow-wrap:anywhere]">{rawContent}</span>
                      </div>
                      {prevOwnerPrompt && (
                        <div className="flex items-center gap-2 pl-6">
                          <button
                            type="button"
                            onClick={() => void onSend(prevOwnerPrompt)}
                            className="inline-flex items-center gap-1 rounded-md border border-task-failed/40 bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer transition"
                          >
                            <RefreshCw className="size-3" />
                            Retry with active model
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="conversation-markdown text-fg-editor break-words [overflow-wrap:anywhere]">
                      <ConversationMarkdown text={rawContent} workspaceRoot={botWorkspaceRoot} tokenHost={botTokenHost} />
                    </div>
                  )}

                  {!isOwner && onOpenArtifact && (artifactsByTurn?.[`msg:${m.id ?? idx}`]?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {artifactsByTurn![`msg:${m.id ?? idx}`].map((art) => (
                        <ArtifactChipCard
                          key={art.key}
                          artifact={art}
                          active={activeArtifactKey === art.key}
                          onOpen={onOpenArtifact}
                        />
                      ))}
                    </div>
                  )}

                  {!isOwner && !isErrorTurn && (
                    <BotTurnActionBar
                      content={rawContent}
                      runId={m.run_id}
                      taskId={m.task_id}
                      isBoss={senderIsBoss}
                      onInspectRun={(runId, taskId) =>
                        onOpenLogs({ runId, taskId, status: 'completed' })
                      }
                      onAskWhy={() =>
                        setPeekTarget({
                          anchor: stageSelectionAdapter.toAnchorSelector({
                            artifactId: String(m.run_id || m.id || `turn-${idx}`),
                            version: 1,
                            exactText: rawContent.slice(0, 600),
                          }),
                          sessionId: target?.active_session_id || activeSessionId,
                          workspaceRoot: botWorkspaceRoot,
                          parentTurnId: m.id ? String(m.id) : undefined,
                          initialPrompt: `Explain reasoning and verify claims for:\n${rawContent.slice(0, 220)}`,
                        })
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
            const streamExplain = streamIsBoss ? latestOiExplain : null;
            const liveDualLedger = extractLiveDualLedger(
              snap,
              activities,
              liveDelegations,
              streamExplain?.selected_topology,
            );
            // Filter out delegation, worker dispatch, bot proposal, artifact & verifier/proof activities already rendered in dedicated cards
            const dedicatedTools = new Set(['delegate_to_bot', 'spawn_worker', 'propose_specialist_bot', 'publish_artifact', 'run_verifier']);
            const nonDupActivities = activities.filter((act) => {
              if (act?.kind === 'proof_receipt') return false;
              const p = act?.payload && typeof act.payload === 'object' ? act.payload : {};
              const tn = String(p.name || p.tool || p.tool_name || '').toLowerCase();
              if (dedicatedTools.has(tn)) return false;
              if (act?.kind === 'tool_input' && Array.isArray(p.calls)) {
                return p.calls.some((c: any) => !dedicatedTools.has(String(c?.name || '').toLowerCase()));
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
                    <span>{streamPersona?.name || `@${stream.personaId}`} · {snap.status}</span>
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

                  {(Boolean(streamExplain) || Boolean(liveDualLedger) || liveProofs.length > 0) && (
                    <BossIntelligenceStrip
                      explain={streamExplain}
                      dualLedger={liveDualLedger}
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
                      onOpenTab={onOpenTab}
                      onAcceptBotProposal={onAcceptBotProposal}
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
                      <ConversationMarkdown text={snap.text} isStreaming workspaceRoot={botWorkspaceRoot} tokenHost={botTokenHost} />
                    </div>
                  ) : (
                    <span className="text-[11px] text-fg-muted">Working on your request…</span>
                  )}

                  {onOpenArtifact && (artifactsByTurn?.[`stream:${stream.runId}`]?.length ?? 0) > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {artifactsByTurn![`stream:${stream.runId}`].map((art) => (
                        <ArtifactChipCard
                          key={art.key}
                          artifact={art}
                          active={activeArtifactKey === art.key}
                          onOpen={onOpenArtifact}
                        />
                      ))}
                    </div>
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

      {messages.length >= 3 && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 z-10 hidden sm:block">
          <TurnNavigatorRail
            turns={messages.map((m, idx) => ({
              id: String(m.id ?? idx),
              role: m.sender_kind === 'owner' ? 'user' : m.sender === 'boss' ? 'boss' : 'bot',
              label: m.sender_kind === 'owner' ? 'You' : `@${m.sender || target.id}`,
            }))}
            onSelectTurn={(id) => {
              const node = scrollRef.current?.querySelector<HTMLElement>(`[data-turn-id="${id}"]`);
              node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      )}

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
