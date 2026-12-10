import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, BarChart3, MessageSquarePlus } from 'lucide-react';
import { NativeSelect } from './NativeSelect';

export interface ParsedDelimitedTable {
  headers: string[];
  rows: string[][];
  totalRows: number;
}

export function parseDelimitedTable(text: string, isTsv = false, maxRows = 200): ParsedDelimitedTable {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [], totalRows: 0 };

  const parseLine = (line: string): string[] => {
    if (isTsv || (!line.includes(',') && line.includes('\t'))) {
      return line.split('\t').map((cell) => cell.trim());
    }
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]);
  const dataLines = lines.slice(1);
  const rows = dataLines.slice(0, maxRows).map(parseLine);
  return { headers, rows, totalRows: dataLines.length };
}

export interface CsvTableChartProps {
  content: string;
  filename: string;
  onAskAgent?: (draft: string) => void;
}

export const CsvTableChart: React.FC<CsvTableChartProps> = ({ content, filename, onAskAgent }) => {
  const isTsv = /\.tsv$/i.test(filename);
  const parsed = useMemo(() => parseDelimitedTable(content, isTsv), [content, isTsv]);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const numericCols = useMemo(() => {
    return parsed.headers
      .map((name, idx) => {
        const validNums = parsed.rows
          .map((r) => (r[idx] !== undefined && r[idx] !== '' ? Number(r[idx]) : NaN))
          .filter(Number.isFinite);
        return validNums.length >= Math.max(2, Math.floor(parsed.rows.length * 0.5))
          ? { idx, name, values: validNums }
          : null;
      })
      .filter((col): col is { idx: number; name: string; values: number[] } => col !== null);
  }, [parsed]);

  const [selectedMetricIdx, setSelectedMetricIdx] = useState<number>(0);
  useEffect(() => {
    setSortCol(null);
    setSortAsc(true);
    setSelectedMetricIdx(0);
  }, [filename, content]);
  const activeMetric = numericCols[selectedMetricIdx] || numericCols[0] || null;

  const sortedRows = useMemo(() => {
    if (sortCol === null) return parsed.rows;
    const copy = [...parsed.rows];
    copy.sort((a, b) => {
      const va = a[sortCol] ?? '';
      const vb = b[sortCol] ?? '';
      const na = Number(va);
      const nb = Number(vb);
      const cmp = Number.isFinite(na) && Number.isFinite(nb) && va !== '' && vb !== ''
        ? na - nb
        : va.localeCompare(vb);
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [parsed.rows, sortCol, sortAsc]);

  if (parsed.headers.length === 0) {
    return <p className="p-4 text-xs text-fg-muted">Empty tabular dataset ({filename}).</p>;
  }

  const toggleSort = (colIdx: number) => {
    if (sortCol === colIdx) setSortAsc((v) => !v);
    else {
      setSortCol(colIdx);
      setSortAsc(true);
    }
  };

  const chartSeries = activeMetric ? activeMetric.values.slice(0, 40) : [];
  const minVal = chartSeries.length > 0 ? Math.min(...chartSeries) : 0;
  const maxVal = chartSeries.length > 0 ? Math.max(...chartSeries) : 1;
  const span = Math.max(1e-9, maxVal - minVal);
  const meanVal = chartSeries.length > 0 ? chartSeries.reduce((s, v) => s + v, 0) / chartSeries.length : 0;

  return (
    <div className="flex h-full flex-col bg-canvas text-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-1 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-fg-muted">
          <BarChart3 className="size-3.5 shrink-0 text-workbench-accent" />
          <span className="truncate font-semibold text-fg-editor" title={filename}>{filename}</span>
          <span className="shrink-0">· {parsed.totalRows} rows × {parsed.headers.length} cols</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {numericCols.length > 0 && (
            <NativeSelect
              size="sm"
              aria-label="Chart metric column"
              value={String(selectedMetricIdx)}
              onChange={(e) => setSelectedMetricIdx(Number(e.target.value))}
            >
              {numericCols.map((c, idx) => (
                <option key={c.name} value={String(idx)}>{c.name}</option>
              ))}
            </NativeSelect>
          )}
          {onAskAgent && (
            <button
              type="button"
              onClick={() => {
                const sample = [parsed.headers.join(', '), ...parsed.rows.slice(0, 5).map((r) => r.join(', '))].join('\n');
                onAskAgent(
                  `Analyze tabular research artifact \`${filename}\` (${parsed.totalRows} rows, columns: ${parsed.headers.join(', ')}).\nSample rows:\n\`\`\`csv\n${sample}\n\`\`\``
                );
              }}
              className="inline-flex items-center gap-1 rounded border border-workbench-accent/35 bg-workbench-accent/10 px-2 py-0.5 text-[11px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer"
            >
              <MessageSquarePlus className="size-3 shrink-0" /> Discuss Table in Split
            </button>
          )}
        </div>
      </div>

      {activeMetric && chartSeries.length >= 2 && (
        <div className="border-b border-border-subtle bg-surface-1/40 px-3 py-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-fg-subtle">
            <span>Series: {activeMetric.name} (first {chartSeries.length} rows)</span>
            <span>min {minVal.toFixed(3)} · mean {meanVal.toFixed(3)} · max {maxVal.toFixed(3)}</span>
          </div>
          <svg viewBox="0 0 420 76" className="h-16 w-full" role="img" aria-label={`Chart for ${activeMetric.name}`}>
            <polyline
              fill="none"
              stroke="var(--color-workbench-accent)"
              strokeWidth="1.75"
              points={chartSeries
                .map((v, i) => {
                  const x = (i / Math.max(1, chartSeries.length - 1)) * 412 + 4;
                  const y = 70 - ((v - minVal) / span) * 62;
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ')}
            />
          </svg>
        </div>
      )}

      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left font-mono text-[11px]">
          <thead className="sticky top-0 bg-surface-2 text-fg-subtle border-b border-border-subtle">
            <tr>
              {parsed.headers.map((header, idx) => (
                <th key={`${header}-${idx}`} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort(idx)}
                    className="inline-flex items-center gap-1 hover:text-fg-editor cursor-pointer"
                  >
                    <span>{header}</span>
                    <ArrowUpDown className="size-2.5 opacity-60" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle/60">
            {sortedRows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-surface-1/60">
                {parsed.headers.map((_, cIdx) => (
                  <td key={cIdx} title={row[cIdx] ?? ''} className="px-2.5 py-1 text-fg-editor whitespace-nowrap max-w-[220px] truncate">
                    {row[cIdx] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
