import { useEffect } from 'react';
import { daemonClient } from '@/api/daemon_client';

export function useDaemonReconnect(savedWorkError: string | null, retrySavedWork: () => void): void {
  useEffect(() => {
    if (!savedWorkError) return;
    let cancelled = false;
    let attempts = 0;
    const timer = window.setInterval(async () => {
      if (cancelled || document.hidden || attempts >= 20) return;
      attempts += 1;
      const online = await daemonClient.checkHealth().catch(() => false);
      if (online && !cancelled) {
        retrySavedWork();
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [savedWorkError, retrySavedWork]);
}
