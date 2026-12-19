import { state, attrMax } from '../../app/state.js';
import { esc, lineChart, emptyState, fmtDate } from '../dom.js';
import { projectDevelopment, trainingPlan, bestRoles, personality, historicalComparables, displayName, getAttr } from '../../engine/analytics.js';
import { noDataState, posText } from './players.js';

export const subtitle = 'Projections, CA/PA tracking across saves, personality influence and training focus';

let query = '';

export function render(el, params) {
  if (noDataState(el)) return;
  const players = state.current.entities.players;
  const p = params[0] && players.find(x => x.__key === params[0]);
  if (p) return renderPlayer(el, p);
  const am = attrMax();
  const hasCaPa = players.some(x => typeof x.ca === 'number' && typeof x.pa === 'number');
  const prospects = hasCaPa
    ? players.filter(x => typeof x.ca === 'number' && typeof x.pa === 'number' && (x.age === undefined || x.age <= 23)).sort((a, b) => (b.pa - b.ca) - (a.pa - a.ca) || b.pa - a.pa).slice(0, 25)
    : [];
  const snaps = state.current.snapshots;
  el.innerHTML = `
  <div class="grid g2">
    <div class="card stack"><h3>Find a player</h3>
      <input type="search" id="q" placeholder="Name" value="${esc(query)}"><div id="res" class="small"></div></div>
    <div class="card stack"><h3>CA/PA tracking</h3>
      <div class="small muted">Each imported save in the career “${esc(state.current.save.career)}” stores a snapshot of player CA/PA when a profile extracts them. Import later saves from the same career to track real progression.</div>
      ${snaps.length ? `<table class="t"><thead><tr><th>Snapshot</th><th>Imported</th><th class="num">Players</th></tr></thead><tbody>${snaps.map(s => `<tr><td>${esc(s.label)}</td><td class="muted">${fmtDate(s.createdAt)}</td><td class="num">${s.players.length}</td></tr>`).join('')}</tbody></table>` : '<div class="dim small">No snapshots yet (needs CA or PA mapped).</div>'}
    </div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Top prospects (age ≤ 23, largest PA − CA headroom)</h3>
    ${prospects.length ? `<table class="t"><thead><tr><th>Player</th><th>Club</th><th class="num">Age</th><th class="num">CA</th><th class="num">PA</th><th class="num">Headroom</th><th class="num">Projected peak</th><th>Personality</th></tr></thead><tbody>
    ${prospects.map(x => { const pr = projectDevelopment(x, 8, am); const pe = personality(x, am); return `<tr class="click" onclick="location.hash='#/development/${encodeURIComponent(x.__key)}'"><td><b>${esc(displayName(x))}</b></td><td class="muted">${esc(x.__clubName ?? x.clubId ?? '—')}</td><td class="num">${x.age ?? '—'}</td><td class="num">${x.ca}</td><td class="num">${x.pa}</td><td class="num ok">+${x.pa - x.ca}</td><td class="num">${pr ? `${pr.peak.ca} @ ${pr.peak.age}` : '—'}</td><td>${pe ? esc(pe.label) : '<span class="dim">—</span>'}</td></tr>`; }).join('')}
    </tbody></table>` : '<div class="muted small">Prospect ranking needs both CA and PA mapped by the active profile.</div>'}
  </div>`;
  const draw = () => {
    query = el.querySelector('#q').value;
    const q = query.toLowerCase();
    const res = q ? players.filter(x => displayName(x).toLowerCase().includes(q)).slice(0, 15) : [];
    el.querySelector('#res').innerHTML = res.map(x => `<div><a href="#/development/${encodeURIComponent(x.__key)}">${esc(displayName(x))}</a> <span class="dim">${esc(x.__clubName ?? '')}</span></div>`).join('') || (q ? '<span class="dim">No match</span>' : '');
  };
  el.querySelector('#q').addEventListener('input', draw);
  draw();
}

function renderPlayer(el, p) {
  const am = attrMax();
  const proj = projectDevelopment(p, 8, am);
  const plan = trainingPlan(p, am);
  const roles = bestRoles(p, am);
  const pers = personality(p, am);
  const snaps = state.current.snapshots;
  const history = snaps.map(s => ({ s, r: s.players.find(x => x.key === p.__key) })).filter(x => x.r && typeof x.r.ca === 'number');
  const comps = historicalComparables(p, snaps);

  const series = [];
  if (proj) {
    series.push({ name: 'Projected CA (model)', color: '#4ea3ff', dashed: true, points: proj.points.map(x => ({ x: x.age, y: x.ca })) });
    series.push({ name: 'PA', color: '#a98bff', dashed: true, points: proj.points.map(x => ({ x: x.age, y: p.pa })) });
  }
  if (history.length && history.some(h => typeof h.r.age === 'number')) series.push({ name: 'Recorded CA', color: '#2fd08a', points: history.filter(h => typeof h.r.age === 'number').map(h => ({ x: h.r.age, y: h.r.ca })) });

  el.innerHTML = `
  <div class="row" style="margin-bottom:12px"><a class="btn small" href="#/development">← Development</a><a class="btn small" href="#/players/${encodeURIComponent(p.__key)}">Player profile</a></div>
  <h1>${esc(displayName(p))}</h1><div class="muted" style="margin-bottom:12px">${esc(p.__clubName ?? '')} · ${p.age !== undefined ? `age ${p.age}` : 'age not mapped'} · ${esc(posText(p))} · CA ${p.ca ?? '—'} · PA ${p.pa ?? '—'}</div>
  <div class="grid g3">
    <div class="card span2"><h3>Development projection</h3>
      ${series.length ? lineChart(series, { xLabel: 'age', yLabel: 'ability', yMin: 0, yMax: 200 }) : ''}
      ${proj ? `<div class="small muted">Model: yearly growth by age band (fast until 20, slowing to a plateau at 28–30, decline after 30), capped at PA, scaled ×${proj.multiplier.toFixed(2)} by personality. Projected peak <b>${proj.peak.ca}</b> at age ${proj.peak.age}; headroom ${proj.headroom}. This is the editor's estimate, not the game's development engine.</div>` : '<div class="muted">A projection needs age, CA and PA mapped by the active profile.</div>'}
    </div>
    <div class="card"><h3>Personality influence</h3>
      ${pers ? `<div style="font-size:18px;font-weight:650">${esc(pers.label)}</div><div class="small muted">Score ${pers.score}/100 → growth multiplier ×${(0.7 + 0.6 * pers.score / 100).toFixed(2)}</div>
        <div class="small" style="margin-top:8px">${['professionalism', 'determination', 'ambition', 'pressure', 'temperament'].map(k => p[`pers.${k}`] !== undefined ? `<div class="row between"><span>${k}</span><b>${p[`pers.${k}`]}</b></div>` : '').join('')}</div>
        <div class="small dim" style="margin-top:6px">Professionalism and determination carry the most weight; low values slow projected growth.</div>` : '<div class="muted small">Hidden personality attributes are not mapped; projections use a neutral multiplier (×1.00).</div>'}
    </div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Training recommendations</h3>
      ${plan ? `<div>Best role: <b>${esc(plan.role.name)}</b> (${plan.rating})</div><div class="small muted" style="margin:6px 0">Focus on the key attributes for this role with the most room to grow:</div>
        <table class="t"><thead><tr><th>Attribute</th><th class="num">Now</th><th class="num">Role weight</th></tr></thead><tbody>${plan.focus.map(f => `<tr><td>${esc(f.attr)}</td><td class="num">${f.value}</td><td class="num">${'●'.repeat(f.weight)}</td></tr>`).join('')}</tbody></table>
        ${typeof p.age === 'number' && p.age >= 30 ? '<div class="small warn" style="margin-top:6px">At 30+, physical attributes tend to decline; prioritise mental and technical focus and manage workload.</div>' : ''}` : '<div class="muted small">Needs mapped attributes.</div>'}
    </div>
    <div class="card"><h3>Role development</h3>
      ${roles.length ? `<table class="t"><thead><tr><th>Role</th><th class="num">Rating</th><th>Biggest gap</th></tr></thead><tbody>${roles.slice(0, 6).map(r => { const gap = Object.entries(r.role.w).map(([a, w]) => ({ a, w, v: getAttr(p, a) })).filter(x => x.v !== null).sort((x, y) => (am - y.v) * y.w - (am - x.v) * x.w)[0]; return `<tr><td>${esc(r.role.name)}</td><td class="num">${r.rating}</td><td class="muted">${gap ? `${esc(gap.a)} (${gap.v})` : '—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="muted small">Needs mapped attributes.</div>'}
    </div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Recorded CA/PA history</h3>
      ${history.length ? `<table class="t"><thead><tr><th>Save</th><th class="num">Age</th><th class="num">CA</th><th class="num">PA</th></tr></thead><tbody>${history.map(h => `<tr><td>${esc(h.s.label)}</td><td class="num">${h.r.age ?? '—'}</td><td class="num">${h.r.ca}</td><td class="num">${h.r.pa ?? '—'}</td></tr>`).join('')}</tbody></table>${history.length > 1 ? `<div class="small muted" style="margin-top:6px">Change across snapshots: <b>${history[history.length - 1].r.ca - history[0].r.ca >= 0 ? '+' : ''}${history[history.length - 1].r.ca - history[0].r.ca} CA</b></div>` : '<div class="small dim">Import a later save from this career to see progression.</div>'}` : '<div class="muted small">No snapshot holds this player yet.</div>'}
    </div>
    <div class="card"><h3>Historical comparisons</h3>
      ${comps.length ? `<div class="small muted">Players from an earlier snapshot who were the same age with similar CA (±10), and what they reached by the latest snapshot:</div><table class="t"><thead><tr><th>Player</th><th class="num">Then</th><th class="num">Latest</th><th class="num">Gain</th></tr></thead><tbody>${comps.map(c => `<tr><td>${esc(c.name)}</td><td class="num">${c.from.ca} @ ${c.from.age}</td><td class="num">${c.to.ca} @ ${c.to.age ?? '—'}</td><td class="num ${c.gain >= 0 ? 'ok' : 'err'}">${c.gain >= 0 ? '+' : ''}${c.gain}</td></tr>`).join('')}</tbody></table>` : `<div class="muted small">${snaps.length < 2 ? 'Needs at least two snapshots from the same career (import a later save).' : 'No comparable players were found in earlier snapshots.'}</div>`}
    </div>
  </div>`;
}

export { emptyState };
