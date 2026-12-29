// Blast Beats <-> the shared model (core/mainlib/common.js). A synth goes through the 4-operator DX voice (yamaha-dx4.js), its
// operator 1 as DX OP4, with the algorithms of the TWISTfm, which has the same chip. A drum kit is a rhythm of its six drums.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { RATIOS, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { ALGORITHMS, _test as TWIST } from './twisted-electrons-twistfm-translate.js';
import * as D from './twisted-electrons-blast-beats-data.js';
import { WAVES } from './twisted-electrons-blast-beats-params.js';

export { ALGORITHMS };
const { TO_DX, FROM_DX } = TWIST, EXACT = new Set([0, 4, 6, 7]), FAMILY = 'twisted-electrons-blast-beats';
/** The four operators: volume, waveform, multiplier, attack, decay, vibrato. */
export const OPS = [{ level: 0, wave: 1, mult: 4, attack: 5, decay: 6 }, { level: 7, wave: 8, mult: 9, attack: 0xc, decay: 0xd, vibrato: 0xb }, { level: 0xe, wave: 0xf, mult: 0x12, attack: 0x13, decay: 0x14 }, { level: 0x15, wave: 0x16, mult: 0x17, attack: 0x1a, decay: 0x1b, vibrato: 0x19 }];
const MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15], nearest = (list, want) => list.reduce((b, m, i) => (Math.abs(Math.log(m / want)) < Math.abs(Math.log(list[b] / want)) - 1e-9 ? i : b), 0);
const crsOf = (m) => nearest(RATIOS, m * 100);

export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1), [alg, ops] = TO_DX[D.algorithm(d)];
  ops.forEach((n, i) => {
    const t = opBase4(i + 1), o = OPS[n - 1], tl = 63 - 4 * d[o.level], tune = n > 2 ? d[0x11] / 15 + 0.5 : 1;
    v[t] = 2 * (15 - d[o.attack]) + 1; v[t + 1] = d[o.decay] === 15 ? 0 : 2 * (15 - d[o.decay]) + 1; v[t + 2] = v[t + 1]; v[t + 3] = 15; v[t + 4] = d[o.decay] === 15 ? 15 : 0;
    v[t + 10] = d[o.level] ? tlToOut(tl) : 0; v[t + 11] = crsOf(MULT[d[o.mult]] * tune); v[t + 12] = 3; // (no key to speak of: the unit hears no velocity)
  });
  v[52] = alg; v[53] = d[2] >> 1; v[60] = 4; v[59] = 2; v[62] = 24; v[63] = 1; v[67] = 99; v[68] = 1; for (let i = 0; i < 10; i++) v[NAME4 + i] = 32; for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50; v[VCED4] = 15; return v;
}
export function fromVced(v, report = emptyReport()) {
  const d = D.initSynth(), alg = v[52] & 7, [own, ops] = FROM_DX[alg]; let coarse = false, detune = false, held = false, speed = false;
  d[0x11] = 7; // (0.97: the nearest below 1; no position is exactly 1)
  ops.forEach((n, i) => {
    const t = opBase4(i + 1), o = OPS[n - 1], want = RATIOS[v[t + 11] & 63] / 100, m = nearest(MULT, want), out = v[t + 10]; if (Math.abs(MULT[m] / want - 1) > 0.01) coarse = true; if (v[t + 12] !== 3) detune = true;
    d[o.mult] = m; d[o.wave] = 0; d[o.level] = out ? clamp(Math.round((63 - outToTl(Math.min(99, out))) / 4), 0, 15) : 0; d[o.attack] = 15 - ((v[t] & 31) >> 1);
    const sustain = v[t + 4] & 15, rate = sustain > 7 ? v[t + 2] & 31 : v[t + 1] & 31; if (!rate) held = true; d[o.decay] = rate ? 15 - (rate >> 1) : 15; if (v[t + 9]) speed = true;
  });
  d[3] = D.ALGORITHM_FROM[own]; d[2] = (v[53] & 7) << 1;
  if (!EXACT.has(alg)) report.approximated.push(`algorithm ${alg + 1} (this unit has five others)`);
  report.approximated.push('operators 3 and 4 three hundredths flat (no position of Tune is exactly 1)', 'the envelopes: an attack and one decay');
  if (held) report.approximated.push('a sound that holds: decay at its slowest, which does not fall'); if (coarse) report.approximated.push('frequency ratios as the nearest multiplier'); if (detune) report.dropped.push('the operator detune'); if (speed) report.dropped.push('velocity (the unit does not hear it)');
  if (v[62] !== 24) report.dropped.push('the transposition'); if ((v[56] && v[60]) || (v[57] && v[61])) report.dropped.push('the LFO (vibrato and tremolo belong to the pattern)'); return d;
}
const TR = dx4Translator({ model: 'Blast Beats', init: () => toVced(D.initSynth()), aced: false, at: false, size: VCED4 + 1 });
export function toCommon(data) { const d = D.nibbles(data), c = TR.toCommon(toVced(d)); return { ...c, name: '', extra: { ...c.extra, blastbeats: toBase64(d), match: hashBytes(d) } }; }
export function fromCommon(c) {
  if (c?.extra?.blastbeats) { const r = emptyReport(), d = new Uint8Array(D.SYNTH); d.set(D.nibbles(fromBase64(c.extra.blastbeats)).subarray(0, D.SYNTH)); r.mapped.push('the whole sound (a Blast Beats synth)'); return { data: d, report: r }; }
  const { data, report } = TR.fromCommon(c, null); return { data: fromVced(data, report), report: tidy(report) };
}

// ------------------------------------------------------------------ drum kits
const b = D.drumPlace;
/** The six drums: note, name, GM notes that go there, places of volume, tune, decay, waveform (the hats share all). */
const DRUMS = [[36, 'BD', 'Kick', [35, 36], 1, 5, 8, 2], [38, 'SD', 'Snare', [37, 38, 39, 40], 0xf, 0x11, 0x15, 0x10], [45, 'TOM', 'Tom', [41, 43, 45, 47, 48, 50], 0x17, 0x1b, 0x22, 0x19], [42, 'CH', 'Closed hi-hat', [42, 44], 0x18, 0x95, 0x23, 0x1a], [46, 'OH', 'Open hi-hat', [46], 0x18, 0x95, 0x23, 0x1a], [49, 'CY', 'Cymbal', [49, 51, 52, 53, 55, 57, 59], 0x16, 0x95, 0x21, 0x1a]];
const num = (v) => typeof v === 'number' && Number.isFinite(v), wave = (v) => ['sine', 'sine', 'triangle', 'saw', 'sine', 'triangle', 'square', 'saw'][v >> 1] ?? 'sine';
export function kitToCommon(data) {
  const d = D.nibbles(data), notes = DRUMS.map(([note, label, name, , level, tune, decay, w]) => ({ note, label, name, level: d[b(level)] / 15, sound: { osc: [{ on: true, wave: wave(d[b(w)]), fine: 0, coarse: 0, level: 1, control1: d[b(tune)] / 15 }], amp: { level: d[b(level)] / 15, env: { attack: 0, decay: d[b(decay)] / 15, sustain: 0, release: 0 } } } }));
  return { model: COMMON_MODEL, kind: 'rhythm', name: '', notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(d), match: hashBytes(d) } };
}
export function kitFromCommon(c, base) {
  const r = emptyReport(); if (c?.extra?.family === FAMILY && c.extra.kit) { const d = new Uint8Array(D.DRUM_FILE); d.set(D.nibbles(fromBase64(c.extra.kit)).subarray(0, D.DRUM_FILE)); r.mapped.push('the whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
  const d = Uint8Array.from(base?.length === D.DRUM_FILE ? base : D.initDrums()), taken = new Set(); let lost = 0;
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const gm = gmNoteOf([n.name, n.label].filter(Boolean).join(' ').replace(/rom:/g, '')) ?? n.note, x = DRUMS.find((y) => y[3].includes(gm)); if (!x || taken.has(x[1]) || (x[1] === 'OH' && taken.has('CH'))) { if (!x || taken.has(x[1])) lost++; continue; } taken.add(x[1]);
    const [, label, , , level, , decay] = x, e = n.sound?.amp?.env, v = num(n.level) ? n.level : n.sound?.amp?.level; if (num(v)) d[b(level)] = clamp(v * 15, 0, 15); if (num(e?.decay)) d[b(decay)] = clamp((e.sustain > 0.5 ? 1 : e.decay) * 15, 0, 15);
    r.approximated.push(`${label}: ${[num(v) ? 'volume' : '', num(e?.decay) ? 'decay' : ''].filter(Boolean).join(' and ') || 'the sound of this kit'}`);
  }
  if (!taken.size) r.dropped.push('No drum that this unit has'); if (lost) r.dropped.push(`${lost} other drum(s): the unit has six`); return { data: d, report: tidy(r), choices: [] };
}
export const _test = { WAVES, DRUMS };
