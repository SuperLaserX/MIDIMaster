// Yamaha SEQTRAK <-> the shared synth model (core/mainlib/common.js).
// Drum and synth sounds: up to eight elements over sampled waves, as the MOX units; the names of the
// waves are those of Yamaha's data list (docs/devices/yamaha-seqtrak.md). DX sounds: the same four
// operators as the reface DX, so they go through its translator, both ways.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import * as C from './yamaha-seqtrak-common.js';
import * as P from './yamaha-seqtrak-params.js';
import { SAMPLE_NAMES, WAVE_NAMES } from './yamaha-seqtrak-waves.js';
import { init, dxPlaces as DXP } from './yamaha-seqtrak-sound.js';
import * as V from './yamaha-reface-dx-voice.js';
import { dxToCommon, dxFromCommon } from './yamaha-reface-translate.js';

const ID = 'yamaha-seqtrak', NAME = C.SOUND_NAME.length;
const PLAIN = [[554, 'Saw'], [570, 'Square'], [568, 'Pulse'], [572, 'Triangle'], [573, 'Sine'], [658, 'Noise']];
const waveName = (n, user) => (user ? SAMPLE_NAMES[n] : WAVE_NAMES[n - 1]);
const LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Square']];
const FILTERS = { 0: ['lpf', 24], 1: ['lpf', 24], 2: ['lpf', 18], 3: ['lpf', 18], 4: ['lpf', 12], 5: ['lpf', 6], 6: ['hpf', 24], 7: ['hpf', 12], 8: ['bpf', 12], 10: ['bpf', 12], 11: ['bpf', 6], 12: ['notch', 12], 13: ['notch', 6] };
const plainId = new Map(optionFeatures('osc-wave', PLAIN, ID).map((f) => [f.value, f.id]));
const SOUND = { head: 0, common: C.at('awm', 0x31, 0x10), fx: C.at('awm', 0x31, 0x20), arp: C.at('awm', 0x31, 0x50) };
const el = (e) => C.at('awm', 0x41, e * 16), fl = (e) => C.at('awm', 0x42, e * 16);
const pair = (d, o) => (d[o] & 127) * 128 + (d[o + 1] & 127), put = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };

/** The Head Library's category of each main and sub category. */
const DRUMS = 'drums', CATEGORY = ['bass', 'hard-lead', 'ac-piano', 'el-piano', 'organ', 'soft-pad', 'strings', 'ac-brass', 'wind', 'ac-guitar', 'ethnic', 'mallet', 'bell', 'pulsating', 'sound-fx'];
export const categoryOf = (d) => (d[102] === 0 ? DRUMS : CATEGORY[d[103]]) ?? categoryFromName(C.nameOf(d, 0, NAME))?.id ?? null;
const SUBS = [[/bass/, 0], [/lead/, 1], [/ac-piano/, 2], [/piano|key/, 3], [/organ|accordion/, 4], [/pad|vox/, 5], [/string|orchestra/, 6], [/brass/, 7], [/sax|wind|flute|harmonica/, 8], [/guitar|plucked|fretted/, 9], [/ethnic/, 10], [/mallet/, 11], [/bell/, 12], [/pulsating|synth-fx/, 13], [/fx|hit/, 14]];
const subOf = (name) => { const id = categoryFromName(name)?.id ?? ''; return SUBS.find(([re]) => re.test(id))?.[1] ?? 1; };

/** The insertion effect in the model's terms, and back. */
function effectOut(d, at) {
  const x = P.typeAt('insert', d, at);
  if (!x || x[0] === 0) return {};
  const kind = effectKind(x[1]);
  return { [kind === 'reverb' || kind === 'delay' || kind === 'distortion' ? kind : 'modulation']: { type: x[1], level: 1 } };
}
function effectIn(d, at, effects, r) {
  for (const [k, x] of Object.entries(effects ?? {})) {
    if (!x || !((x.level ?? 0) > 0)) continue;
    const want = effectKind(x.type || k), list = P.typesOf('insert').filter((t) => t[0]);
    const hit = list.find((t) => t[1] === x.type) ?? list.find((t) => effectKind(t[1]) === want);
    if (!hit || pair(d, at)) { r.dropped.push(`Effect ${x.type || k}`); continue; }
    P.startEffect('insert', d, at, hit[0]); r.approximated.push(`Effect ${x.type || k}: start values of ${hit[1]}`);
  }
}
const own = (c, kind) => (c?.extra?.family === ID && c.extra[kind] ? Uint8Array.from(fromBase64(c.extra[kind])) : null);

// ------------------------------------------------------------------ elements over waves
export const awm = {
  toCommon(d) {
    const c = SOUND.common, osc = [], used = Array.from({ length: C.ELEMENTS }, (_, e) => e).filter((e) => d[el(e)] & 1), e0 = used[0] ?? 0, a = el(e0), f = fl(e0);
    for (const e of used) {
      const o = el(e), wave = pair(d, o + 3);
      osc.push({ wave: d[o + 1] ? `sample:${waveName(wave, true) ?? `User ${wave}`}` : plainId.get(wave) ?? `rom:${waveName(wave) ?? `Wave ${wave}`}`, coarse: d[o + 79] - 64, fine: d[o + 80] - 64, level: unit(d[o + 46]), pan: bipolar(d[o + 11]), low: d[o + 16], high: d[o + 17], velLow: d[o + 18], velHigh: d[o + 19] });
    }
    const [type, slope] = FILTERS[d[f]] ?? ['lpf', 24], offset = (o) => (d[c + o] - 64) / 64, bound = (v) => Math.max(0, Math.min(1, v));
    return {
      model: COMMON_MODEL, kind: 'patch', name: C.nameOf(d, 0, NAME),
      voice: { mode: d[c + 35] === 0 ? 'mono' : 'poly', portamento: { on: !!d[c + 30], time: unit(d[c + 31]) }, bendUp: d[c + 16] - 64, bendDown: 64 - d[c + 17], octave: 0 },
      osc,
      filter: { type, slope, cutoff: bound(pair(d, f + 1) / 255 + offset(54) / 2), resonance: bound(unit(d[f + 5]) + offset(55) / 2), keyTrack: bipolar(d[f + 48], 64, 32), envDepth: bipolar(d[f + 29]), lfo1: unit(d[f + 64]), env: { attack: unit(d[f + 15]), decay: unit(d[f + 16]), sustain: unit(Math.max(0, pair(d, f + 25) - 128)), release: unit(d[f + 18]) } },
      pitch: { lfo1: unit(d[f + 63]) },
      amp: { level: unit(d[c + 20]), lfo1: unit(d[f + 62]), env: { attack: bound(unit(d[a + 51]) + offset(44) / 2), decay: bound(unit(d[a + 52]) + offset(45) / 2), sustain: unit(d[a + 59]), release: bound(unit(d[a + 55]) + offset(47) / 2) } },
      lfo: [{ wave: ['saw', 'triangle', 'square'][d[f + 58]] ?? 'triangle', rate: unit(d[f + 61], 63), fade: unit(d[f + 65]) }],
      ...(Object.keys(effectOut(d, SOUND.fx)).length ? { effects: effectOut(d, SOUND.fx) } : {}),
      extra: { family: ID, model: 'SEQTRAK', awm: toBase64(d) },
    };
  },
  fromCommon(c, base) {
    const r = emptyReport(), mine = own(c, 'awm');
    if (mine?.length === C.sizeOf('awm')) { r.mapped.push('the whole sound'); return { data: mine, report: r }; }
    const name = c?.name ?? (base?.length === C.sizeOf('awm') ? C.nameOf(base, 0, NAME) : ''), d = init('awm', name || 'Sound'), choices = [], m = SOUND.common, v = c?.voice ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, lfo = c?.lfo?.[0];
    d[103] = subOf(name);
    if (v.mode) { d[m + 35] = v.mode === 'poly' || v.mode === 'unison' ? 1 : 0; r.mapped.push('Mono / poly'); }
    if (v.mode === 'unison') r.dropped.push('Unison');
    if (v.portamento) { d[m + 30] = v.portamento.on ? 1 : 0; d[m + 31] = fromUnit(v.portamento.time); r.mapped.push('Portamento'); }
    if (v.bendUp !== undefined) { d[m + 16] = clamp(64 + Math.abs(v.bendUp), 16, 88); r.mapped.push('Pitch bend'); }
    if (v.bendDown !== undefined) d[m + 17] = clamp(64 - Math.abs(v.bendDown), 16, 88);
    const list = (c?.osc ?? []).filter((x) => x && x.on !== false), octave = 12 * (v.octave || 0), bal = Math.max(-1, Math.min(1, c?.mix?.balance || 0));
    if (list.length > C.ELEMENTS) r.dropped.push(`${list.length - C.ELEMENTS} oscillator(s) beyond ${C.ELEMENTS}`);
    const kinds = Object.entries(FILTERS), pick = kinds.find(([, [t, s]]) => t === (f.type || 'lpf') && s === (f.slope ?? 24)) ?? kinds.find(([, [t]]) => t === (f.type || 'lpf'));
    if (!pick) r.dropped.push(`Filter ${f.type}`); else if (f.type && f.slope && pick[1][1] !== f.slope) r.approximated.push(`Filter ${f.type} ${f.slope} dB: the nearest type`);
    for (let e = 0; e < Math.max(1, Math.min(C.ELEMENTS, list.length)); e++) {
      const x = list[e] ?? {}, o = el(e), q = fl(e);
      d[o] = 1; d[o + 47] = 84;
      const wave = String(x.wave ?? 'saw');
      const known = /^(rom|sample):/.test(wave) ? WAVE_NAMES.indexOf(wave.replace(/^\w+:/, '')) + 1 : 0;
      if (known) put(d, o + 3, known);
      else if (/^(rom|sample):/.test(wave)) { put(d, o + 3, PLAIN[0][0]); r.dropped.push(`Oscillator ${e + 1}: the sampled wave ${wave.replace(/^\w+:/, '')} (a saw instead)`); }
      else { const n = placeFeatureReported(r, choices, `Element ${e + 1} wave`, 'osc-wave', wave, optionFeatures('osc-wave', PLAIN, ID), 'saw', { apply: (y, val) => { if (val !== null) put(y, o + 3, val); } }); put(d, o + 3, n ?? PLAIN[0][0]); }
      d[o + 79] = clamp(64 + (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave, 40, 88); d[o + 80] = clamp(64 + (x.fine || 0), 0, 127);
      d[o + 46] = clamp(x.level !== undefined ? 127 * x.level : 127 * (list.length === 2 ? (e ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 1), 0, 127);
      if (typeof x.pan === 'number') d[o + 11] = clamp(64 + 63 * x.pan, 1, 127);
      if (typeof x.low === 'number') d[o + 16] = clamp(x.low, 0, 127); if (typeof x.high === 'number') d[o + 17] = clamp(x.high, 0, 127);
      if (typeof x.velLow === 'number') d[o + 18] = clamp(x.velLow, 1, 127); if (typeof x.velHigh === 'number') d[o + 19] = clamp(x.velHigh, 1, 127);
      d[q] = pick ? Number(pick[0]) : 21;
      if (f.cutoff !== undefined) put(d, q + 1, clamp(255 * f.cutoff, 0, 255));
      if (f.resonance !== undefined) d[q + 5] = fromUnit(f.resonance);
      if (f.keyTrack !== undefined) d[q + 48] = clamp(64 + 32 * f.keyTrack, 0, 127);
      d[q + 29] = clamp(64 + 63 * (f.envDepth || 0), 0, 127);
      if (f.env) { d[q + 15] = fromUnit(f.env.attack); d[q + 16] = fromUnit(f.env.decay); d[q + 18] = fromUnit(f.env.release); put(d, q + 19, 128); put(d, q + 21, 255); for (const s of [23, 25]) put(d, q + s, 128 + fromUnit(f.env.sustain ?? 1)); put(d, q + 27, 128); }
      if (a.env) { d[o + 51] = fromUnit(a.env.attack); d[o + 52] = fromUnit(a.env.decay); d[o + 55] = fromUnit(a.env.release); d[o + 58] = d[o + 59] = fromUnit(a.env.sustain ?? 1); }
      if (lfo) {
        if (lfo.wave) d[q + 58] = placeFeatureReported(r, e ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', LFOS, ID), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < C.ELEMENTS; k++) y[fl(k) + 58] = val; } }) ?? 1;
        if (lfo.rate !== undefined) d[q + 61] = fromUnit(lfo.rate, 63); if (lfo.fade) d[q + 65] = fromUnit(lfo.fade);
      }
      if (c?.pitch?.lfo1) d[q + 63] = clamp(127 * Math.abs(c.pitch.lfo1), 0, 127); if (f.lfo1) d[q + 64] = clamp(127 * Math.abs(f.lfo1), 0, 127); if (a.lfo1) d[q + 62] = clamp(127 * Math.abs(a.lfo1), 0, 127);
    }
    if (list.length) r.mapped.push('Pitch and level of the oscillators');
    if (f.cutoff !== undefined) r.mapped.push('Filter'); if (f.env) r.mapped.push('Filter EG'); if (a.env) r.mapped.push('Level EG'); if (lfo) r.mapped.push('LFO');
    if (a.level !== undefined) { d[m + 20] = fromUnit(a.level); r.mapped.push('Volume'); }
    if (c?.mix?.ring || c?.mix?.crossMod || list.some((x) => x.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
    if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (c?.lfo?.length > 1) r.dropped.push('LFO 2');
    effectIn(d, SOUND.fx, c?.effects, r);
    return { data: d, report: tidy(r), choices };
  },
};

// ------------------------------------------------------------------ the DX sound: place in the reface operator -> place here
const OP = [[0, 0], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 12], [11, 13], [12, 14], [13, 15], [14, 17], [15, 23], [16, 24], [17, 18], [18, 19], [19, 20], [20, 21], [21, 25], [22, 26], [23, 27], [24, 28]];
const COMMON = C.at('dx', 0x31, 0x10), FX = C.at('dx', 0x31, 0x20);
/** The sound as a reface DX voice. */
export function toReface(d) {
  const v = V.init(C.nameOf(d, 0, NAME).slice(0, V.NAME_LENGTH)), h = DXP.head;
  v[12] = clamp(d[COMMON + 28], 40, 88); v[13] = d[COMMON + 35] === 0 ? 1 : 0; v[14] = d[COMMON + 30] ? d[COMMON + 31] : 0; v[15] = clamp(d[h + 2], 40, 88);
  v[V.ALG] = d[h]; v[17] = d[h + 4]; v[18] = d[h + 5]; v[19] = d[h + 6]; v[20] = d[h + 7];
  for (let i = 0; i < 8; i++) v[21 + i] = d[h + 10 + i];
  for (let n = 1; n <= 4; n++) for (const [there, here] of OP) v[V.opBase(n) + there] = d[DXP.op(n) + here];
  return V.legal(v);
}
export function fromReface(v, name = V.nameOf(v)) {
  const d = init('dx', name || 'DX sound'), h = DXP.head;
  d[COMMON + 28] = v[12]; d[COMMON + 35] = v[13] ? 0 : 1; d[COMMON + 30] = v[13] && v[14] ? 1 : 0; d[COMMON + 31] = v[14]; d[COMMON + 32] = v[13] === 2 ? 0 : 1; d[h + 2] = v[15]; d[COMMON + 16] = Math.min(88, v[15]); d[COMMON + 17] = clamp(128 - v[15], 40, 88);
  d[h] = v[V.ALG]; d[h + 4] = v[17]; d[h + 5] = v[18]; d[h + 6] = v[19]; d[h + 7] = v[20];
  for (let i = 0; i < 8; i++) d[h + 10 + i] = v[21 + i];
  for (let n = 1; n <= 4; n++) for (const [there, here] of OP) d[DXP.op(n) + here] = v[V.opBase(n) + there];
  return d;
}
export const dx = {
  toCommon(d) {
    const c = dxToCommon(toReface(d)), fx = effectOut(d, FX);
    delete c.effects;
    return { ...c, name: C.nameOf(d, 0, NAME), amp: { ...c.amp }, ...(Object.keys(fx).length ? { effects: fx } : {}), extra: { ...c.extra, seqtrak: toBase64(d) } };
  },
  fromCommon(c) {
    const mine = c?.extra?.seqtrak ? Uint8Array.from(fromBase64(c.extra.seqtrak)) : null;
    if (mine?.length === C.sizeOf('dx')) return { data: mine, report: { ...emptyReport(), mapped: ['the whole sound'] } };
    const x = dxFromCommon(c), d = fromReface(x.data, c?.name || V.nameOf(x.data)), v = x.data, r = x.report;
    d[102] = 2; d[103] = subOf(C.nameOf(d, 0, NAME));
    const kinds = [29, 32].map((o) => [V.EFFECTS[v[o]], v[o]]).filter(([, n]) => n);
    if (kinds.length) effectIn(d, FX, Object.fromEntries(kinds.map(([type], i) => [`fx${i}`, { type, level: 1 }])), r);
    return { ...x, data: d, report: tidy(r) };
  },
};
