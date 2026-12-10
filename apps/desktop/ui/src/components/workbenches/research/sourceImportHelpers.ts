export interface ImportedSourceFields {
  title: string;
  authors?: string;
  year?: string;
  doi?: string;
  abstract: string;
  fullText?: string;
  notice?: string;
}

const MAX_IMPORTED_TEXT_CHARS = 60_000;
const DOI_REGEX = /\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i;
const ARXIV_REGEX = /\barXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/i;

export function resolveSourceHref(doiOrId: string): string {
  const raw = doiOrId.trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const arxivMatch = raw.match(/^(?:arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i);
  if (arxivMatch) return `https://arxiv.org/abs/${arxivMatch[1]}`;
  return `https://doi.org/${raw.replace(/^doi:\s*/i, '')}`;
}

function cleanTitleFromFilename(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled Source';
}

function clampText(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
  if (normalized.length <= MAX_IMPORTED_TEXT_CHARS) return normalized;
  return normalized.slice(0, MAX_IMPORTED_TEXT_CHARS).trimEnd() + '\n\n[Truncated for reader performance]';
}

function extractIdentifier(text: string): string | undefined {
  const sample = text.slice(0, 4000);
  const doi = sample.match(DOI_REGEX)?.[1]?.replace(/[.,;)\]]+$/, '');
  if (doi) return doi;
  const arxiv = sample.match(ARXIV_REGEX)?.[1];
  if (arxiv) return `arXiv:${arxiv}`;
  return undefined;
}

function parseBibtexSource(raw: string, fileName: string): ImportedSourceFields {
  const readField = (name: string): string | undefined => {
    const braceRe = new RegExp(`\\b${name}\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*(?:,|\\n|\\})`, 'i');
    const quoteRe = new RegExp(`\\b${name}\\s*=\\s*"([\\s\\S]*?)"\\s*(?:,|\\n|\\})`, 'i');
    const numRe = new RegExp(`\\b${name}\\s*=\\s*(\\d{4})\\b`, 'i');
    const val = raw.match(braceRe)?.[1] ?? raw.match(quoteRe)?.[1] ?? raw.match(numRe)?.[1];
    return val ? val.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : undefined;
  };
  const title = readField('title') || cleanTitleFromFilename(fileName);
  const rawAuthors = readField('author');
  const authors = rawAuthors
    ? rawAuthors.split(/\s+and\s+/i).map((a) => a.trim()).filter(Boolean).join(', ')
    : undefined;
  const year = readField('year');
  const doi = readField('doi') || readField('eprint') || extractIdentifier(raw);
  const abstractField = readField('abstract');
  return {
    title,
    authors,
    year: year && /^\d{4}$/.test(year) ? year : undefined,
    doi,
    abstract: clampText(abstractField || raw),
  };
}

export function parseTextFileToSource(raw: string, fileName: string): ImportedSourceFields {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'bib') return parseBibtexSource(raw, fileName);

  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  let title = '';
  if (ext === 'tex') {
    const texTitle = normalized.match(/\\title(?:\[[^\]]*\])?\{([^}]+)\}/)?.[1];
    if (texTitle) title = texTitle.replace(/\\[a-zA-Z]+\s*/g, '').replace(/\s+/g, ' ').trim();
  }
  if (!title) {
    const heading = normalized.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
    if (heading && heading.length <= 200) title = heading;
  }
  if (!title) {
    const firstLine = normalized.split('\n').map((l) => l.trim()).find((l) => l.length >= 4);
    if (firstLine && firstLine.length <= 160 && !firstLine.startsWith('\\')) {
      title = firstLine.replace(/^#+\s*/, '');
    }
  }

  const clamped = clampText(normalized);
  return {
    title: title || cleanTitleFromFilename(fileName),
    doi: extractIdentifier(normalized),
    abstract: clamped,
    fullText: clamped.length > 600 || ext === 'md' || ext === 'tex' ? clamped : undefined,
  };
}

function decodePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\n';
    else if (next === 't') out += '\t';
    else if (next === 'b' || next === 'f') out += ' ';
    else if (next === '\n' || next === '\r') {
      if (next === '\r' && raw[i + 1] === '\n') i++;
    } else if (next >= '0' && next <= '7') {
      let oct = next;
      if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
      if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
      const code = parseInt(oct, 8);
      if (code >= 32 || code === 9 || code === 10) out += String.fromCharCode(code);
    } else {
      out += next;
    }
  }
  return out;
}

function decodePdfHex(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? clean + '0' : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    const v = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(v)) return '';
    bytes[i] = v;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let utf16 = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code >= 32 || code === 9 || code === 10) utf16 += String.fromCharCode(code);
    }
    return utf16;
  }
  let ascii = '';
  for (const b of bytes) {
    if ((b >= 32 && b <= 126) || b === 9 || b === 10) ascii += String.fromCharCode(b);
  }
  return ascii;
}

function extractTextFromContentStream(streamText: string): string {
  if (!streamText.includes('BT')) return '';
  const chunks: string[] = [];
  const btRegex = /\bBT\b([\s\S]*?)\bET\b/g;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = btRegex.exec(streamText)) !== null) {
    const block = blockMatch[1];
    let pos = 0;
    let line = '';
    const flushLine = () => {
      const trimmed = line.replace(/[ \t]+/g, ' ').trim();
      if (trimmed) chunks.push(trimmed);
      line = '';
    };
    while (pos < block.length) {
      const ch = block[pos];
      if (ch === '(') {
        let depth = 1;
        let i = pos + 1;
        while (i < block.length && depth > 0) {
          if (block[i] === '\\') i += 2;
          else {
            if (block[i] === '(') depth++;
            else if (block[i] === ')') depth--;
            i++;
          }
        }
        line += decodePdfLiteral(block.slice(pos + 1, Math.max(pos + 1, i - 1)));
        pos = i;
      } else if (ch === '<' && block[pos + 1] !== '<') {
        const end = block.indexOf('>', pos + 1);
        if (end < 0) break;
        line += decodePdfHex(block.slice(pos + 1, end));
        pos = end + 1;
      } else if (ch === '[') {
        let i = pos + 1;
        while (i < block.length && block[i] !== ']') {
          if (block[i] === '(') {
            let depth = 1;
            const start = i + 1;
            i++;
            while (i < block.length && depth > 0) {
              if (block[i] === '\\') i += 2;
              else {
                if (block[i] === '(') depth++;
                else if (block[i] === ')') depth--;
                i++;
              }
            }
            line += decodePdfLiteral(block.slice(start, Math.max(start, i - 1)));
          } else if (block[i] === '<' && block[i + 1] !== '<') {
            const end = block.indexOf('>', i + 1);
            if (end < 0) break;
            line += decodePdfHex(block.slice(i + 1, end));
            i = end + 1;
          } else if (block[i] === '-' || (block[i] >= '0' && block[i] <= '9') || block[i] === '.') {
            const numMatch = block.slice(i).match(/^-?\d+(?:\.\d+)?/);
            if (numMatch) {
              if (Number(numMatch[0]) <= -160 && !line.endsWith(' ')) line += ' ';
              i += numMatch[0].length;
            } else i++;
          } else {
            i++;
          }
        }
        pos = i + 1;
      } else {
        const opMatch = block.slice(pos).match(/^(?:T\*|TD|Td|'|")\b/);
        if (opMatch) {
          flushLine();
          pos += opMatch[0].length;
        } else {
          pos++;
        }
      }
    }
    flushLine();
  }
  return chunks.join('\n');
}

async function inflateBytes(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    void writer.write(data as unknown as BufferSource).catch(() => {});
    void writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    while (total < 2_000_000) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        parts.push(value);
        total += value.byteLength;
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      merged.set(p, offset);
      offset += p.byteLength;
    }
    return merged;
  } catch {
    return null;
  }
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

function extractPdfInfoTitle(rawLatin1: string): string | undefined {
  const lit = rawLatin1.match(/\/Title\s*\(((?:\\.|[^\\()])+)\)/)?.[1];
  if (lit) {
    const decoded = decodePdfLiteral(lit).replace(/\s+/g, ' ').trim();
    if (decoded.length >= 4 && !/^(untitled|microsoft word|\.dvi)/i.test(decoded)) return decoded;
  }
  const hex = rawLatin1.match(/\/Title\s*<([0-9A-Fa-f\s]+)>/)?.[1];
  if (hex) {
    const decoded = decodePdfHex(hex).replace(/\s+/g, ' ').trim();
    if (decoded.length >= 4 && !/^(untitled|microsoft word)/i.test(decoded)) return decoded;
  }
  return undefined;
}

export async function extractPdfSourceFields(bytes: Uint8Array, fileName: string): Promise<ImportedSourceFields> {
  const fallbackTitle = cleanTitleFromFilename(fileName);
  const sizeKb = Math.max(1, Math.round(bytes.byteLength / 1024));
  const raw = bytesToLatin1(bytes);
  if (!raw.startsWith('%PDF-')) {
    throw new Error('Selected file does not have a valid %PDF header.');
  }

  const infoTitle = extractPdfInfoTitle(raw);
  if (/\/Encrypt\s+\d+\s+\d+\s+R\b|\/Encrypt\s*<</.test(raw)) {
    const msg = `Encrypted PDF (${fileName}, ${sizeKb} KB). Paste the abstract manually or fetch metadata via DOI/arXiv above.`;
    return {
      title: infoTitle || fallbackTitle,
      abstract: `[${msg}]`,
      notice: msg,
    };
  }

  const pagesText: string[] = [];
  let cursor = 0;
  let streamsProcessed = 0;
  while (cursor < raw.length && streamsProcessed < 160 && pagesText.join('\n').length < MAX_IMPORTED_TEXT_CHARS) {
    const streamIdx = raw.indexOf('stream', cursor);
    if (streamIdx < 0) break;
    const prevChar = streamIdx > 0 ? raw[streamIdx - 1] : '';
    if (/[A-Za-z]/.test(prevChar)) {
      cursor = streamIdx + 6;
      continue;
    }
    let dataStart = streamIdx + 6;
    if (raw[dataStart] === '\r' && raw[dataStart + 1] === '\n') dataStart += 2;
    else if (raw[dataStart] === '\n' || raw[dataStart] === '\r') dataStart += 1;
    else {
      cursor = streamIdx + 6;
      continue;
    }
    const endIdx = raw.indexOf('endstream', dataStart);
    if (endIdx < 0) break;
    cursor = endIdx + 9;

    const dictWindow = raw.slice(Math.max(0, streamIdx - 420), streamIdx);
    if (/\/Subtype\s*\/Image\b|\/Type\s*\/XRef\b|\/FontFile[23]?\b/.test(dictWindow)) {
      continue;
    }
    let dataEnd = endIdx;
    while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) dataEnd--;
    const slice = bytes.subarray(dataStart, dataEnd);
    if (slice.byteLength === 0 || slice.byteLength > 1_500_000) continue;

    streamsProcessed++;
    let decodedStream = '';
    if (/\/FlateDecode\b/.test(dictWindow)) {
      const inflated = (await inflateBytes(slice, 'deflate')) ?? (await inflateBytes(slice, 'deflate-raw'));
      if (inflated) decodedStream = bytesToLatin1(inflated);
    } else if (!/\/Filter\b/.test(dictWindow)) {
      decodedStream = bytesToLatin1(slice);
    }
    if (!decodedStream) continue;

    const extracted = extractTextFromContentStream(decodedStream);
    if (extracted) pagesText.push(extracted);
  }

  const combined = pagesText
    .join('\n')
    .replace(/-\n([a-z])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const alphaCount = (combined.match(/[A-Za-z]/g) || []).length;
  if (alphaCount < 40) {
    const msg = `Imported ${fileName} (${sizeKb} KB), but no readable text layer was found (scanned image or custom glyph map). Paste the abstract or look up by DOI/arXiv.`;
    return {
      title: infoTitle || fallbackTitle,
      abstract: `[${msg}]`,
      notice: msg,
    };
  }

  const firstGoodLine = combined
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length >= 8 && l.length <= 180 && /[A-Za-z]{3,}/.test(l) && !/^arXiv:/i.test(l));

  return {
    title: infoTitle || firstGoodLine || fallbackTitle,
    doi: extractIdentifier(combined),
    abstract: clampText(combined),
  };
}

export async function importSourceFromFile(file: File): Promise<ImportedSourceFields> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf' || file.type === 'application/pdf') {
    const buffer = await file.arrayBuffer();
    const pdfFields = await extractPdfSourceFields(new Uint8Array(buffer), file.name);
    return { ...pdfFields, fullText: pdfFields.notice ? undefined : pdfFields.abstract };
  }
  const text = await file.text();
  return parseTextFileToSource(text, file.name);
}

export interface ParsedSourceSection {
  id: string;
  heading: string;
  body: string;
}

export function parseMarkdownSections(text: string): ParsedSourceSection[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const lines = normalized.split('\n');
  const sections: ParsedSourceSection[] = [];
  let heading = 'Full Text';
  let buffer: string[] = [];
  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) sections.push({ id: `sec-${sections.length}`, heading, body });
    buffer = [];
  };
  for (const line of lines) {
    const h = line.match(/^#{1,4}\s+(.+)$/);
    if (h) {
      flush();
      heading = h[1].trim();
    } else {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

export interface DeterministicClaimCandidate {
  id: string;
  statement: string;
  citedDois: string[];
  hasQuantitativeSignal: boolean;
}

export function extractDeterministicClaimCandidates(text: string): DeterministicClaimCandidate[] {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const sentences = normalized
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 360);
  const quantRe = /\b(\d+(?:\.\d+)?%?|p\s*[<≤=]\s*0?\.\d+|n\s*=\s*\d+|outperforms?|improves?|reduces?|increases?|achieves?)\b/i;
  const globalDoiRe = /\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/gi;
  const seen = new Set<string>();
  const out: DeterministicClaimCandidate[] = [];
  for (const sentence of sentences) {
    const dois = Array.from(new Set(sentence.match(globalDoiRe) || []));
    const hasQuantitativeSignal = quantRe.test(sentence);
    if (!hasQuantitativeSignal && dois.length === 0) continue;
    if (seen.has(sentence)) continue;
    seen.add(sentence);
    out.push({ id: `cand-${out.length}`, statement: sentence, citedDois: dois, hasQuantitativeSignal });
    if (out.length >= 12) break;
  }
  return out;
}
