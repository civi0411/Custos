let cfg = { theme: 'dark' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripLabel = (raw) => raw.trim().replace(/^[\[\(\{\|"']+|[\]\)\}\|"']+$/g, '').replace(/\\n/g, ' ').trim();
const parseNode = (token) => {
  const t = token.trim();
  const m = t.match(/^([A-Za-z0-9_.-]+)\s*(\[[\s\S]*\]|\([\s\S]*\)|\{[\s\S]*\})?$/);
  if (!m) return { id: t, label: stripLabel(t) };
  return { id: m[1], label: m[2] ? stripLabel(m[2]) : m[1] };
};
function renderFlow(lines, horizontal, isDark) {
  const nodes = new Map();
  const edges = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || /^(flowchart|graph|subgraph|end|classDef|class|style|linkStyle)\b/i.test(line)) continue;
    const em = line.match(/^(.+?)\s*(?:-->|-.->|==>|---|->)\s*(?:\|([^|]+)\|\s*)?(.+)$/);
    if (em) {
      const from = parseNode(em[1]);
      const to = parseNode(em[3]);
      if (!nodes.has(from.id)) nodes.set(from.id, from);
      if (!nodes.has(to.id)) nodes.set(to.id, to);
      edges.push({ from: from.id, to: to.id, label: (em[2] || '').trim() });
    } else if (/^[A-Za-z0-9_.-]+\s*[\[\(\{]/.test(line)) {
      const n = parseNode(line);
      nodes.set(n.id, n);
    }
  }
  const list = Array.from(nodes.values());
  if (list.length === 0) throw new Error('No flowchart nodes parsed');
  const boxW = 168, boxH = 44, gapX = 56, gapY = 48, pad = 28;
  const cols = horizontal ? list.length : Math.min(3, Math.max(1, Math.ceil(Math.sqrt(list.length))));
  const rows = horizontal ? 1 : Math.ceil(list.length / cols);
  const pos = new Map();
  list.forEach((n, i) => {
    const c = horizontal ? i : i % cols;
    const r = horizontal ? 0 : Math.floor(i / cols);
    pos.set(n.id, { x: pad + c * (boxW + gapX), y: pad + r * (boxH + gapY) });
  });
  const W = pad * 2 + cols * boxW + Math.max(0, cols - 1) * gapX;
  const H = pad * 2 + rows * boxH + Math.max(0, rows - 1) * gapY;
  const fill = isDark ? '#1d1c1b' : '#ffffff';
  const stroke = isDark ? 'rgba(242,240,236,0.28)' : 'rgba(20,20,19,0.22)';
  const fg = isDark ? '#f2f0ec' : '#141413';
  const edgeCol = isDark ? '#8c8880' : '#5f5e59';
  const edgeSvg = edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return '';
    const x1 = horizontal ? a.x + boxW : a.x + boxW / 2;
    const y1 = horizontal ? a.y + boxH / 2 : a.y + boxH;
    const x2 = horizontal ? b.x : b.x + boxW / 2;
    const y2 = horizontal ? b.y + boxH / 2 : b.y;
    const lbl = e.label ? `<text x="${(x1+x2)/2}" y="${(y1+y2)/2-6}" text-anchor="middle" font-size="10" fill="${edgeCol}">${esc(e.label)}</text>` : '';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${edgeCol}" stroke-width="1.5" marker-end="url(#mmd-arrow)"/>${lbl}`;
  }).join('');
  const nodeSvg = list.map((n) => {
    const p = pos.get(n.id);
    const label = n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label;
    return `<g><rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.25"/><text x="${p.x+boxW/2}" y="${p.y+boxH/2+4}" text-anchor="middle" font-size="12" font-weight="500" fill="${fg}">${esc(label)}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><marker id="mmd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${edgeCol}"/></marker></defs>${edgeSvg}${nodeSvg}</svg>`;
}
function renderSequence(lines, isDark) {
  const actors = [];
  const addActor = (a) => { const id = a.trim(); if (id && !actors.includes(id)) actors.push(id); };
  const msgs = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || /^sequenceDiagram/i.test(line)) continue;
    const pm = line.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)/i);
    if (pm) { addActor(pm[1]); continue; }
    const mm = line.match(/^([A-Za-z0-9_.-]+)\s*[-=.]+>+\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (mm) { addActor(mm[1]); addActor(mm[2]); msgs.push({ from: mm[1], to: mm[2], text: mm[3].trim() }); }
  }
  if (actors.length === 0) throw new Error('No sequence participants parsed');
  const colW = 148, rowH = 38, pad = 28;
  const W = pad * 2 + actors.length * colW;
  const H = pad * 2 + 48 + Math.max(1, msgs.length) * rowH;
  const fill = isDark ? '#1d1c1b' : '#ffffff';
  const stroke = isDark ? 'rgba(242,240,236,0.28)' : 'rgba(20,20,19,0.22)';
  const fg = isDark ? '#f2f0ec' : '#141413';
  const edgeCol = isDark ? '#8c8880' : '#5f5e59';
  const cx = (id) => pad + actors.indexOf(id) * colW + colW / 2;
  const life = actors.map((a) => {
    const x = cx(a);
    return `<line x1="${x}" y1="${pad+34}" x2="${x}" y2="${H-pad}" stroke="${stroke}" stroke-dasharray="4 4"/><rect x="${x-54}" y="${pad}" width="108" height="32" rx="6" fill="${fill}" stroke="${stroke}"/><text x="${x}" y="${pad+20}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${fg}">${esc(a)}</text>`;
  }).join('');
  const arrows = msgs.map((m, i) => {
    const y = pad + 60 + i * rowH, x1 = cx(m.from), x2 = cx(m.to);
    const label = m.text.length > 28 ? m.text.slice(0, 27) + '…' : m.text;
    return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${edgeCol}" stroke-width="1.4" marker-end="url(#seq-arrow)"/><text x="${(x1+x2)/2}" y="${y-6}" text-anchor="middle" font-size="10.5" fill="${fg}">${esc(label)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${edgeCol}"/></marker></defs>${life}${arrows}</svg>`;
}
const mermaid = {
  initialize(opts = {}) { cfg = { ...cfg, ...opts }; },
  async render(_id, definition) {
    const lines = String(definition || '').split(/\r?\n/);
    const first = (lines.find((l) => l.trim() && !l.trim().startsWith('%%')) || '').trim();
    const isDark = cfg.theme === 'dark';
    if (/^sequenceDiagram/i.test(first)) return { svg: renderSequence(lines, isDark) };
    const horizontal = /^(flowchart|graph)\s+(LR|RL)\b/i.test(first) || /^stateDiagram/i.test(first);
    return { svg: renderFlow(lines, horizontal, isDark) };
  },
};
export default mermaid;
export { mermaid };
