import React, { useCallback, useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Hash, MessageSquare, Plus } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { useAppContext } from '@/context/AppContext';

interface SidebarBotsSectionProps {
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
}

export const SidebarBotsSection: React.FC<SidebarBotsSectionProps> = ({ onOpenTab }) => {
  const { resourceTabs } = useAppContext();
  const [collapsed, setCollapsed] = useState(true);
  const [personas, setPersonas] = useState<Array<{ id: string; name: string; enabled?: boolean }>>([]);
  const [rooms, setRooms] = useState<Array<{ id: string; title: string }>>([]);
  const [needsYouCount, setNeedsYouCount] = useState(0);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const load = useCallback(async () => {
    try {
      const [pRes, rRes, iRes] = await Promise.all([
        daemonClient.personas.listPersonas(),
        daemonClient.personas.listPersonaRooms(),
        daemonClient.personas.listPersonaItems(undefined, 'needs_you'),
      ]);
      setPersonas(pRes?.personas || []);
      setRooms(rRes?.rooms || []);
      setNeedsYouCount(iRes?.items?.length || 0);
    } catch {
      // Daemon may still be starting; keep last known list
    }
  }, []);

  useEffect(() => {
    void load();
    const onMutated = () => { void load(); };
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'persona_item_updated' || ev.type === 'persona_room_message_added') {
        void load();
      }
    });
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => {
      unsub();
      window.removeEventListener('custos:workspace-mutated', onMutated);
    };
  }, [load]);

  const totalCount = personas.length + rooms.length;
  const activeTab = resourceTabs.tabs.find((tab) => tab.id === resourceTabs.activeTabId);

  useEffect(() => {
    if (activeTab?.type === 'bots') setCollapsed(false);
  }, [activeTab?.id, activeTab?.type]);

  const handleCreateRoom = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = roomTitle.trim();
    if (!title || isCreatingRoom) return;
    setIsCreatingRoom(true);
    setRoomError(null);
    try {
      const members =
        selectedMembers.length > 0
          ? selectedMembers
          : personas.filter((p) => p.enabled !== false).map((persona) => persona.id);
      const result = await daemonClient.personas.createPersonaRoom(title, members);
      setRoomTitle('');
      setSelectedMembers([]);
      setCreatingRoom(false);
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      if (result?.room?.id) onOpenTab?.('bots', `custos://bots?room=${encodeURIComponent(result.room.id)}`, title);
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsCreatingRoom(false);
    }
  };

  return (
    <div className="shrink-0 border-b border-border-subtle">
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button
          type="button"
          onClick={() => onOpenTab?.('bots', 'custos://bots', 'Super-Bots')}
          disabled={!onOpenTab}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-[11px] font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50 cursor-pointer"
          title="Open Bots and Rooms"
          aria-label="Open Bots and Rooms"
        >
          <Bot className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate">Bots &amp; Rooms</span>
          {totalCount > 0 && <span className="ml-auto font-mono text-[9.5px] text-fg-subtle">{totalCount}</span>}
          {needsYouCount > 0 && (
            <span className="ml-1 rounded-full bg-task-blocked/20 px-1.5 py-0.2 font-mono text-[9px] text-task-blocked">
              {needsYouCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="rounded p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          title={collapsed ? 'Show Bots and Rooms' : 'Collapse Bots and Rooms'}
          aria-label={collapsed ? 'Show Bots and Rooms' : 'Collapse Bots and Rooms'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => onOpenTab?.('bots', 'custos://bots?new=1', 'Super-Bots')}
          disabled={!onOpenTab}
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:opacity-50 cursor-pointer"
          title="Create a Bot"
          aria-label="Create a Bot"
        >
          <Plus className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCreatingRoom((value) => {
              const next = !value;
              if (next) setSelectedMembers(personas.filter((p) => p.enabled !== false).map((p) => p.id));
              return next;
            });
            setRoomError(null);
          }}
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          title="Create a group room"
          aria-label="Create a group room"
          aria-expanded={creatingRoom}
        >
          <Hash className="size-3.5" />
        </button>
      </div>

      {creatingRoom && (
        <form onSubmit={(event) => void handleCreateRoom(event)} className="px-2 pb-2 space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={roomTitle}
              onChange={(event) => setRoomTitle(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Escape') setCreatingRoom(false); }}
              placeholder="Group room name"
              aria-label="Group room name"
              className="min-w-0 flex-1 rounded-md border border-border-subtle bg-surface-2/60 px-2 py-1.5 text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
            />
            <button
              type="submit"
              disabled={!roomTitle.trim() || isCreatingRoom}
              className="rounded-md border border-border-subtle px-2 py-1.5 text-[10.5px] text-fg-editor hover:bg-surface-2 disabled:opacity-40"
            >
              {isCreatingRoom ? 'Creating…' : 'Create'}
            </button>
          </div>
          {personas.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {personas.map((p) => {
                const checked = selectedMembers.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setSelectedMembers((prev) =>
                        prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] border transition cursor-pointer ${
                      checked
                        ? 'bg-workbench-accent/15 border-workbench-accent/40 text-fg-editor'
                        : 'bg-surface-2/40 border-border-subtle text-fg-muted'
                    }`}
                  >
                    @{p.id}
                  </button>
                );
              })}
            </div>
          )}
        </form>
      )}
      {roomError && <p role="alert" className="px-3 pb-2 text-[10px] text-task-failed">{roomError}</p>}

      {!collapsed && (
        <div className="max-h-40 overflow-y-auto px-2 pb-2 space-y-0.5 no-scrollbar">
          {personas.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenTab?.('bots', `custos://bots?persona=${encodeURIComponent(p.id)}`, p.name)}
              onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: rect.left, clientY: rect.bottom }));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                contextMenuService.open(e.clientX, e.clientY, [
                  {
                    id: 'open',
                    label: 'Open Bot Chat',
                    execute: () => onOpenTab?.('bots', `custos://bots?persona=${encodeURIComponent(p.id)}`, p.name),
                  },
                  {
                    id: 'toggle',
                    label: p.enabled ? 'Pause Bot' : 'Enable Bot',
                    execute: () => daemonClient.personas.setPersonaEnabled(p.id, !p.enabled).then(() => {
                        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                        return load();
                      }),
                  },
                  {
                    id: 'delete',
                    label: 'Delete Bot',
                    danger: true,
                    separatorBefore: true,
                    execute: () => {
                      return daemonClient.personas.deletePersona(p.id).then(() => {
                        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                        return load();
                      });
                    },
                  },
                ], p, e.currentTarget);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              title={`Open ${p.name}`}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Bot className="size-3.5 shrink-0 text-workbench-accent" />
                <span className="truncate">{p.name}</span>
              </span>
              <span
                className={`size-1.5 shrink-0 rounded-full ${p.enabled ? 'bg-task-active' : 'bg-fg-subtle/40'}`}
                title={p.enabled ? 'Enabled' : 'Disabled'}
              />
            </button>
          ))}
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => onOpenTab?.('bots', `custos://bots?room=${encodeURIComponent(room.id)}`, room.title)}
              onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                contextMenuService.open(rect.left, rect.bottom, [
                  { id: 'open-room', label: 'Open Room', execute: () => onOpenTab?.('bots', `custos://bots?room=${encodeURIComponent(room.id)}`, room.title) },
                  { id: 'copy-room-id', label: 'Copy Room ID', separatorBefore: true, execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(room.id);
                  } },
                  { id: 'delete-room', label: 'Delete Room', danger: true, separatorBefore: true, execute: () =>
                    daemonClient.personas.deletePersonaRoom(room.id).then(() => {
                      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                      return load();
                    }),
                  },
                ], room, event.currentTarget);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                contextMenuService.open(event.clientX, event.clientY, [
                  { id: 'open-room', label: 'Open Room', execute: () => onOpenTab?.('bots', `custos://bots?room=${encodeURIComponent(room.id)}`, room.title) },
                  { id: 'copy-room-id', label: 'Copy Room ID', separatorBefore: true, execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(room.id);
                  } },
                  { id: 'delete-room', label: 'Delete Room', danger: true, separatorBefore: true, execute: () =>
                    daemonClient.personas.deletePersonaRoom(room.id).then(() => {
                      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                      return load();
                    }),
                  },
                ], room, event.currentTarget);
              }}
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              title={`Open room ${room.title}`}
            >
              <MessageSquare className="size-3.5 shrink-0 text-task-done" />
              <span className="truncate">{room.title}</span>
              <Hash className="ml-auto size-3 shrink-0 text-fg-subtle" />
            </button>
          ))}
          {totalCount === 0 && (
            <p className="px-2 py-1 text-[10.5px] text-fg-muted">No bots or rooms yet. Use + to create a bot.</p>
          )}
        </div>
      )}
    </div>
  );
};
