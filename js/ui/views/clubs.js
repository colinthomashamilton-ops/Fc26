import { state, stageEdit, canEdit, boundsFor, attrMax } from '../../app/state.js';
import { esc, toast, on, fmtVal, emptyState } from '../dom.js';
import { strength, displayName } from '../../engine/analytics.js';
import { posText } from './players.js';

export const subtitle = 'Clubs, finances, staff, squads, transfer data and competitions';

const S = { tab: 'clubs', q: '' };

export function render(el, params) {
  const c = state.current;
  if (!c) { el.innerHTML = emptyState('No save open', 'Import a save first.', '<a class="btn primary" href="#/import">Save Importer</a>'); return; }
  if (!c.profile) { el.innerHTML = emptyState('No format profile active', 'Clubs, staff and competitions appear here once a profile maps them from the save bytes.', '<a class="btn primary" href="#/lab">Open Format Lab</a>'); return; }
  if (params[0] === 'club' && params[1] !== undefined) {
    const club = (c.entities.clubs || []).find(x => String(x.__index) === params[1]);
    if (club) return renderClub(el, club);
  }
  const tabs = [['clubs', 'Clubs', c.entities.clubs], ['staff', 'Staff', c.entities.staff], ['competitions', 'Competitions', c.entities.competitions], ['transfers', 'Transfers & contracts', c.entities.players]];
  el.innerHTML = `<div class="tabs">${tabs.map(([id, l, d]) => `<button data-tab="${id}" class="${S.tab === id ? 'active' : ''}">${l}${d ? ` <span class="dim">${d.length}</span>` : ' <span class="dim">—</span>'}</button>`).join('')}</div><div id="body"></div>`;
  on(el, '[data-tab]', 'click', (e, b) => { S.tab = b.dataset.tab; render(el, []); });
  const body = el.querySelector('#body');
  if (S.tab === 'transfers') return renderTransfers(body);
  const rows = c.entities[S.tab];
  if (!rows) { body.innerHTML = `<div class="notice">The active profile does not map <code>${S.tab}</code>. <a href="#/lab">Add it in the Format Lab</a>.</div>`; return; }
  const fields = c.profile.profile.entities[S.tab].fields.map(f => f.key);
  body.innerHTML = `<div class="card stack"><input type="search" id="q" placeholder="Search name" value="${esc(S.q)}"><div id="tbl"></div></div>`;
  const draw = () => {
    S.q = body.querySelector('#q').value;
    const q = S.q.toLowerCase();
    const list = rows.filter(r => !q || String(r.name ?? '').toLowerCase().includes(q)).slice(0, 500);
    body.querySelector('#tbl').innerHTML = `<div class="small muted">${list.length} shown${list.length === 500 ? ' (first 500)' : ''}</div><div class="scroll"><table class="t"><thead><tr>${fields.map(f => `<th>${esc(f)}</th>`).join('')}${S.tab === 'clubs' ? '<th class="num">Players</th>' : ''}</tr></thead><tbody>
      ${list.map(r => `<tr ${S.tab === 'clubs' ? `class="click" data-club="${r.__index}"` : ''}>${fields.map(f => `<td>${esc(fmtVal(r[f]))}</td>`).join('')}${S.tab === 'clubs' ? `<td class="num">${squadOf(r).length}</td>` : ''}</tr>`).join('')}
    </tbody></table></div>`;
  };
  body.querySelector('#q').addEventListener('input', draw);
  draw();
  on(body, '[data-club]', 'click', (e, tr) => { location.hash = `#/clubs/club/${tr.dataset.club}`; });
}

export function onState(reason) {
  if (['open', 'profile', 'saves'].includes(reason)) render(document.getElementById('view'), []);
}

function squadOf(club) {
  const players = state.current.entities.players || [];
  return players.filter(p => (club.id !== undefined && p.clubId === club.id) || (club.name !== undefined && p.clubName === club.name));
}
function staffOf(club) {
  const staff = state.current.entities.staff || [];
  return staff.filter(p => (club.id !== undefined && p.clubId === club.id) || (club.name !== undefined && p.clubName === club.name));
}

const money = v => (typeof v === 'number' ? v.toLocaleString() : fmtVal(v));

function renderClub(el, club) {
  const am = attrMax();
  const squad = squadOf(club);
  const staff = staffOf(club);
  const fin = ['balance', 'transferBudget', 'wageBudget'].filter(k => club[k] !== undefined);
  const wageBill = squad.every(p => typeof p.wage === 'number') && squad.length ? squad.reduce((a, p) => a + p.wage, 0) : null;
  const squadValue = squad.every(p => typeof p.value === 'number') && squad.length ? squad.reduce((a, p) => a + p.value, 0) : null;
  const input = key => {
    const e = canEdit('clubs', key);
    if (!e.editable) return `<span class="dim small" title="${esc(e.reason)}">🔒</span>`;
    const [lo, hi] = boundsFor('clubs', key);
    return `<input type="number" data-edit="${esc(key)}" value="${esc(club.__fields[key].raw)}" min="${lo}" max="${hi}" style="width:140px">`;
  };
  el.innerHTML = `
  <div class="row" style="margin-bottom:12px"><a class="btn small" href="#/clubs">← Clubs</a></div>
  <h1>${esc(club.name ?? `Club record #${club.__index}`)}</h1>
  <div class="grid g3">
    <div class="card"><h3>Club information</h3><table class="t"><tbody>${Object.keys(club.__fields).filter(k => !fin.includes(k)).map(k => `<tr><td class="muted">${esc(k)}</td><td>${esc(fmtVal(club[k]))}</td><td>${canEdit('clubs', k).editable ? input(k) : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h3>Finances</h3>${fin.length ? `<table class="t"><tbody>${fin.map(k => `<tr><td class="muted">${esc(k)}</td><td class="num">${money(club[k])}${club.__original && k in club.__original ? ` <span class="dim">(was ${money(club.__original[k])})</span>` : ''}</td><td>${input(k)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No finance fields (balance, transferBudget, wageBudget) are mapped.</div>'}
      ${wageBill !== null ? `<div class="small" style="margin-top:8px">Squad wage bill: <b>${money(wageBill)}</b></div>` : ''}${squadValue !== null ? `<div class="small">Squad value: <b>${money(squadValue)}</b></div>` : ''}
      <div class="small dim" style="margin-top:6px">Units are as stored in the save; the editor does not convert currency.</div></div>
    <div class="card"><h3>Staff (${staff.length})</h3>${state.current.entities.staff ? (staff.length ? `<table class="t"><tbody>${staff.map(s => `<tr><td>${esc(s.name ?? '—')}</td><td class="muted">${esc(fmtVal(s.role))}</td><td class="num">${fmtVal(s.ca)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No staff linked to this club.</div>') : '<div class="muted small">Staff are not mapped.</div>'}</div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Squad (${squad.length})</h3>
    ${squad.length ? `<table class="t"><thead><tr><th>Player</th><th>Positions</th><th class="num">Age</th><th class="num">Rating</th><th class="num">Value</th><th class="num">Wage</th><th>Contract</th></tr></thead><tbody>${squad.sort((a, b) => (strength(b, am).value ?? -1) - (strength(a, am).value ?? -1)).map(p => `<tr class="click" onclick="location.hash='#/players/${encodeURIComponent(p.__key)}'"><td>${esc(displayName(p))}</td><td class="muted">${esc(posText(p))}</td><td class="num">${fmtVal(p.age)}</td><td class="num">${strength(p, am).value ?? '—'}</td><td class="num">${money(p.value)}</td><td class="num">${money(p.wage)}</td><td>${fmtVal(p.contractEnd)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No players link to this club (needs player <code>clubId</code> matching club <code>id</code>, or <code>clubName</code> matching <code>name</code>).</div>'}
  </div>`;
  on(el, '[data-edit]', 'change', async (e, inp) => {
    try { await stageEdit('clubs', club, inp.dataset.edit, inp.value); toast(`Staged ${inp.dataset.edit} = ${inp.value} (backup saved)`, 'ok'); renderClub(el, club); }
    catch (err) { toast(err.message, 'err'); inp.value = club.__fields[inp.dataset.edit].raw; }
  });
}

function renderTransfers(body) {
  const players = state.current.entities.players;
  if (!players) { body.innerHTML = '<div class="notice">Players are not mapped.</div>'; return; }
  const has = k => players.some(p => p[k] !== undefined);
  if (!has('value') && !has('wage') && !has('contractEnd')) {
    body.innerHTML = '<div class="notice">Transfer data needs player <code>value</code>, <code>wage</code> or <code>contractEnd</code> fields. The active profile maps none of them. Transfer history is not extracted.</div>';
    return;
  }
  const am = attrMax();
  const byValue = has('value') ? [...players].filter(p => typeof p.value === 'number').sort((a, b) => b.value - a.value).slice(0, 25) : [];
  const ce = has('contractEnd') ? [...players].filter(p => p.contractEnd !== undefined && p.contractEnd !== null).sort((a, b) => (a.contractEnd > b.contractEnd ? 1 : -1)).slice(0, 25) : [];
  body.innerHTML = `<div class="grid g2">
    <div class="card"><h3>Most valuable players</h3>${byValue.length ? `<table class="t"><tbody>${byValue.map(p => `<tr class="click" onclick="location.hash='#/players/${encodeURIComponent(p.__key)}'"><td>${esc(displayName(p))}</td><td class="muted">${esc(p.__clubName ?? '')}</td><td class="num">${money(p.value)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">Value not mapped.</div>'}</div>
    <div class="card"><h3>Earliest contract expiries</h3>${ce.length ? `<table class="t"><tbody>${ce.map(p => `<tr class="click" onclick="location.hash='#/players/${encodeURIComponent(p.__key)}'"><td>${esc(displayName(p))}</td><td class="muted">${esc(p.__clubName ?? '')}</td><td class="num">${strength(p, am).value ?? '—'}</td><td>${esc(fmtVal(p.contractEnd))}</td></tr>`).join('')}</tbody></table><div class="small dim">Sorted by the stored contract value as-is (raw encoding).</div>` : '<div class="muted small">Contract end not mapped.</div>'}</div>
  </div>`;
}
