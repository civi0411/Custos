import React, { useState } from 'react';
import { Check, Lock, MoreHorizontal, Pin, Send } from 'lucide-react';
import type { StageActionDescriptor, StageArtifact, StageConfirmRequest, StageHost } from '@/types/stage';

interface StageFooterBarProps {
  artifact: StageArtifact;
  podActions: Array<{ workbenchId: string; action: StageActionDescriptor; locked: boolean }>;
  primaryActionId?: string;
  busyActionId: string | null;
  confirmRequest: (StageConfirmRequest & { resolve: (ok: boolean) => void }) | null;
  canApproveCurrentDeliverable: boolean;
  host: StageHost;
  onResolveConfirm: (ok: boolean) => void;
  onRunAction: (entry: { workbenchId: string; action: StageActionDescriptor; locked: boolean }) => Promise<void>;
  onApproveDeliverable: () => Promise<void>;
}

export const StageFooterBar: React.FC<StageFooterBarProps> = ({
  artifact,
  podActions,
  primaryActionId,
  busyActionId,
  confirmRequest,
  canApproveCurrentDeliverable,
  host,
  onResolveConfirm,
  onRunAction,
  onApproveDeliverable,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const primaryEntry = podActions.find((entry) => entry.action.id === primaryActionId);
  const secondaryEntries = podActions.filter((entry) => entry.action.id !== primaryActionId);

  return (
  <div className="shrink-0 border-t border-border-subtle bg-surface-1/90 px-2.5 py-1.5">
    {confirmRequest ? (
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1 text-[11.5px] text-fg-editor">
          <span className="font-semibold">{confirmRequest.title}:</span>{' '}
          <span className="text-fg-muted">{confirmRequest.summary}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onResolveConfirm(false)}
            className="rounded border border-border-subtle px-2 py-0.5 text-[11px] text-fg-muted hover:bg-surface-2 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onResolveConfirm(true)}
            className="rounded bg-workbench-accent px-2.5 py-0.5 text-[11px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
          >
            {confirmRequest.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    ) : (
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {primaryEntry && (
            <button
              type="button"
              disabled={primaryEntry.locked || busyActionId === primaryEntry.action.id}
              onClick={() => void onRunAction(primaryEntry)}
              title={
                primaryEntry.locked
                  ? `Enable ${primaryEntry.workbenchId} workbench pod to run this action`
                  : primaryEntry.action.summary(artifact)
              }
              className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent transition hover:opacity-90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
            >
              {primaryEntry.locked && <Lock className="size-3" />}
              <span>{busyActionId === primaryEntry.action.id ? 'Running…' : primaryEntry.action.label}</span>
            </button>
          )}
          {canApproveCurrentDeliverable && (
            <button
              type="button"
              onClick={() => void onApproveDeliverable()}
              className="inline-flex items-center gap-1 rounded bg-task-active px-2 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
              title="Approve this deliverable item"
            >
              <Check className="size-3" />
              <span>Approve</span>
            </button>
          )}
        </div>

        <div className="relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => host.askAgent(`Regarding "${artifact.title}" (v${artifact.version}): `)}
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-0 px-2 py-1 text-[11px] text-fg-default hover:bg-surface-2 cursor-pointer"
            title="Reference artifact in chat input"
          >
            <Send className="size-3" />
            <span>Ask</span>
          </button>
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="More artifact actions"
            aria-expanded={moreOpen}
            className="inline-flex size-6 items-center justify-center rounded border border-border-subtle bg-surface-0 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <MoreHorizontal className="size-3.5" />
          </button>
          {moreOpen && (
            <div className="absolute bottom-full right-0 mb-1.5 z-40 min-w-[180px] rounded-lg border border-border-default bg-surface-1 p-1 shadow-xl">
              {secondaryEntries.map((entry) => (
                <button
                  key={`${entry.workbenchId}:${entry.action.id}`}
                  type="button"
                  disabled={entry.locked || busyActionId === entry.action.id}
                  onClick={() => { setMoreOpen(false); void onRunAction(entry); }}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] text-fg-editor hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  {entry.locked && <Lock className="size-3 shrink-0" />}
                  <span className="truncate">{busyActionId === entry.action.id ? 'Running…' : entry.action.label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => { setMoreOpen(false); void host.pinToBlackboard(artifact); }}
                className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer"
              >
                <Pin className="size-3 shrink-0" />
                <span>Pin to Blackboard</span>
              </button>
            </div>
          )}
        </div>
      </div>
    )}
  </div>
  );
};
