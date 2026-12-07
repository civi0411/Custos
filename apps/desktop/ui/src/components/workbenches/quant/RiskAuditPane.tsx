import { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, CheckCircle2, AlertTriangle, XCircle, RotateCw } from 'lucide-react';
import { WorkbenchPane } from '@/components/common/WorkbenchPane';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { daemonClient } from '@/api/daemon_client';
import { useQuantSelection } from './quantSelectionStore';
import type { OrcaTabId } from '../workbenchResources';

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

  const runFullAudit = useCallback(async () => {
    setLoading(true);
    setGateResult(null);
    setReviewReport(null);
    setPboResult(null);
    setPboNotice('');
    try {
      const sym = selection.symbol || 'SPY';
      const tf = selection.timeframe || '1d';
      const stratId = selection.strategyId || '';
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
            direction: 'buy',
            estimated_price: latestPrice,
            quantity: 10,
            daily_executed_notional: undefined,
            current_drawdown: undefined,
            consecutive_losses: undefined,
          });
          setGateResult(gate);
        } else {
          setGateResult(null);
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
        const returnRows: number[][] = [];
        for (const s of strategies.slice(0, 8)) {
          try {
            const sheet = await daemonClient.getQuantTearsheet(s.id, effectiveTaskId);
            const curve = sheet?.equity_curve ?? [];
            if (curve.length >= 6) {
              const rets: number[] = [];
              for (let i = 1; i < curve.length; i++) {
                const prev = curve[i - 1].equity;
                rets.push(prev > 0 ? (curve[i].equity - prev) / prev : 0);
              }
              returnRows.push(rets);
            }
          } catch {
            // skip strategies without tearsheet
          }
        }
        if (returnRows.length >= 2) {
          const minCols = Math.min(...returnRows.map((r) => r.length));
          const alignedCols = Math.min(minCols - (minCols % 2), 16);
          if (alignedCols >= 4) {
            // Transpose to T_periods x N_strategies score matrix (even rows >= 4)
            const matrix: number[][] = [];
            for (let t = 0; t < alignedCols; t++) {
              matrix.push(returnRows.map((row) => row[t]));
            }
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
        <div className="flex items-center justify-between w-full gap-2 text-xs font-semibold text-[var(--color-fg)]">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck size={14} className="text-workbench-accent shrink-0" />
            <span className="truncate">Risk &amp; PBO Audit</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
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
                className="px-2.5 py-1 rounded-md bg-workbench-accent text-on-accent text-[11px] font-medium hover:opacity-90 cursor-pointer"
              >
                Open Execution
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4 bg-[var(--color-canvas)] text-[var(--color-fg)]">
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
            {gateResult && (
              <div
                className={`flex items-start gap-3 p-4 rounded-lg border ${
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
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold">Pre-Trade Decision Gate: {gateResult.outcome.status}</h4>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-current opacity-70">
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
                    className="px-3 py-1.5 rounded-md bg-task-active text-on-accent text-xs font-semibold hover:opacity-90 shrink-0"
                  >
                    Proceed to Execution
                  </button>
                )}
              </div>
            )}

            <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
                  CSCV Probability of Backtest Overfitting (PBO)
                </h4>
                {pboResult && (
                  <span
                    className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                      pboResult.is_overfitted
                        ? 'bg-task-failed/15 text-task-failed'
                        : 'bg-task-active/15 text-task-active'
                    }`}
                  >
                    PBO {(pboResult.probability * 100).toFixed(1)}% ({pboResult.samples} splits)
                  </span>
                )}
              </div>
              {pboResult ? (
                <p className="text-xs text-[var(--color-fg-muted)]">
                  Status: <strong className="text-[var(--color-fg)]">{pboResult.status}</strong> · Median Logit:{' '}
                  <span className="font-mono">{pboResult.median_logit.toFixed(3)}</span>
                </p>
              ) : (
                <p className="text-xs text-[var(--color-fg-muted)]">{pboNotice}</p>
              )}
            </div>

            {reviewReport && (
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-3">
                <div className="flex items-center justify-between">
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
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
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

                    {reviewReport.exit_cohorts.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">
                          Exit Reason Cohorts
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
                          {reviewReport.exit_cohorts.map((ex) => (
                            <div
                              key={ex.reason}
                              className="p-2 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] flex items-center justify-between"
                            >
                              <span className="truncate">{ex.reason} ({ex.count})</span>
                              <span className={ex.net_pnl >= 0 ? 'text-task-active' : 'text-task-failed'}>
                                ${ex.net_pnl.toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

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
