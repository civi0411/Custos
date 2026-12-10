import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bot, CheckCircle2, MessageSquarePlus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import type { ResearchClaim, ResearchRecipe } from '@/types/research';

export interface TraceabilityFinding {
  id: string;
  severity: 'blocker' | 'warning' | 'info';
  claimId?: string;
  rule: string;
  message: string;
}

export interface TraceabilityAuditResult {
  passed: boolean;
  blockers: number;
  warnings: number;
  findings: TraceabilityFinding[];
}

const QUANT_PATTERN = /\b(\d+(?:\.\d+)?%?|p\s*[<≤=]\s*0?\.\d+|n\s*=\s*\d+|sharpe|accuracy|f1|auc|loss|latency|speedup)\b/i;
const STRONG_CAUSAL_PATTERN = /\b(proves?|causes?|guarantees?|definitely|always|eliminates?)\b/i;
const HEDGE_PATTERN = /\b(may|suggests?|correlat(?:es|ed)|associated|observed|under|within|relative to)\b/i;

export function auditClaimsIntegrity(
  claims: ResearchClaim[],
  recipes: ResearchRecipe[] = []
): TraceabilityAuditResult {
  const findings: TraceabilityFinding[] = [];

  for (const claim of claims) {
    const anchors = claim.evidenceLinks?.length || 0;
    if (claim.level === 'L0_UNGROUNDED' && anchors === 0) {
      findings.push({
        id: `${claim.id}:ungrounded`,
        severity: 'blocker',
        claimId: claim.id,
        rule: 'claim-grounding',
        message: `Uncited L0 claim "${claim.statement.slice(0, 72)}" has 0 passage anchors.`,
      });
    }
    if (QUANT_PATTERN.test(claim.statement) && anchors === 0) {
      findings.push({
        id: `${claim.id}:quant-uncited`,
        severity: 'blocker',
        claimId: claim.id,
        rule: 'stats-integrity',
        message: `Quantitative claim "${claim.statement.slice(0, 72)}" lacks a citation or run proof.`,
      });
    }
    if (STRONG_CAUSAL_PATTERN.test(claim.statement) && !HEDGE_PATTERN.test(claim.statement)) {
      findings.push({
        id: `${claim.id}:causal-overclaim`,
        severity: 'warning',
        claimId: claim.id,
        rule: 'statistical-hedge',
        message: `Causal wording without qualifier in "${claim.statement.slice(0, 72)}".`,
      });
    }
    if ((claim.level === 'L2_VERIFIED' || claim.level === 'L3_SEALED') && anchors === 0 && !claim.sealedProofUri) {
      findings.push({
        id: `${claim.id}:missing-proof`,
        severity: 'warning',
        claimId: claim.id,
        rule: 'traceability-chain',
        message: `${claim.level} claim misses both evidence anchors and sealed proof URI.`,
      });
    }
  }

  if (claims.length > 0 && recipes.length === 0) {
    findings.push({
      id: 'recipes:none',
      severity: 'info',
      rule: 'repro-recipe',
      message: 'No saved reproduction recipes linked yet; promote a Notebook cell to bind seed & env.',
    });
  }

  const blockers = findings.filter((f) => f.severity === 'blocker').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  return { passed: blockers === 0, blockers, warnings, findings };
}

export interface TraceabilityReviewerCardProps {
  claims: ResearchClaim[];
  recipes?: ResearchRecipe[];
  title?: string;
  workspaceId?: string;
  onAskAgent?: (draft: string) => void;
}

export const TraceabilityReviewerCard: React.FC<TraceabilityReviewerCardProps> = ({
  claims,
  recipes = [],
  title = 'Integrity & Traceability Audit',
  workspaceId,
  onAskAgent,
}) => {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(true);
  const audit = useMemo(() => auditClaimsIntegrity(claims, recipes), [claims, recipes]);

  if (claims.length === 0) return null;

  const summaryText = audit.findings.map((f) => `- [${f.severity.toUpperCase()} · ${f.rule}] ${f.message}`).join('\n');

  return (
    <div className="rounded-xl border border-border-muted bg-surface-1 p-3.5 text-xs space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 font-semibold text-fg-editor cursor-pointer"
        >
          {audit.passed ? (
            <ShieldCheck className="size-4 text-task-done" />
          ) : (
            <ShieldAlert className="size-4 text-task-failed" />
          )}
          <span>{title}</span>
          <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
            {audit.blockers} blockers · {audit.warnings} warnings
          </span>
        </button>
        <div className="flex items-center gap-1.5">
          {onAskAgent && audit.findings.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onAskAgent(
                  `Audit and resolve these Research integrity findings before synthesis handoff:\n${summaryText}`
                )
              }
              className="inline-flex items-center gap-1 rounded border border-workbench-accent/35 bg-workbench-accent/10 px-2 py-0.5 text-[10.5px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer"
            >
              <MessageSquarePlus className="size-3" /> Discuss in Split
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              navigate(
                buildBossRoomRoute({
                  personaId: 'integrity-reviewer',
                  workspaceId,
                  threadId: 'new',
                  prompt: `Run a fail-closed stats & traceability integrity audit across ${claims.length} claim(s) and ${recipes.length} recipe(s):\n${summaryText || 'All heuristic checks passed; perform deep causal/seed verification.'}`,
                })
              )
            }
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
          >
            <Bot className="size-3" /> Delegate @integrity-reviewer
          </button>
        </div>
      </div>

      {expanded && (
        audit.findings.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-task-done/10 border border-task-done/25 px-3 py-2 text-[11px] text-task-done">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>Every claim is cited or hedged and backed by verifiable evidence links.</span>
          </div>
        ) : (
          <ul className="space-y-1">
            {audit.findings.map((f) => (
              <li
                key={f.id}
                className={`flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[11px] ${
                  f.severity === 'blocker'
                    ? 'bg-task-failed/10 text-task-failed border border-task-failed/25'
                    : f.severity === 'warning'
                    ? 'bg-task-blocked/10 text-task-blocked border border-task-blocked/25'
                    : 'bg-surface-2/60 text-fg-muted border border-border-subtle'
                }`}
              >
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  <strong className="font-mono uppercase text-[9.5px] mr-1.5">{f.rule}</strong>
                  {f.message}
                </span>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
};
