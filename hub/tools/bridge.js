// Runs inside each tool. Links it to the hub page: one shared game save, downloads and theme.
{
const up = m => parent.postMessage({hub:1, ...m}, '*');
const file = () => document.getElementById('file');
const saveBtn = () => document.getElementById('downloadBtn') || document.getElementById('export');
let keepOnly = false, feeding = false, n = 0;
const waiting = new Map();

// Stands in for the downloads capability, which only the hub page itself holds.
window.hubDownloads = async () => parent === window ? null : {
  save({filename, data}){
    if (keepOnly) return Promise.resolve();
    const id = ++n;
    return new Promise((ok, no) => {
      waiting.set(id, {ok, no});
      up({t:'download', id, filename, data: data instanceof Blob ? data : new Blob([data])});
    });
  }
};
// Called by a tool once its edited save is built, so the other tools can carry on from it.
window.hubEdited = (name, bytes) => {
  up({t:'edited', file: new File([bytes], name.replace(/\.txt$/i, ''))});
  if (keepOnly) setTimeout(() => {
    const s = document.getElementById('saveStatus');
    if (s){ s.className = 'status ok'; s.textContent = 'Changes kept for the other save tools. Nothing downloaded yet.'; }
  }, 0);
};

addEventListener('message', e => {
  if (e.source !== parent || !e.data || !e.data.hub) return;
  const m = e.data;
  if (m.t === 'theme') m.v ? document.documentElement.dataset.theme = m.v : delete document.documentElement.dataset.theme;
  if (m.t === 'saved'){ const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.ok ? w.ok() : w.no({code:m.code}); }
  if (m.t === 'file' && file()){
    const b = saveBtn();
    if (!m.force && b && !b.disabled){ up({t:'stale'}); return; }
    try {
      const d = new DataTransfer(); d.items.add(m.file);
      feeding = true; file().files = d.files;
      file().dispatchEvent(new Event('change', {bubbles:true}));
      (file().closest('.filebtn') || file()).classList.add('hub-fed');
      up({t:'fed', v:m.v});
    } catch(x){ up({t:'nofeed'}); }
    feeding = false;
  }
  if (m.t === 'squad') window.hubSquad?.(m.players);
});
// A save picked inside a tool is shared with the rest.
document.addEventListener('change', e => { if (!feeding && e.target === file() && e.target.files[0]) up({t:'picked', file:e.target.files[0]}); }, true);

const b = saveBtn();
if (b){
  const k = document.createElement('button');
  k.type = 'button'; k.className = 'hub-keep secondary'; k.id = 'hubKeep'; k.textContent = 'Keep changes for the other save tools';
  k.disabled = b.disabled;
  new MutationObserver(() => k.disabled = b.disabled).observe(b, {attributes:true, attributeFilter:['disabled']});
  k.onclick = () => { keepOnly = true; b.click(); setTimeout(() => keepOnly = false, 1500); };
  b.after(k);
}
up({t:'ready'});
}
