import type {
  ArtifactDetailResponse,
  ArtifactLineageGraph,
  ExecuteCellParams,
  ExecuteCellResult,
  NotebookCell,
  NotebookKernelState,
  NoteRecord,
  NoteVersionRecord,
  RecordReviewParams,
  ReviewerRecord,
  ReviewStatus,
  ReviewTargetType,
  SaveNoteParams,
  ArtifactSummary,
} from '@/types/domain';
import type {
  ArtifactLineageNode,
  ComputeTargetInfo,
  ExecutionAttemptRecord,
  PreflightReport,
} from '@/types/research';
import { annotationFromWire, fromDaemon } from './normalizers';
import type { DaemonTransport } from './transport';

/**
 * Shared cross-workbench capabilities client (Ring 2):
 * Notebook kernels, cross-domain review ledger, compute targets/experiments,
 * CAS artifacts/lineage, and versioned persistent notes.
 */
export class SharedCapabilitiesClient {
  constructor(private transport: DaemonTransport) {}

  // Notebook kernel & cells
  async listNotebookCells(sessionId: string, notebookId?: string): Promise<NotebookCell[]> {
    return this.transport.request<NotebookCell[]>('v1.notebook.cells.list', {
      session_id: sessionId,
      ...(notebookId ? { notebook_id: notebookId } : {}),
    });
  }

  async saveNotebookCells(
    sessionId: string,
    cells: NotebookCell[],
    notebookId?: string
  ): Promise<{ saved: boolean; count: number; cells?: NotebookCell[] }> {
    return this.transport.request<{ saved: boolean; count: number; cells?: NotebookCell[] }>('v1.notebook.cells.save', {
      session_id: sessionId,
      cells,
      ...(notebookId ? { notebook_id: notebookId } : {}),
    });
  }

  async executeNotebookCell(params: ExecuteCellParams): Promise<ExecuteCellResult> {
    return this.transport.request<ExecuteCellResult>('v1.notebook.execute', params);
  }

  async interruptNotebookKernel(
    sessionId: string,
    notebookId?: string
  ): Promise<{ interrupted: boolean }> {
    return this.transport.request<{ interrupted: boolean }>('v1.notebook.interrupt', {
      session_id: sessionId,
      ...(notebookId ? { notebook_id: notebookId } : {}),
    });
  }

  async resetNotebookKernel(
    sessionId: string,
    notebookId?: string
  ): Promise<NotebookKernelState> {
    return this.transport.request<NotebookKernelState>('v1.notebook.reset', {
      session_id: sessionId,
      ...(notebookId ? { notebook_id: notebookId } : {}),
    });
  }

  async getNotebookKernelStatus(
    sessionId: string,
    notebookId?: string
  ): Promise<NotebookKernelState> {
    return this.transport.request<NotebookKernelState>('v1.notebook.status', {
      session_id: sessionId,
      ...(notebookId ? { notebook_id: notebookId } : {}),
    });
  }

  // Cross-domain review & evidence ledger
  async listReviews(params?: {
    target_type?: ReviewTargetType;
    target_id?: string;
    reviewer?: string;
    status?: ReviewStatus;
    fresh_only?: boolean;
  }): Promise<ReviewerRecord[]> {
    return this.transport.request<ReviewerRecord[]>('v1.reviews.list', params ?? {});
  }

  async getReview(id: string): Promise<ReviewerRecord | null> {
    return this.transport.request<ReviewerRecord | null>('v1.reviews.get', { id });
  }

  async recordReview(params: RecordReviewParams): Promise<ReviewerRecord> {
    return this.transport.request<ReviewerRecord>('v1.reviews.record', params);
  }

  async markReviewStale(id: string): Promise<{ marked_stale: boolean }> {
    return this.transport.request<{ marked_stale: boolean }>('v1.reviews.mark_stale', { id });
  }

  // Compute targets & supervised experiment attempts
  async listComputeTargets(): Promise<ComputeTargetInfo[]> {
    const res = await this.transport.request<unknown[]>('v1.compute.targets.list', {});
    return (res || []).map((t) => fromDaemon<ComputeTargetInfo>(t));
  }

  async preflightExperiment(params: {
    backend: string;
    recipe_id?: string;
    ssh_host?: string;
    ssh_port?: number;
    ssh_user?: string;
    pod_id?: string;
    cloud_api_key?: string;
  }): Promise<PreflightReport> {
    const res = await this.transport.request<unknown>('v1.experiment.preflight', params);
    return fromDaemon<PreflightReport>(res);
  }

  async submitExperiment(params: {
    experiment_id: string;
    recipe_id: string;
    backend: string;
    parent_checkpoint_id?: string;
    ssh_host?: string;
    ssh_port?: number;
    ssh_user?: string;
    pod_id?: string;
    cloud_api_key?: string;
  }): Promise<{ attempt: ExecutionAttemptRecord; externalRef: any }> {
    const res = await this.transport.request<{ attempt: unknown; external_ref: unknown }>(
      'v1.experiment.submit',
      params
    );
    return {
      attempt: fromDaemon<ExecutionAttemptRecord>(res.attempt),
      externalRef: fromDaemon<any>(res.external_ref),
    };
  }

  async observeExperiment(
    attemptId: string
  ): Promise<{ attempt: ExecutionAttemptRecord; observation: any }> {
    const res = await this.transport.request<{ attempt: unknown; observation: unknown }>(
      'v1.experiment.observe',
      { attempt_id: attemptId }
    );
    return {
      attempt: fromDaemon<ExecutionAttemptRecord>(res.attempt),
      observation: fromDaemon<any>(res.observation),
    };
  }

  async stopExperiment(
    attemptId: string
  ): Promise<{ stopped: boolean; attempt: ExecutionAttemptRecord }> {
    const res = await this.transport.request<{ stopped: boolean; attempt: unknown }>(
      'v1.experiment.stop',
      { attempt_id: attemptId }
    );
    return {
      stopped: res.stopped,
      attempt: fromDaemon<ExecutionAttemptRecord>(res.attempt),
    };
  }

  async releaseExperiment(
    attemptId: string
  ): Promise<{ released: boolean; attempt: ExecutionAttemptRecord }> {
    const res = await this.transport.request<{ released: boolean; attempt: unknown }>(
      'v1.experiment.release',
      { attempt_id: attemptId }
    );
    return {
      released: res.released,
      attempt: fromDaemon<ExecutionAttemptRecord>(res.attempt),
    };
  }

  async collectExperimentArtifacts(
    attemptId: string
  ): Promise<{ artifacts: any[]; attempt: ExecutionAttemptRecord }> {
    const res = await this.transport.request<{ artifacts: any[]; attempt: unknown }>(
      'v1.experiment.collect',
      { attempt_id: attemptId }
    );
    return {
      artifacts: res.artifacts || [],
      attempt: fromDaemon<ExecutionAttemptRecord>(res.attempt),
    };
  }

  // Artifacts & lineage
  listArtifacts = (): Promise<ArtifactSummary[]> =>
    this.transport.request<ArtifactSummary[]>('v1.artifacts.list');

  async getArtifact(path: string, workspaceId?: string): Promise<ArtifactDetailResponse> {
    const detail = await this.transport.request<ArtifactDetailResponse>('v1.artifacts.get', {
      artifact_path: path,
      workspace_id: workspaceId,
    });
    return { ...detail, annotations: (detail.annotations || []).map(annotationFromWire) };
  }

  getArtifactById = (
    artifactId: string,
    version?: number,
  ): Promise<{ content?: unknown; data?: unknown; [key: string]: unknown }> =>
    this.transport.request('v1.artifacts.get', {
      artifact_id: artifactId,
      ...(typeof version === 'number' ? { version } : {}),
    });

  listScopedArtifacts = async (params?: {
    workbench_id?: string;
    workspace_id?: string;
    task_id?: string;
    room_id?: string;
    session_id?: string;
    limit?: number;
  }): Promise<any[]> => {
    const res = await this.transport.request<{ artifacts?: any[] }>('v1.artifacts.list_scoped', params ?? {});
    return Array.isArray(res?.artifacts) ? res.artifacts : [];
  };

  saveArtifactVersion = (params: {
    artifact_id: string;
    content: string;
    expected_version: number;
    title?: string;
    author?: 'human' | 'agent';
    publication_id?: string;
  }): Promise<{ artifact: any; content: string; publication_id: string }> =>
    this.transport.request('v1.artifacts.save_version', params);

  getArtifactKv = (artifactId: string, key: string): Promise<{ value_json: string | null }> =>
    this.transport.request('v1.artifacts.kv.get', { artifact_id: artifactId, key });

  setArtifactKv = (artifactId: string, key: string, valueJson: string): Promise<{ saved: boolean }> =>
    this.transport.request('v1.artifacts.kv.set', {
      artifact_id: artifactId,
      key,
      value_json: valueJson,
    });

  getArtifactLineageGraph = (path?: string): Promise<ArtifactLineageGraph> =>
    this.transport.request<ArtifactLineageGraph>('v1.artifacts.lineage_graph', {
      artifact_path: path,
    });

  recordArtifactLineage = (node: ArtifactLineageNode): Promise<{ recorded: boolean }> =>
    this.transport.request<{ recorded: boolean }>('v1.artifacts.record_lineage', node);

  // Notes
  listNotes = (sessionId?: string): Promise<NoteRecord[]> =>
    this.transport.request<NoteRecord[]>('v1.notes.list', { session_id: sessionId });

  getNote = (id: string): Promise<NoteRecord> =>
    this.transport.request<NoteRecord>('v1.notes.get', { id });

  saveNote = (params: SaveNoteParams): Promise<NoteRecord> =>
    this.transport.request<NoteRecord>('v1.notes.save', params);

  deleteNote = (id: string): Promise<{ deleted: boolean }> =>
    this.transport.request<{ deleted: boolean }>('v1.notes.delete', { id });

  listNoteVersions = (noteId: string): Promise<NoteVersionRecord[]> =>
    this.transport.request<NoteVersionRecord[]>('v1.notes.history', { note_id: noteId });

  // MCP Federation & Sandboxed App Resources
  listMcpServers = (): Promise<{ servers: any[]; active_prefixes: string[] }> =>
    this.transport.request('v1.mcp.servers.list', {});

  saveMcpServer = (server: Record<string, any>): Promise<any> =>
    this.transport.request('v1.mcp.servers.save', server);

  toggleMcpServer = (prefix: string, enabled: boolean): Promise<any> =>
    this.transport.request('v1.mcp.servers.toggle', { prefix, enabled });

  deleteMcpServer = (prefix: string): Promise<any> =>
    this.transport.request('v1.mcp.servers.delete', { prefix });

  listMcpTools = (): Promise<{
    tools: Array<{
      name?: string;
      namespaced_name?: string;
      server_prefix?: string;
      tool_name?: string;
      description?: string;
    }>;
  }> => this.transport.request('v1.mcp.tools.list', {});

  readMcpResource = (
    serverId: string,
    uri: string
  ): Promise<{
    contents?: Array<{ uri?: string; mimeType?: string; text?: string }>;
    text?: string;
    [key: string]: unknown;
  }> => this.transport.request('v1.mcp.resources.read', { server_id: serverId, uri });

  // Per-Workbench URR DatasetHandles & Rebuildable Indexes
  listWorkbenchDatasets = (workbenchId: string = 'research'): Promise<{ datasets: any[] }> =>
    this.transport.request('v1.datasets.list', { workbench_id: workbenchId });

  inspectWorkbenchDataset = (
    datasetIdOrUrr: string,
    workbenchId?: string
  ): Promise<{ dataset: any }> =>
    this.transport.request('v1.datasets.inspect', {
      dataset_id: datasetIdOrUrr,
      workbench_id: workbenchId,
    });

  publishColumnarDataset = (params: {
    workbench_id: string;
    dataset_id: string;
    frame: Record<string, any>;
    valid_at?: number;
    available_at?: number;
  }): Promise<{ dataset: any; urr: string }> =>
    this.transport.request('v1.datasets.publish_columnar', params);

  clearWorkbenchRebuildableIndexes = (
    workbenchId: string
  ): Promise<{ workbench_id: string; reclaimed_bytes: number }> =>
    this.transport.request('v1.datasets.clear_indexes', { workbench_id: workbenchId });

  listClusters = (): Promise<{
    clusters: Array<{
      workbench_id: string;
      state: string;
      is_enabled: boolean;
      runtime_loaded: boolean;
      placement: { kind: string; binary_path?: string; endpoint?: string };
      sqlite_bytes: number;
      dataset_bytes: number;
      index_bytes: number;
      total_bytes: number;
      quota_bytes: number;
    }>;
  }> => this.transport.request('v1.clusters.list', {});

  hibernateCluster = (
    workbenchId: string
  ): Promise<{ status: string; workbench_id: string; runtime_loaded: boolean }> =>
    this.transport.request('v1.clusters.hibernate', { workbench_id: workbenchId });

  // Scoped Memory Governance
  listScopedMemoryFacts = (params: {
    limit?: number;
    persona_scope?: string;
    include_archived?: boolean;
  }): Promise<{
    facts: Array<{
      id: string;
      tier?: string;
      subject: string;
      predicate: string;
      object: string;
      content?: string;
      confidence?: number;
      recorded_at?: string;
      persona_scope?: string;
    }>;
    archived_facts?: Array<{
      id: string;
      subject: string;
      predicate: string;
      object: string;
      persona_scope?: string;
    }>;
  }> => this.transport.request('v1.memory.facts.list', params);

  restoreMemoryFact = (id: string): Promise<{ id: string; restored?: boolean }> =>
    this.transport.request('v1.memory.facts.restore', { id });

  exportStorageBackup = (
    destinationDir?: string,
    opts?: { include_cas?: boolean; include_secrets?: boolean },
  ): Promise<{
    format_version: number;
    created_at: string;
    sqlite_version?: string;
    cas_included?: boolean;
    datasets_included?: boolean;
    secrets_excluded?: boolean;
    entries?: Array<{ rel_path: string; role: string; size_bytes: number; sha256: string }>;
    backup_dir?: string;
    files?: Array<{ file: string; bytes: number; sha256: string }>;
  }> =>
    this.transport.request('v1.system.backup.export', {
      ...(destinationDir ? { destination_dir: destinationDir } : {}),
      include_cas: opts?.include_cas ?? true,
      include_secrets: opts?.include_secrets ?? false,
    });

  restoreStorageBackup = (
    archiveDir: string,
    targetProfileDir: string,
  ): Promise<{
    status: string;
    target_profile_dir: string;
    restored_entries: number;
    sqlite_files: number;
    cas_files: number;
    dataset_files: number;
    secrets_excluded: boolean;
    requires_reauth: boolean;
  }> =>
    this.transport.request('v1.system.backup.restore', {
      archive_dir: archiveDir,
      target_profile_dir: targetProfileDir,
    });

  // Consolidated Governance Snapshot (1 RPC replacing 10 parallel polling RPCs)
  getGovernanceSnapshot = (): Promise<GovernanceSnapshotResponse> =>
    this.transport.request<GovernanceSnapshotResponse>('v1.governance.snapshot', {});

  // Storage & Idle Hibernation Quota Controls
  async getStorageQuotaPolicy(): Promise<StorageQuotaPolicy> {
    const raw = await this.transport.request<Partial<StorageQuotaPolicy>>(
      'v1.system.storage.quota.get',
      {}
    );
    return {
      ...raw,
      cas_quota_mb: typeof raw?.cas_quota_mb === 'number' ? raw.cas_quota_mb : 2048,
      worktree_ttl_hours: typeof raw?.worktree_ttl_hours === 'number' ? raw.worktree_ttl_hours : 24,
      idle_hibernate_minutes:
        typeof raw?.idle_hibernate_minutes === 'number' ? raw.idle_hibernate_minutes : 10,
    };
  }

  async setStorageQuotaPolicy(policy: {
    cas_quota_mb?: number;
    worktree_ttl_hours?: number;
    idle_hibernate_minutes?: number;
  }): Promise<StorageQuotaPolicy> {
    const raw = await this.transport.request<Partial<StorageQuotaPolicy>>(
      'v1.system.storage.quota.set',
      policy
    );
    return {
      ...raw,
      cas_quota_mb:
        typeof raw?.cas_quota_mb === 'number'
          ? raw.cas_quota_mb
          : (policy.cas_quota_mb ?? 2048),
      worktree_ttl_hours:
        typeof raw?.worktree_ttl_hours === 'number'
          ? raw.worktree_ttl_hours
          : (policy.worktree_ttl_hours ?? 24),
      idle_hibernate_minutes:
        typeof raw?.idle_hibernate_minutes === 'number'
          ? raw.idle_hibernate_minutes
          : (policy.idle_hibernate_minutes ?? 10),
    };
  }

  // Typed Multi-Agent Shared Blackboard Artifacts
  async listBlackboardArtifacts(params?: {
    task_id?: string;
    room_id?: string;
    limit?: number;
  }): Promise<{ artifacts: BlackboardArtifactRecord[] }> {
    const raw = await this.transport.request<any>('v1.blackboard.artifacts.list', params ?? {});
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.artifacts)
        ? raw.artifacts
        : Array.isArray(raw?.items)
          ? raw.items
          : [];
    return { artifacts: list };
  }

  async publishBlackboardArtifact(params: {
    kind: string;
    title: string;
    summary: string;
    content: string;
    task_id?: string;
    room_id?: string;
    author_persona_id?: string;
    workspace_id?: string;
  }): Promise<{ artifact: BlackboardArtifactRecord }> {
    const raw = await this.transport.request<any>('v1.blackboard.artifacts.publish', params);
    return { artifact: (raw?.artifact ?? raw) as BlackboardArtifactRecord };
  }
}

export interface GovernanceSnapshotResponse {
  pending_hooks?: any[];
  bot_escalations?: any[];
  needs_you_items?: any[];
  escalations?: any[];
  bot_handled_items?: any[];
  handled_items?: any[];
  memory_proposals?: any[];
  outbox_actions?: any[];
  outbox?: any[];
  active_grants?: any[];
  authority_grants?: any[];
  grants?: any[];
  personas?: any[];
  rooms?: any[];
  recent_runs?: any[];
  runs?: any[];
  automations?: any[];
  headless_jobs?: any[];
  global_metrics?: any;
  session_metrics?: any;
  metrics?: any;
  [key: string]: unknown;
}

export interface StorageQuotaPolicy {
  cas_quota_mb: number;
  worktree_ttl_hours: number;
  idle_hibernate_minutes: number;
  cas_used_bytes?: number;
  hibernated_runtimes?: number;
  [key: string]: unknown;
}

export type BlackboardArtifactKind =
  | 'PlanSpec'
  | 'InterfaceContract'
  | 'CodePatch'
  | 'TestVerdict'
  | 'ResearchEvidence'
  | 'DatasetHandle'
  | string;

export interface BlackboardArtifactRecord {
  id: string;
  kind: BlackboardArtifactKind;
  title: string;
  summary: string;
  content: string;
  task_id?: string | null;
  room_id?: string | null;
  author_persona_id?: string | null;
  workspace_id?: string | null;
  version?: number;
  created_at?: string;
  updated_at?: string;
}

