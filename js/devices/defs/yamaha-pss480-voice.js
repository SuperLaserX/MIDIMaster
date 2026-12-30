// Yamaha PSS-480 / PSS-580 / PSS-680: a voice's 32 bytes as settings, and the translator. Every byte was followed through the unit's own
// program to the sound chip, and the panel's nine settings to its display (tests/yamaha-pss480-emu.test.js). docs/devices/yamaha-pss480.md.
// Names of settings that the panel does not have: the usual words of the 4-operator DX editors (TX81Z, DX100).
//
// The bytes, modulator then carrier: 0, 1 fine detune and multiple; 2, 3 attenuation; 4, 5 key scaling (high keys, low keys); 6, 7 rate
// scaling and attack; 8, 9 AM, coarse detune, decay 1; 10, 11 wave and decay 2; 12, 13 sustain level and release; 14 feedback;
// 15 vibrato and tremolo depth; 19, 20 release with SUSTAIN on; 21 vibrato delay; 23 VIBRATO and SUSTAIN. The rest is not used.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { ALGORITHMS4, CRS_STEP, ACED4, ACED_AT, OPON4, dx4Translator, opBase4, acedBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { VOICE, clamp, seq } from './yamaha-pss480-format.js';
import { PRESETS, PRESET_HASH } from './yamaha-pss480-data.js';

const opts = (l) => l.map((t, i) => [i, t]);
/** What a voice sounds like: the bytes that count, without the lamps VIBRATO and SUSTAIN. */
const USED = [...Array(14).fill(255), 0x38, 0x73, 0, 0, 0, 15, 15, 127];
export const identity = (d) => hashBytes(Uint8Array.from(USED, (m, i) => d[i] & m));
/** The preset a voice is the same as, or ''. */
export const PRESET_0 = PRESET_HASH[0];
export const voiceWord = (d) => { const k = PRESET_HASH.indexOf(identity(d)); return k < 0 ? '' : PRESETS[k % 100]; };

/** One sine: the carrier alone. */
export function initVoice() {
  const d = new Uint8Array(VOICE);
  d.set([1, 1, 127, 0, 0, 0, 63, 63, 0, 0, 0, 0, 8, 8, 0, 0x30], 0);
  d.set([5, 5, 0], 19);
  return d;
}
export const tidyVoice = (d) => Uint8Array.from({ length: VOICE }, (_, i) => d[i] ?? 0);

/** The unit's own number for an attenuation: 99 is the loudest; 0 is off (127); 99 to 126 cannot be set at the panel. */
export const levelText = (tl) => (tl <= 98 ? String(99 - tl) : tl === 127 ? '0 (off)' : `0 (${((tl - 99) * 0.75).toFixed(1)} dB under 0)`);
export const detuneText = (v) => (v & 7 ? `${v & 8 ? '-' : '+'}${v & 7}` : '0');
const DETUNE = [...seq(7, (i) => 15 - i), 0, 8, ...seq(7, (i) => 1 + i)].map((v) => [v, v === 8 ? '-0' : detuneText(v)]);
// how much a key changes the attenuation: at the lowest and the highest keys, from middle C (measured in the unit's program)
export const LOW = [0, -22, -18, -14, -11, -8, -5, -3, 3, 6, 9, 13, 19, 26, 31, 35], HIGH = [0, -11, -6, -3, 3, 7, 11, 16, 21, 28, 35, 10, 14, 18, 27, 35];
const scaling = (l, late) => l.map((v, i) => [i, v ? `${i}: ${Math.abs(v)} ${v < 0 ? 'louder' : 'softer'}${late && i > 10 ? ', late' : ''}` : '0: even']);
export const WAVES = ['W1 sine', 'W2 sine squared', 'W3 half sine', 'W4 half sine squared'];
export const G = { level: 'Output', freq: 'Oscillator', env: 'Envelope', key: 'Scaling', fb: 'Feedback', vib: 'LFO', lamps: 'Lamps' };
export const OPS = [['m', 'Modulator'], ['c', 'Carrier']];
function params() {
  const ps = [], P = (key, label, group, section, more) => ps.push({ key, label, group, section, ...more });
  P('fb', 'Feedback', G.fb, 'voice', { offset: 14, shift: 3, bits: 3, min: 0, max: 7, help: 'The modulator into itself. The same number as on the display.' });
  P('vibOn', 'Vibrato', G.lamps, 'voice', { offset: 23, shift: 7, bits: 1, options: opts(['Off', 'On']), help: 'The VIBRATO lamp when the voice is selected. Controller 1 switches it too.' });
  P('susOn', 'Sustain', G.lamps, 'voice', { offset: 23, shift: 6, bits: 1, options: opts(['Off', 'On']), help: 'The SUSTAIN lamp when the voice is selected: notes end with Release rate, Sustain on. Controller 64 switches it too.' });
  P('pms', 'P mod sensitivity', G.vib, 'voice', { offset: 15, shift: 4, bits: 3, min: 0, max: 7, help: 'The depth of the vibrato. Heard while Vibrato is on.' });
  P('ams', 'A mod sensitivity', G.vib, 'voice', { offset: 15, bits: 2, min: 0, max: 3, help: 'The depth of the level modulation, for the operators with A mod on. It works without Vibrato and without the delay.' });
  P('delay', 'LFO delay', G.vib, 'voice', { offset: 21, bits: 7, min: 0, max: 127, help: 'The vibrato starts later after the key. 0: at once.' });
  OPS.forEach(([s, name], i) => {
    const O = (key, label, at, g, more) => P(`${s}_${key}`, label, `${name}: ${g}`, 'voice', { offset: at + i, ...more });
    O('tl', 'Output level', 2, G.level, { bits: 7, min: 0, max: 127, get: (d) => 127 - (d[2 + i] & 127), set: (d, v) => { d[2 + i] = d[2 + i] & 128 | 127 - v; }, bytes: [2 + i], format: (v) => levelText(127 - v), help: `${i ? 'The volume of the voice.' : 'How bright the voice is.'} The number is the one on the display.` });
    O('am', 'A mod', 8, G.level, { shift: 7, bits: 1, options: opts(['Off', 'On']) });
    O('mul', 'Frequency', 0, G.freq, { bits: 4, options: seq(16, (k) => [k, k ? String(k) : '0 (x0.5)']), help: 'The frequency as a multiple of the note. The same number as on the display.' });
    O('fine', 'Detune', 0, G.freq, { shift: 4, bits: 4, options: DETUNE });
    O('coarse', 'Detune 2', 8, G.freq, { shift: 6, bits: 1, options: opts(['Off', 'On']) });
    O('wave', 'Waveform', 10, G.freq, { shift: 6, bits: 2, options: opts(WAVES) });
    O('ar', 'Attack rate', 6, G.env, { bits: 6, min: 0, max: 63, help: '63 is the fastest. The same number as on the display.' });
    O('d1', 'Decay 1 rate', 8, G.env, { bits: 6, min: 0, max: 63, help: '63 is the fastest, 0 holds.' });
    O('sl', 'Decay 1 level', 12, G.env, { shift: 4, bits: 4, min: 0, max: 15, get: (d) => 15 - (d[12 + i] >> 4), set: (d, v) => { d[12 + i] = d[12 + i] & 15 | 15 - v << 4; }, bytes: [12 + i], help: 'The level where decay 1 ends and decay 2 begins. 15 is the loudest.' });
    O('d2', 'Decay 2 rate', 10, G.env, { bits: 6, min: 0, max: 63, help: 'While the key is held. The unit\'s display shows this number as the decay.' });
    O('rr', 'Release rate', 12, G.env, { bits: 4, min: 0, max: 15, help: '15 is the fastest.' });
    O('sr', 'Release rate, Sustain on', 19, G.env, { bits: 4, min: 0, max: 15, help: 'In place of Release rate while SUSTAIN is on.' });
    O('low', 'Level scaling, low', 4, G.key, { bits: 4, options: scaling(LOW), help: 'The level at the lowest keys, in steps of Output level. It changes from middle C down.' });
    O('high', 'Level scaling, high', 4, G.key, { shift: 4, bits: 4, options: scaling(HIGH, true), help: 'The level at the highest keys, in steps of Output level. It changes from middle C up. Late: most of it in the top octave.' });
    O('krs', 'Rate scaling', 6, G.key, { shift: 6, bits: 2, min: 0, max: 3, help: 'Faster envelopes on higher keys.' });
  });
  P('rest', 'Not used', G.lamps, 'voice', { offset: 16, size: 3, min: 0, max: 0xffffff, hidden: true, readOnly: true });
  return ps;
}
export const PARAMS = params();

// ------------------------------------------------------------------ translator: through the 4-operator voice of the DX family
// This voice is the pair OP4 > OP3 of its algorithm 5; the other pair is silent.
const PAIR = [4, 3], SIZE = ACED_AT + ACED4;
const sc = (v, from, to) => clamp((v * to) / from, 0, to), near = (l, x, from = 0) => l.reduce((b, v, i) => (i >= from && Math.abs(v - x) < Math.abs(l[b] - x) ? i : b), from);
function toVced(d) {
  const v = new Uint8Array(SIZE);
  for (const op of [1, 2, 3, 4]) { const t = opBase4(op); v[t] = 31; v[t + 3] = 15; v[t + 4] = 15; v[t + 11] = CRS_STEP.indexOf(1 << 2); v[t + 12] = 3; }
  PAIR.forEach((op, i) => {
    const t = opBase4(op), a = ACED_AT + acedBase4(op), dt = d[i] >> 4;
    v[t] = (d[6 + i] & 63) >> 1; v[t + 1] = (d[8 + i] & 63) >> 1; v[t + 2] = (d[10 + i] & 63) >> 1; v[t + 3] = Math.max(1, d[12 + i] & 15); v[t + 4] = 15 - (d[12 + i] >> 4);
    v[t + 5] = sc(Math.max(0, HIGH[d[4 + i] >> 4]), 35, 99); v[t + 6] = d[6 + i] >> 6; v[t + 8] = d[8 + i] >> 7; v[t + 10] = tlToOut(d[2 + i] & 127);
    v[t + 11] = CRS_STEP.indexOf((d[i] & 15) << 2); v[t + 12] = 3 + (dt & 8 ? -1 : 1) * Math.round((dt & 7) * 3 / 7);
    v[a + 3] = d[10 + i] >> 6;
  });
  v[52] = 4; v[53] = d[14] >> 3 & 7; v[54] = 35; v[55] = sc(d[21] & 127, 127, 99);
  v[56] = d[23] & 0x80 ? 30 : 0; v[57] = 30;
  v[59] = 2; v[60] = d[15] >> 4 & 7; v[61] = d[15] & 3; v[62] = 24; v[64] = 2; v[67] = 99; v[68] = 1;
  for (let i = 0; i < 10; i++) v[77 + i] = 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[OPON4] = 15;
  return v;
}
function fromVced(v) {
  const d = initVoice(), alg = ALGORITHMS4[v[52] & 7], out = (op) => v[opBase4(op) + 10];
  const carrier = [...alg.carriers].sort((a, b) => out(b) - out(a))[0], mods = alg.mods.filter(([, to]) => to === carrier).map(([f]) => f).sort((a, b) => out(b) - out(a));
  [mods[0], carrier].forEach((op, i) => {
    if (!op) return;
    const t = opBase4(op), a = ACED_AT + acedBase4(op), det = v[t + 12] - 3;
    d[i] = (det < 0 ? 8 : 0) << 4 | Math.round(Math.abs(det) * 7 / 3) << 4 | CRS_STEP[v[t + 11] & 63] >> 2;
    d[2 + i] = outToTl(out(op)); d[4 + i] = v[t + 5] ? near(HIGH.slice(0, 11), sc(v[t + 5], 99, 35), 4) << 4 : 0;
    d[6 + i] = (v[t + 6] & 3) << 6 | (v[t] & 31) << 1 | (v[t] & 31 ? 1 : 0); d[8 + i] = (v[t + 8] & 1) << 7 | (v[t + 1] & 31) << 1; d[10 + i] = (v[a + 3] & 3) << 6 | (v[t + 2] & 31) << 1;
    d[12 + i] = 15 - (v[t + 4] & 15) << 4 | v[t + 3] & 15;
  });
  d[14] = mods[0] === 4 ? (v[53] & 7) << 3 : 0;
  d[15] = (v[60] & 7) << 4 | (v[57] ? v[61] & 3 : 0); d[21] = sc(v[55], 99, 127); d[23] = v[56] && v[60] ? 0x80 : 0;
  return { data: d, left: 4 - (mods[0] ? 2 : 1), used: [mods[0], carrier].filter(Boolean) };
}
const KEY = 'pss480';
const TR = dx4Translator({ model: 'PSS-480', init: () => toVced(initVoice()), aced: true, at: false, size: SIZE });
export function toCommon(d) {
  const c = TR.toCommon(toVced(d));
  return { ...c, extra: { ...c.extra, [KEY]: toBase64(Uint8Array.from(d)), match: identity(d) } };
}
export function fromCommon(c, _base) {
  const own = c?.extra?.[KEY];
  if (own) { const r = emptyReport(); r.mapped.push('all of the voice (from the same family of keyboards)'); return { data: tidyVoice(fromBase64(own)), report: r }; }
  const { data: v, report } = TR.fromCommon(c, null), { data, used } = fromVced(v);
  const idle = [1, 2, 3, 4].filter((op) => !used.includes(op) && v[opBase4(op) + 10] > 0).length;
  if (idle) report.dropped.push(`${idle} operator${idle > 1 ? 's' : ''}: these keyboards have two, the loudest carrier and its modulator are kept`);
  if (used.some((op) => CRS_STEP[v[opBase4(op) + 11] & 63] & 3)) report.approximated.push('ratios to a whole multiple of the note');
  if (used.some((op) => v[ACED_AT + acedBase4(op) + 3] > 3)) report.approximated.push('waves to one of the four');
  if (v[54]) report.dropped.push('the LFO speed (these keyboards have one speed)');
  return { data, report: tidyReport(report) };
}
