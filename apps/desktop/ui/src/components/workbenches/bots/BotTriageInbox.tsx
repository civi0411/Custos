import { Check, Play, X } from 'lucide-react';

export interface BotTriageInboxProps {
  items: any[];
  onResolve: (itemId: string, decision: string) => Promise<void>;
}

export function BotTriageInbox({ items, onResolve }: BotTriageInboxProps) {
  const needsYou = items.filter((i) => i.bucket === 'needs_you');
  const upNext = items.filter((i) => i.bucket === 'up_next');
  const handled = items.filter((i) => i.bucket === 'handled').slice(0, 8);

  return (
    <aside className="w-72 shrink-0 border-l border-border-subtle flex flex-col h-full overflow-y-auto p-3 space-y-4">
      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 mb-2">
          Needs You ({needsYou.length})
        </h3>
        <div className="space-y-2">
          {needsYou.map((item) => (
            <div key={item.id} className="p-2.5 rounded border border-amber-500/30 bg-white/[0.03] text-xs">
              <div className="font-medium text-neutral-100">{item.title}</div>
              <div className="text-[11px] text-fg-muted mt-1 line-clamp-3">{item.summary}</div>
              <div className="flex gap-1.5 mt-2">
                <button
                  type="button"
                  onClick={() => onResolve(item.id, 'accept')}
                  className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px]"
                >
                  <Check className="w-3 h-3" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onResolve(item.id, 'reject')}
                  className="flex-1 flex items-center justify-center gap-1 py-1 rounded border border-border-subtle hover:bg-white/5 text-neutral-300 text-[11px]"
                >
                  <X className="w-3 h-3" />
                  Reject
                </button>
              </div>
            </div>
          ))}
          {needsYou.length === 0 && <p className="text-xs text-fg-muted">All clear.</p>}
        </div>
      </section>

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 mb-2">
          Up Next ({upNext.length})
        </h3>
        <div className="space-y-2">
          {upNext.map((item) => (
            <div key={item.id} className="p-2.5 rounded border border-border-subtle bg-white/[0.02] text-xs">
              <div className="font-medium text-neutral-100">{item.title}</div>
              <div className="text-[11px] text-fg-muted mt-1 line-clamp-2">{item.summary}</div>
              <div className="flex gap-1.5 mt-2">
                <button
                  type="button"
                  onClick={() => onResolve(item.id, 'start')}
                  className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]"
                >
                  <Play className="w-3 h-3" />
                  Start
                </button>
                <button
                  type="button"
                  onClick={() => onResolve(item.id, 'dismiss')}
                  className="px-2 py-1 rounded border border-border-subtle hover:bg-white/5 text-neutral-400 text-[11px]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
          {upNext.length === 0 && <p className="text-xs text-fg-muted">No findings queued.</p>}
        </div>
      </section>

      {handled.length > 0 && (
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted mb-2">
            Handled ({handled.length})
          </h3>
          <div className="space-y-1.5">
            {handled.map((item) => (
              <div key={item.id} className="p-2 rounded border border-border-subtle bg-white/[0.01] text-xs">
                <div className="text-neutral-300 truncate">{item.title}</div>
                <div className="text-[10px] text-fg-muted truncate">{item.kind}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}
