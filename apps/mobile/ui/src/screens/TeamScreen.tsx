import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BlackboardArtifactSummary,
  MemoryFactItem,
  MobileGroupRoom,
  MobilePersona,
  PersonaInboxItem,
  PersonaThread,
  ThreadMessage,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import {
  MobileBotAvatar,
  MobileBotFaceStack,
  WorkbenchOwlImage,
} from '../components/MobileBotAvatar';
import { BottomSearchBar } from '../components/BottomSearchBar';
import { PowerComposer } from '../components/PowerComposer';
import { RichMessageBubble } from '../components/RichMessageView';
import { BlackboardSheetModal, BotInspectorDrawer } from './BotInspectorDrawer';
import {
  BackIcon,
  ChevronRightIcon,
  CloseIcon,
  StopIcon,
} from '../components/MobileIcons';

export type TeamSelectedTarget =
  | { kind: 'persona'; persona: MobilePersona }
  | { kind: 'room'; room: MobileGroupRoom };

/** Full-Screen Bot Home Chat or Group Room Stage (mounted above root TopBar & TabBar). */
export const TeamChatStage: React.FC<{
  target: TeamSelectedTarget;
  onUpdateTarget: (next: TeamSelectedTarget) => void;
  onExit: () => void;
}> = ({ target, onUpdateTarget, onExit }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [specialists, setSpecialists] = useState<MobilePersona[]>([]);
  const [threads, setThreads] = useState<PersonaThread[]>([]);
  const [activeThread, setActiveThread] = useState<PersonaThread | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [items, setItems] = useState<PersonaInboxItem[]>([]);
  const [memories, setMemories] = useState<MemoryFactItem[]>([]);
  const [artifacts, setArtifacts] = useState<BlackboardArtifactSummary[]>([]);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [botPanelOpen, setBotPanelOpen] = useState(false);
  const [roomBoardOpen, setRoomBoardOpen] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, target]);

  const loadSelected = useCallback(
    async (preferredThreadId?: string) => {
      const botList = await core.team.listPersonas().catch(() => []);
      setSpecialists(botList.filter((p) => p.roleTier !== 'boss' && p.id !== 'boss'));

      if (target.kind === 'persona') {
        const [tList, itemList, memList, boardList] = await Promise.all([
          core.team.listThreads(target.persona.id).catch(() => []),
          core.team.listPersonaItems(target.persona.id).catch(() => []),
          core.team.listPersonaMemory(target.persona.id).catch(() => []),
          core.team.listBlackboardArtifacts().catch(() => []),
        ]);
        setThreads(tList);
        setItems(itemList);
        setMemories(memList);
        setArtifacts(boardList);
        const chosen =
          (preferredThreadId ? tList.find((t) => t.id === preferredThreadId) : undefined) ??
          tList.find((t) => t.isHome) ??
          tList[0] ??
          null;
        setActiveThread(chosen);
        const msgs = await core.team.loadThreadMessages(chosen?.activeSessionId).catch(() => []);
        setMessages(msgs);
        if (msgs[msgs.length - 1]?.role === 'assistant') setAwaitingReply(false);
      } else {
        const [msgs, boardList] = await Promise.all([
          core.team.loadRoomMessages(target.room.id).catch(() => []),
          core.team.listBlackboardArtifacts(target.room.id).catch(() => []),
        ]);
        setMessages(msgs);
        setArtifacts(boardList);
        if (msgs[msgs.length - 1]?.role === 'assistant') setAwaitingReply(false);
      }
    },
    [core.team, target],
  );

  useEffect(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void loadSelected(activeThread?.id);
  }, [activeThread?.id, liveTick, loadSelected]);

  const isPersona = target.kind === 'persona';
  const title = isPersona ? target.persona.name : target.room.name;
  const needsYouItems = items.filter((i) => i.bucket === 'needs_you');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Native Borderless Stage Header */}
      <header className="mob-topbar">
        <button
          type="button"
          aria-label="Back to team"
          onClick={onExit}
          className="mob-icon-btn"
        >
          <BackIcon size={20} />
        </button>

        <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: 9 }}>
          {isPersona ? (
            <MobileBotAvatar
              botId={target.persona.id}
              isBoss={target.persona.roleTier === 'boss'}
              remoteAvatar={target.persona.avatar}
              size={30}
            />
          ) : (
            <MobileBotFaceStack memberIds={target.room.memberIds} size={22} />
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isPersona
                ? activeThread?.title || target.persona.roleTitle
                : `${target.room.memberIds.length} members`}
            </div>
          </div>
        </div>

        {isPersona ? (
          <button
            type="button"
            onClick={() => setBotPanelOpen(true)}
            className="mob-pill"
            style={{
              minHeight: 32,
              borderColor: needsYouItems.length > 0 ? 'var(--task-blocked)' : 'var(--border-default)',
              color: needsYouItems.length > 0 ? 'var(--task-blocked)' : 'var(--fg-editor)',
              fontWeight: 650,
            }}
          >
            <span>Items</span>
            {needsYouItems.length > 0 && <span>· {needsYouItems.length}</span>}
          </button>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => setRoomBoardOpen(true)}
              className="mob-pill"
              style={{ minHeight: 32, fontWeight: 600, color: 'var(--fg-editor)' }}
            >
              <span>Board</span>
              {artifacts.length > 0 && <span>· {artifacts.length}</span>}
            </button>
            <button
              type="button"
              aria-label="Stop room"
              onClick={async () => {
                try {
                  await core.team.stopRoom(target.room.id);
                  setAwaitingReply(false);
                  showToast('Stopped room activity');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : String(err));
                }
              }}
              className="mob-icon-btn"
              style={{ color: 'var(--task-failed)' }}
            >
              <StopIcon size={15} />
            </button>
          </div>
        )}
      </header>

      {/* Thread Switcher Pills */}
      {isPersona && threads.length > 1 && (
        <div className="mob-scroll-x" style={{ padding: '7px 12px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--surface-0)' }}>
          {threads.map((t) => {
            const active = activeThread?.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={async () => {
                  setActiveThread(t);
                  const msgs = await core.team.loadThreadMessages(t.activeSessionId).catch(() => []);
                  setMessages(msgs);
                }}
                className="mob-pill"
                style={{
                  borderColor: active ? 'var(--accent)' : undefined,
                  color: active ? 'var(--accent)' : undefined,
                  background: active ? 'var(--accent-soft)' : undefined,
                }}
              >
                {t.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Messages */}
      <div
        ref={chatScrollRef}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '14px 14px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        {messages.length === 0 ? (
          <div className="mob-group" style={{ margin: 'auto 0' }}>
            <div className="mob-row-static" style={{ padding: '26px 16px', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 }}>
              {isPersona ? (
                <MobileBotAvatar
                  botId={target.persona.id}
                  isBoss={target.persona.roleTier === 'boss'}
                  remoteAvatar={target.persona.avatar}
                  size={54}
                />
              ) : (
                <MobileBotFaceStack memberIds={target.room.memberIds} size={34} />
              )}
              <div style={{ fontSize: 16, fontWeight: 700 }}>Message {title}</div>
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <RichMessageBubble key={m.id} message={m} onCopied={() => showToast('Copied')} />
          ))
        )}
        {awaitingReply && (
          <div
            role="status"
            className="mob-chip"
            style={{ alignSelf: 'flex-start', padding: '7px 12px', fontSize: 12.5, gap: 7 }}
          >
            <span className="mob-dot-pulse" style={{ width: 7, height: 7, borderRadius: 999, background: 'var(--accent)' }} />
            <span>{title} is working…</span>
          </div>
        )}
      </div>

      {/* Flush Safe-Area Power Composer (No bottom tabbar underneath!) */}
      <div style={{ padding: '6px 10px calc(10px + env(safe-area-inset-bottom, 0px))', background: 'var(--bg-canvas)' }}>
        <PowerComposer
          draftKey={isPersona ? `persona:${target.persona.id}:${activeThread?.id || 'home'}` : `room:${target.room.id}`}
          placeholder={`Message ${title}…`}
          mentionBots={specialists}
          onSend={async (payload) => {
            setMessages((prev) => [
              ...prev,
              { id: `local-${Date.now()}`, role: 'user', author: 'You', text: payload.text },
            ]);
            setAwaitingReply(true);
            try {
              if (isPersona) {
                await core.team.askPersona({
                  personaId: target.persona.id,
                  prompt: payload.text,
                  threadId: activeThread?.id,
                  model: payload.model,
                  reasoningEffort: payload.effort,
                });
              } else {
                await core.team.postRoomMessage(target.room.id, payload.text, {
                  model: payload.model,
                  reasoningEffort: payload.effort,
                });
              }
              await loadSelected(activeThread?.id);
            } catch (err) {
              setAwaitingReply(false);
              throw err;
            }
          }}
        />
      </div>

      {!isPersona && roomBoardOpen && (
        <BlackboardSheetModal
          title={target.room.name}
          artifacts={artifacts}
          onClose={() => setRoomBoardOpen(false)}
        />
      )}

      {isPersona && botPanelOpen && (
        <BotInspectorDrawer
          persona={target.persona}
          items={items}
          threads={threads}
          activeThreadId={activeThread?.id}
          memories={memories}
          artifacts={artifacts}
          onClose={() => setBotPanelOpen(false)}
          onResolveItem={async (itemId, decision, label, selectedOptions) => {
            try {
              await core.triage.resolvePersonaItem(itemId, decision, selectedOptions);
              showToast(`Resolved: ${label}`);
              await loadSelected(activeThread?.id);
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
          onBatchApprove={async (itemIds) => {
            try {
              await core.triage.batchResolvePersonaItems(itemIds, 'approve');
              showToast(`Approved ${itemIds.length} items`);
              await loadSelected(activeThread?.id);
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
          onSelectThread={async (th) => {
            setActiveThread(th);
            setBotPanelOpen(false);
            const msgs = await core.team.loadThreadMessages(th.activeSessionId).catch(() => []);
            setMessages(msgs);
          }}
          onCreateThread={async (topic) => {
            try {
              await core.team.askPersona({
                personaId: target.persona.id,
                threadId: 'new',
                threadTitle: topic,
                prompt: `Start new topic thread: ${topic}`,
              });
              setBotPanelOpen(false);
              await loadSelected();
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
          onToggleEnabled={async (next) => {
            try {
              await core.team.setPersonaEnabled(target.persona.id, next);
              onUpdateTarget({ kind: 'persona', persona: { ...target.persona, enabled: next } });
              showToast(next ? 'Bot resumed' : 'Bot paused');
            } catch (err) {
              showToast(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      )}
    </div>
  );
};

export const TeamScreen: React.FC<{
  isActive?: boolean;
  onSelectPersona: (persona: MobilePersona) => void;
  onSelectRoom: (room: MobileGroupRoom) => void;
}> = ({ isActive = true, onSelectPersona, onSelectRoom }) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [loading, setLoading] = useState(true);
  const [personas, setPersonas] = useState<MobilePersona[]>([]);
  const [rooms, setRooms] = useState<MobileGroupRoom[]>([]);
  const [query, setQuery] = useState('');
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [pickedMembers, setPickedMembers] = useState<string[]>([]);

  const loadDirectory = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([
        core.team.listPersonas().catch(() => []),
        core.team.listRooms().catch(() => []),
      ]);
      setPersonas(p);
      setRooms(r);
    } finally {
      setLoading(false);
    }
  }, [core.team]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadDirectory();
  }, [isActive, loadDirectory, liveTick]);

  const boss = personas.find((p) => p.roleTier === 'boss' || p.id === 'boss');
  const specialists = personas.filter((p) => p.id !== boss?.id);

  const q = query.trim().toLowerCase();
  const filteredBots = q
    ? specialists.filter((b) => b.name.toLowerCase().includes(q) || b.roleTitle.toLowerCase().includes(q))
    : specialists;
  const filteredRooms = q ? rooms.filter((r) => r.name.toLowerCase().includes(q)) : rooms;

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content mob-content-float" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="mob-skeleton" style={{ height: 74 }} />
            <div className="mob-skeleton" style={{ height: 140 }} />
          </div>
        ) : (
          <>
            {boss && (!q || 'boss chief of staff'.includes(q)) && (
              <div className="mob-group" style={{ borderColor: 'color-mix(in srgb, var(--wb-quant) 40%, var(--border-subtle))' }}>
                <button
                  type="button"
                  data-boss-card="true"
                  onClick={() => onSelectPersona(boss)}
                  className="mob-row"
                  style={{ background: 'linear-gradient(135deg, var(--surface-1), var(--surface-2))' }}
                >
                  <MobileBotAvatar botId={boss.id} isBoss remoteAvatar={boss.avatar} size={44} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 15.5, fontWeight: 700 }}>{boss.name}</span>
                      {(boss.needsYouCount ?? 0) > 0 && (
                        <span className="mob-chip" style={{ color: 'var(--task-blocked)' }}>
                          {boss.needsYouCount} needs you
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
                      {boss.roleTitle}
                    </div>
                  </div>
                  <ChevronRightIcon size={17} color="var(--fg-muted)" />
                </button>
              </div>
            )}

            {filteredBots.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span className="mob-section-label" style={{ paddingLeft: 4 }}>Specialists</span>
                <div className="mob-group">
                  {filteredBots.map((bot) => {
                    const wb = palette.workbenches[bot.workbench];
                    return (
                      <button
                        key={bot.id}
                        type="button"
                        onClick={() => onSelectPersona(bot)}
                        className="mob-row"
                        style={{ opacity: bot.enabled ? 1 : 0.55 }}
                      >
                        <MobileBotAvatar botId={bot.id} remoteAvatar={bot.avatar} size={36} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {bot.name}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                            {bot.roleTitle}
                          </div>
                        </div>
                        <span className="mob-chip" style={{ background: wb.softBg, color: wb.accent }}>
                          <WorkbenchOwlImage workbench={bot.workbench} size={13} />
                          <span>{wb.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {filteredRooms.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <span className="mob-section-label" style={{ paddingLeft: 4 }}>Group Rooms</span>
                <div className="mob-group">
                  {filteredRooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => onSelectRoom(room)}
                      className="mob-row"
                    >
                      <MobileBotFaceStack memberIds={room.memberIds} size={26} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 650 }}>{room.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                          {room.memberIds.length} member{room.memberIds.length === 1 ? '' : 's'}
                        </div>
                      </div>
                      <ChevronRightIcon size={16} color="var(--fg-muted)" />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <BottomSearchBar
        value={query}
        onChange={setQuery}
        placeholder="Search bots & rooms…"
        primaryLabel="Room"
        onPressPrimary={() => {
          setPickedMembers(specialists.slice(0, 2).map((b) => b.id));
          setNewRoomOpen(true);
        }}
      />

      {newRoomOpen && (
        <div className="mob-sheet-backdrop" onClick={() => setNewRoomOpen(false)}>
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="mob-grabber" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 16.5, fontWeight: 700 }}>New Group Room</span>
              <button type="button" aria-label="Close new room" onClick={() => setNewRoomOpen(false)} className="mob-icon-btn">
                <CloseIcon size={18} />
              </button>
            </div>
            <input
              type="text"
              className="mob-input"
              placeholder="Room name (e.g. Release War Room)"
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {personas.map((p) => {
                const picked = pickedMembers.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setPickedMembers((prev) =>
                        picked ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                      )
                    }
                    className="mob-pill"
                    style={{
                      borderColor: picked ? 'var(--accent)' : undefined,
                      color: picked ? 'var(--accent)' : undefined,
                      background: picked ? 'var(--accent-soft)' : undefined,
                    }}
                  >
                    <MobileBotAvatar botId={p.id} remoteAvatar={p.avatar} size={18} rounded="full" />
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={!newRoomName.trim() || pickedMembers.length === 0}
              onClick={async () => {
                try {
                  await core.team.createRoom(newRoomName, pickedMembers);
                  setNewRoomName('');
                  setNewRoomOpen(false);
                  showToast('Group room created');
                  await loadDirectory();
                } catch (err) {
                  showToast(err instanceof Error ? err.message : String(err));
                }
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 44 }}
            >
              Create Room
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
