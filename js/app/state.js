// Application controller: the only bridge between the save engine and the UI.
import * as db from '../store/db.js';
import { analyseContainer } from '../engine/container.js';
import { payloadSummary } from '../engine/structure.js';
import { validateProfile, extractWithProfile, editability, fieldDef, fieldBounds } from '../engine/profile.js';
import { buildExport } from '../engine/exporter.js';
import { sha256Hex, FIXED_SIZES } from '../engine/bytes.js';
import { playerKey, displayName } from '../engine/analytics.js';

const listeners = new Set();
export const state = {
  saves: [],
  profiles: [],
  current: null, // { save, analysis, summaries: Map, profile, entities, issues, edits: [], snapshots: [] }
  busy: null,
};

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(reason) { for (const fn of listeners) fn(reason); }
export function setBusy(msg) { state.busy = msg; emit('busy'); }

// ------------------------------------------------------------- worker

let worker = null, seq = 0;
const pending = new Map();
function getWorker() {
  if (worker === false) return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = e => {
        const p = pending.get(e.data.id);
        if (!p) return;
        if (e.data.progress) { p.onProgress?.(e.data.progress); return; }
        pending.delete(e.data.id);
        e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.result);
      };
      worker.onerror = () => { worker = false; for (const p of pending.values()) p.fallback(); pending.clear(); };
    } catch { worker = false; return null; }
  }
  return worker;
}

function runInWorker(op, bytes, fallback, onProgress) {
  const w = getWorker();
  if (!w) return Promise.resolve().then(fallback);
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, onProgress, fallback: () => Promise.resolve().then(fallback).then(resolve, reject) });
    const copy = bytes.slice();
    w.postMessage({ id, op, bytes: copy.buffer }, [copy.buffer]);
  });
}

// ------------------------------------------------------------- init

export async function init() {
  state.saves = (await db.all('saves')).map(({ original, ...meta }) => meta).sort((a, b) => b.importedAt - a.importedAt);
  state.profiles = (await db.all('profiles')).sort((a, b) => b.updatedAt - a.updatedAt);
  const last = await db.get('settings', 'lastSave');
  if (last && state.saves.some(s => s.id === last.value)) await openSave(last.value).catch(() => {});
  emit('init');
}

// ------------------------------------------------------------- import

export async function importFile(file, onProgress = () => {}) {
  if (!/\.fms$/i.test(file.name)) onProgress({ level: 'warn', text: `File extension is not .fms (${file.name}); analysing anyway.` });
  onProgress({ level: 'info', text: `Reading ${file.name} (${file.size} bytes)` });
  const buf = new Uint8Array(await file.arrayBuffer());
  if (!buf.length) throw new Error('The file is empty');
  const sha256 = await sha256Hex(buf);
  const existing = state.saves.find(s => s.sha256 === sha256);
  if (existing) {
    onProgress({ level: 'info', text: `Identical file already imported as "${existing.name}"; opening it.` });
    await openSave(existing.id, onProgress);
    return existing.id;
  }
  const id = `save-${Date.now().toString(36)}-${sha256.slice(0, 8)}`;
  const career = file.name.replace(/\.[^.]+$/, '').replace(/[-_ ]*(\d+|backup|copy|autosave)$/i, '') || file.name;
  const record = { id, name: file.name, size: buf.length, sha256, importedAt: Date.now(), career, original: buf.buffer.slice(0) };
  await db.put('saves', record);
  onProgress({ level: 'ok', text: `Original preserved in browser storage (SHA-256 ${sha256.slice(0, 16)}…)` });
  const { original, ...meta } = record;
  state.saves.unshift(meta);
  await openSave(id, onProgress);
  return id;
}

export async function openSave(id, onProgress = () => {}) {
  const rec = await db.get('saves', id);
  if (!rec) throw new Error('Save not found in storage');
  const bytes = new Uint8Array(rec.original);
  onProgress({ level: 'info', text: 'Analysing container structure…' });
  const analysis = await runInWorker('analyse', bytes, () => analyseContainer(bytes), m => onProgress({ level: 'info', text: m }));
  for (const f of analysis.findings) onProgress({ level: f.level, text: f.text });
  const { original, ...meta } = rec;
  const editRec = await db.get('edits', id);
  state.current = { save: meta, analysis, summaries: new Map(), profile: null, entities: {}, issues: [], edits: editRec?.items || [], snapshots: [] };
  await db.put('settings', { key: 'lastSave', value: id });
  const pref = await db.get('settings', `profileFor:${id}`);
  if (pref && state.profiles.some(p => p.id === pref.value)) await activateProfile(pref.value, onProgress);
  emit('open');
  return state.current;
}

export async function payloadSummaryFor(payloadId) {
  const c = state.current;
  if (!c) return null;
  if (c.summaries.has(payloadId)) return c.summaries.get(payloadId);
  const p = c.analysis.payloads.find(x => x.id === payloadId);
  const s = await runInWorker('summary', p.data, () => payloadSummary(p.data));
  c.summaries.set(payloadId, s);
  return s;
}

export async function removeSave(id) {
  await db.deleteSave(id);
  state.saves = state.saves.filter(s => s.id !== id);
  if (state.current?.save.id === id) state.current = null;
  emit('saves');
}

export async function originalBytes(id) {
  const rec = await db.get('saves', id);
  return rec ? new Uint8Array(rec.original) : null;
}

// ------------------------------------------------------------- profiles

export async function saveProfile(profile, existingId) {
  const errs = validateProfile(profile);
  if (errs.length) throw new Error(`Profile invalid:\n• ${errs.join('\n• ')}`);
  const id = existingId || `profile-${Date.now().toString(36)}`;
  const rec = { id, profile, updatedAt: Date.now() };
  await db.put('profiles', rec);
  state.profiles = [rec, ...state.profiles.filter(p => p.id !== id)];
  emit('profiles');
  return id;
}

export async function deleteProfile(id) {
  await db.del('profiles', id);
  state.profiles = state.profiles.filter(p => p.id !== id);
  if (state.current?.profile?.id === id) { state.current.profile = null; state.current.entities = {}; }
  emit('profiles');
}

/** Extract using a profile without activating it (preview in the Format Lab). */
export function previewProfile(profile) {
  const errs = validateProfile(profile);
  if (errs.length) return { errors: errs };
  return extractWithProfile(profile, state.current.analysis.payloads);
}

export async function activateProfile(profileId, onProgress = () => {}) {
  const c = state.current;
  const rec = state.profiles.find(p => p.id === profileId);
  if (!c || !rec) return;
  const { entities, issues } = extractWithProfile(rec.profile, c.analysis.payloads);
  c.profile = rec;
  c.entities = entities;
  c.issues = issues;
  for (const [k, v] of Object.entries(entities)) onProgress({ level: v.length ? 'ok' : 'warn', text: `${rec.profile.name}: extracted ${v.length} ${k}` });
  for (const i of issues) onProgress({ level: 'warn', text: `${i.entity}: ${i.text}` });
  for (const p of entities.players || []) p.__key = playerKey(p);
  // Edits are tied to the profile that mapped their offsets; others cannot be applied safely
  const dropped = c.edits.filter(e => e.profileId !== profileId).length;
  if (dropped) onProgress({ level: 'warn', text: `${dropped} pending edit(s) made under another profile were discarded (a backup was kept).` });
  if (dropped) await backup('Before switching profile');
  c.edits = c.edits.filter(e => e.profileId === profileId);
  applyEditsToRecords(c);
  await db.put('settings', { key: `profileFor:${c.save.id}`, value: profileId });
  linkClubs(c);
  await recordSnapshot(c);
  emit('profile');
}

function linkClubs(c) {
  const clubs = c.entities.clubs || [];
  const byId = new Map(clubs.filter(cl => cl.id !== undefined).map(cl => [cl.id, cl]));
  for (const p of [...(c.entities.players || []), ...(c.entities.staff || [])]) {
    if (p.clubName === undefined && p.clubId !== undefined && byId.has(p.clubId)) p.__clubName = byId.get(p.clubId).name;
    else if (p.clubName !== undefined) p.__clubName = p.clubName;
  }
}

export function attrMax() {
  return state.current?.profile?.profile.entities.players?.attributeMax || 20;
}

// ------------------------------------------------------------- snapshots (CA/PA tracking)

let snapshotChain = Promise.resolve();
function recordSnapshot(c) {
  snapshotChain = snapshotChain.then(() => recordSnapshotNow(c), () => recordSnapshotNow(c));
  return snapshotChain;
}

async function recordSnapshotNow(c) {
  const players = c.entities.players || [];
  if (!players.length || !players.some(p => typeof p.ca === 'number' || typeof p.pa === 'number')) { c.snapshots = await db.byIndex('snapshots', 'career', c.save.career); return; }
  const existing = await db.byIndex('snapshots', 'career', c.save.career);
  if (!existing.some(s => s.saveId === c.save.id && s.profileId === c.profile.id)) {
    await db.put('snapshots', {
      career: c.save.career, saveId: c.save.id, profileId: c.profile.id, createdAt: c.save.importedAt, label: c.save.name,
      players: players.map(p => ({ key: p.__key, name: displayName(p), age: p.age, ca: p.ca, pa: p.pa })),
    });
  }
  c.snapshots = (await db.byIndex('snapshots', 'career', c.save.career)).sort((a, b) => a.createdAt - b.createdAt);
}

export async function setCareer(saveId, career) {
  const rec = await db.get('saves', saveId);
  rec.career = career.trim() || rec.career;
  await db.put('saves', rec);
  const meta = state.saves.find(s => s.id === saveId);
  if (meta) meta.career = rec.career;
  if (state.current?.save.id === saveId) {
    state.current.save.career = rec.career;
    const all = await db.all('snapshots');
    for (const s of all.filter(s => s.saveId === saveId)) { s.career = rec.career; await db.put('snapshots', s); }
    state.current.snapshots = (await db.byIndex('snapshots', 'career', rec.career)).sort((a, b) => a.createdAt - b.createdAt);
  }
  emit('saves');
}

// ------------------------------------------------------------- edits

export function canEdit(entity, key) {
  const c = state.current;
  if (!c?.profile) return { editable: false, reason: 'No active profile' };
  return editability(c.profile.profile, entity, key);
}

export function boundsFor(entity, key) {
  const f = fieldDef(state.current.profile.profile, entity, key);
  return f ? fieldBounds(f) : null;
}

/** Stage an edit (after automatic backup of the previous edit set). */
export async function stageEdit(entity, record, key, value) {
  const c = state.current;
  const e = canEdit(entity, key);
  if (!e.editable) throw new Error(e.reason);
  const [lo, hi] = boundsFor(entity, key);
  const v = Number(value);
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`Value must be a whole number between ${lo} and ${hi}`);
  const meta = record.__fields[key];
  await backup('Before edit');
  const original = record.__original?.[key] ?? meta.raw;
  c.edits = c.edits.filter(x => !(x.payload === record.__payload && x.fieldOffset === meta.offset));
  if (v !== original) {
    c.edits.push({ profileId: c.profile.id, entity, payload: record.__payload, recordOffset: record.__offset, fieldOffset: meta.offset, key, type: meta.type, size: FIXED_SIZES[meta.type], value: v, original, label: `${displayName(record)} · ${key}` });
  }
  record.__original = { ...(record.__original || {}), [key]: original };
  record[key] = v; meta.raw = v;
  await persistEdits();
  emit('edits');
}

export async function revertEdit(index) {
  const c = state.current;
  const e = c.edits[index];
  if (!e) return;
  await backup('Before revert');
  c.edits.splice(index, 1);
  const rec = (c.entities[e.entity] || []).find(r => r.__payload === e.payload && r.__fields[e.key]?.offset === e.fieldOffset);
  if (rec) { rec[e.key] = e.original; rec.__fields[e.key].raw = e.original; }
  await persistEdits();
  emit('edits');
}

async function persistEdits() {
  const c = state.current;
  await db.put('edits', { saveId: c.save.id, items: c.edits, updatedAt: Date.now() });
}

export async function backup(reason) {
  const c = state.current;
  const list = await db.byIndex('backups', 'saveId', c.save.id);
  const last = list.sort((a, b) => b.createdAt - a.createdAt)[0];
  if (last && JSON.stringify(last.items) === JSON.stringify(c.edits)) return; // nothing new to back up
  await db.put('backups', { saveId: c.save.id, createdAt: Date.now(), reason, items: structuredClone(c.edits) });
  for (const old of list.sort((a, b) => b.createdAt - a.createdAt).slice(49)) await db.del('backups', old.id);
}

export async function listBackups() {
  if (!state.current) return [];
  return (await db.byIndex('backups', 'saveId', state.current.save.id)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function restoreBackup(id) {
  const c = state.current;
  const b = (await db.byIndex('backups', 'saveId', c.save.id)).find(x => x.id === id);
  if (!b) throw new Error('Backup not found');
  await backup('Before restoring backup');
  c.edits = structuredClone(b.items).filter(e => e.profileId === c.profile?.id);
  await persistEdits();
  await activateProfile(c.profile.id); // re-extract clean values
  applyEditsToRecords(c);
  emit('edits');
}

function applyEditsToRecords(c) {
  for (const e of c.edits) {
    const rec = (c.entities[e.entity] || []).find(r => r.__payload === e.payload && r.__fields[e.key]?.offset === e.fieldOffset);
    if (rec) { rec.__original = { ...(rec.__original || {}), [e.key]: e.original }; rec[e.key] = e.value; rec.__fields[e.key].raw = e.value; }
  }
}

// ------------------------------------------------------------- export

export async function exportSave() {
  const c = state.current;
  if (!c?.profile) throw new Error('Activate a profile before exporting');
  if (!c.edits.length) throw new Error('No edits to export');
  await backup('Before export');
  const res = await buildExport(c.analysis, c.profile.profile, c.edits);
  const name = c.save.name.replace(/(\.fms)?$/i, '') + `-edited-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.fms`;
  const id = await db.put('exports', { saveId: c.save.id, createdAt: Date.now(), name, bytes: res.bytes.buffer.slice(res.bytes.byteOffset, res.bytes.byteOffset + res.bytes.byteLength), sha256: res.sha256, validation: res.validation, report: res.report, edits: c.edits.length, gameVerified: null });
  emit('exports');
  return { ...res, name, id };
}

export async function listExports() {
  if (!state.current) return [];
  return (await db.byIndex('exports', 'saveId', state.current.save.id)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function markGameVerified(exportId, verified) {
  const all = await db.byIndex('exports', 'saveId', state.current.save.id);
  const e = all.find(x => x.id === exportId);
  if (!e) return;
  e.gameVerified = verified ? { at: Date.now(), result: verified } : null;
  await db.put('exports', e);
  emit('exports');
}

export { db };
