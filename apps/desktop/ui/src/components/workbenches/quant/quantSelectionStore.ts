import { useSyncExternalStore } from 'react';

export interface QuantSelectionState {
  strategyId: string;
  symbol: string;
  market: string;
  timeframe: string;
  formula: string;
  revision: number;
}

const initialState: QuantSelectionState = {
  strategyId: '',
  symbol: 'SPY',
  market: 'USStock',
  timeframe: '1d',
  formula: 'close / delay(close, 5) - 1.0',
  revision: 0,
};
const states = new Map<string, QuantSelectionState>([['global', initialState]]);

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export const quantSelectionStore = {
  getSnapshot(scopeKey = 'global'): QuantSelectionState {
    return states.get(scopeKey) ?? initialState;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  update(patch: Partial<Omit<QuantSelectionState, 'revision'>>, bumpRevision = false, scopeKey = 'global') {
    const current = this.getSnapshot(scopeKey);
    states.set(scopeKey, {
      ...current,
      ...patch,
      revision: bumpRevision ? current.revision + 1 : current.revision,
    });
    emit();
  },
  notifyMutation(scopeKey = 'global') {
    const current = this.getSnapshot(scopeKey);
    states.set(scopeKey, { ...current, revision: current.revision + 1 });
    emit();
  },
};

export function useQuantSelection(scopeKey = 'global'): QuantSelectionState {
  return useSyncExternalStore(
    quantSelectionStore.subscribe,
    () => quantSelectionStore.getSnapshot(scopeKey),
    () => quantSelectionStore.getSnapshot(scopeKey),
  );
}

