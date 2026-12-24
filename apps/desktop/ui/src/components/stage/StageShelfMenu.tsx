import React, { useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, Search, Layers } from 'lucide-react';
import { stageRegistry } from '@/components/stage/StageRegistry';
import type { StageArtifact } from '@/types/stage';

interface StageShelfMenuProps {
  shelf: StageArtifact[];
  activeArtifactId?: string;
  activeTaskId?: string;
  activeSessionId?: string;
  loading?: boolean;
  error?: string | null;
  onSelect: (art: StageArtifact) => void;
  onRefresh: () => void;
}

export const StageShelfMenu: React.FC<StageShelfMenuProps> = ({
  shelf,
  activeArtifactId,
  activeTaskId,
  activeSessionId,
  loading,
  error,
  onSelect,
  onRefresh,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [sourceTab, setSourceTab] = useState<'all' | 'thread' | 'workspace' | 'blackboard'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? shelf.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.artifactId.toLowerCase().includes(q) ||
            (a.domain || '').toLowerCase().includes(q),
        )
      : shelf;
  }, [query, shelf]);

  const grouped = useMemo(() => {
    const inScope: StageArtifact[] = [];
    const workspaceLib: StageArtifact[] = [];
    const blackboard: StageArtifact[] = [];
    for (const item of filtered) {
      if (item.domain === 'blackboard') {
        blackboard.push(item);
      } else if ((activeTaskId && item.taskId === activeTaskId) || (activeSessionId && item.sessionId === activeSessionId)) {
        inScope.push(item);
      } else {
        workspaceLib.push(item);
      }
    }
    return { inScope, workspaceLib, blackboard };
  }, [activeSessionId, activeTaskId, filtered]);

  const showThread = sourceTab === 'all' || sourceTab === 'thread';
  const showWorkspace = sourceTab === 'all' || sourceTab === 'workspace';
  const showBlackboard = sourceTab === 'all' || sourceTab === 'blackboard';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-6 items-center gap-1 rounded border border-border-subtle bg-surface-2/80 px-2 text-[11px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer"
        title="Switch deliverable on Stage Shelf"
      >
        <Layers className="size-3 text-workbench-accent" />
        <span>Shelf</span>
        <span className="rounded bg-surface-0 px-1 font-mono text-[10px] text-fg-muted">{shelf.length}</span>
        <ChevronDown className="size-3 text-fg-muted" />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-lg border border-border-emphasis bg-surface-1 shadow-xl"
        >
          <div className="flex items-center gap-1.5 border-b border-border-subtle px-2.5 py-1.5">
            <Search className="size-3.5 text-fg-subtle shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter deliverables or domain…"
              className="w-full bg-transparent text-[11.5px] text-fg-editor outline-none placeholder:text-fg-subtle"
            />
            <button
              type="button"
              onClick={onRefresh}
              className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              title="Refresh shelf"
            >
              <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-1 border-b border-border-subtle px-2 py-1 text-[10px]">
            {(
              [
                ['all', 'All'],
                ['thread', 'This Thread'],
                ['workspace', 'Workspace/Study'],
                ['blackboard', 'Blackboard'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSourceTab(id);
                  if (id === 'blackboard') onRefresh();
                }}
                className={`rounded px-1.5 py-0.5 font-medium transition cursor-pointer ${
                  sourceTab === id
                    ? 'bg-workbench-accent/15 text-workbench-accent'
                    : 'text-fg-muted hover:bg-surface-2 hover:text-fg-editor'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && (
            <div role="status" className="border-b border-border-subtle px-2.5 py-2 text-[10.5px] text-task-blocked">
              {shelf.length > 0 ? error : 'Could not load deliverables. Refresh to retry.'}
            </div>
          )}

          <div className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 && loading ? (
              <div role="status" className="px-2.5 py-4 text-center text-[11px] text-fg-muted">
                Loading deliverables…
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-2.5 py-4 text-center text-[11px] text-fg-muted">
                No saved deliverables in scope yet.
              </div>
            ) : (
              <>
                {showThread && grouped.inScope.length > 0 && (
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    This Thread
                  </div>
                )}
                {showThread && grouped.inScope.map((item) => (
                  <ShelfRow
                    key={item.key}
                    item={item}
                    active={item.artifactId === activeArtifactId}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                  />
                ))}
                {showWorkspace && grouped.workspaceLib.length > 0 && (
                  <div className="mt-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Workspace / Study
                  </div>
                )}
                {showWorkspace && grouped.workspaceLib.map((item) => (
                  <ShelfRow
                    key={item.key}
                    item={item}
                    active={item.artifactId === activeArtifactId}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                  />
                ))}
                {showBlackboard && grouped.blackboard.length > 0 && (
                  <div className="mt-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                    Blackboard
                  </div>
                )}
                {showBlackboard && grouped.blackboard.map((item) => (
                  <ShelfRow
                    key={item.key}
                    item={item}
                    active={item.artifactId === activeArtifactId}
                    onClick={() => {
                      onSelect(item);
                      setOpen(false);
                    }}
                  />
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const ShelfRow: React.FC<{ item: StageArtifact; active: boolean; onClick: () => void }> = ({
  item,
  active,
  onClick,
}) => {
  const dom = stageRegistry.resolveDomain(item.domain);
  const badge = dom?.descriptor.badge?.(item) || item.domain || item.kind;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition cursor-pointer ${
        active ? 'bg-workbench-accent/15 text-fg-editor' : 'hover:bg-surface-2 text-fg-default'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-[11.5px] font-medium">{item.title}</div>
        <div className="flex items-center gap-1.5 text-[10px] text-fg-muted">
          <span className="font-mono uppercase">{badge}</span>
          <span>·</span>
          <span>v{item.version}</span>
          <span>·</span>
          <span>{item.author === 'human' ? 'Human' : 'Agent'}</span>
        </div>
      </div>
    </button>
  );
};
