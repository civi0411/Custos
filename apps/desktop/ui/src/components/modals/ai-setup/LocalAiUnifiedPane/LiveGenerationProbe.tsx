import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Play, Terminal } from 'lucide-react';
import { NativeSelect } from '@/components/common/NativeSelect';
import type { LoadedModelInstance } from '@/types/domain';
import type { LMStudioModelItem } from './types';

export interface LiveGenerationProbeProps {
  testModelId: string;
  setTestModelId: (val: string) => void;
  testPrompt: string;
  setTestPrompt: (val: string) => void;
  instances: LoadedModelInstance[];
  lmsModels: LMStudioModelItem[];
  onRunTest: () => void;
  isGenerating: boolean;
  testError: string | null;
  testResult: string | null;
  testLatencyMs: number | null;
  testTokens: { total?: number; tps?: number } | null;
}

export const LiveGenerationProbe: React.FC<LiveGenerationProbeProps> = ({
  testModelId,
  setTestModelId,
  testPrompt,
  setTestPrompt,
  instances,
  lmsModels,
  onRunTest,
  isGenerating,
  testError,
  testResult,
  testLatencyMs,
  testTokens,
}) => {
  const [expanded, setExpanded] = useState(Boolean(testResult || testError));
  const hasModel = instances.length > 0 || lmsModels.length > 0;

  return (
    <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <Terminal className="size-3.5 text-fg-muted" />
          <h3 className="text-xs font-semibold text-fg-editor">Live Generation Probe</h3>
        </div>
        <div className="flex items-center gap-2">
          {testTokens && (
            <span className="font-mono text-[11px] text-fg-muted">
              {testLatencyMs}ms · {testTokens.tps} tok/s
            </span>
          )}
          {expanded ? <ChevronDown className="size-3.5 text-fg-muted" /> : <ChevronRight className="size-3.5 text-fg-muted" />}
        </div>
      </button>

      {expanded && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-col sm:flex-row gap-2">
            <NativeSelect
              aria-label="Probe model"
              value={testModelId}
              onChange={(e) => setTestModelId(e.target.value)}
              className="max-w-[200px] text-xs"
            >
              <option value="">Auto (Active Model)</option>
              {instances.map((inst) => (
                <option key={`opt-inst-${inst.model_path}`} value={inst.model_path}>
                  VRAM: {inst.model_name}
                </option>
              ))}
              {lmsModels.map((m) => (
                <option key={`opt-lms-${m.id}`} value={`lmstudio/${m.id}`}>
                  Local Server: {m.id}
                </option>
              ))}
            </NativeSelect>

            <input
              type="text"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              placeholder="Type a test prompt…"
              className="flex-1 rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs text-fg-editor font-mono outline-none focus:border-[var(--color-border-focus)]"
            />

            <button
              type="button"
              onClick={onRunTest}
              disabled={isGenerating || !hasModel}
              className="flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Play className={`size-3 ${isGenerating ? 'animate-spin' : 'fill-current'}`} />
              {isGenerating ? 'Testing…' : 'Run Test'}
            </button>
          </div>

          {testError && (
            <div className="rounded-lg border border-task-failed/25 bg-task-failed/10 p-2.5 text-xs text-task-failed font-mono">
              {testError}
            </div>
          )}

          {testResult && (
            <div className="rounded-lg border border-border-muted bg-canvas p-3 font-mono text-xs text-fg-editor whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
              {testResult}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
