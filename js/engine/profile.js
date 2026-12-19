// Format profiles: declarative descriptions of where records live inside a decoded payload.
// Extraction only returns fields a profile declares; nothing is inferred or synthesised.

import { readField, FIXED_SIZES, NUMERIC_RANGES, writeField } from './bytes.js';

export const ENTITY_TYPES = ['players', 'clubs', 'staff', 'competitions'];

export const FIELD_TYPES = [
  'u8', 'i8', 'u16le', 'u16be', 'i16le', 'i16be', 'u32le', 'u32be', 'i32le', 'i32be',
  'f32le', 'f32be', 'f64le', 'u64le', 'cstr', 'pstr8', 'pstr16le', 'pstr32le', 'pstr16be', 'pstr32be', 'utf16pstr16le',
];

/** Validate a profile object. Returns list of error strings (empty when valid). */
export function validateProfile(p) {
  const errs = [];
  if (!p || typeof p !== 'object') return ['Profile must be an object'];
  if (p.schemaVersion !== 1) errs.push('schemaVersion must be 1');
  if (!p.name || typeof p.name !== 'string') errs.push('name is required');
  if (!p.entities || typeof p.entities !== 'object') errs.push('entities object is required');
  for (const [type, ent] of Object.entries(p.entities || {})) {
    const where = `entities.${type}`;
    if (!ENTITY_TYPES.includes(type)) errs.push(`${where}: unknown entity type (allowed: ${ENTITY_TYPES.join(', ')})`);
    if (!ent.payload) errs.push(`${where}.payload is required (e.g. "seg:0" or "file")`);
    const loc = ent.locate || {};
    if (!['table', 'sequential', 'marker'].includes(loc.mode)) errs.push(`${where}.locate.mode must be table, sequential or marker`);
    if (loc.mode === 'table') {
      if (!Number.isInteger(loc.start) || loc.start < 0) errs.push(`${where}.locate.start must be a non-negative integer`);
      if (!Number.isInteger(loc.stride) || loc.stride <= 0) errs.push(`${where}.locate.stride must be a positive integer`);
      if (!Number.isInteger(loc.count) || loc.count <= 0) errs.push(`${where}.locate.count must be a positive integer`);
    }
    if (loc.mode === 'sequential') {
      if (!Number.isInteger(loc.start)) errs.push(`${where}.locate.start must be an integer`);
      if (!Number.isInteger(loc.count) || loc.count <= 0) errs.push(`${where}.locate.count must be a positive integer`);
      if (loc.trailing !== undefined && !Number.isInteger(loc.trailing)) errs.push(`${where}.locate.trailing must be an integer`);
    }
    if (loc.mode === 'marker') {
      if (!/^([0-9a-fA-F]{2}\s?)+$/.test(loc.markerHex || '')) errs.push(`${where}.locate.markerHex must be hex bytes`);
    }
    if (!Array.isArray(ent.fields) || !ent.fields.length) errs.push(`${where}.fields must be a non-empty array`);
    const keys = new Set();
    for (const [i, f] of (ent.fields || []).entries()) {
      const fw = `${where}.fields[${i}]`;
      if (!f.key) errs.push(`${fw}.key is required`);
      if (keys.has(f.key)) errs.push(`${fw}: duplicate key ${f.key}`);
      keys.add(f.key);
      if (!FIELD_TYPES.includes(f.type)) errs.push(`${fw}.type ${f.type} is not supported`);
      const at = f.at;
      if (!(Number.isInteger(at) || (at && typeof at === 'object' && typeof at.after === 'string'))) errs.push(`${fw}.at must be an integer or {after, plus}`);
      if (at && at.after && !keys.has(at.after)) errs.push(`${fw}.at.after refers to ${at.after}, which is not declared before it`);
      if (f.editable && !NUMERIC_RANGES[f.type]) errs.push(`${fw}: only fixed-width integer fields can be editable (type ${f.type})`);
      if (f.editable && f.min !== undefined && f.max !== undefined && f.min > f.max) errs.push(`${fw}: min > max`);
    }
  }
  return errs;
}

export function parseHex(h) { return Uint8Array.from((h.replace(/\s+/g, '').match(/../g) || []).map(x => parseInt(x, 16))); }

function recordStarts(u8, loc) {
  if (loc.mode === 'table') return Array.from({ length: loc.count }, (_, i) => loc.start + i * loc.stride).filter(o => o < u8.length);
  if (loc.mode === 'marker') {
    const m = parseHex(loc.markerHex);
    const starts = [];
    const end = loc.end ?? u8.length;
    for (let i = loc.start ?? 0; i <= end - m.length && starts.length < (loc.count ?? 1e6); i++) {
      let ok = true;
      for (let j = 0; j < m.length; j++) if (u8[i + j] !== m[j]) { ok = false; break; }
      if (ok) { starts.push(i + (loc.recordOffset ?? 0)); i += m.length - 1; }
    }
    return starts;
  }
  return null; // sequential: computed during extraction
}

function decodeValue(f, raw) {
  if (f.bits) {
    const out = [];
    for (const [bit, label] of Object.entries(f.bits)) if (raw & (2 ** Number(bit))) out.push(label);
    return out;
  }
  if (f.map) return f.map[String(raw)] ?? raw;
  return raw;
}

function readRecord(u8, base, fields) {
  const rec = { __offset: base, __fields: {} };
  const ends = {};
  let end = base;
  for (const f of fields) {
    const off = Number.isInteger(f.at) ? base + f.at : ends[f.at.after] + (f.at.plus || 0);
    const r = readField(u8, off, f.type);
    rec[f.key] = decodeValue(f, r.value);
    rec.__fields[f.key] = { offset: off, type: f.type, size: r.size, raw: r.value };
    ends[f.key] = off + r.size;
    end = Math.max(end, off + r.size);
  }
  rec.__end = end;
  return rec;
}

/**
 * Extract all entities declared by the profile from the analysis payloads.
 * Returns { entities: {players: [...]}, issues: [...] }
 */
export function extractWithProfile(profile, payloads) {
  const entities = {};
  const issues = [];
  for (const [type, ent] of Object.entries(profile.entities)) {
    const payload = payloads.find(p => p.id === ent.payload);
    if (!payload) { issues.push({ entity: type, text: `Payload ${ent.payload} not present in this file` }); entities[type] = []; continue; }
    const u8 = payload.data;
    const rows = [];
    let failures = 0;
    const loc = ent.locate;
    const starts = recordStarts(u8, loc);
    if (starts) {
      starts.forEach((base, i) => {
        try {
          const rec = readRecord(u8, base, ent.fields);
          rec.__index = i; rec.__payload = ent.payload;
          if (passesFilter(rec, ent.filter)) rows.push(rec);
        } catch (e) {
          failures++;
          if (failures <= 5) issues.push({ entity: type, text: `Record ${i} @0x${base.toString(16)}: ${e.message}` });
        }
      });
    } else {
      let base = loc.start;
      for (let i = 0; i < loc.count; i++) {
        try {
          const rec = readRecord(u8, base, ent.fields);
          rec.__index = i; rec.__payload = ent.payload;
          if (passesFilter(rec, ent.filter)) rows.push(rec);
          base = rec.__end + (loc.trailing || 0);
        } catch (e) {
          issues.push({ entity: type, text: `Sequential parse stopped at record ${i} @0x${base.toString(16)}: ${e.message}` });
          break;
        }
      }
    }
    if (failures > 5) issues.push({ entity: type, text: `${failures - 5} further record(s) failed to parse` });
    entities[type] = rows;
  }
  return { entities, issues };
}

function passesFilter(rec, filter) {
  if (!filter) return true;
  const list = Array.isArray(filter) ? filter : [filter];
  return list.every(f => {
    const v = rec[f.key];
    if (f.min !== undefined && !(v >= f.min)) return false;
    if (f.max !== undefined && !(v <= f.max)) return false;
    if (f.nonEmpty && (v === '' || v === null || v === undefined)) return false;
    return true;
  });
}

/** Returns the declared field definition, or null. */
export function fieldDef(profile, entity, key) {
  return profile.entities[entity]?.fields.find(f => f.key === key) || null;
}

/** Whether a field may be edited, with the reason if not. */
export function editability(profile, entity, key) {
  const f = fieldDef(profile, entity, key);
  if (!f) return { editable: false, reason: 'Field is not mapped by the active profile' };
  if (!f.editable) return { editable: false, reason: 'Profile does not mark this field as editable' };
  if (!NUMERIC_RANGES[f.type]) return { editable: false, reason: `Type ${f.type} cannot be written without shifting data` };
  if (f.bits || f.map) return { editable: true, reason: null, raw: true };
  return { editable: true, reason: null };
}

export function fieldBounds(f) {
  const [lo, hi] = NUMERIC_RANGES[f.type];
  return [Math.max(lo, f.min ?? lo), Math.min(hi, f.max ?? hi)];
}

/**
 * Apply edits to copies of payloads. edits: [{entity, recordOffset, payload, key, value}]
 * Returns Map(payloadId -> Uint8Array) of modified payload copies plus a change log.
 */
export function applyEdits(profile, payloads, edits) {
  const copies = new Map();
  const log = [];
  for (const e of edits) {
    const f = fieldDef(profile, e.entity, e.key);
    if (!f || !f.editable) throw new Error(`Field ${e.entity}.${e.key} is not editable in this profile`);
    const [lo, hi] = fieldBounds(f);
    if (!Number.isInteger(e.value) || e.value < lo || e.value > hi) throw new RangeError(`${e.key}: ${e.value} outside allowed range ${lo}–${hi}`);
    if (!copies.has(e.payload)) {
      const src = payloads.find(p => p.id === e.payload);
      if (!src) throw new Error(`Payload ${e.payload} missing`);
      copies.set(e.payload, src.data.slice());
    }
    const buf = copies.get(e.payload);
    const before = readField(buf, e.fieldOffset, f.type).value;
    writeField(buf, e.fieldOffset, f.type, e.value);
    log.push({ ...e, before, size: FIXED_SIZES[f.type] });
  }
  return { copies, log };
}
