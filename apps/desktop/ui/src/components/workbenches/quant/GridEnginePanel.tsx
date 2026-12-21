import React, { useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import { evaluateQuantGrid, type GridEvaluateResponse } from '@/api/workbenches/quant_grid_client';

interface GridEnginePanelProps {
  symbol: string;
  onShowToast?: (msg: string) => void;
}

export const GridEnginePanel: React.FC<GridEnginePanelProps> = ({ symbol, onShowToast }) => {
  const [lowerPrice, setLowerPrice] = useState(90);
  const [upperPrice, setUpperPrice] = useState(110);
  const [currentPrice, setCurrentPrice] = useState(100);
  const [gridCount, setGridCount] = useState(10);
  const [capital, setCapital] = useState(10000);
  const [mode, setMode] = useState<'arithmetic' | 'geometric'>('arithmetic');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GridEvaluateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleEvaluate = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await evaluateQuantGrid({
        symbol: symbol.trim().toUpperCase() || 'SPY',
        lower_price: lowerPrice,
        upper_price: upperPrice,
        grid_count: gridCount,
        mode,
        total_capital: capital,
        current_price: currentPrice,
      });
      setResult(res);
      onShowToast?.(`Grid evaluated: ${res.cells_count} cells (${res.status})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-lg border border-border-subtle bg-surface-1/70 text-xs">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-medium text-fg-editor hover:bg-surface-2/60">
        <span className="inline-flex items-center gap-1.5">
          <Grid3X3 className="h-3.5 w-3.5 text-workbench-accent" />
          <span>Spot Grid Engine</span>
          {result && <span className="font-mono text-[10px] text-fg-muted">({result.cells_count} cells)</span>}
        </span>
        <span className="font-mono text-[10px] text-fg-subtle">v1.quant.grid.evaluate</span>
      </summary>

      <div className="space-y-2.5 border-t border-border-subtle/50 p-3">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(100px,1fr))] gap-2 text-[11px] font-mono">
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Lower</span>
            <input type="number" value={lowerPrice} onChange={(e) => setLowerPrice(Number(e.target.value))} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Current</span>
            <input type="number" value={currentPrice} onChange={(e) => setCurrentPrice(Number(e.target.value))} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Upper</span>
            <input type="number" value={upperPrice} onChange={(e) => setUpperPrice(Number(e.target.value))} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Grids</span>
            <input type="number" min={2} max={200} value={gridCount} onChange={(e) => setGridCount(Number(e.target.value))} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Capital ($)</span>
            <input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
          </label>
          <label className="space-y-0.5">
            <span className="block text-[10px] text-fg-subtle">Mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as 'arithmetic' | 'geometric')} className="w-full rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor">
              <option value="arithmetic">Arithmetic</option>
              <option value="geometric">Geometric</option>
            </select>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-fg-muted">
            {result ? `${result.levels.length} levels · ${result.actions.length} resting orders · ${result.status}` : 'Compute arithmetic or geometric volatility-harvesting levels in Rust.'}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEvaluate()}
            className="shrink-0 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Computing…' : 'Evaluate Grid'}
          </button>
        </div>

        {error && <p role="alert" className="text-[11px] text-task-failed">{error}</p>}

        {result && result.levels.length > 0 && (
          <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
            {result.levels.slice(0, 24).map((lvl, i) => (
              <span
                key={`${i}-${lvl}`}
                className={`rounded border px-1.5 py-0.5 ${
                  lvl <= currentPrice
                    ? 'border-task-active/40 bg-task-active/10 text-task-active'
                    : 'border-task-failed/40 bg-task-failed/10 text-task-failed'
                }`}
              >
                {lvl.toFixed(2)}
              </span>
            ))}
            {result.levels.length > 24 && (
              <span className="px-1 py-0.5 text-fg-subtle">+{result.levels.length - 24} more</span>
            )}
          </div>
        )}
      </div>
    </details>
  );
};
