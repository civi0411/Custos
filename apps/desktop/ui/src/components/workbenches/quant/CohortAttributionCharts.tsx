import React from 'react';

export interface HoldingCohortItem {
  label: string;
  trade_count: number;
  win_count: number;
  win_rate: number;
  gross_pnl: number;
  net_pnl: number;
  total_commission: number;
}

export interface ExitCohortItem {
  reason: string;
  count: number;
  net_pnl: number;
}

export interface CohortAttributionChartsProps {
  holdingCohorts: HoldingCohortItem[];
  exitCohorts: ExitCohortItem[];
  grossPnl: number;
  totalCommission: number;
  netPnl: number;
  onInspectCohort: (prompt: string) => void;
}

const SignedBarRow: React.FC<{
  label: string;
  sublabel: string;
  value: number;
  maxAbs: number;
  onClick: () => void;
}> = ({ label, sublabel, value, maxAbs, onClick }) => {
  const pct = Math.min(100, Math.round((Math.abs(value) / Math.max(maxAbs, 1e-6)) * 100));
  const positive = value >= 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left group rounded px-2 py-1 hover:bg-surface-2/60 transition cursor-pointer"
    >
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono mb-0.5">
        <span className="min-w-0 flex-1 text-fg-editor truncate">{label} <span className="text-fg-subtle">{sublabel}</span></span>
        <span className={`shrink-0 ${positive ? 'text-task-active font-semibold' : 'text-task-failed font-semibold'}`}>
          {positive ? '+' : '-'}${Math.abs(value).toFixed(2)}
        </span>
      </div>
      <div className="relative h-2.5 w-full rounded bg-surface-2 overflow-hidden flex items-center">
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border-emphasis z-10" />
        <div
          style={{
            width: `${pct / 2}%`,
            marginLeft: positive ? '50%' : `${50 - pct / 2}%`,
          }}
          className={`h-full transition-all ${positive ? 'bg-task-active/80' : 'bg-task-failed/80'}`}
        />
      </div>
    </button>
  );
};

export const CohortAttributionCharts: React.FC<CohortAttributionChartsProps> = ({
  holdingCohorts,
  exitCohorts,
  grossPnl,
  totalCommission,
  netPnl,
  onInspectCohort,
}) => {
  const holdMax = Math.max(1, ...holdingCohorts.map((c) => Math.abs(c.net_pnl)));
  const exitMax = Math.max(1, ...exitCohorts.map((c) => Math.abs(c.net_pnl)));
  const costMax = Math.max(1, Math.abs(grossPnl), Math.abs(totalCommission), Math.abs(netPnl));

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3 text-xs">
      <div className="rounded-lg border border-border-subtle bg-surface-1 p-3 space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
          1. Holding Horizon Attribution
        </div>
        {holdingCohorts.length === 0 ? (
          <p className="text-[11px] text-fg-subtle">No holding cohorts recorded.</p>
        ) : (
          holdingCohorts.map((c) => (
            <SignedBarRow
              key={c.label}
              label={c.label}
              sublabel={`(${c.trade_count}t · ${(c.win_rate * 100).toFixed(0)}%)`}
              value={c.net_pnl}
              maxAbs={holdMax}
              onClick={() =>
                onInspectCohort(
                  `Analyze post-trade holding cohort "${c.label}" (${c.trade_count} trades, win rate ${(c.win_rate * 100).toFixed(1)}%, net PnL $${c.net_pnl.toFixed(2)}, fees $${c.total_commission.toFixed(2)}). Suggest entry/exit horizon tuning.`,
                )
              }
            />
          ))
        )}
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1 p-3 space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
          2. Exit Reason Attribution
        </div>
        {exitCohorts.length === 0 ? (
          <p className="text-[11px] text-fg-subtle">No exit cohorts recorded.</p>
        ) : (
          exitCohorts.map((ex) => (
            <SignedBarRow
              key={ex.reason}
              label={ex.reason}
              sublabel={`(${ex.count}t)`}
              value={ex.net_pnl}
              maxAbs={exitMax}
              onClick={() =>
                onInspectCohort(
                  `Diagnose "${ex.reason}" exit cohort (${ex.count} trades, net PnL $${ex.net_pnl.toFixed(2)}). Should stop-loss, take-profit, or trailing stop thresholds be adjusted?`,
                )
              }
            />
          ))
        )}
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1 p-3 space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
          3. Gross Edge vs Cost Drag
        </div>
        <SignedBarRow
          label="Gross Edge"
          sublabel="pre-fee"
          value={grossPnl}
          maxAbs={costMax}
          onClick={() =>
            onInspectCohort(`Analyze gross pre-fee trading edge ($${grossPnl.toFixed(2)}) vs fee drag (-$${totalCommission.toFixed(2)}).`)
          }
        />
        <SignedBarRow
          label="Fees & Slippage"
          sublabel="cost drag"
          value={-Math.abs(totalCommission)}
          maxAbs={costMax}
          onClick={() =>
            onInspectCohort(`Reduce transaction cost drag (-$${totalCommission.toFixed(2)}) relative to gross edge ($${grossPnl.toFixed(2)}).`)
          }
        />
        <SignedBarRow
          label="Net Edge"
          sublabel="post-cost"
          value={netPnl}
          maxAbs={costMax}
          onClick={() =>
            onInspectCohort(`Evaluate net post-cost return edge ($${netPnl.toFixed(2)}).`)
          }
        />
      </div>
    </div>
  );
};
