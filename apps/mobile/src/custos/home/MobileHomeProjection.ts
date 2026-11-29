/**
 * Mobile Home Host & Colleague Projection (inspired by Orca Mobile `src/home/`).
 */

import type { CalmBannerState } from '../rpc/StableLogicalRpcClient';

export interface PairedHostRecord {
  readonly hostId: string;
  readonly displayName: string;
  readonly transportKind: 'lan_direct' | 'e2ee_relay';
  readonly bannerState: CalmBannerState;
  readonly authorityEpoch: number;
  readonly needsYouCount: number;
  readonly upNextCount: number;
  readonly activeWorkbenches: readonly string[];
}

export function sortHostsByUrgency(hosts: readonly PairedHostRecord[]): PairedHostRecord[] {
  return [...hosts].sort((a, b) => {
    if (b.needsYouCount !== a.needsYouCount) return b.needsYouCount - a.needsYouCount;
    if (a.bannerState === 'connected' && b.bannerState !== 'connected') return -1;
    if (b.bannerState === 'connected' && a.bannerState !== 'connected') return 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function summarizeHomeUrgency(hosts: readonly PairedHostRecord[]): {
  totalNeedsYou: number;
  totalUpNext: number;
  onlineCount: number;
} {
  let totalNeedsYou = 0;
  let totalUpNext = 0;
  let onlineCount = 0;
  for (const h of hosts) {
    totalNeedsYou += h.needsYouCount;
    totalUpNext += h.upNextCount;
    if (h.bannerState === 'connected') onlineCount += 1;
  }
  return { totalNeedsYou, totalUpNext, onlineCount };
}

