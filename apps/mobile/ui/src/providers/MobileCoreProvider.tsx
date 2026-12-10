import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getCustosPalette,
  getMobileCore,
  type ConnectionState,
  type CustosPalette,
  type HostRecord,
  type MobileCoreContainer,
  type MobileWorkbenchId,
  type MobileWorkbenchPackageState,
  type ThemeMode,
} from '@mobile-core/index';

const DEFAULT_WORKBENCH_STATES: Record<MobileWorkbenchId, MobileWorkbenchPackageState> = {
  copilot: 'builtin',
  coding: 'not_installed',
  research: 'not_installed',
  quant: 'not_installed',
};

interface MobileAppContextValue {
  core: MobileCoreContainer;
  theme: ThemeMode;
  palette: CustosPalette;
  toggleTheme: () => void;
  hosts: HostRecord[];
  activeHost: HostRecord | null;
  connectionState: ConnectionState;
  booting: boolean;
  liveTick: number;
  toast: string | null;
  showToast: (msg: string) => void;
  workbenchStates: Record<MobileWorkbenchId, MobileWorkbenchPackageState>;
  isWorkbenchEnabled: (wb: MobileWorkbenchId) => boolean;
  refreshHosts: () => Promise<void>;
  connectLocal: (endpoint?: string) => Promise<void>;
  pairWithUri: (uri: string, deviceName?: string) => Promise<void>;
  pairWithTicket: (endpoint: string, ticket: string, deviceName?: string) => Promise<void>;
  switchHost: (hostId: string) => Promise<void>;
  forgetHost: (hostId: string) => Promise<void>;
  reconnect: () => Promise<void>;
  bumpLiveTick: () => void;
}

const MobileCoreContext = createContext<MobileAppContextValue | null>(null);

interface AutoPairTarget {
  endpoint: string;
  ticket: string;
  publicKeyHex?: string;
}

export function resolveAutoPairTarget(
  search: string,
  origin: string,
  hash = '',
): AutoPairTarget | null {
  const searchParams = new URLSearchParams(search);
  const hashQuery = hash.replace(/^#\/?\??/, '');
  const hashParams = new URLSearchParams(hashQuery.includes('=') ? hashQuery : '');
  const getParam = (key: string) =>
    (searchParams.get(key) || hashParams.get(key) || '').trim();

  const rawPair = getParam('pair') || getParam('ticket');
  if (!rawPair) return null;

  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  const originIsLan =
    /^https?:\/\//i.test(cleanOrigin) &&
    !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(cleanOrigin);
  const originIsLoopback = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(cleanOrigin);
  const pickEndpoint = (candidate: string): string => {
    const clean = candidate.trim().replace(/\/+$/, '');
    if (!clean) return cleanOrigin;
    if (originIsLan && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(clean)) {
      return cleanOrigin;
    }
    if (originIsLoopback && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(clean)) {
      try {
        const originUrl = new URL(cleanOrigin);
        if (originUrl.port && originUrl.port !== '1421' && originUrl.port !== '5173') {
          return cleanOrigin;
        }
      } catch {
        // Fall back to candidate
      }
    }
    return clean;
  };

  if (/^custos:\/\/pair/i.test(rawPair)) {
    try {
      const normalized = rawPair.replace(/^custos:\/\//i, 'https://custos.local/');
      const parsed = new URL(normalized);
      const ticket = (parsed.searchParams.get('ticket') || '').trim();
      const lan = parsed.searchParams.get('lan') || parsed.searchParams.get('endpoint') || '';
      const pk = (parsed.searchParams.get('pk') || '').trim() || undefined;
      const endpoint = pickEndpoint(lan);
      return ticket && endpoint ? { endpoint, ticket, publicKeyHex: pk } : null;
    } catch {
      return null;
    }
  }

  if (/^https?:\/\//i.test(rawPair)) {
    try {
      const parsed = new URL(rawPair);
      const nested = resolveAutoPairTarget(parsed.search, parsed.origin, parsed.hash);
      if (nested) {
        return {
          endpoint: pickEndpoint(nested.endpoint),
          ticket: nested.ticket,
          publicKeyHex: nested.publicKeyHex,
        };
      }
    } catch {
      return null;
    }
  }

  const explicitLan = getParam('lan') || getParam('endpoint');
  const endpoint = pickEndpoint(explicitLan);
  const pk = getParam('pk') || undefined;
  return endpoint ? { endpoint, ticket: rawPair, publicKeyHex: pk } : null;
}

let inflightAutoPair: Promise<boolean> | null = null;

export const MobileCoreProvider: React.FC<{
  coreInstance?: MobileCoreContainer;
  children: React.ReactNode;
}> = ({ coreInstance, children }) => {
  const core = useMemo(() => coreInstance ?? getMobileCore(), [coreInstance]);
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [hosts, setHosts] = useState<HostRecord[]>([]);
  const [activeHost, setActiveHost] = useState<HostRecord | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [booting, setBooting] = useState(true);
  const [liveTick, setLiveTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [workbenchStates, setWorkbenchStates] =
    useState<Record<MobileWorkbenchId, MobileWorkbenchPackageState>>(DEFAULT_WORKBENCH_STATES);

  const isWorkbenchEnabled = useCallback(
    (wb: MobileWorkbenchId) =>
      wb === 'copilot' || workbenchStates[wb] === 'builtin' || workbenchStates[wb] === 'active',
    [workbenchStates],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const applyThemeDom = useCallback((mode: ThemeMode) => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', mode);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', mode === 'light' ? '#faf9f6' : '#171716');
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyThemeDom(next);
      void core.vault.setTheme(next);
      return next;
    });
  }, [applyThemeDom, core.vault]);

  const refreshHosts = useCallback(async () => {
    const [list, active] = await Promise.all([
      core.pairing.listHosts(),
      core.pairing.getActiveHost(),
    ]);
    setHosts(list);
    setActiveHost(active);
  }, [core.pairing]);

  useEffect(() => {
    const unsubState = core.transport.onStateChange(setConnectionState);
    let active = true;

    let pairTarget: AutoPairTarget | null = null;
    if (typeof window !== 'undefined' && (window.location.search || window.location.hash)) {
      pairTarget = resolveAutoPairTarget(
        window.location.search,
        window.location.origin,
        window.location.hash,
      );
      if (pairTarget) {
        const cleanHash = /(?:^|[?#&])(pair|ticket)=/i.test(window.location.hash)
          ? ''
          : window.location.hash;
        window.history.replaceState({}, '', window.location.pathname + cleanHash);
      }
    }

    (async () => {
      try {
        const savedTheme = await core.vault.getTheme();
        if (active) {
          setTheme(savedTheme);
          applyThemeDom(savedTheme);
        }

        if (pairTarget) {
          inflightAutoPair = (async () => {
            await core.pairing.pairWithTicket({
              endpoint: pairTarget.endpoint,
              ticket: pairTarget.ticket,
              publicKeyHex: pairTarget.publicKeyHex,
            });
            return true;
          })().finally(() => {
            inflightAutoPair = null;
          });
        }

        if (inflightAutoPair) {
          try {
            const paired = await inflightAutoPair;
            if (!active) return;
            if (paired) {
              await refreshHosts();
              setLiveTick((n) => n + 1);
              showToast('Paired with Desktop!');
              return;
            }
          } catch (err) {
            if (active) {
              showToast(err instanceof Error ? err.message : 'Pairing link expired or invalid');
            }
          }
        }

        const tryAutoConnectLocal = async () => {
          if (
            typeof window === 'undefined' ||
            (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')
          ) {
            return false;
          }
          const port = window.location.port;
          if (port && port !== '1421' && port !== '5173') {
            try {
              await core.pairing.connectLocalComputer(window.location.origin);
              await refreshHosts();
              return true;
            } catch {
              // Fall back to default daemon port 3000
            }
          }
          try {
            await core.pairing.connectLocalComputer('http://127.0.0.1:3000');
            await refreshHosts();
            return true;
          } catch {
            return false;
          }
        };

        if (!active) return;
        const existing = await core.pairing.getActiveHost();
        if (existing) {
          core.transport.configure(existing.endpoint, existing.deviceToken);
          await refreshHosts();
          try {
            await core.pairing.reconnectActiveHost();
          } catch {
            // If a previously saved local/ephemeral LAN endpoint is dead, auto-recover to live local daemon.
            await tryAutoConnectLocal();
          }
        } else {
          await tryAutoConnectLocal();
        }
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
      unsubState();
    };
  }, [applyThemeDom, core, refreshHosts, showToast]);

  useEffect(() => {
    if (!activeHost) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const unsub = core.transport.subscribeGlobal(() => {
      if (debounce) return;
      debounce = setTimeout(() => {
        debounce = null;
        setLiveTick((n) => n + 1);
      }, 450);
    });
    return () => {
      if (debounce) clearTimeout(debounce);
      unsub();
    };
  }, [activeHost, core.transport]);

  const connectLocal = useCallback(
    async (endpoint = 'http://127.0.0.1:3000') => {
      await core.pairing.connectLocalComputer(endpoint);
      await refreshHosts();
      setLiveTick((n) => n + 1);
      showToast('Connected to This Computer');
    },
    [core.pairing, refreshHosts, showToast],
  );

  const pairWithUri = useCallback(
    async (uri: string, deviceName?: string) => {
      const host = await core.pairing.pairWithUri(uri, deviceName);
      await refreshHosts();
      setLiveTick((n) => n + 1);
      showToast(`Paired with ${host.name}`);
    },
    [core.pairing, refreshHosts, showToast],
  );

  const pairWithTicket = useCallback(
    async (endpoint: string, ticket: string, deviceName?: string) => {
      const host = await core.pairing.pairWithTicket({ endpoint, ticket, deviceName });
      await refreshHosts();
      setLiveTick((n) => n + 1);
      showToast(`Paired with ${host.name}`);
    },
    [core.pairing, refreshHosts, showToast],
  );

  const switchHost = useCallback(
    async (hostId: string) => {
      const host = await core.pairing.activateHost(hostId);
      await refreshHosts();
      if (host) {
        setLiveTick((n) => n + 1);
        showToast(`Switched to ${host.name}`);
      }
    },
    [core.pairing, refreshHosts, showToast],
  );

  const forgetHost = useCallback(
    async (hostId: string) => {
      await core.pairing.forgetHost(hostId);
      await refreshHosts();
      setLiveTick((n) => n + 1);
      showToast('Removed paired computer');
    },
    [core.pairing, refreshHosts, showToast],
  );

  const reconnect = useCallback(async () => {
    const ok = await core.pairing.reconnectActiveHost();
    if (ok) {
      setLiveTick((n) => n + 1);
      showToast('Connection refreshed');
    }
  }, [core.pairing, showToast]);

  useEffect(() => {
    if (!activeHost) {
      setWorkbenchStates(DEFAULT_WORKBENCH_STATES);
      return;
    }
    let cancelled = false;
    void core.setupSettings
      .getWorkbenchStates()
      .then((next) => {
        if (!cancelled) setWorkbenchStates(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeHost, core.setupSettings, liveTick]);

  const bumpLiveTick = useCallback(() => setLiveTick((n) => n + 1), []);
  const palette = useMemo(() => getCustosPalette(theme), [theme]);

  const value = useMemo<MobileAppContextValue>(
    () => ({
      core,
      theme,
      palette,
      toggleTheme,
      hosts,
      activeHost,
      connectionState,
      booting,
      liveTick,
      toast,
      showToast,
      workbenchStates,
      isWorkbenchEnabled,
      refreshHosts,
      connectLocal,
      pairWithUri,
      pairWithTicket,
      switchHost,
      forgetHost,
      reconnect,
      bumpLiveTick,
    }),
    [
      core,
      theme,
      palette,
      toggleTheme,
      hosts,
      activeHost,
      connectionState,
      booting,
      liveTick,
      toast,
      showToast,
      workbenchStates,
      isWorkbenchEnabled,
      refreshHosts,
      connectLocal,
      pairWithUri,
      pairWithTicket,
      switchHost,
      forgetHost,
      reconnect,
      bumpLiveTick,
    ],
  );

  return <MobileCoreContext.Provider value={value}>{children}</MobileCoreContext.Provider>;
};

export function useMobileCore(): MobileAppContextValue {
  const ctx = useContext(MobileCoreContext);
  if (!ctx) throw new Error('useMobileCore must be used inside MobileCoreProvider');
  return ctx;
}
