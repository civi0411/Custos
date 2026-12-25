import { daemonClient } from './daemon_client';

export async function auditResearchSynthesis(params: {
  claims: Array<{ id?: string; claim_text: string; source_ids?: string[] }>;
  proposal_id?: string;
  report_body?: string;
}): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.research.synthesis.audit', params);
}

export async function runQuantRiskAudit(params: {
  strategy_id?: string;
  profile?: string;
}): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.quant.risk_audit', params);
}
