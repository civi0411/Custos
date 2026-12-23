import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import {
  listEvaluatorRevisions,
  registerEvaluatorRevision,
  type EvaluatorRevisionRow as EvaluatorRow,
} from '@/api/plan_controls_client';

export const EvaluatorRegistryCard: React.FC = () => {
  const [items, setItems] = useState<EvaluatorRow[]>([]);
  const [revisionId, setRevisionId] = useState('');
  const [kind, setKind] = useState<'eval' | 'grader'>('eval');
  const [specDigest, setSpecDigest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const list = await listEvaluatorRevisions();
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const register = async () => {
    if (!revisionId.trim() || !specDigest.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await registerEvaluatorRevision({
        revision_id: revisionId.trim(),
        kind,
        spec_digest: specDigest.trim(),
        registered_by: 'human',
      });
      setRevisionId('');
      setSpecDigest('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Evaluator and Grader Registry" className="mt-4 rounded border border-border-subtle bg-surface-0/40 p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-medium text-fg-editor">
          <ShieldCheck className="size-3.5 text-workbench-accent" /> Evaluator & Grader Registry ({items.length})
        </span>
        <button type="button" onClick={() => void load()} disabled={busy} className="wb-icon-button" aria-label="Refresh evaluator registry">
          <RefreshCw className={`size-3 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <select value={kind} onChange={(e) => setKind(e.target.value as 'eval' | 'grader')} aria-label="Evaluator kind" className="rounded border border-border-subtle bg-surface-1 px-1.5 py-1 text-[11px] text-fg-editor">
          <option value="eval">eval</option>
          <option value="grader">grader</option>
        </select>
        <input type="text" value={revisionId} onChange={(e) => setRevisionId(e.target.value)} placeholder="revision_id" aria-label="Revision ID" className="w-32 rounded border border-border-subtle bg-surface-1 px-2 py-1 font-mono text-[11px] text-fg-editor" />
        <input type="text" value={specDigest} onChange={(e) => setSpecDigest(e.target.value)} placeholder="sha256:..." aria-label="Spec digest" className="min-w-[160px] flex-1 rounded border border-border-subtle bg-surface-1 px-2 py-1 font-mono text-[11px] text-fg-editor" />
        <button type="button" disabled={busy || !revisionId.trim() || !specDigest.trim()} onClick={() => void register()} className="rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent disabled:opacity-50 cursor-pointer">
          Register
        </button>
      </div>
      {error && <p role="alert" className="text-[11px] text-task-failed">{error}</p>}
      {items.length > 0 && (
        <ul className="divide-y divide-border-subtle/60 font-mono text-[10.5px]">
          {items.map((item) => (
            <li key={item.revision_id} className="flex items-center justify-between gap-2 py-1">
              <span className="text-fg-editor">{item.kind}:{item.revision_id}</span>
              <span className="truncate text-fg-muted">{item.spec_digest}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
