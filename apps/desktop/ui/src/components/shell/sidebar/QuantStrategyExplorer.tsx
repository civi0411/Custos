import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { ShieldCheck, Activity, BarChart2 } from 'lucide-react';
import { QuantOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { Tooltip } from '@/components/common';
import { CollapsibleSection } from '@/components/common/CollapsibleSection';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { daemonClient } from '@/api/daemon_client';
import { quantSelectionStore, useQuantSelection } from '@/components/workbenches/quant/quantSelectionStore';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';

export interface QuantStrategyExplorerProps {
  selectedTaskId?: string | null;
  activeWorkspaceId?: string;
  activeSessionId?: string;
  activeSessionTaskId?: string;
  filterQuery?: string;
  filterActiveOnly?: boolean;
  onClearFilters?: () => void;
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
  filterQuery = '',
  filterActiveOnly = false,
  onClearFilters,
}) => {
  const navigate = useNavigate();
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
    const load = () => {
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
    };
    load();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (
        (ev.type === 'domain_data_updated' && ev.workbench_id === 'quant') ||
        ev.type === 'run_updated'
      ) {
        load();
      }
    });
    window.addEventListener('custos:workspace-mutated', load);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('custos:workspace-mutated', load);
    };
  }, [propStrategies, scopeKey]);

  const allStrategies = propStrategies ?? loadedStrategies;
  const q = filterQuery.trim().toLowerCase();
  const strategies = allStrategies.filter((s) => {
    if (filterActiveOnly && s.status !== 'live') return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.universe.toLowerCase().includes(q) ||
      (s.symbol || '').toLowerCase().includes(q)
    );
  });
  const openStrategy = (strat: StrategyItem) => {
    quantSelectionStore.update({
      strategyId: strat.id,
      symbol: strat.symbol || selection.symbol,
      timeframe: strat.timeframe || selection.timeframe,
      formula: strat.formula || selection.formula,
    }, false, scopeKey);
    onShowToast?.(`Selected strategy ${strat.name}`);
    const taskQuery = taskScope ? `task=${encodeURIComponent(taskScope)}&` : '';
    onOpenTab?.('tearsheet', `custos://quant/tearsheet?${taskQuery}strategy=${encodeURIComponent(strat.id)}`, `Tearsheet · ${strat.name}`);
  };
  const showStrategyMenu = (x: number, y: number, target: HTMLButtonElement, strat: StrategyItem) => {
    contextMenuService.open(x, y, [
      { id: 'open-tearsheet', label: 'Open Strategy Tearsheet', execute: () => openStrategy(strat) },
      {
        id: 'hand-strategy-boss',
        label: 'Hand Strategy to Boss…',
        separatorBefore: true,
        execute: () => {
          const prompt = `Audit quant strategy "${strat.name}" (${strat.id})${strat.formula ? ` with formula: ${strat.formula}` : ''}`;
          navigate(buildBossRoomRoute({ personaId: 'boss', threadId: 'new', prompt }));
        },
      },
      { id: 'copy-strategy-id', label: 'Copy Strategy ID', separatorBefore: true, execute: async () => {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
        await navigator.clipboard.writeText(strat.id);
      } },
    ], strat, target);
  };

  return (
    <div className="space-y-2.5">
      <CollapsibleSection
        title="Strategies"
        count={strategies.length}
        storageKey="custos.quant.strategies"
        bodyClassName="space-y-1.5"
      >
        {allStrategies.length === 0 ? (
          <div className="p-4 text-center rounded-2xl border border-border-subtle/80 bg-surface-1/70 text-fg-muted text-[11px] space-y-2.5">
            <div className="mx-auto flex items-center justify-center">
              <QuantOwlIcon className="size-12 drop-shadow-xs" />
            </div>
            <div className="space-y-1">
              <div className="text-fg-editor font-semibold text-xs">No quantitative strategies yet</div>
              <p className="text-fg-subtle text-[11px]">Discover alphas or run a backtest in Alpha Studio.</p>
            </div>
            <button
              type="button"
              onClick={() => (onOpenTab ? onOpenTab('alpha') : onShowToast?.('Opening Alpha Studio...'))}
              className="px-3 py-1.5 text-xs bg-workbench-accent text-on-accent rounded-lg font-medium hover:opacity-90 transition cursor-pointer"
            >
              Open Alpha Studio
            </button>
          </div>
        ) : strategies.length === 0 ? (
          <div className="p-3 text-center space-y-2 rounded-xl border border-border-subtle/70 bg-surface-1/60 text-[11px] text-fg-muted">
            <div>No strategies match the current filter.</div>
            {onClearFilters && (
              <button
                type="button"
                onClick={onClearFilters}
                className="text-workbench-accent hover:underline font-medium cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          strategies.map((strat) => {
            const isSelected = selection.strategyId === strat.id;
            return (
              <button
                type="button"
                key={strat.id}
                data-sidebar-active={isSelected ? 'true' : undefined}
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
                className={`block w-full p-2.5 rounded-xl border text-left cursor-pointer transition space-y-1 ${
                  isSelected
                    ? 'border-border-default border-l-2 border-l-workbench-accent bg-surface-2'
                    : 'border-border-subtle/80 bg-surface-1/70 hover:bg-surface-2/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-fg-editor truncate">{strat.name}</span>
                  <span
                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded-md border ${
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
      </CollapsibleSection>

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
