// The DW-6000: the 35 settings of a program, packed in 26 bytes, and the messages. From its own system program (840805) and the owner's
// manual, which has the names and the wave names; docs/devices/korg-dw6000.md. The system exclusive messages carry no MIDI channel.
//   F0 42 40 F7                 -> F0 42 30 04 F7          which model
//   F0 42 30 04 10 F7           -> 40 + 26 bytes           the sound being played; no message asks for a stored program
//   F0 42 30 04 40 (26) F7                                 into the edit buffer, no answer
//   F0 42 30 04 41 oo vv F7                                one packed byte, no answer
//   F0 42 30 04 11 pp F7        -> 21 done, 22 refused     writes the edit buffer into program pp
import { readParam, writeParam } from '../../core/model/memmap.js';

export const SIZE = 26, PROGRAMS = 64, MODEL = 0x04;
export const G = { osc1: 'OSC 1', osc2: 'OSC 2', noise: 'Noise', assign: 'Key Assign', vcf: 'VCF', chorus: 'Chorus', vcfEg: 'VCF EG', vcaEg: 'VCA EG', mg: 'MG', joy: 'Bend', porta: 'Portamento' };
export const WAVES = ['Brass & Strings', 'Violin', 'Acoustic Piano', 'Electric Piano', 'Synth-Bass', 'Saxophone', 'Clavi', 'Bell & Gong'];
const texts = (...t) => t.map((x, i) => [i, x]), to = (max) => ({ min: 0, max }), DEPTH = to(31);
const OCT = texts("16'", "8'", "4'"), WAVE = WAVES.map((w, i) => [i, `${i + 1} ${w}`]), SWITCH = { options: texts('Off', 'On'), control: 'switch' };
const EG = [['Attack'], ['Decay'], ['Break Point', 'The level the decay goes to.'], ['Slope', 'The time from the break point to the sustain level.'], ['Sustain'], ['Release']];
// [panel number, key, group, label, offset, shift, bits, more]
const eg = (e, group, ten, places) => EG.map(([label, help], k) => [ten + k, `${e}${'adbsur'[k]}`, group, label, places[k], 0, 5, { ...DEPTH, help }]);
const ROWS = [
  [11, 'oct1', G.osc1, 'Octave', 19, 5, 2, { options: OCT, control: 'list' }], [12, 'wave1', G.osc1, 'Waveform', 24, 3, 3, { options: WAVE }], [13, 'level1', G.osc1, 'Level', 2, 0, 5, DEPTH],
  [21, 'oct2', G.osc2, 'Octave', 20, 5, 2, { options: OCT, control: 'list' }], [22, 'wave2', G.osc2, 'Waveform', 24, 0, 3, { options: WAVE }], [23, 'level2', G.osc2, 'Level', 3, 0, 5, DEPTH],
  [24, 'interval', G.osc2, 'Interval', 25, 3, 3, { options: texts('1 Unison', '-3 Minor third', '3 Major third', '4 Fourth', '5 Fifth'), help: 'Above OSC 1.' }],
  [25, 'detune', G.osc2, 'Detune', 25, 0, 3, { ...to(6), help: '0, 1.6, 3.1, 4.7, 8.2, 14 or 25 cents up.' }],
  [26, 'noise', G.noise, 'Noise Level', 4, 0, 5, DEPTH],
  [31, 'cutoff', G.vcf, 'Cutoff', 5, 0, 6, to(63)], [32, 'reso', G.vcf, 'Resonance', 6, 0, 5, DEPTH], [33, 'track', G.vcf, 'Keyboard Track', 21, 5, 2, { options: texts('0 Off', '1 Half', '2 Full') }],
  [34, 'polarity', G.vcf, 'EG Polarity', 22, 5, 1, { options: texts('1 Up', '2 Down') }], [35, 'egInt', G.vcf, 'EG Intensity', 7, 0, 5, DEPTH],
  [36, 'chorus', G.chorus, 'Chorus', 23, 5, 1, SWITCH],
  ...eg('f', G.vcfEg, 41, [8, 9, 10, 11, 12, 13]), ...eg('a', G.vcaEg, 51, [14, 15, 16, 17, 18, 19]),
  [61, 'mgRate', G.mg, 'Frequency', 20, 0, 5, DEPTH], [62, 'mgDelay', G.mg, 'Delay', 21, 0, 5, DEPTH], [63, 'mgOsc', G.mg, 'OSC', 22, 0, 5, { ...DEPTH, help: 'Vibrato.' }], [64, 'mgVcf', G.mg, 'VCF', 23, 0, 5, DEPTH],
  [71, 'bendOsc', G.joy, 'OSC', 0, 0, 4, { ...to(12), help: 'Semitones.' }], [72, 'bendVcf', G.joy, 'VCF', 18, 5, 1, SWITCH], [73, 'porta', G.porta, 'Time', 1, 0, 5, { ...DEPTH, help: '0 is off.' }],
  [0, 'assign', G.assign, 'Mode', 0, 4, 2, { options: texts('Poly 1', 'Poly 2', 'Unison'), help: 'The three KEY ASSIGN buttons.' }],
];
export const PARAMS = ROWS.map(([panel, key, group, label, offset, shift, bits, more]) => ({
  key, group, label, offset, size: 1, shift, bits, panel, ...more, help: [more.help, panel ? `Panel: ${panel}.` : ''].filter(Boolean).join(' '),
}));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

/** Only values the panel can set, and nothing in the spare bits. */
export function tidy(bytes) {
  const d = new Uint8Array(SIZE);
  for (const p of PARAMS) { const v = readParam(bytes, p); writeParam(d, p, p.options ? (p.options.some(([x]) => x === v) ? v : 0) : Math.min(v, p.max)); }
  return d;
}
export function initProgram() {
  const d = new Uint8Array(SIZE);
  for (const [k, v] of Object.entries({ oct1: 1, level1: 31, oct2: 1, cutoff: 63, track: 1, fd: 16, fr: 8, ab: 31, au: 31, ar: 8, mgRate: 16, bendOsc: 2 })) writeParam(d, BY_KEY.get(k), v);
  return d;
}
export const sameSound = (a, b) => !!a && !!b && a.length === SIZE && b.length === SIZE && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------ messages
const msg = (...rest) => [0xf0, 0x42, 0x30, MODEL, ...rest, 0xf7];
export const M = {
  select: (ctx, n) => [0xc0 | ((ctx?.channel ?? 0) & 15), n & 63],
  request: () => msg(0x10),
  dump: (_ctx, d) => msg(0x40, ...tidy(d)),
  value: (_ctx, offset, v) => msg(0x41, offset, v),
  write: (_ctx, n) => { if (!(n >= 0 && n < PROGRAMS)) throw new Error('Programs are 11 to 88.'); return msg(0x11, n); },
};
export const isOurs = (b) => b[0] === 0xf0 && b[1] === 0x42 && b[2] === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const LENGTH = { 0x10: 6, 0x11: 7, 0x21: 6, 0x22: 6, 0x40: 32, 0x41: 8 };
/** What a message is, by its function and length; null for anything else. */
export const fnOf = (b) => (!b || !isOurs(b) ? null : b.length === 5 ? 0 : LENGTH[b[4]] === b.length ? b[4] : null);
export const isDump = (b) => fnOf(b) === 0x40 && b.slice(5, 31).every((v) => v < 0x80);
export const soundOf = (b) => tidy(b.slice(5, 31));
export const progName = (n) => `${(n >> 3) + 1}${(n & 7) + 1}`;
/** One value message in words: a packed byte holds up to two settings. */
export const valueWord = (offset, v) => {
  const d = new Uint8Array(SIZE); d[offset] = v;
  return PARAMS.filter((p) => p.offset === offset).map((p) => `${p.group} ${p.label} = ${readParam(d, p)}`).join(', ') || `value ${offset} = ${v}`;
};
