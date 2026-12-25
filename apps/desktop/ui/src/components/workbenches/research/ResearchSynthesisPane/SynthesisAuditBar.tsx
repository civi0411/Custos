import React from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { auditResearchSynthesis } from '@/api/audit_client';

export interface SynthesisGroundingViolation {
  kind: string;
  token: string;
  detail: string;
}

export interface SynthesisAuditReport {
  accepted: number;
  dropped: number;
  violations: SynthesisGroundingViolation[];
}

export async function runSynthesisAuditRequest(params: {
  claims: Array<{ id: string; statement: string; evidenceLinks?: Array<{ passageAnchorId?: string | null }> }>;
  proposalId?: string;
  reportBody?: string;
}): Promise<SynthesisAuditReport> {
  const payload = params.claims.slice(0, 20).map((c) => ({
    id: c.id,
    claim_text: c.statement,
    source_ids: (c.evidenceLinks ?? []).map((l) => l.passageAnchorId ?? '').filter(Boolean),
  }));
  const res = await auditResearchSynthesis({
    claims: payload,
    proposal_id: params.proposalId || undefined,
    report_body: params.reportBody,
  });
  const accepted = Array.isArray(res?.accepted_claims) ? res.accepted_claims.length : 0;
  const dropped = typeof res?.dropped_ungrounded_count === 'number' ? res.dropped_ungrounded_count : 0;
  const violations: SynthesisGroundingViolation[] = Array.isArray(res?.grounding_violations)
    ? res.grounding_violations.map((v: Record<string, unknown>) => ({
        kind: String(v?.kind ?? 'grounding_violation'),
        token: String(v?.token ?? ''),
        detail: String(v?.detail ?? JSON.stringify(v)),
      }))
    : [];
  return { accepted, dropped, violations };
}

export interface SynthesisAuditBarProps {
  report: SynthesisAuditReport;
  onDismiss: () => void;
}

export const SynthesisAuditBar: React.FC<SynthesisAuditBarProps> = ({ report, onDismiss }) => {
  const hasIssues = report.dropped > 0 || report.violations.length > 0;
  return (
    <div
      role="status"
      className={`border-b px-4 py-2 text-[11px] ${
        hasIssues
          ? 'border-task-blocked/30 bg-task-blocked/10 text-fg-editor'
          : 'border-border-subtle bg-surface-1 text-fg-editor'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {hasIssues ? (
            <AlertTriangle size={13} className="shrink-0 text-task-blocked" />
          ) : (
            <CheckCircle2 size={13} className="shrink-0 text-task-active" />
          )}
          <span className="truncate">
            Synthesis Audit: <strong>{report.accepted}</strong> grounded ·{' '}
            <strong>{report.dropped}</strong> ungrounded dropped ·{' '}
            <strong>{report.violations.length}</strong> violation(s)
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss audit report"
          className="inline-flex items-center gap-1 text-fg-muted hover:text-fg-editor cursor-pointer shrink-0"
        >
          <X size={12} />
          <span>Dismiss</span>
        </button>
      </div>

      {report.violations.length > 0 && (
        <div className="mt-2 overflow-x-auto rounded border border-border-subtle bg-surface-0/80">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead>
              <tr className="border-b border-border-subtle text-fg-muted">
                <th className="px-2 py-1 font-medium">Kind</th>
                <th className="px-2 py-1 font-medium">Claimed Token</th>
                <th className="px-2 py-1 font-medium">Detail / Grounding Gap</th>
              </tr>
            </thead>
            <tbody>
              {report.violations.slice(0, 12).map((v, idx) => (
                <tr
                  key={`${v.kind}-${v.token}-${idx}`}
                  className="border-b border-border-subtle/60 last:border-b-0"
                >
                  <td className="px-2 py-1 font-mono text-[10px] text-task-blocked whitespace-nowrap">
                    {v.kind}
                  </td>
                  <td className="px-2 py-1 font-mono text-[10.5px] text-fg-editor whitespace-nowrap">
                    {v.token}
                  </td>
                  <td className="px-2 py-1 text-fg-muted break-words">{v.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.violations.length > 12 && (
            <div className="px-2 py-1 text-[10px] text-fg-subtle">
              Showing first 12 of {report.violations.length} violations.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
