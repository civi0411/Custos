import type { DaemonTransport } from '../transport';
import type {
  QuantIndicatorsResult,
  RunStrategySweepParams,
  StrategySweepResult,
} from './quant_types';

export type * from './quant_types';
export type { DaemonTransport };

export class QuantClient {
  constructor(private transport: DaemonTransport) {}

  async submitQuantBacktest(params: {
    strategy_id: string;
    task_id: string;
    symbol?: string;
    timeframe?: string;
    formula?: string;
    fast_period?: number;
    slow_period?: number;
    target_weight?: number;
    stop_loss_pct?: number;
    take_profit_pct?: number;
    trailing_stop_pct?: number;
    annualized_sharpe?: number;
    max_drawdown?: number;
    total_return?: number;
    trials_count?: number;
    sample_length?: number;
    volatility?: number;
    win_rate?: number;
    profit_factor?: number;
    turnover?: number;
  }): Promise<{
    id: string;
    strategy_id: string;
    annualized_sharpe: number;
    deflated_sharpe: number;
    max_drawdown: number;
    total_return: number;
    calmar_ratio: number;
    annualized_volatility: number;
    win_rate: number;
    profit_factor: number;
    turnover: number;
    sortino_ratio?: number;
    downside_deviation?: number;
    omega_ratio?: number;
    cvar_95?: number;
    var_95?: number;
    bull_beta?: number;
    bear_beta?: number;
    up_capture?: number;
    down_capture?: number;
    lookahead_clean?: boolean;
    start_timestamp?: number | null;
    end_timestamp?: number | null;
    bar_count?: number;
    monthly_returns?: Array<{ year: number; month: number; return_pct: number }>;
    equity_curve?: Array<{ timestamp: number; equity: number; drawdown: number }>;
  }> {
    return this.transport.request('v1.quant.backtest.submit', params);
  }

  async getQuantTearsheet(strategy_id: string, task_id: string): Promise<{
    id: string;
    strategy_id: string;
    annualized_sharpe: number;
    deflated_sharpe: number;
    max_drawdown: number;
    total_return: number;
    calmar_ratio: number;
    annualized_volatility: number;
    win_rate: number;
    profit_factor: number;
    turnover: number;
    sortino_ratio?: number;
    downside_deviation?: number;
    omega_ratio?: number;
    cvar_95?: number;
    var_95?: number;
    bull_beta?: number;
    bear_beta?: number;
    up_capture?: number;
    down_capture?: number;
    lookahead_clean?: boolean;
    start_timestamp?: number | null;
    end_timestamp?: number | null;
    bar_count?: number;
    monthly_returns?: Array<{ year: number; month: number; return_pct: number }>;
    equity_curve?: Array<{ timestamp: number; equity: number; drawdown: number }>;
  }> {
    return this.transport.request('v1.quant.tearsheet.get', { strategy_id, task_id });
  }

  async runStrategySweep(params: RunStrategySweepParams): Promise<StrategySweepResult> {
    const pinned = params.expected_candidate_revision || params.expected_dataset_revision || params.expected_split_revision;
    return this.transport.request(pinned ? 'v1.quant.sweep.evaluate' : 'v1.quant.sweep.run', params);
  }

  async createQuantOrders(params: {
    strategy_id: string;
    task_id: string;
    orders: Array<{
      symbol: string;
      direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
      quantity: number;
      target_weight: number;
      limit_price?: number;
      estimated_slippage_bps?: number;
    }>;
  }): Promise<{
    created_orders: Array<{
      id: string;
      strategy_id: string;
      symbol: string;
      direction: string;
      quantity: number;
      target_weight: number;
      status: string;
    }>;
  }> {
    return this.transport.request('v1.quant.orders.create', params);
  }

  async listQuantOrders(params?: {
    strategy_id?: string;
    task_id?: string;
  }): Promise<{
    orders: Array<{
      id: string;
      strategy_id: string;
      symbol: string;
      direction: string;
      quantity: number;
      target_weight: number;
      status: string;
      permit_id?: string;
    }>;
  }> {
    return this.transport.request('v1.quant.orders.list', params || {});
  }

  async approveQuantOrder(params: {
    order_id: string;
    permit_id: string;
    task_id?: string;
    execute_paper?: boolean;
    execution_price?: number;
  }): Promise<{
    status: string;
    permit_id: string;
    idempotency_key?: string;
    outbox_action_id?: string;
    fill?: any;
  }> {
    return this.transport.request('v1.quant.orders.approve', params);
  }

  async closeQuantPosition(params: {
    strategy_id: string;
    task_id: string;
    symbol: string;
    direction: string;
    quantity: number;
    mark_price: number;
    permit_id?: string;
    execute_paper?: boolean;
  }): Promise<{
    gate_outcome: { status: string; details: { reason: string } };
    ticket: any;
    fill?: any;
  }> {
    return this.transport.request('v1.quant.orders.close_position', params);
  }

  async discoverQuantFactors(params?: {
    symbol?: string;
    timeframe?: string;
    formulas?: string[];
  }): Promise<{
    symbol: string;
    timeframe: string;
    candidates: Array<{
      id: string;
      name: string;
      hypothesis: string;
      formula: string;
      ic_mean: number;
      ic_std: number;
      ir: number;
      q_value: number;
      classification: string;
      lookahead_clean: boolean;
      status: string;
    }>;
    total_evaluated: number;
    passed_fdr: number;
  }> {
    return this.transport.request('v1.quant.factors.discover', params || {});
  }

  async triggerQuantKillSwitch(params?: {
    reason?: string;
  }): Promise<{
    status: string;
    reason: string;
    cancelled_orders_count: number;
    dispatchable_orders_unchanged: number;
    broker_cancellation: 'not_dispatched';
    timestamp: string;
  }> {
    return this.transport.request('v1.quant.kill_switch', params || {});
  }

  async evaluateQuantGrid(params: {
    symbol: string;
    lower_price: number;
    upper_price: number;
    grid_count: number;
    mode?: 'arithmetic' | 'geometric';
    total_capital: number;
    current_price: number;
    stop_loss_price?: number;
    take_profit_price?: number;
  }): Promise<{
    symbol: string;
    levels: number[];
    cells_count: number;
    actions: Array<{
      action: string;
      payload: any;
    }>;
    status: {
      symbol: string;
      active_cells: number;
      filled_cells: number;
      total_grid_cycles: number;
      total_realized_pnl: number;
      current_price: number;
      in_boundary: boolean;
    };
  }> {
    return this.transport.request('v1.quant.grid.evaluate', params);
  }

  async getQuantMarketBars(params: {
    symbol: string;
    timeframe?: string;
    limit?: number;
  }): Promise<{
    symbol: string;
    timeframe: string;
    bars: Array<{
      timestamp: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }>;
    count: number;
  }> {
    return this.transport.request('v1.quant.market_bars.get', params);
  }

  async ingestQuantMarketBars(params: {
    symbol: string;
    timeframe: string;
    bars: Array<{
      timestamp: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }>;
  }): Promise<{
    symbol: string;
    timeframe: string;
    stored_bars: number;
  }> {
    return this.transport.request('v1.quant.market_bars.ingest', params);
  }

  async fetchPublicMarketBars(params: {
    symbol: string;
    timeframe?: string;
    limit?: number;
  }): Promise<{
    symbol: string;
    timeframe: string;
    stored_bars: number;
    source: string;
  }> {
    return this.transport.request('v1.quant.market.fetch_public', params);
  }

  async getPipelineStatus(): Promise<{
    status: string;
    timestamp_ms: number;
    stages: {
      bronze: { status: string; invariant_checks: string };
      silver: { status: string; invariant_checks: string };
      gold: { status: string; invariant_checks: string };
    };
    modalities: {
      code: { status: string; ast_validation: string };
      science: { status: string; evidence_grounding: string };
      agent: { status: string; outbox_governance: string };
      market: { status: string; lookahead_prevention: string };
    };
  }> {
    return this.transport.request('v1.pipeline.status', {});
  }

  async runPipeline(params: {
    content: string;
    modality?: 'Market' | 'Science' | 'Code' | 'Agent';
    salt?: string;
  }): Promise<{
    run_id: string;
    status: string;
    stage_reached: string;
    modality: string;
    content_hash: string;
    rows_ingested: number;
    headers: string[];
    anonymized_columns: string[];
    anonymization_salt_applied: boolean;
    invariants_verified: string[];
    quality_score: number;
    completed_at_ms: number;
  }> {
    return this.transport.request('v1.pipeline.run', params);
  }

  async computeQuantIndicators(params: {
    symbol: string;
    timeframe?: string;
    limit?: number;
  }): Promise<QuantIndicatorsResult> {
    return this.transport.request('v1.quant.indicators.compute', params);
  }

  async detectPipelineStructure(content: string): Promise<{
    delimiter: string;
    header_row_index: number;
    headers: string[];
    columns: Array<{
      name: string;
      data_type: 'Integer' | 'Float' | 'Datetime' | 'Boolean' | 'Text';
      null_ratio: number;
    }>;
    total_rows: number;
    quality_score: number;
  }> {
    return this.transport.request('v1.pipeline.structure.detect', { content });
  }

  async evaluateQuantGate(params: {
    task_id: string;
    strategy_id: string;
    symbol: string;
    direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
    quantity: number;
    estimated_price: number;
    current_drawdown?: number;
    consecutive_losses?: number;
    daily_executed_notional?: number;
    is_risk_reducing?: boolean;
  }): Promise<{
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
  }> {
    return this.transport.request('v1.quant.gate.evaluate', params);
  }

  async computeQuantReview(params: {
    strategy_id?: string;
    task_id: string;
    symbol?: string;
    fills: Array<{
      fill_id: string;
      order_id: string;
      symbol: string;
      direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
      price: number;
      quantity: number;
      commission: number;
      timestamp: number;
      exit_reason?: string | null;
    }>;
  }): Promise<{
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
  }> {
    return this.transport.request('v1.quant.review.compute', params);
  }

  async getQuantOrderBook(params: {
    symbol?: string;
    depth?: number;
  }): Promise<{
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
  }> {
    return this.transport.request('v1.quant.orderbook.get', params);
  }

  async computeQuantPbo(params: {
    score_matrix: number[][];
    max_combinations?: number;
  }): Promise<{
    available: boolean;
    probability: number;
    samples: number;
    median_logit: number;
    logits: number[];
    is_overfitted: boolean;
    status: string;
  }> {
    return this.transport.request('v1.quant.pbo.compute', params);
  }

  async listQuantStrategies(): Promise<{
    strategies: Array<{
      id: string;
      name: string;
      market: string;
      venue: string;
      symbol: string;
      timeframe: string;
      formula: string;
      direction_mode: string;
      status: string;
      latest_sharpe?: number | null;
      latest_ic_mean?: number | null;
      source_hash: string;
      created_at: number;
      updated_at: number;
    }>;
  }> {
    return this.transport.request('v1.quant.strategies.list', {});
  }

  async listQuantPositions(params?: { strategy_id?: string; task_id?: string }): Promise<{
    positions: Array<{
      id: string;
      task_id: string;
      strategy_id: string;
      symbol: string;
      market: string;
      direction: 'long' | 'short';
      quantity: number;
      avg_entry_price: number;
      realized_pnl: number;
      updated_at: number;
    }>;
  }> {
    return this.transport.request('v1.quant.positions.list', params || {});
  }

  async listQuantFills(params?: {
    strategy_id?: string;
    task_id?: string;
    symbol?: string;
    limit?: number;
  }): Promise<{
    fills: Array<{
      fill_id: string;
      order_id: string;
      symbol: string;
      direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
      price: number;
      quantity: number;
      commission: number;
      timestamp: number;
      exit_reason?: string | null;
    }>;
  }> {
    return this.transport.request('v1.quant.fills.list', params || {});
  }

  // Point-in-Time Universe, Bi-Temporal Fundamentals, Fenced Decimal Ledger & Sidecar Columnar Scan
  saveQuantUniverse = (params: {
    universe_code: string;
    market: string;
    snapshot_ts: number;
    symbols: string[];
    source?: string;
  }) => this.transport.request<{ universe: any }>('v1.quant.universe.save', params);

  getQuantUniverseAsOf = (universe_code: string, as_of_ts: number) =>
    this.transport.request<{ universe: any }>('v1.quant.universe.get_as_of', {
      universe_code,
      as_of_ts,
    });

  saveQuantFundamental = (params: {
    venue: string;
    market_kind: string;
    asset_class?: string;
    symbol: string;
    period_end: number;
    available_at: number;
    revenue?: string;
    net_income?: string;
    book_value?: string;
    market_cap?: string;
    source?: string;
  }) => this.transport.request<{ fundamental: any }>('v1.quant.fundamentals.save', params);

  listQuantFundamentalsPit = (params: {
    venue: string;
    market_kind: string;
    symbol: string;
    as_of_ts: number;
  }) => this.transport.request<{ fundamentals: any[] }>('v1.quant.fundamentals.list_pit', params);

  appendQuantFencedLedger = (params: {
    venue: string;
    market_kind: string;
    symbol: string;
    account_mode: 'paper' | 'live';
    client_order_id: string;
    fencing_epoch: number;
    side: 'buy' | 'sell';
    price: string;
    quantity: string;
    fee: string;
    fee_currency?: string;
  }) => this.transport.request<{ status: string; account_mode: string }>('v1.quant.ledger.append_fenced', params);

  runQuantColumnarScan = (params: {
    dataset_id?: string;
    frame?: Record<string, any>;
    close_column?: string;
    signal_column?: string;
    periods_per_year?: number;
  }) => this.transport.request<{ executed_in: string; summary: any }>('v1.quant.worker.columnar_scan', params);

  registerQuantPriceLevel = (p: Record<string, any>) =>
    this.transport.request<{ trigger_id: string; total_levels: number }>('v1.quant.levels.register', p);
  matchQuantPriceTick = (p: Record<string, any>) =>
    this.transport.request<{ fired: any[]; remaining_levels: number }>('v1.quant.levels.match_tick', p);
  clearQuantPriceLevels = (strategy_id?: string) =>
    this.transport.request<{ removed: number }>('v1.quant.levels.clear', strategy_id ? { strategy_id } : {});
}
