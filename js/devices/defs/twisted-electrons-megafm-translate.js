// Twisted Electrons MEGAfm <-> the shared synth model (core/mainlib/common.js), through the 4-operator DX voice
// (yamaha-dx4.js): the YM2612 has the same eight algorithms and envelopes with its operators counted the other way
// (MEGAfm OP1 = DX OP4). A MEGAfm sound carries its own bytes in `extra.megafm`, so it comes back as it was.

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ALGORITHMS4, RATIOS, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { AT, OPS, SOUND_SIZE, initSound } from './twisted-electrons-megafm-data.js';
import { DETUNE_HEARD } from './twisted-electrons-megafm-params.js';

/** The eight algorithms in the MEGAfm's own operator numbers (feedback on OP1). */
export const ALGORITHMS = ALGORITHMS4.map((a) => ({ mods: a.mods.map(([f, t]) => [5 - f, 5 - t]), carriers: a.carriers.map((c) => 5 - c), fb: [1, 1], ops: 4 }));

const scale = (v, from, to) => clamp((v * to) / from, 0, to);
const multRatio = (m) => (m ? m * 100 : 50);
const crsOf = (m) => RATIOS.indexOf(multRatio(m));
const multOf = (crs) => { const want = RATIOS[crs]; let best = 0; for (let m = 1; m < 16; m++) if (Math.abs(Math.log(multRatio(m) / want)) < Math.abs(Math.log(multRatio(best) / want))) best = m; return best; };
const dual = (d) => d[AT.voice] === 2;

/** The sound as a 4-operator DX voice. */
export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1);
  OPS.forEach(({ at, rs }, i) => {
    const t = opBase4(4 - i);
    v[t] = 31 - (d[at + 4] >> 3); v[t + 1] = 31 - (d[at + 5] >> 3); v[t + 2] = 31 - (d[at + 6] >> 3); v[t + 3] = Math.max(1, 15 - (d[at + 8] >> 4));
    v[t + 4] = d[at + 7] >> 4;
    v[t + 6] = d[rs] >> 6;
    v[t + 10] = tlToOut(127 - (d[at + 2] >> 1));
    v[t + 11] = crsOf(d[at + 1] >> 4);
    v[t + 12] = 3 + (dual(d) ? 0 : DETUNE_HEARD[d[at] >> 5]);
  });
  v[52] = d[42] >> 5; v[53] = d[43] >> 5;
  if (d[48] && d[49]) { v[54] = scale(d[48], 255, 99); v[56] = scale(d[49], 255, 99); v[60] = 4; }
  v[59] = 2; v[62] = 24; v[63] = dual(d) || d[AT.voice] === 3 ? 1 : 0; v[64] = 2; v[66] = scale(d[AT.glide], 15, 99); v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[NAME4 + i] = 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[VCED4] = 15;
  return v;
}
/** A 4-operator DX voice as a sound. */
export function fromVced(v, report = emptyReport()) {
  const d = initSound();
  let coarse = false;
  OPS.forEach(({ at, rs }, i) => {
    const t = opBase4(4 - i);
    const m = multOf(v[t + 11] & 63);
    if (multRatio(m) !== RATIOS[v[t + 11] & 63]) coarse = true;
    d[at] = [7, 6, 6, 2, 3, 3, 5][Math.min(6, v[t + 12])] << 5; d[at + 1] = m << 4;
    d[at + 2] = (127 - outToTl(Math.min(99, v[t + 10]))) << 1;
    d[at + 4] = (31 - (v[t] & 31)) << 3; d[at + 5] = (31 - (v[t + 1] & 31)) << 3; d[at + 6] = (31 - (v[t + 2] & 31)) << 3;
    d[at + 7] = (v[t + 4] & 15) << 4; d[at + 8] = (15 - (v[t + 3] & 15)) << 4;
    d[rs] = (v[t + 6] & 3) << 6;
  });
  d[42] = (v[52] & 7) << 5; d[43] = (v[53] & 7) << 5;
  if (v[56] && v[60]) { d[48] = Math.max(1, scale(v[54], 99, 255)); d[49] = scale(v[56] * v[60], 99 * 7, 255); report.approximated.push('the pitch LFO as the vibrato'); }
  if (v[57] && v[61] && [1, 2, 3, 4].some((op) => v[opBase4(op) + 8])) report.dropped.push('the level LFO (an LFO can be set to the operator levels)');
  if (v[63]) d[AT.voice] = 3;
  d[AT.glide] = scale(v[66], 99, 15);
  if (v[62] !== 24) report.dropped.push('the transposition');
  if (coarse) report.approximated.push('frequency ratios as the nearest multiple (.5, 1 to 15)');
  if ([1, 2, 3, 4].some((op) => v[opBase4(op) + 9])) report.dropped.push('velocity sensitivity');
  if ([1, 2, 3, 4].some((op) => v[opBase4(op) + 5])) report.dropped.push('level scaling');
  return d;
}

const TR = dx4Translator({ model: 'MEGAfm', init: () => toVced(initSound()), aced: false, at: false, size: VCED4 + 1 });
export function toCommon(d) {
  const c = TR.toCommon(toVced(d));
  return { ...c, extra: { ...c.extra, megafm: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
}
export function fromCommon(c) {
  if (c?.extra?.megafm) {
    const r = emptyReport(), d = new Uint8Array(SOUND_SIZE);
    d.set(fromBase64(c.extra.megafm).subarray(0, SOUND_SIZE));
    r.mapped.push('the whole sound (a MEGAfm sound)');
    return { data: d, report: r };
  }
  const { data, report } = TR.fromCommon(c, null);
  return { data: fromVced(data, report), report: tidy(report) };
}
