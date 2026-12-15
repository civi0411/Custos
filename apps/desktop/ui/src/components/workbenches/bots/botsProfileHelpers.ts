import { getActiveWorkbenchIds } from '../registry';
import type { BotProposalData } from './BotDelegationRow';
import { defaultCapabilitiesForTemplate } from './BotEditor';

export function mapAskOiExplain(res: any) {
  if (!res?.oi_explain && !res?.topology) return null;
  const ex = res?.oi_explain;
  const rejected = Array.isArray(ex?.candidates)
    ? ex.candidates
        .filter((c: any) => c && c.admissible === false)
        .map((c: any) => ({
          topology: String(c.topology ?? ''),
          reason: Array.isArray(c.rejection_reasons) ? c.rejection_reasons.join('; ') : String(c.rejection_reason ?? 'pruned'),
        }))
    : [];
  return {
    selected_topology: String(ex?.chosen_topology || ex?.selected_topology || res?.topology || 'T1SingleWorker'),
    estimated_tokens: typeof ex?.estimated_tokens === 'number' ? ex.estimated_tokens : Array.isArray(ex?.cost_range_tokens) ? ex.cost_range_tokens[1] : undefined,
    estimated_usd: typeof ex?.estimated_cost_usd === 'number' ? ex.estimated_cost_usd : Array.isArray(ex?.cost_range_usd) ? ex.cost_range_usd[1] : undefined,
    candidate_count: Array.isArray(ex?.candidates) ? ex.candidates.length : undefined,
    rationale: typeof ex?.reasoning === 'string' ? ex.reasoning : typeof ex?.summary === 'string' ? ex.summary : undefined,
    rejected,
  };
}

export function buildTemplateBotProfile(tpl: any, installedWorkbenches: string[]): Record<string, unknown> {
  const activeIds = getActiveWorkbenchIds(installedWorkbenches);
  return {
    id: tpl.id,
    name: tpl.name,
    role: tpl.role,
    role_tier: tpl.role_tier ?? 'specialist',
    autonomy_level: tpl.autonomy_level ?? 'l4_approver',
    avatar: tpl.avatar ?? null,
    default_workbench: tpl.workbench ?? activeIds[0] ?? 'assistant',
    preferred_model: tpl.preferred_model ?? null,
    preferred_account_id: tpl.preferred_account_id ?? null,
    preferred_effort: tpl.preferred_effort ?? null,
    memory_scope: `persona:${tpl.id}`,
    allowed_triggers: { type: 'owner_only' },
    acts_for: {
      allowed_workbenches: tpl.role_tier === 'boss' ? activeIds : [tpl.workbench ?? 'assistant'],
      allowed_capabilities: defaultCapabilitiesForTemplate(tpl),
      max_autonomous_risk: tpl.max_autonomous_risk ?? 'low',
      require_biometric_for_mutations: tpl.require_biometric_for_mutations ?? true,
      allow_mobile_dispatch: true,
    },
    sovereign_instructions: tpl.sovereign_instructions ?? '',
    look_around_job_id: null,
    max_up_next_items: 5,
    enabled: true,
  };
}

export function buildProposalBotProfile(proposal: BotProposalData, installedWorkbenches: string[]): Record<string, unknown> {
  const wb = proposal.workbench || getActiveWorkbenchIds(installedWorkbenches)[0] || 'coding';
  const isCodeWb = wb === 'coding' || wb === 'engineering';
  return {
    id: proposal.id,
    name: proposal.name,
    role: proposal.role,
    role_tier: 'specialist',
    autonomy_level: 'l4_approver',
    avatar: null,
    default_workbench: wb,
    memory_scope: `persona:${proposal.id}`,
    allowed_triggers: { type: 'owner_only' },
    acts_for: {
      allowed_workbenches: [wb],
      allowed_capabilities: defaultCapabilitiesForTemplate({ id: proposal.id, workbench: wb }),
      max_autonomous_risk: isCodeWb ? 'medium' : 'low',
      require_biometric_for_mutations: !isCodeWb,
      allow_mobile_dispatch: true,
    },
    sovereign_instructions: proposal.description || `Specialist Bot for ${proposal.role}.`,
    look_around_job_id: null,
    max_up_next_items: 5,
    enabled: true,
  };
}
