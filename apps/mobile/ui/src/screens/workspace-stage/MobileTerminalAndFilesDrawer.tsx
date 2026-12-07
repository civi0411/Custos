import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MobileFileEntry } from '@mobile-core/index';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import { BottomSearchBar } from '../../components/BottomSearchBar';
import {
  BackIcon,
  CloseIcon,
  CopyIcon,
  FileIcon,
  FolderIcon,
  SendIcon,
} from '../../components/MobileIcons';

/**
 * Real PTY Terminal Pane with Custos Virtual Terminal Keybar:
 * Esc · Tab · Sticky Ctrl · Sticky Alt · ↑ ↓ ← → · ⌫ · | / - ~ · Ctrl+C · Ctrl+L
 */
export const MobileTerminalPane: React.FC<{
  terminalId: string;
  workspaceName: string;
  isActive?: boolean;
}> = ({ terminalId, workspaceName, isActive = true }) => {
  const { core, showToast } = useMobileCore();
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
  }, [isActive]);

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
        {QUICK_COMMANDS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void sendRaw(`${q}\r`)}
            className="mob-pill mob-mono"
            style={{ fontSize: 11 }}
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
          style={{ flex: 1, fontSize: 15, padding: '8px 11px' }}
        />
        <button type="submit" aria-label="Send to terminal" className="mob-btn mob-btn-primary" style={{ width: 40, padding: 0 }}>
          <SendIcon size={15} />
        </button>
      </form>
    </div>
  );
};

/**
 * File Explorer Sheet with Breadcrumb Path Bar + Line-Numbered Reader + "Send @file to Chat"
 */
export const MobileFileExplorerDrawer: React.FC<{
  workspaceId: string;
  workspaceName: string;
  onClose: () => void;
  onMentionFileInChat: (filePath: string) => void;
}> = ({ workspaceId, workspaceName: _workspaceName, onClose, onMentionFileInChat }) => {
  const { core, showToast } = useMobileCore();
  const [currentDir, setCurrentDir] = useState('');
  const [entries, setEntries] = useState<MobileFileEntry[]>([]);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<{ path: string; content: string } | null>(null);
  const [wrap, setWrap] = useState(false);

  const loadDir = useCallback(
    async (dir: string) => {
      try {
        const list = await core.sourceControl.listFiles(workspaceId, dir || undefined);
        setEntries(list);
        setCurrentDir(dir);
      } catch (e) {
        showToast(e instanceof Error ? e.message : String(e));
      }
    },
    [core.sourceControl, showToast, workspaceId],
  );

  useEffect(() => {
    void loadDir('');
  }, [loadDir]);

  const segments = currentDir.split('/').filter(Boolean);
  const filtered = query.trim()
    ? entries.filter((e) => e.path.toLowerCase().includes(query.trim().toLowerCase()))
    : entries;

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '90dvh', maxHeight: '90dvh', display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {preview ? (
            <button type="button" onClick={() => setPreview(null)} className="mob-btn" style={{ minHeight: 34, width: 34, padding: 0 }}>
              <BackIcon size={16} />
            </button>
          ) : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {preview ? preview.path.split('/').pop() : 'Files'}
            </div>
          </div>
          {preview && (
            <button
              type="button"
              onClick={() => {
                onMentionFileInChat(`@${preview.path} `);
                onClose();
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 34, fontSize: 12 }}
            >
              Send to Chat
            </button>
          )}
          <button type="button" onClick={onClose} className="mob-btn" style={{ minHeight: 34, width: 34, padding: 0 }}>
            <CloseIcon size={16} />
          </button>
        </div>

        {preview ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {preview.path}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={() => setWrap((v) => !v)} className="mob-pill" style={{ fontSize: 11 }}>
                  {wrap ? 'Unwrap' : 'Wrap'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(preview.content);
                    showToast('Copied file contents');
                  }}
                  className="mob-pill"
                  style={{ fontSize: 11 }}
                >
                  <CopyIcon size={12} /> Copy
                </button>
              </div>
            </div>
            <div
              className="mob-mono"
              style={{
                flex: 1,
                minHeight: 0,
                overflow: 'auto',
                borderRadius: 11,
                border: '1px solid var(--border-default)',
                background: 'var(--surface-0)',
                padding: '8px 10px',
                fontSize: 11.5,
                lineHeight: 1.55,
                display: 'flex',
                marginBottom: 14,
              }}
            >
              {!wrap && (
                <div
                  aria-hidden="true"
                  style={{
                    userSelect: 'none',
                    paddingRight: 10,
                    marginRight: 10,
                    borderRight: '1px solid var(--border-subtle)',
                    color: 'var(--fg-muted)',
                    textAlign: 'right',
                    flexShrink: 0,
                  }}
                >
                  {preview.content.split('\n').map((_, idx) => (
                    <div key={idx}>{idx + 1}</div>
                  ))}
                </div>
              )}
              <pre style={{ margin: 0, flex: 1, whiteSpace: wrap ? 'pre-wrap' : 'pre' }}>
                {preview.content}
              </pre>
            </div>
          </>
        ) : (
          <>
            {/* Tappable Breadcrumb Path Bar (only when inside a subdirectory) */}
            {segments.length > 0 && (
              <div className="mob-scroll-x" style={{ alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => void loadDir('')}
                  className="mob-pill mob-mono"
                  style={{ fontSize: 11.5 }}
                >
                  /
                </button>
                {segments.map((seg, i) => {
                  const sub = segments.slice(0, i + 1).join('/');
                  return (
                    <React.Fragment key={sub}>
                      <span style={{ color: 'var(--fg-muted)', fontSize: 12 }}>/</span>
                      <button
                        type="button"
                        onClick={() => void loadDir(sub)}
                        className="mob-pill mob-mono"
                        style={{ fontSize: 11.5, color: i === segments.length - 1 ? 'var(--accent)' : undefined }}
                      >
                        {seg}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            )}

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
              {filtered.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={async () => {
                    if (entry.isDir) {
                      await loadDir(entry.path);
                    } else {
                      const content = await core.sourceControl.readFile(workspaceId, entry.path);
                      setPreview({ path: entry.path, content });
                    }
                  }}
                  className="mob-card"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 9, padding: '10px 12px' }}
                >
                  {entry.isDir ? (
                    <FolderIcon size={16} color="var(--accent)" />
                  ) : (
                    <FileIcon size={16} color="var(--fg-muted)" />
                  )}
                  <span className="mob-mono" style={{ fontSize: 12.5, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {entry.name}{entry.isDir ? '/' : ''}
                  </span>
                </button>
              ))}
            </div>

            <BottomSearchBar value={query} onChange={setQuery} placeholder="Search files…" />
          </>
        )}
      </div>
    </div>
  );
};
