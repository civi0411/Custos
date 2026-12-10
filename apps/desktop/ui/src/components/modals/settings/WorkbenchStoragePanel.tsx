import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Eraser,
  Layers,
  Loader2,
  Moon,
  Power,
  Trash2,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { BUILTIN_CONTRIBUTIONS, canonicalWorkbenchId } from '@/components/workbenches/registry';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { useAppContext } from '@/context/AppContext';
import type { ActiveWorkbench } from '@/types/workbench';

interface WorkbenchStorageStats {
  total: number;
  sqlite: number;
  datasets: number;
  indexes: number;
  quota: number;
}

const EMPTY_STATS: WorkbenchStorageStats = { total: 0, sqlite: 0, datasets: 0, indexes: 0, quota: 0 };

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export interface WorkbenchStoragePanelProps {
  onMutated?: () => void;
}

/**
 * Unified lifecycle & 4-tier storage controls for all workbenches inside Settings → Storage.
 */
export const WorkbenchStoragePanel: React.FC<WorkbenchStoragePanelProps> = ({ onMutated }) => {
  const {
    workbenchStates,
    installedWorkbenches,
    activeWorkbench,
    setActiveWorkbench,
    activateWorkbench,
    refreshInstalledWorkbenches,
    showToast,
  } = useAppContext();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statsById, setStatsById] = useState<Record<string, WorkbenchStorageStats>>({});
  const [runtimeLoadedById, setRuntimeLoadedById] = useState<Record<string, boolean>>({});

  const refreshTelemetry = useCallback(async () => {
    try {
      const [inv, clusterRes] = await Promise.all([
        daemonClient.listPackageInventory(),
        daemonClient.shared.listClusters().catch(() => ({ clusters: [] })),
      ]);
      const stats: Record<string, WorkbenchStorageStats> = {};
      for (const item of inv.items || []) {
        stats[canonicalWorkbenchId(item.component_id)] = {
          total: typeof item.db_bytes === 'number' ? item.db_bytes : 0,
          sqlite: typeof item.sqlite_bytes === 'number' ? item.sqlite_bytes : 0,
          datasets: typeof item.dataset_bytes === 'number' ? item.dataset_bytes : 0,
          indexes: typeof item.index_bytes === 'number' ? item.index_bytes : 0,
          quota: typeof item.quota_bytes === 'number' ? item.quota_bytes : 0,
        };
      }
      const loaded: Record<string, boolean> = {};
      for (const cl of clusterRes?.clusters || []) {
        const cid = canonicalWorkbenchId(cl.workbench_id);
        loaded[cid] = Boolean(cl.runtime_loaded);
        if (stats[cid] && !stats[cid].quota && typeof cl.quota_bytes === 'number') {
          stats[cid].quota = cl.quota_bytes;
        }
      }
      setStatsById(stats);
      setRuntimeLoadedById(loaded);
    } catch {
      // Non-fatal: panel still renders profile state from AppContext
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();
    return daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'domain_data_updated' && ev.topic === 'packages') {
        void refreshTelemetry();
      }
    });
  }, [refreshTelemetry]);

  const runAction = async (id: string, fn: () => Promise<string>) => {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const msg = await fn();
      await refreshInstalledWorkbenches();
      await refreshTelemetry();
      onMutated?.();
      showToast?.(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const resetToCopilotIfViewing = (canonicalId: string) => {
    const alias: ActiveWorkbench =
      canonicalId === 'coding' ? 'engineering' : (canonicalId as ActiveWorkbench);
    if (activeWorkbench === alias || activeWorkbench === (canonicalId as ActiveWorkbench)) {
      setActiveWorkbench('copilot');
    }
  };

  const activeCanonical = new Set((installedWorkbenches || []).map((id) => canonicalWorkbenchId(id)));

  return (
    <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-editor-fg)]">
          <Layers className="size-3.5 text-task-active shrink-0" />
          <span>Workbenches &amp; Isolated Storage</span>
        </div>
        <span className="font-mono text-[10px] text-[var(--color-fg-muted)]">
          Turn off, hibernate RAM, or purge per-domain DB
        </span>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-[11px] text-task-failed">
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
        </div>
      )}

      <div className="divide-y divide-[var(--color-border-muted)]/60">
        {BUILTIN_CONTRIBUTIONS.map((c) => {
          const cid = c.canonicalId;
          const pkgState = c.builtin
            ? 'builtin'
            : workbenchStates?.[cid] || (activeCanonical.has(cid) ? 'active' : 'not_installed');
          const stats = statsById[cid] ?? EMPTY_STATS;
          const isBusy = busyId === cid;
          const isLoaded = runtimeLoadedById[cid];
          const isActive = pkgState === 'builtin' || pkgState === 'active';

          return (
            <div key={cid} className="flex flex-wrap items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <WorkbenchOwlIcon workbench={cid} className={`size-5 shrink-0 ${isActive ? '' : 'opacity-65'}`} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-[var(--color-editor-fg)]">{c.label}</span>
                    <span className="rounded px-1.5 py-0.5 font-mono text-[10px] bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]">
                      {pkgState === 'builtin'
                        ? 'Built-in'
                        : pkgState === 'active'
                        ? isLoaded === false ? 'Active · Sleeping' : 'Active'
                        : pkgState === 'disabled'
                        ? 'Turned Off · 0 RAM'
                        : pkgState === 'bundled_ready'
                        ? 'Ready · 0 RAM'
                        : 'Not Installed'}
                    </span>
                    {!c.builtin && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--color-fg-subtle)]">
                        <Database className="size-2.5 shrink-0" />
                        {formatBytes(stats.total)}
                        {stats.quota > 0 ? ` / ${formatBytes(stats.quota)}` : ''}
                        {stats.datasets > 0 || stats.indexes > 0
                          ? ` (DB ${formatBytes(stats.sqlite)} · DS ${formatBytes(stats.datasets)} · Idx ${formatBytes(stats.indexes)})`
                          : ''}
                      </span>
                    )}
                  </div>
                  {!c.builtin && stats.quota > 0 && (
                    <div className="mt-1.5 flex items-center gap-2 max-w-[220px]">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--color-surface-3)]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            stats.total / stats.quota > 0.85
                              ? 'bg-task-blocked'
                              : 'bg-task-active/80'
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(stats.total > 0 ? 2 : 0, (stats.total / stats.quota) * 100)).toFixed(1)}%`,
                          }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-[var(--color-fg-subtle)]">
                        {Math.min(100, (stats.total / stats.quota) * 100).toFixed(0)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {!c.builtin && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {pkgState === 'active' ? (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busyId) || isLoaded === false}
                        onClick={() => void runAction(cid, async () => {
                          await daemonClient.shared.hibernateCluster(cid);
                          return `Hibernated ${c.label} runtime (0 RAM; data preserved).`;
                        })}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[10.5px] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] cursor-pointer disabled:opacity-45"
                      >
                        <Moon className="size-3" />
                        <span>{isLoaded === false ? 'Sleeping' : 'Hibernate'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => void runAction(cid, async () => {
                          await daemonClient.disablePackage(cid);
                          resetToCopilotIfViewing(cid);
                          return `Turned off ${c.label} workbench (data preserved).`;
                        })}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[10.5px] text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] cursor-pointer disabled:opacity-45"
                      >
                        {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Power className="size-3" />}
                        <span>Turn Off</span>
                      </button>
                      {stats.indexes > 0 && (
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => void runAction(cid, async () => {
                            const r = await daemonClient.shared.clearWorkbenchRebuildableIndexes(cid);
                            return `Cleared ${c.label} indexes (${formatBytes(r?.reclaimed_bytes || 0)} freed).`;
                          })}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[10.5px] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] cursor-pointer disabled:opacity-45"
                        >
                          <Eraser className="size-3" />
                          <span>Clear Indexes</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void runAction(cid, async () => {
                        await activateWorkbench(cid);
                        return pkgState === 'not_installed'
                          ? `Installed and enabled ${c.label} workbench.`
                          : `Enabled ${c.label} workbench.`;
                      })}
                      className="inline-flex items-center gap-1 rounded-md border border-task-active/35 bg-task-active/15 px-2.5 py-1 text-[10.5px] font-medium text-task-active hover:bg-task-active/25 cursor-pointer disabled:opacity-45"
                    >
                      {isBusy ? <Loader2 className="size-3 animate-spin" /> : pkgState === 'not_installed' ? <Download className="size-3" /> : <Power className="size-3" />}
                      <span>{pkgState === 'not_installed' ? 'Install & Enable' : 'Enable'}</span>
                    </button>
                  )}

                  {(pkgState === 'active' || pkgState === 'disabled') && (
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void runAction(cid, async () => {
                        await daemonClient.uninstallPackage(cid, false);
                        resetToCopilotIfViewing(cid);
                        return `Uninstalled ${c.label} runtime (isolated DB preserved).`;
                      })}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[10.5px] text-[var(--color-fg-muted)] hover:text-task-failed cursor-pointer disabled:opacity-45"
                    >
                      <span>Uninstall</span>
                    </button>
                  )}

                  {stats.total > 0 && (
                    confirmPurgeId === cid ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => {
                            setConfirmPurgeId(null);
                            void runAction(cid, async () => {
                              const r = await daemonClient.uninstallPackage(cid, true);
                              resetToCopilotIfViewing(cid);
                              return `Purged ${c.label} isolated DB (${formatBytes((r?.reclaimed_package_bytes || 0) + (r?.reclaimed_db_bytes || 0))} freed).`;
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-task-failed/50 bg-task-failed px-2 py-1 text-[10.5px] font-medium text-on-accent hover:opacity-90 cursor-pointer disabled:opacity-45"
                        >
                          Confirm Purge
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmPurgeId(null)}
                          className="inline-flex items-center rounded-md border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-2 py-1 text-[10.5px] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => setConfirmPurgeId(cid)}
                        className="inline-flex items-center gap-1 rounded-md border border-task-failed/30 bg-task-failed/10 px-2 py-1 text-[10.5px] text-task-failed hover:bg-task-failed/20 cursor-pointer disabled:opacity-45"
                      >
                        <Trash2 className="size-3" />
                        <span>Purge DB</span>
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
