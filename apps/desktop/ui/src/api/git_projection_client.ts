import { daemonClient } from './daemon_client';

export interface ShipProjectionParams {
  workspace_root: string;
  expected_head_oid?: string;
  expected_tree_oid?: string;
  subject: string;
  body?: string;
  session_id?: string;
  evidence_digest?: string;
  study_id?: string;
  actor_summary?: string;
  approval_grant_id?: string;
}

export interface ShipProjectionReceipt {
  commit_oid: string;
  tree_oid?: string | null;
  notes_ref: string;
  intent_id?: string | null;
}

export interface GitHeadSnapshot {
  head_oid: string;
  tree_oid: string;
}

export async function getGitHeadSnapshot(workspaceRoot: string): Promise<GitHeadSnapshot> {
  return daemonClient.request<GitHeadSnapshot>('v1.git.head.get', { workspace_root: workspaceRoot });
}

export async function shipCleanProjection(
  params: ShipProjectionParams,
): Promise<ShipProjectionReceipt> {
  if (!params.expected_head_oid?.trim() || !params.expected_tree_oid?.trim()) {
    throw new Error('Git Ship requires a reviewed expected_head_oid and expected_tree_oid snapshot.');
  }
  return daemonClient.request<ShipProjectionReceipt>('v1.git.projection.ship', {
    ...params,
    expected_head_oid: params.expected_head_oid.trim(),
    expected_tree_oid: params.expected_tree_oid.trim(),
  });
}

export async function steerSession(
  sessionId: string,
  message: string,
  taskId?: string,
): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.sessions.steer', {
    session_id: sessionId,
    message,
    ...(taskId ? { task_id: taskId } : {}),
  });
}

export async function getGitManifest(workspaceRoot: string): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.git.manifest.get', {
    workspace_root: workspaceRoot,
  });
}

export async function rebuildGitIndex(
  workspaceRoot: string,
  workspaceId?: string,
): Promise<Record<string, unknown>> {
  return daemonClient.request<Record<string, unknown>>('v1.git.rebuild', {
    workspace_root: workspaceRoot,
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  });
}
