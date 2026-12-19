// Football analytics computed strictly from fields that a profile has extracted.
// Every function reports which inputs were available; when an input is missing the
// result is null rather than a fabricated value. All formulas are editor models,
// not the game's internal calculations, and the UI labels them that way.

export const ATTRIBUTE_GROUPS = {
  Technical: ['corners', 'crossing', 'dribbling', 'finishing', 'firstTouch', 'freeKicks', 'heading', 'longShots', 'longThrows', 'marking', 'passing', 'penalties', 'tackling', 'technique'],
  Mental: ['aggression', 'anticipation', 'bravery', 'composure', 'concentration', 'decisions', 'determination', 'flair', 'leadership', 'offTheBall', 'positioning', 'teamwork', 'vision', 'workRate'],
  Physical: ['acceleration', 'agility', 'balance', 'jumping', 'naturalFitness', 'pace', 'stamina', 'strength'],
  Goalkeeping: ['aerialReach', 'commandOfArea', 'communication', 'eccentricity', 'handling', 'kicking', 'oneOnOnes', 'punching', 'reflexes', 'rushingOut', 'throwing'],
};
export const ALL_ATTRIBUTES = Object.values(ATTRIBUTE_GROUPS).flat();

export const PERSONALITY_KEYS = ['professionalism', 'ambition', 'determination', 'pressure', 'temperament', 'loyalty', 'sportsmanship', 'controversy', 'adaptability', 'consistency', 'importantMatches', 'injuryProneness', 'versatility'];

export const POSITIONS = ['GK', 'DR', 'DC', 'DL', 'WBR', 'WBL', 'DM', 'MR', 'MC', 'ML', 'AMR', 'AMC', 'AML', 'ST'];

export const CANONICAL_FIELDS = {
  players: ['id', 'name', 'firstName', 'lastName', 'commonName', 'age', 'birthYear', 'nationality', 'clubId', 'clubName', 'positions', 'ca', 'pa', 'value', 'wage', 'contractEnd', 'morale', 'condition', 'foot',
    ...ALL_ATTRIBUTES.map(a => `attr.${a}`), ...PERSONALITY_KEYS.map(k => `pers.${k}`), ...POSITIONS.map(p => `pos.${p}`)],
  clubs: ['id', 'name', 'shortName', 'nation', 'division', 'reputation', 'balance', 'transferBudget', 'wageBudget', 'stadium', 'capacity'],
  staff: ['id', 'name', 'clubId', 'clubName', 'role', 'age', 'nationality', 'ca', 'pa', 'attr.coaching', 'attr.judgingAbility', 'attr.judgingPotential', 'attr.motivating', 'attr.manManagement', 'attr.tactical'],
  competitions: ['id', 'name', 'nation', 'reputation', 'level'],
};

export const ROLES = [
  { id: 'gk', name: 'Goalkeeper', pos: ['GK'], w: { reflexes: 3, handling: 3, oneOnOnes: 2, aerialReach: 2, commandOfArea: 2, positioning: 2, concentration: 1, kicking: 1 } },
  { id: 'swk', name: 'Sweeper Keeper', pos: ['GK'], w: { reflexes: 3, oneOnOnes: 3, rushingOut: 3, passing: 2, kicking: 2, composure: 2, anticipation: 1, firstTouch: 1 } },
  { id: 'cd', name: 'Central Defender', pos: ['DC'], w: { marking: 3, tackling: 3, heading: 3, positioning: 3, jumping: 2, strength: 2, anticipation: 2, concentration: 2, bravery: 1 } },
  { id: 'bpd', name: 'Ball-Playing Defender', pos: ['DC'], w: { marking: 2, tackling: 2, heading: 2, positioning: 2, passing: 3, composure: 3, vision: 2, firstTouch: 2, technique: 1 } },
  { id: 'fb', name: 'Full-Back', pos: ['DR', 'DL'], w: { tackling: 3, marking: 2, positioning: 3, crossing: 2, pace: 2, stamina: 2, workRate: 2, anticipation: 1 } },
  { id: 'wb', name: 'Wing-Back', pos: ['WBR', 'WBL', 'DR', 'DL'], w: { crossing: 3, stamina: 3, pace: 2, acceleration: 2, dribbling: 2, workRate: 2, tackling: 2, offTheBall: 1 } },
  { id: 'dm', name: 'Defensive Midfielder', pos: ['DM'], w: { tackling: 3, positioning: 3, anticipation: 3, concentration: 2, marking: 2, decisions: 2, teamwork: 2, passing: 1 } },
  { id: 'dlp', name: 'Deep-Lying Playmaker', pos: ['DM', 'MC'], w: { passing: 3, vision: 3, decisions: 3, composure: 2, firstTouch: 2, technique: 2, teamwork: 1, anticipation: 1 } },
  { id: 'b2b', name: 'Box-to-Box Midfielder', pos: ['MC'], w: { stamina: 3, workRate: 3, passing: 2, tackling: 2, offTheBall: 2, decisions: 2, teamwork: 2, longShots: 1 } },
  { id: 'ap', name: 'Advanced Playmaker', pos: ['MC', 'AMC'], w: { passing: 3, vision: 3, technique: 3, decisions: 2, firstTouch: 2, composure: 2, flair: 2, offTheBall: 1 } },
  { id: 'wm', name: 'Wide Midfielder', pos: ['MR', 'ML'], w: { crossing: 3, passing: 2, stamina: 2, workRate: 2, dribbling: 2, decisions: 2, teamwork: 2, tackling: 1 } },
  { id: 'w', name: 'Winger', pos: ['MR', 'ML', 'AMR', 'AML'], w: { crossing: 3, dribbling: 3, pace: 3, acceleration: 3, technique: 2, agility: 2, flair: 1, offTheBall: 1 } },
  { id: 'if', name: 'Inside Forward', pos: ['AMR', 'AML'], w: { dribbling: 3, finishing: 3, offTheBall: 2, pace: 2, acceleration: 2, technique: 2, composure: 2, longShots: 1 } },
  { id: 'am', name: 'Attacking Midfielder', pos: ['AMC'], w: { offTheBall: 3, passing: 2, technique: 2, longShots: 2, finishing: 2, vision: 2, flair: 2, dribbling: 2 } },
  { id: 'af', name: 'Advanced Forward', pos: ['ST'], w: { finishing: 3, offTheBall: 3, pace: 3, acceleration: 3, composure: 2, dribbling: 2, firstTouch: 2, anticipation: 1 } },
  { id: 'tm', name: 'Target Forward', pos: ['ST'], w: { heading: 3, strength: 3, jumping: 3, finishing: 2, bravery: 2, firstTouch: 2, balance: 1, offTheBall: 1 } },
  { id: 'dlf', name: 'Deep-Lying Forward', pos: ['ST'], w: { firstTouch: 3, passing: 3, technique: 2, decisions: 2, vision: 2, finishing: 2, composure: 2, teamwork: 1 } },
];

export const FORMATIONS = {
  '4-3-3': ['GK', 'DR', 'DC', 'DC', 'DL', 'DM', 'MC', 'MC', 'AMR', 'AML', 'ST'],
  '4-4-2': ['GK', 'DR', 'DC', 'DC', 'DL', 'MR', 'MC', 'MC', 'ML', 'ST', 'ST'],
  '4-2-3-1': ['GK', 'DR', 'DC', 'DC', 'DL', 'DM', 'DM', 'AMR', 'AMC', 'AML', 'ST'],
  '3-5-2': ['GK', 'DC', 'DC', 'DC', 'WBR', 'WBL', 'DM', 'MC', 'MC', 'ST', 'ST'],
  '5-3-2': ['GK', 'WBR', 'DC', 'DC', 'DC', 'WBL', 'MC', 'MC', 'MC', 'ST', 'ST'],
};

/** Parse FM-style position strings, e.g. "D (RC), DM, AM (L)", "ST (C)", "GK" */
export function parsePositionString(s) {
  if (Array.isArray(s)) return s.flatMap(parsePositionString);
  if (typeof s !== 'string' || !s.trim()) return [];
  const out = new Set();
  for (const part of s.split(',')) {
    const m = part.trim().toUpperCase().match(/^([A-Z/]+)\s*(?:\(([RLC]+)\))?$/);
    if (!m) continue;
    const bases = m[1].split('/');
    const sides = m[2] ? m[2].split('') : null;
    for (const b of bases) {
      if (b === 'GK' || b === 'DM') { out.add(b); continue; }
      if (b === 'ST' || b === 'S' || b === 'F') { out.add('ST'); continue; }
      const prefix = { D: 'D', WB: 'WB', M: 'M', AM: 'AM' }[b];
      if (!prefix) { if (POSITIONS.includes(b)) out.add(b); continue; }
      for (const side of sides || ['C']) {
        const code = prefix + side;
        if (POSITIONS.includes(code)) out.add(code);
      }
    }
  }
  return [...out];
}

export function getAttr(p, key) {
  const v = p[`attr.${key}`];
  return typeof v === 'number' ? v : null;
}

/** Normalise attribute value 0..1 given the profile's attribute scale. */
const norm = (v, max) => Math.max(0, Math.min(1, v / max));

export function roleRating(p, role, attrMax = 20) {
  let sum = 0, wsum = 0, used = 0, total = 0;
  for (const [a, w] of Object.entries(role.w)) {
    total += w;
    const v = getAttr(p, a);
    if (v === null) continue;
    sum += norm(v, attrMax) * w; wsum += w; used++;
  }
  if (!wsum || wsum / total < 0.6) return null; // not enough attribute coverage to rate the role
  return { rating: Math.round(sum / wsum * 100), coverage: wsum / total, used };
}

/** Position suitability 0..1, from per-position ratings when mapped, else from the positions list. */
export function positionSuitability(p, pos, posMax = 20) {
  const direct = p[`pos.${pos}`];
  if (typeof direct === 'number') return norm(direct, posMax);
  const list = parsePositionString(p.positions);
  if (!list.length) return null;
  if (list.includes(pos)) return 1;
  const near = { DR: ['WBR'], DL: ['WBL'], WBR: ['DR', 'MR'], WBL: ['DL', 'ML'], DM: ['MC', 'DC'], MC: ['DM', 'AMC'], MR: ['AMR', 'WBR'], ML: ['AML', 'WBL'], AMR: ['MR', 'ST'], AML: ['ML', 'ST'], AMC: ['MC', 'ST'], ST: ['AMC'], DC: ['DM'] };
  return (near[pos] || []).some(n => list.includes(n)) ? 0.55 : 0.1;
}

export function bestRoles(p, attrMax = 20) {
  return ROLES.map(r => ({ role: r, ...roleRating(p, r, attrMax) }))
    .filter(r => r.rating !== undefined && r.rating !== null)
    .sort((a, b) => b.rating - a.rating);
}

/** Overall strength used for ranking: CA when extracted, else mean normalised attributes ×200. */
export function strength(p, attrMax = 20) {
  if (typeof p.ca === 'number') return { value: p.ca, source: 'CA' };
  const vals = ALL_ATTRIBUTES.map(a => getAttr(p, a)).filter(v => v !== null);
  if (vals.length < 5) return { value: null, source: null };
  return { value: Math.round(vals.reduce((a, b) => a + norm(b, attrMax), 0) / vals.length * 200), source: 'attributes' };
}

export function personality(p, attrMax = 20) {
  const g = k => (typeof p[`pers.${k}`] === 'number' ? p[`pers.${k}`] : null);
  const weights = { professionalism: 0.35, determination: 0.25, ambition: 0.2, pressure: 0.1, temperament: 0.1 };
  let s = 0, w = 0;
  for (const [k, wt] of Object.entries(weights)) { const v = g(k); if (v !== null) { s += norm(v, attrMax) * wt; w += wt; } }
  if (w < 0.6) return null;
  const score = Math.round(s / w * 100);
  // Descriptor thresholds are an approximation on a 1-20 scale (rescaled when the profile uses another scale)
  const t = v => (v === null ? null : v / attrMax * 20);
  const prof = t(g('professionalism')), amb = t(g('ambition')), det = t(g('determination')), temp = t(g('temperament')), pres = t(g('pressure'));
  let label = 'Balanced';
  if (prof !== null && prof >= 18 && (temp ?? 10) >= 10) label = 'Model Professional';
  else if (prof >= 15 && det >= 14 && amb >= 14) label = 'Perfectionist';
  else if (det >= 15 && amb >= 15) label = 'Driven';
  else if (prof >= 15) label = 'Professional';
  else if (amb >= 16) label = 'Very Ambitious';
  else if (det >= 16) label = 'Resolute';
  else if (pres !== null && pres >= 15 && det >= 12) label = 'Resilient';
  else if (prof !== null && prof <= 6) label = 'Unprofessional';
  else if (amb !== null && amb <= 6 && det !== null && det <= 8) label = 'Low Determination';
  return { score, label, coverage: w };
}

/**
 * Year-by-year CA projection (editor model). Requires age, ca and pa.
 * Growth is capped at PA and slows with age; personality scales the growth.
 */
export function projectDevelopment(p, years = 6, attrMax = 20) {
  if (typeof p.age !== 'number' || typeof p.ca !== 'number' || typeof p.pa !== 'number') return null;
  const pers = personality(p, attrMax);
  const mult = pers ? 0.7 + 0.6 * pers.score / 100 : 1;
  const base = age => (age <= 18 ? 14 : age <= 20 ? 12 : age <= 22 ? 9 : age <= 24 ? 6 : age <= 27 ? 3 : age <= 30 ? 0 : age <= 32 ? -4 : -8);
  const out = [{ age: p.age, ca: p.ca }];
  let ca = p.ca;
  for (let y = 1; y <= years; y++) {
    const age = p.age + y;
    const g = base(age - 1);
    ca = g >= 0 ? Math.min(p.pa, ca + g * mult) : Math.max(1, ca + g);
    out.push({ age, ca: Math.round(ca) });
  }
  const peak = out.reduce((a, b) => (b.ca > a.ca ? b : a));
  return { points: out, multiplier: mult, personality: pers, peak, headroom: p.pa - p.ca };
}

/** Training focus: the weakest heavily-weighted attributes for the player's best role. */
export function trainingPlan(p, attrMax = 20) {
  const roles = bestRoles(p, attrMax);
  if (!roles.length) return null;
  const top = roles[0];
  const gaps = Object.entries(top.role.w)
    .map(([a, w]) => ({ attr: a, weight: w, value: getAttr(p, a) }))
    .filter(x => x.value !== null)
    .map(x => ({ ...x, gain: (1 - norm(x.value, attrMax)) * x.weight }))
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 4);
  return { role: top.role, rating: top.rating, focus: gaps, alternatives: roles.slice(1, 4) };
}

/** Greedy best-XI assignment for a formation. */
export function bestEleven(players, formation, attrMax = 20) {
  const slots = FORMATIONS[formation];
  const pairs = [];
  slots.forEach((pos, si) => {
    for (const p of players) {
      const suit = positionSuitability(p, pos);
      const st = strength(p, attrMax).value;
      if (suit === null || st === null) continue;
      pairs.push({ si, pos, p, score: suit * st, suit });
    }
  });
  pairs.sort((a, b) => b.score - a.score);
  const used = new Set(), filled = new Map();
  for (const x of pairs) {
    if (filled.has(x.si) || used.has(x.p)) continue;
    filled.set(x.si, x); used.add(x.p);
  }
  const xi = slots.map((pos, si) => filled.get(si) || { si, pos, p: null, score: 0, suit: 0 });
  const bench = players.filter(p => !used.has(p) && strength(p, attrMax).value !== null)
    .sort((a, b) => strength(b, attrMax).value - strength(a, attrMax).value).slice(0, 9);
  return { xi, bench };
}

export function depthChart(players, attrMax = 20) {
  const chart = {};
  for (const pos of POSITIONS) {
    chart[pos] = players
      .map(p => ({ p, suit: positionSuitability(p, pos), st: strength(p, attrMax).value }))
      .filter(x => x.suit !== null && x.suit >= 0.5 && x.st !== null)
      .map(x => ({ ...x, score: Math.round(x.suit * x.st) }))
      .sort((a, b) => b.score - a.score);
  }
  return chart;
}

export function groupAverages(players, attrMax = 20) {
  const out = {};
  for (const [g, keys] of Object.entries(ATTRIBUTE_GROUPS)) {
    const vals = [];
    for (const p of players) for (const k of keys) { const v = getAttr(p, k); if (v !== null) vals.push(norm(v, attrMax)); }
    out[g] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }
  return out;
}

export function attributeAverages(players, attrMax = 20) {
  const out = {};
  for (const a of ALL_ATTRIBUTES) {
    const vals = players.map(p => getAttr(p, a)).filter(v => v !== null);
    if (vals.length) out[a] = vals.reduce((x, y) => x + norm(y, attrMax), 0) / vals.length;
  }
  return out;
}

/** Strengths/weaknesses: compare squad attribute means to the whole-database means. */
export function squadProfile(squad, all, attrMax = 20) {
  const s = attributeAverages(squad, attrMax), d = attributeAverages(all, attrMax);
  const diffs = Object.keys(s).filter(k => k in d).map(k => ({ attr: k, squad: s[k], db: d[k], diff: s[k] - d[k] })).sort((a, b) => b.diff - a.diff);
  return { strengths: diffs.slice(0, 5), weaknesses: diffs.slice(-5).reverse() };
}

export function ageProfile(players) {
  const bands = [['≤20', 0, 20], ['21–23', 21, 23], ['24–27', 24, 27], ['28–30', 28, 30], ['31+', 31, 99]];
  const withAge = players.filter(p => typeof p.age === 'number');
  if (!withAge.length) return null;
  return {
    bands: bands.map(([label, lo, hi]) => ({ label, count: withAge.filter(p => p.age >= lo && p.age <= hi).length })),
    mean: withAge.reduce((a, p) => a + p.age, 0) / withAge.length,
    n: withAge.length,
  };
}

/** Positional balance: count of players capable (suitability ≥0.5) per line. */
export function lineBalance(players) {
  const lines = { Goalkeepers: ['GK'], Defenders: ['DR', 'DC', 'DL', 'WBR', 'WBL'], Midfielders: ['DM', 'MR', 'MC', 'ML'], Attackers: ['AMR', 'AMC', 'AML', 'ST'] };
  const out = {};
  for (const [l, pos] of Object.entries(lines)) out[l] = players.filter(p => pos.some(x => (positionSuitability(p, x) ?? 0) >= 0.99)).length;
  return out;
}

/** Find earlier-snapshot players who were the same age with similar CA, and show how they developed. */
export function historicalComparables(p, snapshots, { caWindow = 10 } = {}) {
  if (typeof p.age !== 'number' || typeof p.ca !== 'number' || snapshots.length < 2) return [];
  const sorted = [...snapshots].sort((a, b) => a.createdAt - b.createdAt);
  const out = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const early = sorted[i];
    const late = sorted[sorted.length - 1];
    for (const q of early.players) {
      if (q.key === p.__key || q.age !== p.age || typeof q.ca !== 'number' || Math.abs(q.ca - p.ca) > caWindow) continue;
      const later = late.players.find(x => x.key === q.key);
      if (!later || later.ca === undefined) continue;
      out.push({ name: q.name, from: { age: q.age, ca: q.ca, pa: q.pa, date: early.createdAt }, to: { age: later.age, ca: later.ca, date: late.createdAt }, gain: later.ca - q.ca });
    }
    if (out.length) break;
  }
  return out.sort((a, b) => b.gain - a.gain).slice(0, 10);
}

/** Stable identity for snapshot tracking: id field when mapped, else name + birth year/age-adjusted. */
export function playerKey(p) {
  if (p.id !== undefined && p.id !== null) return `id:${p.id}`;
  if (p.name) return `n:${p.name}|${p.birthYear ?? p.nationality ?? ''}`;
  return `o:${p.__payload}:${p.__offset}`;
}

export function displayName(p) {
  return p.commonName || p.name || [p.firstName, p.lastName].filter(Boolean).join(' ') || `Record #${p.__index}`;
}
