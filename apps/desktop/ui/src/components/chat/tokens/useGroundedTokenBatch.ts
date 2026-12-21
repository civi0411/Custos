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
    const missing = tokens.filter(
      (t) => !sessionTokenCache.has(tokenCacheKey(t.kind, t.id, t.key, t.version, t.line)),
    );
    if (missing.length === 0) return;
    let cancelled = false;
    const fetchMissing = async () => {
      try {
        for (let i = 0; i < missing.length; i += 32) {
          const chunk = missing.slice(i, i + 32);
          const res = await daemonClient.gateway.resolveEvidenceBatch({
            tokens: chunk,
            workspaceRoot: opts?.workspaceRoot,
          });
          if (cancelled) return;
          for (const item of res.results || []) {
            const orig = chunk.find((t) => t.kind === item.kind && (t.id === item.id || `${t.strategy || t.id}:${t.key || 'sharpe'}` === item.id));
            const k = tokenCacheKey(item.kind, orig?.id || item.id, orig?.key, orig?.version, orig?.line);
            sessionTokenCache.set(k, item as GroundedTokenSummary);
          }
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

  // Topic-filtered SSE refresh across all 6 token kinds
  useEffect(() => {
    if (!enabled || tokens.length === 0) return;
    return daemonClient.subscribeGlobalEvents((ev) => {
      let targetKinds: GroundedTokenKind[] | null = null;
      if (ev.type === 'run_updated' || (ev.type === 'domain_data_updated' && ['experiment_signal_folded', 'experiments', 'research'].includes(ev.topic))) {
        targetKinds = ['run', 'claim', 'entity'];
      } else if (ev.type === 'blackboard_updated' || (ev.type === 'domain_data_updated' && ['stage', 'artifacts'].includes(ev.topic))) {
        targetKinds = ['artifact', 'entity'];
      } else if (ev.type === 'domain_data_updated' && ev.topic === 'workspace_mutated') {
        targetKinds = ['file'];
      } else if (ev.type === 'domain_data_updated' && ev.workbench_id === 'quant') {
        targetKinds = ['metric', 'entity'];
      }
      if (!targetKinds) return;
      const subset = tokens.filter((t) => targetKinds.includes(t.kind));
      if (subset.length === 0) return;
      void daemonClient.gateway
        .resolveEvidenceBatch({ tokens: subset.slice(0, 32), workspaceRoot: opts?.workspaceRoot })
        .then((res) => {
          for (const item of res.results || []) {
            const orig = subset.find((t) => t.kind === item.kind && (t.id === item.id || `${t.strategy || t.id}:${t.key || 'sharpe'}` === item.id));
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
