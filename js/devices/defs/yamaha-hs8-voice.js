// Yamaha HS-4 to HS-8: an FM voice as settings, and the translator. The places of the settings that the unit's VOICE EDIT page has
// (output level, AR, D1R, D1L, D2R, RR, algorithm) are proven with its own buttons (tests/yamaha-hs8-emu.test.js); the others
// follow the registers of the FM chip of this family and are marked so. docs/devices/yamaha-hs8.md.
//
// The bytes: 0 voice number, 6 feedback and algorithm; per operator (OP4, OP2, OP3, OP1) 7 detune and multiple, 11 wave and fine,
// 15 level, 19 rate scaling and AR, 23 AM and D1R, 27 inharmonic and D2R, 31 D1L and RR, 39 reverb and EG shift. 57-76: only the
// orchestra sections and the user voices have them.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { ALGORITHMS4, CRS_STEP, ACED4, ACED_AT, OPON4, dx4Translator, opBase4, acedBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { REC, VOICE, clamp, seq } from './yamaha-hs8-format.js';
import { voiceNumberText } from './yamaha-hs8-data.js';

/** The operators in the order of a voice's bytes. */
export const OPS = [4, 2, 3, 1];
export const slotOf = (op) => OPS.indexOf(op);
export const AT = { alg: 6, mul: 7, wave: 11, tl: 15, ar: 19, d1r: 23, d2r: 27, sl: 31, eg: 39 };
/** Output level 0-99 as the unit's page shows it, from the byte; and back. */
export const levelOf = (b) => Math.max(0, 99 - (b & 0x7f));
export const levelByte = (v) => (v <= 0 ? 0xff : 0x80 | 99 - v);

/** One sine (OP1): the unused rest as most of the unit's plain voices have it. */
export function initVoice() {
  const d = new Uint8Array(VOICE);
  d[1] = 3; d[2] = 0x20; d[4] = 2; d[AT.alg] = 7;
  for (let i = 0; i < 4; i++) { d[AT.mul + i] = 1; d[AT.wave + i] = 0x80; d[AT.tl + i] = i === 3 ? levelByte(90) : 0xff; d[AT.ar + i] = 31; d[AT.sl + i] = 15; d[35 + i] = 0x88; d[AT.eg + i] = 0x20; }
  d[51] = 0; d[49] = 0x80; d[52] = 0x50; d[53] = 0xcd; d[54] = 0x90; d[55] = 2;
  return d;
}
/** A voice of 77 bytes; a section with the short voice has no more than 57. */
export function tidyVoice(d) {
  const o = Uint8Array.from({ length: VOICE }, (_, i) => d[i] ?? 0);
  if (d.length < VOICE) o[4] &= ~9; // (says that the 20 more bytes are in use)
  o[AT.alg] &= 0x3f;
  return o;
}
/** For a section of `size` bytes. */
export const voiceFor = (d, size) => { const o = tidyVoice(d).slice(0, size); if (size === REC) o[4] &= ~9; return o; };
export const voiceWord = (d) => voiceNumberText(d[0]);

// ------------------------------------------------------------------ parameters
const opts = (l) => l.map((t, i) => [i, t]);
const DETUNE = ['0', '+1', '+2', '+3', '-0', '-1', '-2', '-3'], DT2 = [1, 1.41, 1.57, 1.73];
export const ratioOf = (d, i) => { const m = d[AT.mul + i] & 15; return ((m ? m * 16 : 8) + (d[AT.wave + i] & 15)) / 16 * DT2[d[AT.d2r + i] >> 6]; };
const CHIP = 'Not on the unit\'s own page.';
export const G = { alg: 'Algorithm', other: 'Other bytes' };
function params() {
  const ps = [], P = (key, label, group, section, more) => ps.push({ key, label, group, section, ...more });
  P('alg', 'Algorithm', G.alg, 'voice', { offset: AT.alg, bits: 3, options: seq(8, (i) => [i, String(i + 1)]), relayout: true, help: 'The unit\'s page offers 1 to 7.' });
  P('fb', 'Feedback', G.alg, 'voice', { offset: AT.alg, shift: 3, bits: 3, min: 0, max: 7, help: `${CHIP} OP4 into itself.` });
  for (const op of [1, 2, 3, 4]) {
    const i = slotOf(op), s = `op${op}`, O = (key, label, at, g, more) => P(`${s}_${key}`, label, `OP${op} ${g}`, s, { offset: at + i, ...more });
    O('level', 'Output Level', AT.tl, 'Level', { min: 0, max: 99, get: (d) => levelOf(d[AT.tl + i]), set: (d, v) => { d[AT.tl + i] = levelByte(v); }, bytes: [AT.tl + i], relayout: true, help: '0 is silent, 99 the loudest.' });
    O('ar', 'Attack Rate', AT.ar, 'Envelope', { bits: 5, min: 0, max: 31 });
    O('d1r', '1st Decay Rate', AT.d1r, 'Envelope', { bits: 5, min: 0, max: 31 });
    O('sl', '1st Decay Level', AT.sl, 'Envelope', { min: 0, max: 15, get: (d) => 15 - (d[AT.sl + i] >> 4), set: (d, v) => { d[AT.sl + i] = d[AT.sl + i] & 15 | 15 - v << 4; }, bytes: [AT.sl + i], help: '15 is the loudest.' });
    O('d2r', '2nd Decay Rate', AT.d2r, 'Envelope', { bits: 5, min: 0, max: 31, help: 'While the key is held.' });
    O('rr', 'Release Rate', AT.sl, 'Envelope', { bits: 4, min: 1, max: 15 });
    O('mul', 'Multiple', AT.mul, 'Frequency', { bits: 4, options: seq(16, (k) => [k, k ? String(k) : '0.5']), relayout: true, dynamic: (d) => ({ help: `${CHIP} Ratio with Fine and Inharmonic: ${ratioOf(d, i).toFixed(2)}.` }) });
    O('fine', 'Fine', AT.wave, 'Frequency', { bits: 4, min: 0, max: 15, relayout: true, help: `${CHIP} Added in sixteenths of the ratio.` });
    O('dt2', 'Inharmonic (DT2)', AT.d2r, 'Frequency', { shift: 6, bits: 2, options: DT2.map((x, k) => [k, `${k} (x${x.toFixed(2)})`]), relayout: true, help: CHIP });
    O('dt1', 'Detune (DT1)', AT.mul, 'Frequency', { shift: 4, bits: 3, options: opts(DETUNE), help: CHIP });
    O('wave', 'Wave', AT.wave, 'Frequency', { shift: 4, bits: 3, options: seq(8, (k) => [k, `W${k + 1}`]), help: `${CHIP} W1 is a sine.` });
    O('krs', 'Rate Scaling', AT.ar, 'More', { shift: 6, bits: 2, min: 0, max: 3, help: `${CHIP} Faster envelopes on higher notes.` });
    O('am', 'AM', AT.d1r, 'More', { shift: 7, bits: 1, options: opts(['Off', 'On']), help: `${CHIP} The tremolo moves this operator's level.` });
    O('egs', 'EG Shift', AT.eg, 'More', { shift: 6, bits: 2, options: opts(['96 dB', '48 dB', '24 dB', '12 dB']), help: `${CHIP} How far the envelope falls.` });
    O('rev', 'Reverb', AT.eg, 'More', { bits: 3, min: 0, max: 7, help: `${CHIP} A slower end of the release.` });
  }
  P('number', 'Made from', G.other, 'other', { offset: 0, readOnly: true, options: seq(256, (v) => [v, voiceNumberText(v)]), help: 'The unit\'s voice that this one was made from.' });
  const rest = [1, 2, 3, 4, 5, ...seq(4, (i) => 35 + i), ...seq(4, (i) => 43 + i), ...seq(VOICE - 47, (i) => 47 + i)];
  for (const at of rest) P(`b${at}`, `Byte ${at}`, G.other, 'other', { offset: at, min: 0, max: 255, readOnly: true, input: 'number', format: (v) => v.toString(16).toUpperCase().padStart(2, '0') });
  return ps;
}
export const PARAMS = params();
export const OP_GROUPS = ['Frequency', 'Level', 'Envelope', 'More'];

// ------------------------------------------------------------------ translator: through the 4-operator voice of the DX family
const crsOf = (mul, dt2) => CRS_STEP.indexOf(mul << 2 | dt2), SIZE = ACED_AT + ACED4;
function toVced(d) {
  const v = new Uint8Array(SIZE);
  for (const op of OPS) {
    const i = slotOf(op), t = opBase4(op), a = ACED_AT + acedBase4(op), dt = d[AT.mul + i] >> 4 & 7;
    v[t] = d[AT.ar + i] & 31; v[t + 1] = d[AT.d1r + i] & 31; v[t + 2] = d[AT.d2r + i] & 31; v[t + 3] = Math.max(1, d[AT.sl + i] & 15); v[t + 4] = 15 - (d[AT.sl + i] >> 4);
    v[t + 6] = d[AT.ar + i] >> 6; v[t + 8] = d[AT.d1r + i] >> 7; v[t + 10] = tlToOut(d[AT.tl + i] & 127);
    v[t + 11] = crsOf(d[AT.mul + i] & 15, d[AT.d2r + i] >> 6); v[t + 12] = dt < 4 ? 3 + dt : 7 - dt;
    v[a + 2] = d[AT.wave + i] & 15; v[a + 3] = d[AT.wave + i] >> 4 & 7; v[a + 4] = d[AT.eg + i] >> 6;
  }
  v[52] = d[AT.alg] & 7; v[53] = d[AT.alg] >> 3 & 7; v[54] = 35; v[59] = 2; v[62] = 24; v[64] = 2; v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[77 + i] = 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[ACED_AT + 20] = seq(4).reduce((m, i) => Math.max(m, d[AT.eg + i] & 7), 0);
  v[OPON4] = 15;
  return v;
}
function fromVced(v) {
  const d = initVoice(), carriers = ALGORITHMS4[v[52] & 7].carriers;
  for (const op of OPS) {
    const i = slotOf(op), t = opBase4(op), a = ACED_AT + acedBase4(op), step = CRS_STEP[v[t + 11] & 63], det = v[t + 12] - 3;
    d[AT.mul + i] = (det < 0 ? 4 - det : det) << 4 | step >> 2; d[AT.wave + i] = 0x80 | (v[a + 3] & 7) << 4 | v[a + 2] & 15;
    d[AT.tl + i] = 0x80 | clamp(outToTl(v[t + 10]) + (carriers.includes(op) ? 5 : 0), 0, 127); // (a little under full level, as the unit's own voices)
    d[AT.ar + i] = (v[t + 6] & 3) << 6 | v[t] & 31; d[AT.d1r + i] = (v[t + 8] & 1) << 7 | v[t + 1] & 31; d[AT.d2r + i] = (step & 3) << 6 | v[t + 2] & 31;
    d[AT.sl + i] = 15 - (v[t + 4] & 15) << 4 | Math.max(1, v[t + 3] & 15); d[AT.eg + i] = (v[a + 4] & 3) << 6 | 0x20 | v[ACED_AT + 20] & 7;
  }
  d[AT.alg] = (v[53] & 7) << 3 | v[52] & 7;
  return tidyVoice(d);
}
const OWN = 'hs8', TR = dx4Translator({ model: 'HS-8', init: () => toVced(initVoice()), aced: true, at: false, size: SIZE });
export function toCommon(d) {
  const c = TR.toCommon(toVced(d));
  return { ...c, name: voiceWord(d), extra: { ...c.extra, [OWN]: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
}
export function fromCommon(c, _base) {
  const own = c?.extra?.[OWN];
  if (own) { const r = emptyReport(); r.mapped.push('the whole voice (an Electone HS voice)'); return { data: tidyVoice(fromBase64(own)), report: r }; }
  const { data: v, report } = TR.fromCommon(c, null);
  report.dropped.push('LFO, pitch envelope and velocity: the unit has them in its registration or not at all');
  if (v[62] !== 24) report.dropped.push('transpose');
  return { data: fromVced(v), report: tidyReport(report) };
}
