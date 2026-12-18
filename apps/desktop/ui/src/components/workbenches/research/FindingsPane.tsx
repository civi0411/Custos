import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Lock,
  FileCheck,
  MoreVertical,
  Code,
  Download,
  Plus,
  Search,
  PanelLeftClose,
  PanelLeft,
  X,
} from 'lucide-react';
import type { ReviewerRecord } from '@/types/domain';
import type { ResearchClaim, ClaimGroundingLevel } from '@/types/research';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { SpatialPinPopover } from '@/components/common/SpatialPinPopover';
import { ActiveClaimDetailCard } from './ActiveClaimDetailCard';
import { TraceabilityReviewerCard } from './TraceabilityReviewerCard';

export interface FindingsPaneProps {
  sessionId?: string;
  initialClaimId?: string;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
}

export const FindingsPane: React.FC<FindingsPaneProps> = ({
  sessionId: _sessionId,
  initialClaimId,
  onShowToast,
  onAskAgent,
  onOpenTab,
}) => {
  const [claims, setClaims] = useState<ResearchClaim[]>([]);
  const [selectedClaimId, setSelectedClaimId] = useState<string>(initialClaimId || '');
  useEffect(() => {
    if (initialClaimId) setSelectedClaimId(initialClaimId);
  }, [initialClaimId]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showSecondaryMenu, setShowSecondaryMenu] = useState<boolean>(false);
  const { isInspectorOpen } = useAppContext();
  const { showList: isSidebarOpen, toggleList: toggleSidebarList } = useMasterListVisibility(isInspectorOpen);
  const [validating, setValidating] = useState<boolean>(false);
  const [copiedProof, setCopiedProof] = useState<boolean>(false);

  // New claim modal state
  const [isNewClaimOpen, setIsNewClaimOpen] = useState(false);
  const [newStatement, setNewStatement] = useState('');
  const [reviewClaim, setReviewClaim] = useState<ResearchClaim | null>(null);
  const [reviews, setReviews] = useState<ReviewerRecord[]>([]);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [pinAnchor, setPinAnchor] = useState<{ top: number; left: number; quote: string; sectionLabel?: string } | null>(null);
  const secondaryMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    setPinAnchor(null);
  }, [selectedClaimId]);

  useEffect(() => {
    if (!showSecondaryMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (secondaryMenuRef.current && !secondaryMenuRef.current.contains(e.target as Node)) {
        setShowSecondaryMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSecondaryMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSecondaryMenu]);

  const loadClaims = () => {
    setLoading(true);
    setLoadError(null);
    daemonClient
      .listResearchClaims()
      .then((loaded) => {
        setClaims(loaded || []);
        if (loaded && loaded.length > 0 && !selectedClaimId) {
          setSelectedClaimId(loaded[0].id);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadClaims();
  }, []);
  useAgentSurfaceSync(loadClaims);

  const activeClaim = claims.find((c) => c.id === selectedClaimId) ?? claims[0];

  const handleValidateClaim = async () => {
    if (!activeClaim || validating) return;
    setReviewClaim(activeClaim); setReviews([]); setReviewError(null); setValidating(true);
    try { setReviews(await daemonClient.listReviews({ target_id: activeClaim.id })); }
    catch (error) { setReviewError(String(error)); }
    finally { setValidating(false); }
  };

  const handleCreateClaim = async () => {
    if (!newStatement.trim()) return;
    try {
      const id = crypto.randomUUID();
      const claim: ResearchClaim = {
        id,
        statement: newStatement.trim(),
        level: 'L0_UNGROUNDED',
        confidenceScore: 0,
        invariants: [],
        evidenceLinks: [],
        createdAt: Date.now(),
      };
      await daemonClient.saveResearchClaim(claim);
      onShowToast?.('New research claim logged.');
      setIsNewClaimOpen(false);
      setNewStatement('');
      loadClaims();
      setSelectedClaimId(id);
    } catch (err: any) {
      onShowToast?.(`Failed to save claim: ${err?.message || err}`);
    }
  };

  const renderLevelBadge = (level: ClaimGroundingLevel) => {
    switch (level) {
      case 'L3_SEALED':
        return (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-research/10 text-research border border-research/20 font-mono text-[10px] font-semibold">
            <Lock size={10} /> Sealed record
          </span>
        );
      case 'L2_VERIFIED':
        return (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-task-active/10 text-task-active border border-task-active/20 font-mono text-[10px] font-semibold">
            <CheckCircle2 size={10} /> Verified record
          </span>
        );
      case 'L1_CITED':
        return (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-task-blocked/10 text-task-blocked border border-task-blocked/20 font-mono text-[10px] font-semibold">
            <FileCheck size={10} /> L1 CITED
          </span>
        );
      default:
        return (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-task-failed/10 text-task-failed border border-task-failed/20 font-mono text-[10px] font-semibold">
            <AlertCircle size={10} /> L0 UNGROUNDED
          </span>
        );
    }
  };

  const handleHandoff = () => {
    setShowSecondaryMenu(false);
    if (!activeClaim || !onOpenTab) return;
    onOpenTab('synthesis', `custos://synthesis?claim=${encodeURIComponent(activeClaim.id)}`, 'Synthesis');
  };

  const handleExport = () => {
    setShowSecondaryMenu(false);
    const data = JSON.stringify(claims, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'research-findings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onShowToast?.('Exported claims to research-findings.json');
  };

  const handleCopyProof = (uri: string) => {
    void navigator.clipboard.writeText(uri);
    setCopiedProof(true);
    setTimeout(() => setCopiedProof(false), 2000);
    onShowToast?.('Proof URI copied.');
  };

  const filteredClaims = claims.filter((c) =>
    c.statement.toLowerCase().includes(searchQuery.toLowerCase())
  );

  useEffect(() => {
    if (!reviewClaim && !isNewClaimOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (isNewClaimOpen) setIsNewClaimOpen(false);
      else if (reviewClaim) setReviewClaim(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reviewClaim, isNewClaimOpen]);

  return (
    <div className="flex h-full w-full flex-col bg-[var(--color-canvas)] text-[var(--color-editor-fg)] overflow-hidden font-sans">
      {reviewClaim && createPortal(<div className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay-backdrop p-6" role="dialog" aria-modal="true" aria-label="Claim review records">
        <section className="w-full max-w-xl max-h-[80vh] overflow-auto rounded-xl border border-border-default bg-canvas p-4 space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Claim review records</h2><button type="button" autoFocus aria-label="Close reviews" className="canvas-icon" onClick={() => setReviewClaim(null)}><X size={16} /></button></div>
          <p className="text-xs text-fg-muted">{reviewClaim.statement}</p>
          {validating ? <p role="status" className="text-xs">Loading records…</p> : reviewError ? <p role="alert" className="text-xs text-task-failed">{reviewError}</p> : reviews.length === 0 ? <p className="text-xs text-fg-muted">No review records attached.</p> : reviews.map(review => <article key={review.id} className="rounded border border-border-default p-3 text-xs space-y-2">
            <div className="flex justify-between gap-2"><strong>{review.reviewer}</strong><span>{review.status} · {review.is_fresh ? 'Current' : 'Stale'}</span></div>
            <p>{review.evidence_summary}</p><p className="text-fg-muted">{review.method} · {review.id}</p>
            {review.evidence_digest && <code className="block break-all text-[11px]">{review.evidence_digest}</code>}
          </article>)}
        </section>
      </div>, document.body)}
      {/* ── Single 36px Pane Header (toggle + Add Claim always accessible) ── */}
      <div className="pane-bar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3 bg-canvas-subtle text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={toggleSidebarList}
            className="wb-icon-button shrink-0"
            title={isSidebarOpen ? 'Hide claims list' : 'Show claims list'}
            aria-label={isSidebarOpen ? 'Hide claims list' : 'Show claims list'}
          >
            {isSidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeft size={14} />}
          </button>
          <ShieldCheck className="h-3.5 w-3.5 text-workbench-accent shrink-0" />
          <span className="wb-meta shrink-0">{claims.length} claims</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onAskAgent && claims.some((c) => c.level === 'L0_UNGROUNDED') && (
            <button
              type="button"
              onClick={() => {
                const l0Count = claims.filter((c) => c.level === 'L0_UNGROUNDED').length;
                onAskAgent(
                  `Inspect the ${l0Count} ungrounded (L0) research claim(s) and bind verified source passages or experiment runs to upgrade their grounding level.`,
                );
              }}
              className="inline-flex items-center gap-1 rounded-md border border-task-blocked/35 bg-task-blocked/10 px-2 py-1 text-[11px] font-medium text-task-blocked hover:bg-task-blocked/20 transition cursor-pointer"
              title="Ask Research Agent to ground L0 claims with sources"
            >
              <span>Ground {claims.filter((c) => c.level === 'L0_UNGROUNDED').length} L0</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsNewClaimOpen(true)}
            className="inline-flex items-center gap-1 rounded-md bg-workbench-accent px-2.5 py-1 text-[11px] font-semibold text-on-accent hover:opacity-90 transition"
            title="Add new claim"
          >
            <Plus className="h-3 w-3" />
            <span>New claim</span>
          </button>
          <button
            type="button"
            onClick={handleValidateClaim}
            disabled={validating || !activeClaim}
            title="Inspect saved reviews for this claim"
            className="flex items-center gap-1 rounded-md border border-task-active/30 bg-task-active/10 px-2.5 py-1 text-[11px] font-medium text-task-active hover:bg-task-active/20 transition disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{validating ? 'Loading…' : 'Reviews'}</span>
          </button>

          {/* Secondary Actions in ··· Menu */}
          <div className="relative" ref={secondaryMenuRef}>
            <button
              type="button"
              onClick={() => setShowSecondaryMenu(prev => !prev)}
              aria-label="More actions"
              aria-expanded={showSecondaryMenu}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-border-default)] hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] transition"
              title="More actions"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>

            {showSecondaryMenu && (
              <div
                className="absolute right-0 top-8 z-50 w-44 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] py-1 shadow-2xl text-xs"
              >
                <button
                  type="button"
                  disabled={!activeClaim || !onOpenTab}
                  onClick={() => { setShowSecondaryMenu(false); handleHandoff(); }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-task-active hover:bg-[var(--color-surface-2)] disabled:opacity-45"
                >
                  <Code className="h-3.5 w-3.5" />
                  <span>Prepare in Synthesis</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setShowSecondaryMenu(false); handleExport(); }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Claims JSON</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Main Content Area: Collapsible Sidebar + Detail Canvas ── */}
      <div className="wb-split flex flex-1 min-h-0">
        {/* Left Column: Claims List (redundant Evidence Matrix sub-header removed) */}
        {isSidebarOpen && (
          <div className="wb-master shrink-0 border-r border-border-subtle flex flex-col bg-canvas-subtle">
            {/* Search */}
            <div className="p-2 border-b border-border-subtle">
              <div className="relative group">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-fg-subtle)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter claims…"
                  className="w-full bg-[var(--color-canvas)] border border-[var(--color-border-muted)] rounded-lg py-1.5 pl-8 pr-2 text-xs text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1.5 no-scrollbar">
              {loadError && (
                <div role="alert" className="p-3 text-xs text-task-failed">
                  Could not load claims: {loadError}
                  <button type="button" className="ml-2 underline" onClick={loadClaims}>Retry</button>
                </div>
              )}
              {loading && claims.length === 0 && <div role="status" className="p-4 text-center text-xs text-[var(--color-fg-muted)]">Loading claims…</div>}
              {filteredClaims.length === 0 && !loading && !loadError && (
                <div className="p-4 text-center text-xs text-[var(--color-fg-subtle)]">
                  {searchQuery ? 'No matching claims.' : 'No claims logged yet.'}
                </div>
              )}

              {filteredClaims.map((claim) => {
                const isSelected = claim.id === selectedClaimId;
                return (
                  <button
                    key={claim.id}
                    type="button"
                    onClick={() => setSelectedClaimId(claim.id)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      contextMenuService.open(event.clientX, event.clientY, [
                        { id: 'view-claim', label: 'View Claim', execute: () => setSelectedClaimId(claim.id) },
                        {
                          id: 'copy-claim-id', label: 'Copy Claim ID', separatorBefore: true,
                          execute: async () => {
                            if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                            await navigator.clipboard.writeText(claim.id);
                          },
                        },
                        {
                          id: 'copy-claim-statement', label: 'Copy Claim Statement',
                          execute: async () => {
                            if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                            await navigator.clipboard.writeText(claim.statement);
                          },
                        },
                      ], claim, event.currentTarget);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                        event.preventDefault();
                        const rect = event.currentTarget.getBoundingClientRect();
                        contextMenuService.open(rect.left, rect.bottom, [
                          { id: 'view-claim', label: 'View Claim', execute: () => setSelectedClaimId(claim.id) },
                          {
                            id: 'copy-claim-id', label: 'Copy Claim ID', separatorBefore: true,
                            execute: async () => {
                              if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                              await navigator.clipboard.writeText(claim.id);
                            },
                          },
                        ], claim, event.currentTarget);
                      }
                    }}
                    className={`w-full text-left rounded-xl p-2.5 transition text-xs border ${
                      isSelected
                        ? 'border-task-active/40 bg-[var(--color-surface-2)] shadow-xs'
                        : 'border-[var(--color-border-muted)] bg-[var(--color-surface-1)] hover:border-[var(--color-border-default)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      {renderLevelBadge(claim.level)}
                      <span className="text-[10px] font-mono text-[var(--color-fg-subtle)]">
                        {Math.round(claim.confidenceScore * 100)}% conf
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs font-medium leading-relaxed text-[var(--color-editor-fg)]">
                      {claim.statement}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Right Column: Active Claim & Inline Evidence Matrix */}
        <div
          className="flex-1 overflow-y-auto p-6 max-w-4xl mx-auto w-full space-y-6 no-scrollbar select-text"
          onMouseUp={() => {
            const sel = window.getSelection();
            const text = sel?.toString().trim() || '';
            if (text.length < 6 || !sel || sel.rangeCount === 0 || !activeClaim) {
              setPinAnchor(null);
              return;
            }
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            setPinAnchor({ top: rect.bottom + 8, left: rect.left, quote: text, sectionLabel: `Claim ${activeClaim.level}` });
          }}
        >
          {activeClaim ? (
            <>
              <TraceabilityReviewerCard claims={[activeClaim]} title="Claim Traceability Check" onAskAgent={onAskAgent} />
              <ActiveClaimDetailCard
                claim={activeClaim}
                sessionId={_sessionId}
                copiedProof={copiedProof}
                renderLevelBadge={renderLevelBadge}
                onCopyProof={handleCopyProof}
                onAskAgent={onAskAgent}
                onOpenTab={onOpenTab}
                onShowToast={onShowToast}
              />
              <SpatialPinPopover
                anchor={pinAnchor}
                contextBase={{
                  workbench: 'research',
                  sourceTitle: `Claim ${activeClaim.id.slice(0, 8)}`,
                  resourceId: activeClaim.id,
                  targetTab: 'findings',
                }}
                onAskSplit={(draft) => onAskAgent?.(draft)}
                onDelegateBot={(draft) =>
                  navigate(buildBossRoomRoute({ personaId: 'integrity-reviewer', threadId: 'new', prompt: draft }))
                }
                onShowToast={onShowToast}
                onClose={() => setPinAnchor(null)}
              />
            </>
          ) : (
            <HumanAgentGuide
              stage="Research · Step 2 · Empirical Claims"
              title="Evidence-Grounded Claims Ledger"
              summary="Tracks research hypotheses from L0 Ungrounded → L1 Cited → L2 Verified → L3 Sealed before engineering handoff."
              humanRole="Log a claim manually, inspect linked citations & experiment evidence, or click 'Prepare in Synthesis' on verified claims."
              agentRole="As the Research Agent reads sources and runs notebook experiments, it logs and upgrades claim grounding levels here live."
              askAgentLabel="Ask Agent to Extract Claims"
              askAgentPrompt="Extract empirical claims from our saved literature and notebook runs, linking supporting evidence."
              onAskAgent={onAskAgent}
              primaryAction={
                <button type="button" onClick={() => setIsNewClaimOpen(true)} className="canvas-open-button">
                  <Plus className="h-3 w-3" />
                  <span>Log Claim</span>
                </button>
              }
            />
          )}
        </div>
      </div>

      {/* ── Add Claim Modal ── */}
      {isNewClaimOpen && createPortal(
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay-backdrop backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Log New Research Claim">
          <div className="w-full max-w-lg rounded-xl border border-[var(--color-border-default)] bg-[var(--color-canvas)] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--color-border-muted)] pb-3">
              <h3 className="text-sm font-semibold text-[var(--color-editor-fg)] flex items-center gap-2">
                <ShieldCheck size={16} className="text-accent" />
                Log New Research Claim
              </h3>
              <button
                type="button"
                onClick={() => setIsNewClaimOpen(false)}
                className="text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-[var(--color-fg-muted)] mb-1">
                  Claim Statement *
                </label>
                <textarea
                  rows={3}
                  value={newStatement}
                  onChange={(e) => setNewStatement(e.target.value)}
                  placeholder="e.g. Model inference throughput scales sublinearly when KV-cache exceeds L2 capacity..."
                  className="w-full rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-3 py-1.5 text-xs text-[var(--color-editor-fg)] outline-none"
                />
              </div>

              <p className="text-[10px] text-fg-muted">Created as an ungrounded draft (L0).</p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border-muted)]">
              <button
                type="button"
                onClick={() => setIsNewClaimOpen(false)}
                className="px-3 py-1.5 text-xs text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateClaim}
                disabled={!newStatement.trim()}
                className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50 transition"
              >
                Log Claim
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default FindingsPane;
