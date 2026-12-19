import { useState, useEffect } from 'react';
import { BarChart3, ArrowUpRight, ArrowDownRight, Sparkles, CheckCircle2, AlertTriangle } from 'lucide-react';
import { WorkbenchPane, WorkbenchError } from '@/components/common/WorkbenchPane';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { daemonClient } from '@/api/daemon_client';
import { quantSelectionStore, useQuantSelection } from './quantSelectionStore';
import type { OrcaTabId } from '../workbenchResources';
import { QuantPipelineBar } from './QuantPipelineBar';
import { useSubthreadHost } from '@/components/common/SubthreadHostContext';
import { quantBrushSelectionAdapter } from '@/architecture/spatialSelection';
import { useAppContext } from '@/context/AppContext';

interface TearsheetPaneProps {
  taskId?: string;
  scopeKey?: string;
  initialStrategyId?: string;
  onEnsureTask?: (label: string) => Promise<string | undefined>;
  onShowToast?: (message: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

interface TearsheetView {
  strategyId: string;
  annualizedSharpe: number;
  deflatedSharpe: number;
  maxDrawdown: number;
  totalReturn: number;
  calmarRatio: number;
  annualizedVol: number;
  winRate: number;
  profitFactor: number;
  turnover: number;
  sortinoRatio: number | null;
  downsideDeviation: number | null;
  omegaRatio: number | null;
  cvar95: number | null;
  var95: number | null;
  bullBeta: number | null;
  bearBeta: number | null;
  upCapture: number | null;
  downCapture: number | null;
  lookaheadClean: boolean;
  startTimestamp: number | null;
  endTimestamp: number | null;
  barCount: number;
  monthlyReturns: Array<{ year: number; month: number; return_pct: number }>;
  equityCurve: Array<{ timestamp: number; equity: number; drawdown: number }>;
}

function fmtDate(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

export function TearsheetPane({ taskId, scopeKey, initialStrategyId, onEnsureTask, onShowToast, onAskAgent, onOpenTab }: TearsheetPaneProps) {
  const { activeSessionId } = useAppContext();
  const selection = useQuantSelection(scopeKey);
  const [metrics, setMetrics] = useState<TearsheetView | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [brushStart, setBrushStart] = useState<number | null>(null);
  const [brushEnd, setBrushEnd] = useState<number | null>(null);
  const { openSubthread: setPeekTarget } = useSubthreadHost();
  const [isBrushing, setIsBrushing] = useState<boolean>(false);
  useAgentSurfaceSync(() => setSyncNonce((v) => v + 1));

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    setMetrics(null);

    const resolveAndLoad = async () => {
      try {
        let targetId = initialStrategyId || selection.strategyId;
        if (!targetId) {
          const listRes = await daemonClient.listQuantStrategies().catch(() => null);
          const first = listRes?.strategies?.[0];
          if (first) {
            targetId = first.id;
            quantSelectionStore.update(
              { strategyId: first.id, symbol: first.symbol, timeframe: first.timeframe },
              false,
              scopeKey
            );
          }
        }
        if (!targetId) {
          if (mounted) setMetrics(null);
          return;
        }
        const effectiveTaskId = taskId || (await onEnsureTask?.(`Quant Tearsheet · ${targetId}`));
        if (!effectiveTaskId) {
          if (mounted) setMetrics(null);
          return;
        }
        const sheet = await daemonClient.getQuantTearsheet(targetId, effectiveTaskId);
        if (mounted && sheet) {
          setMetrics({
            strategyId: sheet.strategy_id,
            annualizedSharpe: sheet.annualized_sharpe,
            deflatedSharpe: sheet.deflated_sharpe,
            maxDrawdown: -Math.abs(sheet.max_drawdown),
            totalReturn: sheet.total_return,
            calmarRatio: sheet.calmar_ratio,
            annualizedVol: sheet.annualized_volatility,
            winRate: sheet.win_rate,
            profitFactor: sheet.profit_factor,
            turnover: sheet.turnover,
            sortinoRatio: typeof sheet.sortino_ratio === 'number' ? sheet.sortino_ratio : null,
            downsideDeviation: typeof sheet.downside_deviation === 'number' ? sheet.downside_deviation : null,
            omegaRatio: typeof sheet.omega_ratio === 'number' ? sheet.omega_ratio : null,
            cvar95: typeof sheet.cvar_95 === 'number' ? sheet.cvar_95 : null,
            var95: typeof sheet.var_95 === 'number' ? sheet.var_95 : null,
            bullBeta: typeof sheet.bull_beta === 'number' ? sheet.bull_beta : null,
            bearBeta: typeof sheet.bear_beta === 'number' ? sheet.bear_beta : null,
            upCapture: typeof sheet.up_capture === 'number' ? sheet.up_capture : null,
            downCapture: typeof sheet.down_capture === 'number' ? sheet.down_capture : null,
            lookaheadClean: sheet.lookahead_clean === true,
            startTimestamp: sheet.start_timestamp ?? null,
            endTimestamp: sheet.end_timestamp ?? null,
            barCount: sheet.bar_count ?? 0,
            monthlyReturns: sheet.monthly_returns ?? [],
            equityCurve: sheet.equity_curve ?? [],
          });
        }
      } catch (err) {
        if (mounted) {
          setMetrics(null);
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void resolveAndLoad();
    return () => {
      mounted = false;
    };
  }, [selection.strategyId, selection.revision, initialStrategyId, taskId, syncNonce]);

  const equityPointsSvg = (() => {
    if (!metrics || metrics.equityCurve.length < 2) return null;
    const pts = metrics.equityCurve;
    const minEq = Math.min(...pts.map((p) => p.equity));
    const maxEq = Math.max(...pts.map((p) => p.equity));
    const span = Math.max(maxEq - minEq, 1e-6);
    const poly = pts
      .map((p, idx) => `${((idx / (pts.length - 1)) * 600).toFixed(1)},${(110 - ((p.equity - minEq) / span) * 100).toFixed(1)}`)
      .join(' ');
    const maxDdSpan = Math.max(0.05, ...pts.map((p) => Math.min(Math.max(p.drawdown, 0), 1)));
    const ddPoly = pts
      .map((p, idx) => `${((idx / (pts.length - 1)) * 600).toFixed(1)},${(6 + (Math.min(Math.max(p.drawdown, 0), 1) / maxDdSpan) * 52).toFixed(1)}`)
      .join(' ');
    let curStreak = 0;
    let maxStreak = 0;
    for (const p of pts) {
      if (p.drawdown > 0.0005) { curStreak++; maxStreak = Math.max(maxStreak, curStreak); }
      else curStreak = 0;
    }
    const lastDd = pts[pts.length - 1]?.drawdown ?? 0;
    const lo = brushStart != null && brushEnd != null ? Math.min(brushStart, brushEnd) : null;
    const hi = brushStart != null && brushEnd != null ? Math.max(brushStart, brushEnd) : null;
    const clampedLo = lo != null ? Math.min(lo, pts.length - 1) : null;
    const clampedHi = hi != null ? Math.min(hi, pts.length - 1) : null;
    const brushSummary = clampedLo != null && clampedHi != null && clampedHi > clampedLo && pts[clampedLo] && pts[clampedHi]
      ? {
          lo: clampedLo,
          hi: clampedHi,
          sliceReturn: pts[clampedLo].equity > 0 ? (pts[clampedHi].equity - pts[clampedLo].equity) / pts[clampedLo].equity : 0,
          sliceMaxDd: Math.max(...pts.slice(clampedLo, clampedHi + 1).map((p) => p.drawdown)),
        }
      : null;
    return { pts, poly, ddPoly, maxDdSpan, minEq, maxEq, maxStreak, inDrawdown: lastDd > 0.005, brushSummary };
  })();

  return (
    <WorkbenchPane
      toolbar={
        <div className="flex flex-wrap items-center justify-between w-full gap-2 text-xs text-fg-editor">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 size={14} className="text-workbench-accent shrink-0" />
            <span className="font-semibold font-mono truncate">{metrics ? metrics.strategyId : 'Tearsheet'}</span>
            {metrics && (
              metrics.lookaheadClean ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-task-active/10 text-task-active border border-task-active/20">
                  <CheckCircle2 size={10} /> ZERO-LOOKAHEAD
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-task-failed/10 text-task-failed border border-task-failed/20">
                  <AlertTriangle size={10} /> UNVERIFIED
                </span>
              )
            )}
          </div>
          {metrics && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-[10px] font-mono text-fg-muted">
                {fmtDate(metrics.startTimestamp)} → {fmtDate(metrics.endTimestamp)} · {metrics.barCount} bars
              </span>
              <button
                type="button"
                onClick={() => {
                  onShowToast?.('Proceeding to Risk Audit...');
                  onOpenTab?.('risk_audit');
                }}
                className="px-2.5 py-1 rounded-md bg-workbench-accent text-on-accent text-[11px] font-medium hover:opacity-90 cursor-pointer"
              >
                Verify Risk
              </button>
            </div>
          )}
        </div>
      }
    >
      <QuantPipelineBar activeStage="tearsheet" onOpenTab={onOpenTab} />
      <WorkbenchError message={error} />
      {!metrics ? (
        <HumanAgentGuide
          stage="Quant · Step 2 of 4"
          title={loading ? 'Loading Strategy Tearsheet' : 'Backtest Tearsheet & Equity Curve'}
          summary="Displays zero-lookahead equity curves, underwater drawdowns, Deflated Sharpe Ratio (DSR), Sortino, Omega, and CVaR."
          humanRole="Select a factor in Alpha Studio and click 'Run Zero-Lookahead Backtest', then review distribution metrics and click 'Verify Risk'."
          agentRole="When the Quant Agent runs a backtest tool in Chat, the persisted tearsheet and monthly returns heatmap render here automatically."
          busy={loading}
          askAgentLabel="Ask Agent to Backtest SPY"
          askAgentPrompt="Run a zero-lookahead backtest on SPY (1d) and summarize its Deflated Sharpe Ratio, Max Drawdown, and tail risk."
          onAskAgent={onAskAgent}
          primaryAction={
            <button
              type="button"
              onClick={() => onOpenTab?.('alpha')}
              className="canvas-open-button"
            >
              <Sparkles size={13} />
              <span>Go to Step 1 · Alpha Studio</span>
            </button>
          }
        />
      ) : (
        <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4 bg-canvas text-fg-editor">
          <ArtifactAgentBar
            title="Tearsheet Review"
            sourceTabId="tearsheet"
            onAskAgent={onAskAgent}
            onNavigate={onOpenTab}
            onShowToast={onShowToast}
            delegatePersonaId="risk-sentinel"
            pinSummary={{ kind: 'test_verdict', title: `Tearsheet · ${metrics.strategyId}`, content: `SR: ${metrics.annualizedSharpe.toFixed(2)} | DSR: ${metrics.deflatedSharpe.toFixed(3)} | MaxDD: ${(metrics.maxDrawdown * 100).toFixed(2)}% | Ret: ${(metrics.totalReturn * 100).toFixed(2)}%` }}
            jobActions={[
              {
                jobId: 'quant__risk_audit',
                label: 'Run Risk & PBO Audit',
                lens: 'quant',
                navigateOnSuccess: 'risk_audit',
                getInputs: () => ({ tearsheet_json_path: metrics.strategyId }),
              },
            ]}
            steerActions={[
              {
                id: 'diagnose-drawdown',
                label: 'Diagnose Drawdown & Tail Risk',
                prompt: `Diagnose the tearsheet for strategy "${metrics.strategyId}":\n- Sharpe: ${metrics.annualizedSharpe.toFixed(2)} | DSR: ${metrics.deflatedSharpe.toFixed(3)} | MaxDD: ${(metrics.maxDrawdown * 100).toFixed(2)}%\n- Sortino: ${metrics.sortinoRatio?.toFixed(2) ?? 'N/A'} | CVaR(95): ${metrics.cvar95 != null ? `${(metrics.cvar95 * 100).toFixed(2)}%` : 'N/A'} | Turnover: ${metrics.turnover.toFixed(1)}\nIdentify the regime driving drawdowns and propose risk controls.`,
              },
            ]}
          />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-3">
            <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Total Return</div>
              <div className={`mt-1 flex items-center gap-1 text-xl font-bold font-mono ${metrics.totalReturn >= 0 ? 'text-task-active' : 'text-task-failed'}`}>
                {metrics.totalReturn >= 0 ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
                <span>{metrics.totalReturn >= 0 ? '+' : ''}{(metrics.totalReturn * 100).toFixed(2)}%</span>
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Annualized Sharpe</div>
              <div className={`mt-1 text-xl font-bold font-mono ${metrics.annualizedSharpe >= 0 ? 'text-task-active' : 'text-task-failed'}`}>
                {metrics.annualizedSharpe.toFixed(2)}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Deflated Sharpe (DSR)</div>
              <div className="mt-1 text-xl font-bold font-mono text-task-done">
                {metrics.deflatedSharpe.toFixed(3)}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
              <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Max Drawdown</div>
              <div className="mt-1 flex items-center gap-1 text-xl font-bold font-mono text-task-failed">
                <ArrowDownRight size={18} />
                <span>{(metrics.maxDrawdown * 100).toFixed(2)}%</span>
              </div>
            </div>
          </div>

          {equityPointsSvg && (() => {
            const pts = equityPointsSvg.pts;
            const hoverPt = hoverIdx != null ? pts[hoverIdx] : null;
            const brush = equityPointsSvg.brushSummary;
            const idxFromEvent = (e: React.PointerEvent<SVGSVGElement>) => {
              const r = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(r.width, 1)));
              return Math.min(pts.length - 1, Math.max(0, Math.round(ratio * (pts.length - 1))));
            };
            return (
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
                      Equity Curve &amp; Drawdown Brushing
                    </span>
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                      Longest DD: {equityPointsSvg.maxStreak} bars · {equityPointsSvg.inDrawdown ? 'Underwater' : 'Recovered'}
                    </span>
                  </div>
                  <div className="flex min-h-5 flex-wrap items-center gap-2 font-mono text-[10.5px] text-fg-muted tabular-nums">
                    {hoverPt ? (
                      <span className="text-fg-editor">
                        {fmtDate(hoverPt.timestamp)} · Eq ${hoverPt.equity.toFixed(0)} · DD -{(hoverPt.drawdown * 100).toFixed(2)}%
                      </span>
                    ) : (
                      <span>Range: ${equityPointsSvg.minEq.toFixed(0)} – ${equityPointsSvg.maxEq.toFixed(0)} (drag to brush)</span>
                    )}
                    {brush && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            if (!metrics) return;
                            const summary = `Bars ${brush.lo}..${brush.hi}: return ${(brush.sliceReturn * 100).toFixed(2)}%, maxDD -${(brush.sliceMaxDd * 100).toFixed(2)}%`;
                            setPeekTarget({
                              anchor: quantBrushSelectionAdapter.toAnchorSelector({
                                strategyId: metrics.strategyId,
                                tearsheetId: metrics.strategyId,
                                metricKey: 'drawdown',
                                sliceRange: [brush.lo, brush.hi],
                                summary,
                              }),
                              sessionId: activeSessionId,
                              initialPrompt: quantBrushSelectionAdapter.toPrompt(
                                { strategyId: metrics.strategyId, tearsheetId: metrics.strategyId, metricKey: 'drawdown', sliceRange: [brush.lo, brush.hi], summary },
                                'diagnose',
                              ),
                            });
                          }}
                          className="rounded border border-workbench-accent/40 bg-workbench-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/25 cursor-pointer"
                        >
                          Ask Why (Peek)
                        </button>
                        <button type="button" onClick={() => { setBrushStart(null); setBrushEnd(null); }} className="text-workbench-accent hover:underline cursor-pointer">
                          Reset
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {brush && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-workbench-accent/10 border border-workbench-accent/30 px-2.5 py-1 text-[10.5px] font-mono">
                    <span>Brushed {fmtDate(pts[brush.lo].timestamp)} → {fmtDate(pts[brush.hi].timestamp)} ({brush.hi - brush.lo + 1} bars)</span>
                    <span>
                      Return: <strong className={brush.sliceReturn >= 0 ? 'text-task-active' : 'text-task-failed'}>{(brush.sliceReturn * 100).toFixed(2)}%</strong> · Slice MaxDD: <strong className="text-task-failed">-{(brush.sliceMaxDd * 100).toFixed(2)}%</strong>
                    </span>
                  </div>
                )}
                <svg
                  viewBox="0 0 600 120"
                  preserveAspectRatio="none"
                  className="w-full h-28 overflow-visible cursor-crosshair select-none"
                  onPointerDown={(e) => { const idx = idxFromEvent(e); setIsBrushing(true); setBrushStart(idx); setBrushEnd(idx); }}
                  onPointerMove={(e) => { const idx = idxFromEvent(e); setHoverIdx(idx); if (isBrushing) setBrushEnd(idx); }}
                  onPointerUp={() => setIsBrushing(false)}
                  onPointerLeave={() => { setHoverIdx(null); setIsBrushing(false); }}
                >
                  {brush && (
                    <rect
                      x={(brush.lo / (pts.length - 1)) * 600}
                      y={0}
                      width={((brush.hi - brush.lo) / (pts.length - 1)) * 600}
                      height={120}
                      fill="var(--color-primary-emphasis)"
                      opacity={0.14}
                    />
                  )}
                  <polyline fill="none" stroke="var(--color-state-success)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={equityPointsSvg.poly} />
                  {hoverIdx != null && (
                    <line
                      x1={(hoverIdx / (pts.length - 1)) * 600}
                      x2={(hoverIdx / (pts.length - 1)) * 600}
                      y1={0}
                      y2={120}
                      stroke="var(--color-fg-subtle)"
                      strokeDasharray="3 3"
                    />
                  )}
                </svg>
                <div className="space-y-0.5 border-t border-[var(--color-border-subtle)] pt-1.5">
                  <div className="flex items-center justify-between text-[9.5px] font-mono text-fg-subtle">
                    <span>Underwater Drawdown</span>
                    <span>0% → -{(equityPointsSvg.maxDdSpan * 100).toFixed(1)}%</span>
                  </div>
                  <svg viewBox="0 0 600 65" preserveAspectRatio="none" className="w-full h-14 overflow-visible">
                    <line x1={0} x2={600} y1={6} y2={6} stroke="var(--color-border-subtle)" strokeWidth="1" />
                    <polyline fill="none" stroke="var(--color-state-danger)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" points={equityPointsSvg.ddPoly} />
                  </svg>
                </div>
              </div>
            );
          })()}

          <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)] mb-3">
              Verified Risk & Distribution Metrics
            </h4>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-3 text-xs">
              <div>
                <span className="text-[var(--color-fg-muted)]">Volatility (Ann):</span>
                <span className="ml-2 font-mono font-medium">{(metrics.annualizedVol * 100).toFixed(2)}%</span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Calmar Ratio:</span>
                <span className="ml-2 font-mono font-medium">{metrics.calmarRatio.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Win Rate:</span>
                <span className="ml-2 font-mono font-medium">{(metrics.winRate * 100).toFixed(1)}%</span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Profit Factor:</span>
                <span className="ml-2 font-mono font-medium">{metrics.profitFactor.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Sortino Ratio:</span>
                <span className="ml-2 font-mono font-medium text-task-active">
                  {metrics.sortinoRatio != null ? metrics.sortinoRatio.toFixed(2) : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Downside Deviation:</span>
                <span className="ml-2 font-mono font-medium">
                  {metrics.downsideDeviation != null ? `${(metrics.downsideDeviation * 100).toFixed(2)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Omega Ratio:</span>
                <span className="ml-2 font-mono font-medium text-task-done">
                  {metrics.omegaRatio != null ? metrics.omegaRatio.toFixed(2) : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">CVaR (95% Tail Risk):</span>
                <span className="ml-2 font-mono font-medium text-task-blocked">
                  {metrics.cvar95 != null ? `${(metrics.cvar95 * 100).toFixed(2)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">VaR (95%):</span>
                <span className="ml-2 font-mono font-medium">
                  {metrics.var95 != null ? `${(metrics.var95 * 100).toFixed(2)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Bull / Bear β:</span>
                <span className="ml-2 font-mono font-medium">
                  {metrics.bullBeta != null && metrics.bearBeta != null
                    ? `${metrics.bullBeta.toFixed(2)} / ${metrics.bearBeta.toFixed(2)}`
                    : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Up / Down Capture:</span>
                <span className="ml-2 font-mono font-medium">
                  {metrics.upCapture != null && metrics.downCapture != null
                    ? `${(metrics.upCapture * 100).toFixed(0)}% / ${(metrics.downCapture * 100).toFixed(0)}%`
                    : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--color-fg-muted)]">Trades / Turnover:</span>
                <span className="ml-2 font-mono font-medium">{metrics.turnover.toFixed(1)}</span>
              </div>
            </div>
          </div>

          {metrics.monthlyReturns.length > 0 && (
            <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)] mb-3">
                Monthly Returns Heatmap
              </h4>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2 text-xs font-mono">
                {metrics.monthlyReturns.map((m) => (
                  <div
                    key={`${m.year}-${m.month}`}
                    className={`p-2 rounded border text-center ${
                      m.return_pct >= 0
                        ? 'border-task-active/20 bg-task-active/10 text-task-active'
                        : 'border-task-failed/20 bg-task-failed/10 text-task-failed'
                    }`}
                  >
                    <div className="text-[10px] opacity-70">{m.year}-{String(m.month).padStart(2, '0')}</div>
                    <div className="font-bold">
                      {m.return_pct >= 0 ? '+' : ''}{(m.return_pct * 100).toFixed(2)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </WorkbenchPane>
  );
}
