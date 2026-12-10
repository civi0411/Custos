import { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { daemonClient } from '@/api/daemon_client';

export type ClientPlatform = 'macos' | 'linux' | 'windows';

export function getClientPlatform(): ClientPlatform {
  if (typeof navigator === 'undefined') return 'macos';
  const platform = ((navigator.userAgent || '') + ' ' + (navigator.platform || '')).toLowerCase();
  return platform.includes('mac') ? 'macos' : platform.includes('win') ? 'windows' : 'linux';
}

export interface XTerminalViewProps {
  sessionId: string;
  onSessionTerminated?: () => void;
  onAgentStatusChange?: (status: string | null) => void;
  className?: string;
  autoFocus?: boolean;
  visible?: boolean;
  clearToken?: number;
}

export const XTerminalView = ({ sessionId, onSessionTerminated, onAgentStatusChange, className = '', autoFocus = true, visible = true, clearToken = 0 }: XTerminalViewProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const exitRef = useRef(onSessionTerminated);
  exitRef.current = onSessionTerminated;
  const statusRef = useRef(onAgentStatusChange);
  statusRef.current = onAgentStatusChange;
  const resumeDrainRef = useRef<(() => void) | null>(null);
  const pauseDrainRef = useRef<(() => void) | null>(null);
  const lastStatusRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const platform = getClientPlatform();
  const fontFamily = platform === 'macos' ? 'Menlo, Monaco, monospace' : platform === 'windows' ? '"Cascadia Code", Consolas, monospace' : '"DejaVu Sans Mono", monospace';

  const fit = useCallback(() => {
    const term = termRef.current, container = containerRef.current;
    if (!term || !fitRef.current || !container || !visibleRef.current || container.clientWidth < 20 || container.clientHeight < 20) return;
    try {
      const before = [term.cols, term.rows];
      fitRef.current.fit();
      if (before[0] !== term.cols || before[1] !== term.rows) {
        void daemonClient.resizeTerminal(sessionId, term.cols, term.rows).catch(reason => setError('Could not resize terminal: ' + String(reason)));
      }
    } catch (reason) { setError('Could not fit terminal: ' + String(reason)); }
  }, [sessionId]);

  useEffect(() => {
    if (!containerRef.current || !sessionId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inputWakeTimer: ReturnType<typeof setTimeout> | undefined;
    let resizeFrame = 0;
    let cursor = 0;
    let failures = 0;
    setError(null);
    const term = new Terminal({
      fontFamily, fontSize: 13, lineHeight: 1.35, scrollback: 5000,
      cursorBlink: true, cursorStyle: 'bar', macOptionIsMeta: platform === 'macos',
      rightClickSelectsWord: true, allowTransparency: false,
    });
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(containerRef.current);
    termRef.current = term;
    fitRef.current = addon;
    const theme = () => {
      const style = getComputedStyle(document.documentElement);
      const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      term.options.theme = {
        background: token('--color-canvas', isDark ? '#101113' : '#fafafa'),
        foreground: token('--color-fg-default', isDark ? '#e7e7e7' : '#18181b'),
        cursor: token('--color-fg-default', isDark ? '#e7e7e7' : '#18181b'),
        selectionBackground: token('--color-surface-3', isDark ? '#45464a' : '#d4d4d8'),
        black: isDark ? '#1e2026' : '#18181b',
        red: isDark ? '#ff8178' : '#c62828',
        green: isDark ? '#47d7a8' : '#087452',
        yellow: isDark ? '#f0bd59' : '#9a6700',
        blue: isDark ? '#82b5ff' : '#245fc4',
        magenta: isDark ? '#b6a0ff' : '#6848a4',
        cyan: isDark ? '#56d3c8' : '#0e7490',
        white: isDark ? '#e7e7e7' : '#71717a',
      };
    };
    theme();
    const themeObserver = new MutationObserver(theme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-theme-preset', 'style'] });
    const scheduleFit = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => { if (!disposed) fit(); });
    };
    scheduleFit();
    if (autoFocus && visibleRef.current) term.focus();
    let inFlight = false;
    let pendingWake = false;
    let ended = false;
    const drain = async () => {
      if (disposed || ended || inFlight || !visibleRef.current || document.hidden) return;
      inFlight = true;
      pendingWake = false;
      let eof = false;
      let hasChunkData = false;
      try {
        const chunk = await daemonClient.readTerminal(sessionId, cursor, 65536);
        if (disposed) return;
        const next = chunk.next_seq ?? chunk.nextSeq ?? cursor;
        const start = chunk.start_seq ?? chunk.startSeq ?? cursor;
        if (start > cursor) term.writeln('\r\n[Earlier output is no longer retained]\r\n');
        hasChunkData = Boolean(chunk.data && chunk.data.length > 0);
        if (hasChunkData) await new Promise<void>(resolve => term.write(chunk.data, resolve));
        if (disposed) return;
        cursor = next;
        failures = 0;
        setError(null);
        const reportedStatus = chunk.agent_status ?? chunk.agentStatus ?? null;
        if (reportedStatus !== lastStatusRef.current) {
          lastStatusRef.current = reportedStatus;
          statusRef.current?.(reportedStatus);
        }
        eof = chunk.is_eof ?? chunk.isEof ?? false;
        if (eof) {
          ended = true;
          lastStatusRef.current = null;
          statusRef.current?.(null);
          exitRef.current?.();
        }
      } catch (reason) {
        if (disposed) return;
        failures++;
        setError('Terminal connection interrupted. Reconnecting… ' + String(reason));
      } finally {
        inFlight = false;
      }
      if (!disposed && !ended && !eof && visibleRef.current && !document.hidden) {
        clearTimeout(timer);
        const nextDelay = failures > 0
          ? Math.min(5000, 500 * 2 ** Math.min(failures, 4))
          : hasChunkData || pendingWake
          ? 16
          : 5_000;
        pendingWake = false;
        timer = setTimeout(() => void drain(), nextDelay);
      }
    };
    const wakeDrain = () => {
      if (disposed || ended || !visibleRef.current || document.hidden) return;
      if (inFlight) {
        pendingWake = true;
        return;
      }
      clearTimeout(timer);
      timer = undefined;
      void drain();
    };
    const scheduleInputWake = () => {
      if (disposed || ended || !visibleRef.current || document.hidden) return;
      clearTimeout(inputWakeTimer);
      inputWakeTimer = setTimeout(() => {
        inputWakeTimer = undefined;
        wakeDrain();
      }, 25);
    };
    const input = term.onData(data => {
      if (!visibleRef.current) return;
      void daemonClient.writeTerminal(sessionId, data)
        .then(() => scheduleInputWake())
        .catch(reason => {
          if (!disposed) setError('Terminal input was not confirmed: ' + String(reason));
        });
      scheduleInputWake();
    });
    const unsubscribeEvents = daemonClient.subscribeGlobalEvents(ev => {
      if (
        (ev.type === 'terminal_output_ready' && (!ev.session_id || ev.session_id === sessionId)) ||
        ev.type === 'lagged'
      ) {
        wakeDrain();
      }
    });
    const pauseDrain = () => {
      pendingWake = false;
      clearTimeout(timer);
      timer = undefined;
      clearTimeout(inputWakeTimer);
      inputWakeTimer = undefined;
    };
    const resumeDrain = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!disposed && !ended && visibleRef.current && !document.hidden) {
        wakeDrain();
      }
    };
    pauseDrainRef.current = pauseDrain;
    resumeDrainRef.current = resumeDrain;
    const onVisibilityChange = () => {
      if (document.hidden) {
        pauseDrain();
      } else if (visibleRef.current) {
        scheduleFit();
        resumeDrain();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    resumeDrain();
    const resizeObserver = new ResizeObserver(scheduleFit);
    resizeObserver.observe(containerRef.current);
    window.addEventListener('resize', scheduleFit);
    return () => {
      disposed = true;
      pauseDrain();
      unsubscribeEvents();
      pauseDrainRef.current = null;
      resumeDrainRef.current = null;
      cancelAnimationFrame(resizeFrame);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', scheduleFit);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      input.dispose();
      term.dispose();
      if (termRef.current === term) { termRef.current = null; fitRef.current = null; }
    };
  }, [sessionId, fontFamily, platform, fit, retry, autoFocus]);

  useEffect(() => {
    if (visible) {
      fit();
      resumeDrainRef.current?.();
    } else {
      pauseDrainRef.current?.();
    }
  }, [visible, fit]);
  useEffect(() => { if (clearToken) termRef.current?.clear(); }, [clearToken]);

  return <div className={'flex h-full min-h-0 flex-col bg-canvas ' + className}>
    {error && <div role="alert" className="wb-error">
      <span className="min-w-0 flex-1">{error}</span>
      <button type="button" className="canvas-open-button" onClick={() => setRetry(value => value + 1)}>Reconnect</button>
    </div>}
    <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden p-2" onClick={() => termRef.current?.focus()} />
  </div>;
};
