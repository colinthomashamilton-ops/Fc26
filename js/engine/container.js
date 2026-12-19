// Container layer: detects how the save bytes are wrapped (compression, archives,
// obfuscation) and exposes decoded payloads. Also rebuilds the container after edits.
// Nothing here assumes a specific FMM layout: every finding is derived from the bytes.

import { startsWith, entropy, crc32, bytesEqual, toU8 } from './bytes.js';
import { inflateRaw, inflateZlib, inflateGzip, isZlibHeader } from './inflate.js';

export const SIGNATURES = [
  { id: 'gzip', name: 'gzip', sig: [0x1F, 0x8B, 0x08], decodable: true },
  { id: 'zip', name: 'ZIP archive', sig: [0x50, 0x4B, 0x03, 0x04], decodable: true },
  { id: 'zstd', name: 'Zstandard frame', sig: [0x28, 0xB5, 0x2F, 0xFD], decodable: false },
  { id: 'lz4', name: 'LZ4 frame', sig: [0x04, 0x22, 0x4D, 0x18], decodable: false },
  { id: 'xz', name: 'XZ stream', sig: [0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00], decodable: false },
  { id: 'bzip2', name: 'bzip2', sig: [0x42, 0x5A, 0x68], decodable: false },
  { id: '7z', name: '7-Zip', sig: [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C], decodable: false },
  { id: 'sqlite', name: 'SQLite database', sig: [...'SQLite format 3'].map(c => c.charCodeAt(0)), decodable: false },
];

const MIN_DECODED = 16;

/**
 * Analyse the container. Returns { layers, payloads, findings, xorKey }.
 * payloads: [{ id, label, kind, offset, length, data, meta }]
 */
export function analyseContainer(input, { log = () => {}, maxScanAttempts = 50000 } = {}) {
  const file = toU8(input);
  const findings = [];
  const payloads = [];
  let xorKey = null;
  let bytes = file;

  // 1. Magic signatures at offset 0
  const magic = SIGNATURES.find(s => startsWith(file, s.sig));
  if (magic) {
    findings.push({ level: 'info', code: 'magic', text: `File begins with ${magic.name} signature` });
    if (!magic.decodable) findings.push({ level: 'warn', code: 'codec-unsupported', text: `${magic.name} decoding is not implemented in this build; structure cannot be decoded further.` });
  } else {
    findings.push({ level: 'info', code: 'magic', text: 'No known container signature at offset 0' });
  }

  // 2. Single-byte XOR obfuscation probe (only when nothing recognisable at offset 0)
  if (!magic && !isZlibHeader(file, 0)) {
    const probe = detectXor(file);
    if (probe) {
      xorKey = probe.key;
      bytes = xorBytes(file, xorKey);
      findings.push({ level: 'info', code: 'xor', text: `Single-byte XOR key 0x${xorKey.toString(16).padStart(2, '0')} produces ${probe.reason}` });
    }
  }

  // 3. ZIP archive
  if (startsWith(bytes, [0x50, 0x4B, 0x03, 0x04])) {
    try {
      const zip = readZip(bytes);
      findings.push({ level: 'ok', code: 'zip', text: `ZIP archive with ${zip.entries.length} entr${zip.entries.length === 1 ? 'y' : 'ies'}` });
      for (const e of zip.entries) {
        if (e.data) payloads.push({ id: `zip:${e.name}`, label: `ZIP entry ${e.name}`, kind: 'zip-entry', offset: e.localOffset, length: e.compressedSize, data: e.data, meta: { method: e.method, name: e.name } });
        else findings.push({ level: 'warn', code: 'zip-method', text: `Entry ${e.name} uses unsupported method ${e.method}` });
      }
      return { file, bytes, layers: { type: 'zip', zip }, payloads, findings, xorKey };
    } catch (err) {
      findings.push({ level: 'error', code: 'zip-bad', text: `ZIP parse failed: ${err.message}` });
    }
  }

  // 4. Scan for embedded zlib / gzip streams
  const segments = [];
  let attempts = 0;
  for (let i = 0; i < bytes.length - 2 && attempts < maxScanAttempts; i++) {
    let res = null, kind = null;
    if (bytes[i] === 0x1F && bytes[i + 1] === 0x8B && bytes[i + 2] === 8) {
      attempts++;
      try { res = inflateGzip(bytes, i); kind = 'gzip'; } catch { /* not a stream */ }
    } else if (isZlibHeader(bytes, i)) {
      attempts++;
      try { res = inflateZlib(bytes, i); kind = 'zlib'; } catch { /* not a stream */ }
    }
    if (res && res.data.length >= MIN_DECODED) {
      const seg = { kind, offset: i, length: res.consumed, data: res.data };
      if (kind === 'zlib') {
        seg.level = res.level;
        seg.adlerOk = adler32(res.data) === res.adler;
      }
      segments.push(seg);
      log(`${kind} stream at 0x${i.toString(16)}: ${res.consumed} → ${res.data.length} bytes`);
      i += res.consumed - 1;
    }
  }
  if (attempts >= maxScanAttempts) findings.push({ level: 'warn', code: 'scan-limit', text: `Stream scan stopped after ${maxScanAttempts} candidate headers` });

  // 5. Raw deflate at the start (no header) when nothing else matched
  if (!segments.length && !magic) {
    for (const off of [0, 4, 8, 12, 16]) {
      try {
        const r = inflateRaw(bytes, off);
        if (r.data.length >= MIN_DECODED && r.consumed > bytes.length * 0.9 - off) {
          segments.push({ kind: 'deflate-raw', offset: off, length: r.consumed, data: r.data });
          break;
        }
      } catch { /* not raw deflate */ }
    }
  }

  // Describe segments and detect size fields that reference them
  const sizeFields = [];
  segments.forEach((seg, idx) => {
    const cover = (seg.length / bytes.length * 100).toFixed(1);
    findings.push({ level: 'ok', code: 'stream', text: `${seg.kind} stream #${idx} at 0x${seg.offset.toString(16)}: ${seg.length} bytes compressed (${cover}% of file) → ${seg.data.length} bytes${seg.kind === 'zlib' ? `, Adler-32 ${seg.adlerOk ? 'valid' : 'MISMATCH'}` : ''}` });
    const lo = Math.max(idx ? segments[idx - 1].offset + segments[idx - 1].length : 0, seg.offset - 32);
    for (let p = lo; p + 4 <= seg.offset; p++) {
      const le = (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
      const be = ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0;
      for (const [val, endian] of [[le, 'le'], [be, 'be']]) {
        if (val === seg.length) sizeFields.push({ offset: p, endian, segment: idx, refers: 'compressed' });
        else if (val === seg.data.length) sizeFields.push({ offset: p, endian, segment: idx, refers: 'decoded' });
      }
    }
    payloads.push({ id: `seg:${idx}`, label: `${seg.kind} stream #${idx} @0x${seg.offset.toString(16)}`, kind: seg.kind, offset: seg.offset, length: seg.length, data: seg.data, meta: { level: seg.level } });
  });
  // Overlapping candidates are coincidences of the byte pattern: keep little-endian,
  // 4-byte-aligned candidates first and drop anything that overlaps an accepted one.
  const ranked = [...sizeFields].sort((a, b) => (a.endian === 'le' ? 0 : 2) + (a.offset % 4 ? 1 : 0) - ((b.endian === 'le' ? 0 : 2) + (b.offset % 4 ? 1 : 0)));
  const accepted = [];
  for (const f of ranked) if (!accepted.some(g => Math.abs(g.offset - f.offset) < 4)) accepted.push(f);
  sizeFields.length = 0;
  sizeFields.push(...accepted.sort((a, b) => a.offset - b.offset));
  for (const f of sizeFields) findings.push({ level: 'info', code: 'size-field', text: `u32${f.endian} at 0x${f.offset.toString(16)} equals the ${f.refers} size of stream #${f.segment} (will be updated on export)` });

  const covered = segments.reduce((a, s) => a + s.length, 0);
  if (segments.length) {
    const unc = bytes.length - covered;
    findings.push({ level: 'info', code: 'coverage', text: `${unc} byte(s) outside compressed streams are preserved verbatim on export` });
  } else if (!magic) {
    const e = entropy(bytes);
    if (e > 7.5) findings.push({ level: 'warn', code: 'opaque', text: `No decodable compression found and entropy is ${e.toFixed(2)} bits/byte: data is likely encrypted or uses an unsupported codec. Records cannot be extracted.` });
    else findings.push({ level: 'info', code: 'uncompressed', text: `No compression found; entropy ${e.toFixed(2)} bits/byte suggests an uncompressed binary structure. The whole file is analysed as one payload.` });
  }

  // The file itself (after XOR if any) is always a payload: uncompressed saves are analysed directly.
  payloads.unshift({ id: 'file', label: xorKey !== null ? 'File (XOR decoded)' : 'File bytes', kind: 'raw', offset: 0, length: bytes.length, data: bytes, meta: {} });

  return { file, bytes, layers: { type: 'streams', segments: segments.map(({ data, ...s }) => ({ ...s, decodedLength: data.length })), sizeFields }, payloads, findings, xorKey };
}

function adler32(u8) {
  let a = 1, b = 0;
  for (let i = 0; i < u8.length; i++) { a = (a + u8[i]) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

function xorBytes(u8, key) {
  const out = new Uint8Array(u8.length);
  for (let i = 0; i < u8.length; i++) out[i] = u8[i] ^ key;
  return out;
}

function detectXor(u8) {
  const sample = u8.subarray(0, Math.min(u8.length, 4096));
  for (let key = 1; key < 256; key++) {
    const s0 = sample[0] ^ key, s1 = sample[1] ^ key;
    if ((s0 & 0x0F) === 8 && (s0 >> 4) <= 7 && ((s0 << 8) | s1) % 31 === 0) {
      try {
        const x = xorBytes(u8.subarray(0, Math.min(u8.length, 1 << 20)), key);
        const r = inflateZlib(x, 0);
        if (r.data.length >= MIN_DECODED) return { key, reason: 'a valid zlib stream at offset 0' };
      } catch { /* keep looking */ }
    }
    for (const sig of SIGNATURES) {
      if (sig.sig.every((b, i) => (sample[i] ^ key) === b)) return { key, reason: `a ${sig.name} signature` };
    }
  }
  return null;
}

// ---------------------------------------------------------------- ZIP

export function readZip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054B50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('End of central directory not found');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const comment = u8.slice(eocd + 22, eocd + 22 + dv.getUint16(eocd + 20, true));
  const entries = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014B50) throw new Error('Bad central directory entry');
    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const cdRecord = u8.slice(p, p + 46 + nameLen + extraLen + commLen);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    const lnameLen = dv.getUint16(localOffset + 26, true), lextraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lnameLen + lextraLen;
    const localHeader = u8.slice(localOffset, dataStart);
    const raw = u8.slice(dataStart, dataStart + compressedSize);
    let data = null;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRaw(raw, 0).data;
    entries.push({ name, method, compressedSize, localOffset, cdRecord, localHeader, raw, data, crc: dv.getUint32(p + 16, true) });
    p += cdRecord.length;
  }
  return { entries, comment };
}

async function deflateRawAsync(data) { return streamTransform(data, new CompressionStream('deflate-raw')); }
async function deflateZlibAsync(data) { return streamTransform(data, new CompressionStream('deflate')); }
async function gzipAsync(data) { return streamTransform(data, new CompressionStream('gzip')); }

async function streamTransform(data, ts) {
  const out = new Response(new Blob([data]).stream().pipeThrough(ts));
  return new Uint8Array(await out.arrayBuffer());
}

function concat(parts) {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function writeZip(zip, replacements) {
  const parts = [], cd = [];
  let offset = 0;
  for (const e of zip.entries) {
    const newData = replacements.get(`zip:${e.name}`);
    let raw = e.raw, crc = e.crc, usize = e.data ? e.data.length : null;
    if (newData) {
      raw = e.method === 8 ? await deflateRawAsync(newData) : newData;
      crc = crc32(newData);
      usize = newData.length;
    }
    const lh = e.localHeader.slice();
    const ldv = new DataView(lh.buffer);
    ldv.setUint16(6, ldv.getUint16(6, true) & ~0x0008, true); // sizes now in header, no data descriptor
    ldv.setUint32(14, crc, true); ldv.setUint32(18, raw.length, true);
    if (usize !== null) ldv.setUint32(22, usize, true);
    const cr = e.cdRecord.slice();
    const cdv = new DataView(cr.buffer);
    cdv.setUint16(8, cdv.getUint16(8, true) & ~0x0008, true);
    cdv.setUint32(16, crc, true); cdv.setUint32(20, raw.length, true);
    if (usize !== null) cdv.setUint32(24, usize, true);
    cdv.setUint32(42, offset, true);
    parts.push(lh, raw);
    offset += lh.length + raw.length;
    cd.push(cr);
  }
  const cdBytes = concat(cd);
  const eocd = new Uint8Array(22 + zip.comment.length);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054B50, true);
  edv.setUint16(8, zip.entries.length, true); edv.setUint16(10, zip.entries.length, true);
  edv.setUint32(12, cdBytes.length, true); edv.setUint32(16, offset, true);
  edv.setUint16(20, zip.comment.length, true);
  eocd.set(zip.comment, 22);
  return concat([...parts, cdBytes, eocd]);
}

/**
 * Rebuild the container with replaced payloads.
 * replacements: Map(payloadId -> Uint8Array). Unmodified streams are copied byte-for-byte.
 * Returns { bytes, report: [strings] }
 */
export async function rebuildContainer(analysis, replacements) {
  const report = [];
  let out;
  if (analysis.layers.type === 'zip') {
    out = await writeZip(analysis.layers.zip, replacements);
    report.push('ZIP archive rewritten; unmodified entries keep their original compressed bytes.');
  } else if (replacements.has('file')) {
    out = replacements.get('file').slice();
    report.push('Uncompressed payload written directly.');
    if (analysis.layers.segments.length) report.push('Note: file-level edits were applied to raw bytes; embedded streams were not re-encoded.');
  } else {
    const { segments, sizeFields } = analysis.layers;
    const src = analysis.bytes;
    const parts = [];
    let cursor = 0;
    const newSizes = [];
    const offsetShift = [];
    let shift = 0;
    for (let idx = 0; idx < segments.length; idx++) {
      const seg = segments[idx];
      parts.push(src.subarray(cursor, seg.offset));
      const replacement = replacements.get(`seg:${idx}`);
      let enc;
      if (replacement) {
        if (seg.kind === 'zlib') {
          enc = await deflateZlibAsync(replacement);
          // keep the original FLEVEL bits in the header when possible (cosmetic, FCHECK recomputed)
          const cmf = enc[0];
          const flgBase = src[seg.offset + 1] & 0xE0;
          let flg = flgBase;
          flg += 31 - (((cmf << 8) | flg) % 31);
          if (flg > 255 || (flg & 0x20)) flg = enc[1];
          enc = enc.slice(); enc[1] = flg;
        } else if (seg.kind === 'gzip') enc = await gzipAsync(replacement);
        else enc = await deflateRawAsync(replacement);
        report.push(`Stream #${idx} (${seg.kind}) re-encoded: ${seg.length} → ${enc.length} bytes compressed, ${seg.decodedLength} → ${replacement.length} bytes decoded.`);
        newSizes[idx] = { compressed: enc.length, decoded: replacement.length };
      } else {
        enc = src.subarray(seg.offset, seg.offset + seg.length);
        newSizes[idx] = { compressed: seg.length, decoded: seg.decodedLength };
      }
      shift += enc.length - seg.length;
      offsetShift.push({ end: seg.offset + seg.length, shift });
      parts.push(enc);
      cursor = seg.offset + seg.length;
    }
    parts.push(src.subarray(cursor));
    out = concat(parts);
    // Update size fields (located before their stream, in raw regions). Compute shifted offsets.
    for (const f of sizeFields) {
      // shift = cumulative size change of all streams that end before this field
      const before = offsetShift.filter(o => o.end <= f.offset);
      const s = before.length ? before[before.length - 1].shift : 0;
      const pos = f.offset + s;
      const val = f.refers === 'compressed' ? newSizes[f.segment].compressed : newSizes[f.segment].decoded;
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      const old = dv.getUint32(pos, f.endian === 'le');
      if (old !== val) {
        dv.setUint32(pos, val, f.endian === 'le');
        report.push(`Size field at 0x${pos.toString(16)} updated ${old} → ${val}.`);
      }
    }
  }
  if (analysis.xorKey !== null) {
    out = xorBytes(out, analysis.xorKey);
    report.push(`Re-applied XOR key 0x${analysis.xorKey.toString(16)}.`);
  }
  return { bytes: out, report };
}

/** Test whether re-encoding an unmodified stream reproduces the original bytes exactly. */
export async function recompressionFidelity(analysis) {
  if (analysis.layers.type !== 'streams') return [];
  const res = [];
  for (let idx = 0; idx < analysis.layers.segments.length; idx++) {
    const seg = analysis.layers.segments[idx];
    const payload = analysis.payloads.find(p => p.id === `seg:${idx}`);
    let enc;
    if (seg.kind === 'zlib') enc = await deflateZlibAsync(payload.data);
    else if (seg.kind === 'gzip') enc = await gzipAsync(payload.data);
    else enc = await deflateRawAsync(payload.data);
    const orig = analysis.bytes.subarray(seg.offset, seg.offset + seg.length);
    const body = seg.kind === 'zlib' ? bytesEqual(enc.subarray(2), orig.subarray(2)) : bytesEqual(enc, orig);
    res.push({ segment: idx, identical: body, originalLength: seg.length, reencodedLength: enc.length });
  }
  return res;
}
