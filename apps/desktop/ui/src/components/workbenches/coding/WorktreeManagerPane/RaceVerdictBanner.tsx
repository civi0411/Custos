import React from 'react';
import { Trophy, X } from 'lucide-react';
import type { daemonClient } from '@/api/daemon_client';

export interface RaceVerdictBannerProps {
  raceResult: Awaited<ReturnType<typeof daemonClient.runCandidateRace>> | null;
  onDismiss: () => void;
}

export const RaceVerdictBanner: React.FC<RaceVerdictBannerProps> = ({
  raceResult,
  onDismiss,
}) => {
  if (!raceResult) return null;

  return (
    <div className="rounded-xl border border-task-blocked/30 bg-task-blocked/20 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-task-blocked shrink-0" />
          <span className="text-xs font-semibold text-task-blocked">
            Candidate Race Verdict:{' '}
            {raceResult.winner_candidate_id
              ? `Winner: ${raceResult.winner_candidate_id}`
              : 'No Automated Winner'}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-fg-subtle hover:text-fg-editor p-0.5 rounded transition"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        {raceResult.candidate_reports.map((r) => (
          <div
            key={r.candidate_id}
            className={`p-2 rounded-lg border ${
              r.candidate_id === raceResult.winner_candidate_id
                ? 'border-task-blocked/40 bg-task-blocked/10'
                : 'border-border-subtle bg-surface-2/60'
            }`}
          >
            <div className="flex items-center justify-between font-mono">
              <span className="font-semibold text-fg-editor">
                {r.candidate_id} ({r.model_id})
              </span>
              <span
                className={
                  r.test_passed
                    ? 'text-task-active font-medium'
                    : 'text-task-failed font-medium'
                }
              >
                {r.test_passed ? `✓ ${r.tests_succeeded} passed` : `✗ ${r.tests_failed} failed`}
              </span>
            </div>
            <div className="text-[10px] text-fg-muted mt-1">
              Duration: {Math.round(r.execution_duration_ms / 1000)}s | Files: {r.modified_files.length}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
