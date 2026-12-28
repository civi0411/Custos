import React, { useMemo, useState } from 'react';
import { Bot, Check, LoaderCircle, Play, Sliders, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { daemonClient } from '@/api/daemon_client';
import type { RunStrategySweepParams, StrategySweepResult } from '@/api/workbenches/quant_types';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { agentMutationStore, useAgentMutationStore } from '@/context/app/agentMutationStore';
import { RedlineDiffView } from '@/components/common/RedlineDiffView';
import { QuantStudyLedgerBar } from './QuantStudyLedgerBar';
import {
  QUANT_STRATEGY_STARTERS,
  parseParamAnnotations,
  stripParamComments,
  updateParamInFormula,
} from './quantParamParser';

export interface AlphaSweepPanelProps {
  strategyId?: string;
  symbol: string;
  timeframe: string;
  formula: string;
  onChangeFormula: (nextFormula: string) => void;
  onScanFormula: (cleanFormula: string) => void;
  onShowToast?: (msg: string) => void;
}

export const AlphaSweepPanel: React.FC<AlphaSweepPanelProps> = ({
  strategyId,
  symbol,
  timeframe,
  formula,
  onChangeFormula,
  onScanFormula,
  onShowToast,
}) => {
  const navigate = useNavigate();
  const mutationState = useAgentMutationStore();
  const quantMutation = mutationState.mutations['quant:strategies'];
  const stagedFormula = mutationState.candidates.find(
    (c) => c.workbenchId === 'quant' && c.topic === 'strategies',
  );

  const [sweeping, setSweeping] = useState(false);
  const [evaluatingPinned, setEvaluatingPinned] = useState(false);
  const [sweepRes, setSweepRes] = useState<StrategySweepResult | null>(null);
  const [lastSweepParams, setLastSweepParams] = useState<RunStrategySweepParams | null>(null);
  const [sweepError, setSweepError] = useState<string | null>(null);
  const [pinnedEvaluationMatched, setPinnedEvaluationMatched] = useState(false);
  const [trainEndIdx, setTrainEndIdx] = useState('');
  const [validationEndIdx, setValidationEndIdx] = useState('');
  const params = useMemo(() => parseParamAnnotations(formula), [formula]);

  const handleRunSweep = async () => {
    if (!symbol.trim() || sweeping) return;
    setSweeping(true);
    setSweepError(null);
    setPinnedEvaluationMatched(false);
    try {
      const baseClean = stripParamComments(formula);
      const formulas = baseClean ? [baseClean] : undefined;
      const tEnd = trainEndIdx.trim() ? Number(trainEndIdx) : undefined;
      const vEnd = validationEndIdx.trim() ? Number(validationEndIdx) : undefined;
      const resolvedStrategyId = strategyId?.trim() || `${symbol.trim().toUpperCase()}_${timeframe}_draft`;
      const sweepParams: RunStrategySweepParams = {
        strategy_id: resolvedStrategyId,
        symbol: symbol.trim().toUpperCase(),
        timeframe,
        formulas,
        fast_periods: formulas ? undefined : [5, 10, 15],
        slow_periods: formulas ? undefined : [20, 40, 60],
        walk_forward_split: 0.7,
        cost_multipliers: [1.0, 2.0, 3.0],
        ...(tEnd !== undefined && Number.isInteger(tEnd) && vEnd !== undefined && Number.isInteger(vEnd)
          ? { train_end_idx: tEnd, validation_end_idx: vEnd }
          : {}),
      };
      const res = await daemonClient.runStrategySweep(sweepParams);
      setLastSweepParams(sweepParams);
      setSweepRes(res);
      agentMutationStore.clearMutation('quant', 'strategies');
      onShowToast?.(
        `Sweep complete: validation SR ${res.best_oos_sharpe.toFixed(2)} · holdout not evaluated · PBO ${
          res.pbo.available ? `${(res.pbo.probability * 100).toFixed(1)}%` : `N/A (${res.pbo.status})`
        } · DSR ${res.deflated_sharpe.toFixed(2)}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSweepError(`Sweep failed: ${message}`);
      onShowToast?.(`Sweep failed: ${message}`);
    } finally {
      setSweeping(false);
    }
  };

  const handleEvaluatePinned = async () => {
    if (!sweepRes || !lastSweepParams || evaluatingPinned) return;
    setEvaluatingPinned(true);
    setSweepError(null);
    setPinnedEvaluationMatched(false);
    try {
      const res = await daemonClient.runStrategySweep({
        ...lastSweepParams,
        expected_candidate_revision: sweepRes.candidate_revision,
        expected_dataset_revision: sweepRes.dataset_revision,
        expected_split_revision: sweepRes.split_revision,
      });
      setSweepRes(res);
      setPinnedEvaluationMatched(true);
      onShowToast?.('Pinned Quant evaluation matched the exact candidate, dataset and split revisions.');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSweepError(`Pinned evaluation rejected: ${message}`);
      onShowToast?.(`Pinned evaluation rejected: ${message}`);
    } finally {
      setEvaluatingPinned(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-border-subtle bg-surface-1/70 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="size-3.5 text-workbench-accent shrink-0" />
          <span className="font-semibold text-fg-editor">Quant Interactive Cockpit</span>
          {quantMutation && (
            <span className="inline-flex items-center gap-1 rounded bg-task-active/15 px-1.5 py-0.5 font-mono text-[9.5px] text-task-active animate-pulse">
              Updated by {quantMutation.actor}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={sweeping || !symbol.trim()}
            onClick={() => void handleRunSweep()}
            className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Play className="size-3" />
            <span>{sweeping ? 'Sweeping…' : 'Walk-Forward + 3x Cost Sweep'}</span>
          </button>
          {sweepRes && (
            <button
              type="button"
              disabled={sweeping || evaluatingPinned}
              onClick={() => void handleEvaluatePinned()}
              title="Re-evaluate only if the exact candidate, market bars and split revisions still match"
              className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] text-fg-editor hover:bg-surface-3 disabled:opacity-50 cursor-pointer"
            >
              {evaluatingPinned ? <LoaderCircle className="size-3 animate-spin" /> : <Check className="size-3 text-task-active" />}
              <span>{evaluatingPinned ? 'Checking pinned revisions…' : 'Re-evaluate pinned'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              navigate(
                buildBossRoomRoute({
                  personaId: 'risk-sentinel',
                  prompt: `Audit walk-forward PBO & 3x transaction cost stress for ${symbol} (${timeframe})${
                    sweepRes
                      ? ` — candidateRev=${sweepRes.candidate_revision}, datasetRev=${sweepRes.dataset_revision}, splitRev=${sweepRes.split_revision}, validation SR=${sweepRes.best_oos_sharpe.toFixed(2)}, holdout not evaluated, PBO=${
                          sweepRes.pbo.available ? `${(sweepRes.pbo.probability * 100).toFixed(1)}%` : `N/A (${sweepRes.pbo.status})`
                        }`
                      : ''
                  }. Formula: ${stripParamComments(formula) || 'dual_ma grid'}`,
                }),
              )
            }
            className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] text-fg-editor hover:bg-surface-3 cursor-pointer"
          >
            <Bot className="size-3 text-workbench-accent" /> @risk-sentinel
          </button>
        </div>
      </div>

      {sweepError && (
        <div role="alert" className="rounded border border-task-blocked/35 bg-task-blocked/10 px-2.5 py-2 text-[11px] text-task-blocked">
          <p>{sweepError}</p>
          {sweepRes && <p className="mt-1 text-fg-muted">The results below are the last completed evaluation and were not replaced by this failed request.</p>}
        </div>
      )}

      <QuantStudyLedgerBar
        sweepRes={sweepRes}
        trainEndIdx={trainEndIdx}
        validationEndIdx={validationEndIdx}
        onChangeTrainEndIdx={setTrainEndIdx}
        onChangeValidationEndIdx={setValidationEndIdx}
        onShowToast={onShowToast}
      />

      {/* 6 Quant Research Starters */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-fg-subtle">
          <Sparkles className="size-3" /> Starters:
        </span>
        {QUANT_STRATEGY_STARTERS.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => {
              onChangeFormula(st.formula);
              onScanFormula(stripParamComments(st.formula));
            }}
            title={st.hypothesis}
            className="rounded border border-border-subtle bg-surface-2/60 px-2 py-0.5 text-[10.5px] font-mono text-fg-muted hover:border-workbench-accent/50 hover:text-fg-editor cursor-pointer"
          >
            {st.mode}
          </button>
        ))}
      </div>

      {/* Live # @param UI Sliders */}
      {params.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded border border-border-subtle/70 bg-surface-0/60 p-2.5">
          {params.map((p) => (
            <label key={p.name} className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono text-[10.5px]">
                <span className="text-fg-muted">@param {p.name}</span>
                <span className="font-semibold text-workbench-accent">{p.value}</span>
              </div>
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={p.value}
                onChange={(e) => onChangeFormula(updateParamInFormula(formula, p.name, Number(e.target.value)))}
                style={{
                  ['--range-progress' as string]: `${Math.max(0, Math.min(100, ((p.value - p.min) / Math.max(1e-9, p.max - p.min)) * 100))}%`,
                }}
                className="accent-[var(--wb-quant)] cursor-pointer"
              />
            </label>
          ))}
        </div>
      )}

      {/* Staged Redline Diff Proposal */}
      {stagedFormula && (
        <RedlineDiffView
          title={stagedFormula.title}
          actor={stagedFormula.actor}
          beforeText={stagedFormula.beforeText}
          afterText={stagedFormula.afterText}
          acceptLabel="Apply Formula"
          onAccept={() => {
            onChangeFormula(stagedFormula.afterText);
            onScanFormula(stripParamComments(stagedFormula.afterText));
            agentMutationStore.clearCandidate(stagedFormula.id);
          }}
          onReject={() => agentMutationStore.clearCandidate(stagedFormula.id)}
        />
      )}

      {/* Walk-Forward + Cost-Stress Sweep Table */}
      {sweepRes && (
        <div className="space-y-2 pt-1">
          <section aria-label="Evaluation scope" className="rounded border border-border-subtle bg-surface-0/50 px-2.5 py-2 text-[10px] text-fg-muted">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong className="text-fg-editor">Validation result</strong>
              <span>Holdout not evaluated</span>
              {pinnedEvaluationMatched && <span role="status" className="text-task-active">Pinned revisions matched</span>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono" title="Full revision digests are retained by the result and sent on pinned re-evaluation.">
              <span>Candidate {sweepRes.candidate_revision.slice(0, 12)}</span>
              <span>Dataset {sweepRes.dataset_revision.slice(0, 12)}</span>
              <span>Split {sweepRes.split_revision.slice(0, 12)}</span>
            </div>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span>
              Split {sweepRes.in_sample_bars} IS / {sweepRes.out_of_sample_bars} OOS bars · Best:{' '}
              <strong className="text-fg-editor">{sweepRes.best_formula}</strong>
            </span>
            <div className="flex items-center gap-2">
              <span className={!sweepRes.pbo.available ? 'text-fg-muted font-bold' : sweepRes.pbo.is_overfitted ? 'text-task-failed font-bold' : 'text-task-active font-bold'}>
                {sweepRes.pbo.available
                  ? `PBO ${(sweepRes.pbo.probability * 100).toFixed(1)}%`
                  : `PBO N/A (${sweepRes.pbo.status})`}
              </span>
              <span className="text-task-done">DSR {sweepRes.deflated_sharpe.toFixed(2)}</span>
            </div>
          </div>
          <div className="overflow-x-auto rounded border border-border-subtle">
            <table className="w-full text-left border-collapse text-[11px] font-mono">
              <caption className="sr-only">Walk-forward validation and transaction cost stress results for the selected strategy candidates</caption>
              <thead className="bg-surface-2/60 text-[10px] uppercase text-fg-subtle">
                <tr>
                  <th className="px-2.5 py-1.5">Candidate</th>
                  <th className="px-2 py-1.5 whitespace-nowrap">IS SR</th>
                  <th className="px-2 py-1.5 whitespace-nowrap">OOS SR</th>
                  <th className="px-2 py-1.5 whitespace-nowrap">2x Cost SR</th>
                  <th className="px-2 py-1.5 whitespace-nowrap">3x Cost SR</th>
                  <th className="px-2 py-1.5 whitespace-nowrap">MaxDD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/50">
                {sweepRes.candidates.map((c) => {
                  const s2 = c.cost_stress.find((x) => Math.abs(x.multiplier - 2) < 0.1);
                  const s3 = c.cost_stress.find((x) => Math.abs(x.multiplier - 3) < 0.1);
                  return (
                    <tr
                      key={c.label}
                      className="hover:bg-surface-2/40"
                    >
                      <td className="px-2.5 py-1.5 font-medium">
                        <button
                          type="button"
                          onClick={() => onChangeFormula(c.formula)}
                          title={c.formula}
                          className="max-w-[170px] truncate text-left text-fg-editor hover:text-workbench-accent hover:underline cursor-pointer"
                        >
                          {c.formula}
                        </button>
                      </td>
                      <td className="px-2 py-1.5">{c.in_sample_sharpe.toFixed(2)}</td>
                      <td className={`px-2 py-1.5 font-semibold ${c.out_of_sample_sharpe >= 0.5 ? 'text-task-active' : 'text-fg-muted'}`}>
                        {c.out_of_sample_sharpe.toFixed(2)}
                      </td>
                      <td className="px-2 py-1.5">{s2 ? s2.sharpe.toFixed(2) : '—'}</td>
                      <td className={`px-2 py-1.5 ${s3 && s3.sharpe < 0 ? 'text-task-failed' : ''}`}>
                        {s3 ? s3.sharpe.toFixed(2) : '—'}
                      </td>
                      <td className="px-2 py-1.5 text-task-failed">{(c.max_drawdown * 100).toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
