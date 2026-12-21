import { useState, useEffect, useCallback, useRef } from 'react';
import { Activity, Play, Sparkles, Filter, CheckCircle2, AlertTriangle, Download, Upload } from 'lucide-react';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { NativeSelect } from '@/components/common/NativeSelect';
import { daemonClient } from '@/api/daemon_client';
import { quantSelectionStore, useQuantSelection } from './quantSelectionStore';
import { VERIFIED_HISTORICAL_BENCHMARK_BARS } from './quantBenchmarkData';
import { parseMarketBarsFile } from './marketCsvParser';
import { AlphaSweepPanel } from './AlphaSweepPanel';
import { GridEnginePanel } from './GridEnginePanel';
import { QuantPipelineBar } from './QuantPipelineBar';
import { stripParamComments } from './quantParamParser';
import type { OrcaTabId } from '../workbenchResources';

const QUICK_SYMBOLS = ['SPY', 'BTCUSDT', 'NVDA', 'AAPL'] as const;

interface AlphaStudioPaneProps {
  taskId?: string;
  scopeKey?: string;
  onEnsureTask?: (label: string) => Promise<string | undefined>;
  onShowToast?: (message: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
}

interface AlphaCandidate {
  id: string;
  name: string;
  hypothesis: string;
  formula: string;
  icMean: number;
  icStd: number;
  ir: number;
  qValue?: number;
  classification?: string;
  lookaheadClean: boolean;
  status: 'discovered' | 'verified' | 'rejected';
}

export function AlphaStudioPane({ taskId, scopeKey, onEnsureTask, onShowToast, onAskAgent, onOpenTab }: AlphaStudioPaneProps) {
  const selection = useQuantSelection(scopeKey);
  const [symbol, setSymbol] = useState<string>(selection.symbol || 'SPY');
  const [timeframe, setTimeframe] = useState<string>(selection.timeframe || '1d');
  const [customFormula, setCustomFormula] = useState<string>('');
  const [candidates, setCandidates] = useState<AlphaCandidate[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchingBars, setFetchingBars] = useState<boolean>(false);
  const [importingCsv, setImportingCsv] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [runningBacktest, setRunningBacktest] = useState<boolean>(false);
  const [stopLossPct, setStopLossPct] = useState<number>(5);
  const [takeProfitPct, setTakeProfitPct] = useState<number>(15);
  const [trailingStopPct, setTrailingStopPct] = useState<number>(3);
  const [selectedId, setSelectedId] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeCandidate = candidates.find((c) => c.id === selectedId) || candidates[0];

  const handleDiscover = useCallback(async (targetSym = symbol, targetTf = timeframe, overrideFormula?: string) => {
    setLoading(true);
    setError(null);
    try {
      const cleanFormula = stripParamComments(overrideFormula ?? customFormula);
      const formulas = cleanFormula ? [cleanFormula] : undefined;
      onShowToast?.(`Scanning ${targetSym} (${targetTf}) with Factor DSL & BH-FDR control...`);
      const res = await daemonClient.discoverQuantFactors({
        symbol: targetSym,
        timeframe: targetTf,
        formulas,
      });
      if (res?.candidates && res.candidates.length > 0) {
        const mapped: AlphaCandidate[] = res.candidates.map((c) => ({
          id: c.id,
          name: c.name,
          hypothesis: c.hypothesis,
          formula: c.formula,
          icMean: c.ic_mean,
          icStd: c.ic_std,
          ir: c.ir,
          qValue: c.q_value,
          classification: c.classification,
          lookaheadClean: c.lookahead_clean,
          status: c.status === 'verified' ? 'verified' : 'discovered',
        }));
        setCandidates(mapped);
        setSelectedId(mapped[0].id);
        quantSelectionStore.update({ symbol: targetSym, timeframe: targetTf }, false, scopeKey);
        onShowToast?.(`Evaluated ${res.total_evaluated} factors (${res.passed_fdr} passed BH-FDR q<=0.05)`);
      } else {
        setCandidates([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      onShowToast?.(`Discovery notice: ${msg}`);
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, customFormula, scopeKey, onShowToast]);

  const handleFetchPublicBars = async (overrideSym?: string) => {
    const cleanSym = (overrideSym ?? symbol).trim().toUpperCase();
    if (!cleanSym || fetchingBars) return;
    setSymbol(cleanSym);
    setFetchingBars(true);
    setError(null);
    try {
      const res = await daemonClient.quant.fetchPublicMarketBars({
        symbol: cleanSym,
        timeframe,
        limit: 252,
      });
      const resolvedSym = (res.symbol || cleanSym).toUpperCase();
      const resolvedTf = res.timeframe || timeframe;
      setSymbol(resolvedSym);
      await handleDiscover(resolvedSym, resolvedTf);
      onShowToast?.(`Loaded ${res.stored_bars} ${res.symbol} (${res.timeframe}) bars from ${res.source}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      onShowToast?.(`Live fetch failed: ${msg}`);
    } finally {
      setFetchingBars(false);
    }
  };

  const handleImportCsvOrJson = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || importingCsv) return;
    setImportingCsv(true);
    setError(null);
    try {
      const rawText = await file.text();
      const bars = parseMarketBarsFile(rawText, file.name);
      const inferredFromFile = file.name.replace(/\.[^.]+$/, '').split(/[_\-\s.]/)[0]?.toUpperCase();
      const targetSym = (symbol.trim() || inferredFromFile || 'CUSTOM').toUpperCase();
      setSymbol(targetSym);
      const res = await daemonClient.ingestQuantMarketBars({
        symbol: targetSym,
        timeframe,
        bars,
      });
      await handleDiscover(targetSym, timeframe);
      onShowToast?.(`Imported ${res.stored_bars ?? bars.length} ${targetSym} (${timeframe}) bars from ${file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      onShowToast?.(`CSV/JSON import failed: ${msg}`);
    } finally {
      setImportingCsv(false);
    }
  };

  const handleIngestAndDiscover = async () => {
    setLoading(true);
    try {
      onShowToast?.('Ingesting verified SPY historical benchmark bars...');
      setSymbol('SPY');
      setTimeframe('1d');
      await daemonClient.ingestQuantMarketBars({
        symbol: 'SPY',
        timeframe: '1d',
        bars: VERIFIED_HISTORICAL_BENCHMARK_BARS,
      });
      await handleDiscover('SPY', '1d');
    } catch (err) {
      onShowToast?.(`Ingest failed: ${err instanceof Error ? err.message : String(err)}`);
      setLoading(false);
    }
  };

  useEffect(() => {
    void handleDiscover(selection.symbol || 'SPY', selection.timeframe || '1d');
  }, []);

  useAgentSurfaceSync(() => {
    void handleDiscover(symbol, timeframe);
  });

  const handleRunBacktest = async () => {
    if (!activeCandidate) return;
    setRunningBacktest(true);
    try {
      const effectiveTaskId = taskId || (await onEnsureTask?.(`Quant Backtest · ${activeCandidate.name}`));
      if (!effectiveTaskId) {
        onShowToast?.('Could not initialize a Quant Task for this backtest.');
        return;
      }
      onShowToast?.(`Running deterministic next-bar-open backtest for ${activeCandidate.name}...`);
      const sheet = await daemonClient.submitQuantBacktest({
        strategy_id: activeCandidate.id,
        task_id: effectiveTaskId,
        symbol,
        timeframe,
        formula: activeCandidate.formula,
        trials_count: Math.max(candidates.length, 1),
        stop_loss_pct: Math.max(0, stopLossPct) / 100,
        take_profit_pct: Math.max(0, takeProfitPct) / 100,
        trailing_stop_pct: Math.max(0, trailingStopPct) / 100,
      });
      quantSelectionStore.update(
        {
          strategyId: sheet.strategy_id,
          symbol,
          timeframe,
          formula: activeCandidate.formula,
        },
        true,
        scopeKey
      );
      onShowToast?.(
        `Backtest saved (${sheet.bar_count ?? 0} bars · SR ${sheet.annualized_sharpe.toFixed(2)} · DSR ${sheet.deflated_sharpe.toFixed(2)})`
      );
      const url = `custos://quant/tearsheet?task=${encodeURIComponent(effectiveTaskId)}&strategy=${encodeURIComponent(sheet.strategy_id)}`;
      onOpenTab?.('tearsheet', url, `Tearsheet · ${activeCandidate.name}`);
    } catch (err) {
      onShowToast?.(`Backtest failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunningBacktest(false);
    }
  };

  return (
    <WorkbenchPane
      toolbar={
        <div className="flex flex-wrap items-center justify-between w-full gap-2 text-xs font-semibold text-[var(--color-fg)]">
          <div className="flex items-center gap-2 shrink-0">
            <Activity size={14} className="text-workbench-accent shrink-0" />
            <span>Alpha Studio</span>
            <div className="flex flex-wrap items-center gap-1 ml-1 font-normal">
              {QUICK_SYMBOLS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setSymbol(chip)}
                  title={`Select ${chip}`}
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition cursor-pointer ${
                    symbol.trim().toUpperCase() === chip
                      ? 'border-[var(--color-border-focus)] bg-[var(--color-surface-2)] text-[var(--color-fg)]'
                      : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-normal">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.json"
              className="hidden"
              onChange={(e) => void handleImportCsvOrJson(e)}
            />
            <input
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              placeholder="Symbol (e.g. BTCUSDT, NVDA)"
              aria-label="Market symbol"
              className="w-24 px-2 py-1 text-[11px] font-mono rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]"
            />
            <NativeSelect
              size="sm"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              aria-label="Bar timeframe"
            >
              <option value="1d">1d</option>
              <option value="4h">4h</option>
              <option value="1h">1h</option>
              <option value="15m">15m</option>
            </NativeSelect>
            <button
              type="button"
              disabled={!symbol.trim() || fetchingBars || loading}
              onClick={() => void handleFetchPublicBars()}
              className="flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] disabled:opacity-50 cursor-pointer"
            >
              <Download size={11} className="shrink-0" />
              <span>{fetchingBars ? 'Fetching…' : 'Fetch Live Bars'}</span>
            </button>
            <button
              type="button"
              disabled={importingCsv || loading}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] disabled:opacity-50 cursor-pointer"
            >
              <Upload size={11} className="shrink-0" />
              <span>{importingCsv ? 'Importing…' : 'Import CSV / JSON'}</span>
            </button>
            <input
              type="text"
              value={customFormula}
              onChange={(e) => setCustomFormula(e.target.value)}
              placeholder="Optional DSL (e.g. rsi(14), zscore(20))"
              className="w-40 max-w-full px-2 py-1 text-[11px] font-mono rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]"
            />
            <button
              type="button"
              disabled={loading || !symbol.trim()}
              onClick={() => void handleDiscover()}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-workbench-accent text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles size={11} className="shrink-0" />
              <span>Scan</span>
            </button>
          </div>
        </div>
      }
    >
      <QuantPipelineBar activeStage="alpha" onOpenTab={onOpenTab} />
      <WorkbenchError message={error} onRetry={() => void handleDiscover()} />
      {candidates.length === 0 ? (
        <HumanAgentGuide
          stage="Quant · Step 1 of 4"
          title={loading || fetchingBars ? 'Scanning Market Factors' : 'Alpha Factor Discovery'}
          summary={`Evaluate rank IC, Information Ratio (IR), and Benjamini-Hochberg FDR across closed OHLCV bars for ${symbol || 'SPY'} (${timeframe}).`}
          humanRole="Fetch live public bars for any ticker (e.g. BTCUSDT, NVDA, AAPL, SPY), upload an OHLCV CSV/JSON file, or run the verified SPY offline benchmark."
          agentRole="Ask the Quant Agent in Chat to propose factor formulas, ingest bars, or scan candidates — results appear here automatically."
          busy={loading || fetchingBars}
          askAgentLabel="Ask Agent to Propose Alpha"
          askAgentPrompt={`Propose and evaluate 3 zero-lookahead alpha factor DSL formulas for ${symbol || 'SPY'} (${timeframe}) with economic rationale.`}
          onAskAgent={onAskAgent}
          primaryAction={
            <>
              <div className="flex items-center gap-1 w-full pb-1">
                <span className="text-[11px] text-fg-muted mr-1">Quick pick:</span>
                {QUICK_SYMBOLS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setSymbol(chip)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border transition cursor-pointer ${
                      symbol.trim().toUpperCase() === chip
                        ? 'border-[var(--color-border-focus)] bg-[var(--color-surface-2)] text-fg-editor font-semibold'
                        : 'border-border-subtle bg-surface-1 text-fg-muted hover:bg-surface-2'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!symbol.trim() || fetchingBars || loading}
                onClick={() => void handleFetchPublicBars()}
                className="canvas-open-button"
              >
                <Download size={13} className="shrink-0" />
                <span>{fetchingBars ? 'Fetching…' : `Fetch Live Bars (${symbol.trim() || 'SPY'})`}</span>
              </button>
              <button
                type="button"
                disabled={importingCsv || loading}
                onClick={() => fileInputRef.current?.click()}
                className="canvas-open-button"
              >
                <Upload size={13} className="shrink-0" />
                <span>{importingCsv ? 'Importing…' : 'Import CSV / JSON'}</span>
              </button>
              <button type="button" disabled={loading} onClick={() => void handleIngestAndDiscover()} className="canvas-open-button">
                <Sparkles size={13} className="shrink-0" />
                <span>Ingest Verified SPY Benchmark & Scan</span>
              </button>
            </>
          }
        />
      ) : (
        <div className="flex h-full min-h-0 flex-col bg-canvas text-fg-editor">
          <div className="wb-split flex flex-1 min-h-0">
          <div className="wb-master flex flex-col overflow-y-auto p-3 space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--color-border-subtle)]">
              <span className="text-xs font-semibold text-[var(--color-fg-muted)] uppercase tracking-wider">
                Discovered Alphas ({candidates.length})
              </span>
            </div>
            {candidates.map((alpha) => (
              <button
                key={alpha.id}
                type="button"
                aria-pressed={alpha.id === activeCandidate?.id}
                onClick={() => setSelectedId(alpha.id)}
                className={`w-full p-2.5 rounded-lg border text-left cursor-pointer transition ${
                  alpha.id === activeCandidate?.id
                    ? 'border-[var(--color-border-focus)] bg-[var(--color-surface-2)] shadow-xs'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{alpha.name}</span>
                  {alpha.lookaheadClean && (
                    <span title="Lookahead bias clean">
                      <CheckCircle2 size={12} className="text-task-active shrink-0" />
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--color-fg-muted)]">
                  <span>IC: {(alpha.icMean * 100).toFixed(1)}% · IR: {alpha.ir.toFixed(2)}</span>
                  {alpha.classification && (
                    <span className="text-[10px] font-mono px-1 rounded bg-[var(--color-surface-3)] text-[var(--color-fg-muted)]">
                      {alpha.classification}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="flex flex-1 flex-col overflow-y-auto p-4 space-y-4">
            {activeCandidate ? (
              <>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold">{activeCandidate.name}</h3>
                    {activeCandidate.classification && (
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                          activeCandidate.classification.toLowerCase().includes('reject')
                            ? 'border-task-failed/30 bg-task-failed/10 text-task-failed'
                            : 'border-task-active/30 bg-task-active/10 text-task-active'
                        }`}
                      >
                        FDR {activeCandidate.classification} (q={activeCandidate.qValue != null ? activeCandidate.qValue.toFixed(3) : '—'})
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--color-fg-muted)]">{activeCandidate.hypothesis}</p>
                  <div className="mt-2 text-[11px] font-mono px-2 py-1 rounded bg-[var(--color-surface-2)] text-[var(--color-fg-muted)]">
                    Formula: {activeCandidate.formula} · Universe: {symbol} ({timeframe})
                  </div>
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-3">
                  <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
                    <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Information Coeff (Mean)</div>
                    <div className="mt-1 text-lg font-bold font-mono text-task-active">
                      {activeCandidate.icMean >= 0 ? '+' : ''}{(activeCandidate.icMean * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
                    <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">IC Volatility (Std)</div>
                    <div className="mt-1 text-lg font-bold font-mono">
                      {(activeCandidate.icStd * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
                    <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Information Ratio (IR)</div>
                    <div className="mt-1 text-lg font-bold font-mono text-task-done">
                      {activeCandidate.ir.toFixed(3)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]">
                    <div className="text-[10px] uppercase font-semibold text-[var(--color-fg-muted)]">Lookahead Audit</div>
                    <div
                      className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${
                        activeCandidate.lookaheadClean ? 'text-task-active' : 'text-task-failed'
                      }`}
                    >
                      {activeCandidate.lookaheadClean ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      <span>{activeCandidate.lookaheadClean ? 'Verified Clean' : 'Leak Detected'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="inline-flex items-center gap-1 text-[10.5px] font-mono text-fg-muted">
                    SL%
                    <input type="number" min={0} max={99} step={0.5} value={stopLossPct} onChange={(e) => setStopLossPct(Number(e.target.value) || 0)} className="w-12 rounded border border-border-subtle bg-surface-1 px-1 py-0.5 text-fg-editor" />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10.5px] font-mono text-fg-muted">
                    TP%
                    <input type="number" min={0} max={500} step={1} value={takeProfitPct} onChange={(e) => setTakeProfitPct(Number(e.target.value) || 0)} className="w-12 rounded border border-border-subtle bg-surface-1 px-1 py-0.5 text-fg-editor" />
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10.5px] font-mono text-fg-muted">
                    Trail%
                    <input type="number" min={0} max={99} step={0.5} value={trailingStopPct} onChange={(e) => setTrailingStopPct(Number(e.target.value) || 0)} className="w-12 rounded border border-border-subtle bg-surface-1 px-1 py-0.5 text-fg-editor" />
                  </label>
                  <button
                    type="button"
                    disabled={runningBacktest}
                    onClick={() => void handleRunBacktest()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-workbench-accent text-on-accent text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    <Play size={12} fill="currentColor" />
                    <span>{runningBacktest ? 'Simulating…' : 'Run Zero-Lookahead Backtest → Tearsheet'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      quantSelectionStore.update({ strategyId: activeCandidate.id, symbol, timeframe }, false, scopeKey);
                      onOpenTab?.('risk_audit');
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] text-xs font-medium hover:bg-[var(--color-surface-2)] cursor-pointer"
                  >
                    <Filter size={12} />
                    <span>Audit Risk Metrics</span>
                  </button>
                </div>

                <ArtifactAgentBar
                  title="Quant Co-Creation"
                  sourceTabId="alpha"
                  onAskAgent={onAskAgent}
                  onNavigate={onOpenTab}
                  onShowToast={onShowToast}
                  delegatePersonaId="risk-sentinel"
                  delegatePrompt={`Audit factor "${activeCandidate.name}" (${activeCandidate.formula}) on ${symbol} (${timeframe}): IC=${(activeCandidate.icMean * 100).toFixed(2)}%, IR=${activeCandidate.ir.toFixed(3)}.`}
                  pinSummary={{ kind: 'dataset_handle', title: `Alpha · ${activeCandidate.name}`, content: `Formula: ${activeCandidate.formula}\nSymbol: ${symbol} (${timeframe})\nIC: ${(activeCandidate.icMean * 100).toFixed(2)}% | IR: ${activeCandidate.ir.toFixed(3)}` }}
                  jobActions={[
                    {
                      jobId: 'quant__alpha_discover',
                      label: 'Deep Alpha Job',
                      lens: 'quant',
                      getInputs: () => ({
                        market_data_path: symbol,
                        signal_hypothesis: activeCandidate.formula || customFormula || 'momentum_mean_reversion',
                      }),
                    },
                    {
                      jobId: 'quant__backtest_full',
                      label: 'Full Backtest Job',
                      lens: 'quant',
                      navigateOnSuccess: 'tearsheet',
                      getInputs: () => ({
                        alpha_signal_id: activeCandidate.id,
                        backtest_config_path: `${symbol}:${timeframe}`,
                      }),
                    },
                  ]}
                  steerActions={[
                    {
                      id: 'mutate-alpha',
                      label: 'Mutate & Regularize Formula',
                      tooltip: 'Send factor metrics & formula to Quant Agent to propose regularized variants',
                      prompt: `Inspect alpha candidate "${activeCandidate.name}" on ${symbol} (${timeframe}):\n- Formula: \`${activeCandidate.formula}\`\n- IC Mean: ${(activeCandidate.icMean * 100).toFixed(2)}% | IR: ${activeCandidate.ir.toFixed(3)}${activeCandidate.qValue != null ? ` | BH-FDR q: ${activeCandidate.qValue.toFixed(3)}` : ''}\nPropose 2 regularized zero-lookahead variants and test them with \`quant_factors_discover\`.`,
                    },
                  ]}
                />

                <AlphaSweepPanel
                  symbol={symbol}
                  timeframe={timeframe}
                  formula={customFormula || activeCandidate.formula}
                  onChangeFormula={(next) => setCustomFormula(next)}
                  onScanFormula={(clean) => void handleDiscover(symbol, timeframe, clean)}
                  onShowToast={onShowToast}
                />

                <GridEnginePanel symbol={symbol} onShowToast={onShowToast} />
              </>
            ) : (
              <WorkbenchEmptyState title="No signal selected" description="Select an alpha candidate or run discovery." />
            )}
          </div>
          </div>
        </div>
      )}
    </WorkbenchPane>
  );
}
