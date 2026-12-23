// Yamaha FB-01 <-> the shared synth model (core/mainlib/common.js).
//
// A voice goes through the 4-operator DX voice (yamaha-dx4.js, dx4Translator): both play the same Yamaha chip, so the
// algorithm, feedback, envelopes, detune, sensitivities and the 64 frequency ratios (Multiple x DT2) carry over as they
// are; the levels go through the DX level scale, the LFO depths and speed through their ranges. The FB-01's own bytes
// travel in `extra.fb01`, so an FB-01 voice comes back byte for byte.
// A configuration is a performance: eight instruments with channel, key range, voice, level, pan, octave and detune.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ALGORITHMS4, CRS_STEP, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { OP_AT, PARTS, instAt, shareNotes } from './yamaha-fb01-params.js';

const FAMILY = 'yamaha-fb01';
const sc = (v, from, to) => Math.max(0, Math.min(to, Math.round((v * to) / from)));

// the DX output level 0-99 as the chip's attenuation (the levels under 20 have steps of their own)
const LOW = [127, 122, 118, 114, 110, 107, 104, 102, 100, 98, 96, 94, 92, 90, 88, 86, 85, 84, 82, 81];
export const outToTl = (out) => (out < 20 ? LOW[out] : 99 - out);
export const tlToOut = (tl) => { if (tl <= 79) return 99 - tl; let best = 0; LOW.forEach((x, i) => { if (Math.abs(x - tl) < Math.abs(LOW[best] - tl)) best = i; }); return best; };
/** CRS 0-63 <-> Multiple and DT2: the table's bits 2-5 are the Multiple, bits 0-1 the DT2. */
const crsOf = (mul, dt2) => CRS_STEP.indexOf((mul << 2) | dt2);

/** The FB-01 voice as a 4-operator DX voice (VCED, then the operator switches). */
export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1);
  for (let op = 1; op <= 4; op++) {
    const s = OP_AT[op];
    const t = opBase4(op);
    const dt = (d[s + 3] >> 4) & 7;
    const steep = d[s + 3] >> 7;
    v[t] = d[s + 4] & 31; v[t + 1] = d[s + 5] & 31; v[t + 2] = d[s + 6] & 31; v[t + 3] = Math.max(1, d[s + 7] & 15);
    v[t + 4] = 15 - (d[s + 7] >> 4);
    v[t + 5] = d[s + 1] >> 7 ? 0 : sc(d[s + 2] >> 4, steep ? 15 : 30, 99);
    v[t + 6] = d[s + 4] >> 6;
    v[t + 8] = d[s + 5] >> 7 && d[0x0d] & 3 && d[9] & 0x7f ? 1 : 0;
    v[t + 9] = (d[s + 1] >> 4) & 7;
    v[t + 10] = tlToOut(Math.min(127, (d[s] & 0x7f) + (d[s + 2] & 15)));
    v[t + 11] = crsOf(d[s + 3] & 15, d[s + 6] >> 6);
    v[t + 12] = dt < 4 ? 3 + dt : 7 - dt;
  }
  v[52] = d[0x0c] & 7; v[53] = (d[0x0c] >> 3) & 7;
  v[54] = sc(d[8], 255, 99); v[56] = sc(d[0x0a] & 0x7f, 127, 99); v[57] = sc(d[9] & 0x7f, 127, 99); v[58] = d[0x0a] >> 7;
  v[59] = (d[0x0e] >> 5) & 3; v[60] = (d[0x0d] >> 4) & 7; v[61] = d[0x0d] & 3;
  v[62] = clamp(24 + ((d[0x0f] << 24) >> 24), 0, 48);
  v[63] = d[0x3a] >> 7; v[64] = Math.min(12, d[0x3b] & 15); v[66] = sc(d[0x3a] & 0x7f, 127, 99); v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[NAME4 + i] = i < 7 ? d[i] & 0x7f : 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[VCED4] = [1, 2, 3, 4].reduce((m, op) => m | (((d[0x0b] >> (7 - op)) & 1) << (4 - op)), 0);
  return v;
}

/** A 4-operator DX voice as an FB-01 voice, over `base`. */
export function fromVced(v, base) {
  const d = Uint8Array.from(base);
  const carriers = ALGORITHMS4[v[52] & 7].carriers;
  for (let op = 1; op <= 4; op++) {
    const s = OP_AT[op];
    const t = opBase4(op);
    const step = CRS_STEP[v[t + 11] & 63];
    const det = v[t + 12] - 3;
    const ls = sc(v[t + 5], 99, 15);
    d[s] = outToTl(v[t + 10]);
    d[s + 1] = (v[t + 9] & 7) << 4;
    d[s + 2] = ls << 4;
    d[s + 3] = (ls ? 0x80 : 0) | ((det < 0 ? 4 - det : det) << 4) | (step >> 2);
    d[s + 4] = ((v[t + 6] & 3) << 6) | (v[t] & 31);
    d[s + 5] = (carriers.includes(op) ? 0x80 : 0) | (v[t + 1] & 31);
    d[s + 6] = ((step & 3) << 6) | (v[t + 2] & 31);
    d[s + 7] = ((15 - (v[t + 4] & 15)) << 4) | (v[t + 3] & 15);
  }
  d[7] = 0;
  d[8] = sc(v[54], 99, 127) << 1; d[9] = 0x80 | sc(v[57], 99, 127); d[0x0a] = ((v[58] & 1) << 7) | sc(v[56], 99, 127);
  d[0x0b] = 0x78; d[0x0c] = 0xc0 | ((v[53] & 7) << 3) | (v[52] & 7);
  d[0x0d] = ((v[60] & 7) << 4) | (v[61] & 3); d[0x0e] = (v[59] & 3) << 5; d[0x0f] = (v[62] - 24) & 0xff;
  d[0x3a] = ((v[63] & 1) << 7) | sc(v[66], 99, 127); d[0x3b] = 0x20 | Math.min(12, v[64]);
  for (let i = 0; i < 7; i++) d[i] = v[NAME4 + i] || 32;
  return d;
}

export function fb01VoiceTranslator(init) {
  const TR = dx4Translator({ model: 'FB-01', init: () => toVced(init()), aced: false, at: false, size: VCED4 + 1 });
  return {
    toCommon(d) {
      const c = TR.toCommon(toVced(d));
      return { ...c, extra: { ...c.extra, fb01: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d.subarray(7))) } };
    },
    fromCommon(c, base) {
      if (c?.extra?.fb01) {
        const r = emptyReport();
        const d = Uint8Array.from(base);
        d.set(fromBase64(c.extra.fb01).subarray(0, 64));
        r.mapped.push('all 64 voice bytes (an FB-01 voice)');
        return { data: d, report: r };
      }
      const { data, report } = TR.fromCommon(c, null);
      if (c?.extra?.ops === 4) report.approximated.push('LFO speed and depths and portamento time (0-99) in the FB-01\'s ranges', 'level scaling as the steep curve');
      const v = data;
      if (v[55]) report.dropped.push('LFO delay (the FB-01 has none)');
      if ([1, 2, 3, 4].some((op) => v[opBase4(op) + 7])) report.dropped.push('EG bias sensitivity');
      return { data: fromVced(v, init()), report: tidy(report) };
    },
  };
}

// ------------------------------------------------------------------ configuration
export function configToCommon(d) {
  const parts = Array.from({ length: PARTS }, (_, i) => {
    const b = d.subarray(instAt(i), instAt(i) + 16);
    return {
      on: b[0] > 0, channel: b[1], low: b[3], high: b[2], bank: b[4] < 2 ? 'internal' : 'preset', program: b[5],
      level: b[8] / 127, transpose: 12 * (b[7] - 2), fine: ((b[6] << 25) >> 25), pan: [-1, 0, 0, 1][(b[9] >> 5) & 3],
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: 'FB-01', config: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d.subarray(8))) } };
}

export function configFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.config) {
    d.set(fromBase64(c.extra.config).subarray(0, d.length));
    r.mapped.push(`all ${d.length} configuration bytes (an FB-01 configuration)`);
    return { data: d, report: r };
  }
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  const used = parts.slice(0, PARTS);
  if (parts.length > PARTS) r.dropped.push(`${parts.length - PARTS} part(s) beyond the FB-01's eight instruments`);
  // the 8 notes in equal shares, the first instruments getting the rest
  for (let i = 0; i < PARTS; i++) {
    const b = instAt(i);
    const p = used[i];
    d[b] = p ? Math.floor(8 / used.length) + (i < 8 % used.length ? 1 : 0) : 0;
    if (!p) continue;
    if (Number.isInteger(p.channel)) d[b + 1] = clamp(p.channel, 0, 15);
    d[b + 3] = clamp(p.low ?? 0, 0, 127); d[b + 2] = Math.max(d[b + 3], clamp(p.high ?? 127, 0, 127));
    if (typeof p.level === 'number') d[b + 8] = clamp(p.level * 127, 0, 127);
    if (typeof p.transpose === 'number') {
      d[b + 7] = clamp(p.transpose / 12, -2, 2) + 2;
      if (p.transpose !== 12 * (d[b + 7] - 2)) r.approximated.push(`Part ${i + 1}: ${p.transpose} semitones to the nearest octave`);
    }
    if (typeof p.fine === 'number') d[b + 6] = clamp(p.fine, -64, 63) & 0x7f;
    if (typeof p.pan === 'number') d[b + 9] = p.pan < -0.34 ? 0 : p.pan > 0.34 ? 0x7f : 0x40;
  }
  shareNotes(d);
  if (used.length) {
    r.mapped.push('Parts: channel, key range, level, octave, detune');
    r.approximated.push('Pan as left, both or right', 'The 8 notes shared equally', 'Voices left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (the FB-01 has none)');
  if (c?.tempo) r.dropped.push('Tempo and arpeggio');
  return { data: d, report: tidy(r) };
}
