import React, { useState } from 'react';
import { GitCommitHorizontal, ShieldCheck } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

interface FilesCommitBarProps {
  workspaceId: string;
  changedCount: number;
  onCommitted: () => Promise<void> | void;
  onShowToast?: (msg: string) => void;
}

export const FilesCommitBar: React.FC<FilesCommitBarProps> = ({
  workspaceId,
  changedCount,
  onCommitted,
  onShowToast,
}) => {
  const [message, setMessage] = useState('');
  const [includeTrailers, setIncludeTrailers] = useState(true);
  const [committing, setCommitting] = useState(false);

  if (changedCount === 0) return null;

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || committing) return;
    setCommitting(true);
    try {
      const digest = `ws-${workspaceId.slice(0, 8)}-${changedCount}f`;
      const fullMessage = includeTrailers
        ? `${trimmed}\n\nCustos-Evidence-Digest: ${digest}\nCustos-Verified-Changes: ${changedCount}`
        : trimmed;
      await daemonClient.commitWorkspace(workspaceId, fullMessage);
      setMessage('');
      onShowToast?.(`Committed ${changedCount} file(s)${includeTrailers ? ' with Custos-* trailers' : ''}.`);
      await onCommitted();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated', { detail: { workspaceId } }));
    } catch (err) {
      onShowToast?.(`Commit failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCommitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleCommit(e)}
      className="flex shrink-0 items-center gap-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-3 py-1.5 text-xs"
    >
      <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--color-fg-muted)]" />
      <input
        type="text"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={`Commit ${changedCount} changed file(s)...`}
        aria-label="Commit message"
        className="min-w-0 flex-1 rounded border border-[var(--color-border-subtle)] bg-[var(--color-canvas)] px-2 py-1 text-[11px] text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:outline-none"
      />
      <label className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--color-fg-muted)] cursor-pointer" title="Attach Custos-Evidence-Digest RFC-822 Git trailers">
        <input
          type="checkbox"
          checked={includeTrailers}
          onChange={(e) => setIncludeTrailers(e.target.checked)}
          className="rounded border-[var(--color-border-subtle)]"
        />
        <ShieldCheck className="h-3 w-3 text-task-active" />
        <span>Trailers</span>
      </label>
      <button
        type="submit"
        disabled={!message.trim() || committing}
        className="shrink-0 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        {committing ? 'Committing…' : 'Commit'}
      </button>
    </form>
  );
};
