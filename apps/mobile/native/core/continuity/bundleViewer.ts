export interface ContinuityBundleSummary {
  bundleHash: string;
  workbench: 'copilot' | 'engineering' | 'research' | 'quant';
  workspaceId: string;
  headOid?: string;
  deltaCount: number;
  createdAtMs: number;
}

export function summarizeBundleManifest(
  bundleHash: string,
  manifest: Record<string, unknown>,
): ContinuityBundleSummary {
  const wbRaw = typeof manifest.workbench === 'string' ? manifest.workbench : 'copilot';
  const workbench =
    wbRaw === 'engineering' || wbRaw === 'coding'
      ? 'engineering'
      : wbRaw === 'research'
        ? 'research'
        : wbRaw === 'quant'
          ? 'quant'
          : 'copilot';
  const deltas = Array.isArray(manifest.uncommitted_deltas) ? manifest.uncommitted_deltas.length : 0;
  return {
    bundleHash,
    workbench,
    workspaceId: typeof manifest.workspace_id === 'string' ? manifest.workspace_id : 'unknown',
    headOid: typeof manifest.head_oid === 'string' ? manifest.head_oid : undefined,
    deltaCount: deltas,
    createdAtMs: typeof manifest.created_at_ms === 'number' ? manifest.created_at_ms : 0,
  };
}
