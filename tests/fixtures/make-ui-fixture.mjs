// Generates a SYNTHETIC save-like file plus a matching profile for UI testing only.
// Not an FMM27 save and not a description of the FMM27 format.
// Usage: node tests/fixtures/make-ui-fixture.mjs <outDir>
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const ATTRS = ['finishing', 'passing', 'dribbling', 'tackling', 'marking', 'heading', 'crossing', 'technique', 'firstTouch', 'longShots',
  'anticipation', 'composure', 'decisions', 'positioning', 'vision', 'workRate', 'teamwork', 'offTheBall', 'concentration', 'bravery',
  'pace', 'acceleration', 'stamina', 'strength', 'jumping', 'agility', 'balance',
  'reflexes', 'handling', 'oneOnOnes', 'aerialReach', 'commandOfArea', 'kicking', 'rushingOut'];
const PERS = ['professionalism', 'determination', 'ambition', 'pressure', 'temperament'];
const POS = ['GK', 'D (C)', 'D (R)', 'D (L)', 'DM', 'M (C)', 'AM (R)', 'AM (L)', 'AM (C)', 'ST (C)'];

export function makeFixture(seed = 7, label = 'A', ageShift = 0, caShift = 0) {
  let s = seed;
  const rnd = (lo, hi) => { s = (s * 1103515245 + 12345) >>> 0; return lo + (s >>> 8) % (hi - lo + 1); };
  const STRIDE = 96;
  const clubs = ['Northgate Rovers', 'Ashford Athletic', 'Kingsmere United'];
  const players = [];
  for (let i = 0; i < 66; i++) {
    const pos = POS[i % POS.length];
    const gk = pos === 'GK';
    const a = {};
    for (const k of ATTRS) a[k] = gk === ['reflexes', 'handling', 'oneOnOnes', 'aerialReach', 'commandOfArea', 'kicking', 'rushingOut'].includes(k) ? rnd(9, 18) : rnd(3, 16);
    const age = rnd(17, 34) + ageShift;
    const ca = Math.min(200, rnd(70, 160) + caShift);
    players.push({ id: 5000 + i, name: `Synth Player ${String(i).padStart(2, '0')}`, club: i % 3, age, ca, pa: Math.min(200, Math.max(ca, ca + rnd(0, 50))), pos, a, p: Object.fromEntries(PERS.map(k => [k, rnd(4, 20)])), value: rnd(1, 900) * 10000, wage: rnd(5, 200) * 100 });
  }
  // payload: header(32) | club table @64 (3 x 48) | player table @256 (n x 96)
  const buf = Buffer.alloc(256 + players.length * STRIDE + 64);
  buf.write(`SYNTHETIC-UI-FIXTURE-${label}`, 0);
  clubs.forEach((c, i) => {
    const o = 64 + i * 48;
    buf.writeUInt16LE(100 + i, o); buf.writeUInt8(c.length, o + 2); buf.write(c, o + 3);
    buf.writeInt32LE(rnd(-5, 80) * 100000, o + 36); buf.writeUInt32LE(rnd(1, 50) * 100000, o + 40); buf.writeUInt16LE(rnd(50, 200), o + 44);
  });
  players.forEach((p, i) => {
    const o = 256 + i * STRIDE;
    buf.writeUInt32LE(p.id, o); buf.writeUInt8(p.name.length, o + 4); buf.write(p.name, o + 5);
    buf.writeUInt8(p.age, o + 30); buf.writeUInt8(p.ca, o + 31); buf.writeUInt8(p.pa, o + 32); buf.writeUInt16LE(100 + p.club, o + 33);
    buf.writeUInt8(p.pos.length, o + 35); buf.write(p.pos, o + 36);
    ATTRS.forEach((k, j) => buf.writeUInt8(p.a[k], o + 44 + j));
    PERS.forEach((k, j) => buf.writeUInt8(p.p[k], o + 78 + j));
    buf.writeUInt32LE(p.value, o + 84); buf.writeUInt16LE(p.wage, o + 88);
  });
  const z = zlib.deflateSync(buf, { level: 6 });
  const head = Buffer.alloc(12); head.write('SYNF', 0); head.writeUInt32LE(z.length, 4); head.writeUInt32LE(buf.length, 8);
  const file = Buffer.concat([head, z]);
  const profile = {
    schemaVersion: 1, name: 'Synthetic UI fixture layout', verified: false, notes: 'Test-only layout for the synthetic fixture.',
    entities: {
      players: {
        payload: 'seg:0', locate: { mode: 'table', start: 256, stride: STRIDE, count: players.length }, attributeMax: 20,
        fields: [
          { key: 'id', type: 'u32le', at: 0 }, { key: 'name', type: 'pstr8', at: 4 },
          { key: 'age', type: 'u8', at: 30, editable: true, min: 14, max: 45 }, { key: 'ca', type: 'u8', at: 31, editable: true, min: 1, max: 200 },
          { key: 'pa', type: 'u8', at: 32, editable: true, min: 1, max: 200 }, { key: 'clubId', type: 'u16le', at: 33 },
          { key: 'positions', type: 'pstr8', at: 35 },
          ...ATTRS.map((k, j) => ({ key: `attr.${k}`, type: 'u8', at: 44 + j, editable: true, min: 1, max: 20 })),
          ...PERS.map((k, j) => ({ key: `pers.${k}`, type: 'u8', at: 78 + j, editable: true, min: 1, max: 20 })),
          { key: 'value', type: 'u32le', at: 84 }, { key: 'wage', type: 'u16le', at: 88 },
        ],
      },
      clubs: {
        payload: 'seg:0', locate: { mode: 'table', start: 64, stride: 48, count: 3 },
        fields: [{ key: 'id', type: 'u16le', at: 0 }, { key: 'name', type: 'pstr8', at: 2 }, { key: 'balance', type: 'i32le', at: 36, editable: true }, { key: 'transferBudget', type: 'u32le', at: 40, editable: true }, { key: 'reputation', type: 'u16le', at: 44 }],
      },
    },
  };
  return { file, profile };
}

if (process.argv[2]) {
  const out = process.argv[2];
  fs.mkdirSync(out, { recursive: true });
  const a = makeFixture(7, 'A');
  const b = makeFixture(7, 'B', 1, 6); // same players one season later
  fs.writeFileSync(path.join(out, 'synthetic-career.fms'), a.file);
  fs.writeFileSync(path.join(out, 'synthetic-career-2.fms'), b.file);
  fs.writeFileSync(path.join(out, 'synthetic-profile.json'), JSON.stringify(a.profile, null, 2));
  console.log('written to', out);
}
