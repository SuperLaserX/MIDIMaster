// GEM Equinox: the settings of a program, a performance and a sound as parameters. Offsets, ranges and texts are from the unit's own OS
// (docs/devices/gem-equinox.md); tests/gem-equinox-emu.test.js has the OS check them.
//
// A program (20Ch bytes) is what plays a sound: one track and the effects. A performance (7CCh) has sixteen tracks. Both lay the effects
// and a track out alike, so one list of parameters serves both.
// The Sound object of the editor is a program and its sound in one array of fixed size: 20Ch, then the sound's own bytes (their size is in
// their first three bytes; what follows is zero).

import { ccName } from '../../core/music.js';
import { BANKS, REVERBS, MULTIFX, PROEFX, SCALES, FX_PARAMS, FX_TYPES, SOUND_NAMES, FRAMES } from './gem-equinox-data.js';
import * as S from './gem-equinox-sound.js';
import { KEYS, OSC_SECTIONS, list, nameAt, plainSound, putName, signed, soundPart } from './gem-sound-params.js';

export { nameAt, putName, envelopeSpec, ENV_GROUPS, CURVE_GROUPS, OSC_CARDS, LAYER_CARDS } from './gem-sound-params.js';

export const PROGRAM = 0x20c, PERFORMANCE = 0x7cc, SOUND = 0x4000;
export const TRACK = 0x1aa, TRACK_SIZE = 0x62, TRACKS = 16, MODE = 0x2c;
export const CLASS_PERFORMANCE = 6;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const ON_OFF = [[0, 'Off'], [1, 'On']];
const hide = (test) => (d) => (test(d) ? { hidden: true } : {});

// ------------------------------------------------------------------ which sound a track plays
// Kept as bank and program, each one higher than its number, with a mark: C2 a sound of the unit, C6 a user one, C0 and C4 drum kits.
const USER = 16;
const bankLabel = (b) => (b >= USER ? `User ${b - USER + 1}` : BANKS[b] ?? { 10: 'Drawbars 1', 11: 'Drawbars 2', 13: 'Drum Kits', 14: 'Drum Sounds1', 15: 'Drum Sounds2' }[b] ?? `Bank ${b + 1}`);
export const BANK_LIST = [...upTo(8), 10, 11, 13, 14, 15, ...upTo(16).map((i) => USER + i)].map((b) => [b, bankLabel(b)]);
const MARK = { rom: 0xc2, user: 0xc6, kit: 0xc0, userKit: 0xc4 };
export function getBank(d, t) { const m = d[t + 14], b = d[t + 0x11] - 1; return m === MARK.user ? USER + b : b; }
export function setTrackSound(d, t, bank, program) {
  const user = bank >= USER;
  d[t + 0x10] = program + 1; d[t + 0x11] = (user ? bank - USER : bank) + 1; d[t + 0x12] = 1; d[t + 0x13] = 0;
  d[t + 14] = user ? MARK.user : bank === 13 ? MARK.kit : MARK.rom;
  putName(d, t + 4, user ? `U${bank - USER + 1}-${program + 1}` : SOUND_NAMES[bank]?.[program] ?? '');
}
const number = (p) => String(p + 1).padStart(3, '0');
const programNames = (bank, names) => upTo(128).map((p) => {
  const n = bank >= USER ? names?.sound?.get?.(`${bank - USER}:${p}`) : SOUND_NAMES[bank]?.[p];
  return [p, n ? `${number(p)} ${String(n).trim()}` : number(p)];
});

// ------------------------------------------------------------------ a track
const FILTER_LIST = [[-5, 'Off'], [-4, 'Program change'], [-3, 'Pitch bend'], [-2, 'Aftertouch'], [-1, 'Poly aftertouch'], ...upTo(96).map((c) => [c, `${c} ${ccName(c)}`])];
const PORTS = list(['Off', '1', '2']), CHANNELS = list(upTo(16).map((c) => String(c + 1)), 1);
const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Centre');

/** The parameters of the track at `t`: `key` in front of their keys, on page `section`. `midi`: its MIDI page too (performances). */
export function trackParams(t, { key = '', section, midi = false, group = (g) => g } = {}) {
  const P = (id, grp, label, at, extra) => ({ key: `${key}${id}`, section, group: group(grp), label, offset: t + at, ...extra });
  const B = { signed: true, format: signed };
  const four = (d) => d[MODE] === 0; // "2xSynth + 2xSeq"
  const out = [
    ...(midi ? [
      P('bank', 'Sound', 'Bank', 0x11, { options: BANK_LIST, relayout: true, get: (d) => getBank(d, t), set: (d, v) => setTrackSound(d, t, v, Math.max(0, d[t + 0x10] - 1)), dynamic: (d) => { const b = getBank(d, t); return BANK_LIST.some(([v]) => v === b) ? {} : { options: [...BANK_LIST, [b, `Bank ${b + 1}`]] }; } }),
      P('program', 'Sound', 'Program', 0x10, { options: programNames(-1), get: (d) => Math.max(0, d[t + 0x10] - 1), set: (d, v) => setTrackSound(d, t, getBank(d, t), v), dynamic: (d, ctx) => ({ options: programNames(getBank(d, t), ctx?.names) }) }),
    ] : []),
    P('volume', 'Level', 'Volume', 0x20, { min: 0, max: 127 }),
    P('pan', 'Level', 'Pan', 0x30, { signed: true, min: -31, max: 31, format: pan }),
    P('randomPan', 'Level', 'Random pan', 0x32, { min: 0, max: 7 }),
    P('out', 'Level', 'Audio out', 0x29, { options: list(['L + R', 'O1 + O2', 'O1', 'O2']) }),
    P('dry', 'Effect sends', 'ProEFX', 0x2a, { min: 0, max: 127, dynamic: (d) => (four(d) ? { label: 'Dry' } : {}) }),
    P('reverb', 'Effect sends', 'Reverb', 0x2b, { min: 0, max: 127 }),
    P('multi', 'Effect sends', 'MultiFX', 0x2c, { min: 0, max: 127 }),
    P('reverb2', 'Effect sends', 'Reverb 2', 0x2d, { min: 0, max: 127, dynamic: hide((d) => !four(d)) }),
    P('multi2', 'Effect sends', 'MultiFX 2', 0x2e, { min: 0, max: 127, dynamic: hide((d) => !four(d)) }),
    P('transpose', 'Tuning', 'Transpose', 0x21, { ...B, min: -60, max: 60, help: 'Semitones' }),
    P('detune', 'Tuning', 'Detune', 0x28, { ...B, min: -63, max: 63 }),
    P('randomPitch', 'Tuning', 'Random pitch', 0x31, { min: 0, max: 7 }),
    P('master', 'Tuning', 'Master transp.', 0x25, { options: ON_OFF, control: 'switch', help: 'Follows the master transpose' }),
    P('delay', 'Tuning', 'Delay time', 0x22, { size: 2, min: 0, max: 768 }),
    P('mode', 'Playing', 'Mode', 0x26, { options: list(['Poly', 'Mono L', 'Mono R', 'Mono T', 'Mono L+R']) }),
    P('priority', 'Playing', 'Poly priority', 0x27, { options: ON_OFF, control: 'switch' }),
    P('legato', 'Playing', 'Legato', 0x3b, { options: ON_OFF, control: 'switch' }),
    P('curve', 'Playing', 'Velocity curve', 0x24, { options: upTo(8).map((v) => [v, String(v)]) }),
    P('portMode', 'Portamento', 'Port. mode', 0x39, { options: list(['Off', 'Legato', 'Normal']) }),
    P('portType', 'Portamento', 'Port. type', 0x38, { options: list(['Floating', 'Restart']) }),
    P('portKind', 'Portamento', 'P. time/rate', 0x36, { options: list(['Rate', 'Time']) }),
    P('portSpeed', 'Portamento', 'Port. speed', 0x3a, { min: 0, max: 127 }),
    P('after', 'Takes', 'After touch', 0x4c, { options: ON_OFF, control: 'switch' }),
    P('mod', 'Takes', 'Modulation', 0x4f, { options: ON_OFF, control: 'switch' }),
    ...upTo(3).map((i) => P(`pedal${i + 1}`, 'Takes', `Pedal ${i + 1}`, 0x50 + i, { options: ON_OFF, control: 'switch' })),
    P('bendDown', 'Takes', 'Pitch down', 0x4d, { ...B, min: -12, max: 12, help: 'Semitones' }),
    P('bendUp', 'Takes', 'Pitch up', 0x4e, { ...B, min: -12, max: 12, help: 'Semitones' }),
    P('keyLow', 'Keys', 'Lowest key', 0x53, { options: KEYS }), P('keyHigh', 'Keys', 'Highest key', 0x54, { options: KEYS }),
    P('velLow', 'Keys', 'Lowest velocity', 0x55, { min: 0, max: 127 }), P('velHigh', 'Keys', 'Highest velocity', 0x56, { min: 0, max: 127 }),
  ];
  if (midi) {
    out.push(
      P('local', 'MIDI', 'Local', 0x16, { bits: 1, options: ON_OFF, control: 'switch', help: 'Off: the keyboard does not play this track' }),
      P('sound', 'MIDI', 'Sound', 0x17, { bits: 1, options: ON_OFF, control: 'switch', help: 'Off: the track plays no sound of its own' }),
      P('inPort', 'MIDI', 'In port', 0x1a, { options: PORTS }), P('inCh', 'MIDI', 'In channel', 0x1b, { options: CHANNELS }),
      P('outPort', 'MIDI', 'Out port', 0x1c, { options: PORTS }), P('outCh', 'MIDI', 'Out channel', 0x1d, { options: CHANNELS }),
      ...upTo(7).map((i) => P(`fin${i}`, 'MIDI in keeps out', `In filter ${i + 1}`, 0x3c + i, { signed: true, options: FILTER_LIST })),
      ...upTo(7).map((i) => P(`fout${i}`, 'MIDI out keeps out', `Out filter ${i + 1}`, 0x44 + i, { signed: true, options: FILTER_LIST })),
    );
  }
  return out;
}
export const TRACK_GROUPS = ['Sound', 'Level', 'Effect sends', 'Tuning', 'Playing', 'Portamento', 'Takes', 'Keys', 'MIDI', 'MIDI in keeps out', 'MIDI out keeps out'];

// ------------------------------------------------------------------ the effects of a program or performance
const FX1 = 0x46, FX2 = 0xbc;
const named = (texts, word) => texts.map((t, i) => [i, `${i + 1} ${t ?? word}`]);
const scale = (n) => SCALES[n]?.map((t, i) => [i, t]);

export function effectParams() {
  const out = [], P = (key, group, label, offset, extra) => out.push({ key, section: 'effects', group, label, offset, ...extra });
  const three = (d) => d[MODE] !== 0;
  P('fxMode', 'Effects', 'Mode', MODE, { options: [[1, '3 Effects'], [0, '2xSynth + 2xSeq']], relayout: true });
  const pair = (base, n, hidden) => {
    const two = n ? ' 2' : '', H = hidden ? { dynamic: hide(hidden) } : {};
    P(`rev${n}type`, `Reverb${two}`, 'Type', base, { options: named(REVERBS, ''), ...H });
    P(`rev${n}vol`, `Reverb${two}`, 'Volume', base + 1, { min: 0, max: 127, ...H });
    upTo(3).forEach((i) => P(`rev${n}p${i + 1}`, `Reverb${two}`, `Parameter ${i + 1}`, base + 2 + i, { min: 0, max: 99, ...H }));
    P(`mfx${n}type`, `MultiFX${two}`, 'Type', base + 0x0a, { options: named(MULTIFX, 'MultiFX'), ...H });
    P(`mfx${n}vol`, `MultiFX${two}`, 'Volume', base + 0x0b, { min: 0, max: 127, ...H });
    upTo(3).forEach((i) => P(`mfx${n}p${i + 1}`, `MultiFX${two}`, `Parameter ${i + 1}`, base + 0x0c + i, { min: 0, max: 127, ...H }));
    P(`mfx${n}rev`, `MultiFX${two}`, 'To Reverb', base + 0x1a, { size: 2, min: 0, max: 127, ...H });
  };
  pair(FX1, 0, null);
  const no = (d) => !three(d), type = (d) => Math.min(31, d[FX2]);
  P('proType', 'ProEFX', 'Type', FX2, { options: named(PROEFX, 'ProEFX'), relayout: true, dynamic: hide(no) });
  P('proVol', 'ProEFX', 'Volume', FX2 + 1, { min: 0, max: 127, dynamic: hide(no) });
  P('proRev', 'ProEFX', 'To Reverb', FX2 + 0x16, { size: 2, min: 0, max: 127, dynamic: hide(no) });
  P('proMfx', 'ProEFX', 'To MultiFX', FX2 + 0x18, { size: 2, min: 0, max: 127, dynamic: hide(no) });
  upTo(20).forEach((i) => P(`pro${i}`, 'ProEFX settings', `Setting ${i + 1}`, FX2 + 2 + i, { min: 0, max: 127, generator: false,
    dynamic: (d) => {
      const at = no(d) ? undefined : FX_TYPES[type(d)][i];
      if (at === undefined) return { hidden: true };
      const [label, s] = FX_PARAMS[at], options = scale(s);
      return options ? { label, options } : { label, max: 100 };
    } }));
  pair(FX2, 1, three);
  return out;
}
export const FX_GROUPS = ['Effects', 'Reverb', 'MultiFX', 'ProEFX', 'ProEFX settings', 'Reverb 2', 'MultiFX 2'];
export const FX_NOTE = 'The unit keeps these names and the labels of the Reverb and MultiFX parameters in a memory that no OS update holds.';

// ------------------------------------------------------------------ live: which message sets a byte of the performance being played
/** Settings the unit takes one by one: [object, first field, offset (of the track for `track`), how many]. */
const LIVE_FX = [[0x13, 0, 0x46, 0x14], [0x14, 0, 0xbc, 0x14]];
const LIVE_TRACK = [[0x16, 0, 0x16, 10], [0x17, 0, 0x20, 2], [0x17, 2, 0x22, 1], [0x17, 3, 0x24, 2], [0x18, 0, 0x26, 0x16], [0x19, 0, 0x3c, 7], [0x1a, 0, 0x44, 7], [0x1b, 0, 0x50, 3]];
/** {object, track, field} for the setting at `offset` of a performance, or null: heard after it is stored only. */
export function liveField(offset) {
  const track = Math.floor((offset - TRACK) / TRACK_SIZE);
  const at = track < 0 ? offset : offset - TRACK - track * TRACK_SIZE;
  for (const [object, field, from, n] of track < 0 ? LIVE_FX : LIVE_TRACK) if (at >= from && at < from + n) return { object, track: Math.max(0, track), field: field + at - from };
  return null;
}

// ------------------------------------------------------------------ the sound: up to three layers of two oscillators
const part = soundPart(PROGRAM, SOUND);
export const { layerAt, oscAt, isBalance, soundBytes, joinSound, editSound, hasWaves } = part;
export const SOUND_SECTIONS = [{ key: 'program', label: 'Program' }, { key: 'effects', label: 'Effects' }, ...OSC_SECTIONS];

export const soundParams = () => [...trackParams(TRACK, { section: 'program' }), ...effectParams(), ...part.params()];
export const trackSection = (t) => `track${t + 1}`;
export const performanceParams = () => [...effectParams(), ...upTo(TRACKS).flatMap((t) => trackParams(TRACK + t * TRACK_SIZE, { key: `t${t + 1}.`, section: trackSection(t), midi: true }))];

// ------------------------------------------------------------------ the global settings the unit lets out one by one
/** [object, field, bias of an answer]; the switch and number of the SysEx itself are never written, so they are not here. */
export const GLOBALS = [[7, 0, 0x40], [7, 1, 0x40], [2, 0, 0], [2, 1, 0], [8, 0, 0], [10, 0, 0], [10, 1, 0], [10, 2, 0], [10, 4, 0], [10, 5, 0], [10, 6, 0], [10, 7, 0]];
const TOUCH = list(['Soft', 'Medium soft', 'Medium', 'Medium hard', 'Hard'], 1), JACK = [[1, '1'], [2, '2']];
export const GLOBAL_PARAMS = [
  { label: 'Master pitch', group: 'Sound', signed: true, min: -63, max: 63, format: signed },
  { label: 'Scale', group: 'Sound', options: list(['Equal.', 'Inverse', 'Mean tone', 'Werckmeister', 'Arabian 1', 'Arabian 2', ...upTo(8).map((i) => `User ${i + 1}`)]) },
  { label: 'Key vel', group: 'Keyboard', options: TOUCH }, { label: 'Key a/t', group: 'Keyboard', options: TOUCH },
  { label: 'Clock source', group: 'MIDI', options: list(['Int.', 'Ext.']) }, { label: 'Common channel', group: 'MIDI', options: list(['Off', ...upTo(16).map((c) => String(c + 1))]) },
  { label: 'Port com. ch. in', group: 'MIDI', options: JACK }, { label: 'Port com. ch. out', group: 'MIDI', options: JACK },
  { label: 'Clock send', group: 'MIDI', options: ON_OFF, control: 'switch' }, { label: 'Midi merge', group: 'MIDI', options: ON_OFF, control: 'switch' }, { label: 'Midi in transp.', group: 'MIDI', options: ON_OFF, control: 'switch' },
  { label: 'Fix velocity', group: 'MIDI', min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') },
].map((p, i) => ({ key: `g${i}`, offset: i, ...p }));

// ------------------------------------------------------------------ Init ones of our own
function frame(parts, size) { const d = new Uint8Array(size); for (const [o, hex] of parts) for (let i = 0; i < hex.length; i += 2) d[o + i / 2] = parseInt(hex.slice(i, i + 2), 16); return d; }
function plainEffects(d) {
  d.fill(0, FX1, FX1 + 0x1c); d.fill(0, FX2, FX2 + 0x1a);
  d[MODE] = 1; d[FX1 + 1] = 90; d.set([40, 10, 5], FX1 + 2); d[FX1 + 0x0b] = 0; d[FX2 + 1] = 0; d[FX2] = 6;
}
export function initPerformance() {
  const d = frame(FRAMES.performance, PERFORMANCE); d[3] = CLASS_PERFORMANCE; d[4] = 0; d[5] = 0;
  plainEffects(d); d[6] = 32; putName(d, 7, 'Init');
  for (const t of upTo(TRACKS)) {
    const o = TRACK + t * TRACK_SIZE; d.set(frame(FRAMES.track, TRACK_SIZE), o); setTrackSound(d, o, 0, 0);
    d[o + 0x1b] = t + 1; d[o + 0x1d] = t + 1; d[o + 0x20] = 100; d[o + 0x2a] = 127; d[o + 0x2b] = 20; d[o + 0x30] = 0;
  }
  return d;
}
/** A sound with everything but a wave (Take wave gives it one). */
export function initSound() {
  const p = frame(FRAMES.program, PROGRAM); plainEffects(p); p[3] = S.CLASS_SOUND; p[4] = 0; p[5] = 0x80; p[6] = 32;
  setTrackSound(p, TRACK, USER, 0); p[TRACK + 0x20] = 110; p[TRACK + 0x2a] = 127; p[TRACK + 0x2b] = 20;
  return nameSound(joinSound(p, S.buildSound(plainSound())), 'Init');
}
/** The name is in the program, on its track and in the sound. */
export function nameSound(d, name) { putName(d, 7, name); putName(d, TRACK + 4, name); putName(d, PROGRAM + 6, name); return d; }
export const soundName = (d) => nameAt(d, 7);
/** The two files of a user sound for its place. */
export function placeSound(d, bank, program) {
  const p = Array.from(d.subarray(0, PROGRAM)), s = soundBytes(d);
  p[3] = S.CLASS_SOUND; p[4] = bank; p[5] = p[0x18] = program | 0x80; p[TRACK + 14] = s[0x10] = d[PROGRAM + 0x10] === S.SIGN.samples ? S.SIGN.samples : S.SIGN.user; p[TRACK + 0x10] = program + 1; p[TRACK + 0x11] = bank + 1;
  s[3] = S.CLASS_SOUND; s[4] = bank; s[5] = program;
  return [{ bank, program, content: s }, { bank, program: program | 0x80, content: p }];
}
