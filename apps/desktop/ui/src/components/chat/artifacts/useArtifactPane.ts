import { useEffect, useMemo, useRef, useState } from 'react';
import { useOptionalStage } from '@/components/stage/StageContext';
import { buildArtifactCatalog, extractRawArtifactsFromTurn, type ArtifactRecord } from './artifactTypes';

/**
 * Shared state hook for Sovereign Stage Artifacts across `/bots` and `/studio`.
 * Tracks chronological versions (`v1 -> v2 -> v3`) per `artifactId` and notifies
 * Sovereign Stage on newly published/streaming tool artifacts without stealing focus.
 */
export function useArtifactPane(
  scopeKey: string,
  turns: Array<{ turnKey: string; items: Array<Omit<ArtifactRecord, 'key' | 'version'>> }>,
) {
  const stage = useOptionalStage();
  const announceLiveArtifact = stage?.announceLiveArtifact;
  const openFromTurn = stage?.openFromTurn;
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
      if (liveTool) {
        if (announceLiveArtifact) announceLiveArtifact(liveTool, catalog.versionsByArtifactId[liveTool.artifactId]);
        else setOpenKey(liveTool.key);
      }
      return;
    }
    // Notify Sovereign Stage on explicit publish_artifact tool calls — never hijack on fenced code blocks
    for (let i = catalog.all.length - 1; i >= 0; i -= 1) {
      const rec = catalog.all[i];
      if (!seenKeysRef.current.has(rec.key)) {
        seenKeysRef.current.add(rec.key);
        if (rec.source === 'tool') {
          if (announceLiveArtifact) announceLiveArtifact(rec, catalog.versionsByArtifactId[rec.artifactId]);
          else setOpenKey(rec.key);
          break;
        }
      }
    }
  }, [announceLiveArtifact, catalog.all, catalog.versionsByArtifactId]);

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
    versionsByArtifactId: catalog.versionsByArtifactId,
    activeArtifact,
    activeVersions,
    openArtifact: (art: ArtifactRecord) => {
      if (openFromTurn) {
        openFromTurn(art, catalog.versionsByArtifactId[art.artifactId]);
      } else {
        setOpenKey(art.key);
      }
    },
    closeArtifact: () => setOpenKey(null),
  };
}

export function useStudioArtifactPane(
  scopeKey: string,
  messages: Array<{ id?: string; role?: string; text?: string; content?: string; runId?: string; activities?: any[]; uiSurfaces?: any[]; persistedArtifacts?: any[] }>,
  liveRunId?: string,
  liveSnapshot?: { status?: string; text?: string; activities?: any[]; ui_surfaces?: any[] } | null,
) {
  const settledTurns = useMemo(() => {
    const out: Array<{ turnKey: string; items: ReturnType<typeof extractRawArtifactsFromTurn> }> = [];
    messages.forEach((msg, i) => {
      if (msg.role === 'user') return;
      if (liveRunId && msg.runId === liveRunId) return;
      const turnKey = String(msg.id || i);
      const items = extractRawArtifactsFromTurn({
        activities: msg.activities,
        uiSurfaces: msg.uiSurfaces,
        persistedArtifacts: msg.persistedArtifacts,
        markdownText: msg.text ?? msg.content ?? '',
        isStreaming: false,
        turnKey,
      });
      if (items.length > 0) out.push({ turnKey, items });
    });
    return out;
  }, [messages, liveRunId]);

  const turns = useMemo(() => {
    if (!liveRunId) return settledTurns;
    const liveIdx = messages.findIndex((m) => m.role !== 'user' && m.runId === liveRunId);
    if (liveIdx < 0) return settledTurns;
    const msg = messages[liveIdx];
    const liveActive = Boolean(
      liveSnapshot?.status && !['completed', 'failed', 'cancelled', 'interrupted'].includes(liveSnapshot.status),
    );
    const turnKey = String(msg.id || liveIdx);
    const items = extractRawArtifactsFromTurn({
      activities: liveSnapshot?.activities ?? msg.activities,
      uiSurfaces: liveSnapshot?.ui_surfaces ?? msg.uiSurfaces,
      persistedArtifacts: msg.persistedArtifacts,
      markdownText: liveSnapshot?.text ?? msg.text ?? msg.content ?? '',
      isStreaming: liveActive,
      turnKey,
    });
    if (items.length === 0) return settledTurns;
    return [...settledTurns, { turnKey, items }];
  }, [settledTurns, messages, liveRunId, liveSnapshot?.status, liveSnapshot?.text, liveSnapshot?.activities, liveSnapshot?.ui_surfaces]);

  return useArtifactPane(scopeKey, turns);
}
