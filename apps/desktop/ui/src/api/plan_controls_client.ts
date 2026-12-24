import { daemonClient } from './daemon_client';

export interface EvaluatorRevisionRow {
  revision_id: string;
  kind: 'eval' | 'grader';
  spec_digest: string;
  description: string;
  registered_by: string;
  registered_at: number;
}

export async function reconcileOutboxEntry(
  id: string,
  outcome: 'delivered' | 'not_delivered' | 'unresolved',
  evidence: string,
): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.assistant.outbox.reconcile', {
    id,
    outcome,
    evidence,
  });
}

export async function ensureQuantStudyFamily(
  familyId: string,
  maxHoldoutBurns = 1,
): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.quant.study_family.ensure', {
    family_id: familyId,
    max_holdout_burns: maxHoldoutBurns,
  });
}

export async function countQuantStudyTrials(
  familyId: string,
): Promise<{ family_id: string; trials_count: number }> {
  return daemonClient.request<{ family_id: string; trials_count: number }>(
    'v1.quant.study_family.trials.count',
    { family_id: familyId },
  );
}

export async function burnQuantHoldout(params: {
  burn_id: string;
  family_id: string;
  candidate_revision: string;
  dataset_revision: string;
  split_revision: string;
  actor: string;
}): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>(
    'v1.quant.study_family.holdout.burn',
    params,
  );
}

export async function listEvaluatorRevisions(): Promise<EvaluatorRevisionRow[]> {
  const res = await daemonClient.request<{ items?: EvaluatorRevisionRow[] }>(
    'v1.datasets.evaluators.list',
    {},
  );
  return Array.isArray(res?.items) ? res.items : [];
}

export async function registerEvaluatorRevision(params: {
  revision_id: string;
  kind: 'eval' | 'grader';
  spec_digest: string;
  registered_by: string;
  description?: string;
}): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>(
    'v1.datasets.evaluators.register',
    params,
  );
}
