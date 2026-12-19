import React from 'react';
import { ModalDialog } from './ModalDialog';
import { Button } from './Button';

export interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel,
}) => (
  <ModalDialog isOpen={isOpen} onClose={onCancel} ariaLabel={title} className="w-full max-w-md rounded-2xl border border-border-default bg-surface-1 text-editor-fg shadow-2xl">
    <div className="p-4 space-y-3">
      <h3 className="text-sm font-semibold text-fg-editor">{title}</h3>
      <p className="text-xs leading-relaxed text-fg-muted">{message}</p>
      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={danger ? 'danger' : 'primary'}
          size="sm"
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  </ModalDialog>
);

export interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface QueuedConfirm {
  opts: Omit<PendingConfirm, 'onConfirm'>;
  resolve: (accepted: boolean) => void;
}

const confirmListeners = new Set<(item: QueuedConfirm | null) => void>();

export function confirmDialog(opts: Omit<PendingConfirm, 'onConfirm'>): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const item: QueuedConfirm = { opts, resolve };
    if (confirmListeners.size === 0) {
      resolve(false);
      return;
    }
    for (const listener of confirmListeners) listener(item);
  });
}

export const ConfirmModalHost: React.FC = () => {
  const [active, setActive] = React.useState<QueuedConfirm | null>(null);
  React.useEffect(() => {
    const handler = (item: QueuedConfirm | null) => {
      setActive((prev) => {
        if (prev && prev !== item) prev.resolve(false);
        return item;
      });
    };
    confirmListeners.add(handler);
    return () => { confirmListeners.delete(handler); };
  }, []);
  if (!active) return null;
  const finish = (ok: boolean) => {
    const { resolve } = active;
    setActive(null);
    resolve(ok);
  };
  return (
    <ConfirmModal
      isOpen
      title={active.opts.title}
      message={active.opts.message}
      confirmLabel={active.opts.confirmLabel}
      cancelLabel={active.opts.cancelLabel}
      danger={active.opts.danger}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  );
};
