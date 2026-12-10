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
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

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
            <div style={{ fontSize: 16.5, fontWeight: 700 }}>
              {fullScreen ? 'Connect Your Computer' : 'Computers'}
            </div>
            {fullScreen && (
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                Pair with your Desktop to control workspaces on mobile
              </div>
            )}
          </div>
        </div>
        {!fullScreen && onClose && (
          <button
            type="button"
            aria-label="Close pairing sheet"
            onClick={onClose}
            className="mob-icon-btn"
          >
            <CloseIcon size={18} />
          </button>
        )}
      </div>

      {/* Paired Computers */}
      {hosts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div className="mob-section-head">
            <span className="mob-section-label">Saved Computers</span>
            {activeHost && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: statusColor }}>
                <span style={{ width: 7, height: 7, borderRadius: 999, background: statusColor }} />
                {statusLabel}
              </span>
            )}
          </div>
          <div className="mob-group">
            {hosts.map((h) => {
              const isActive = activeHost?.id === h.id;
              const armed = confirmRemoveId === h.id;
              return (
                <div
                  key={h.id}
                  className="mob-row-static"
                  style={{ justifyContent: 'space-between', background: isActive ? 'var(--accent-soft)' : undefined }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRemoveId(null);
                      void switchHost(h.id);
                    }}
                    style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', padding: 0 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 14, fontWeight: 650 }}>
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 999,
                          background: isActive ? statusColor : 'var(--fg-muted)',
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.name}</span>
                    </div>
                    {!h.isLocal && (
                      <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>
                        {h.endpoint.replace(/^https?:\/\//, '')}
                      </div>
                    )}
                  </button>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    {isActive && (
                      <button
                        type="button"
                        aria-label="Test or reconnect computer"
                        onClick={() => void reconnect()}
                        className="mob-btn"
                        style={{ minHeight: 38, padding: '0 10px', fontSize: 12 }}
                      >
                        <RefreshIcon size={13} />
                        <span>{connectionState === 'connected' ? 'Test' : 'Retry'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove ${h.name}`}
                      onClick={() => {
                        if (!armed) {
                          setConfirmRemoveId(h.id);
                          return;
                        }
                        setConfirmRemoveId(null);
                        void forgetHost(h.id);
                      }}
                      className="mob-btn mob-btn-danger"
                      style={{ minHeight: 38, padding: armed ? '0 10px' : 0, width: armed ? undefined : 38, fontSize: 12 }}
                    >
                      {armed ? 'Confirm?' : <TrashIcon size={14} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 1-tap local connect */}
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
      <form onSubmit={handlePair} className="mob-group" style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
            <LinkIcon size={15} />
            <span>Pair a Desktop</span>
          </div>
          <div className="mob-segmented" style={{ gridTemplateColumns: '1fr 1fr', width: 168 }}>
            <button type="button" className="mob-seg-btn" style={{ minHeight: 30, fontSize: 11.5 }} data-active={mode === 'link'} onClick={() => setMode('link')}>
              Link
            </button>
            <button type="button" className="mob-seg-btn" style={{ minHeight: 30, fontSize: 11.5 }} data-active={mode === 'manual'} onClick={() => setMode('manual')}>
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
              style={{ flex: 1 }}
            />
            <button
              type="button"
              onClick={() => void handlePasteLink()}
              className="mob-btn"
              style={{ minHeight: 44, padding: '0 13px', flexShrink: 0 }}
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
            />
            <input
              type="text"
              className="mob-input mob-mono"
              placeholder="Pairing code"
              value={ticket}
              onChange={(e) => setTicket(e.target.value)}
            />
          </div>
        )}

        <input
          type="text"
          className="mob-input"
          placeholder="Device name (e.g. iPhone)"
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
        />

        {error && (
          <div role="alert" style={{ fontSize: 12.5, color: 'var(--task-failed)', lineHeight: 1.4 }}>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || (mode === 'link' ? !pairUri.trim() : !endpoint.trim() || !ticket.trim())}
          className="mob-btn mob-btn-primary"
          style={{ width: '100%', minHeight: 44 }}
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
        <div className="mob-grabber" />
        {body}
      </div>
    </div>
  );
};
