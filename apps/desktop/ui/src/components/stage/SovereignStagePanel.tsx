import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  Sparkles,
  Tablet,
  X,
} from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { ArtifactDiffView } from '@/components/chat/artifacts/ArtifactCodeAndDiffView';
import { artifactKindIcon } from '@/components/chat/artifacts/ArtifactChipCard';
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
import { stageRegistry } from './StageRegistry';
import { StageErrorBoundary } from './StageErrorBoundary';
import { useStage } from './StageContext';
import { StageLineageTab } from './StageLineageTab';
import { StageShelfMenu } from './StageShelfMenu';
import type { StageArtifact } from '@/types/stage';

export type StageViewMode = 'preview' | 'code' | 'diff' | 'lineage';
type ViewportPreset = 'desktop' | 'tablet' | 'mobile';

function downloadExtension(artifact: StageArtifact): string {
  if (artifact.kind === 'html') return 'html';
  if (artifact.kind === 'react') return artifact.language === 'jsx' ? 'jsx' : 'tsx';
  if (artifact.kind === 'svg') return 'svg';
  if (artifact.kind === 'mermaid') return 'mmd';
  if (artifact.kind === 'csv') return 'csv';
  if (artifact.kind === 'diff') return 'diff';
  if (artifact.kind === 'markdown') return 'md';
  return artifact.language || 'txt';
}

export const SovereignStagePanel: React.FC<{
  variant?: 'dock' | 'canvas' | 'zen';
  initialUrl?: string;
  onClose?: () => void;
}> = ({ variant = 'dock', initialUrl, onClose }) => {
  const { installedWorkbenches, activeWorkbench, activeSessionId, resolvedTheme } = useAppContext();
  const {
    artifact,
    versions,
    loading,
    error,
    shelf,
    shelfLoading,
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
  } = useStage();

  const iframeRef = useRef<HTMLIFrameElement>(null);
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
    if (!urlArtifactId || artifact?.artifactId === urlArtifactId) return;
    const verRaw = qs.get('version');
    const ver = verRaw ? Number(verRaw) : undefined;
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
      if (iframeRef.current?.contentWindow && event.source !== iframeRef.current.contentWindow) return;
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

  const resolvedDomain = artifact
    ? stageRegistry.resolveDomain(artifact.domain, installedWorkbenches)
    : null;
  const podActions = useMemo(
    () => (artifact ? stageRegistry.resolveActions(artifact, installedWorkbenches) : []),
    [artifact, installedWorkbenches],
  );
  const primaryActionId = artifact ? stageRegistry.resolvePrimaryActionId(artifact) : undefined;

  const KindIcon = artifact ? artifactKindIcon(artifact.kind) : Sparkles;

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
    a.download = `${artifact.artifactId}-v${artifact.version}.${downloadExtension(artifact)}`;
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
          previousVersion={Math.max(1, artifact.version - 1)}
          currentVersion={artifact.version}
          previousContent=""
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
      {/* Header (36px compact bar) */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-1/90 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <StageShelfMenu
            shelf={shelf}
            activeArtifactId={artifact?.artifactId}
            activeTaskId={artifact?.taskId}
            activeSessionId={activeSessionId}
            loading={shelfLoading}
            onSelect={(item) => void open(item, { forcePlacement: variant })}
            onRefresh={() => void refreshShelf()}
          />
          {artifact && (
            <>
              <KindIcon className="ml-1 size-3.5 shrink-0 text-workbench-accent" />
              <span className="truncate text-[12px] font-semibold text-fg-editor" title={artifact.title}>
                {artifact.title}
              </span>
              {resolvedDomain?.descriptor.badge?.(artifact) && (
                <span className="rounded bg-workbench-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-workbench-accent shrink-0">
                  {resolvedDomain.descriptor.badge(artifact)}
                </span>
              )}
              <div className="ml-1 flex items-center rounded border border-border-subtle bg-surface-0 text-[10.5px] font-mono">
                <button
                  type="button"
                  disabled={currentIdx <= 0}
                  onClick={() => previousArtifact && void selectVersion(previousArtifact.version)}
                  className="px-1 py-0.5 text-fg-muted hover:text-fg-editor disabled:opacity-30 cursor-pointer"
                  title="Previous version"
                >
                  <ChevronLeft className="size-3" />
                </button>
                <span className="px-1 text-fg-editor">
                  v{artifact.version}/{Math.max(sortedVersions.length, 1)}
                </span>
                <button
                  type="button"
                  disabled={currentIdx < 0 || currentIdx >= sortedVersions.length - 1}
                  onClick={() => {
                    const next = sortedVersions[currentIdx + 1];
                    if (next) void selectVersion(next.version);
                  }}
                  className="px-1 py-0.5 text-fg-muted hover:text-fg-editor disabled:opacity-30 cursor-pointer"
                  title="Next version"
                >
                  <ChevronRight className="size-3" />
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {artifact && (
            <div className="mr-1 flex rounded border border-border-subtle bg-surface-0 p-0.5 text-[10.5px]">
              {(['preview', 'code', 'diff', 'lineage'] as StageViewMode[]).map((tabMode) => {
                if (tabMode === 'diff' && !hasDiff) return null;
                return (
                  <button
                    key={tabMode}
                    type="button"
                    onClick={() => setMode(tabMode)}
                    className={`rounded px-1.5 py-0.5 capitalize transition cursor-pointer ${
                      mode === tabMode
                        ? 'bg-workbench-accent/20 font-medium text-workbench-accent'
                        : 'text-fg-muted hover:text-fg-editor'
                    }`}
                  >
                    {tabMode}
                  </button>
                );
              })}
            </div>
          )}

          {artifact && mode === 'preview' && (artifact.kind === 'html' || artifact.kind === 'react') && (
            <div className="hidden sm:flex items-center gap-0.5 rounded border border-border-subtle bg-surface-0 p-0.5 mr-1">
              <button
                type="button"
                onClick={togglePicker}
                title="Point & Steer: click an element in preview to edit it"
                aria-pressed={pickerOn}
                className={`rounded p-1 cursor-pointer ${
                  pickerOn ? 'bg-workbench-accent text-white' : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                <Crosshair className="size-3" />
              </button>
              <span className="mx-0.5 h-3 w-px bg-border-subtle" />
              {(
                [
                  { id: 'mobile', Icon: Smartphone, label: 'Mobile (375px)' },
                  { id: 'tablet', Icon: Tablet, label: 'Tablet (768px)' },
                  { id: 'desktop', Icon: Monitor, label: 'Desktop (100%)' },
                ] as const
              ).map(({ id, Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setViewport(id)}
                  title={label}
                  className={`rounded p-1 cursor-pointer ${
                    viewport === id ? 'bg-surface-2 text-workbench-accent' : 'text-fg-muted hover:text-fg-editor'
                  }`}
                >
                  <Icon className="size-3" />
                </button>
              ))}
            </div>
          )}

          {artifact && (
            <>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
                title="Copy content"
              >
                {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
                title="Download artifact"
              >
                <Download className="size-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setZenOpen(!zenOpen)}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            title={zenOpen ? 'Exit Zen Stage (Esc)' : 'Open Zen Stage (Cmd+Shift+M)'}
          >
            {zenOpen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose ?? closeStage}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            aria-label="Close Stage"
            title="Close Stage"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 overflow-hidden">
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
