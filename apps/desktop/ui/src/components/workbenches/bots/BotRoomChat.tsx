import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArtifactPreviewPane,
  extractRawArtifactsFromTurn,
  useArtifactPane,
} from '@/components/chat/artifacts';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import type { LiveRunSnapshot } from '@/types/domain';
import type { OrcaTabId } from '../workbenchResources';
import { getBotAvatarConfig } from './BotAvatar';
import { BlackboardAndWorktreeMatrix, type WorktreeCandidateInput } from './BlackboardAndWorktreeMatrix';
import type { BossOiExplainSummary } from './BossIntelligenceStrip';
import { BotApprovalDock } from './BotApprovalDock';
import type { BotProposalData } from './BotDelegationRow';
import { BotMessageList, type ActiveBotStream } from './BotMessageList';
import { BotRoomComposer } from './BotRoomComposer';
import { BotRoomHeader } from './BotRoomHeader';

export interface BotRoomChatProps {
  mode: 'persona' | 'room';
  target: any | null;
  personas?: any[];
  rooms?: any[];
  messages: any[];
  pendingItems?: any[];
  liveSnapshot?: LiveRunSnapshot | null;
  activeStreams?: ActiveBotStream[];
  oiExplain?: BossOiExplainSummary | null;
  activeThreadId?: string;
  activeThreadTitle?: string;
  threadCandidates?: WorktreeCandidateInput[];
  workspaceId?: string;
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onNewThread?: () => void;
  onSelectHomeThread?: () => void;
  onRenameThread?: (nextTitle: string) => Promise<void>;
  onDeleteThread?: () => Promise<void>;
  onOpenWorkspace?: (workspaceId?: string) => void;
  onAcceptBotProposal?: (proposal: BotProposalData) => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
  onCreateNewBot?: () => void;
  initialPrompt?: string;
  onConsumeInitialPrompt?: () => void;
  onSend: (text: string) => Promise<void>;
  onClearConversation?: () => Promise<void>;
  onStopLiveRun?: () => Promise<void>;
  onEditPersona?: () => void;
  onDeletePersona?: () => Promise<void>;
  onResolveItem?: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
  onBatchResolved?: (result: any) => void | Promise<void>;
  onEscalateToBoss?: (summary: string) => void;
}

export function BotRoomChat({
  mode,
  target,
  personas = [],
  messages,
  pendingItems = [],
  liveSnapshot = null,
  activeStreams,
  oiExplain = null,
  activeThreadId,
  activeThreadTitle,
  threadCandidates = [],
  workspaceId,
  onSelectTarget,
  onNewThread,
  onSelectHomeThread,
  onRenameThread,
  onDeleteThread,
  onOpenWorkspace,
  onAcceptBotProposal,
  onOpenTab,
  onCreateNewBot,
  initialPrompt,
  onConsumeInitialPrompt,
  onSend,
  onClearConversation,
  onStopLiveRun,
  onEditPersona,
  onDeletePersona,
  onResolveItem,
  onBatchResolved,
  onEscalateToBoss,
}: BotRoomChatProps) {
  const targetKey = target ? `${mode}:${target.id}:${activeThreadId || 'home'}` : '';
  const [draftsByTarget, setDraftsByTarget] = useState<Record<string, string>>({});
  const lastPrefillRef = useRef<string | undefined>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const approvalDockRef = useRef<HTMLDivElement>(null);
  const { openLogs } = useDownSidebar();

  useEffect(() => {
    if (initialPrompt && targetKey && initialPrompt !== lastPrefillRef.current) {
      lastPrefillRef.current = initialPrompt;
      setDraftsByTarget((prev) => ({ ...prev, [targetKey]: initialPrompt }));
      onConsumeInitialPrompt?.();
    }
  }, [initialPrompt, targetKey, onConsumeInitialPrompt]);

  const isBoss = mode === 'persona' && (target?.role_tier === 'boss' || target?.id === 'boss');

  const roomMembers = useMemo(() => {
    if (mode !== 'room' || !target) return [];
    const memberIds: string[] = target.member_persona_ids ?? [];
    return memberIds.map((id) => personas.find((p) => p.id === id) || { id, name: id });
  }, [mode, target, personas]);

  const mentionPool = useMemo(() => {
    if (mode === 'room') return roomMembers;
    if (isBoss) return personas.filter((p) => p.role_tier !== 'boss' && p.enabled !== false);
    return [];
  }, [mode, isBoss, roomMembers, personas]);

  const resolvedStreams: ActiveBotStream[] = useMemo(() => {
    if (activeStreams && activeStreams.length > 0) return activeStreams;
    if (liveSnapshot && target) {
      return [
        {
          runId: liveSnapshot.run_id,
          sessionId: liveSnapshot.session_id,
          personaId: target.id,
          snapshot: liveSnapshot,
        },
      ];
    }
    return [];
  }, [activeStreams, liveSnapshot, target]);

  const artifactTurns = useMemo(() => {
    const out: Array<{ turnKey: string; items: ReturnType<typeof extractRawArtifactsFromTurn> }> = [];
    messages.forEach((m, idx) => {
      if (m.sender_kind === 'owner') return;
      const meta = m.metadata && typeof m.metadata === 'object' ? m.metadata : null;
      const items = extractRawArtifactsFromTurn({
        uiSurfaces: Array.isArray(meta?.ui_surfaces) ? meta.ui_surfaces : undefined,
        persistedArtifacts: Array.isArray(meta?.artifacts) ? meta.artifacts : undefined,
        markdownText: String(m.content || ''),
        turnKey: `msg-${m.id ?? idx}`,
      });
      if (items.length > 0) out.push({ turnKey: `msg:${m.id ?? idx}`, items });
    });
    for (const s of resolvedStreams) {
      const isStreamLive = !['completed', 'failed', 'cancelled', 'interrupted'].includes(s.snapshot.status);
      const items = extractRawArtifactsFromTurn({
        activities: Array.isArray(s.snapshot.activities) ? s.snapshot.activities : undefined,
        uiSurfaces: Array.isArray(s.snapshot.ui_surfaces) ? s.snapshot.ui_surfaces : undefined,
        markdownText: s.snapshot.text || '',
        isStreaming: isStreamLive,
        turnKey: `stream-${s.runId}`,
      });
      if (items.length > 0) out.push({ turnKey: `stream:${s.runId}`, items });
    }
    return out;
  }, [messages, resolvedStreams]);

  const artifactPane = useArtifactPane(targetKey, artifactTurns);

  if (!target) return null;

  const input = draftsByTarget[targetKey] ?? '';
  const setInput = (next: string) =>
    setDraftsByTarget((prev) => ({ ...prev, [targetKey]: next }));

  const insertMention = (handle: string) => {
    const next = /@([a-zA-Z0-9_-]*)$/.test(input)
      ? input.replace(/@([a-zA-Z0-9_-]*)$/, `@${handle} `)
      : `${input}${input && !input.endsWith(' ') ? ' ' : ''}@${handle} `;
    setInput(next);
    textareaRef.current?.focus();
  };

  const ambientColor = mode === 'persona' ? getBotAvatarConfig(target.id, target.avatar).color : null;

  return (
    <div className="flex flex-1 flex-row h-full min-w-0 bg-canvas">
      <div
        className="flex-1 flex flex-col h-full min-w-0"
        style={
          ambientColor
            ? {
                backgroundImage: `linear-gradient(to bottom, color-mix(in srgb, ${ambientColor} 8%, transparent) 0%, transparent 140px)`,
              }
            : undefined
        }
      >
      <BotRoomHeader
        mode={mode}
        target={target}
        isBoss={isBoss}
        personas={personas}
        activeThreadId={activeThreadId}
        activeThreadTitle={activeThreadTitle}
        pendingItems={pendingItems}
        hasLiveRun={resolvedStreams.length > 0}
        onNewThread={onNewThread}
        onSelectHomeThread={onSelectHomeThread}
        onRenameThread={onRenameThread}
        onDeleteThread={onDeleteThread}
        onCreateNewBot={onCreateNewBot}
        onEditPersona={onEditPersona}
        onClearConversation={onClearConversation}
        onDeletePersona={onDeletePersona}
        onStopLiveRun={onStopLiveRun}
        onScrollToApprovals={() => approvalDockRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
      />

      {(mode === 'room' || isBoss) && (
        <BlackboardAndWorktreeMatrix
          roomId={
            mode === 'room'
              ? target.id
              : activeThreadId && activeThreadId !== 'new'
                ? activeThreadId
                : `dm:${target.id}`
          }
          workspaceId={workspaceId}
          authorPersonaId={mode === 'persona' ? 'owner' : undefined}
          candidates={threadCandidates}
          onOpenWorkspace={onOpenWorkspace}
        />
      )}

      <BotMessageList
        mode={mode}
        target={target}
        isBoss={isBoss}
        personas={personas}
        roomMembers={roomMembers}
        messages={messages}
        activeStreams={resolvedStreams}
        latestOiExplain={oiExplain}
        onSelectTarget={onSelectTarget}
        onOpenWorkspace={onOpenWorkspace}
        onAcceptBotProposal={onAcceptBotProposal}
        artifactsByTurn={artifactPane.byTurn}
        activeArtifactKey={artifactPane.activeArtifact?.key ?? null}
        onOpenArtifact={artifactPane.openArtifact}
        onOpenTab={onOpenTab}
        onOpenLogs={(t) => {
          const s = String(t.status || '').toLowerCase();
          const mapped: 'running' | 'success' | 'error' | undefined =
            s === 'running' || s === 'active' || s === 'pending'
              ? 'running'
              : s === 'completed' || s === 'success' || s === 'done'
                ? 'success'
                : s === 'failed' || s === 'error' || s === 'cancelled' || s === 'timed_out'
                  ? 'error'
                  : undefined;
          openLogs({ runId: t.runId, taskId: t.taskId, sessionId: t.sessionId, status: mapped });
        }}
        onSend={onSend}
        onPrefillPrompt={(text) => {
          setInput(text);
          textareaRef.current?.focus();
        }}
        onInsertMention={insertMention}
        onEscalateToBoss={onEscalateToBoss}
      />

      {pendingItems.length > 0 && onResolveItem && (
        <div ref={approvalDockRef}>
          <BotApprovalDock
            pendingItems={pendingItems}
            isBoss={isBoss}
            onResolveItem={onResolveItem}
            onBatchResolved={onBatchResolved}
            onJumpToBot={(pid) => onSelectTarget?.('persona', pid)}
          />
        </div>
      )}

      <BotRoomComposer
        mode={mode}
        target={target}
        isBoss={isBoss}
        mentionPool={mentionPool}
        value={input}
        onChange={setInput}
        onSend={onSend}
        hasLiveRun={resolvedStreams.length > 0}
        onStopLiveRun={onStopLiveRun}
        onEditPersona={mode === 'persona' ? onEditPersona : undefined}
        textareaRef={textareaRef}
      />
      </div>
      {artifactPane.activeArtifact && (
        <ArtifactPreviewPane
          artifact={artifactPane.activeArtifact}
          versions={artifactPane.activeVersions}
          onSelectVersion={artifactPane.openArtifact}
          onClose={artifactPane.closeArtifact}
          onAskToFix={(errMsg, art) => {
            void onSend(`Fix the runtime error in artifact "${art.title}" (${art.artifactId}): ${errMsg}`);
          }}
        />
      )}
    </div>
  );
}
