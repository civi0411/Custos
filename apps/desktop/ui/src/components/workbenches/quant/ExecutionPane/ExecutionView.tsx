import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Shield, RotateCw, Play } from 'lucide-react';
import { WorkbenchPane } from '@/components/common/WorkbenchPane';
import { daemonClient } from '@/api/daemon_client';
import { quantSelectionStore, useQuantSelection } from '../quantSelectionStore';
import type { ExecutionPaneProps, OrderTicketItem, PositionItem, MarketBar, OrderBookLevel } from './types';
import { VERIFIED_HISTORICAL_BENCHMARK_BARS } from '../quantBenchmarkData';
import { CandlestickChart } from './CandlestickChart';
import { OrderBookLadder } from './OrderBookLadder';
import { OrderTicketForm } from './OrderTicketForm';
import { PositionsTable } from './PositionsTable';
import { OrderTicketsQueue } from './OrderTicketsQueue';

export function ExecutionView({ taskId, scopeKey, onShowToast }: ExecutionPaneProps) {
  const selection = useQuantSelection(scopeKey);
  const activeTaskId = taskId;
  const activeStrategyId = selection.strategyId;
  const [loading, setLoading] = useState<boolean>(false);
  const listRequestSequence = useRef(0);
  const [orders, setOrders] = useState<OrderTicketItem[]>([]);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [strategies, setStrategies] = useState<Awaited<ReturnType<typeof daemonClient.listQuantStrategies>>['strategies']>([]);

  // Order Ticket Form State
  const [ticketSymbol, setTicketSymbol] = useState<string>(selection.symbol || 'SPY');
  const [ticketDirection, setTicketDirection] = useState<'buy' | 'sell' | 'sell_short' | 'buy_to_cover'>('buy');
  const [ticketQty, setTicketQty] = useState<number>(10);
  const [ticketPrice, setTicketPrice] = useState<number>(500.0);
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

  // Candlestick Chart State
  const [timeframe, setTimeframe] = useState<string>(selection.timeframe || '1d');
  const [bars, setBars] = useState<MarketBar[]>([]);

  // Ingesting pipeline modal/drawer
  const [pipelineRunning, setPipelineRunning] = useState<boolean>(false);

  // Generate or load market bars for chart
  const loadMarketBars = useCallback(async (sym: string, tf: string) => {
    try {
      const res = await daemonClient.getQuantMarketBars({ symbol: sym, timeframe: tf });
      if (res && res.bars && res.bars.length > 0) {
        setBars(res.bars);
        const lastClose = res.bars[res.bars.length - 1]?.close;
        if (typeof lastClose === 'number' && Number.isFinite(lastClose) && lastClose > 0) {
          setTicketPrice(Number(lastClose.toFixed(2)));
        }
        return;
      }
    } catch {
      // Ignored
    }
    setBars([]);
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
      onShowToast?.(`Stored ${VERIFIED_HISTORICAL_BENCHMARK_BARS.length} verified SPY benchmark bars in SQLite data store.`);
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
    void daemonClient.listQuantStrategies().then((res) => setStrategies(res?.strategies ?? [])).catch(() => {});
  }, [ticketSymbol, timeframe, loadMarketBars, fetchOrderBook]);

  // Order Book L2 Calculations around ticketPrice (server-authoritative with synthetic fallback)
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
        setPositions(
          posRes.positions.map((p) => {
            const markPrice =
              p.symbol === ticketSymbol && typeof latestBarClose === 'number' && latestBarClose > 0
                ? latestBarClose
                : p.avg_entry_price;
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
  }, [ticketSymbol, latestBarClose, activeTaskId, activeStrategyId]);

  useEffect(() => {
    void fetchOrdersAndPositions();
  }, [fetchOrdersAndPositions, selection.revision]);

  useEffect(() => {
    setGateVerdict(null);
  }, [ticketSymbol, ticketDirection, ticketQty, ticketPrice, activeStrategyId, activeTaskId]);

  const handleEvaluateGate = async () => {
    if (!activeTaskId || !activeStrategyId) {
      setGateVerdict(null);
      onShowToast?.('Select a Task and strategy before checking the pre-trade gate.');
      return;
    }
    try {
      onShowToast?.(`Checking Pre-Trade Risk Gate for ${ticketSymbol}...`);
      const res = await daemonClient.evaluateQuantGate({
        task_id: activeTaskId,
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
    if (gateVerdict !== 'Pass') {
      onShowToast?.('Run a successful pre-trade gate for the current ticket before creating an order.');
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
    if (gateVerdict !== 'Pass') {
      onShowToast?.('Run a successful pre-trade gate before approving an order.');
      return;
    }
    try {
      const approvedOrder = orders.find((o) => o.id === orderId);
    if (!approvedOrder || approvedOrder.strategy_id !== activeStrategyId) {
      onShowToast?.('This order is outside the selected strategy. Refresh the scoped order list.');
      return;
    }
      const execPrice =
        approvedOrder && approvedOrder.symbol === ticketSymbol && typeof latestBarClose === 'number'
          ? latestBarClose
          : ticketPrice;
      const res = await daemonClient.approveQuantOrder({
        order_id: orderId,
        permit_id: 'auto_issue',
        task_id: activeTaskId,
        execute_paper: true,
        execution_price: execPrice,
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
    try {
      const res = await daemonClient.triggerQuantKillSwitch({
        reason: 'Operator Emergency Kill-Switch Triggered via Execution Pane',
      });
      await fetchOrdersAndPositions();
      quantSelectionStore.notifyMutation(scopeKey);
      onShowToast?.(
        `Local stop: cancelled ${res.cancelled_orders_count} draft orders; ${res.dispatchable_orders_unchanged} approved/routed orders unchanged. Broker was not contacted.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowToast?.(`Emergency kill-switch failed: ${msg}`);
    }
  };

  const circuitBreakers = [
    { rule: 'Max Single Order Notional', threshold: '$50,000', action: 'Enforced by PreTradeDecisionGate' },
    { rule: 'Max Daily Executed Notional', threshold: '$250,000', action: 'Summed from persisted paper/live fills' },
    { rule: 'Task Max Drawdown Stop', threshold: '20.0%', action: 'Reject new entries when breached' },
  ];

  return (
    <WorkbenchPane
      toolbar={
        <div className="flex items-center justify-between w-full px-3 py-1.5 text-xs font-semibold text-[var(--color-fg)]">
          <div className="flex items-center gap-2">
            <Play size={14} className="text-workbench-accent" />
            <span>Algorithmic & Discretionary Execution Hub</span>
            <span className="px-1.5 py-0.5 rounded bg-task-blocked/15 text-task-blocked border border-task-blocked/30 font-mono text-[10px]">
              PAPER / SIMULATION
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchOrdersAndPositions()}
              className="flex items-center gap-1.5 px-2 py-1 rounded bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] text-xs font-medium text-[var(--color-fg-muted)]"
            >
              <RotateCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleKillSwitch}
              className="px-2.5 py-1 rounded-md border border-task-failed/40 text-task-failed text-xs font-semibold hover:bg-task-failed/20"
              title="Cancel all draft and pending orders immediately"
            >
              Emergency Kill-Switch
            </button>
          </div>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4 bg-[var(--color-canvas)] text-[var(--color-fg)]">
        {(!activeTaskId || !activeStrategyId) && (
          <div role="status" className="rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs text-[var(--color-fg-muted)]">
            Select a real Task and strategy to load scoped orders and positions. Order actions stay unavailable until risk evidence passes.
          </div>
        )}
        {strategies.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <span className="text-[10px] font-mono uppercase tracking-wider text-fg-subtle shrink-0">Strategy Bots:</span>
            {strategies.map((bot) => {
              const isSelected = bot.id === activeStrategyId;
              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => {
                    quantSelectionStore.update({ strategyId: bot.id, symbol: bot.symbol, timeframe: bot.timeframe }, false, scopeKey);
                    setTicketSymbol(bot.symbol);
                    setTimeframe(bot.timeframe);
                  }}
                  className={`flex items-center gap-2 px-2.5 py-1 rounded-md border text-[11px] shrink-0 transition cursor-pointer ${
                    isSelected
                      ? 'border-border-subtle bg-surface-2 text-fg-editor'
                      : 'border-border-subtle bg-surface-2/40 text-fg-muted hover:bg-surface-3'
                  }`}
                >
                  <span className={`size-1.5 rounded-full ${bot.status === 'running' ? 'bg-task-active' : 'bg-task-unknown'}`} />
                  <span className="font-medium">{bot.name}</span>
                  <span className="font-mono text-[10px] text-fg-subtle">{bot.symbol} · {bot.timeframe}</span>
                  {typeof bot.latest_sharpe === 'number' && (
                    <span className="font-mono text-[10px] text-task-active">SR {bot.latest_sharpe.toFixed(2)}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <CandlestickChart
          ticketSymbol={ticketSymbol}
          ticketPrice={ticketPrice}
          timeframe={timeframe}
          bars={bars}
          pipelineRunning={pipelineRunning}
          onTimeframeChange={setTimeframe}
          onIngestBenchmark={() => handleIngestBenchmarkData(ticketSymbol, timeframe)}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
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

        <PositionsTable
          positions={positions}
          onClosePosition={handleClosePosition}
        />

        <OrderTicketsQueue
          orders={orders}
          onApproveOrder={handleApproveOrder}
          onCreateOrder={handleCreateOrder}
        />

        {/* Circuit Breakers & Kill-Switches */}
        <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-fg-muted)] uppercase tracking-wider">
            <Shield size={14} className="text-task-blocked" />
            <span>Active Circuit Breakers & Guard Thresholds</span>
          </div>
          <div className="grid grid-cols-3 gap-3 pt-1">
            {circuitBreakers.map((cb, idx) => (
              <div key={idx} className="p-3 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)]">
                <div className="text-xs font-semibold text-[var(--color-fg)]">{cb.rule}</div>
                <div className="mt-1 text-[11px] text-task-blocked font-mono">Limit: {cb.threshold}</div>
                <div className="mt-0.5 text-[10px] text-[var(--color-fg-muted)]">{cb.action}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </WorkbenchPane>
  );
}
