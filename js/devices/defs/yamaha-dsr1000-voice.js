// Yamaha DSR-1000: a voice's 81 bytes as settings, what the panel's settings do to them, and the translator. From its program, checked
// against its own panel routines and the values it writes to its sound chip (tests/yamaha-dsr1000-emu.test.js); docs/devices/yamaha-dsr1000.md.
//
// The bytes: 0 feedback and algorithm; per operator (OP4, OP2, OP3, OP1) 1 detune and multiple, 5 total level, 9 rate scaling, fixed and attack,
// 13 AM and decay 1, 17 inharmonic and decay 2, 21 sustain and release, 25 key scaling, 29 velocity, 33 wave and fine; 37-43 LFO,
// 44-48 pitch envelope; from 49 on the panel's settings and the tables they work with. A panel setting is worked out from the preset
// the voice was made from (byte 49): the unit does so at its panel, setPanel() does the same here and keeps what was changed by hand.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { ALGORITHMS4, CRS_STEP, ACED4, ACED_AT, OPON4, dx4Translator, opBase4, acedBase4 } from './yamaha-dx4.js';
import { outToTl, tlToOut } from './yamaha-fb01-translate.js';
import { firmwarePresets } from './firmware-presets.js';
import { VOICE, clamp, s8, seq, two } from './yamaha-dsr1000-format.js';
import { ATTACK1, BASE, BASE_SIZE, DECAY, FACTORY, FACTORY_HASH, PRESETS, SPECTRUM } from './yamaha-dsr1000-data.js';

/** The operators in the order of a voice's bytes. */
export const OPS = [4, 2, 3, 1];
export const slotOf = (op) => OPS.indexOf(op);
export const FIRST_PRESET = 40;
const VOL_OPS = [8, 8, 8, 8, 12, 14, 14, 12], REL_OPS = [8, 8, 8, 8, 12, 14, 14, 15]; // by algorithm: bit n is operator OPS[n]
const BEND = [0, 1, 2, 3, 4, 5, 7, 12], PORTA = [0xff, 0xb4, 0x6e, 0x50, 0x37, 0x23, 0x14, 0x02], VIB_SPEED = [0x90, 0xa5, 0xc1, 0xc8, 0xcc, 0xd0, 0xd5, 0xe0];
const ATTACK2 = [0x1f, 0x15, 0x11, 0x0f, 0x0c, 0x0a, 0x08, 0x05], RELEASE = [15, 9, 8, 7, 6, 5, 4, 3];
const VIBRATO = [[0x0f, 0x1e, 0x00], [0x0f, 0x1e, 0x01], [0x0f, 0x1e, 0x03], [0x0f, 0x1e, 0x40], [0x0f, 0x1e, 0x50], [0x0f, 0x1e, 0x60], [0x0f, 0x1e, 0x70], [0x61, 0x1e, 0x70]];

// ------------------------------------------------------------------ the presets: what the editor ships of them, or the user's own ROM
const N = PRESETS.length;
/** Presets 40-99 in an image of the program ROM: 60 records that name themselves (byte 49), in range. */
export function findPresets(image) {
  const fits = (o, n) => image[o + 49] === FIRST_PRESET + n && image[o + 80] === 0 && image[o + 52] < 45 && image[o + 59] < 15 && image[o + 60] < 8 && image[o + 79] < 8 && (image[o + 33] & 0x80);
  for (let at = 0; at + N * VOICE <= image.length; at++) {
    let n = 0;
    while (n < N && fits(at + n * VOICE, n)) n++;
    if (n === N) return image.slice(at, at + N * VOICE);
  }
  return null;
}
const baseOf = (v) => [v[53] & 15 | v[60] << 4, ...v.subarray(5, 25)];
export const fw = firmwarePresets({
  id: 'yamaha-dsr1000', unit: 'DSR-1000', what: 'preset voices (40-99)', file: "the DSR-1000's program ROM (128 KB)",
  size: N * VOICE, find: findPresets,
  needed: (whole) => Uint8Array.from(seq(N, (n) => baseOf(whole.subarray(n * VOICE, (n + 1) * VOICE))).flat()),
  shipped: () => BASE,
});
export const presetVoice = (n) => { const w = fw.whole(); return w && n >= FIRST_PRESET && n < 100 ? w.slice((n - FIRST_PRESET) * VOICE, (n - FIRST_PRESET + 1) * VOICE) : null; };
function base(d) {
  const n = d[49] - FIRST_PRESET, b = fw.tables();
  if (!(n >= 0 && n < N) || !b) return null;
  const r = b.subarray(n * BASE_SIZE, (n + 1) * BASE_SIZE);
  return { bril: r[0] & 15, decay: r[0] >> 4, tl: r.subarray(1, 5), ar: r.subarray(5, 9), d1: r.subarray(9, 13), d2: r.subarray(13, 17), sr: r.subarray(17, 21) };
}

// ------------------------------------------------------------------ the panel's settings
const row = (b, by) => DECAY[(b >> 4) * 15 + (b & 15) + by] ?? 0;
const inOps = (list, d, i) => list[d[0] & 7] >> i & 1;
/** What the unit gives an operator for a panel setting: [{ at, mask, shift, lo, hi, value(setting) }]. */
const WORKS = {
  bril: (d, b) => seq(4).filter((i) => !inOps(VOL_OPS, d, i)).map((i) => ({ at: 5 + i, bits: 8, value: (x) => { const by = x - b.bril, k = d[54 + i]; return clamp(b.tl[i] - (by > 0 ? by * (k & 15) : by * (k >> 4)), 0, 127); }, lo: 0, hi: 127 })),
  attack2: (d, b) => seq(4).filter((i) => inOps(VOL_OPS, d, i)).map((i) => ({ at: 9 + i, bits: 5, value: (x) => clamp((b.ar[i] & 31) + ATTACK2[x] - (b.ar[3] & 31), 3, 31), lo: 0, hi: 31 })),
  release: (d, b) => seq(4).filter((i) => inOps(REL_OPS, d, i)).map((i) => ({ at: 21 + i, bits: 4, value: (x) => clamp((b.sr[i] & 15) + RELEASE[x] - (b.sr[3] & 15), 3, 15), lo: 0, hi: 15 })),
  decay: (d, b) => seq(4).flatMap((i) => {
    const t = (k) => d[61 + 3 * i + k], moved = (k, x) => row(t(k), x - b.decay) - row(t(k), 0);
    return [
      { at: 13 + i, bits: 5, over: Math.max(28, b.d1[i] & 31), value: (x) => clamp((b.d1[i] & 31) + moved(0, x), 0, 28), lo: 0, hi: 31 },
      { at: 21 + i, bits: 4, shift: 4, value: (x) => clamp((b.sr[i] >> 4) + moved(1, x), 0, 15), lo: 0, hi: 15 },
      { at: 17 + i, bits: 5, over: Math.max(28, b.d2[i] & 31), value: (x) => clamp((b.d2[i] & 31) + moved(2, x), 0, 28), lo: 0, hi: 31 },
    ];
  }),
};
const getBits = (d, f) => d[f.at] >> (f.shift ?? 0) & ((1 << f.bits) - 1);
const setBits = (d, f, v) => { const m = ((1 << f.bits) - 1) << (f.shift ?? 0); d[f.at] = d[f.at] & ~m | v << (f.shift ?? 0) & m; };
const PLACE = { spectrum: [50, 4], volume: [50, 0], release: [53, 4], bril: [53, 0], attack2: [58, 4], attack1: [58, 0], decay: [60, 0], vibSpeed: [73, 4], vibrato: [73, 0], bend: [74, 4], porta: [74, 0], mono: [77, 4], chorus: [77, 0] };
export const getPanel = (d, key) => d[PLACE[key][0]] >> PLACE[key][1] & 15;
/** Set a panel setting in place: its own byte, and the sound's bytes that the unit works out for it. */
export function setPanel(d, key, x) {
  const [at, sh] = PLACE[key], was = getPanel(d, key), b = WORKS[key] ? base(d) : null;
  // (over: a preset's own rate past the unit's limit of 28; the unit brings it to the limit, so it is no change made by hand)
  const work = b ? WORKS[key](d, b).map((f) => { const now = getBits(d, f), here = f.value(Math.min(7, was)); return [f, clamp(f.value(x) + (now > 28 && now === f.over ? 0 : now - here), f.lo, f.hi)]; }) : [];
  for (const [f, v] of work) setBits(d, f, v);
  d[at] = d[at] & (sh ? 0x0f : 0xf0) | x << sh;
  if (key === 'spectrum') for (let i = 0; i < 4; i++) { const v = SPECTRUM[Math.min(44, d[52]) * 32 + x * 4 + i]; d[1 + i] = d[1 + i] & 0xf0 | v >> 4; d[33 + i] = d[33 + i] & 0xf0 | v & 15; }
  if (key === 'attack1') for (let i = 0; i < 4; i++) { const v = ATTACK1[Math.min(14, d[59]) * 32 + x * 4 + i]; if (v !== 0xff) d[9 + i] = d[9 + i] & 0xe0 | v; }
  if (key === 'volume') d[51] = (7 - x) * 4;
  if (key === 'vibrato') { const v = VIBRATO[x]; d[37] = v[0]; d[38] = v[1]; d[40] = v[2]; }
  if (key === 'vibSpeed') d[39] = VIB_SPEED[x];
  if (key === 'porta') d[75] = PORTA[x];
  if (key === 'bend') d[76] = BEND[x];
  return d;
}
/** The bytes setPanel(key) may change (for the parameters). */
const TOUCHED = { bril: [5, 6, 7, 8], attack2: [9, 10, 11, 12], attack1: [9, 10, 11, 12], release: [21, 22, 23, 24], decay: seq(12, (i) => 13 + i), spectrum: [1, 2, 3, 4, 33, 34, 35, 36], volume: [51], vibrato: [37, 38, 40], vibSpeed: [39], porta: [75], bend: [76] };

/** A voice the unit can play: every number of a table in it. */
export function tidyVoice(d) {
  const o = Uint8Array.from({ length: VOICE }, (_, i) => d[i] ?? 0), top = (i, n) => { o[i] = Math.min(n, o[i]); }, halves = (i, hi, lo) => { o[i] = Math.min(hi, o[i] >> 4) << 4 | Math.min(lo, o[i] & 15); };
  o[0] &= 0x3f;
  for (let i = 0; i < 4; i++) { o[1 + i] &= 0x7f; o[5 + i] &= 0x7f; o[13 + i] &= 0x9f; o[17 + i] &= 0xdf; halves(25 + i, 11, 7); top(29 + i, 7); o[33 + i] |= 0x80; }
  o[37] &= 0x7f; o[38] &= 0x7f; o[40] &= 0x73; o[43] &= 3;
  o[49] = clamp(o[49], FIRST_PRESET, 99);
  halves(50, 7, 7); top(51, 28); top(52, 44); halves(53, 7, 7); halves(58, 7, 7); top(59, 14); top(60, 7);
  halves(73, 7, 7); halves(74, 7, 7); o[77] = (o[77] >> 4 ? 0x10 : 0) | (o[77] & 15 ? 1 : 0); o[78] = clamp(Math.sign(s8(o[78])) * 12, -12, 12) & 255; top(79, 7); o[80] = 0;
  return o;
}
/** One sine (OP1), the panel's settings in the middle. */
export function initVoice() {
  const d = new Uint8Array(VOICE);
  d[0] = 7;
  d.set([1, 1, 1, 1, 127, 127, 127, 0, 31, 31, 31, 31], 1);
  d.set([15, 15, 15, 15], 21); d.set([0, 0, 0, 4], 29); d.set([0x80, 0x80, 0x80, 0x80], 33);
  d.set([0x0f, 0x1e, 0xcc, 0, 0, 0, 2], 37);
  d[49] = FIRST_PRESET; d[50] = 0x07; d[53] = 0x33; d[58] = 0; d[60] = 3; d[73] = 0x40; d[74] = 0x20; d[75] = PORTA[0]; d[76] = 2;
  d.fill(0x05, 61, 73);
  return d;
}

// ------------------------------------------------------------------ parameters
const opts = (l) => l.map((t, i) => [i, t]), signed = (v) => (v > 0 ? `+${v}` : String(v)), semis = (v) => `${v > 0 ? '+' : ''}${(v / 4).toFixed(2)}`;
export const presetText = (n) => `${n} ${PRESETS[n - FIRST_PRESET] ?? ''}`.trim();
const LOW = ['0', '18 louder', '9 louder', '6 louder', '5 louder', '3 softer', '14 softer', '22 softer'];
const HIGH = ['0', '4 softer', '10 softer', '18 softer', '20 softer', '30 softer', '42 softer', '56 softer', '12 louder', '4 louder', '31 softer, late', '68 softer, late'];
export const G = { tone: 'Tone', env: 'Envelope', play: 'Play', from: 'Made from', vib: 'Vibrato', alg: 'Algorithm', lfo: 'LFO', peg: 'Pitch envelope', steps: 'Steps of BRILLIANCE and DECAY' };
const DT2 = [1, 1.41, 1.57, 1.73];
/** A fixed operator's frequency in Hz: Multiple and Fine as a number, shifted by the range in place of the detune. */
export const isFixed = (d, i) => !!(d[9 + i] & 0x20);
export const hzOf = (d, i) => (((d[1 + i] & 15) * 16 || 8) + (d[33 + i] & 15)) << (d[1 + i] >> 4 & 7);
export const ratioOf = (d, i) => { const m = d[1 + i] & 15, f = d[33 + i] & 15; return ((m ? m * 16 : 8) + f) / 16 * DT2[d[17 + i] >> 6]; };
const DETUNE = ['0', '+1', '+2', '+3', '-0', '-1', '-2', '-3'], RANGES = seq(8, (k) => `up to ${255 << k} Hz`);
function params() {
  const ps = [], P = (key, label, group, section, more) => ps.push({ key, label, group, section, ...more });
  const lamp = (key, label, group, more = {}) => P(key, label, group, 'panel', {
    offset: PLACE[key][0], shift: PLACE[key][1], bits: 4, min: 0, max: 7, format: (v) => String(v + 1), get: (d) => getPanel(d, key), set: (d, v) => { setPanel(d, key, v); },
    bytes: [PLACE[key][0], ...(TOUCHED[key] ?? [])], relayout: !!TOUCHED[key], ...more,
  });
  lamp('spectrum', 'Spectrum', G.tone, { help: 'The tone colour: the frequencies of the operators. 1 to 8, as the lamps on the unit.' });
  lamp('bril', 'Brilliance', G.tone, { help: 'Mellow to bright.' });
  lamp('volume', 'Volume', G.tone);
  lamp('attack1', 'Attack 1', G.env, { help: 'How fast the tone colour comes in.' });
  lamp('attack2', 'Attack 2', G.env, { help: 'How fast the volume comes in.' });
  lamp('decay', 'Decay', G.env); lamp('release', 'Release', G.env);
  lamp('vibrato', 'Vibrato', G.vib, { help: 'Without the modulation wheel. 2 and 3 move the volume, 4 to 8 the pitch.' });
  lamp('vibSpeed', 'Vibrato Speed', G.vib, { help: 'Not on the panel; the DSR-1000 uses it.' });
  P('octave', 'Octave', G.play, 'panel', { offset: 78, options: [[0xf4, '-1'], [0, '0'], [0x0c, '+1']] });
  lamp('mono', 'Mono/Poly', G.play, { options: opts(['Poly', 'Mono']) });
  lamp('chorus', 'Chorus', G.play, { options: opts(['Off', 'On']) });
  lamp('porta', 'Portamento Time', G.play, { options: seq(8, (i) => [i, `${i + 1}${[' (left lamp)', '', ' (middle lamp)', '', '', '', ' (right lamp)', ''][i]}`]), help: 'The panel has three steps of these eight. Heard with UPPER PORTAMENTO on.' });
  lamp('bend', 'Pitch Bend Range', G.play, { options: BEND.map((v, i) => [i, `${v} semitone${v === 1 ? '' : 's'}`]), help: 'Not on the panel; the DSR-1000 uses it for pitch bend over MIDI.' });
  P('touch', 'Touch Sensitivity', G.play, 'panel', { offset: 79, options: seq(8, (i) => [i, i === 0 ? '0 (most)' : i === 7 ? '7 (none)' : String(i)]), help: 'Not on the panel. How much velocity over MIDI counts, on top of each operator\'s Velocity.' });
  P('from', 'Preset', G.from, 'panel', { offset: 49, options: seq(60, (i) => [FIRST_PRESET + i, presetText(FIRST_PRESET + i)]), help: 'The preset this voice was made from. The unit works out Brilliance, Attack 2, Decay and Release from it.' });
  P('specSet', 'Spectrum table', G.from, 'panel', { offset: 52, options: seq(45, (i) => [i, String(i + 1)]), relayout: true, set: (d, v) => { d[52] = v; setPanel(d, 'spectrum', Math.min(7, getPanel(d, 'spectrum'))); }, bytes: [52, ...TOUCHED.spectrum], help: 'Which eight tone colours Spectrum goes through.' });
  P('atkSet', 'Attack 1 table', G.from, 'panel', { offset: 59, options: seq(15, (i) => [i, String(i + 1)]), relayout: true, set: (d, v) => { d[59] = v; setPanel(d, 'attack1', Math.min(7, getPanel(d, 'attack1'))); }, bytes: [59, ...TOUCHED.attack1], help: 'Which eight attacks Attack 1 goes through.' });

  P('alg', 'Algorithm', G.alg, 'fm', { offset: 0, bits: 3, options: seq(8, (i) => [i, String(i + 1)]) });
  P('fb', 'Feedback', G.alg, 'fm', { offset: 0, shift: 3, bits: 3, min: 0, max: 7, help: 'OP4 into itself.' });
  P('lfw', 'Wave', G.lfo, 'fm', { offset: 43, bits: 2, options: opts(['Saw', 'Square', 'Triangle', 'Noise (S/H)']) });
  P('lfs', 'Speed', G.lfo, 'fm', { offset: 39, min: 0, max: 255, help: 'Vibrato Speed sets it to one of eight values.' });
  P('pmd', 'PMD', G.lfo, 'fm', { offset: 37, bits: 7, min: 0, max: 127, help: 'Pitch modulation depth. Vibrato sets it.' });
  P('amd', 'AMD', G.lfo, 'fm', { offset: 38, bits: 7, min: 0, max: 127, help: 'Volume modulation depth. Vibrato sets it.' });
  P('pms', 'Pitch Sens', G.lfo, 'fm', { offset: 40, shift: 4, bits: 3, options: opts(['0', '±5 cents', '±10 cents', '±20 cents', '±50 cents', '±100 cents', '±400 cents', '±700 cents']), help: 'Vibrato sets it.' });
  P('ams', 'Amp Sens', G.lfo, 'fm', { offset: 40, bits: 2, options: opts(['0', '23.9 dB', '47.8 dB', '95.6 dB']), help: 'For the operators with AM on. Vibrato sets it.' });
  P('delay', 'Delay', G.lfo, 'fm', { offset: 41, min: 0, max: 255, format: (v) => (v ? `${(v * 0.02).toFixed(2)} s` : 'Off') });
  P('rise', 'Fade in step', G.lfo, 'fm', { offset: 42, min: 0, max: 255, format: (v) => `${(v * 0.02).toFixed(2)} s`, help: 'After the delay the LFO comes in step by step; the time of a step.' });
  P('pegStart', 'Start', G.peg, 'fm', { offset: 44, signed: true, min: -128, max: 127, format: semis, help: 'Semitones from the note.' });
  P('pegR1', 'Rate 1', G.peg, 'fm', { offset: 45, signed: true, min: -128, max: 127, format: signed, help: 'How fast to Level 1. Its sign is the direction: minus goes down. 0: no first part.' });
  P('pegL1', 'Level 1', G.peg, 'fm', { offset: 46, signed: true, min: -128, max: 127, format: semis });
  P('pegR2', 'Rate 2', G.peg, 'fm', { offset: 47, signed: true, min: -128, max: 127, format: signed, help: 'How fast to Level 2. 0: it stays.' });
  P('pegL2', 'Level 2', G.peg, 'fm', { offset: 48, signed: true, min: -128, max: 127, format: semis });
  P('pmono', 'Portamento rate', G.steps, 'fm', { offset: 75, min: 0, max: 255, help: 'Portamento Time sets it. 255 is the fastest.' });
  P('pbend', 'Bend range', G.steps, 'fm', { offset: 76, min: 0, max: 12, format: (v) => `${v} st`, help: 'Pitch Bend Range sets it.' });
  P('pvol', 'Level offset', G.steps, 'fm', { offset: 51, min: 0, max: 28, help: 'Volume sets it: 4 for each step down.' });

  for (const op of [1, 2, 3, 4]) {
    const i = slotOf(op), s = `op${op}`, O = (key, label, at, g, more) => P(`${s}_${key}`, label, `OP${op} ${g}`, s, { offset: at + i, ...more });
    const now = (d) => (isFixed(d, i) ? `Now ${hzOf(d, i)} Hz on every key.` : `Ratio with Fine and Inharmonic: ${ratioOf(d, i).toFixed(2)}.`);
    O('fix', 'Frequency', 9, 'Frequency', { shift: 5, bits: 1, options: opts(['Ratio', 'Fixed']), relayout: true, help: 'Fixed: the same frequency on every key.' });
    O('mul', 'Multiple', 1, 'Frequency', { bits: 4, options: seq(16, (k) => [k, k ? String(k) : '0.5']), relayout: true, dynamic: (d) => ({ help: `${now(d)} Spectrum sets it.` }) });
    O('fine', 'Fine', 33, 'Frequency', { bits: 4, min: 0, max: 15, relayout: true, help: 'Added in sixteenths of the ratio. Spectrum sets it.' });
    O('dt2', 'Inharmonic (DT2)', 17, 'Frequency', { shift: 6, bits: 2, options: DT2.map((x, k) => [k, `${k} (x${x.toFixed(2)})`]), relayout: true, help: 'Not for a fixed frequency.' });
    O('dt1', 'Detune (DT1)', 1, 'Frequency', { shift: 4, bits: 3, options: opts(DETUNE), relayout: true, dynamic: (d) => (isFixed(d, i) ? { label: 'Range', options: opts(RANGES), help: now(d) } : { label: 'Detune (DT1)', options: opts(DETUNE) }) });
    O('wave', 'Wave', 33, 'Frequency', { shift: 4, bits: 3, options: seq(8, (k) => [k, `W${k + 1}`]), help: 'W1 is a sine.' });
    O('tl', 'Total Level', 5, 'Level', { bits: 7, min: 0, max: 127, help: 'Attenuation: 0 is the loudest, 127 silent.' });
    O('vel', 'Velocity', 29, 'Level', { options: seq(8, (k) => [k, k === 0 ? '0 (none)' : k === 7 ? '7 (most)' : String(k)]), help: 'Velocity to level.' });
    O('am', 'AM', 13, 'Level', { shift: 7, bits: 1, options: opts(['Off', 'On']), help: 'The LFO moves this operator\'s level (Amp Sens).' });
    O('ar', 'AR', 9, 'EG', { bits: 5, min: 0, max: 31, help: 'Attack rate.' });
    O('d1r', 'D1R', 13, 'EG', { bits: 5, min: 0, max: 31, help: 'First decay rate.' });
    O('sl', 'D1L', 21, 'EG', { shift: 4, bits: 4, min: 0, max: 15, help: 'First decay level: 0 is the loudest.' });
    O('d2r', 'D2R', 17, 'EG', { bits: 5, min: 0, max: 31, help: 'Second decay rate, while the key is held.' });
    O('rr', 'RR', 21, 'EG', { bits: 4, min: 0, max: 15, help: 'Release rate.' });
    O('low', 'Low keys', 25, 'Key scaling', { bits: 4, options: opts(LOW), help: 'The level at the lowest keys, in steps of Total Level; it changes from middle C down.' });
    O('high', 'High keys', 25, 'Key scaling', { shift: 4, bits: 4, options: opts(HIGH), help: 'The level at the highest keys, in steps of Total Level; it changes from middle C up. Late: most of it in the top octaves.' });
    O('krs', 'Rate Scaling', 9, 'Key scaling', { shift: 6, bits: 2, min: 0, max: 3, help: 'Faster envelopes on higher notes.' });
    O('up', 'Level per step up', 54, 'Brilliance and Decay', { bits: 4, min: 0, max: 15, help: 'How much louder this operator gets with each step of Brilliance over the preset\'s.' });
    O('down', 'Level per step down', 54, 'Brilliance and Decay', { shift: 4, bits: 4, min: 0, max: 15, help: 'How much softer with each step of Brilliance under the preset\'s.' });
    [['D1R', 0], ['D1L', 1], ['D2R', 2]].forEach(([t, k]) => {
      O(`row${k}`, `${t} table`, 61 + 3 * i + k - i, 'Brilliance and Decay', { shift: 4, bits: 4, min: 0, max: 15, help: `The row of the unit's decay table that Decay goes along for ${t}.` });
      O(`col${k}`, `${t} place`, 61 + 3 * i + k - i, 'Brilliance and Decay', { bits: 4, min: 0, max: 15, help: 'The place in the row for the preset\'s own Decay.' });
    });
  }
  P('unused', 'Not used', G.steps, 'fm', { offset: 80, min: 0, max: 0, hidden: true, readOnly: true });
  return ps;
}
export const PARAMS = params();
/** What a voice is, in a word: a factory voice's name, or the preset it was made from. */
export function voiceWord(d) {
  const k = FACTORY_HASH.indexOf(hashBytes(Uint8Array.from(d.subarray(0, 80))));
  return k >= 0 ? FACTORY[k] : `from ${PRESETS[d[49] - FIRST_PRESET] ?? 'a preset'}`;
}
export const slotText = (n) => (n < FIRST_PRESET ? two(n) : presetText(n));

// ------------------------------------------------------------------ translator: through the 4-operator voice of the DX family
const sc = (v, from, to) => clamp((v * to) / from, 0, to);
const crsOf = (mul, dt2) => CRS_STEP.indexOf(mul << 2 | dt2);
const SIZE = ACED_AT + ACED4;
function toVced(d) {
  const v = new Uint8Array(SIZE), carriers = ALGORITHMS4[d[0] & 7].carriers;
  for (const op of OPS) {
    const i = slotOf(op), t = opBase4(op), a = ACED_AT + acedBase4(op), dt = d[1 + i] >> 4 & 7, hi = d[25 + i] >> 4;
    v[t] = d[9 + i] & 31; v[t + 1] = d[13 + i] & 31; v[t + 2] = d[17 + i] & 31; v[t + 3] = Math.max(1, d[21 + i] & 15); v[t + 4] = 15 - (d[21 + i] >> 4);
    v[t + 5] = hi < 8 ? sc(hi, 7, 99) : 0; v[t + 6] = d[9 + i] >> 6; v[t + 8] = d[13 + i] >> 7; v[t + 9] = d[29 + i] & 7;
    v[t + 10] = tlToOut(Math.min(127, (d[5 + i] & 127) + (carriers.includes(op) ? d[51] : 0)));
    v[t + 11] = crsOf(d[1 + i] & 15, d[17 + i] >> 6); v[t + 12] = dt < 4 ? 3 + dt : 7 - dt;
    v[a + 2] = d[33 + i] & 15; v[a + 3] = d[33 + i] >> 4 & 7;
    if (isFixed(d, i)) { v[a] = 1; v[a + 1] = dt; v[t + 11] = (d[1 + i] & 15) << 2; v[t + 12] = 3; }
  }
  v[52] = d[0] & 7; v[53] = d[0] >> 3 & 7; v[54] = sc(d[39], 255, 99); v[55] = sc(Math.min(d[41], 100), 100, 99); v[56] = sc(d[37] & 127, 127, 99); v[57] = sc(d[38] & 127, 127, 99);
  v[59] = d[43] & 3; v[60] = d[40] >> 4 & 7; v[61] = d[40] & 3; v[62] = 24 + s8(d[78]); v[63] = d[77] >> 4 ? 1 : 0; v[64] = Math.min(12, d[76]); v[66] = 0; v[67] = 99; v[68] = 1; v[70] = d[77] & 1;
  for (let i = 0; i < 10; i++) v[77 + i] = 32;
  for (let i = 0; i < 6; i++) v[87 + i] = i < 3 ? 99 : 50;
  v[OPON4] = 15;
  return v;
}
function fromVced(v) {
  const d = initVoice();
  for (const op of OPS) {
    const i = slotOf(op), t = opBase4(op), a = ACED_AT + acedBase4(op), step = CRS_STEP[v[t + 11] & 63], det = v[t + 12] - 3;
    d[1 + i] = (det < 0 ? 4 - det : det) << 4 | step >> 2; d[5 + i] = outToTl(v[t + 10]); d[9 + i] = (v[t + 6] & 3) << 6 | v[t] & 31;
    d[13 + i] = (v[t + 8] & 1) << 7 | v[t + 1] & 31; d[17 + i] = (step & 3) << 6 | v[t + 2] & 31; d[21 + i] = 15 - (v[t + 4] & 15) << 4 | v[t + 3] & 15;
    d[25 + i] = sc(v[t + 5], 99, 7) << 4; d[29 + i] = v[t + 9] & 7; d[33 + i] = 0x80 | (v[a + 3] & 7) << 4 | v[a + 2] & 15;
    if (v[a]) { d[9 + i] |= 0x20; d[1 + i] = (v[a + 1] & 7) << 4 | v[t + 11] >> 2 & 15; }
  }
  d[0] = (v[53] & 7) << 3 | v[52] & 7; d[37] = sc(v[56], 99, 127); d[38] = sc(v[57], 99, 127); d[39] = sc(v[54], 99, 255); d[40] = (v[60] & 7) << 4 | v[61] & 3;
  d[41] = v[55] ? Math.max(1, v[55]) : 0; d[42] = v[55] ? 2 : 0; d[43] = v[59] & 3;
  d[78] = clamp((v[62] - 24) / 12, -1, 1) * 12 & 255; d[77] = (v[63] & 1) << 4 | v[70] & 1;
  const bend = BEND.reduce((b, x, k) => (Math.abs(x - v[64]) < Math.abs(BEND[b] - v[64]) ? k : b), 0), port = v[66] ? 7 - sc(99 - v[66], 99, 7) : 0;
  d[74] = bend << 4 | port; d[75] = PORTA[port]; d[76] = BEND[bend];
  return tidyVoice(d);
}
const FAMILY_KEY = 'dsr1000';
const TR = dx4Translator({ model: 'DSR-1000', init: () => toVced(initVoice()), aced: true, at: false, size: SIZE });
export function toCommon(d) {
  const c = TR.toCommon(toVced(d));
  return { ...c, extra: { ...c.extra, [FAMILY_KEY]: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
}
export function fromCommon(c, _base) {
  const own = c?.extra?.[FAMILY_KEY];
  if (own) { const r = emptyReport(); r.mapped.push('all 81 voice bytes (a DSR-1000 voice)'); return { data: tidyVoice(fromBase64(own)), report: r }; }
  const { data: v, report } = TR.fromCommon(c, null);
  if (c?.extra?.ops === 4 || c?.extra?.ops === 6) report.approximated.push('LFO speed, delay and depths in the DSR-1000\'s ranges', 'level scaling as one of its curves');
  if (OPS.some((op) => v[opBase4(op) + 7])) report.dropped.push('EG bias sensitivity');
  if (v[62] !== 24 && (v[62] - 24) % 12) report.approximated.push('transpose to the nearest octave');
  if (Math.abs(v[62] - 24) > 12) report.approximated.push('octave: -1 to +1');
  const data = fromVced(v);
  report.approximated.push('Brilliance, Attack 2, Decay and Release count from preset 40 from now on');
  return { data, report: tidyReport(report) };
}
