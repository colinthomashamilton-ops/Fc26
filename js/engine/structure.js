// Structure discovery on a decoded payload: string tables, record strides and
// field-offset inference from known samples. Outputs are observations, never guesses
// presented as facts: every candidate carries the evidence that produced it.

import { readField, FIXED_SIZES, entropyMap, entropy } from './bytes.js';

const isPrintable = b => (b >= 0x20 && b < 0x7F) || b >= 0xC0; // ASCII or UTF-8 lead/continuation
const isText = b => (b >= 0x20 && b < 0x7F) || b >= 0x80;

function decodeUtf8(u8) {
  return new TextDecoder('utf-8', { fatal: true }).decode(u8);
}

/** Extract strings in several encodings. Returns { byEncoding: {enc: [{offset, size, text}]}, dominant } */
export function extractStrings(u8, { minLen = 3, maxPerEncoding = 200000 } = {}) {
  const res = { cstr: [], pstr8: [], pstr16le: [], pstr32le: [], utf16le: [] };

  // Null-terminated UTF-8
  let runStart = -1;
  for (let i = 0; i < u8.length; i++) {
    const b = u8[i];
    if (isText(b)) { if (runStart < 0) runStart = i; continue; }
    if (b === 0 && runStart >= 0 && i - runStart >= minLen && res.cstr.length < maxPerEncoding) {
      try { res.cstr.push({ offset: runStart, size: i - runStart + 1, text: decodeUtf8(u8.subarray(runStart, i)) }); } catch { /* not utf8 */ }
    }
    runStart = -1;
  }

  // Length-prefixed (u8, u16le, u32le)
  const prefixed = [['pstr8', 1], ['pstr16le', 2], ['pstr32le', 4]];
  for (const [enc, lb] of prefixed) {
    const out = res[enc];
    for (let i = 0; i + lb < u8.length && out.length < maxPerEncoding; i++) {
      const len = lb === 1 ? u8[i] : lb === 2 ? u8[i] | (u8[i + 1] << 8) : (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0;
      if (len < minLen || len > 96 || i + lb + len > u8.length) continue;
      const s = i + lb;
      if (!isPrintable(u8[s]) || u8[s] === 0x20) continue;
      let ok = true;
      for (let k = s; k < s + len; k++) if (!isText(u8[k])) { ok = false; break; }
      if (!ok) continue;
      // reject if the byte after is also text (likely a substring of a longer run) – reduces noise
      if (s + len < u8.length && /[a-z]/.test(String.fromCharCode(u8[s + len])) && /[a-z]/.test(String.fromCharCode(u8[s + len - 1]))) continue;
      try {
        out.push({ offset: i, size: lb + len, text: decodeUtf8(u8.subarray(s, s + len)) });
        i = s + len - 1;
      } catch { /* invalid utf8 */ }
    }
  }

  // UTF-16LE runs (ASCII-range chars with zero high byte)
  let u16Start = -1;
  for (let i = 0; i + 1 < u8.length; i += 2) {
    const ok = u8[i + 1] === 0 && u8[i] >= 0x20 && u8[i] < 0x7F;
    if (ok) { if (u16Start < 0) u16Start = i; continue; }
    if (u16Start >= 0 && (i - u16Start) / 2 >= minLen && res.utf16le.length < maxPerEncoding) {
      res.utf16le.push({ offset: u16Start, size: i - u16Start, text: new TextDecoder('utf-16le').decode(u8.subarray(u16Start, i)) });
    }
    u16Start = -1;
  }

  const score = enc => res[enc].filter(s => NAME_RE.test(s.text)).length;
  const dominant = Object.keys(res).sort((a, b) => score(b) - score(a))[0];
  return { byEncoding: res, dominant, nameLikeCounts: Object.fromEntries(Object.keys(res).map(k => [k, score(k)])) };
}

export const NAME_RE = /^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'’-]+(?:[ -][A-ZÀ-ÖØ-Þa-zà-öø-ÿ][a-zà-öø-ÿ'’.-]+){0,3}$/;

/** Gap histogram between consecutive anchors -> candidate fixed record strides. */
export function strideCandidates(offsets, { top = 5 } = {}) {
  if (offsets.length < 8) return [];
  const sorted = [...offsets].sort((a, b) => a - b);
  const hist = new Map();
  for (let i = 1; i < sorted.length; i++) {
    const g = sorted[i] - sorted[i - 1];
    if (g <= 0 || g > 65536) continue;
    hist.set(g, (hist.get(g) || 0) + 1);
  }
  const total = sorted.length - 1;
  return [...hist.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([stride, count]) => ({ stride, count, share: count / total }));
}

/** Find text occurrences in several encodings. */
export function searchText(u8, text, limit = 500) {
  const hits = [];
  const enc8 = new TextEncoder().encode(text);
  const enc16 = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); enc16[i * 2] = c & 0xFF; enc16[i * 2 + 1] = c >> 8; }
  const scan = (needle, encoding) => {
    const first = needle[0];
    outer: for (let i = 0; i <= u8.length - needle.length && hits.length < limit; i++) {
      if (u8[i] !== first) continue;
      for (let j = 1; j < needle.length; j++) if (u8[i + j] !== needle[j]) continue outer;
      let prefix = null;
      if (i >= 1 && u8[i - 1] === needle.length) prefix = 'pstr8';
      if (i >= 2 && (u8[i - 2] | (u8[i - 1] << 8)) === needle.length && encoding === 'utf8') prefix = 'pstr16le';
      if (i >= 4 && (u8[i - 4] | (u8[i - 3] << 8) | (u8[i - 2] << 16) | (u8[i - 1] << 24)) === needle.length && encoding === 'utf8') prefix = 'pstr32le';
      if (encoding === 'utf16le' && i >= 2 && (u8[i - 2] | (u8[i - 1] << 8)) === text.length) prefix = 'utf16pstr16le';
      const nullTerm = u8[i + needle.length] === 0;
      hits.push({ offset: i, encoding, prefix, nullTerminated: nullTerm, fieldStart: prefix ? i - ({ pstr8: 1, pstr16le: 2, pstr32le: 4, utf16pstr16le: 2 }[prefix]) : i });
    }
  };
  if (enc8.length) scan(enc8, 'utf8');
  if (enc16.length) scan(enc16, 'utf16le');
  return hits;
}

/** Find all offsets where a numeric value is stored with the given type. */
export function searchValue(u8, value, types = ['u8', 'u16le', 'u32le'], limit = 2000) {
  const hits = [];
  for (const t of types) {
    const size = FIXED_SIZES[t];
    for (let i = 0; i + size <= u8.length && hits.length < limit; i++) {
      if (readField(u8, i, t).value === value) hits.push({ offset: i, type: t });
    }
  }
  return hits;
}

/**
 * Field finder: given samples [{anchor: offset, value: number}], find relative offsets
 * r (within window) where every sample's anchor + r holds its value for some type.
 * This is evidence-based inference: a candidate is only returned when it matches all samples.
 */
export function inferFieldOffsets(u8, samples, { window = [-512, 1024], types = ['u8', 'u16le', 'u16be', 'u32le', 'u32be', 'i8'] } = {}) {
  if (samples.length < 2) throw new Error('At least two samples are needed to infer a field offset');
  const out = [];
  for (const t of types) {
    const size = FIXED_SIZES[t];
    for (let r = window[0]; r <= window[1]; r++) {
      let ok = true;
      for (const s of samples) {
        const p = s.anchor + r;
        if (p < 0 || p + size > u8.length) { ok = false; break; }
        if (readField(u8, p, t).value !== s.value) { ok = false; break; }
      }
      if (ok) out.push({ relOffset: r, type: t });
    }
  }
  // Rank: small types first is meaningless; rank by distance from anchor (closer fields are likelier record members)
  return out.sort((a, b) => Math.abs(a.relOffset) - Math.abs(b.relOffset));
}

/** Summary statistics for the payload used by the diagnostics view. */
export function payloadSummary(u8) {
  const strings = extractStrings(u8);
  const dom = strings.byEncoding[strings.dominant];
  const nameAnchors = dom.filter(s => NAME_RE.test(s.text)).map(s => s.offset);
  return {
    size: u8.length,
    entropy: entropy(u8),
    entropyMap: entropyMap(u8, 160),
    strings,
    stringCounts: Object.fromEntries(Object.entries(strings.byEncoding).map(([k, v]) => [k, v.length])),
    nameAnchors: nameAnchors.length,
    strides: strideCandidates(nameAnchors),
    zeroRatio: u8.reduce((a, b) => a + (b === 0 ? 1 : 0), 0) / Math.max(1, u8.length),
  };
}
