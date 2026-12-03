import React, { useState } from 'react';
import type { SupervisionLogEntry, LogSeverity } from '@/types/workflow_telemetry';

interface StructuredLogStreamProps {
  logs: SupervisionLogEntry[];
}

export const StructuredLogStream: React.FC<StructuredLogStreamProps> = ({ logs }) => {
  const [filterLevel, setFilterLevel] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  const filtered = logs.filter((log) => {
    if (filterLevel !== 'all' && log.level !== filterLevel) return false;
    if (search && !log.message.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const levelColor = (level: LogSeverity) => {
    switch (level) {
      case 'fatal':
      case 'error':
        return 'text-task-failed bg-task-failed/15 border-task-failed/30';
      case 'warn':
        return 'text-task-blocked bg-task-blocked/15 border-task-blocked/30';
      case 'info':
        return 'text-task-done bg-task-done/15 border-task-done/30';
      case 'debug':
      case 'trace':
      default:
        return 'text-fg-muted bg-surface-2/60 border-border-subtle';
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col space-y-2 text-[11px]">
      <div className="flex items-center gap-2">
        <select
          value={filterLevel}
          onChange={(e) => setFilterLevel(e.target.value)}
          className="rounded border border-border-subtle bg-surface-2 px-2 py-1 font-mono text-[11px] text-fg-editor focus:outline-none"
        >
          <option value="all">All levels</option>
          <option value="error">Error / Fatal</option>
          <option value="warn">Warn</option>
          <option value="info">Info</option>
          <option value="debug">Debug / Trace</option>
        </select>
        <input
          type="text"
          placeholder="Filter log messages…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 rounded border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11px] text-fg-editor placeholder:text-fg-subtle focus:outline-none"
        />
        <span className="font-mono text-[10px] text-fg-subtle">{filtered.length} entries</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border-subtle bg-canvas-inset p-2 space-y-1 font-mono text-[11px]">
        {filtered.length === 0 ? (
          <p className="p-4 text-center text-fg-subtle">No matching log entries recorded.</p>
        ) : (
          filtered.map((log) => (
            <div
              key={log.id}
              className="flex items-start gap-2 rounded px-1.5 py-1 hover:bg-surface-2 transition"
            >
              <span className="shrink-0 text-fg-subtle">
                {new Date(log.timestamp_ms).toLocaleTimeString()}
              </span>
              <span
                className={`shrink-0 rounded px-1 py-0.5 text-[9px] uppercase font-semibold border ${levelColor(
                  log.level
                )}`}
              >
                {log.level}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-all leading-relaxed text-fg-editor">
                {log.message}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

