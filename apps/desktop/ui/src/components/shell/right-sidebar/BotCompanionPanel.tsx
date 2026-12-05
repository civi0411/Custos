import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, Check, ChevronLeft, Settings, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { BotAvatar, BotEditor } from '@/components/workbenches/bots';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { useGovernance } from '@/context/GovernanceContext';
import { DockCard as Card, DockHeaderBar as HeaderBar, copyValue, openMenuFromKeyboard } from './DockPrimitives';

interface BotItem {
  id: string;
  title?: string;
  summary?: string;
  bucket?: string;
  status?: string;
  persona_id?: string;
  ask_questions?: any[];
}

export const BotCompanionPanel: React.FC<{
  inspectedTabUrl?: string;
  botItems: BotItem[];
  isWaitingForScope: boolean;
  loading: boolean;
  onRefresh: () => void;
  onResolveBotItem: (itemId: string, decision: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => void;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
}> = ({ inspectedTabUrl, botItems, isWaitingForScope, loading, onRefresh, onResolveBotItem }) => {
  const navigate = useNavigate();
  const { personas, rooms, refresh: refreshGov } = useGovernance();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(false);
  const [roomTitleDraft, setRoomTitleDraft] = useState('');
  const [roomMembersDraft, setRoomMembersDraft] = useState<string[]>([]);
  const [roomHandoffDraft, setRoomHandoffDraft] = useState(false);
  const [savingRoom, setSavingRoom] = useState(false);
  const [personaFacts, setPersonaFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string }>>([]);

  const { activePersonaId, activeRoomId, isCreateNew } = useMemo(() => {
    if (!inspectedTabUrl || !inspectedTabUrl.includes('?')) {
      const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
      return { activePersonaId: boss?.id ?? personas[0]?.id ?? null, activeRoomId: null, isCreateNew: false };
    }
    const params = new URLSearchParams(inspectedTabUrl.slice(inspectedTabUrl.indexOf('?') + 1));
    return {
      activePersonaId: params.get('persona') || null,
      activeRoomId: params.get('room') || null,
      isCreateNew: params.get('new') === '1',
    };
  }, [inspectedTabUrl, personas]);

  const activePersona = useMemo(
    () => (activePersonaId ? personas.find((p) => p.id === activePersonaId) ?? null : null),
    [activePersonaId, personas],
  );
  const activeRoom = useMemo(
    () => (activeRoomId ? rooms.find((r) => r.id === activeRoomId) ?? null : null),
    [activeRoomId, rooms],
  );
  const isBoss = Boolean(activePersona && (activePersona.role_tier === 'boss' || activePersona.id === 'boss'));
  const needsYouItems = useMemo(() => botItems.filter((i) => i.bucket === 'needs_you'), [botItems]);
  const nonQuestionNeedsYou = useMemo(
    () => needsYouItems.filter((i) => !Array.isArray(i.ask_questions) || i.ask_questions.length === 0),
    [needsYouItems],
  );
  const upNextItems = useMemo(() => botItems.filter((i) => i.bucket === 'up_next'), [botItems]);

  useEffect(() => {
    setSettingsOpen(false);
    setEditingRoom(false);
  }, [activePersonaId, activeRoomId]);

  useEffect(() => {
    if (!activePersonaId) {
      setPersonaFacts([]);
      return;
    }
    let cancelled = false;
    daemonClient
      .listMemoryFacts(20, `persona:${activePersonaId}`)
      .then((res: any) => {
        if (!cancelled) setPersonaFacts(res?.facts ?? []);
      })
      .catch(() => {
        if (!cancelled) setPersonaFacts([]);
      });
    return () => { cancelled = true; };
  }, [activePersonaId]);

  if (settingsOpen && activePersona) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setSettingsOpen(false)}
          className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg-editor cursor-pointer"
        >
          <ChevronLeft className="size-3.5" />
          <span>Back to {activePersona.name}</span>
        </button>
        <div className="rounded-lg border border-border-subtle bg-surface-1 overflow-hidden">
          <BotEditor
            templates={[]}
            initialPersona={activePersona}
            compact
            onSave={async (profile) => {
              await daemonClient.personas.upsertPersona(profile);
              setSettingsOpen(false);
              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
              await refreshGov();
            }}
            onCancel={() => setSettingsOpen(false)}
          />
        </div>
      </div>
    );
  }

  if (isCreateNew) {
    return (
      <Card>
        <p className="text-[11px] text-fg-muted">
          Configure your new Specialist Bot on the canvas, then save to see its command queue and isolated memory here.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {activeRoom && (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-fg-editor"># {activeRoom.title}</div>
              <div className="text-[10px] text-fg-muted">
                War Room · {(activeRoom.member_persona_ids ?? []).length} members
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setRoomTitleDraft(activeRoom.title || '');
                setRoomMembersDraft(activeRoom.member_persona_ids ?? []);
                setRoomHandoffDraft(Boolean(activeRoom.allow_bot_handoff));
                setEditingRoom((v) => !v);
              }}
              title="Edit Room title & members"
              aria-label="Edit Room settings"
              className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0"
            >
              <Settings className="size-3.5" />
            </button>
          </div>
          {editingRoom ? (
            <div className="space-y-2 pt-1 border-t border-border-subtle">
              <input
                type="text"
                value={roomTitleDraft}
                aria-label="Room title"
                onChange={(e) => setRoomTitleDraft(e.target.value)}
                className="w-full rounded border border-border-subtle bg-surface-0 px-2 py-1 text-[11px] text-fg-editor focus:outline-none focus:border-border-emphasis"
              />
              <div className="flex flex-wrap gap-1">
                {personas
                  .filter((p) => p.role_tier !== 'boss' && p.id !== 'boss')
                  .map((p) => {
                  const selected = roomMembersDraft.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setRoomMembersDraft((prev) =>
                          selected ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                        )
                      }
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] border cursor-pointer ${
                        selected
                          ? 'border-workbench-accent bg-workbench-accent/15 text-fg-editor'
                          : 'border-border-subtle bg-surface-2 text-fg-muted'
                      }`}
                    >
                      @{p.id}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-[10.5px] text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={roomHandoffDraft}
                  onChange={(e) => setRoomHandoffDraft(e.target.checked)}
                />
                <span>Allow bot-to-bot @mentions (max 3 hops)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={savingRoom || !roomTitleDraft.trim() || roomMembersDraft.length === 0}
                  onClick={async () => {
                    setSavingRoom(true);
                    try {
                      await daemonClient.personas.updatePersonaRoom({
                        room_id: activeRoom.id,
                        title: roomTitleDraft.trim(),
                        member_persona_ids: roomMembersDraft,
                        allow_bot_handoff: roomHandoffDraft,
                      });
                      setEditingRoom(false);
                      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                      await refreshGov();
                    } finally {
                      setSavingRoom(false);
                    }
                  }}
                  className="rounded bg-workbench-accent px-2.5 py-1 text-[10.5px] font-medium text-on-accent disabled:opacity-40 cursor-pointer"
                >
                  Save Room
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRoom(false)}
                  className="rounded border border-border-subtle px-2 py-1 text-[10.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {(activeRoom.member_persona_ids ?? []).map((pid: string) => {
                const member = personas.find((p) => p.id === pid);
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => navigate(buildBossRoomRoute({ personaId: pid }))}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
                  >
                    <BotAvatar botId={pid} config={member?.avatar} size={14} rounded="full" />
                    <span className="font-mono">@{pid}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activePersona && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <BotAvatar
              botId={activePersona.id}
              config={activePersona.avatar}
              isBoss={isBoss}
              size={28}
              badge={!activePersona.enabled ? 'paused' : null}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold text-fg-editor">{activePersona.name}</span>
                {isBoss && (
                  <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[8.5px] uppercase tracking-wider text-emerald-600 dark:bg-amber-400/15 dark:text-amber-300">
                    Boss
                  </span>
                )}
              </div>
              <div className="truncate text-[10px] text-fg-muted">
                {isBoss
                  ? `Chief of Staff · ${Math.max(0, personas.length - 1)} Bots`
                  : `@${activePersona.id} · ${activePersona.default_workbench}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={isBoss ? 'Boss Settings' : 'Bot Settings'}
            aria-label={isBoss ? 'Open Boss Settings' : 'Open Bot Settings'}
            className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0"
          >
            <Settings className="size-3.5" />
          </button>
        </div>
      )}

      <div className="space-y-2">
        <HeaderBar
          title={
            activeRoom
              ? `Room Triage (${botItems.length})`
              : isBoss
                ? `Boss Command (${botItems.length})`
                : `Bot Activity (${botItems.length})`
          }
          subtitle={
            isBoss || activeRoom
              ? `${needsYouItems.length} NEEDS YOU · ${upNextItems.length} UP NEXT`
              : 'NEEDS YOU & TRIAGE'
          }
          loading={loading}
          onRefresh={onRefresh}
        />
        {isBoss && nonQuestionNeedsYou.length > 1 && (
          <button
            type="button"
            disabled={loading}
            onClick={async () => {
              for (const item of nonQuestionNeedsYou) {
                await Promise.resolve(onResolveBotItem(item.id, 'accept'));
              }
            }}
            className="w-full rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[10.5px] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer transition disabled:opacity-50"
          >
            Approve all non-question items ({nonQuestionNeedsYou.length})
          </button>
        )}
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading bot triage…</p></Card>
        ) : botItems.length === 0 ? (
          <Card><p className="text-[11px] text-fg-muted">No pending bot items or approvals.</p></Card>
        ) : (
          <div className="space-y-1.5">
            {botItems.slice(0, 12).map((item) => (
              <div
                key={item.id}
                role="group"
                aria-label={`Bot activity: ${item.title || item.summary || item.id}`}
                tabIndex={0}
                onKeyDown={openMenuFromKeyboard}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  contextMenuService.open(event.clientX, event.clientY, [
                    {
                      id: 'open-bot', label: 'Open Bot', isVisible: () => Boolean(item.persona_id),
                      execute: () => { if (item.persona_id) navigate(buildBossRoomRoute({ personaId: item.persona_id })); },
                    },
                    { id: 'copy-item-id', label: 'Copy Activity ID', separatorBefore: true, execute: copyValue(item.id) },
                  ], item, event.currentTarget);
                }}
                className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="font-medium text-fg-editor line-clamp-2 min-w-0 flex-1">{item.title || item.id}</div>
                  <span className={`shrink-0 rounded px-1 py-0.5 font-mono text-[9px] uppercase tracking-wider ${
                    item.bucket === 'needs_you'
                      ? 'bg-task-blocked/15 text-task-blocked'
                      : 'bg-surface-2 text-fg-muted'
                  }`}>
                    {item.bucket === 'needs_you' ? 'Gate' : 'Up Next'}
                  </span>
                </div>
                {item.persona_id && (
                  <div className="text-[10px] font-mono text-fg-muted">
                    from @{item.persona_id}
                  </div>
                )}
                {item.summary && (
                  <p className="text-[10.5px] text-fg-muted line-clamp-3">{item.summary}</p>
                )}
                {item.ask_questions?.[0] ? (
                  <div className="space-y-1">
                    <div className="text-[10.5px] text-fg-muted">{item.ask_questions[0].prompt}</div>
                    <div className="flex flex-wrap gap-1">
                      {(item.ask_questions[0].options || []).map((opt: any) => (
                        <button
                          key={opt.id || opt.label}
                          type="button"
                          disabled={loading}
                          onClick={() => onResolveBotItem(item.id, 'answer', [opt.id || opt.label])}
                          className="rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-2 cursor-pointer"
                        >
                          {opt.label || opt.id}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onResolveBotItem(item.id, item.bucket === 'up_next' ? 'start' : 'accept')}
                      className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                      title={item.bucket === 'up_next' ? 'Start' : 'Approve'}
                    >
                      <Check className="size-3" />
                      {item.bucket === 'up_next' ? 'Start' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onResolveBotItem(item.id, 'dismiss')}
                      className="rounded bg-surface-2 p-1 text-fg-muted hover:text-fg-editor cursor-pointer"
                      title="Dismiss"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {activePersona && (
        <div className="space-y-1.5 pt-2 border-t border-border-subtle">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            <Brain className="size-3" />
            <span>Bot Memory ({personaFacts.length})</span>
          </div>
          {personaFacts.length === 0 ? (
            <p className="text-[11px] text-fg-subtle">No persona-scoped memories recorded yet.</p>
          ) : (
            <div className="space-y-1">
              {personaFacts.slice(0, 8).map((fact) => (
                <div key={fact.id} className="rounded border border-border-subtle bg-surface-1 px-2 py-1.5 text-[10.5px] text-fg-editor">
                  <span className="font-medium">{fact.subject}</span> {fact.predicate} {fact.object}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
