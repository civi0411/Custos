import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { MobilePairingPane } from './MobilePairingPane';

export const DaemonPane: React.FC = () => {
  const [online, setOnline] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setOnline(await daemonClient.checkHealth());
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-sm font-semibold text-fg-editor">Gateway &amp; Mobile</h2>
        <p className="mt-1 text-xs text-fg-muted">
          Local API gateway status, coding agent CLI launchers, and mobile companion pairing.
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl border border-border-muted bg-surface-1 p-4">
        <div>
          <div className="text-xs font-semibold text-fg-editor">Local Service &amp; Gateway (/v1, /mcp)</div>
          <div role="status" className={`mt-1 text-xs ${online === true ? 'text-task-active' : online === false ? 'text-task-failed' : 'text-fg-muted'}`}>
            {online === null ? 'Checking…' : online ? 'Connected' : 'Unavailable'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void check()}
          disabled={checking}
          className="flex items-center gap-1.5 rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${checking ? 'animate-spin' : ''}`} />
          Check status
        </button>
      </div>

      <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-fg-editor">
          <Terminal className="size-3.5 text-fg-muted" />
          <span>Coding Agents &amp; Local Gateway</span>
        </div>
        <p className="text-[11px] text-fg-muted">
          Click any command to copy. Manage Bearer keys in Account → Access &amp; Grants.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(['claude', 'codex', 'opencode', 'hermes', 'pi', 'vscode'] as const).map((agent) => (
            <button
              key={agent}
              type="button"
              onClick={() => void navigator.clipboard?.writeText(`custos start ${agent} --exec`)}
              title={`Copy: custos start ${agent} --exec`}
              className="rounded-md border border-border-muted bg-canvas px-2 py-1 font-mono text-[10.5px] text-fg-editor hover:bg-surface-2 cursor-pointer"
            >
              custos start {agent} --exec
            </button>
          ))}
        </div>
      </div>

      <MobilePairingPane />
    </div>
  );
};
