import React, { useId } from 'react';
import { Plus } from 'lucide-react';
import { NativeSelect } from '@/components/common/NativeSelect';

export interface OrderTicketFormProps {
  ticketSymbol: string;
  ticketDirection: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover';
  ticketQty: number;
  ticketPrice: number | null;
  gateVerdict: string | null;
  loading: boolean;
  onSymbolChange: (v: string) => void;
  onDirectionChange: (v: 'buy' | 'sell' | 'sell_short' | 'buy_to_cover') => void;
  onQtyChange: (v: number) => void;
  onPriceChange: (v: number | null) => void;
  onCheckGate: () => void;
  onDraftOrder: () => void;
}

export const OrderTicketForm: React.FC<OrderTicketFormProps> = ({
  ticketSymbol,
  ticketDirection,
  ticketQty,
  ticketPrice,
  gateVerdict,
  loading,
  onSymbolChange,
  onDirectionChange,
  onQtyChange,
  onPriceChange,
  onCheckGate,
  onDraftOrder,
}) => {
  const fieldId = useId();
  const gatePassed = gateVerdict === 'Pass' || gateVerdict === 'BypassExitImmunity';

  return (
    <div className="min-w-0 p-4 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
        <div className="flex items-center gap-2">
          <Plus size={14} className="text-task-active shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg)]">
            Order Ticket Entry (Discretionary & Algo)
          </span>
        </div>
        {gateVerdict && (
          <span
            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
              gatePassed
                ? 'border-task-active/30 bg-task-active/10 text-task-active'
                : 'border-task-failed/30 bg-task-failed/10 text-task-failed'
            }`}
          >
            Gate: {gateVerdict}
          </span>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-3">
        <div>
          <label htmlFor={`${fieldId}-sym`} className="text-[10px] font-semibold text-[var(--color-fg-muted)] block mb-1">Symbol</label>
          <input
            id={`${fieldId}-sym`}
            type="text"
            value={ticketSymbol}
            onChange={(e) => onSymbolChange(e.target.value.toUpperCase())}
            className="w-full px-2.5 py-1.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-subtle)] text-xs font-mono font-medium text-[var(--color-fg)] focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-task-active"
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-dir`} className="text-[10px] font-semibold text-[var(--color-fg-muted)] block mb-1">Direction</label>
          <NativeSelect
            id={`${fieldId}-dir`}
            size="sm"
            value={ticketDirection}
            onChange={(e) => onDirectionChange(e.target.value as any)}
            className="w-full"
          >
            <option value="buy">Buy (Long)</option>
            <option value="sell">Sell (Close Long)</option>
            <option value="sell_short">Sell Short</option>
            <option value="buy_to_cover">Buy to Cover</option>
          </NativeSelect>
        </div>
        <div>
          <label htmlFor={`${fieldId}-qty`} className="text-[10px] font-semibold text-[var(--color-fg-muted)] block mb-1">Quantity</label>
          <input
            id={`${fieldId}-qty`}
            type="number"
            value={ticketQty}
            onChange={(e) => onQtyChange(Number(e.target.value))}
            className="w-full px-2.5 py-1.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-subtle)] text-xs font-mono font-medium text-[var(--color-fg)] focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-task-active"
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-px`} className="text-[10px] font-semibold text-[var(--color-fg-muted)] block mb-1">Limit Price ($)</label>
          <input
            id={`${fieldId}-px`}
            type="number"
            step="0.01"
            value={ticketPrice ?? ''}
            placeholder="—"
            onChange={(e) => onPriceChange(e.target.value ? Number(e.target.value) : null)}
            className="w-full px-2.5 py-1.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-subtle)] text-xs font-mono font-medium text-[var(--color-fg)] focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-task-active"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <span className="text-xs font-mono text-[var(--color-fg-muted)]">
          Est. Notional: {ticketPrice != null ? `$${(ticketQty * ticketPrice).toLocaleString()}` : '—'} · Algorithm: Limit-Then-Market
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCheckGate}
            className={`px-3 py-1.5 rounded-md text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed transition ${
              !gateVerdict
                ? 'border border-task-active/40 bg-task-active/10 text-task-active hover:bg-task-active/20'
                : 'border border-[var(--color-border-subtle)] text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]'
            }`}
          >
            Check Gate
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onDraftOrder}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed transition ${
              gatePassed
                ? 'bg-task-active hover:opacity-90 text-on-accent shadow-xs'
                : 'border border-border-default bg-surface-2 text-fg-editor hover:bg-surface-3'
            }`}
          >
            Draft Order Ticket
          </button>
        </div>
      </div>
    </div>
  );
};
