import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, Copy, Check, RotateCcw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { confirmDialog } from '@/components/common/ConfirmModal';

export const Bip39RecoveryCard: React.FC = () => {
  const [words, setWords] = useState<string[] | null>(null);
  const [epoch, setEpoch] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreInput, setRestoreInput] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);

  const handleLoadWords = async () => {
    if (words) {
      setRevealed((v) => !v);
      return;
    }
    const ok = await confirmDialog({
      title: 'Reveal 24-Word Recovery Phrase?',
      message: 'Anyone who sees these 24 words can decrypt and recover your workspace backups. Make sure no one is viewing your screen.',
      confirmLabel: 'Reveal Phrase',
      danger: true,
    });
    if (!ok) return;
    setLoading(true);
    setError(null);
    try {
      const res = await daemonClient.gateway.getContinuityRecoveryWords();
      setWords(res.words ?? []);
      setEpoch(typeof res.epoch === 'number' ? res.epoch : 1);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!words || words.length === 0 || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(words.join(' '));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not access clipboard. Copy the words manually.');
    }
  };

  const handleRestore = async () => {
    const parsed = restoreInput.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (parsed.length !== 24) {
      setError('Enter all 24 space-separated BIP39 recovery words.');
      return;
    }
    const ok = await confirmDialog({
      title: 'Restore Workspace Root Key?',
      message: 'This replaces the local recovery key state with the provided 24-word phrase.',
      confirmLabel: 'Restore Key',
      danger: true,
    });
    if (!ok) return;
    setRestoring(true);
    setError(null);
    setRestoreMsg(null);
    try {
      await daemonClient.gateway.restoreContinuityRecoveryWords(parsed);
      setRestoreInput('');
      setRestoreOpen(false);
      setRestoreMsg('Recovery key restored from 24-word phrase.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-workbench-accent" />
          <div>
            <h3 className="text-xs font-semibold text-fg-editor">
              24-Word Root Recovery Phrase {epoch !== null ? `(Epoch ${epoch})` : ''}
            </h3>
            <p className="text-[11px] text-fg-muted">
              BIP39 backup for your Workspace Root Key (WRK). Never leaves this device.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setRestoreOpen((v) => !v); setError(null); }}
            className="flex items-center gap-1 rounded-md border border-border-default px-2 py-1 text-xs font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Restore</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleLoadWords()}
            className="flex items-center gap-1.5 rounded-md border border-border-default px-2.5 py-1 text-xs font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50 cursor-pointer"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{loading ? 'Loading…' : revealed ? 'Hide' : 'Reveal'}</span>
          </button>
        </div>
      </div>

      {restoreMsg && (
        <div role="status" className="rounded-lg border border-task-active/30 bg-task-active/10 px-3 py-2 text-xs text-task-active">
          {restoreMsg}
        </div>
      )}

      {restoreOpen && (
        <div className="space-y-2 rounded-lg border border-border-default bg-canvas p-2.5">
          <textarea
            rows={2}
            value={restoreInput}
            onChange={(e) => setRestoreInput(e.target.value)}
            placeholder="Paste 24 space-separated BIP39 words…"
            aria-label="24-word recovery phrase"
            className="w-full resize-none rounded border border-border-subtle bg-surface-1 px-2 py-1.5 font-mono text-[11px] text-fg-editor outline-none focus:border-border-emphasis"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => { setRestoreOpen(false); setRestoreInput(''); }}
              className="rounded border border-border-subtle px-2 py-1 text-[11px] text-fg-muted hover:bg-surface-2 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={restoring || !restoreInput.trim()}
              onClick={() => void handleRestore()}
              className="rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {restoring ? 'Restoring…' : 'Restore Key'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {revealed && words && words.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-border-default bg-canvas p-2.5 font-mono text-[11px]">
            {words.map((w, idx) => (
              <div key={`${idx}-${w}`} className="truncate text-fg-editor">
                <span className="mr-1 text-fg-subtle">{idx + 1}.</span>
                {w}
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 rounded border border-border-default bg-surface-2 px-2.5 py-1 text-[11px] text-fg-editor hover:bg-surface-3"
            >
              {copied ? <Check className="h-3 w-3 text-task-active" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy Phrase'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
