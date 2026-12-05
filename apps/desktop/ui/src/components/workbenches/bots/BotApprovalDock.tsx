import React, { useMemo, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { SecuritySurface } from '@/components/common/SecuritySurface';

export interface BotApprovalDockProps {
  pendingItems: any[];
  isBoss: boolean;
  onResolveItem: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
  onJumpToBot?: (personaId: string) => void;
}

const RISK_BADGE: Record<string, string> = {
  low: 'bg-surface-2 text-fg-muted border-border-subtle',
  medium: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  high: 'bg-task-failed/15 text-task-failed border-task-failed/35',
  critical: 'bg-task-failed/25 text-task-failed border-task-failed/50',
};

export const BotApprovalDock: React.FC<BotApprovalDockProps> = ({
  pendingItems,
  isBoss,
  onResolveItem,
  onJumpToBot,
}) => {
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [batching, setBatching] = useState(false);
  // Keyed by `${itemId}:${questionId}` -> selected option IDs
  const [answers, setAnswers] = useState<Record<string, string[]>>({});

  const safeBatchItems = useMemo(
    () =>
      pendingItems.filter((item) => {
        const hasQuestions = Array.isArray(item.ask_questions) && item.ask_questions.length > 0;
        const risk = String(item.payload_json?.risk_level || 'low').toLowerCase();
        return !hasQuestions && risk !== 'high' && risk !== 'critical';
      }),
    [pendingItems],
  );

  if (pendingItems.length === 0) return null;

  const resolveSequential = async () => {
    if (batching || safeBatchItems.length === 0) return;
    setBatching(true);
    try {
      for (const item of safeBatchItems) {
        await onResolveItem(item.id, 'accept');
      }
    } finally {
      setBatching(false);
    }
  };

  const clearItemAnswers = (itemId: string) => {
    setAnswers((prev) => {
      const next: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(`${itemId}:`)) next[k] = v;
      }
      return next;
    });
  };

  return (
    <div className="border-t border-border-subtle bg-surface-1/85 px-4 py-2.5 max-h-64 overflow-y-auto">
      <SecuritySurface
        title={isBoss ? `Team Approval Queue (${pendingItems.length})` : `Needs Your Approval (${pendingItems.length})`}
        subtitle="Explicit owner confirmation required before governed mutations execute."
        pending={batching || resolvingId !== null}
      >
        <div className="space-y-2">
      {isBoss && safeBatchItems.length > 1 && (
        <div className="flex items-center justify-end pb-1">
          <button
            type="button"
            disabled={batching || resolvingId !== null}
            onClick={() => void resolveSequential()}
            className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[10.5px] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300 disabled:opacity-50 cursor-pointer transition"
          >
            {batching ? 'Approving…' : `Approve All Safe (${safeBatchItems.length})`}
          </button>
        </div>
      )}

      {pendingItems.map((item) => {
        const isResolving = resolvingId === item.id || batching;
        const questions: any[] = Array.isArray(item.ask_questions) ? item.ask_questions : [];
        const payload = item.payload_json && typeof item.payload_json === 'object' ? item.payload_json : {};
        const risk = String(payload.risk_level || '').toLowerCase();
        const target = typeof payload.target === 'string' ? payload.target : null;
        const preview = typeof payload.diff_preview === 'string' && payload.diff_preview
          ? payload.diff_preview
          : typeof payload.params_preview === 'string' && payload.params_preview
            ? payload.params_preview
            : null;
        const allQuestionsAnswered =
          questions.length > 0 &&
          questions.every((q) => (answers[`${item.id}:${q.id}`] ?? []).length > 0);

        return (
          <div
            key={item.id}
            className="rounded-lg border border-task-blocked/35 bg-surface-1 p-2.5 text-xs space-y-2"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="size-3.5 text-task-blocked shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-fg-editor">{item.title}</span>
                  {item.persona_id && (
                    <button
                      type="button"
                      onClick={() => onJumpToBot?.(item.persona_id)}
                      className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
                    >
                      @{item.persona_id}
                    </button>
                  )}
                  {risk && (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase ${RISK_BADGE[risk] || RISK_BADGE.medium}`}
                    >
                      {risk}
                    </span>
                  )}
                </div>
                {item.summary && <p className="mt-0.5 text-[11px] text-fg-muted line-clamp-3">{item.summary}</p>}
                {(target || preview) && (
                  <div className="mt-1.5 rounded border border-border-subtle bg-surface-0/70 px-2 py-1.5 font-mono text-[10.5px] text-fg-muted space-y-1">
                    {target && <div className="text-fg-editor truncate">Target: {target}</div>}
                    {preview && <pre className="max-h-20 overflow-auto whitespace-pre-wrap break-all">{preview}</pre>}
                  </div>
                )}
              </div>
            </div>

            {questions.length > 0 ? (
              <div className="space-y-2 pl-5">
                {questions.map((q: any) => {
                  const key = `${item.id}:${q.id}`;
                  const chosen = answers[key] ?? [];
                  return (
                    <div key={q.id} className="space-y-1">
                      <p className="text-[11px] font-medium text-fg-editor">{q.prompt}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(q.options ?? []).map((opt: any) => {
                          const val = opt.id || opt.label;
                          const selected = chosen.includes(val);
                          return (
                            <button
                              key={val}
                              type="button"
                              disabled={isResolving}
                              aria-pressed={selected}
                              onClick={async () => {
                                if (questions.length === 1 && !q.multi_select) {
                                  setResolvingId(item.id);
                                  try {
                                    await onResolveItem(item.id, 'answer', [val]);
                                    clearItemAnswers(item.id);
                                  } finally {
                                    setResolvingId(null);
                                  }
                                  return;
                                }
                                setAnswers((prev) => ({
                                  ...prev,
                                  [key]: q.multi_select
                                    ? selected
                                      ? chosen.filter((v) => v !== val)
                                      : [...chosen, val]
                                    : [val],
                                }));
                              }}
                              className={`px-2 py-1 rounded border text-[11px] cursor-pointer transition ${
                                selected
                                  ? 'border-workbench-accent bg-workbench-accent/15 text-fg-editor'
                                  : 'border-border-subtle bg-surface-2 hover:bg-surface-3 text-fg-editor'
                              }`}
                            >
                              {opt.label || opt.id}
                              {opt.recommended ? ' ★' : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {(questions.length > 1 || questions.some((q) => q.multi_select)) && (
                  <button
                    type="button"
                    disabled={isResolving || !allQuestionsAnswered}
                    onClick={async () => {
                      const combined = questions.flatMap((q) => answers[`${item.id}:${q.id}`] ?? []);
                      setResolvingId(item.id);
                      try {
                        await onResolveItem(item.id, 'answer', combined);
                        clearItemAnswers(item.id);
                      } finally {
                        setResolvingId(null);
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-workbench-accent text-on-accent text-[11px] font-medium disabled:opacity-40 cursor-pointer"
                  >
                    Submit Answers
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 pl-5">
                <button
                  type="button"
                  disabled={isResolving}
                  onClick={async () => {
                    setResolvingId(item.id);
                    try {
                      await onResolveItem(item.id, 'accept');
                    } finally {
                      setResolvingId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-task-done/15 border border-task-done/40 text-[11px] text-task-done hover:bg-task-done/25 disabled:opacity-40 cursor-pointer"
                >
                  <Check className="size-3" />
                  Approve
                </button>
                <button
                  type="button"
                  disabled={isResolving}
                  onClick={async () => {
                    setResolvingId(item.id);
                    try {
                      await onResolveItem(item.id, 'dismiss');
                    } finally {
                      setResolvingId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-task-failed/15 border border-task-failed/40 text-[11px] text-task-failed hover:bg-task-failed/25 disabled:opacity-40 cursor-pointer"
                >
                  <X className="size-3" />
                  Dismiss
                </button>
              </div>
            )}
          </div>
        );
      })}
        </div>
      </SecuritySurface>
    </div>
  );
};
