import { useState } from 'react';
import { Bot, Hash, Plus, Power, Trash2 } from 'lucide-react';

export interface BotRosterProps {
  personas: any[];
  rooms: any[];
  selectedType: 'persona' | 'room';
  selectedId: string | null;
  onSelectPersona: (id: string) => void;
  onSelectRoom: (id: string) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onDeletePersona: (id: string) => void;
  onDeleteRoom: (id: string) => void;
  onNewBot: () => void;
  onCreateRoom: (title: string) => Promise<void>;
}

export function BotRoster({
  personas,
  rooms,
  selectedType,
  selectedId,
  onSelectPersona,
  onSelectRoom,
  onToggleEnabled,
  onDeletePersona,
  onDeleteRoom,
  onNewBot,
  onCreateRoom,
}: BotRosterProps) {
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');

  const handleRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = roomTitle.trim();
    if (!title) return;
    setRoomTitle('');
    setCreatingRoom(false);
    await onCreateRoom(title);
  };

  return (
    <aside className="w-56 shrink-0 border-r border-border-subtle flex flex-col h-full">
      <div className="p-2.5 border-b border-border-subtle flex gap-1.5">
        <button
          type="button"
          onClick={onNewBot}
          className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-neutral-100 text-neutral-950 text-xs font-medium hover:bg-white transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          New Bot
        </button>
        <button
          type="button"
          onClick={() => setCreatingRoom((v) => !v)}
          className="flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-border-subtle text-neutral-300 text-xs hover:bg-white/5 transition-colors"
          title="New Group Room"
        >
          <Hash className="w-3.5 h-3.5" />
          Room
        </button>
      </div>

      {creatingRoom && (
        <form onSubmit={handleRoomSubmit} className="p-2 border-b border-border-subtle flex gap-1">
          <input
            autoFocus
            value={roomTitle}
            onChange={(e) => setRoomTitle(e.target.value)}
            placeholder="Room name..."
            className="flex-1 min-w-0 px-2 py-1 rounded bg-white/5 border border-border-subtle text-xs text-neutral-100 focus:outline-none"
          />
          <button
            type="submit"
            className="px-2 py-1 rounded bg-neutral-200 text-neutral-950 text-xs font-medium"
          >
            Add
          </button>
        </form>
      )}

      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        <div>
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            Super-Bots ({personas.length})
          </div>
          <div className="space-y-0.5 mt-1">
            {personas.map((p) => {
              const active = selectedType === 'persona' && selectedId === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => onSelectPersona(p.id)}
                  className={`group flex items-center justify-between px-2 py-1.5 rounded cursor-pointer text-xs ${
                    active
                      ? 'bg-white/10 text-neutral-100'
                      : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Bot className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      title={p.enabled ? 'Pause bot' : 'Enable bot'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleEnabled(p.id, !p.enabled);
                      }}
                      className={`p-1 rounded ${
                        p.enabled ? 'text-emerald-400 hover:bg-white/10' : 'text-neutral-600 hover:bg-white/10'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete bot"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePersona(p.id);
                      }}
                      className="p-1 rounded opacity-0 group-hover:opacity-100 text-neutral-500 hover:text-rose-400 hover:bg-white/10"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
            {personas.length === 0 && (
              <p className="px-2 py-2 text-xs text-fg-muted">No bots yet.</p>
            )}
          </div>
        </div>

        <div>
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            Group Rooms ({rooms.length})
          </div>
          <div className="space-y-0.5 mt-1">
            {rooms.map((r) => {
              const active = selectedType === 'room' && selectedId === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => onSelectRoom(r.id)}
                  className={`group flex items-center justify-between px-2 py-1.5 rounded cursor-pointer text-xs ${
                    active
                      ? 'bg-white/10 text-neutral-100'
                      : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Hash className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                    <span className="truncate">{r.title}</span>
                  </div>
                  <button
                    type="button"
                    title="Delete room"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRoom(r.id);
                    }}
                    className="p-1 rounded opacity-0 group-hover:opacity-100 text-neutral-500 hover:text-rose-400 hover:bg-white/10"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
