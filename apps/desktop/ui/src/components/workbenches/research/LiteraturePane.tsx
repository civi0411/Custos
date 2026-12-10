import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, RefreshCw, Search, ExternalLink, Copy, MessageSquare, Bookmark, GitCompare, PanelLeftClose, PanelLeft, X, Upload, Sparkles, FileSearch } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import { JobActionButton } from '@/components/common';
import { SpatialPinPopover } from '@/components/common/SpatialPinPopover';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import type { SourceRecord, PassageAnchor } from '@/types/research';
import type { OrcaTabId } from '../OrcaTabbedContainer';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import {
  extractDeterministicClaimCandidates,
  importSourceFromFile,
  parseMarkdownSections,
  resolveSourceHref,
  type DeterministicClaimCandidate,
} from './sourceImportHelpers';

interface LiteraturePaneProps {
  sessionId?: string;
  initialSourceId?: string;
  onShowToast?: (message: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

const digestText = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), byte => byte.toString(16).padStart(2, '0')).join('');

export function LiteraturePane({ sessionId, initialSourceId, onShowToast, onAskAgent, onOpenTab }: LiteraturePaneProps) {
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [selectedId, setSelectedId] = useState(initialSourceId || '');
  useEffect(() => {
    if (initialSourceId) setSelectedId(initialSourceId);
  }, [initialSourceId]);
  const { isInspectorOpen } = useAppContext();
  const { showList, toggleList } = useMasterListVisibility(isInspectorOpen);
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [anchorError, setAnchorError] = useState<string | null>(null);
  const [anchorRetryCount, setAnchorRetryCount] = useState(0);
  const [anchors, setAnchors] = useState<PassageAnchor[]>([]);
  const [anchorLoading, setAnchorLoading] = useState(false);
  const [selection, setSelection] = useState('');
  const [savingPassage, setSavingPassage] = useState(false);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [lookupId, setLookupId] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', doi: '', authors: '', year: String(new Date().getFullYear()), abstract: '', fullText: '' });
  const [pinAnchor, setPinAnchor] = useState<{ top: number; left: number; quote: string; sectionLabel?: string } | null>(null);
  const [extractedCandidates, setExtractedCandidates] = useState<DeterministicClaimCandidate[]>([]);
  const [savingCandidateId, setSavingCandidateId] = useState<string | null>(null);
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const loadEpoch = useRef(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const activeSource = sources.find(source => source.id === selectedId);
  const load = useCallback(async () => {
    const epoch = ++loadEpoch.current;
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await daemonClient.listResearchSources();
      if (epoch !== loadEpoch.current) return;
      setSources(loaded);
      setSelectedId(previous => loaded.some(item => item.id === previous) ? previous : loaded[0]?.id || '');
      setError(null);
    } catch (reason) { if (epoch === loadEpoch.current) setLoadError(String(reason)); }
    finally { if (epoch === loadEpoch.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); return () => { loadEpoch.current++; }; }, [load]);
  useAgentSurfaceSync(() => {
    void load();
    setAnchorRetryCount(c => c + 1);
  });
  useEffect(() => {
    let cancelled = false;
    setSelection(''); setPinAnchor(null); setExtractedCandidates([]); setAnchors([]); setAnchorError(null);
    if (!selectedId) { setAnchorLoading(false); return; }
    setAnchorLoading(true);
    daemonClient.listResearchAnchors(selectedId).then(records => { if (!cancelled) setAnchors(records); })
      .catch(reason => { if (!cancelled) setAnchorError(String(reason)); })
      .finally(() => { if (!cancelled) setAnchorLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, anchorRetryCount]);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (adding && !element.open) element.showModal();
    else if (!adding && element.open) element.close();
  }, [adding]);

  const readerText = activeSource?.fullText || activeSource?.abstractText || '';
  const parsedSections = useMemo(
    () => (activeSource?.fullText ? parseMarkdownSections(activeSource.fullText) : []),
    [activeSource?.fullText],
  );

  const captureSelectionPin = (sectionLabel: string) => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() || '';
    if (text.length <= 5 || !readerText.includes(text)) {
      setSelection('');
      setPinAnchor(null);
      return;
    }
    setSelection(text);
    if (sel && sel.rangeCount > 0) {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setPinAnchor({ top: rect.bottom + 8, left: rect.left, quote: text, sectionLabel });
    }
  };

  const savePassage = async () => {
    const source = activeSource, text = selection;
    if (!source || !readerText || !text || savingPassage) return;
    const start = readerText.indexOf(text);
    if (start < 0 || readerText.indexOf(text, start + 1) >= 0) { setError('Select a unique excerpt so its exact location can be recorded.'); return; }
    setSavingPassage(true);
    try {
      await daemonClient.saveResearchAnchor({ id: crypto.randomUUID(), sourceId: source.id, sourceTitle: source.title,
        sectionTitle: source.fullText ? 'Full Text' : 'Abstract', startOffset: start, endOffset: start + text.length, exactText: text, passageHash: await digestText(text) });
      const saved = await daemonClient.listResearchAnchors(source.id);
      if (selectedRef.current === source.id) { setAnchors(saved); setSelection(''); setPinAnchor(null); }
      onShowToast?.('Passage saved with its source and text digest.');
      setError(null);
    } catch (reason) { setError(String(reason)); }
    finally { setSavingPassage(false); }
  };

  const openAddDialog = () => {
    setFormError(null);
    setImportNotice(null);
    setAdding(true);
  };

  const fetchMetadata = async () => {
    const identifier = lookupId.trim();
    if (!identifier || lookingUp) return;
    setLookingUp(true);
    setFormError(null);
    setImportNotice(null);
    try {
      const res = await daemonClient.research.lookupResearchSource(identifier);
      setForm(prev => ({
        title: res.title || prev.title,
        authors: Array.isArray(res.authors) ? res.authors.join(', ') : prev.authors,
        year: res.year && Number.isFinite(res.year) ? String(res.year) : prev.year,
        doi: res.doi || res.url || identifier,
        abstract: res.abstract_text || '',
        fullText: prev.fullText,
      }));
      const msg = 'Fetched paper metadata — review and click Save';
      setImportNotice(msg);
      onShowToast?.(msg);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLookingUp(false);
    }
  };

  const handleFileImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importingFile) return;
    setImportingFile(true);
    setFormError(null);
    setImportNotice(null);
    try {
      const imported = await importSourceFromFile(file);
      setForm(prev => ({
        title: imported.title || prev.title,
        authors: imported.authors ?? prev.authors,
        year: imported.year ?? prev.year,
        doi: imported.doi ?? prev.doi,
        abstract: imported.abstract || prev.abstract,
        fullText: imported.fullText || prev.fullText,
      }));
      const msg = imported.notice || `Imported "${file.name}" — review and click Save`;
      setImportNotice(msg);
      onShowToast?.(msg);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setImportingFile(false);
    }
  };

  const createSource = async (event: React.FormEvent) => {
    event.preventDefault();
    const year = Number(form.year);
    if (!form.title.trim() || !Number.isInteger(year) || year < 1000 || year > new Date().getFullYear() + 1) { setFormError('Enter a title and valid publication year.'); return; }
    if (saving) return;
    setSaving(true); setFormError(null);
    try {
      const source: SourceRecord = { id: crypto.randomUUID(), sourceType: 'paper', title: form.title.trim(), doi: form.doi.trim() || undefined,
        authors: form.authors.split(',').map(author => author.trim()).filter(Boolean), year,
        contentHash: await digestText(form.title.trim() + '\n' + (form.fullText.trim() || form.abstract.trim())), verified: false,
        abstractText: form.abstract.trim() || undefined, fullText: form.fullText.trim() || undefined, createdAt: Date.now() };
      await daemonClient.saveResearchSource(source);
      await load();
      setSelectedId(source.id);
      setAdding(false);
      setLookupId('');
      setImportNotice(null);
      setForm({ title: '', doi: '', authors: '', year: String(new Date().getFullYear()), abstract: '', fullText: '' });
      onShowToast?.('Source added.');
    } catch (reason) { setFormError(String(reason)); }
    finally { setSaving(false); }
  };
  const filtered = sources.filter(source => (source.title + ' ' + (source.authors || []).join(' ') + ' ' + (source.doi || '')).toLowerCase().includes(query.toLowerCase()));
  const field = (name: keyof typeof form, value: string) => setForm(previous => ({ ...previous, [name]: value }));
  const openSourceMenu = (x: number, y: number, source: SourceRecord, trigger: HTMLElement) => {
    contextMenuService.open(x, y, [
      { id: 'view-source', label: 'View Source', execute: () => setSelectedId(source.id) },
      {
        id: 'copy-source-reference', label: source.doi ? 'Copy DOI' : 'Copy Source ID', separatorBefore: true,
        execute: async () => {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
          await navigator.clipboard.writeText(source.doi || source.id);
        },
      },
    ], source, trigger);
  };

  return <WorkbenchPane toolbar={<>
    <button type="button" className="wb-icon-button" aria-label={showList ? 'Hide source list' : 'Show source list'} title={showList ? 'Hide source list' : 'Show source list'} onClick={toggleList}>{showList ? <PanelLeftClose size={14} /> : <PanelLeft size={14} />}</button>
    <span className="wb-meta">{sources.length} sources</span>
    <div className="wb-toolbar-spacer" />
    <button type="button" className="wb-icon-button" aria-label="Refresh sources" title="Refresh" disabled={loading} onClick={() => void load()}><RefreshCw size={14} /></button>
    <button type="button" className="canvas-open-button" onClick={openAddDialog}><Plus size={12} />Add source</button>
  </>}>
    <WorkbenchError message={error || (sources.length ? loadError : null)} onRetry={() => void load()} />
    <div className="wb-split flex flex-1 min-h-0">
      {showList && <aside className="wb-master wb-source-list flex min-h-0 flex-col border-r border-border-subtle">
        <label className="wb-search"><Search size={13} aria-hidden="true" /><input aria-label="Search research sources" placeholder="Find a source…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <div className="flex-1 overflow-auto" role="list" aria-label="Research sources">
          {loading && !sources.length ? <WorkbenchEmptyState title="Loading sources…" busy /> : !loadError && !filtered.length ? <WorkbenchEmptyState title={query ? 'No matching sources' : 'No sources yet'} description={query ? 'Try another title, author or DOI.' : 'Add a paper and its stored abstract to begin.'} /> : filtered.map(source => <div role="listitem" key={source.id} className={'wb-source-row ' + (selectedId === source.id ? 'is-selected' : '')} onContextMenu={event => {
            if ((event.target as HTMLElement).closest('input[type="checkbox"]')) return;
            event.preventDefault(); event.stopPropagation();
            const trigger = event.currentTarget.querySelector('button') || event.currentTarget;
            openSourceMenu(event.clientX, event.clientY, source, trigger as HTMLElement);
          }}>
            <input type="checkbox" aria-label={'Select ' + source.title + ' for comparison'} checked={checked.has(source.id)} onChange={event => setChecked(previous => { const next = new Set(previous); if (event.target.checked) next.add(source.id); else next.delete(source.id); return next; })} />
            <button type="button" aria-current={selectedId === source.id ? 'true' : undefined} onClick={() => setSelectedId(source.id)} onKeyDown={event => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                openSourceMenu(rect.left, rect.bottom, source, event.currentTarget);
              }
            }}>
              <span className="line-clamp-2">{source.title}</span>
              <small>{source.authors?.join(', ') || source.sourceType}{source.year ? ' · ' + source.year : ''}</small>
            </button>
          </div>)}
        </div>
        {checked.size >= 2 && <div className="wb-context-line">
          <JobActionButton jobId="research__compare" label={'Compare ' + checked.size + ' sources'} icon={GitCompare}
            getInputs={() => ({ sources: Array.from(checked).filter(id => sources.some(source => source.id === id)), comparison_criteria: 'Methods, datasets, findings, limitations and reproducibility' })}
            sessionId={sessionId} sourceTabId="literature" onNavigate={onOpenTab} onShowToast={onShowToast} variant="toolbar" size="sm" />
        </div>}
      </aside>}
      <main className="min-h-0 min-w-0 flex-1 overflow-auto">
        {activeSource ? <article className="wb-document select-text">
          <div className="wb-document-actions">
            {activeSource.doi && <a className="canvas-open-button" href={resolveSourceHref(activeSource.doi)} target="_blank" rel="noreferrer"><ExternalLink size={12} />Open source</a>}
            <JobActionButton jobId="research__source_qa" label="Ask about source" icon={MessageSquare}
              getInputs={() => ({ source_locator: activeSource.doi || activeSource.id, question: 'Analyze the claims, methodology, evidence and limitations in "' + activeSource.title + '"' })}
              sessionId={sessionId} sourceTabId="literature" onNavigate={onOpenTab} onShowToast={onShowToast} variant="toolbar" />
            {onAskAgent && (
              <button
                type="button"
                className="canvas-open-button"
                title="Send full source context to Research Agent to propose & verify structured claims"
                onClick={() =>
                  onAskAgent(
                    `Extract key empirical claims from source "${activeSource.title}" (source_id: ${activeSource.id}${activeSource.doi ? `, DOI: ${activeSource.doi}` : ''}) and save them to Findings using \`research_propose_claim\` + \`research_verify_claim\`.`
                  )
                }
              >
                <Sparkles size={12} /> Ask Agent: Extract Claims
              </button>
            )}
            {readerText && (
              <button
                type="button"
                className="canvas-open-button"
                title="Locally scan stored source text for quantitative statements and inline DOIs"
                onClick={() => {
                  const found = extractDeterministicClaimCandidates(readerText);
                  setExtractedCandidates(found);
                  if (found.length === 0) onShowToast?.('No quantitative claims or inline DOIs matched in stored text.');
                }}
              >
                <FileSearch size={12} /> Scan Text for DOIs/Claims
              </button>
            )}
          </div>
          {extractedCandidates.length > 0 && (
            <section className="my-2 rounded-lg border border-border-muted bg-surface-1 p-2.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-fg-editor">{extractedCandidates.length} Extracted Candidate(s)</span>
                <button type="button" className="wb-icon-button" aria-label="Close extracted candidates" onClick={() => setExtractedCandidates([])}><X size={12} /></button>
              </div>
              {extractedCandidates.map((cand) => (
                <div key={cand.id} className="flex items-start justify-between gap-2 rounded border border-border-subtle bg-canvas px-2 py-1.5">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[11px] text-fg-editor leading-snug">{cand.statement}</p>
                    {cand.citedDois.length > 0 && (
                      <p className="font-mono text-[10px] text-fg-subtle">DOI: {cand.citedDois.join(', ')}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={savingCandidateId === cand.id}
                    className="canvas-open-button shrink-0"
                    onClick={async () => {
                      setSavingCandidateId(cand.id);
                      try {
                        await daemonClient.saveResearchClaim({
                          id: crypto.randomUUID(),
                          statement: cand.statement,
                          level: activeSource.doi ? 'L1_CITED' : 'L0_UNGROUNDED',
                          confidenceScore: cand.hasQuantitativeSignal ? 0.65 : 0.5,
                          invariants: ['INV-CLAIM-ACCURACY'],
                          evidenceLinks: [],
                          createdAt: Date.now(),
                        });
                        setExtractedCandidates((prev) => prev.filter((item) => item.id !== cand.id));
                        onShowToast?.('Saved candidate claim to Findings.');
                      } catch (err) {
                        onShowToast?.(`Could not save claim: ${String(err)}`);
                      } finally {
                        setSavingCandidateId(null);
                      }
                    }}
                  >
                    {savingCandidateId === cand.id ? 'Saving…' : 'Save Claim'}
                  </button>
                </div>
              ))}
            </section>
          )}
          <h1>{activeSource.title}</h1>
          <p className="wb-document-byline">{activeSource.authors?.join(', ') || 'Authors not recorded'}{activeSource.year ? ' · ' + activeSource.year : ''}</p>
          <details className="wb-disclosure">
            <summary>Source record</summary>
            <dl className="wb-property-list">
              <dt>Type</dt><dd>{activeSource.sourceType}</dd>
              <dt>DOI</dt><dd>{activeSource.doi || 'Not recorded'}</dd>
              <dt>Content digest</dt><dd className="break-all font-mono">{activeSource.contentHash || 'Not recorded'}{activeSource.contentHash && <button className="wb-icon-button" type="button" aria-label="Copy source digest" onClick={() => { void navigator.clipboard.writeText(activeSource.contentHash).catch(reason => setError(String(reason))); }}><Copy size={12} /></button>}</dd>
              <dt>Record status</dt><dd>{activeSource.verified ? 'Marked verified in source ledger' : 'Not verified'}</dd>
            </dl>
          </details>
          <section>
            <h2>{activeSource.fullText ? 'Abstract & Stored Full Text' : 'Abstract'}</h2>
            <p className="wb-meta">Stored text · select any excerpt to ask Split, @paper-analyst, pin, or save its offset</p>
            <div
              className="wb-reader-text space-y-3"
              onMouseUp={() => captureSelectionPin(activeSource.fullText ? 'Full Text' : 'Abstract')}
              onKeyUp={() => captureSelectionPin(activeSource.fullText ? 'Full Text' : 'Abstract')}
            >
              {parsedSections.length > 0 ? (
                parsedSections.map((sec) => (
                  <div key={sec.id} className="space-y-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{sec.heading}</h3>
                    <div className="whitespace-pre-wrap">{sec.body}</div>
                  </div>
                ))
              ) : activeSource.abstractText ? (
                activeSource.abstractText
              ) : (
                <p className="wb-meta">No abstract is stored for this source. Open the original to read its full text.</p>
              )}
            </div>
            {selection && <div className="wb-passage-selection">
              <blockquote>{selection}</blockquote>
              <div className="flex gap-2"><button type="button" className="canvas-open-button" disabled={savingPassage} onClick={() => void savePassage()}><Bookmark size={12} />{savingPassage ? 'Saving…' : 'Save passage'}</button><button type="button" className="wb-icon-button" aria-label="Dismiss passage selection" onClick={() => { setSelection(''); setPinAnchor(null); }}><X size={13} /></button></div>
            </div>}
            <SpatialPinPopover
              anchor={pinAnchor}
              contextBase={{
                workbench: 'research',
                sourceTitle: activeSource.title,
                resourceId: activeSource.id,
                targetTab: 'literature',
              }}
              onAskSplit={(draft) => onAskAgent?.(draft)}
              onDelegateBot={(draft) =>
                navigate(buildBossRoomRoute({ personaId: 'paper-analyst', threadId: 'new', prompt: draft }))
              }
              extraAction={{
                label: 'Save Claim',
                onClick: (ctx) => {
                  void daemonClient
                    .saveResearchClaim({
                      id: crypto.randomUUID(),
                      statement: ctx.quote,
                      level: activeSource.doi ? 'L1_CITED' : 'L0_UNGROUNDED',
                      confidenceScore: 0.65,
                      invariants: ['INV-CLAIM-ACCURACY'],
                      evidenceLinks: [],
                      createdAt: Date.now(),
                    })
                    .then(() => onShowToast?.('Saved excerpt as Research Claim in Findings.'))
                    .catch((err) => onShowToast?.(`Could not save claim: ${String(err)}`));
                },
              }}
              onShowToast={onShowToast}
              onClose={() => setPinAnchor(null)}
            />
          </section>
          <section>
            <h2>Saved passages <span className="wb-meta">{anchors.length}</span></h2>
            {anchorLoading ? <p role="status">Loading passages…</p> : anchorError ? <p role="alert" className="wb-meta">Could not load saved passages: {anchorError} <button type="button" className="underline" onClick={() => setAnchorRetryCount(count => count + 1)}>Retry</button></p> : !anchors.length ? <p className="wb-meta">Select a unique excerpt above to keep a source reference.</p> : anchors.map(anchor => <blockquote key={anchor.id} className="wb-passage"><p>{anchor.exactText}</p><footer>{anchor.sectionTitle || 'Source'} · offsets {anchor.startOffset}–{anchor.endOffset}</footer></blockquote>)}
          </section>
        </article> : loadError && !sources.length ? <WorkbenchEmptyState title="Sources could not be loaded" description={loadError} action={<button type="button" className="canvas-open-button" onClick={() => void load()}>Retry</button>} /> : <HumanAgentGuide
          stage="Research · Step 1 · Source Corpus"
          title="Literature & Citation Anchors"
          summary="Build a verifiable paper corpus with SHA-256 content digests and exact character-offset passage anchors."
          humanRole="Click 'Add source' to store a paper & abstract, highlight any unique excerpt to anchor a passage, or check 2+ papers to Compare."
          agentRole="Ask the Research Agent in Chat to search papers and save grounded sources — new sources and anchored passages appear here live."
          askAgentLabel="Ask Agent to Find Papers"
          askAgentPrompt="Search relevant academic literature for our current research question and save key papers with abstracts into Literature."
          onAskAgent={onAskAgent}
          primaryAction={<button type="button" className="canvas-open-button" onClick={openAddDialog}><Plus size={12} />Add source</button>}
        />}
      </main>
    </div>
    <dialog ref={dialog} className="wb-dialog" onCancel={event => { if (saving) event.preventDefault(); else setAdding(false); }} onClose={() => setAdding(false)} aria-labelledby={formId + '-heading'}>
      <form onSubmit={event => void createSource(event)}>
        <header><h2 id={formId + '-heading'}>Add a source</h2><button type="button" className="wb-icon-button" aria-label="Close add source" disabled={saving} onClick={() => setAdding(false)}><X size={15} /></button></header>
        <WorkbenchError message={formError} />
        <div className="wb-form-fields">
          <div className="rounded-lg border border-border-default bg-surface-1 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">Quick Import</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,.tex,.bib"
                className="hidden"
                onChange={event => void handleFileImport(event)}
              />
              <button
                type="button"
                className="canvas-open-button"
                disabled={importingFile || lookingUp || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} className="shrink-0" />
                <span>{importingFile ? 'Importing…' : 'Import File'}</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={lookupId}
                onChange={event => setLookupId(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void fetchMetadata();
                  }
                }}
                placeholder="Paste DOI (10.1038/...) or arXiv ID / URL (2305.14314)"
                aria-label="DOI or arXiv identifier"
                className="flex-1 min-w-0 text-xs font-mono"
              />
              <button
                type="button"
                className="canvas-open-button shrink-0"
                disabled={!lookupId.trim() || lookingUp || saving}
                onClick={() => void fetchMetadata()}
              >
                <Sparkles size={12} className="shrink-0" />
                <span>{lookingUp ? 'Fetching…' : 'Fetch Metadata'}</span>
              </button>
            </div>
            <p className="text-[11px] text-fg-muted">
              Look up Crossref / arXiv metadata in 1 click, or import a local <code className="font-mono">.pdf</code>, <code className="font-mono">.md</code>, <code className="font-mono">.txt</code>, <code className="font-mono">.tex</code>, or <code className="font-mono">.bib</code> file.
            </p>
            {importNotice && (
              <p role="status" className="rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-[11px] text-fg-editor">
                {importNotice}
              </p>
            )}
          </div>
          <label>Title<input required value={form.title} onChange={event => field('title', event.target.value)} /></label>
          <div className="wb-form-row"><label>DOI / Locator<input value={form.doi} onChange={event => field('doi', event.target.value)} placeholder="Optional" /></label><label>Year<input type="number" min="1000" max={new Date().getFullYear() + 1} required value={form.year} onChange={event => field('year', event.target.value)} /></label></div>
          <label>Authors<input value={form.authors} onChange={event => field('authors', event.target.value)} placeholder="Separated by commas" /></label>
          <label>Abstract / Stored Text<textarea rows={6} value={form.abstract} onChange={event => field('abstract', event.target.value)} placeholder="Paste or import the source text you want to read and cite" /></label>
        </div>
        <footer><button type="button" className="canvas-open-button" disabled={saving} onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="canvas-open-button" disabled={saving || !form.title.trim()}>{saving ? 'Saving…' : 'Save'}</button></footer>
      </form>
    </dialog>
  </WorkbenchPane>;
}
export default LiteraturePane;
