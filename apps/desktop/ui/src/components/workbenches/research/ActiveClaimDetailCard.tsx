import React from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import type { ResearchClaim, ClaimGroundingLevel } from '@/types/research';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';

export interface ActiveClaimDetailCardProps {
  claim: ResearchClaim;
  sessionId?: string;
  copiedProof: boolean;
  renderLevelBadge: (level: ClaimGroundingLevel) => React.ReactNode;
  onCopyProof: (uri: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
  onShowToast?: (msg: string) => void;
}

export const ActiveClaimDetailCard: React.FC<ActiveClaimDetailCardProps> = ({
  claim,
  sessionId,
  copiedProof,
  renderLevelBadge,
  onCopyProof,
  onAskAgent,
  onOpenTab,
  onShowToast,
}) => (
  <>
    <ArtifactAgentBar
      title="Claim Verification & Synthesis"
      sessionId={sessionId}
      sourceTabId="findings"
      onAskAgent={onAskAgent}
      onNavigate={onOpenTab}
      onShowToast={onShowToast}
      delegatePersonaId="integrity-reviewer"
      delegatePrompt={`Verify research claim "${claim.statement}" (id: ${claim.id}, level: ${claim.level}) against anchored passages and source papers, reporting any unsupported assumptions.`}
      jobActions={[
        {
          jobId: 'research__source_qa',
          label: 'Cite & Ground Sources',
          lens: 'research',
          getInputs: () => ({
            source_locator: claim.id,
            question: `Find primary literature evidence supporting or refuting claim: "${claim.statement}"`,
          }),
        },
        {
          jobId: 'research__research_to_code',
          label: 'Prepare Synthesis Handoff',
          lens: 'research',
          navigateOnSuccess: 'synthesis',
          getInputs: () => ({
            verified_claims: [claim.id],
            target_system: 'workspace',
          }),
        },
      ]}
      steerActions={[
        {
          id: 'verify-alce',
          label: 'Verify ALCE Entailment',
          prompt: `Run ALCE lexical verification on claim "${claim.id}" ("${claim.statement}") using \`research_verify_claim\` and search anchored literature passages if ungrounded (${claim.level}).`,
        },
        {
          id: 'counter-evidence',
          label: 'Find Counter-Evidence',
          prompt: `Search our literature sources and open science for any boundary conditions or counter-evidence to claim "${claim.statement}" (id: ${claim.id}), then record findings via \`research_propose_claim\`.`,
        },
        {
          id: 'draft-synthesis',
          label: 'Save to Synthesis',
          prompt: `Create or update a Research Synthesis Proposal summarizing claim ${claim.id} ("${claim.statement}") via \`research_save_synthesis_proposal\` so it appears in the Synthesis pane.`,
        },
      ]}
    />

    <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-5 space-y-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {renderLevelBadge(claim.level)}
          <span className="text-[11px] font-mono text-[var(--color-fg-subtle)]">
            ID: {claim.id.slice(0, 12)}…
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--color-fg-muted)]">Confidence:</span>
          <span className="font-mono text-xs font-bold text-task-active">
            {Math.round(claim.confidenceScore * 100)}%
          </span>
        </div>
      </div>

      <p className="text-sm lg:text-base font-semibold leading-relaxed text-[var(--color-editor-fg)]">
        {claim.statement}
      </p>

      <div className="space-y-1.5 pt-1">
        <div className="flex justify-between text-[10px] text-[var(--color-fg-subtle)] font-mono">
          <span className={claim.level === 'L0_UNGROUNDED' ? 'text-task-failed font-semibold' : ''}>L0 Ungrounded</span>
          <span className={claim.level === 'L1_CITED' ? 'text-task-blocked font-semibold' : ''}>L1 Cited</span>
          <span className={claim.level === 'L2_VERIFIED' ? 'text-task-active font-semibold' : ''}>L2 Verified</span>
          <span className={claim.level === 'L3_SEALED' ? 'text-research font-semibold' : ''}>L3 Sealed</span>
        </div>
        <div className="h-1.5 w-full bg-[var(--color-surface-3)] rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              claim.level === 'L3_SEALED'
                ? 'w-full bg-research'
                : claim.level === 'L2_VERIFIED'
                ? 'w-3/4 bg-task-active'
                : claim.level === 'L1_CITED'
                ? 'w-1/2 bg-task-blocked'
                : 'w-1/4 bg-task-failed'
            }`}
          />
        </div>
      </div>

      {claim.invariants && claim.invariants.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] text-[var(--color-fg-subtle)] font-medium uppercase tracking-wider mr-1">
            Invariants:
          </span>
          {claim.invariants.map((inv) => (
            <span
              key={inv}
              className="rounded bg-[var(--color-surface-2)] px-2 py-0.5 font-mono text-[9.5px] text-[var(--color-fg-muted)] border border-[var(--color-border-muted)]"
            >
              {inv}
            </span>
          ))}
        </div>
      )}

      {claim.sealedProofUri && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-research/5 border border-research/20 px-3 py-1.5 text-xs font-mono text-research">
          <div className="flex items-center gap-2 truncate">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Proof URI: {claim.sealedProofUri}</span>
          </div>
          <button
            type="button"
            onClick={() => onCopyProof(claim.sealedProofUri!)}
            className="p-1 hover:text-fg-editor transition shrink-0"
            title="Copy proof URI"
          >
            {copiedProof ? <Check size={12} className="text-task-active" /> : <Copy size={12} />}
          </button>
        </div>
      )}
    </div>

    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-subtle)]">
          Evidence Citations ({claim.evidenceLinks.length})
        </h3>
      </div>

      {claim.evidenceLinks.length === 0 ? (
        <div className="rounded-xl border border-border-subtle/80 bg-surface-1/60 p-6 text-center text-xs text-[var(--color-fg-subtle)]">
          No citation anchors attached to this claim yet. Use Verify ALCE Entailment or Cite &amp; Ground Sources above.
        </div>
      ) : (
        claim.evidenceLinks.map((link, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span
                className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  link.relation === 'SUPPORTS'
                    ? 'bg-task-active/10 text-task-active border border-task-active/20'
                    : link.relation === 'REFUTES'
                    ? 'bg-task-failed/10 text-task-failed border border-task-failed/20'
                    : 'bg-task-blocked/10 text-task-blocked border border-task-blocked/20'
                }`}
              >
                {link.relation}
              </span>
              <span className="text-[10px] font-mono text-[var(--color-fg-subtle)]">
                Verified by {link.verifiedBy}
              </span>
            </div>

            {link.exactText && (
              <blockquote className="border-l-2 border-task-active/60 bg-[var(--color-surface-2)]/50 p-2.5 rounded-r-lg italic text-xs leading-relaxed text-[var(--color-editor-fg)]">
                &ldquo;{link.exactText}&rdquo;
              </blockquote>
            )}

            <p className="text-[11px] text-[var(--color-fg-muted)]">
              <span className="font-semibold text-[var(--color-editor-fg)]">Rationale: </span>
              {link.rationale}
            </p>
          </div>
        ))
      )}
    </div>
  </>
);
