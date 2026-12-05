import React from 'react';
import type { PositionItem } from './types';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

export interface PositionsTableProps {
  positions: PositionItem[];
  onClosePosition: (pos: PositionItem) => void;
}

export const PositionsTable: React.FC<PositionsTableProps> = ({
  positions,
  onClosePosition,
}) => {
  return (
    <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[var(--color-border-subtle)] flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
          Active Positions Ledger ({positions.length})
        </span>
        {(() => {
          const totalPnl = positions.reduce((acc, p) => acc + p.unrealizedPnl, 0);
          return (
            <span className={`text-[11px] font-mono ${totalPnl >= 0 ? 'text-task-active' : 'text-task-failed'}`}>
              Total Unrealized PnL: {totalPnl >= 0 ? `+$${totalPnl.toFixed(2)}` : `-$${Math.abs(totalPnl).toFixed(2)}`}
            </span>
          );
        })()}
      </div>
      {positions.length > 0 ? (
        <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--color-border-subtle)] text-[var(--color-fg-muted)]">
            <tr>
              <th className="px-4 py-2 font-medium">Symbol</th>
              <th className="px-4 py-2 font-medium">Side</th>
              <th className="px-4 py-2 font-medium">Quantity</th>
              <th className="px-4 py-2 font-medium">Entry Price</th>
              <th className="px-4 py-2 font-medium">Mark Price</th>
              <th className="px-4 py-2 font-medium">Unrealized PnL</th>
              <th className="px-4 py-2 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border-subtle)]">
            {positions.map((p, idx) => (
              <tr key={`${p.symbol}-${p.direction}-${idx}`} tabIndex={0} className="hover:bg-[var(--color-surface-2)]" onContextMenu={(event) => {
                event.preventDefault(); event.stopPropagation();
                contextMenuService.open(event.clientX, event.clientY, [
                  { id: 'copy-position', label: 'Copy Position Details', execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(`${p.symbol} ${p.direction} · ${p.quantity} · entry ${p.entryPrice} · mark ${p.markPrice} · unrealized PnL ${p.unrealizedPnl}`);
                  } },
                ], p, event.currentTarget);
              }} onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                contextMenuService.open(rect.left, rect.bottom, [
                  { id: 'copy-position', label: 'Copy Position Details', execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(`${p.symbol} ${p.direction} · ${p.quantity} · entry ${p.entryPrice} · mark ${p.markPrice} · unrealized PnL ${p.unrealizedPnl}`);
                  } },
                ], p, event.currentTarget);
              }}>
                <td className="px-4 py-2 font-mono font-semibold">{p.symbol}</td>
                <td className="px-4 py-2">
                  <span
                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                      p.direction === 'long'
                        ? 'text-task-active bg-task-active/10'
                        : 'text-task-failed bg-task-failed/10'
                    }`}
                  >
                    {p.direction}
                  </span>
                </td>
                <td className="px-4 py-2 font-mono">{p.quantity}</td>
                <td className="px-4 py-2 font-mono">${p.entryPrice.toFixed(2)}</td>
                <td className="px-4 py-2 font-mono">${p.markPrice.toFixed(2)}</td>
                <td
                  className={`px-4 py-2 font-mono font-semibold ${
                    p.unrealizedPnl >= 0 ? 'text-task-active' : 'text-task-failed'
                  }`}
                >
                  {p.unrealizedPnl >= 0
                    ? `+$${p.unrealizedPnl.toFixed(2)}`
                    : `-$${Math.abs(p.unrealizedPnl).toFixed(2)}`}
                </td>
                <td className="px-4 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => onClosePosition(p)}
                    className="px-2 py-1 rounded bg-task-failed/10 border border-task-failed/30 text-task-failed hover:bg-task-failed/20 text-[11px] font-medium"
                  >
                    Close Market
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : (
        <div className="p-4 text-center text-xs text-[var(--color-fg-muted)]">
          No open positions active.
        </div>
      )}
    </div>
  );
};
