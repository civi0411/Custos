import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Cpu, Database, Download, FolderGit2, HardDrive, Loader2, RefreshCw, Sliders, Trash2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { StorageQuotaPolicy } from '@/api/shared_capabilities_client';
import { useAppContext } from '@/context/AppContext';
import { WorkbenchStoragePanel } from './WorkbenchStoragePanel';
import { confirmDialog } from '@/components/common/ConfirmModal';

import { emitAppEvent } from '@/lib/appEvents';
interface StorageStats {
  db_bytes: number;
  freelist_bytes: number;
  workbenches_bytes?: number;
  sessions: number;
  tasks: number;
  runs: number;
  persona_items: number;
  command_ledger: number;
  command_ledger_expired: number;
  outbox_messages: number;
  supervision_logs?: number;
  sqlite_runtime?: {
    version: string;
    source_id: string;
    synchronous: number;
    journal_mode: string;
  };
}

interface StoragePruneOptions {
  prune_expired_commands?: boolean;
  prune_outbox_messages?: boolean;
  prune_terminal_tasks_older_than_days?: number;
  prune_sessions_older_than_days?: number;
  prune_telemetry_older_than_days?: number;
  vacuum?: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const CAS_QUOTA_OPTIONS = [
  { value: 512, label: '512 MB' },
  { value: 1024, label: '1 GB' },
  { value: 2048, label: '2 GB (Default)' },
  { value: 5120, label: '5 GB' },
  { value: 10240, label: '10 GB' },
] as const;

const WORKTREE_TTL_OPTIONS = [
  { value: 12, label: '12h' },
  { value: 24, label: '24h (Default)' },
  { value: 72, label: '72h' },
  { value: 168, label: '7 Days' },
] as const;

const IDLE_HIBERNATE_OPTIONS = [
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min (Default)' },
  { value: 30, label: '30 min' },
] as const;

const DEFAULT_QUOTA_POLICY: StorageQuotaPolicy = {
  cas_quota_mb: 2048,
  worktree_ttl_hours: 24,
  idle_hibernate_minutes: 10,
};

export const StorageManagementSection: React.FC = () => {
  const { showToast } = useAppContext();
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [quotaPolicy, setQuotaPolicy] = useState<StorageQuotaPolicy>(DEFAULT_QUOTA_POLICY);
  const [quotaPolicyLoaded, setQuotaPolicyLoaded] = useState(false);
  const [quotaPolicyError, setQuotaPolicyError] = useState<string | null>(null);
  const [savingQuota, setSavingQuota] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [restoreArchiveDir, setRestoreArchiveDir] = useState('');
  const [restoreTargetDir, setRestoreTargetDir] = useState('');

  const loadStats = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [res, policy] = await Promise.all([
        daemonClient.getStorageStats(),
        daemonClient.shared.getStorageQuotaPolicy().catch((err) => {
          setQuotaPolicyLoaded(false);
          setQuotaPolicyError(err instanceof Error ? err.message : String(err));
          return null;
        }),
      ]);
      setStats(res);
      if (policy) {
        setQuotaPolicy(policy);
        setQuotaPolicyLoaded(true);
        setQuotaPolicyError(null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLoadError(message);
      showToast?.(`Could not load storage stats: ${message}`);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const updateQuotaPolicy = async (
    patch: Partial<Pick<StorageQuotaPolicy, 'cas_quota_mb' | 'worktree_ttl_hours' | 'idle_hibernate_minutes'>>,
  ) => {
    if (!quotaPolicyLoaded) return;
    setActionError(null);
    const previous = quotaPolicy;
    const optimistic: StorageQuotaPolicy = { ...quotaPolicy, ...patch };
    setQuotaPolicy(optimistic);
    setSavingQuota(true);
    try {
      const saved = await daemonClient.shared.setStorageQuotaPolicy({
        cas_quota_mb: optimistic.cas_quota_mb,
        worktree_ttl_hours: optimistic.worktree_ttl_hours,
        idle_hibernate_minutes: optimistic.idle_hibernate_minutes,
      });
      setQuotaPolicy(saved);
      showToast?.('Updated resource budget & auto-hibernation policy.');
    } catch (err) {
      setQuotaPolicy(previous);
      const message = err instanceof Error ? err.message : String(err);
      setActionError(`Could not save resource policy: ${message}`);
      showToast?.(`Could not save quota policy: ${message}`);
    } finally {
      setSavingQuota(false);
    }
  };

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const runPrune = async (label: string, opts: StoragePruneOptions) => {
    setActionError(null);
    setBusyAction(label);
    try {
      const rep = await daemonClient.pruneStorage(opts as Record<string, unknown>);
      const freed = Math.max(0, rep.bytes_before - rep.bytes_after);
      const parts = [
        rep.commands_deleted > 0 ? `${rep.commands_deleted} cached items` : null,
        rep.outbox_messages_deleted > 0 ? `${rep.outbox_messages_deleted} queued items` : null,
        rep.tasks_deleted > 0 ? `${rep.tasks_deleted} tasks` : null,
        rep.sessions_deleted > 0 ? `${rep.sessions_deleted} chats` : null,
        rep.telemetry_deleted > 0 ? `${rep.telemetry_deleted} old logs` : null,
      ].filter(Boolean);
      showToast?.(
        parts.length > 0 || freed > 0
          ? `Cleaned ${parts.join(', ') || 'storage'} (${formatBytes(freed)} freed).`
          : 'Storage is already optimized.',
      );
      emitAppEvent('custos:workspace-mutated');
      await loadStats();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setActionError(`Storage cleanup failed: ${message}`);
      showToast?.(`Storage cleanup failed: ${message}`);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Storage</h2>
          <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
            App data footprint, temporary cache cleanup, and history management.
          </p>
        </div>
        <button
          type="button"
          disabled={loading || Boolean(busyAction)}
          onClick={() => void loadStats()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-[11px] text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-[11px] text-task-blocked">
          <span>{stats ? `Storage refresh failed; showing the last loaded snapshot. ${loadError}` : `Storage details are unavailable. ${loadError}`}</span>
          <button type="button" onClick={() => void loadStats()} disabled={loading} className="rounded px-2 py-1 font-medium underline underline-offset-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent">
            Retry
          </button>
        </div>
      )}
      {actionError && <p role="alert" className="rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-[11px] text-task-blocked">{actionError}</p>}
      {quotaPolicyError && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-[11px] text-task-blocked">
          <span>Resource policy could not be read; the shown default is not confirmed. {quotaPolicyError}</span>
          <button type="button" onClick={() => void loadStats()} disabled={loading} className="rounded px-2 py-1 font-medium underline underline-offset-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent">
            Retry
          </button>
        </div>
      )}

      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              label: 'Core DB Size',
              value: formatBytes(stats.db_bytes),
              sub: stats.sqlite_runtime
                ? `Engine ${stats.sqlite_runtime.version} · sync=${stats.sqlite_runtime.synchronous === 2 ? 'FULL' : stats.sqlite_runtime.synchronous}`
                : `${formatBytes(stats.freelist_bytes)} reclaimable`,
            },
            {
              label: 'CAS Artifacts',
              value: quotaPolicyLoaded ? formatBytes(quotaPolicy.cas_used_bytes ?? 0) : '—',
              sub: `Workbenches ${formatBytes(stats.workbenches_bytes ?? 0)}`,
            },
            {
              label: 'Chats / Tasks',
              value: `${stats.sessions} / ${stats.tasks}`,
              sub: `${stats.runs} runs · ${stats.supervision_logs ?? 0} logs`,
            },
            {
              label: 'Cache & Hibernation',
              value: `${stats.command_ledger + stats.outbox_messages}`,
              sub: `${stats.command_ledger_expired} expired · ${quotaPolicyLoaded ? `${quotaPolicy.hibernated_runtimes ?? 0} hibernated` : 'runtime status unknown'}`,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-3 space-y-1"
            >
              <div className="text-[10.5px] font-medium text-[var(--color-fg-muted)]">{card.label}</div>
              <div className="text-sm font-semibold font-mono text-[var(--color-editor-fg)]">{card.value}</div>
              <div className="text-[10px] text-[var(--color-fg-subtle)] truncate">{card.sub}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 text-xs text-[var(--color-fg-muted)]">
          {loading ? 'Checking local storage…' : 'Storage details unavailable.'}
        </div>
      )}

      <WorkbenchStoragePanel onMutated={() => void loadStats()} />

      <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-editor-fg)]">
            <Sliders className="size-3.5 text-task-active shrink-0" />
            <span>Resource Budgets &amp; Auto-Hibernation</span>
          </div>
          {savingQuota && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[var(--color-fg-muted)]">
              <Loader2 className="size-3 animate-spin" />
              Saving…
            </span>
          )}
        </div>

        <div className="divide-y divide-[var(--color-border-muted)]/60">
          <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-editor-fg)]">
                <HardDrive className="size-3.5 text-[var(--color-fg-muted)] shrink-0" />
                <span>CAS &amp; Scratch Disk Quota</span>
              </div>
              <p className="mt-0.5 text-[10.5px] text-[var(--color-fg-muted)]">
                Bounds content-addressed artifact cache and temporary scratch blobs on disk.
              </p>
            </div>
            <select
              aria-label="CAS & Scratch Disk Quota"
              disabled={savingQuota || !quotaPolicyLoaded}
              value={quotaPolicy.cas_quota_mb}
              onChange={(e) => void updateQuotaPolicy({ cas_quota_mb: Number(e.target.value) })}
              className="shrink-0 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-editor-fg)] cursor-pointer disabled:opacity-50"
            >
              {CAS_QUOTA_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-editor-fg)]">
                <FolderGit2 className="size-3.5 text-[var(--color-fg-muted)] shrink-0" />
                <span>Clean Worktree Auto-Prune TTL</span>
              </div>
              <p className="mt-0.5 text-[10.5px] text-[var(--color-fg-muted)]">
                Reclaims idle clean candidate worktrees automatically. Uncommitted or dirty worktrees are never deleted.
              </p>
            </div>
            <select
              aria-label="Clean Worktree Auto-Prune TTL"
              disabled={savingQuota || !quotaPolicyLoaded}
              value={quotaPolicy.worktree_ttl_hours}
              onChange={(e) => void updateQuotaPolicy({ worktree_ttl_hours: Number(e.target.value) })}
              className="shrink-0 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-editor-fg)] cursor-pointer disabled:opacity-50"
            >
              {WORKTREE_TTL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-editor-fg)]">
                <Cpu className="size-3.5 text-[var(--color-fg-muted)] shrink-0" />
                <span>Idle Agent / Kernel Hibernation TTL</span>
              </div>
              <p className="mt-0.5 text-[10.5px] text-[var(--color-fg-muted)]">
                Hibernates idle MCP stdio servers, Python kernels &amp; local models to free RAM.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Clock className="size-3 text-[var(--color-fg-subtle)] hidden sm:inline" />
              <select
                aria-label="Idle Agent / Kernel Hibernation TTL"
                disabled={savingQuota || !quotaPolicyLoaded}
                value={quotaPolicy.idle_hibernate_minutes}
                onChange={(e) => void updateQuotaPolicy({ idle_hibernate_minutes: Number(e.target.value) })}
                className="shrink-0 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-editor-fg)] cursor-pointer disabled:opacity-50"
              >
                {IDLE_HIBERNATE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-3.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-editor-fg)]">
                <Download className="size-3.5 text-task-active" />
                <span>Export Profile Snapshot (Portable)</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--color-fg-muted)]">
                Includes Core DB, workbench DBs, CAS blobs, and immutable datasets with SHA-256 verification. Excludes plaintext secrets, vault keys, external Git repos, and localStorage.
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void (async () => {
                  setActionError(null);
                  setBusyAction('backup');
                  try {
                    const snap = await daemonClient.shared.exportStorageBackup(undefined, { include_cas: true, include_secrets: false });
                    const count = snap.entries?.length ?? snap.files?.length ?? 0;
                    showToast?.(`Exported ${count} verified snapshot entries (secrets excluded).`);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    setActionError(`Backup export failed: ${msg}`);
                    showToast?.(`Backup export failed: ${msg}`);
                  } finally {
                    setBusyAction(null);
                  }
                })()
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-3 py-1.5 text-[11px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'backup' ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              <span>{busyAction === 'backup' ? 'Exporting…' : 'Export Snapshot'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border-muted)]/60 pt-2">
            <input
              type="text"
              value={restoreArchiveDir}
              onChange={(e) => setRestoreArchiveDir(e.target.value)}
              placeholder="Archive dir (with manifest.json)"
              className="min-w-0 flex-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[11px] font-mono text-[var(--color-editor-fg)]"
            />
            <input
              type="text"
              value={restoreTargetDir}
              onChange={(e) => setRestoreTargetDir(e.target.value)}
              placeholder="New isolated target profile dir"
              className="min-w-0 flex-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[11px] font-mono text-[var(--color-editor-fg)]"
            />
            <button
              type="button"
              disabled={Boolean(busyAction) || !restoreArchiveDir.trim() || !restoreTargetDir.trim()}
              onClick={() =>
                void (async () => {
                  const ok = await confirmDialog({
                    title: 'Restore Profile Snapshot?',
                    message: `Verify and restore '${restoreArchiveDir.trim()}' into new isolated directory '${restoreTargetDir.trim()}'? Credentials must be reconnected after opening.`,
                    confirmLabel: 'Restore Isolated',
                  });
                  if (!ok) return;
                  setActionError(null);
                  setBusyAction('restore');
                  try {
                    const rep = await daemonClient.shared.restoreStorageBackup(restoreArchiveDir.trim(), restoreTargetDir.trim());
                    showToast?.(`Restored ${rep.restored_entries} entries (${rep.sqlite_files} DB, ${rep.cas_files} CAS, ${rep.dataset_files} dataset). Reconnect vault before use.`);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    setActionError(`Restore failed: ${msg}`);
                    showToast?.(`Restore failed: ${msg}`);
                  } finally {
                    setBusyAction(null);
                  }
                })()
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'restore' && <Loader2 className="size-3 animate-spin" />}
              <span>Restore</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-3.5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-editor-fg)]">
              <Database className="size-3.5 text-task-active" />
              <span>Clean Temporary Cache &amp; Optimize Storage</span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--color-fg-muted)]">
              Clears expired cache entries and activity logs older than 14 days to reclaim disk space. Keeps all your chats and tasks intact.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() =>
              void runPrune('compact', {
                prune_expired_commands: true,
                prune_outbox_messages: true,
                prune_telemetry_older_than_days: 14,
                vacuum: true,
              })
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-task-active px-3 py-1.5 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busyAction === 'compact' ? <Loader2 className="size-3.5 animate-spin" /> : <HardDrive className="size-3.5" />}
            <span>Compact Now</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-3.5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-editor-fg)]">
              <Trash2 className="size-3.5 text-task-failed" />
              <span>Delete Completed Tasks &amp; Old Chats (&gt; 30 days)</span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--color-fg-muted)]">
              Permanently removes finished tasks and inactive chats older than 30 days to free disk space.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={async () => {
              const ok = await confirmDialog({
                title: 'Prune old data',
                message: 'Delete completed tasks and inactive sessions older than 30 days?',
                confirmLabel: 'Prune 30d+',
                danger: true,
              });
              if (!ok) return;
              void runPrune('prune30', {
                prune_expired_commands: true,
                prune_outbox_messages: true,
                prune_terminal_tasks_older_than_days: 30,
                prune_sessions_older_than_days: 30,
                prune_telemetry_older_than_days: 30,
                vacuum: true,
              });
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-task-failed/40 bg-task-failed/10 px-3 py-1.5 text-[11px] font-medium text-task-failed hover:bg-task-failed/20 disabled:opacity-50 cursor-pointer"
          >
            {busyAction === 'prune30' ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            <span>Prune 30d+</span>
          </button>
        </div>
      </div>
    </div>
  );
};
