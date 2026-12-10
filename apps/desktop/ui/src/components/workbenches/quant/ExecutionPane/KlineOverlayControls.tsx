import React from 'react';
import { Activity, Bot } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import type { QuantIndicatorSeriesPoint } from '@/api/workbenches/quant_types';

export interface ActiveKlineOverlays {
  sma20: boolean;
  ema20: boolean;
  boll: boolean;
  vwap: boolean;
  fills: boolean;
  virtualSignal: boolean;
}

export interface FillMarkerItem {
  fill_id: string;
  symbol: string;
  direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
  price: number;
  quantity: number;
  timestamp: number;
  slippageBps: number | null;
}

export interface KlineOverlayControlsProps {
  symbol: string;
  timeframe: string;
  overlays: ActiveKlineOverlays;
  onToggle: (key: keyof ActiveKlineOverlays) => void;
  latestSeries?: QuantIndicatorSeriesPoint | null;
  selectedFill: FillMarkerItem | null;
  onDismissFill: () => void;
}

export const KlineOverlayControls: React.FC<KlineOverlayControlsProps> = ({
  symbol,
  timeframe,
  overlays,
  onToggle,
  latestSeries,
  selectedFill,
  onDismissFill,
}) => {
  const navigate = useNavigate();

  const pills: Array<{ key: keyof ActiveKlineOverlays; label: string }> = [
    { key: 'sma20', label: 'MA20' },
    { key: 'ema20', label: 'EMA20' },
    { key: 'boll', label: 'BOLL' },
    { key: 'vwap', label: 'VWAP' },
    { key: 'fills', label: 'Fills' },
    { key: 'virtualSignal', label: 'Signal Fwd-Fill' },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
        <div className="flex flex-wrap items-center gap-1">
          <Activity className="size-3.5 shrink-0 text-workbench-accent mr-0.5" />
          {pills.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={overlays[p.key]}
              onClick={() => onToggle(p.key)}
              className={`rounded px-2 py-0.5 font-mono transition cursor-pointer border ${
                overlays[p.key]
                  ? 'border-workbench-accent/50 bg-workbench-accent/15 text-workbench-accent font-semibold'
                  : 'border-border-subtle bg-surface-2/60 text-fg-muted hover:text-fg-editor'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {latestSeries && (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-fg-muted">
            {latestSeries.rsi_14 != null && <span>RSI(14): <strong className="text-fg-editor">{latestSeries.rsi_14.toFixed(1)}</strong></span>}
            {latestSeries.macd != null && <span>MACD: <strong className="text-fg-editor">{latestSeries.macd.toFixed(2)}</strong></span>}
            {latestSeries.vwap != null && <span>VWAP: <strong className="text-fg-editor">${latestSeries.vwap.toFixed(2)}</strong></span>}
          </div>
        )}
      </div>

      {selectedFill && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-workbench-accent/40 bg-surface-1 px-3 py-1.5 text-[11px] font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className={selectedFill.direction.includes('buy') ? 'text-task-active font-bold uppercase' : 'text-task-failed font-bold uppercase'}>
              {selectedFill.direction}
            </span>
            <span className="text-fg-editor">{selectedFill.quantity} @ ${selectedFill.price.toFixed(2)}</span>
            {selectedFill.slippageBps != null && (
              <span className="text-task-blocked">
                Slippage: {selectedFill.slippageBps >= 0 ? '+' : ''}{selectedFill.slippageBps.toFixed(1)} bps
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                navigate(
                  buildBossRoomRoute({
                    personaId: 'execution-desk',
                    prompt: `Audit execution fill ${selectedFill.fill_id} on ${symbol} (${timeframe}): ${selectedFill.direction} ${selectedFill.quantity} @ $${selectedFill.price.toFixed(2)} (slippage ${selectedFill.slippageBps?.toFixed(1) ?? 'N/A'} bps).`,
                  }),
                )
              }
              className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] text-workbench-accent hover:bg-surface-3 cursor-pointer"
            >
              <Bot className="size-3" /> @execution-desk
            </button>
            <button type="button" onClick={onDismissFill} className="text-fg-muted hover:text-fg-editor cursor-pointer">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
