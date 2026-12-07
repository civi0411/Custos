import type { TaskStatus } from '@/types/domain';

export type TaskViewMode = 'board' | 'list';

export type TaskBucket = 'draft' | 'running' | 'attention' | 'done';

export interface TaskFilterOptions {
  query: string;
  packId: 'all' | 'code' | 'research' | 'quant' | 'copilot';
  status: 'all' | 'draft' | 'running' | 'blocked' | 'done';
}

export function getTaskBucket(status: TaskStatus): TaskBucket {
  const s = String(status).toLowerCase();
  if (s === 'running' || s === 'active' || s === 'completing') return 'running';
  if (s === 'blocked' || s === 'attention' || s === 'failed') return 'attention';
  if (s === 'done' || s === 'succeeded' || s === 'completed' || s === 'cancelled' || s === 'canceled') return 'done';
  return 'draft';
}

export function getPackInfo(packId?: string): { label: string; badgeClass: string; domain: string } {
  const p = (packId || '').toLowerCase();
  if (p.includes('code') || p.includes('eng')) {
    return {
      label: 'Coding',
      badgeClass: 'bg-coding-subtle text-coding border-coding-muted',
      domain: 'code',
    };
  }
  if (p.includes('research') || p.includes('science')) {
    return {
      label: 'Research',
      badgeClass: 'bg-research/10 text-research border-research/30',
      domain: 'research',
    };
  }
  if (p.includes('quant') || p.includes('alpha') || p.includes('trading')) {
    return {
      label: 'Quant',
      badgeClass: 'bg-quant-subtle text-quant border-quant/30',
      domain: 'quant',
    };
  }
  return {
    label: 'Copilot',
    badgeClass: 'bg-copilot-subtle text-copilot border-copilot-muted',
    domain: 'copilot',
  };
}
