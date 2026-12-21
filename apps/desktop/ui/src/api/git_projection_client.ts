import { daemonClient } from './daemon_client';

export interface ShipProjectionParams {
  workspace_root: string;
  expected_head_oid?: string;
  subject: string;
  body?: string;
  session_id?: string;
  evidence_digest?: string;
  study_id?: string;
  actor_summary?: string;
}

export interface ShipProjectionReceipt {
  commit_oid: string;
  notes_ref: string;
  intent_id?: string | null;
}

export async function shipCleanProjection(
  params: ShipProjectionParams,
): Promise<ShipProjectionReceipt> {
  const { head_oid } = await daemonClient.request<{ head_oid: string }>('v1.git.head.get', {
    workspace_root: params.workspace_root,
  });
  return daemonClient.request<ShipProjectionReceipt>('v1.git.projection.ship', {
    ...params,
    expected_head_oid: params.expected_head_oid ?? head_oid,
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
