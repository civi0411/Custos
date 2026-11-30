import { Bot, Hash, Plus, Power } from 'lucide-react';

export interface BotRosterProps {
  personas: any[];
  rooms: any[];
  selectedType: 'persona' | 'room';
  selectedId: string | null;
  onSelectPersona: (id: string) => void;
  onSelectRoom: (id: string) => void;
  onToggleEnabled: (id: string, enabled: boolean) => void;
  onNewBot: () => void;
  onNewRoom: () => void;
}

export function BotRoster({
  personas,
  rooms,
  selectedType,
  selectedId,
  onSelectPersona,
  onSelectRoom,
  onToggleEnabled,
  onNewBot,
  onNewRoom,
}: BotRosterProps) {
  return (
    <aside className="w-60 shrink-0 border-r border-zinc-800 bg-zinc-950 flex flex-col h-full">
      <div className="p-3 border-b border-zinc-800 flex flex-col gap-2">
        <button
          type="button"
          onClick={onNewBot}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          New Super-Bot
        </button>
        <button
          type="button"
          onClick={onNewRoom}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-zinc-700 text-zinc-200 text-xs hover:bg-zinc-900 transition-colors"
        >
          <Hash className="w-3.5 h-3.5" />
          New Group Room
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        <div>
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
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
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Bot className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate">{p.name}</span>
                  </div>
                  <button
                    type="button"
                    title={p.enabled ? 'Pause bot' : 'Enable bot'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleEnabled(p.id, !p.enabled);
                    }}
                    className={`p-1 rounded ${
                      p.enabled ? 'text-emerald-400 hover:bg-zinc-700' : 'text-zinc-600 hover:bg-zinc-700'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            {personas.length === 0 && (
              <p className="px-2 py-2 text-xs text-zinc-600">No bots yet. Create from template.</p>
            )}
          </div>
        </div>

        <div>
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Group Rooms ({rooms.length})
          </div>
          <div className="space-y-0.5 mt-1">
            {rooms.map((r) => {
              const active = selectedType === 'room' && selectedId === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => onSelectRoom(r.id)}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer text-xs ${
                    active
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                  <span className="truncate">{r.title}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
