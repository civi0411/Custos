import { useEffect, useMemo } from 'react';
import type { ConnectedAccount } from '@/types';
import { daemonClient } from '@/api/daemon_client';

export function useLocalAccountsPoll(
  connectedAccounts: ConnectedAccount[],
  setConnectedAccounts: React.Dispatch<React.SetStateAction<ConnectedAccount[]>>
) {
  const localAccountsKey = useMemo(() => {
    return connectedAccounts
      .filter(a => a.providerId === 'local' && a.endpointUrl && (a.endpointUrl?.includes(':11434') || a.defaultModel?.startsWith('ollama/') || a.supportedModels.some(m => m.startsWith('ollama/'))))
      .map(a => `${a.id}:${a.endpointUrl}`)
      .join('|');
  }, [connectedAccounts]);

  useEffect(() => {
    const accounts = connectedAccounts.filter(a => a.providerId === 'local' && a.endpointUrl && (a.endpointUrl?.includes(':11434') || a.defaultModel?.startsWith('ollama/') || a.supportedModels.some(m => m.startsWith('ollama/'))));
    if (!accounts.length) return;
    let cancelled = false;
    let probing = false;
    const check = async () => {
      if (probing || document.hidden) return;
      probing = true;
      try {
        await Promise.all(accounts.map(async account => {
          let updates: Partial<ConnectedAccount>;
          try {
            const result = await daemonClient.probeModels(account.endpointUrl!, 'ollama');
            updates = {
              status: 'active',
              statusLabel: 'Connected',
              badgeColor: 'var(--color-state-success)',
              catalogSource: 'live',
              catalogError: undefined,
              catalogFetchedAt: Date.now(),
              supportedModels: result.models.map(m => m.id),
              catalogModels: result.models.map((m, i) => ({
                id: m.id,
                label: m.name || m.id,
                provider_type: 'local',
                is_default: i === 0,
                efforts: [],
                supports_fast_mode: false,
                context_window: m.context_window,
              })),
            };
          } catch {
            updates = {
              status: 'offline',
              statusLabel: 'Ollama offline',
              badgeColor: 'var(--color-fg-muted)',
              catalogSource: account.catalogModels?.length ? 'cached' : 'unavailable',
              catalogError: 'Ollama is unavailable. Start Ollama, then retry. The selected model has not changed.',
            };
          }
          if (!cancelled) {
            setConnectedAccounts((previous) => {
              let changed = false;
              const next = previous.map((a) => {
                if (a.id !== account.id || a.endpointUrl !== account.endpointUrl) return a;
                const prevIds = (a.catalogModels || []).map((m) => m.id).join(',');
                const nextIds = (updates.catalogModels || a.catalogModels || []).map((m) => m.id).join(',');
                if (a.status === updates.status && a.statusLabel === updates.statusLabel && prevIds === nextIds) {
                  return a;
                }
                changed = true;
                return { ...a, ...updates };
              });
              return changed ? next : previous;
            });
          }
        }));
      } finally {
        probing = false;
      }
    };
    let lastCheckAt = Date.now();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        lastCheckAt = Date.now();
        void check();
      }
    }, 180_000);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastCheckAt >= 5_000) {
        lastCheckAt = Date.now();
        void check();
      }
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [localAccountsKey, setConnectedAccounts]);
}
