// SYNTHETIC test fixtures. These are NOT FMM27 saves and do not describe the FMM27
// format. They exercise the generic engine (compression layers, size fields, record
// tables, edits) with a structure invented purely for testing.
import zlib from 'node:zlib';

export const SYN_PLAYERS = [
  { id: 1001, name: 'Alex Testman', age: 19, ca: 112, pa: 165, fin: 12, pas: 14, pac: 15, prof: 16, pos: 'ST' },
  { id: 1002, name: 'Bruno Fixture', age: 27, ca: 140, pa: 142, fin: 8, pas: 16, pac: 11, prof: 12, pos: 'MC' },
  { id: 1003, name: 'Carl Sample', age: 31, ca: 128, pa: 130, fin: 4, pas: 10, pac: 9, prof: 18, pos: 'DC' },
  { id: 1004, name: 'Dan Mock', age: 22, ca: 95, pa: 150, fin: 3, pas: 9, pac: 10, prof: 9, pos: 'GK' },
];

/** record: u32 id | pstr8 name | u8 age | u8 ca | u8 pa | u8 fin | u8 pas | u8 pac | u8 prof | pstr8 pos  => variable length */
export function buildPayload(players = SYN_PLAYERS) {
  const parts = [Buffer.from('SYNTH-PAYLOAD\0'), Buffer.alloc(2)];
  parts[1].writeUInt16LE(players.length);
  for (const p of players) {
    const id = Buffer.alloc(4); id.writeUInt32LE(p.id);
    const name = Buffer.from(p.name, 'utf8');
    const pos = Buffer.from(p.pos, 'utf8');
    parts.push(id, Buffer.from([name.length]), name, Buffer.from([p.age, p.ca, p.pa, p.fin, p.pas, p.pac, p.prof, pos.length]), pos);
  }
  parts.push(Buffer.from('TRAILER-UNKNOWN-DATA'));
  return new Uint8Array(Buffer.concat(parts));
}

/** File: 8-byte magic | u32le compressed size | u32le decoded size | zlib stream | 6-byte footer */
export function buildFile(payload = buildPayload()) {
  const z = zlib.deflateSync(Buffer.from(payload), { level: 9 });
  const head = Buffer.alloc(16);
  Buffer.from('SYNSAVE1').copy(head, 0);
  head.writeUInt32LE(z.length, 8);
  head.writeUInt32LE(payload.length, 12);
  return new Uint8Array(Buffer.concat([head, z, Buffer.from('FOOTER')]));
}

export const SYN_PROFILE = {
  schemaVersion: 1,
  name: 'Synthetic test layout',
  verified: false,
  entities: {
    players: {
      payload: 'seg:0',
      locate: { mode: 'sequential', start: 16, count: 4 },
      attributeMax: 20,
      fields: [
        { key: 'id', type: 'u32le', at: 0 },
        { key: 'name', type: 'pstr8', at: 4 },
        { key: 'age', type: 'u8', at: { after: 'name', plus: 0 } },
        { key: 'ca', type: 'u8', at: { after: 'age', plus: 0 }, editable: true, min: 1, max: 200 },
        { key: 'pa', type: 'u8', at: { after: 'ca', plus: 0 }, editable: true, min: 1, max: 200 },
        { key: 'attr.finishing', type: 'u8', at: { after: 'pa', plus: 0 }, editable: true, min: 1, max: 20 },
        { key: 'attr.passing', type: 'u8', at: { after: 'attr.finishing', plus: 0 }, editable: true, min: 1, max: 20 },
        { key: 'attr.pace', type: 'u8', at: { after: 'attr.passing', plus: 0 }, editable: true, min: 1, max: 20 },
        { key: 'pers.professionalism', type: 'u8', at: { after: 'attr.pace', plus: 0 }, editable: true, min: 1, max: 20 },
        { key: 'positions', type: 'pstr8', at: { after: 'pers.professionalism', plus: 0 } },
      ],
    },
  },
};
