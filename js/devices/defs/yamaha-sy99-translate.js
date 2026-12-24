// Yamaha SY99 voices, drum sets and multis <-> the shared model (core/mainlib/common.js).
//
// An AWM element is a sampled wave with two filters, envelopes and an LFO: one oscillator. An AFM element is a six-operator FM voice with
// the same filters: one oscillator named after what its modulators do, as the DX translator does. The first element gives the filter, the
// envelopes and the LFO. The units of the family keep the same bytes (family "yamaha-sy99"). From elsewhere:
//   a DX voice with six operators     one AFM element with the algorithm that connects them the same way
//   an SY55 / TG55 voice              AWM elements with the same settings, the waves by their names
//   everything else                   AWM elements
// Assumptions: rates run evenly from slow (0) to fast (63), levels are taken as fractions, a filter is 12 dB per octave (both 24).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { EFFECTS, WAVES, WAVES2, PRESET_VOICES } from './yamaha-sy99-data.js';
import { WAVES as WAVES55 } from './yamaha-sy55-data.js';
import { ALGORITHMS as DX_ALGORITHMS, opBase } from './yamaha-dx-voice.js';
import * as F from './yamaha-sy99-format.js';

const FAMILY = 'yamaha-sy99', DEV = 'yamaha-sy99', SECOND = 256; // a wave of the second bank: 256 + number
const PLAIN = { AnlgSaw1: 'saw', 'Pulse 50': 'square', Tri: 'triangle', Noise: 'noise' };
const ALL_WAVES = [...WAVES.map((w, i) => [i, w]), ...WAVES2.map((w, i) => [SECOND + i, w])], WAVE_NAMES = ALL_WAVES.map(([, w]) => w);
const SAW = SECOND + WAVES2.indexOf('AnlgSaw1');
const setWave = (d, at, w) => { d[at] = w >= SECOND ? 4 : 0; d[at + 1] = w % SECOND; };
/** What the units of the family differ in, for a voice from elsewhere: their waves [value, name] and effects. */
export const voiceUnit = (dev, waves, set, saw, effect) => ({ waves, names: waves.map(([, w]) => w), feats: optionFeatures('osc-wave', waves, dev).map((f) => ({ ...f, id: PLAIN[f.label] ?? null })), set, saw, effect });
const nameOfWave = (source, w) => (source === 4 ? WAVES2 : source === 0 ? WAVES : [])[w] ?? F.waveText(source, w);
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sine', 'sample-hold'];
const LFO_FROM = { triangle: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, sine: 4, 'sample-hold': 5, random: 5, 'sample-glide': 5 };
export const kindOf = (name) => { const n = name.toLowerCase(), k = [/rev|hall|plate/.test(n) && 'reverb', /dly|delay|echo/.test(n) && 'delay', /dist/.test(n) && 'distortion', /chorus|sympho/.test(n) && 'chorus', /flang/.test(n) && 'flanger', /phas/.test(n) && 'phaser', /rotary/.test(n) && 'rotary', /^early|^gate/.test(n) && 'reverb'].filter(Boolean); return k.length ? k : ['other']; };
export const slotOf = (k) => (k === 'reverb' || k === 'delay' ? k : 'modulation');
const u = (v, max) => Math.max(0, Math.min(1, v / max));
const signed = (b, max = 7) => ((b & 8) ? -(b & 7) : b & 7) / max;
const seven = (x) => { const v = clamp((x ?? 0) * 7, -7, 7); return v < 0 ? 8 | -v : v; };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export function effectOf(d, base) {
  const out = {};
  if (!d[base]) return out;
  for (const [type, levels, out12] of [[d[base + 1], base + 0x16, 1], [d[base + 0x18], base + 0x2d, 1]]) {
    const level = u(Math.max(d[levels], d[levels + 1]), 100) * u(Math.max(d[base + 0x30], d[base + 0x31]), 100) * out12, name = EFFECTS[type]?.[0] ?? '';
    if (level > 0) for (const k of kindOf(name)) out[slotOf(k)] ??= { type: name, level };
  }
  return out;
}
const typeOf = (re) => EFFECTS.findIndex(([n]) => re.test(n));
/** The effects of another sound put into the block at `base`; returns the send level, 0 for none. */
export function putEffect(fx, d, base, r) {
  const want = Object.entries(fx || {}).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0).map(([slot, e]) => ({ name: String(e.type || slot), level: e.level ?? 0.5, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type || '') || 'chorus' }));
  const pick = (w) => {
    const own = EFFECTS.findIndex(([n]) => norm(n) === norm(w.name));
    if (own >= 0) { r.mapped.push(`Effect ${EFFECTS[own][0]}`); return own; }
    const n = w.name.toUpperCase(), t = { reverb: typeOf(/ROOM/.test(n) ? /Room 1/ : /PLATE/.test(n) ? /Plate/ : /GATE/.test(n) ? /Gate/ : /EARLY/.test(n) ? /Early/ : /STAGE/.test(n) ? /Stage 1/ : /Hall/), delay: typeOf(/^Delay L,R$/), distortion: typeOf(/^Dist -> Rev/), overdrive: typeOf(/^Dist -> Rev/), chorus: typeOf(/^EG Chorus/), flanger: typeOf(/^EG Flange/), phaser: typeOf(/^EG Phasing/), rotary: typeOf(/^Rotary/), eq: typeOf(/^EQ -> Rev 1/) }[w.kind];
    if (t === undefined || t < 0) { r.dropped.push(`Effect ${w.name}`); return -1; }
    r.approximated.push(`Effect ${w.name} → ${EFFECTS[t][0]}`);
    return t;
  };
  const got = want.map((w) => ({ ...w, type: pick(w) })).filter((w) => w.type >= 0);
  if (!got.length) { d[base] = 0; return 0; }
  got.sort((a, b) => (a.kind === 'reverb') - (b.kind === 'reverb')); // the reverb last
  for (const w of got.slice(0, -2)) r.dropped.push(`Effect ${w.name}`);
  const two = got.slice(-2);
  d[base] = two.length > 1 ? 1 : 2;
  const [one, second] = two.length > 1 ? two : [two[0], null];
  d[base + 1] = one.type; F.effectStart(d, base, 0); d.set([100, 100], base + 0x16);
  if (second) { d[base + 0x18] = second.type; F.effectStart(d, base, 1); }
  d.set(second ? [100, 100, 60] : [0, 0, 0], base + 0x2d);
  const wet = clamp(100 * Math.max(...two.map((w) => w.level)), 1, 100);
  d.set([wet, wet], base + 0x30);
  return 1;
}

const exact = (key, d, unnamed) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(unnamed) });
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  d.set(fromBase64(c.extra[key]).subarray(0, d.length));
  r.mapped.push(`all ${d.length} bytes (the same family)`);
  r.approximated.push(...(c.extra.notes ?? []));
  return true;
}

// ------------------------------------------------------------------ voices
const ratio = (d, o) => (d[o + 0x25] || 0.5) * (1 + d[o + 0x26] / 100);
/** What an AFM element sounds like by its loudest carrier: { carrier, wave, modulator } (offsets of operators). */
function afmSound(d, e) {
  const alg = F.ALGORITHMS[d[F.afmAt(e) + F.COMMON5]], level = (op) => d[F.opAt(e, op) + 0x1b], loud = [...alg.carriers].sort((a, b) => level(b) - level(a))[0], c = F.opAt(e, loud);
  const mods = alg.mods.filter(([, to]) => to === loud).map(([from]) => from).filter((x) => level(x) > 0).sort((a, b) => level(b) - level(a));
  const fixed = d[c + 0x18] & 1, k = mods.length && !fixed && !(d[F.opAt(e, mods[0]) + 0x18] & 1) ? ratio(d, F.opAt(e, mods[0])) / ratio(d, c) : 0;
  return { carrier: c, fixed, modulator: mods.length ? F.opAt(e, mods[0]) : -1, wave: !mods.length ? 'sine' : Math.abs(k - 1) < 0.02 ? 'saw' : Math.abs(k - 2) < 0.04 ? 'square' : 'fm' };
}
export function voiceToCommon(d) {
  const kinds = [...F.kinds(d)], first = kinds[0], osc = kinds.map((k, e) => {
    const m = F.mixAt(e), w = F.awmAt(e), s = k === 'F' ? afmSound(d, e) : null, semis = s && !s.fixed ? 12 * Math.log2(ratio(d, s.carrier)) : 0;
    return { wave: s ? s.wave : PLAIN[nameOfWave(d[w], d[w + 1])] ?? `rom:${nameOfWave(d[w], d[w + 1])}`, coarse: d[m + 2] - 64 + Math.round(semis), fine: Math.round((semis - Math.round(semis)) * 100) + Math.round(signed(d[m + 1]) * 28) || 0, level: u(d[m], 127) };
  });
  const fm = first === 'F', f = fm ? F.afmAt(0) + F.FILTER : F.awmAt(0) + F.AWM_FILTER, w = F.awmAt(0), c5 = F.afmAt(0) + F.COMMON5, s = fm ? afmSound(d, 0) : null;
  const top = Math.max(...Array.from({ length: 5 }, (_, i) => Math.abs(d[f + 9 + i] - 64)), 1), peak = [1, 2, 3, 4].map((i) => d[f + 9 + i] - 64).reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0), through = d[f] === 0;
  const env = fm ? { attack: 1 - d[s.carrier] / 63, decay: 1 - d[s.carrier + 1] / 63, sustain: u(d[s.carrier + 9], 63), release: 1 - d[s.carrier + 4] / 63 }
    : { attack: d[w + 0x4f] ? 0 : 1 - d[w + 0x50] / 63, decay: 1 - d[w + 0x51] / 63, sustain: d[w + 0x53] ? 0 : u(d[w + 0x56], 63), release: 1 - d[w + 0x54] / 63 };
  const [speed, delay, pitch, amp, filter, wave] = (fm ? [13, 14, 15, 16, 17, 18].map((i) => c5 + i) : [0x12, 0x13, 0x14, 0x15, 0x16, 0x17].map((i) => w + i)).map((i) => d[i]);
  const pms = fm ? (d[s.carrier + 0x18] >> 4) & 7 : d[w + 5], ams = fm ? d[s.carrier + 16] / 7 : Math.abs(signed(d[w + 0x62])), vel = signed(d[fm ? s.carrier + 17 : w + 0x60]);
  const bright = s?.modulator >= 0 ? d[s.modulator + 0x1b] / 127 : 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: d[F.MODE] < 3 ? 'mono' : 'poly', bendUp: d[0x49], bendDown: d[0x49], ...(d[F.MODE] < 3 && d[0x5e] ? { portamento: { on: true, time: u(d[0x5e], 127) } } : {}) }, osc,
    pitch: { lfo1: u(pitch, 127) * (pms / 7) },
    filter: { type: d[f] === 2 ? 'hpf' : 'lpf', slope: d[f] === 1 && d[f + 25] === 1 ? 24 : 12, cutoff: !through ? u(d[f + 1], 127) : fm ? 0.25 + 0.75 * bright : 1, resonance: through ? 0 : u(d[f + 50], 99), envDepth: through || d[f + 2] === 1 ? 0 : peak / 64, lfo1: !through && d[f + 2] === 1 ? u(filter, 127) : 0,
      env: { attack: 1 - d[f + 3] / 63, decay: 1 - d[f + 4] / 63, sustain: u(Math.abs(d[f + 0x0d] - 64), top), release: 1 - d[f + 7] / 63 } },
    amp: { level: u(d[0x60], 127), lfo1: u(amp, 127) * ams, env },
    lfo: [{ wave: LFO[wave] ?? 'triangle', rate: u(speed, 99), fade: u(delay, 99) }],
    effects: effectOf(d, F.EFFECT), velocity: { on: vel !== 0, depths: { amp: vel, cutoff: signed(d[f + 51]) } },
    extra: exact('voice', d, Uint8Array.from([d[0], ...d.subarray(0x0b)])),
  };
}

const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
const LIKE = new Map();
/** What feeds each input of an algorithm's operators: [{ op, k (0, 1), from: [operators], tap (the feedback path it uses, 0: none) }]. */
const INPUTS = F.ALGORITHMS.map((_a, number) => {
  const taps = {}, out = [];
  let sum = [];
  for (let op = 6; op >= 1; op--) { const place = F.algorithmPlace(number, op); if (place & 3) taps[place & 3] = op; }
  for (let op = 6; op >= 1; op--) {
    const both = F.algorithmInput(number, op), place = F.algorithmPlace(number, op);
    for (const k of [0, 1]) { const x = k ? both >> 4 : both & 15, tap = x >= 3 && x <= 8 ? ((x - 3) % 3) + 1 : 0; out.push({ op, k, tap, from: x === 1 ? [op + 1] : tap ? [taps[tap]] : x === 9 ? [...sum] : [] }); }
    if ((place & 0x14) === 4) sum = [op]; else if ((place & 0x14) === 0x14) sum = [...sum, op];
  }
  return out;
});
/**
 * The algorithm here for a DX algorithm: { number, op(n): which operator plays the DX one, more, off, fixed }. more: the connections it lacks,
 * to be made through the three feedback paths (they reach any operator with a free input); off: inputs to turn down; fixed: paths in use.
 */
export function likeDx(n) {
  if (LIKE.has(n)) return LIKE.get(n);
  const dx = DX_ALGORITHMS[n], edges = [...dx.mods, ...(dx.fb ? [dx.fb] : [])];
  let best = null, cost = Infinity;
  for (const o of orders([1, 2, 3, 4, 5, 6])) {
    const as = (x) => o[x - 1], carriers = dx.carriers.map(as).sort().join(), want = edges.map((m) => m.map(as));
    F.ALGORITHMS.forEach((alg, number) => {
      if (alg.carriers.join() !== carriers) return;
      const wanted = (from, to) => want.some((m) => m[0] === from && m[1] === to), off = [], fixed = new Set(), have = new Set();
      for (const x of INPUTS[number]) {
        if (!x.from.length) continue;
        const hits = x.from.filter((from) => wanted(from, x.op) && !have.has(`${from}>${x.op}`)).length;
        if (hits && hits < x.from.length) return;
        if (hits) { x.from.forEach((from) => have.add(`${from}>${x.op}`)); if (x.tap) fixed.add(x.tap); } else off.push(x);
      }
      const more = want.filter(([from, to]) => !have.has(`${from}>${to}`)), now = more.length + off.length / 100;
      if (now >= cost || new Set(more.map((m) => m[0])).size + fixed.size > 3) return;
      const free = (op) => INPUTS[number].filter((x) => x.op === op && !x.from.length).length;
      if ([1, 2, 3, 4, 5, 6].some((op) => more.filter((m) => m[1] === op).length > free(op))) return;
      cost = now;
      best = { number, op: as, more, off, fixed: [...fixed] };
    });
    if (cost <= 1) break;
  }
  LIKE.set(n, best);
  return best;
}
/** Makes a connection through a feedback path: from an operator into a free input of another, at a level of 0-7. */
function connect(d, own, from, to, level, taken) {
  const a = F.opAt(0, from) + 0x14, i = F.opAt(0, to);
  let k = d[a] & 3;
  if (!k) {
    k = [1, 2, 3].find((x) => !own.fixed.includes(x) && !taken.has(x));
    if (!k) return false;
    for (let op = 1; op <= 6; op++) if ((d[F.opAt(0, op) + 0x14] & 3) === k) d[F.opAt(0, op) + 0x14] &= 0xfc;
    d[a] |= k;
  }
  taken.add(k);
  const second = (d[i + 0x13] & 15) !== 0;
  if (second && d[i + 0x13] >> 4) return false;
  d[i + 0x13] |= second ? (k + 5) << 4 : k + 5;
  d[i + 0x15] = second ? (d[i + 0x15] & 7) | (level << 3) : (d[i + 0x15] & 0x38) | level;
  return true;
}
/** A DX voice with six operators as one AFM element. */
function fromDx(v, d, r) {
  const alg = DX_ALGORITHMS[v[134] & 31], own = likeDx(v[134] & 31), to63 = (x) => Math.round((x * 63) / 99);
  if (!own) return false;
  d[F.MODE] = 3;
  F.elementInit(d, 0);
  F.setAlgorithm(d, 0, own.number);
  for (let op = 1; op <= 6; op++) {
    const s = opBase(op), o = F.opAt(0, own.op(op)), fixed = v[s + 17] ? 1 : 0;
    d.set([...[0, 1, 2].map((i) => to63(v[s + i])), 63, to63(v[s + 3]), 63, ...[4, 5, 6].map((i) => to63(v[s + i])), to63(v[s + 6]), to63(v[s + 7]), to63(v[s + 7])], o);
    d[o + 14] = to63(v[s + 7]); d[o + 15] = Math.min(7, v[s + 13]); d[o + 16] = Math.round((v[s + 14] * 7) / 3); d[o + 17] = Math.min(7, v[s + 15]);
    d[o + 0x18] = fixed | 2 | ((v[143] & 7) << 4); d[o + 0x19] = v[136] ? 0x80 : 0;
    const det = (v[s + 20] - 7) * 2; d[o + 0x1a] = det < 0 ? 16 | -det : det;
    d[o + 0x1b] = Math.round((v[s + 16] * 127) / 99); d[o + 0x25] = fixed ? (v[s + 18] & 3) + 1 : v[s + 18]; d[o + 0x26] = v[s + 19];
  }
  for (const x of own.off) d[F.opAt(0, x.op) + 0x15] &= x.k ? 7 : 0x38;
  // what the algorithm lacks, and the feedback, through the feedback paths; the paths already in place first
  const [fbFrom, fbTo] = (alg.fb ?? [0, 0]).map((x) => (x ? own.op(x) : 0)), taken = new Set();
  const links = [...own.more].sort((x, y) => !!(d[F.opAt(0, y[0]) + 0x14] & 3) - !!(d[F.opAt(0, x[0]) + 0x14] & 3));
  for (const [from] of links) { const k = d[F.opAt(0, from) + 0x14] & 3; if (k) taken.add(k); }
  if (alg.fb && !own.more.some(([x, y]) => x === fbFrom && y === fbTo)) { const x = INPUTS[own.number].find((y) => y.op === fbTo && y.from.includes(fbFrom)), at = F.opAt(0, fbTo) + 0x15; if (x) d[at] = x.k ? (d[at] & 7) | ((v[135] & 7) << 3) : (d[at] & 0x38) | (v[135] & 7); }
  for (const [from, to] of links) { const back = from === fbFrom && to === fbTo, level = back ? v[135] & 7 : 7; if (level && !connect(d, own, from, to, level, taken)) r.dropped.push(back ? 'Feedback' : `OP${from} into OP${to}`); }
  const c5 = F.afmAt(0) + F.COMMON5;
  d.set([0, 0, 0, 0], c5 + 13); d[c5 + 13] = v[137]; d[c5 + 14] = v[138]; d[c5 + 15] = Math.round((v[139] * 127) / 99); d[c5 + 16] = Math.round((v[140] * 127) / 99); d[c5 + 18] = v[142] % 6;
  const lev = (x) => 64 + clamp(((x - 50) * 63) / 49, -64, 63);
  d.set([to63(v[126]), to63(v[127]), to63(v[128]), to63(v[129]), lev(v[133]), lev(v[130]), lev(v[131]), lev(v[132]), lev(v[133]), 0], c5 + 1);
  d[F.mixAt(0) + 2] = 64 + v[144] - 24;
  r.mapped.push(`Six operators on algorithm ${own.number + 1}, ratios, LFO, transpose`);
  r.approximated.push('Envelopes, output levels, pitch envelope: other steps', 'Phases of an operator pair can sound a little different');
  if ([1, 2, 3, 4, 5, 6].some((op) => v[opBase(op) + 9] || v[opBase(op) + 10])) r.dropped.push('Keyboard level scaling');
  return true;
}
/** An SY55 or TG55 voice: its elements have the same settings. */
function from55(v, d, r, U) {
  const n = { 5: 1, 6: 2, 7: 4 }[v[0]] ?? 0;
  if (!n) return false;
  d[F.MODE] = v[0];
  for (let e = 0; e < n; e++) {
    const s = 73 + 99 * e, at = F.awmAt(e), m = 37 + 9 * e;
    F.elementInit(d, e);
    d.set(v.subarray(s, s + F.AWM_SIZE), at);
    d.set(v.subarray(m, m + 7), F.mixAt(e));
    const name = v[s] ? '' : WAVES55[v[s + 1]] ?? '', near = name ? nearestName(name, U.names) : -1;
    U.set(d, at, near >= 0 ? U.waves[near][0] : U.saw);
    if (near < 0 || norm(U.names[near]) !== norm(name)) r.approximated.push(`Element ${e + 1} wave ${name || 'of a card'} → ${near >= 0 ? U.names[near] : 'AnlgSaw1'}`);
    if (v[m + 7] !== 32) r.dropped.push(`Element ${e + 1} pan (choose a pan table)`);
  }
  d[0x49] = v[0x10]; d[0x60] = v[0x22];
  r.mapped.push('Elements: envelopes, filters, LFO, level scaling, limits');
  return true;
}
const SY99 = voiceUnit(DEV, ALL_WAVES, setWave, SAW, putEffect);
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  return keep(c, 'voice', d, r) ? { data: d, report: r, choices: [] } : voiceFromOutside(c, base, SY99);
}
/** A voice from outside the family, for a unit of it. */
export function voiceFromOutside(c, base, U) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [], x = c.extra, send = U.effect(c.effects, d, F.EFFECT, r);
  const known = x?.family === 'yamaha-dx' && x.ops === 6 && x.vced ? fromDx(fromBase64(x.vced), d, r) : x?.family === 'yamaha-sy55' && x.voice ? from55(fromBase64(x.voice), d, r, U) : false;
  if (!known) fromParts(c, d, r, choices, U);
  for (let e = 0; e < F.kinds(d).length; e++) d[F.mixAt(e) + 10] = send ? 100 : 0;
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r), choices };
}
function fromParts(c, d, r, choices, U) {
  const on = (c.osc || []).filter((o) => o && o.on !== false), list = on.slice(0, 4), a = c.amp || {}, f = c.filter || {}, v = c.voice || {}, ph = c.pitch || {}, lfo = c.lfo?.[0], bal = c.mix?.balance ?? 0;
  if (on.length > 4) r.dropped.push(`${on.length - 4} oscillator(s) beyond four elements`);
  if (!list.length) list.push({ wave: 'saw' });
  if (list.length === 3) r.approximated.push('Three oscillators → four elements, the fourth silent');
  d[F.MODE] = [5, 6, 7, 7][list.length - 1];
  const rate = (t) => clamp((1 - (t ?? 0)) * 63, 0, 63);
  for (let e = 0; e < F.kinds(d).length; e++) {
    F.elementInit(d, e);
    const o = list[e] ?? { ...list[0], level: 0 }, m = F.mixAt(e), at = F.awmAt(e), what = `Element ${e + 1}`, f1 = at + F.AWM_FILTER;
    if (list[e]) {
      const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, U.names) : -1;
      if (near >= 0 && norm(U.names[near]) === norm(name)) { U.set(d, at, U.waves[near][0]); r.mapped.push(`${what} wave`); }
      else { const all = near >= 0 ? U.feats.map((y, i) => (i === near ? { ...y, id: y.id ?? 'relative' } : y)) : U.feats; U.set(d, at, Number(placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', id, all, near >= 0 ? all[near].id : 'saw', { apply: (y, w) => U.set(y, at, Number(w ?? U.saw)) }) ?? U.saw)); }
    }
    d[m] = clamp((o.level ?? (e === 0 ? Math.min(1, 1 - bal) : e === 1 ? Math.min(1, 1 + bal) : 1)) * 127, 0, 127);
    d[m + 2] = 64 + clamp(typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0, -64, 63);
    if (typeof o.coarse === 'string') r.approximated.push(`${what} range ${o.coarse} → two octaves`);
    if (Math.round(o.fine ?? 0)) { const y = clamp(o.fine / 4, -7, 7); d[m + 1] = y < 0 ? 8 | -y : y; r.approximated.push('Fine tune → Detune (-7 to +7)'); }
    if (Math.abs(o.pan ?? 0) > 0.02) r.dropped.push(`${what} pan (choose a pan table)`);
    if (a.env) { const y = a.env, s = clamp((y.sustain ?? 1) * 63, 0, 63); d.set([0, rate(y.attack), rate(y.decay), 63, 0, rate(y.release), s, s], at + 0x4f); }
    const depths = c.velocity?.depths ?? {};
    if (typeof depths.amp === 'number') d[at + 0x60] = seven(depths.amp);
    if (typeof depths.cutoff === 'number') d[f1 + 51] = seven(depths.cutoff);
    if (c.filter) {
      const cut = clamp((f.cutoff ?? 1) * 127, 0, 127), depth = clamp((f.envDepth ?? 0) * 63, -63, 63), env = f.env || {}, sus = clamp(depth * (env.sustain ?? 0), -63, 63), byLfo = f.lfo1 && !depth, band = f.type === 'bpf', steep = band || (f.type !== 'hpf' && (f.slope ?? 12) >= 24);
      for (const [k, q] of [[1, f1], [2, f1 + 25]]) {
        const high = k === 1 && (f.type === 'hpf' || band);
        if (k === 1 || steep) d.set([high ? 2 : 1, high ? Math.min(114, cut) : cut, byLfo ? 1 : 0, rate(env.attack), rate(env.decay), 63, 63, rate(env.release), 63, 64, 64 + depth, 64 + sus, 64 + sus, 64 + sus, 64, 64], q);
      }
      d[f1 + 50] = clamp((f.resonance ?? 0) * 99, 0, 99);
      if (byLfo) d[at + 0x16] = clamp(Math.abs(f.lfo1) * 127, 0, 127);
    }
    if (lfo) { d[at + 0x17] = LFO_FROM[lfo.wave] ?? 0; d[at + 0x12] = clamp((lfo.rate ?? 0.5) * 99, 0, 99); d[at + 0x13] = clamp((lfo.fade ?? 0) * 99, 0, 99); }
    if (ph.lfo1) { d[at + 5] = 7; d[at + 0x14] = clamp(Math.abs(ph.lfo1) * 127, 0, 127); }
    if (a.lfo1) { d[at + 0x62] = 7; d[at + 0x15] = clamp(Math.abs(a.lfo1) * 127, 0, 127); }
    if (ph.envDepth) d.set([rate(ph.env?.attack), rate(ph.env?.decay), 63, 63, 64, 64 + clamp(ph.envDepth * 63, -63, 63), 64, 64, 64], at + 6); // from the depth back to the note
  }
  r.mapped.push('Elements: level, note shift');
  if (a.env) r.mapped.push('Amplitude envelope');
  if (c.filter) { r.mapped.push('Filter cutoff, resonance'); if (f.type === 'bpf') r.approximated.push('Band pass → high pass and low pass'); if (f.envDepth) r.mapped.push('Filter envelope'); if (f.lfo1 && f.envDepth) r.dropped.push('Filter LFO (a filter follows its envelope or the LFO)'); if (f.keyTrack) r.dropped.push('Filter key tracking (set it with the filter\'s level scaling)'); if (f.type && !['lpf', 'hpf', 'bpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`); }
  if (lfo) { r.mapped.push('LFO'); if (lfo.wave && LFO_FROM[lfo.wave] === undefined) r.approximated.push(`LFO ${lfo.wave} → triangle`); }
  if (ph.lfo1) r.mapped.push('Pitch LFO depth');
  if (a.lfo1) r.mapped.push('Amplitude LFO depth');
  if (ph.envDepth) r.approximated.push('Pitch envelope');
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (v.bendUp !== undefined || v.bendDown !== undefined) { d[0x49] = clamp(Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)), 0, 12); r.mapped.push('Pitch bend range'); }
  if (a.level !== undefined) d[0x60] = clamp(a.level * 127, 0, 127);
  if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode} (AWM voices are polyphonic)`);
  if (v.portamento?.on) r.dropped.push('Portamento (only AFM elements have it)');
  if (list.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (list.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
}

// ------------------------------------------------------------------ drum sets
const keyAt = (i) => F.KEY_AT + F.KEY_SIZE * i;
export function drumToCommon(d) {
  const notes = Array.from({ length: F.KEYS }, (_, i) => i).filter((i) => d[keyAt(i)] & 3).map((i) => {
    const k = keyAt(i), name = nameOfWave(d[k + 1], d[k + 2]);
    return { note: F.keyNote(i), wave: `rom:${name}`, name, coarse: d[k + 5] - 64, level: u(d[k + 3], 127), pan: (d[k + 6] - 31) / 31 };
  }).sort((a, b) => a.note - b.note);
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: effectOf(d, F.EFFECT), extra: exact('drum', d, d.subarray(0x0b)) };
}
// what a drum of another instrument is, by its name, then by the General MIDI note
const W = (n) => WAVES.indexOf(n);
const DRUM = [[/open.*(hh|hat)|(hh|hat).*op/i, 'HH open'], [/ped|foot/i, 'HH foot'], [/hat|\bhh/i, 'HH light'], [/crash|splash|china/i, 'Crash'], [/ride|cymb/i, 'Ride'], [/rim|stick|side/i, 'SD side'], [/clap/i, 'Claps 1'], [/cow/i, 'Cowbell1'], [/tamb/i, 'Tambrn'], [/shak/i, 'Shaker'], [/cabasa/i, 'Cabasa'], [/marac/i, 'Maracas'], [/bongo/i, 'Bongo'], [/conga/i, 'Cga Hi'], [/timb/i, 'Timbale1'], [/agogo/i, 'Agogo'], [/guiro/i, 'Guiro 1'], [/clave/i, 'Clave'], [/whist/i, 'Whistle'], [/tom/i, 'Tom 1'], [/snare|\bsd|\bsn/i, 'SD 1'], [/kick|bass ?dr|\bbd/i, 'BD 1']];
const GM = { 35: 'BD 2', 36: 'BD 1', 37: 'SD side', 38: 'SD 1', 39: 'Claps 1', 40: 'SD 2', 41: 'Tom 1', 42: 'HH light', 43: 'Tom 1', 44: 'HH foot', 45: 'Tom 1', 46: 'HH open', 47: 'Tom 1', 48: 'Tom 1', 49: 'Crash', 50: 'Tom 1', 51: 'Ride', 52: 'Crash', 53: 'Ride', 54: 'Tambrn', 55: 'Crash', 56: 'Cowbell1', 57: 'Crash', 59: 'Ride', 60: 'Bongo', 61: 'Bongo', 62: 'CgaHiSlp', 63: 'Cga Hi', 64: 'Cga Lo', 65: 'Timbale1', 66: 'Timbale2', 67: 'Agogo', 68: 'Agogo', 69: 'Cabasa', 70: 'Maracas', 71: 'Whistle', 72: 'Whistle', 73: 'Guiro 1', 74: 'Guiro 2', 75: 'Clave' };
export function drumFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'drum', d, r)) return { data: d, report: r };
  for (let i = 0; i < F.KEYS; i++) d.set([0, 0, 0, 100, 64, 64, 31, 3, 40, 0], keyAt(i));
  let out = 0, off = 0;
  for (const n of c.notes || []) {
    const i = F.noteKey(n.note), text = String(n.name || n.label || String(n.wave ?? '').replace(/^rom:/, ''));
    if (i < 0) { out++; continue; }
    const own = WAVE_NAMES.findIndex((w) => norm(w) === norm(text)), like = own < 0 ? W(DRUM.find(([re]) => re.test(text))?.[1] ?? GM[n.note] ?? '') : -1;
    if (own < 0 && like < 0) { off++; continue; }
    if (own < 0) r.approximated.push(`${F.noteName(n.note)} ${text} → ${WAVES[like]}`);
    const k = keyAt(i);
    d.set([3, 0, 0, clamp((n.level ?? 0.85) * 127, 0, 127), 64, 64 + clamp(own >= 0 ? n.coarse ?? 0 : 0, -48, 36), 31 + clamp((n.pan ?? 0) * 31, -31, 31), 3, 40, 0], k);
    setWave(d, k + 1, own >= 0 ? ALL_WAVES[own][0] : like);
  }
  r.mapped.push('Keys: wave, level, pan');
  if (out) r.dropped.push(`${out} note(s) outside E0 - G6`);
  if (off) r.dropped.push(`${off} instrument(s) with no wave like it`);
  putEffect(c.effects, d, F.EFFECT, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ multis
const PRESETS = PRESET_VOICES.flat();
export function multiToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: F.nameOf(d, 0, F.MULTI_NAME),
    parts: Array.from({ length: 16 }, (_, n) => {
      const p = d.subarray(F.PART_AT + F.PART_SIZE * n, F.PART_AT + F.PART_SIZE * (n + 1));
      return { on: !!(p[0] & F.PART_ON), channel: n, program: p[2], bank: p[1] ? 'preset' : 'internal', ...(p[1] ? { name: PRESET_VOICES[p[1] - 1]?.[p[2]] } : {}), level: u(p[3], 127), transpose: p[5] - 64, fine: 0, ...(p[6] ? { pan: (p[6] - 32) / 31 } : {}), ...(p[1] === 1 && p[2] >= 61 ? { rhythm: true } : {}) };
    }),
    effects: effectOf(d, F.MULTI_FX), extra: exact('multi', d, d.subarray(F.MULTI_FX)),
  };
}
export function multiFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'multi', d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter((p) => p && p.on !== false), at = new Array(16).fill(null);
  let moved = 0, other = 0;
  for (const p of parts) {
    const own = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16, n = own && !at[p.channel] ? p.channel : at.indexOf(null);
    if (n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (own && n !== p.channel) moved++;
    at[n] = p;
  }
  const send = putEffect(c.effects, d, F.MULTI_FX, r);
  at.forEach((p, n) => {
    const to = F.PART_AT + F.PART_SIZE * n;
    if (!p) { d[to] &= ~F.PART_ON; return; }
    const v = p.name ? nearestName(p.name, PRESETS) : -1;
    if (v < 0) other++; else if (norm(PRESETS[v]) !== norm(p.name)) r.approximated.push(`${p.name} → ${PRESETS[v]}`);
    d.set([0x43, v < 0 ? (p.rhythm ? 1 : 0) : 1 + (v >> 6), v < 0 ? (p.rhythm ? 61 : 0) : v & 63, clamp((p.level ?? 1) * 127, 0, 127), 64, 64 + clamp(p.transpose ?? 0, -64, 63), typeof p.pan === 'number' ? 32 + clamp(p.pan * 31, -31, 31) : 0, send ? 1 : 0, 3, send ? 100 : 0], to);
  });
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) r.mapped.push('Parts: on, volume, note shift, pan');
  if (other) r.approximated.push(`${other} part voice(s) left to choose`);
  if (parts.some((p) => Math.round(p.fine ?? 0))) r.dropped.push('Part fine tune');
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (c.tempo) r.dropped.push('Tempo and arpeggio');
  if (c.name) F.setName(d, c.name, 0, F.MULTI_NAME);
  return { data: d, report: tidy(r) };
}
