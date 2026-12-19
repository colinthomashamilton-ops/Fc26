// Format Lab: evidence-driven mapping of the decoded save bytes to records.
import { state, saveProfile, deleteProfile, previewProfile, activateProfile, setBusy } from '../../app/state.js';
import { esc, toast, on, download, fmtVal, emptyState } from '../dom.js';
import { hexDump, readField, hex, FIXED_SIZES } from '../../engine/bytes.js';
import { searchText, inferFieldOffsets } from '../../engine/structure.js';
import { FIELD_TYPES, ENTITY_TYPES } from '../../engine/profile.js';
import { CANONICAL_FIELDS } from '../../engine/analytics.js';

export const subtitle = 'Map record layouts from the real bytes of your save, then verify and activate a profile';

const S = { payloadId: null, offset: 0, sel: null, hits: [], samples: [{ text: '', value: '' }, { text: '', value: '' }, { text: '', value: '' }], cands: null, align: { start: 0, stride: 64, rows: 16, width: 64 }, json: null, editingId: null };

function payload() { return state.current.analysis.payloads.find(p => p.id === S.payloadId); }

export function render(el, params) {
  const c = state.current;
  if (!c) { el.innerHTML = emptyState('No save open', 'Import a save first; the Format Lab works on the decoded bytes of the open file.', '<a class="btn primary" href="#/import">Save Importer</a>'); return; }
  const ps = c.analysis.payloads;
  if (params[0] && ps.some(p => p.id === params[0])) S.payloadId = params[0];
  if (!S.payloadId || !ps.some(p => p.id === S.payloadId)) S.payloadId = ps[ps.length > 1 ? 1 : 0].id;
  if (S.json === null) S.json = c.profile ? JSON.stringify(c.profile.profile, null, 2) : skeleton();
  if (c.profile && S.editingId === null) S.editingId = c.profile.id;

  el.innerHTML = `
  <div class="notice info" style="margin-bottom:14px">FMM27's record layout is not hard-coded here. A profile declares where each field lives; a value only appears in the editor when a profile maps it, and only integer fields that a profile marks editable can be changed. Check a profile against several players you know from the game, then mark it verified.</div>
  <div class="row" style="margin-bottom:12px"><span class="muted small">Payload</span>
    <select id="pl">${ps.map(p => `<option value="${esc(p.id)}" ${p.id === S.payloadId ? 'selected' : ''}>${esc(p.label)} (${p.data.length} B)</option>`).join('')}</select></div>
  <div class="grid g2">
    <div class="card stack">
      <div class="row between"><h3 style="margin:0">Hex view</h3>
        <div class="row"><input type="text" id="jump" placeholder="offset (hex 0x… or dec)" style="width:170px"><button class="btn small" id="go">Go</button>
        <button class="btn small" id="prev">◀</button><button class="btn small" id="next">▶</button></div></div>
      <div class="hex" id="hex"></div>
      <div id="interp" class="small"></div>
    </div>
    <div class="stack">
      <div class="card stack">
        <h3 style="margin:0">Find text</h3>
        <div class="row"><input type="search" id="q" placeholder="A player or club name you know from the game" style="flex:1"><button class="btn" id="find">Search</button></div>
        <div id="hits" class="small"></div>
      </div>
      <div class="card stack">
        <h3 style="margin:0">Field finder</h3>
        <div class="small muted">Enter 2–5 players with a value you can see in the game (e.g. age, or an attribute). The finder returns only byte offsets, relative to each name's string field, where <b>every</b> sample matches.</div>
        <div id="samples"></div>
        <div class="row"><button class="btn small" id="addS">+ sample</button>
          <select id="anchorMode" title="Fixed-size records: measure from the name field start. Variable-length names: measure from the end of the name."><option value="start" ${S.anchorMode !== 'end' ? 'selected' : ''}>relative to name start</option><option value="end" ${S.anchorMode === 'end' ? 'selected' : ''}>relative to name end</option></select>
          <button class="btn primary small" id="infer">Find offsets</button></div>
        <div id="cands" class="small"></div>
      </div>
    </div>
  </div>
  <div class="card stack" style="margin-top:14px">
    <div class="row between"><h3 style="margin:0">Record aligner</h3><div class="small muted">Stack rows of a fixed stride to check whether records line up</div></div>
    <div class="row">
      <label class="f">Start<input type="text" id="aStart" value="${S.align.start}" style="width:110px"></label>
      <label class="f">Stride<input type="number" id="aStride" value="${S.align.stride}" min="1" style="width:90px"></label>
      <label class="f">Rows<input type="number" id="aRows" value="${S.align.rows}" min="1" max="64" style="width:70px"></label>
      <label class="f">Bytes shown<input type="number" id="aWidth" value="${S.align.width}" min="8" max="128" style="width:80px"></label>
      <button class="btn" id="aRun" style="align-self:flex-end">Align</button>
      <button class="btn small" id="aUse" style="align-self:flex-end" title="Write this start/stride into the profile JSON for the entity you choose">Use as table in profile →</button>
      <select id="aEnt" style="align-self:flex-end">${ENTITY_TYPES.map(t => `<option>${t}</option>`).join('')}</select>
    </div>
    <div id="align" class="hex" style="overflow:auto"></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card stack">
      <div class="row between"><h3 style="margin:0">Profile JSON</h3>
        <div class="row"><button class="btn small" id="newP">New skeleton</button><label class="btn small">Import JSON<input type="file" id="impP" accept=".json,application/json" hidden></label><button class="btn small" id="expP">Export JSON</button></div></div>
      <textarea id="json" rows="24" spellcheck="false">${esc(S.json)}</textarea>
      <div class="row"><button class="btn" id="prev2">Validate &amp; preview</button><button class="btn primary" id="saveP">Save profile</button><button class="btn" id="saveAct">Save &amp; activate</button>
        <span class="small muted">${S.editingId ? `editing saved profile ${esc(S.editingId)}` : 'new profile'}</span></div>
      <details class="small"><summary class="muted">Profile reference</summary>
        <p>Field types: ${FIELD_TYPES.map(t => `<code>${t}</code>`).join(' ')}</p>
        <p><code>at</code> is a byte offset from the record start, or <code>{"after": "otherKey", "plus": n}</code> to follow a variable-length field. <code>locate.mode</code>: <code>table</code> (start, stride, count), <code>sequential</code> (start, count, trailing) or <code>marker</code> (markerHex, recordOffset). Optional per field: <code>editable</code>, <code>min</code>, <code>max</code>, <code>map</code> (value labels), <code>bits</code> (bit → label, e.g. positions). Entity option <code>attributeMax</code> sets the attribute scale (default 20). <code>filter</code>: [{key,min,max,nonEmpty}].</p>
        <p>Keys the analysis views understand: ${Object.entries(CANONICAL_FIELDS).map(([k, v]) => `<b>${k}</b>: ${v.map(x => `<code>${x}</code>`).join(' ')}`).join('<br>')}</p>
      </details>
    </div>
    <div class="card stack">
      <h3 style="margin:0">Preview</h3>
      <div id="preview" class="small muted">Validate the profile to preview the records it extracts from this save.</div>
      <h3>Saved profiles</h3>
      ${state.profiles.length ? `<table class="t"><tbody>${state.profiles.map(p => `<tr><td><b>${esc(p.profile.name)}</b> <span class="pill ${p.profile.verified ? 'ok' : 'warn'}">${p.profile.verified ? 'verified' : 'unverified'}</span>${c.profile?.id === p.id ? ' <span class="pill info">active</span>' : ''}<div class="small dim">${Object.keys(p.profile.entities).join(', ')}</div></td>
        <td class="num"><div class="row" style="justify-content:flex-end"><button class="btn small" data-load="${esc(p.id)}">Edit</button>${c.profile?.id === p.id ? '' : `<button class="btn small" data-act="${esc(p.id)}">Activate</button>`}<button class="btn small danger" data-delp="${esc(p.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No profiles saved yet.</div>'}
    </div>
  </div>`;

  drawHex(el); drawSamples(el); drawHits(el); drawCands(el);
  el.querySelector('#pl').addEventListener('change', e => { S.payloadId = e.target.value; S.offset = 0; S.sel = null; S.hits = []; S.cands = null; render(el, []); });
  el.querySelector('#go').addEventListener('click', () => { const o = parseOff(el.querySelector('#jump').value); if (o !== null) { S.offset = Math.max(0, o - (o % 16)); S.sel = o; drawHex(el); } });
  el.querySelector('#prev').addEventListener('click', () => { S.offset = Math.max(0, S.offset - 512); drawHex(el); });
  el.querySelector('#next').addEventListener('click', () => { S.offset = Math.min(Math.max(0, payload().data.length - 16), S.offset + 512); drawHex(el); });
  on(el.querySelector('#hex'), '[data-o]', 'click', (e, b) => { S.sel = Number(b.dataset.o); drawHex(el); });

  el.querySelector('#find').addEventListener('click', () => {
    const q = el.querySelector('#q').value.trim();
    if (!q) return;
    S.hits = searchText(payload().data, q);
    drawHits(el);
  });
  el.querySelector('#q').addEventListener('keydown', e => { if (e.key === 'Enter') el.querySelector('#find').click(); });
  on(el.querySelector('#hits'), '[data-hit]', 'click', (e, b) => {
    const h = S.hits[Number(b.dataset.hit)];
    S.sel = h.fieldStart; S.offset = Math.max(0, h.fieldStart - 128 - (h.fieldStart % 16)); drawHex(el);
  });

  el.querySelector('#addS').addEventListener('click', () => { readSamples(el); if (S.samples.length < 5) S.samples.push({ text: '', value: '' }); drawSamples(el); });
  el.querySelector('#infer').addEventListener('click', () => runInfer(el));
  on(el.querySelector('#cands'), '[data-addf]', 'click', (e, b) => addFieldFromCandidate(el, b));

  el.querySelector('#aRun').addEventListener('click', () => drawAlign(el));
  el.querySelector('#aUse').addEventListener('click', () => {
    readAlign(el);
    const ent = el.querySelector('#aEnt').value;
    const p = parseJson(el);
    if (!p) return;
    p.entities[ent] = p.entities[ent] || { payload: S.payloadId, fields: [] };
    p.entities[ent].payload = S.payloadId;
    const count = Math.floor((payload().data.length - S.align.start) / S.align.stride);
    p.entities[ent].locate = { mode: 'table', start: S.align.start, stride: S.align.stride, count: p.entities[ent].locate?.count && p.entities[ent].locate.mode === 'table' ? Math.min(p.entities[ent].locate.count, count) : Math.min(count, S.align.rows) };
    setJson(el, p);
    toast(`Set ${ent} table: start ${S.align.start}, stride ${S.align.stride}. Adjust count to the real number of records.`, 'ok');
  });

  el.querySelector('#newP').addEventListener('click', () => { S.editingId = null; setJson(el, JSON.parse(skeleton())); });
  el.querySelector('#impP').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const p = JSON.parse(await f.text()); S.editingId = null; setJson(el, p); toast('Profile loaded into the editor. Validate and save it to keep it.', 'ok'); } catch (err) { toast(`Not valid JSON: ${err.message}`, 'err'); }
  });
  el.querySelector('#expP').addEventListener('click', () => { const p = parseJson(el); if (p) download(new TextEncoder().encode(JSON.stringify(p, null, 2)), `${(p.name || 'profile').replace(/[^\w-]+/g, '_')}.json`, 'application/json'); });
  el.querySelector('#json').addEventListener('input', e => { S.json = e.target.value; });
  el.querySelector('#prev2').addEventListener('click', () => doPreview(el));
  el.querySelector('#saveP').addEventListener('click', () => doSave(el, false));
  el.querySelector('#saveAct').addEventListener('click', () => doSave(el, true));
  on(el, '[data-load]', 'click', (e, b) => { const p = state.profiles.find(x => x.id === b.dataset.load); S.editingId = p.id; setJson(el, p.profile); el.querySelector('.small.muted').textContent = `editing saved profile ${p.id}`; });
  on(el, '[data-act]', 'click', async (e, b) => { setBusy('Extracting…'); try { await activateProfile(b.dataset.act); toast('Profile activated', 'ok'); } finally { setBusy(null); } });
  on(el, '[data-delp]', 'click', async (e, b) => { if (confirm('Delete this profile?')) { await deleteProfile(b.dataset.delp); if (S.editingId === b.dataset.delp) S.editingId = null; render(el, []); } });
}

export function onState(reason) {
  if (['open', 'profile', 'profiles'].includes(reason)) {
    if (reason === 'open') { S.json = null; S.editingId = null; S.payloadId = null; S.hits = []; S.cands = null; }
    render(document.getElementById('view'), []);
  }
}

function parseOff(v) {
  v = String(v).trim();
  if (!v) return null;
  const n = /^0x/i.test(v) ? parseInt(v, 16) : parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function skeleton() {
  return JSON.stringify({
    schemaVersion: 1,
    name: `Profile for ${state.current?.save.name || 'save'}`,
    verified: false,
    notes: 'Describe how each offset was confirmed (players and values checked in the game).',
    entities: {
      players: {
        payload: S.payloadId || 'file',
        locate: { mode: 'table', start: 0, stride: 64, count: 1 },
        attributeMax: 20,
        fields: [{ key: 'name', type: 'pstr8', at: 0 }],
        filter: [{ key: 'name', nonEmpty: true }],
      },
    },
  }, null, 2);
}

function parseJson(el) {
  try { return JSON.parse(el.querySelector('#json').value); } catch (e) { toast(`Profile JSON is not valid: ${e.message}`, 'err'); return null; }
}
function setJson(el, p) { S.json = JSON.stringify(p, null, 2); el.querySelector('#json').value = S.json; }

function drawHex(el) {
  const u8 = payload().data;
  const hl = [];
  if (S.sel !== null) hl.push({ start: S.sel, end: S.sel + 1, cls: 'sel' });
  for (const h of S.hits) hl.push({ start: h.fieldStart, end: h.offset + 1, cls: 'h2' });
  const rows = hexDump(u8, S.offset, 512, hl);
  el.querySelector('#hex').innerHTML = rows.map(r => `<div class="r"><span class="o">${hex(r.offset, 8)}</span>${r.cells.map(c => c ? `<span class="b ${c.byte === 0 ? 'z' : ''} ${c.hl || ''}" data-o="${c.offset}">${hex(c.byte)}</span>` : '<span></span>').join('')}<span></span><span class="a">${esc(r.ascii)}</span></div>`).join('') || '<div class="dim">End of payload</div>';
  const box = el.querySelector('#interp');
  if (S.sel === null) { box.innerHTML = '<span class="muted">Click a byte to see how it reads as each type.</span>'; return; }
  const items = ['u8', 'i8', 'u16le', 'u16be', 'u32le', 'u32be', 'i32le', 'f32le', 'pstr8', 'pstr16le', 'cstr', 'utf16pstr16le'].map(t => {
    try { const r = readField(u8, S.sel, t); const v = typeof r.value === 'string' ? JSON.stringify(r.value.slice(0, 40)) : fmtVal(r.value); return `<span class="pill">${t}: ${esc(v)}</span>`; } catch { return ''; }
  });
  box.innerHTML = `<div class="muted">At 0x${S.sel.toString(16)} (${S.sel}):</div><div class="row" style="gap:4px;margin-top:4px">${items.join('')}</div>`;
}

function drawHits(el) {
  const box = el.querySelector('#hits');
  if (!S.hits.length) { box.innerHTML = '<span class="dim">No results yet.</span>'; return; }
  box.innerHTML = `<div class="muted">${S.hits.length} occurrence(s)${S.hits.length >= 500 ? ' (first 500)' : ''}</div><div style="max-height:160px;overflow:auto">${S.hits.map((h, i) => `<div><a href="javascript:void 0" data-hit="${i}">0x${h.offset.toString(16)}</a> ${h.encoding}${h.prefix ? ` · length prefix <code>${h.prefix}</code> at 0x${h.fieldStart.toString(16)}` : ''}${h.nullTerminated ? ' · null-terminated' : ''}</div>`).join('')}</div>`;
}

function drawSamples(el) {
  el.querySelector('#samples').innerHTML = S.samples.map((s, i) => `<div class="row" style="margin-bottom:6px"><input type="text" data-st="${i}" placeholder="Exact name as stored" value="${esc(s.text)}" style="flex:1"><input type="number" data-sv="${i}" placeholder="Value" value="${esc(s.value)}" style="width:100px"></div>`).join('');
}
function readSamples(el) {
  S.samples = S.samples.map((s, i) => ({ text: el.querySelector(`[data-st="${i}"]`).value.trim(), value: el.querySelector(`[data-sv="${i}"]`).value.trim() }));
}

function runInfer(el) {
  readSamples(el);
  S.anchorMode = el.querySelector('#anchorMode').value;
  const u8 = payload().data;
  const used = S.samples.filter(s => s.text && s.value !== '');
  if (used.length < 2) { toast('Enter at least two samples with a name and a value', 'err'); return; }
  const anchors = [];
  for (const s of used) {
    const hits = searchText(u8, s.text).filter(h => h.encoding === 'utf8' || h.encoding === 'utf16le');
    if (!hits.length) { toast(`“${s.text}” was not found in this payload`, 'err'); return; }
    if (hits.length > 1) toast(`“${s.text}” occurs ${hits.length} times; using the first occurrence`, '');
    const h = hits[0];
    const textBytes = h.encoding === 'utf16le' ? s.text.length * 2 : new TextEncoder().encode(s.text).length;
    const end = h.offset + textBytes + (h.prefix === null && h.nullTerminated ? 1 : 0);
    anchors.push({ anchor: S.anchorMode === 'end' ? end : h.fieldStart, value: Number(s.value), text: s.text, prefix: h.prefix });
  }
  try {
    const cands = inferFieldOffsets(u8, anchors);
    S.cands = { list: cands.slice(0, 40), total: cands.length, anchors, mode: S.anchorMode };
  } catch (e) { toast(e.message, 'err'); return; }
  drawCands(el);
}

function drawCands(el) {
  const box = el.querySelector('#cands');
  if (!S.cands) { box.innerHTML = ''; return; }
  const { list, total, anchors } = S.cands;
  box.innerHTML = total ? `<div class="muted">${total} offset/type combination(s) match all ${anchors.length} samples${total > 40 ? ' (closest 40 shown — add samples to narrow down)' : ''}. Offsets are relative to the ${S.cands.mode === 'end' ? 'byte after each name field' : `start of each name field${anchors[0].prefix ? ` (its <code>${anchors[0].prefix}</code> length prefix)` : ''}`}.</div>
    <table class="t"><thead><tr><th class="num">Rel. offset</th><th>Type</th><th>Map to key</th><th></th></tr></thead><tbody>${list.map((c, i) => `<tr><td class="num">${c.relOffset}</td><td>${c.type}</td><td><input type="text" list="canon" data-ck="${i}" placeholder="e.g. age" style="width:150px"></td><td><button class="btn small" data-addf="${i}">Add field</button></td></tr>`).join('')}</tbody></table>
    <datalist id="canon">${CANONICAL_FIELDS.players.map(k => `<option value="${k}">`).join('')}</datalist>`
    : '<div class="warn">No offset holds all sample values with any integer type. Check the values, try other players, or the value may be stored scaled or encoded.</div>';
}

function addFieldFromCandidate(el, b) {
  const i = Number(b.dataset.addf);
  const c = S.cands.list[i];
  const key = el.querySelector(`[data-ck="${i}"]`).value.trim();
  if (!key) { toast('Enter the key this offset represents', 'err'); return; }
  const p = parseJson(el);
  if (!p) return;
  const ent = p.entities.players;
  if (!ent) { toast('The profile has no players entity', 'err'); return; }
  const nameField = ent.fields.find(f => f.key === 'name');
  if (ent.fields.some(f => f.key === key)) { toast(`Field ${key} already exists`, 'err'); return; }
  if (S.cands.mode === 'end') {
    if (!nameField) { toast('Add a "name" field to the profile first', 'err'); return; }
    if (c.relOffset < 0) { toast('Negative offsets from the name end cannot be expressed with "after"; use name-start mode', 'err'); return; }
    ent.fields.push({ key, type: c.type, at: { after: 'name', plus: c.relOffset }, editable: false });
    setJson(el, p);
    toast(`Added ${key} (${c.type}) ${c.relOffset} byte(s) after the name field. Set "editable": true only after confirming it in the game.`, 'ok');
    return;
  }
  const base = nameField && Number.isInteger(nameField.at) ? nameField.at : 0;
  ent.fields.push({ key, type: c.type, at: base + c.relOffset, editable: false });
  setJson(el, p);
  toast(`Added ${key} (${c.type}) at record offset ${base + c.relOffset}, relative to the name field at ${base}. Set "editable": true only after confirming it in the game.`, 'ok');
}

function readAlign(el) {
  S.align = { start: parseOff(el.querySelector('#aStart').value) ?? 0, stride: Math.max(1, Number(el.querySelector('#aStride').value) || 1), rows: Math.min(64, Math.max(1, Number(el.querySelector('#aRows').value) || 16)), width: Math.min(128, Math.max(8, Number(el.querySelector('#aWidth').value) || 64)) };
}

function drawAlign(el) {
  readAlign(el);
  const u8 = payload().data;
  const { start, stride, rows, width } = S.align;
  let out = '';
  for (let r = 0; r < rows; r++) {
    const o = start + r * stride;
    if (o >= u8.length) break;
    let cells = '', ascii = '';
    for (let k = 0; k < width && o + k < u8.length; k++) {
      const b = u8[o + k];
      cells += `<span class="b ${b === 0 ? 'z' : ''}" title="+${k}">${hex(b)}</span>`;
      ascii += b >= 0x20 && b < 0x7F ? String.fromCharCode(b) : '.';
    }
    out += `<div style="display:grid;grid-template-columns:76px repeat(${width},22px) 14px auto;white-space:nowrap"><span class="o">${hex(o, 8)}</span>${cells}<span></span><span class="a">${esc(ascii)}</span></div>`;
  }
  el.querySelector('#align').innerHTML = out || '<div class="dim">Start offset beyond payload</div>';
}

function doPreview(el) {
  const p = parseJson(el);
  if (!p) return null;
  const res = previewProfile(p);
  const box = el.querySelector('#preview');
  if (res.errors) { box.innerHTML = `<div class="notice err">${res.errors.map(esc).join('<br>')}</div>`; return null; }
  box.innerHTML = Object.entries(res.entities).map(([k, rows]) => {
    const fields = p.entities[k].fields.map(f => f.key);
    return `<div class="stack"><b>${esc(k)}: ${rows.length} record(s)</b>
      <div class="scroll" style="max-height:300px"><table class="t"><thead><tr><th>#</th><th>@</th>${fields.map(f => `<th>${esc(f)}</th>`).join('')}</tr></thead><tbody>
      ${rows.slice(0, 100).map(r => `<tr><td>${r.__index}</td><td class="mono dim">${r.__offset.toString(16)}</td>${fields.map(f => `<td>${esc(fmtVal(r[f]))}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>${rows.length > 100 ? `<div class="dim">first 100 of ${rows.length}</div>` : ''}</div>`;
  }).join('') + (res.issues.length ? `<div class="notice" style="margin-top:8px">${res.issues.map(i => `${esc(i.entity)}: ${esc(i.text)}`).join('<br>')}</div>` : '<div class="ok" style="margin-top:8px">No extraction errors.</div>');
  return p;
}

async function doSave(el, activate) {
  const p = doPreview(el);
  if (!p) return;
  try {
    const id = await saveProfile(p, S.editingId);
    S.editingId = id;
    toast('Profile saved', 'ok');
    if (activate) { setBusy('Extracting…'); try { await activateProfile(id); } finally { setBusy(null); } }
    else render(el, []);
  } catch (e) { toast(e.message, 'err'); }
}

export { FIXED_SIZES };
