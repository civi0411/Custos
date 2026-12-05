import { useEffect, useMemo, useRef, useState } from 'react';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import type { LiveRunSnapshot } from '@/types/domain';
import type { OrcaTabId } from '../workbenchResources';
import { getBotAvatarConfig } from './BotAvatar';
import type { BossOiExplainSummary } from './BossIntelligenceStrip';
import { BotApprovalDock } from './BotApprovalDock';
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
  activeWorkspaceName?: string;
  onSelectTarget?: (type: 'persona' | 'room', id: string) => void;
  onOpenWorkspace?: () => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
  onCreateNewBot?: () => void;
  initialPrompt?: string;
  onSend: (text: string) => Promise<void>;
  onStopLiveRun?: () => Promise<void>;
  onStopRoom?: (roomId: string) => Promise<void>;
  onDeleteRoom?: (roomId: string) => Promise<void>;
  onEditPersona?: () => void;
  onDeletePersona?: () => Promise<void>;
  onResolveItem?: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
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
  activeWorkspaceName,
  onSelectTarget,
  onOpenWorkspace,
  onOpenTab,
  onCreateNewBot,
  initialPrompt,
  onSend,
  onStopLiveRun,
  onStopRoom,
  onDeleteRoom,
  onEditPersona,
  onDeletePersona,
  onResolveItem,
  onEscalateToBoss,
}: BotRoomChatProps) {
  const targetKey = target ? `${mode}:${target.id}` : '';
  const [draftsByTarget, setDraftsByTarget] = useState<Record<string, string>>({});
  const lastPrefillRef = useRef<string | undefined>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const approvalDockRef = useRef<HTMLDivElement>(null);
  const { openLogs } = useDownSidebar();

  useEffect(() => {
    if (initialPrompt && targetKey && initialPrompt !== lastPrefillRef.current) {
      lastPrefillRef.current = initialPrompt;
      setDraftsByTarget((prev) => ({ ...prev, [targetKey]: initialPrompt }));
    }
  }, [initialPrompt, targetKey]);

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

  const activeRunPersonaIds = useMemo(
    () => new Set(resolvedStreams.map((s) => s.personaId)),
    [resolvedStreams],
  );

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
    <div
      className="flex-1 flex flex-col h-full min-w-0 bg-canvas"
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
        roomMembers={roomMembers}
        activeRunPersonaIds={activeRunPersonaIds}
        pendingItems={pendingItems}
        activeWorkspaceName={activeWorkspaceName}
        hasLiveRun={resolvedStreams.length > 0}
        onInsertMention={insertMention}
        onSelectTarget={onSelectTarget}
        onOpenWorkspace={onOpenWorkspace}
        onCreateNewBot={onCreateNewBot}
        onEditPersona={onEditPersona}
        onDeletePersona={onDeletePersona}
        onStopLiveRun={onStopLiveRun}
        onStopRoom={onStopRoom}
        onDeleteRoom={onDeleteRoom}
        onScrollToApprovals={() => approvalDockRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
      />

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
  );
}
