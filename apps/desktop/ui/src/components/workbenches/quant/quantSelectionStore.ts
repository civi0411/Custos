import { useSyncExternalStore } from 'react';

export interface QuantSelectionState {
  strategyId: string;
  symbol: string;
  market: string;
  timeframe: string;
  formula: string;
  gatePassed?: boolean | null;
  revision: number;
}

const initialState: QuantSelectionState = {
  strategyId: '',
  symbol: 'SPY',
  market: 'USStock',
  timeframe: '1d',
  formula: 'close / delay(close, 5) - 1.0',
  gatePassed: null,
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
    const next: QuantSelectionState = {
      ...current,
      ...patch,
      revision: bumpRevision ? current.revision + 1 : current.revision,
    };
    states.set(scopeKey, next);
    if (scopeKey !== 'global') {
      const globalCurr = this.getSnapshot('global');
      // Never leak a scoped strategy's gate verdict onto global state (prevents A -> B bleed).
      const { gatePassed: _scopedGate, ...globalSafePatch } = patch;
      states.set('global', {
        ...globalCurr,
        ...globalSafePatch,
        revision: bumpRevision ? globalCurr.revision + 1 : globalCurr.revision,
      });
    }
    emit();
  },
  focusScope(scopeKey: string) {
    if (scopeKey === 'global') return;
    const scoped = states.get(scopeKey);
    if (!scoped) return;
    states.set('global', { ...scoped });
    emit();
  },
  notifyMutation(scopeKey = 'global') {
    const current = this.getSnapshot(scopeKey);
    states.set(scopeKey, { ...current, revision: current.revision + 1 });
    if (scopeKey !== 'global') {
      const globalCurr = this.getSnapshot('global');
      states.set('global', { ...globalCurr, revision: globalCurr.revision + 1 });
    }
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

