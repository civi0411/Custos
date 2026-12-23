import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { captureLiveRevision, isStaleFetch, markLiveRevision } from '@/api/live_revision';
import { emitAppEvent } from '@/lib/appEvents';
import { useAppContext } from '@/context/AppContext';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';
import { appendConversationDraft } from '@/components/chat/conversationDrafts';
import type { ArtifactKind, ArtifactRecord } from '@/components/chat/artifacts/artifactTypes';
import type {
  ArtifactRef,
  StageArtifact,
  StageConfirmRequest,
  StageHost,
} from '@/types/stage';
import { resolveStagePlacement, type StagePlacement } from './placement';
import { turnRecordToStageArtifact, wireToStageArtifact } from './stageMappers';
import { hydratePersistedStageArtifact, mapStageDomainToBlackboardKind } from './stageShelfHelpers';
import type { StageContextValue, StageScopeBridge } from './stageContextTypes';
import { useStageCompare } from './useStageCompare';

export { turnRecordToStageArtifact };
export type { StageContextValue, StageScopeBridge } from './stageContextTypes';

const StageContext = createContext<StageContextValue | null>(null);

export const StageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeWorkbench,
    activeWorkspaceId,
    activeSessionId,
    isInspectorOpen,
    setIsInspectorOpen,
    createTask,
    showToast,
  } = useAppContext();

  const bridgesRef = useRef<Map<symbol, StageScopeBridge>>(new Map());
  const refreshRequestGeneration = useRef(0);
  const [shelfScopeKey, setShelfScopeKey] = useState<string>('');
  const [canApproveBridge, setCanApproveBridge] = useState(false);

  const getMergedBridge = useCallback((): StageScopeBridge => {
    const merged: StageScopeBridge = {};
    for (const entry of bridgesRef.current.values()) {
      Object.assign(merged, entry);
    }
    return merged;
  }, []);

  const [activeRef, setActiveRef] = useState<ArtifactRef | null>(null);
  const [artifact, setArtifact] = useState<StageArtifact | null>(null);
  const [shelf, setShelf] = useState<StageArtifact[]>([]);
  const [shelfLoading, setShelfLoading] = useState(false);
  const [shelfError, setShelfError] = useState<string | null>(null);
  const [versions, setVersions] = useState<StageArtifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadUpdate, setUnreadUpdate] = useState(false);
  const [zenOpen, setZenOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<(StageConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);

  const syncBridgeMeta = useCallback(
    (currentArtifact: StageArtifact | null) => {
      const merged = getMergedBridge();
      const workspaceId =
        merged.workspaceId ??
        (workbenchRegistry.resolve(activeWorkbench).requiresWorkspace ? activeWorkspaceId || undefined : undefined);
      const nextScope = `${activeWorkbench}|${workspaceId || ''}|${merged.taskId || ''}|${merged.roomId || ''}`;
      if (shelfScopeKey !== nextScope) {
        refreshRequestGeneration.current++;
        setShelf([]);
        setShelfError(null);
        setShelfLoading(false);
        setShelfScopeKey(nextScope);
      }
      const nextApprove = Boolean(
        currentArtifact &&
          merged.onApproveDeliverable &&
          (!merged.canApproveDeliverable || merged.canApproveDeliverable(currentArtifact)),
      );
      setCanApproveBridge((prev) => (prev === nextApprove ? prev : nextApprove));
    },
    [activeWorkbench, activeWorkspaceId, getMergedBridge, shelfScopeKey],
  );

  const selectionGeneration = useRef(0);
  const followLiveArtifact = useRef(true);
  const artifactRef = useRef<StageArtifact | null>(null);
  artifactRef.current = artifact;

  useEffect(() => {
    syncBridgeMeta(artifact);
  }, [artifact, syncBridgeMeta]);

  const registerScopeBridge = useCallback(
    (bridge: StageScopeBridge) => {
      const token = Symbol('stage-scope-bridge');
      bridgesRef.current.set(token, bridge);
      syncBridgeMeta(artifactRef.current);
      return () => {
        bridgesRef.current.delete(token);
        syncBridgeMeta(artifactRef.current);
      };
    },
    [syncBridgeMeta],
  );

  const refreshShelf = useCallback(async () => {
    const request = ++refreshRequestGeneration.current;
    const bridge = getMergedBridge();
    setShelfLoading(true);
    const rev = captureLiveRevision('stage:shelf');
    try {
      const wsId = bridge.workspaceId ?? (workbenchRegistry.resolve(activeWorkbench).requiresWorkspace ? (activeWorkspaceId || undefined) : undefined);
      const [scopedRes, blackboardRes] = await Promise.allSettled([
        daemonClient.shared.listScopedArtifacts({
          workspace_id: wsId,
          task_id: bridge.taskId,
          room_id: bridge.roomId,
          limit: 60,
        }),
        daemonClient.shared.listBlackboardArtifacts({
          task_id: bridge.taskId,
          room_id: bridge.roomId,
          limit: 30,
        }),
      ]);
      if (request !== refreshRequestGeneration.current || isStaleFetch('stage:shelf', rev)) return;
      if (scopedRes.status === 'rejected' || blackboardRes.status === 'rejected') {
        setShelfError('Could not refresh deliverables. Showing the last loaded list.');
        return;
      }
      const scopedRows = scopedRes.value;
      const bbRows = blackboardRes.value.artifacts;
      const merged = new Map<string, StageArtifact>();
      for (const r of scopedRows) {
        const art = wireToStageArtifact(r);
        merged.set(art.artifactId, art);
      }
      for (const b of bbRows) {
        const artId = String(b.id || '');
        if (!artId || merged.has(artId)) continue;
        merged.set(
          artId,
          wireToStageArtifact({
            artifact_id: artId,
            title: b.title,
            kind: b.kind || 'markdown',
            domain: 'blackboard',
            task_id: b.task_id ?? undefined,
            room_id: b.room_id ?? undefined,
            author: 'agent',
            version: b.version,
            content: b.content,
            summary: b.summary,
          }),
        );
      }
      setShelf(Array.from(merged.values()));
      setShelfError(null);
    } catch {
      if (request === refreshRequestGeneration.current) {
        setShelfError('Could not refresh deliverables. Showing the last loaded list.');
      }
    } finally {
      if (request === refreshRequestGeneration.current) setShelfLoading(false);
    }
  }, [activeWorkspaceId, activeWorkbench, shelfScopeKey, getMergedBridge]);

  useEffect(() => {
    void refreshShelf();
  }, [refreshShelf]);

  useEffect(() => {
    return daemonClient.subscribeGlobalEvents((ev) => {
      const relevantDomainEvent =
        ev.type === 'domain_data_updated' &&
        ['stage', 'artifacts', 'synthesis', 'research', 'experiments', 'workspace_mutated'].includes(ev.topic);
      if (relevantDomainEvent || ev.type === 'blackboard_updated' || ev.type === 'lagged') {
        markLiveRevision('stage:shelf');
        void refreshShelf();
        const bridge = getMergedBridge();
        const stageVisible = zenOpen || Boolean(bridge.activeStageTabInCanvas) || Boolean(isInspectorOpen && bridge.isDockStageActive);
        if (!stageVisible) setUnreadUpdate(true);
      }
    });
  }, [getMergedBridge, isInspectorOpen, refreshShelf, zenOpen]);

  const placeStageSurface = useCallback(
    (targetArtifact: StageArtifact, forcePlacement?: StagePlacement) => {
      const bridge = getMergedBridge();
      const placement = forcePlacement ?? resolveStagePlacement({
        viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
        availableCenterWidth: typeof window !== 'undefined' ? Math.max(0, window.innerWidth - (isInspectorOpen ? 300 : 0)) : undefined,
        splitOpen: Boolean(bridge.splitOpen),
        canvasGroupCount: bridge.canvasGroupCount ?? 1,
        activeStageTabInCanvas: bridge.activeStageTabInCanvas,
      });

      if (placement === 'zen') {
        setZenOpen(true);
      } else if (placement === 'canvas' && bridge.openStageCanvasTab) {
        bridge.openStageCanvasTab(targetArtifact);
      } else if (bridge.onActivateBotsStage) {
        bridge.onActivateBotsStage();
      } else {
        setZenOpen(true);
      }
      setUnreadUpdate(false);
    },
    [getMergedBridge],
  );

  const open = useCallback(
    async (target: ArtifactRef | StageArtifact, opts?: { forcePlacement?: StagePlacement }) => {
      followLiveArtifact.current = false;
      const generation = ++selectionGeneration.current;
      setLoading(false);
      setVersions([]);
      setError(null);
      if ('artifactId' in target) {
        setActiveRef({
          source: target.source === 'blackboard' ? 'blackboard' : 'version',
          id: target.artifactId,
          version: target.version,
          title: target.title,
          kind: target.kind,
          domain: target.domain,
          workbenchId: target.workbenchId,
          workspaceId: target.workspaceId,
          taskId: target.taskId,
          roomId: target.roomId,
          sessionId: target.sessionId,
        });
        setArtifact(target);
        if (!target.content && target.artifactId) {
          setLoading(true);
          try {
            const { item, history } = await hydratePersistedStageArtifact(target.artifactId, target.version);
            if (generation !== selectionGeneration.current) return;
            setArtifact(item);
            setVersions(history);
            placeStageSurface(item, opts?.forcePlacement);
            return;
          } catch (e) {
            if (generation !== selectionGeneration.current) return;
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            if (generation === selectionGeneration.current) setLoading(false);
          }
        }
        placeStageSurface(target, opts?.forcePlacement);
        return;
      }

      setActiveRef(target);
      setArtifact(null);
      setLoading(true);
      try {
        const { item, history } = await hydratePersistedStageArtifact(target.id, target.version);
        if (generation !== selectionGeneration.current) return;
        setArtifact(item);
        setVersions(history);
        placeStageSurface(item, opts?.forcePlacement);
      } catch (e) {
        if (generation === selectionGeneration.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (generation === selectionGeneration.current) setLoading(false);
      }
    },
    [placeStageSurface],
  );

  const openFromTurn = useCallback(
    (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => {
      followLiveArtifact.current = true;
      const generation = ++selectionGeneration.current;
      setLoading(false);
      const stageArt = turnRecordToStageArtifact(rec);
      const hist = (allVersions && allVersions.length > 0 ? allVersions : [rec]).map(turnRecordToStageArtifact);
      setActiveRef({
        source: 'turn',
        id: stageArt.artifactId,
        version: stageArt.version,
        title: stageArt.title,
        kind: stageArt.kind as ArtifactKind,
        domain: stageArt.domain,
        workbenchId: stageArt.workbenchId,
        workspaceId: stageArt.workspaceId,
        taskId: stageArt.taskId,
        sessionId: stageArt.sessionId,
      });
      setArtifact(stageArt);
      setVersions(hist);
      setError(null);
      placeStageSurface(stageArt);
      if (!stageArt.content || (!stageArt.streaming && hist.length <= 1 && (stageArt.casSha256 || stageArt.source === 'tool'))) {
        if (!stageArt.content) setLoading(true);
        void hydratePersistedStageArtifact(stageArt.artifactId, stageArt.content ? undefined : stageArt.version)
          .then(({ item, history }) => {
            if (generation !== selectionGeneration.current) return;
            if (!stageArt.content) setArtifact(item);
            if (history.length > hist.length) setVersions(history);
          })
          .catch(() => { /* turn copy stays visible if CAS record isn't persisted yet */ })
          .finally(() => { if (!stageArt.content && generation === selectionGeneration.current) setLoading(false); });
      }
    },
    [placeStageSurface],
  );

  const refreshShelfRef = useRef<() => Promise<void>>(async () => {});
  refreshShelfRef.current = refreshShelf;

  const announceLiveArtifact = useCallback(
    (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => {
      const stageArt = turnRecordToStageArtifact(rec);
      const hist = (allVersions && allVersions.length > 0 ? allVersions : [rec]).map(turnRecordToStageArtifact);
      const bridge = getMergedBridge();
      const stageVisible = zenOpen || Boolean(bridge.activeStageTabInCanvas) || Boolean(isInspectorOpen && bridge.isDockStageActive);
      const current = artifactRef.current;
      const sameArtifactOpen = current?.artifactId === stageArt.artifactId;
      if (!followLiveArtifact.current) {
        setUnreadUpdate(true);
      } else if (stageVisible && (sameArtifactOpen || !current)) {
        setArtifact(stageArt);
        setVersions(hist);
        setUnreadUpdate(false);
      } else if (!current) {
        // Seed into Stage without hijacking closed inspector; show notification dot
        setArtifact(stageArt);
        setVersions(hist);
        setUnreadUpdate(true);
      } else {
        setUnreadUpdate(true);
      }
      if (!rec.streaming) {
        void refreshShelfRef.current();
      }
    },
    [getMergedBridge, isInspectorOpen, zenOpen],
  );

  const selectVersion = useCallback(
    async (ver: number) => {
      if (!artifact) return;
      followLiveArtifact.current = false;
      const generation = ++selectionGeneration.current;
      setError(null);
      const inMem = versions.find((v) => v.version === ver && v.content);
      if (inMem) {
        setLoading(false);
        setArtifact(inMem);
        return;
      }
      setLoading(true);
      try {
        const { item, history } = await hydratePersistedStageArtifact(artifact.artifactId, ver);
        if (generation !== selectionGeneration.current) return;
        setArtifact(item);
        setVersions(history);
      } catch (e) {
        if (generation === selectionGeneration.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (generation === selectionGeneration.current) setLoading(false);
      }
    },
    [artifact, versions],
  );

  const saveHumanEdit = useCallback(
    async (content: string): Promise<StageArtifact | null> => {
      if (!artifact) return null;
      const generation = selectionGeneration.current;
      try {
        const res = await daemonClient.shared.saveArtifactVersion({
          artifact_id: artifact.artifactId,
          expected_version: artifact.version,
          content,
          title: artifact.title,
          author: 'human',
        });
        const nextItem = wireToStageArtifact(res.artifact, res.content);
        if (generation === selectionGeneration.current) {
          setArtifact(nextItem);
          setVersions((prev) => [...prev.filter((v) => v.version !== nextItem.version), nextItem]);
        }
        showToast(`Saved ${nextItem.title} v${nextItem.version}`);
        void refreshShelf();
        return nextItem;
      } catch (e) {
        showToast(e instanceof Error ? e.message : 'Failed to save artifact version');
        return null;
      }
    },
    [artifact, refreshShelf, showToast],
  );

  const requestConfirm = useCallback((req: StageConfirmRequest): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmRequest((prev) => {
        if (prev) prev.resolve(false);
        return { ...req, resolve };
      });
    });
  }, []);

  const resolveConfirm = useCallback((ok: boolean) => {
    setConfirmRequest((prev) => {
      if (prev) prev.resolve(ok);
      return null;
    });
  }, []);

  const host: StageHost = useMemo(
    () => ({
      openTab: (workbench, tab, opts) => {
        const bridge = getMergedBridge();
        if (bridge.openWorkbenchTab) {
          bridge.openWorkbenchTab(workbench, tab, opts);
        } else {
          emitAppEvent('custos:switch-workbench', { mode: workbench });
          emitAppEvent('custos:open-resource-tab', {
            id: tab,
            title: opts?.title || tab,
            url: opts?.url,
            workspaceId: opts?.workspaceId,
          });
          if (typeof window !== 'undefined' && !window.location.hash.startsWith('#/studio')) {
            window.location.hash = '#/studio';
          }
        }
      },
      attachContext: (label, text, sid) => {
        const targetSid = sid || activeSessionId;
        if (!targetSid) {
          showToast('No active conversation to attach context');
          return;
        }
        appendConversationDraft(targetSid, `\n[${label}]\n\`\`\`\n${text}\n\`\`\`\n`);
        showToast(`Attached ${label} to chat input`);
      },
      pinToBlackboard: async (art) => {
        const bridge = getMergedBridge();
        await daemonClient.shared.publishBlackboardArtifact({
          kind: mapStageDomainToBlackboardKind(art.domain, art.kind),
          title: art.title,
          summary: art.digest || `${art.title} (${art.kind} v${art.version})`,
          content: art.content,
          task_id: art.taskId || bridge.taskId,
          room_id: art.roomId || bridge.roomId,
          workspace_id: art.workspaceId || activeWorkspaceId || undefined,
        });
        showToast('Pinned artifact to Blackboard');
      },
      askAgent: (draft, sid) => {
        const targetSid = sid || activeSessionId;
        if (!targetSid) {
          showToast('Select a conversation to send prompt');
          return;
        }
        appendConversationDraft(targetSid, draft);
        showToast('Draft inserted into chat composer');
      },
      handoffToBoss: (art, prompt) => {
        const bridge = getMergedBridge();
        if (bridge.onHandoffToBoss) {
          bridge.onHandoffToBoss(art, prompt);
        } else {
          const text = (prompt || `Review artifact: ${art.title}`).trim();
          if (typeof window !== 'undefined') {
            window.location.hash = `#/bots?persona=boss&prompt=${encodeURIComponent(text)}`;
          }
          showToast('Opened Boss handoff for artifact');
        }
      },
      createTask: async (params) => {
        try {
          const t = await createTask({
            title: params.title,
            metadata: {
              ...(params.description ? { description: params.description } : {}),
              ...(params.workspaceId || activeWorkspaceId ? { workspace_id: params.workspaceId ?? activeWorkspaceId } : {}),
              pack_id: params.packId ?? activeWorkbench,
            },
          });
          showToast(`Created task: ${t.title}`);
          return t;
        } catch (e) {
          showToast(e instanceof Error ? e.message : 'Failed to create task');
          return null;
        }
      },
      saveVersion: async (_art, content) => saveHumanEdit(content),
      confirm: requestConfirm,
      toast: showToast,
    }),
    [activeSessionId, activeWorkbench, activeWorkspaceId, createTask, getMergedBridge, requestConfirm, saveHumanEdit, showToast],
  );

  const toggleZen = useCallback(() => setZenOpen((v) => !v), []);
  const markStageViewed = useCallback(() => setUnreadUpdate(false), []);
  const closeStage = useCallback(() => {
    selectionGeneration.current++;
    setLoading(false);
    setZenOpen(false);
    setConfirmRequest(null);
    if (getMergedBridge().isDockStageActive) {
      setIsInspectorOpen(false);
    }
  }, [getMergedBridge, setIsInspectorOpen]);

  const notifyCanvasClosed = useCallback(() => {
    selectionGeneration.current++;
    setLoading(false);
    followLiveArtifact.current = true;
    setActiveRef(null);
    setZenOpen(false);
    setUnreadUpdate(false);
  }, []);

  const openStageShelf = useCallback(() => {
    const bridge = getMergedBridge();
    if (artifactRef.current) {
      placeStageSurface(artifactRef.current);
      return;
    }
    if (bridge.openWorkbenchTab) {
      bridge.openWorkbenchTab(activeWorkbench, 'stage', {
        title: 'Sovereign Stage',
        url: 'custos://stage',
        workspaceId: bridge.workspaceId,
      });
      setUnreadUpdate(false);
    } else if (bridge.onActivateBotsStage) {
      bridge.onActivateBotsStage();
    } else {
      setZenOpen(true);
    }
  }, [activeWorkbench, getMergedBridge, placeStageSurface]);

  const canApproveCurrentDeliverable = canApproveBridge;
  const compare = useStageCompare({ activeWorkbench, activeWorkspaceId });
  const approveCurrentDeliverable = useCallback(async () => {
    const bridge = getMergedBridge();
    if (!artifact || !bridge.onApproveDeliverable) return;
    await bridge.onApproveDeliverable(artifact);
  }, [artifact, getMergedBridge]);

  const value = useMemo<StageContextValue>(() => ({
    activeRef, artifact, versions, loading, error, shelf, shelfLoading, shelfError,
    unreadUpdate, zenOpen, setZenOpen, toggleZen, confirmRequest, resolveConfirm,
    host, registerScopeBridge, open, openFromTurn, announceLiveArtifact,
    selectVersion, saveHumanEdit, refreshShelf, markStageViewed, closeStage,
    notifyCanvasClosed, openStageShelf, canApproveCurrentDeliverable, approveCurrentDeliverable,
    ...compare,
  }), [
    activeRef, announceLiveArtifact, approveCurrentDeliverable, artifact, canApproveCurrentDeliverable,
    closeStage, compare, notifyCanvasClosed, openStageShelf, confirmRequest, error, host, loading,
    markStageViewed, open, openFromTurn, refreshShelf, registerScopeBridge, resolveConfirm,
    saveHumanEdit, selectVersion, shelf, shelfError, shelfLoading, toggleZen, unreadUpdate, versions, zenOpen,
  ]);

  return <StageContext.Provider value={value}>{children}</StageContext.Provider>;
};

export function useOptionalStage(): StageContextValue | null {
  return useContext(StageContext);
}

export function useStage(): StageContextValue {
  const ctx = useContext(StageContext);
  if (!ctx) throw new Error('useStage must be used within StageProvider');
  return ctx;
}
