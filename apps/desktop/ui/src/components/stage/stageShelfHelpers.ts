import { daemonClient } from '@/api/daemon_client';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import type { StageArtifact } from '@/types/stage';
import { wireToStageArtifact } from './stageMappers';

export function mapStageDomainToBlackboardKind(domain?: string | null, artKind?: string | null): string {
  return workbenchRegistry.resolveBlackboardKind(domain, artKind);
}

export async function hydratePersistedStageArtifact(
  id: string,
  version?: number,
): Promise<{ item: StageArtifact; history: StageArtifact[] }> {
  const res: any = await daemonClient.shared.getArtifactById(id, version);
  const rawItem = res?.artifact ?? res;
  const content = typeof res?.content === 'string' ? res.content : String(rawItem?.content ?? '');
  const item = wireToStageArtifact(
    {
      ...rawItem,
      artifact_id: rawItem?.artifact_id || id,
      version: res?.version ?? rawItem?.version ?? version ?? 1,
    },
    content,
  );
  const history = Array.isArray(res?.versions)
    ? res.versions.map((v: any) =>
        wireToStageArtifact(v, v.version === item.version ? item.content : undefined),
      )
    : [item];
  return { item, history };
}

export function buildStageArtifactDownloadName(artifact: StageArtifact): { filename: string; ext: string } {
  let ext = artifact.language || 'txt';
  if (artifact.kind === 'html') ext = 'html';
  else if (artifact.kind === 'react') ext = artifact.language === 'jsx' ? 'jsx' : 'tsx';
  else if (artifact.kind === 'svg') ext = 'svg';
  else if (artifact.kind === 'mermaid') ext = 'mmd';
  else if (artifact.kind === 'csv') ext = 'csv';
  else if (artifact.kind === 'diff') ext = 'diff';
  else if (artifact.kind === 'markdown') ext = 'md';
  const safeName = (artifact.title || 'artifact').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
  return { filename: `${safeName}_v${artifact.version}.${ext}`, ext };
}
