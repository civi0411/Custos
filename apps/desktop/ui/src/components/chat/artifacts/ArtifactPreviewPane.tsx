import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  GitCompareArrows,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { ConversationMarkdown } from '@/components/chat/ConversationMarkdown';
import { useAppContext } from '@/context/AppContext';
import { useResizableWidth } from '@/hooks/useSpatialLayout';
import { ArtifactCodeView, ArtifactDiffView } from './ArtifactCodeAndDiffView';
import { artifactKindIcon, artifactKindLabel } from './ArtifactChipCard';
import {
  buildSandboxedHtmlDoc,
  buildSandboxedMermaidDoc,
  buildSandboxedReactDoc,
  buildSandboxedSvgDoc,
  detectHostDarkTheme,
} from './artifactSandboxDocs';
import type { ArtifactRecord } from './artifactTypes';

function fileExtensionFor(artifact: ArtifactRecord): string {
  if (artifact.kind === 'html') return 'html';
  if (artifact.kind === 'react') return 'tsx';
  if (artifact.kind === 'svg') return 'svg';
  if (artifact.kind === 'mermaid') return 'mmd';
  if (artifact.kind === 'markdown') return 'md';
  const lang = (artifact.language || '').toLowerCase();
  if (['ts', 'tsx', 'js', 'jsx', 'py', 'rs', 'go', 'css', 'json', 'sql', 'sh'].includes(lang)) return lang;
  return 'txt';
}

export interface ArtifactPreviewPaneProps {
  artifact: ArtifactRecord;
  versions: ArtifactRecord[];
  workspaceId?: string;
  onSelectVersion: (version: ArtifactRecord) => void;
  onClose: () => void;
  onAskToFix?: (errorMessage: string, artifact: ArtifactRecord) => void;
}

export const ArtifactPreviewPane: React.FC<ArtifactPreviewPaneProps> = ({
  artifact,
  versions,
  workspaceId,
  onSelectVersion,
  onClose,
  onAskToFix,
}) => {
  const { activeWorkspaceId, showToast, isInspectorOpen, setIsInspectorOpen } = useAppContext();
  const targetWorkspaceId = workspaceId || activeWorkspaceId || undefined;
  const restoredInspectorRef = useRef(false);

  // Auto-collapse Right Sidebar / Bot Companion while Artifact Pane is open so chat isn't crushed on laptop screens
  useEffect(() => {
    if (isInspectorOpen) {
      restoredInspectorRef.current = true;
      setIsInspectorOpen(false);
    }
    return () => {
      if (restoredInspectorRef.current) {
        restoredInspectorRef.current = false;
        setIsInspectorOpen(true);
      }
    };
    // Run only on mount/unmount of ArtifactPreviewPane
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const asideRef = useRef<HTMLElement>(null);
  const { width, startResize, resetWidth } = useResizableWidth(
    'custos.artifact-pane-width',
    480,
    320,
    820,
    'left',
  );
  const [viewMode, setViewMode] = useState<'preview' | 'code' | 'diff'>(
    artifact.kind === 'code' || artifact.streaming ? 'code' : 'preview',
  );
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [isDark, setIsDark] = useState(detectHostDarkTheme);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);
  const wasStreamingRef = useRef(Boolean(artifact.streaming));
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const previousVersionRecord = useMemo(() => {
    if (artifact.version <= 1) return null;
    return versions.find((v) => v.version === artifact.version - 1) ?? null;
  }, [artifact.version, versions]);

  // Keep sandbox Light/Dark palette synced with host app mutations
  useEffect(() => {
    const sync = () => setIsDark(detectHostDarkTheme());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-mode'] });
    return () => obs.disconnect();
  }, []);

  // Reset per-artifact transient UI and handle live streaming Code -> Preview transition
  useEffect(() => {
    setRuntimeError(null);
    setZoom(100);
    if (artifact.kind === 'code') {
      setViewMode('code');
    } else if (artifact.streaming) {
      setViewMode('code');
    } else if (wasStreamingRef.current && !artifact.streaming) {
      setViewMode('preview');
    } else if (viewMode === 'diff' && !previousVersionRecord) {
      setViewMode('preview');
    }
    wasStreamingRef.current = Boolean(artifact.streaming);
  }, [artifact.key, artifact.kind, artifact.streaming, previousVersionRecord]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (iframeRef.current && ev.source !== iframeRef.current.contentWindow) return;
      if (ev.data && typeof ev.data === 'object' && ev.data.type === 'custos-artifact-error') {
        setRuntimeError(String(ev.data.message || 'Runtime error in artifact preview'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const Icon = artifactKindIcon(artifact.kind);
  const isZoomable = artifact.kind === 'svg' || artifact.kind === 'mermaid';

  const sandboxDoc = useMemo(() => {
    if (artifact.streaming) return '';
    if (artifact.kind === 'html') return buildSandboxedHtmlDoc(artifact.content, isDark);
    if (artifact.kind === 'react') return buildSandboxedReactDoc(artifact.content, isDark);
    if (artifact.kind === 'svg') return buildSandboxedSvgDoc(artifact.content, isDark, zoom);
    if (artifact.kind === 'mermaid') return buildSandboxedMermaidDoc(artifact.content, isDark, zoom);
    return '';
  }, [artifact.kind, artifact.content, artifact.streaming, isDark, zoom]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore clipboard refusal */
    }
  };

  const handleDownload = () => {
    const ext = fileExtensionFor(artifact);
    const filename = `${artifact.artifactId.replace(/[^a-z0-9-_]/gi, '_')}-v${artifact.version}.${ext}`;
    const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToWorkspace = async () => {
    if (!targetWorkspaceId || saving) return;
    const ext = fileExtensionFor(artifact);
    const defaultPath = `artifacts/${artifact.artifactId.replace(/[^a-z0-9-_]/gi, '_')}.${ext}`;
    const chosen = window.prompt('Save artifact to workspace path:', defaultPath);
    if (!chosen || !chosen.trim()) return;
    setSaving(true);
    try {
      await daemonClient.writeWorkspaceFile({
        workspace_id: targetWorkspaceId,
        path: chosen.trim(),
        content: artifact.content,
        create_parents: true,
        overwrite: true,
      });
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      showToast?.(`Saved artifact to ${chosen.trim()}`);
    } catch (err) {
      showToast?.(`Could not save artifact: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      ref={asideRef}
      aria-label={`Artifact preview: ${artifact.title}`}
      style={{ width: maximized ? 'min(74vw, 960px)' : `min(${width}px, 52vw)` }}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border-subtle bg-canvas text-fg-editor transition-[width] duration-150"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Artifact Pane"
        title="Drag to resize (double-click to reset)"
        onDoubleClick={resetWidth}
        onPointerDown={(e) => { setMaximized(false); startResize(e, asideRef.current); }}
        className="absolute inset-y-0 left-0 z-30 w-1 cursor-col-resize hover:bg-workbench-accent/70"
      />
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Icon className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate text-[12px] font-semibold text-fg-editor" title={artifact.title}>
            {artifact.title}
          </span>
          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-fg-muted">
            {artifactKindLabel(artifact.kind, artifact.language)}
          </span>
          {artifact.streaming ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-task-active/15 px-1.5 py-0.5 font-mono text-[9.5px] text-task-active">
              <Loader2 className="size-2.5 animate-spin" />
              Live
            </span>
          ) : versions.length > 1 ? (
            <select
              aria-label="Artifact version"
              value={artifact.key}
              onChange={(e) => {
                const picked = versions.find((v) => v.key === e.target.value);
                if (picked) onSelectVersion(picked);
              }}
              className="rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-editor cursor-pointer focus:outline-none"
            >
              {versions.map((v, i) => (
                <option key={v.key} value={v.key}>
                  v{v.version}{i === versions.length - 1 ? ' (latest)' : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="shrink-0 font-mono text-[10px] text-fg-subtle">v{artifact.version}</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(artifact.kind !== 'code' || previousVersionRecord) && (
            <div className="inline-flex rounded-md border border-border-subtle bg-surface-1 p-0.5 text-[10.5px]">
              {artifact.kind !== 'code' && (
                <button
                  type="button"
                  disabled={Boolean(artifact.streaming)}
                  onClick={() => setViewMode('preview')}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer transition disabled:opacity-40 ${
                    viewMode === 'preview' ? 'bg-surface-3 font-medium text-fg-editor' : 'text-fg-muted hover:text-fg-editor'
                  }`}
                >
                  <Eye className="size-3" />
                  <span>Preview</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode('code')}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer transition ${
                  viewMode === 'code' ? 'bg-surface-3 font-medium text-fg-editor' : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                <Code2 className="size-3" />
                <span>Code</span>
              </button>
              {previousVersionRecord && (
                <button
                  type="button"
                  onClick={() => setViewMode('diff')}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 cursor-pointer transition ${
                    viewMode === 'diff' ? 'bg-surface-3 font-medium text-fg-editor' : 'text-fg-muted hover:text-fg-editor'
                  }`}
                >
                  <GitCompareArrows className="size-3" />
                  <span>Diff</span>
                </button>
              )}
            </div>
          )}

          {isZoomable && viewMode === 'preview' && !artifact.streaming && (
            <div className="inline-flex items-center rounded border border-border-subtle bg-surface-1 px-0.5 text-[10px] font-mono text-fg-muted">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(50, z - 25))}
                title="Zoom out"
                aria-label="Zoom out"
                className="p-0.5 hover:text-fg-editor cursor-pointer"
              >
                <Minus className="size-2.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                title="Reset zoom"
                className="px-1 hover:text-fg-editor cursor-pointer tabular-nums"
              >
                {zoom}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(250, z + 25))}
                title="Zoom in"
                aria-label="Zoom in"
                className="p-0.5 hover:text-fg-editor cursor-pointer"
              >
                <Plus className="size-2.5" />
              </button>
            </div>
          )}

          {(artifact.kind === 'html' || artifact.kind === 'react' || artifact.kind === 'mermaid') && viewMode === 'preview' && !artifact.streaming && (
            <button
              type="button"
              onClick={() => { setRuntimeError(null); setReloadSeq((n) => n + 1); }}
              title="Reload preview"
              aria-label="Reload preview"
              className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            >
              <RefreshCw className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy source"
            aria-label="Copy artifact source"
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            aria-label="Download artifact"
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <Download className="size-3.5" />
          </button>
          {targetWorkspaceId && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveToWorkspace()}
              title="Save to active workspace"
              aria-label="Save artifact to workspace"
              className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:opacity-40 cursor-pointer"
            >
              <Save className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMaximized((m) => !m)}
            title={maximized ? 'Restore width' : 'Maximize Artifact'}
            aria-label={maximized ? 'Restore Artifact width' : 'Maximize Artifact'}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            {maximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Artifact"
            aria-label="Close Artifact pane"
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="relative flex-1 min-h-0 overflow-hidden bg-surface-0">
        {viewMode === 'diff' && previousVersionRecord ? (
          <ArtifactDiffView
            previousVersion={previousVersionRecord.version}
            currentVersion={artifact.version}
            previousContent={previousVersionRecord.content}
            currentContent={artifact.content}
          />
        ) : viewMode === 'code' || artifact.streaming ? (
          <ArtifactCodeView content={artifact.content} kind={artifact.kind} language={artifact.language} />
        ) : artifact.kind === 'html' || artifact.kind === 'react' || artifact.kind === 'mermaid' ? (
          <iframe
            ref={iframeRef}
            key={`${artifact.key}:${reloadSeq}:${isDark ? 'd' : 'l'}:${zoom}`}
            title={artifact.title}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={sandboxDoc}
            className="h-full w-full border-0 bg-canvas"
          />
        ) : artifact.kind === 'svg' ? (
          <iframe
            key={`${artifact.key}:${isDark ? 'd' : 'l'}:${zoom}`}
            title={artifact.title}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={sandboxDoc}
            className="h-full w-full border-0 bg-canvas"
          />
        ) : (
          <div className="h-full overflow-auto px-6 py-5">
            <div className="mx-auto max-w-[680px] conversation-markdown text-[14px] leading-[1.7] text-fg-editor">
              <ConversationMarkdown text={artifact.content} />
            </div>
          </div>
        )}
      </div>

      {runtimeError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-t border-task-failed/35 bg-task-failed/10 px-3 py-1.5 text-[11px] text-task-failed"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span className="truncate font-mono">{runtimeError}</span>
          </div>
          {onAskToFix && (
            <button
              type="button"
              onClick={() => onAskToFix(runtimeError, artifact)}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-task-failed/20 px-2 py-0.5 text-[10.5px] font-medium text-task-failed hover:bg-task-failed/30 cursor-pointer"
            >
              <Sparkles className="size-3" />
              <span>Ask to Fix</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
};
