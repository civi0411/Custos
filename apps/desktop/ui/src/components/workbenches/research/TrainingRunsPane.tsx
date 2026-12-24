import React, { useEffect, useRef, useState } from 'react';
import { Bot, RefreshCw, Search, SplitSquareHorizontal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { EvaluatorRegistryCard } from './EvaluatorRegistryCard';
import { daemonClient } from '@/api/daemon_client';
import type { CheckpointResumeAssessment, ResearchExecutionRecord } from '@/types/research';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';

type Attempt = ResearchExecutionRecord & { recipeName: string };
const readable = (value: string) => value.replace(/_/g, ' ');
const step = (value?: number | null) => value == null ? 'Unknown' : value.toLocaleString();

/** Read-only durable metadata. This view never starts a runner or allocates compute. */
export function TrainingRunsPane({
  sessionId,
  toolbarNavigation,
  toolbarExtra,
  onAskAgent,
}: {
  sessionId?: string;
  toolbarNavigation?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  onAskAgent?: (draft: string) => void;
}) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadedSession, setLoadedSession] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [assessment, setAssessment] = useState<{ id: string; result: CheckpointResumeAssessment } | null>(null);
  const [assessmentError, setAssessmentError] = useState<{ id: string; message: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  useAgentSurfaceSync(() => setRevision((v) => v + 1));

  useEffect(() => {
    let active = true;
    setAttempts([]); setSelectedId(null); setError(null); setAssessment(null);
    setSearch(''); setLoading(Boolean(sessionId));
    if (!sessionId) return () => { active = false; };
    void (async () => {
      try {
        const recipes = await daemonClient.listResearchRecipes();
        const records: Attempt[] = [];
        // Bound fan-out without silently omitting older recipes.
        for (let index = 0; active && index < recipes.length; index += 4) {
          const batch = await Promise.all(recipes.slice(index, index + 4).map(async recipe =>
            (await daemonClient.listResearchExecutions(recipe.id))
              .filter(record => record.sessionId === sessionId)
              .filter(record => record.backend != null || record.checkpoint != null)
              .map(record => ({ ...record, recipeName: recipe.name })),
          ));
          records.push(...batch.flat());
        }
        if (!active) return;
        records.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
        setAttempts(records); setSelectedId(records[0]?.id ?? null);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (active) { setLoadedSession(sessionId); setLoading(false); }
      }
    })();
    return () => { active = false; };
  }, [sessionId, revision]);

  useEffect(() => {
    let active = true;
    setAssessment(null); setAssessmentError(null);
    if (!selectedId) return () => { active = false; };
    void daemonClient.assessResearchResume(selectedId)
      .then(result => { if (active) setAssessment({ id: selectedId, result }); })
      .catch(cause => { if (active) setAssessmentError({ id: selectedId, message: cause instanceof Error ? cause.message : String(cause) }); });
    return () => { active = false; };
  }, [selectedId, sessionId, revision]);

  const isLoading = loading || Boolean(sessionId && loadedSession !== sessionId);
  const filtered = (loadedSession === sessionId ? attempts : []).filter(record => `${record.recipeName} ${record.id} ${record.backend ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const selected = filtered.find(record => record.id === selectedId) ?? filtered[0];
  // Filtering may reveal a different record; only show an assessment for its exact ID.
  useEffect(() => { setSelectedId(selected?.id ?? null); }, [selected?.id]);

  return <section aria-label="Training attempts" aria-busy={isLoading} className="h-full min-h-0 flex flex-col bg-canvas text-editor-fg"
    onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const target = event.target as HTMLElement;
      if (event.key === '/' && !target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) {
        event.preventDefault(); searchRef.current?.focus();
      }
    }}>
    <div className="pane-bar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        {toolbarNavigation}
        <span className="font-medium text-fg-editor shrink-0">{attempts.length} attempts</span>
        <span className="text-[11px] text-fg-muted truncate">· checkpoint monitor</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {toolbarExtra}
        <button type="button" className="wb-icon-button" disabled={isLoading || !sessionId} onClick={() => setRevision(value => value + 1)} aria-label="Refresh training metadata" title="Refresh training metadata"><RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" /></button>
      </div>
    </div>
    {!sessionId ? <p className="p-4 text-xs text-fg-muted">Open a Research conversation to inspect its training attempts.</p>
      : isLoading ? <p role="status" className="p-4 text-xs text-fg-muted">Loading recorded attempts…</p>
      : error ? <div role="alert" className="wb-error"><span className="flex-1">Unable to read training records: {error}</span><button type="button" className="canvas-open-button" onClick={() => setRevision(value => value + 1)}>Retry</button></div>
      : !attempts.length ? (
        <HumanAgentGuide
          stage="Research · Checkpointed Training"
          title="No Checkpointed Training Attempts Yet"
          summary="Inspects long-running training steps, local vs. protected checkpoints, and state-resume eligibility without allocating compute."
          humanRole="Review step progress, checkpoint precision, and continuation blockers before resuming a training job."
          agentRole="When a recorded Method runs with checkpoint metadata, the Agent's execution attempts and resume checks appear here automatically."
          askAgentLabel="Ask Agent to Plan Training Recipe"
          askAgentPrompt="Prepare a reproducible training recipe with checkpoint saving and resume safeguards for this study."
          onAskAgent={onAskAgent}
        />
      )
      : <div className="wb-split flex flex-1 min-h-0">
        <aside className="wb-master flex flex-col min-h-0 border-r border-border-subtle">
          <label className="wb-search">
            <Search size={13} aria-hidden="true" /><span className="sr-only">Search training attempts</span>
            <input ref={searchRef} placeholder="Search attempts (/)" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setSearch(''); } }} />
          </label>
          {!filtered.length ? <p role="status" className="p-3 text-xs text-fg-muted">No matching attempts. Clear with Escape.</p> : (
            <div aria-label="Recorded training attempts" className="flex-1 overflow-auto p-2 flex flex-col gap-1" onKeyDown={event => {
              if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
              const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
              buttons[next]?.focus();
            }}>
              {filtered.map(record => <button key={record.id} type="button" aria-pressed={selected?.id === record.id} className={`text-left rounded-md border px-2.5 py-2 ${selected?.id === record.id ? 'border-border-default bg-surface-2' : 'border-transparent hover:bg-surface-2/60'}`} onClick={() => setSelectedId(record.id)} onContextMenu={event => {
                event.preventDefault(); event.stopPropagation();
                contextMenuService.open(event.clientX, event.clientY, [
                  { id: 'inspect-training-attempt', label: 'Inspect Attempt', execute: () => setSelectedId(record.id) },
                  { id: 'copy-training-id', label: 'Copy Attempt ID', separatorBefore: true, execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(record.id);
                  } },
                ], record, event.currentTarget);
              }} onKeyDown={event => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                contextMenuService.open(rect.left, rect.bottom, [
                  { id: 'inspect-training-attempt', label: 'Inspect Attempt', execute: () => setSelectedId(record.id) },
                  { id: 'copy-training-id', label: 'Copy Attempt ID', separatorBefore: true, execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(record.id);
                  } },
                ], record, event.currentTarget);
              }}>
                <span className="block text-xs font-medium text-fg-editor truncate">{record.recipeName}</span>
                <span className="block text-[11px] text-fg-muted break-all">{record.id} · {readable(record.backend ?? 'unknown backend')} · {record.status}</span>
              </button>)}
            </div>
          )}
        </aside>
        <div className="min-w-0 flex-1 overflow-auto p-4">
          {selected && <article aria-label="Selected training attempt" className="space-y-4 text-xs max-w-2xl">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <dt className="text-fg-muted">Observed step</dt><dd className="font-mono">{step(selected.latestObservedStep)}</dd>
              <dt className="text-fg-muted">Local checkpoint</dt><dd className="font-mono">{step(selected.latestLocalCheckpointStep)}</dd>
              <dt className="text-fg-muted">Protected step (recorded)</dt><dd className="font-mono">{step(selected.latestProtectedCheckpointStep)}</dd>
            </dl>
            <p className="text-xs text-fg-muted">Observed progress can exceed recoverable progress. Recorded protection is a declaration, not a fresh remote integrity check.</p>
            {selected.resumeFromAttemptId && <p className="break-all">Continues {selected.resumeFromAttemptId} from checkpoint {selected.resumedFromCheckpointId ?? 'unknown'}</p>}
            {selected.outputNamespace && <p className="break-all text-xs text-fg-muted">Output namespace: {selected.outputNamespace}</p>}
            {selected.checkpoint && <div><h3 className="font-medium text-fg-editor">Checkpoint inventory</h3><p className="text-xs text-fg-muted break-all mt-1">{selected.checkpoint.checkpointId} · {readable(selected.checkpoint.commitStatus)} · {readable(selected.checkpoint.resumabilityLevel)} · {selected.checkpoint.precision} · {selected.checkpoint.files.length} files</p></div>}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = selected.outputNamespace || selected.checkpoint?.checkpointId || selected.recipeName;
                  onAskAgent?.(`Compare baseline model outputs against fine-tuned checkpoint ${target} on our evaluation prompts.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                <SplitSquareHorizontal className="size-3" />
                Compare in Split Chat
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selected.outputNamespace || selected.checkpoint?.checkpointId || '';
                  navigate(buildBossRoomRoute(target ? { assignModel: target } : { createNew: true }));
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                <Bot className="size-3" />
                Assign to Specialist Bot
              </button>
            </div>
            <div aria-live="polite"><h3 className="font-medium text-fg-editor">Continuation checks</h3>
              {assessmentError?.id === selected.id ? <p role="alert" className="mt-2 text-task-failed">Assessment unavailable: {assessmentError.message}. Refresh to retry.</p>
                : !assessment || selected.id !== assessment.id ? <p className="mt-2 text-fg-muted">Checking saved metadata…</p>
                : <><p className="mt-2">{assessment.result.stateInventoryDeclared ? 'State inventory declared; restore is not verified.' : 'State-resume inventory is not eligible.'}</p>
                  <ul className="list-disc pl-5 mt-2 space-y-1 text-fg-muted">{[...assessment.result.blockers, ...assessment.result.unverifiedChecks].map((reason, index) => <li key={index}>{reason}</li>)}</ul>
                  <p className="mt-3 text-xs text-fg-muted">Read-only inspection. No compute was allocated and no training was started.</p></>}
            </div>
          </article>}
          <EvaluatorRegistryCard />
        </div>
      </div>}
    <footer className="px-3 py-2 border-t border-border-default text-xs text-fg-muted">/ Search · ↑↓ Focus attempt · Enter Select · Esc Clear search</footer>
  </section>;
}
