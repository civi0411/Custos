export interface QuantParamSpec {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
}

export interface QuantStrategyStarter {
  id: string;
  label: string;
  mode: 'RSI' | 'Momentum' | 'Bollinger' | 'Volatility' | 'Breakout' | 'Pairs';
  formula: string;
  hypothesis: string;
}

export const QUANT_STRATEGY_STARTERS: QuantStrategyStarter[] = [
  {
    id: 'starter-momentum',
    label: 'Momentum ROC',
    mode: 'Momentum',
    formula: 'ts_rank(roc(20), 60) # @param lookback=20 min=5 max=60 step=5',
    hypothesis: 'Medium-horizon trend continuation after liquidity normalization.',
  },
  {
    id: 'starter-rsi',
    label: 'RSI Mean Reversion',
    mode: 'RSI',
    formula: '-zscore(rsi(14), 30) # @param rsi_period=14 min=5 max=30 step=1',
    hypothesis: 'Short-term oversold snapback across high-volume closes.',
  },
  {
    id: 'starter-boll',
    label: 'Bollinger Squeeze',
    mode: 'Bollinger',
    formula: '-(close - ts_mean(20)) / ts_std(20) # @param bb_window=20 min=10 max=50 step=2',
    hypothesis: 'Normalized deviation from 20-bar rolling mean.',
  },
  {
    id: 'starter-vol',
    label: 'Vol-Scaled Carry',
    mode: 'Volatility',
    formula: 'roc(10) / (ts_std(20) + 0.001) # @param vol_window=20 min=10 max=60 step=5',
    hypothesis: 'Risk-parity scaled momentum dampening high-volatility regimes.',
  },
  {
    id: 'starter-breakout',
    label: 'Range Breakout',
    mode: 'Breakout',
    formula: '(close - ts_min(20)) / (ts_max(20) - ts_min(20) + 0.001) # @param channel=20 min=10 max=60 step=5',
    hypothesis: 'Donchian channel position breakout above 20-bar range.',
  },
  {
    id: 'starter-pairs',
    label: 'Residual Z-Score',
    mode: 'Pairs',
    formula: '-zscore(roc(5), 25) # @param horizon=5 min=2 max=20 step=1',
    hypothesis: 'Short-term return reversal wrt rolling cross-window baseline.',
  },
];

const PARAM_REGEX = /#\s*@param\s+([a-zA-Z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?)(?:\s+min\s*=\s*(-?\d+(?:\.\d+)?))?(?:\s+max\s*=\s*(-?\d+(?:\.\d+)?))?(?:\s+step\s*=\s*(\d+(?:\.\d+)?))?/g;

export function parseParamAnnotations(formula: string): QuantParamSpec[] {
  const out: QuantParamSpec[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  PARAM_REGEX.lastIndex = 0;
  while ((m = PARAM_REGEX.exec(formula)) !== null) {
    const name = m[1];
    if (seen.has(name)) continue;
    seen.add(name);
    const val = Number(m[2]);
    const min = m[3] !== undefined ? Number(m[3]) : Math.max(1, Math.floor(val * 0.25));
    const max = m[4] !== undefined ? Number(m[4]) : Math.max(val + 10, Math.ceil(val * 3));
    const step = m[5] !== undefined ? Number(m[5]) : Number.isInteger(val) ? 1 : 0.1;
    if (Number.isFinite(val)) {
      out.push({ name, value: val, min, max, step });
    }
  }
  return out;
}

export function stripParamComments(formula: string): string {
  return formula.replace(/#\s*@param[^\n]*/g, '').trim();
}

export function updateParamInFormula(formula: string, paramName: string, nextValue: number): string {
  const params = parseParamAnnotations(formula);
  const current = params.find((p) => p.name === paramName);
  if (!current) return formula;
  const oldStr = String(current.value);
  const newStr = String(nextValue);
  let next = formula.replace(
    new RegExp(`(#\\s*@param\\s+${paramName}\\s*=\\s*)-?\\d+(?:\\.\\d+)?`),
    `$1${newStr}`,
  );
  // Also sync first call numeric arg in base expression when integer/scalar matches unambiguously
  const exprPart = next.split('#')[0];
  const restComment = next.includes('#') ? `#${next.slice(next.indexOf('#') + 1)}` : '';
  const updatedExpr = exprPart.replace(new RegExp(`\\(${oldStr}(?=[,)])`), `(${newStr}`);
  next = restComment ? `${updatedExpr.trimEnd()} ${restComment}` : updatedExpr;
  return next;
}
