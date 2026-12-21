import React, { useState } from 'react';
import { Bell, Trash2 } from 'lucide-react';
import {
  clearPriceLevels,
  matchPriceLevelTick,
  registerPriceLevel,
  type PriceLevelKind,
} from '@/api/workbenches/quant_levels_client';

interface TriggersPanelProps {
  symbol: string;
  strategyId?: string | null;
  onShowToast?: (msg: string) => void;
}

export const TriggersPanel: React.FC<TriggersPanelProps> = ({
  symbol,
  strategyId,
  onShowToast,
}) => {
  const [kind, setKind] = useState<PriceLevelKind>('stop_loss');
  const [price, setPrice] = useState('95.00');
  const [qty, setQty] = useState('10');
  const [totalLevels, setTotalLevels] = useState<number | null>(null);
  const [tickFrom, setTickFrom] = useState('100.00');
  const [tickTo, setTickTo] = useState('94.00');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cleanSymbol = symbol.trim().toUpperCase() || 'SPY';

  const handleRegister = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await registerPriceLevel({
        symbol: cleanSymbol,
        strategy_id: strategyId || 'default_strategy',
        kind,
        trigger_price: price.trim(),
        quantity: qty.trim(),
      });
      setTotalLevels(res.total_levels);
      setLastResult(`Registered ${kind} @ ${price} (${res.trigger_id.slice(0, 12)})`);
      onShowToast?.(`Trigger registered on ${cleanSymbol}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMatchTick = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await matchPriceLevelTick({
        symbol: cleanSymbol,
        prev_price: tickFrom.trim(),
        next_price: tickTo.trim(),
      });
      setTotalLevels(res.remaining_levels);
      setLastResult(`Tick ${tickFrom}→${tickTo}: ${res.fired.length} fired, ${res.remaining_levels} remaining`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await clearPriceLevels(strategyId || undefined);
      setTotalLevels(0);
      setLastResult(`Cleared ${res.removed} trigger(s)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
          <Bell size={14} className="text-workbench-accent" />
          <span>Price-Level Triggers ({cleanSymbol})</span>
          {totalLevels !== null && (
            <span className="font-mono text-[10px] text-fg-editor">· {totalLevels} active</span>
          )}
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleClear()}
          className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-0.5 text-[10.5px] text-fg-muted hover:text-task-failed cursor-pointer disabled:opacity-50"
        >
          <Trash2 size={11} />
          Clear
        </button>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2 font-mono text-[11px]">
        <select value={kind} onChange={(e) => setKind(e.target.value as PriceLevelKind)} className="rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor">
          <option value="stop_loss">stop_loss</option>
          <option value="take_profit">take_profit</option>
          <option value="buy_limit">buy_limit</option>
          <option value="sell_limit">sell_limit</option>
          <option value="grid_buy">grid_buy</option>
          <option value="grid_sell">grid_sell</option>
        </select>
        <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Trigger price" aria-label="Trigger price" className="rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
        <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Quantity" aria-label="Trigger quantity" className="rounded border border-border-subtle bg-canvas px-1.5 py-1 text-fg-editor" />
        <button type="button" disabled={busy} onClick={() => void handleRegister()} className="rounded bg-workbench-accent px-2.5 py-1 font-sans font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer">
          Register
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle/50 pt-2.5 font-mono text-[11px]">
        <span className="font-sans text-[10.5px] text-fg-muted">Test tick:</span>
        <input value={tickFrom} onChange={(e) => setTickFrom(e.target.value)} aria-label="Previous price" className="w-20 rounded border border-border-subtle bg-canvas px-1.5 py-0.5 text-fg-editor" />
        <span className="text-fg-subtle">→</span>
        <input value={tickTo} onChange={(e) => setTickTo(e.target.value)} aria-label="Next price" className="w-20 rounded border border-border-subtle bg-canvas px-1.5 py-0.5 text-fg-editor" />
        <button type="button" disabled={busy} onClick={() => void handleMatchTick()} className="rounded border border-border-subtle bg-surface-2 px-2 py-0.5 font-sans text-[10.5px] text-fg-editor hover:bg-surface-3 cursor-pointer disabled:opacity-50">
          Match Tick
        </button>
      </div>

      {lastResult && <p role="status" className="font-mono text-[10.5px] text-fg-muted">{lastResult}</p>}
      {error && <p role="alert" className="text-[11px] text-task-failed">{error}</p>}
    </div>
  );
};
