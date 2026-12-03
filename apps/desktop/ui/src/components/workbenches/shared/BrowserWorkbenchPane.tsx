import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Globe,
  Loader2,
  ExternalLink,
  MessageSquarePlus,
  Terminal,
  Lock,
  AlertCircle,
  Info,
  Trash2,
  ChevronDown,
  Search,
  Home,
  Crosshair
} from 'lucide-react';
import { useNativeBrowser } from '@/hooks/useNativeBrowser';
import { normalizeBrowserUrl } from '@/api/native_browser';
import { formatGrabForAgent, sanitizeGrabPayload } from '@/utils/browserGrabSanitizer';
export { normalizeBrowserUrl } from '@/api/native_browser';

interface Props {
  tabId: string;
  url: string;
  active: boolean;
  onUrlChange: (url: string) => void;
  onAskAgent?: (draft: string) => void;
}

interface ConsoleLogItem {
  id: string;
  type: 'log' | 'warn' | 'error' | 'info';
  message: string;
  timestamp: string;
  source?: string;
}

const PRESETS = [
  { label: 'Responsive', width: 0, height: 0 },
  { label: 'Mobile S (320 x 568)', width: 320, height: 568 },
  { label: 'Mobile M (375 x 667)', width: 375, height: 667 },
  { label: 'Mobile L (425 x 812)', width: 425, height: 812 },
  { label: 'Tablet (768 x 1024)', width: 768, height: 1024 },
  { label: 'Laptop (1024 x 768)', width: 1024, height: 768 },
  { label: 'Laptop L (1440 x 900)', width: 1440, height: 900 },
  { label: 'Desktop 1080p (1920 x 1080)', width: 1920, height: 1080 },
];

export const BrowserWorkbenchPane: React.FC<Props> = ({ tabId, url, active, onUrlChange, onAskAgent }) => {
  const [address, setAddress] = useState(url === 'about:blank' ? '' : url);
  const [preset, setPreset] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [isDevDrawerOpen, setIsDevDrawerOpen] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogItem[]>([]);
  const [pickMode, setPickMode] = useState(false);
  const pickModeRef = useRef(false);
  pickModeRef.current = pickMode;
  const [pickSelector, setPickSelector] = useState('');
  const [pickNote, setPickNote] = useState('');
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const viewport = useRef<HTMLDivElement>(null);
  const browser = useNativeBrowser({
    tabId,
    url,
    active,
    viewport,
    zoom: zoom / 100,
    layoutKey: preset,
    onUrlChange: (current) => {
      setAddress(current === 'about:blank' ? '' : current);
      onUrlChange(current);
    },
  });

  const { native, ready, loading, error, command: act, setError } = browser;

  // React to external URL navigation changes (e.g. from File Viewer / Presentation launcher)
  useEffect(() => {
    if (url && url !== 'about:blank' && url !== address) {
      setAddress(url);
      if (ready) {
        void act('navigate', { url });
      }
    }
  }, [url, ready, address, act]);

  const navigate = (customTarget?: string) => {
    const raw = typeof customTarget === 'string' ? customTarget : address;
    const target = normalizeBrowserUrl(raw);
    try {
      const parsed = new URL(target);
      if (!['http:', 'https:', 'blob:', 'file:', 'data:'].includes(parsed.protocol) && target !== 'about:blank') {
        throw new Error('Only HTTP, HTTPS, blob, file, data and about:blank are supported');
      }
      setAddress(target === 'about:blank' ? '' : target);
      void act('navigate', { url: target });
    } catch (reason) {
      setError(String(reason));
      setConsoleLogs((prev) => [
        ...prev,
        {
          id: `log-${Date.now()}`,
          type: 'error',
          message: `Navigation error: ${String(reason)}`,
          timestamp: new Date().toLocaleTimeString(),
          source: 'navigator'
        }
      ]);
    }
  };

  const errorCount = consoleLogs.filter((l) => l.type === 'error').length;
  const selected = PRESETS[preset];
  const isHttps = address.startsWith('https://');

  const buttonClass =
    'h-7 w-7 shrink-0 flex items-center justify-center rounded hover:bg-[var(--color-surface-2)] disabled:opacity-30 transition';

  return (
    <div className="h-full flex flex-col bg-[var(--color-canvas)] text-[var(--color-editor-fg)] text-xs overflow-hidden">
      {/* 2. Top Chrome Navigation Bar */}
      <form
        className="h-10 shrink-0 flex items-center gap-1.5 border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-2"
        onSubmit={(event) => {
          event.preventDefault();
          navigate();
        }}
      >
        <button
          type="button"
          className={buttonClass}
          aria-label="Back"
          disabled={!ready}
          onClick={() => void act('back')}
          title="Back"
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-label="Forward"
          disabled={!ready}
          onClick={() => void act('forward')}
          title="Forward"
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          className={buttonClass}
          aria-label="Reload"
          disabled={!ready}
          onClick={() => void act('reload')}
          title="Reload Page"
        >
          {loading ? <Loader2 size={14} className="animate-spin text-[var(--color-accent)]" /> : <RefreshCw size={14} />}
        </button>

        {/* Omnibox */}
        <div className="min-w-0 flex-1 flex items-center h-7 px-2.5 bg-[var(--color-canvas)] border border-[var(--color-border-default)] rounded-md focus-within:border-[var(--color-accent)] focus-within:ring-1 focus-within:ring-[var(--color-accent)] transition">
          {isHttps ? (
            <Lock size={12} className="shrink-0 text-fg-editor mr-1.5" />
          ) : (
            <Globe size={12} className="shrink-0 text-[var(--color-fg-muted)] mr-1.5" />
          )}
          <input
            aria-label="Browser address"
            className="w-full bg-transparent font-mono text-[11px] text-[var(--color-editor-fg)] focus:outline-none placeholder:text-[var(--color-fg-subtle)]"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Enter URL (e.g. :5173, localhost:3000, or https://...)"
          />
        </div>

        <button
          type="submit"
          className="px-3 h-7 rounded-md bg-workbench-accent hover:opacity-90 text-on-accent text-[11px] font-semibold transition disabled:opacity-30 shadow-sm"
          disabled={!ready}
        >
          Go
        </button>

        {/* Developer & Agent Action Cluster */}
        <div className="h-4 w-px bg-[var(--color-border-muted)] mx-0.5" />

        {/* Send to Chat Context */}
        <button
          type="button"
          className={buttonClass}
          aria-label="Insert page context into chat"
          disabled={!ready}
          onClick={() => {
            const sanitized = sanitizeGrabPayload({
              url: browser.currentUrl || address,
              tagName: 'document',
              note: `Viewport: ${selected.label}`,
            });
            onAskAgent?.(formatGrabForAgent(sanitized));
          }}
          title="Send Sanitized Page Context to Chat"
        >
          <MessageSquarePlus size={14} />
        </button>

        {/* Pick Element (Design Grab) */}
        <button
          type="button"
          className={`${buttonClass} ${pickMode ? 'bg-[var(--color-surface-2)] text-[var(--color-accent)]' : ''}`}
          aria-label="Pick element"
          aria-pressed={pickMode}
          onClick={() => setPickMode((prev) => !prev)}
          title="Pick Element (Sanitized Design Grab)"
        >
          <Crosshair size={14} />
        </button>

        {/* Developer Console Drawer Toggle */}
        <button
          type="button"
          className={`${buttonClass} relative ${isDevDrawerOpen ? 'bg-[var(--color-surface-2)] text-[var(--color-accent)]' : ''}`}
          aria-label="Toggle Developer Console"
          onClick={() => setIsDevDrawerOpen((prev) => !prev)}
          title="Show Custos browser navigation errors"
        >
          <Terminal size={14} />
          {errorCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-task-failed text-on-accent text-[9px] font-bold rounded-full w-3.5 h-3.5 flex items-center justify-center">
              {errorCount}
            </span>
          )}
        </button>

        {/* External Browser */}
        <button
          type="button"
          className={buttonClass}
          aria-label="Open in external browser"
          disabled={!ready || browser.currentUrl === 'about:blank'}
          onClick={() => {
            void import('@tauri-apps/plugin-opener')
              .then(({ openUrl }) => openUrl(browser.currentUrl))
              .catch((reason) => setError(String(reason)));
          }}
          title="Open in System Browser"
        >
          <ExternalLink size={14} />
        </button>
      </form>

      {/* Quick Dev Server Hosts Strip */}
      <div className="shrink-0 flex items-center gap-1.5 px-3 py-1 border-b border-[var(--color-border-muted)]/60 bg-[var(--color-surface-1)]/60 text-[10px] text-[var(--color-fg-muted)] overflow-x-auto">
        <span className="font-semibold uppercase tracking-wider text-[9px] text-[var(--color-fg-subtle)]">Dev Hosts:</span>
        <button
          type="button"
          onClick={() => navigate('http://localhost:5173')}
          className="px-1.5 py-0.5 rounded hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition"
        >
          Vite (:5173)
        </button>
        <button
          type="button"
          onClick={() => navigate('http://localhost:3000')}
          className="px-1.5 py-0.5 rounded hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition"
        >
          Next.js (:3000)
        </button>
        <button
          type="button"
          onClick={() => navigate('http://localhost:8080')}
          className="px-1.5 py-0.5 rounded hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition"
        >
          API (:8080)
        </button>
        <button
          type="button"
          onClick={() => navigate('https://duckduckgo.com')}
          className="px-1.5 py-0.5 rounded hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition"
        >
          DuckDuckGo
        </button>
        <button
          type="button"
          onClick={() => navigate('about:blank')}
          className="ml-auto px-1.5 py-0.5 rounded hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] text-[10px] text-[var(--color-fg-muted)] flex items-center gap-1 transition"
        >
          <Home size={10} />
          <span>New Tab</span>
        </button>
      </div>

      {/* 3. Sub-header Controls: Viewport Presets & Zoom */}
      <div className="h-7 shrink-0 flex items-center gap-3 px-3 bg-[var(--color-surface-1)]/70 border-b border-[var(--color-border-muted)] text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="text-[var(--color-fg-muted)]">Viewport:</span>
          <select
            aria-label="Browser viewport"
            className="bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] rounded border border-[var(--color-border-muted)] px-1.5 py-0.5 focus:outline-none"
            value={preset}
            onChange={(event) => setPreset(Number(event.target.value))}
          >
            {PRESETS.map((item, index) => (
              <option key={item.label} value={index}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[var(--color-fg-muted)]">Zoom:</span>
          <select
            aria-label="Browser zoom"
            className="bg-[var(--color-surface-1)] text-[var(--color-editor-fg)] rounded border border-[var(--color-border-muted)] px-1.5 py-0.5 focus:outline-none"
            value={zoom}
            disabled={!ready}
            onChange={(event) => setZoom(Number(event.target.value))}
          >
            {[50, 75, 100, 125, 150, 200].map((value) => (
              <option key={value} value={value}>
                {value}%
              </option>
            ))}
          </select>
        </div>

        <span className="ml-auto text-[10px] text-[var(--color-fg-muted)] font-mono">
          {selected.width ? `${selected.width} × ${selected.height}px` : 'Fluid Width'}
        </span>
      </div>

      {/* Pick Element (Trust-Boundary Sanitized Grab) */}
      {pickMode && (
        <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-[var(--color-surface-1)] border-b border-[var(--color-border-muted)] text-[11px]">
          <Crosshair size={12} className="text-[var(--color-accent)] shrink-0" />
          <input
            aria-label="Element selector"
            value={pickSelector}
            onChange={(e) => setPickSelector(e.target.value)}
            placeholder="CSS selector or element tag (e.g. button.submit)"
            className="w-56 px-2 py-0.5 rounded bg-[var(--color-canvas)] border border-[var(--color-border-default)] font-mono text-[11px] text-[var(--color-editor-fg)] focus:outline-none"
          />
          <input
            aria-label="Grab note"
            value={pickNote}
            onChange={(e) => setPickNote(e.target.value)}
            placeholder="Note for agent (query/hash & secrets auto-stripped)"
            className="flex-1 min-w-0 px-2 py-0.5 rounded bg-[var(--color-canvas)] border border-[var(--color-border-default)] text-[11px] text-[var(--color-editor-fg)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const sanitized = sanitizeGrabPayload({
                url: browser.currentUrl || address,
                tagName: pickSelector.split(/[.#\s\[]/)[0] || 'element',
                selector: pickSelector || undefined,
                note: pickNote || `Viewport: ${selected.label}`,
              });
              onAskAgent?.(formatGrabForAgent(sanitized));
              setPickSelector('');
              setPickNote('');
              setPickMode(false);
            }}
            className="px-2.5 py-0.5 rounded bg-workbench-accent text-on-accent font-semibold text-[11px] hover:bg-task-active transition"
          >
            Grab to Chat
          </button>
        </div>
      )}

      {/* Loading Progress Bar */}
      <div
        className="h-0.5 shrink-0 bg-[var(--color-border-muted)]"
        role="progressbar"
        aria-label="Loading page"
        aria-hidden={!loading}
      >
        {loading && <div className="h-full bg-[var(--color-accent)] animate-pulse" />}
      </div>

      {/* 5. Main Webview Canvas */}
      <div className="relative min-h-0 flex-1 overflow-auto flex justify-center bg-[var(--color-canvas-inset)]">
        <div
          ref={viewport}
          className="shrink-0 bg-[var(--color-canvas)] transition-all shadow-sm"
          style={{
            width: selected.width ? `min(100%, ${selected.width}px)` : '100%',
            height: selected.height ? `min(100%, ${selected.height}px)` : '100%',
          }}
        />

        {!native ? (
          address && address !== 'about:blank' ? (
            <iframe
              ref={iframeRef}
              src={address}
              title="Browser Preview"
              className="w-full h-full border-0 bg-white"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              onLoad={() => {
                try {
                  const doc = iframeRef.current?.contentDocument;
                  if (!doc) return;
                  doc.addEventListener('click', (ev) => {
                    if (!pickModeRef.current) return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    const el = ev.target as HTMLElement | null;
                    if (!el) return;
                    const attrs: Record<string, string> = {};
                    for (const attr of Array.from(el.attributes)) {
                      attrs[attr.name] = attr.value;
                    }
                    const sanitized = sanitizeGrabPayload({
                      url: doc.location?.href || address,
                      tagName: el.tagName,
                      textContent: el.textContent || '',
                      attributes: attrs,
                    });
                    onAskAgent?.(formatGrabForAgent(sanitized));
                    setPickMode(false);
                  }, true);
                } catch {
                  // Cross-origin iframe: manual selector bar above remains available.
                }
              }}
            />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-[var(--color-fg-muted)] gap-2">
              <Globe className="h-8 w-8 text-fg-subtle" />
              <p className="text-sm font-semibold text-fg-editor">Browser Preview</p>
            </div>
          )
        ) : error ? (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 bg-[var(--color-canvas)]">
            <AlertCircle size={24} className="text-task-failed" />
            <p className="max-w-md text-center text-xs text-task-failed font-mono break-words">{error}</p>
            <button className="px-4 py-1.5 rounded-md bg-workbench-accent hover:opacity-90 text-on-accent font-semibold text-xs transition shadow-sm" onClick={browser.retry}>
              Retry connection
            </button>
          </div>
        ) : (!browser.currentUrl || browser.currentUrl === 'about:blank') ? (
          <div className="absolute inset-0 bg-[var(--color-canvas)] flex flex-col items-center justify-center p-8 text-center z-10 overflow-y-auto">
            <div className="size-12 rounded-xl bg-surface-2/60 border border-border-subtle flex items-center justify-center text-fg-editor shadow-md mb-3">
              <Globe size={24} />
            </div>
            <h2 className="text-base font-semibold text-fg-editor">Browser</h2>

            {/* Quick search / URL input */}
            <div className="mt-5 w-full max-w-md flex items-center h-9 px-3 bg-[var(--color-surface-1)] border border-[var(--color-border-default)] rounded-lg focus-within:border-[var(--color-accent)] focus-within:ring-1 focus-within:ring-[var(--color-accent)] shadow-xs transition">
              <Search size={14} className="text-[var(--color-fg-muted)] mr-2 shrink-0" />
              <input
                className="w-full bg-transparent font-mono text-xs text-[var(--color-editor-fg)] focus:outline-none placeholder:text-[var(--color-fg-subtle)]"
                placeholder="Enter URL or search term..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    navigate((e.target as HTMLInputElement).value);
                  }
                }}
              />
            </div>

            {/* Local dev servers grid */}
            <div className="mt-6 w-full max-w-lg">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-fg-subtle)] mb-2 text-left">
                Local Development Servers
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('http://localhost:5173')}
                  className="p-3 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] hover:border-[var(--color-accent)] text-left transition group shadow-2xs"
                >
                  <div className="text-xs font-semibold text-[var(--color-editor-fg)] group-hover:text-[var(--color-accent)]">Vite Dev</div>
                  <div className="text-[10px] font-mono text-[var(--color-fg-muted)] mt-0.5">:5173</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('http://localhost:3000')}
                  className="p-3 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] hover:border-[var(--color-accent)] text-left transition group shadow-2xs"
                >
                  <div className="text-xs font-semibold text-[var(--color-editor-fg)] group-hover:text-[var(--color-accent)]">Next.js / React</div>
                  <div className="text-[10px] font-mono text-[var(--color-fg-muted)] mt-0.5">:3000</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('http://localhost:8080')}
                  className="p-3 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] hover:border-[var(--color-accent)] text-left transition group shadow-2xs"
                >
                  <div className="text-xs font-semibold text-[var(--color-editor-fg)] group-hover:text-[var(--color-accent)]">API Server</div>
                  <div className="text-[10px] font-mono text-[var(--color-fg-muted)] mt-0.5">:8080</div>
                </button>
              </div>
            </div>

            {/* Quick Web Sites */}
            <div className="mt-4 w-full max-w-lg">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-fg-subtle)] mb-2 text-left">
                Web & Documentation
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('https://duckduckgo.com')}
                  className="p-2.5 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] text-left transition"
                >
                  <div className="text-xs font-medium text-[var(--color-editor-fg)]">DuckDuckGo</div>
                  <div className="text-[10px] text-[var(--color-fg-muted)]">Web Search</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('https://github.com')}
                  className="p-2.5 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] text-left transition"
                >
                  <div className="text-xs font-medium text-[var(--color-editor-fg)]">GitHub</div>
                  <div className="text-[10px] text-[var(--color-fg-muted)]">Repositories</div>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('https://developer.mozilla.org')}
                  className="p-2.5 rounded-xl border border-[var(--color-border-default)] bg-[var(--color-surface-1)] hover:bg-[var(--color-surface-2)] text-left transition"
                >
                  <div className="text-xs font-medium text-[var(--color-editor-fg)]">MDN Web Docs</div>
                  <div className="text-[10px] text-[var(--color-fg-muted)]">Documentation</div>
                </button>
              </div>
            </div>
          </div>
        ) : !ready ? (
          <div role="status" aria-label="Preparing browser" className="absolute inset-0 p-8 bg-[var(--color-canvas)] space-y-4 motion-safe:animate-pulse flex flex-col justify-center items-center">
            <div className="w-8 h-8 rounded-full border-2 border-[var(--color-accent)] border-t-transparent animate-spin mb-2" />
            <div className="h-4 w-48 bg-[var(--color-surface-2)] rounded" />
            <div className="h-3 w-32 bg-[var(--color-surface-1)] rounded" />
          </div>
        ) : null}
      </div>

      {/* Custos navigation errors only; this is not a page DevTools feed. */}
      {isDevDrawerOpen && (
        <div className="h-44 shrink-0 flex flex-col border-t border-[var(--color-border-default)] bg-[var(--color-surface-0)]">
          <div className="h-7 shrink-0 flex items-center justify-between px-3 border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)]">
            <div className="flex items-center gap-3">
              <div className="font-semibold text-[11px] flex items-center gap-1.5 text-[var(--color-editor-fg)]">
                <Terminal size={11} />
                <span>Browser navigation errors ({consoleLogs.length})</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setConsoleLogs([])}
                className="p-1 hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] rounded"
                title="Clear logs"
              >
                <Trash2 size={12} />
              </button>
              <button
                onClick={() => setIsDevDrawerOpen(false)}
                className="p-1 hover:bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] rounded"
                title="Close browser error log"
              >
                <ChevronDown size={13} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2 font-mono text-[11px] space-y-1">
            {consoleLogs.length === 0 ? (
                <div className="text-[var(--color-fg-subtle)] p-4 text-center">No Custos navigation errors recorded. Page console and network capture are not available.</div>
              ) : (
                consoleLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`flex items-start gap-2 py-0.5 px-1.5 rounded ${
                      log.type === 'error'
                        ? 'bg-task-failed/10 text-task-failed'
                        : log.type === 'warn'
                        ? 'bg-task-blocked/10 text-task-blocked'
                        : 'text-[var(--color-fg-default)]'
                    }`}
                  >
                    <span className="text-[9px] text-[var(--color-fg-muted)] shrink-0">{log.timestamp}</span>
                    <span className="shrink-0">
                      {log.type === 'error' ? <AlertCircle size={11} className="text-task-failed" /> : <Info size={11} className="text-task-done" />}
                    </span>
                    <span className="flex-1 break-words">{log.message}</span>
                    {log.source && <span className="text-[9px] text-[var(--color-fg-subtle)] shrink-0">{log.source}</span>}
                  </div>
                ))
              )}
          </div>
        </div>
      )}
    </div>
  );
};
