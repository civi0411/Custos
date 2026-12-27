import { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, CheckCircle2, AlertTriangle, XCircle, RotateCw } from 'lucide-react';
import { WorkbenchPane } from '@/components/common/WorkbenchPane';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { daemonClient } from '@/api/daemon_client';
import { runQuantRiskAudit } from '@/api/audit_client';
import { quantSelectionStore, useQuantSelection } from './quantSelectionStore';
import { CohortAttributionCharts } from './CohortAttributionCharts';
import type { OrcaTabId } from '../workbenchResources';
import { QuantPipelineBar } from './QuantPipelineBar';

interface RiskAuditPaneProps {
  taskId?: string;
  scopeKey?: string;
  onEnsureTask?: (label: string) => Promise<string | undefined>;
  onShowToast?: (message: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

interface GateOutcomeView {
  is_allowed: boolean;
  outcome: {
    status: 'Pass' | 'Reject' | 'BypassExitImmunity' | 'FailOpen';
    details: {
      reason: string;
      order_notional?: number;
      breach_type?: string;
    };
  };
  order_notional: number;
  symbol: string;
}

interface ReviewReportView {
  strategy_id: string;
  symbol: string;
  total_trades: number;
  gross_pnl: number;
  total_commission: number;
  net_pnl: number;
  profit_factor: number;
  win_loss_ratio: number;
  holding_cohorts: Array<{
    label: string;
    trade_count: number;
    win_count: number;
    win_rate: number;
    gross_pnl: number;
    net_pnl: number;
    total_commission: number;
  }>;
  exit_cohorts: Array<{
    reason: string;
    count: number;
    net_pnl: number;
  }>;
  diagnostics: Array<{
    code: string;
    severity: string;
    summary: string;
    recommendation: string;
  }>;
}

interface PboResultView {
  available: boolean;
  probability: number;
  samples: number;
  median_logit: number;
  is_overfitted: boolean;
  status: string;
}

export function RiskAuditPane({ taskId, scopeKey, onEnsureTask, onShowToast, onAskAgent, onOpenTab }: RiskAuditPaneProps) {
  const selection = useQuantSelection(scopeKey);
  const [loading, setLoading] = useState<boolean>(false);
  const [gateResult, setGateResult] = useState<GateOutcomeView | null>(null);
  const [reviewReport, setReviewReport] = useState<ReviewReportView | null>(null);
  const [pboResult, setPboResult] = useState<PboResultView | null>(null);
  const [pboNotice, setPboNotice] = useState<string>('');
  const [probeDirection, setProbeDirection] = useState<'buy' | 'sell'>('buy');
  const [probeQuantity, setProbeQuantity] = useState<number>(10);

  const runFullAudit = useCallback(async () => {
    setLoading(true);
    setGateResult(null);
    setReviewReport(null);
    setPboResult(null);
    setPboNotice('');
    try {
      let sym = selection.symbol || 'SPY';
      let tf = selection.timeframe || '1d';
      let stratId = selection.strategyId || '';
      if (!stratId) {
        const listRes = await daemonClient.listQuantStrategies().catch(() => null);
        const first = listRes?.strategies?.[0];
        if (first) {
          stratId = first.id;
          sym = first.symbol || sym;
          tf = first.timeframe || tf;
          quantSelectionStore.update({ strategyId: first.id, symbol: sym, timeframe: tf }, false, scopeKey);
        }
      }
      const effectiveTaskId = taskId || (stratId ? await onEnsureTask?.(`Quant Risk Audit · ${stratId}`) : undefined);

      // 1. Pre-trade decision gate using real latest ingested bar price + real SQLite daily notional
      try {
        const barsRes = await daemonClient.getQuantMarketBars({ symbol: sym, timeframe: tf, limit: 1 });
        const latestPrice = barsRes?.bars?.[barsRes.bars.length - 1]?.close;
        if (effectiveTaskId && stratId && latestPrice && latestPrice > 0) {
          const gate = await daemonClient.evaluateQuantGate({
            task_id: effectiveTaskId,
            strategy_id: stratId,
            symbol: sym,
            direction: probeDirection,
            estimated_price: latestPrice,
            quantity: Number.isFinite(probeQuantity) && probeQuantity > 0 ? probeQuantity : 10,
            daily_executed_notional: undefined,
            current_drawdown: undefined,
            consecutive_losses: undefined,
          });
          setGateResult(gate);
          quantSelectionStore.update({ gatePassed: gate.is_allowed });
        } else {
          setGateResult(null);
          quantSelectionStore.update({ gatePassed: null });
        }
      } catch (err) {
        setGateResult(null);
        onShowToast?.(`Pre-trade gate check failed: ${err instanceof Error ? err.message : String(err)}`);
      }

      // 2. Post-trade FIFO review strictly from persisted quant_fills in SQLite (Zero-Mock)
      if (stratId && effectiveTaskId) {
        try {
          const review = await daemonClient.computeQuantReview({
            strategy_id: stratId,
            task_id: effectiveTaskId,
            symbol: 'ALL',
            fills: [],
          });
          setReviewReport(review);
        } catch (err) {
          setReviewReport(null);
          onShowToast?.(`Post-trade review failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else {
        setReviewReport(null);
      }

      // 3. Real CSCV PBO computed from persisted backtest equity curves across registered strategies
      if (!effectiveTaskId) {
        setPboResult(null);
        setPboNotice('Run a strategy backtest in Alpha Studio to audit Pre-Trade Gates, FIFO Net PnL, and CSCV Overfitting probability.');
      } else {
      try {
        const list = await daemonClient.listQuantStrategies();
        const strategies = list?.strategies ?? [];
        const sheets = await Promise.all(
          strategies.slice(0, 16).map((s) =>
            daemonClient.getQuantTearsheet(s.id, effectiveTaskId).catch(() => null)
          )
        );
        const returnRows: number[][] = [];
        for (const sheet of sheets) {
          const curve = sheet?.equity_curve ?? [];
          if (curve.length >= 6) {
            const rets: number[] = [];
            for (let i = 1; i < curve.length; i++) {
              const prev = curve[i - 1].equity;
              rets.push(prev > 0 ? (curve[i].equity - prev) / prev : 0);
            }
            returnRows.push(rets);
          }
        }
        if (returnRows.length >= 2) {
          const minCols = Math.min(...returnRows.map((r) => r.length));
          const alignedCols = Math.min(minCols - (minCols % 2), 16);
          if (alignedCols >= 4) {
            // calculate_pbo_cscv expects M strategy candidates (rows) x T sub-periods (columns).
            const matrix: number[][] = returnRows.map((row) => row.slice(0, alignedCols));
            const pbo = await daemonClient.computeQuantPbo({
              score_matrix: matrix,
              max_combinations: 500,
            });
            setPboResult(pbo);
            setPboNotice('');
          } else {
            setPboResult(null);
            setPboNotice('Need >= 4 aligned return periods across >= 2 backtested strategies to compute CSCV PBO.');
          }
        } else {
          setPboResult(null);
          setPboNotice('Run at least 2 strategy backtests in Alpha Studio to compute empirical CSCV PBO (no synthetic matrices).');
        }
      } catch (err) {
        setPboResult(null);
        setPboNotice(`CSCV PBO audit failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      }
    } finally {
      setLoading(false);
    }
  }, [selection.strategyId, selection.symbol, selection.timeframe, taskId]);

  useEffect(() => {
    void runFullAudit();
  }, [runFullAudit, selection.revision]);
  useAgentSurfaceSync(() => {
    void runFullAudit();
  });

  return (
    <WorkbenchPane
      toolbar={
        <div className="flex flex-wrap items-center justify-between w-full gap-2 text-xs font-semibold text-[var(--color-fg)]">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck size={14} className="text-workbench-accent shrink-0" />
            <span className="truncate">Risk &amp; PBO Audit</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Probe order side"
              value={probeDirection}
              onChange={(e) => setProbeDirection(e.target.value === 'sell' ? 'sell' : 'buy')}
              className="h-6 rounded border border-border-default bg-surface-1 px-1.5 text-[11px] font-mono text-fg-editor"
            >
              <option value="buy">BUY</option>
              <option value="sell">SELL</option>
            </select>
            <input
              aria-label="Probe order quantity"
              type="number"
              min={1}
              value={probeQuantity}
              onChange={(e) => setProbeQuantity(Math.max(1, Number(e.target.value) || 1))}
              className="h-6 w-14 rounded border border-border-default bg-surface-1 px-1.5 text-[11px] font-mono text-fg-editor"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => void runFullAudit()}
              className="flex shrink-0 items-center gap-1.5 px-2 py-1 rounded bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] text-xs font-medium text-[var(--color-fg-muted)] transition-colors cursor-pointer"
            >
              <RotateCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Re-evaluate</span>
            </button>
            {(gateResult || reviewReport || selection.strategyId) && onOpenTab && (
              <button
                type="button"
                onClick={() => onOpenTab('execution')}
                className="px-2.5 py-1 rounded-md border border-border-default bg-surface-1 text-fg-editor text-[11px] font-medium hover:bg-surface-2 cursor-pointer"
              >
                Open Execution
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4 bg-[var(--color-canvas)] text-[var(--color-fg)]">
        <QuantPipelineBar activeStage="risk_audit" onOpenTab={onOpenTab} />
        {!gateResult && !reviewReport && !pboResult ? (
          <HumanAgentGuide
            stage="Quant · Step 3 of 4"
            title={loading ? 'Auditing Quant Risk State' : 'Pre-Trade Gate, Overfitting (PBO) & FIFO Audit'}
            summary={pboNotice || 'Verifies pre-trade notional/drawdown limits, Combinatorially Symmetric Cross-Validation (PBO), and realized FIFO Net PnL.'}
            humanRole="After running a backtest in Alpha Studio, inspect whether the Pre-Trade Gate passes before proceeding to Execution."
            agentRole="The Quant Agent evaluates pre-trade risk gates and CSCV PBO across persisted strategies — verdicts update here automatically."
            busy={loading}
            askAgentLabel="Ask Agent to Audit Risk"
            askAgentPrompt="Audit the active strategy's pre-trade risk gate, drawdown limits, and overfitting probability before paper execution."
            onAskAgent={onAskAgent}
            primaryAction={
              <button
                type="button"
                onClick={() => onOpenTab?.('alpha')}
                className="canvas-open-button"
              >
                <ShieldCheck size={14} />
                <span>Go to Step 1 · Alpha Studio</span>
              </button>
            }
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <span className="font-mono uppercase tracking-wider text-fg-subtle mr-1">Verifier Profiles:</span>
              {[
                ['alpha', 'Alpha (DSR/PBO)'],
                ['pricing', 'Pricing (Parity)'],
                ['risk', 'Risk (VaR/ES)'],
                ['execution', 'Execution (POV/Slip)'],
                ['econometrics', 'Econometrics (ADF)'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await runQuantRiskAudit({ strategy_id: selection.strategyId || undefined, profile: id });
                      onShowToast?.(typeof res?.summary === 'string' ? res.summary : `Ran ${id} risk audit`);
                    } catch (err) {
                      onShowToast?.(`Audit failed: ${err instanceof Error ? err.message : String(err)}`);
                    }
                  }}
                  className="rounded-md border border-border-subtle bg-surface-1 px-2 py-0.5 font-mono text-fg-muted hover:border-border-emphasis hover:text-fg-editor transition cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
            <ArtifactAgentBar
              title="Risk & Execution Gate"
              sourceTabId="risk_audit"
              onAskAgent={onAskAgent}
              onNavigate={onOpenTab}
              onShowToast={onShowToast}
              delegatePersonaId="risk-sentinel"
              pinSummary={gateResult ? { kind: 'test_verdict', title: `Risk Verdict · ${selection.strategyId || selection.symbol || 'Quant'}`, content: `Gate: ${gateResult.outcome.status} (${gateResult.outcome.details.reason})\nCSCV PBO: ${pboResult ? (pboResult.available ? `${(pboResult.probability * 100).toFixed(1)}% (${pboResult.status}, ${pboResult.samples} splits)` : `N/A (${pboResult.status}, ${pboResult.samples} splits)`) : pboNotice || 'N/A'}\nNet PnL: ${reviewReport ? `$${reviewReport.net_pnl.toFixed(2)} (${reviewReport.total_trades} trades)` : 'N/A'}` } : undefined}
              jobActions={[
                {
                  jobId: 'quant__risk_audit',
                  label: 'Re-run Risk Audit Job',
                  lens: 'quant',
                  getInputs: () => ({ tearsheet_json_path: selection.strategyId || 'latest' }),
                },
                ...(gateResult?.is_allowed
                  ? [
                      {
                        jobId: 'quant__execution_plan',
                        label: 'Generate Execution Plan',
                        lens: 'quant' as const,
                        navigateOnSuccess: 'execution' as OrcaTabId,
                        getInputs: () => ({
                          approved_signal_id: selection.strategyId || 'active',
                          risk_audit_id: 'latest',
                          capital_usd: 100000,
                        }),
                      },
                    ]
                  : []),
              ]}
              steerActions={[
                {
                  id: 'repair-overfit',
                  label: gateResult && !gateResult.is_allowed ? 'Resolve Gate Breach' : 'Mitigate Overfitting Risk',
                  prompt: `Review risk audit for ${selection.strategyId || 'active strategy'} (${selection.symbol || 'SPY'}):\n- Pre-Trade Gate: ${gateResult ? `${gateResult.outcome.status} (${gateResult.outcome.details.reason})` : 'N/A'}\n- CSCV PBO: ${pboResult ? (pboResult.available ? `${(pboResult.probability * 100).toFixed(1)}% (${pboResult.status}, ${pboResult.samples} splits)` : `N/A (${pboResult.status}, ${pboResult.samples} splits)`) : pboNotice || 'N/A'}\nSuggest concrete parameter regularization, position sizing limits, or formula changes.`,
                },
              ]}
            />
            {gateResult && (
              <div
                className={`flex flex-wrap items-start gap-3 p-4 rounded-lg border ${
                  gateResult.is_allowed
                    ? 'border-task-active/20 bg-task-active/10 text-task-active'
                    : 'border-task-failed/20 bg-task-failed/10 text-task-failed'
                }`}
              >
                {gateResult.is_allowed ? (
                  <CheckCircle2 size={20} className="shrink-0 mt-0.5" />
                ) : (
                  <XCircle size={20} className="shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold">Pre-Trade Decision Gate: {gateResult.outcome.status}</h4>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-current opacity-80">
                      {gateResult.symbol} · ${gateResult.order_notional.toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-xs opacity-90">{gateResult.outcome.details.reason}</p>
                </div>
                {gateResult.is_allowed && (
                  <button
                    type="button"
                    onClick={() => {
                      onShowToast?.('Opening Execution Desk...');
                      onOpenTab?.('execution');
                    }}
                    className="px-3 py-1.5 rounded-md bg-task-active text-on-accent text-xs font-semibold hover:opacity-90 shrink-0 cursor-pointer"
                  >
                    Proceed to Execution
                  </button>
                )}
              </div>
            )}

            <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
                  CSCV Probability of Backtest Overfitting (PBO)
                </h4>
                {pboResult && (
                  <span
                    className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                      !pboResult.available
                        ? 'bg-surface-2 text-fg-muted'
                        : pboResult.is_overfitted
                          ? 'bg-task-failed/15 text-task-failed'
                          : 'bg-task-active/15 text-task-active'
                    }`}
                  >
                    {pboResult.available
                      ? `PBO ${(pboResult.probability * 100).toFixed(1)}% (${pboResult.samples} splits)`
                      : `PBO N/A (${pboResult.status}, ${pboResult.samples} splits)`}
                  </span>
                )}
              </div>
              {pboResult ? (
                <p className="text-xs text-[var(--color-fg-muted)]">
                  Status: <strong className="text-[var(--color-fg)]">{pboResult.status}</strong>
                  {pboResult.available ? (
                    <>
                      {' '}· Median Logit:{' '}
                      <span className="font-mono">{pboResult.median_logit.toFixed(3)}</span>
                    </>
                  ) : (
                    ' · Insufficient aligned candidates/splits to compute PBO.'
                  )}
                </p>
              ) : (
                <p className="text-xs text-[var(--color-fg-muted)]">{pboNotice}</p>
              )}
            </div>

            {reviewReport && (
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
                    Post-Trade FIFO Net PnL Review ({reviewReport.strategy_id})
                  </h4>
                  <span className="text-xs font-mono text-[var(--color-fg-muted)]">
                    {reviewReport.total_trades} Paired Trades
                  </span>
                </div>

                {reviewReport.total_trades === 0 ? (
                  <p className="text-xs text-[var(--color-fg-muted)]">
                    No closed paired fills persisted in SQLite for this strategy yet.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(135px,1fr))] gap-3 text-xs">
                      <div className="p-2.5 rounded bg-[var(--color-surface-2)]">
                        <div className="text-[10px] text-[var(--color-fg-muted)] uppercase">Gross PnL</div>
                        <div className="mt-1 font-mono font-bold">${reviewReport.gross_pnl.toFixed(2)}</div>
                      </div>
                      <div className="p-2.5 rounded bg-[var(--color-surface-2)]">
                        <div className="text-[10px] text-[var(--color-fg-muted)] uppercase">Total Fees</div>
                        <div className="mt-1 font-mono font-bold text-task-blocked">
                          -${reviewReport.total_commission.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded bg-[var(--color-surface-2)]">
                        <div className="text-[10px] text-[var(--color-fg-muted)] uppercase">Net Realized PnL</div>
                        <div
                          className={`mt-1 font-mono font-bold ${
                            reviewReport.net_pnl >= 0 ? 'text-task-active' : 'text-task-failed'
                          }`}
                        >
                          ${reviewReport.net_pnl.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded bg-[var(--color-surface-2)]">
                        <div className="text-[10px] text-[var(--color-fg-muted)] uppercase">Profit Factor</div>
                        <div className="mt-1 font-mono font-bold">{reviewReport.profit_factor.toFixed(2)}</div>
                      </div>
                    </div>

                    <CohortAttributionCharts
                      holdingCohorts={reviewReport.holding_cohorts}
                      exitCohorts={reviewReport.exit_cohorts}
                      grossPnl={reviewReport.gross_pnl}
                      totalCommission={reviewReport.total_commission}
                      netPnl={reviewReport.net_pnl}
                      onInspectCohort={(prompt) => onAskAgent?.(prompt)}
                    />

                    {reviewReport.diagnostics.length > 0 && (
                      <div className="space-y-1.5">
                        {reviewReport.diagnostics.map((d) => (
                          <div
                            key={d.code}
                            className="flex items-start gap-2 p-2.5 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] text-xs"
                          >
                            <AlertTriangle size={14} className="text-task-blocked shrink-0 mt-0.5" />
                            <div>
                              <div className="font-semibold">
                                [{d.severity.toUpperCase()}] {d.summary}
                              </div>
                              <div className="text-[11px] text-[var(--color-fg-muted)]">{d.recommendation}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </WorkbenchPane>
  );
}
