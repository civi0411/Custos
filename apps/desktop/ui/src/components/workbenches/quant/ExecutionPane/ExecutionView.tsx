import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { RotateCw, Play, Shield, Sparkles } from 'lucide-react';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { EXECUTION_CIRCUIT_BREAKERS, ExecutionGuardsSection } from './ExecutionGuardsSection';
import { TriggersPanel } from './TriggersPanel';
import { WorkbenchPane } from '@/components/common/WorkbenchPane';
import { useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { quantSelectionStore, useQuantSelection } from '../quantSelectionStore';
import type { ExecutionPaneProps, OrderTicketItem, PositionItem, MarketBar, OrderBookLevel } from './types';
import { VERIFIED_HISTORICAL_BENCHMARK_BARS } from '../quantBenchmarkData';
import { CandlestickChart } from './CandlestickChart';
import { OrderBookLadder } from './OrderBookLadder';
import { QuantPipelineBar } from '../QuantPipelineBar';
import { OrderTicketForm } from './OrderTicketForm';
import { PositionsTable } from './PositionsTable';
import { OrderTicketsQueue } from './OrderTicketsQueue';

export function ExecutionView({ taskId, scopeKey, onEnsureTask, onShowToast, onAskAgent, onOpenTab }: ExecutionPaneProps) {
  const { openInspectorTab } = useAppContext();
  const selection = useQuantSelection(scopeKey);
  const [resolvedAutoTaskId, setResolvedAutoTaskId] = useState<string | undefined>(undefined);
  const activeTaskId = taskId || resolvedAutoTaskId;
  const activeStrategyId = selection.strategyId;
  const [loading, setLoading] = useState<boolean>(false);
  const listRequestSequence = useRef(0);
  const [orders, setOrders] = useState<OrderTicketItem[]>([]);
  const [positions, setPositions] = useState<PositionItem[]>([]);

  // Order Ticket Form State
  const [ticketSymbol, setTicketSymbol] = useState<string>(selection.symbol || 'SPY');
  const [ticketDirection, setTicketDirection] = useState<'buy' | 'sell' | 'sell_short' | 'buy_to_cover'>('buy');
  const [ticketQty, setTicketQty] = useState<number>(10);
  const [ticketPrice, setTicketPrice] = useState<number | null>(null);
  const [gateVerdict, setGateVerdict] = useState<string | null>(null);
  const [serverOrderBook, setServerOrderBook] = useState<{
    symbol: string;
    mid_price: number;
    spread: number;
    spread_bps: number;
    microprice: number;
    imbalance_pct: number;
    data_mode?: string;
    asks: Array<{ price: number; size: number; total: number }>;
    bids: Array<{ price: number; size: number; total: number }>;
    timestamp: number;
  } | null>(null);

  const [timeframe, setTimeframe] = useState<string>(selection.timeframe || '1d');
  const [bars, setBars] = useState<MarketBar[]>([]);
  const [fills, setFills] = useState<Array<{ fill_id: string; symbol: string; direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover'; price: number; quantity: number; timestamp: number }>>([]);
  const [markPriceBySymbol, setMarkPriceBySymbol] = useState<Record<string, number>>({});
  const [pipelineRunning, setPipelineRunning] = useState<boolean>(false);
  const loadMarketBars = useCallback(async (sym: string, tf: string) => {
    try {
      const res = await daemonClient.getQuantMarketBars({ symbol: sym, timeframe: tf });
      if (res?.bars?.length) {
        setBars(res.bars);
        const lastClose = res.bars[res.bars.length - 1]?.close;
        if (typeof lastClose === 'number' && Number.isFinite(lastClose) && lastClose > 0) {
          setTicketPrice(Number(lastClose.toFixed(2)));
          setMarkPriceBySymbol((prev) => (prev[sym] === lastClose ? prev : { ...prev, [sym]: lastClose }));
        }
        return;
      }
    } catch { /* ignored */ }
    setBars([]);
    setTicketPrice(null);
  }, []);

  useEffect(() => {
    if (selection.symbol && selection.symbol !== ticketSymbol) {
      setTicketSymbol(selection.symbol);
    }
    if (selection.timeframe && selection.timeframe !== timeframe) {
      setTimeframe(selection.timeframe);
    }
  }, [selection.symbol, selection.timeframe]);

  const handleIngestBenchmarkData = async (sym: string, tf: string) => {
    if (sym !== 'SPY') {
      onShowToast?.(`Benchmark dataset is only calibrated for SPY (1d). Connect an exchange feed or upload verified OHLCV data for ${sym}.`);
      return;
    }

    const targetTf = '1d';
    if (tf !== targetTf) {
      onShowToast?.(`SPY benchmark data is daily (1d). Ingesting as 1d and aligning view from ${tf} to 1d.`);
      setTimeframe(targetTf);
    }

    setPipelineRunning(true);
    try {
      onShowToast?.(`Ingesting verified SPY benchmark bars (${targetTf})...`);
      await daemonClient.ingestQuantMarketBars({
        symbol: 'SPY',
        timeframe: targetTf,
        bars: VERIFIED_HISTORICAL_BENCHMARK_BARS,
      });
      onShowToast?.(`Stored ${VERIFIED_HISTORICAL_BENCHMARK_BARS.length} verified SPY benchmark bars in local market store.`);
      await loadMarketBars('SPY', targetTf);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Ingest failed: ${msg}`);
    } finally {
      setPipelineRunning(false);
    }
  };

  const fetchOrderBook = useCallback(async (sym: string) => {
    try {
      const res = await daemonClient.getQuantOrderBook({ symbol: sym, depth: 5 });
      if (res && res.asks && res.bids) {
        setServerOrderBook(res);
      }
    } catch {
      // Ignored
    }
  }, []);

  useEffect(() => {
    void loadMarketBars(ticketSymbol, timeframe);
    void fetchOrderBook(ticketSymbol);
    daemonClient
      .listQuantFills({ symbol: ticketSymbol, task_id: activeTaskId, strategy_id: activeStrategyId, limit: 100 })
      .then((res) => { if (Array.isArray(res?.fills)) setFills(res.fills); })
      .catch(() => setFills([]));
  }, [ticketSymbol, timeframe, activeTaskId, activeStrategyId, loadMarketBars, fetchOrderBook]);

  // Order Book levels are server-authoritative and remain empty when no feed is connected.
  const orderBook = useMemo(() => {
    if (serverOrderBook && serverOrderBook.symbol === ticketSymbol && serverOrderBook.asks.length > 0) {
      const maxDepth = Math.max(
        serverOrderBook.asks[serverOrderBook.asks.length - 1]?.total || 1,
        serverOrderBook.bids[serverOrderBook.bids.length - 1]?.total || 1,
        1
      );
      return {
        asks: serverOrderBook.asks.map((a) => ({
          price: a.price,
          size: a.size,
          depth: a.total,
          depthPct: Math.round((a.total / maxDepth) * 100),
        })),
        bids: serverOrderBook.bids.map((b) => ({
          price: b.price,
          size: b.size,
          depth: b.total,
          depthPct: Math.round((b.total / maxDepth) * 100),
        })),
        spread: serverOrderBook.spread,
        spreadBps: serverOrderBook.spread_bps,
        microprice: serverOrderBook.microprice,
      };
    }

    return {
      asks: [] as Array<OrderBookLevel & { depthPct: number }>,
      bids: [] as Array<OrderBookLevel & { depthPct: number }>,
      spread: 0,
      spreadBps: 0,
      microprice: 0,
    };
  }, [serverOrderBook, ticketSymbol]);

  const latestBarClose = bars.length > 0 ? bars[bars.length - 1]?.close : undefined;

  const fetchOrdersAndPositions = useCallback(async () => {
    const requestId = ++listRequestSequence.current;
    if (!activeTaskId || !activeStrategyId) {
      setOrders([]);
      setPositions([]);
      setLoading(false);
      return;
    }
    setOrders([]);
    setPositions([]);
    setLoading(true);
    try {
      const [ordersRes, posRes] = await Promise.all([
        daemonClient.listQuantOrders({ task_id: activeTaskId, strategy_id: activeStrategyId }),
        daemonClient.listQuantPositions({ task_id: activeTaskId, strategy_id: activeStrategyId }),
      ]);
      if (requestId !== listRequestSequence.current) return;
      if (ordersRes?.orders) {
        setOrders(ordersRes.orders);
      }
      if (posRes?.positions) {
        const missingSymbols = Array.from(
          new Set(
            posRes.positions
              .map((p) => p.symbol)
              .filter((s) => s !== ticketSymbol && !(markPriceBySymbol[s] > 0))
          )
        );
        const fetchedMarks: Record<string, number> = { ...markPriceBySymbol };
        if (typeof latestBarClose === 'number' && latestBarClose > 0) {
          fetchedMarks[ticketSymbol] = latestBarClose;
        }
        if (missingSymbols.length > 0) {
          const markResults = await Promise.all(
            missingSymbols.map(async (sym) => {
              try {
                const res = await daemonClient.getQuantMarketBars({ symbol: sym, timeframe, limit: 1 });
                const close = res?.bars?.[res.bars.length - 1]?.close;
                return [sym, typeof close === 'number' && close > 0 ? close : 0] as const;
              } catch {
                return [sym, 0] as const;
              }
            })
          );
          if (requestId !== listRequestSequence.current) return;
          let updated = false;
          for (const [sym, price] of markResults) {
            if (price > 0) {
              fetchedMarks[sym] = price;
              updated = true;
            }
          }
          if (updated) {
            setMarkPriceBySymbol((prev) => ({ ...prev, ...fetchedMarks }));
          }
        }
        setPositions(
          posRes.positions.map((p) => {
            const knownMark = fetchedMarks[p.symbol];
            const markPrice =
              typeof knownMark === 'number' && knownMark > 0 ? knownMark : p.avg_entry_price;
            const sign = p.direction === 'short' ? -1 : 1;
            const unrealizedPnl = (markPrice - p.avg_entry_price) * p.quantity * sign;
            return {
              symbol: p.symbol,
              direction: p.direction === 'short' ? 'short' : 'long',
              quantity: p.quantity,
              entryPrice: p.avg_entry_price,
              markPrice,
              unrealizedPnl,
            };
          })
        );
      }
    } catch {
      // Clean fallback if daemon has no stored orders/positions yet
    } finally {
      if (requestId === listRequestSequence.current) setLoading(false);
    }
  }, [ticketSymbol, timeframe, latestBarClose, markPriceBySymbol, activeTaskId, activeStrategyId]);

  useEffect(() => {
    void fetchOrdersAndPositions();
  }, [fetchOrdersAndPositions, selection.revision]);

  const expectedAutoTaskIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeTaskId && activeTaskId === expectedAutoTaskIdRef.current) {
      expectedAutoTaskIdRef.current = null;
      return;
    }
    setGateVerdict(null);
  }, [ticketSymbol, ticketDirection, ticketQty, ticketPrice, activeStrategyId, activeTaskId]);

  const handleEvaluateGate = async () => {
    if (!activeStrategyId) {
      setGateVerdict(null);
      onShowToast?.('Select a strategy in Alpha Studio or the sidebar before checking the pre-trade gate.');
      return;
    }
    try {
      const effectiveTaskId = activeTaskId || (await onEnsureTask?.(`Quant Execution · ${ticketSymbol}`));
      if (!effectiveTaskId) {
        setGateVerdict(null);
        onShowToast?.('Could not initialize a Quant Task for pre-trade verification.');
        return;
      }
      if (!activeTaskId) {
        expectedAutoTaskIdRef.current = effectiveTaskId;
        setResolvedAutoTaskId(effectiveTaskId);
      }
      if (ticketPrice == null || !Number.isFinite(ticketPrice) || ticketPrice <= 0) {
        onShowToast?.('No verified price data for this symbol. Sync market bars or enter a limit price first.');
        return;
      }
      onShowToast?.(`Checking Pre-Trade Risk Gate for ${ticketSymbol}...`);
      const res = await daemonClient.evaluateQuantGate({
        task_id: effectiveTaskId,
        strategy_id: activeStrategyId,
        symbol: ticketSymbol,
        direction: ticketDirection,
        estimated_price: ticketPrice,
        quantity: ticketQty,
        daily_executed_notional: undefined,
        current_drawdown: undefined,
        consecutive_losses: undefined,
      });
      setGateVerdict(res.outcome.status);
      onShowToast?.(`Gate Verdict: ${res.outcome.status} (${res.outcome.details.reason})`);
    } catch (err: unknown) {
      setGateVerdict(null);
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Gate check failed: ${msg}`);
    }
  };

  const handleCreateOrder = async () => {
    if (!activeTaskId || !activeStrategyId) {
      onShowToast?.('Select a Task and a real strategy before drafting an order.');
      return;
    }
    if (gateVerdict !== 'Pass' && gateVerdict !== 'BypassExitImmunity') {
      onShowToast?.('Run a successful pre-trade gate for the current ticket before creating an order.');
      return;
    }
    if (ticketPrice == null || !Number.isFinite(ticketPrice) || ticketPrice <= 0) {
      onShowToast?.('Enter a valid limit price or sync verified market bars before drafting an order.');
      return;
    }
    setLoading(true);
    try {
      onShowToast?.(`Submitting ${ticketDirection.toUpperCase()} ${ticketQty} ${ticketSymbol}...`);
      const res = await daemonClient.createQuantOrders({
        strategy_id: activeStrategyId,
        task_id: activeTaskId,
        orders: [
          {
            symbol: ticketSymbol,
            direction: ticketDirection,
            quantity: ticketQty,
            target_weight: 0.05,
            limit_price: ticketPrice,
            estimated_slippage_bps: 2.0,
          },
        ],
      });
      if (res.created_orders && res.created_orders.length > 0) {
        await fetchOrdersAndPositions();
        quantSelectionStore.notifyMutation(scopeKey);
        onShowToast?.(`Order ticket drafted: ${res.created_orders[0].id}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Failed to draft order: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  const handleApproveOrder = async (orderId: string) => {
    if (!activeTaskId) {
      onShowToast?.('Select the Task that owns this order before approving it.');
      return;
    }
    try {
      const approvedOrder = orders.find((o) => o.id === orderId);
      if (!approvedOrder || approvedOrder.strategy_id !== activeStrategyId) {
        onShowToast?.('This order is outside the selected strategy. Refresh the scoped order list.');
        return;
      }
      const execPrice =
        approvedOrder.symbol === ticketSymbol && typeof latestBarClose === 'number'
          ? latestBarClose
          : (approvedOrder.limit_price ?? ticketPrice);
      const res = await daemonClient.approveQuantOrder({
        order_id: orderId,
        permit_id: 'auto_issue',
        task_id: activeTaskId,
        execute_paper: true,
        execution_price: execPrice ?? undefined,
      });
      await fetchOrdersAndPositions();
      quantSelectionStore.notifyMutation(scopeKey);
      onShowToast?.(`Order ${orderId} settled (${res.status}) with permit ${res.permit_id}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Approval failed: ${msg}`);
    }
  };

  const handleClosePosition = async (pos: PositionItem) => {
    if (!activeTaskId || !activeStrategyId) {
      onShowToast?.('Select a Task and strategy before closing a position.');
      return;
    }
    try {
      onShowToast?.(`Closing position ${pos.symbol} (Exit Immunity Active)...`);
      const res = await daemonClient.closeQuantPosition({
        strategy_id: activeStrategyId,
        task_id: activeTaskId,
        symbol: pos.symbol,
        direction: pos.direction,
        quantity: pos.quantity,
        mark_price: pos.markPrice,
        permit_id: 'auto_issue',
        execute_paper: true,
      });
      await fetchOrdersAndPositions();
      quantSelectionStore.notifyMutation(scopeKey);
      onShowToast?.(
        `Closed ${pos.symbol} (${res.gate_outcome?.status ?? 'BypassExitImmunity'}) — order ${res.ticket?.id ?? 'queued'} (${res.ticket?.status ?? 'filled'})`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Close position failed: ${msg}`);
    }
  };

  const handleKillSwitch = async () => {
    const ok = await confirmDialog({
      title: 'Trigger Emergency Kill-Switch',
      message: 'Immediately cancel all draft and pending orders for this session?',
      confirmLabel: 'Trigger Kill-Switch',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await daemonClient.triggerQuantKillSwitch({
        reason: 'Operator Emergency Kill-Switch Triggered via Execution Pane',
      });
      await fetchOrdersAndPositions();
      quantSelectionStore.notifyMutation(scopeKey);
      onShowToast?.(
        `Local stop: cancelled ${res.cancelled_orders_count} draft orders; ${res.dispatchable_orders_unchanged} approved/routed orders unchanged.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Emergency kill-switch failed: ${msg}`);
    }
  };

  const circuitBreakers = EXECUTION_CIRCUIT_BREAKERS;

  const [activeSection, setActiveSection] = useState<'trade' | 'positions' | 'guards'>('trade');
  useAgentSurfaceSync(() => {
    void fetchOrdersAndPositions();
    void loadMarketBars(ticketSymbol, timeframe);
    void fetchOrderBook(ticketSymbol);
  });

  return (
    <WorkbenchPane
      toolbar={
        <div className="flex flex-wrap items-center justify-between w-full gap-2 text-xs text-fg-editor">
          <div className="flex items-center gap-2 min-w-0">
            <Play size={13} className="text-workbench-accent shrink-0" />
            <span className="shrink-0 px-1.5 py-0.5 rounded bg-task-blocked/15 text-task-blocked border border-task-blocked/30 font-mono text-[10px]">
              PAPER
            </span>
            <div className="wb-segmented" role="tablist" aria-label="Execution focus sections">
              {([
                ['trade', 'Trade'],
                ['positions', `Positions (${positions.length + orders.length})`],
                ['guards', `Guards (${circuitBreakers.length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeSection === key}
                  onClick={() => setActiveSection(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchOrdersAndPositions()}
              className="wb-icon-button disabled:opacity-50"
              title="Refresh orders & positions"
              aria-label="Refresh orders and positions"
            >
              <RotateCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={() => openInspectorTab('live_risk')}
              className="px-2 py-1 rounded-md border border-border-subtle bg-surface-2 text-fg-editor text-[11px] font-medium hover:bg-surface-3 cursor-pointer"
              title="Open Live Risk inspector (orders, positions & emergency kill-switch)"
            >
              Live Risk →
            </button>
            <button
              type="button"
              onClick={() => void handleKillSwitch()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-task-failed/40 text-task-failed text-[11px] font-semibold hover:bg-task-failed/15 cursor-pointer"
              title="Cancel all draft and pending orders immediately"
            >
              <Shield size={12} />
              <span>Kill-Switch</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4 bg-canvas text-fg-editor">
        <QuantPipelineBar activeStage="execution" onOpenTab={onOpenTab} />
        {!activeStrategyId && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle/50 pb-2.5 text-xs text-fg-muted">
            <span>
              <strong className="text-fg-editor">Step 4 · Paper Execution Desk:</strong> Select a backtested strategy in Alpha Studio first so orders attach to verified risk permits (Agent-drafted orders require your explicit Approve before fill).
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenTab && (
                <button
                  type="button"
                  onClick={() => onOpenTab('alpha')}
                  className="rounded-md bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
                >
                  Select Strategy in Alpha Studio
                </button>
              )}
              {onAskAgent && (
                <button
                  type="button"
                  onClick={() => onAskAgent(`Prepare a paper trade plan for ${ticketSymbol} (${timeframe}) and check pre-trade risk gates.`)}
                  className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
                >
                  <Sparkles size={11} className="text-workbench-accent" />
                  <span>Ask Agent</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeSection === 'trade' && (
          <>
            <CandlestickChart
              ticketSymbol={ticketSymbol}
              ticketPrice={ticketPrice}
              timeframe={timeframe}
              bars={bars}
              fills={fills}
              pipelineRunning={pipelineRunning}
              onTimeframeChange={setTimeframe}
              onIngestBenchmark={() => handleIngestBenchmarkData(ticketSymbol, timeframe)}
            />

            <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
              <OrderBookLadder
                ticketSymbol={ticketSymbol}
                orderBook={orderBook}
                dataMode={serverOrderBook?.data_mode}
                onSelectPrice={(price, dir) => {
                  setTicketPrice(price);
                  setTicketDirection(dir);
                  onShowToast?.(`Quoting ${dir === 'buy' ? 'Buy @ Ask' : 'Sell @ Bid'} $${price}`);
                }}
              />

              <OrderTicketForm
                ticketSymbol={ticketSymbol}
                ticketDirection={ticketDirection}
                ticketQty={ticketQty}
                ticketPrice={ticketPrice}
                gateVerdict={gateVerdict}
                loading={loading}
                onSymbolChange={setTicketSymbol}
                onDirectionChange={setTicketDirection}
                onQtyChange={setTicketQty}
                onPriceChange={setTicketPrice}
                onCheckGate={handleEvaluateGate}
                onDraftOrder={handleCreateOrder}
              />
            </div>
          </>
        )}

        {activeSection === 'positions' && (
          <>
            <PositionsTable
              positions={positions}
              onClosePosition={handleClosePosition}
            />

            <OrderTicketsQueue
              orders={orders}
              onApproveOrder={handleApproveOrder}
              onCreateOrder={() => setActiveSection('trade')}
              onAskAgent={onAskAgent}
            />
          </>
        )}

        {activeSection === 'guards' && (
          <div className="space-y-4">
            <ExecutionGuardsSection gatePassed={selection.gatePassed ?? null} gateReason={gateVerdict} />
            <TriggersPanel symbol={ticketSymbol} strategyId={activeStrategyId} onShowToast={onShowToast} />
          </div>
        )}
      </div>
    </WorkbenchPane>
  );
}
