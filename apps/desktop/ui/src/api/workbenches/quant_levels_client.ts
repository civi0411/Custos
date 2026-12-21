import { daemonClient } from '@/api/daemon_client';

export type PriceLevelKind =
  | 'buy_limit'
  | 'sell_limit'
  | 'stop_loss'
  | 'take_profit'
  | 'grid_buy'
  | 'grid_sell';

export interface RegisterLevelParams {
  symbol: string;
  strategy_id?: string;
  kind: PriceLevelKind;
  trigger_price: string;
  quantity: string;
  venue?: string;
  market_kind?: string;
}

export async function registerPriceLevel(
  params: RegisterLevelParams,
): Promise<{ trigger_id: string; instrument_id: string; total_levels: number }> {
  return daemonClient.request('v1.quant.levels.register', params);
}

export async function matchPriceLevelTick(params: {
  symbol: string;
  prev_price: string;
  next_price: string;
}): Promise<{ instrument_id: string; fired: unknown[]; remaining_levels: number }> {
  return daemonClient.request('v1.quant.levels.match_tick', params);
}

export async function clearPriceLevels(
  strategyId?: string,
): Promise<{ removed: number }> {
  return daemonClient.request('v1.quant.levels.clear', strategyId ? { strategy_id: strategyId } : {});
}
