import { state, exportSave, listExports, listBackups, restoreBackup, revertEdit, markGameVerified, setBusy } from '../../app/state.js';
import { esc, toast, on, download, fmtDate, emptyState } from '../dom.js';
import { formatBytes } from '../../engine/bytes.js';

export const subtitle = 'Review edits, rebuild the save, validate it and download';

let lastResult = null;

export async function render(el) {
  const c = state.current;
  if (!c) { el.innerHTML = emptyState('No save open', 'Import a save first.', '<a class="btn primary" href="#/import">Save Importer</a>'); return; }
  const [exportsList, backups] = await Promise.all([listExports(), listBackups()]);
  el.innerHTML = `
  <div class="notice" style="margin-bottom:14px">An exported file passes the editor's own checks: re-parsing it, comparing every byte outside the edited fields, and reading the edited values back. <b>That does not prove FMM27 will open it.</b> Copy the exported file to the game, keep the original save as well, and record the result below. Until then every export stays marked “not verified in FMM27”.</div>
  <div class="grid g2">
    <div class="card stack">
      <div class="row between"><h3 style="margin:0">Pending edits (${c.edits.length})</h3><button class="btn primary" id="build" ${c.edits.length && c.profile ? '' : 'disabled'}>Build &amp; validate export</button></div>
      ${!c.profile ? '<div class="muted small">Activate a profile to make edits.</div>' : ''}
      ${c.edits.length ? `<table class="t"><thead><tr><th>Field</th><th class="num">Original</th><th class="num">New</th><th>Location</th><th></th></tr></thead><tbody>
      ${c.edits.map((e, i) => `<tr><td>${esc(e.label)}</td><td class="num">${e.original}</td><td class="num ok">${e.value}</td><td class="mono dim small">${esc(e.payload)} @0x${e.fieldOffset.toString(16)} ${e.type}</td><td><button class="btn small" data-rev="${i}">Revert</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="muted small">No pending edits. Edit editable fields in the Player or Club Database.</div>'}
      <div id="result"></div>
    </div>
    <div class="stack">
      <div class="card"><h3>Automatic backups (${backups.length})</h3>
        <div class="small muted">The edit set is backed up before every change, revert, profile switch and export. The original file is never modified.</div>
        ${backups.length ? `<div class="scroll" style="max-height:240px;margin-top:8px"><table class="t"><tbody>${backups.map(b => `<tr><td class="small">${fmtDate(b.createdAt)}<div class="dim">${esc(b.reason)}</div></td><td class="num">${b.items.length} edit(s)</td><td><button class="btn small" data-restore="${b.id}">Restore</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
      <div class="card"><h3>Export history</h3>
        ${exportsList.length ? `<table class="t"><tbody>${exportsList.map(x => `<tr><td><b class="small">${esc(x.name)}</b><div class="small dim">${fmtDate(x.createdAt)} · ${formatBytes(x.bytes.byteLength)} · ${x.edits} edit(s)</div>
          <div class="small">${x.validation.passed ? '<span class="pill ok">editor checks passed</span>' : '<span class="pill err">validation failed</span>'} ${x.gameVerified ? (x.gameVerified.result === 'ok' ? '<span class="pill ok">opened in FMM27 (user-confirmed)</span>' : '<span class="pill err">failed in FMM27 (user-reported)</span>') : '<span class="pill warn">not verified in FMM27</span>'}</div></td>
          <td class="num"><div class="stack" style="align-items:flex-end"><button class="btn small" data-dl="${x.id}">Download</button>
          <select data-gv="${x.id}" class="small"><option value="">In-game result…</option><option value="ok" ${x.gameVerified?.result === 'ok' ? 'selected' : ''}>Opened fine in FMM27</option><option value="fail" ${x.gameVerified?.result === 'fail' ? 'selected' : ''}>Failed in FMM27</option><option value="clear">Clear result</option></select></div></td></tr>`).join('')}</tbody></table>` : '<div class="muted small">No exports yet.</div>'}
      </div>
    </div>
  </div>`;
  if (lastResult && lastResult.saveId === c.save.id) showResult(el.querySelector('#result'), lastResult);

  el.querySelector('#build').addEventListener('click', async () => {
    setBusy('Rebuilding and validating…');
    try {
      const r = await exportSave();
      lastResult = { ...r, saveId: c.save.id };
      toast(r.validation.passed ? 'Export built; editor checks passed' : 'Export failed validation', r.validation.passed ? 'ok' : 'err');
      await render(el);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(null); }
  });
  on(el, '[data-rev]', 'click', async (e, b) => { await revertEdit(Number(b.dataset.rev)); render(el); });
  on(el, '[data-restore]', 'click', async (e, b) => {
    if (!confirm('Replace the current pending edits with this backup? The current set is backed up first.')) return;
    try { await restoreBackup(Number(b.dataset.restore)); toast('Backup restored', 'ok'); render(el); } catch (err) { toast(err.message, 'err'); }
  });
  on(el, '[data-dl]', 'click', async (e, b) => {
    const x = (await listExports()).find(r => r.id === Number(b.dataset.dl));
    if (!x.validation.passed && !confirm('This export failed validation. Download anyway for inspection?')) return;
    download(new Uint8Array(x.bytes), x.name);
  });
  on(el, '[data-gv]', 'change', async (e, s) => {
    if (!s.value) return;
    await markGameVerified(Number(s.dataset.gv), s.value === 'clear' ? null : s.value);
    render(el);
  });
}

export function onState(reason) {
  if (['open', 'profile', 'edits', 'saves'].includes(reason)) render(document.getElementById('view'));
}

function showResult(box, r) {
  box.innerHTML = `<div class="card tight stack" style="margin-top:10px">
    <div class="row between"><b>${esc(r.name)}</b><button class="btn primary small" id="dlNow" ${r.validation.passed ? '' : 'disabled'}>Download .fms</button></div>
    <div class="notice ${r.validation.passed ? 'ok' : 'err'} small">${esc(r.validation.statement)}</div>
    <div class="small">${r.validation.checks.map(c => `<div class="${c.ok ? 'ok' : 'err'}">${c.ok ? '✓' : '✗'} ${esc(c.text)}</div>`).join('')}</div>
    <div class="small muted">${r.report.map(esc).join('<br>')}</div>
    <div class="small mono dim">SHA-256 ${esc(r.sha256)}</div></div>`;
  box.querySelector('#dlNow')?.addEventListener('click', () => download(r.bytes, r.name));
}
