// The DW-8000 and EX-8000: the 51 values of a program in the order of the dump, and the messages. From their own system programs
// (1.3, 1.2, 0.7; EX 850905), which hold the same tables; docs/devices/korg-dw8000.md.
//   F0 42 4c F7                 -> F0 42 3c 03 F7          which model (03 for both)
//   F0 42 3c 03 10 F7           -> 40 + 51 values          the sound being played; no message asks for a stored program
//   F0 42 3c 03 40 (51) F7                                 into the edit buffer, no answer
//   F0 42 3c 03 41 oo vv F7                                one value, not checked by the unit, no answer
//   F0 42 3c 03 11 pp F7        -> 21 done, 22 refused     writes the edit buffer into program pp; pp above 63 is NOT checked by
//                                                          the unit and would land in other memory: never made here
export const SIZE = 51, PROGRAMS = 64, MODEL = 0x03;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const G = {
  osc1: 'OSC 1', bend: 'Auto Bend', osc2: 'OSC 2', noise: 'Noise', assign: 'Key Assign', vcf: 'VCF', vcfEg: 'VCF EG', vcaEg: 'VCA EG',
  mg: 'MG', joy: 'Pitch Bend', delay: 'Digital Delay', touch: 'After Touch', shown: 'Display',
};
/** A value's number on the panel: its place in the unit's own table, counted in eights from 11. */
const panel = (index) => `${(index >> 3) + 1}${(index & 7) + 1}`;
const texts = (...t) => t.map((x, i) => [i, x]);
const OCT = texts("16'", "8'", "4'");
/** By their sound content: the wave memory's spectra. The others have no name the unit gives them. */
const NAMED = { 0: 'sawtooth', 1: 'square', 15: 'sine' };
const WAVE = upTo(16).map((v) => [v, `${v + 1}${NAMED[v] ? ` ${NAMED[v]}` : ''}`]);
const to = (max) => ({ min: 0, max });
const DEPTH = to(31);
const WAVE_HELP = 'The number is the one on the panel.';
const eg = (e, group, at) => ['Attack', 'Decay', 'Break Point', 'Slope', 'Sustain', 'Release'].map((label, k) => [at + k, `${e}${'adbsur'[k]}`, group, label, { ...DEPTH, ...(k === 2 ? { help: 'The level the decay goes to.' } : k === 3 ? { help: 'The time from the break point to the sustain level.' } : {}) }])
  .concat([[at + 6, `${e}v`, group, 'Velocity', { ...to(7), help: 'How much playing harder adds.' }]]);
const ROWS = [
  [0x00, 'oct1', G.osc1, 'Octave', { options: OCT, control: 'list' }], [0x01, 'wave1', G.osc1, 'Waveform', { options: WAVE, help: WAVE_HELP }], [0x02, 'level1', G.osc1, 'Level', DEPTH],
  [0x03, 'abSelect', G.bend, 'Select', { options: texts('Off', 'OSC 1', 'OSC 2', 'Both'), help: 'The oscillators that slide into their pitch.' }],
  [0x04, 'abMode', G.bend, 'Mode', { options: texts('1 Up', '2 Down') }], [0x05, 'abTime', G.bend, 'Time', DEPTH], [0x06, 'abInt', G.bend, 'Intensity', DEPTH],
  [0x08, 'oct2', G.osc2, 'Octave', { options: OCT, control: 'list' }], [0x09, 'wave2', G.osc2, 'Waveform', { options: WAVE, help: WAVE_HELP }], [0x0a, 'level2', G.osc2, 'Level', DEPTH],
  [0x0b, 'interval', G.osc2, 'Interval', { options: texts('1 Unison', '-3 Minor third', '3 Major third', '4 Fourth', '5 Fifth'), help: 'Above OSC 1.' }],
  [0x0c, 'detune', G.osc2, 'Detune', { ...to(6), help: '0, 1.6, 4.7, 7.8, 12.5, 15.6 or 25 cents up.' }],
  [0x0d, 'noise', G.noise, 'Noise Level', DEPTH],
  [0x0e, 'assign', G.assign, 'Mode', { options: texts('Poly 1', 'Poly 2', 'Unison 1', 'Unison 2'), help: 'The four KEY ASSIGN buttons.' }],
  [0x0f, 'shown', G.shown, 'Parameter shown', {}],
  [0x10, 'cutoff', G.vcf, 'Cutoff', to(63)], [0x11, 'reso', G.vcf, 'Resonance', DEPTH],
  [0x12, 'track', G.vcf, 'Keyboard Track', { options: texts('0 Off', '1 Quarter', '2 Half', '3 Full') }],
  [0x13, 'polarity', G.vcf, 'EG Polarity', { options: texts('1 Up', '2 Down') }], [0x14, 'egInt', G.vcf, 'EG Intensity', DEPTH],
  ...eg('f', G.vcfEg, 0x18), ...eg('a', G.vcaEg, 0x20),
  [0x28, 'mgWave', G.mg, 'Waveform', { options: texts('Triangle', 'Saw down', 'Saw up', 'Square'), help: 'The modulation generator, an LFO.' }],
  [0x29, 'mgRate', G.mg, 'Frequency', DEPTH], [0x2a, 'mgDelay', G.mg, 'Delay', DEPTH], [0x2b, 'mgOsc', G.mg, 'OSC', { ...DEPTH, help: 'Vibrato.' }], [0x2c, 'mgVcf', G.mg, 'VCF', DEPTH],
  [0x2d, 'bendOsc', G.joy, 'OSC', { ...to(12), help: 'Semitones.' }], [0x2e, 'bendVcf', G.joy, 'VCF', { options: texts('Off', 'On'), control: 'switch' }],
  [0x30, 'dTime', G.delay, 'Time', to(7)], [0x31, 'dFactor', G.delay, 'Factor', { ...to(15), help: 'The fine step of the time.' }], [0x32, 'dFeedback', G.delay, 'Feedback', to(15)],
  [0x33, 'dRate', G.delay, 'Mod Frequency', DEPTH], [0x34, 'dInt', G.delay, 'Mod Intensity', DEPTH], [0x35, 'dLevel', G.delay, 'Effect Level', to(15)],
  [0x36, 'porta', G.assign, 'Portamento', { ...DEPTH, help: '0 is off.' }],
  [0x38, 'atOsc', G.touch, 'OSC MG', { ...to(3), help: 'Vibrato.' }], [0x39, 'atVcf', G.touch, 'VCF', to(3)], [0x3a, 'atVca', G.touch, 'VCA', to(3)],
];
const SHOWN = [...ROWS.filter(([i]) => i !== 0x0f).map(([i, , group, label]) => [i, `${panel(i)} ${group} ${label}`]), [0x3b, '84 MIDI channel'], [0x3c, '85 MIDI enable'], [0x3d, '86 MIDI omni'], [0x3e, '87 Arpeggio clock']];
export const PARAMS = ROWS.map(([index, key, group, label, more], offset) => ({
  key, group, label, offset, size: 1, index, ...more,
  ...(key === 'shown' ? { options: SHOWN, generator: false, help: 'The parameter the display opens with. Not part of the sound.' } : { help: `${more.help ? `${more.help} ` : ''}Panel: ${panel(index)}.` }),
}));
/** The EX-8000's 87 and 88 are its key window, and it sends 0 when the display opens with them. */
export const EX_PARAMS = PARAMS.map((p) => (p.key === 'shown' ? { ...p, options: SHOWN.filter(([v]) => v !== 0x3e) } : p));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
const SHOWN_AT = BY_KEY.get('shown').offset;

const allowed = PARAMS.map((p) => new Set(p.options ? p.options.map(([v]) => v) : upTo(p.max + 1)));
/** The 51 values, each one the unit's own panel can set: it checks nothing it is sent. */
export function tidy(bytes) {
  return Uint8Array.from(PARAMS, (p, i) => { const v = bytes[i] & 0x3f; return allowed[i].has(v) ? v : p.options ? 0 : p.max; });
}
export function initProgram() {
  const d = new Uint8Array(SIZE), put = (o) => { for (const [k, v] of Object.entries(o)) d[BY_KEY.get(k).offset] = v; };
  put({ oct1: 1, level1: 31, oct2: 1, cutoff: 63, track: 2, fa: 0, fd: 16, fb: 0, fs: 0, fu: 0, fr: 8, ad: 0, ab: 31, as: 0, au: 31, ar: 8, mgRate: 16, bendOsc: 2, shown: 0 });
  return d;
}
/** Equal sounds: the parameter on the display does not count (the EX-8000 sends 0 when it shows one of its own settings). */
export const sameSound = (a, b) => !!a && !!b && a.length === SIZE && b.length === SIZE && a.every((v, i) => i === SHOWN_AT || v === b[i]);

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const msg = (ctx, ...rest) => [0xf0, 0x42, 0x30 | chOf(ctx), MODEL, ...rest, 0xf7];
export const M = {
  select: (ctx, n) => [0xc0 | chOf(ctx), n & 63],
  request: (ctx) => msg(ctx, 0x10),
  dump: (ctx, d) => msg(ctx, 0x40, ...tidy(d)),
  value: (ctx, offset, v) => msg(ctx, 0x41, offset, v),
  write: (ctx, n) => { if (!(n >= 0 && n < PROGRAMS)) throw new Error('Programs are 11 to 88.'); return msg(ctx, 0x11, n); },
};
export const isOurs = (b) => b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
const LENGTH = { 0x10: 6, 0x11: 7, 0x21: 6, 0x22: 6, 0x40: 57, 0x41: 8 };
/** What a message is, by its function and length; null for anything else. */
export const fnOf = (b) => (!b || !isOurs(b) ? null : b.length === 5 ? 0 : LENGTH[b[4]] === b.length ? b[4] : null);
export const isDump = (b) => fnOf(b) === 0x40 && b.slice(5, 56).every((v) => v < 0x80);
export const soundOf = (b) => tidy(b.slice(5, 56));
export const progName = (n) => panel(n);
export const valueWord = (offset, v) => `${PARAMS[offset] ? `${PARAMS[offset].group} ${PARAMS[offset].label}` : `value ${offset}`} = ${v}`;
