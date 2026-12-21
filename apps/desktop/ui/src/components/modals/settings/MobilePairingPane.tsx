import React, { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, QrCode, Smartphone, Trash2, Wifi, WifiOff } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { Bip39RecoveryCard } from './Bip39RecoveryCard';
import { ContinuityDevicesCard } from './ContinuityDevicesCard';

type PairedDevice = {
  device_id: string;
  device_name: string;
  authority_epoch: number;
  revoked: boolean;
};

interface LanStatus {
  enabled: boolean;
  port: number | null;
  lan_ip: string;
  lan_endpoint: string | null;
  mobile_web_url: string | null;
}

interface PairingOfferView {
  uri: string;
  ticket: string | null;
  lanEndpoint: string | null;
  qrDataUrl: string | null;
  mobileWebPairUrl: string | null;
  expiresAtMs: number;
}

export function sanitizePairingQrSvg(rawSvg: unknown): string | null {
  if (typeof rawSvg !== 'string') return null;
  const trimmed = rawSvg.trim();
  if (!trimmed.startsWith('<svg') || !trimmed.endsWith('</svg>')) return null;
  if (/<script\b|onload\s*=|onerror\s*=|javascript:|<foreignObject\b|<iframe\b/i.test(trimmed)) {
    return null;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

function resolveOfferExpiryMs(raw: Record<string, unknown>): number {
  const ttl = Number(raw.expires_in_secs ?? raw.ttl_secs ?? raw.ttl_seconds);
  if (Number.isFinite(ttl) && ttl > 0) return Date.now() + ttl * 1000;
  const exp = raw.expires_at;
  if (typeof exp === 'number' && Number.isFinite(exp)) {
    return exp > 1e12 ? exp : exp * 1000;
  }
  if (typeof exp === 'string') {
    const parsed = Date.parse(exp);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now() + 300_000;
}

function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return 'Expired';
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const MobilePairingPane: React.FC = () => {
  const [offer, setOffer] = useState<PairingOfferView | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [lanStatus, setLanStatus] = useState<LanStatus | null>(null);
  const [togglingLan, setTogglingLan] = useState(false);
  const [copiedField, setCopiedField] = useState<'uri' | 'web' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const refreshDevices = useCallback(async () => {
    try {
      const res = await daemonClient.listMobilePairingDevices();
      setDevices(res.devices ?? []);
    } catch {
      // Ignore when daemon offline
    }
  }, []);

  const refreshLanStatus = useCallback(async () => {
    try {
      const res = await daemonClient.remote.getMobilePairingLanStatus();
      setLanStatus(res);
    } catch {
      // Older daemon or offline
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    void refreshLanStatus();
  }, [refreshDevices, refreshLanStatus]);

  useEffect(() => {
    if (!offer) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [offer]);

  const createOfferWithEndpoint = async (preferredLanEndpoint?: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const res = await daemonClient.createMobilePairingOffer(preferredLanEndpoint ?? undefined);
      const raw = res as unknown as Record<string, unknown>;
      setOffer({
        uri: res.uri,
        ticket: res.ticket ?? null,
        lanEndpoint: (typeof raw.lan_endpoint === 'string' && raw.lan_endpoint) || preferredLanEndpoint || null,
        qrDataUrl: sanitizePairingQrSvg(raw.qr_svg),
        mobileWebPairUrl: typeof raw.mobile_web_pair_url === 'string' ? raw.mobile_web_pair_url : null,
        expiresAtMs: resolveOfferExpiryMs(raw),
      });
      setCopiedField(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLan = async (nextEnabled?: boolean, refreshActiveOffer = false) => {
    if (togglingLan) return;
    const target = nextEnabled ?? !lanStatus?.enabled;
    setTogglingLan(true);
    setError(null);
    try {
      const updated = await daemonClient.remote.toggleMobilePairingLan(target);
      setLanStatus(updated);
      if (refreshActiveOffer || (offer && target)) {
        await createOfferWithEndpoint(updated.enabled ? updated.lan_endpoint : null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTogglingLan(false);
    }
  };

  const handleCreateOffer = async () => {
    const activeLan = lanStatus?.enabled ? lanStatus.lan_endpoint : null;
    await createOfferWithEndpoint(activeLan);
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

  const handleCopy = async (text: string, field: 'uri' | 'web') => {
    if (!text || !navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
    setCopiedField(field);
  };

  const lanEndpointLabel =
    lanStatus?.lan_endpoint ||
    (lanStatus?.lan_ip && lanStatus?.port ? `http://${lanStatus.lan_ip}:${lanStatus.port}` : null);
  const remainingMs = offer ? offer.expiresAtMs - nowMs : 0;
  const isExpired = offer !== null && remainingMs <= 0;

  return (
    <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-fg-editor">Mobile Companion</h3>
          <p className="mt-0.5 text-[11px] text-fg-muted">
            Scan a single-use QR code to pair Custos Mobile over local Wi-Fi or Tailscale.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCreateOffer()}
          disabled={busy}
          className="shrink-0 flex items-center gap-1.5 rounded-md border border-border-default px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 disabled:opacity-50"
        >
          <QrCode className="h-3.5 w-3.5 shrink-0" />
          <span>{busy ? 'Creating…' : 'New Pairing Code'}</span>
        </button>
      </div>

      {lanStatus && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-1 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            {lanStatus.enabled ? (
              <Wifi className="h-3.5 w-3.5 shrink-0 text-task-active" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-fg-editor">Local Wi-Fi Mobile Access</div>
              <div className="truncate font-mono text-[11px] text-fg-muted">
                {lanStatus.enabled
                  ? `Enabled (${lanEndpointLabel ?? lanStatus.lan_ip})`
                  : 'Loopback Only (127.0.0.1)'}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={togglingLan}
            aria-pressed={lanStatus.enabled}
            onClick={() => void handleToggleLan(!lanStatus.enabled)}
            className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
              lanStatus.enabled
                ? 'border-task-active/40 bg-task-active/15 text-task-active hover:bg-task-active/20'
                : 'border-border-default bg-surface-2 text-fg-editor hover:bg-surface-3'
            }`}
          >
            {togglingLan ? 'Updating…' : lanStatus.enabled ? 'Disable Wi-Fi' : 'Enable Wi-Fi'}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {offer && (
        <div className="rounded-lg border border-border-default bg-surface-1 p-3 space-y-2.5">
          {lanStatus && !lanStatus.enabled && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default bg-surface-2 px-2.5 py-1.5 text-[11px] text-fg-muted">
              <span>Wi-Fi access is off — phones on your Wi-Fi cannot reach <code className="font-mono">127.0.0.1</code>.</span>
              <button
                type="button"
                disabled={togglingLan || busy}
                onClick={() => void handleToggleLan(true, true)}
                className="shrink-0 rounded border border-border-default bg-surface-1 px-2 py-0.5 text-[11px] font-medium text-fg-editor hover:bg-surface-3 disabled:opacity-50"
              >
                Enable Wi-Fi &amp; Refresh QR
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-start gap-3">
            {offer.qrDataUrl && (
              <div className="flex h-[168px] w-[168px] shrink-0 items-center justify-center rounded-xl border border-border-default bg-white p-2.5 shadow-xs">
                <img
                  src={offer.qrDataUrl}
                  alt="Custos Mobile pairing QR code"
                  className={`h-full w-full block ${isExpired ? 'opacity-35' : ''}`}
                />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-2 w-full">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
                <span>
                  Endpoint:{' '}
                  <span className="font-mono text-fg-editor">{offer.lanEndpoint ?? 'http://127.0.0.1:3000'}</span>
                </span>
                <span className={`font-mono ${isExpired ? 'text-task-failed' : 'text-fg-editor'}`}>
                  {isExpired ? 'Expired — generate a new code' : `Expires in ${formatCountdown(remainingMs)}`}
                </span>
              </div>

              {offer.ticket && (
                <div className="text-[11px] text-fg-muted">
                  Single-use ticket: <span className="font-mono text-fg-editor">{offer.ticket}</span>
                </div>
              )}

              {offer.mobileWebPairUrl && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
                    Instant Browser / Camera Link
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded border border-border-default bg-surface-2 px-2 py-1">
                    <a
                      href={offer.mobileWebPairUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 truncate min-w-0 flex-1 font-mono text-[11px] text-task-active hover:underline"
                    >
                      <span className="truncate">{offer.mobileWebPairUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopy(offer.mobileWebPairUrl!, 'web')}
                      className="shrink-0 flex items-center gap-1 rounded border border-border-default bg-surface-1 px-2 py-0.5 text-[11px] text-fg-editor hover:bg-surface-3"
                    >
                      <Copy className="h-3 w-3 shrink-0" />
                      <span>{copiedField === 'web' ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
                  Native App Pairing URI
                </div>
                <div className="flex items-center justify-between gap-2 rounded border border-border-default bg-surface-2 px-2 py-1">
                  <code className="truncate min-w-0 flex-1 font-mono text-[11px] text-fg-editor">{offer.uri}</code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(offer.uri, 'uri')}
                    className="shrink-0 flex items-center gap-1 rounded border border-border-default bg-surface-1 px-2 py-0.5 text-[11px] text-fg-editor hover:bg-surface-3"
                  >
                    <Copy className="h-3 w-3 shrink-0" />
                    <span>{copiedField === 'uri' ? 'Copied' : 'Copy URI'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {devices.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border-muted bg-canvas/50 p-4 text-center text-xs text-fg-muted">
            No mobile devices paired yet.
          </div>
        ) : (
          devices.map((d) => (
            <div
              key={d.device_id}
              className="flex items-center justify-between rounded-lg border border-border-default bg-surface-1 px-3 py-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
                <span className="truncate text-xs font-medium text-fg-editor">{d.device_name}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${d.revoked ? 'bg-surface-2 text-fg-muted' : 'bg-task-active/15 text-task-active'}`}>
                  {d.revoked ? 'Revoked' : 'Connected'}
                </span>
              </div>
              {!d.revoked && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(d.device_id)}
                  className="shrink-0 flex items-center gap-1 rounded px-2 py-1 text-[11px] text-task-failed hover:bg-task-failed/10"
                >
                  <Trash2 className="h-3 w-3 shrink-0" />
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <Bip39RecoveryCard />
      <ContinuityDevicesCard />
    </div>
  );
};
