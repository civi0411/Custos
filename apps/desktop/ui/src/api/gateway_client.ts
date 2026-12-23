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

  async listSessionFileHistory(sessionId: string): Promise<{
    snapshots: Array<{
      id: string;
      session_id: string;
      turn_id: string;
      rel_path: string;
      before_kind: string;
      after_kind: string;
      created_at?: number;
    }>;
  }> {
    return this.transport.request('v1.sessions.file_history.list', { session_id: sessionId });
  }

  async diffSessionFileHistory(params: {
    sessionId: string;
    fromTurnId?: string;
    toTurnId?: string;
    relPath?: string;
  }): Promise<{
    files: Array<{
      rel_path: string;
      status: string;
      diff?: string;
    }>;
    truncated: boolean;
  }> {
    return this.transport.request('v1.sessions.file_history.diff', {
      session_id: params.sessionId,
      ...(params.fromTurnId ? { from_turn_id: params.fromTurnId } : {}),
      ...(params.toTurnId ? { to_turn_id: params.toTurnId } : {}),
      ...(params.relPath ? { rel_path: params.relPath } : {}),
    });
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
    includeHistory?: boolean;
  }): Promise<{ resolution: unknown | null; history?: unknown[]; history_depth?: number }> {
    return this.transport.request('v1.review.blame.resolve', {
      rel_path: params.relPath,
      line: params.line,
      ...(params.content !== undefined ? { content: params.content } : {}),
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
      ...(params.includeHistory !== undefined ? { include_history: params.includeHistory } : {}),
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

  async applyReviewSubthread(parentRoot: string, subthreadPath: string, subthreadId?: string): Promise<{
    applied: boolean;
    patch_bytes: number;
  }> {
    return this.transport.request('v1.review.subthread.apply', {
      parent_root: parentRoot,
      subthread_path: subthreadPath,
      ...(subthreadId ? { subthread_id: subthreadId } : {}),
    });
  }

  async discardReviewSubthread(parentRoot: string, subthreadPath: string, subthreadId?: string): Promise<{
    discarded: boolean;
  }> {
    return this.transport.request('v1.review.subthread.discard', {
      parent_root: parentRoot,
      subthread_path: subthreadPath,
      ...(subthreadId ? { subthread_id: subthreadId } : {}),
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

  async createReviewSubthread(params: {
    workspaceRoot?: string;
    sessionId?: string;
    parentTurnId?: string;
    mode?: 'virtual_peek' | 'writable_fork';
    anchor?: Record<string, unknown>;
  }): Promise<{
    subthread_id: string;
    mode: string;
    subthread_path?: string | null;
    status: string;
    parent_root?: string | null;
    context?: {
      title: string;
      excerpt: string;
      linked_urn?: string | null;
      blame_summary?: string | null;
      workbench_id: string;
    };
  }> {
    return this.transport.request('v1.review.subthread.create', {
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
      session_id: params.sessionId,
      parent_turn_id: params.parentTurnId,
      mode: params.mode ?? 'virtual_peek',
      anchor: params.anchor ?? {},
    });
  }

  async promoteReviewSubthread(subthreadId: string): Promise<{
    subthread_id: string;
    mode: string;
    subthread_path?: string | null;
  }> {
    return this.transport.request('v1.review.subthread.promote', {
      subthread_id: subthreadId,
    });
  }

  async askReviewSubthread(params: {
    subthreadId: string;
    prompt: string;
    model?: string;
  }): Promise<{
    subthread_id: string;
    session_id: string;
    task_id: string;
    run_id: string;
  }> {
    return this.transport.request('v1.review.subthread.ask', {
      subthread_id: params.subthreadId,
      prompt: params.prompt,
      ...(params.model ? { model: params.model } : {}),
    });
  }

  async resolveReviewSubthread(subthreadId: string, resolutionSummaryMd?: string): Promise<{
    subthread_id: string;
    status: string;
    resolution_summary_md?: string | null;
  }> {
    return this.transport.request('v1.review.subthread.resolve', {
      subthread_id: subthreadId,
      ...(resolutionSummaryMd ? { resolution_summary_md: resolutionSummaryMd } : {}),
    });
  }

  async listReviewSubthreads(sessionId: string): Promise<{
    subthreads: Array<{
      subthread_id: string;
      parent_turn_id?: string | null;
      anchor_json?: string | null;
      mode: string;
      status: string;
      subthread_path?: string | null;
      resolution_summary_md?: string | null;
    }>;
  }> {
    return this.transport.request('v1.review.subthread.list', {
      session_id: sessionId,
    });
  }

  async curateDatasetFromRuns(params: {
    consentGranted: boolean;
    format?: 'sharegpt' | 'chatml' | 'dpo';
    baseModel?: string;
    includeDpoRaces?: boolean;
    evalRevision?: string;
    graderRevision?: string;
    workspaceId?: string;
    records: unknown[];
  }): Promise<{
    format: string;
    record_count: number;
    dropped_duplicates: number;
    urr?: string;
    provenance_digest?: string;
    eval_revision?: string | null;
    grader_revision?: string | null;
    dataset_path?: string;
    jsonl_preview?: string[];
    unsloth_train_yaml: string;
  }> {
    return this.transport.request('v1.datasets.curate_from_runs', {
      format: params.format ?? 'sharegpt',
      base_model: params.baseModel,
      include_dpo_races: params.includeDpoRaces ?? true,
      records: params.records,
      consent_granted: params.consentGranted,
      eval_revision: params.evalRevision,
      grader_revision: params.graderRevision,
      workspace_id: params.workspaceId,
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
    custos_wins_preserved?: boolean;
  }> {
    return this.transport.request('v1.import.external', {
      source: params.source,
      external_session_id: params.externalSessionId,
      turns_count: params.turnsCount,
      revision: params.revision ?? 'rev1',
    });
  }

  async getExperimentTree(experimentId?: string): Promise<{
    collection: {
      attempt_id: string;
      kind: string;
      workbench_lens: string;
      primary_metric_key?: string | null;
      winner_attempt_id?: string | null;
      frozen_control_globs: string[];
    } | null;
    nodes: Array<{
      id: string;
      experiment_id: string;
      recipe_id: string;
      backend: string;
      exec_state: string;
      resource_state: string;
      parent_checkpoint_id?: string | null;
      generation: number;
      source_digest?: string | null;
      env_receipt?: { lockfile_digest?: string; lockfile_kind?: string } | null;
    }>;
  }> {
    return this.transport.request('v1.experiment.tree.get', {
      ...(experimentId ? { experiment_id: experimentId } : {}),
    });
  }

  async reproduceExperimentAttempt(attemptId: string, workspaceRoot?: string): Promise<{
    reproduced: boolean;
    attempt: { id: string };
  }> {
    return this.transport.request('v1.experiment.attempt.reproduce', {
      attempt_id: attemptId,
      ...(workspaceRoot ? { workspace_root: workspaceRoot } : {}),
    });
  }

  async abandonExperimentAttempt(attemptId: string): Promise<{ abandoned: boolean }> {
    return this.transport.request('v1.experiment.attempt.abandon', {
      attempt_id: attemptId,
    });
  }

  async promoteExperimentWinner(collectionId: string, winnerAttemptId: string, kind = 'ablation'): Promise<{
    promoted: boolean;
    winner_attempt_id: string;
  }> {
    return this.transport.request('v1.experiment.collection.promote', {
      collection_id: collectionId,
      winner_attempt_id: winnerAttemptId,
      kind,
    });
  }

  async resolveEvidenceBatch(params: {
    tokens: Array<{
      kind: string;
      id: string;
      strategy?: string;
      key?: string;
      path?: string;
      line?: number;
      version?: number;
      label?: string;
    }>;
    workspaceRoot?: string;
  }): Promise<{
    results: Array<{
      kind: string;
      id: string;
      verified: boolean;
      status: string;
      badge?: string | null;
      title: string;
      db_display_value?: string | null;
      label_mismatch: boolean;
      linked_url?: string | null;
    }>;
  }> {
    return this.transport.request('v1.evidence.resolve_batch', {
      tokens: params.tokens,
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
    });
  }

  async exportContinuityBundle(params: {
    sessionId?: string;
    workspaceId?: string;
    workspaceRoot?: string;
    workbench?: string;
    mode: 'airgap' | 'my_devices' | 'teammate';
    recipientKeyId?: string;
    capabilityMask?: number;
    expiresAtMs?: number;
    secretAction?: 'block' | 'exclude' | 'redact' | 'allowlist';
    allowlistedPaths?: string[];
    passphrase?: string;
    outPath?: string;
  }): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.export', {
      ...(params.sessionId ? { session_id: params.sessionId } : {}),
      ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
      ...(params.workspaceRoot ? { workspace_root: params.workspaceRoot } : {}),
      ...(params.workbench ? { workbench: params.workbench } : {}),
      mode: params.mode,
      ...(params.secretAction ? { secret_mode: params.secretAction } : {}),
      ...(params.passphrase ? { passphrase: params.passphrase } : {}),
      ...(params.outPath ? { output_path: params.outPath } : {}),
      ...(params.recipientKeyId ? { recipient_key_id: params.recipientKeyId } : {}),
      ...(params.capabilityMask !== undefined ? { capability_mask: params.capabilityMask } : {}),
      ...(params.expiresAtMs !== undefined ? { expires_at_ms: params.expiresAtMs } : {}),
    });
  }

  async inspectContinuityBundle(params: {
    bundlePath?: string;
    bundleBytesBase64?: string;
    workspaceId?: string;
    passphrase?: string;
  }): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.inspect', {
      ...(params.bundlePath ? { bundle_path: params.bundlePath } : {}),
      ...(params.bundleBytesBase64 ? { bundle_bytes_base64: params.bundleBytesBase64 } : {}),
      ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
      ...(params.passphrase ? { passphrase: params.passphrase } : {}),
    });
  }

  async resumeContinuityBundle(params: {
    bundlePath?: string;
    bundleBytesBase64?: string;
    workspaceId?: string;
    passphrase?: string;
    targetParentRoot?: string;
  }): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.resume', {
      ...(params.bundlePath ? { bundle_path: params.bundlePath } : {}),
      ...(params.bundleBytesBase64 ? { bundle_bytes_base64: params.bundleBytesBase64 } : {}),
      ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
      ...(params.passphrase ? { passphrase: params.passphrase } : {}),
      ...(params.targetParentRoot ? { workspace_root: params.targetParentRoot } : {}),
    });
  }

  async listContinuityDevices(): Promise<{ devices: Array<Record<string, unknown>> }> {
    return this.transport.request('v1.continuity.devices.list', {});
  }

  async revokeContinuityDevice(deviceId: string): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.devices.revoke', { device_id: deviceId });
  }

  async getContinuityRecoveryWords(): Promise<{ words: string[]; epoch: number }> {
    return this.transport.request('v1.continuity.recovery.words', {});
  }

  async restoreContinuityRecoveryWords(
    words: string[],
    workspaceId?: string,
  ): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.recovery.restore', {
      words,
      ...(workspaceId ? { workspace_id: workspaceId } : {}),
    });
  }

  async createContinuityPairingOffer(endpointHint?: string): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.pairing.offer', endpointHint ? { endpoint_hint: endpointHint } : {});
  }

  async confirmContinuityPairing(params: {
    workspace_id?: string;
    label?: string;
    holds_wrk_backup?: boolean;
    pk_ed_mobile: string;
    pk_x_mobile: string;
    x25519_binding_sig: string;
  }): Promise<Record<string, unknown>> {
    return this.transport.request('v1.continuity.pairing.confirm', params);
  }
}
