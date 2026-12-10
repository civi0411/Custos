import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ShieldCheck, RefreshCw, Plus, AlertCircle } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { ReviewerRecord, RecordReviewParams } from '@/types/domain';
import type { EvidenceWorkbenchPaneProps } from './types';
import { ReviewsLedgerList } from './ReviewsLedgerList';
import { ReviewInspectorDetail } from './ReviewInspectorDetail';
import { RecordReviewModal } from './RecordReviewModal';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';

export const EvidenceWorkbenchView: React.FC<EvidenceWorkbenchPaneProps> = ({ initialRunId, selectedRunId, onShowToast, onAskAgent }) => {
  const effectiveRunId = selectedRunId ?? initialRunId;
  const [reviews, setReviews] = useState<ReviewerRecord[]>([]);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [markingStale, setMarkingStale] = useState<boolean>(false);
  const [copiedDigest, setCopiedDigest] = useState<boolean>(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [targetTypeFilter, setTargetTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [freshOnly, setFreshOnly] = useState<boolean>(false);

  // Modal for new review
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const fetchReviews = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const list = await daemonClient.listReviews();
      setReviews(list);
      const matched = effectiveRunId
        ? list.find((r) => r.target_id === effectiveRunId || r.targetId === effectiveRunId || r.id === effectiveRunId)
        : undefined;
      if (matched) {
        setSelectedReviewId(matched.id);
      } else if (list.length > 0) {
        setSelectedReviewId((prev) => prev || list[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to list reviewer records from daemon');
    } finally {
      setLoading(false);
    }
  }, [effectiveRunId]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  useAgentSurfaceSync(() => {
    void fetchReviews();
  });

  const selectedReview = useMemo(() => {
    return reviews.find((r) => r.id === selectedReviewId) || null;
  }, [reviews, selectedReviewId]);

  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      if (targetTypeFilter !== 'all' && (r.target_type || r.targetType) !== targetTypeFilter) {
        return false;
      }
      if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
      if (methodFilter !== 'all' && r.method !== methodFilter) {
        return false;
      }
      if (freshOnly && !(r.is_fresh ?? r.isFresh)) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const targetId = (r.target_id || r.targetId || '').toLowerCase();
        const reviewer = r.reviewer.toLowerCase();
        const summary = (r.evidence_summary || r.evidenceSummary || '').toLowerCase();
        const digest = (r.evidence_digest || r.evidenceDigest || '').toLowerCase();
        return (
          targetId.includes(q) ||
          reviewer.includes(q) ||
          summary.includes(q) ||
          digest.includes(q)
        );
      }
      return true;
    });
  }, [reviews, targetTypeFilter, statusFilter, methodFilter, freshOnly, searchQuery]);

  const stats = useMemo(() => {
    const total = reviews.length;
    const fresh = reviews.filter((r) => r.is_fresh ?? r.isFresh).length;
    const stale = total - fresh;
    const approved = reviews.filter((r) => r.status === 'approved').length;
    const rejected = reviews.filter((r) => r.status === 'rejected').length;
    return { total, fresh, stale, approved, rejected };
  }, [reviews]);

  const handleMarkStale = async (id: string) => {
    try {
      setMarkingStale(true);
      await daemonClient.markReviewStale(id);
      onShowToast?.('Review record marked stale');
      await fetchReviews();
    } catch (err: any) {
      onShowToast?.(`Failed to mark review stale: ${err?.message || err}`);
    } finally {
      setMarkingStale(false);
    }
  };

  const handleCopyDigest = (digest: string) => {
    navigator.clipboard.writeText(digest);
    setCopiedDigest(true);
    setTimeout(() => setCopiedDigest(false), 2000);
    onShowToast?.('Evidence digest copied to clipboard');
  };

  const handleSubmitReview = async (params: RecordReviewParams) => {
    try {
      setSubmitting(true);
      const created = await daemonClient.recordReview(params);
      onShowToast?.(`Recorded review for ${created.target_id || created.targetId}`);
      setShowSubmitModal(false);
      await fetchReviews();
      setSelectedReviewId(created.id);
    } catch (err: any) {
      onShowToast?.(`Failed to record review: ${err?.message || err}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-canvas text-fg-default overflow-hidden">
      {/* Single 36px Standard Header with Compact Inline Telemetry */}
      <div className="pane-bar flex h-9 shrink-0 items-center justify-between gap-2 px-3 border-b border-border-subtle bg-canvas-subtle text-xs">
        <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
          <ShieldCheck className="w-3.5 h-3.5 text-workbench-accent shrink-0" />
          <span className="text-[11px] font-mono text-fg-muted shrink-0">{stats.total} reviews</span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-active/10 text-task-active text-[10px] font-mono shrink-0">Fresh {stats.fresh}</span>
          {stats.stale > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-blocked/10 text-task-blocked text-[10px] font-mono shrink-0">Stale {stats.stale}</span>}
          {stats.approved > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-done/10 text-task-done text-[10px] font-mono shrink-0">Approved {stats.approved}</span>}
          {stats.rejected > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-failed/10 text-task-failed text-[10px] font-mono shrink-0">Rejected {stats.rejected}</span>}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={fetchReviews}
            disabled={loading}
            className="wb-icon-button disabled:opacity-50"
            title="Refresh review records"
            aria-label="Refresh review records"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowSubmitModal(true)}
            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-workbench-accent hover:opacity-90 text-on-accent transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Review
          </button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div role="alert" className="wb-error">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={fetchReviews}
            className="canvas-open-button shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Split Body */}
      <div className="wb-split flex flex-1 min-h-0 overflow-hidden">
        <ReviewsLedgerList
          reviews={reviews}
          filteredReviews={filteredReviews}
          selectedReviewId={selectedReviewId}
          loading={loading}
          searchQuery={searchQuery}
          targetTypeFilter={targetTypeFilter}
          statusFilter={statusFilter}
          methodFilter={methodFilter}
          freshOnly={freshOnly}
          onSearchChange={setSearchQuery}
          onTargetTypeFilterChange={setTargetTypeFilter}
          onStatusFilterChange={setStatusFilter}
          onMethodFilterChange={setMethodFilter}
          onFreshOnlyChange={setFreshOnly}
          onSelectReview={setSelectedReviewId}
          onOpenSubmitModal={() => setShowSubmitModal(true)}
        />

        <ReviewInspectorDetail
          selectedReview={selectedReview}
          markingStale={markingStale}
          copiedDigest={copiedDigest}
          onMarkStale={handleMarkStale}
          onCopyDigest={handleCopyDigest}
          onAskAgent={onAskAgent}
          onShowToast={onShowToast}
        />
      </div>

      <RecordReviewModal
        isOpen={showSubmitModal}
        submitting={submitting}
        onClose={() => setShowSubmitModal(false)}
        onSubmit={handleSubmitReview}
        onShowToast={onShowToast}
      />
    </div>
  );
};
