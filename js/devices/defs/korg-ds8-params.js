// The DS-8: the 74 settings of a program, a combination, the packed memory formats and the messages. From its own system program
// (870214) and the service manual, which has the names; docs/devices/korg-ds8.md. n = MIDI channel, always checked.
//   F0 42 4n F7            -> F0 42 3n 13 F7   which model
//   F0 42 3n 13 10 F7      -> 40 + 84 bytes    the sound being played (Program mode and keyboard mode Single only)
//               41 pp ll hh -> 23              one setting, value ll + 128 hh (Voice Parameter mode only)
//               11 pp      -> 21 done, 22 no   writes the sound being played into program pp (0-99)
//               19         -> 49 + 49 bytes    the combination being played (Combination mode only); 1A p writes it (0-9)
//               1C, 1D     -> 4C, 4D           all programs, all combinations, as they are in the memory (any mode)
//               12, 1B     -> 42 m, 4B k       which mode, which keyboard mode; 4E m, 4A k set them
// Data goes seven bytes in eight, the top bits first. Loading is answered 23 (done) or 24 (refused). A message sent in the wrong mode
// stays pending in the unit, which then refuses everything (24) until a message it does not know clears it: M.clear.
import { readParam, writeParam, paramRange } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';

export const SIZE = 84, PACKED = 66, PROGRAMS = 100, COMBIS = 10, NAME = 0x38, FX = 0x47, FAMILY = 'korg-ds8';
export const G = {
  pitch: 'Pitch', pitchEg: 'Pitch EG', wave1: 'Waveform 1', wave2: 'Waveform 2', teg1: 'Timbre EG 1', teg2: 'Timbre EG 2', aeg1: 'Ampl. EG 1', aeg2: 'Ampl. EG 2', mg: 'Modulation Generator',
  porta: 'Portamento', joy: 'Joystick', vel: 'Velocity', touch: 'Aftertouch', assign: 'Assign Mode', fx: 'Multi Effect',
};
export const texts = (...t) => t.map((x, i) => [i, x]), to = (max) => ({ min: 0, max }), LIST = { control: 'list' };
const ONOFF = { options: texts('Off', 'On'), control: 'switch' }, OSCS = { options: texts('Off', 'OSC 1', 'OSC 2', 'OSC 1+2') };
const PITCH = { options: texts('0.5', ...Array.from({ length: 15 }, (_, i) => String(i + 1))), ...LIST, help: 'Harmonic number: 1 is the note played, 2 an octave above, 0.5 an octave below.' };
const LEVEL63 = { bits: 7, bias: 63, min: -63, max: 63 };
const SPECTRUM = { bias: -1, min: 1, max: 8, help: 'Which harmonics are strong: higher is thinner and brighter.' }, RING = { ...to(3), help: 'Makes the waveform clangorous.' };

// ------------------------------------------------------------------ multi effect
export const FX_MODES = ['Manual Delay', 'Long Delay', 'Short Delay', 'Doubling', 'Flanger', 'Chorus'];
/** The values the unit sets itself when a mode is chosen: Time / Manual, Feedback, Speed, Depth, Level. */
export const FX_START = [[32, 15, 16, 16, 15], [111, 28, 0, 0, 14], [49, 15, 0, 0, 14], [34, 15, 0, 0, 14], [6, 29, 15, 31, 14], [24, 15, 18, 26, 14]];
/** For each mode, the highest value of its settings; undefined: it has no such setting. */
export const FX_MAX = [[127, 30, 31, 31, 15], [122, 30, , , 15], [69, 30, , , 15], [49, , , , 15], [15, 30, 24, 31, 15], [45, , 29, 31, 15]];
const span = (a, b, step) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
export const FX_TIMES = [0.04, 0.12, 0.28, 0.36, 0.52, 0.76, ...span(1, 9.5, 0.5), ...span(10, 30, 1), ...span(32, 52, 2), ...[55, 60, 65, 70, 75, 80, 85, 90, 95].flatMap((t) => [t, t + (t % 10 ? 3 : 2)]),
  ...span(100, 150, 5), ...span(160, 400, 10), 420, 450, 480, 500, 520, 550, 580, 600, 620, 650, 680, 700, 720, 750, 780, 800, 820, 850];
const fxMode = (d) => Math.min(5, d[FX]);
/** A setting of the effect: its place in the mode chosen, its name there. */
const fx = (i, label, names = {}, more = {}) => [120 + i + 1, `fx${label.replace(/\W/g, '')}`, G.fx, label, FX + 1 + i, 7, {
  ...to(Math.max(...FX_MAX.map((m) => m[i] ?? 0))), ...more,
  dynamic: (d) => { const m = fxMode(d), max = FX_MAX[m][i]; return max === undefined ? { hidden: true } : { label: names[m] ?? label, max: max - (more.bias || 0) }; },
}];

// ------------------------------------------------------------------ program: [number in message 41, key, group, label, offset, bits, more]
const ROWS = [
  [0, 'pitch1', G.pitch, 'OSC 1', 0, 4, PITCH], [1, 'pitch2', G.pitch, 'OSC 2', 1, 4, PITCH], [2, 'detune', G.pitch, 'Detune', 2, 2, to(3)],
  [8, 'pStart', G.pitchEg, 'Start Level', 3, 7, LEVEL63], [9, 'pA', G.pitchEg, 'Attack', 4, 6, to(63)], [10, 'pAL', G.pitchEg, 'Attack Level', 5, 7, LEVEL63],
  [11, 'pD', G.pitchEg, 'Decay', 6, 6, to(63)], [12, 'pR', G.pitchEg, 'Release', 7, 6, to(63)], [13, 'pRL', G.pitchEg, 'Release Level', 8, 7, LEVEL63],
  ...[1, 2].flatMap((n) => { const o = n === 1 ? 9 : 14, m = n === 1 ? 16 : 24, g = G[`wave${n}`]; return [
    [m, `type${n}`, g, 'Type', o, 2, { options: n === 1 ? texts('1', '2', '3', '4') : texts('1', '2', 'XMOD'), help: n === 1 ? '3 and 4 are 1 and 2 with feedback, so richer.' : 'XMOD: OSC 1 modulates OSC 2.' }],
    [m + 1, `spectrum${n}`, g, 'Spectrum', o + 1, 3, SPECTRUM], [m + 2, `ring${n}`, g, 'Ring', o + 2, 2, RING], [m + 3, `limit${n}`, g, 'Limit', o + 3, 1, ONOFF], [m + 4, `wTrack${n}`, g, 'Keyboard Track', o + 4, 2, to(3)],
  ]; }),
  ...[1, 2].flatMap((n) => { const o = n === 1 ? 0x13 : 0x1a, m = 24 + 8 * n, g = G[`teg${n}`], e = `t${n}`; return [
    [m, `timbre${n}`, g, 'Timbre', o, 7, { ...to(99), help: 'Brightness: how much the waveform differs from a sine.' }], [m + 1, `${e}Int`, g, 'EG Intensity', o + 1, 4, to(15)], ...['A Attack 31', 'D Decay 31', 'S Sustain 15', 'R Release 15'].map((x, i) => { const [k, l, max] = x.split(' '); return [m + 2 + i, e + k, g, l, o + 2 + i, max > 15 ? 5 : 4, to(+max)]; }),
    [m + 6, `${e}Track`, g, 'Keyboard Track', o + 6, 2, to(3)],
  ]; }),
  ...[1, 2].flatMap((n) => { const o = n === 1 ? 0x21 : 0x27, m = 40 + 8 * n, g = G[`aeg${n}`], e = `a${n}`; return [
    [m, `level${n}`, g, 'Level', o, 6, to(63)], ...['A Attack 31', 'D Decay 31', 'S Sustain 15', 'R Release 15'].map((x, i) => { const [k, l, max] = x.split(' '); return [m + 1 + i, e + k, g, l, o + 1 + i, max > 15 ? 5 : 4, to(+max)]; }),
    [m + 5, `${e}Track`, g, 'Keyboard Track', o + 5, 2, to(3)],
  ]; }),
  [64, 'mgWave', G.mg, 'Waveform', 0x42, 2, { options: texts('Triangle', 'Sawtooth', 'Square', 'Sample & Hold') }], [65, 'mgRate', G.mg, 'Frequency', 0x43, 6, to(63)], [66, 'mgDelay', G.mg, 'Delay Time', 0x44, 5, to(31)],
  [67, 'mgPitch', G.mg, 'Pitch Intensity', 0x45, 6, to(63)], [68, 'mgTA', G.mg, 'Timbre/Ampl. Intensity', 0x46, 6, to(63)], [69, 'mgTimbre', G.mg, 'Timbre Select', 0x2d, 2, OSCS], [70, 'mgAmp', G.mg, 'Ampl. Select', 0x2e, 2, OSCS],
  [72, 'portaMode', G.porta, 'Mode', 0x2f, 1, { options: texts('1', '2') }], [73, 'portaTime', G.porta, 'Time', 0x30, 6, to(63)],
  [80, 'bendPitch', G.joy, 'Bend Pitch', 0x4d, 4, { ...to(12), help: 'Semitones.' }], [81, 'bendTimbre', G.joy, 'Bend Timbre', 0x4e, 2, to(3)], [82, 'modSpeed', G.joy, 'Modulation Speed', 0x4f, 2, to(3)],
  ...[['t1', 'OSC 1 Timbre EG'], ['t2', 'OSC 2 Timbre EG'], ['a1', 'OSC 1 Ampl. EG'], ['a2', 'OSC 2 Ampl. EG']].map(([k, l], i) => [88 + i, `${k}Vel`, G.vel, l, 0x31 + i, 3, to(7)]),
  ...[['atPitch', 'Pitch MG'], ['atTimbre', 'Timbre'], ['atLevel1', 'OSC 1 Ampl. Level'], ['atLevel2', 'OSC 2 Ampl. Level']].map(([k, l], i) => [96 + i, k, G.touch, l, 0x50 + i, 2, to(3)]),
  [104, 'assign', G.assign, 'Mode', 0x35, 1, { options: texts('Poly', 'Unison') }], [105, 'trigger', G.assign, 'Trigger', 0x36, 1, { options: texts('Multi', 'Single'), help: 'For Unison only.' }], [106, 'uniDetune', G.assign, 'Detune', 0x37, 2, { ...to(3), help: 'For Unison only.' }],
  // another mode brings its own values, in the unit and here
  [120, 'fxMode', G.fx, 'Mode', FX, 3, { options: texts(...FX_MODES), relayout: true, help: 'Another mode starts with its own values.', get: (d) => fxMode(d), set: (d, v) => { if (d[FX] !== v) d.set([v, ...FX_START[v]], FX); } }],
  fx(0, 'Time', { 4: 'Manual', 5: 'Manual' }, { format: (v) => `${FX_TIMES[v]} ms` }), fx(1, 'Feedback', {}, { bias: 15, min: -15, max: 15 }), fx(2, 'Speed', { 0: 'Modulation Frequency' }), fx(3, 'Depth', { 0: 'Modulation Intensity' }), fx(4, 'Level', {}),
];
export const PARAMS = ROWS.map(([no, key, group, label, offset, bits, more]) => ({ key, group, label, offset, size: 1, bits, no, ...more }));
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
/** The highest stored value of a setting, in this program. */
const topOf = (p, d) => { const x = p.offset > FX && p.offset <= FX + 5 ? FX_MAX[fxMode(d)][p.offset - FX - 1] : undefined; return x ?? paramRange(p).max + (p.bias || 0); };

/** Only values the unit can have: it does not check them and can crash on others. */
export function tidy(bytes) {
  const d = new Uint8Array(SIZE); d.set(bytes.slice(0, SIZE));
  d[FX] = fxMode(d);
  for (const p of PARAMS) d[p.offset] = Math.min(d[p.offset], topOf(p, d));
  for (let i = 0; i < 10; i++) if (d[NAME + i] > 0x5f) d[NAME + i] = 0;
  return d;
}
export const nameOf = (d) => String.fromCharCode(...d.slice(NAME, NAME + 10).map((c) => c + 32)).trimEnd();
export function withName(d, text) { const e = Uint8Array.from(d), t = String(text ?? '').padEnd(10).slice(0, 10); for (let i = 0; i < 10; i++) { const c = t.charCodeAt(i) - 32; e[NAME + i] = c >= 0 && c < 0x60 ? c : 0; } return e; }
export function initProgram() {
  const d = new Uint8Array(SIZE); d[FX] = 0; d.set(FX_START[0], FX + 1);
  const v = { pitch1: 1, pitch2: 1, pStart: 0, pAL: 0, pRL: 0, timbre1: 50, timbre2: 50, t1D: 15, t1S: 15, t1R: 8, t2D: 15, t2S: 15, t2R: 8, level1: 63, level2: 0, a1D: 15, a1S: 15, a1R: 6, a2D: 15, a2S: 15, a2R: 6, mgRate: 40, bendPitch: 2, modSpeed: 1, a1Vel: 3, a2Vel: 3, fxLevel: 0 };
  for (const [k, x] of Object.entries(v)) writeParam(d, BY_KEY.get(k), x);
  return withName(d, 'Init');
}

// ------------------------------------------------------------------ the memory's own format: 66 bytes a program, 38 a combination
/** [byte of the edit buffer, byte of the memory, first bit, bits] */
export const at = (from, to_, bits, shift = 0) => [from, to_, shift, bits];
export const PACK = [
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => at(i, i, i === 3 || i === 5 || i === 8 ? 7 : 6)), at(9, 9, 2), at(10, 9, 3, 2), at(11, 10, 2), at(12, 10, 1, 2), at(13, 11, 2), at(14, 12, 2), at(15, 12, 3, 2), at(16, 13, 2), at(17, 13, 1, 2), at(18, 14, 2),
  at(0x13, 15, 7), at(0x14, 16, 4), at(0x15, 17, 5), at(0x19, 17, 2, 6), at(0x16, 18, 5), at(0x17, 19, 4), at(0x18, 19, 4, 4),
  at(0x1a, 20, 7), at(0x1b, 21, 4), at(0x1c, 22, 5), at(0x20, 22, 2, 6), at(0x1d, 23, 5), at(0x1e, 24, 4), at(0x1f, 24, 4, 4),
  at(0x21, 25, 6), at(0x22, 26, 5), at(0x26, 26, 2, 6), at(0x23, 27, 5), at(0x24, 28, 4), at(0x25, 28, 4, 4), at(0x27, 29, 6), at(0x28, 30, 5), at(0x2c, 30, 2, 6), at(0x29, 31, 5), at(0x2a, 32, 4), at(0x2b, 32, 4, 4),
  ...[0, 1, 2, 3, 4].map((i) => at(0x42 + i, 33 + i, 6)), at(0x2d, 38, 2), at(0x2e, 38, 2, 2), at(0x30, 39, 6), at(0x2f, 39, 1, 7), at(0x4d, 40, 4), at(0x4e, 41, 2), at(0x4f, 42, 2), ...[0, 1, 2, 3].map((i) => at(0x31 + i, 43 + i, 3)),
  ...[0, 1, 2, 3].map((i) => at(0x50 + i, 47, 2, 2 * i)), at(0x37, 48, 2), at(0x36, 48, 1, 3), at(0x35, 48, 1, 7), ...Array.from({ length: 10 }, (_, i) => at(NAME + i, 49 + i, 7)), ...[0, 1, 2, 3, 4, 5].map((i) => at(FX + i, 59 + i, 7)),
];
export const packer = (map, size, packed) => ({
  pack: (d) => { const m = new Uint8Array(packed); for (const [a, b, s, n] of map) m[b] |= (d[a] & ((1 << n) - 1)) << s; return m; },
  unpack: (m) => { const d = new Uint8Array(size); for (const [a, b, s, n] of map) d[a] = (m[b] >> s) & ((1 << n) - 1); return d; },
});
export const { pack: packProgram, unpack: unpackProgram } = packer(PACK, SIZE, PACKED);

// ------------------------------------------------------------------ combination
export const KEYBOARD = ['Single', 'Layer', 'Double', 'Multi'], GROUPS = 8;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) + 1}`;
export const LINES = texts('A', 'B', 'A+B');
const SOURCE = Array.from({ length: 8 }, (_, i) => [i, `Group ${i + 1}`]);
export const PROGRAM_VALUES = [...Array(PROGRAMS).keys(), ...Array.from({ length: PROGRAMS }, (_, i) => 128 + i)];
export const progName = (n) => String(n).padStart(2, '0');
const PROGRAM_LIST = programList({ values: PROGRAM_VALUES, label: (v) => (v < 128 ? progName(v) : `Card ${progName(v - 128)}`), slot: (v) => (v < 128 ? [0, v] : null) });
const upTo8 = (f) => Array.from({ length: 8 }, (_, i) => f(i));
export const sameSound = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The combination of a model, from L: size and packed (bytes), pack (its map), AT (where each part is; fx and volume only where the
 * unit has them; ctl, ctlOn, mg and mgOn are 0 to 3 on both), splitMax, pan(k) (the pans keyboard mode k starts with), stick (the
 * name of its wheels). Every function here takes and gives the bytes the unit works on.
 */
export function combination({ size, packed, pack, AT, splitMax, pan, stick }) {
  const K = AT.keyboard, groupsOf = (d) => [1, 2, 2, 8][d[K] & 3];
  /** What the unit sets when a keyboard mode is chosen; Multi gives each group a channel of its own. */
  const setKeyboard = (d, k, channel = d[AT.channel] & 15) => {
    const programs = d.slice(AT.program, AT.program + 8), on = [1, 3, 3, 255][k], v = [[8], [4, 4], [4, 4], Array(8).fill(1)][k], n = v.length;
    d.fill(0); d[1] = d[3] = on; if (AT.fx) { d[AT.fx + 1] = 1; d[AT.fx + 2] = d[AT.fx + 3] = 2; }
    d.set([0, 31, k === 2 ? 35 : splitMax, k === 2 ? 36 : 0, 0, 2], AT.interval);
    for (let i = 0; i < 8; i++) { d[AT.voices + i] = v[i] ?? 0; d[AT.channel + i] = k === 3 ? (channel + i) & 15 : channel; d[AT.pan + i] = pan(k, i); if (AT.volume) d[AT.volume + i] = i < n ? 63 : 0; }
    d.set(programs, AT.program); d[K] = k; return d;
  };
  const mode = (...list) => (more) => (d, ctx) => { const extra = more?.(d, ctx) ?? {}; return list.includes(d[K] & 3) ? extra : { ...extra, hidden: true }; };
  const sources = (d, combi) => [...Array.from({ length: groupsOf(d) }, (_, i) => [i, `Group ${i + 1}`]), ...(combi ? [[8, 'Combination']] : [])];
  const voicesElsewhere = (d, i) => { let n = 0; for (let k = 0; k < 8; k++) if (k !== i) n += d[AT.voices + k]; return n; };
  const rows = [
    ['keyboard', 'Keyboard', 'Mode', K, { options: texts(...KEYBOARD), relayout: true, help: 'Layer: two programs together. Double: split keyboard. Multi: up to 8 programs, each on its own MIDI channel.', get: (d) => d[K] & 3, set: (d, v) => { if ((d[K] & 3) !== v) setKeyboard(d, v); } }],
    ['interval', 'Keyboard', 'Interval', AT.interval, { ...to(12), dynamic: mode(1, 2)(), help: 'Semitones between the two groups.' }], ['detune', 'Keyboard', 'Detune', AT.interval + 1, { bits: 6, bias: 31, min: -31, max: 31, dynamic: mode(1, 2)(), help: 'Up to 25 cents either way.' }],
    ['split1', 'Keyboard', 'Group 1 Up To', AT.interval + 2, { ...to(splitMax), format: noteName, dynamic: mode(2)() }], ['split2', 'Keyboard', 'Group 2 From', AT.interval + 3, { ...to(splitMax), format: noteName, dynamic: mode(2)() }],
    ['oct1', 'Keyboard', 'Group 1 Octave', AT.interval + 4, { options: texts('0', '+1', '+2'), dynamic: mode(2)() }], ['oct2', 'Keyboard', 'Group 2 Octave', AT.interval + 5, { options: texts('-2', '-1', '0'), dynamic: mode(2)() }],
    ['ctlSource', 'Controllers', 'Source', 0, { options: SOURCE, dynamic: mode(1, 2, 3)((d) => ({ options: sources(d) })), help: `The group whose ${stick} and aftertouch settings are used.` }],
    ['mgSource', 'Modulation Generator', 'Source', 2, { options: SOURCE, dynamic: mode(1, 2, 3)((d) => ({ options: sources(d) })), help: 'The group whose modulation generator is used.' }],
    ...(AT.fx ? [
      ['fxSource', 'Multi Effect', 'Source', AT.fx, { options: [...SOURCE, [8, 'Combination']], relayout: true, dynamic: mode(1, 2, 3)((d) => ({ options: sources(d, true) })), help: 'The group whose effect is used, or an effect of the combination.' }],
      ['fxMode', 'Multi Effect', 'Mode', AT.fx + 1, { options: texts(...FX_MODES), dynamic: (d) => (d[K] & 3 && d[AT.fx] === 8 ? {} : { hidden: true }) }],
      ['fxIn', 'Multi Effect', 'In', AT.fx + 2, { options: LINES, dynamic: mode(1, 2, 3)() }], ['fxOut', 'Multi Effect', 'Out', AT.fx + 3, { options: LINES, dynamic: mode(1, 2, 3)() }],
    ] : []),
    ...Array.from({ length: GROUPS }, (_, i) => {
      const g = `Group ${i + 1}`, modes = i < 2 ? [1, 2, 3] : [3];
      return [
        [`program${i + 1}`, g, 'Program', AT.program + i, { ...PROGRAM_LIST, dynamic: (d, ctx) => ({ ...PROGRAM_LIST.dynamic(d, ctx), ...(i < groupsOf(d) ? {} : { hidden: true }) }) }],
        ...(AT.volume ? [[`volume${i + 1}`, g, 'Volume', AT.volume + i, { ...to(63), dynamic: mode(...modes)() }]] : []),
        [`voices${i + 1}`, g, 'Voices', AT.voices + i, { ...to(8), dynamic: mode(...modes.filter((m) => m > 1))((d) => ({ max: Math.max(d[AT.voices + i], 8 - voicesElsewhere(d, i)) })), help: 'The 8 voices are shared: lower one group before raising another.' }],
        [`channel${i + 1}`, g, 'MIDI Channel', AT.channel + i, { options: Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), dynamic: mode(3)() }],
        [`pan${i + 1}`, g, 'Pan', AT.pan + i, { options: LINES, dynamic: mode(...modes)() }],
        [`ctlOn${i + 1}`, g, 'Controllers', 1, { ...ONOFF, bits: 1, shift: i, dynamic: mode(...modes)() }],
        [`mgOn${i + 1}`, g, 'MG', 3, { ...ONOFF, bits: 1, shift: i, dynamic: mode(...modes)() }],
      ].map((r) => [...r, `g${i}`]);
    }).flat(),
  ];
  const COMBI_PARAMS = rows.map(([key, group, label, offset, more, section = 'common']) => ({ key, group, label, offset, size: 1, ...more, section }));
  const tidyCombi = (bytes) => {
    const d = new Uint8Array(size); d.set(bytes.slice(0, size)); d[K] &= 3;
    const n = groupsOf(d), top = (i, max) => { d[i] = Math.min(d[i], max); };
    top(0, n - 1); top(2, n - 1); top(AT.interval, 12); top(AT.interval + 1, 62); top(AT.interval + 2, splitMax); top(AT.interval + 3, splitMax); top(AT.interval + 4, 2); top(AT.interval + 5, 2);
    if (AT.fx) { if (d[AT.fx] >= n) d[AT.fx] = d[AT.fx] === 8 && n > 1 ? 8 : 0; top(AT.fx + 1, 5); top(AT.fx + 2, 2); top(AT.fx + 3, 2); }
    let left = 8;
    for (let i = 0; i < 8; i++) { top(AT.voices + i, left); left -= d[AT.voices + i]; top(AT.channel + i, 15); top(AT.pan + i, 2); if (AT.volume) top(AT.volume + i, 63); if ((d[AT.program + i] & 127) > 99) d[AT.program + i] = 0; }
    return d;
  };
  const { pack: packCombi, unpack: unpackCombi } = packer(pack, size, packed);
  return {
    AT, KBD: K, COMBI_SIZE: size, COMBI_PACKED: packed, COMBI_PARAMS, COMBI_KEY: new Map(COMBI_PARAMS.map((p) => [p.key, p])), setKeyboard, tidyCombi, packCombi, unpackCombi,
    /** The same combination: outside Multi the channels are the unit's own, and it writes them itself. */
    sameCombi: (a, b) => { const x = tidyCombi(a), y = tidyCombi(b); for (const d of [x, y]) if (d[K] !== 3) d.fill(0, AT.channel, AT.channel + 8); return sameSound(x, y); },
    initCombi: (ctx) => setKeyboard(new Uint8Array(size), 1, (ctx?.channel ?? 0) & 15),
  };
}
export const {
  AT, KBD, COMBI_SIZE, COMBI_PACKED, COMBI_PARAMS, COMBI_KEY, setKeyboard, tidyCombi, packCombi, unpackCombi, sameCombi, initCombi,
} = combination({
  size: 47, packed: 38, splitMax: 84, pan: () => 2, stick: 'joystick',
  AT: { fx: 4, interval: 8, voices: 14, channel: 22, pan: 30, program: 38, keyboard: 46 },
  pack: [
    ...[0, 1, 2, 3].map((i) => at(i, i, 8)), at(4, 4, 4), at(5, 4, 4, 4), at(6, 5, 2, 2), at(7, 5, 2), ...[6, 7, 8, 9].map((i) => at(i + 2, i, 8)), at(12, 10, 2, 2), at(13, 10, 2),
    ...upTo8((i) => at(14 + i, 11 + i, 8)), ...upTo8((i) => at(22 + i, 19 + i, 8)), ...upTo8((i) => at(30 + i, 27 + (i >> 2), 2, 2 * (i & 3))), ...upTo8((i) => at(38 + i, 29 + i, 8)), at(46, 37, 2),
  ],
});

// ------------------------------------------------------------------ messages
/** Seven bytes in eight, the top bits first; and back. */
export const to7 = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const c = [...d.slice(i, i + 7)]; o.push(c.reduce((m, v, k) => m | ((v >> 7) << k), 0), ...c.map((v) => v & 127)); } return o; };
export const from7 = (b) => { const o = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) o.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(o); };
const bank = (parts, length) => { const d = new Uint8Array(length); let n = 0; for (const x of parts) { d.set(x, n); n += x.length; } return to7(d); };
const slot = (n, max, what) => { if (!(Number.isInteger(n) && n >= 0 && n < max)) throw new Error(`${what} are 0 to ${max - 1}.`); return n; };
export const PROGRAM_MODE = 0, VOICE_MODE = 1, COMBI_MODE = 4;

/** The messages of a model: its byte and, for another model, its own formats F. F.bankCombis: "all programs" holds the combinations too. */
export function messages(MODEL, F = { tidy, packProgram, unpackProgram, tidyCombi, packCombi, unpackCombi, COMBI_SIZE, COMBI_PACKED }) {
  const { tidy, packProgram, unpackProgram, tidyCombi, packCombi, unpackCombi, COMBI_PACKED } = F, combiPad = Array(7 - (F.COMBI_SIZE % 7)).fill(0), eights = (n) => 6 + n + Math.ceil(n / 7), ALL = F.bankCombis ? 6986 : 6601;
  const ch = (ctx) => (ctx?.channel ?? 0) & 15, msg = (ctx, ...rest) => [0xf0, 0x42, 0x30 | ch(ctx), MODEL, ...rest, 0xf7];
  const M = {
    clear: (ctx) => msg(ctx, 0x7f), mode: (ctx, m) => msg(ctx, 0x4e, m), keyboard: (ctx, k) => msg(ctx, 0x4a, k), askMode: (ctx) => msg(ctx, 0x12), askKeyboard: (ctx) => msg(ctx, 0x1b),
    select: (ctx, n) => [0xc0 | ch(ctx), slot(n, PROGRAMS, 'Programs')],
    request: (ctx) => msg(ctx, 0x10), dump: (ctx, d) => msg(ctx, 0x40, ...to7(tidy(d))), write: (ctx, n) => msg(ctx, 0x11, slot(n, PROGRAMS, 'Programs')),
    value: (ctx, no, v) => msg(ctx, 0x41, no, v & 127, v >> 7),
    requestCombi: (ctx) => msg(ctx, 0x19), combi: (ctx, d) => msg(ctx, 0x49, ...to7([...tidyCombi(d), ...combiPad])), writeCombi: (ctx, n) => msg(ctx, 0x1a, slot(n, COMBIS, 'Combinations')),
    requestAll: (ctx) => msg(ctx, 0x1c), all: (ctx, list, combis = []) => msg(ctx, 0x4c, ...bank([...list.map((d) => packProgram(tidy(d))), ...(F.bankCombis ? combis.map((d) => packCombi(tidyCombi(d))) : [])], ALL)),
    requestCombis: (ctx) => msg(ctx, 0x1d), combis: (ctx, list) => msg(ctx, 0x4d, ...bank(list.map((d) => packCombi(tidyCombi(d))), 385)),
  };
  const LENGTH = { 0x10: 6, 0x11: 7, 0x12: 6, 0x19: 6, 0x1a: 7, 0x1b: 6, 0x1c: 6, 0x1d: 6, 0x21: 6, 0x22: 6, 0x23: 6, 0x24: 6, 0x40: 102, 0x41: 9, 0x42: 7, 0x49: eights(F.COMBI_SIZE + combiPad.length), 0x4a: 7, 0x4b: 7, 0x4c: eights(ALL), 0x4d: 446, 0x4e: 7, 0x7f: 6 };
  const isOurs = (b) => !!b && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
  /** What a message is, by its function and length; null for anything else. */
  const fnOf = (b) => (!isOurs(b) ? null : b.length === 5 ? 0 : LENGTH[b[4]] === b.length ? b[4] : null);
  const body = (b) => from7(b.slice(5, -1)), many = (b, n, size, unpack, clean, from = 0) => { const d = body(b).slice(from); return Array.from({ length: n }, (_, i) => clean(unpack(d.slice(size * i, size * (i + 1))))); };
  return {
    MODEL, M, isOurs, fnOf, isDump: (b) => fnOf(b) === 0x40, isCombi: (b) => fnOf(b) === 0x49, isAll: (b) => fnOf(b) === 0x4c, isCombis: (b) => fnOf(b) === 0x4d,
    soundOf: (b) => tidy(body(b)), combiOf: (b) => tidyCombi(body(b)), programsOf: (b) => many(b, PROGRAMS, PACKED, unpackProgram, tidy), combisOf: (b) => many(b, COMBIS, COMBI_PACKED, unpackCombi, tidyCombi),
    /** The combinations inside "all programs"; none on a model that keeps them apart. */
    combisIn: (b) => (F.bankCombis ? many(b, COMBIS, COMBI_PACKED, unpackCombi, tidyCombi, PROGRAMS * PACKED) : []),
  };
}

/** The setting message 41 means by its number, in this program: the effect's places depend on its mode. */
export function paramNo(no, d) {
  if (no < 120) return PARAMS.find((p) => p.no === no) ?? null;
  if (no === 120) return BY_KEY.get('fxMode');
  const used = FX_MAX[fxMode(d)].map((x, i) => [x, i]).filter(([x]) => x !== undefined), [, i] = used[Math.min(no - 121, used.length - 1)];
  return PARAMS.find((p) => p.offset === FX + 1 + i);
}
/** The number message 41 gives setting p in this program. */
export function numberOf(p, d) {
  if (p.offset <= FX || p.offset > FX + 5) return p.no;
  const max = FX_MAX[fxMode(d)], i = p.offset - FX - 1;
  return max[i] === undefined ? null : 121 + max.slice(0, i).filter((x) => x !== undefined).length;
}
export { topOf };
export const readRaw = (p, d) => readParam(d, p) + (p.bias || 0);
