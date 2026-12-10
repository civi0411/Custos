import React from 'react';
import { Download, Loader2, Power } from 'lucide-react';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';

import type { WorkbenchContribution, CanonicalWorkbenchId, WorkbenchId } from '@/types/workbench';
export type { WorkbenchContribution, CanonicalWorkbenchId, WorkbenchId };

import { copilotContribution } from './assistant/contribution';
import { engineeringContribution } from './coding/contribution';
import { researchContribution } from './research/contribution';
import { quantContribution } from './quant/contribution';

export {
  copilotContribution,
  engineeringContribution,
  researchContribution,
  quantContribution,
};

export const BUILTIN_CONTRIBUTIONS: WorkbenchContribution[] = [
  copilotContribution,
  engineeringContribution,
  researchContribution,
  quantContribution,
];

/**
 * Normalizes aliases into their canonical identity:
 * - 'copilot' -> 'assistant'
 * - 'engineering' -> 'coding'
 */
export function canonicalWorkbenchId(id: string): CanonicalWorkbenchId {
  switch (id.toLowerCase()) {
    case 'copilot':
    case 'assistant':
      return 'assistant';
    case 'engineering':
    case 'coding':
      return 'coding';
    case 'research':
      return 'research';
    case 'quant':
      return 'quant';
    default:
      return 'unsupported';
  }
}

/**
 * Returns contributions filtered by the installed/enabled component inventory projection.
 */
export function getActiveContributions(
  installedIds: string[]
): WorkbenchContribution[] {
  const installedCanonical = new Set(
    installedIds.map((id) => canonicalWorkbenchId(id))
  );

  return BUILTIN_CONTRIBUTIONS.filter(
    (c) => c.builtin || installedCanonical.has(c.canonicalId)
  );
}

/** Single-source canonical IDs for all currently installed/enabled workbenches. */
export function getActiveWorkbenchIds(installedIds: string[]): CanonicalWorkbenchId[] {
  return getActiveContributions(installedIds).map((c) => c.canonicalId);
}

/**
 * Maps an Orca tab type to its responsible canonical workbench dynamically from registered contributions,
 * or null if it is a cross-cutting host tab (like chat, conversation, tasks, browser, notes, fleet).
 */
export function getWorkbenchForTabType(tabType: string): CanonicalWorkbenchId | null {
  for (const contribution of BUILTIN_CONTRIBUTIONS) {
    if (contribution.supportedTabTypes.includes(tabType)) {
      return contribution.canonicalId;
    }
  }
  return null;
}

const WORKBENCH_ESSENTIALS: Record<string, string[]> = {
  coding: ['Worktrees & Git', 'Code & Diff', 'Terminal & Coding Agents'],
  research: ['Notebook', 'Sources & Claims', 'Reproducible Runs'],
  quant: ['Alpha Studio', 'Backtest Tearsheet', 'Risk & Ledger'],
};

export interface WorkbenchNotInstalledPlaceholderProps {
  workbenchId: string;
  packageState?: 'disabled' | 'bundled_ready' | 'not_installed';
  activating?: boolean;
  error?: string | null;
  onActivate?: () => void;
}

export const WorkbenchNotInstalledPlaceholder: React.FC<WorkbenchNotInstalledPlaceholderProps> = ({
  workbenchId,
  packageState = 'not_installed',
  activating = false,
  error,
  onActivate,
}) => {
  const canonical = canonicalWorkbenchId(workbenchId);
  const contribution = BUILTIN_CONTRIBUTIONS.find((c) => c.canonicalId === canonical);
  const displayName = contribution?.label || workbenchId;
  const essentials = WORKBENCH_ESSENTIALS[canonical] || [];
  const isDisabled = packageState === 'disabled';
  const isBundled = packageState === 'bundled_ready';
  const isLocalReady = isDisabled || isBundled;

  return (
    <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center bg-canvas text-fg-muted select-none">
      <div className="size-16 rounded-2xl bg-surface-1 border border-border-subtle flex items-center justify-center mb-4">
        <WorkbenchOwlIcon workbench={canonical} className="size-11" />
      </div>
      <h3 className="text-base font-semibold text-fg-editor mb-1.5">
        {isDisabled ? `${displayName} Workbench Turned Off` : `${displayName} Workbench`}
      </h3>
      <p className="text-xs text-fg-muted max-w-sm mb-4 leading-relaxed">
        {isDisabled
          ? `${displayName} is installed on this host (0 RAM / 0 CPU while off). Enable it to restore immediately.`
          : isBundled
          ? `${contribution?.description ? `${contribution.description} ` : ''}Included on this host (0 RAM / 0 DB until enabled).`
          : contribution?.description || `Download the ${displayName} package to open it on this host.`}
      </p>
      {essentials.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 mb-5 max-w-md">
          {essentials.map((item) => (
            <span
              key={item}
              className="rounded-full border border-border-subtle bg-surface-1 px-2.5 py-0.5 text-[11px] text-fg-muted"
            >
              {item}
            </span>
          ))}
        </div>
      )}
      {error && (
        <div className="mb-4 max-w-sm rounded-md border border-task-failed/30 bg-task-failed/10 px-3 py-1.5 text-[11px] text-task-failed">
          {error}
        </div>
      )}
      {onActivate && (
        <button
          type="button"
          disabled={activating}
          onClick={onActivate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-task-active/90 hover:bg-task-active disabled:opacity-60 text-xs font-medium text-on-accent transition cursor-pointer"
        >
          {activating ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : isLocalReady ? (
            <Power className="size-3.5" />
          ) : (
            <Download className="size-3.5" />
          )}
          {activating
            ? isLocalReady ? `Enabling ${displayName}...` : `Downloading ${displayName}...`
            : isLocalReady
            ? `Enable ${displayName}`
            : `Download ${displayName}`}
        </button>
      )}
    </div>
  );
};
