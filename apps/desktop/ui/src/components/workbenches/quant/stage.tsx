import React from 'react';
import { Activity, Sigma, Table2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { StageArtifact, StageContribution } from '@/types/stage';

const TearsheetStagePreview: React.FC<{ artifact: StageArtifact }> = ({ artifact }) => {
  const s = artifact.structured || {};
  const curve: Array<{ equity: number; drawdown?: number }> = Array.isArray(s.equity_curve) ? s.equity_curve : [];
  const kpis = [
    { label: 'Sharpe', value: typeof s.annualized_sharpe === 'number' ? s.annualized_sharpe.toFixed(2) : '—' },
    { label: 'Deflated SR', value: typeof s.deflated_sharpe === 'number' ? s.deflated_sharpe.toFixed(2) : '—' },
    { label: 'Max DD', value: typeof s.max_drawdown === 'number' ? `${(s.max_drawdown * 100).toFixed(1)}%` : '—' },
    { label: 'Total Return', value: typeof s.total_return === 'number' ? `${(s.total_return * 100).toFixed(1)}%` : '—' },
    { label: 'Win Rate', value: typeof s.win_rate === 'number' ? `${(s.win_rate * 100).toFixed(1)}%` : '—' },
    { label: 'Profit Factor', value: typeof s.profit_factor === 'number' ? s.profit_factor.toFixed(2) : '—' },
  ];

  let pathD = '';
  if (curve.length >= 2) {
    const minY = Math.min(...curve.map((p) => p.equity));
    const maxY = Math.max(...curve.map((p) => p.equity));
    const span = Math.max(maxY - minY, 1e-6);
    pathD = curve
      .map((p, idx) => {
        const x = (idx / (curve.length - 1)) * 560;
        const y = 140 - ((p.equity - minY) / span) * 120;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  return (
    <div className="space-y-3 p-3.5 text-[12px]">
      <div className="grid grid-cols-3 gap-2">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-fg-muted">{k.label}</div>
            <div className="font-mono text-[14px] font-semibold text-fg-editor">{k.value}</div>
          </div>
        ))}
      </div>
      {pathD && (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-2.5">
          <div className="mb-1 text-[10.5px] font-medium text-fg-muted">Equity Curve ({curve.length} pts)</div>
          <svg viewBox="0 0 560 155" className="h-40 w-full overflow-visible">
            <path d={pathD} fill="none" stroke="var(--color-workbench-accent, #10b981)" strokeWidth="2" />
          </svg>
        </div>
      )}
      {artifact.content.trim() && (
        <pre className="max-h-72 overflow-auto rounded-lg border border-border-subtle bg-surface-1 p-3 font-mono text-[11px] leading-relaxed text-fg-editor whitespace-pre-wrap">
          {artifact.content}
        </pre>
      )}
    </div>
  );
};

export const quantStageContribution: StageContribution = {
  workbenchId: 'quant',
  authorGuidance:
    'Emit quant.tearsheet (metrics + equity_curve in structured), quant.formula (alpha expression), or quant.backtest_csv.',
  domains: [
    {
      domain: 'quant.tearsheet',
      label: 'Strategy Tearsheet',
      icon: Activity,
      badge: (art) =>
        typeof art.structured?.annualized_sharpe === 'number'
          ? `SR ${art.structured.annualized_sharpe.toFixed(2)}`
          : 'Tearsheet',
      render: (art) => <TearsheetStagePreview artifact={art} />,
      lineage: (art, host) => {
        const s = art.structured || {};
        const strategyId = String(s.strategy_id || art.artifactId);
        const go = (tab: 'alpha' | 'tearsheet' | 'risk_audit' | 'execution', title: string) =>
          host.openTab('quant', tab, {
            url: `custos://resource/${tab}?strategy=${encodeURIComponent(strategyId)}`,
            title,
            workspaceId: art.workspaceId,
          });
        const steps = [
          { tab: 'alpha' as const, label: 'Alpha Formula', detail: typeof s.symbol === 'string' ? s.symbol : strategyId.slice(0, 12) },
          { tab: 'tearsheet' as const, label: 'Backtest Tearsheet', detail: typeof s.annualized_sharpe === 'number' ? `SR ${s.annualized_sharpe.toFixed(2)}` : 'Metrics' },
          { tab: 'risk_audit' as const, label: 'Risk Audit Gate', detail: s.lookahead_clean === true ? 'Clean' : 'Verify' },
          { tab: 'execution' as const, label: 'Execution Desk', detail: 'Permit-gated' },
        ];
        return (
          <div className="space-y-2 p-3 text-xs">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">Strategy Lineage</div>
            <div className="divide-y divide-border-subtle/50 rounded-lg border border-border-subtle bg-surface-1">
              {steps.map((step, idx) => (
                <button
                  key={step.tab}
                  type="button"
                  onClick={() => go(step.tab, step.label)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-surface-2/70 transition cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-fg-editor">
                    <span className="font-mono text-[10px] text-fg-subtle">{idx + 1}.</span>
                    <span className="font-medium">{step.label}</span>
                  </span>
                  <span className="font-mono text-[10.5px] text-fg-muted">{step.detail}</span>
                </button>
              ))}
            </div>
          </div>
        );
      },
    },
    {
      domain: 'quant.formula',
      label: 'Alpha Formula',
      icon: Sigma,
      badge: (art) => String(art.structured?.symbol || 'Alpha'),
    },
    {
      domain: 'quant.backtest_csv',
      label: 'Backtest Series',
      icon: Table2,
      badge: () => 'Series',
    },
  ],
  actions: [
    {
      id: 'submit_backtest',
      label: 'Run Backtest',
      appliesTo: ['quant.tearsheet', 'quant.formula', 'quant.backtest_csv'],
      risk: 'confirm',
      summary: (art) => `Run verified backtest for strategy "${art.structured?.strategy_id || art.artifactId}"`,
      run: async (art, host) => {
        const strategyId = String(art.structured?.strategy_id || art.artifactId);
        let taskId = art.taskId;
        if (!taskId) {
          const created = await host.createTask({
            title: `Backtest · ${strategyId}`,
            packId: 'quant',
            workspaceId: art.workspaceId,
          });
          taskId = created?.id;
        }
        if (!taskId) {
          host.toast('Could not bind a Quant task for backtest');
          return;
        }
        await daemonClient.submitQuantBacktest({
          strategy_id: strategyId,
          task_id: taskId,
          symbol: typeof art.structured?.symbol === 'string' ? art.structured.symbol : undefined,
          timeframe: typeof art.structured?.timeframe === 'string' ? art.structured.timeframe : undefined,
          formula: typeof art.structured?.formula === 'string' ? art.structured.formula : art.content,
        });
        host.toast('Backtest submitted cleanly');
        host.openTab('quant', 'tearsheet', {
          url: `custos://resource/tearsheet?strategy=${encodeURIComponent(strategyId)}`,
          title: 'Tearsheet',
          workspaceId: art.workspaceId,
        });
      },
    },
    {
      id: 'open_tearsheet',
      label: 'Open Tearsheet',
      appliesTo: ['quant.tearsheet', 'quant.formula', 'quant.backtest_csv'],
      risk: 'safe',
      summary: (_art) => `Open Strategy Tearsheet in Quant canvas`,
      run: async (art, host) => {
        const strategyId = String(art.structured?.strategy_id || art.artifactId);
        host.openTab('quant', 'tearsheet', {
          url: `custos://resource/tearsheet?strategy=${encodeURIComponent(strategyId)}`,
          title: 'Tearsheet',
          workspaceId: art.workspaceId,
        });
      },
    },
  ],
  primaryAction: (art) => (art.domain === 'quant.formula' ? 'submit_backtest' : 'open_tearsheet'),
};
