import React, { useState } from 'react';
import { GitCommitHorizontal, Rocket } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { shipCleanProjection } from '@/api/git_projection_client';

interface FilesCommitBarProps {
  changedCount: number;
  workspaceRoot?: string;
  onShowToast?: (msg: string) => void;
}

export const FilesCommitBar: React.FC<FilesCommitBarProps> = ({
  changedCount,
  workspaceRoot,
  onShowToast,
}) => {
  const { openInspectorTab } = useAppContext();
  const [shipping, setShipping] = useState(false);

  if (changedCount === 0) return null;

  const handleShip = async () => {
    if (!workspaceRoot || shipping) return;
    setShipping(true);
    try {
      const receipt = await shipCleanProjection({
        workspace_root: workspaceRoot,
        message: `Ship ${changedCount} verified file(s) via Custos`,
      });
      onShowToast?.(`Shipped clean commit ${receipt.commit_oid.slice(0, 7)}`);
    } catch (err) {
      onShowToast?.(`Ship failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setShipping(false);
    }
  };

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-3 py-1.5 text-xs">
      <span className="flex items-center gap-1.5 text-[11px] text-[var(--color-fg-muted)]">
        <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0" />
        <span>{changedCount} changed file(s)</span>
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => openInspectorTab('changes')}
          className="rounded border border-[var(--color-border-default)] px-2 py-1 text-[11px] text-[var(--color-fg-muted)] hover:text-[var(--color-fg-editor)] cursor-pointer"
        >
          Manual Stage
        </button>
        {workspaceRoot && (
          <button
            type="button"
            disabled={shipping}
            onClick={() => void handleShip()}
            className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Rocket className="h-3 w-3 shrink-0" />
            <span>{shipping ? 'Shipping…' : 'Ship to Git'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
