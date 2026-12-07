import React, { useEffect, useRef, useState } from 'react';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import { SendIcon } from '../../components/MobileIcons';

export { MobileFileExplorerDrawer } from './MobileFileExplorerDrawer';

/**
 * Real PTY Terminal Pane with Custos Virtual Terminal Keybar:
 * Esc · Tab · Sticky Ctrl · Sticky Alt · ↑ ↓ ← → · ⌫ · | / - ~ . · Ctrl+C · Clear
 */
export const MobileTerminalPane: React.FC<{
  terminalId: string;
  workspaceName: string;
  isActive?: boolean;
  onAskAgent?: (snippet: string) => void;
}> = ({ terminalId, workspaceName, isActive = true, onAskAgent }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [output, setOutput] = useState('');
  const [cmdInput, setCmdInput] = useState('');
  const [ctrlLatch, setCtrlLatch] = useState<'off' | 'once' | 'locked'>('off');
  const [altLatch, setAltLatch] = useState<'off' | 'once' | 'locked'>('off');
  const seqRef = useRef(0);
  const scrollRef = useRef<HTMLPreElement | null>(null);
  const lastCtrlTapRef = useRef(0);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const wakeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (isActive) wakeRef.current?.();
  }, [isActive, liveTick]);

  useEffect(() => {
    seqRef.current = 0;
    setOutput('');
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const isHidden = () => typeof document !== 'undefined' && document.hidden;
    const poll = async () => {
      if (cancelled || !isActiveRef.current || isHidden()) return;
      try {
        const res = await core.ops.readTerminal(terminalId, seqRef.current);
        if (cancelled) return;
        if (typeof res.nextSeq === 'number') {
          seqRef.current = res.nextSeq;
        }
        if (res.text) {
          setOutput((prev) => (prev + res.text).slice(-48000));
          setTimeout(() => {
            if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }, 20);
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    const onVis = () => {
      if (!isHidden() && isActiveRef.current) wakeRef.current?.();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
    }
    const loop = async () => {
      while (!cancelled) {
        if (!isActiveRef.current || isHidden()) {
          await new Promise<void>((r) => {
            wakeRef.current = r;
          });
          wakeRef.current = null;
          continue;
        }
        await poll();
        if (!cancelled) {
          await new Promise<void>((r) => {
            wakeRef.current = () => {
              if (timer) clearTimeout(timer);
              r();
            };
            timer = setTimeout(r, 550);
          });
          wakeRef.current = null;
        }
      }
    };
    void loop();
    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVis);
      }
      if (timer) clearTimeout(timer);
      wakeRef.current?.();
      wakeRef.current = null;
    };
  }, [core.ops, terminalId]);

  const sendRaw = async (raw: string) => {
    try {
      await core.ops.writeTerminal(terminalId, raw);
      wakeRef.current?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const toggleCtrl = () => {
    const now = Date.now();
    if (now - lastCtrlTapRef.current < 350) {
      setCtrlLatch('locked');
    } else {
      setCtrlLatch((prev) => (prev === 'off' ? 'once' : 'off'));
    }
    lastCtrlTapRef.current = now;
  };

  const handleTypedCharOrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput && ctrlLatch === 'off' && altLatch === 'off') {
      await sendRaw('\r');
      return;
    }
    let payload = cmdInput;
    if (ctrlLatch !== 'off' && payload.length === 1) {
      const code = payload.toLowerCase().charCodeAt(0);
      if (code >= 97 && code <= 122) {
        payload = String.fromCharCode(code - 96);
      }
      if (ctrlLatch === 'once') setCtrlLatch('off');
      setCmdInput('');
      await sendRaw(payload);
      return;
    }
    if (altLatch !== 'off') {
      payload = `\x1b${payload}`;
      if (altLatch === 'once') setAltLatch('off');
    }
    setCmdInput('');
    await sendRaw(`${payload}\r`);
  };

  const QUICK_COMMANDS = ['git status -sb', 'git diff --stat', 'ls -la'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Quick Command Bar */}
      <div className="mob-scroll-x" style={{ padding: '6px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
        {onAskAgent && (
          <button
            type="button"
            onClick={() => {
              const tail = (output || `${workspaceName} shell`)
                .trim()
                .split('\n')
                .slice(-25)
                .join('\n');
              onAskAgent(`Help with this terminal output in \`${workspaceName}\`:\n\`\`\`text\n${tail}\n\`\`\``);
            }}
            className="mob-pill"
            style={{ minHeight: 32, fontSize: 11.5, fontWeight: 650, color: 'var(--accent)', borderColor: 'var(--accent)' }}
          >
            Ask Agent
          </button>
        )}
        {QUICK_COMMANDS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void sendRaw(`${q}\r`)}
            className="mob-pill mob-mono"
            style={{ minHeight: 32, fontSize: 11 }}
          >
            $ {q}
          </button>
        ))}
      </div>

      {/* Monospace PTY Viewport */}
      <pre
        ref={scrollRef}
        className="mob-mono"
        style={{
          flex: 1,
          minHeight: 0,
          margin: 0,
          padding: '10px 12px',
          background: '#0f0f0e',
          color: '#e7e5e0',
          fontSize: 12,
          lineHeight: 1.5,
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
        }}
      >
        {output || `Connected to ${workspaceName} shell…\n`}
      </pre>

      {/* Custos Virtual Terminal Keybar */}
      <div className="mob-keybar" role="toolbar" aria-label="Terminal accessory keys">
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x1b')}>
          Esc
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\t')}>
          Tab
        </button>
        <button
          type="button"
          className="mob-key-btn mob-mono"
          data-active={ctrlLatch !== 'off'}
          onClick={toggleCtrl}
        >
          {ctrlLatch === 'locked' ? 'Ctrl•' : 'Ctrl'}
        </button>
        <button
          type="button"
          className="mob-key-btn mob-mono"
          data-active={altLatch !== 'off'}
          onClick={() => setAltLatch((p) => (p === 'off' ? 'once' : 'off'))}
        >
          Alt
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x1b[A')}>
          ↑
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x1b[B')}>
          ↓
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x1b[D')}>
          ←
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x1b[C')}>
          →
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => void sendRaw('\x7f')}>
          ⌫
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => setCmdInput((p) => `${p}|`)}>
          |
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => setCmdInput((p) => `${p}/`)}>
          /
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => setCmdInput((p) => `${p}-`)}>
          -
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => setCmdInput((p) => `${p}~`)}>
          ~
        </button>
        <button type="button" className="mob-key-btn mob-mono" onClick={() => setCmdInput((p) => `${p}.`)}>
          .
        </button>
        <button
          type="button"
          className="mob-key-btn mob-mono"
          style={{ color: 'var(--task-failed)' }}
          onClick={() => void sendRaw('\x03')}
        >
          ^C
        </button>
        <button
          type="button"
          className="mob-key-btn mob-mono"
          onClick={() => {
            setOutput('');
            void sendRaw('\x0c');
          }}
        >
          Clear
        </button>
      </div>

      {/* Live Terminal Command Input */}
      <form
        onSubmit={handleTypedCharOrSubmit}
        style={{
          display: 'flex',
          gap: 7,
          padding: '8px 10px calc(8px + env(safe-area-inset-bottom, 0px))',
          background: 'var(--surface-0)',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <input
          type="text"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Type command into terminal…"
          className="mob-input mob-mono"
          style={{ flex: 1, fontSize: 16, padding: '8px 11px' }}
        />
        <button type="submit" aria-label="Send to terminal" className="mob-btn mob-btn-primary" style={{ width: 40, minHeight: 40, padding: 0 }}>
          <SendIcon size={15} />
        </button>
      </form>
    </div>
  );
};
