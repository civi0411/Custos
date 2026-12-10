import React, { useMemo, useState } from 'react';
import { BarChart3, CheckSquare, ExternalLink, FileDiff, Loader2, Square, Table as TableIcon } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { TabularDataViewer } from '@/components/viewer/TabularDataViewer';
import { StructuredDataViewer } from '@/components/viewer/StructuredDataViewer';
import type {
  ChecklistItem,
  IntelligenceCallbacks,
  UiSurfaceEnvelope,
  UiSurfacePayload,
} from '@/architecture/chatIntelligenceRegistry';
import { McpAppSandboxFrame } from './McpAppSandboxFrame';

function toCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const ChecklistWidget: React.FC<{
  title: string;
  items: ChecklistItem[];
  actionLabel?: string;
  onSendAnswer?: (answer: string) => void;
}> = ({ title, items, actionLabel, onSendAnswer }) => {
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    items.forEach((item) => {
      init[item.id] = Boolean(item.checked);
    });
    return init;
  });

  const toggle = (id: string) => setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  const selectedLabels = items.filter((item) => checked[item.id]).map((item) => item.label);

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-1/70 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-fg-editor">{title}</span>
        <span className="font-mono text-[10px] text-fg-subtle tabular-nums">
          {selectedLabels.length}/{items.length}
        </span>
      </div>
      <div className="space-y-1">
        {items.map((item) => {
          const isChecked = Boolean(checked[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => toggle(item.id)}
              className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left hover:bg-surface-2 transition cursor-pointer"
            >
              {isChecked ? (
                <CheckSquare className="mt-0.5 size-3.5 shrink-0 text-workbench-accent" />
              ) : (
                <Square className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
              )}
              <div className="min-w-0 flex-1">
                <div className={isChecked ? 'text-fg-muted line-through' : 'text-fg-editor'}>{item.label}</div>
                {item.detail && <div className="text-[10.5px] text-fg-subtle">{item.detail}</div>}
              </div>
            </button>
          );
        })}
      </div>
      {actionLabel && onSendAnswer && (
        <button
          type="button"
          onClick={() =>
            onSendAnswer(
              selectedLabels.length > 0
                ? `${actionLabel}: ${selectedLabels.join(', ')}`
                : `${actionLabel} (none selected)`,
            )
          }
          className="rounded-md bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 transition cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

const NativeSvgChartWidget: React.FC<{
  title: string;
  chartKind: 'bar' | 'line' | 'area';
  labels: string[];
  series: Array<{ name: string; values: number[]; color?: string }>;
}> = ({ title, chartKind, labels, series }) => {
  const allValues = series.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
  const minVal = allValues.length > 0 ? Math.min(0, ...allValues) : 0;
  const maxVal = allValues.length > 0 ? Math.max(...allValues) : 1;
  const span = maxVal - minVal || 1;
  const palette = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6'];
  const w = 480;
  const h = 150;
  const padX = 16;
  const padY = 14;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-1/70 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg-editor">
          <BarChart3 className="size-3.5 text-workbench-accent" />
          {title}
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-fg-muted">
          {series.map((s, idx) => (
            <span key={s.name} className="inline-flex items-center gap-1">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: s.color || palette[idx % palette.length] }}
              />
              {s.name}
            </span>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full overflow-visible">
        <line x1={padX} y1={h - padY} x2={w - padX} y2={h - padY} stroke="currentColor" className="text-border-subtle" />
        {chartKind === 'bar'
          ? series.map((s, sIdx) => {
              const count = Math.max(1, s.values.length);
              const groupW = plotW / count;
              const barW = Math.max(4, (groupW * 0.72) / Math.max(1, series.length));
              const fill = s.color || palette[sIdx % palette.length];
              return s.values.map((v, i) => {
                const norm = Math.max(0, (v - minVal) / span);
                const bh = norm * plotH;
                const x = padX + i * groupW + groupW * 0.14 + sIdx * barW;
                const y = h - padY - bh;
                return (
                  <rect key={`${s.name}-${i}`} x={x} y={y} width={barW - 1} height={bh} rx={2} fill={fill} opacity={0.85}>
                    <title>{`${labels[i] ?? i}: ${s.name} = ${v}`}</title>
                  </rect>
                );
              });
            })
          : series.map((s, sIdx) => {
              const count = Math.max(1, s.values.length - 1);
              const stroke = s.color || palette[sIdx % palette.length];
              const points = s.values
                .map((v, i) => {
                  const x = padX + (i / count) * plotW;
                  const y = h - padY - ((v - minVal) / span) * plotH;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <g key={s.name}>
                  {chartKind === 'area' && points && (
                    <polygon
                      points={`${padX},${h - padY} ${points} ${w - padX},${h - padY}`}
                      fill={stroke}
                      opacity={0.14}
                    />
                  )}
                  <polyline fill="none" stroke={stroke} strokeWidth={2} points={points} />
                </g>
              );
            })}
      </svg>
      {labels.length > 0 && (
        <div className="flex justify-between px-2 font-mono text-[9.5px] text-fg-subtle">
          <span>{labels[0]}</span>
          {labels.length > 2 && <span>{labels[Math.floor(labels.length / 2)]}</span>}
          {labels.length > 1 && <span>{labels[labels.length - 1]}</span>}
        </div>
      )}
    </div>
  );
};

const ArtifactHydrationWidget: React.FC<{
  artifactId: string;
  title: string;
  mime: string;
  preview?: string;
  callbacks: IntelligenceCallbacks;
}> = ({ artifactId, title, mime, preview, callbacks }) => {
  const [hydrated, setHydrated] = useState<UiSurfaceEnvelope | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await daemonClient.shared.getArtifactById(artifactId);
      const raw = res?.content ?? res?.data ?? res;
      let parsed: any = raw;
      if (typeof raw === 'string') {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = raw;
        }
      }
      if (parsed && typeof parsed === 'object' && parsed.payload?.surface_type) {
        setHydrated(parsed as UiSurfaceEnvelope);
      } else {
        setHydrated({
          id: artifactId,
          source: 'tool_deterministic',
          title,
          taint: 'untrusted_data',
          payload: { surface_type: 'json_tree', title, data: parsed },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  if (hydrated) return <UiSurfaceWidget surface={hydrated} callbacks={callbacks} />;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-1/70 px-3 py-2.5 text-xs space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-medium text-fg-editor">{title}</span>
        <button
          type="button"
          disabled={loading}
          onClick={() => { void load(); }}
          className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10.5px] text-fg-editor hover:bg-surface-3 cursor-pointer"
        >
          {loading && <Loader2 className="size-3 animate-spin" />}
          <span>Load full artifact</span>
        </button>
      </div>
      <div className="font-mono text-[10px] text-fg-subtle">{mime} · {artifactId}</div>
      {preview && <p className="line-clamp-2 text-[11px] text-fg-muted">{preview}</p>}
      {error && <p className="text-[11px] text-task-blocked">{error}</p>}
    </div>
  );
};

const DataTableWidget: React.FC<{
  title: string;
  columns: string[];
  rows: unknown[][];
}> = ({ title, columns, rows }) => {
  const csv = useMemo(() => {
    const header = columns.map(toCsvCell).join(',');
    const body = rows.map((r) => r.map(toCsvCell).join(',')).join('\n');
    return body ? `${header}\n${body}` : header;
  }, [columns, rows]);
  return (
    <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-1/70">
      <div className="flex items-center gap-1.5 border-b border-border-subtle/70 px-3 py-1.5 text-[11px] font-semibold text-fg-editor">
        <TableIcon className="size-3.5 text-workbench-accent" />
        <span className="truncate">{title}</span>
        <span className="ml-auto font-mono text-[10px] font-normal text-fg-subtle tabular-nums">
          {rows.length} rows
        </span>
      </div>
      <div className="max-h-72 overflow-hidden">
        <TabularDataViewer content={csv} isReadOnly className="max-h-72" />
      </div>
    </div>
  );
};

const UiSurfaceBody: React.FC<{ surface: UiSurfaceEnvelope; callbacks: IntelligenceCallbacks }> = ({
  surface,
  callbacks,
}) => {
  const p: UiSurfacePayload = surface.payload;

  switch (p.surface_type) {
    case 'data_table':
      return <DataTableWidget title={p.title || surface.title} columns={p.columns} rows={p.rows} />;

    case 'metric_grid':
      return (
        <div className="rounded-xl border border-border-subtle bg-surface-1/70 p-3 space-y-2">
          {(p.title || surface.title) && (
            <div className="text-[11.5px] font-semibold text-fg-editor">{p.title || surface.title}</div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {p.items.map((m, idx) => (
              <div key={`${m.label}-${idx}`} className="rounded-lg border border-border-subtle/70 bg-surface-0/80 px-2.5 py-2">
                <div className="truncate text-[10px] text-fg-subtle">{m.label}</div>
                <div className="mt-0.5 truncate font-mono text-[13.5px] font-semibold text-fg-editor tabular-nums">
                  {m.value}
                </div>
                {m.delta && (
                  <div
                    className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                      m.tone === 'positive'
                        ? 'text-task-active'
                        : m.tone === 'negative'
                          ? 'text-task-failed'
                          : m.tone === 'warning'
                            ? 'text-task-blocked'
                            : 'text-fg-muted'
                    }`}
                  >
                    {m.delta}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      );

    case 'checklist':
      return (
        <ChecklistWidget
          title={p.title || surface.title}
          items={p.items}
          actionLabel={p.action_label}
          onSendAnswer={callbacks.onSendAnswer}
        />
      );

    case 'chart':
      return (
        <NativeSvgChartWidget
          title={p.title || surface.title}
          chartKind={p.chart_kind}
          labels={p.labels}
          series={p.series}
        />
      );

    case 'code_diff': {
      const baseName = p.path.split('/').pop() || p.path;
      return (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-0 font-mono text-[11.5px]">
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-1 px-3 py-1.5 text-[11px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-fg-editor">
              <FileDiff className="size-3.5 shrink-0 text-task-blocked" />
              <span className="truncate">{p.path}</span>
              {typeof p.additions === 'number' && <span className="text-task-active">+{p.additions}</span>}
              {typeof p.deletions === 'number' && <span className="text-task-failed">-{p.deletions}</span>}
            </span>
            {callbacks.onOpenTab && (
              <button
                type="button"
                onClick={() => callbacks.onOpenTab?.('files', `custos://diff?path=${encodeURIComponent(p.path)}`, baseName)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              >
                <ExternalLink className="size-3" /> Open
              </button>
            )}
          </div>
          <pre className="max-h-60 overflow-auto p-2.5 leading-relaxed">
            {p.unified_diff.split('\n').slice(0, 80).map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith('+')
                    ? 'bg-task-active/10 text-task-active'
                    : line.startsWith('-')
                      ? 'bg-task-failed/10 text-task-failed'
                      : line.startsWith('@@')
                        ? 'text-workbench-accent'
                        : 'text-fg-muted'
                }
              >
                {line || ' '}
              </div>
            ))}
          </pre>
        </div>
      );
    }

    case 'json_tree':
      return (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface-1/70">
          <div className="border-b border-border-subtle/70 px-3 py-1.5 text-[11px] font-semibold text-fg-editor">
            {p.title || surface.title}
          </div>
          <div className="max-h-72 overflow-hidden">
            <StructuredDataViewer content={JSON.stringify(p.data, null, 2)} isReadOnly className="max-h-72" />
          </div>
        </div>
      );

    case 'mcp_app':
      return (
        <McpAppSandboxFrame
          serverId={p.server_id}
          resourceUri={p.resource_uri}
          title={p.title || surface.title}
          toolInput={p.tool_input}
          toolResult={p.tool_result}
        />
      );

    case 'artifact_ref':
      return (
        <ArtifactHydrationWidget
          artifactId={p.artifact_id}
          title={p.title || surface.title}
          mime={p.mime}
          preview={p.preview}
          callbacks={callbacks}
        />
      );

    case 'artifact':
      // Rendered via dedicated version-aware ArtifactChipCard + side-by-side ArtifactPreviewPane
      return null;

    default:
      return null;
  }
};

export const UiSurfaceWidget: React.FC<{
  surface: UiSurfaceEnvelope;
  callbacks: IntelligenceCallbacks;
}> = ({ surface, callbacks }) => (
  <ErrorBoundary
    fallback={
      <div className="rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs text-task-blocked">
        Could not render interactive surface &ldquo;{surface.title}&rdquo;.
      </div>
    }
  >
    <UiSurfaceBody surface={surface} callbacks={callbacks} />
  </ErrorBoundary>
);
