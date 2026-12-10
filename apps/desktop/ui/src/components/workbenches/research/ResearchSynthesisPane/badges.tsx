import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Lock,
  FileCheck,
  AlertCircle,
} from 'lucide-react';
import type { SynthesisProposalStatus } from '@/types/domain';
import type { ClaimGroundingLevel } from '@/types/research';

export const renderGroundingBadge = (level: ClaimGroundingLevel | string) => {
  switch (String(level || '').toUpperCase()) {
    case 'L3_SEALED':
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-active/15 text-task-active border border-task-active/35 font-mono text-[10px] font-semibold">
          <Lock size={10} /> L3 SEALED
        </span>
      );
    case 'L2_VERIFIED':
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-workbench-accent/12 text-fg-editor border border-workbench-accent/35 font-mono text-[10px] font-semibold">
          <CheckCircle2 size={10} className="text-workbench-accent" /> L2 VERIFIED
        </span>
      );
    case 'L1_CITED':
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-task-blocked/12 text-task-blocked border border-task-blocked/30 font-mono text-[10px] font-semibold">
          <FileCheck size={10} /> L1 CITED
        </span>
      );
    case 'L0_UNGROUNDED':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-2 text-fg-muted border border-border-subtle font-mono text-[10px] font-semibold">
          <AlertCircle size={10} /> L0 UNGROUNDED
        </span>
      );
  }
};

export const renderStatusBadge = (status: SynthesisProposalStatus) => {
  switch (status) {
    case 'handoff_completed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-task-active/15 text-task-active border border-task-active/35 text-[10px] font-semibold uppercase tracking-wider">
          <CheckCircle2 size={10} /> Completed
        </span>
      );
    case 'submitted':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-workbench-accent/12 text-fg-editor border border-workbench-accent/35 text-[10px] font-semibold uppercase tracking-wider">
          <ShieldCheck size={10} className="text-workbench-accent" /> Submitted
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-task-failed/12 text-task-failed border border-task-failed/30 text-[10px] font-semibold uppercase tracking-wider">
          <XCircle size={10} /> Rejected
        </span>
      );
    case 'draft':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-2 text-fg-muted border border-border-subtle text-[10px] font-semibold uppercase tracking-wider">
          <Clock size={10} /> Draft
        </span>
      );
  }
};
