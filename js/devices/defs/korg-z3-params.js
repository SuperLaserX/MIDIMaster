// The Korg Z3 guitar synthesizer (1988): the settings of a sound and of a program, the packed memory formats and the messages. From its own
// system program (tools/korg/z3/board.mjs runs it) with the names of Korg's owner's manual; docs/devices/korg-z3.md. n = basic channel, always checked.
//   F0 42 3n 1D 10 F7      -> 40 + 89 bytes     the sound being played (string 1's); 41 pp v sets one of its settings, on all six strings
//               11 ss      -> 21                writes it into sound ss
//               19         -> 49 + 55 bytes     the program being played; 59 pp v sets one of its settings
//               0A pp      -> 21                writes it into program pp
//               0C         -> 5C + 8 bytes      the patch bank being played; 0F b writes it into bank b (0-7)
//               1C, 1D, 0D -> 4C, 4D, 5D        all 128 sounds, all 128 programs, all 8 patch banks; sent to the unit they go into its memory
// Loading is answered 23 (done), a message it does not take 26 ("Err" on the display), in every mode of the unit.
// The LFO Rate (0-255) takes two bytes in messages: bit 7, then bits 0-6. The two memories go as nibbles, the high one first.
import { programList } from '../generic/program-list.js';
import { CRS_STEP, ratio4Text } from './yamaha-dx4.js';

export const SOUND = 88, PROGRAM = 55, BANK = 8, SOUNDS = 128, PROGRAMS = 128, BANKS = 8, MODEL = 0x1d, NAME = 8, FAMILY = 'korg-z3';
const S_MEM = 50, P_MEM = 43;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), opts = (...t) => t.map((x, i) => [i, x]);
const OFF_ON = opts('Off', 'On'), LIST = { control: 'list' }, no = (v) => String(v + 1);

// ------------------------------------------------------------------ sound
/** The four operators in the order of the settings; dx: the number on Yamaha's charts of the same chip. M-1 has the feedback. */
export const OPS = [{ key: 'm1', name: 'M-1', dx: 4 }, { key: 'c1', name: 'C-1', dx: 3 }, { key: 'm2', name: 'M-2', dx: 2 }, { key: 'c2', name: 'C-2', dx: 1 }];
/** First setting of each group of four. */
export const AT = { wave: 16, mul: 20, fine: 24, dt1: 28, dt2: 32, tl: 36, ar: 40, d1r: 44, sl: 48, d2r: 52, rr: 56, ks: 60, ame: 64, shift: 68, rev: 72, rate: 76, vel: 80, kbd: 84 };
export const ALG = 8, FB = 9, LFO_WAVE = 10, LFO_RATE = 11, PMD = 12, PMS = 13, AMD = 14, AMS = 15;
export const DETUNE = ['0', '+1', '+2', '+3', '-0', '-1', '-2', '-3'], INHARMONIC = ['x1.00', 'x1.41', 'x1.57', 'x1.73'];
export const LFO_WAVES = ['Saw', 'Square', 'Triangle', 'Random'];
/** Yamaha's number (CRS) for a multiple and a detune 2. */
export const crsOf = (mul, dt2) => CRS_STEP.indexOf((mul << 2) | dt2);
export const ratioOf = (d, i) => ratio4Text(crsOf(d[AT.mul + i], d[AT.dt2 + i]), d[AT.fine + i]);

function soundParams() {
  const ps = [], P = (key, label, offset, max, group, section, extra) => ps.push({ key, label, offset, min: 0, max, group, section, ...extra }), V = 'sound';
  P('alg', 'Algorithm', ALG, 7, 'Algorithm', V, { options: upTo(8).map((i) => [i, no(i)]) });
  P('fb', 'Feedback', FB, 7, 'Algorithm', V, { help: 'M-1 into itself.' });
  P('lfw', 'Waveform', LFO_WAVE, 3, 'LFO', V, { options: opts(...LFO_WAVES) });
  P('lfs', 'Rate', LFO_RATE, 255, 'LFO', V);
  P('pmd', 'Pitch Depth', PMD, 127, 'LFO', V, { help: 'Pitch modulation depth (PMD).' });
  P('pms', 'Pitch Sens', PMS, 7, 'LFO', V, { options: opts('0', '±5 cents', '±10 cents', '±20 cents', '±50 cents', '±100 cents', '±400 cents', '±700 cents'), help: 'How far the Pitch Depth reaches (PMS). Not stored while the LFO reaches nothing.' });
  P('amd', 'Amp Depth', AMD, 127, 'LFO', V, { help: 'Amplitude modulation depth (AMD).' });
  P('ams', 'Amp Sens', AMS, 3, 'LFO', V, { options: opts('0', '23.9 dB', '47.8 dB', '95.6 dB'), help: 'How far the Amp Depth reaches (AMS), on operators with AMS Enable on. Not stored while the LFO reaches nothing.' });
  OPS.forEach((op, i) => {
    const O = (key, label, g, max, extra) => P(`${op.key}_${key}`, label, AT[key] + i, max, `${op.name} ${g}`, op.key, extra);
    const ratio = { relayout: true, dynamic: (d) => ({ help: `Frequency ratio with all three: ${ratioOf(d, i)}.` }) };
    O('wave', 'Waveform', 'Oscillator', 7, { options: upTo(8).map((w) => [w, `W${w + 1}`]) });
    O('mul', 'Multiple 1', 'Oscillator', 15, { options: upTo(16).map((m) => [m, m ? String(m) : '0.5']), ...ratio });
    O('fine', 'Multiple 2', 'Oscillator', 15, { ...LIST, ...ratio });
    O('dt2', 'Detune 2', 'Oscillator', 3, { options: opts(...INHARMONIC), ...ratio });
    O('dt1', 'Detune 1', 'Oscillator', 7, { options: opts(...DETUNE) });
    O('tl', 'Total Level', 'Level', 127, { help: 'Attenuation: 0 is the loudest, 127 silent.' });
    O('vel', 'Velocity', 'Level', 15, { help: 'How far soft playing lowers the level and hard playing raises it.' });
    O('kbd', 'Keyboard Track', 'Level', 15, { help: 'Softer on high notes, louder on low notes. Middle C stays as it is.' });
    O('ame', 'AMS Enable', 'Level', 1, { options: OFF_ON, help: 'The LFO reaches this level.' });
    O('ar', 'Attack', 'EG', 31, { help: 'A rate: 31 is the fastest.' });
    O('d1r', 'Decay 1', 'EG', 31, { help: 'A rate: 31 is the fastest.' });
    O('sl', 'Sustain Level', 'EG', 15, { help: 'Attenuation: 0 is the loudest.' });
    O('d2r', 'Decay 2', 'EG', 31, { help: 'A rate: 0 holds the level.' });
    O('rr', 'Release', 'EG', 15, { help: 'A rate: 15 is the fastest.' });
    O('ks', 'Key Scale', 'EG', 3, { ...LIST, help: 'Faster envelopes on high notes.' });
    O('shift', 'EG Shift', 'EG', 3, { options: opts('96 dB', '48 dB', '24 dB', '12 dB'), help: 'The range the envelope covers.' });
    O('rev', 'Reverb Level', 'Reverb', 1, { options: opts('0', '1') });
    O('rate', 'Reverb Rate', 'Reverb', 7, { help: 'The fading after the release.' });
  });
  return ps;
}
export const SOUND_PARAMS = soundParams();
export const SOUND_KEY = new Map(SOUND_PARAMS.map((p) => [p.key, p]));
const S_MAX = new Uint8Array(SOUND).fill(127); for (const p of SOUND_PARAMS) S_MAX[p.offset] = p.max;

const char = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME), char)).trimEnd();
export const withName = (d, name) => { const e = Uint8Array.from(d), s = String(name ?? '').padEnd(NAME); for (let i = 0; i < NAME; i++) e[i] = char(s.charCodeAt(i)); return e; };
/** Every value in its range, as the unit keeps it. */
export const tidySound = (d) => Uint8Array.from({ length: SOUND }, (_, i) => (i < NAME ? char(d[i]) : d[i] & S_MAX[i]));
/** The LFO reaches the pitch or the level: a depth and its sensitivity, both above 0. */
export const lfoHeard = (d) => (d[PMD] && d[PMS]) || (d[AMD] && d[AMS]);
/** A sound as the unit keeps it when it comes as the sound being played (its chip has one LFO for all strings): both sensitivities go to 0
 *  while the LFO reaches nothing, except in its mono mode. */
export const kept = (d) => { const e = tidySound(d); if (!lfoHeard(e)) e[PMS] = e[AMS] = 0; return e; };
/** One operator pair, C-1 alone heard. */
export function initSound() {
  const d = new Uint8Array(SOUND); d.set([4, 0, 2, 160, 0, 3, 0, 0], ALG);
  for (let i = 0; i < 4; i++) { d[AT.mul + i] = 1; d[AT.tl + i] = i === 1 ? 10 : 127; d[AT.ar + i] = 31; d[AT.rr + i] = 9; d[AT.ks + i] = 1; d[AT.vel + i] = i % 2 ? 6 : 0; }
  return withName(d, 'Init');
}

// the 50 bytes in the memory: the groups of four go M-1, M-2, C-1, C-2 there
const MEM_OP = [0, 2, 1, 3];
export function packSound(d) {
  const m = new Uint8Array(S_MEM); m.set(d.subarray(0, NAME)); m.set([d[LFO_RATE], 0x80 | d[PMD], d[AMD], d[LFO_WAVE], (d[FB] << 3) | d[ALG], (d[PMS] << 4) | d[AMS]], NAME);
  MEM_OP.forEach((i, k) => {
    const g = (key) => d[AT[key] + i], put = (at, v) => { m[at + k] = v; };
    put(14, (g('dt1') << 4) | g('mul')); put(18, 0x80 | (g('wave') << 4) | g('fine')); put(22, g('tl')); put(26, (g('ks') << 6) | g('ar')); put(30, (g('ame') << 7) | g('d1r')); put(34, (g('dt2') << 6) | g('d2r'));
    put(38, (g('shift') << 6) | 0x20 | (g('rev') << 3) | g('rate')); put(42, (g('sl') << 4) | g('rr')); put(46, (g('vel') << 4) | g('kbd'));
  });
  return m;
}
export function unpackSound(m) {
  const d = new Uint8Array(SOUND); d.set(m.subarray(0, NAME)); d.set([m[12] & 7, (m[12] >> 3) & 7, m[11] & 3, m[8], m[9] & 127, (m[13] >> 4) & 7, m[10] & 127, m[13] & 3], ALG);
  MEM_OP.forEach((i, k) => {
    const v = (at) => m[at + k], set = (o) => { for (const [key, x] of Object.entries(o)) d[AT[key] + i] = x; };
    set({ dt1: (v(14) >> 4) & 7, mul: v(14) & 15, wave: (v(18) >> 4) & 7, fine: v(18) & 15, tl: v(22) & 127, ks: v(26) >> 6, ar: v(26) & 31, ame: v(30) >> 7, d1r: v(30) & 31, dt2: v(34) >> 6, d2r: v(34) & 31,
      shift: v(38) >> 6, rev: (v(38) >> 3) & 1, rate: v(38) & 7, sl: v(42) >> 4, rr: v(42) & 15, vel: v(46) >> 4, kbd: v(46) & 15 });
  });
  return tidySound(d);
}

// ------------------------------------------------------------------ program
export const STRINGS = 6;
/** First setting of each group of six. */
export const PAT = { reverb: 0, hold: 1, channel: 7, change: 13, sound: 19, curve: 25, bend: 31, transpose: 37, sens: 43, level: 49 };
export const LAST_CHANNEL = PAT.channel + STRINGS - 1;
const P_MAX = new Uint8Array(PROGRAM);
function programParams() {
  const ps = [], P = (key, label, offset, max, group, section, extra) => { ps.push({ key, label, offset, min: 0, max, group, section, ...extra }); P_MAX[offset] = max; };
  P('reverb', 'Reverb', PAT.reverb, 1, 'Reverb', 'common', { options: OFF_ON });
  for (let i = 0; i < STRINGS; i++) {
    const N = (key, label, g, max, extra) => P(`s${i + 1}_${key}`, label, PAT[key] + i, max, `String ${i + 1}${g}`, `s${i}`, extra);
    N('sound', 'Sound', '', 127, { ...programList({ object: 'sound', count: SOUNDS, label: no }), help: 'Selecting a sound loads it: edits of the sound that are not stored are lost.' });
    N('level', 'Timbre Output Level', '', 15);
    N('transpose', 'Transpose', '', 24, { min: -12, max: 12, bias: 12, format: (v) => (v > 0 ? `+${v}` : String(v)), help: 'Semitones.' });
    N('hold', 'Hold', '', 1, { options: OFF_ON, help: 'The string keeps sounding while the hold pedal is down.' });
    N('sens', 'Note On Sensitivity', ' Playing', 7, { options: upTo(8).map((v) => [v, no(v)]) });
    N('curve', 'Velocity Curve', ' Playing', 7, { options: upTo(8).map((v) => [v, no(v)]) });
    N('bend', 'Bend Range', ' Playing', 12, { options: upTo(13).map((v) => [v, v ? String(v) : 'Chromatic']), help: 'Chromatic: bends play in semitone steps.' });
    N('channel', 'MIDI Channel', ' MIDI', 16, { options: upTo(17).map((v) => [v, v ? String(v) : 'Off']) });
    N('change', 'Program Change Request', ' MIDI', 127, { options: upTo(128).map((v) => [v, no(v)]), help: 'The program change the string sends when this program is selected.' });
  }
  return ps;
}
export const PROGRAM_PARAMS = programParams();
/** The highest byte of a setting. */
export const topOf = (p) => p.max + (p.bias || 0);
export const PROGRAM_KEY = new Map(PROGRAM_PARAMS.map((p) => [p.key, p]));
export const tidyProgram = (d) => Uint8Array.from({ length: PROGRAM }, (_, i) => Math.min(d[i] ?? 0, P_MAX[i]));
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (let i = 0; i < STRINGS; i++) { d[PAT.channel + i] = i + 1; d[PAT.curve + i] = 2; d[PAT.bend + i] = 1; d[PAT.transpose + i] = 12; d[PAT.sens + i] = 7; d[PAT.level + i] = 15; }
  return d;
}
export function packProgram(d) {
  const m = new Uint8Array(P_MEM); m[0] = d[PAT.reverb] << 6;
  for (let i = 0; i < STRINGS; i++) {
    m[0] |= d[PAT.hold + i] << i; m[1 + i] = d[PAT.channel + i] ? d[PAT.channel + i] - 1 : 0xff; m[7 + i] = d[PAT.change + i]; m[13 + i] = d[PAT.sound + i]; m[19 + i] = (d[PAT.curve + i] << 4) | d[PAT.bend + i];
    m[25 + i] = (d[PAT.transpose + i] - 12) & 255; m[31 + i] = d[PAT.sens + i]; m[37 + i] = d[PAT.level + i];
  }
  return m;
}
export function unpackProgram(m) {
  const d = new Uint8Array(PROGRAM); d[PAT.reverb] = (m[0] >> 6) & 1;
  for (let i = 0; i < STRINGS; i++) {
    d[PAT.hold + i] = (m[0] >> i) & 1; d[PAT.channel + i] = m[1 + i] < 16 ? m[1 + i] + 1 : 0; d[PAT.change + i] = m[7 + i]; d[PAT.sound + i] = m[13 + i]; d[PAT.curve + i] = (m[19 + i] >> 4) & 7; d[PAT.bend + i] = m[19 + i] & 15;
    d[PAT.transpose + i] = Math.max(0, ((m[25 + i] << 24) >> 24) + 12); d[PAT.sens + i] = m[31 + i]; d[PAT.level + i] = m[37 + i];
  }
  return tidyProgram(d);
}
/** What a program is, in a list: the unit keeps no names for programs, so the sounds of its strings. */
export function programWord(d, names) {
  const word = (v) => names?.get?.(`0:${v}`)?.trim() || `Sound ${v + 1}`, runs = [];
  for (let i = 0; i < STRINGS; i++) { const v = d[PAT.sound + i], last = runs.at(-1); if (last?.v === v) last.to = i; else runs.push({ v, from: i, to: i }); }
  if (runs.length === 1) return word(runs[0].v);
  return runs.map((r) => `${r.from === r.to ? r.from + 1 : `${r.from + 1}-${r.to + 1}`} ${word(r.v)}`).join(' | ');
}

// ------------------------------------------------------------------ patch bank
export const BANK_PARAMS = upTo(BANK).map((i) => ({ key: `patch${i + 1}`, label: `Program (Patch ${i + 1})`, offset: i, min: 0, max: 127, group: 'Patches', section: 'bank', ...programList({ object: 'program', count: PROGRAMS, label: no }) }));
export const bankWord = (d) => Array.from(d, no).join(' ');

// ------------------------------------------------------------------ messages
const u8 = (d) => Array.from(d), head = (ctx, ...b) => [0xf0, 0x42, 0x30 | ((ctx?.channel ?? 0) & 15), MODEL, ...b, 0xf7];
const nibbles = (list, pack) => list.flatMap((d) => u8(pack(d)).flatMap((b) => [b >> 4, b & 15]));
const slot = (v, n) => { if (!Number.isInteger(v) || v < 0 || v >= n) throw new Error('No such memory'); return v; };
const only = (list, n) => { if (list.length !== n) throw new Error(`Needs ${n}`); return list; };
export const M = {
  requestSound: (ctx) => head(ctx, 0x10), requestProgram: (ctx) => head(ctx, 0x19), requestBank: (ctx) => head(ctx, 0x0c),
  requestSounds: (ctx) => head(ctx, 0x1c), requestPrograms: (ctx) => head(ctx, 0x1d), requestBanks: (ctx) => head(ctx, 0x0d),
  sound: (ctx, d) => head(ctx, 0x40, ...d.slice(0, LFO_RATE), d[LFO_RATE] >> 7, d[LFO_RATE] & 127, ...d.slice(LFO_RATE + 1, SOUND)),
  soundValue: (ctx, no_, v) => head(ctx, 0x41, no_, ...(no_ === LFO_RATE ? [v >> 7, v & 127] : [v & 127])),
  writeSound: (ctx, n) => head(ctx, 0x11, slot(n, SOUNDS)),
  program: (ctx, d) => head(ctx, 0x49, ...d.slice(0, PROGRAM)), programValue: (ctx, no_, v) => head(ctx, 0x59, no_, v & 127), writeProgram: (ctx, n) => head(ctx, 0x0a, slot(n, PROGRAMS)),
  bank: (ctx, d) => head(ctx, 0x5c, ...d.slice(0, BANK)), writeBank: (ctx, b) => head(ctx, 0x0f, slot(b, BANKS)),
  sounds: (ctx, list) => head(ctx, 0x4c, ...nibbles(only(list, SOUNDS), packSound)), programs: (ctx, list) => head(ctx, 0x4d, ...nibbles(only(list, PROGRAMS), packProgram)), banks: (ctx, list) => head(ctx, 0x5d, ...only(list, BANKS).flatMap(u8)),
  select: (ctx, n) => [0xc0 | ((ctx?.channel ?? 0) & 15), n & 127],
};
const LENGTH = { 0x10: 6, 0x19: 6, 0x0c: 6, 0x1c: 6, 0x1d: 6, 0x0d: 6, 0x21: 6, 0x22: 6, 0x23: 6, 0x24: 6, 0x26: 6, 0x11: 7, 0x0a: 7, 0x0f: 7, 0x59: 8, 0x40: 6 + SOUND + 1, 0x49: 6 + PROGRAM, 0x5c: 6 + BANK, 0x4c: 6 + 2 * S_MEM * SOUNDS, 0x4d: 6 + 2 * P_MEM * PROGRAMS, 0x5d: 6 + BANK * BANKS };
export const isOurs = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
/** The function of a whole message of this unit, null for anything else. */
export const fnOf = (b) => (isOurs(b) && b.length === (b[4] === 0x41 ? (b[5] === LFO_RATE ? 9 : 8) : LENGTH[b[4]]) && b.subarray(4, -1).every((x) => x < 128) ? b[4] : null);
export const is = (...fns) => (raw) => fns.includes(fnOf(raw));
export const soundOf = (b) => tidySound(Uint8Array.from([...b.subarray(5, 5 + LFO_RATE), ((b[5 + LFO_RATE] & 1) << 7) | b[6 + LFO_RATE], ...b.subarray(7 + LFO_RATE, -1)]));
export const programOf = (b) => tidyProgram(b.subarray(5, -1));
export const bankOf = (b) => Uint8Array.from(b.subarray(5, 5 + BANK));
const records = (b, size, n, unpack) => upTo(n).map((k) => unpack(Uint8Array.from({ length: size }, (_, i) => { const at = 5 + 2 * (k * size + i); return ((b[at] & 15) << 4) | (b[at + 1] & 15); })));
export const soundsOf = (b) => records(b, S_MEM, SOUNDS, unpackSound), programsOf = (b) => records(b, P_MEM, PROGRAMS, unpackProgram);
export const banksOf = (b) => upTo(BANKS).map((k) => Uint8Array.from(b.subarray(5 + BANK * k, 5 + BANK * (k + 1))));
