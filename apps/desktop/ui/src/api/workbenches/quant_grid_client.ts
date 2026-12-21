import { daemonClient } from '@/api/daemon_client';

export interface EvaluateGridParams {
  symbol: string;
  lower_price: number;
  upper_price: number;
  grid_count: number;
  mode: 'arithmetic' | 'geometric';
  total_capital: number;
  current_price: number;
  stop_loss_price?: number;
  take_profit_price?: number;
}

export interface GridEvaluateResponse {
  symbol: string;
  levels: number[];
  cells_count: number;
  actions: Array<Record<string, unknown>>;
  status: string;
}

export async function evaluateQuantGrid(
  params: EvaluateGridParams,
): Promise<GridEvaluateResponse> {
  return daemonClient.request<GridEvaluateResponse>('v1.quant.grid.evaluate', params);
}
