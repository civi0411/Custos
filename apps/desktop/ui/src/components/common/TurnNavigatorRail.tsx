import React from 'react';

export interface TurnNavigatorEntry {
  id: string;
  role: 'user' | 'assistant' | 'bot' | 'boss';
  label?: string;
}

export interface TurnNavigatorRailProps {
  turns: TurnNavigatorEntry[];
  activeIndex?: number;
  onSelectTurn: (id: string, index: number) => void;
}

export const TurnNavigatorRail: React.FC<TurnNavigatorRailProps> = ({
  turns,
  activeIndex,
  onSelectTurn,
}) => {
  if (turns.length < 3) return null;

  return (
    <nav
      aria-label="Turn navigator"
      className="flex max-h-[min(240px,50vh)] flex-col items-center gap-0.5 overflow-y-auto no-scrollbar rounded-full border border-border-subtle/80 bg-surface-1/90 p-1 shadow-sm backdrop-blur"
    >
      {turns.map((turn, idx) => {
        const isActive = activeIndex === idx;
        const colorClass =
          turn.role === 'user'
            ? 'bg-state-info/85'
            : turn.role === 'boss'
              ? 'bg-state-warning/90'
              : 'bg-workbench-accent/85';
        return (
          <button
            key={turn.id}
            type="button"
            onClick={() => onSelectTurn(turn.id, idx)}
            title={turn.label || `Turn ${idx + 1} (${turn.role})`}
            aria-label={`Jump to turn ${idx + 1}: ${turn.label || turn.role}`}
            className={`group flex size-6 shrink-0 items-center justify-center rounded-full transition cursor-pointer ${
              isActive ? 'ring-1 ring-fg-editor/70 bg-surface-2' : 'opacity-75 hover:opacity-100 hover:bg-surface-2/60'
            }`}
          >
            <span
              className={`block rounded-full transition-all ${colorClass} ${
                isActive ? 'h-3 w-1.5' : 'h-1.5 w-1.5 group-hover:h-2.5'
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
};
