// Orla DSE12 programs: 64 values as they go over MIDI (four rows of 16; docs/devices/orla-dse12.md), the level its program works out for an
// operator, and the way to and from the shared synth model through the 4-operator DX voice (the same kind of Yamaha chip).
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { RATIOS, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { ALGORITHMS } from './twisted-electrons-megafm-translate.js';

export { ALGORITHMS };
export const SIZE = 64;
/** The row of each operator: the chip counts OP1, OP3, OP2, OP4. */
export const ROW = { 1: 0, 2: 2, 3: 1, 4: 3 };
export const V = { detune: 0, multiple: 1, level: 2, rateKey: 3, attack: 4, decay: 5, decay2: 6, sustain: 7, release: 8, velocity: 9, keyUp: 11, keyDown: 12, pedal: 14 };
export const at = (op, k) => 16 * ROW[op] + V[k];
export const AT = { lfoDepth: 10, lfoSpeed: 26, lfoDelay: 42, touch: 58, feedback: 13, algorithm: 29, octave: 45, double: 61, flags: 31 };
/** The largest values of its panel; the bits its dump keeps are the same or more. */
const ROWS = [7, 15, 99, 3, 31, 31, 31, 15, 15, 99, 99, 99, 99, 7, 15, 0];
export const MAX = Uint8Array.from([0, 1, 2, 3].flatMap((r) => ROWS.map((m, i) => (i === 13 && r === 3 ? 12 : i === 15 && r === 1 ? 7 : m))));
const NORMAL = 2; // the octave that plays a key at its own pitch

/** A plain sine on OP4. */
export function initVoice() {
  const d = new Uint8Array(SIZE); d[AT.octave] = NORMAL; d[AT.lfoSpeed] = 14;
  for (const op of [1, 2, 3, 4]) { d[at(op, 'multiple')] = 1; d[at(op, 'attack')] = 31; d[at(op, 'sustain')] = 15; d[at(op, 'release')] = op === 4 ? 8 : 15; }
  d[at(4, 'level')] = 70; d[at(4, 'velocity')] = 25; d[at(4, 'pedal')] = 4; return d;
}
export const fits = (d) => d.every((v, i) => v <= MAX[i]);
export const tidyVoice = (d) => Uint8Array.from({ length: SIZE }, (_, i) => Math.min(MAX[i], d[i] ?? 0));

/** What the unit adds up for an operator before it keeps the lowest 8 bits: above 255 or below 0 the level starts again at the other end. */
export function levelSum(d, op, velocity, note) {
  const key = 4 * clamp(note - 36, 0, 63), part = (v, x) => 2 * v * x + 255;
  const sum = part(d[at(op, 'velocity')], 2 * velocity) + part(d[at(op, 'keyUp')], key) - part(d[at(op, 'keyDown')], key), l = d[at(op, 'level')];
  return Math.floor(sum / 256) + (l ? 2 * l + 56 : 0);
}
/** The attenuation it writes into the chip (0-127, 0.75 dB steps). volume: CC 0. */
export function attenuation(d, op, velocity, note, volume = 127) {
  const full = levelSum(d, op, velocity, note) & 255, vol = volume ? 160 + ((volume * 192) >> 8) : 0;
  return (255 - (ALGORITHMS[d[AT.algorithm] & 7].carriers.includes(op) ? (full * vol + 255) >> 8 : full)) >> 1;
}
/** Does the level run over somewhere on the keyboard at this velocity? */
export const overruns = (d, op, velocity = 127) => [36, 99].some((n) => { const s = levelSum(d, op, velocity, n); return s > 255 || s < 0; });

// ------------------------------------------------------------------ the shared model
const DT = [0, 1, 2, 3, 0, -1, -2, -3], scale = (v, from, to) => clamp(Math.round((v * to) / from), 0, to);
const multRatio = (m) => (m ? m * 100 : 50), crsOf = (m) => RATIOS.indexOf(multRatio(m));
const multOf = (crs) => { let best = 0; for (let m = 1; m < 16; m++) if (Math.abs(Math.log(multRatio(m) / RATIOS[crs])) < Math.abs(Math.log(multRatio(best) / RATIOS[crs]))) best = m; return best; };
const PMS = [0, 5, 10, 20, 50, 100, 400, 700], MID = 850; // cents at full depth; a frequency number in the middle of an octave
const depthOf = (cents) => clamp(Math.round(2 * MID * (2 ** (cents / 1200) - 1)), 0, 99), centsOf = (depth) => 1200 * Math.log2(1 + depth / 2 / MID);

/** A program as a 4-operator DX voice (OP1 here is OP4 there). */
export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1);
  for (const op of [1, 2, 3, 4]) {
    const t = opBase4(5 - op), g = (k) => d[at(op, k)];
    v[t] = g('attack'); v[t + 1] = g('decay'); v[t + 2] = g('decay2'); v[t + 3] = Math.max(1, g('release')); v[t + 4] = g('sustain');
    v[t + 5] = scale(g('keyDown'), 60, 99); v[t + 6] = g('rateKey'); v[t + 9] = Math.min(7, Math.round(g('velocity') / 6));
    v[t + 10] = tlToOut((255 - clamp(levelSum(d, op, 127, 60), 0, 255)) >> 1); v[t + 11] = crsOf(g('multiple')); v[t + 12] = 3 + DT[g('detune')];
  }
  v[52] = d[AT.algorithm]; v[53] = d[AT.feedback]; v[54] = scale(d[AT.lfoSpeed], 40, 99); v[55] = d[AT.lfoDelay]; v[59] = 2;
  const c = centsOf(Math.max(d[AT.lfoDepth], d[AT.touch])); v[60] = c ? Math.max(1, PMS.findIndex((x) => x >= c - 0.5)) : 0;
  const pm = (depth) => (v[60] ? clamp(Math.round((99 * centsOf(depth)) / PMS[v[60]]), 0, 99) : 0); v[56] = pm(d[AT.lfoDepth]); v[71] = pm(d[AT.touch]);
  v[62] = clamp(24 + 12 * (d[AT.octave] - NORMAL), 0, 48); v[63] = d[AT.flags] & 1; v[64] = 4; v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[NAME4 + i] = 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[VCED4] = 15; return v;
}
/** A 4-operator DX voice as a program. */
export function fromVced(v, report = emptyReport()) {
  const d = initVoice(); let coarse = false;
  for (const op of [1, 2, 3, 4]) {
    const t = opBase4(5 - op), s = (k, x) => { d[at(op, k)] = clamp(x, 0, MAX[at(op, k)]); }, crs = v[t + 11] & 63, m = multOf(crs), det = v[t + 12] - 3;
    if (multRatio(m) !== RATIOS[crs]) coarse = true;
    s('detune', det < 0 ? 4 - det : det); s('multiple', m); s('rateKey', v[t + 6]); s('attack', v[t] & 31); s('decay', v[t + 1] & 31); s('decay2', v[t + 2] & 31); s('release', v[t + 3] & 15); s('sustain', v[t + 4] & 15);
    s('velocity', v[t + 9] * 6); s('keyDown', scale(v[t + 5], 99, 60)); s('level', 1); s('pedal', Math.max(1, (v[t + 3] & 15) - 3));
    const want = 255 - 2 * outToTl(Math.min(99, v[t + 10])), rest = levelSum(d, op, 127, 60) - 58; s('level', want <= 1 ? 0 : clamp(Math.round((want - 56 - rest) / 2), 1, 99));
    if (!d[at(op, 'level')]) { s('velocity', 0); s('keyDown', 0); }
    while (d[at(op, 'level')] > 1 && overruns(d, op)) d[at(op, 'level')]--; // (low keys are louder than the middle one)
  }
  d[AT.algorithm] = v[52] & 7; d[AT.feedback] = v[53] & 7; d[AT.lfoSpeed] = scale(v[54], 99, 40); d[AT.lfoDelay] = Math.min(99, v[55]);
  d[AT.lfoDepth] = depthOf((PMS[v[60] & 7] * v[56]) / 99); d[AT.touch] = depthOf((PMS[v[60] & 7] * v[71]) / 99);
  const oct = Math.round((v[62] - 24) / 12); d[AT.octave] = clamp(NORMAL + oct, 0, 7); d[AT.flags] = v[63] & 1;
  if (v[62] - 24 !== 12 * oct) report.approximated.push('the transposition as whole octaves');
  if (v[57] && v[61] && [1, 2, 3, 4].some((op) => v[opBase4(op) + 8])) report.dropped.push('the level LFO (its LFO moves the pitch only)');
  if (v[56] && v[60] && v[59] !== 2) report.approximated.push('the LFO as a sine');
  if (coarse) report.approximated.push('frequency ratios as the nearest multiple (.5, 1 to 15)');
  return d;
}
const TR = dx4Translator({ model: 'DSE12', init: () => toVced(initVoice()), aced: false, at: false, size: VCED4 + 1 });
export function toCommon(d) {
  const c = TR.toCommon(toVced(d));
  return { ...c, extra: { ...c.extra, dse12: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
}
export function fromCommon(c) {
  if (c?.extra?.dse12) { const r = emptyReport(); r.mapped.push('the whole program (a DSE12 program)'); return { data: tidyVoice(fromBase64(c.extra.dse12)), report: r }; }
  const { data, report } = TR.fromCommon(c, null);
  return { data: fromVced(data, report), report: tidy(report) };
}
