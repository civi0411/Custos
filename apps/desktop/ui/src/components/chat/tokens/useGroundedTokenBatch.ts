import { useEffect, useMemo, useState } from 'react';
import { daemonClient } from '@/api/daemon_client';
import {
  extractGroundedTokensFromMarkdown,
  stableTokenSignature,
  type GroundedTokenKind,
} from './remarkGroundedTokens';
import type { GroundedTokenSummary } from './GroundedTokenRegistry';

const sessionTokenCache = new Map<string, GroundedTokenSummary>();

export function tokenCacheKey(kind: string, id: string, key?: string, version?: number, line?: number): string {
  return `${kind}:${id}:${key || ''}:${version || ''}:${line || ''}`;
}

export function useGroundedTokenBatch(
  markdown: string,
  opts?: { workspaceRoot?: string; enabled?: boolean },
): Record<string, GroundedTokenSummary> {
  const enabled = opts?.enabled ?? true;
  const tokens = useMemo(
    () => (enabled ? extractGroundedTokensFromMarkdown(markdown) : []),
    [markdown, enabled],
  );
  const sig = useMemo(() => stableTokenSignature(tokens), [tokens]);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    if (!enabled || tokens.length === 0 || !sig) return;
    let cancelled = false;
    const fetchMissing = async () => {
      try {
        const res = await daemonClient.gateway.resolveEvidenceBatch({
          tokens: tokens.slice(0, 32),
          workspaceRoot: opts?.workspaceRoot,
        });
        if (cancelled) return;
        for (const item of res.results || []) {
          const orig = tokens.find((t) => t.kind === item.kind && (t.id === item.id || `${t.strategy || t.id}:${t.key || 'sharpe'}` === item.id));
          const k = tokenCacheKey(item.kind, orig?.id || item.id, orig?.key, orig?.version, orig?.line);
          sessionTokenCache.set(k, item as GroundedTokenSummary);
        }
        setRev((r) => r + 1);
      } catch {
        // Offline or daemon booting: keep graceful unverified UI
      }
    };
    void fetchMissing();
    return () => {
      cancelled = true;
    };
  }, [enabled, sig, opts?.workspaceRoot]);

  // Topic-filtered SSE refresh (never re-fetch static claims/metrics on run ticks)
  useEffect(() => {
    if (!enabled || tokens.length === 0) return;
    return daemonClient.subscribeGlobalEvents((ev) => {
      let targetKind: GroundedTokenKind | null = null;
      if (ev.type === 'run_updated' || (ev.type === 'domain_data_updated' && ['experiment_signal_folded', 'experiments', 'research'].includes(ev.topic))) {
        targetKind = 'run';
      } else if (ev.type === 'blackboard_updated' || (ev.type === 'domain_data_updated' && ['stage', 'artifacts'].includes(ev.topic))) {
        targetKind = 'artifact';
      } else if (ev.type === 'domain_data_updated' && ev.topic === 'workspace_mutated') {
        targetKind = 'file';
      }
      if (!targetKind) return;
      const subset = tokens.filter((t) => t.kind === targetKind);
      if (subset.length === 0) return;
      void daemonClient.gateway
        .resolveEvidenceBatch({ tokens: subset.slice(0, 32), workspaceRoot: opts?.workspaceRoot })
        .then((res) => {
          for (const item of res.results || []) {
            const orig = subset.find((t) => t.id === item.id);
            sessionTokenCache.set(tokenCacheKey(item.kind, orig?.id || item.id, orig?.key, orig?.version, orig?.line), item as GroundedTokenSummary);
          }
          setRev((r) => r + 1);
        })
        .catch(() => {});
    });
  }, [enabled, sig, opts?.workspaceRoot]);

  return useMemo(() => {
    const map: Record<string, GroundedTokenSummary> = {};
    for (const t of tokens) {
      const k = tokenCacheKey(t.kind, t.id, t.key, t.version, t.line);
      const hit = sessionTokenCache.get(k);
      if (hit) map[k] = hit;
    }
    return map;
  }, [sig, rev]);
}
