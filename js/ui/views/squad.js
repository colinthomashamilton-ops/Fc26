import { state, attrMax } from '../../app/state.js';
import { esc, on } from '../dom.js';
import { FORMATIONS, POSITIONS, bestEleven, depthChart, squadProfile, ageProfile, lineBalance, strength, displayName, bestRoles } from '../../engine/analytics.js';
import { noDataState, posText } from './players.js';

export const subtitle = 'Starting XI, depth charts, rankings, strengths and squad balance';

const S = { club: null, formation: '4-3-3' };

const COORDS = {
  GK: [50, 92], DR: [85, 74], DC: [50, 76], DL: [15, 74], WBR: [88, 60], WBL: [12, 60], DM: [50, 62],
  MR: [85, 46], MC: [50, 48], ML: [15, 46], AMR: [80, 28], AMC: [50, 30], AML: [20, 28], ST: [50, 12],
};

export function render(el) {
  if (noDataState(el)) return;
  const players = state.current.entities.players;
  const clubs = new Map();
  for (const p of players) {
    const k = p.__clubName ?? p.clubId;
    if (k === undefined || k === null) continue;
    clubs.set(String(k), (clubs.get(String(k)) || 0) + 1);
  }
  if (!clubs.size) {
    el.innerHTML = `<div class="notice">Squads need a club field on players (<code>clubId</code> or <code>clubName</code>). The active profile does not map one, so players cannot be grouped into squads. <a href="#/lab">Extend the profile</a>.</div>`;
    return;
  }
  const clubList = [...clubs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!S.club || !clubs.has(S.club)) S.club = clubList.sort((a, b) => b[1] - a[1])[0][0];
  const squad = players.filter(p => String(p.__clubName ?? p.clubId) === S.club);
  const am = attrMax();
  const rated = squad.filter(p => strength(p, am).value !== null);
  const { xi, bench } = bestEleven(squad, S.formation, am);
  const chart = depthChart(squad, am);
  const prof = squadProfile(squad, players, am);
  const ages = ageProfile(squad);
  const lines = lineBalance(squad);
  const slotCount = {};
  const placed = xi.map(s => {
    slotCount[s.pos] = (slotCount[s.pos] || 0) + 1;
    const same = FORMATIONS[S.formation].filter(x => x === s.pos).length;
    const idx = slotCount[s.pos] - 1;
    const [x, y] = COORDS[s.pos];
    const spread = same > 1 ? (idx - (same - 1) / 2) * 22 : 0;
    return { ...s, x: Math.max(8, Math.min(92, x + spread)), y };
  });
  const ranked = [...rated].sort((a, b) => strength(b, am).value - strength(a, am).value);
  const best = ranked[0];

  el.innerHTML = `
  <div class="row" style="margin-bottom:12px">
    <select id="club">${clubList.sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `<option value="${esc(k)}" ${k === S.club ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('')}</select>
    <select id="form">${Object.keys(FORMATIONS).map(f => `<option ${f === S.formation ? 'selected' : ''}>${f}</option>`).join('')}</select>
    <span class="small muted">${squad.length} players · ${rated.length} with a rating</span>
  </div>
  ${rated.length < squad.length ? `<div class="notice small" style="margin-bottom:12px">${squad.length - rated.length} player(s) have no CA or attributes mapped and are left out of selection.</div>` : ''}
  <div class="grid g2">
    <div class="card">
      <h3>Best XI · ${S.formation}</h3>
      <div class="pitch">${placed.map(s => `<div class="slot ${s.p ? '' : 'empty'}" style="left:${s.x}%;top:${s.y}%">${s.p ? `<a href="#/players/${encodeURIComponent(s.p.__key)}" style="color:inherit;text-decoration:none">` : ''}<div class="dot">${s.pos}</div><div class="nm">${s.p ? esc(displayName(s.p)) : 'no fit'}</div>${s.p ? '</a>' : ''}</div>`).join('')}</div>
      <div class="small dim" style="margin-top:8px">Greedy pick by position fit × rating (CA, or mean attributes). Fit is ≥99% for natural positions, 55% for adjacent ones.</div>
    </div>
    <div class="stack">
      <div class="card"><h3>Substitutes</h3>${bench.length ? `<table class="t"><tbody>${bench.map(p => `<tr><td><a href="#/players/${encodeURIComponent(p.__key)}">${esc(displayName(p))}</a></td><td class="muted">${esc(posText(p))}</td><td class="num">${strength(p, am).value}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No further rated players.</div>'}</div>
      <div class="card"><h3>Key facts</h3>
        ${best ? `<div>Best player: <a href="#/players/${encodeURIComponent(best.__key)}"><b>${esc(displayName(best))}</b></a> (${strength(best, am).value}${bestRoles(best, am)[0] ? `, ${esc(bestRoles(best, am)[0].role.name)}` : ''})</div>` : ''}
        <div>Average XI rating: <b>${avg(xi.filter(s => s.p).map(s => strength(s.p, am).value))}</b></div>
        <div>Unfilled XI slots: <b>${xi.filter(s => !s.p).length}</b></div>
        <div class="row" style="margin-top:6px">${Object.entries(lines).map(([k, v]) => `<span class="pill ${v < (k === 'Goalkeepers' ? 2 : 4) ? 'warn' : ''}">${k}: ${v}</span>`).join('')}</div>
        <div class="small dim">Pills count natural-position players per line; amber = thin cover.</div>
      </div>
    </div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Strengths vs. database average</h3>${prof.strengths.length ? attrDiffTable(prof.strengths) : '<div class="muted small">Needs mapped attributes.</div>'}</div>
    <div class="card"><h3>Weaknesses vs. database average</h3>${prof.weaknesses.length ? attrDiffTable(prof.weaknesses) : '<div class="muted small">Needs mapped attributes.</div>'}</div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3>Age profile</h3>${ages ? `<div class="muted small">Mean age ${ages.mean.toFixed(1)} (${ages.n} players)</div>${ages.bands.map(b => `<div class="attr"><div><div class="small">${b.label}</div><div class="bar"><i style="width:${b.count / ages.n * 100}%"></i></div></div><div class="v">${b.count}</div></div>`).join('')}` : '<div class="muted small">Age is not mapped.</div>'}</div>
    <div class="card"><h3>Ranking by position</h3>
      <select id="rankPos">${POSITIONS.map(p => `<option>${p}</option>`).join('')}</select>
      <div id="rank" style="margin-top:8px"></div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Depth chart</h3>
    <div class="grid g4">${POSITIONS.map(pos => `<div class="card tight"><b>${pos}</b>${chart[pos].length ? chart[pos].slice(0, 4).map((x, i) => `<div class="small row between"><span>${i + 1}. <a href="#/players/${encodeURIComponent(x.p.__key)}">${esc(displayName(x.p))}</a></span><span class="muted">${x.score}</span></div>`).join('') : '<div class="small warn">no cover</div>'}</div>`).join('')}</div>
  </div>`;

  const drawRank = () => {
    const pos = el.querySelector('#rankPos').value;
    const list = chart[pos];
    el.querySelector('#rank').innerHTML = list.length ? `<table class="t"><tbody>${list.map((x, i) => `<tr><td>${i + 1}</td><td><a href="#/players/${encodeURIComponent(x.p.__key)}">${esc(displayName(x.p))}</a></td><td class="muted">${Math.round(x.suit * 100)}% fit</td><td class="num">${x.score}</td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No player can play here.</div>';
  };
  el.querySelector('#rankPos').addEventListener('change', drawRank);
  drawRank();
  el.querySelector('#club').addEventListener('change', e => { S.club = e.target.value; render(el); });
  el.querySelector('#form').addEventListener('change', e => { S.formation = e.target.value; render(el); });
}

function avg(v) { return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : '—'; }

function attrDiffTable(list) {
  const am = attrMax();
  return `<table class="t"><thead><tr><th>Attribute</th><th class="num">Squad</th><th class="num">Database</th><th class="num">Diff</th></tr></thead><tbody>${list.map(d => `<tr><td>${esc(d.attr)}</td><td class="num">${(d.squad * am).toFixed(1)}</td><td class="num">${(d.db * am).toFixed(1)}</td><td class="num ${d.diff >= 0 ? 'ok' : 'err'}">${d.diff >= 0 ? '+' : ''}${(d.diff * am).toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
}

export { on };
