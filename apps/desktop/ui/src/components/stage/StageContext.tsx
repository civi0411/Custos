import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { captureLiveRevision, isStaleFetch, markLiveRevision } from '@/api/live_revision';
import { useAppContext } from '@/context/AppContext';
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

export { turnRecordToStageArtifact };

function mapStageDomainToBlackboardKind(domain?: string | null, artKind?: string | null): string {
  const norm = (domain || '').trim().toLowerCase();
  if (norm === 'coding.patch' || artKind === 'diff') return 'code_patch';
  if (norm === 'coding.contract') return 'interface_contract';
  if (norm.startsWith('coding.') || norm.startsWith('assistant.') || norm.startsWith('copilot.')) {
    return 'plan_spec';
  }
  if (norm === 'quant.backtest_csv' || norm === 'quant.formula') return 'dataset_handle';
  if (norm.startsWith('quant.')) return 'test_verdict';
  if (norm.startsWith('research.')) return 'research_evidence';
  if (norm && !norm.includes('.')) return norm;
  return 'research_evidence';
}

export interface StageScopeBridge {
  workbenchId?: string;
  workspaceId?: string;
  taskId?: string;
  roomId?: string;
  sessionId?: string;
  canvasGroupCount?: number;
  activeGroupId?: string;
  splitOpen?: boolean;
  activeStageTabInCanvas?: boolean;
  isDockStageActive?: boolean;
  openStageCanvasTab?: (artifact: StageArtifact, targetGroupId?: string) => void;
  openWorkbenchTab?: StageHost['openTab'];
  onHandoffToBoss?: (artifact: StageArtifact, prompt?: string) => void;
  onActivateBotsStage?: () => void;
  onSelectDockStage?: () => void;
  canApproveDeliverable?: (artifact: StageArtifact) => boolean;
  onApproveDeliverable?: (artifact: StageArtifact) => Promise<void>;
}

export interface StageContextValue {
  activeRef: ArtifactRef | null;
  artifact: StageArtifact | null;
  versions: StageArtifact[];
  loading: boolean;
  error: string | null;
  shelf: StageArtifact[];
  shelfLoading: boolean;
  unreadUpdate: boolean;
  zenOpen: boolean;
  setZenOpen: (open: boolean) => void;
  toggleZen: () => void;
  confirmRequest: (StageConfirmRequest & { resolve: (ok: boolean) => void }) | null;
  resolveConfirm: (ok: boolean) => void;
  host: StageHost;
  registerScopeBridge: (bridge: StageScopeBridge) => () => void;
  open: (target: ArtifactRef | StageArtifact, opts?: { forcePlacement?: StagePlacement }) => Promise<void>;
  openFromTurn: (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => void;
  announceLiveArtifact: (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => void;
  selectVersion: (version: number) => Promise<void>;
  saveHumanEdit: (content: string) => Promise<StageArtifact | null>;
  refreshShelf: () => Promise<void>;
  markStageViewed: () => void;
  closeStage: () => void;
  canApproveCurrentDeliverable: boolean;
  approveCurrentDeliverable: () => Promise<void>;
}

const StageContext = createContext<StageContextValue | null>(null);

export const StageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeWorkbench,
    activeWorkspaceId,
    activeSessionId,
    openInspectorTab,
    isInspectorOpen,
    setIsInspectorOpen,
    createTask,
    showToast,
  } = useAppContext();

  const bridgesRef = useRef<Map<symbol, StageScopeBridge>>(new Map());
  const refreshInFlightRef = useRef(false);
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
  const [versions, setVersions] = useState<StageArtifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shelf, setShelf] = useState<StageArtifact[]>([]);
  const [shelfLoading, setShelfLoading] = useState(false);
  const [unreadUpdate, setUnreadUpdate] = useState(false);
  const [zenOpen, setZenOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<(StageConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);

  const syncBridgeMeta = useCallback(
    (currentArtifact: StageArtifact | null) => {
      const merged = getMergedBridge();
      const nextScope = `${activeWorkbench}|${merged.workspaceId || ''}|${merged.taskId || ''}|${merged.roomId || ''}`;
      setShelfScopeKey((prev) => (prev === nextScope ? prev : nextScope));
      const nextApprove = Boolean(
        currentArtifact &&
          merged.onApproveDeliverable &&
          (!merged.canApproveDeliverable || merged.canApproveDeliverable(currentArtifact)),
      );
      setCanApproveBridge((prev) => (prev === nextApprove ? prev : nextApprove));
    },
    [activeWorkbench, getMergedBridge],
  );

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
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    const bridge = getMergedBridge();
    setShelfLoading(true);
    const rev = captureLiveRevision('stage:shelf');
    try {
      const wsId = bridge.workspaceId ?? (activeWorkspaceId || undefined);
      const rows = await daemonClient.shared.listScopedArtifacts({
        workspace_id: wsId,
        task_id: bridge.taskId,
        room_id: bridge.roomId,
        limit: 60,
      });
      if (isStaleFetch('stage:shelf', rev)) return;
      setShelf(rows.map((r) => wireToStageArtifact(r)));
    } catch {
      /* daemon may be booting or offline */
    } finally {
      refreshInFlightRef.current = false;
      setShelfLoading(false);
    }
  }, [activeWorkspaceId, shelfScopeKey, getMergedBridge]);

  useEffect(() => {
    void refreshShelf();
  }, [refreshShelf]);

  useEffect(() => {
    return daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'domain_data_updated' || ev.type === 'blackboard_updated') {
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
      const placement =
        forcePlacement ??
        resolveStagePlacement({
          viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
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
        openInspectorTab('stage');
      }
      setUnreadUpdate(false);
    },
    [getMergedBridge, openInspectorTab],
  );

  const hydratePersistedArtifact = useCallback(
    async (id: string, version?: number): Promise<{ item: StageArtifact; history: StageArtifact[] }> => {
      const res: any = await daemonClient.shared.getArtifactById(id, version);
      const rawItem = res?.artifact ?? res;
      const content = typeof res?.content === 'string' ? res.content : String(rawItem?.content ?? '');
      const item = wireToStageArtifact({ ...rawItem, artifact_id: rawItem?.artifact_id || id, version: res?.version ?? rawItem?.version ?? version ?? 1 }, content);
      const history = Array.isArray(res?.versions)
        ? res.versions.map((v: any) =>
            wireToStageArtifact(v, v.version === item.version ? item.content : undefined),
          )
        : [item];
      return { item, history };
    },
    [],
  );

  const open = useCallback(
    async (target: ArtifactRef | StageArtifact, opts?: { forcePlacement?: StagePlacement }) => {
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
            const { item, history } = await hydratePersistedArtifact(target.artifactId, target.version);
            setArtifact(item);
            setVersions(history);
            placeStageSurface(item, opts?.forcePlacement);
            return;
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setLoading(false);
          }
        }
        placeStageSurface(target, opts?.forcePlacement);
        return;
      }

      setActiveRef(target);
      setLoading(true);
      try {
        const { item, history } = await hydratePersistedArtifact(target.id, target.version);
        setArtifact(item);
        setVersions(history);
        placeStageSurface(item, opts?.forcePlacement);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        openInspectorTab('stage');
      } finally {
        setLoading(false);
      }
    },
    [hydratePersistedArtifact, openInspectorTab, placeStageSurface],
  );

  const openFromTurn = useCallback(
    (rec: ArtifactRecord, allVersions?: ArtifactRecord[]) => {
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
        void hydratePersistedArtifact(stageArt.artifactId, stageArt.content ? undefined : stageArt.version)
          .then(({ item, history }) => {
            if (!stageArt.content) setArtifact(item);
            if (history.length > hist.length) setVersions(history);
          })
          .catch(() => { /* turn copy stays visible if CAS record isn't persisted yet */ })
          .finally(() => { if (!stageArt.content) setLoading(false); });
      }
    },
    [hydratePersistedArtifact, placeStageSurface],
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
      if (stageVisible && (sameArtifactOpen || !current)) {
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
      const inMem = versions.find((v) => v.version === ver && v.content);
      if (inMem) {
        setArtifact(inMem);
        return;
      }
      setLoading(true);
      try {
        const { item, history } = await hydratePersistedArtifact(artifact.artifactId, ver);
        setArtifact(item);
        setVersions(history);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [artifact, hydratePersistedArtifact, versions],
  );

  const saveHumanEdit = useCallback(
    async (content: string): Promise<StageArtifact | null> => {
      if (!artifact) return null;
      try {
        const res = await daemonClient.shared.saveArtifactVersion({
          artifact_id: artifact.artifactId,
          content,
          title: artifact.title,
          author: 'human',
        });
        const nextItem = wireToStageArtifact(res.artifact, res.content);
        setArtifact(nextItem);
        setVersions((prev) => [...prev.filter((v) => v.version !== nextItem.version), nextItem]);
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
      setConfirmRequest({ ...req, resolve });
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
          window.dispatchEvent(new CustomEvent('custos:switch-workbench', { detail: workbench }));
          window.dispatchEvent(
            new CustomEvent('custos:open-resource-tab', {
              detail: {
                id: tab,
                title: opts?.title || tab,
                url: opts?.url,
                workspaceId: opts?.workspaceId,
              },
            }),
          );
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
            window.location.hash = `#/bots?personaId=boss&prompt=${encodeURIComponent(text)}`;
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
    setZenOpen(false);
    setConfirmRequest(null);
    setIsInspectorOpen(false);
  }, [setIsInspectorOpen]);

  const canApproveCurrentDeliverable = canApproveBridge;
  const approveCurrentDeliverable = useCallback(async () => {
    const bridge = getMergedBridge();
    if (!artifact || !bridge.onApproveDeliverable) return;
    await bridge.onApproveDeliverable(artifact);
  }, [artifact, getMergedBridge]);

  const value = useMemo<StageContextValue>(
    () => ({
      activeRef,
      artifact,
      versions,
      loading,
      error,
      shelf,
      shelfLoading,
      unreadUpdate,
      zenOpen,
      setZenOpen,
      toggleZen,
      confirmRequest,
      resolveConfirm,
      host,
      registerScopeBridge,
      open,
      openFromTurn,
      announceLiveArtifact,
      selectVersion,
      saveHumanEdit,
      refreshShelf,
      markStageViewed,
      closeStage,
      canApproveCurrentDeliverable,
      approveCurrentDeliverable,
    }),
    [
      activeRef,
      announceLiveArtifact,
      approveCurrentDeliverable,
      artifact,
      canApproveCurrentDeliverable,
      closeStage,
      confirmRequest,
      error,
      host,
      loading,
      markStageViewed,
      open,
      openFromTurn,
      refreshShelf,
      registerScopeBridge,
      resolveConfirm,
      saveHumanEdit,
      selectVersion,
      shelf,
      shelfLoading,
      toggleZen,
      unreadUpdate,
      versions,
      zenOpen,
    ],
  );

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
