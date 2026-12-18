import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { GitBranch, Loader2, Send, Sparkles, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { ConversationMarkdown } from '@/components/chat/ConversationMarkdown';
import type { CausalAnchorPayload } from '@/architecture/spatialSelection';
import { SPRING_POP } from '@/lib/motion';

export interface SubthreadPeekTarget {
  anchor: CausalAnchorPayload;
  sessionId?: string;
  workspaceRoot?: string;
  parentTurnId?: string;
  initialPrompt?: string;
}

interface SubthreadTurn {
  q: string;
  runId: string;
  answer: string;
  status: 'streaming' | 'done' | 'failed';
  error?: string;
}

interface SubthreadPeekDrawerProps {
  target: SubthreadPeekTarget | null;
  onClose: () => void;
  onResolved?: (summary: string) => void;
}

export const SubthreadPeekDrawer: React.FC<SubthreadPeekDrawerProps> = ({
  target,
  onClose,
  onResolved,
}) => {
  const { activeSessionId } = useAppContext();
  const [subthreadId, setSubthreadId] = useState<string | null>(null);
  const [mode, setMode] = useState<string>('virtual_peek');
  const [ctxTitle, setCtxTitle] = useState<string>('Isolated Subthread');
  const [ctxExcerpt, setCtxExcerpt] = useState<string>('');
  const [blameSummary, setBlameSummary] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string>('');
  const [turns, setTurns] = useState<SubthreadTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      watchAbortRef.current?.abort();
      watchAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    watchAbortRef.current?.abort();
    watchAbortRef.current = null;
    if (!target) {
      setSubthreadId(null);
      setTurns([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setError(null);
    setTurns([]);
    setPrompt(target.initialPrompt || '');
    void daemonClient.gateway
      .createReviewSubthread({
        workspaceRoot: target.workspaceRoot,
        sessionId: target.sessionId || activeSessionId || 'default',
        parentTurnId: target.parentTurnId,
        mode: 'virtual_peek',
        anchor: target.anchor as unknown as Record<string, unknown>,
      })
      .then(async (res) => {
        if (cancelled) return;
        setSubthreadId(res.subthread_id);
        setMode(res.mode);
        setCtxTitle(res.context?.title || target.anchor.kind);
        setCtxExcerpt(res.context?.excerpt || '');
        setBlameSummary(res.context?.blame_summary || null);
        try {
          const journal = await daemonClient.getSessionJournal(`subthread:${res.subthread_id}`);
          if (cancelled || !Array.isArray(journal) || journal.length === 0) return;
          const hydrated: SubthreadTurn[] = [];
          for (const entry of journal) {
            const role = String(entry.role || '').toLowerCase();
            if (role === 'user') {
              hydrated.push({
                q: entry.content || '',
                runId: entry.id || `hist-${hydrated.length}`,
                answer: '',
                status: 'done',
              });
            } else if (role === 'assistant' && hydrated.length > 0) {
              hydrated[hydrated.length - 1].answer = entry.content || '';
              hydrated[hydrated.length - 1].status = 'done';
            }
          }
          if (hydrated.length > 0) setTurns(hydrated);
        } catch {
          // Session journal may not exist yet for newly created subthreads.
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target, activeSessionId]);

  if (!target) return null;

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || !subthreadId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await daemonClient.gateway.askReviewSubthread({ subthreadId, prompt: q });
      const runId = res.run_id;
      const childSessionId = res.session_id || `subthread:${subthreadId}`;
      setTurns((prev) => [...prev, { q, runId, answer: '', status: 'streaming' }]);
      setPrompt('');

      watchAbortRef.current?.abort();
      const ctrl = new AbortController();
      watchAbortRef.current = ctrl;
      daemonClient
        .watchRun(
          childSessionId,
          runId,
          (snap) => {
            setTurns((prev) =>
              prev.map((t) => {
                if (t.runId !== runId) return t;
                const isDone = snap.status === 'completed';
                const isFail = snap.status === 'failed' || snap.status === 'cancelled';
                return {
                  ...t,
                  answer: snap.text || t.answer,
                  status: isFail ? 'failed' : isDone ? 'done' : 'streaming',
                  error: snap.error || t.error,
                };
              }),
            );
          },
          ctrl.signal,
        )
        .catch((err) => {
          if (ctrl.signal.aborted) return;
          setTurns((prev) =>
            prev.map((t) =>
              t.runId === runId
                ? { ...t, status: 'failed', error: err instanceof Error ? err.message : String(err) }
                : t,
            ),
          );
        })
        .finally(() => {
          if (watchAbortRef.current === ctrl) {
            setBusy(false);
          }
        });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const handlePromote = async () => {
    if (!subthreadId) return;
    setBusy(true);
    try {
      const res = await daemonClient.gateway.promoteReviewSubthread(subthreadId);
      setMode(res.mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async () => {
    if (!subthreadId) return;
    setBusy(true);
    try {
      const lastAnswer = [...turns].reverse().find((t) => t.answer.trim())?.answer.trim();
      const answerSummary = lastAnswer
        ? lastAnswer.slice(0, 1200)
        : `Investigated **${ctxTitle}**`;
      const res = await daemonClient.gateway.resolveReviewSubthread(subthreadId, answerSummary);
      onResolved?.(res.resolution_summary_md || answerSummary);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <motion.div
      role="dialog"
      aria-label="Isolated Review Subthread"
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={SPRING_POP}
      className="fixed bottom-4 right-4 z-50 flex max-h-[75vh] w-[420px] max-w-[92vw] flex-col overflow-hidden rounded-xl border border-border-default bg-surface-overlay/95 backdrop-blur-md shadow-2xl ring-1 ring-inset ring-white/[0.05]"
    >
      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate text-xs font-semibold text-fg-editor">{ctxTitle}</span>
          <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
            {mode === 'writable_fork' ? 'CoW Fork' : 'Virtual Peek'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          aria-label="Close subthread"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {ctxExcerpt && (
          <pre className="max-h-28 overflow-auto rounded border border-border-subtle bg-surface-0 p-2 font-mono text-[11px] text-fg-muted whitespace-pre-wrap">
            {ctxExcerpt}
          </pre>
        )}
        {blameSummary && (
          <div className="rounded border border-workbench-accent/25 bg-workbench-accent/5 px-2.5 py-1.5 text-[11px] text-fg-editor">
            {blameSummary}
          </div>
        )}
        {error && (
          <div className="rounded border border-task-failed/40 bg-task-failed/10 px-2.5 py-1.5 text-[11px] text-task-failed">
            {error}
          </div>
        )}
        {turns.map((t) => (
          <div key={t.runId} className="space-y-1.5 rounded border border-border-subtle bg-surface-0 p-2.5">
            <div className="font-medium text-fg-editor">{t.q}</div>
            {t.status === 'failed' ? (
              <div className="text-[11px] text-task-failed">
                {t.error || 'Isolated subthread run failed.'}
              </div>
            ) : t.answer ? (
              <div className="text-[12px] text-fg-default">
                <ConversationMarkdown text={t.answer} isStreaming={t.status === 'streaming'} />
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[11px] text-fg-muted">
                <Loader2 className="size-3 animate-spin" /> Running isolated check…
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={(e) => void handleAsk(e)} className="border-t border-border-subtle p-2.5 space-y-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Why in isolation (won't pollute main chat)…"
            className="flex-1 rounded border border-border-subtle bg-surface-0 px-2.5 py-1.5 text-xs text-fg-editor focus:border-workbench-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !subthreadId || !prompt.trim()}
            className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1.5 text-xs font-medium text-on-accent disabled:opacity-40 cursor-pointer"
          >
            <Send className="size-3" /> Ask
          </button>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          {target.anchor.kind === 'code_range' && target.workspaceRoot && mode === 'virtual_peek' ? (
            <button
              type="button"
              disabled={busy || !subthreadId}
              onClick={() => void handlePromote()}
              className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-1 text-fg-muted hover:text-fg-editor cursor-pointer"
            >
              <GitBranch className="size-3" /> Promote to Fork
            </button>
          ) : (
            <span className="text-fg-muted">Zero-disk read-only peek</span>
          )}
          <button
            type="button"
            disabled={busy || !subthreadId}
            onClick={() => void handleResolve()}
            className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
          >
            Resolve &amp; Fold
          </button>
        </div>
      </form>
    </motion.div>
  );
};
