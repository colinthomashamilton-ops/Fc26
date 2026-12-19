// Export pipeline: apply edits -> rebuild container -> independent re-parse validation.
// Validation proves the file is internally consistent with what the editor wrote.
// It cannot prove FMM27 will accept the file; the result says so explicitly.

import { analyseContainer, rebuildContainer } from './container.js';
import { applyEdits, extractWithProfile } from './profile.js';
import { bytesEqual, sha256Hex, readField } from './bytes.js';

export async function buildExport(analysis, profile, edits) {
  if (!edits.length) throw new Error('There are no pending edits to export');
  const { copies, log } = applyEdits(profile, analysis.payloads, edits);
  const { bytes, report } = await rebuildContainer(analysis, copies);
  const validation = await validateExport(analysis, profile, edits, bytes);
  return { bytes, report, log, validation, sha256: await sha256Hex(bytes) };
}

export async function validateExport(original, profile, edits, bytes) {
  const checks = [];
  const add = (ok, text) => checks.push({ ok, text });

  let re;
  try {
    re = analyseContainer(bytes);
    add(true, 'Exported file re-opened by the container analyser');
  } catch (e) {
    add(false, `Exported file could not be re-analysed: ${e.message}`);
    return summarise(checks);
  }

  const origIds = original.payloads.map(p => p.id).join(',');
  const newIds = re.payloads.map(p => p.id).join(',');
  add(origIds === newIds, origIds === newIds ? `Same payload layout (${original.payloads.length} payload(s))` : `Payload layout changed: [${origIds}] → [${newIds}]`);

  const editedPayloads = new Set(edits.map(e => e.payload));
  for (const p of original.payloads) {
    const q = re.payloads.find(x => x.id === p.id);
    if (!q) continue;
    if (p.id === 'file' && original.layers.type !== 'streams') continue;
    if (p.id === 'file' && !editedPayloads.has('file')) continue; // container bytes may legitimately change when streams are re-encoded
    if (!editedPayloads.has(p.id)) {
      add(bytesEqual(p.data, q.data), `${p.label}: ${bytesEqual(p.data, q.data) ? 'unchanged, byte-identical' : 'UNEXPECTED CHANGE'}`);
      continue;
    }
    if (p.data.length !== q.data.length) { add(false, `${p.label}: decoded size changed ${p.data.length} → ${q.data.length}`); continue; }
    const allowed = edits.filter(e => e.payload === p.id).map(e => [e.fieldOffset, e.fieldOffset + (e.size || 8)]);
    let stray = 0;
    for (let i = 0; i < p.data.length; i++) {
      if (p.data[i] !== q.data[i] && !allowed.some(([a, b]) => i >= a && i < b)) stray++;
    }
    add(stray === 0, stray === 0 ? `${p.label}: only edited byte ranges differ` : `${p.label}: ${stray} byte(s) changed outside edited fields`);
  }

  let roundTripOk = true;
  for (const e of edits) {
    const q = re.payloads.find(x => x.id === e.payload);
    const v = q ? readField(q.data, e.fieldOffset, e.type).value : undefined;
    if (v !== e.value) { roundTripOk = false; add(false, `${e.label || e.key}: expected ${e.value}, read back ${v}`); }
  }
  if (roundTripOk) add(true, `All ${edits.length} edited value(s) read back correctly`);

  const before = extractWithProfile(profile, original.payloads).entities;
  const after = extractWithProfile(profile, re.payloads).entities;
  for (const k of Object.keys(before)) {
    const same = before[k].length === after[k].length;
    add(same, `${k}: ${after[k].length} record(s) after export (${same ? 'unchanged count' : `was ${before[k].length}`})`);
  }
  return summarise(checks);
}

function summarise(checks) {
  const passed = checks.every(c => c.ok);
  return {
    checks,
    passed,
    status: passed ? 'internally-consistent' : 'failed',
    statement: passed
      ? 'All in-editor checks passed. Compatibility with FMM27 is NOT verified until the file is opened successfully in the game.'
      : 'Validation failed. Do not use this file.',
  };
}
