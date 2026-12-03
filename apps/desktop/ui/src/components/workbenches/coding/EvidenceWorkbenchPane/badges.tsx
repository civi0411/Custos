import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  FileCode,
  GitBranch,
  CheckSquare,
  Terminal,
  FileText,
  Cpu,
  ShieldCheck,
} from 'lucide-react';
import type {
  ReviewStatus,
  FindingSeverity,
  ReviewTargetType,
} from '@/types/domain';

export const renderStatusBadge = (status: ReviewStatus) => {
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-task-active/10 text-task-active border border-task-active/20">
          <CheckCircle2 className="w-3 h-3" /> Approved
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-task-failed/10 text-task-failed border border-task-failed/20">
          <XCircle className="w-3 h-3" /> Rejected
        </span>
      );
    case 'degraded':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-task-blocked/10 text-task-blocked border border-task-blocked/20">
          <AlertTriangle className="w-3 h-3" /> Degraded
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-task-done/10 text-task-done border border-task-done/20">
          <Clock className="w-3 h-3" /> Pending
        </span>
      );
    default:
      return null;
  }
};

export const renderSeverityBadge = (severity: FindingSeverity) => {
  switch (severity) {
    case 'info':
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-done/10 text-task-done border border-task-done/20">
          info
        </span>
      );
    case 'warning':
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-blocked/10 text-task-blocked border border-task-blocked/20">
          warning
        </span>
      );
    case 'error':
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-failed/10 text-task-failed border border-task-failed/20">
          error
        </span>
      );
    case 'blocker':
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-task-failed/20 text-task-failed border border-task-failed/30">
          blocker
        </span>
      );
    default:
      return null;
  }
};

export const renderTargetIcon = (targetType: ReviewTargetType) => {
  switch (targetType) {
    case 'artifact':
      return <FileCode className="w-3.5 h-3.5 text-task-done" />;
    case 'diff':
      return <GitBranch className="w-3.5 h-3.5 text-task-active" />;
    case 'task':
      return <CheckSquare className="w-3.5 h-3.5 text-research" />;
    case 'run':
      return <Terminal className="w-3.5 h-3.5 text-task-blocked" />;
    case 'note':
      return <FileText className="w-3.5 h-3.5 text-accent" />;
    case 'workspace':
      return <Cpu className="w-3.5 h-3.5 text-task-failed" />;
    default:
      return <ShieldCheck className="w-3.5 h-3.5 text-fg-muted" />;
  }
};
