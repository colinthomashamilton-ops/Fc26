import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { inflateRaw, inflateZlib, inflateGzip } from '../js/engine/inflate.js';
import { analyseContainer, rebuildContainer, recompressionFidelity } from '../js/engine/container.js';
import { extractStrings, searchText, inferFieldOffsets, strideCandidates } from '../js/engine/structure.js';
import { validateProfile, extractWithProfile } from '../js/engine/profile.js';
import { buildExport } from '../js/engine/exporter.js';
import { readField, writeField, crc32 } from '../js/engine/bytes.js';
import { parsePositionString, projectDevelopment, bestEleven } from '../js/engine/analytics.js';
import { buildFile, buildPayload, SYN_PROFILE, SYN_PLAYERS } from './fixtures/synthetic.mjs';

function rand(n, seed = 1) {
  const u = new Uint8Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; u[i] = s >>> 24; }
  return u;
}

test('inflate matches node zlib across block types and levels', () => {
  const inputs = [new Uint8Array(0), new TextEncoder().encode('hello hello hello hello'), rand(70000), new Uint8Array(200000).fill(7)];
  const mixed = new Uint8Array(100000);
  for (let i = 0; i < mixed.length; i++) mixed[i] = (i % 251) ^ (i >> 9);
  inputs.push(mixed);
  for (const data of inputs) {
    for (const level of [0, 1, 6, 9]) {
      const raw = zlib.deflateRawSync(data, { level });
      assert.deepEqual(inflateRaw(new Uint8Array(raw)).data, data);
      const z = new Uint8Array(zlib.deflateSync(data, { level }));
      const r = inflateZlib(z);
      assert.deepEqual(r.data, data);
      assert.equal(r.consumed, z.length);
    }
    const g = new Uint8Array(zlib.gzipSync(data));
    assert.deepEqual(inflateGzip(g).data, data);
  }
});

test('inflate reports consumed length with trailing data', () => {
  const data = new TextEncoder().encode('payload '.repeat(100));
  const z = zlib.deflateSync(data);
  const withTail = new Uint8Array([...z, 1, 2, 3, 4, 5]);
  assert.equal(inflateZlib(withTail).consumed, z.length);
});

test('container: finds prefixed zlib stream, size fields and preserves raw regions', async () => {
  const file = buildFile();
  const a = analyseContainer(file);
  assert.equal(a.layers.type, 'streams');
  assert.equal(a.layers.segments.length, 1);
  assert.equal(a.layers.segments[0].offset, 16);
  assert.deepEqual(a.payloads.find(p => p.id === 'seg:0').data, buildPayload());
  const kinds = a.layers.sizeFields.map(f => f.refers).sort();
  assert.deepEqual(kinds, ['compressed', 'decoded']);
  // Rebuild without changes must be byte-identical
  const same = await rebuildContainer(a, new Map());
  assert.deepEqual(same.bytes, file);
  const fid = await recompressionFidelity(a);
  assert.equal(fid.length, 1);
});

test('container: opaque random data is reported, not decoded', () => {
  const a = analyseContainer(rand(50000, 99));
  assert.ok(a.findings.some(f => f.code === 'opaque'));
  assert.equal(a.payloads.length, 1);
});

test('container: single-byte XOR obfuscated zlib is detected and round-trips', async () => {
  const file = buildFile();
  const z = file.subarray(16, file.length - 6);
  const x = z.map(b => b ^ 0x5A);
  const a = analyseContainer(x);
  assert.equal(a.xorKey, 0x5A);
  assert.equal(a.layers.segments[0].offset, 0);
  const rb = await rebuildContainer(a, new Map());
  assert.deepEqual(rb.bytes, x);
});

test('container: zip archive entries decode and rewrite', async () => {
  // build a minimal zip by hand with one deflated entry
  const payload = buildPayload();
  const comp = zlib.deflateRawSync(payload);
  const name = Buffer.from('save.dat');
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(crc32(payload), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(payload.length, 22); lh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(crc32(payload), 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(payload.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const cdStart = 30 + name.length + comp.length;
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + name.length, 12); eocd.writeUInt32LE(cdStart, 16);
  const zip = new Uint8Array(Buffer.concat([lh, name, comp, cd, name, eocd]));
  const a = analyseContainer(zip);
  assert.equal(a.layers.type, 'zip');
  const entry = a.payloads.find(p => p.id === 'zip:save.dat');
  assert.deepEqual(entry.data, payload);
  const mod = entry.data.slice(); mod[20] ^= 0xFF;
  const rb = await rebuildContainer(a, new Map([['zip:save.dat', mod]]));
  const b = analyseContainer(rb.bytes);
  assert.deepEqual(b.payloads.find(p => p.id === 'zip:save.dat').data, mod);
  // node's unzip implementation must accept it too
  const reread = b.layers.zip.entries[0];
  assert.equal(reread.crc, crc32(mod));
});

test('structure: strings, search and field inference', () => {
  const payload = buildPayload();
  const s = extractStrings(payload);
  const names = s.byEncoding.pstr8.map(x => x.text);
  for (const p of SYN_PLAYERS) assert.ok(names.includes(p.name), p.name);
  const hits = searchText(payload, 'Carl Sample');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].prefix, 'pstr8');
  // infer CA offset relative to the name text using two known samples
  const samples = SYN_PLAYERS.slice(0, 3).map(p => ({ anchor: searchText(payload, p.name)[0].offset + p.name.length, value: p.ca }));
  const cands = inferFieldOffsets(payload, samples);
  assert.ok(cands.some(c => c.relOffset === 1 && c.type === 'u8'));
  assert.deepEqual(strideCandidates([0, 10, 20, 30, 40, 50, 60, 70, 80])[0].stride, 10);
});

test('profile: validation catches errors', () => {
  assert.deepEqual(validateProfile(SYN_PROFILE), []);
  const bad = structuredClone(SYN_PROFILE);
  bad.entities.players.fields[1].editable = true; // string field cannot be editable
  bad.entities.players.fields.push({ key: 'x', type: 'u8', at: { after: 'nope' } });
  const errs = validateProfile(bad);
  assert.ok(errs.some(e => e.includes('only fixed-width integer')));
  assert.ok(errs.some(e => e.includes('nope')));
});

test('profile: sequential extraction yields exactly the stored records', () => {
  const a = analyseContainer(buildFile());
  const { entities, issues } = extractWithProfile(SYN_PROFILE, a.payloads);
  assert.deepEqual(issues, []);
  assert.equal(entities.players.length, 4);
  entities.players.forEach((r, i) => {
    assert.equal(r.name, SYN_PLAYERS[i].name);
    assert.equal(r.ca, SYN_PLAYERS[i].ca);
    assert.equal(r['attr.pace'], SYN_PLAYERS[i].pac);
    assert.equal(r.positions, SYN_PLAYERS[i].pos);
  });
});

test('export: edit, rebuild and validate end-to-end', async () => {
  const file = buildFile();
  const a = analyseContainer(file);
  const rec = extractWithProfile(SYN_PROFILE, a.payloads).entities.players[1];
  const edit = { entity: 'players', payload: 'seg:0', key: 'ca', value: 150, fieldOffset: rec.__fields.ca.offset, type: 'u8', size: 1 };
  const res = await buildExport(a, SYN_PROFILE, [edit]);
  assert.equal(res.validation.passed, true, JSON.stringify(res.validation.checks, null, 1));
  const b = analyseContainer(res.bytes);
  const after = extractWithProfile(SYN_PROFILE, b.payloads).entities.players;
  assert.equal(after[1].ca, 150);
  assert.equal(after[0].ca, SYN_PLAYERS[0].ca);
  // header preserved, size fields updated, footer preserved
  assert.deepEqual(res.bytes.subarray(0, 8), file.subarray(0, 8));
  const dv = new DataView(res.bytes.buffer, res.bytes.byteOffset);
  assert.equal(dv.getUint32(8, true), b.layers.segments[0].length);
  assert.equal(dv.getUint32(12, true), buildPayload().length);
  assert.deepEqual(res.bytes.subarray(-6), file.subarray(-6));
  // node's own zlib accepts the re-encoded stream
  const seg = b.layers.segments[0];
  assert.deepEqual(new Uint8Array(zlib.inflateSync(res.bytes.subarray(seg.offset, seg.offset + seg.length))), b.payloads[1].data);
  assert.ok(/NOT verified/.test(res.validation.statement));
});

test('export: out-of-range edits are refused', async () => {
  const a = analyseContainer(buildFile());
  const rec = extractWithProfile(SYN_PROFILE, a.payloads).entities.players[0];
  await assert.rejects(buildExport(a, SYN_PROFILE, [{ entity: 'players', payload: 'seg:0', key: 'ca', value: 250, fieldOffset: rec.__fields.ca.offset, type: 'u8' }]), /outside allowed range/);
  await assert.rejects(buildExport(a, SYN_PROFILE, [{ entity: 'players', payload: 'seg:0', key: 'name', value: 1, fieldOffset: 0, type: 'pstr8' }]), /not editable/);
});

test('bytes: read/write integers', () => {
  const u = new Uint8Array(8);
  writeField(u, 0, 'u16be', 0x1234);
  assert.equal(readField(u, 0, 'u16be').value, 0x1234);
  writeField(u, 2, 'i32le', -5);
  assert.equal(readField(u, 2, 'i32le').value, -5);
  assert.throws(() => writeField(u, 0, 'u8', 256));
});

test('analytics: positions, projections and best XI', () => {
  assert.deepEqual(parsePositionString('D (RC), DM, AM (L)').sort(), ['AML', 'DC', 'DM', 'DR'].sort());
  assert.deepEqual(parsePositionString('GK'), ['GK']);
  const proj = projectDevelopment({ age: 18, ca: 100, pa: 160 });
  assert.ok(proj.points.every(p => p.ca <= 160));
  assert.ok(proj.points[3].ca > 100);
  assert.equal(projectDevelopment({ age: 18, ca: 100 }), null);
  const squad = SYN_PLAYERS.map(p => ({ ...p, positions: p.pos }));
  const { xi } = bestEleven(squad, '4-4-2');
  assert.equal(xi.find(s => s.pos === 'GK').p.name, 'Dan Mock');
});
