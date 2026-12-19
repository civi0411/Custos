import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Shield, Trash2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { confirmDialog } from '@/components/common/ConfirmModal';

interface ContinuityDeviceRow {
  device_id?: string;
  label?: string;
  epoch?: number;
  revoked?: boolean;
}

export const ContinuityDevicesCard: React.FC = () => {
  const [devices, setDevices] = useState<ContinuityDeviceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await daemonClient.gateway.listContinuityDevices();
      const raw = (res as { devices?: unknown[] })?.devices;
      setDevices(Array.isArray(raw) ? (raw as ContinuityDeviceRow[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleRevoke = async (deviceId: string) => {
    const ok = await confirmDialog({
      title: 'Revoke Continuity Device?',
      message: 'This rotates the workspace epoch key so the revoked device can no longer decrypt future capsules.',
      confirmLabel: 'Revoke Device',
      danger: true,
    });
    if (!ok) return;
    try {
      await daemonClient.gateway.revokeContinuityDevice(deviceId);
      await loadDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="h-3.5 w-3.5 shrink-0 text-workbench-accent" />
          <div>
            <h3 className="text-xs font-semibold text-fg-editor">Continuity E2EE Devices</h3>
            <p className="text-[11px] text-fg-muted">
              Revoking a device triggers random-seeded epoch key rotation.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadDevices()}
          aria-label="Refresh Continuity devices"
          className="rounded-md border border-border-default p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {devices.length === 0 ? (
        <p className="text-[11px] text-fg-muted">No Continuity E2EE devices paired yet.</p>
      ) : (
        <div className="divide-y divide-border-subtle/50 rounded-lg border border-border-subtle/60 bg-canvas">
          {devices.map((d, idx) => {
            const id = d.device_id || `device-${idx}`;
            return (
              <div key={id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-fg-editor">{d.label || id}</div>
                  <div className="font-mono text-[10px] text-fg-subtle">
                    {id.slice(0, 16)}{typeof d.epoch === 'number' ? ` · epoch ${d.epoch}` : ''}
                    {d.revoked ? ' · revoked' : ''}
                  </div>
                </div>
                {!d.revoked && d.device_id && (
                  <button
                    type="button"
                    onClick={() => void handleRevoke(d.device_id!)}
                    className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px] text-task-failed hover:bg-task-failed/10 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
