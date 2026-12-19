import { state, stageEdit, canEdit, boundsFor, attrMax } from '../../app/state.js';
import { esc, toast, on, fmtVal, emptyState, attrClass, radarChart } from '../dom.js';
import { ATTRIBUTE_GROUPS, PERSONALITY_KEYS, POSITIONS, strength, bestRoles, personality, positionSuitability, displayName, parsePositionString, getAttr } from '../../engine/analytics.js';

export const subtitle = 'Search, filter, inspect, compare and edit extracted players';

const F = { q: '', club: '', pos: '', ageMin: '', ageMax: '', caMin: '', sort: 'rating', dir: -1, page: 0, compare: [] };
const PAGE = 100;

export function noDataState(el, what = 'players') {
  const c = state.current;
  if (!c) { el.innerHTML = emptyState('No save open', 'Import a save in the Save Importer first.', '<a class="btn primary" href="#/import">Save Importer</a>'); return true; }
  if (!c.profile) { el.innerHTML = emptyState('No format profile active', `This save's ${what} have not been extracted. The editor only shows data that a profile maps from the file's bytes, so nothing here is estimated or made up.`, '<a class="btn primary" href="#/lab">Open Format Lab</a>'); return true; }
  if (!c.entities[what]) { el.innerHTML = emptyState(`${what[0].toUpperCase() + what.slice(1)} not mapped`, `The active profile “${esc(c.profile.profile.name)}” does not declare a <code>${what}</code> entity.`, '<a class="btn primary" href="#/lab">Extend the profile</a>'); return true; }
  return false;
}

export function render(el, params) {
  if (noDataState(el)) return;
  if (params[0] === 'compare') return renderCompare(el);
  if (params[0]) {
    const p = state.current.entities.players.find(x => x.__key === params[0]);
    if (p) return renderDetail(el, p);
  }
  renderList(el);
}

export function onState(reason) {
  if (['open', 'profile', 'saves'].includes(reason)) { F.compare = []; render(document.getElementById('view'), []); }
}

function rows() {
  const am = attrMax();
  const all = state.current.entities.players;
  const q = F.q.toLowerCase();
  let list = all.map(p => ({ p, rating: strength(p, am).value, pers: personality(p, am), role: bestRoles(p, am)[0] }));
  list = list.filter(({ p }) => {
    if (q && !displayName(p).toLowerCase().includes(q)) return false;
    if (F.club && String(p.__clubName ?? p.clubId ?? '') !== F.club) return false;
    if (F.pos && (positionSuitability(p, F.pos) ?? 0) < 0.99) return false;
    if (F.ageMin !== '' && !(p.age >= Number(F.ageMin))) return false;
    if (F.ageMax !== '' && !(p.age <= Number(F.ageMax))) return false;
    if (F.caMin !== '' && !(p.ca >= Number(F.caMin))) return false;
    return true;
  });
  const key = { name: x => displayName(x.p), club: x => String(x.p.__clubName ?? x.p.clubId ?? ''), age: x => x.p.age, ca: x => x.p.ca, pa: x => x.p.pa, rating: x => x.rating, role: x => x.role?.rating, pers: x => x.pers?.score }[F.sort];
  list.sort((a, b) => {
    const va = key(a), vb = key(b);
    if (va === vb) return 0;
    if (va === undefined || va === null) return 1;
    if (vb === undefined || vb === null) return -1;
    return (va > vb ? 1 : -1) * F.dir;
  });
  return list;
}

function renderList(el) {
  const c = state.current;
  const all = c.entities.players;
  const has = k => all.some(p => p[k] !== undefined);
  const clubs = [...new Set(all.map(p => p.__clubName ?? p.clubId).filter(v => v !== undefined))].sort((a, b) => String(a).localeCompare(String(b)));
  const hasPos = all.some(p => parsePositionString(p.positions).length || POSITIONS.some(x => typeof p[`pos.${x}`] === 'number'));
  el.innerHTML = `
  <div class="card stack">
    <div class="row">
      <input type="search" id="q" placeholder="Search name" value="${esc(F.q)}" style="flex:1;min-width:180px">
      ${clubs.length ? `<select id="club"><option value="">All clubs</option>${clubs.map(cl => `<option ${String(cl) === F.club ? 'selected' : ''}>${esc(cl)}</option>`).join('')}</select>` : ''}
      ${hasPos ? `<select id="pos"><option value="">Any position</option>${POSITIONS.map(p => `<option ${p === F.pos ? 'selected' : ''}>${p}</option>`).join('')}</select>` : ''}
      ${has('age') ? `<input type="number" id="ageMin" placeholder="Age ≥" value="${esc(F.ageMin)}" style="width:80px"><input type="number" id="ageMax" placeholder="Age ≤" value="${esc(F.ageMax)}" style="width:80px">` : ''}
      ${has('ca') ? `<input type="number" id="caMin" placeholder="CA ≥" value="${esc(F.caMin)}" style="width:80px">` : ''}
      <button class="btn" id="cmp" ${F.compare.length < 2 ? 'disabled' : ''}>Compare (${F.compare.length}/3)</button>
    </div>
    <div id="tbl"></div>
  </div>`;
  const upd = () => { F.page = 0; drawTable(el); };
  const bind = (id, k) => el.querySelector(id)?.addEventListener('input', e => { F[k] = e.target.value; upd(); });
  bind('#q', 'q'); bind('#club', 'club'); bind('#pos', 'pos'); bind('#ageMin', 'ageMin'); bind('#ageMax', 'ageMax'); bind('#caMin', 'caMin');
  el.querySelector('#cmp').addEventListener('click', () => { location.hash = '#/players/compare'; });
  drawTable(el);
}

function drawTable(el) {
  const list = rows();
  const all = state.current.entities.players;
  const has = k => all.some(p => p[k] !== undefined);
  const cols = [['name', 'Player'], ['club', 'Club'], has('age') && ['age', 'Age', 1], ['pos', 'Positions', 0, true], has('ca') && ['ca', 'CA', 1], has('pa') && ['pa', 'PA', 1], ['rating', 'Rating', 1], ['role', 'Best role', 1], ['pers', 'Personality', 1]].filter(Boolean);
  const page = list.slice(F.page * PAGE, (F.page + 1) * PAGE);
  const pages = Math.ceil(list.length / PAGE);
  const box = el.querySelector('#tbl');
  box.innerHTML = `<div class="row between small muted" style="margin-bottom:6px"><span>${list.length} of ${all.length} players</span>
    <span class="row">${pages > 1 ? `<button class="btn small" data-pg="-1" ${F.page ? '' : 'disabled'}>◀</button> page ${F.page + 1}/${pages} <button class="btn small" data-pg="1" ${F.page < pages - 1 ? '' : 'disabled'}>▶</button>` : ''}</span></div>
  <div class="scroll"><table class="t"><thead><tr><th></th>${cols.map(([k, l, n, nosort]) => `<th class="${n ? 'num' : ''} ${nosort ? '' : 'sort'}" ${nosort ? '' : `data-sort="${k}"`}>${l}${F.sort === k ? (F.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>
  ${page.map(({ p, rating, pers, role }) => `<tr class="click" data-key="${esc(p.__key)}">
    <td><input type="checkbox" data-cmp="${esc(p.__key)}" ${F.compare.includes(p.__key) ? 'checked' : ''} title="Select for comparison"></td>
    <td><b>${esc(displayName(p))}</b>${p.__original ? ' <span class="pill warn">edited</span>' : ''}</td>
    <td class="muted">${esc(p.__clubName ?? p.clubId ?? '—')}</td>
    ${has('age') ? `<td class="num">${fmtVal(p.age)}</td>` : ''}
    <td class="muted">${esc(posText(p))}</td>
    ${has('ca') ? `<td class="num">${fmtVal(p.ca)}</td>` : ''}
    ${has('pa') ? `<td class="num">${fmtVal(p.pa)}</td>` : ''}
    <td class="num">${rating ?? '—'}</td>
    <td class="num">${role ? `${esc(role.role.name)} <b>${role.rating}</b>` : '<span class="dim">—</span>'}</td>
    <td class="num">${pers ? `${esc(pers.label)} <b>${pers.score}</b>` : '<span class="dim">—</span>'}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="small dim" style="margin-top:6px">Rating, role and personality columns are editor models computed from mapped fields; “—” means the inputs are not mapped.</div>`;
  on(box, '[data-sort]', 'click', (e, th) => { const k = th.dataset.sort; F.dir = F.sort === k ? -F.dir : -1; F.sort = k; drawTable(el); });
  on(box, '[data-pg]', 'click', (e, b) => { F.page += Number(b.dataset.pg); drawTable(el); });
  box.onclick = e => {
    if (e.target.matches('[data-cmp]')) {
      const k = e.target.dataset.cmp;
      if (e.target.checked) { if (F.compare.length >= 3) { e.target.checked = false; toast('Compare up to 3 players', 'err'); return; } F.compare.push(k); } else F.compare = F.compare.filter(x => x !== k);
      const b = el.querySelector('#cmp'); b.textContent = `Compare (${F.compare.length}/3)`; b.disabled = F.compare.length < 2;
      return;
    }
    const tr = e.target.closest('[data-key]');
    if (tr) location.hash = `#/players/${encodeURIComponent(tr.dataset.key)}`;
  };
}

export function posText(p) {
  const list = parsePositionString(p.positions);
  if (list.length) return list.join(', ');
  const rated = POSITIONS.filter(x => typeof p[`pos.${x}`] === 'number' && positionSuitability(p, x) >= 0.75);
  return rated.length ? rated.join(', ') : (p.positions !== undefined ? fmtVal(p.positions) : '—');
}

function editableInput(p, key) {
  const e = canEdit('players', key);
  if (!e.editable) return null;
  const [lo, hi] = boundsFor('players', key);
  return `<input type="number" class="edit" data-edit="${esc(key)}" value="${esc(p.__fields[key].raw)}" min="${lo}" max="${hi}" style="width:64px;padding:2px 6px" title="Editable ${lo}–${hi}${e.raw ? ' (raw stored value)' : ''}">`;
}

function renderDetail(el, p) {
  const am = attrMax();
  const roles = bestRoles(p, am);
  const pers = personality(p, am);
  const st = strength(p, am);
  const mappedAttrs = Object.entries(ATTRIBUTE_GROUPS).map(([g, keys]) => [g, keys.filter(k => p[`attr.${k}`] !== undefined)]).filter(([, k]) => k.length);
  const persKeys = PERSONALITY_KEYS.filter(k => p[`pers.${k}`] !== undefined);
  const otherKeys = Object.keys(p.__fields).filter(k => !k.startsWith('attr.') && !k.startsWith('pers.'));
  const edits = state.current.edits.filter(e => e.payload === p.__payload && Object.values(p.__fields).some(f => f.offset === e.fieldOffset));
  const groups = Object.keys(ATTRIBUTE_GROUPS).filter(g => mappedAttrs.some(([x]) => x === g));

  el.innerHTML = `
  <div class="row" style="margin-bottom:12px"><a class="btn small" href="#/players">← All players</a><a class="btn small" href="#/development/${encodeURIComponent(p.__key)}">Development</a></div>
  <div class="grid g3">
    <div class="card stack span2">
      <div class="row between"><div><h1 style="margin:0">${esc(displayName(p))}</h1><div class="muted">${esc(p.__clubName ?? p.clubId ?? 'Club not mapped')} · ${p.age !== undefined ? `age ${p.age}` : 'age not mapped'} · ${esc(posText(p))}${p.nationality !== undefined ? ` · ${esc(fmtVal(p.nationality))}` : ''}</div></div>
        ${edits.length ? `<span class="pill warn">${edits.length} pending edit(s)</span>` : ''}</div>
      <div class="grid g3">
        ${abilityBox('Current ability', p, 'ca')}
        ${abilityBox('Potential ability', p, 'pa')}
        <div class="card tight"><div class="small muted">Editor rating</div><div style="font-size:22px;font-weight:700">${st.value ?? '—'}</div><div class="small dim">${st.source ? `from ${st.source}` : 'no CA or attributes mapped'}</div></div>
      </div>
      ${mappedAttrs.length ? `<div class="grid g${Math.min(3, mappedAttrs.length)}">${mappedAttrs.map(([g, keys]) => `<div><h3>${g}</h3>${keys.map(k => attrRow(p, `attr.${k}`, k, am)).join('')}</div>`).join('')}</div>` : '<div class="muted">No attribute fields are mapped by the active profile.</div>'}
    </div>
    <div class="stack">
      <div class="card"><h3>Personality</h3>${pers ? `<div style="font-size:18px;font-weight:650">${esc(pers.label)}</div><div class="muted small">Score ${pers.score}/100 (editor model, ${Math.round(pers.coverage * 100)}% of inputs mapped)</div>` : '<div class="muted small">Needs mapped hidden attributes (professionalism, determination, ambition…).</div>'}
        ${persKeys.map(k => attrRow(p, `pers.${k}`, k, am)).join('')}</div>
      <div class="card"><h3>Role suitability</h3>${roles.length ? roles.slice(0, 8).map(r => `<div class="attr"><div><div class="small">${esc(r.role.name)} <span class="dim">${r.role.pos.join('/')}</span></div><div class="bar"><i style="width:${r.rating}%"></i></div></div><div class="v">${r.rating}</div></div>`).join('') + '<div class="small dim">Weighted key attributes, 0–100 (editor model).</div>' : '<div class="muted small">Needs at least 60% of a role\'s key attributes mapped.</div>'}</div>
      <div class="card"><h3>Position suitability</h3>${positionGrid(p)}</div>
    </div>
  </div>
  ${groups.length >= 3 ? `<div class="card" style="margin-top:14px"><h3>Attribute profile</h3>${radarChart(groups, [{ name: displayName(p), color: '#2fd08a', values: groups.map(g => avg(p, ATTRIBUTE_GROUPS[g], am)) }])}</div>` : ''}
  <div class="card" style="margin-top:14px"><h3>All mapped fields</h3>
    <table class="t"><thead><tr><th>Key</th><th>Value</th><th>Type</th><th>Offset</th><th>Edit</th></tr></thead><tbody>
    ${Object.entries(p.__fields).map(([k, f]) => { const e = canEdit('players', k); return `<tr><td>${esc(k)}</td><td>${esc(fmtVal(p[k]))}${p.__original && k in p.__original ? ` <span class="dim">(was ${esc(p.__original[k])})</span>` : ''}</td><td class="mono">${f.type}</td><td class="mono dim">${esc(p.__payload)} @0x${f.offset.toString(16)}</td><td>${e.editable ? editableInput(p, k) : `<span class="dim small" title="${esc(e.reason)}">🔒 ${esc(e.reason)}</span>`}</td></tr>`; }).join('')}
    </tbody></table>
    ${otherKeys.length ? '' : ''}
  </div>`;

  on(el, '[data-edit]', 'change', async (e, inp) => {
    try { await stageEdit('players', p, inp.dataset.edit, inp.value); toast(`Staged ${inp.dataset.edit} = ${inp.value} (backup saved)`, 'ok'); renderDetail(el, p); }
    catch (err) { toast(err.message, 'err'); inp.value = p.__fields[inp.dataset.edit].raw; }
  });
}

function avg(p, keys, am) {
  const v = keys.map(k => getAttr(p, k)).filter(x => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length / am : 0;
}

function abilityBox(label, p, key) {
  if (p[key] === undefined) return `<div class="card tight"><div class="small muted">${label}</div><div class="dim">not mapped</div></div>`;
  const inp = editableInput(p, key);
  return `<div class="card tight"><div class="small muted">${label}</div><div class="row"><span style="font-size:22px;font-weight:700">${fmtVal(p[key])}</span>${inp || ''}</div><div class="bar" style="margin-top:6px"><i style="width:${Math.min(100, p[key] / 200 * 100)}%"></i></div></div>`;
}

function attrRow(p, key, label, am) {
  const v = p[key];
  const inp = editableInput(p, key);
  const cls = typeof v === 'number' ? attrClass(v, am) : '';
  return `<div class="attr" style="grid-template-columns:1fr ${inp ? '74px' : '34px'}"><div><div class="small">${esc(label.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()))}${p.__original && key in p.__original ? ' <span class="warn">•</span>' : ''}</div><div class="bar"><i class="${cls}" style="width:${typeof v === 'number' ? Math.min(100, v / am * 100) : 0}%;background:currentColor"></i></div></div><div class="v ${cls}">${inp || fmtVal(v)}</div></div>`;
}

function positionGrid(p) {
  const any = POSITIONS.some(x => positionSuitability(p, x) !== null);
  if (!any) return '<div class="muted small">Positions are not mapped.</div>';
  const layout = [['', 'ST', ''], ['AML', 'AMC', 'AMR'], ['ML', 'MC', 'MR'], ['WBL', 'DM', 'WBR'], ['DL', 'DC', 'DR'], ['', 'GK', '']];
  return `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">${layout.flat().map(x => {
    if (!x) return '<div></div>';
    const s = positionSuitability(p, x) ?? 0;
    const bg = s >= 0.99 ? '#1f7a52' : s >= 0.75 ? '#1d5a40' : s >= 0.5 ? '#3a4a2a' : 'var(--bg2)';
    return `<div style="background:${bg};border-radius:6px;text-align:center;padding:6px 0;font-size:12px" title="${x}: ${Math.round(s * 100)}%">${x}</div>`;
  }).join('')}</div>`;
}

function renderCompare(el) {
  const am = attrMax();
  const ps = F.compare.map(k => state.current.entities.players.find(p => p.__key === k)).filter(Boolean);
  if (ps.length < 2) { el.innerHTML = emptyState('Select players to compare', 'Tick 2–3 players in the Player Database.', '<a class="btn primary" href="#/players">Player Database</a>'); return; }
  const colors = ['#2fd08a', '#4ea3ff', '#f0b34a'];
  const groups = Object.keys(ATTRIBUTE_GROUPS).filter(g => ps.some(p => ATTRIBUTE_GROUPS[g].some(k => getAttr(p, k) !== null)));
  const attrs = Object.values(ATTRIBUTE_GROUPS).flat().filter(k => ps.some(p => getAttr(p, k) !== null));
  const line = (label, f) => `<tr><td>${label}</td>${ps.map(p => `<td class="num">${f(p) ?? '—'}</td>`).join('')}</tr>`;
  el.innerHTML = `<div class="row" style="margin-bottom:12px"><a class="btn small" href="#/players">← All players</a></div>
  <div class="grid g2">
    <div class="card"><table class="t"><thead><tr><th></th>${ps.map((p, i) => `<th class="num" style="color:${colors[i]}">${esc(displayName(p))}</th>`).join('')}</tr></thead><tbody>
      ${line('Club', p => esc(p.__clubName ?? p.clubId))}${line('Age', p => p.age)}${line('Positions', p => esc(posText(p)))}${line('CA', p => p.ca)}${line('PA', p => p.pa)}
      ${line('Editor rating', p => strength(p, am).value)}${line('Best role', p => { const r = bestRoles(p, am)[0]; return r ? `${esc(r.role.name)} ${r.rating}` : null; })}${line('Personality', p => { const x = personality(p, am); return x ? `${esc(x.label)} ${x.score}` : null; })}
      ${attrs.map(k => { const vals = ps.map(p => getAttr(p, k)); const mx = Math.max(...vals.filter(v => v !== null)); return `<tr><td>${esc(k)}</td>${vals.map(v => `<td class="num ${v === mx && vals.filter(x => x === mx).length === 1 ? 'ok' : ''}">${v ?? '—'}</td>`).join('')}</tr>`; }).join('')}
    </tbody></table></div>
    <div class="card">${groups.length >= 3 ? radarChart(groups, ps.map((p, i) => ({ name: displayName(p), color: colors[i], values: groups.map(g => avg(p, ATTRIBUTE_GROUPS[g], am)) })), 320) : '<div class="muted">A radar needs attributes from at least three groups.</div>'}</div>
  </div>`;
}
