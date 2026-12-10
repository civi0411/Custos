import React from 'react';
import { RefreshCw, Save, Trash2, X } from 'lucide-react';
import type { LocalHardwareProfile } from '@/types/domain';
import { formatBytes } from './types';

export interface HardwareSpecsBarProps {
  serverStatus: 'idle' | 'online' | 'offline' | 'error';
  probeLatencyMs: number | null;
  instancesCount: number;
  isProbing: boolean;
  onProbe: () => void;
  hasExistingAccount: boolean;
  onConnectLMStudio: () => void;
  onDisconnectLMStudio: () => void;
  isSavingProvider: boolean;
  endpoint: string;
  tempEndpoint: string;
  setTempEndpoint: (val: string) => void;
  isEditingEndpoint: boolean;
  setIsEditingEndpoint: (val: boolean) => void;
  onApplyEndpoint: () => void;
  hardware: LocalHardwareProfile | null;
  engineStatus?: {
    installed: boolean;
    binary_path: string | null;
    source: string;
    version: string | null;
    platform_target: string;
  } | null;
  installingEngine?: boolean;
  onInstallEngine?: () => void;
}

export const HardwareSpecsBar: React.FC<HardwareSpecsBarProps> = ({
  serverStatus,
  probeLatencyMs,
  instancesCount,
  isProbing,
  onProbe,
  hasExistingAccount,
  onConnectLMStudio,
  onDisconnectLMStudio,
  isSavingProvider,
  endpoint,
  tempEndpoint,
  setTempEndpoint,
  isEditingEndpoint,
  setIsEditingEndpoint,
  onApplyEndpoint,
  hardware,
  engineStatus,
  installingEngine,
  onInstallEngine,
}) => (
  <div className="space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-fg-editor">Local Models</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface-1 px-2 py-0.5 font-mono text-[10px] text-fg-muted">
            <span
              className={`size-1.5 rounded-full ${
                serverStatus === 'online' ? 'bg-task-active' : 'bg-fg-subtle'
              }`}
            />
            {serverStatus === 'online'
              ? `Local Server (${probeLatencyMs ? `${probeLatencyMs}ms` : 'online'})`
              : 'Local Server Offline'}
          </span>
          {instancesCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-task-active/30 bg-task-active/10 px-2 py-0.5 font-mono text-[10px] text-task-active font-medium">
              {instancesCount} in VRAM
            </span>
          )}
          {engineStatus && (
            engineStatus.installed ? (
              <span
                className="inline-flex items-center rounded-full border border-task-active/25 bg-task-active/10 px-2 py-0.5 font-mono text-[10px] text-task-active"
                title={engineStatus.binary_path || undefined}
              >
                Local Engine ({engineStatus.source})
              </span>
            ) : onInstallEngine ? (
              <button
                type="button"
                onClick={onInstallEngine}
                disabled={installingEngine}
                className="inline-flex items-center gap-1 rounded-full border border-task-blocked/35 bg-task-blocked/10 px-2 py-0.5 font-mono text-[10px] text-task-blocked hover:bg-task-blocked/20 disabled:opacity-50 cursor-pointer"
              >
                {installingEngine ? 'Installing Local Engine…' : `Install Local Engine (${engineStatus.platform_target})`}
              </button>
            ) : null
          )}
        </div>
        <p className="text-xs text-fg-muted mt-1">
          Configure local GGUF models and OpenAI-compatible local server endpoints.
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onProbe}
          disabled={isProbing}
          className="flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${isProbing ? 'animate-spin' : ''}`} />
          {isProbing ? 'Probing…' : 'Probe Server'}
        </button>

        {hasExistingAccount ? (
          <button
            type="button"
            onClick={onDisconnectLMStudio}
            disabled={isSavingProvider}
            className="flex items-center gap-1.5 rounded-lg border border-task-failed/30 bg-task-failed/10 px-2.5 py-1.5 text-xs font-medium text-task-failed hover:bg-task-failed/20 transition disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="size-3.5" /> Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnectLMStudio}
            disabled={isSavingProvider || serverStatus !== 'online'}
            className="flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 transition disabled:opacity-40 cursor-pointer"
          >
            <Save className="size-3.5" /> Connect Server
          </button>
        )}
      </div>
    </div>

    <div className="rounded-xl border border-border-muted bg-surface-1 p-3.5 space-y-3">
      {hardware && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2">
            <div className="text-[10px] text-fg-subtle font-mono uppercase tracking-wider">Processor</div>
            <div className="mt-0.5 text-xs font-semibold text-fg-editor truncate">{hardware.chip_name || 'Host CPU'}</div>
          </div>
          <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2">
            <div className="text-[10px] text-fg-subtle font-mono uppercase tracking-wider">Unified RAM</div>
            <div className="mt-0.5 text-xs font-semibold text-fg-editor font-mono">{formatBytes(hardware.total_ram_bytes)}</div>
          </div>
          <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2">
            <div className="text-[10px] text-fg-subtle font-mono uppercase tracking-wider">Metal VRAM Limit</div>
            <div className="mt-0.5 text-xs font-semibold text-fg-editor font-mono">{formatBytes(hardware.metal_vram_limit_bytes)}</div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between text-xs pt-2 border-t border-border-subtle text-fg-muted">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] text-fg-subtle shrink-0">Local Server URL:</span>
          {isEditingEndpoint ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                type="text"
                value={tempEndpoint}
                onChange={(e) => setTempEndpoint(e.target.value)}
                className="rounded-md border border-border-muted bg-canvas px-2.5 py-0.5 font-mono text-xs text-fg-editor outline-none w-60 focus:border-[var(--color-border-focus)]"
              />
              <button
                type="button"
                onClick={onApplyEndpoint}
                className="rounded-md bg-workbench-accent px-2.5 py-0.5 text-[11px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => {
                  setTempEndpoint(endpoint);
                  setIsEditingEndpoint(false);
                }}
                className="p-1 text-fg-subtle hover:text-fg-editor cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </div>
          ) : (
            <span className="font-mono text-fg-editor truncate">{endpoint}</span>
          )}
        </div>
        {!isEditingEndpoint && (
          <button
            type="button"
            onClick={() => {
              setTempEndpoint(endpoint);
              setIsEditingEndpoint(true);
            }}
            className="text-[11px] text-fg-muted hover:text-fg-editor underline underline-offset-2 cursor-pointer shrink-0 ml-2"
          >
            Change URL
          </button>
        )}
      </div>
    </div>
  </div>
);
