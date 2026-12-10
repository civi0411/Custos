import React, { useCallback, useEffect, useState } from 'react';
import { useMobileCore } from '../providers/MobileCoreProvider';

export const HostLocalModelsCard: React.FC<{ isActive: boolean }> = ({ isActive }) => {
  const { core, showToast } = useMobileCore();
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [state, setState] = useState<{
    hardware: { chip_name: string; total_ram_bytes: number; metal_vram_limit_bytes: number } | null;
    instances: Array<{ instance_id: string; model_name: string; model_path: string; context_limit: number }>;
    models: Array<{ file_path: string; model_name: string; quantization: string; file_size_bytes: number }>;
  } | null>(null);

  const refresh = useCallback(() => {
    core.ops.loadLocalModelsState().then(setState).catch(() => {});
  }, [core.ops]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    refresh();
  }, [isActive, refresh]);

  if (!state || (!state.hardware && state.models.length === 0 && state.instances.length === 0)) {
    return null;
  }

  const loadedPaths = new Set(state.instances.map((i) => i.model_path));
  const vramGb = state.hardware
    ? (state.hardware.metal_vram_limit_bytes / (1024 * 1024 * 1024)).toFixed(0)
    : null;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span className="mob-section-label" style={{ paddingLeft: 4 }}>
        Host GPU &amp; Local Models
      </span>
      <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {state.hardware && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
            <strong style={{ fontWeight: 650 }}>{state.hardware.chip_name}</strong>
            <span className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
              {vramGb} GB VRAM cap · {state.instances.length} loaded
            </span>
          </div>
        )}
        {state.models.slice(0, 6).map((m) => {
          const isLoaded = loadedPaths.has(m.file_path);
          const isBusy = busyPath === m.file_path;
          const sizeGb = (m.file_size_bytes / (1024 * 1024 * 1024)).toFixed(1);
          return (
            <div
              key={m.file_path}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingTop: 6,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.model_name}
                </div>
                <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                  {m.quantization || 'GGUF'} · {sizeGb} GB {isLoaded ? '· In VRAM' : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={async () => {
                  setBusyPath(m.file_path);
                  try {
                    if (isLoaded) {
                      await core.ops.unloadLocalModel(m.file_path);
                      showToast(`Ejected ${m.model_name}`);
                    } else {
                      await core.ops.loadLocalModel(m.file_path);
                      showToast(`Loaded ${m.model_name}`);
                    }
                    refresh();
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusyPath(null);
                  }
                }}
                className={isLoaded ? 'mob-btn mob-btn-danger' : 'mob-btn mob-btn-primary'}
                style={{ padding: '6px 10px', fontSize: 11.5, minHeight: 30 }}
              >
                {isBusy ? '…' : isLoaded ? 'Unload' : 'Load'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
