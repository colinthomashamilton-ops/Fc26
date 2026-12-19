// IndexedDB persistence. Stores original uploaded bytes untouched, profiles,
// pending edits, automatic backups, exported versions and ability snapshots.

const DB_NAME = 'fmm27-editor';
const DB_VERSION = 1;
const STORES = {
  saves: { keyPath: 'id' },        // {id, name, size, sha256, importedAt, career, original: ArrayBuffer}
  profiles: { keyPath: 'id' },     // {id, profile, updatedAt}
  edits: { keyPath: 'saveId' },    // {saveId, profileId, items:[...], updatedAt}
  backups: { keyPath: 'id', autoIncrement: true, index: 'saveId' }, // {saveId, createdAt, reason, items}
  exports: { keyPath: 'id', autoIncrement: true, index: 'saveId' }, // {saveId, createdAt, name, bytes, sha256, validation, gameVerified}
  snapshots: { keyPath: 'id', autoIncrement: true, index: 'career' }, // {career, saveId, createdAt, players:[...]}
  settings: { keyPath: 'key' },
};

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) { reject(new Error('IndexedDB is not available in this browser')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, opt] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        const os = db.createObjectStore(name, { keyPath: opt.keyPath, autoIncrement: !!opt.autoIncrement });
        if (opt.index) os.createIndex(opt.index, opt.index);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another open tab'));
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    const r = fn(os);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted (storage quota?)'));
  }));
}

export const put = (store, value) => tx(store, 'readwrite', os => os.put(value));
export const get = (store, key) => tx(store, 'readonly', os => os.get(key));
export const del = (store, key) => tx(store, 'readwrite', os => os.delete(key));
export const all = store => tx(store, 'readonly', os => os.getAll());
export const byIndex = (store, index, value) => tx(store, 'readonly', os => os.index(index).getAll(value));

export async function deleteSave(saveId) {
  await del('saves', saveId);
  await del('edits', saveId);
  for (const s of ['backups', 'exports']) for (const r of await byIndex(s, 'saveId', saveId)) await del(s, r.id);
}

export async function storageEstimate() {
  if (navigator.storage?.estimate) return navigator.storage.estimate();
  return null;
}
