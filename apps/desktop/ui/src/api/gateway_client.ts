import type { DaemonTransport } from './transport';

export interface GatewayApiKeySummary {
  id: string;
  name: string;
  key_prefix: string;
  allowed_workbenches: string[];
  allowed_models: string[];
  run_budget_tokens?: number | null;
  created_at: string;
  expires_at?: string | null;
  revoked_at?: string | null;
}

export interface HardwareFitEstimate {
  tier: 'full_gpu' | 'partial_offload' | 'cpu_only' | 'exceeds_memory' | 'unknown_hardware';
  weight_bytes: number;
  kv_cache_bytes: number;
  compute_overhead_bytes: number;
  total_required_bytes: number;
  available_vram_bytes?: number | null;
  recommended_ot_flags: string[];
}

export interface AgentSkillSummary {
  id: string;
  name: string;
  description: string;
  source: string;
  path: string;
  enabled: boolean;
}

export interface SessionRewindReport {
  session_id: string;
  dry_run: boolean;
  restored_paths: string[];
  removed_paths: string[];
  conflicts: Array<{ rel_path: string; reason: string }>;
  rewind_checkpoint_turn_id?: string | null;
}

/**
 * Typed Domain Client Facade for the Local/Hybrid Gateway (`/v1/*`, `/mcp`),
 * AgentSkills (`SKILL.md`), Conflict-Safe CAS File Rewind, Typed Judgment (`SystemOne`),
 * Verified Dataset Curation, and External Chat Import.
 */
export class GatewayAndSkillsClient {
  constructor(private readonly transport: DaemonTransport) {}

  async listGatewayKeys(): Promise<GatewayApiKeySummary[]> {
    const res = await this.transport.request<{ keys?: GatewayApiKeySummary[] }>('v1.gateway.keys.list', {});
    return res?.keys ?? [];
  }

  async createGatewayKey(
    name: string,
    allowedWorkbenches: string[] = [],
    opts?: { allowedModels?: string[]; runBudgetTokens?: number | null },
  ): Promise<{ key: string; record: GatewayApiKeySummary }> {
    return this.transport.request('v1.gateway.keys.create', {
      name,
      allowed_workbenches: allowedWorkbenches,
      ...(opts?.allowedModels?.length ? { allowed_models: opts.allowedModels } : {}),
      ...(opts?.runBudgetTokens && opts.runBudgetTokens > 0
        ? { run_budget_tokens: opts.runBudgetTokens }
        : {}),
    });
  }

  async revokeGatewayKey(id: string): Promise<{ revoked: boolean }> {
    return this.transport.request('v1.gateway.keys.revoke', { id });
  }

  async estimateHardwareFit(params: {
    weightBytes: number;
    numLayers?: number;
    contextLength?: number;
    isMoe?: boolean;
    availableVramBytes?: number;
    availableRamBytes?: number;
    kvQuant?: 'f16' | 'q8_0' | 'q4_0';
  }): Promise<HardwareFitEstimate> {
    return this.transport.request('v1.gateway.hardware_fit', {
      weight_bytes: params.weightBytes,
      num_layers: params.numLayers,
      context_length: params.contextLength,
      is_moe: params.isMoe,
      available_vram_bytes: params.availableVramBytes,
      available_ram_bytes: params.availableRamBytes,
      kv_quant: params.kvQuant ?? 'q8_0',
    });
  }

  async listAgentSkills(workspaceRoot?: string): Promise<AgentSkillSummary[]> {
    const res = await this.transport.request<{ skills?: AgentSkillSummary[] }>('v1.skills.list', {
      ...(workspaceRoot ? { workspace_root: workspaceRoot } : {}),
    });
    return res?.skills ?? [];
  }

  async readAgentSkill(skillId: string, workspaceRoot?: string): Promise<{ skill: AgentSkillSummary; content: string }> {
    return this.transport.request('v1.skills.read', {
      skill_id: skillId,
      ...(workspaceRoot ? { workspace_root: workspaceRoot } : {}),
    });
  }

  async saveAgentSkill(skillId: string, content: string): Promise<{ ok: boolean; skill_id: string; path: string }> {
    return this.transport.request('v1.skills.save', { skill_id: skillId, content });
  }

  async toggleAgentSkill(skillId: string, enabled: boolean): Promise<{ ok: boolean; enabled: boolean }> {
    return this.transport.request('v1.skills.toggle', { skill_id: skillId, enabled });
  }

  async rewindSession(
    sessionId: string,
    turnIds: string[],
    opts: { dryRun?: boolean; force?: boolean } = {},
  ): Promise<SessionRewindReport> {
    return this.transport.request('v1.sessions.rewind', {
      session_id: sessionId,
      turn_ids: turnIds,
      dry_run: Boolean(opts.dryRun),
      force: Boolean(opts.force),
    });
  }

  async resolveLineBlame(params: {
    relPath: string;
    line: number;
    content?: string;
    workspaceRoot?: string;
  }): Promise<{ resolution: unknown | null }> {
    return this.transport.request('v1.review.blame.resolve', {
      rel_path: params.relPath,
      line: params.line,
      ...(params.content !== undefined ? { content: params.content } : {}),
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
    });
  }

  async forkReviewSubthread(workspaceRoot: string, subthreadId?: string): Promise<{
    subthread_id: string;
    subthread_path: string;
    parent_root: string;
  }> {
    return this.transport.request('v1.review.subthread.fork', {
      workspace_root: workspaceRoot,
      ...(subthreadId ? { subthread_id: subthreadId } : {}),
    });
  }

  async applyReviewSubthread(parentRoot: string, subthreadPath: string): Promise<{
    applied: boolean;
    patch_bytes: number;
  }> {
    return this.transport.request('v1.review.subthread.apply', {
      parent_root: parentRoot,
      subthread_path: subthreadPath,
    });
  }

  async discardReviewSubthread(parentRoot: string, subthreadPath: string): Promise<{
    discarded: boolean;
  }> {
    return this.transport.request('v1.review.subthread.discard', {
      parent_root: parentRoot,
      subthread_path: subthreadPath,
    });
  }

  async listReviewUnits(params: {
    unifiedDiff?: string;
    workspaceRoot?: string;
  }): Promise<{
    units: Array<{
      id: string;
      rel_path: string;
      symbol_name: string;
      priority: string;
      start_line: number;
      end_line: number;
      tampering_flags: string[];
      blame_turn_id?: string | null;
      diff_excerpt: string;
    }>;
  }> {
    return this.transport.request('v1.review.units.list', {
      ...(params.unifiedDiff !== undefined ? { unified_diff: params.unifiedDiff } : {}),
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
    });
  }

  async settleExperimentFlag(
    flagId: string,
    decision: 'kept' | 'stopped' | 'escalated' | 'unsettled_auto',
  ): Promise<{ settled: boolean; flag_id: string; decision: string }> {
    return this.transport.request('v1.experiment.flag.settle', {
      flag_id: flagId,
      decision,
    });
  }

  async curateDatasetFromRuns(params: {
    format?: 'sharegpt' | 'chatml' | 'dpo';
    baseModel?: string;
    includeDpoRaces?: boolean;
    records?: unknown[];
  }): Promise<{
    format: string;
    record_count: number;
    dropped_duplicates: number;
    urr?: string;
    dataset_path?: string;
    jsonl_preview?: string;
    unsloth_train_yaml: string;
  }> {
    return this.transport.request('v1.datasets.curate_from_runs', {
      format: params.format ?? 'sharegpt',
      base_model: params.baseModel,
      include_dpo_races: params.includeDpoRaces ?? true,
      records: params.records ?? [],
    });
  }

  async importExternalTranscript(params: {
    source: 'claude' | 'codex' | 'cursor';
    externalSessionId: string;
    turnsCount: number;
    revision?: string;
  }): Promise<{
    source: string;
    custos_session_id: string;
    imported_new_turns: number;
    custos_wins_preserved?: number;
  }> {
    return this.transport.request('v1.import.external', {
      source: params.source,
      external_session_id: params.externalSessionId,
      turns_count: params.turnsCount,
      revision: params.revision ?? 'rev1',
    });
  }
}
