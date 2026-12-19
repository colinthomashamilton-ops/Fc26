// Small DOM helpers shared by views.

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function html(strings, ...vals) {
  return strings.reduce((out, s, i) => out + s + (i < vals.length ? (vals[i] && vals[i].__raw !== undefined ? vals[i].__raw : Array.isArray(vals[i]) ? vals[i].map(v => (v && v.__raw !== undefined ? v.__raw : esc(v))).join('') : esc(vals[i])) : ''), '');
}
export const raw = s => ({ __raw: s });

export function toast(msg, kind = '') {
  const t = document.getElementById('toast');
  const d = document.createElement('div');
  d.className = kind;
  d.textContent = msg;
  t.appendChild(d);
  setTimeout(() => d.remove(), kind === 'err' ? 8000 : 4000);
}

/** Delegated listener. Idempotent per (root, event, selector): re-rendering a view
 *  replaces the handler instead of stacking another listener on the same element. */
export function on(root, sel, ev, fn) {
  const reg = root.__delegates || (root.__delegates = new Map());
  const k = `${ev}|${sel}`;
  if (reg.has(k)) { reg.get(k).fn = fn; return; }
  const entry = { fn };
  reg.set(k, entry);
  root.addEventListener(ev, e => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) entry.fn(e, t);
  });
}

export function download(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fmtDate(t) { return new Date(t).toLocaleString(); }

export function attrClass(v, max = 20) {
  const r = v / max;
  return r >= 0.75 ? 'a-hi' : r >= 0.5 ? 'a-mid' : r >= 0.3 ? 'a-lo' : 'a-vlo';
}

export function fmtVal(v) {
  if (v === null || v === undefined) return '—';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'number' && !Number.isInteger(v)) return v.toFixed(2);
  return String(v);
}

export function emptyState(title, body, action) {
  return `<div class="card empty"><h2>${esc(title)}</h2><p>${body}</p>${action || ''}</div>`;
}

/** Simple SVG line chart. series: [{name, color, points:[{x,y}], dashed}] */
export function lineChart(series, { width = 560, height = 220, yMin, yMax, xLabel = '', yLabel = '' } = {}) {
  const pts = series.flatMap(s => s.points);
  if (!pts.length) return '';
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + 1;
  const y0 = yMin ?? Math.min(...ys) - 5, y1 = yMax ?? Math.max(...ys) + 5;
  const pad = { l: 40, r: 12, t: 10, b: 28 };
  const X = x => pad.l + (x - x0) / Math.max(1e-9, x1 - x0) * (width - pad.l - pad.r);
  const Y = y => height - pad.b - (y - y0) / Math.max(1e-9, y1 - y0) * (height - pad.t - pad.b);
  const ticks = 4;
  let g = '';
  for (let i = 0; i <= ticks; i++) {
    const v = y0 + (y1 - y0) * i / ticks;
    g += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#263444"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`;
  }
  const xt = [...new Set(xs)].sort((a, b) => a - b);
  const step = Math.ceil(xt.length / 10);
  xt.filter((_, i) => i % step === 0).forEach(x => { g += `<text x="${X(x)}" y="${height - 10}" text-anchor="middle">${x}</text>`; });
  const lines = series.map(s => {
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');
    const dots = s.points.map(p => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3" fill="${s.color}"><title>${esc(s.name)}: ${p.x} → ${p.y}</title></circle>`).join('');
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashed ? 'stroke-dasharray="5 4"' : ''}/>${dots}`;
  }).join('');
  const legend = series.map((s, i) => `<g transform="translate(${pad.l + 8 + i * 150},${pad.t + 4})"><rect width="10" height="3" y="4" fill="${s.color}"/><text x="14" y="9">${esc(s.name)}</text></g>`).join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(yLabel)} by ${esc(xLabel)}">${g}${lines}${legend}</svg>`;
}

/** Radar chart for 3-8 axes, values 0..1. series: [{name,color,values:[..]}] */
export function radarChart(axes, series, size = 260) {
  const c = size / 2, r = c - 40;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / axes.length; return [c + Math.cos(a) * r * v, c + Math.sin(a) * r * v]; };
  let g = '';
  for (const lv of [0.25, 0.5, 0.75, 1]) g += `<polygon points="${axes.map((_, i) => pt(i, lv).join(',')).join(' ')}" fill="none" stroke="#263444"/>`;
  axes.forEach((a, i) => { const [x, y] = pt(i, 1.18); g += `<text x="${x}" y="${y + 4}" text-anchor="middle">${esc(a)}</text>`; });
  for (const s of series) g += `<polygon points="${s.values.map((v, i) => pt(i, v ?? 0).join(',')).join(' ')}" fill="${s.color}" fill-opacity=".18" stroke="${s.color}" stroke-width="2"><title>${esc(s.name)}</title></polygon>`;
  return `<svg viewBox="0 0 ${size} ${size}" width="100%" style="max-width:${size + 40}px">${g}</svg>`;
}

export function barRow(label, value, max, cls = '') {
  const pct = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value / max * 100));
  return `<div class="attr"><div><div class="row between small"><span>${esc(label)}</span></div><div class="bar"><i style="width:${pct}%" class="${cls}"></i></div></div><div class="v ${cls}">${value ?? '—'}</div></div>`;
}
