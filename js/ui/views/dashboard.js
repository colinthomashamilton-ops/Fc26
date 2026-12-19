import { state } from '../../app/state.js';
import { esc, fmtDate, emptyState } from '../dom.js';
import { formatBytes } from '../../engine/bytes.js';
import { strength, displayName, ageProfile } from '../../engine/analytics.js';
import { attrMax } from '../../app/state.js';

export const subtitle = 'Overview of the open save, extraction coverage and pending changes';

export function render(el) {
  const c = state.current;
  if (!c) {
    el.innerHTML = emptyState('No save open', 'Import an <code>.fms</code> file to begin. The original file is stored unchanged in your browser; nothing is uploaded to any server.', '<a class="btn primary" href="#/import">Go to Save Importer</a>') + savesList();
    return;
  }
  const ent = c.entities;
  const players = ent.players || [];
  const am = attrMax();
  const streams = c.analysis.layers.type === 'streams' ? c.analysis.layers.segments.length : c.analysis.layers.zip?.entries.length;
  const fieldsMapped = c.profile ? Object.values(c.profile.profile.entities).reduce((a, e) => a + e.fields.length, 0) : 0;
  const top = players.map(p => ({ p, s: strength(p, am).value })).filter(x => x.s !== null).sort((a, b) => b.s - a.s).slice(0, 8);
  const ages = ageProfile(players);

  el.innerHTML = `
  ${!c.profile ? `<div class="notice" style="margin-bottom:14px">No format profile is active for this save, so no players, clubs or staff are shown. FMM27's record layout is not built into this editor: open the <a href="#/lab">Format Lab</a> to map and verify it from this file's bytes, or import a profile JSON.</div>` : ''}
  <div class="grid g4">
    ${stat('Players', ent.players ? players.length : '—', ent.players ? 'extracted' : 'not mapped')}
    ${stat('Clubs', ent.clubs ? ent.clubs.length : '—', ent.clubs ? 'extracted' : 'not mapped')}
    ${stat('Staff', ent.staff ? ent.staff.length : '—', ent.staff ? 'extracted' : 'not mapped')}
    ${stat('Pending edits', c.edits.length, c.edits.length ? '<a href="#/export">review &amp; export</a>' : 'none')}
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card stack">
      <h3>Save file</h3>
      <div><b>${esc(c.save.name)}</b></div>
      <div class="small muted">${formatBytes(c.save.size)} · imported ${fmtDate(c.save.importedAt)} · career “${esc(c.save.career)}”</div>
      <div class="small mono dim">SHA-256 ${esc(c.save.sha256)}</div>
      <div>Container: <b>${esc(c.analysis.layers.type === 'zip' ? 'ZIP archive' : streams ? `${streams} compressed stream(s)` : 'no compression detected')}</b>${c.analysis.xorKey !== null ? ` · XOR 0x${c.analysis.xorKey.toString(16)}` : ''}</div>
      <div>Profile: ${c.profile ? `<b>${esc(c.profile.profile.name)}</b> <span class="pill ${c.profile.profile.verified ? 'ok' : 'warn'}">${c.profile.profile.verified ? 'verified by user' : 'unverified'}</span> · ${fieldsMapped} fields mapped` : '<span class="warn">none</span>'}</div>
      ${c.issues.length ? `<div class="warn small">${c.issues.length} extraction issue(s) — see Save Importer diagnostics</div>` : ''}
      <div class="row"><a class="btn" href="#/import">Diagnostics</a><a class="btn" href="#/lab">Format Lab</a></div>
    </div>
    <div class="card">
      <h3>Highest rated players</h3>
      ${top.length ? `<table class="t"><thead><tr><th>Player</th><th>Club</th><th class="num">Rating</th></tr></thead><tbody>
        ${top.map(x => `<tr class="click" onclick="location.hash='#/players/${encodeURIComponent(x.p.__key)}'"><td>${esc(displayName(x.p))}</td><td class="muted">${esc(x.p.__clubName ?? x.p.clubId ?? '—')}</td><td class="num">${x.s}</td></tr>`).join('')}
      </tbody></table><div class="small dim" style="margin-top:6px">Rating = CA when mapped, otherwise the mean of mapped attributes scaled to 200.</div>` : '<div class="muted">Requires mapped CA or attribute fields.</div>'}
    </div>
  </div>
  ${ages ? `<div class="card" style="margin-top:14px"><h3>Database age profile (${ages.n} players, mean ${ages.mean.toFixed(1)})</h3><div class="grid g4">${ages.bands.map(b => `<div><div class="small muted">${b.label}</div><div class="bar"><i style="width:${b.count / ages.n * 100}%"></i></div><div class="small">${b.count}</div></div>`).join('')}</div></div>` : ''}
  ${savesList()}`;
}

function stat(l, v, sub) {
  return `<div class="card stat"><div class="l">${esc(l)}</div><div class="v">${esc(v)}</div><div class="small muted">${sub}</div></div>`;
}

function savesList() {
  if (!state.saves.length) return '';
  return `<div class="card" style="margin-top:14px"><h3>Imported saves</h3><table class="t"><thead><tr><th>File</th><th>Career</th><th class="num">Size</th><th>Imported</th></tr></thead><tbody>
  ${state.saves.map(s => `<tr class="click" onclick="location.hash='#/import/open/${encodeURIComponent(s.id)}'"><td>${esc(s.name)}${state.current?.save.id === s.id ? ' <span class="pill ok">open</span>' : ''}</td><td class="muted">${esc(s.career)}</td><td class="num">${formatBytes(s.size)}</td><td class="muted">${fmtDate(s.importedAt)}</td></tr>`).join('')}
  </tbody></table></div>`;
}
