import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SPRING_TOAST, TRANSITION_DISMISS } from '@/lib/motion';

interface ToastProps {
  message: string | null;
}

export const Toast: React.FC<ToastProps> = ({ message }) => {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key={message}
          initial={{ opacity: 0, y: 8, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.96, transition: TRANSITION_DISMISS }}
          transition={SPRING_TOAST}
          className="fixed bottom-10 right-4 z-[var(--z-toast)] flex items-center gap-2 bg-surface-2 border border-border-default text-fg-editor text-xs px-3.5 py-2.5 rounded-xl shadow-2xl"
        >
          <div className="w-2 h-2 rounded-full workbench-accent-bg motion-safe:animate-pulse" />
          <span className="font-medium">{message}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
