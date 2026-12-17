import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, Copy, Check } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

export const Bip39RecoveryCard: React.FC = () => {
  const [words, setWords] = useState<string[] | null>(null);
  const [epoch, setEpoch] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadWords = async () => {
    if (words) {
      setRevealed((v) => !v);
      return;
    }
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
    await navigator.clipboard.writeText(words.join(' '));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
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
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleLoadWords()}
          className="shrink-0 flex items-center gap-1.5 rounded-md border border-border-default px-2.5 py-1 text-xs font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50"
        >
          {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span>{loading ? 'Loading…' : revealed ? 'Hide' : 'Reveal'}</span>
        </button>
      </div>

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
