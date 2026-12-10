export type ArtifactKind = 'html' | 'react' | 'svg' | 'mermaid' | 'markdown' | 'code' | 'csv' | 'diff';

export interface ArtifactRecord {
  /** Unique key per occurrence/version (e.g. `${artifactId}:v${version}`) */
  key: string;
  /** Stable slug shared across revisions (v1 -> v2 -> v3) */
  artifactId: string;
  title: string;
  kind: ArtifactKind;
  domain?: string;
  content: string;
  structured?: Record<string, any> | null;
  digest?: string;
  sourceUrr?: string;
  casSha256?: string;
  language?: string;
  version: number;
  updatedAt?: string;
  streaming?: boolean;
  source: 'tool' | 'fenced';
  workbenchId?: string;
  workspaceId?: string;
  taskId?: string;
  sessionId?: string;
  runId?: string;
  author?: 'agent' | 'human';
  authorPersonaId?: string;
}

function parseMaybeObj(val: unknown): Record<string, any> | null {
  if (val && typeof val === 'object') return val as Record<string, any>;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, any>;
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeKind(raw: unknown): ArtifactKind {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'html' || s === 'react' || s === 'svg' || s === 'mermaid' || s === 'markdown' || s === 'code' || s === 'csv' || s === 'diff') return s;
  if (s === 'tsx' || s === 'jsx') return 'react';
  return 'markdown';
}

function toRawArtifact(raw: unknown, streaming = false): Omit<ArtifactRecord, 'key' | 'version'> | null {
  const obj = parseMaybeObj(raw);
  if (!obj) return null;
  const content = typeof obj.content === 'string' ? obj.content : '';
  const hasPersistedHandle = Boolean(
    (obj.artifact_id || obj.artifactId) &&
      (obj.cas_sha256 || obj.content_hash || typeof obj.version === 'number'),
  );
  if (!content.trim() && !hasPersistedHandle) return null;
  const artifactId = String(obj.artifact_id || obj.artifactId || obj.id || 'artifact').trim() || 'artifact';
  const title = String(obj.title || artifactId).trim() || 'Artifact';
  return {
    artifactId,
    title,
    kind: normalizeKind(obj.kind),
    domain: typeof obj.domain === 'string' && obj.domain.trim() ? obj.domain.trim() : undefined,
    content,
    structured: obj.structured && typeof obj.structured === 'object' ? obj.structured : undefined,
    digest: typeof obj.digest === 'string' ? obj.digest : undefined,
    sourceUrr: typeof obj.source_urr === 'string' ? obj.source_urr : typeof obj.sourceUrr === 'string' ? obj.sourceUrr : undefined,
    casSha256: typeof obj.cas_sha256 === 'string' ? obj.cas_sha256 : typeof obj.content_hash === 'string' ? obj.content_hash : undefined,
    language: typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : undefined,
    updatedAt: typeof obj.updated_at === 'string' ? obj.updated_at : undefined,
    workbenchId: typeof obj.workbench_id === 'string' ? obj.workbench_id : undefined,
    workspaceId: typeof obj.workspace_id === 'string' ? obj.workspace_id : undefined,
    taskId: typeof obj.task_id === 'string' ? obj.task_id : undefined,
    sessionId: typeof obj.session_id === 'string' ? obj.session_id : undefined,
    runId: typeof obj.run_id === 'string' ? obj.run_id : undefined,
    author: obj.author === 'human' ? 'human' : 'agent',
    authorPersonaId: typeof obj.author_persona_id === 'string' ? obj.author_persona_id : undefined,
    streaming: streaming || undefined,
    source: 'tool',
  };
}

/**
 * Extracts artifacts emitted via:
 * 1) Untruncated `ui_surfaces` (`surface_type === 'artifact'`)
 * 2) Persisted `metadata.artifacts` or live `tool_output` / `tool_input` (`publish_artifact`)
 * 3) Auto-detected closed or actively streaming fenced blocks (`html`, `tsx`, `jsx`, `svg`, `mermaid`)
 */
export function extractRawArtifactsFromTurn(opts: {
  activities?: any[];
  uiSurfaces?: any[];
  persistedArtifacts?: any[];
  markdownText?: string;
  isStreaming?: boolean;
  turnKey: string;
}): Array<Omit<ArtifactRecord, 'key' | 'version'>> {
  const byId = new Map<string, Omit<ArtifactRecord, 'key' | 'version'>>();

  // 1. Canonical untruncated UiSurfacePayload::Artifact envelopes
  if (Array.isArray(opts.uiSurfaces)) {
    for (const surf of opts.uiSurfaces) {
      const payload = surf?.payload && typeof surf.payload === 'object' ? surf.payload : surf;
      if (payload?.surface_type === 'artifact') {
        const parsed = toRawArtifact(payload, false);
        if (parsed) byId.set(parsed.artifactId, parsed);
      }
    }
  }

  // 2. Persisted metadata.artifacts
  if (Array.isArray(opts.persistedArtifacts)) {
    for (const raw of opts.persistedArtifacts) {
      const parsed = toRawArtifact(raw, false);
      if (parsed && !byId.has(parsed.artifactId)) {
        byId.set(parsed.artifactId, parsed);
      }
    }
  }

  // 3. Activities (`ui_surface`, `tool_output`, and live `tool_input` while streaming)
  if (Array.isArray(opts.activities)) {
    for (const act of opts.activities) {
      const payload = parseMaybeObj(act?.payload);
      if (!payload) continue;
      if (act?.kind === 'ui_surface' && payload.payload?.surface_type === 'artifact') {
        const parsed = toRawArtifact(payload.payload, false);
        if (parsed) byId.set(parsed.artifactId, parsed);
        continue;
      }
      if (act?.kind === 'tool_output') {
        const toolName = String(payload.name || payload.tool || payload.tool_name || '').toLowerCase();
        if (toolName === 'publish_artifact') {
          const parsed = toRawArtifact(payload.output ?? payload.result ?? payload, false);
          if (parsed && !byId.has(parsed.artifactId)) byId.set(parsed.artifactId, parsed);
        }
        continue;
      }
      if (opts.isStreaming && act?.kind === 'tool_input') {
        const calls = Array.isArray(payload.calls) ? payload.calls : [payload];
        for (const call of calls) {
          if (String(call?.name || call?.tool || '').toLowerCase() !== 'publish_artifact') continue;
          const parsed = toRawArtifact(call?.arguments ?? call?.input ?? call, true);
          if (parsed && !byId.has(parsed.artifactId)) byId.set(parsed.artifactId, parsed);
        }
      }
    }
  }

  if (byId.size > 0) return Array.from(byId.values());

  // 4. Auto-detect closed or actively streaming fenced blocks (Open WebUI + LobeChat hybrid pattern)
  const text = opts.markdownText || '';
  if (!text.includes('```')) return [];

  const results: Array<Omit<ArtifactRecord, 'key' | 'version'>> = [];
  const closedRe = /```(html|svg|mermaid|tsx|jsx)\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  let lastClosedEnd = 0;
  while ((match = closedRe.exec(text)) !== null) {
    lastClosedEnd = match.index + match[0].length;
    const rawLang = match[1].toLowerCase();
    const kind: ArtifactKind = rawLang === 'tsx' || rawLang === 'jsx' ? 'react' : (rawLang as ArtifactKind);
    const body = match[2].trim();
    if (!body) continue;
    const isRenderable =
      (kind === 'html' && /<!doctype|<html|<style|<script|<div/i.test(body) && body.length > 60) ||
      (kind === 'react' && /(export\s+default|function\s+App|const\s+App\s*=)/.test(body) && /<[A-Za-z]/.test(body) && body.length > 80) ||
      (kind === 'svg' && /<svg[\s>]/i.test(body)) ||
      (kind === 'mermaid' && body.length > 15);
    if (!isRenderable) continue;
    idx += 1;
    const titleMatch = kind === 'html' ? body.match(/<title>([^<]+)<\/title>/i) : null;
    results.push({
      artifactId: `${kind}-${opts.turnKey}-${idx}`,
      title:
        titleMatch?.[1]?.trim() ||
        (kind === 'html' ? 'Interactive Preview' : kind === 'react' ? 'React Component' : kind === 'svg' ? 'SVG Graphic' : 'Mermaid Diagram'),
      kind,
      language: rawLang === 'tsx' || rawLang === 'jsx' ? rawLang : undefined,
      content: body,
      source: 'fenced',
    });
  }

  // Live streaming open fence (before closing ``` arrives)
  if (opts.isStreaming) {
    const tail = text.slice(lastClosedEnd);
    const openMatch = tail.match(/```(html|svg|mermaid|tsx|jsx)\s*\n([\s\S]{40,})$/i);
    if (openMatch) {
      const rawLang = openMatch[1].toLowerCase();
      const kind: ArtifactKind = rawLang === 'tsx' || rawLang === 'jsx' ? 'react' : (rawLang as ArtifactKind);
      const body = openMatch[2];
      idx += 1;
      results.push({
        artifactId: `${kind}-${opts.turnKey}-${idx}`,
        title: kind === 'html' ? 'Interactive Preview' : kind === 'react' ? 'React Component' : kind === 'svg' ? 'SVG Graphic' : 'Mermaid Diagram',
        kind,
        language: rawLang === 'tsx' || rawLang === 'jsx' ? rawLang : undefined,
        content: body,
        streaming: true,
        source: 'fenced',
      });
    }
  }

  return results;
}

/**
 * Builds chronological version history across all turns (`v1 -> v2 -> v3`) grouped by `artifactId`.
 */
export function buildArtifactCatalog(
  turns: Array<{ turnKey: string; items: Array<Omit<ArtifactRecord, 'key' | 'version'>> }>,
): {
  byTurn: Record<string, ArtifactRecord[]>;
  versionsByArtifactId: Record<string, ArtifactRecord[]>;
  all: ArtifactRecord[];
} {
  const byTurn: Record<string, ArtifactRecord[]> = {};
  const versionsByArtifactId: Record<string, ArtifactRecord[]> = {};
  const all: ArtifactRecord[] = [];

  for (const turn of turns) {
    const turnRecords: ArtifactRecord[] = [];
    for (const item of turn.items) {
      const list = (versionsByArtifactId[item.artifactId] ||= []);
      const version = list.length + 1;
      const rec: ArtifactRecord = {
        ...item,
        version,
        key: `${item.artifactId}:v${version}`,
      };
      list.push(rec);
      turnRecords.push(rec);
      all.push(rec);
    }
    if (turnRecords.length > 0) byTurn[turn.turnKey] = turnRecords;
  }

  return { byTurn, versionsByArtifactId, all };
}
