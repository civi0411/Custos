import React, { useState } from 'react';
import { reconcileOutboxEntry } from '@/api/plan_controls_client';

interface OutboxReconcilePanelProps {
  actionId: string;
  onReconciled: () => Promise<void>;
  onShowToast?: (msg: string) => void;
}

export const OutboxReconcilePanel: React.FC<OutboxReconcilePanelProps> = ({
  actionId,
  onReconciled,
  onShowToast,
}) => {
  const [outcome, setOutcome] = useState<'delivered' | 'not_delivered' | 'unresolved'>('unresolved');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = evidence.trim();
    if (!trimmed) {
      setError('Evidence is required to reconcile an uncertain action.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await reconcileOutboxEntry(actionId, outcome, trimmed);
      setEvidence('');
      onShowToast?.(`Action reconciled as ${outcome}.`);
      await onReconciled();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Reconcile uncertain action" className="rounded border border-task-blocked/40 bg-task-blocked/10 p-3 space-y-2 text-xs">
      <div className="font-medium text-fg-editor">Operator Reconciliation</div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Reconciliation outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as 'delivered' | 'not_delivered' | 'unresolved')}
          className="rounded border border-border-subtle bg-surface-1 px-2 py-1 text-[11px] text-fg-editor"
        >
          <option value="delivered">Delivered</option>
          <option value="not_delivered">Not delivered</option>
          <option value="unresolved">Unresolved</option>
        </select>
        <input
          type="text"
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
          placeholder="Evidence (HTTP log ref, provider ID, confirmation…)"
          aria-label="Reconciliation evidence"
          className="min-w-[200px] flex-1 rounded border border-border-subtle bg-surface-1 px-2 py-1 text-[11px] text-fg-editor"
        />
        <button
          type="button"
          disabled={busy || !evidence.trim()}
          onClick={() => void submit()}
          className="rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Saving…' : 'Record outcome'}
        </button>
      </div>
      {error && <p role="alert" className="text-[11px] text-task-failed">{error}</p>}
    </section>
  );
};
