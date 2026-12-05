import React from 'react';
import { Download, AlertCircle } from 'lucide-react';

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

export interface WorkbenchNotInstalledPlaceholderProps {
  workbenchId: string;
  packageState?: 'disabled' | 'not_installed';
  activating?: boolean;
  error?: string | null;
  onActivate?: () => void;
  onOpenLibrary?: () => void;
}

export const WorkbenchNotInstalledPlaceholder: React.FC<WorkbenchNotInstalledPlaceholderProps> = ({
  workbenchId,
  packageState = 'not_installed',
  activating = false,
  error,
  onActivate,
  onOpenLibrary,
}) => {
  const canonical = canonicalWorkbenchId(workbenchId);
  const contribution = BUILTIN_CONTRIBUTIONS.find((c) => c.canonicalId === canonical);
  const displayName = contribution?.label || workbenchId;
  const isDisabled = packageState === 'disabled';

  return (
    <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center bg-surface-1 text-fg-muted select-none">
      <div className="size-12 rounded-2xl bg-surface-2 border border-border-default flex items-center justify-center mb-4 text-fg-muted">
        <AlertCircle className={`size-6 ${isDisabled ? 'text-task-done' : 'text-task-blocked'}`} />
      </div>
      <h3 className="text-base font-medium text-fg-editor mb-1">
        {isDisabled ? `${displayName} Workbench Disabled` : `${displayName} Workbench Not Installed`}
      </h3>
      <p className="text-xs text-fg-muted max-w-sm mb-5 leading-relaxed">
        {isDisabled
          ? `The ${displayName} workbench is installed on this profile but currently disabled. Re-enable it to restore this view.`
          : contribution?.description ||
            `The ${displayName} domain workbench is an on-demand add-on that must be installed and enabled before use.`}
      </p>
      {error && (
        <div className="mb-4 max-w-sm rounded-md border border-task-failed/30 bg-task-failed/10 px-3 py-1.5 text-[11px] text-task-failed">
          {error}
        </div>
      )}
      <div className="flex items-center gap-2">
        {onActivate && (
          <button
            type="button"
            disabled={activating}
            onClick={onActivate}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-task-active/85 hover:bg-task-active disabled:opacity-50 text-xs font-medium text-on-accent transition cursor-pointer"
          >
            <Download className="size-3.5" />
            {activating
              ? 'Activating...'
              : isDisabled
              ? `Enable ${displayName}`
              : `Install & Enable ${displayName}`}
          </button>
        )}
        {onOpenLibrary && (
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-surface-2 hover:bg-surface-3 text-xs font-medium text-fg-editor border border-border-default transition cursor-pointer"
          >
            Open Workbench Library
          </button>
        )}
      </div>
    </div>
  );
};
