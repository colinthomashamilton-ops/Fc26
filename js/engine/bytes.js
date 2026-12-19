// Low-level byte utilities. Pure functions, no DOM access.

export function toU8(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (ArrayBuffer.isView(buf)) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  throw new TypeError('Expected ArrayBuffer or typed array');
}

export function hex(n, width = 2) {
  return n.toString(16).toUpperCase().padStart(width, '0');
}

export function hexDump(u8, start = 0, length = 256, highlight = []) {
  const rows = [];
  const end = Math.min(u8.length, start + length);
  for (let row = start - (start % 16); row < end; row += 16) {
    const cells = [];
    let ascii = '';
    for (let i = row; i < row + 16; i++) {
      if (i < start || i >= end) { cells.push(null); ascii += ' '; continue; }
      const b = u8[i];
      const hl = highlight.find(h => i >= h.start && i < h.end);
      cells.push({ offset: i, byte: b, hl: hl ? hl.cls : null });
      ascii += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.';
    }
    rows.push({ offset: row, cells, ascii });
  }
  return rows;
}

export function startsWith(u8, sig, offset = 0) {
  if (offset + sig.length > u8.length) return false;
  for (let i = 0; i < sig.length; i++) if (u8[offset + i] !== sig[i]) return false;
  return true;
}

export function indexOfBytes(u8, needle, from = 0) {
  const n = needle.length;
  if (!n) return -1;
  const first = needle[0];
  outer: for (let i = from; i <= u8.length - n; i++) {
    if (u8[i] !== first) continue;
    for (let j = 1; j < n; j++) if (u8[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

export function findAll(u8, needle, limit = 100000) {
  const out = [];
  let i = 0;
  while (out.length < limit) {
    i = indexOfBytes(u8, needle, i);
    if (i < 0) break;
    out.push(i);
    i += 1;
  }
  return out;
}

/** Shannon entropy in bits per byte (0..8). */
export function entropy(u8, start = 0, end = u8.length) {
  const counts = new Uint32Array(256);
  const len = end - start;
  if (len <= 0) return 0;
  for (let i = start; i < end; i++) counts[u8[i]]++;
  let e = 0;
  for (let i = 0; i < 256; i++) {
    if (!counts[i]) continue;
    const p = counts[i] / len;
    e -= p * Math.log2(p);
  }
  return e;
}

export function entropyMap(u8, blocks = 128) {
  const size = Math.max(256, Math.ceil(u8.length / blocks));
  const out = [];
  for (let s = 0; s < u8.length; s += size) {
    out.push({ offset: s, length: Math.min(size, u8.length - s), entropy: entropy(u8, s, Math.min(u8.length, s + size)) });
  }
  return out;
}

/** Typed field read. Returns {value, size} or throws RangeError when out of bounds. */
export function readField(u8, offset, type) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const need = FIXED_SIZES[type];
  if (need !== undefined) {
    if (offset < 0 || offset + need > u8.length) throw new RangeError(`Field ${type} at ${offset} out of bounds`);
    switch (type) {
      case 'u8': return { value: dv.getUint8(offset), size: 1 };
      case 'i8': return { value: dv.getInt8(offset), size: 1 };
      case 'u16le': return { value: dv.getUint16(offset, true), size: 2 };
      case 'u16be': return { value: dv.getUint16(offset, false), size: 2 };
      case 'i16le': return { value: dv.getInt16(offset, true), size: 2 };
      case 'i16be': return { value: dv.getInt16(offset, false), size: 2 };
      case 'u32le': return { value: dv.getUint32(offset, true), size: 4 };
      case 'u32be': return { value: dv.getUint32(offset, false), size: 4 };
      case 'i32le': return { value: dv.getInt32(offset, true), size: 4 };
      case 'i32be': return { value: dv.getInt32(offset, false), size: 4 };
      case 'f32le': return { value: dv.getFloat32(offset, true), size: 4 };
      case 'f32be': return { value: dv.getFloat32(offset, false), size: 4 };
      case 'f64le': return { value: dv.getFloat64(offset, true), size: 8 };
      case 'u64le': return { value: Number(dv.getBigUint64(offset, true)), size: 8 };
    }
  }
  const dec8 = new TextDecoder('utf-8', { fatal: false });
  switch (type) {
    case 'cstr': {
      let e = offset;
      while (e < u8.length && u8[e] !== 0) e++;
      if (e >= u8.length) throw new RangeError('Unterminated cstr');
      return { value: dec8.decode(u8.subarray(offset, e)), size: e - offset + 1 };
    }
    case 'pstr8': case 'pstr16le': case 'pstr32le': case 'pstr16be': case 'pstr32be': {
      const lenType = { pstr8: 'u8', pstr16le: 'u16le', pstr32le: 'u32le', pstr16be: 'u16be', pstr32be: 'u32be' }[type];
      const l = readField(u8, offset, lenType);
      const s = offset + l.size;
      if (s + l.value > u8.length) throw new RangeError('pstr out of bounds');
      return { value: dec8.decode(u8.subarray(s, s + l.value)), size: l.size + l.value };
    }
    case 'utf16pstr16le': {
      const l = readField(u8, offset, 'u16le');
      const bytes = l.value * 2;
      if (offset + 2 + bytes > u8.length) throw new RangeError('utf16 string out of bounds');
      return { value: new TextDecoder('utf-16le').decode(u8.subarray(offset + 2, offset + 2 + bytes)), size: 2 + bytes };
    }
  }
  throw new Error(`Unknown field type: ${type}`);
}

export const FIXED_SIZES = {
  u8: 1, i8: 1, u16le: 2, u16be: 2, i16le: 2, i16be: 2,
  u32le: 4, u32be: 4, i32le: 4, i32be: 4, f32le: 4, f32be: 4, f64le: 8, u64le: 8,
};

export const NUMERIC_RANGES = {
  u8: [0, 255], i8: [-128, 127], u16le: [0, 65535], u16be: [0, 65535], i16le: [-32768, 32767], i16be: [-32768, 32767],
  u32le: [0, 4294967295], u32be: [0, 4294967295], i32le: [-2147483648, 2147483647], i32be: [-2147483648, 2147483647],
};

/** Write a fixed-size integer field in place. Only integer types are writable. */
export function writeField(u8, offset, type, value) {
  const range = NUMERIC_RANGES[type];
  if (!range) throw new Error(`Type ${type} is not writable`);
  if (!Number.isInteger(value) || value < range[0] || value > range[1]) throw new RangeError(`Value ${value} out of range for ${type}`);
  const size = FIXED_SIZES[type];
  if (offset < 0 || offset + size > u8.length) throw new RangeError('Write out of bounds');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  switch (type) {
    case 'u8': dv.setUint8(offset, value); break;
    case 'i8': dv.setInt8(offset, value); break;
    case 'u16le': dv.setUint16(offset, value, true); break;
    case 'u16be': dv.setUint16(offset, value, false); break;
    case 'i16le': dv.setInt16(offset, value, true); break;
    case 'i16be': dv.setInt16(offset, value, false); break;
    case 'u32le': dv.setUint32(offset, value, true); break;
    case 'u32be': dv.setUint32(offset, value, false); break;
    case 'i32le': dv.setInt32(offset, value, true); break;
    case 'i32be': dv.setInt32(offset, value, false); break;
  }
  return size;
}

export async function sha256Hex(u8) {
  const d = await crypto.subtle.digest('SHA-256', toU8(u8));
  return Array.from(new Uint8Array(d), b => hex(b)).join('').toLowerCase();
}

export function crc32(u8) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = table[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

export function adler32(u8) {
  let a = 1, b = 0;
  for (let i = 0; i < u8.length; i++) { a = (a + u8[i]) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}
