import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Cpu, ShieldCheck, ShieldAlert } from 'lucide-react';

export interface ProofReceiptSummary {
  id: string;
  verifier_id: string;
  status: string;
  passed: boolean;
  details?: string;
}

export interface BossOiExplainSummary {
  selected_topology?: string;
  estimated_tokens?: number;
  estimated_usd?: number;
  candidate_count?: number;
  rationale?: string;
  rejected?: Array<{ topology?: string; reason?: string }>;
}

/**
 * Progressive-disclosure intelligence strip for Boss turns:
 * 1. Single-line collapsible OI Strategy Strip (v1.oi.explain)
 * 2. Real deterministic Proof Receipt pills (VerificationClaim vclaim_*)
 * Stays hidden on simple direct T1 turns with no orchestration or proofs.
 */
export const BossIntelligenceStrip: React.FC<{
  explain?: BossOiExplainSummary | null;
  proofs?: ProofReceiptSummary[];
  autonomyLevel?: string;
}> = ({ explain, proofs = [], autonomyLevel = 'l4_approver' }) => {
  const [open, setOpen] = useState(false);
  const hasExplain = Boolean(explain?.selected_topology);
  const hasProofs = proofs.length > 0;
  if (!hasExplain && !hasProofs) return null;

  const autonomyBadge =
    autonomyLevel === 'l2_collaborator'
      ? 'Auto-run safe'
      : autonomyLevel === 'l3_consultant'
        ? 'Suggest only'
        : 'Ask before changes';

  return (
    <div className="space-y-1.5">
      {hasExplain && (
        <div className="rounded-lg border border-border-subtle bg-surface-1/75 overflow-hidden">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[10.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
            aria-expanded={open}
          >
            {open ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
            <Cpu className="size-3 shrink-0 text-emerald-500 dark:text-amber-400" />
            <span className="font-mono text-fg-editor">OI · {explain?.selected_topology}</span>
            {typeof explain?.estimated_tokens === 'number' && (
              <span className="font-mono">~{explain.estimated_tokens} tok</span>
            )}
            {typeof explain?.estimated_usd === 'number' && (
              <span className="font-mono">${explain.estimated_usd.toFixed(3)}</span>
            )}
            <span className="ml-auto rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
              {autonomyBadge}
            </span>
          </button>
          {open && (
            <div className="border-t border-border-subtle px-3 py-2 text-[11px] text-fg-muted space-y-1">
              {explain?.rationale && <p className="text-fg-editor">{explain.rationale}</p>}
              {Array.isArray(explain?.rejected) && explain!.rejected!.length > 0 && (
                <div className="space-y-0.5 font-mono text-[10px]">
                  {explain!.rejected!.slice(0, 4).map((r, i) => (
                    <div key={i} className="truncate">
                      × {r.topology ?? 'candidate'}: {r.reason ?? 'pruned'}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {hasProofs && (
        <div className="flex flex-wrap items-center gap-1.5">
          {proofs.map((proof) => (
            <span
              key={proof.id}
              title={proof.details || `${proof.verifier_id} (${proof.id})`}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                proof.passed
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-task-failed/30 bg-task-failed/10 text-task-failed'
              }`}
            >
              {proof.passed ? <ShieldCheck className="size-3 shrink-0" /> : <ShieldAlert className="size-3 shrink-0" />}
              <span>{proof.verifier_id}</span>
              <span className="opacity-65">{proof.id.slice(0, 10)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
