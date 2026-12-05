import React, { useCallback, useEffect, useState } from 'react';
import { Copy, QrCode, Smartphone, Trash2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

type PairedDevice = {
  device_id: string;
  device_name: string;
  authority_epoch: number;
  revoked: boolean;
};

export const MobilePairingPane: React.FC = () => {
  const [offerUri, setOfferUri] = useState<string | null>(null);
  const [epoch, setEpoch] = useState<number>(1);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lanEndpoint, setLanEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await daemonClient.listMobilePairingDevices();
      setEpoch(res.authority_epoch ?? 1);
      setDevices(res.devices ?? []);
    } catch {
      // Ignore when daemon offline
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const handleCreateOffer = async () => {
    setBusy(true);
    setError(null);
    try {
      const offer = await daemonClient.createMobilePairingOffer();
      setOfferUri(offer.uri);
      setEpoch(offer.authority_epoch);
      setLanEndpoint((offer as any).lan_endpoint ?? null);
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (deviceId: string) => {
    setError(null);
    try {
      await daemonClient.revokeMobilePairingDevice(deviceId);
      await refreshDevices();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopy = async () => {
    if (!offerUri || !navigator.clipboard) return;
    await navigator.clipboard.writeText(offerUri);
    setCopied(true);
  };

  return (
    <div className="space-y-3 border-t border-border-default pt-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-fg-editor">Mobile Pairing (Epoch #{epoch})</h3>
          <p className="mt-0.5 text-xs text-fg-muted">
            Generate a single-use pairing code for Custos Mobile (iOS / Android / Web).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCreateOffer()}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-md border border-border-default px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50"
        >
          <QrCode className="h-3.5 w-3.5" />
          {busy ? 'Creating…' : 'New Pairing Code'}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {offerUri && (
        <div className="rounded-lg border border-border-default bg-surface-1 p-3 space-y-1.5">
          {lanEndpoint && (
            <div className="text-[11px] text-fg-muted">
              Local Wi-Fi endpoint: <span className="font-mono text-fg-editor">{lanEndpoint}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <code className="truncate font-mono text-[11px] text-task-active">{offerUri}</code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="shrink-0 flex items-center gap-1 rounded border border-border-default px-2 py-1 text-[11px] text-fg-editor hover:bg-surface-2"
            >
              <Copy className="h-3 w-3" />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {devices.length === 0 ? (
          <p className="text-xs text-fg-muted">No mobile devices paired yet.</p>
        ) : (
          devices.map((d) => (
            <div
              key={d.device_id}
              className="flex items-center justify-between rounded-lg border border-border-default bg-surface-1 px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                <span className="truncate text-xs font-medium text-fg-editor">{d.device_name}</span>
                <span className="font-mono text-[10px] text-fg-muted">
                  {d.revoked ? 'revoked' : `epoch ${d.authority_epoch}`}
                </span>
              </div>
              {!d.revoked && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(d.device_id)}
                  className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-task-failed hover:bg-task-failed/10"
                >
                  <Trash2 className="h-3 w-3" />
                  Revoke
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

