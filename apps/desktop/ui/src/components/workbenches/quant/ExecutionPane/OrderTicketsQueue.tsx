import React from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import { WorkbenchEmptyState } from '@/components/common/WorkbenchPane';
import type { OrderTicketItem } from './types';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

export interface OrderTicketsQueueProps {
  orders: OrderTicketItem[];
  onApproveOrder: (id: string) => void;
  onCreateOrder: () => void;
  onAskAgent?: (draft: string) => void;
}

export const OrderTicketsQueue: React.FC<OrderTicketsQueueProps> = ({
  orders,
  onApproveOrder,
  onCreateOrder,
  onAskAgent,
}) => {
  return (
    <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[var(--color-border-subtle)] flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-fg-muted)]">
          Governed Order Tickets ({orders.length})
        </span>
        <span className="text-[11px] font-mono text-[var(--color-fg-muted)]">Human-in-the-Loop Gate</span>
      </div>
      {orders.length > 0 ? (
        <div className="divide-y divide-[var(--color-border-subtle)]">
          {orders.map((ord) => (
            <div key={ord.id} tabIndex={0} aria-label={`Order ticket ${ord.id}`} className="p-3 flex items-center justify-between hover:bg-[var(--color-surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-border-focus)]" onKeyDown={event => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              contextMenuService.open(rect.left, rect.bottom, [{ id: 'copy-order-id', label: 'Copy Order Ticket ID', execute: async () => {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                await navigator.clipboard.writeText(ord.id);
              } }], ord, event.currentTarget);
            }} onContextMenu={event => {
              event.preventDefault(); event.stopPropagation();
              contextMenuService.open(event.clientX, event.clientY, [{ id: 'copy-order-id', label: 'Copy Order Ticket ID', execute: async () => {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                await navigator.clipboard.writeText(ord.id);
              } }], ord, event.currentTarget);
            }}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-[var(--color-fg)]">{ord.id}</span>
                  <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-canvas-inset text-task-active">
                    {ord.direction} {ord.quantity} {ord.symbol}
                  </span>
                  <span
                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                      ord.status === 'approved' || ord.status === 'filled'
                        ? 'text-task-active bg-task-active/10'
                        : ord.status === 'cancelled' || ord.status === 'rejected'
                          ? 'text-task-failed bg-task-failed/10'
                          : 'text-task-blocked bg-task-blocked/10'
                    }`}
                  >
                    {ord.status}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--color-fg-muted)] mt-1 font-mono">
                  Strategy: {ord.strategy_id} · Weight: {(ord.target_weight * 100).toFixed(1)}%
                </div>
              </div>
              <div className="flex items-center gap-2">
                {onAskAgent && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAgent(
                        `Explain sizing, slippage impact, and pre-trade risk bounds for order ticket ${ord.id} (${ord.direction} ${ord.quantity} ${ord.symbol}, target weight ${(ord.target_weight * 100).toFixed(1)}%, strategy ${ord.strategy_id}).`
                      )
                    }
                    className="flex items-center gap-1 px-2 py-1 rounded border border-border-subtle bg-surface-2 hover:border-workbench-accent/50 hover:text-workbench-accent text-[11px] font-medium cursor-pointer"
                  >
                    <Sparkles size={11} className="text-workbench-accent" />
                    <span>Ask Agent</span>
                  </button>
                )}
                {ord.status !== 'approved' &&
                ord.status !== 'filled' &&
                ord.status !== 'cancelled' &&
                ord.status !== 'rejected' ? (
                  <button
                    type="button"
                    onClick={() => onApproveOrder(ord.id)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-task-active hover:opacity-90 text-on-accent text-xs font-semibold"
                  >
                    <CheckCircle2 size={12} />
                    <span>Approve Ticket</span>
                  </button>
                ) : (
                  <span className="text-xs font-mono text-[var(--color-fg-muted)] capitalize">{ord.status}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-4">
          <WorkbenchEmptyState
            title="No Pending Order Tickets"
            description="Draft order tickets manually above or trigger factor backtest execution to generate tickets."
            action={
              <button
                type="button"
                onClick={onCreateOrder}
                className="px-3 py-1.5 rounded-md bg-task-active text-on-accent text-xs font-semibold hover:bg-task-active"
              >
                Draft Order Ticket
              </button>
            }
          />
        </div>
      )}
    </div>
  );
};
