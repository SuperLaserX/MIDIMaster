// Yamaha reface CS and reface DX <-> the shared synth model (core/mainlib/common.js).
//
// reface CS: one oscillator with five types, one filter, one EG for the level and (FEG-AEG) the filter, one LFO: it
// carries over as it is; its exact settings go along (extra family 'yamaha-reface-cs').
// reface DX: described as the other DX voices are (yamaha-dx-translate.js): carriers as oscillators, modulators as
// brightness. Its extra is a six-operator DX voice that sounds as near as a DX7 can, so every DX editor takes it as FM,
// with the exact reface voice beside it. From the DX family: the operators with the same connections.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, effectKind } from './translate-helpers.js';
import { toneInit, SIZE as TONE_SIZE } from './yamaha-reface-cs-tone.js';
import * as V from './yamaha-reface-dx-voice.js';
import { ALGORITHMS, VOICE_SIZE, OPON, NAME, opBase as base6, freqValue } from './yamaha-dx-voice.js';
import { ALGORITHMS4, RATIOS, NAME4, opBase4 } from './yamaha-dx4.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const cut = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------ reface CS
const CS = 'yamaha-reface-cs';
const T = { saw: 0, pulse: 1, sync: 2, ring: 3, fm: 4 };
const semis = (o) => (Number(o?.coarse) || 0) + (Number(o?.fine) || 0) / 100;

export function csToCommon(d) {
  const x = unit(d[7]), y = unit(d[8]), depth = unit(d[3]);
  const osc = [
    [{ wave: 'supersaw', coarse: 0, fine: 0, level: 1, control1: y }, ...(d[7] ? [{ wave: 'square', coarse: -12, fine: 0, level: x }] : [])],
    [{ wave: 'square', coarse: 0, fine: 0, level: 1, pulseWidth: y }, ...(d[7] ? [{ wave: 'square', coarse: Math.round(12 * x), fine: 0, level: 1, pulseWidth: y }] : [])],
    [{ wave: 'saw', coarse: 0, fine: 0, level: 1, sync: true, control1: x, control2: y }],
    [{ wave: 'sine', coarse: Math.round(-12 + 24 * x), fine: 0, level: 1 }, { wave: 'sine', coarse: Math.round(7 + 17 * y), fine: 0, level: 1 }],
    [{ wave: 'fm', coarse: 0, fine: 0, level: 1, control1: x, control2: y }],
  ][d[6]] ?? [{ wave: 'saw' }];
  const env = { attack: unit(d[12]), decay: unit(d[13]), sustain: unit(d[14]), release: unit(d[15]) };
  const to = (n) => (d[2] === n ? depth : 0);
  const fx = { 1: { modulation: { type: 'chorus', level: unit(d[17]), rate: unit(d[18]) } }, 2: { modulation: { type: 'phaser', level: unit(d[17]), rate: unit(d[18]) } }, 0: { modulation: { type: 'distortion', level: unit(d[17]) } }, 3: { delay: { type: 'delay', time: unit(d[18]), level: unit(d[17]) } } }[d[16]];
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: d[5] ? 'mono' : 'poly', portamento: { on: d[5] > 1, time: unit(d[5]) }, octave: 0 },
    osc, mix: { ring: d[6] === T.ring ? 1 : 0 },
    pitch: { lfo1: to(3) },
    filter: { type: 'lpf', cutoff: unit(d[9]), resonance: unit(d[10]), envDepth: unit(d[11]), lfo1: to(2), env },
    amp: { level: unit(d[0]), lfo1: to(1), env },
    lfo: [{ wave: 'triangle', rate: unit(d[4]), fade: 0 }],
    ...(fx ? { effects: fx } : {}),
    extra: { family: CS, model: 'reface CS', tone: toBase64(Uint8Array.from(d.subarray(0, TONE_SIZE))) },
  };
}

export function csFromCommon(c, base) {
  const report = emptyReport(), d = toneInit(), x = c?.extra;
  if (x?.family === CS && x.tone) { d.set(fromBase64(x.tone).subarray(0, TONE_SIZE)); report.mapped.push('every setting of the panel'); return { data: d, report }; }
  if (base) { d[0] = base[0]; d[1] = base[1]; }
  const all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), a = all[0] ?? { wave: 'saw' }, b = all[1];
  const wave = String(a.wave || 'saw');
  const pick = c?.mix?.ring > 0.3 ? T.ring : a.sync || b?.sync ? T.sync : /^(fm|feedback)$/.test(wave) || c?.mix?.crossMod > 0.3 ? T.fm : /square|pulse/.test(wave) ? T.pulse : T.saw;
  d[6] = pick;
  if (pick === T.saw) {
    d[8] = fromUnit(wave === 'supersaw' ? a.control1 ?? 0.6 : b && Math.abs(semis(a) - semis(b)) < 1 ? 0.4 : 0);
    if (b && semis(b) - semis(a) <= -10) d[7] = fromUnit(b.level ?? 0.7);
    if (wave !== 'saw' && wave !== 'supersaw') report.approximated.push(`wave "${wave}" as the saw`);
    else report.mapped.push('the saw wave');
  } else if (pick === T.pulse) {
    d[8] = fromUnit(a.pulseWidth ?? 0);
    if (b) { d[7] = fromUnit(cut((semis(b) - semis(a)) / 12, 0, 1)); report.approximated.push('oscillator 2 as the second pulse wave'); }
    report.mapped.push('the pulse wave');
  } else if (pick === T.ring) { d[7] = fromUnit(cut((semis(a) + 12) / 24, 0, 1)); d[8] = fromUnit(cut((semis(b) - 7) / 17, 0, 1)); report.approximated.push('ring modulation of the two oscillators'); }
  else { d[7] = fromUnit(a.control1 ?? 0.5); d[8] = fromUnit(a.control2 ?? 0.3); report.approximated.push(pick === T.sync ? 'oscillator sync' : 'frequency modulation'); }
  if (all.length > 2) report.dropped.push('oscillators after the second');
  if (pick !== T.ring && Math.abs(semis(a)) >= 0.5) report.dropped.push('the pitch of the oscillator (play it transposed)');
  const f = c?.filter || {}, amp = c?.amp || {}, env = amp.env || {};
  d[9] = fromUnit(f.cutoff ?? 1); d[10] = fromUnit(f.resonance ?? 0); d[11] = fromUnit(cut(f.envDepth ?? 0, 0, 1));
  report.mapped.push('filter cutoff and resonance', 'the amp envelope');
  if (f.type && f.type !== 'lpf') report.dropped.push(`filter type ${f.type} (the reface CS has a low-pass filter)`);
  if (f.envDepth < 0) report.dropped.push('the negative filter envelope'); else if (f.envDepth) report.approximated.push('the filter envelope follows the amp envelope (one EG)');
  d[12] = fromUnit(env.attack ?? 0); d[13] = fromUnit(env.decay ?? 0.5); d[14] = fromUnit(env.sustain ?? 1); d[15] = fromUnit(env.release ?? 0.2);
  // one LFO destination: the deepest
  const to = [[3, c?.pitch?.lfo1], [2, f.lfo1], [1, amp.lfo1]].map(([k, v]) => [k, Math.abs(Number(v) || 0)]).sort((p, q) => q[1] - p[1]);
  if (to[0][1] > 0) { d[2] = to[0][0]; d[3] = fromUnit(cut(to[0][1], 0, 1)); report.mapped.push('the LFO'); }
  if (to[1][1] > 0) report.dropped.push('the other LFO destinations (the LFO moves one thing)');
  if (c?.lfo?.[0]) d[4] = fromUnit(c.lfo[0].rate ?? 0.5);
  if (c?.lfo?.[1]) report.dropped.push('LFO 2');
  const v = c?.voice || {};
  if ((v.mode && v.mode !== 'poly') || v.portamento?.on) d[5] = v.portamento?.on ? Math.max(2, fromUnit(v.portamento.time ?? 0.3)) : 1;
  const m = c?.effects?.modulation, y = c?.effects?.delay, kind = m?.level ? effectKind(m.type) : null;
  const type = { distortion: 0, overdrive: 0, chorus: 1, flanger: 1, phaser: 2 }[kind];
  if (type !== undefined) { d[16] = type; d[17] = fromUnit(m.level); d[18] = fromUnit(m.rate ?? 0.4); report.approximated.push('the modulation effect'); if (y?.level) report.dropped.push('the delay (one effect)'); } else if (y?.level) { d[16] = 3; d[17] = fromUnit(y.level); d[18] = fromUnit(y.time ?? 0.5); report.approximated.push('the delay'); } else if (m?.level) report.dropped.push(`the effect ${m.type}`);
  return { data: d, report: tidy(report) };
}

// ------------------------------------------------------------------ algorithms: one inside another
/**
 * Places the operators `ops` of algorithm a on operators of algorithm b so that every connection between them is the
 * same: Map a's operator -> b's, or null. good(map) -> number picks between several.
 */
export function embed(a, ops, b, good = () => 0) {
  const has = (alg, f, t) => alg.mods.some(([x, y]) => x === f && y === t);
  let best = null, score = -Infinity;
  const walk = (i, map) => {
    if (i === ops.length) { const s = good(map); if (s > score) { best = new Map(map); score = s; } return; }
    const o = ops[i];
    for (let t = 1; t <= b.ops; t++) {
      if ([...map.values()].includes(t) || a.carriers.includes(o) !== b.carriers.includes(t)) continue;
      if ([...map].some(([o2, t2]) => has(a, o, o2) !== has(b, t, t2) || has(a, o2, o) !== has(b, t2, t))) continue;
      map.set(o, t); walk(i + 1, map); map.delete(o);
    }
  };
  walk(0, new Map());
  return best && { map: best, score };
}
/** An algorithm where a modulator of several operators stands once for each: from: new operator -> the old one. */
function unfold(a) {
  const out = { ops: 0, mods: [], carriers: [], from: [] };
  const add = (o, over) => { const n = ++out.ops; out.from[n] = o; if (over) out.mods.push([n, over]); if (a.carriers.includes(o)) { if (!over) out.carriers.push(n); } for (const [f, t] of a.mods) if (t === o) add(f, n); };
  for (const c of a.carriers) add(c, 0);
  return out;
}
/** Reface algorithm (0-11) on six operators: {alg, to: [[reface op, DX op]...]}. The DX operator with feedback takes `loud`. */
function onSix(n, loud) {
  const whole = V.ALGORITHMS[n];
  for (const a of [{ ...whole, from: [0, 1, 2, 3, 4] }, unfold(whole)]) {
    if (a.ops > 6) continue;
    const ops = Array.from({ length: a.ops }, (_, i) => i + 1);
    let best = null;
    ALGORITHMS.forEach((b, alg) => {
      const r = embed(a, ops, { ...b, ops: 6 }, (m) => (b.fb[0] === b.fb[1] && a.from[[...m].find(([, t]) => t === b.fb[0])?.[0]] === loud ? 1 : 0));
      if (r && (!best || r.score > best.score)) best = { alg, score: r.score, to: [...r.map].map(([o, t]) => [a.from[o], t]) };
    });
    if (best) return best;
  }
  return null;
}

// ------------------------------------------------------------------ reface DX
const DX = 'yamaha-dx';
const to99 = (v) => clamp((v * 99) / 127, 0, 99), to127 = (v) => clamp((v * 127) / 99, 0, 127);
const LFO6 = [4, 0, 2, 1, 3, 5, 5], LFO_FROM6 = [1, 3, 2, 4, 0, 6]; // triangle, saw down, saw up, square, sine, S&H
/** The DX7 coarse and fine nearest to a ratio. */
function ratio6(r) {
  let best = [1, 0, Infinity];
  for (let c = 0; c < 32; c++) { const f = clamp((r / (c || 0.5) - 1) * 100, 0, 99), e = Math.abs(Math.log(freqValue(0, c, f) / r)); if (e < best[2] - 1e-9) best = [c, f, e]; }
  return best;
}
/** The reface DX coarse and fine nearest to a ratio. */
export function ratioDx(r) {
  if (r < 0.9975) return [0, clamp((r - 0.5) / 0.005, 0, 99)];
  const c = Math.min(31, Math.floor(r + 0.005)), f = clamp((r - c) * 100, 0, 99);
  return [c, f];
}
const centsOff = (a, b) => Math.abs(1200 * Math.log2(a / b));

/** A reface DX voice as a DX7 voice (156 bytes): {vced, approximated, dropped}. */
function toSix(d) {
  const v = new Uint8Array(VOICE_SIZE), approximated = [], dropped = [];
  const at = (n, k) => d[V.opBase(n) + k];
  const loud = [1, 2, 3, 4].filter((n) => at(n, 0)).sort((a, b) => at(b, 19) - at(a, 19))[0] ?? 4;
  const six = onSix(d[V.ALG], loud);
  for (let n = 1; n <= 6; n++) v.set([99, 99, 99, 99, 99, 99, 99, 0, 39, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 7], base6(n));
  for (const [n, t] of six.to) {
    const o = base6(t), g = (k) => at(n, k);
    for (let i = 0; i < 8; i++) v[o + i] = to99(g(1 + i));
    v[o + 8] = 39; v[o + 9] = to99(g(10)); v[o + 10] = to99(g(11)); v[o + 11] = g(12); v[o + 12] = g(13);
    v[o + 13] = clamp((g(9) * 7) / 127, 0, 7); v[o + 14] = clamp((g(14) * 3) / 127, 0, 3); v[o + 15] = clamp((g(17) * 7) / 127, 0, 7);
    v[o + 16] = g(0) ? to99(g(18)) : 0;
    if (g(21)) { v[o + 17] = 1; v[o + 18] = g(22) >> 3; v[o + 19] = g(23); } else { const r = V.ratioOf(g(22), g(23)), q = ratio6(r); v[o + 18] = q[0]; v[o + 19] = q[1]; if (centsOff(freqValue(0, q[0], q[1]), r) > 3) approximated.push(`the frequency of OP${n}`); }
    v[o + 20] = clamp(7 + (g(24) - 64) / 9, 0, 14);
  }
  const b = ALGORITHMS[six.alg].fb, home = b[0] === b[1] ? six.to.find(([, t]) => t === b[0])?.[0] : null;
  v[135] = home ? clamp((at(home, 19) * 7) / 127, 0, 7) : 0;
  const lost = [1, 2, 3, 4].filter((n) => n !== home && at(n, 0) && at(n, 18) && at(n, 19));
  if (lost.length) dropped.push(`the feedback of OP${lost.join(', OP')} (a DX7 has one)`);
  if (home && at(home, 19) && at(home, 20)) approximated.push(`the square feedback of OP${home} as saw feedback`);
  for (let i = 0; i < 4; i++) { v[126 + i] = to99(d[21 + i]); v[130 + i] = clamp(50 + ((d[25 + i] - 64) * 49) / 48, 0, 99); }
  v[134] = six.alg; v[136] = 1; v[137] = to99(d[18]); v[138] = to99(d[19]); v[139] = to99(d[20]); v[140] = [1, 2, 3, 4].some((n) => at(n, 14)) ? 99 : 0; v[141] = 0; v[142] = LFO6[d[17]] ?? 0; v[143] = 3;
  v[144] = clamp(d[12] - 64 + 24, 0, 48);
  for (let i = 0; i < V.NAME_LENGTH; i++) v[NAME + i] = d[i];
  v[OPON] = 0x3f;
  approximated.push(`algorithm ${d[V.ALG] + 1} as DX7 algorithm ${six.alg + 1}`, 'the 128 steps of rates and levels as 100', 'the LFO depths');
  if (d[29] || d[32]) dropped.push('the two effects');
  return { vced: v, approximated, dropped };
}

export function dxToCommon(d) {
  const at = (n, k) => d[V.opBase(n) + k], alg = V.ALGORITHMS[d[V.ALG]] ?? V.ALGORITHMS[0];
  const on = (n) => !!at(n, 0) && at(n, 18) > 0;
  const env = (n) => ({ attack: 1 - unit(at(n, 1)), decay: 1 - unit(Math.min(at(n, 2), at(n, 3))), sustain: unit(at(n, 7)), release: 1 - unit(at(n, 4)) });
  const mods = (c) => alg.mods.filter(([f, t]) => t === c && on(f)).map(([f]) => f);
  const ratio = (n) => V.ratioOf(at(n, 22), at(n, 23));
  const carriers = alg.carriers.filter(on), loud = [...carriers].sort((a, b) => at(b, 18) - at(a, 18))[0] ?? alg.carriers[0];
  const trn = d[12] - 64, octave = cut(Math.round(trn / 12), -2, 2), rest = trn - octave * 12;
  const waveOf = (c) => {
    const m = mods(c);
    if (!m.length) return at(c, 19) > 40 ? (at(c, 20) ? 'square' : 'saw') : 'sine';
    const k = at(c, 21) || at(m[0], 21) ? 0 : ratio(m[0]) / ratio(c);
    return Math.abs(k - 1) < 0.02 ? 'saw' : Math.abs(k - 2) < 0.04 ? 'square' : 'fm';
  };
  const osc = carriers.map((c) => { const fixed = !!at(c, 21), s = fixed ? 0 : 12 * Math.log2(ratio(c)), coarse = Math.round(s); return { wave: waveOf(c), coarse: coarse + rest, fine: Math.round((s - coarse) * 100), level: unit(at(c, 18)), ...(fixed ? { fixedHz: V.fixedOf(at(c, 22), at(c, 23)) } : {}) }; });
  const ml = mods(loud), bright = ml.length ? Math.max(...ml.map((m) => unit(at(m, 18)))) : 0;
  const levels = [1, 2, 3, 4].map((i) => d[24 + i] - 64), far = levels.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  const any = (k) => Math.max(0, ...carriers.map((c) => at(c, k)));
  const fx = {};
  for (const o of [29, 32]) {
    const kind = [null, 'distortion', 'wah', 'chorus', 'flanger', 'phaser', 'delay', 'reverb'][d[o]];
    if (kind === 'delay' || kind === 'reverb') fx[kind] = { type: kind, level: unit(d[o + 1]), time: unit(d[o + 2]) };
    else if (kind) fx.modulation = { type: kind, level: unit(d[o + 1]), rate: unit(d[o + 2]) };
  }
  const six = toSix(d);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { octave, mode: ['poly', 'mono', 'legato'][d[13]] ?? 'poly', portamento: { on: d[13] > 0 && d[14] > 0, time: unit(d[14]) }, bendUp: d[15] - 64, bendDown: d[15] - 64 },
    osc,
    filter: { type: 'lpf', cutoff: 0.25 + 0.75 * bright, resonance: 0, ...(ml.length ? { env: env(ml[0]), envDepth: bright } : {}) },
    amp: { level: unit(at(loud, 18)), env: env(loud), lfo1: unit(any(14)) },
    lfo: [{ wave: ['sine', 'triangle', 'saw', 'saw-down', 'square', 'sample-hold', 'sample-hold'][d[17]] ?? 'sine', rate: unit(d[18]), fade: unit(d[19]) }],
    pitch: { lfo1: any(15) ? unit(d[20]) : 0, envDepth: any(16) ? far / 48 : 0, env: { attack: 1 - unit(d[21]), decay: 1 - unit(d[22]) } },
    velocity: { on: any(17) > 0, depths: { amp: unit(any(17)) } },
    ...(Object.keys(fx).length ? { effects: fx } : {}),
    extra: { family: DX, model: 'reface DX', ops: 6, algorithm: six.vced[134] + 1, vced: toBase64(six.vced), reface: toBase64(Uint8Array.from(d.subarray(0, V.SIZE))), approximated: six.approximated, dropped: six.dropped },
  };
}

const blank = (name) => { const d = V.init(name); for (let n = 1; n <= 4; n++) d[V.opBase(n) + 18] = 0; return d; };
/** The four operators of a DX7 voice that matter most, on the reface algorithm that connects them the same way. */
function fromSix(v, report) {
  const alg = ALGORITHMS[v[134] & 31], o = (n, k) => v[base6(n) + k];
  const on = (n) => !!(v[OPON] & (1 << (6 - n))) && o(n, 16) > 0;
  const sounds = (n, set) => alg.carriers.includes(n) || alg.mods.some(([f, t]) => f === n && set.includes(t) && sounds(t, set));
  const all = [1, 2, 3, 4, 5, 6].filter(on), live = all.filter((n) => sounds(n, all));
  let best = null;
  for (let bits = 1; bits < 64; bits++) {
    const set = live.filter((n) => bits & (1 << (n - 1)));
    if (!set.length || set.length > 4 || set.some((n) => !sounds(n, set))) continue;
    const worth = set.reduce((a, n) => a + (alg.carriers.includes(n) ? 60 + o(n, 16) : o(n, 16) * 0.8), 0);
    if (best && worth <= best.worth) continue;
    V.ALGORITHMS.some((b, a) => { const r = embed(alg, set, b); if (r) best = { worth, a, map: r.map, set }; return !!r; });
  }
  const d = blank(String.fromCharCode(...v.slice(NAME, NAME + 10)));
  if (!best) { report.dropped.push('the operators (none sounds)'); return d; }
  d[V.ALG] = best.a;
  let fbDone = false;
  for (const [n, t] of best.map) {
    const b = V.opBase(t);
    for (let i = 0; i < 8; i++) d[b + 1 + i] = to127(o(n, i));
    d[b + 9] = clamp((o(n, 13) * 127) / 7, 0, 127); d[b + 10] = to127(o(n, 9)); d[b + 11] = to127(o(n, 10)); d[b + 12] = o(n, 11); d[b + 13] = o(n, 12);
    d[b + 14] = clamp((o(n, 14) * v[140] * 127) / 297, 0, 127); d[b + 17] = clamp((o(n, 15) * 127) / 7, 0, 127); d[b + 18] = to127(o(n, 16));
    d[b + 24] = clamp(64 + (o(n, 20) - 7) * 9, 0, 127);
    if (alg.fb[0] === n && v[135]) { d[b + 19] = clamp((v[135] * 127) / 7, 0, 127); fbDone = true; }
    if (o(n, 17)) { d[b + 21] = 1; d[b + 22] = (o(n, 18) & 3) << 3; d[b + 23] = o(n, 19); } else { const r = freqValue(0, o(n, 18), o(n, 19)); [d[b + 22], d[b + 23]] = ratioDx(r); if (centsOff(V.ratioOf(d[b + 22], d[b + 23]), r) > 3) report.approximated.push(`the frequency of OP${n}`); }
  }
  for (let i = 0; i < 4; i++) { d[21 + i] = to127(v[126 + i]); d[25 + i] = clamp(64 + ((v[130 + i] - 50) * 48) / 49, 16, 112); }
  d[17] = LFO_FROM6[v[142]] ?? 1; d[18] = to127(v[137]); d[19] = to127(v[138]); d[20] = clamp((v[139] * v[143] * 127) / (99 * 7), 0, 127); d[12] = clamp(v[144] - 24 + 64, 40, 88);
  report.approximated.push(`algorithm ${(v[134] & 31) + 1} as algorithm ${best.a + 1} (${[...best.map].map(([n, t]) => `OP${n} on OP${t}`).join(', ')})`, 'rates and levels in 128 steps', 'the detune', 'the LFO depths');
  if (best.set.length < live.length) report.dropped.push(`OP${live.filter((n) => !best.set.includes(n)).join(', OP')} (the reface DX has four operators)`);
  if (v[135] && !fbDone && live.includes(alg.fb[0])) report.dropped.push('the feedback');
  if (best.set.some((n) => (o(n, 9) || o(n, 10)) && o(n, 8) !== 39)) report.dropped.push('the break points of the keyboard scaling');
  return d;
}
/** A 4-operator voice (DX21, DX100, TX81Z, FB-01...): the same connections, AR/D1R/D1L/D2R/RR as rates and levels. */
function fromFour(v, report) {
  const alg = ALGORITHMS4[v[52] & 7], d = blank(String.fromCharCode(...v.slice(NAME4, NAME4 + 10)));
  let found = null;
  V.ALGORITHMS.some((b, a) => { const r = embed(alg, [1, 2, 3, 4], b); if (r) found = { a, map: r.map }; return !!r; });
  d[V.ALG] = found.a;
  for (const [n, t] of found.map) {
    const o = opBase4(n), b = V.opBase(t), R7 = (x, m) => clamp((x / m) * 127, 0, 127), sus = R7(v[o + 4], 15);
    d.set([1, R7(v[o], 31), R7(v[o + 1], 31), R7(v[o + 2], 31), R7(v[o + 3], 15), 127, sus, v[o + 2] ? 0 : sus, 0], b);
    d[b + 9] = R7(v[o + 6], 3); d[b + 11] = to127(v[o + 5]); d[b + 13] = 0; d[b + 14] = v[o + 8] ? clamp((v[57] * v[61] * 127) / 297, 0, 127) : 0; d[b + 17] = R7(v[o + 9], 7); d[b + 18] = to127(v[o + 10]);
    [d[b + 22], d[b + 23]] = ratioDx(RATIOS[v[o + 11] & 63] / 100);
    d[b + 24] = clamp(64 + (v[o + 12] - 3) * 18, 0, 127);
    if (n === 4) d[b + 19] = clamp((v[53] * 127) / 7, 0, 127);
  }
  d[17] = [2, 4, 1, 6][v[59] & 3]; d[18] = to127(v[54]); d[19] = to127(v[55]); d[20] = clamp((v[56] * v[60] * 127) / (99 * 7), 0, 127); d[12] = clamp(v[62] - 24 + 64, 40, 88);
  if (v[63]) d[13] = 1;
  if (v[64]) d[15] = 64 + Math.min(12, v[64]);
  report.mapped.push('the operators and how they connect');
  report.approximated.push(`4-operator algorithm ${(v[52] & 7) + 1} as algorithm ${found.a + 1}`, 'AR/D1R/D1L/D2R/RR as rates and levels', 'the detune', 'the LFO depths');
  return d;
}

/** A sound of another kind: each of two oscillators as a carrier with one modulator (algorithm 8). */
function build(c, report) {
  const d = blank('Voice'), all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), oscs = all.slice(0, 2);
  if (!oscs.length) oscs.push({ wave: 'saw' });
  if (all.length > 2) report.dropped.push('oscillators after the second');
  d[V.ALG] = 7; // 2 > 1, 4 > 3
  const env = c?.amp?.env || {}, fenv = c?.filter?.env || env, cutoff = c?.filter?.cutoff ?? 1, depth = Math.max(0, c?.filter?.envDepth ?? 0);
  const eg = (e) => { const s = fromUnit(e.sustain ?? 1), r = fromUnit(1 - (e.decay ?? 0.5)); return [fromUnit(1 - (e.attack ?? 0)), r, r, fromUnit(1 - (e.release ?? 0.3)), 127, s, s, 0]; };
  oscs.forEach((o, i) => {
    const car = V.opBase(1 + i * 2), mod = V.opBase(2 + i * 2), wave = String(o.wave || 'saw'), r = 2 ** (cut(semis(o), -12, 59) / 12), k = /square|pulse/.test(wave) ? 2 : 1;
    d.set(eg(env), car + 1); d.set(eg(fenv), mod + 1);
    [d[car + 22], d[car + 23]] = ratioDx(r); [d[mod + 22], d[mod + 23]] = ratioDx(Math.min(31.99, r * k));
    d[car + 18] = clamp(90 + 37 * (o.level ?? c?.amp?.level ?? 1), 0, 127);
    d[mod + 18] = wave === 'sine' ? 0 : wave === 'triangle' ? 45 : clamp((58 + 50 * cutoff) * (0.5 + 0.5 * Math.min(1, cutoff + depth)), 0, 127);
    d[car + 17] = c?.velocity?.on ? 40 : 0;
    if (!['sine', 'triangle', 'saw', 'square', 'pulse'].includes(wave)) report.approximated.push(`oscillator ${i + 1} wave "${wave}" as an FM saw`);
    if (o.sync) report.dropped.push(`oscillator ${i + 1} sync`);
    d[car + 14] = fromUnit(cut(c?.amp?.lfo1 ?? 0, 0, 1));
  });
  report.mapped.push('the oscillator pitches', 'the amp envelope');
  report.approximated.push('oscillator waves as pairs of operators (algorithm 8)', 'the filter as the level and the EG of the modulators');
  if (c?.filter?.resonance) report.dropped.push('filter resonance (no filter)');
  const l = c?.lfo?.[0];
  if (l) { d[17] = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, square: 4 }[l.wave] ?? (/sample|random|noise/.test(l.wave) ? 6 : 1); d[18] = fromUnit(l.rate ?? 0.4); d[19] = fromUnit(l.fade ?? 0); }
  if (c?.lfo?.[1]) report.dropped.push('LFO 2');
  d[20] = fromUnit(cut(c?.pitch?.lfo1 ?? 0, 0, 1));
  if (c?.pitch?.envDepth) { d[25] = clamp(64 + 48 * c.pitch.envDepth, 16, 112); d[21] = fromUnit(1 - (c.pitch.env?.attack ?? 0)); d[22] = fromUnit(1 - (c.pitch.env?.decay ?? 0.3)); report.approximated.push('the pitch envelope'); }
  const v = c?.voice || {};
  d[12] = 64 + 12 * cut(Number(v.octave) || 0, -2, 2);
  if (v.mode && v.mode !== 'poly') d[13] = v.mode === 'legato' ? 2 : 1;
  if (v.portamento?.on) d[14] = fromUnit(v.portamento.time ?? 0.3);
  if (Number.isFinite(v.bendUp)) d[15] = clamp(64 + v.bendUp, 40, 88);
  const slots = [29, 32];
  for (const e of [c?.effects?.modulation, c?.effects?.delay, c?.effects?.reverb]) {
    if (!e?.level) continue;
    const type = { distortion: 1, overdrive: 1, wah: 2, chorus: 3, flanger: 4, phaser: 5, delay: 6, echo: 6, reverb: 7 }[effectKind(e.type)], o = type ? slots.shift() : null;
    if (!o) { report.dropped.push(`the effect ${e.type}`); continue; }
    d[o] = type; d[o + 1] = fromUnit(e.level); d[o + 2] = fromUnit(e.time ?? e.rate ?? 0.4); report.approximated.push(`the effect ${e.type}`);
  }
  return d;
}

export function dxFromCommon(c) {
  const report = emptyReport(), x = c?.extra;
  let d;
  if (x?.reface) { d = V.init(); d.set(fromBase64(x.reface).subarray(0, V.SIZE)); report.mapped.push('every voice parameter'); } else if (x?.family === DX && x.ops === 6 && x.vced) { const v = new Uint8Array(VOICE_SIZE), g = fromBase64(x.vced); v.set(g.subarray(0, VOICE_SIZE)); if (g.length < VOICE_SIZE) v[OPON] = 0x3f; report.mapped.push('the operators, envelopes, LFO and pitch EG'); d = fromSix(v, report); } else if (x?.family === DX && x.ops === 4 && x.vced4) d = fromFour(fromBase64(x.vced4), report);
  else d = build(c, report);
  return { data: V.legal(d), report: tidy(report) };
}
export const _test = { toSix, fromSix, onSix };
