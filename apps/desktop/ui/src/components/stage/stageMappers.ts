import type { ArtifactRecord } from '@/components/chat/artifacts/artifactTypes';
import type { StageArtifact, StageCoreKind } from '@/types/stage';

export function normalizeStageKind(raw?: string): StageCoreKind {
  const s = (raw || '').toLowerCase().trim();
  if (
    s === 'html' ||
    s === 'react' ||
    s === 'svg' ||
    s === 'mermaid' ||
    s === 'markdown' ||
    s === 'code' ||
    s === 'csv' ||
    s === 'diff'
  ) {
    return s;
  }
  if (s === 'tsx' || s === 'jsx') return 'react';
  return 'markdown';
}

export function wireToStageArtifact(raw: any, contentOverride?: string): StageArtifact {
  const id = String(raw?.artifact_id || raw?.artifactId || raw?.id || 'artifact');
  const version = typeof raw?.version === 'number' ? raw.version : 1;
  let structured: Record<string, any> | null = raw?.structured ?? null;
  if (!structured && typeof raw?.structured_json === 'string' && raw.structured_json.trim()) {
    try {
      structured = JSON.parse(raw.structured_json);
    } catch {
      structured = null;
    }
  }
  return {
    key: `${id}:v${version}`,
    artifactId: id,
    title: String(raw?.title || id),
    kind: normalizeStageKind(raw?.kind),
    domain: typeof raw?.domain === 'string' && raw.domain.trim() ? raw.domain.trim() : undefined,
    language: typeof raw?.language === 'string' && raw.language.trim() ? raw.language.trim() : undefined,
    mime: typeof raw?.mime === 'string' ? raw.mime : undefined,
    content: typeof contentOverride === 'string' ? contentOverride : String(raw?.content || ''),
    structured,
    digest: typeof raw?.digest === 'string' ? raw.digest : undefined,
    sourceUrr:
      typeof raw?.source_urr === 'string'
        ? raw.source_urr
        : typeof raw?.sourceUrr === 'string'
          ? raw.sourceUrr
          : undefined,
    casSha256:
      typeof raw?.cas_sha256 === 'string'
        ? raw.cas_sha256
        : typeof raw?.content_hash === 'string'
          ? raw.content_hash
          : undefined,
    version,
    createdAt: typeof raw?.created_at === 'number' ? raw.created_at : undefined,
    updatedAt: typeof raw?.updated_at === 'string' ? raw.updated_at : undefined,
    source: raw?.source === 'blackboard' ? 'blackboard' : 'version',
    workbenchId: raw?.workbench_id ?? raw?.workbenchId ?? undefined,
    workspaceId: raw?.workspace_id ?? raw?.workspaceId ?? undefined,
    taskId: raw?.task_id ?? raw?.taskId ?? undefined,
    roomId: raw?.room_id ?? raw?.roomId ?? undefined,
    sessionId: raw?.session_id ?? raw?.sessionId ?? undefined,
    runId: raw?.run_id ?? raw?.runId ?? undefined,
    author: raw?.author === 'human' ? 'human' : 'agent',
    authorPersonaId: raw?.author_persona_id ?? raw?.authorPersonaId ?? undefined,
  };
}

export function turnRecordToStageArtifact(rec: ArtifactRecord): StageArtifact {
  return {
    key: rec.key,
    artifactId: rec.artifactId,
    title: rec.title,
    kind: normalizeStageKind(rec.kind),
    domain: rec.domain,
    language: rec.language,
    content: rec.content,
    structured: rec.structured ?? null,
    digest: rec.digest,
    sourceUrr: rec.sourceUrr,
    casSha256: rec.casSha256,
    version: rec.version,
    updatedAt: rec.updatedAt,
    streaming: rec.streaming,
    source: rec.source,
    workbenchId: rec.workbenchId,
    workspaceId: rec.workspaceId,
    taskId: rec.taskId,
    sessionId: rec.sessionId,
    runId: rec.runId,
    author: rec.author,
    authorPersonaId: rec.authorPersonaId,
  };
}
