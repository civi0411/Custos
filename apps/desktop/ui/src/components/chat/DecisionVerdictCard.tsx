import React from 'react';
import { CheckCircle2, Scale, Sparkles } from 'lucide-react';

export interface DecisionQuestionEntry {
  question: string;
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number>;
}

export interface DecisionVerdictCardProps {
  model: string;
  backend: string;
  entries: DecisionQuestionEntry[];
}

export const DecisionVerdictCard: React.FC<DecisionVerdictCardProps> = ({
  model,
  backend,
  entries,
}) => {
  if (entries.length === 0) return null;

  return (
    <div className="rounded-xl border border-border-default bg-surface-1 p-3.5 space-y-2.5 text-xs shadow-2xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-subtle">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg-editor">
          <Scale className="size-3.5 text-workbench-accent" />
          Judgment Verdict
        </span>
        <span className="px-1.5 py-0.5 rounded bg-surface-2 font-mono text-[9.5px] text-fg-subtle">
          {model} · {backend}
        </span>
      </div>

      <div className="space-y-2">
        {entries.map((entry, idx) => (
          <div
            key={`${entry.question}-${idx}`}
            className="rounded-lg border border-border-subtle/80 bg-surface-0 px-2.5 py-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-medium text-fg-editor truncate">
                {entry.question}
              </span>
              {typeof entry.confidence === 'number' && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-active shrink-0">
                  <Sparkles size={10} />
                  {Math.round(entry.confidence * 100)}% conf
                </span>
              )}
            </div>

            {typeof entry.noul === 'number' && (
              <div className="space-y-1">
                <div className="flex justify-between font-mono text-[10px] text-fg-muted">
                  <span>NOUL</span>
                  <strong className="text-fg-editor">{(entry.noul * 100).toFixed(1)}%</strong>
                </div>
                <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-task-active"
                    style={{ width: `${Math.max(2, Math.min(100, entry.noul * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {entry.choice && (
              <div className="flex items-center gap-1.5 text-[11px] text-fg-editor font-medium">
                <CheckCircle2 size={12} className="text-task-active shrink-0" />
                <span>Selected: <span className="font-mono">{entry.choice}</span></span>
              </div>
            )}

            {typeof entry.score === 'number' && (
              <div className="flex items-center justify-between font-mono text-[10.5px] text-fg-muted">
                <span>Expected Rubric Score</span>
                <strong className="text-fg-editor">{entry.score.toFixed(2)}</strong>
              </div>
            )}

            {entry.probabilities && Object.keys(entry.probabilities).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {Object.entries(entry.probabilities).map(([label, prob]) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted"
                  >
                    <span>{label}</span>
                    <strong className="text-fg-editor">{(Number(prob) * 100).toFixed(0)}%</strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
