import React from 'react';
import { Save } from 'lucide-react';
import type { LocalModelLoadProfile, LocalModelPreflightResponse } from '@/types/domain';
import { formatBytes } from './types';

const CONTEXT_WINDOW_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 4096, label: '4,096 tokens (Fast)' },
  { value: 8192, label: '8,192 tokens' },
  { value: 16384, label: '16,384 tokens (Balanced)' },
  { value: 32768, label: '32,768 tokens' },
  { value: 65536, label: '65,536 tokens' },
  { value: 131072, label: '131,072 tokens (Long context)' },
];

export interface ModelConfigDrawerProps {
  editingProfile: LocalModelLoadProfile;
  setEditingProfile: React.Dispatch<React.SetStateAction<LocalModelLoadProfile | null>>;
  maxContextLength?: number;
  profileEstimate: LocalModelPreflightResponse | null;
  estimatingProfile: boolean;
  onEstimateProfile: () => void;
  onSaveProfileOnly: () => void;
  onSaveAndLoadProfile: () => void;
  savingProfile: boolean;
  isOperating: boolean;
  isLoaded: boolean;
}

export const ModelConfigDrawer: React.FC<ModelConfigDrawerProps> = ({
  editingProfile,
  setEditingProfile,
  maxContextLength,
  profileEstimate,
  estimatingProfile,
  onEstimateProfile,
  onSaveProfileOnly,
  onSaveAndLoadProfile,
  savingProfile,
  isOperating,
  isLoaded,
}) => {
  const filteredCtxOptions = maxContextLength && maxContextLength > 0
    ? CONTEXT_WINDOW_OPTIONS.filter((opt) => opt.value <= maxContextLength)
    : CONTEXT_WINDOW_OPTIONS;
  const ctxOptions = filteredCtxOptions.some((opt) => opt.value === editingProfile.context_size)
    ? filteredCtxOptions
    : [...filteredCtxOptions, { value: editingProfile.context_size, label: `${editingProfile.context_size.toLocaleString()} tokens` }].sort((a, b) => a.value - b.value);

  return (
    <div className="border-t border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 space-y-3.5 rounded-b-xl">
      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--color-fg-muted)]">
        <span className="font-medium text-[var(--color-editor-fg)]">VRAM Offload & Execution Configuration</span>
        <span className="text-[10px] text-[var(--color-fg-subtle)]">Config applies directly on load</span>
      </div>

      {/* Inputs Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Context Size */}
        <div>
          <label className="text-[10px] text-[var(--color-fg-muted)] font-mono block mb-1">Context Window</label>
          <select
            value={editingProfile.context_size}
            onChange={(e) => setEditingProfile({ ...editingProfile, context_size: Number(e.target.value) })}
            className="w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)] font-mono outline-none focus:border-[var(--color-border-emphasis)] cursor-pointer"
          >
            {ctxOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {/* GPU Mode */}
        <div>
          <label className="text-[10px] text-[var(--color-fg-muted)] font-mono block mb-1">GPU Offload Mode</label>
          <select
            value={editingProfile.gpu_mode}
            onChange={(e) => setEditingProfile({ ...editingProfile, gpu_mode: e.target.value as any })}
            className="w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)] font-mono outline-none focus:border-[var(--color-border-emphasis)] cursor-pointer"
          >
            <option value="auto">Auto (Full Metal GPU)</option>
            <option value="max">Max Offload</option>
            <option value="off">CPU Only</option>
            <option value="manual">Manual Layers</option>
          </select>
        </div>

        {/* Eval Batch */}
        <div>
          <label className="text-[10px] text-[var(--color-fg-muted)] font-mono block mb-1">Evaluation Batch</label>
          <input
            type="number"
            value={editingProfile.eval_batch_size || 512}
            onChange={(e) => setEditingProfile({ ...editingProfile, eval_batch_size: Number(e.target.value) })}
            className="w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)] font-mono outline-none focus:border-[var(--color-border-emphasis)]"
          />
        </div>

        {/* CPU Threads / Manual GPU Layers */}
        {editingProfile.gpu_mode === 'manual' ? (
          <div>
            <label className="text-[10px] text-[var(--color-fg-muted)] font-mono block mb-1">GPU Layers (ngl)</label>
            <input
              type="number"
              min={0}
              max={200}
              placeholder="32"
              value={editingProfile.gpu_layers ?? 32}
              onChange={(e) => setEditingProfile({ ...editingProfile, gpu_layers: Number(e.target.value) })}
              className="w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)] font-mono outline-none focus:border-[var(--color-border-emphasis)]"
            />
          </div>
        ) : (
          <div>
            <label className="text-[10px] text-[var(--color-fg-muted)] font-mono block mb-1">CPU Threads</label>
            <input
              type="number"
              placeholder="Auto"
              value={editingProfile.cpu_threads || ''}
              onChange={(e) => setEditingProfile({ ...editingProfile, cpu_threads: e.target.value ? Number(e.target.value) : undefined })}
              className="w-full rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)] font-mono outline-none focus:border-[var(--color-border-emphasis)]"
            />
          </div>
        )}
      </div>

      {/* Checkboxes */}
      <div className="flex flex-wrap items-center gap-5 text-[11px] text-[var(--color-fg-muted)] pt-1 font-mono">
        <label className="flex items-center gap-2 cursor-pointer hover:text-[var(--color-editor-fg)]">
          <input
            type="checkbox"
            checked={editingProfile.flash_attention ?? true}
            onChange={(e) => setEditingProfile({ ...editingProfile, flash_attention: e.target.checked })}
            className="accent-[var(--color-editor-fg)] rounded"
          />
          <span>Flash Attention</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-[var(--color-editor-fg)]">
          <input
            type="checkbox"
            checked={editingProfile.mmap ?? true}
            onChange={(e) => setEditingProfile({ ...editingProfile, mmap: e.target.checked })}
            className="accent-[var(--color-editor-fg)] rounded"
          />
          <span>Memory Map (mmap)</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-[var(--color-editor-fg)]">
          <input
            type="checkbox"
            checked={editingProfile.mlock ?? false}
            onChange={(e) => setEditingProfile({ ...editingProfile, mlock: e.target.checked })}
            className="accent-[var(--color-editor-fg)] rounded"
          />
          <span>Lock VRAM (mlock)</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer hover:text-[var(--color-editor-fg)]">
          <input
            type="checkbox"
            checked={editingProfile.vision_enabled ?? true}
            onChange={(e) => setEditingProfile({ ...editingProfile, vision_enabled: e.target.checked })}
            className="accent-[var(--color-editor-fg)] rounded"
          />
          <span>Vision (mmproj)</span>
        </label>
        <label className="flex items-center gap-1.5">
          <span>KV:</span>
          <select
            value={editingProfile.kv_cache_quant ?? 'q8_0'}
            onChange={(e) => setEditingProfile({ ...editingProfile, kv_cache_quant: e.target.value as 'f16' | 'q8_0' | 'q4_0' })}
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-1.5 py-0.5 text-[11px] text-[var(--color-editor-fg)] font-mono outline-none"
          >
            <option value="q8_0">Q8_0</option>
            <option value="q4_0">Q4_0</option>
            <option value="f16">F16</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <span>Spec:</span>
          <select
            value={editingProfile.speculative_mode ?? 'auto'}
            onChange={(e) => setEditingProfile({ ...editingProfile, speculative_mode: e.target.value as 'auto' | 'ngram' | 'off' })}
            className="rounded border border-[var(--color-border-default)] bg-[var(--color-surface-0)] px-1.5 py-0.5 text-[11px] text-[var(--color-editor-fg)] font-mono outline-none"
          >
            <option value="auto">Auto</option>
            <option value="ngram">N-gram</option>
            <option value="off">Off</option>
          </select>
        </label>
      </div>

      {/* Estimate Preview */}
      {profileEstimate && (
        <div className={`rounded-lg border p-2.5 text-[11px] font-mono space-y-1.5 ${
          profileEstimate.can_load
            ? 'border-[var(--color-border-default)] bg-[var(--color-surface-0)] text-[var(--color-fg-muted)]'
            : 'border-task-failed/35 bg-task-failed/10 text-task-failed'
        }`}>
          <div className="flex flex-wrap items-center gap-4">
            <span>RAM Est: <strong className="text-[var(--color-editor-fg)]">{formatBytes(profileEstimate.estimated_memory_bytes)}</strong></span>
            <span>•</span>
            <span>Free: <strong className="text-[var(--color-editor-fg)]">{formatBytes(profileEstimate.free_ram_bytes)}</strong></span>
            <span>•</span>
            <span>Context: <strong className="text-[var(--color-editor-fg)]">{profileEstimate.context_limit.toLocaleString()}</strong></span>
            <span>•</span>
            <span>{profileEstimate.can_load ? 'Fits' : 'Insufficient Memory'}</span>
          </div>
          {Array.isArray(profileEstimate.issues) && profileEstimate.issues.length > 0 && (
            <ul className="list-disc list-inside text-[10px] text-task-blocked space-y-0.5">
              {profileEstimate.issues.map((issue, idx) => (
                <li key={idx}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Action buttons inside drawer */}
      <div className="flex justify-end items-center gap-2 pt-2 border-t border-[var(--color-border-muted)]">
        <button
          type="button"
          onClick={onEstimateProfile}
          disabled={estimatingProfile}
          className="rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] hover:border-[var(--color-border-emphasis)] disabled:opacity-50 cursor-pointer"
        >
          {estimatingProfile ? 'Estimating…' : 'Estimate Memory'}
        </button>
        <button
          type="button"
          onClick={onSaveProfileOnly}
          disabled={savingProfile}
          className="rounded-lg border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] hover:border-[var(--color-border-emphasis)] disabled:opacity-50 cursor-pointer"
        >
          Save Settings
        </button>
        <button
          type="button"
          onClick={onSaveAndLoadProfile}
          disabled={savingProfile || isOperating}
          className="flex items-center gap-1.5 rounded-lg bg-[var(--color-editor-fg)] px-4 py-1.5 text-xs font-semibold text-[var(--color-canvas)] hover:opacity-90 active:scale-[0.98] disabled:opacity-50 cursor-pointer shadow-xs"
        >
          <Save className="size-3" />
          {savingProfile
            ? 'Loading…'
            : isLoaded
            ? 'Save & Reload VRAM'
            : 'Save & Load to VRAM'}
        </button>
      </div>
    </div>
  );
};
