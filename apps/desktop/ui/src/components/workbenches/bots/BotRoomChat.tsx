import { useState } from 'react';
import { Send, Square, Edit3, Trash2, Check, X } from 'lucide-react';

export interface BotRoomChatProps {
  mode: 'persona' | 'room';
  target: any | null;
  messages: any[];
  activeWorkspaceName?: string;
  onSend: (text: string) => Promise<void>;
  onStopRoom?: (roomId: string) => Promise<void>;
  onDeleteRoom?: (roomId: string) => Promise<void>;
  onEditPersona?: () => void;
  onDeletePersona?: () => Promise<void>;
  onResolveItem?: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
}

export function BotRoomChat({
  mode,
  target,
  messages,
  activeWorkspaceName,
  onSend,
  onStopRoom,
  onDeleteRoom,
  onEditPersona,
  onDeletePersona,
  onResolveItem,
}: BotRoomChatProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  if (!target) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 px-6 text-center text-xs text-fg-muted">
        <div className="font-medium text-fg-editor">Choose a Bot or Room</div>
        <div>Select one from the navigator, or use <span className="font-medium text-fg-editor">New Bot</span> to create one.</div>
      </div>
    );
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await onSend(text);
      setInput('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0">
      <header className="px-4 py-2 border-b border-border-subtle flex items-center justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-fg-editor truncate">
            {mode === 'persona' ? `@${target.id} · ${target.name}` : `# ${target.title}`}
          </div>
          <div className="text-[11px] text-fg-muted truncate flex items-center gap-1.5">
            <span>
              {mode === 'persona'
                ? `${target.default_workbench} · ${target.enabled ? 'Active' : 'Paused'}`
                : `${(target.member_persona_ids ?? []).length} bots`}
            </span>
            {mode === 'persona' && activeWorkspaceName && (
              <span className="px-1.5 py-0.2 rounded bg-surface-2 border border-border-subtle font-mono text-[10px] text-fg-editor">
                {activeWorkspaceName}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {mode === 'persona' && onEditPersona && (
            <button
              type="button"
              onClick={onEditPersona}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-border-subtle text-xs text-fg-editor hover:bg-surface-2 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" />
              Edit
            </button>
          )}
          {mode === 'persona' && onDeletePersona && (
            <button
              type="button"
              onClick={() => void onDeletePersona()}
              title="Delete Bot"
              className="flex items-center gap-1 px-2 py-1 rounded border border-border-subtle text-xs text-task-failed hover:bg-task-failed/15 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
          {mode === 'room' && onStopRoom && (
            <button
              type="button"
              onClick={() => void onStopRoom(target.id)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-task-failed/15 border border-task-failed/50 text-xs text-task-failed hover:bg-task-failed/25 cursor-pointer"
            >
              <Square className="w-3 h-3" />
              Stop Room
            </button>
          )}
          {mode === 'room' && onDeleteRoom && (
            <button
              type="button"
              onClick={() => void onDeleteRoom(target.id)}
              title="Delete Room"
              className="flex items-center gap-1 px-2 py-1 rounded border border-border-subtle text-xs text-task-failed hover:bg-task-failed/15 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {messages.map((m, idx) => {
          const item = m.item;
          const needsDecision = Boolean(item && item.bucket === 'needs_you' && !item.resolved_at && onResolveItem);
          const askQuestion = item?.ask_questions?.[0];
          const isResolving = item && resolvingId === item.id;
          return (
            <div
              key={m.id ?? idx}
              className={`p-3 rounded-lg border border-border-subtle text-xs ${
                m.sender_kind === 'owner' ? 'bg-surface-2 ml-8' : 'bg-surface-1 mr-8'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-fg-muted mb-1">
                <span>{m.sender ?? m.sender_kind}</span>
                {item?.bucket && (
                  <span className="font-mono text-[9.5px] px-1.5 py-0.2 rounded bg-surface-2 border border-border-subtle text-fg-muted">
                    {item.bucket}
                  </span>
                )}
              </div>
              <div className="text-fg-editor whitespace-pre-wrap">{m.content}</div>
              {needsDecision && item && (
                <div className="mt-2.5 pt-2 border-t border-border-subtle space-y-2">
                  {askQuestion ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium text-fg-editor">{askQuestion.prompt}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {askQuestion.options.map((opt: any) => (
                          <button
                            key={opt.id || opt.label}
                            type="button"
                            disabled={isResolving}
                            onClick={async () => {
                              setResolvingId(item.id);
                              try {
                                await onResolveItem!(item.id, 'answer', [opt.id || opt.label]);
                              } finally {
                                setResolvingId(null);
                              }
                            }}
                            className="px-2 py-1 rounded border border-border-subtle bg-surface-2 hover:bg-surface-3 text-[11px] text-fg-editor disabled:opacity-40 cursor-pointer"
                          >
                            {opt.label || opt.id}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isResolving}
                        onClick={async () => {
                          setResolvingId(item.id);
                          try {
                            await onResolveItem!(item.id, 'accept');
                          } finally {
                            setResolvingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-task-done/15 border border-task-done/40 text-[11px] text-task-done hover:bg-task-done/25 disabled:opacity-40 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isResolving}
                        onClick={async () => {
                          setResolvingId(item.id);
                          try {
                            await onResolveItem!(item.id, 'dismiss');
                          } finally {
                            setResolvingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-task-failed/15 border border-task-failed/40 text-[11px] text-task-failed hover:bg-task-failed/25 disabled:opacity-40 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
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
          className="flex-1 px-3 py-2 rounded bg-surface-2 border border-border-subtle text-xs text-fg-editor placeholder-fg-subtle focus:outline-none focus:border-border-emphasis"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-3 py-2 rounded bg-surface-2 text-fg-editor text-xs font-medium hover:bg-surface-3 disabled:opacity-40 flex items-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
}
