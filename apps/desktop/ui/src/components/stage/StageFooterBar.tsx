import React from 'react';
import { Check, Lock, Pin, Send } from 'lucide-react';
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
}) => (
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
            className="rounded bg-workbench-accent px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90 cursor-pointer"
          >
            {confirmRequest.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    ) : (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {podActions.map((entry) => {
            const isPrimary = entry.action.id === primaryActionId;
            return (
              <button
                key={`${entry.workbenchId}:${entry.action.id}`}
                type="button"
                disabled={entry.locked || busyActionId === entry.action.id}
                onClick={() => void onRunAction(entry)}
                title={
                  entry.locked
                    ? `Enable ${entry.workbenchId} workbench pod to run this action`
                    : entry.action.summary(artifact)
                }
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                  isPrimary
                    ? 'bg-workbench-accent text-white hover:opacity-90'
                    : 'border border-border-subtle bg-surface-2 text-fg-editor hover:bg-surface-3'
                }`}
              >
                {entry.locked && <Lock className="size-3" />}
                <span>{busyActionId === entry.action.id ? 'Running…' : entry.action.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {canApproveCurrentDeliverable && (
            <button
              type="button"
              onClick={() => void onApproveDeliverable()}
              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 cursor-pointer"
              title="Approve this deliverable item"
            >
              <Check className="size-3" />
              <span>Approve</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void host.pinToBlackboard(artifact)}
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-0 px-2 py-1 text-[11px] text-fg-default hover:bg-surface-2 cursor-pointer"
            title="Pin deliverable to Team Blackboard"
          >
            <Pin className="size-3" />
            <span>Pin</span>
          </button>
          <button
            type="button"
            onClick={() => host.askAgent(`Regarding "${artifact.title}" (v${artifact.version}): `)}
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-0 px-2 py-1 text-[11px] text-fg-default hover:bg-surface-2 cursor-pointer"
            title="Reference artifact in chat input"
          >
            <Send className="size-3" />
            <span>Ask</span>
          </button>
        </div>
      </div>
    )}
  </div>
);
