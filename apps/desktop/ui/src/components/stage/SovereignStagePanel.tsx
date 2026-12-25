import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { ArtifactDiffView } from '@/components/chat/artifacts/ArtifactCodeAndDiffView';
import {
  buildSandboxedHtmlDoc,
  buildSandboxedMermaidDoc,
  buildSandboxedReactDoc,
  buildSandboxedSvgDoc,
  detectHostDarkTheme,
  readHostThemeTokens,
} from '@/components/chat/artifacts/artifactSandboxDocs';
import { McpAppSandboxFrame } from '@/components/chat/intelligence/McpAppSandboxFrame';
import { UiSurfaceWidget } from '@/components/chat/intelligence/widgets';
import { CsvTableChart } from '@/components/common/CsvTableChart';
import { dispatchStageBridgeMessage, parseStageBridgeMessage } from './stageBridge';
import { StageInteractiveTextView } from './StageCodeViewWithEdit';
import { StageFooterBar } from './StageFooterBar';
import { StageHeaderBar, type StageViewMode, type ViewportPreset } from './StageHeaderBar';
import { stageRegistry } from './StageRegistry';
import { StageErrorBoundary } from './StageErrorBoundary';
import { useStage } from './StageContext';
import { StageLineageTab } from './StageLineageTab';
import { buildStageArtifactDownloadName } from './stageShelfHelpers';

export type { StageViewMode };

export const SovereignStagePanel: React.FC<{
  variant?: 'dock' | 'canvas' | 'zen';
  initialUrl?: string;
  onClose?: () => void;
  onToggleZoom?: () => void;
}> = ({ variant = 'canvas', initialUrl, onClose, onToggleZoom }) => {
  const { installedWorkbenches, activeWorkbench, activeSessionId, resolvedTheme } = useAppContext();
  const {
    artifact,
    versions,
    loading,
    error,
    shelf,
    shelfLoading,
    shelfError,
    zenOpen,
    setZenOpen,
    confirmRequest,
    resolveConfirm,
    host,
    open,
    selectVersion,
    refreshShelf,
    markStageViewed,
    closeStage,
    canApproveCurrentDeliverable,
    approveCurrentDeliverable,
    compareRef,
    compareArtifact,
    compareLoading,
    compareError,
    openCompare,
    closeCompare,
  } = useStage();

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const prevArtifactIdRef = useRef<string | undefined>(undefined);
  const [mode, setMode] = useState<StageViewMode>('preview');
  const [viewport, setViewport] = useState<ViewportPreset>('desktop');
  const [pickerOn, setPickerOn] = useState(false);
  const [copied, setCopied] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const isDark = resolvedTheme === 'dark' || detectHostDarkTheme();

  useEffect(() => {
    markStageViewed();
  }, [markStageViewed, artifact?.key]);

  useEffect(() => {
    if (!initialUrl || !initialUrl.includes('?')) return;
    const qs = new URLSearchParams(initialUrl.slice(initialUrl.indexOf('?') + 1));
    const urlArtifactId = qs.get('artifact')?.trim();
    const verRaw = qs.get('version');
    const ver = verRaw ? Number(verRaw) : undefined;
    if (!urlArtifactId) return;
    if (
      artifact?.artifactId === urlArtifactId &&
      (ver === undefined || !Number.isFinite(ver) || artifact.version === ver)
    ) return;
    void open(
      { source: 'version', id: urlArtifactId, version: Number.isFinite(ver) ? ver : undefined },
      { forcePlacement: variant },
    );
  }, [initialUrl, open, variant]);

  useEffect(() => {
    if (artifact?.artifactId && prevArtifactIdRef.current !== artifact.artifactId) {
      prevArtifactIdRef.current = artifact.artifactId;
      setMode('preview');
    }
  }, [artifact?.artifactId]);

  useEffect(() => {
    setRuntimeError(null);
    setPickerOn(false);
  }, [artifact?.key, mode]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { jsonrpc: '2.0', method: 'custos/theme', params: { isDark, tokens: readHostThemeTokens() } },
      '*',
    );
  }, [isDark, artifact?.key]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || event.source !== win) return;
      const parsed = parseStageBridgeMessage(event.data);
      if (!parsed) return;
      void dispatchStageBridgeMessage(parsed, {
        artifact,
        enabledWorkbenches: installedWorkbenches,
        host,
        sourceWindow: iframeRef.current?.contentWindow,
        onError: (msg) => setRuntimeError(msg),
        onPickElement: () => setPickerOn(false),
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [artifact, host, installedWorkbenches]);

  const togglePicker = () => {
    const next = !pickerOn;
    setPickerOn(next);
    iframeRef.current?.contentWindow?.postMessage(
      { jsonrpc: '2.0', method: 'custos/picker', params: { enabled: next } },
      '*',
    );
  };

  const srcDoc = useMemo(() => {
    if (!artifact || artifact.streaming) return '';
    if (artifact.kind === 'html') return buildSandboxedHtmlDoc(artifact.content, isDark);
    if (artifact.kind === 'react') return buildSandboxedReactDoc(artifact.content, isDark);
    if (artifact.kind === 'svg') return buildSandboxedSvgDoc(artifact.content, isDark, 100);
    if (artifact.kind === 'mermaid') return buildSandboxedMermaidDoc(artifact.content, isDark, 100);
    return '';
  }, [artifact, isDark]);

  const sortedVersions = useMemo(
    () => [...versions].sort((a, b) => a.version - b.version),
    [versions],
  );
  const currentIdx = artifact ? sortedVersions.findIndex((v) => v.version === artifact.version) : -1;
  const previousArtifact = currentIdx > 0 ? sortedVersions[currentIdx - 1] : null;
  const hasDiff = Boolean(previousArtifact) || artifact?.kind === 'diff';

  useEffect(() => {
    if (!hasDiff && mode === 'diff') setMode('preview');
  }, [hasDiff, mode]);

  const resolvedDomain = artifact
    ? stageRegistry.resolveDomain(artifact.domain, installedWorkbenches)
    : null;
  const podActions = useMemo(
    () => (artifact ? stageRegistry.resolveActions(artifact, installedWorkbenches) : []),
    [artifact, installedWorkbenches],
  );
  const primaryActionId = artifact ? stageRegistry.resolvePrimaryActionId(artifact) : undefined;

  const handleCopy = async () => {
    if (!artifact) return;
    await navigator.clipboard?.writeText(artifact.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!artifact) return;
    const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildStageArtifactDownloadName(artifact).filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runAction = async (act: (typeof podActions)[number]) => {
    if (!artifact || act.locked) return;
    if (act.action.risk === 'confirm') {
      const ok = await host.confirm({
        title: act.action.label,
        summary: act.action.summary(artifact),
        confirmLabel: act.action.label,
      });
      if (!ok) return;
    }
    setBusyActionId(act.action.id);
    try {
      await act.action.run(artifact, host);
    } catch (e) {
      host.toast(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusyActionId(null);
    }
  };

  const renderCorePreview = () => {
    if (!artifact) return null;
    if (artifact.structured?.mcp_app?.serverId && artifact.structured?.mcp_app?.resourceUri) {
      return (
        <div className="p-3">
          <McpAppSandboxFrame
            serverId={String(artifact.structured.mcp_app.serverId)}
            resourceUri={String(artifact.structured.mcp_app.resourceUri)}
            title={artifact.title}
            toolInput={artifact.structured.mcp_app.toolInput}
            toolResult={artifact.structured.mcp_app.toolResult}
          />
        </div>
      );
    }
    if (artifact.structured?.ui_surface) {
      return (
        <div className="h-full overflow-auto p-3">
          <UiSurfaceWidget
            surface={artifact.structured.ui_surface}
            callbacks={{ mode: activeWorkbench, onSendAnswer: (ans) => host.askAgent(ans) }}
          />
        </div>
      );
    }
    if (artifact.kind === 'html' || artifact.kind === 'react' || artifact.kind === 'svg' || artifact.kind === 'mermaid') {
      const maxWidthClass =
        viewport === 'mobile' ? 'w-[375px] max-w-full shadow-lg border-x border-border-subtle' : viewport === 'tablet' ? 'w-[768px] max-w-full shadow-lg border-x border-border-subtle' : 'w-full';
      return (
        <div className="flex h-full w-full justify-center overflow-hidden bg-surface-0">
          <iframe
            ref={iframeRef}
            key={artifact.key}
            title={artifact.title}
            srcDoc={srcDoc}
            sandbox="allow-scripts"
            className={`h-full border-0 bg-surface-0 transition-all ${maxWidthClass}`}
          />
        </div>
      );
    }
    if (artifact.kind === 'csv') {
      return (
        <div className="h-full overflow-auto p-2.5">
          <CsvTableChart
            content={artifact.content}
            filename={`${artifact.artifactId}.csv`}
            onAskAgent={(draft) => host.askAgent(draft)}
          />
        </div>
      );
    }
    if (artifact.kind === 'diff') {
      return (
        <ArtifactDiffView
          previousVersion={previousArtifact?.version ?? Math.max(1, artifact.version - 1)}
          currentVersion={artifact.version}
          previousContent={previousArtifact?.content ?? ''}
          currentContent={artifact.content}
        />
      );
    }
    return (
      <StageInteractiveTextView
        artifact={artifact}
        viewMode={artifact.kind === 'code' ? 'code' : 'markdown'}
        onAskSelection={(snippet) =>
          host.askAgent(
            `Edit this excerpt in "${artifact.title}" (v${artifact.version}):\n\`\`\`\n${snippet}\n\`\`\`\n`,
            artifact.sessionId,
          )
        }
        onSaveHumanEdit={async (nextContent) => {
          await host.saveVersion(artifact, nextContent);
        }}
      />
    );
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-surface-0 text-fg-default" data-testid="sovereign-stage-panel">
      <StageHeaderBar
        variant={variant}
        shelf={shelf}
        shelfLoading={shelfLoading}
        shelfError={shelfError}
        artifact={artifact}
        sortedVersions={sortedVersions}
        hasDiff={hasDiff}
        activeSessionId={activeSessionId}
        mode={mode}
        setMode={setMode}
        viewport={viewport}
        setViewport={setViewport}
        pickerOn={pickerOn}
        togglePicker={togglePicker}
        copied={copied}
        zenOpen={zenOpen}
        resolvedDomain={resolvedDomain}
        onSelectArtifact={(item) => void open(item, { forcePlacement: variant })}
        onRefreshShelf={() => void refreshShelf()}
        onSelectVersion={(ver) => void selectVersion(ver)}
        onCopy={() => void handleCopy()}
        onDownload={handleDownload}
        onToggleExpand={() => {
          if (variant === 'canvas' && onToggleZoom) {
            onToggleZoom();
            headerRef.current?.focus();
          } else {
            setZenOpen(!zenOpen);
          }
        }}
        onClose={onClose ?? closeStage}
        compareActive={Boolean(compareRef)}
        onToggleCompare={sortedVersions.length > 1 ? () => {
          if (compareRef) {
            closeCompare();
            return;
          }
          const fallback = previousArtifact ?? sortedVersions.find((v) => v.version !== artifact?.version);
          if (fallback) void openCompare({ source: 'version', id: fallback.artifactId, version: fallback.version });
        } : undefined}
        headerRef={headerRef}
      />

      {/* Main Viewport */}
      <div className={`relative flex-1 overflow-hidden ${compareRef ? 'grid grid-cols-2 divide-x divide-border-subtle' : ''}`}>
        {compareRef && (
          <div className="flex h-full min-w-0 flex-col overflow-hidden bg-surface-0/40">
            <div className="flex h-7 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-1/70 px-2.5 text-[10.5px] text-fg-muted">
              <span className="truncate font-mono">
                {compareArtifact ? `${compareArtifact.title} · v${compareArtifact.version}` : `v${compareRef.version ?? '?'}`}
              </span>
              <button
                type="button"
                onClick={closeCompare}
                className="rounded px-1.5 py-0.5 text-[10px] hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              >
                Close compare
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
              {compareLoading && <div className="text-fg-muted">Loading comparison version…</div>}
              {!compareLoading && compareError && <div className="text-task-failed">{compareError}</div>}
              {!compareLoading && !compareError && compareArtifact && (
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] text-fg-editor select-text">
                  {compareArtifact.content}
                </pre>
              )}
            </div>
          </div>
        )}
        <div className="relative flex h-full min-w-0 flex-col overflow-hidden">
        {loading && (
          <div className="flex h-full items-center justify-center text-xs text-fg-muted">
            Loading artifact from CAS…
          </div>
        )}
        {!loading && error && (
          <div className="m-4 rounded-lg border border-task-failed/40 bg-task-failed/10 p-3 text-xs text-task-failed">
            {error}
          </div>
        )}
        {!loading && !error && !artifact && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Sparkles className="size-6 text-workbench-accent/70" />
            <div className="text-[12.5px] font-semibold text-fg-editor">Sovereign Stage</div>
            <p className="max-w-xs text-[11.5px] text-fg-muted">
              Click any artifact chip in conversation, Blackboard card, or pick a deliverable from Shelf ({shelf.length}) to inspect and act here.
            </p>
          </div>
        )}
        {!loading && !error && artifact && (
          <>
            {runtimeError && (
              <div className="flex items-center justify-between gap-2 border-b border-task-failed/30 bg-task-failed/10 px-3 py-1.5 text-[11.5px] text-task-failed">
                <span className="truncate">{runtimeError}</span>
                <button
                  type="button"
                  onClick={() =>
                    host.askAgent(
                      `Fix runtime error in "${artifact.title}" (v${artifact.version}):\n\`\`\`\n${runtimeError}\n\`\`\``,
                    )
                  }
                  className="shrink-0 rounded border border-task-failed/40 px-2 py-0.5 text-[11px] font-medium hover:bg-task-failed/20 cursor-pointer"
                >
                  Ask Agent to Fix
                </button>
              </div>
            )}
            {mode === 'preview' &&
              (resolvedDomain?.descriptor.render ? (
                <StageErrorBoundary fallback={renderCorePreview()} resetKey={artifact.key}>
                  <div className="h-full overflow-auto">
                    {resolvedDomain.descriptor.render(artifact, host)}
                  </div>
                </StageErrorBoundary>
              ) : (
                renderCorePreview()
              ))}
            {mode === 'code' && (
              <StageInteractiveTextView
                artifact={artifact}
                viewMode="code"
                onAskSelection={(snippet) =>
                  host.askAgent(
                    `Edit this code excerpt in "${artifact.title}" (v${artifact.version}):\n\`\`\`${artifact.language || ''}\n${snippet}\n\`\`\`\n`,
                    artifact.sessionId,
                  )
                }
                onSaveHumanEdit={async (nextContent) => {
                  await host.saveVersion(artifact, nextContent);
                }}
              />
            )}
            {mode === 'diff' && (
              <ArtifactDiffView
                previousVersion={previousArtifact?.version ?? Math.max(1, artifact.version - 1)}
                currentVersion={artifact.version}
                previousContent={previousArtifact?.content ?? ''}
                currentContent={artifact.content}
              />
            )}
            {mode === 'lineage' && (
              <StageLineageTab
                artifact={artifact}
                versions={sortedVersions}
                enabledWorkbenches={installedWorkbenches}
                host={host}
                onSelectVersion={(ver) => void selectVersion(ver)}
              />
            )}
          </>
        )}
        </div>
      </div>

      {/* Footer (38px compact bar or ConfirmBar) */}
      {artifact && (
        <StageFooterBar
          artifact={artifact}
          podActions={podActions}
          primaryActionId={primaryActionId}
          busyActionId={busyActionId}
          confirmRequest={confirmRequest}
          canApproveCurrentDeliverable={canApproveCurrentDeliverable}
          host={host}
          onResolveConfirm={resolveConfirm}
          onRunAction={runAction}
          onApproveDeliverable={approveCurrentDeliverable}
        />
      )}
    </div>
  );
};
