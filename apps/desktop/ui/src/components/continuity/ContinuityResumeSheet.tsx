import React, { useEffect, useState } from 'react';
import { X, GitBranch, ShieldCheck, FolderInput } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';

export interface ContinuityResumeSheetProps {
  isOpen: boolean;
  fileName?: string;
  bundleBytesBase64?: string;
  onClose: () => void;
}

interface ManifestPreview {
  workbench?: string;
  workspace_id?: string;
  head_oid?: string;
  delta_count?: number;
  session_id?: string;
}

export const ContinuityResumeSheet: React.FC<ContinuityResumeSheetProps> = ({
  isOpen,
  fileName,
  bundleBytesBase64,
  onClose,
}) => {
  const { activeWorkspaceId, workspaces } = useAppContext();
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId);

  const [bundlePath, setBundlePath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [preview, setPreview] = useState<ManifestPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumedWorktree, setResumedWorktree] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPreview(null);
      setError(null);
      setResumedWorktree(null);
      return;
    }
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

  const handleInspect = async () => {
    if (!bundleBytesBase64 && !bundlePath.trim()) {
      setError('Drop a .cstb file or enter a bundle path.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await daemonClient.gateway.inspectContinuityBundle({
        bundlePath: bundleBytesBase64 ? undefined : bundlePath.trim(),
        bundleBytesBase64,
        workspaceId: activeWorkspaceId ?? undefined,
        passphrase: passphrase || undefined,
      });
      const manifest = (res.manifest && typeof res.manifest === 'object' ? res.manifest : res) as Record<string, unknown>;
      setPreview({
        workbench: typeof manifest.workbench === 'string' ? manifest.workbench : undefined,
        workspace_id: typeof manifest.workspace_id === 'string' ? manifest.workspace_id : undefined,
        head_oid: typeof manifest.head_oid === 'string' ? manifest.head_oid : undefined,
        delta_count: Array.isArray(manifest.uncommitted_deltas)
          ? manifest.uncommitted_deltas.length
          : typeof manifest.delta_count === 'number'
            ? manifest.delta_count
            : undefined,
        session_id: typeof manifest.session_id === 'string' ? manifest.session_id : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await daemonClient.gateway.resumeContinuityBundle({
        bundlePath: bundleBytesBase64 ? undefined : bundlePath.trim(),
        bundleBytesBase64,
        workspaceId: activeWorkspaceId ?? undefined,
        passphrase: passphrase || undefined,
        targetParentRoot: activeWs?.path,
      });
      setResumedWorktree(
        typeof res.worktree_path === 'string' ? res.worktree_path : 'Isolated CoW worktree ready',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Resume Continuity Capsule"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-border-default bg-surface-1 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FolderInput className="size-4 text-workbench-accent" />
            <h2 className="text-sm font-semibold text-fg-editor">Resume `.cstb` Capsule</h2>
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

        <div className="space-y-3.5 p-5">
          {fileName ? (
            <div className="rounded-lg border border-border-subtle bg-surface-2/60 px-3 py-2 font-mono text-xs text-fg-editor">
              {fileName}
            </div>
          ) : (
            <input
              type="text"
              value={bundlePath}
              onChange={(e) => setBundlePath(e.target.value)}
              placeholder="/path/to/session.cstb"
              className="w-full rounded-lg border border-border-default bg-canvas px-3 py-2 font-mono text-xs text-fg-editor focus:border-workbench-accent focus:outline-none"
            />
          )}

          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Passphrase (if Airgap bundle)…"
            className="w-full rounded-lg border border-border-default bg-canvas px-3 py-2 text-xs text-fg-editor focus:border-workbench-accent focus:outline-none"
          />

          {preview && (
            <div className="space-y-1.5 rounded-xl border border-border-default bg-surface-2/50 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-task-active">
                <ShieldCheck className="size-3.5" />
                <span>Verified in RAM</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] text-fg-muted">
                <span>Workbench: <strong className="text-fg-editor">{preview.workbench ?? '—'}</strong></span>
                <span>Deltas: <strong className="text-fg-editor">{preview.delta_count ?? 0}</strong></span>
                <span className="col-span-2 truncate font-mono">
                  HEAD: {preview.head_oid ?? '—'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
              {error}
            </div>
          )}

          {resumedWorktree && (
            <div className="flex items-center gap-2 rounded-lg border border-task-active/35 bg-task-active/10 px-3 py-2 text-xs text-task-active">
              <GitBranch className="size-4 shrink-0" />
              <span className="truncate font-mono">{resumedWorktree}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInspect()}
            className="rounded-lg border border-border-default px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50"
          >
            Preview in RAM
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResume()}
            className="rounded-lg bg-workbench-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {busy ? 'Resuming…' : 'Resume in Isolated Worktree'}
          </button>
        </div>
      </div>
    </div>
  );
};
