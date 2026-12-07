import React, { useState } from 'react';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { CheckIcon, CloseIcon, LinkIcon, RefreshIcon, TrashIcon } from './MobileIcons';

export const PairingSheet: React.FC<{
  open: boolean;
  fullScreen?: boolean;
  onClose?: () => void;
}> = ({ open, fullScreen = false, onClose }) => {
  const {
    hosts,
    activeHost,
    connectionState,
    connectLocal,
    pairWithUri,
    pairWithTicket,
    switchHost,
    forgetHost,
    reconnect,
  } = useMobileCore();

  const [mode, setMode] = useState<'link' | 'manual'>('link');
  const [pairUri, setPairUri] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [ticket, setTicket] = useState('');
  const [deviceName, setDeviceName] = useState('My Phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isLocalBrowser =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const handleConnectLocal = async () => {
    setBusy(true);
    setError(null);
    try {
      const port = typeof window !== 'undefined' ? window.location.port : '';
      if (isLocalBrowser && port && port !== '1421' && port !== '5173') {
        try {
          await connectLocal(window.location.origin);
          onClose?.();
          return;
        } catch {
          // Fall back to default daemon port 3000
        }
      }
      await connectLocal('http://127.0.0.1:3000');
      onClose?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handlePasteLink = async () => {
    try {
      const clip = await navigator.clipboard?.readText();
      if (clip?.trim()) {
        setPairUri(clip.trim());
        setError(null);
      }
    } catch {
      setError('Clipboard permission denied — long-press the field to paste.');
    }
  };

  const statusLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'connecting'
        ? 'Reconnecting'
        : 'Offline';
  const statusColor =
    connectionState === 'connected'
      ? 'var(--task-active)'
      : connectionState === 'connecting'
        ? 'var(--task-blocked)'
        : 'var(--task-failed)';

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'link') {
        await pairWithUri(pairUri, deviceName);
        setPairUri('');
      } else {
        await pairWithTicket(endpoint, ticket, deviceName);
        setTicket('');
      }
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const body = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="/assets/custos-owl.png"
            alt="Custos"
            style={{ width: 34, height: 34, objectFit: 'contain' }}
          />
          <div>
            <div style={{ fontSize: 16, fontWeight: 650 }}>
              {fullScreen ? 'Connect Your Computer' : 'Computers'}
            </div>
            {fullScreen && (
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Pair with your Desktop to continue on mobile
              </div>
            )}
          </div>
        </div>
        {!fullScreen && onClose && (
          <button
            type="button"
            aria-label="Close pairing sheet"
            onClick={onClose}
            className="mob-btn"
            style={{ minHeight: 34, width: 34, padding: 0 }}
          >
            <CloseIcon size={16} />
          </button>
        )}
      </div>

      {/* Paired Computers */}
      {hosts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Saved Computers
            </span>
            {activeHost && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: statusColor }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: statusColor }} />
                {statusLabel}
              </span>
            )}
          </div>
          {hosts.map((h) => {
            const isActive = activeHost?.id === h.id;
            return (
              <div
                key={h.id}
                className="mob-card"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  borderColor: isActive ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => void switchHost(h.id)}
                  style={{
                    flex: 1,
                    textAlign: 'left',
                    border: 0,
                    background: 'transparent',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 600 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 999,
                        background: isActive ? statusColor : 'var(--fg-muted)',
                      }}
                    />
                    <span>{h.name}</span>
                  </div>
                  {!h.isLocal && (
                    <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>
                      {h.endpoint.replace(/^https?:\/\//, '')}
                    </div>
                  )}
                </button>
                <div style={{ display: 'flex', gap: 6 }}>
                  {isActive && (
                    <button
                      type="button"
                      aria-label="Test or reconnect computer"
                      onClick={() => void reconnect()}
                      className="mob-btn"
                      style={{ minHeight: 36, padding: '0 10px', fontSize: 11.5 }}
                    >
                      <RefreshIcon size={13} />
                      <span>{connectionState === 'connected' ? 'Test' : 'Reconnect'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${h.name}`}
                    onClick={() => void forgetHost(h.id)}
                    className="mob-btn mob-btn-danger"
                    style={{ minHeight: 36, width: 36, padding: 0 }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 1-tap local connect when running on same computer and not already connected locally */}
      {isLocalBrowser && !activeHost?.isLocal && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleConnectLocal()}
          className="mob-btn mob-btn-primary"
          style={{ width: '100%', minHeight: 44 }}
        >
          <CheckIcon size={16} />
          <span>Connect to This Computer</span>
        </button>
      )}

      {/* Pair new desktop */}
      <form onSubmit={handlePair} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13.5, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
            <LinkIcon size={15} />
            <span>Pair a Desktop</span>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              onClick={() => setMode('link')}
              className="mob-pill"
              style={{
                minHeight: 34,
                borderColor: mode === 'link' ? 'var(--accent)' : undefined,
                color: mode === 'link' ? 'var(--accent)' : undefined,
              }}
            >
              Pairing Link
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className="mob-pill"
              style={{
                minHeight: 34,
                borderColor: mode === 'manual' ? 'var(--accent)' : undefined,
                color: mode === 'manual' ? 'var(--accent)' : undefined,
              }}
            >
              Code
            </button>
          </div>
        </div>

        <div style={{ fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.45 }}>
          Paste a pairing link (`custos://pair…` or `http://…/?pair=…`) or code from Desktop Settings.
        </div>

        {mode === 'link' ? (
          <div style={{ display: 'flex', gap: 7 }}>
            <input
              type="text"
              className="mob-input mob-mono"
              placeholder="Paste pairing link…"
              value={pairUri}
              onChange={(e) => setPairUri(e.target.value)}
              style={{ fontSize: 16, flex: 1 }}
            />
            <button
              type="button"
              onClick={() => void handlePasteLink()}
              className="mob-btn"
              style={{ minHeight: 42, padding: '0 12px', flexShrink: 0 }}
            >
              Paste
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              type="text"
              className="mob-input mob-mono"
              placeholder="Computer address (e.g. 192.168.1.10:3001)"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              style={{ fontSize: 16 }}
            />
            <input
              type="text"
              className="mob-input mob-mono"
              placeholder="Pairing code"
              value={ticket}
              onChange={(e) => setTicket(e.target.value)}
              style={{ fontSize: 16 }}
            />
          </div>
        )}

        <input
          type="text"
          className="mob-input"
          placeholder="Device name (e.g. iPhone)"
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
          style={{ fontSize: 16 }}
        />

        {error && (
          <div style={{ fontSize: 12, color: 'var(--task-failed)', lineHeight: 1.4 }}>{error}</div>
        )}

        <button
          type="submit"
          disabled={busy || (mode === 'link' ? !pairUri.trim() : !endpoint.trim() || !ticket.trim())}
          className="mob-btn mob-btn-primary"
          style={{ width: '100%', minHeight: 42 }}
        >
          {busy ? 'Pairing…' : 'Pair Computer'}
        </button>
      </form>
    </div>
  );

  if (fullScreen) {
    return (
      <div className="mob-content" style={{ paddingTop: 22 }}>
        {body}
      </div>
    );
  }

  return (
    <div
      className="mob-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Pair or switch computer"
      onClick={onClose}
    >
      <div className="mob-sheet" onClick={(e) => e.stopPropagation()}>
        {body}
      </div>
    </div>
  );
};
