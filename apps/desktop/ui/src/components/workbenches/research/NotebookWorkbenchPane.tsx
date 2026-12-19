import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Square, Plus, Trash2, ChevronUp, ChevronDown, Save, RotateCcw, RefreshCw, Upload, Download, Pencil, Sparkles, Bot, BookmarkPlus, AlertTriangle } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { agentMutationStore, useAgentMutationStore } from '@/context/app/agentMutationStore';
import type { NotebookCell, NotebookKernelState, ExecutionWorkspace } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { MarkdownViewer } from '@/components/viewer/MarkdownViewer';
import { RedlineDiffView } from '@/components/common/RedlineDiffView';
import { WorkflowStarters } from './WorkflowStarters';
import { WorkbenchEmptyState } from '@/components/common/WorkbenchPane';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { confirmDialog } from '@/components/common/ConfirmModal';

export interface NotebookWorkbenchPaneProps {
  sessionId?: string;
  notebookId?: string;
  toolbarNavigation?: React.ReactNode;
  workspace?: ExecutionWorkspace | null;
  onAskAgent?: (draftText: string) => void;
  onShowToast?: (msg: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
  onSwitchToMethods?: () => void;
}
// Presentation buffers only. Executed output and saved cells remain daemon-owned.
const notebookEdits = new Map<string, NotebookCell[]>();
const trustedNotebookScopes = new Set<string>();
export function editNotebookCell(cell: NotebookCell, source: string, cellType = cell.cell_type): NotebookCell {
  return cell.source === source && cell.cell_type === cellType ? cell : { ...cell, source, cell_type: cellType, cell_version: undefined, status: 'idle', execution_count: null,
    stdout: null, stderr: null, output_image: null, wall_ms: null };
}
export function notebookSourceLines(source: string): string[] {
  return source.match(/[^\n]*\n|[^\n]+$/g) || [];
}
export function isCellOutOfOrder(cells: NotebookCell[], idx: number): boolean {
  const cur = cells[idx];
  if (!cur || cur.cell_type !== 'code') return false;
  const maxPrev = cells.slice(0, idx).reduce((m, c) => (c.cell_type === 'code' && typeof c.execution_count === 'number' ? Math.max(m, c.execution_count) : m), 0);
  if (typeof cur.execution_count === 'number' && cur.execution_count < maxPrev) return true;
  return cur.execution_count == null && cells.slice(idx + 1).some((c) => c.cell_type === 'code' && typeof c.execution_count === 'number');
}
export function importNotebookCells(parsed: unknown, sessionId: string): NotebookCell[] {
  const rawCells = parsed && typeof parsed === 'object' && 'cells' in parsed && Array.isArray(parsed.cells) ? parsed.cells : null;
  if (!rawCells) throw new Error('Invalid .ipynb file: missing cells array');
  if (rawCells.some((cell: any) => !cell || !['code', 'markdown'].includes(cell.cell_type) ||
    !(typeof cell.source === 'string' || (Array.isArray(cell.source) && cell.source.every((line: unknown) => typeof line === 'string'))))) {
    throw new Error('Unsupported .ipynb cells: only code and markdown with text sources can be imported');
  }
  return rawCells.map((c: any, idx: number) => ({
      id: `ipynb-${Date.now()}-${idx}`,
      session_id: sessionId,
      cell_index: idx,
      epoch: 0,
      updated_at: Math.floor(Date.now() / 1000),
      cell_type: c.cell_type === 'markdown' ? 'markdown' : 'code',
      source: Array.isArray(c.source) ? c.source.join('') : String(c.source ?? ''),
      status: 'idle',
      execution_count: null,
      stdout: null,
      stderr: null,
      output_image: null,
      wall_ms: null,
    }));
}
export const NotebookWorkbenchPane: React.FC<NotebookWorkbenchPaneProps> = ({ sessionId, notebookId, workspace, onAskAgent, onShowToast, onOpenTab, onSwitchToMethods, toolbarNavigation }) => {
  const navigate = useNavigate();
  const mutationSnap = useAgentMutationStore();
  const notebookActor = mutationSnap.mutations['research:notebook']?.actor;
  const stagedNbCandidate = mutationSnap.candidates.find((c) => c.workbenchId === 'research' && c.topic === 'notebook');
  const [cells, setCells] = useState<NotebookCell[]>([]);
  const [kernel, setKernel] = useState<NotebookKernelState | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadStatus, setLoadStatus] = useState<'idle' | 'loading' | 'loaded' | 'failed'>('idle');
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [previewCellId, setPreviewCellId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const generation = useRef(0);
  const busy = useRef(false);
  const saveInFlight = useRef(false);
  const key = notebookId ? `${sessionId || ''}::${notebookId}` : (sessionId || '');
  const load = useCallback(async () => {
    const epoch = ++generation.current;
    busy.current = false;
    saveInFlight.current = false;
    setRunning(null); setSaving(false); setPreviewCellId(null); setError(null);
    if (!sessionId) {
      setCells([]);
      setKernel(null);
      setDirty(false);
      setLoadStatus('idle');
      setLoading(false);
      return;
    }
    setLoading(true); setError(null); setLoadStatus('loading');
    try {
      const [saved, state] = await Promise.all([
        daemonClient.listNotebookCells(sessionId, notebookId),
        daemonClient.getNotebookKernelStatus(sessionId, notebookId).catch(() => null),
      ]);
      if (epoch !== generation.current) return;
      const edits = notebookEdits.get(key);
      const effective = edits || saved || [];
      setCells(effective);
      setDirty(!!edits);
      setKernel(state || null);
      setLoadStatus('loaded');
    } catch (reason) {
      if (epoch === generation.current) {
        setLoadStatus('failed');
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }
    finally { if (epoch === generation.current) setLoading(false); }
  }, [sessionId, notebookId, key, workspace?.id]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  useAgentSurfaceSync(() => { if (!dirty) void load(); }, Boolean(sessionId));
  useEffect(() => {
    if (!sessionId) return;
    const onRemoteChange = (e: Event) => {
      const ev = e as CustomEvent<{ key: string; cells: NotebookCell[] }>;
      if (ev.detail?.key === key && ev.detail.cells) {
        setCells(ev.detail.cells);
        setDirty(notebookEdits.has(key));
      }
    };
    window.addEventListener('custos:notebook-cells-change', onRemoteChange);
    return () => window.removeEventListener('custos:notebook-cells-change', onRemoteChange);
  }, [sessionId, key]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const change = (next: NotebookCell[]) => {
    if (!sessionId || loadStatus !== 'loaded' || busy.current || saveInFlight.current) return;
    const indexed = next.map((cell, index) => ({ ...cell, cell_index: index, notebook_id: notebookId }));
    notebookEdits.set(key, indexed);
    setCells(indexed);
    setDirty(true);
    window.dispatchEvent(new CustomEvent('custos:notebook-cells-change', { detail: { key, cells: indexed } }));
  };
  const save = async (options?: { returnCells?: boolean }): Promise<NotebookCell[] | boolean> => {
    if (!sessionId || loadStatus !== 'loaded' || saveInFlight.current) return false;
    const epoch = generation.current;
    saveInFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await daemonClient.saveNotebookCells(sessionId, cells, notebookId);
      if (!result.saved) throw new Error('Notebook was not saved.');
      if (notebookEdits.get(key) === cells) notebookEdits.delete(key);
      const hasNewEdits = notebookEdits.has(key);
      const nextCells = Array.isArray(result.cells) ? result.cells : cells;
      if (!hasNewEdits && epoch === generation.current) {
        if (typeof setCells === 'function') setCells(nextCells);
        window.dispatchEvent(new CustomEvent('custos:notebook-cells-change', { detail: { key, cells: nextCells } }));
      } else if (!hasNewEdits) {
        window.dispatchEvent(new CustomEvent('custos:notebook-cells-change', { detail: { key, cells: nextCells } }));
      }
      if (epoch === generation.current) setDirty(hasNewEdits);
      if (epoch !== generation.current || hasNewEdits) return false;
      return options?.returnCells ? nextCells : true;
    } catch (reason) {
      if (epoch === generation.current) setError(String(reason));
      return false;
    } finally {
      if (epoch === generation.current) { saveInFlight.current = false; setSaving(false); }
    }
  };
  const add = (cellType: NotebookCell['cell_type'] = 'code') => {
    if (!sessionId || busy.current || saveInFlight.current || loadStatus !== 'loaded') return;
    change([...cells, { id: crypto.randomUUID(), session_id: sessionId, notebook_id: notebookId, cell_index: cells.length, cell_type: cellType, source: '', execution_count: null, status: 'idle', epoch: kernel?.epoch || 0, updated_at: Math.floor(Date.now() / 1000) }]);
  };
  const trustScopeKey = `${sessionId || ''}::${workspace?.id || ''}`;
  const run = async (targetCellId: string | null = previewCellId) => {
    const cell = cells.find(item => item.id === targetCellId);
    if (!sessionId || !workspace || !cell || cell.cell_type !== 'code' || busy.current || saveInFlight.current || loadStatus !== 'loaded') return;
    if (typeof trustedNotebookScopes !== 'undefined') trustedNotebookScopes.add(`${sessionId}::${workspace.id || ''}`);
    busy.current = true; setPreviewCellId(null); setRunning(cell.id);
    const epoch = generation.current;
    try {
      const savedCells = await save({ returnCells: true });
      if (!savedCells || epoch !== generation.current) return;
      const latestCell = (Array.isArray(savedCells) ? savedCells.find(c => c.id === cell.id) : undefined) || cell;
      const result = await daemonClient.executeNotebookCell({
        session_id: sessionId,
        notebook_id: notebookId,
        cell_id: cell.id,
        code: latestCell.source,
        cell_version: latestCell.cell_version ?? undefined,
        workspace_id: workspace.id,
      });
      if (epoch !== generation.current) return;
      setCells(previous => previous.map(item => item.id === cell.id && item.source === latestCell.source ? { ...item,
        cell_version: result.cell_version ?? latestCell.cell_version,
        execution_count: result.execution_count, status: result.status, stdout: result.stdout, stderr: result.stderr,
        output_image: result.output_image, wall_ms: result.wall_ms, epoch: result.epoch } : item));
      const state = await daemonClient.getNotebookKernelStatus(sessionId, notebookId);
      if (epoch !== generation.current) return;
      setKernel(state);
      onShowToast?.(`Cell ${result.status} · ${result.wall_ms} ms`);
    } catch (reason) { if (epoch === generation.current) setError(String(reason)); }
    finally { if (epoch === generation.current) { busy.current = false; setRunning(null); } }
  };
  const requestRunCell = (cellId: string) => {
    if (trustedNotebookScopes.has(trustScopeKey)) {
      void run(cellId);
    } else {
      setPreviewCellId(cellId);
    }
  };
  const reset = async () => {
    if (!sessionId || busy.current || saveInFlight.current || loadStatus !== 'loaded') return;
    const epoch = generation.current;
    saveInFlight.current = true; setSaving(true);
    try {
      const state = await daemonClient.resetNotebookKernel(sessionId, notebookId);
      if (epoch === generation.current) { setKernel(state); setError(null); }
    } catch (reason) { if (epoch === generation.current) setError(String(reason)); }
    finally { if (epoch === generation.current) { saveInFlight.current = false; setSaving(false); } }
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('mousedown', onPointerDown); window.removeEventListener('keydown', onKeyDown); };
  }, [moreOpen]);
  const handleImportIpynb = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !sessionId) return;
    const epoch = generation.current;
    try {
      const parsed = JSON.parse(await file.text());
      if (epoch !== generation.current || busy.current || saveInFlight.current) return;
      const imported = importNotebookCells(parsed, sessionId);
      if (cells.length > 0) {
        const ok = await confirmDialog({
          title: 'Replace Notebook Cells?',
          message: `Importing "${file.name}" (${imported.length} cells) will replace all ${cells.length} existing cell(s).`,
          confirmLabel: 'Replace Cells',
          danger: true,
        });
        if (!ok || epoch !== generation.current) return;
      }
      change(imported);
      onShowToast?.(`Imported ${imported.length} cell(s) from ${file.name}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const handleExportIpynb = () => {
    const payload = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' } },
      cells: cells.map((c) => {
        const lines = notebookSourceLines(c.source);
        if (c.cell_type === 'markdown') return { id: c.id, cell_type: 'markdown', metadata: {}, source: lines };
        const outputs: any[] = [];
        if (c.stdout) outputs.push({ output_type: 'stream', name: 'stdout', text: notebookSourceLines(c.stdout) });
        if (c.stderr) outputs.push({ output_type: 'stream', name: 'stderr', text: notebookSourceLines(c.stderr) });
        if (c.output_image?.startsWith('data:image/png;base64,')) {
          outputs.push({ output_type: 'display_data', data: { 'image/png': c.output_image.slice('data:image/png;base64,'.length) }, metadata: {} });
        }
        return { id: c.id, cell_type: 'code', execution_count: c.execution_count ?? null, metadata: {}, outputs, source: lines };
      }),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/x-ipynb+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${notebookId || 'notebook'}.ipynb`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const preview = cells.find(cell => cell.id === previewCellId);
  const disabled = !sessionId || loading || saving || !!running || loadStatus !== 'loaded';
  return <div className="h-full flex flex-col min-h-0 bg-canvas text-fg-default relative">
    {/* Colab-style slim top bar: + Code, + Text on left; runtime + ··· on right */}
    <header className="wb-pane-toolbar">
      {toolbarNavigation}
      <button type="button" className="canvas-open-button" disabled={disabled} onClick={() => add()}><Plus size={12} />Code</button>
      <button type="button" className="canvas-open-button" disabled={disabled} onClick={() => add('markdown')}><Plus size={12} />Text</button>
      {notebookActor && (
        <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono text-workbench-accent border border-border-subtle">
          <Bot size={10} /> @{notebookActor}
        </span>
      )}
      <div className="wb-toolbar-spacer" />
      {kernel && (
        <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-muted whitespace-nowrap" title={workspace?.path}>
          <span className="size-1.5 rounded-full bg-task-active" />
          <span>Python · {kernel.status}</span>
        </span>
      )}
      {dirty && (
        <button type="button" className="wb-icon-button text-task-active" aria-label="Save notebook" title="Save notebook" disabled={disabled} onClick={() => void save()}><Save size={13} /></button>
      )}
      <div ref={moreMenuRef} className="relative">
        <button
          type="button"
          className="wb-icon-button"
          aria-label="Notebook options"
          aria-expanded={moreOpen}
          title="Notebook options"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span className="text-xs leading-none tracking-widest">···</span>
        </button>
        {moreOpen && (
          <div className="absolute right-0 top-full mt-1 w-44 rounded-lg border border-border-default bg-surface-overlay p-1.5 text-xs shadow-xl z-30 space-y-1">
            <div className="px-2 py-1 text-[10.5px] text-fg-muted flex items-center justify-between border-b border-border-subtle">
              <span>{saving ? 'Saving…' : dirty ? 'Unsaved' : 'Saved'}</span>
              {kernel && <span>epoch {kernel.epoch}</span>}
            </div>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={disabled || !dirty} onClick={() => { setMoreOpen(false); void save(); }}><Save size={12} /> Save</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={disabled} onClick={() => { setMoreOpen(false); fileInputRef.current?.click(); }}><Upload size={12} /> Import .ipynb</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={cells.length === 0} onClick={() => { setMoreOpen(false); handleExportIpynb(); }}><Download size={12} /> Export .ipynb</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={!onOpenTab} onClick={() => { setMoreOpen(false); onOpenTab?.('synthesis'); }}><Sparkles size={12} /> Send to Synthesis</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={disabled || dirty} onClick={() => { setMoreOpen(false); void load(); }}><RefreshCw size={12} /> Refresh</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={disabled} onClick={() => { setMoreOpen(false); void reset(); }}><RotateCcw size={12} /> Reset runtime</button>
            <button type="button" className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-surface-2 text-left disabled:opacity-40" disabled={!running || !sessionId} onClick={async () => { setMoreOpen(false); if (!sessionId) return; try { const result = await daemonClient.interruptNotebookKernel(sessionId, notebookId); onShowToast?.(result.interrupted ? 'Worker interrupted.' : 'No running worker.'); } catch (reason) { setError(String(reason)); } }}><Square size={12} /> Interrupt</button>
          </div>
        )}
      </div>
    </header>
    {error && <div role="alert" className="p-2 text-xs text-task-failed bg-task-failed/10 border-b border-task-failed/20 flex items-center justify-between">
      <span className="truncate">{error}</span>
      {loadStatus === 'failed' && (
        <button type="button" className="canvas-open-button ml-2 shrink-0" onClick={() => void load()}>
          <RefreshCw size={11} /> Retry
        </button>
      )}
    </div>}
    <div className="wb-notebook-body flex-1 min-h-0 overflow-auto relative">
      {stagedNbCandidate && (
        <div className="p-3 border-b border-border-subtle">
          <RedlineDiffView
            title={stagedNbCandidate.title}
            actor={stagedNbCandidate.actor}
            beforeText={stagedNbCandidate.beforeText}
            afterText={stagedNbCandidate.afterText}
            onAccept={() => {
              const targetIdx = cells.findIndex((c) => c.id === stagedNbCandidate.resourceId);
              if (targetIdx < 0) {
                onShowToast?.('Target cell is no longer in this notebook — reject to dismiss staged diff.');
                return;
              }
              change(cells.map((c, idx) => (idx === targetIdx ? editNotebookCell(c, stagedNbCandidate.afterText) : c)));
              agentMutationStore.clearCandidate(stagedNbCandidate.id);
              onShowToast?.('Applied agent notebook diff.');
            }}
            onReject={() => agentMutationStore.clearCandidate(stagedNbCandidate.id)}
          />
        </div>
      )}
      {!sessionId ? (
        <p className="text-xs text-fg-muted p-4">Select a session to view notebook.</p>
      ) : loading ? (
        <p role="status" className="text-xs text-fg-muted p-4">Loading notebook…</p>
      ) : loadStatus === 'failed' ? (
        <div className="text-center p-6 space-y-2">
          <p className="text-xs text-task-failed font-medium">Notebook failed to load</p>
          <p className="text-[11px] text-fg-muted">Edits locked to prevent overwriting server state.</p>
          <button type="button" className="canvas-open-button mx-auto" onClick={() => void load()}>
            <RefreshCw size={12} /> Reload
          </button>
        </div>
      ) : cells.length === 0 ? (
        <div className="space-y-3 max-w-lg mx-auto py-6">
          <WorkbenchEmptyState title="Your notebook" description="Add code or a note. Results stay linked to the code and execution epoch." action={<button type="button" className="canvas-open-button" onClick={() => add()}><Plus size={12} />Add a code cell</button>} />
          {onAskAgent && (
            <div className="pt-1">
              <WorkflowStarters onPick={(prompt: string) => onAskAgent(prompt)} />
            </div>
          )}
        </div>
      ) : cells.map((cell, index) => <section key={cell.id} className="wb-notebook-cell group relative">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle/70 bg-surface-1/55 px-2.5 py-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-fg-subtle">Cell {index + 1}</span>
            <div className="inline-flex items-center rounded border border-border-subtle bg-surface-2 p-0.5" role="group" aria-label={`Cell ${index + 1} type`}>
              <button
                type="button"
                aria-pressed={cell.cell_type === 'code'}
                disabled={disabled}
                onClick={() => cell.cell_type !== 'code' && change(cells.map(item => item.id === cell.id ? editNotebookCell(item, item.source, 'code') : item))}
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition ${cell.cell_type === 'code' ? 'bg-surface-1 text-fg-editor shadow-xs' : 'text-fg-muted hover:text-fg-editor'}`}
              >
                Code
              </button>
              <button
                type="button"
                aria-pressed={cell.cell_type === 'markdown'}
                disabled={disabled}
                onClick={() => cell.cell_type !== 'markdown' && change(cells.map(item => item.id === cell.id ? editNotebookCell(item, item.source, 'markdown') : item))}
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition ${cell.cell_type === 'markdown' ? 'bg-surface-1 text-fg-editor shadow-xs' : 'text-fg-muted hover:text-fg-editor'}`}
              >
                Text
              </button>
            </div>
            {cell.wall_ms != null && <span className="wb-meta px-1 whitespace-nowrap">{cell.wall_ms}ms</span>}
          </div>
          <div className="flex flex-wrap items-center gap-0.5">
            {cell.cell_type === 'markdown' && <button type="button" className="canvas-icon" aria-label={`Edit text cell ${index + 1}`} disabled={disabled} onClick={() => setEditingMarkdownId(cell.id)}><Pencil size={12} /></button>}
          {onAskAgent && (
            <button
              type="button"
              className="canvas-icon"
              title="Check code & output with Agent"
              aria-label="Check cell and output"
              onClick={() => {
                const parts = [`Check notebook cell ${cell.id} in session ${key} (update in-place with \`notebook_upsert_cell\` if edits are needed):\n\`\`\`python\n${cell.source}\n\`\`\``];
                if (cell.stdout) parts.push(`Output (stdout):\n\`\`\`\n${cell.stdout}\n\`\`\``);
                if (cell.stderr) parts.push(`Error (stderr):\n\`\`\`\n${cell.stderr}\n\`\`\``);
                onAskAgent(parts.join('\n\n'));
              }}
            >
              <Sparkles size={12} />
            </button>
          )}
          {cell.cell_type === 'code' && cell.source.trim() && (
            <>
              <button
                type="button"
                className="canvas-icon"
                title="Promote cell to Method Recipe"
                aria-label="Promote cell to Method Recipe"
                onClick={async () => {
                  try {
                    await daemonClient.saveResearchRecipe({
                      id: crypto.randomUUID(),
                      name: `Notebook Cell ${index + 1} Recipe`,
                      description: `Promoted from Notebook ${notebookId || key}`,
                      command: `python3 - <<'EOF'\n${cell.source}\nEOF`,
                      environmentSpec: { pythonVersion: '3.11', requirements: [] },
                      inputs: [],
                      outputs: [],
                      createdAt: new Date().toISOString(),
                    });
                    onShowToast?.(`Promoted cell ${index + 1} to Methods Recipe.`);
                    if (onSwitchToMethods) onSwitchToMethods();
                    else onOpenTab?.('lab');
                  } catch (err) {
                    onShowToast?.(`Promote failed: ${String(err)}`);
                  }
                }}
              >
                <BookmarkPlus size={12} />
              </button>
              <button
                type="button"
                className="canvas-icon"
                title="Debug with @experiment-runner"
                aria-label="Delegate to @experiment-runner"
                onClick={() =>
                  navigate(
                    buildBossRoomRoute({
                      personaId: 'experiment-runner',
                      workspaceId: workspace?.id,
                      threadId: 'new',
                      prompt: `Debug and harden Notebook cell ${index + 1} (${cell.id}):\n\`\`\`python\n${cell.source}\n\`\`\`${cell.stderr ? `\nStderr:\n\`\`\`\n${cell.stderr}\n\`\`\`` : ''}`,
                    })
                  )
                }
              >
                <Bot size={12} />
              </button>
            </>
          )}
          <button type="button" className="canvas-icon" aria-label="Move cell up" disabled={disabled || index === 0} onClick={() => { const next = [...cells]; [next[index-1], next[index]] = [next[index], next[index-1]]; change(next); }}><ChevronUp size={12} /></button>
          <button type="button" className="canvas-icon" aria-label="Move cell down" disabled={disabled || index === cells.length-1} onClick={() => { const next = [...cells]; [next[index+1], next[index]] = [next[index], next[index+1]]; change(next); }}><ChevronDown size={12} /></button>
          <button type="button" className="canvas-icon" aria-label="Remove cell" disabled={disabled} onClick={() => change(cells.filter(item => item.id !== cell.id))}><Trash2 size={12} /></button>
          </div>
        </div>
        <div className="flex items-stretch">
          {/* Colab-style left gutter: circular Run button + [count] */}
          <div className="w-12 shrink-0 flex flex-col items-center pt-2.5 gap-1 select-none border-r border-border-subtle">
            {cell.cell_type === 'code' ? (
              <button
                type="button"
                aria-label={`Run cell ${index + 1}`}
                title="Run cell (Shift+Enter)"
                disabled={disabled || !workspace || !cell.source.trim()}
                onClick={() => requestRunCell(cell.id)}
                className="size-7 rounded-full flex items-center justify-center bg-surface-2 hover:bg-surface-3 text-fg-editor disabled:opacity-30 transition cursor-pointer"
              >
                <Play size={12} className="ml-0.5" />
              </button>
            ) : (
              <span className="text-[10px] font-mono text-fg-subtle pt-1">Tx</span>
            )}
            <span className="wb-notebook-count inline-flex items-center gap-0.5">
              {running === cell.id ? '…' : `[${cell.execution_count ?? ' '}]`}
              {isCellOutOfOrder(cells, index) && (
                <span title="Out-of-order execution detected relative to surrounding cells" className="text-task-blocked">
                  <AlertTriangle size={10} />
                </span>
              )}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            {cell.cell_type === 'markdown' ? (
              editingMarkdownId === cell.id ? (
                <div className="flex flex-col">
                  <div className="flex items-center justify-end px-2.5 py-1 border-b border-border-subtle">
                    <button type="button" className="canvas-open-button" onClick={() => setEditingMarkdownId(null)}>Done</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
                    <textarea autoFocus aria-label={`Cell ${index+1} source`} value={cell.source} disabled={disabled} spellCheck={false} rows={Math.max(4, Math.min(18, cell.source.split('\n').length))} onChange={event => change(cells.map(item => item.id === cell.id ? editNotebookCell(item, event.target.value) : item))} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setEditingMarkdownId(null); } }} className="w-full resize-y p-3 text-xs font-mono bg-transparent outline-none select-text" />
                    <div className="p-3 max-h-96 overflow-auto"><MarkdownViewer content={cell.source || '*Empty text cell*'} embedded /></div>
                  </div>
                </div>
              ) : (
                <div onDoubleClick={() => !disabled && setEditingMarkdownId(cell.id)} className="px-3 py-2.5 max-h-96 overflow-auto cursor-text" title="Double-click to edit">
                  <MarkdownViewer content={cell.source || '*Double-click to edit text*'} embedded />
                </div>
              )
            ) : (
              <>
                <textarea aria-label={`Cell ${index+1} source`} value={cell.source} disabled={disabled} spellCheck={false} rows={Math.max(2, Math.min(18, cell.source.split('\n').length))} onChange={event => change(cells.map(item => item.id === cell.id ? editNotebookCell(item, event.target.value) : item))} onKeyDown={event => { if ((event.shiftKey || event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); if (!disabled && workspace && cell.source.trim()) requestRunCell(cell.id); } else if (event.key === 'Tab') { event.preventDefault(); const el = event.currentTarget; const start = el.selectionStart; const end = el.selectionEnd; const next = `${cell.source.slice(0, start)}  ${cell.source.slice(end)}`; change(cells.map(item => item.id === cell.id ? editNotebookCell(item, next) : item)); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2; }); } }} className="w-full resize-y p-3 text-xs font-mono bg-transparent outline-none select-text" />
                {(cell.stdout || cell.stderr || cell.output_image) && <div className="border-t border-border-subtle bg-canvas-inset p-3 text-xs select-text space-y-2 relative group/out">
                  <button type="button" onClick={() => change(cells.map(item => item.id === cell.id ? { ...item, stdout: null, stderr: null, output_image: null, execution_count: null, wall_ms: null } : item))} className="absolute top-2 right-2 min-h-6 px-2 py-0.5 rounded text-[10px] text-fg-muted hover:text-fg-editor hover:bg-surface-3 opacity-65 group-hover/out:opacity-100 focus-visible:opacity-100 transition-opacity" aria-label={`Clear output of cell ${index + 1}`} title="Clear output">Clear</button>
                  {cell.stdout && <pre className="whitespace-pre-wrap break-words">{cell.stdout}</pre>}{cell.stderr && <pre className="text-task-failed whitespace-pre-wrap break-words">{cell.stderr}</pre>}
                  {cell.output_image && <img src={cell.output_image} alt={`Output of cell ${index+1}`} className="max-h-96 max-w-full object-contain" />}
                  {cell.epoch !== kernel?.epoch && <p className="text-fg-muted">Output belongs to a previous worker epoch.</p>}
                </div>}
              </>
            )}
          </div>
        </div>
      </section>)}
    </div>
    {preview && <div className="absolute inset-0 z-40 bg-canvas/95 p-5 overflow-auto" role="dialog" aria-modal="true" aria-label="Review notebook execution" onKeyDown={e => { if (e.key === 'Escape') setPreviewCellId(null); }}>
      <h3 className="text-sm font-medium mb-2">Trust Python execution in this workspace?</h3><p className="text-xs text-fg-muted mb-3 break-all">Workspace: {workspace?.name} · {workspace?.path}</p>
      <pre className="rounded border border-border-default bg-surface-1 p-3 text-xs whitespace-pre-wrap select-text">{preview.source}</pre>
      <p className="text-[11px] text-fg-muted my-2">Once trusted for this session, Shift+Enter runs cells directly without prompting again.</p>
      <div className="flex gap-2"><button type="button" className="canvas-open-button" onClick={() => setPreviewCellId(null)}>Cancel</button><button type="button" autoFocus className="canvas-open-button" onClick={() => void run()}>Trust &amp; Run</button></div>
    </div>}
    <input ref={fileInputRef} type="file" accept=".ipynb,application/json" className="hidden" onChange={handleImportIpynb} />
  </div>;
};
export const NotebookWorkspacePane = NotebookWorkbenchPane;
