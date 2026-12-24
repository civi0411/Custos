export interface RunStrategySweepParams {
  strategy_id?: string;
  symbol: string;
  timeframe?: string;
  formulas?: string[];
  fast_periods?: number[];
  slow_periods?: number[];
  slippage_bps?: number;
  commission?: number;
  walk_forward_split?: number;
  cost_multipliers?: number[];
  expected_candidate_revision?: string;
  expected_dataset_revision?: string;
  expected_split_revision?: string;
  train_end_idx?: number;
  validation_end_idx?: number;
}

export interface CostStressPoint {
  multiplier: number;
  commission_rate: number;
  slippage_bps: number;
  sharpe: number;
  total_return: number;
  max_drawdown: number;
}

export interface SweepCandidateResult {
  label: string;
  formula: string;
  in_sample_sharpe: number;
  out_of_sample_sharpe: number;
  holdout_sharpe?: number;
  full_sharpe: number;
  total_return: number;
  max_drawdown: number;
  trades_count: number;
  cost_stress: CostStressPoint[];
}

export interface StrategySweepResult {
  dataset_revision: string;
  candidate_revision: string;
  split_revision: string;
  symbol: string;
  timeframe: string;
  bars_count: number;
  walk_forward_split: number;
  in_sample_bars: number;
  out_of_sample_bars: number;
  best_candidate_label: string;
  best_formula: string;
  best_oos_sharpe: number;
  best_holdout_sharpe?: number;
  deflated_sharpe: number;
  pbo: {
    available: boolean;
    probability: number;
    samples: number;
    median_logit: number;
    is_overfitted: boolean;
    status: string;
  };
  candidates: SweepCandidateResult[];
}

export interface QuantIndicatorSeriesPoint {
  timestamp: number;
  sma_20: number | null;
  sma_50: number | null;
  ema_20: number | null;
  bb_upper: number | null;
  bb_middle: number | null;
  bb_lower: number | null;
  rsi_14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  vwap: number | null;
}

export interface QuantIndicatorsResult {
  symbol: string;
  timeframe: string;
  reference_timestamp: number;
  total_bars_evaluated: number;
  indicators: {
    sma_20?: number;
    sma_50?: number;
    ema_20?: number;
    rsi_14?: number;
    bollinger_bands_20_2?: { middle: number; upper: number; lower: number; bandwidth: number };
    macd_12_26_9?: { macd: number; signal: number; histogram: number };
    atr_14?: number;
    vwap?: number;
    [key: string]: any;
  };
  series?: QuantIndicatorSeriesPoint[];
}
