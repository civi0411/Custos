import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { MobilePairingPane } from './MobilePairingPane';

export const DaemonPane: React.FC = () => {
  const [online, setOnline] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useCallback(async () => {
    setChecking(true);
    try { setOnline(await daemonClient.checkHealth()); }
    finally { setChecking(false); }
  }, []);
  useEffect(() => { void check(); }, [check]);

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-fg-editor">Connection &amp; Sync</h2>
        <p className="mt-1 text-xs text-fg-muted">Status of your local workspace service and paired companion devices.</p>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-xl border border-border-default bg-surface-1 p-4">
        <div>
          <div className="text-xs font-medium text-fg-editor">Local Service</div>
          <div role="status" className={`mt-1 text-xs ${online === true ? 'text-task-active' : online === false ? 'text-task-failed' : 'text-fg-muted'}`}>
            {online === null ? 'Checking…' : online ? 'Connected' : 'Unavailable'}
          </div>
        </div>
        <button type="button" onClick={() => void check()} disabled={checking} className="flex items-center gap-2 rounded-lg border border-border-default px-3 py-1.5 text-xs text-fg-editor hover:bg-surface-2 disabled:opacity-50 cursor-pointer">
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          Check status
        </button>
      </div>
      <MobilePairingPane />
    </div>
  );
};
