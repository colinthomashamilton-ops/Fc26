import { state, importFile, openSave, removeSave, payloadSummaryFor, originalBytes, setCareer, setBusy } from '../../app/state.js';
import { esc, toast, on, download, fmtDate } from '../dom.js';
import { formatBytes } from '../../engine/bytes.js';
import { recompressionFidelity } from '../../engine/container.js';
import { NAME_RE } from '../../engine/structure.js';

export const subtitle = 'Upload .fms files, inspect binary structure, compression and encoding';

let logLines = [];

export async function render(el, params) {
  if (params[0] === 'open' && params[1]) {
    history.replaceState(null, '', '#/import');
    logLines = [];
    await withBusy('Opening save…', () => openSave(params[1], logLine));
    return; // state change re-renders
  }
  const c = state.current;
  el.innerHTML = `
  <div class="grid g2">
    <div class="card stack">
      <h3>Import save</h3>
      <div class="drop" id="drop">
        <p><b>Drop an .fms save here</b></p>
        <p class="muted small">FMM saves are usually in the game's app-data folder on your device. Files are processed locally in this browser.</p>
        <label class="btn primary">Choose file<input type="file" id="file" accept=".fms,application/octet-stream" hidden multiple></label>
      </div>
      <div class="log" id="log">${logLines.map(renderLog).join('') || '<div class="dim">Import log appears here.</div>'}</div>
    </div>
    <div class="card">
      <h3>Saves in browser storage</h3>
      ${state.saves.length ? `<table class="t"><thead><tr><th>File</th><th>Career</th><th class="num">Size</th><th></th></tr></thead><tbody>
      ${state.saves.map(s => `<tr${c?.save.id === s.id ? ' class="sel"' : ''}><td>${esc(s.name)}<div class="small dim">${fmtDate(s.importedAt)}</div></td>
        <td><input type="text" value="${esc(s.career)}" data-career="${esc(s.id)}" title="Saves sharing a career name are compared for CA/PA tracking" style="width:130px"></td>
        <td class="num">${formatBytes(s.size)}</td>
        <td class="num"><div class="row" style="justify-content:flex-end">
          ${c?.save.id === s.id ? '<span class="pill ok">open</span>' : `<button class="btn small" data-open="${esc(s.id)}">Open</button>`}
          <button class="btn small" data-orig="${esc(s.id)}" title="Download the untouched original">Original</button>
          <button class="btn small danger" data-del="${esc(s.id)}">Delete</button></div></td></tr>`).join('')}
      </tbody></table>` : '<div class="muted">Nothing imported yet.</div>'}
    </div>
  </div>
  <div id="diag" style="margin-top:14px"></div>`;

  const drop = el.querySelector('#drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handleFiles(e.dataTransfer.files); });
  el.querySelector('#file').addEventListener('change', e => handleFiles(e.target.files));
  on(el, '[data-open]', 'click', (e, b) => { logLines = []; withBusy('Opening save…', () => openSave(b.dataset.open, logLine)); });
  on(el, '[data-del]', 'click', async (e, b) => {
    const s = state.saves.find(x => x.id === b.dataset.del);
    if (!confirm(`Delete “${s.name}” from browser storage, with its edits, backups and exports? The file on your device is not affected.`)) return;
    await removeSave(s.id);
    toast('Save removed from browser storage', 'ok');
  });
  on(el, '[data-orig]', 'click', async (e, b) => {
    const s = state.saves.find(x => x.id === b.dataset.orig);
    download(await originalBytes(s.id), s.name);
  });
  on(el, '[data-career]', 'change', async (e, inp) => { await setCareer(inp.dataset.career, inp.value); toast('Career name updated', 'ok'); });

  if (c) renderDiagnostics(el.querySelector('#diag'));
}

function renderLog(l) { return `<div class="${l.level === 'error' ? 'err' : l.level}">${l.level === 'ok' ? '✓' : l.level === 'warn' ? '!' : l.level === 'error' ? '✗' : '·'} ${esc(l.text)}</div>`; }

function logLine(l) {
  logLines.push(l);
  const box = document.getElementById('log');
  if (box) { if (logLines.length === 1) box.innerHTML = ''; box.insertAdjacentHTML('beforeend', renderLog(l)); box.scrollTop = box.scrollHeight; }
}

async function withBusy(msg, fn) {
  setBusy(msg);
  try { return await fn(); } catch (e) { logLine({ level: 'error', text: e.message }); toast(e.message, 'err'); } finally { setBusy(null); }
}

async function handleFiles(files) {
  logLines = [];
  for (const f of files) {
    logLine({ level: 'info', text: `— ${f.name}` });
    await withBusy(`Importing ${f.name}…`, () => importFile(f, logLine));
  }
}

async function renderDiagnostics(el) {
  const c = state.current;
  const a = c.analysis;
  const layers = a.layers;
  el.innerHTML = `
  <div class="card stack">
    <div class="row between"><h3 style="margin:0">Diagnostics · ${esc(c.save.name)}</h3><button class="btn small" id="fid">Test re-compression fidelity</button></div>
    <div id="fidOut"></div>
    <table class="t"><thead><tr><th>Finding</th></tr></thead><tbody>
      ${a.findings.map(f => `<tr><td><span class="pill ${f.level === 'error' ? 'err' : f.level}">${esc(f.level)}</span> ${esc(f.text)}</td></tr>`).join('')}
      ${c.issues.map(i => `<tr><td><span class="pill warn">extract</span> ${esc(i.entity)}: ${esc(i.text)}</td></tr>`).join('')}
    </tbody></table>
    ${layers.type === 'streams' && layers.segments.length ? `<div><h3>File layout</h3>${layoutBar(a)}</div>` : ''}
    <h3>Payloads</h3>
    <div class="row" id="payloadTabs">${a.payloads.map((p, i) => `<button class="btn small ${i === (a.payloads.length > 1 ? 1 : 0) ? 'primary' : ''}" data-p="${esc(p.id)}">${esc(p.label)} · ${formatBytes(p.data.length)}</button>`).join('')}</div>
    <div id="psum"></div>
  </div>`;
  el.querySelector('#fid').addEventListener('click', async () => {
    const out = el.querySelector('#fidOut');
    out.innerHTML = '<div class="muted small">Re-encoding…</div>';
    const r = await recompressionFidelity(a);
    out.innerHTML = r.length ? r.map(x => `<div class="notice ${x.identical ? 'ok' : 'info'} small">Stream #${x.segment}: ${x.identical ? 'browser re-compression reproduces the original bytes exactly.' : `browser re-compression differs from the original (${x.originalLength} → ${x.reencodedLength} bytes). Edited streams will be valid zlib/deflate but not byte-identical to what the game wrote; whether FMM27 accepts that must be tested in the game.`}</div>`).join('') : '<div class="muted small">No re-encodable streams in this file.</div>';
  });
  const show = async id => {
    el.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('primary', b.dataset.p === id));
    const box = el.querySelector('#psum');
    box.innerHTML = '<div class="muted small">Scanning payload…</div>';
    const s = await payloadSummaryFor(id);
    box.innerHTML = summaryHtml(s, id);
    drawEntropy(box.querySelector('canvas'), s.entropyMap);
  };
  on(el, '[data-p]', 'click', (e, b) => show(b.dataset.p));
  show(a.payloads[a.payloads.length > 1 ? 1 : 0].id);
}

function layoutBar(a) {
  const total = a.bytes.length;
  const parts = [];
  let cur = 0;
  for (const [i, s] of a.layers.segments.entries()) {
    if (s.offset > cur) parts.push({ w: s.offset - cur, cls: 'raw', t: `raw 0x${cur.toString(16)}–0x${s.offset.toString(16)}` });
    parts.push({ w: s.length, cls: 'z', t: `${s.kind} #${i}` });
    cur = s.offset + s.length;
  }
  if (cur < total) parts.push({ w: total - cur, cls: 'raw', t: `raw tail ${total - cur} B` });
  return `<div style="display:flex;height:22px;border-radius:6px;overflow:hidden;border:1px solid var(--line)">${parts.map(p => `<div title="${esc(p.t)}" style="flex:${Math.max(p.w, total / 300)};background:${p.cls === 'z' ? 'var(--accent2)' : 'var(--line2)'}"></div>`).join('')}</div>
  <div class="small muted" style="margin-top:4px">${parts.map(p => esc(p.t) + ` (${p.w} B)`).join(' · ')}</div>
  ${a.layers.sizeFields.length ? `<div class="small muted">Size fields: ${a.layers.sizeFields.map(f => `0x${f.offset.toString(16)} (u32${f.endian}, ${f.refers} size of #${f.segment})`).join(', ')}</div>` : ''}`;
}

function summaryHtml(s, id) {
  const enc = s.strings.dominant;
  const list = s.strings.byEncoding[enc];
  const names = list.filter(x => NAME_RE.test(x.text)).slice(0, 60);
  return `<div class="grid g3" style="margin-top:10px">
    <div class="card tight"><div class="small muted">Size / entropy</div><b>${formatBytes(s.size)}</b> · ${s.entropy.toFixed(2)} bits/byte · ${(s.zeroRatio * 100).toFixed(1)}% zero bytes</div>
    <div class="card tight"><div class="small muted">Strings by encoding (name-like)</div>${Object.entries(s.stringCounts).map(([k, v]) => `<span class="pill ${k === enc ? 'ok' : ''}">${k}: ${v} (${s.strings.nameLikeCounts[k]})</span>`).join(' ')}</div>
    <div class="card tight"><div class="small muted">Record stride candidates (gaps between name-like ${esc(enc)} strings)</div>${s.strides.length ? s.strides.map(x => `<span class="pill">${x.stride} B · ${(x.share * 100).toFixed(0)}%</span>`).join(' ') : '<span class="dim">not enough anchors</span>'}</div>
  </div>
  <div style="margin-top:10px"><div class="small muted">Entropy map (low = structured data, ~8 = compressed or encrypted)</div><canvas height="60" style="width:100%;height:60px;background:var(--bg2);border-radius:6px"></canvas></div>
  <div style="margin-top:10px"><div class="row between"><div class="small muted">First ${names.length} name-like strings (${esc(enc)}) — raw text found in the bytes, not yet interpreted as players</div><a class="btn small" href="#/lab/${encodeURIComponent(id)}">Open in Format Lab</a></div>
  <div class="small mono" style="max-height:200px;overflow:auto;columns:3 220px;margin-top:6px">${names.map(n => `<div title="offset 0x${n.offset.toString(16)}">${esc(n.text)} <span class="dim">@${n.offset.toString(16)}</span></div>`).join('') || '<span class="dim">none</span>'}</div></div>`;
}

function drawEntropy(cv, map) {
  if (!cv) return;
  const w = cv.clientWidth || 800;
  cv.width = w * devicePixelRatio; cv.height = 60 * devicePixelRatio;
  const g = cv.getContext('2d');
  g.scale(devicePixelRatio, devicePixelRatio);
  const bw = w / map.length;
  map.forEach((b, i) => {
    const h = b.entropy / 8 * 56;
    const t = b.entropy / 8;
    g.fillStyle = `rgb(${Math.round(47 + t * 208)},${Math.round(208 - t * 113)},${Math.round(138 - t * 29)})`;
    g.fillRect(i * bw, 58 - h, Math.max(1, bw - 1), h);
  });
}
