import React, { useState } from 'react';
import { Flame, ShieldCheck } from 'lucide-react';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { burnQuantHoldout, countQuantStudyTrials, ensureQuantStudyFamily } from '@/api/plan_controls_client';
import type { StrategySweepResult } from '@/api/workbenches/quant_types';

interface QuantStudyLedgerBarProps {
  sweepRes: StrategySweepResult | null;
  trainEndIdx: string;
  validationEndIdx: string;
  onChangeTrainEndIdx: (val: string) => void;
  onChangeValidationEndIdx: (val: string) => void;
  onShowToast?: (msg: string) => void;
}

export const QuantStudyLedgerBar: React.FC<QuantStudyLedgerBarProps> = ({
  sweepRes,
  trainEndIdx,
  validationEndIdx,
  onChangeTrainEndIdx,
  onChangeValidationEndIdx,
  onShowToast,
}) => {
  const [familyId, setFamilyId] = useState('default-study');
  const [trialsCount, setTrialsCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const ensureAndCheck = async () => {
    const fid = familyId.trim();
    if (!fid) return;
    setBusy(true);
    setStatusError(null);
    try {
      await ensureQuantStudyFamily(fid, 1);
      const res = await countQuantStudyTrials(fid);
      setTrialsCount(res?.trials_count ?? 0);
      onShowToast?.(`Study family '${fid}' ready (${res?.trials_count ?? 0} trials).`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const burnHoldout = async () => {
    const fid = familyId.trim();
    if (!fid || !sweepRes) return;
    const confirmed = await confirmDialog({
      title: 'Burn Holdout?',
      message: `Consume single-shot holdout burn for study family '${fid}'? This cannot be undone.`,
      confirmLabel: 'Burn Holdout',
      danger: true,
    });
    if (!confirmed) return;
    setBusy(true);
    setStatusError(null);
    try {
      await burnQuantHoldout({
        burn_id: `burn-${Date.now()}`,
        family_id: fid,
        candidate_revision: sweepRes.candidate_revision,
        dataset_revision: sweepRes.dataset_revision,
        split_revision: sweepRes.split_revision,
        actor: 'human',
      });
      onShowToast?.(`Holdout burn recorded for '${fid}'.`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-border-subtle/70 bg-surface-0/50 px-2.5 py-1.5 text-[10.5px]">
      <span className="font-mono text-fg-subtle uppercase">Split bounds:</span>
      <input
        type="number"
        min={6}
        value={trainEndIdx}
        onChange={(e) => onChangeTrainEndIdx(e.target.value)}
        placeholder="train_end_idx"
        aria-label="Train end index"
        className="w-24 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10.5px] text-fg-editor"
      />
      <input
        type="number"
        min={11}
        value={validationEndIdx}
        onChange={(e) => onChangeValidationEndIdx(e.target.value)}
        placeholder="val_end_idx"
        aria-label="Validation end index"
        className="w-24 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10.5px] text-fg-editor"
      />
      <span className="mx-1 h-3.5 w-px bg-border-subtle" />
      <input
        type="text"
        value={familyId}
        onChange={(e) => setFamilyId(e.target.value)}
        placeholder="study_family_id"
        aria-label="Study family ID"
        className="w-32 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10.5px] text-fg-editor"
      />
      <button
        type="button"
        disabled={busy || !familyId.trim()}
        onClick={() => void ensureAndCheck()}
        className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10.5px] text-fg-editor hover:bg-surface-3 disabled:opacity-50 cursor-pointer"
      >
        <ShieldCheck className="size-3" /> {trialsCount !== null ? `Trials: ${trialsCount}` : 'Check Ledger'}
      </button>
      {sweepRes && (
        <button
          type="button"
          disabled={busy || !familyId.trim()}
          onClick={() => void burnHoldout()}
          className="inline-flex items-center gap-1 rounded border border-task-failed/40 bg-task-failed/10 px-2 py-0.5 text-[10.5px] text-task-failed hover:bg-task-failed/20 disabled:opacity-50 cursor-pointer"
        >
          <Flame className="size-3" /> Burn Holdout
        </button>
      )}
      {statusError && <span role="alert" className="text-[10.5px] text-task-failed">{statusError}</span>}
    </div>
  );
};
