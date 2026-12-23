import { NativeSelect } from '@/components/common/NativeSelect';
import React, { useState, useRef } from 'react';
import {
  Code,
  Terminal,
  MessageSquare,
  Cpu,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Copy,
  Check,
  X,
  Maximize2,
  Minimize2,
  FileCode2,
  GitCompare,
  MoreHorizontal,
  Send,
  RotateCcw,
} from 'lucide-react';
import type { ArtifactDetailResponse } from '@/types/domain';
import { CompanionFileViewer } from '@/components/viewer';
import { CsvTableChart } from '@/components/common/CsvTableChart';
import { FigureAnnotator } from './FigureAnnotator';
import { ArtifactInspectorData, ArtifactTab, AnnotationRecord } from '@/types/research';
import { ArtifactEnvironmentTab, ArtifactReviewTab } from './ArtifactInspectorReviewTab';

const TABS: ArtifactTab[] = ['Code', 'Execution Log', 'Messages', 'Environment', 'Review'];
const artifactTabId = (tab: ArtifactTab) => `artifact-inspector-tab-${tab.toLowerCase().replace(/\s+/g, '-')}`;

interface ArtifactInspectorProps {
  data: ArtifactInspectorData;
  detail?: ArtifactDetailResponse;
  onVersionChange?: (version: number) => void;
  onSaveAnnotation?: (annotation: AnnotationRecord) => Promise<void>;
  onClose?: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  onAskAgent?: (draft: string) => void;
}

function computeSimpleLineDiff(oldText: string, newText: string) {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const result: { type: 'same' | 'added' | 'removed'; text: string; lineNum?: number }[] = [];
  let i = 0;
  let j = 0;

  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      result.push({ type: 'same', text: oldLines[i] });
      i++;
      j++;
    } else if (j < newLines.length && (i >= oldLines.length || !oldLines.slice(i, i + 5).includes(newLines[j]))) {
      result.push({ type: 'added', text: newLines[j] });
      j++;
    } else if (i < oldLines.length) {
      result.push({ type: 'removed', text: oldLines[i] });
      i++;
    } else {
      result.push({ type: 'added', text: newLines[j] });
      j++;
    }
  }
  return result;
}

export const ArtifactInspector: React.FC<ArtifactInspectorProps> = ({
  data,
  detail,
  onVersionChange,
  onSaveAnnotation,
  onClose,
  isMaximized,
  onToggleMaximize,
  onAskAgent,
}) => {
  const [activeTab, setActiveTab] = useState<ArtifactTab>('Code');
  const [versionIdx, setVersionIdx] = useState<number>(() => {
    const idx = data.versions.findIndex((v) => v.label === data.activeVersion);
    return idx >= 0 ? idx : Math.max(0, data.versions.length - 1);
  });
  const [compareIdx, setCompareIdx] = useState<number>(() => (versionIdx > 0 ? versionIdx - 1 : data.versions.length > 1 ? 1 : 0));
  const [diffMode, setDiffMode] = useState<boolean>(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [note, setNote] = useState('');
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const [annotationError, setAnnotationError] = useState<string | null>(null);
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const moreOptionsRef = useRef<HTMLButtonElement>(null);
  const versionNumber = Number((data.versions[versionIdx]?.label || data.activeVersion).replace(/^v/, ''));
  const annotations = (detail?.annotations || []).filter(annotation => annotation.artifactVersion === versionNumber);
  const file = detail?.file;
  const image = !!file && /\.(png|jpe?g|gif|webp|avif)$/i.test(data.filename);
  const tabular = !!file && !file.is_binary && /\.(csv|tsv)$/i.test(data.filename);
  const versionAvailable = data.versions[versionIdx]?.contentAvailable !== false;
  const saveAnnotation = async (annotation: AnnotationRecord) => {
    if (!onSaveAnnotation) throw new Error('Annotation persistence is unavailable');
    setSavingAnnotation(true); setAnnotationError(null);
    try { await onSaveAnnotation(annotation); }
    catch (reason) { setAnnotationError(String(reason)); throw reason; }
    finally { setSavingAnnotation(false); }
  };


  const currentVersion = data.versions[versionIdx] ?? {
    label: data.activeVersion || 'v1',
    code: data.code,
    executionLog: data.executionLog,
    environment: data.environment,
    reviewPassed: data.reviewPassed,
  };

  const activeCode = currentVersion.code;
  const activeLog = currentVersion.executionLog;
  const activeEnv = currentVersion.environment;
  const reviewStatus = currentVersion.reviewPassed;
  const isPassed = reviewStatus === true;

  const handleCopy = async () => {
    setCopyError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (reason) {
      setCopyError(`Could not copy artifact: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeCode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = data.filename || 'artifact.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="flex flex-col h-full bg-[var(--color-canvas)] text-[var(--color-editor-fg)] overflow-hidden select-none font-sans relative"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menuOpen) return;
        event.preventDefault();
        setMenuOpen(false);
        moreOptionsRef.current?.focus();
      }}
    >
      {/* Single 36px Standard Header (Title · Version · Tabs · Primary · •••) */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-3 z-20">
        <div className="flex min-w-0 items-center gap-2 overflow-x-auto no-scrollbar">
          <FileCode2 className="h-3.5 w-3.5 text-workbench-accent shrink-0" />
          <span className="truncate text-xs font-semibold text-[var(--color-editor-fg)] max-w-40" title={data.title || data.filename}>
            {data.title || data.filename}
          </span>

          {/* Compact Version Stepper */}
          <div className="flex shrink-0 items-center gap-0.5 rounded bg-[var(--color-surface-2)] px-0.5">
            <button
              type="button"
              onClick={() => {
                const nextIdx = Math.max(0, versionIdx - 1);
                setVersionIdx(nextIdx);
                const nextVer = Number((data.versions[nextIdx]?.label || '').replace(/^v/, ''));
                if (Number.isFinite(nextVer) && nextVer > 0) onVersionChange?.(nextVer);
                if (compareIdx === nextIdx && data.versions.length > 1) setCompareIdx(nextIdx > 0 ? nextIdx - 1 : 1);
                setSelection(null);
              }}
              disabled={versionIdx <= 0}
              className="inline-flex size-6 items-center justify-center text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] disabled:opacity-30 rounded cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
              aria-label="Previous version"
              title="Previous version"
            >
              <ChevronLeft size={11} />
            </button>
            <span className="font-mono text-[10px] text-[var(--color-editor-fg)] px-1 font-semibold">
              {currentVersion.label}
            </span>
            <button
              type="button"
              onClick={() => {
                const nextIdx = Math.min(data.versions.length - 1, versionIdx + 1);
                setVersionIdx(nextIdx);
                const nextVer = Number((data.versions[nextIdx]?.label || '').replace(/^v/, ''));
                if (Number.isFinite(nextVer) && nextVer > 0) onVersionChange?.(nextVer);
                if (compareIdx === nextIdx && data.versions.length > 1) setCompareIdx(nextIdx > 0 ? nextIdx - 1 : 1);
                setSelection(null);
              }}
              disabled={versionIdx >= data.versions.length - 1}
              className="inline-flex size-6 items-center justify-center text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] disabled:opacity-30 rounded cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
              aria-label="Next version"
              title="Next version"
            >
              <ChevronRight size={11} />
            </button>
          </div>

          <span className="h-3.5 w-px bg-[var(--color-border-muted)] shrink-0" />

          {/* Inline 5 Tabs */}
          <nav className="flex shrink-0 items-center gap-0.5" role="tablist" aria-orientation="horizontal" aria-label="Artifact inspector sections">
            {TABS.map((tab) => {
              const isActive = activeTab === tab;
              const tabIndex = TABS.indexOf(tab);
              const shortLabel = tab === 'Execution Log' ? 'Log' : tab === 'Environment' ? 'Env' : tab;
              let Icon = Code;
              if (tab === 'Execution Log') Icon = Terminal;
              if (tab === 'Messages') Icon = MessageSquare;
              if (tab === 'Environment') Icon = Cpu;
              if (tab === 'Review') Icon = ShieldCheck;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={artifactTabId(tab)}
                  aria-controls="artifact-inspector-panel"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(tab)}
                  onKeyDown={(event) => {
                    const nextIndex = event.key === 'ArrowRight'
                      ? (tabIndex + 1) % TABS.length
                      : event.key === 'ArrowLeft'
                        ? (tabIndex - 1 + TABS.length) % TABS.length
                        : event.key === 'Home'
                          ? 0
                          : event.key === 'End'
                            ? TABS.length - 1
                            : -1;
                    if (nextIndex < 0) return;
                    event.preventDefault();
                    const nextTab = TABS[nextIndex];
                    setActiveTab(nextTab);
                    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#${artifactTabId(nextTab)}`)?.focus();
                  }}
                  title={tab}
                  className={`flex min-h-6 items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent ${
                    isActive
                      ? 'bg-[var(--color-surface-2)] text-[var(--color-editor-fg)]'
                      : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]/60 hover:text-[var(--color-editor-fg)]'
                  }`}
                >
                  <Icon size={12} className={isActive ? 'text-workbench-accent' : 'text-[var(--color-fg-subtle)]'} />
                  <span>{shortLabel}</span>
                  {tab === 'Review' && reviewStatus !== undefined && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isPassed ? 'bg-task-active' : 'bg-task-failed'}`} />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Controls: Diff · Primary Reproduce · ••• */}
        <div className="relative flex items-center gap-1 shrink-0">
          {data.versions.length > 1 && (
            <>
              <button
                type="button"
                disabled={!versionAvailable || !data.versions.some((version, index) => index !== versionIdx && version.contentAvailable !== false)}
                onClick={() => setDiffMode(!diffMode)}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent ${
                  diffMode
                    ? 'bg-research/15 text-research'
                    : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)]'
                }`}
                title="Toggle Diff comparison mode"
                aria-label={diffMode ? 'Turn off version diff' : 'Compare artifact versions'}
              >
                <GitCompare size={12} />
                <span className="hidden xl:inline">Diff</span>
              </button>
              {diffMode && (
                <NativeSelect
                  size="sm"
                  aria-label="Compare against version"
                  value={compareIdx}
                  onChange={(e) => setCompareIdx(Number(e.target.value))}
                >
                  {data.versions.map((v, i) => (
                    <option key={v.label} value={i} disabled={i === versionIdx || v.contentAvailable === false}>
                      {v.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </>
          )}

          {onAskAgent && activeCode && (
            <button
              type="button"
              onClick={() => {
                const envNote = data.environment
                  ? ` Environment: ${typeof data.environment === 'string' ? data.environment : JSON.stringify(data.environment)}.`
                  : '';
                const prompt = `Reproduce artifact \`${data.filename}\` (${currentVersion.label}).${envNote} Re-run its recorded generating code below in this workspace, then compare the newly generated output with current \`${data.filename}\` and report whether they match:\n\n\`\`\`${data.language || 'python'}\n${activeCode}\n\`\`\``;
                onAskAgent(prompt);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-workbench-accent hover:opacity-90 text-on-accent transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
              title="Draft reproduction prompt into chat composer"
              aria-label="Draft artifact reproduction prompt into chat"
            >
              <RotateCcw size={11} />
              <span>Reproduce</span>
            </button>
          )}

          <button
            ref={moreOptionsRef}
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="More artifact options"
            aria-expanded={menuOpen}
            className="inline-flex size-6 items-center justify-center rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-workbench-accent"
          >
            <MoreHorizontal size={14} />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-1 z-40 min-w-[190px] rounded-lg border border-border-default bg-surface-1 p-1 shadow-xl text-[11px]">
              {file && (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); setPreview((v) => !v); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
                >
                  <FileCode2 size={12} />
                  <span>{preview ? 'Show recorded content' : 'Preview workspace file'}</span>
                </button>
              )}
              {onAskAgent && activeCode && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onAskAgent(`Context Artifact [${data.title || data.filename} (${currentVersion.label})]:\n\`\`\`${data.language || 'text'}\n${activeCode}\n\`\`\``);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
                >
                  <Send size={12} />
                  <span>Insert to Chat</span>
                </button>
              )}
              <button
                type="button"
                disabled={!activeCode}
                onClick={() => { setMenuOpen(false); void handleCopy(); }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
              >
                {copied ? <Check size={12} className="text-task-active" /> : <Copy size={12} />}
                <span>Copy Code</span>
              </button>
              <button
                type="button"
                disabled={!activeCode}
                onClick={() => { setMenuOpen(false); handleDownload(); }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
              >
                <Download size={12} />
                <span>Download Script</span>
              </button>
              {onToggleMaximize && (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onToggleMaximize(); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-fg-editor hover:bg-surface-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
                >
                  {isMaximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                  <span>{isMaximized ? 'Restore Pane' : 'Maximize Pane'}</span>
                </button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onClose(); }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-task-failed hover:bg-surface-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-workbench-accent"
                >
                  <X size={12} />
                  <span>Close Inspector</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Tab Contents Viewport */}
      <div id="artifact-inspector-panel" role="tabpanel" aria-labelledby={artifactTabId(activeTab)} tabIndex={0} ref={contentRef} onMouseUp={() => {
        const selected = window.getSelection();
        if (!selected || selected.isCollapsed || !selected.anchorNode || !contentRef.current?.contains(selected.anchorNode)) return;
        const text = selected.toString(); const start = activeCode.indexOf(text);
        if (text && start >= 0 && activeCode.indexOf(text, start+1) < 0) setSelection({ start, end: start+text.length, text });
      }} className="flex-1 overflow-y-auto p-5 select-text max-w-5xl mx-auto w-full">
        {detail?.content_version !== versionNumber && (
          <p className="mb-3 text-xs text-fg-muted">Archived bytes for this version are unavailable. Current workspace bytes are shown separately.</p>
        )}
        {annotationError && <p role="alert" className="text-xs text-task-failed mb-3">{annotationError}</p>}
        {copyError && <p role="alert" className="text-xs text-task-failed mb-3">{copyError}</p>}
        {copied && <p role="status" className="text-xs text-task-active mb-3">Artifact code copied.</p>}
        {preview && file ? <div className="h-[500px] min-h-80 relative border border-border-default rounded overflow-hidden">
          {image && !file.truncated && detail?.content_version === versionNumber && onSaveAnnotation
            ? <FigureAnnotator key={`${data.filename}:${versionNumber}`} imageUrl={`data:image/${data.filename.split('.').pop() === 'jpg' ? 'jpeg' : data.filename.split('.').pop()};base64,${file.content}`} artifactPath={data.filename} artifactVersion={versionNumber} initialAnnotations={annotations} onSaveAnnotation={saveAnnotation}
                onStartSideChat={onAskAgent ? (annotation, prompt) => onAskAgent(`Artifact ${annotation.artifactPath}, version ${annotation.artifactVersion}, pin (${annotation.target.xRatio}, ${annotation.target.yRatio}): ${prompt}`) : undefined} />
            : tabular
            ? <CsvTableChart content={file.content} filename={data.filename} onAskAgent={onAskAgent} />
            : <CompanionFileViewer path={data.filename} content={file.content} isBinary={file.is_binary} truncated={file.truncated} isReadOnly />}
        </div> : <>
        {/* TAB 1: CODE */}
        {activeTab === 'Code' && (
          <div className="space-y-4">
            {!activeCode && <p className="rounded-lg border border-[var(--color-border-muted)] p-4 text-xs text-[var(--color-fg-muted)]">Artifact content is not available from the daemon. Version metadata is shown without a code preview.</p>}
            {data.inputs && data.inputs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs bg-[var(--color-surface-1)] p-3 rounded-xl border border-[var(--color-border-muted)]">
                <span className="text-[var(--color-fg-subtle)] font-semibold uppercase tracking-wider text-[10px]">Inputs</span>
                {data.inputs.map((inp) => (
                  <span
                    key={inp}
                    className="font-mono text-xs px-2 py-0.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-muted)] text-[var(--color-fg-muted)]"
                  >
                    {inp}
                  </span>
                ))}
              </div>
            )}
            {diffMode ? (
              <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 font-mono text-xs leading-relaxed overflow-x-auto">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-border-muted)] mb-2.5 text-xs text-[var(--color-fg-muted)]">
                  <span className="font-semibold text-[var(--color-editor-fg)]">
                    {currentVersion.label} vs {data.versions[compareIdx]?.label ?? 'v1'}
                  </span>
                </div>
                <div className="space-y-0.5">
                  {computeSimpleLineDiff(data.versions[compareIdx]?.code ?? '', activeCode).map((line, idx) => (
                    <div
                      key={idx}
                      className={`px-2 py-0.5 rounded flex items-start gap-3 ${
                        line.type === 'added'
                          ? 'bg-task-active/10 text-task-active font-medium'
                          : line.type === 'removed'
                          ? 'bg-task-failed/10 text-task-failed line-through opacity-80'
                          : 'text-[var(--color-fg-muted)]'
                      }`}
                    >
                      <span className="w-4 select-none opacity-50 text-center font-bold">
                        {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                      </span>
                      <pre className="font-mono text-xs flex-1 whitespace-pre-wrap">{line.text || ' '}</pre>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-canvas-inset)] p-4 font-mono text-xs leading-relaxed overflow-x-auto text-[var(--color-editor-fg)]">
                <pre>
                  <code>{activeCode}</code>
                </pre>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: EXECUTION LOG */}
        {activeTab === 'Execution Log' && (
          <div className="h-full">
            <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-canvas-inset)] font-mono text-xs leading-relaxed overflow-hidden h-full flex flex-col">
              <div className="p-4 overflow-auto flex-1 text-[var(--color-fg-muted)]">
                <pre className="whitespace-pre-wrap">{activeLog || 'No execution log captured.'}</pre>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MESSAGES */}
        {activeTab === 'Messages' && (
          <div className="space-y-3 max-w-3xl mx-auto">
            {(data.messages ?? []).length === 0 ? (
              <div className="p-4 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-0)] text-xs text-[var(--color-fg-muted)]">
                No conversation messages recorded for this artifact.
              </div>
            ) : (
              (data.messages ?? []).map((msg, i) => {
              const isUser = msg.startsWith('User:');
              const text = msg.replace(/^(User|Assistant):\s*/, '');
              
              return (
                <div
                  key={i}
                  className={`p-4 rounded-xl border flex gap-3 ${
                    isUser ? 'bg-[var(--color-surface-1)] border-[var(--color-border-default)]' : 'bg-[var(--color-surface-0)] border-[var(--color-border-muted)]'
                  }`}
                >
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                    isUser ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]'
                  }`}>
                    {isUser ? 'ME' : 'AI'}
                  </div>
                  <div>
                    <div className="text-xs text-[var(--color-editor-fg)] leading-relaxed">
                      {text}
                    </div>
                  </div>
                </div>
              );
            }))}
          </div>
        )}

        {/* TAB 4: ENVIRONMENT */}
        {activeTab === 'Environment' && (
          <ArtifactEnvironmentTab activeEnv={activeEnv} envReceipt={data.envReceipt} />
        )}

        {/* TAB 5: REVIEW & INVARIANTS */}
        {activeTab === 'Review' && (
          <ArtifactReviewTab reviewStatus={reviewStatus} reviewFindings={data.reviewFindings} />
        )}
        </>}
        {activeTab === 'Code' && !preview && versionAvailable && activeCode && onSaveAnnotation && selection && <div className="mt-4 border border-border-default rounded p-3 space-y-2 text-xs">
          <blockquote className="border-l-2 border-accent pl-2 whitespace-pre-wrap">{selection.text}</blockquote>
          <textarea aria-label="Artifact annotation note" value={note} onChange={event => setNote(event.target.value)} className="w-full p-2 bg-surface-1 rounded border border-border-default" placeholder="What should be checked or changed?" />
          <div className="flex items-center gap-2">
            <button type="button" className="canvas-open-button" disabled={!note.trim() || savingAnnotation} onClick={async () => {
              try { await saveAnnotation({ id: crypto.randomUUID(), artifactPath: data.filename, artifactVersion: versionNumber, target: { type: 'text', startOffset: selection.start, endOffset: selection.end, exactText: selection.text }, note: note.trim(), actor: 'researcher', status: 'pending', createdAt: Date.now() }); setNote(''); setSelection(null); } catch { /* Error stays visible for retry. */ }
            }}>{savingAnnotation ? 'Saving…' : 'Save annotation'}</button>
            {onAskAgent && <button type="button" className="canvas-open-button" onClick={() => onAskAgent(`Review ${data.filename} (${currentVersion.label}), selected passage:\n${selection.text}\n\n${note}`)}>Ask about selection</button>}
            <button type="button" className="text-fg-muted hover:text-fg-editor ml-auto cursor-pointer" onClick={() => setSelection(null)}>Cancel</button>
          </div>
        </div>}
        {annotations.length > 0 && <div className="mt-4 space-y-2 text-xs"><h4 className="font-medium">Version annotations</h4>{annotations.map(annotation => <div key={annotation.id} className="rounded border border-border-default p-3"><p>{annotation.note}</p><p className="text-fg-muted mt-1">{annotation.status} · {annotation.actor}</p></div>)}</div>}
      </div>
    </div>
  );
};
