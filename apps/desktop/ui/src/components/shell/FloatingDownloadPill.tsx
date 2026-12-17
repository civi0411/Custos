import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { SPRING_POP, TRANSITION_DISMISS } from '@/lib/motion';

import { emitAppEvent } from '@/lib/appEvents';
interface ActiveDl {
  download_id: string;
  file_name: string;
  bytes_downloaded: number;
  total_bytes?: number | null;
  status: string;
}

const fmtMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(0)} MB`;

export const FloatingDownloadPill: React.FC = () => {
  const [downloads, setDownloads] = useState<ActiveDl[]>([]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const activeList = downloads.filter((d) => d.status === 'downloading' || d.status === 'queued');
  const active = activeList[0] ?? null;

  useEffect(() => {
    let mounted = true;
    const poll = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      daemonClient
        .listHfDownloads()
        .then((res) => {
          if (mounted) setDownloads((res.downloads || []) as ActiveDl[]);
        })
        .catch(() => {});
    };
    window.addEventListener('custos:hf-download-updated', poll);
    poll();
    const timer = active ? window.setInterval(poll, 1500) : null;
    return () => {
      mounted = false;
      window.removeEventListener('custos:hf-download-updated', poll);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [Boolean(active)]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!active) return null;
  const pct =
    active.total_bytes && active.total_bytes > 0
      ? Math.min(100, Math.round((active.bytes_downloaded / active.total_bytes) * 100))
      : null;

  return (
    <div ref={rootRef} className="relative hidden md:inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 border border-task-active/35 bg-task-active/10 text-[10px] font-mono text-task-active tabular-nums hover:bg-task-active/20 transition cursor-pointer"
        title={`Downloading ${active.file_name} (click to manage)`}
      >
        <Download className="size-2.5 motion-safe:animate-pulse" />
        <span className="truncate max-w-[110px]">
          {activeList.length > 1 ? `${activeList.length} GGUFs` : active.file_name}
        </span>
        {pct !== null && <span>{pct}%</span>}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: SPRING_POP }}
            exit={{ opacity: 0, scale: 0.96, y: 4, transition: TRANSITION_DISMISS }}
            className="fixed bottom-8 left-4 z-[95] w-72 rounded-xl border border-border-default bg-surface-1 p-2.5 shadow-2xl space-y-2 text-[11px] font-mono"
          >
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-fg-muted">
            <span>GGUF Downloads ({activeList.length})</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close downloads popup" className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg-editor cursor-pointer">
              <X className="size-3" />
            </button>
          </div>
          {activeList.map((dl) => {
            const p = dl.total_bytes && dl.total_bytes > 0 ? Math.min(100, Math.round((dl.bytes_downloaded / dl.total_bytes) * 100)) : null;
            return (
              <div key={dl.download_id} className="rounded-lg border border-border-subtle bg-surface-0 p-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-fg-editor">{dl.file_name}</span>
                  <button
                    type="button"
                    onClick={() => void daemonClient.cancelHfDownload(dl.download_id).then(() => emitAppEvent('custos:hf-download-updated'))}
                    className="inline-flex size-6 items-center justify-center rounded text-fg-subtle hover:text-task-failed cursor-pointer shrink-0"
                    title="Cancel download"
                    aria-label={`Cancel download ${dl.file_name}`}
                  >
                    <X className="size-3" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px] text-fg-muted">
                  <span>{fmtMb(dl.bytes_downloaded)}{dl.total_bytes ? ` / ${fmtMb(dl.total_bytes)}` : ''}</span>
                  <span>{p !== null ? `${p}%` : dl.status}</span>
                </div>
                {p !== null && (
                  <div className="h-1 rounded-full bg-surface-2 overflow-hidden">
                    <div className="h-full bg-task-active transition-all" style={{ width: `${p}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
