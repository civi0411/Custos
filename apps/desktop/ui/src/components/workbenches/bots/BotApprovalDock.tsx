import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, ShieldAlert, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { SecuritySurface } from '@/components/common/SecuritySurface';

import { emitAppEvent } from '@/lib/appEvents';
export interface BotApprovalDockProps {
  pendingItems: any[];
  isBoss: boolean;
  onResolveItem: (itemId: string, decision: string, selectedOptions?: string[]) => Promise<void>;
  onBatchResolved?: (result: any) => void | Promise<void>;
  onJumpToBot?: (personaId: string) => void;
}

const RISK_BADGE: Record<string, string> = {
  low: 'bg-surface-2 text-fg-muted border-border-subtle',
  medium: 'bg-task-blocked/15 text-task-blocked border-task-blocked/35',
  high: 'bg-task-failed/15 text-task-failed border-task-failed/35',
  critical: 'bg-task-failed/25 text-task-failed border-task-failed/50',
};

function isApprovalGateKind(item: any): boolean {
  const k = String(item?.kind || '').toLowerCase();
  if (Array.isArray(item?.ask_questions) && item.ask_questions.length > 0) return true;
  return k === 'permit_approval' || k === 'memory_proposal' || k === 'hook_permission';
}

function defaultBatchDecision(item: any, answers: Record<string, string[]>): {
  decision: string;
  selected_options?: string[];
  ready: boolean;
} {
  const questions: any[] = Array.isArray(item?.ask_questions) ? item.ask_questions : [];
  if (questions.length > 0) {
    const allAnswered = questions.every((q) => (answers[`${item.id}:${q.id}`] ?? []).length > 0);
    const combined = questions.flatMap((q) => answers[`${item.id}:${q.id}`] ?? []);
    return { decision: 'answer', selected_options: combined, ready: allAnswered };
  }
  if (isApprovalGateKind(item)) {
    return { decision: 'accept', ready: true };
  }
  const isStartable =
    item?.bucket === 'up_next' || String(item?.kind || '').toLowerCase() === 'look_around_finding';
  return { decision: isStartable ? 'start' : 'accept', ready: true };
}

export const BotApprovalDock: React.FC<BotApprovalDockProps> = ({
  pendingItems,
  isBoss,
  onResolveItem,
  onBatchResolved,
  onJumpToBot,
}) => {
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [batching, setBatching] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const safeBatchItems = useMemo(
    () =>
      pendingItems.filter((item) => {
        if (!isApprovalGateKind(item)) return false;
        const hasQuestions = Array.isArray(item.ask_questions) && item.ask_questions.length > 0;
        const risk = String(item.payload_json?.risk_level || 'low').toLowerCase();
        return !hasQuestions && risk !== 'high' && risk !== 'critical';
      }),
    [pendingItems],
  );

  // Pre-select safe approval items when 2+ items are waiting so 1-click Batch Resolve & Resume is ready
  const pendingKey = pendingItems.map((i) => i.id).join('|');
  useEffect(() => {
    setSelectedIds((prev) => {
      const next: Record<string, boolean> = {};
      for (const item of pendingItems) {
        if (prev[item.id] !== undefined) {
          next[item.id] = prev[item.id];
        } else {
          const isSafe = safeBatchItems.some((s) => s.id === item.id);
          next[item.id] = isSafe;
        }
      }
      return next;
    });
  }, [pendingKey, pendingItems, safeBatchItems]);

  if (pendingItems.length === 0) return null;

  const canBatchMode = pendingItems.length >= 2;
  const readyBatchPayloads = pendingItems
    .filter((item) => selectedIds[item.id])
    .map((item) => {
      const resolved = defaultBatchDecision(item, answers);
      return { item_id: item.id, ...resolved };
    })
    .filter((entry) => entry.ready);

  const runBatchResolve = async (
    resolutions: Array<{ item_id: string; decision: string; selected_options?: string[] }>,
  ) => {
    if (batching || resolutions.length === 0) return;
    setBatching(true);
    try {
      const res = await daemonClient.personas.batchResolvePersonaItems(resolutions);
      await onBatchResolved?.(res);
      emitAppEvent('custos:workspace-mutated');
    } finally {
      setBatching(false);
    }
  };

  const handleApproveAllSafe = async () => {
    await runBatchResolve(safeBatchItems.map((item) => ({ item_id: item.id, decision: 'accept' })));
  };

  const handleBatchResolveSelected = async () => {
    await runBatchResolve(
      readyBatchPayloads.map(({ item_id, decision, selected_options }) => ({
        item_id,
        decision,
        ...(selected_options && selected_options.length > 0 ? { selected_options } : {}),
      })),
    );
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
    <div className="border-t border-border-subtle bg-surface-1/85 px-4 py-2.5 max-h-72 overflow-y-auto">
      <SecuritySurface
        title={isBoss ? `Team Approval Queue (${pendingItems.length})` : `Needs Your Approval (${pendingItems.length})`}
        subtitle="Review and approve before these actions run."
        pending={batching || resolvingId !== null}
      >
        <div className="space-y-2">
          {canBatchMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <button
                type="button"
                disabled={batching || resolvingId !== null}
                onClick={() => {
                  const allSelected = pendingItems.every((i) => selectedIds[i.id]);
                  const next: Record<string, boolean> = {};
                  for (const item of pendingItems) next[item.id] = !allSelected;
                  setSelectedIds(next);
                }}
                className="text-[10.5px] font-mono text-fg-muted hover:text-fg-editor cursor-pointer"
              >
                {pendingItems.every((i) => selectedIds[i.id]) ? 'Clear selection' : `Select all (${pendingItems.length})`}
              </button>

              <div className="flex items-center gap-1.5">
                {safeBatchItems.length > 1 && (
                  <button
                    type="button"
                    disabled={batching || resolvingId !== null}
                    onClick={() => void handleApproveAllSafe()}
                    className="rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1 text-[10.5px] font-medium text-fg-editor hover:bg-surface-3 disabled:opacity-50 cursor-pointer transition"
                  >
                    Approve All Safe ({safeBatchItems.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={batching || resolvingId !== null || readyBatchPayloads.length === 0}
                  onClick={() => void handleBatchResolveSelected()}
                  className="inline-flex items-center gap-1 rounded-md border border-task-active/40 bg-task-active/15 px-2.5 py-1 text-[10.5px] font-medium text-task-active hover:bg-task-active/25 disabled:opacity-45 cursor-pointer transition"
                >
                  {batching ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  <span>Batch Resolve &amp; Resume ({readyBatchPayloads.length})</span>
                </button>
              </div>
            </div>
          )}

          {pendingItems.map((item) => {
            const isResolving = resolvingId === item.id || batching;
            const questions: any[] = Array.isArray(item.ask_questions) ? item.ask_questions : [];
            const payload = item.payload_json && typeof item.payload_json === 'object' ? item.payload_json : {};
            const risk = String(payload.risk_level || '').toLowerCase();
            const target = typeof payload.target === 'string' ? payload.target : null;
            const preview =
              typeof payload.diff_preview === 'string' && payload.diff_preview
                ? payload.diff_preview
                : typeof payload.params_preview === 'string' && payload.params_preview
                  ? payload.params_preview
                  : null;
            const allQuestionsAnswered =
              questions.length > 0 &&
              questions.every((q) => (answers[`${item.id}:${q.id}`] ?? []).length > 0);
            const checked = Boolean(selectedIds[item.id]);

            return (
              <div
                key={item.id}
                className="rounded-lg border border-task-blocked/35 bg-surface-1 p-2.5 text-xs space-y-2"
              >
                <div className="flex items-start gap-2">
                  {canBatchMode && (
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isResolving}
                      aria-label={`Select ${item.title} for batch resolution`}
                      onChange={(e) =>
                        setSelectedIds((prev) => ({ ...prev, [item.id]: e.target.checked }))
                      }
                      className="mt-0.5 size-3.5 rounded border-border-subtle accent-emerald-500 cursor-pointer shrink-0"
                    />
                  )}
                  <ShieldAlert className="size-3.5 text-task-blocked shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-fg-editor">{item.title}</span>
                      {item.persona_id && (
                        <button
                          type="button"
                          onClick={() => onJumpToBot?.(item.persona_id)}
                          className="inline-flex min-h-6 items-center rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                        >
                          @{item.persona_id}
                        </button>
                      )}
                      {risk && (
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${RISK_BADGE[risk] || RISK_BADGE.medium}`}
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
                                    if (!canBatchMode && questions.length === 1 && !q.multi_select) {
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
                                    setSelectedIds((prev) => ({ ...prev, [item.id]: true }));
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
                    {(canBatchMode || questions.length > 1 || questions.some((q) => q.multi_select)) && (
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
                ) : isApprovalGateKind(item) ? (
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
                ) : (
                  <div className="flex items-center gap-2 pl-5">
                    {(item.bucket === 'up_next' || String(item.kind || '').toLowerCase() === 'look_around_finding') && (
                      <button
                        type="button"
                        disabled={isResolving}
                        onClick={async () => {
                          setResolvingId(item.id);
                          try {
                            await onResolveItem(item.id, 'start');
                          } finally {
                            setResolvingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-task-active/15 border border-task-active/40 text-[11px] text-task-active hover:bg-task-active/25 disabled:opacity-40 cursor-pointer"
                      >
                        <Check className="size-3" />
                        Start Task
                      </button>
                    )}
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border-subtle bg-surface-2 text-[11px] text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer"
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
