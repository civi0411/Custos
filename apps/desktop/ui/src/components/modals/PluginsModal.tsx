import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Blocks, X, Search, ExternalLink } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import type { CapabilityDescriptor } from '@/types/domain';

export interface PluginsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PluginsModal: React.FC<PluginsModalProps> = ({ isOpen, onClose }) => {
  const [capabilities, setCapabilities] = useState<CapabilityDescriptor[]>([]);
  const { openSetup } = useAppContext();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    daemonClient
      .listCapabilities()
      .then((items) => setCapabilities(items ?? []))
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();
  const filtered = capabilities.filter(
    (c) =>
      !q ||
      c.id.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      (c.description ?? '').toLowerCase().includes(q)
  );

  return createPortal(
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
      aria-label="Capabilities & Extensions"
      className="fixed inset-0 m-0 h-screen w-screen max-h-none max-w-none border-0 z-[80] flex items-center justify-center bg-overlay-backdrop backdrop-blur-xs p-4"
      onClick={onClose}
      aria-modal="true"
    >
      <div
        className="flex flex-col w-full max-w-2xl max-h-[82vh] overflow-hidden rounded-2xl border border-border-default bg-surface-1 text-editor-fg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Blocks className="size-4 text-workbench-accent" />
            <h2 className="text-sm font-semibold">Capabilities & Extensions</h2>
          </div>
          <button type="button" aria-label="Close capabilities" onClick={onClose} className="p-1 text-fg-muted hover:text-editor-fg">
            <X className="size-4" />
          </button>
        </header>

        <div className="p-3 border-b border-border-subtle">
          <div className="relative">
            <Search className="size-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              aria-label="Search capabilities"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registered capabilities..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-0 border border-border-subtle text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading && <p className="text-xs text-fg-muted text-center py-8">Loading capabilities...</p>}
          {error && <p className="text-xs text-task-failed text-center py-4">{error}</p>}
          {!loading &&
            !error &&
            filtered.map((cap) => (
              <div
                key={cap.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-border-subtle bg-surface-0/60 p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-editor-fg">{cap.title}</span>
                    <span className="rounded bg-surface-2/60 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                      {cap.id}
                    </span>
                  </div>
                  {cap.description && (
                    <p className="text-xs text-fg-muted mt-1 leading-relaxed">{cap.description}</p>
                  )}
                </div>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium border border-border-subtle text-fg-muted">
                  {cap.status?.type ?? 'registered'}
                </span>
              </div>
            ))}
          {!loading && !error && filtered.length === 0 && (
            <p className="text-xs text-fg-muted text-center py-8">No capabilities registered.</p>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border-subtle px-5 py-2.5 text-xs text-fg-muted">
          <span>{capabilities.length} capabilities available</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                openSetup('extensions');
              }}
              className="rounded-md border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
            >
              Manage MCP Servers →
            </button>
            <a
              href="https://modelcontextprotocol.io"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-editor-fg"
            >
              <span>MCP Spec</span>
              <ExternalLink className="size-3" />
            </a>
          </div>
        </footer>
      </div>
    </dialog>,
    document.body
  );
};
