import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CircleHelp,
  X,
  Keyboard,
  Activity,
  ShieldCheck,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { formatKeyCombo } from '@/lib/utils';
import { CUSTOS_SHORTCUTS } from '@/lib/shortcuts';
import { SPRING_DIALOG, TRANSITION_DISMISS } from '@/lib/motion';

export interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  const [daemonInfo, setDaemonInfo] = useState<{ status: string; appVersion?: string; hostPlatform?: string } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    daemonClient
      .getHealthInfo()
      .then((res) => { if (active) setDaemonInfo(res); })
      .catch(() => { if (active) setDaemonInfo({ status: 'offline' }); });
    return () => { active = false; };
  }, [isOpen]);
  const shortcuts = CUSTOS_SHORTCUTS.map((s) => ({
    label: s.label,
    combo: formatKeyCombo(s.combo),
  }));

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Help and Shortcuts"
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
          className="relative flex flex-col"
        >
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-overlay-backdrop backdrop-blur-sm"
          />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 8, transition: TRANSITION_DISMISS }}
            transition={SPRING_DIALOG}
            className="relative flex flex-col h-[600px] w-full max-w-xl overflow-hidden rounded-2xl border border-border-default/60 bg-surface-1 text-editor-fg shadow-2xl z-10"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-border-default/40 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-xl bg-task-done/10 text-task-done">
                  <CircleHelp className="size-5" />
                </div>
                <h2 className="text-base font-semibold text-fg-editor tracking-tight">Help &amp; Keyboard Shortcuts</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor transition"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Keyboard Shortcuts Section */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-muted">
                  <Keyboard className="size-3.5" />
                  <span>Essential Keyboard Shortcuts</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {shortcuts.map((s) => (
                    <div
                      key={s.label}
                      className="flex items-center justify-between rounded-xl border border-border-default/40 bg-surface-1/60 px-3 py-2 text-xs"
                    >
                      <span className="text-fg-editor">{s.label}</span>
                      <kbd className="rounded border border-border-subtle bg-surface-2/60 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                        {s.combo}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>

              {/* App Status Section */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-fg-muted">
                  <Activity className="size-3.5" />
                  <span>Application Status</span>
                </div>
                <div className="rounded-xl border border-border-default/40 bg-surface-1/60 p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-fg-muted">Connection</span>
                    <span className="flex items-center gap-1 text-workbench-accent font-medium">
                      <ShieldCheck className="size-3.5" />
                      {daemonInfo ? (daemonInfo.status === 'offline' ? 'Offline' : 'Connected') : 'Connecting…'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-border-default/40 px-6 py-3 bg-surface-1 text-xs text-fg-muted">
              <span>Custos Desktop {daemonInfo?.appVersion ? `v${daemonInfo.appVersion}` : ''}</span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-surface-2 px-3 py-1 font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </motion.div>
        </div>
        </div>
      )}
    </AnimatePresence>
  );
};
