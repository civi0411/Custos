import { useEffect, useMemo, useRef, useState } from 'react';
import { buildArtifactCatalog, extractRawArtifactsFromTurn, type ArtifactRecord } from './artifactTypes';

/**
 * Shared state hook for Claude-style side-by-side Artifacts across `/bots` and `/studio`.
 * Tracks chronological versions (`v1 -> v2 -> v3`) per `artifactId` and auto-opens newly emitted
 * or actively streaming artifacts while letting the user close or switch versions freely.
 */
export function useArtifactPane(
  scopeKey: string,
  turns: Array<{ turnKey: string; items: Array<Omit<ArtifactRecord, 'key' | 'version'>> }>,
) {
  const catalog = useMemo(() => buildArtifactCatalog(turns), [turns]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const initializedRef = useRef(false);
  const seenKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setOpenKey(null);
    initializedRef.current = false;
    seenKeysRef.current = new Set();
  }, [scopeKey]);

  useEffect(() => {
    if (!initializedRef.current) {
      // Seed baseline from initial loaded history without hijacking screen
      initializedRef.current = true;
      for (const rec of catalog.all) seenKeysRef.current.add(rec.key);
      const liveTool = [...catalog.all].reverse().find((r) => r.source === 'tool' && r.streaming);
      if (liveTool) setOpenKey(liveTool.key);
      return;
    }
    // Auto-open ONLY explicit publish_artifact tool calls — never hijack screen on normal markdown code fences
    for (let i = catalog.all.length - 1; i >= 0; i -= 1) {
      const rec = catalog.all[i];
      if (!seenKeysRef.current.has(rec.key)) {
        seenKeysRef.current.add(rec.key);
        if (rec.source === 'tool') {
          setOpenKey(rec.key);
          break;
        }
      }
    }
  }, [catalog.all]);

  const activeArtifact = useMemo(
    () => (openKey ? catalog.all.find((a) => a.key === openKey) ?? null : null),
    [catalog.all, openKey],
  );
  const activeVersions = useMemo(
    () => (activeArtifact ? catalog.versionsByArtifactId[activeArtifact.artifactId] ?? [activeArtifact] : []),
    [activeArtifact, catalog.versionsByArtifactId],
  );

  return {
    byTurn: catalog.byTurn,
    activeArtifact,
    activeVersions,
    openArtifact: (art: ArtifactRecord) => setOpenKey(art.key),
    closeArtifact: () => setOpenKey(null),
  };
}

export function useStudioArtifactPane(
  scopeKey: string,
  messages: Array<{ id?: string; role?: string; content?: string; runId?: string; activities?: any[]; uiSurfaces?: any[] }>,
  liveRunId?: string,
  liveSnapshot?: { status?: string; text?: string; activities?: any[]; ui_surfaces?: any[] } | null,
) {
  const turns = useMemo(() => {
    const out: Array<{ turnKey: string; items: ReturnType<typeof extractRawArtifactsFromTurn> }> = [];
    const liveActive = Boolean(
      liveSnapshot?.status && !['completed', 'failed', 'cancelled', 'interrupted'].includes(liveSnapshot.status),
    );
    messages.forEach((msg, i) => {
      if (msg.role === 'user') return;
      const isLive = Boolean(liveRunId && msg.runId === liveRunId);
      const text = isLive ? (liveSnapshot?.text ?? msg.content ?? '') : (msg.content ?? '');
      const acts = isLive ? (liveSnapshot?.activities ?? msg.activities) : msg.activities;
      const surfaces = isLive ? (liveSnapshot?.ui_surfaces ?? msg.uiSurfaces) : msg.uiSurfaces;
      const turnKey = String(msg.id || i);
      const items = extractRawArtifactsFromTurn({
        activities: acts,
        uiSurfaces: surfaces,
        markdownText: text,
        isStreaming: isLive && liveActive,
        turnKey,
      });
      if (items.length > 0) out.push({ turnKey, items });
    });
    return out;
  }, [messages, liveRunId, liveSnapshot?.status, liveSnapshot?.text, liveSnapshot?.activities, liveSnapshot?.ui_surfaces]);
  return useArtifactPane(scopeKey, turns);
}
