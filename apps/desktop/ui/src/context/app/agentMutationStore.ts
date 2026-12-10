import { useSyncExternalStore } from 'react';
import type { GlobalDaemonEvent } from '@/api/global_events';

export interface AgentMutationRecord {
  key: string;
  workbenchId: string;
  topic: string;
  actor: string;
  taskId?: string | null;
  workspaceId?: string | null;
  timestamp: number;
}

export interface StagedAgentCandidate {
  id: string;
  workbenchId: string;
  topic: string;
  resourceId: string;
  title: string;
  actor: string;
  beforeText: string;
  afterText: string;
  timestamp: number;
  meta?: Record<string, unknown>;
}

interface AgentMutationSnapshot {
  mutations: Record<string, AgentMutationRecord>;
  candidates: StagedAgentCandidate[];
}

class AgentMutationStore {
  private snapshot: AgentMutationSnapshot = { mutations: {}, candidates: [] };
  private listeners = new Set<() => void>();

  private emit() {
    this.snapshot = {
      mutations: { ...this.snapshot.mutations },
      candidates: [...this.snapshot.candidates],
    };
    this.listeners.forEach((fn) => fn());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AgentMutationSnapshot => this.snapshot;

  recordDomainEvent(ev: GlobalDaemonEvent): void {
    if (ev.type !== 'domain_data_updated') return;
    if (!ev.actor || !ev.actor.trim()) return;
    const key = `${ev.workbench_id}:${ev.topic}`;
    this.snapshot.mutations[key] = {
      key,
      workbenchId: ev.workbench_id,
      topic: ev.topic,
      actor: ev.actor.trim(),
      taskId: ev.task_id,
      workspaceId: ev.workspace_id,
      timestamp: Date.now(),
    };
    this.emit();
  }

  clearMutation(workbenchId: string, topic: string): void {
    const key = `${workbenchId}:${topic}`;
    if (!(key in this.snapshot.mutations)) return;
    delete this.snapshot.mutations[key];
    this.emit();
  }

  stageCandidate(candidate: Omit<StagedAgentCandidate, 'timestamp'>): void {
    const entry: StagedAgentCandidate = { ...candidate, timestamp: Date.now() };
    this.snapshot.candidates = [
      entry,
      ...this.snapshot.candidates.filter((c) => c.id !== candidate.id),
    ].slice(0, 24);
    this.emit();
  }

  clearCandidate(id: string): void {
    const next = this.snapshot.candidates.filter((c) => c.id !== id);
    if (next.length === this.snapshot.candidates.length) return;
    this.snapshot.candidates = next;
    this.emit();
  }
}

export const agentMutationStore = new AgentMutationStore();

export function useAgentMutationStore() {
  return useSyncExternalStore(
    agentMutationStore.subscribe,
    agentMutationStore.getSnapshot,
    agentMutationStore.getSnapshot,
  );
}
