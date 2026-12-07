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
  StopIcon,
} from '../components/MobileIcons';

type SelectedTarget =
  | { kind: 'persona'; persona: MobilePersona }
  | { kind: 'room'; room: MobileGroupRoom };

export const TeamScreen: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [personas, setPersonas] = useState<MobilePersona[]>([]);
  const [rooms, setRooms] = useState<MobileGroupRoom[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SelectedTarget | null>(null);

  const [threads, setThreads] = useState<PersonaThread[]>([]);
  const [activeThread, setActiveThread] = useState<PersonaThread | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [items, setItems] = useState<PersonaInboxItem[]>([]);
  const [memories, setMemories] = useState<MemoryFactItem[]>([]);
  const [artifacts, setArtifacts] = useState<BlackboardArtifactSummary[]>([]);
  const [awaitingReply, setAwaitingReply] = useState(false);

  // Full-Height Bot Panel Drawer (`Items · Threads · Memory · Board`)
  const [botPanelOpen, setBotPanelOpen] = useState(false);
  const [roomBoardOpen, setRoomBoardOpen] = useState(false);
  const [newRoomOpen, setNewRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [pickedMembers, setPickedMembers] = useState<string[]>([]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, selected]);

  const loadDirectory = useCallback(async () => {
    const [p, r] = await Promise.all([
      core.team.listPersonas().catch(() => []),
      core.team.listRooms().catch(() => []),
    ]);
    setPersonas(p);
    setRooms(r);
  }, [core.team]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadDirectory();
  }, [isActive, loadDirectory, liveTick]);

  const loadSelected = useCallback(
    async (target: SelectedTarget, preferredThreadId?: string) => {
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
    [core.team],
  );

  useEffect(() => {
    if (!isActive || !selected || (typeof document !== 'undefined' && document.hidden)) return;
    void loadSelected(selected, activeThread?.id);
  }, [isActive, selected, liveTick, loadSelected, activeThread?.id]);

  const boss = personas.find((p) => p.roleTier === 'boss' || p.id === 'boss');
  const specialists = personas.filter((p) => p.id !== boss?.id);

  // Full-Screen Bot Home Chat or Group Room
  if (selected) {
    const isPersona = selected.kind === 'persona';
    const title = isPersona ? selected.persona.name : selected.room.name;
    const needsYouItems = items.filter((i) => i.bucket === 'needs_you');

    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px 12px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--surface-0)' }}>
          <button
            type="button"
            aria-label="Back to team"
            onClick={() => {
              setSelected(null);
              setActiveThread(null);
              setBotPanelOpen(false);
            }}
            className="mob-btn"
            style={{ minHeight: 34, width: 34, padding: 0 }}
          >
            <BackIcon size={17} />
          </button>

          {isPersona ? (
            <MobileBotAvatar
              botId={selected.persona.id}
              isBoss={selected.persona.roleTier === 'boss'}
              remoteAvatar={selected.persona.avatar}
              size={32}
            />
          ) : (
            <MobileBotFaceStack memberIds={selected.room.memberIds} size={24} />
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isPersona
                ? activeThread?.title || selected.persona.roleTitle
                : `${selected.room.memberIds.length} members`}
            </div>
          </div>

          {isPersona ? (
            <button
              type="button"
              onClick={() => setBotPanelOpen(true)}
              className="mob-pill"
              style={{
                minHeight: 36,
                borderColor: needsYouItems.length > 0 ? 'var(--task-blocked)' : 'var(--border-default)',
                color: needsYouItems.length > 0 ? 'var(--task-blocked)' : 'var(--fg-editor)',
                fontWeight: 650,
              }}
            >
              <span>Items</span>
              {needsYouItems.length > 0 && <span>· {needsYouItems.length}</span>}
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                onClick={() => setRoomBoardOpen(true)}
                className="mob-pill"
                style={{ minHeight: 36, fontWeight: 600, color: 'var(--fg-editor)' }}
              >
                <span>Board</span>
                {artifacts.length > 0 && <span>· {artifacts.length}</span>}
              </button>
              <button
                type="button"
                aria-label="Stop room"
                onClick={async () => {
                  try {
                    await core.team.stopRoom(selected.room.id);
                    setAwaitingReply(false);
                    showToast('Stopped room activity');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="mob-btn mob-btn-danger"
                style={{ minHeight: 36, width: 36, padding: 0 }}
              >
                <StopIcon size={13} />
              </button>
            </div>
          )}
        </div>

        {/* Thread Switcher Pills */}
        {isPersona && threads.length > 1 && (
          <div className="mob-scroll-x" style={{ padding: '7px 12px', borderBottom: '1px solid var(--border-subtle)' }}>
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
            <div className="mob-card" style={{ margin: 'auto 0', padding: '24px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 9 }}>
              {isPersona ? (
                <MobileBotAvatar
                  botId={selected.persona.id}
                  isBoss={selected.persona.roleTier === 'boss'}
                  remoteAvatar={selected.persona.avatar}
                  size={54}
                />
              ) : (
                <MobileBotFaceStack memberIds={selected.room.memberIds} size={34} />
              )}
              <div style={{ fontSize: 15.5, fontWeight: 700 }}>Message {title}</div>
            </div>
          ) : (
            messages.map((m) => (
              <RichMessageBubble key={m.id} message={m} onCopied={() => showToast('Copied')} />
            ))
          )}
          {awaitingReply && (
            <div
              role="status"
              className="mob-card"
              style={{
                alignSelf: 'flex-start',
                padding: '8px 13px',
                borderRadius: 14,
                fontSize: 12.5,
                color: 'var(--fg-muted)',
              }}
            >
              {title} is thinking…
            </div>
          )}
        </div>

        {/* Power Composer */}
        <div style={{ padding: '4px 10px calc(10px + env(safe-area-inset-bottom, 0px))', background: 'var(--bg-canvas)' }}>
          <PowerComposer
            draftKey={isPersona ? `persona:${selected.persona.id}:${activeThread?.id || 'home'}` : `room:${selected.room.id}`}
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
                    personaId: selected.persona.id,
                    prompt: payload.text,
                    threadId: activeThread?.id,
                    model: payload.model,
                    reasoningEffort: payload.effort,
                  });
                } else {
                  await core.team.postRoomMessage(selected.room.id, payload.text, {
                    model: payload.model,
                    reasoningEffort: payload.effort,
                  });
                }
                await loadSelected(selected, activeThread?.id);
              } finally {
                setTimeout(() => setAwaitingReply(false), 6000);
              }
            }}
          />
        </div>

        {!isPersona && roomBoardOpen && (
          <BlackboardSheetModal
            title={selected.room.name}
            artifacts={artifacts}
            onClose={() => setRoomBoardOpen(false)}
          />
        )}

        {isPersona && botPanelOpen && (
          <BotInspectorDrawer
            persona={selected.persona}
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
                await loadSelected(selected, activeThread?.id);
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
            onBatchApprove={async (itemIds) => {
              try {
                await core.triage.batchResolvePersonaItems(itemIds, 'approve');
                showToast(`Approved ${itemIds.length} items`);
                await loadSelected(selected, activeThread?.id);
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
                  personaId: selected.persona.id,
                  threadId: 'new',
                  threadTitle: topic,
                  prompt: `Start new topic thread: ${topic}`,
                });
                setBotPanelOpen(false);
                await loadSelected(selected);
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
            onToggleEnabled={async (next) => {
              try {
                await core.team.setPersonaEnabled(selected.persona.id, next);
                await loadDirectory();
                setSelected({ kind: 'persona', persona: { ...selected.persona, enabled: next } });
                showToast(next ? 'Bot resumed' : 'Bot paused');
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        )}
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const filteredBots = q
    ? specialists.filter((b) => b.name.toLowerCase().includes(q) || b.roleTitle.toLowerCase().includes(q))
    : specialists;
  const filteredRooms = q ? rooms.filter((r) => r.name.toLowerCase().includes(q)) : rooms;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 750, letterSpacing: -0.35 }}>Boss &amp; Team</h1>

        {/* Pinned Boss Card */}
        {boss && (!q || 'boss chief of staff'.includes(q)) && (
          <button
            type="button"
            data-boss-card="true"
            onClick={() => setSelected({ kind: 'persona', persona: boss })}
            className="mob-card"
            style={{
              width: '100%',
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              borderColor: 'color-mix(in srgb, var(--wb-quant) 45%, var(--border-default))',
              background: 'linear-gradient(135deg, var(--surface-1), var(--surface-2))',
            }}
          >
            <MobileBotAvatar botId={boss.id} isBoss remoteAvatar={boss.avatar} size={48} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 15.5, fontWeight: 700 }}>{boss.name}</span>
                {(boss.needsYouCount ?? 0) > 0 && (
                  <span className="mob-pill" style={{ fontSize: 10.5, color: 'var(--task-blocked)', borderColor: 'var(--task-blocked)' }}>
                    {boss.needsYouCount} needs you
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 2 }}>
                {boss.roleTitle}
              </div>
            </div>
            <ChevronRightIcon size={18} color="var(--fg-muted)" />
          </button>
        )}

        {/* Specialist Bots */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
            Specialists
          </div>
          {filteredBots.map((bot) => {
            const wb = palette.workbenches[bot.workbench];
            return (
              <button
                key={bot.id}
                type="button"
                onClick={() => setSelected({ kind: 'persona', persona: bot })}
                className="mob-card"
                style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 11, opacity: bot.enabled ? 1 : 0.55 }}
              >
                <MobileBotAvatar botId={bot.id} remoteAvatar={bot.avatar} size={40} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {bot.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2 }}>
                    {bot.roleTitle}
                  </div>
                </div>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: wb.softBg,
                    color: wb.accent,
                  }}
                >
                  <WorkbenchOwlImage workbench={bot.workbench} size={14} />
                  {wb.label}
                </span>
              </button>
            );
          })}
        </section>

        {/* Group Rooms */}
        {filteredRooms.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Group Rooms
            </div>
            {filteredRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => setSelected({ kind: 'room', room })}
                className="mob-card"
                style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}
              >
                <MobileBotFaceStack memberIds={room.memberIds} size={26} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 650 }}>{room.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    {room.memberIds.length} member{room.memberIds.length === 1 ? '' : 's'}
                  </div>
                </div>
                <ChevronRightIcon size={17} color="var(--fg-muted)" />
              </button>
            ))}
          </section>
        )}
      </div>

      {/* Thumb-Zone Search + [+ Room] Bar */}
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
            <div style={{ fontSize: 16, fontWeight: 700 }}>New Group Room</div>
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
              style={{ minHeight: 42 }}
            >
              Create Room
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
