import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  FileCode,
  GitBranch,
  Search,
  RefreshCw,
  Clock,
  ArrowRight,
  FileText,
  Terminal,
  AlertCircle,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type {
  ArtifactSummary,
  ArtifactLineageGraph,
  ArtifactDetailResponse,
  LineageGraphNode,
} from '@/types/domain';
import type { ArtifactInspectorData, ArtifactVersion } from '@/types/research';
import { ArtifactInspector } from './ArtifactInspector';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { useOptionalStage } from '@/components/stage/StageContext';

interface VersionedArtifactWire {
  artifact_id?: string;
  artifact_path?: string;
  artifactPath?: string;
  version?: number;
  content_version?: number;
  latest_version?: number;
  latestVersion?: number;
  title?: string;
  content?: string | null;
  cas_sha256?: string;
  digest?: string;
  latest_content_hash?: string;
  latestContentHash?: string;
  created_at?: number;
  workbench_id?: string;
  workspace_id?: string;
  versions?: Array<{
    version: number;
    created_at?: number;
    timestamp?: number;
    run_id?: string;
    produced_by_run_id?: string;
    producedByRunId?: string;
  }>;
  annotations?: ArtifactDetailResponse['annotations'];
}

export function mapArtifactDetailToInspectorData(
  detail: VersionedArtifactWire,
): { inspectorData: ArtifactInspectorData; currentVersion: number; latestVersion: number; artifactId?: string } {
  const path = detail.artifact_path || detail.artifactPath || detail.title || 'artifact';
  const currentVersion = Number(detail.version ?? detail.content_version ?? detail.latest_version ?? detail.latestVersion ?? 1);
  const rawVersions = Array.isArray(detail.versions) ? detail.versions : [];
  const maxVersionInList = rawVersions.reduce((max, v) => Math.max(max, Number(v.version) || 0), 0);
  const latestVersion = Math.max(currentVersion, Number(detail.latest_version ?? detail.latestVersion ?? 0), maxVersionInList || 1);
  const versions: ArtifactVersion[] = rawVersions.map((v) => {
    const verNum = Number(v.version);
    const runId = v.run_id || v.produced_by_run_id || v.producedByRunId;
    const rawTs = v.created_at ?? v.timestamp;
    const isLoaded = verNum === currentVersion && detail.content != null;
    return {
      label: `v${verNum}`,
      code: isLoaded ? String(detail.content) : '',
      contentAvailable: isLoaded,
      executionLog: runId ? `Produced by run: ${runId}` : undefined,
      timestamp: typeof rawTs === 'number' && Number.isFinite(rawTs) ? rawTs * 1000 : undefined,
      reviewPassed: undefined,
    };
  });

  const inspectorData: ArtifactInspectorData = {
    title: detail.title || path.split('/').pop() || path,
    filename: path,
    activeVersion: `v${currentVersion}`,
    versions:
      versions.length > 0
        ? versions
        : [
            {
              label: `v${currentVersion}`,
              code: detail.content != null ? String(detail.content) : '',
              contentAvailable: detail.content != null,
              timestamp: typeof detail.created_at === 'number' ? detail.created_at * 1000 : undefined,
              reviewPassed: undefined,
            },
          ],
    inputs: [],
    code: detail.content != null ? String(detail.content) : '',
    language: path.endsWith('.py')
      ? 'python'
      : path.endsWith('.md')
      ? 'markdown'
      : path.endsWith('.json')
      ? 'json'
      : path.endsWith('.ts') || path.endsWith('.tsx')
      ? 'typescript'
      : 'text',
    reviewPassed: undefined,
    reviewFindings: (detail.annotations || []).map((ann) => ({
      level: ann.status === 'addressed' ? 'ok' : 'warn',
      title: `Annotation by ${ann.actor}`,
      evidence: ann.note,
      check: `target: ${ann.target?.type || 'general'}`,
    })),
  };

  return {
    inspectorData,
    currentVersion,
    latestVersion,
    artifactId: detail.artifact_id,
  };
}

interface ArtifactsWorkbenchPaneProps {
  onShowToast?: (msg: string) => void;
  selectedArtifactPath?: string;
  workspaceId?: string;
  workbenchId?: string;
  onAskAgent?: (draft: string) => void;
}

export const ArtifactsWorkbenchPane: React.FC<ArtifactsWorkbenchPaneProps> = ({
  onShowToast,
  workspaceId,
  workbenchId = 'research',
  selectedArtifactPath: initialPath,
  onAskAgent,
}) => {
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(initialPath || null);
  const [viewedVersion, setViewedVersion] = useState<number | null>(null);
  useEffect(() => {
    if (initialPath) {
      setSelectedPath(initialPath);
      setViewedVersion(null);
    }
  }, [initialPath]);
  const [artifactDetail, setArtifactDetail] = useState<VersionedArtifactWire | null>(null);
  const [lineageGraph, setLineageGraph] = useState<ArtifactLineageGraph | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeView, setActiveView] = useState<'inspector' | 'lineage'>('inspector');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isLoadingLineage, setIsLoadingLineage] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [lineageError, setLineageError] = useState<string | null>(null);
  const [artifactRetryCount, setArtifactRetryCount] = useState(0);
  const stage = useOptionalStage();
  const listEpochRef = useRef(0);

  const fetchArtifacts = async () => {
    const listEpoch = ++listEpochRef.current;
    setIsLoading(true);
    setListError(null);
    try {
      const list = await daemonClient.shared.listScopedArtifacts({
        workbench_id: workbenchId,
        ...(workspaceId ? { workspace_id: workspaceId } : {}),
      });
      if (listEpoch !== listEpochRef.current) return;
      const effective = Array.isArray(list) ? list : [];
      setArtifacts(effective);
      setSelectedPath((prev) => {
        if (prev && effective.some((a) => (a.artifact_path || a.artifactPath || (a as any).artifact_id) === prev)) {
          return prev;
        }
        // Keep explicit deep-linked target so missing artifacts show an error instead of silently swapping.
        if (initialPath && prev === initialPath) return prev;
        return effective[0]?.artifact_path || effective[0]?.artifactPath || (effective[0] as any)?.artifact_id || null;
      });
    } catch (err: any) {
      if (listEpoch !== listEpochRef.current) return;
      setListError(err?.message || String(err));
    } finally {
      if (listEpoch === listEpochRef.current) setIsLoading(false);
    }
  };

  const requestEpoch = useRef(0);
  useEffect(() => {
    listEpochRef.current++;
    setArtifacts([]);
    setArtifactDetail(null);
    void fetchArtifacts();
    return () => { listEpochRef.current++; };
  }, [workspaceId, workbenchId]);
  useAgentSurfaceSync(() => { void fetchArtifacts(); });
  useEffect(() => {
    const epoch = ++requestEpoch.current;
    setArtifactDetail(null);
    setLineageGraph(null);
    setDetailError(null);
    setLineageError(null);
    if (!selectedPath) {
      setIsLoadingDetail(false);
      setIsLoadingLineage(false);
      return;
    }
    setIsLoadingDetail(true);
    setIsLoadingLineage(true);
    const selectedEntry = artifacts.find(
      (a) => (a.artifact_path || a.artifactPath || (a as any).artifact_id) === selectedPath
    );
    const selectedArtifactId = (selectedEntry as any)?.artifact_id || (selectedEntry as any)?.id || null;
    const detailRequest = selectedArtifactId
      ? daemonClient.getArtifactById(String(selectedArtifactId)).then((res) => res as VersionedArtifactWire)
      : daemonClient.getArtifact(selectedPath, workspaceId).then((res) => res as unknown as VersionedArtifactWire);
    void detailRequest
      .then((detail) => {
        if (epoch === requestEpoch.current) {
          setArtifactDetail(detail || null);
          if (!detail) setDetailError('No detail is available for this artifact.');
        }
      })
      .catch((reason) => {
        if (epoch === requestEpoch.current) {
          const message = reason?.message || String(reason);
          setDetailError(message);
          onShowToast?.(`Artifact unavailable: ${message}`);
        }
      })
      .finally(() => { if (epoch === requestEpoch.current) setIsLoadingDetail(false); });
    void daemonClient.getArtifactLineageGraph(selectedPath)
      .then((graph) => {
        if (epoch === requestEpoch.current) setLineageGraph(graph || null);
      })
      .catch((reason) => {
        if (epoch === requestEpoch.current) setLineageError(reason?.message || String(reason));
      })
      .finally(() => { if (epoch === requestEpoch.current) setIsLoadingLineage(false); });
    return () => { requestEpoch.current++; };
  }, [selectedPath, workspaceId, artifactRetryCount]);

  const filteredArtifacts = useMemo(() => {
    if (!searchQuery.trim()) return artifacts;
    const q = searchQuery.toLowerCase();
    return artifacts.filter(
      (a) =>
        (a.artifact_path || a.artifactPath || '').toLowerCase().includes(q) ||
        (a.latest_content_hash || a.latestContentHash || '').toLowerCase().includes(q)
    );
  }, [artifacts, searchQuery]);
  const isInitialLoading = isLoading && artifacts.length === 0;
  const isEmpty = !isLoading && !listError && artifacts.length === 0;

  const mappedDetail = useMemo(
    () => (artifactDetail ? mapArtifactDetailToInspectorData(artifactDetail) : null),
    [artifactDetail],
  );
  const inspectorData = mappedDetail?.inspectorData ?? null;
  const normalizedDetail: ArtifactDetailResponse | undefined = useMemo(() => {
    if (!artifactDetail || !mappedDetail) return undefined;
    const path = artifactDetail.artifact_path || artifactDetail.artifactPath || '';
    return {
      artifact_path: path,
      latest_version: mappedDetail.latestVersion,
      latest_content_hash:
        artifactDetail.latest_content_hash ||
        artifactDetail.latestContentHash ||
        artifactDetail.cas_sha256 ||
        artifactDetail.digest ||
        '',
      versions: (artifactDetail.versions || []) as unknown as ArtifactDetailResponse['versions'],
      annotations: artifactDetail.annotations || [],
      content: artifactDetail.content != null ? String(artifactDetail.content) : undefined,
      content_version: mappedDetail.currentVersion,
    };
  }, [artifactDetail, mappedDetail]);

  return (
    <div className="flex h-full w-full flex-col bg-canvas text-fg-editor">
      {/* Single 36px Standard Header */}
      <div className="pane-bar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <FileCode className="h-3.5 w-3.5 text-fg-muted shrink-0" />
          <span className="wb-meta shrink-0">
            {artifacts.length} {artifacts.length === 1 ? 'artifact' : 'artifacts'}
          </span>
          {artifacts.length > 0 && (
            <div className="relative ml-1 hidden sm:block w-44">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-[var(--color-fg-muted)]" />
              <input
                type="text"
                placeholder="Search artifacts…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded border border-[var(--color-border-default)] bg-[var(--color-canvas)] py-0.5 pl-6 pr-2 text-[11px] text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:border-border-subtle focus:outline-none"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {artifacts.length > 0 && (
            <div className="wb-segmented" role="group" aria-label="Artifacts view">
              <button type="button" aria-pressed={activeView === 'inspector'} onClick={() => setActiveView('inspector')} className="flex items-center gap-1">
                <FileText className="h-3 w-3" />
                <span>Inspector</span>
              </button>
              <button type="button" aria-pressed={activeView === 'lineage'} onClick={() => setActiveView('lineage')} className="flex items-center gap-1">
                <GitBranch className="h-3 w-3" />
                <span>Lineage</span>
              </button>
            </div>
          )}

          {stage && selectedPath && inspectorData && (
            <button
              type="button"
              onClick={() => {
                const selectedEntry = artifacts.find(
                  (a) => (a.artifact_path || a.artifactPath || (a as any).artifact_id) === selectedPath
                );
                const stageId = mappedDetail?.artifactId
                  || (selectedEntry as any)?.artifact_id
                  || (selectedEntry as any)?.id
                  || selectedPath;
                void stage.open({
                  source: 'version',
                  id: String(stageId),
                  version: viewedVersion ?? mappedDetail?.currentVersion ?? 1,
                });
              }}
              className="rounded-md border border-workbench-accent/40 bg-workbench-accent/10 px-2 py-1 text-[11px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer"
              title="Open selected artifact in Sovereign Stage"
            >
              Open in Stage
            </button>
          )}

          <button
            type="button"
            onClick={fetchArtifacts}
            disabled={isLoading}
            className="wb-icon-button disabled:opacity-50"
            title="Refresh artifacts"
            aria-label="Refresh artifacts"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Workspace Layout */}
      {isInitialLoading || (listError && artifacts.length === 0) ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="max-w-sm space-y-3 text-center">
            <FileCode className="mx-auto h-8 w-8 text-[var(--color-fg-subtle)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">
              {isInitialLoading ? 'Loading artifacts…' : 'Artifacts could not be loaded'}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--color-fg-muted)]" role={listError ? 'alert' : undefined}>
              {isInitialLoading ? 'Reading artifacts for this session.' : listError}
            </p>
            {!isInitialLoading && (
              <button type="button" onClick={fetchArtifacts} disabled={isLoading} className="canvas-open-button mx-auto">
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Retry
              </button>
            )}
          </div>
        </div>
      ) : isEmpty ? (
        <HumanAgentGuide
          stage="Research · Versioned Outputs & Lineage"
          title="Tracked Artifacts & Provenance Graph"
          summary="Every versioned report, script, table, or model summary saved by Research tools is tracked here with a directed provenance DAG."
          humanRole="Inspect artifact versions, switch to 'Lineage' to trace upstream sources/runs, or attach inline review annotations for the Agent."
          agentRole="When the Research Agent generates reports, datasets, or analysis files, new versions appear here automatically."
          askAgentLabel="Ask Agent to Generate Report"
          askAgentPrompt="Compile a structured research summary artifact from our current sources, claims, and runs."
          onAskAgent={onAskAgent}
        />
      ) : (
      <div className="wb-split flex flex-1 overflow-hidden">
        {/* Left Sidebar: Artifacts Ledger */}
        <div className="wb-master flex w-64 flex-shrink-0 flex-col border-r border-[var(--color-border-default)] bg-[var(--color-surface-1)]">
          <div className="flex-1 overflow-y-auto divide-y divide-border-subtle/40">
            {listError && (
              <div className="m-2 rounded-lg border border-border-subtle bg-surface-2 p-2.5 text-xs text-fg-muted">
                <AlertCircle className="mb-1 h-3.5 w-3.5 inline mr-1" />
                {listError}
              </div>
            )}

            {filteredArtifacts.length === 0 && !isLoading && artifacts.length > 0 && (
              <div className="py-8 text-center text-xs text-[var(--color-fg-muted)]">
                <FileCode className="mx-auto mb-2 h-6 w-6 opacity-40" />
                <p>No artifacts match this search.</p>
                <p className="mt-1 text-[10px] text-[var(--color-fg-subtle)]">
                  Try a different path or content hash.
                </p>
              </div>
            )}

            {filteredArtifacts.map((art) => {
              const path = art.artifact_path || art.artifactPath || '';
              const isSelected = selectedPath === path;
              const version = art.latest_version || art.latestVersion || 1;
              const isNote = path.startsWith('notes/');

              return (
                <button
                  key={path}
                  onClick={() => setSelectedPath(path)}
                  onContextMenu={(event) => {
                    event.preventDefault(); event.stopPropagation();
                    contextMenuService.open(event.clientX, event.clientY, [
                      { id: 'inspect-artifact', label: 'Inspect Artifact', execute: () => { setSelectedPath(path); setActiveView('inspector'); } },
                      { id: 'view-lineage', label: 'View Lineage', execute: () => { setSelectedPath(path); setActiveView('lineage'); } },
                      { id: 'copy-artifact-path', label: 'Copy Artifact Path', separatorBefore: true, execute: async () => {
                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                        await navigator.clipboard.writeText(path);
                      } },
                    ], art, event.currentTarget);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    contextMenuService.open(rect.left, rect.bottom, [
                      { id: 'inspect-artifact', label: 'Inspect Artifact', execute: () => { setSelectedPath(path); setActiveView('inspector'); } },
                      { id: 'view-lineage', label: 'View Lineage', execute: () => { setSelectedPath(path); setActiveView('lineage'); } },
                      { id: 'copy-artifact-path', label: 'Copy Artifact Path', separatorBefore: true, execute: async () => {
                        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                        await navigator.clipboard.writeText(path);
                      } },
                    ], art, event.currentTarget);
                  }}
                  className={`w-full rounded-lg p-2.5 text-left transition border ${
                    isSelected
                      ? 'border-border-subtle bg-surface-3 text-[var(--color-editor-fg)]'
                      : 'border-transparent hover:border-[var(--color-border-muted)] hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 truncate">
                      {isNote ? (
                        <FileText className="h-3.5 w-3.5 text-fg-muted flex-shrink-0" />
                      ) : (
                        <FileCode className="h-3.5 w-3.5 text-fg-muted flex-shrink-0" />
                      )}
                      <span className="truncate text-xs font-medium text-[var(--color-editor-fg)]">
                        {path.split('/').pop() || path}
                      </span>
                    </div>
                    <span className="rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--color-fg-muted)]">
                      v{version}
                    </span>
                  </div>

                  <div className="mt-1 text-[10px] text-[var(--color-fg-subtle)] truncate font-mono">
                    {path}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Content Area */}
        <div className="flex-1 overflow-hidden bg-[var(--color-canvas)]">
          {activeView === 'inspector' ? (
            isLoadingDetail ? (
              <div className="flex h-full w-full items-center justify-center p-8 text-sm text-[var(--color-fg-muted)]" role="status">Loading artifact…</div>
            ) : detailError ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
                <AlertCircle className="h-7 w-7 text-[var(--color-fg-muted)]" aria-hidden="true" />
                <p className="max-w-sm text-sm text-[var(--color-fg-muted)]">Could not load this artifact: {detailError}</p>
                <button type="button" className="canvas-open-button" onClick={() => setArtifactRetryCount((count) => count + 1)}>Retry</button>
              </div>
            ) : inspectorData ? (
              <ArtifactInspector key={selectedPath} data={inspectorData} detail={normalizedDetail} onVersionChange={setViewedVersion} onAskAgent={onAskAgent} onSaveAnnotation={async annotation => {
                await daemonClient.saveResearchAnnotation(annotation);
                const annotations = await daemonClient.listResearchAnnotations(annotation.artifactPath);
                setArtifactDetail(previous => previous ? { ...previous, annotations } : previous);
              }} />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
                <FileCode className="h-8 w-8 text-[var(--color-fg-muted)] opacity-50 mb-2" />
                <h3 className="text-sm font-semibold text-[var(--color-editor-fg)]">
                  Select an Artifact
                </h3>
              </div>
            )
          ) : (
            /* Lineage DAG Visualizer */
              <div className="flex h-full w-full flex-col overflow-y-auto p-6">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-[var(--color-editor-fg)] flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-fg-muted" />
                  Provenance & Lineage Graph
                </h2>
              </div>

              {isLoadingLineage ? (
                <div className="flex flex-1 items-center justify-center text-sm text-[var(--color-fg-muted)]" role="status">Loading lineage…</div>
              ) : lineageError ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
                  <p className="max-w-sm text-sm text-[var(--color-fg-muted)]">Could not load lineage: {lineageError}</p>
                  <button type="button" className="canvas-open-button" onClick={() => setArtifactRetryCount((count) => count + 1)}>Retry</button>
                </div>
              ) : lineageGraph && lineageGraph.nodes.length > 0 ? (
                <div className="space-y-6">
                  {/* Nodes List / Progression */}
                  <div className="rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] p-4">
                    <div className="text-xs font-semibold text-[var(--color-fg-muted)] mb-3 uppercase tracking-wider">
                      Nodes in Graph ({lineageGraph.nodes.length})
                    </div>
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {lineageGraph.nodes.map((node: LineageGraphNode) => (
                        <div
                          key={node.id}
                          className="rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 font-medium text-[var(--color-editor-fg)]">
                              {node.node_type === 'run' ? (
                                <Terminal className="h-3.5 w-3.5 text-fg-muted" />
                              ) : node.node_type === 'note' ? (
                                <FileText className="h-3.5 w-3.5 text-fg-muted" />
                              ) : (
                                <FileCode className="h-3.5 w-3.5 text-fg-muted" />
                              )}
                              {node.label}
                            </span>
                            <span className="rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-[var(--color-fg-muted)]">
                              {node.node_type || node.nodeType}
                            </span>
                          </div>

                          <div className="mt-2 text-[10px] text-[var(--color-fg-muted)] flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(node.timestamp * 1000).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Edges / Dependencies */}
                  <div className="rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] p-4">
                    <div className="text-xs font-semibold text-[var(--color-fg-muted)] mb-3 uppercase tracking-wider">
                      Directed Provenance Edges ({lineageGraph.edges.length})
                    </div>
                    {lineageGraph.edges.length === 0 ? (
                      <p className="text-xs text-[var(--color-fg-subtle)]">
                        No cross-node lineage edges recorded yet (single root artifact).
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {lineageGraph.edges.map((edge, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-3 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-2)] px-3 py-2 text-xs"
                          >
                            <span className="font-mono text-[11px] text-[var(--color-editor-fg)]">
                              {edge.from}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 text-fg-subtle flex-shrink-0" />
                            <span className="font-mono text-[11px] text-[var(--color-editor-fg)]">
                              {edge.to}
                            </span>
                            <span className="ml-auto rounded bg-[var(--color-surface-3)] px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-[var(--color-fg-muted)]">
                              {edge.edge_type || edge.edgeType}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-12 text-center text-xs text-[var(--color-fg-muted)]">
                  <GitBranch className="h-8 w-8 opacity-40 mb-2" />
                  <p>No lineage graph available for the selected path.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
