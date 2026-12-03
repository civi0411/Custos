import React, { useEffect, useState } from 'react';
import { TrendingUp, ShieldCheck, Activity, BarChart2 } from 'lucide-react';
import { Tooltip } from '@/components/common';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { daemonClient } from '@/api/daemon_client';
import { quantSelectionStore, useQuantSelection } from '@/components/workbenches/quant/quantSelectionStore';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';

export interface QuantStrategyExplorerProps {
  selectedTaskId?: string | null;
  activeWorkspaceId?: string;
  activeSessionId?: string;
  activeSessionTaskId?: string;
  onShowToast?: (message: string) => void;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
  strategies?: StrategyItem[];
}

export interface StrategyItem {
  id: string;
  name: string;
  universe: string;
  symbol?: string;
  timeframe?: string;
  formula?: string;
  sharpe: number | null;
  icMean: number | null;
  status: string;
}

export const QuantStrategyExplorer: React.FC<QuantStrategyExplorerProps> = ({
  onShowToast,
  onOpenTab,
  strategies: propStrategies,
  selectedTaskId,
  activeWorkspaceId,
  activeSessionId,
  activeSessionTaskId,
}) => {
  const taskScope = selectedTaskId || activeSessionTaskId;
  const scopeKey = taskScope
    ? `task:${taskScope}`
    : activeWorkspaceId
      ? `workspace:${activeWorkspaceId}`
      : activeSessionId
        ? `session:${activeSessionId}`
        : 'global';
  const selection = useQuantSelection(scopeKey);
  const [loadedStrategies, setLoadedStrategies] = useState<StrategyItem[]>([]);

  useEffect(() => {
    if (propStrategies) return;
    let active = true;
    daemonClient
      .listQuantStrategies()
      .then((res) => {
        if (!active || !res?.strategies) return;
        const mapped: StrategyItem[] = res.strategies.map((s) => ({
          id: s.id,
          name: s.name,
          universe: `${s.market} · ${s.symbol} (${s.timeframe})`,
          symbol: s.symbol,
          timeframe: s.timeframe,
          formula: s.formula,
          sharpe: s.latest_sharpe ?? null,
          icMean: s.latest_ic_mean ?? null,
          status: s.status,
        }));
        setLoadedStrategies(mapped);
      })
      .catch(() => {
        if (active) setLoadedStrategies([]);
      });
    return () => {
      active = false;
    };
  }, [propStrategies, scopeKey]);

  const strategies = propStrategies ?? loadedStrategies;
  const openStrategy = (strat: StrategyItem) => {
    quantSelectionStore.update({
      strategyId: strat.id,
      symbol: strat.symbol || selection.symbol,
      timeframe: strat.timeframe || selection.timeframe,
      formula: strat.formula || selection.formula,
    }, false, scopeKey);
    onShowToast?.(`Selected strategy ${strat.name}`);
    const taskQuery = taskScope ? `task=${encodeURIComponent(taskScope)}&` : '';
    onOpenTab?.('tearsheet', `custos://quant/tearsheet?${taskQuery}strategy=${encodeURIComponent(strat.id)}`, `Tearsheet · ${strat.id}`);
  };
  const showStrategyMenu = (x: number, y: number, target: HTMLButtonElement, strat: StrategyItem) => {
    contextMenuService.open(x, y, [
      { id: 'open-tearsheet', label: 'Open Strategy Tearsheet', execute: () => openStrategy(strat) },
      { id: 'copy-strategy-id', label: 'Copy Strategy ID', separatorBefore: true, execute: async () => {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
        await navigator.clipboard.writeText(strat.id);
      } },
    ], strat, target);
  };

  return (
    <div className="space-y-2">
      <div className="p-2.5 rounded-xl border border-border-subtle bg-surface-2/40 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="size-4 text-workbench-accent shrink-0" />
            <span className="font-bold text-xs text-fg-editor truncate">Active Strategy Portfolio</span>
          </div>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-research/10 text-research border border-research/20">
            QUANT
          </span>
        </div>

        <div className="text-[11px] text-fg-muted leading-relaxed">
          Supervised factor models, risk parity mandates, and execution order tickets.
        </div>
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="text-[10px] font-semibold text-fg-subtle uppercase tracking-wider px-1">
          Strategies ({strategies.length})
        </div>

        {strategies.length === 0 ? (
          <div className="p-3 text-center border border-dashed border-border-subtle rounded-lg text-fg-muted text-[11px] space-y-2">
            <p>No active quantitative strategies registered in workspace.</p>
            <button
              type="button"
              onClick={() => (onOpenTab ? onOpenTab('alpha') : onShowToast?.('Opening Alpha Studio...'))}
              className="px-2.5 py-1 text-[11px] bg-surface-2 hover:bg-surface-2 text-fg-editor rounded transition"
            >
              Scan Strategy in Studio
            </button>
          </div>
        ) : (
          strategies.map((strat) => {
            const isSelected = selection.strategyId === strat.id;
            return (
              <button
                type="button"
                key={strat.id}
                onClick={() => openStrategy(strat)}
                aria-pressed={isSelected}
                onContextMenu={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  showStrategyMenu(event.clientX, event.clientY, event.currentTarget, strat);
                }}
                onKeyDown={event => {
                  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  showStrategyMenu(rect.left, rect.bottom, event.currentTarget, strat);
                }}
                className={`block w-full p-2.5 rounded-lg border text-left cursor-pointer transition space-y-1 ${
                  isSelected
                    ? 'border-workbench-accent/50 bg-surface-2'
                    : 'border-border-subtle bg-surface-1 hover:bg-surface-2'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg-editor truncate">{strat.name}</span>
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${
                      strat.status === 'live'
                        ? 'bg-task-active/10 text-task-active border-task-active/20'
                        : 'bg-task-blocked/10 text-task-blocked border-task-blocked/20'
                    }`}
                  >
                    {strat.status.toUpperCase()}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] text-fg-subtle">
                  <span className="truncate">{strat.universe}</span>
                  <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
                    <span className="text-task-active/90">
                      SR {strat.sharpe != null ? strat.sharpe.toFixed(2) : '—'}
                    </span>
                    {strat.icMean != null && (
                      <span className="text-fg-muted">IC {(strat.icMean * 100).toFixed(1)}%</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="pt-2 border-t border-border-subtle flex items-center justify-around text-xs text-fg-muted">
        <Tooltip content="Open Alpha Factor Studio">
          <button
            type="button"
            onClick={() => (onOpenTab ? onOpenTab('alpha') : onShowToast?.('Opening Alpha Studio in main canvas...'))}
            className="flex items-center gap-1 hover:text-fg-editor transition py-1 text-[11px]"
          >
            <Activity className="size-3 text-workbench-accent" />
            <span>Alphas</span>
          </button>
        </Tooltip>
        <span className="text-fg-subtle">|</span>
        <Tooltip content="Open Performance Tearsheet">
          <button
            type="button"
            onClick={() => (onOpenTab ? onOpenTab('tearsheet') : onShowToast?.('Opening Tearsheet in main canvas...'))}
            className="flex items-center gap-1 hover:text-fg-editor transition py-1 text-[11px]"
          >
            <BarChart2 className="size-3 text-task-active" />
            <span>Tearsheet</span>
          </button>
        </Tooltip>
        <span className="text-fg-subtle">|</span>
        <Tooltip content="Open Risk & Lookahead Bias Audit">
          <button
            type="button"
            onClick={() => (onOpenTab ? onOpenTab('risk_audit') : onShowToast?.('Opening Risk Audit in main canvas...'))}
            className="flex items-center gap-1 hover:text-fg-editor transition py-1 text-[11px]"
          >
            <ShieldCheck className="size-3 text-task-blocked" />
            <span>Risk</span>
          </button>
        </Tooltip>
      </div>
    </div>
  );
};
