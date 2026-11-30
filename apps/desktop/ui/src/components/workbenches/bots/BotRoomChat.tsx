import { useState } from 'react';
import { Send, Square, Edit3 } from 'lucide-react';

export interface BotRoomChatProps {
  mode: 'persona' | 'room';
  target: any | null;
  messages: any[];
  onSend: (text: string) => Promise<void>;
  onStopRoom?: (roomId: string) => Promise<void>;
  onEditPersona?: () => void;
}

export function BotRoomChat({
  mode,
  target,
  messages,
  onSend,
  onStopRoom,
  onEditPersona,
}: BotRoomChatProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  if (!target) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-fg-muted">
        Select a Super-Bot or Group Room from the left rail, or create one from template.
      </div>
    );
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      setInput('');
      await onSend(text);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0">
      <header className="px-4 py-2 border-b border-border-subtle flex items-center justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-neutral-100 truncate">
            {mode === 'persona' ? `@${target.id} · ${target.name}` : `# ${target.title}`}
          </div>
          <div className="text-[11px] text-fg-muted truncate">
            {mode === 'persona'
              ? `${target.default_workbench} · ${target.enabled ? 'Active' : 'Paused'}`
              : `${(target.member_persona_ids ?? []).length} bots`}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {mode === 'persona' && onEditPersona && (
            <button
              type="button"
              onClick={onEditPersona}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-border-subtle text-xs text-neutral-300 hover:bg-white/5"
            >
              <Edit3 className="w-3 h-3" />
              Edit
            </button>
          )}
          {mode === 'room' && onStopRoom && (
            <button
              type="button"
              onClick={() => onStopRoom(target.id)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/60 border border-rose-800 text-xs text-rose-300 hover:bg-rose-900/60"
            >
              <Square className="w-3 h-3" />
              Stop Room
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {messages.map((m, idx) => (
          <div
            key={m.id ?? idx}
            className={`p-3 rounded-lg border border-border-subtle text-xs ${
              m.sender_kind === 'owner' ? 'bg-white/[0.06] ml-8' : 'bg-white/[0.02] mr-8'
            }`}
          >
            <div className="text-[10px] font-semibold uppercase tracking-wider text-fg-muted mb-1">
              {m.sender ?? m.sender_kind}
            </div>
            <div className="text-neutral-200 whitespace-pre-wrap">{m.content}</div>
          </div>
        ))}
        {messages.length === 0 && (
          <p className="text-xs text-fg-muted text-center mt-8">
            {mode === 'persona'
              ? 'Send a task to dispatch through FastPath & Measured OI.'
              : 'Tag @bot_id in this room to coordinate multiple Super-Bots.'}
          </p>
        )}
      </div>

      <form onSubmit={handleSend} className="p-3 border-t border-border-subtle flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === 'persona'
              ? `Ask @${target.id}...`
              : 'Message room (use @bot_id to mention)...'
          }
          className="flex-1 px-3 py-2 rounded bg-white/5 border border-border-subtle text-xs text-neutral-100 focus:outline-none focus:border-neutral-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-3 py-2 rounded bg-neutral-100 text-neutral-950 text-xs font-medium hover:bg-white disabled:opacity-40 flex items-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
