import type {
  ExecutionWorkspace,
  WorkspaceFileTree,
  WorkspaceFileContent,
  WriteWorkspaceFileParams,
  WorkspaceDiffSummary,
  WorkspaceDiffEntry,
  WorkspaceFileDiff,
  HarnessDescriptor,
  RunNativeHarnessParams,
  HarnessExecutionResult,
  ResourceActionCapability,
} from '@/types/domain';
import {
  fromDaemon,
  toDaemon,
  normalizeWorkspace,
  normalizeWorkspaceFile,
  normalizeHarness,
} from '../normalizers';
import type { DaemonTransport } from './quant_client';

const normalizeWorkspaceDiffEntry = (value: unknown): WorkspaceDiffEntry => {
  const entry = fromDaemon<WorkspaceDiffEntry>(value);
  return {
    path: entry.path,
    old_path: entry.oldPath ?? entry.old_path ?? null,
    status: entry.status,
    is_staged: entry.isStaged ?? entry.is_staged ?? false,
    additions: entry.additions ?? 0,
    deletions: entry.deletions ?? 0,
  };
};

const normalizeWorkspaceDiffSummary = (value: unknown): WorkspaceDiffSummary => {
  const summary = fromDaemon<WorkspaceDiffSummary>(value);
  return {
    workspace_id: summary.workspaceId ?? summary.workspace_id,
    head_hash: summary.headHash ?? summary.head_hash ?? null,
    base_hash: summary.baseHash ?? summary.base_hash ?? null,
    branch: summary.branch ?? null,
    files: Array.isArray(summary.files) ? summary.files.map(normalizeWorkspaceDiffEntry) : [],
    raw_diff: summary.rawDiff ?? summary.raw_diff ?? '',
    total_additions: summary.totalAdditions ?? summary.total_additions ?? 0,
    total_deletions: summary.totalDeletions ?? summary.total_deletions ?? 0,
    is_clean: summary.isClean ?? summary.is_clean ?? false,
  };
};

const normalizeWorkspaceFileDiff = (value: unknown): WorkspaceFileDiff => {
  const diff = fromDaemon<WorkspaceFileDiff>(value);
  return {
    workspace_id: diff.workspaceId ?? diff.workspace_id,
    path: diff.path,
    diff: diff.diff,
    is_staged: diff.isStaged ?? diff.is_staged ?? false,
  };
};

export class CodingClient {
  constructor(private transport: DaemonTransport) {}

  async spawnCandidates(params: {
    task_id: string;
    base_workspace_id?: string;
    repo_path?: string;
    count?: number;
    base_commit_hash?: string;
    harness_ids?: string[];
    setup_script?: string;
    command_id?: string;
  }): Promise<{
    task_id: string;
    candidates: ExecutionWorkspace[];
    partial: boolean;
    failed: { candidate_index: number; error: string }[];
  }> {
    const raw = await this.transport.request<{
      task_id: string;
      candidates: unknown[];
      partial?: boolean;
      failed?: { candidate_index: number; error: string }[];
    }>('v1.workspaces.candidates.spawn', params);
    return {
      task_id: raw.task_id,
      partial: raw.partial === true,
      failed: raw.failed || [],
      candidates: (raw.candidates || []).map(normalizeWorkspace),
    };
  }

  async compareCandidates(params: {
    task_id?: string;
    workspace_ids?: string[];
  }): Promise<{
    count: number;
    candidates: Array<{
      workspace_id: string;
      name: string;
      path: string;
      branch: string;
      base_commit_hash?: string;
      is_dirty: boolean;
      modified_count: number;
      untracked_count: number;
      deleted_count: number;
      modified_files: string[];
      untracked_files: string[];
      deleted_files: string[];
      diff: string;
      status: string;
    }>;
  }> {
    return this.transport.request('v1.workspaces.candidates.compare', params);
  }

  async runCandidateRace(params: {
    task_id: string;
    base_workspace_id?: string;
    candidates?: Array<{
      candidate_id: string;
      model_id: string;
      harness_id: string;
      workspace_id?: string;
    }>;
    test_command?: string;
    timeout_seconds?: number;
  }): Promise<{
    race_id: string;
    task_id: string;
    winner_candidate_id?: string;
    candidate_reports: Array<{
      candidate_id: string;
      model_id: string;
      workspace_id: string;
      worktree_path: string;
      test_passed: boolean;
      tests_succeeded: number;
      tests_failed: number;
      test_output: string;
      modified_files: string[];
      total_tokens: number;
      execution_duration_ms: number;
    }>;
    completed_at: string;
  }> {
    return this.transport.request('v1.workspaces.candidates.race', params);
  }

  async integrateCandidate(params: {
    winner_workspace_id?: string;
    winnerWorkspaceId?: string;
    target_branch?: string;
    targetBranch?: string;
    command_id?: string;
    commandId?: string;
    loser_workspace_ids?: string[];
    force_loser_cleanup?: boolean;
    preview?: boolean;
    expected_target_head?: string;
    expected_winner_head?: string;
  }): Promise<{
    winner_workspace_id: string;
    winner_branch: string;
    target_branch: string;
    is_stale_base: boolean;
    current_target_head?: string;
    winner_base_commit?: string;
    winner_head?: string;
    merge_status?: string;
    preview?: boolean;
    merge_success: boolean;
    merge_detail: string;
    loser_cleanup: Array<{ workspace_id: string; success: boolean; error?: string }>;
  }> {
    const raw = await this.transport.request<any>('v1.workspaces.integrate', toDaemon(params));
    return {
      ...raw,
      winner_workspace_id: raw.winner_workspace_id ?? raw.winnerWorkspaceId ?? '',
      winner_branch: raw.winner_branch ?? raw.winnerBranch ?? '',
      target_branch: raw.target_branch ?? raw.targetBranch ?? '',
      is_stale_base: Boolean(raw.is_stale_base ?? raw.isStaleBase),
      merge_status: raw.merge_status ?? raw.mergeStatus,
      merge_success: Boolean(raw.merge_success ?? raw.mergeSuccess),
      merge_detail: String(raw.merge_detail ?? raw.mergeDetail ?? ''),
      loser_cleanup: Array.isArray(raw.loser_cleanup ?? raw.loserCleanup) ? (raw.loser_cleanup ?? raw.loserCleanup) : [],
    };
  }

  async getWorkspaceFileTree(
    workspaceId: string,
    relativeDir?: string,
    maxDepth?: number
  ): Promise<WorkspaceFileTree> {
    return fromDaemon<WorkspaceFileTree>(
      await this.transport.request<unknown>('v1.workspace.files.tree', {
        workspace_id: workspaceId,
        relative_dir: relativeDir,
        max_depth: maxDepth,
      })
    );
  }

  async readWorkspaceFile(
    workspaceId: string,
    path: string,
    maxBytes?: number
  ): Promise<WorkspaceFileContent> {
    return normalizeWorkspaceFile(
      await this.transport.request<WorkspaceFileContent>('v1.workspace.files.read', {
        workspace_id: workspaceId,
        path,
        max_bytes: maxBytes,
      })
    );
  }

  async writeWorkspaceFile(
    paramsOrWorkspaceId: WriteWorkspaceFileParams | string,
    path?: string,
    content?: string,
    options?: { overwrite?: boolean; createParents?: boolean; create_parents?: boolean }
  ): Promise<WorkspaceFileContent> {
    const payload: WriteWorkspaceFileParams =
      typeof paramsOrWorkspaceId === 'string'
        ? {
            workspace_id: paramsOrWorkspaceId,
            path: path || '',
            content: content ?? '',
            create_parents: options?.create_parents ?? options?.createParents ?? true,
            overwrite: options?.overwrite ?? true,
          }
        : paramsOrWorkspaceId;
    return normalizeWorkspaceFile(
      await this.transport.request<WorkspaceFileContent>(
        'v1.workspace.files.write',
        toDaemon(payload)
      )
    );
  }

  async createWorkspaceDirectory(
    workspaceId: string,
    path: string
  ): Promise<{ workspace_id: string; path: string; created?: boolean }> {
    return this.transport.request('v1.workspace.files.create_dir', {
      workspace_id: workspaceId,
      path,
    });
  }

  async renameWorkspaceFile(
    workspaceId: string,
    fromPath: string,
    toPath: string
  ): Promise<{ workspace_id: string; from_path: string; to_path: string; renamed?: boolean }> {
    return this.transport.request('v1.workspace.files.rename', {
      workspace_id: workspaceId,
      from_path: fromPath,
      to_path: toPath,
    });
  }

  async deleteWorkspaceFile(
    workspaceId: string,
    path: string
  ): Promise<{ workspace_id: string; path: string; deleted?: boolean }> {
    return this.transport.request('v1.workspace.files.delete', {
      workspace_id: workspaceId,
      path,
    });
  }

  async searchWorkspaceFiles(
    workspaceId: string,
    query: string,
    caseSensitive = false,
    maxResults = 150
  ): Promise<{ matches: Array<{ path: string; line: number; text: string }>; truncated: boolean }> {
    const raw = await this.transport.request<{
      matches?: Array<{ path?: string; line?: number; line_number?: number; text?: string; snippet?: string }>;
      truncated?: boolean;
    }>('v1.workspace.files.search', {
      workspace_id: workspaceId,
      query,
      case_sensitive: caseSensitive,
      max_results: maxResults,
    });
    return {
      matches: Array.isArray(raw?.matches)
        ? raw.matches.map((m) => ({
            path: String(m.path ?? ''),
            line: Number(m.line ?? m.line_number ?? 1),
            text: String(m.text ?? m.snippet ?? ''),
          }))
        : [],
      truncated: Boolean(raw?.truncated),
    };
  }

  async getWorkspaceDiff(workspaceId: string, staged?: boolean): Promise<WorkspaceDiffSummary> {
    return normalizeWorkspaceDiffSummary(
      await this.transport.request<unknown>('v1.workspace.diff', {
        workspace_id: workspaceId,
        staged,
      })
    );
  }

  async getWorkspaceFileDiff(
    workspaceId: string,
    path: string,
    staged?: boolean
  ): Promise<WorkspaceFileDiff> {
    return normalizeWorkspaceFileDiff(
      await this.transport.request<unknown>('v1.workspace.diff.file', {
        workspace_id: workspaceId,
        path,
        staged,
      })
    );
  }

  async stageWorkspaceFile(
    workspaceId: string,
    path: string
  ): Promise<{ staged: boolean; path: string }> {
    return this.transport.request<{ staged: boolean; path: string }>('v1.workspace.git.stage', {
      workspace_id: workspaceId,
      path,
    });
  }

  async unstageWorkspaceFile(
    workspaceId: string,
    path: string
  ): Promise<{ unstaged: boolean; path: string }> {
    return this.transport.request<{ unstaged: boolean; path: string }>('v1.workspace.git.unstage', {
      workspace_id: workspaceId,
      path,
    });
  }

  async discardWorkspaceFile(
    workspaceId: string,
    path: string
  ): Promise<{ discarded: boolean; path: string }> {
    return this.transport.request<{ discarded: boolean; path: string }>('v1.workspace.git.discard', {
      workspace_id: workspaceId,
      path,
    });
  }

  async commitWorkspace(
    workspaceId: string,
    message: string
  ): Promise<{ committed: boolean; output: string }> {
    return this.transport.request<{ committed: boolean; output: string }>('v1.workspace.git.commit', {
      workspace_id: workspaceId,
      message,
    });
  }

  async listHarnesses(): Promise<HarnessDescriptor[]> {
    return (await this.transport.request<HarnessDescriptor[]>('v1.harness.list', {})).map(
      normalizeHarness
    );
  }

  async getHarness(harnessId: string): Promise<HarnessDescriptor> {
    return normalizeHarness(
      await this.transport.request<HarnessDescriptor>('v1.harness.get', {
        harness_id: harnessId,
      })
    );
  }

  async runNativeHarness(params: RunNativeHarnessParams): Promise<HarnessExecutionResult> {
    return this.transport.request<HarnessExecutionResult>('v1.harness.run_native', {
      harness_id: params.harness_id ?? params.harnessId,
      instruction: params.instruction,
      workspace_id: params.workspace_id ?? params.workspaceId,
      cwd: params.cwd,
    });
  }

  async cancelHarness(harnessId: string, runId: string): Promise<{ cancelled: boolean }> {
    return this.transport.request<{ cancelled: boolean }>('v1.harness.cancel', {
      harness_id: harnessId,
      run_id: runId,
    });
  }

  async steerHarness(
    harnessId: string,
    runId: string,
    guidance: string
  ): Promise<{ steered: boolean }> {
    return this.transport.request<{ steered: boolean }>('v1.harness.steer', {
      harness_id: harnessId,
      run_id: runId,
      guidance,
    });
  }

  async steerWorkspaceAgent(workspaceId: string, instruction: string): Promise<any> {
    return this.transport.request<any>('v1.workspaces.agent_steer', {
      workspace_id: workspaceId,
      instruction,
    });
  }

  async getResourceCapabilities(
    resourceId: string,
    workspaceId?: string
  ): Promise<ResourceActionCapability[]> {
    const list = await this.transport.request<unknown[]>('v1.resources.capabilities', {
      resource_id: resourceId,
      workspace_id: workspaceId,
    });
    return list.map((c) => fromDaemon<ResourceActionCapability>(c));
  }
}
