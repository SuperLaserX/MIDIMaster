// Twisted Electrons TWISTfm <-> the shared synth model (core/mainlib/common.js), through the 4-operator DX voice
// (yamaha-dx4.js): layer 1 is the voice (OP1 = DX OP4); layer 2 stands in where layer 1 is silent. A TWISTfm sound
// carries its own bytes in `extra.twistfm`, so it comes back as it was.

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ALGORITHMS4, RATIOS, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import * as M from './twisted-electrons-twistfm-data.js';
import { OPS } from './twisted-electrons-twistfm-params.js';

/** Layer 1's five algorithms and layer 2's two, in the unit's own operator numbers. */
export const ALGORITHMS = [
  { mods: [[1, 2], [2, 3], [3, 4]], carriers: [4] }, { mods: [[2, 3], [3, 4]], carriers: [1, 4] }, { mods: [[1, 2], [3, 4]], carriers: [2, 4] },
  { mods: [[2, 3]], carriers: [1, 3, 4] }, { mods: [], carriers: [1, 2, 3, 4] },
].map((a) => ({ ...a, fb: [1, 1], ops: 4 }));
export const algorithm1 = (d) => { const v = d[1]; return v >= 233 ? 4 : v >= 175 ? 3 : v >= 117 ? 2 : v >= 59 ? 1 : 0; };
export const algorithm2 = (d) => (d[31] >= 128 ? 1 : 0);
const ALGO_BYTES = [29, 88, 146, 204, 244];

const scale = (v, from, to) => clamp((v * to) / from, 0, to);
const level = (d, op) => d[OPS[op - 1].level] >> 2;
const nearest = (list, want) => { let best = 0; list.forEach((m, i) => { if (Math.abs(Math.log(m / want)) < Math.abs(Math.log(list[best] / want))) best = i; }); return best; };
const crsOf = (m) => nearest(RATIOS, m * 100);
/** Our operators in the places of a DX algorithm: [DX algorithm (0-7), our operator for DX OP1..OP4]. */
const TO_DX = [[0, [4, 3, 2, 1]], [0, [4, 3, 2, 1]], [4, [4, 3, 2, 1]], [6, [4, 1, 3, 2]], [7, [4, 3, 2, 1]]];
/** The DX algorithms here (the nearest where there is no equal): [our algorithm, our operator for DX OP1..OP4]. */
const FROM_DX = [[0, [4, 3, 2, 1]], [0, [4, 3, 2, 1]], [0, [4, 3, 2, 1]], [0, [4, 3, 2, 1]], [2, [4, 3, 2, 1]], [3, [4, 1, 3, 2]], [3, [4, 1, 3, 2]], [4, [4, 3, 2, 1]]];
const EXACT = new Set([0, 4, 6, 7]);

/** Which operators sound: layer 1, or layer 2 where every carrier of layer 1 is silent. */
const silent1 = (d) => ALGORITHMS[algorithm1(d)].carriers.every((op) => !level(d, op));
export const usesLayer2 = (d) => silent1(d) && (level(d, 6) > 0 || (algorithm2(d) === 1 && level(d, 5) > 0));

/** The sound as a 4-operator DX voice. */
export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1), two = usesLayer2(d);
  const [alg, ops] = two ? [algorithm2(d) ? 7 : 4, [0, 0, 6, 5]] : TO_DX[algorithm1(d)];
  ops.forEach((n, i) => {
    const t = opBase4(i + 1), o = n ? OPS[n - 1] : null;
    if (!o) { v[t] = 31; v[t + 3] = 15; v[t + 11] = crsOf(1); v[t + 12] = 3; return; }
    const [a, dec, s, r] = o.env.map((p) => d[p] >> 4), l = d[o.level] >> 2;
    v[t] = 2 * (15 - a) + 1; v[t + 1] = 2 * (15 - dec) + 1; v[t + 2] = (d[199] >> (n - 1)) & 1 ? 2 * (15 - r) + 1 : 0; v[t + 3] = Math.max(1, 15 - r); v[t + 4] = s;
    v[t + 6] = (d[177] >> (n - 1)) & 1 ? 2 : 0;
    v[t + 9] = scale(d[185 + n - 1], 10, 7);
    v[t + 10] = l ? tlToOut(63 - l) : 0;
    v[t + 11] = crsOf(M.MULTIPLES[M.multiple(d, o.mult, n)]);
    v[t + 12] = 3;
  });
  v[52] = alg; v[53] = d[two ? 33 : 3] >> 5;
  v[54] = scale(d[60], 255, 99); v[56] = scale(d[59], 255, 99); v[60] = 4;
  v[59] = 2; v[62] = 24; v[63] = d[79] === 1 || d[79] === 4 ? 1 : 0; v[64] = Math.min(12, d[132]); v[66] = scale(d[56], 255, 99); v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[NAME4 + i] = i < 4 ? d[M.AT.name + i] : 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[VCED4] = 15;
  return v;
}
/** A 4-operator DX voice as a sound: layer 1 plays it, layer 2 is silent. */
export function fromVced(v, report = emptyReport()) {
  const d = M.initSound();
  const alg = v[52] & 7, [own, ops] = FROM_DX[alg];
  let coarse = false, detune = false;
  ops.forEach((n, i) => {
    const t = opBase4(i + 1), o = OPS[n - 1], ratio = RATIOS[v[t + 11] & 63] / 100, m = nearest(M.MULTIPLES, ratio);
    if (Math.abs(M.MULTIPLES[m] / ratio - 1) > 0.01) coarse = true;
    if (v[t + 12] !== 3) detune = true;
    M.setMultiple(d, o.mult, n, m);
    const out = v[t + 10];
    d[o.level] = out ? clamp(63 - outToTl(Math.min(99, out)), 0, 63) << 2 : 0;
    const f = (r) => (15 - ((v[r] & 31) >> 1)) << 4;
    d[o.env[0]] = f(t); d[o.env[1]] = f(t + 1); d[o.env[2]] = (v[t + 4] & 15) << 4; d[o.env[3]] = (15 - (v[t + 3] & 15)) << 4;
    if (v[t + 2] & 31) d[199] |= 1 << (n - 1);
    if (v[t + 6] > 1) d[177] |= 1 << (n - 1);
    d[185 + n - 1] = scale(v[t + 9], 7, 10);
  });
  d[1] = ALGO_BYTES[own]; d[3] = (v[53] & 7) << 5;
  if (!EXACT.has(alg)) report.approximated.push(`algorithm ${alg + 1} (the TWISTfm has five others)`);
  if (own === 3 && v[53] & 7) { report.approximated.push('the feedback (always on OP1)'); }
  if (v[56] && v[60]) { d[60] = scale(v[54], 99, 255); d[59] = scale(v[56] * v[60], 99 * 7, 255); report.approximated.push('the pitch LFO as the vibrato'); }
  if (v[57] && v[61] && [1, 2, 3, 4].some((op) => v[opBase4(op) + 8])) report.dropped.push('the level LFO (an LFO can be linked to the operator levels)');
  if (v[63]) d[79] = 4;
  if (v[64]) d[131] = d[132] = clamp(v[64], 1, 48);
  d[56] = scale(v[66], 99, 255);
  if (v[62] !== 24) report.dropped.push('the transposition');
  if (coarse) report.approximated.push('frequency ratios as the nearest multiple (1/2, 1 to 10, 12, 15)');
  if (detune) report.dropped.push('the operator detune');
  if ([1, 2, 3, 4].some((op) => v[opBase4(op) + 5])) report.dropped.push('level scaling');
  const s = String.fromCharCode(...v.slice(NAME4, NAME4 + 10)).trim();
  if (s) M.setName(d, s.slice(0, 4));
  return d;
}

const TR = dx4Translator({ model: 'TWISTfm', init: () => toVced(M.initSound()), aced: false, at: false, size: VCED4 + 1 });
const TYPES = [['lpf', 24], ['lpf', 18], ['lpf', 12], ['lpf', 6], ['bpf', 24], ['bpf', 12], ['notch', 12], ['notch', 12], ['hpf', 6], ['hpf', 12], ['hpf', 18], ['bpf', 12], ['bpf', 18], ['notch', 12], ['notch', 12]];
const TYPE_FROM = [0, 27, 43, 59, 75, 92, 108, 123, 139, 155, 172, 188, 204, 220, 235];
export function toCommon(data) {
  const d = Uint8Array.from(data), c = TR.toCommon(toVced(d));
  let t = 14; while (t && d[50] < TYPE_FROM[t]) t--;
  const env = (p) => ({ attack: d[p] / 255, decay: d[p + 1] / 255, sustain: d[p + 2] / 255, release: d[p + 3] / 255 });
  return { ...c, name: M.name(d),
    filter: { type: TYPES[t][0], slope: TYPES[t][1], cutoff: d[48] / 255, resonance: d[49] / 255, keyTrack: d[143] / 10, envDepth: (d[51] / 255) * (d[99] ? -1 : 1), env: env(52) },
    extra: { ...c.extra, twistfm: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c) {
  if (c?.extra?.twistfm) {
    const r = emptyReport(), d = new Uint8Array(M.SOUND_SIZE);
    d.set(fromBase64(c.extra.twistfm).subarray(0, M.SOUND_SIZE));
    r.mapped.push('the whole sound (a TWISTfm sound)');
    return { data: M.safe(d), report: r };
  }
  const { data, report } = TR.fromCommon(c, null);
  const d = fromVced(data, report);
  // an FM voice has no filter: its brightness is in the operators already
  const f = c?.extra?.family === 'yamaha-dx' ? null : c?.filter;
  if (f && Number.isFinite(f.cutoff)) {
    const want = f.type === 'hpf' ? { 6: 8, 12: 9, 18: 10 }[f.slope] ?? 9 : f.type === 'bpf' ? (f.slope >= 24 ? 4 : 5) : f.type === 'notch' ? 6 : { 6: 3, 12: 2, 18: 1 }[f.slope] ?? 0;
    d[50] = Math.floor((TYPE_FROM[want] + (TYPE_FROM[want + 1] ?? 256)) / 2);
    d[48] = clamp(f.cutoff * 255, 0, 255); d[49] = clamp((f.resonance ?? 0) * 255, 0, 255); d[143] = clamp((f.keyTrack ?? 0) * 10, 0, 10);
    d[51] = clamp(Math.abs(f.envDepth ?? 0) * 255, 0, 255); d[99] = (f.envDepth ?? 0) < 0 ? 1 : 0;
    if (f.env) ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => { d[52 + i] = clamp((f.env[k] ?? (k === 'sustain' ? 1 : 0)) * 255, 0, 255); });
    report.mapped.push('the filter');
  }
  if (c?.name) M.setName(d, String(c.name).slice(0, 4));
  return { data: M.safe(d), report: tidy(report) };
}
// the DX algorithms used above stay as that file counts them
export const _test = { ALGORITHMS4, TO_DX, FROM_DX };
