import type { VerifiedMarketBar } from './quantBenchmarkData';

const TS_ALIASES = new Set(['timestamp', 'time', 'date', 'datetime', 'open_time', 'opentime', 'ts', 't']);
const OPEN_ALIASES = new Set(['open', 'o', 'open_price']);
const HIGH_ALIASES = new Set(['high', 'h', 'high_price']);
const LOW_ALIASES = new Set(['low', 'l', 'low_price']);
const CLOSE_ALIASES = new Set(['close', 'c', 'close_price', 'price']);
const ADJ_CLOSE_ALIASES = new Set(['adj_close', 'adj close', 'adjclose', 'adjusted_close']);
const VOL_ALIASES = new Set(['volume', 'vol', 'v', 'base_volume']);

export function normalizeUnixSeconds(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (raw > 1e17) return Math.floor(raw / 1e9);
    if (raw > 1e14) return Math.floor(raw / 1e6);
    if (raw > 1e11) return Math.floor(raw / 1e3);
    return Math.floor(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return normalizeUnixSeconds(Number(trimmed));
  }
  const ymd = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymd) {
    const ms = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed / 1000);
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/,/g, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function finalizeBars(rows: VerifiedMarketBar[]): VerifiedMarketBar[] {
  if (rows.length === 0) {
    throw new Error('No valid OHLCV bars found. Expected timestamp/date, open, high, low, close columns.');
  }
  const byTs = new Map<number, VerifiedMarketBar>();
  for (const bar of rows) {
    byTs.set(bar.timestamp, bar);
  }
  return Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
}

function parseJsonBars(rawText: string): VerifiedMarketBar[] {
  const parsed: unknown = JSON.parse(rawText);
  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? ((parsed as Record<string, unknown>).bars as unknown[]) ??
        ((parsed as Record<string, unknown>).data as unknown[]) ??
        ((parsed as Record<string, unknown>).ohlcv as unknown[]) ??
        []
      : [];

  if (!Array.isArray(list)) {
    throw new Error('JSON file must contain an array of OHLCV bar objects or tuples.');
  }

  const out: VerifiedMarketBar[] = [];
  for (const item of list) {
    if (Array.isArray(item) && item.length >= 5) {
      const ts = normalizeUnixSeconds(item[0]);
      const open = toFiniteNumber(item[1]);
      const high = toFiniteNumber(item[2]);
      const low = toFiniteNumber(item[3]);
      const close = toFiniteNumber(item[4]);
      const volume = item.length >= 6 ? (toFiniteNumber(item[5]) ?? 0) : 0;
      if (ts !== null && open !== null && high !== null && low !== null && close !== null && volume >= 0) {
        out.push({ timestamp: ts, open, high, low, close, volume });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      let tsVal: unknown;
      let oVal: unknown;
      let hVal: unknown;
      let lVal: unknown;
      let cVal: unknown;
      let adjVal: unknown;
      let vVal: unknown;
      for (const [k, v] of Object.entries(rec)) {
        const key = k.trim().toLowerCase();
        if (tsVal === undefined && TS_ALIASES.has(key)) tsVal = v;
        else if (oVal === undefined && OPEN_ALIASES.has(key)) oVal = v;
        else if (hVal === undefined && HIGH_ALIASES.has(key)) hVal = v;
        else if (lVal === undefined && LOW_ALIASES.has(key)) lVal = v;
        else if (cVal === undefined && CLOSE_ALIASES.has(key)) cVal = v;
        else if (adjVal === undefined && ADJ_CLOSE_ALIASES.has(key)) adjVal = v;
        else if (vVal === undefined && VOL_ALIASES.has(key)) vVal = v;
      }
      const ts = normalizeUnixSeconds(tsVal);
      const open = toFiniteNumber(oVal);
      const high = toFiniteNumber(hVal);
      const low = toFiniteNumber(lVal);
      const close = toFiniteNumber(cVal ?? adjVal);
      const volume = vVal !== undefined ? (toFiniteNumber(vVal) ?? 0) : 0;
      if (ts !== null && open !== null && high !== null && low !== null && close !== null && volume >= 0) {
        out.push({ timestamp: ts, open, high, low, close, volume });
      }
    }
  }
  return finalizeBars(out);
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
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
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function detectDelimiter(headerLine: string, fileName?: string): string {
  if (fileName?.toLowerCase().endsWith('.tsv') || headerLine.includes('\t')) return '\t';
  const commas = headerLine.split(',').length;
  const semis = headerLine.split(';').length;
  return semis > commas ? ';' : ',';
}

export function parseMarketBarsFile(rawContent: string, fileName?: string): VerifiedMarketBar[] {
  const cleaned = rawContent.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('Uploaded market data file is empty.');
  }
  if (fileName?.toLowerCase().endsWith('.json') || cleaned.startsWith('[') || cleaned.startsWith('{')) {
    return parseJsonBars(cleaned);
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (lines.length === 0) {
    throw new Error('CSV file contains no rows.');
  }

  const delimiter = detectDelimiter(lines[0], fileName);
  const firstCells = splitDelimitedLine(lines[0], delimiter);

  let tsIdx = -1;
  let openIdx = -1;
  let highIdx = -1;
  let lowIdx = -1;
  let closeIdx = -1;
  let adjCloseIdx = -1;
  let volIdx = -1;
  let startRow = 1;

  firstCells.forEach((rawCol, idx) => {
    const col = rawCol.replace(/^["']|["']$/g, '').trim().toLowerCase();
    if (tsIdx < 0 && TS_ALIASES.has(col)) tsIdx = idx;
    else if (openIdx < 0 && OPEN_ALIASES.has(col)) openIdx = idx;
    else if (highIdx < 0 && HIGH_ALIASES.has(col)) highIdx = idx;
    else if (lowIdx < 0 && LOW_ALIASES.has(col)) lowIdx = idx;
    else if (closeIdx < 0 && CLOSE_ALIASES.has(col)) closeIdx = idx;
    else if (adjCloseIdx < 0 && ADJ_CLOSE_ALIASES.has(col)) adjCloseIdx = idx;
    else if (volIdx < 0 && VOL_ALIASES.has(col)) volIdx = idx;
  });

  if (closeIdx < 0 && adjCloseIdx >= 0) closeIdx = adjCloseIdx;

  // Headerless OHLCV fallback: [timestamp, open, high, low, close, volume?]
  if (tsIdx < 0 && firstCells.length >= 5 && normalizeUnixSeconds(firstCells[0]) !== null && toFiniteNumber(firstCells[1]) !== null) {
    tsIdx = 0;
    openIdx = 1;
    highIdx = 2;
    lowIdx = 3;
    closeIdx = 4;
    volIdx = firstCells.length >= 6 ? 5 : -1;
    startRow = 0;
  }

  if (tsIdx < 0 || openIdx < 0 || highIdx < 0 || lowIdx < 0 || closeIdx < 0) {
    throw new Error('CSV header must include date/time/timestamp, open, high, low, and close columns.');
  }

  const out: VerifiedMarketBar[] = [];
  for (let i = startRow; i < lines.length; i++) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    const ts = normalizeUnixSeconds(cells[tsIdx]);
    const open = toFiniteNumber(cells[openIdx]);
    const high = toFiniteNumber(cells[highIdx]);
    const low = toFiniteNumber(cells[lowIdx]);
    const close = toFiniteNumber(cells[closeIdx]);
    const volume = volIdx >= 0 && cells[volIdx] !== undefined && cells[volIdx] !== ''
      ? (toFiniteNumber(cells[volIdx]) ?? 0)
      : 0;
    if (ts !== null && open !== null && high !== null && low !== null && close !== null && volume >= 0) {
      out.push({ timestamp: ts, open, high, low, close, volume });
    }
  }

  return finalizeBars(out);
}
