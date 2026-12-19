// Pure-JS DEFLATE decoder (RFC 1951) that reports how many input bytes were consumed.
// The platform DecompressionStream rejects trailing data and does not report the stream
// end, which a save-format analyser needs in order to map exactly where a compressed
// block stops and the next structure begins.

class InflateError extends Error {}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function buildHuffman(lengths) {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
  return { counts, symbols };
}

let FIXED_LIT, FIXED_DIST;
function fixedTables() {
  if (!FIXED_LIT) {
    const l = new Uint8Array(288);
    l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
    FIXED_LIT = buildHuffman(l);
    FIXED_DIST = buildHuffman(new Uint8Array(30).fill(5));
  }
  return [FIXED_LIT, FIXED_DIST];
}

export function inflateRaw(input, start = 0, maxOutput = 512 * 1024 * 1024) {
  let pos = start, bitBuf = 0, bitCnt = 0;
  let out = new Uint8Array(Math.max(1024, (input.length - start) * 4));
  let outLen = 0;

  const ensure = n => {
    if (outLen + n <= out.length) return;
    let size = out.length * 2;
    while (size < outLen + n) size *= 2;
    if (size > maxOutput) size = Math.max(maxOutput, outLen + n);
    if (outLen + n > maxOutput) throw new InflateError('Decompressed output exceeds limit');
    const next = new Uint8Array(size);
    next.set(out.subarray(0, outLen));
    out = next;
  };
  const bits = n => {
    while (bitCnt < n) {
      if (pos >= input.length) throw new InflateError('Unexpected end of compressed data');
      bitBuf |= input[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n; bitCnt -= n;
    return v;
  };
  const decodeSym = h => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    throw new InflateError('Invalid Huffman code');
  };

  let final = 0;
  do {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      if (pos + 4 > input.length) throw new InflateError('Truncated stored block');
      const len = input[pos] | (input[pos + 1] << 8);
      const nlen = input[pos + 2] | (input[pos + 3] << 8);
      if ((len ^ 0xFFFF) !== nlen) throw new InflateError('Stored block length check failed');
      pos += 4;
      if (pos + len > input.length) throw new InflateError('Truncated stored block');
      ensure(len);
      out.set(input.subarray(pos, pos + len), outLen);
      outLen += len; pos += len;
    } else if (type === 1 || type === 2) {
      let lit, dist;
      if (type === 1) [lit, dist] = fixedTables();
      else {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        if (hlit > 286 || hdist > 30) throw new InflateError('Bad dynamic header');
        const cl = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) cl[CL_ORDER[i]] = bits(3);
        const clh = buildHuffman(cl);
        const lens = new Uint8Array(hlit + hdist);
        for (let i = 0; i < hlit + hdist;) {
          const sym = decodeSym(clh);
          if (sym < 16) lens[i++] = sym;
          else {
            let rep, val = 0;
            if (sym === 16) { if (!i) throw new InflateError('Repeat with no previous length'); val = lens[i - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            if (i + rep > hlit + hdist) throw new InflateError('Code lengths overflow');
            while (rep--) lens[i++] = val;
          }
        }
        if (!lens[256]) throw new InflateError('Missing end-of-block code');
        lit = buildHuffman(lens.subarray(0, hlit));
        dist = buildHuffman(lens.subarray(hlit));
      }
      for (;;) {
        const sym = decodeSym(lit);
        if (sym < 256) { ensure(1); out[outLen++] = sym; }
        else if (sym === 256) break;
        else {
          const li = sym - 257;
          if (li >= 29) throw new InflateError('Bad length symbol');
          const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
          const di = decodeSym(dist);
          if (di >= 30) throw new InflateError('Bad distance symbol');
          const d = DIST_BASE[di] + bits(DIST_EXTRA[di]);
          if (d > outLen) throw new InflateError('Distance too far back');
          ensure(len);
          for (let k = 0; k < len; k++, outLen++) out[outLen] = out[outLen - d];
        }
      }
    } else throw new InflateError('Invalid block type 3');
  } while (!final);

  return { data: out.slice(0, outLen), consumed: pos - start };
}

export function isZlibHeader(u8, i) {
  if (i + 2 > u8.length) return false;
  const cmf = u8[i], flg = u8[i + 1];
  return (cmf & 0x0F) === 8 && (cmf >> 4) <= 7 && ((cmf << 8) | flg) % 31 === 0 && !(flg & 0x20);
}

export function inflateZlib(u8, start = 0) {
  if (!isZlibHeader(u8, start)) throw new InflateError('Not a zlib header');
  const r = inflateRaw(u8, start + 2);
  const end = start + 2 + r.consumed;
  if (end + 4 > u8.length) throw new InflateError('Missing Adler-32 trailer');
  const stored = ((u8[end] << 24) | (u8[end + 1] << 16) | (u8[end + 2] << 8) | u8[end + 3]) >>> 0;
  return { data: r.data, consumed: r.consumed + 6, adler: stored, level: (u8[start + 1] >> 6) };
}

export function inflateGzip(u8, start = 0) {
  if (u8[start] !== 0x1F || u8[start + 1] !== 0x8B || u8[start + 2] !== 8) throw new InflateError('Not gzip');
  const flg = u8[start + 3];
  let p = start + 10;
  if (flg & 4) { const xlen = u8[p] | (u8[p + 1] << 8); p += 2 + xlen; }
  if (flg & 8) { while (p < u8.length && u8[p]) p++; p++; }
  if (flg & 16) { while (p < u8.length && u8[p]) p++; p++; }
  if (flg & 2) p += 2;
  const r = inflateRaw(u8, p);
  const end = p + r.consumed;
  if (end + 8 > u8.length) throw new InflateError('Missing gzip trailer');
  return { data: r.data, consumed: end + 8 - start, headerLength: p - start };
}

export { InflateError };
