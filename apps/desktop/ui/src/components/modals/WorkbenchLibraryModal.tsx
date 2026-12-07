import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  Sparkles,
  Layers,
  Power,
  Loader2,
  Download,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import {
  BUILTIN_CONTRIBUTIONS,
  canonicalWorkbenchId,
} from '@/components/workbenches/registry';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import type { ActiveWorkbench } from '@/types/workbench';

const WORKBENCH_PREREQS: Record<string, string> = {
  assistant: 'Core Runtime (Built-in)',
  coding: 'Git Workspace',
  research: 'Python Kernel (Lazy)',
  quant: 'Market Data & Local Ledger',
};

export const WorkbenchLibraryModal: React.FC = () => {
  const {
    isWorkbenchLibraryOpen,
    setIsWorkbenchLibraryOpen,
    installedWorkbenches,
    workbenchStates,
    refreshInstalledWorkbenches,
    setActiveWorkbench,
    activeWorkbench,
    showToast,
  } = useAppContext();

  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!isWorkbenchLibraryOpen) return null;

  const installedCanonical = new Set(
    (installedWorkbenches || []).map((id) => canonicalWorkbenchId(id))
  );

  const handleAction = async (
    canonicalId: string,
    state: 'builtin' | 'active' | 'disabled' | 'not_installed'
  ) => {
    setLoadingId(canonicalId);
    setActionError(null);
    try {
      if (state === 'active') {
        await daemonClient.disablePackage(canonicalId);
        const modeAlias: ActiveWorkbench =
          canonicalId === 'coding' ? 'engineering' : (canonicalId as ActiveWorkbench);
        if (activeWorkbench === modeAlias || activeWorkbench === (canonicalId as ActiveWorkbench)) {
          setActiveWorkbench('copilot');
        }
        showToast?.(`Disabled ${canonicalId} workbench. Existing tasks & data remain preserved.`);
      } else if (state === 'disabled') {
        await daemonClient.enablePackage(canonicalId);
        showToast?.(`Enabled ${canonicalId} workbench.`);
      } else {
        await daemonClient.installPackage(canonicalId);
        await daemonClient.enablePackage(canonicalId);
        showToast?.(`Installed and enabled ${canonicalId} workbench.`);
      }
      await refreshInstalledWorkbenches();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setActionError(`Failed to update '${canonicalId}': ${msg}`);
    } finally {
      setLoadingId(null);
    }
  };

  const handleOpenWorkbench = (canonicalId: string) => {
    const targetMode: ActiveWorkbench =
      canonicalId === 'coding'
        ? 'engineering'
        : canonicalId === 'assistant'
        ? 'copilot'
        : (canonicalId as ActiveWorkbench);
    setActiveWorkbench(targetMode);
    setIsWorkbenchLibraryOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-overlay-backdrop backdrop-blur-xs p-4 duration-150"
      onClick={() => setIsWorkbenchLibraryOpen(false)}
      onKeyDown={(e) => { if (e.key === 'Escape') setIsWorkbenchLibraryOpen(false); }}
    >
      <div
        className="relative w-full max-w-2xl bg-surface-1 border border-border-subtle rounded-xl shadow-2xl overflow-hidden flex flex-col text-fg-editor"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="workbench-library-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-surface-1">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-surface-2/60 border border-border-subtle flex items-center justify-center text-fg-editor">
              <Layers className="size-4" />
            </div>
            <div>
              <h2 id="workbench-library-title" className="text-sm font-semibold text-fg-editor tracking-tight">
                Workbench Library
              </h2>
              <p className="text-xs text-fg-muted">
                Extend Custos with specialized domain tools, verifiers, and UI panes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsWorkbenchLibraryOpen(false)}
            className="p-1 rounded-md text-fg-muted hover:text-fg-editor hover:bg-surface-2/60 transition cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Content list */}
        <div className="p-6 space-y-3.5 max-h-[70vh] overflow-y-auto">
          {actionError && (
            <div className="flex items-start gap-2 rounded-lg border border-task-failed/30 bg-task-failed/10 px-3.5 py-2.5 text-xs text-task-failed">
              <AlertTriangle className="size-4 shrink-0 text-task-failed mt-0.5" />
              <span className="flex-1 leading-relaxed">{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="text-task-failed/70 hover:text-fg-editor cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {BUILTIN_CONTRIBUTIONS.map((contrib) => {
            const pkgState = contrib.builtin
              ? 'builtin'
              : workbenchStates?.[contrib.canonicalId] ||
                (installedCanonical.has(contrib.canonicalId) ? 'active' : 'not_installed');
            const isActive = pkgState === 'builtin' || pkgState === 'active';
            const isDisabled = pkgState === 'disabled';

            return (
              <div
                key={contrib.canonicalId}
                className={`flex items-start justify-between gap-4 p-4 rounded-lg border transition ${
                  isActive
                    ? 'bg-surface-2/40 border-border-subtle'
                    : 'bg-canvas-inset border-border-subtle hover:border-border-subtle'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`size-10 rounded-lg flex items-center justify-center shrink-0 border ${
                      isActive
                        ? 'bg-surface-2 border-border-subtle text-fg-editor'
                        : 'bg-surface-2/60 border-border-subtle text-fg-muted opacity-75'
                    }`}
                  >
                    <WorkbenchOwlIcon workbench={contrib.canonicalId} className="size-7" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-sm font-medium text-fg-editor">
                        {contrib.label}
                      </span>
                      {pkgState === 'builtin' ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-2 text-fg-muted border border-border-subtle">
                          Built-in Core
                        </span>
                      ) : pkgState === 'active' ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-active/15 text-task-active border border-task-active/25">
                          Active
                        </span>
                      ) : isDisabled ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-blocked/15 text-task-blocked border border-task-blocked/25">
                          Installed (Disabled)
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-done/15 text-task-done border border-task-done/25">
                          On-Demand
                        </span>
                      )}
                      {WORKBENCH_PREREQS[contrib.canonicalId] && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-surface-2 text-fg-muted border border-border-subtle">
                          {WORKBENCH_PREREQS[contrib.canonicalId]}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-fg-muted max-w-md leading-relaxed">
                      {contrib.description}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2 pt-0.5">
                  {pkgState === 'builtin' ? (
                    <div className="flex items-center gap-1.5 text-xs text-fg-muted font-medium px-2.5 py-1">
                      <CheckCircle2 className="size-4 text-task-active" />
                      <span>Always On</span>
                    </div>
                  ) : (
                    <>
                      {pkgState === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleOpenWorkbench(contrib.canonicalId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-surface-2 hover:bg-surface-2 text-fg-editor border border-border-subtle transition cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="size-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={loadingId === contrib.canonicalId}
                        onClick={() => handleAction(contrib.canonicalId, pkgState)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                          loadingId === contrib.canonicalId
                            ? 'opacity-50 cursor-not-allowed bg-surface-2/60 text-fg-muted'
                            : pkgState === 'active'
                            ? 'bg-task-failed/10 hover:bg-task-failed/20 text-task-failed border border-task-failed/20'
                            : pkgState === 'disabled'
                            ? 'bg-task-blocked/15 hover:bg-task-blocked/25 text-task-blocked border border-task-blocked/30'
                            : 'bg-task-active/15 hover:bg-task-active/25 text-task-active border border-task-active/30'
                        }`}
                      >
                        {loadingId === contrib.canonicalId ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            <span>Applying...</span>
                          </>
                        ) : pkgState === 'active' ? (
                          <>
                            <Power className="size-3.5 text-task-failed" />
                            <span>Disable</span>
                          </>
                        ) : pkgState === 'disabled' ? (
                          <>
                            <Power className="size-3.5 text-task-blocked" />
                            <span>Enable</span>
                          </>
                        ) : (
                          <>
                            <Download className="size-3.5 text-task-active" />
                            <span>Install &amp; Enable</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-border-subtle bg-surface-1/60 text-xs text-fg-muted">
          <div className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-task-blocked" />
            <span>Workbenches share your tasks and history.</span>
          </div>
          <button
            type="button"
            onClick={() => setIsWorkbenchLibraryOpen(false)}
            className="px-3 py-1 rounded bg-surface-2 hover:bg-surface-2 text-fg-editor text-xs font-medium transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
