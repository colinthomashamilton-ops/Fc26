// Application entry: routing and shell. Views live in js/ui/views/.
import { state, subscribe, init } from './app/state.js';
import { esc, toast } from './ui/dom.js';
import * as dashboard from './ui/views/dashboard.js';
import * as importer from './ui/views/importer.js';
import * as lab from './ui/views/lab.js';
import * as players from './ui/views/players.js';
import * as squad from './ui/views/squad.js';
import * as development from './ui/views/development.js';
import * as clubs from './ui/views/clubs.js';
import * as exporter from './ui/views/exporter.js';
import { formatBytes } from './engine/bytes.js';

const ROUTES = [
  { id: 'dashboard', n: '01', name: 'Dashboard', view: dashboard },
  { id: 'import', n: '02', name: 'Save Importer', view: importer },
  { id: 'lab', n: '02b', name: 'Format Lab', view: lab },
  { id: 'players', n: '03', name: 'Player Database', view: players },
  { id: 'squad', n: '04', name: 'Squad Management', view: squad },
  { id: 'development', n: '05', name: 'Player Development', view: development },
  { id: 'clubs', n: '06', name: 'Club Database', view: clubs },
  { id: 'export', n: '07', name: 'Save Exporter', view: exporter },
];

const viewEl = document.getElementById('view');
let active = null;

function routeFromHash() {
  const [id, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { route: ROUTES.find(r => r.id === id) || ROUTES[0], params: rest.map(decodeURIComponent) };
}

function renderNav() {
  const { route } = routeFromHash();
  const c = state.current;
  const counts = { players: c?.entities.players?.length, clubs: c?.entities.clubs?.length, export: c?.edits.length || undefined };
  document.getElementById('nav').innerHTML = ROUTES.map(r => `<a href="#/${r.id}" class="${r === route ? 'active' : ''}"><span class="n">${r.n}</span>${esc(r.name)}${counts[r.id] ? `<span class="badge pill ${r.id === 'export' ? 'warn' : ''}">${counts[r.id]}</span>` : ''}</a>`).join('');
  document.getElementById('current').innerHTML = c
    ? `<div class="small">Open save</div><b>${esc(c.save.name)}</b><div class="small">${formatBytes(c.save.size)} · ${c.profile ? `profile: ${esc(c.profile.profile.name)}` : '<span class="warn">no profile active</span>'}</div>`
    : '<div class="small">No save open</div>';
  document.getElementById('busy').innerHTML = state.busy ? `<span class="small muted">${esc(state.busy)}</span><div class="progress" style="width:120px"><i></i></div>` : '';
}

async function render() {
  const { route, params } = routeFromHash();
  document.getElementById('side').classList.remove('open');
  renderNav();
  if (active?.view.unmount) active.view.unmount();
  active = { route, view: route.view };
  document.getElementById('title').textContent = route.name;
  document.getElementById('subtitle').textContent = route.view.subtitle || '';
  viewEl.innerHTML = '';
  try {
    await route.view.render(viewEl, params);
  } catch (e) {
    console.error(e);
    viewEl.innerHTML = `<div class="notice err">This view failed to render: ${esc(e.message)}</div>`;
  }
}

window.addEventListener('hashchange', render);
document.getElementById('menuBtn').addEventListener('click', () => document.getElementById('side').classList.toggle('open'));
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || String(e.reason), 'err'));

subscribe(reason => {
  renderNav();
  if (reason === 'busy') return;
  if (active?.view.onState) active.view.onState(reason);
  else if (['open', 'profile', 'saves'].includes(reason)) render();
});

init().catch(e => toast(`Storage unavailable: ${e.message}`, 'err')).finally(render);
