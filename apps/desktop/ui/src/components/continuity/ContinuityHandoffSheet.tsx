import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X, ShieldAlert, Lock, Smartphone, Users, FileArchive, CheckCircle2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { SPRING_POP, TRANSITION_MENU } from '@/lib/motion';

export interface ContinuityHandoffSheetProps {
  isOpen: boolean;
  sessionId?: string;
  onClose: () => void;
}

type HandoffMode = 'airgap' | 'my_devices' | 'teammate';
type SecretAction = 'exclude' | 'redact' | 'allowlist';

interface SecretFinding {
  path: string;
  kind: string;
  preview?: string;
}

export const ContinuityHandoffSheet: React.FC<ContinuityHandoffSheetProps> = ({
  isOpen,
  sessionId,
  onClose,
}) => {
  const { activeWorkbench, activeWorkspaceId, workspaces } = useAppContext();
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId);

  const [mode, setMode] = useState<HandoffMode>('airgap');
  const [passphrase, setPassphrase] = useState('');
  const [recipientKeyId, setRecipientKeyId] = useState('');
  const [grantHours, setGrantHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [findings, setFindings] = useState<SecretFinding[]>([]);
  const [resultPath, setResultPath] = useState<string | null>(null);
  const [resultHash, setResultHash] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const runExport = async (secretAction: SecretAction = 'exclude') => {
    if (mode === 'airgap' && passphrase.trim().length < 8) {
      setError('Airgap bundle requires a passphrase of at least 8 characters.');
      return;
    }
    if (mode === 'teammate' && !recipientKeyId.trim()) {
      setError('Enter the teammate public key fingerprint.');
      return;
    }
    setBusy(true);
    setError(null);
    setFindings([]);
    try {
      const res = await daemonClient.gateway.exportContinuityBundle({
        sessionId,
        workspaceId: activeWorkspaceId ?? undefined,
        workspaceRoot: activeWs?.path,
        workbench: activeWorkbench,
        mode,
        secretAction,
        passphrase: mode === 'airgap' ? passphrase : undefined,
        recipientKeyId: mode === 'teammate' ? recipientKeyId.trim() : undefined,
        expiresAtMs: mode === 'teammate' ? Date.now() + grantHours * 3600_000 : undefined,
        capabilityMask: mode === 'teammate' ? 0b0011 : undefined,
      });

      const verdict = (res.verdict && typeof res.verdict === 'object' ? res.verdict : null) as Record<string, unknown> | null;
      const blocked = Array.isArray(verdict?.findings)
        ? (verdict.findings as SecretFinding[])
        : Array.isArray(res.secret_findings)
          ? (res.secret_findings as SecretFinding[])
          : [];
      if (res.status === 'secret_gate' || res.status === 'blocked_secrets' || blocked.length > 0) {
        setFindings(blocked);
        return;
      }

      setResultPath(typeof res.path === 'string' ? res.path : typeof res.out_path === 'string' ? res.out_path : null);
      setResultHash(typeof res.bundle_hash === 'string' ? res.bundle_hash : typeof res.bundle_hash_hex === 'string' ? res.bundle_hash_hex : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Hand Off Continuity Capsule"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={TRANSITION_MENU}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[140] flex items-center justify-center bg-[var(--color-overlay-backdrop)] p-4 backdrop-blur-xs"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={SPRING_POP}
        className="w-full max-w-lg rounded-2xl border border-border-default bg-surface-overlay/95 shadow-2xl ring-1 ring-inset ring-white/[0.05]"
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-workbench-accent" />
            <h2 className="text-sm font-semibold text-fg-editor">Hand Off / Export Capsule</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'airgap', label: 'Airgap File', Icon: FileArchive },
                { id: 'my_devices', label: 'My Devices', Icon: Smartphone },
                { id: 'teammate', label: 'Teammate', Icon: Users },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  setError(null);
                  setFindings([]);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  mode === id
                    ? 'border-workbench-accent bg-workbench-accent/15 text-fg-editor'
                    : 'border-border-default bg-surface-2/60 text-fg-muted hover:text-fg-editor'
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {mode === 'airgap' && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-fg-muted">
                Argon2id Passphrase (encrypts `.cstb` offline bundle)
              </label>
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Minimum 8 characters..."
                className="w-full rounded-lg border border-border-default bg-canvas px-3 py-2 text-xs text-fg-editor placeholder:text-fg-subtle focus:border-workbench-accent focus:outline-none"
              />
            </div>
          )}

          {mode === 'my_devices' && (
            <p className="rounded-lg border border-border-subtle bg-surface-2/50 px-3 py-2.5 text-xs text-fg-muted">
              Wraps the session with your current Epoch Key (`X25519` + `ChaCha20-Poly1305`) for all non-revoked paired devices.
            </p>
          )}

          {mode === 'teammate' && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                  Teammate Key Fingerprint (read-only grant, never shares WRK)
                </label>
                <input
                  type="text"
                  value={recipientKeyId}
                  onChange={(e) => setRecipientKeyId(e.target.value)}
                  placeholder="ed25519:..."
                  className="w-full rounded-lg border border-border-default bg-canvas px-3 py-2 font-mono text-xs text-fg-editor focus:border-workbench-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                  Grant Expiry (hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={grantHours}
                  onChange={(e) => setGrantHours(Number(e.target.value) || 24)}
                  className="w-28 rounded-lg border border-border-default bg-canvas px-3 py-1.5 text-xs text-fg-editor focus:border-workbench-accent focus:outline-none"
                />
              </div>
            </div>
          )}

          {findings.length > 0 && (
            <div className="space-y-2 rounded-xl border border-task-blocked/40 bg-task-blocked/10 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-task-blocked">
                <ShieldAlert className="size-4 shrink-0" />
                <span>SecretGate detected {findings.length} sensitive item(s)</span>
              </div>
              <ul className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] text-fg-editor">
                {findings.map((f, idx) => (
                  <li key={`${f.path}-${idx}`} className="truncate">
                    • {f.path} ({f.kind})
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runExport('exclude')}
                  className="rounded-md border border-border-default bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2"
                >
                  Exclude
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runExport('redact')}
                  className="rounded-md border border-border-default bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2"
                >
                  Redact &amp; Export
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runExport('allowlist')}
                  className="rounded-md border border-task-blocked/40 bg-task-blocked/15 px-2.5 py-1 text-[11px] font-medium text-task-blocked hover:bg-task-blocked/25"
                >
                  Allowlist
                </button>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
              {error}
            </div>
          )}

          {resultHash && (
            <div className="space-y-1 rounded-lg border border-task-active/35 bg-task-active/10 px-3 py-2.5 text-xs text-task-active">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>Capsule sealed</span>
              </div>
              {resultPath && <div className="truncate font-mono text-[11px] text-fg-editor">{resultPath}</div>}
              <div className="truncate font-mono text-[10px] text-fg-muted">BLAKE3: {resultHash}</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border-default px-3 py-1.5 text-xs font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor"
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runExport('exclude')}
            className="rounded-lg bg-workbench-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 active:scale-[0.98] transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
          >
            {busy ? 'Sealing…' : 'Seal & Export'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
