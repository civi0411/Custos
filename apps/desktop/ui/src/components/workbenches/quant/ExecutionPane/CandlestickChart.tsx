import React, { useRef, useEffect, useState } from 'react';
import { BarChart2, Database } from 'lucide-react';
import type { MarketBar } from './types';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import type { QuantIndicatorSeriesPoint } from '@/api/workbenches/quant_types';
import {
  KlineOverlayControls,
  type ActiveKlineOverlays,
  type FillMarkerItem,
} from './KlineOverlayControls';

function themeColor(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function withAlpha(color: string, alpha: number): string {
  const hex = color.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return color;
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export interface CandlestickChartProps {
  ticketSymbol: string;
  ticketPrice: number | null;
  timeframe: string;
  bars: MarketBar[];
  fills?: Array<{
    fill_id: string;
    symbol: string;
    direction: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
    price: number;
    quantity: number;
    timestamp: number;
  }>;
  pipelineRunning: boolean;
  onTimeframeChange: (tf: string) => void;
  onIngestBenchmark: () => void;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  ticketSymbol,
  ticketPrice,
  timeframe,
  bars,
  fills = [],
  pipelineRunning,
  onTimeframeChange,
  onIngestBenchmark,
}) => {
  const { resolvedTheme, appearance } = useAppContext();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredBar, setHoveredBar] = useState<MarketBar | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(0);
  const [indicatorSeries, setIndicatorSeries] = useState<QuantIndicatorSeriesPoint[]>([]);
  const [overlays, setOverlays] = useState<ActiveKlineOverlays>({
    sma20: true,
    ema20: false,
    boll: false,
    vwap: false,
    fills: true,
    virtualSignal: false,
  });
  const [selectedFill, setSelectedFill] = useState<FillMarkerItem | null>(null);
  const [virtualFillIdx, setVirtualFillIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!ticketSymbol || bars.length === 0) {
      setIndicatorSeries([]);
      return;
    }
    let cancelled = false;
    daemonClient
      .computeQuantIndicators({ symbol: ticketSymbol, timeframe, limit: bars.length })
      .then((res) => {
        if (!cancelled && Array.isArray(res?.series)) setIndicatorSeries(res.series);
      })
      .catch(() => {
        if (!cancelled) setIndicatorSeries([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ticketSymbol, timeframe, bars.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setChartWidth(Math.round(w));
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [bars.length > 0]);

  // Render Canvas Candlestick Chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const successColor = themeColor('--color-state-success', '#087452');
    const dangerColor = themeColor('--color-state-danger', '#b42318');

    // Background
    ctx.fillStyle = themeColor('--color-surface-1', '#ffffff');
    ctx.fillRect(0, 0, width, height);

    const priceAxisWidth = 72;
    const plotWidth = Math.max(40, width - priceAxisWidth);
    const volumeHeight = height * 0.22;
    const pricePlotHeight = height - volumeHeight - 20;

    // Price Bounds
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;

    bars.forEach((b) => {
      if (b.low < minPrice) minPrice = b.low;
      if (b.high > maxPrice) maxPrice = b.high;
      if (b.volume > maxVol) maxVol = b.volume;
    });

    const pricePad = (maxPrice - minPrice) * 0.05 || 1;
    minPrice -= pricePad;
    maxPrice += pricePad;
    const priceRange = maxPrice - minPrice;

    // Price Grid Lines
    ctx.strokeStyle = themeColor('--color-border-subtle', '#dfe2e7');
    ctx.lineWidth = 1;
    const gridSteps = 5;
    for (let i = 0; i <= gridSteps; i++) {
      const y = (pricePlotHeight / gridSteps) * i + 10;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();

      const priceLabel = (maxPrice - (priceRange / gridSteps) * i).toFixed(2);
      ctx.fillStyle = themeColor('--color-fg-subtle', '#667085');
      ctx.font = '10px monospace';
      ctx.fillText(`$${priceLabel}`, plotWidth + 6, y + 3);
    }

    // Volume Grid Line Separator
    ctx.strokeStyle = themeColor('--color-border-muted', '#dfe2e7');
    ctx.beginPath();
    ctx.moveTo(0, pricePlotHeight + 10);
    ctx.lineTo(plotWidth, pricePlotHeight + 10);
    ctx.stroke();

    // Bar dimensions
    const barSpacing = plotWidth / bars.length;
    const barWidth = Math.max(1, barSpacing * 0.7);

    // Helper to draw indicator line from Rust NativeDataPortal series
    const drawLine = (vals: Array<number | null | undefined>, color: string, widthPx = 1.4, dash: number[] = []) => {
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx;
      ctx.setLineDash(dash);
      let started = false;
      vals.forEach((v, idx) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return;
        const x = idx * barSpacing + barSpacing / 2;
        const y = 10 + (1 - (v - minPrice) / priceRange) * pricePlotHeight;
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      if (started) ctx.stroke();
      ctx.restore();
    };

    const aligned = bars.map((b) => indicatorSeries.find((s) => s.timestamp === b.timestamp));
    if (overlays.sma20) {
      const smaVals = aligned.map((s) => s?.sma_20 ?? null);
      if (smaVals.some((v) => v != null)) drawLine(smaVals, themeColor('--wb-quant', '#d97706'), 1.5);
    }
    if (overlays.ema20) drawLine(aligned.map((s) => s?.ema_20), '#38bdf8', 1.4);
    if (overlays.boll) {
      drawLine(aligned.map((s) => s?.bb_upper), '#a855f7', 1.1, [4, 3]);
      drawLine(aligned.map((s) => s?.bb_lower), '#a855f7', 1.1, [4, 3]);
    }
    if (overlays.vwap) drawLine(aligned.map((s) => s?.vwap), '#14b8a6', 1.4);

    // Draw Candlesticks and Volume
    bars.forEach((b, idx) => {
      const x = idx * barSpacing + barSpacing / 2;
      const isBull = b.close >= b.open;
      const candleColor = isBull ? successColor : dangerColor;

      const vHeight = (b.volume / (maxVol || 1)) * (volumeHeight - 10);
      const vY = height - vHeight - 4;
      ctx.fillStyle = withAlpha(candleColor, 0.25);
      ctx.fillRect(x - barWidth / 2, vY, barWidth, vHeight);

      const yHigh = 10 + (1 - (b.high - minPrice) / priceRange) * pricePlotHeight;
      const yLow = 10 + (1 - (b.low - minPrice) / priceRange) * pricePlotHeight;
      ctx.strokeStyle = candleColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      const yOpen = 10 + (1 - (b.open - minPrice) / priceRange) * pricePlotHeight;
      const yClose = 10 + (1 - (b.close - minPrice) / priceRange) * pricePlotHeight;
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(2, Math.abs(yOpen - yClose));

      ctx.fillStyle = candleColor;
      ctx.fillRect(x - barWidth / 2, bodyTop, barWidth, bodyHeight);
    });

    const barTolerance = bars.length >= 2
      ? Math.max(30, Math.abs(bars[1].timestamp - bars[0].timestamp) * 0.6)
      : 43200;

    // Plot persisted Buy / Sell fill markers
    if (overlays.fills && fills.length > 0) {
      fills.slice(0, 80).forEach((f) => {
        const idx = bars.findIndex((b) => Math.abs(b.timestamp - f.timestamp) <= barTolerance);
        if (idx < 0) return;
        const x = idx * barSpacing + barSpacing / 2;
        const y = 10 + (1 - (f.price - minPrice) / priceRange) * pricePlotHeight;
        const isBuy = f.direction === 'buy' || f.direction === 'buy_to_cover';
        ctx.fillStyle = isBuy ? successColor : dangerColor;
        ctx.beginPath();
        if (isBuy) {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x - 5, y + 4);
          ctx.lineTo(x + 5, y + 4);
        } else {
          ctx.moveTo(x, y + 6);
          ctx.lineTo(x - 5, y - 4);
          ctx.lineTo(x + 5, y - 4);
        }
        ctx.closePath();
        ctx.fill();
      });
    }

    // Virtual Signal Causal Next-Bar-Open Forward Fill Simulation marker
    if (overlays.virtualSignal && virtualFillIdx != null && virtualFillIdx + 1 < bars.length) {
      const nextBar = bars[virtualFillIdx + 1];
      const entryX = (virtualFillIdx + 1) * barSpacing + barSpacing / 2;
      const entryY = 10 + (1 - (nextBar.open - minPrice) / priceRange) * pricePlotHeight;
      const lastX = (bars.length - 1) * barSpacing + barSpacing / 2;
      const lastY = 10 + (1 - (bars[bars.length - 1].close - minPrice) / priceRange) * pricePlotHeight;
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(entryX, entryY);
      ctx.lineTo(lastX, lastY);
      ctx.stroke();
      ctx.restore();
    }
  }, [bars, chartWidth, resolvedTheme, appearance.preset, indicatorSeries, overlays, fills, virtualFillIdx]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotWidth = Math.max(40, canvas.clientWidth - 72);
    const idx = Math.floor(x / (plotWidth / bars.length));
    if (idx < 0 || idx >= bars.length) return;
    if (overlays.virtualSignal) {
      setVirtualFillIdx(idx);
      return;
    }
    const bar = bars[idx];
    const barTolerance = bars.length >= 2
      ? Math.max(30, Math.abs(bars[1].timestamp - bars[0].timestamp) * 0.6)
      : 43200;
    const hitFill = fills.find((f) => Math.abs(f.timestamp - bar.timestamp) <= barTolerance);
    if (hitFill) {
      const bps = bar.close > 0 ? ((hitFill.price - bar.close) / bar.close) * 10000 : null;
      setSelectedFill({ ...hitFill, slippageBps: bps });
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotWidth = Math.max(40, canvas.clientWidth - 72);
    const barSpacing = plotWidth / bars.length;
    const idx = Math.floor(x / barSpacing);
    if (idx >= 0 && idx < bars.length) {
      setHoveredBar(bars[idx]);
    } else {
      setHoveredBar(null);
    }
  };

  const handleCanvasMouseLeave = () => {
    setHoveredBar(null);
  };

  return (
    <div className="p-4 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <BarChart2 size={15} className="shrink-0 text-workbench-accent" />
            <span className="text-xs font-bold font-mono tracking-wide text-[var(--color-fg)]">
              {ticketSymbol}
            </span>
            <span className={`text-xs font-mono font-semibold ml-1 ${ticketPrice != null ? 'text-task-active' : 'text-[var(--color-fg-muted)]'}`}>
              {ticketPrice != null ? `$${ticketPrice.toFixed(2)}` : 'No price data'}
            </span>
          </div>
          <div className="flex items-center gap-1 bg-[var(--color-surface-2)] p-0.5 rounded border border-[var(--color-border-subtle)]">
            {(['1m', '5m', '15m', '1h', '1d'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={timeframe === tf}
                onClick={() => onTimeframeChange(tf)}
                className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded cursor-pointer ${
                  timeframe === tf
                    ? 'bg-workbench-accent text-on-accent'
                    : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pipelineRunning}
            onClick={onIngestBenchmark}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] border border-[var(--color-border-subtle)] text-xs font-medium text-[var(--color-fg-muted)] cursor-pointer"
          >
            <Database size={12} className={pipelineRunning ? 'animate-spin text-task-blocked' : 'text-task-active'} />
            <span>Sync Market Feed</span>
          </button>
        </div>
      </div>

      <KlineOverlayControls
        symbol={ticketSymbol}
        timeframe={timeframe}
        overlays={overlays}
        onToggle={(k) => setOverlays((prev) => ({ ...prev, [k]: !prev[k] }))}
        latestSeries={indicatorSeries[indicatorSeries.length - 1] ?? null}
        selectedFill={selectedFill}
        onDismissFill={() => setSelectedFill(null)}
      />

      {overlays.virtualSignal && virtualFillIdx != null && virtualFillIdx + 1 < bars.length && (
        <div className="rounded border border-state-info/40 bg-state-info/10 px-2.5 py-1 text-[10.5px] font-mono text-fg-editor flex flex-wrap items-center justify-between gap-2">
          <span>
            Causal Fwd-Fill: Entry Next-Open ${bars[virtualFillIdx + 1].open.toFixed(2)} → Close ${bars[bars.length - 1].close.toFixed(2)} (
            {(((bars[bars.length - 1].close - bars[virtualFillIdx + 1].open) / bars[virtualFillIdx + 1].open) * 100).toFixed(2)}%)
          </span>
          <button type="button" onClick={() => setVirtualFillIdx(null)} className="text-state-info hover:underline cursor-pointer">
            Clear
          </button>
        </div>
      )}

      {/* Native HTML5 Canvas Candlestick & Volume Chart */}
      <div className="relative w-full h-56 rounded bg-surface-1 overflow-hidden border border-border-subtle flex items-center justify-center">
        {bars.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center">
            <BarChart2 className="h-8 w-8 text-fg-subtle mb-2" />
            <span className="text-xs font-semibold text-fg-muted">
              No Historical Bars for {ticketSymbol} ({timeframe})
            </span>
            <span className="text-[11px] text-fg-subtle max-w-sm mt-0.5">
              Synchronize market feed or stream real ticks into Universal Resource Registry to view the candlestick price chart.
            </span>
            <button
              type="button"
              disabled={pipelineRunning}
              onClick={onIngestBenchmark}
              className="mt-3 flex items-center gap-1.5 px-3 py-1 rounded bg-workbench-accent hover:opacity-90 text-on-accent text-xs font-medium cursor-pointer"
            >
              <Database size={12} />
              <span>Ingest Benchmark Market Bars</span>
            </button>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              onMouseMove={handleCanvasMouseMove}
              onMouseLeave={handleCanvasMouseLeave}
              className="w-full h-full block cursor-crosshair"
            />
            {hoveredBar ? (
              <div className="absolute top-2 left-2.5 right-[76px] flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-fg-editor pointer-events-none bg-surface-overlay/90 px-2 py-0.5 rounded border border-border-default backdrop-blur-xs">
                <span className="text-fg-muted">{new Date(hoveredBar.timestamp * 1000).toISOString().slice(0, 10)}</span>
                <span>O: <span className="text-fg-editor">${hoveredBar.open.toFixed(2)}</span></span>
                <span>H: <span className="text-task-active">${hoveredBar.high.toFixed(2)}</span></span>
                <span>L: <span className="text-task-failed">${hoveredBar.low.toFixed(2)}</span></span>
                <span>C: <span className="text-fg-editor">${hoveredBar.close.toFixed(2)}</span></span>
                <span>Vol: <span className="text-task-blocked">{hoveredBar.volume.toLocaleString()}</span></span>
              </div>
            ) : (
              <div className="absolute top-2 left-2.5 right-[76px] flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-fg-muted pointer-events-none">
                <span>SMA(20): <span className="text-task-blocked font-semibold">{bars.length > 0 ? `$${(bars.slice(-20).reduce((s, b) => s + b.close, 0) / Math.min(20, bars.length)).toFixed(2)}` : '—'}</span></span>
                <span className="text-fg-subtle">Zero-Lookahead Invariant Enforced</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
