import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SPRING_DIALOG, TRANSITION_DISMISS } from '@/lib/motion';

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  ariaLabel: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Native `<dialog>.showModal()` wrapper providing WAI-ARIA focus trap,
 * inert background, Escape dismissal, and trigger focus restoration.
 */
export const ModalDialog: React.FC<ModalDialogProps> = ({
  isOpen,
  onClose,
  ariaLabel,
  className = 'w-full max-w-xl rounded-2xl border border-border-default bg-surface-1 text-editor-fg shadow-2xl',
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label={ariaLabel}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto bg-transparent p-4 backdrop:bg-overlay-backdrop backdrop:backdrop-blur-xs max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] open:flex open:items-center open:justify-center"
    >
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 6, transition: TRANSITION_DISMISS }}
            transition={SPRING_DIALOG}
            className={`flex flex-col overflow-hidden ${className}`}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </dialog>
  );
};
