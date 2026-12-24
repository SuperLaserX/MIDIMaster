// Generalmusic WK6 / WK8 LE and PS2600: performances, sounds and global settings as parameters. Offsets, ranges and texts are from the units'
// own OS (docs/devices/gem-wk8.md); tests/gem-wk8-emu.test.js has both check them.
//
// A performance (700h bytes, "preset" on the PS2600) has two effect groups and sixteen tracks. A sound is one object (no program with it, as
// the Equinox has). The global settings are kept here at their place in the unit's memory, from the start of its global block.

import { noteName } from '../../core/music.js';
import { EFFECT_DEFAULTS, FILTERS, MULTIS, REVERBS, SOUND_NAMES, multiSetting, reverbSetting } from './gem-wk-data.js';
import * as S from './gem-equinox-sound.js';
import { KEYS, OSC_SECTIONS, list, nameAt, plainSound, putName, signed, soundPart } from './gem-sound-params.js';

export const PERFORMANCE = 0x700, TRACK = 0x186, TRACK_SIZE = 0x56, TRACKS = 16, SOUND = 0x4000, CLASS_SOUND = 4;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const ON_OFF = [[0, 'Off'], [1, 'On']], SWITCH = { options: ON_OFF, control: 'switch' };
const CHANNELS = list(upTo(16).map((c) => String(c + 1)), 1), PORTS = [[1, '1'], [2, '2']], OFF_CHANNELS = [[0, 'Off'], ...CHANNELS];
const NOTES = upTo(128).map((n) => [n, noteName(n)]);
const pan = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Centre');
const hide = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });

// ------------------------------------------------------------------ sounds
export const part = soundPart(0, SOUND, { without: ['amp.slope'] }); // "Slope sens" is not on the pages of these units
export const soundName = (d) => nameAt(d, 6);
export const nameSound = (d, name) => putName(d, 6, name);
export const initSound = () => part.joinSound([], S.buildSound(plainSound(CLASS_SOUND)));
/** The file of a user sound for its place. */
export function placeSound(d, bank, program) {
  const c = part.soundBytes(d); c[3] = CLASS_SOUND; c[4] = bank; c[5] = program; if (c[0x10] !== S.SIGN.samples) c[0x10] = S.SIGN.user;
  return { bank, program, content: c };
}
export const SOUND_SECTIONS = OSC_SECTIONS;

// ------------------------------------------------------------------ which sound a track plays
// Kept as program and bank, each one higher than its number. The unit looks the sound up itself: a user sound takes the place of the unit's own
// at the same bank and program, and the name and mark on the track are its own work.
export const BANK_LIST = list(upTo(16).map((b) => `Bank ${b + 1}`));
const number = (p) => String(p + 1).padStart(3, '0');
export function programNames(bank, names) {
  return upTo(128).map((p) => { const n = names?.sound?.get?.(`${bank}:${p}`)?.trim() || names?.unit?.get?.(`${bank}:${p}`) || SOUND_NAMES[bank]?.[p]; return [p, n ? `${number(p)} ${n}` : number(p)]; });
}
export const getBank = (d, t) => Math.max(0, Math.min(15, d[t + 0x11] - 1));
export const getProgram = (d, t) => Math.max(0, d[t + 0x10] - 1);
export function setTrackSound(d, t, bank, program) { d[t + 0x10] = program + 1; d[t + 0x11] = bank + 1; d[t + 14] = 0xc2; putName(d, t + 4, SOUND_NAMES[bank]?.[program] ?? '--------'); }

// ------------------------------------------------------------------ where a track's notes come from and go to (the Configuration page)
// One byte a track for the keyboard, one for MIDI IN: bits 0 and 1 = to the sound, to MIDI OUT; bits 2 and 3 = in use. The unit works out
// bytes 16h and 17h of the track from them when it loads the performance; those two it also takes one by one.
const FROM_KEYS = 0xd4, FROM_MIDI = 0xf8;
const track = (n) => TRACK + n * TRACK_SIZE;
export function connect(d, n) {
  const keys = d[FROM_KEYS + n], midi = d[FROM_MIDI + n], to = keys & 3, both = (v) => (v & 12) === 12;
  d[track(n) + 0x16] = to ? (keys & 12 ? 1 : 0) | (midi & 12 ? 2 : 0) | (both(keys) ? 16 : 0) | (both(midi) ? 32 : 0) : 0;
  d[track(n) + 0x17] = to;
}
const route = (n, at, bit) => ({
  offset: at + n, ...SWITCH,
  get: (d) => (bit === 12 ? (d[at + n] & 12 ? 1 : 0) : (d[at + n] & bit ? 1 : 0)),
  set: (d, v) => { const was = d[at + n]; d[at + n] = v ? was | (bit === 12 && !(was & 12) ? 4 : bit === 12 ? 0 : bit) : was & ~bit; connect(d, n); },
  live: [0x16, n, 0, (d) => [d[track(n) + 0x16], d[track(n) + 0x17]]],
});

// ------------------------------------------------------------------ tracks
/** The parameters of track `n`. `live`: [object, track, field, bytes(d)] where the message is not the one of the byte's own place. */
export function trackParams(n, { outs }) {
  const t = track(n), section = trackSection(n);
  const P = (id, group, label, at, extra) => ({ key: `t${n + 1}.${id}`, section, group, label, offset: t + at, ...extra });
  const B = { signed: true, format: signed }, centre = { bias: 64, min: -64, max: 63, format: signed };
  const sound = { live: [0x15, n, 0, (d) => [d[t + 0x10], d[t + 0x11]]] };
  return [
    P('bank', 'Sound', 'Bank', 0x11, { ...sound, options: BANK_LIST, relayout: true, get: (d) => getBank(d, t), set: (d, v) => setTrackSound(d, t, v, getProgram(d, t)) }),
    P('program', 'Sound', 'Program', 0x10, { ...sound, options: programNames(-1), get: (d) => getProgram(d, t), set: (d, v) => setTrackSound(d, t, getBank(d, t), v), dynamic: (d, ctx) => ({ options: programNames(getBank(d, t), ctx?.names) }) }),
    P('volume', 'Mixer', 'Volume', 0x20, { min: 0, max: 127 }),
    P('pan', 'Mixer', 'Pan', 0x2d, { signed: true, min: -31, max: 31, format: pan }),
    P('randomPan', 'Mixer', 'Random pan', 0x2f, { min: 0, max: 7 }),
    ...(outs ? [P('out', 'Mixer', 'Audio out', 0x29, { options: list(['Left+right', 'Out1+Out2', 'Out1', 'Out2']) })] : []),
    P('group', 'Effect sends', 'Group', 0x2a, { options: list(['A', 'B']) }),
    P('send1', 'Effect sends', 'Effect 1', 0x2b, { min: 0, max: 127 }),
    P('send2', 'Effect sends', 'Effect 2', 0x2c, { min: 0, max: 127 }),
    P('transpose', 'Pitch', 'Transpose', 0x21, { ...B, min: -60, max: 60, help: 'Semitones' }),
    P('master', 'Pitch', 'M.transp.enable', 0x25, { ...SWITCH, options: list(['Disable', 'Enable']), help: 'The track follows the master transpose' }),
    P('detune', 'Pitch', 'Detune', 0x28, { ...B, min: -64, max: 63 }),
    P('randomPitch', 'Pitch', 'Random pitch', 0x2e, { min: 0, max: 7 }),
    P('mode', 'Playing', 'Mode', 0x26, { options: list(['Poly', 'Mono L', 'Mono R', 'Mono T']) }),
    P('priority', 'Playing', 'Priority', 0x27, SWITCH),
    P('curve', 'Playing', 'Velocity curve', 0x24, { options: upTo(8).map((v) => [v, String(v)]) }),
    P('velLow', 'Playing', 'Lowest velocity', 0x4a, { min: 0, max: 127 }), P('velHigh', 'Playing', 'Highest velocity', 0x4b, { min: 0, max: 127 }),
    P('attack', 'Edit sound', 'Attack', 0x4c, centre), P('decay', 'Edit sound', 'Decay', 0x50, centre), P('release', 'Edit sound', 'Release', 0x4d, centre),
    P('cutoff', 'Edit sound', 'Filter cutoff', 0x4e, centre), P('resonance', 'Edit sound', 'Resonance', 0x4f, centre),
    P('lfoDepth', 'Edit sound', 'LFO depth', 0x51, centre), P('lfoRate', 'Edit sound', 'LFO rate', 0x52, centre), P('lfoDelay', 'Edit sound', 'LFO delay', 0x53, centre),
    P('touch', 'Takes', 'Touch sens.', 0x42, SWITCH),
    // the page shows 43h; the message sets 31h, which the unit keeps in step
    P('bend', 'Takes', 'Pitch bend', 0x43, { min: 0, max: 12, format: (v) => (v ? String(v) : 'Off'), help: 'Semitones', get: (d) => d[t + 0x43], set: (d, v) => { d[t + 0x43] = d[t + 0x31] = v; }, live: [0x18, n, 11, (d) => [d[t + 0x31]]] }),
    P('mod', 'Takes', 'Modulation', 0x44, SWITCH),
    ...upTo(3).map((i) => P(`pedal${i + 1}`, 'Takes', `Pedal ${i + 1}`, 0x45 + i, SWITCH)),
    { ...P('keys', 'Configuration', 'Keyboard', 0), ...route(n, FROM_KEYS, 12), help: 'The keyboard plays this track' },
    { ...P('sound', 'Configuration', 'Sound', 0), ...route(n, FROM_KEYS, 1), help: 'The track plays its sound' },
    { ...P('out', 'Configuration', 'MIDI out', 0), key: `t${n + 1}.midiOut`, ...route(n, FROM_KEYS, 2), help: 'The track sends to MIDI OUT' },
    { ...P('in', 'Configuration', 'MIDI in', 0), key: `t${n + 1}.midiIn`, ...route(n, FROM_MIDI, 12), help: 'MIDI IN plays this track' },
    P('inPort', 'MIDI', 'In port', 0x1a, { options: PORTS }), P('inCh', 'MIDI', 'In channel', 0x1b, { options: CHANNELS }),
    P('outPort', 'MIDI', 'Out port', 0x1c, { options: PORTS }), P('outCh', 'MIDI', 'Out channel', 0x1d, { options: CHANNELS }),
    ...upTo(7).map((i) => P(`fin${i}`, 'MIDI in filters', `In ${i + 1}`, 0x32 + i, { signed: true, options: FILTERS })),
    ...upTo(7).map((i) => P(`fout${i}`, 'MIDI out filters', `Out ${i + 1}`, 0x3a + i, { signed: true, options: FILTERS })),
  ];
}
export const nameOnTrack = (d, n) => nameAt(d, track(n) + 4).replace(/^-+$/, '');
export const trackSection = (n) => `track${n + 1}`;
export const TRACK_GROUPS = ['Sound', 'Mixer', 'Effect sends', 'Pitch', 'Playing', 'Edit sound', 'Takes', 'Configuration', 'MIDI', 'MIDI in filters', 'MIDI out filters'];

// ------------------------------------------------------------------ effects: group A at 46h, group B at B6h
const named = (texts) => list(texts);
export function effectParams() {
  return [['A', 0x46, 0x13], ['B', 0xb6, 0x14]].flatMap(([g, base, object]) => {
    const out = [], P = (key, group, label, at, extra) => out.push({ key: `fx${g}.${key}`, section: 'effects', group, label, offset: base + at, ...extra });
    const effect = (n, at, field, names, setting) => {
      const group = `Group ${g} effect ${n}`;
      P(`type${n}`, group, 'Type', at, { options: named(names), relayout: true, get: (d) => d[base + at],
        set: (d, v) => { d[base + at] = v; d.set(EFFECT_DEFAULTS[n - 1][v] ?? [0, 0, 0], base + at + 2); }, // the unit does the same when it takes the message
        live: [object, 0, field, (d) => [d[base + at]]] });
      P(`volume${n}`, group, 'Volume', at + 1, { min: 0, max: 127 });
      upTo(3).forEach((i) => P(`p${n}${i + 1}`, group, `Setting ${i + 1}`, at + 2 + i, { min: 0, max: 127, generator: false, dynamic: (d) => setting(d[base + at], i) ?? { hidden: true } }));
    };
    effect(1, 0, 0, REVERBS, reverbSetting); effect(2, 10, 5, MULTIS, multiSetting);
    P('to1', `Group ${g} effect 2`, 'Effect2 to Effect1', 0x15, { min: 0, max: 127 });
    return out;
  });
}
export const FX_GROUPS = ['A', 'B'].flatMap((g) => [`Group ${g} effect 1`, `Group ${g} effect 2`]);

// ------------------------------------------------------------------ pedals and pads: a function byte and, for some functions, a value byte
const VALUED = new Set([0x50, 0x51, 0xc1, 0xc2, 0x55, 0x0e, 0x0f]);
const code = (f, v = 0) => (f << 8) | v;
const assigned = (fn, value) => ({ get: (d) => code(d[fn], VALUED.has(d[fn]) ? d[value] : 0), set: (d, v) => { d[fn] = v >> 8; d[value] = v & 255; } });
const PEDAL_SWITCH = [
  [code(0x80), 'Off'], [code(0x40), 'Damper'], [code(0x42), 'Sostenuto'], [code(0x43), 'Soft'], [0x5040, 'Start/stop'], [0x5028, 'Key start'], [0x5008, 'Intro'], [0x5141, 'Fill <'], [0x5140, 'Fill ='], [0x5142, 'Fill >'], [0x5010, 'Ending'],
  ...upTo(4).map((i) => [0x5018 + i, `Variation ${i + 1}`]), [0x5046, 'Var. >'], [0x5047, 'Var. <'], [0x5044, 'Perf. >'], [0x5045, 'Perf. <'], [0x5020, 'Harmony'], [0x5024, 'Bass to low.'], [0x5021, 'Arrange on/off'], [0x503b, 'Fade in/out'],
  [0x5042, 'Tempo >'], [0x5043, 'Tempo <'], [0x5158, 'Punch'], [0x503d, 'Rotary s/f'], [0xc202, 'Minor'], [0xc203, '7th'], [0xc215, 'Dim.'], [0xc204, 'Min 7th'], [0xc207, 'Maj 7th'], [code(0x0d), 'Vocal On/Off'], [code(0xbf), 'Freeze Chord'],
];
const PEDAL_CONTINUOUS = [[0x80, 'Off'], [0x81, 'Pitch bend'], [0x82, 'Pitch +'], [0x83, 'Pitch -'], [0x4a, 'Filter'], [0x47, 'Resonance'], [1, 'Modulation'], [2, 'Breath cnt.'], [7, 'Volume'], [10, 'Pan'], [11, 'Expression'], [12, 'Vocal Volume']].map(([f, t]) => [code(f), t]);
const NOTE_PAD = code(0xc0);
const PADS = [[code(0x80), 'Off'], [NOTE_PAD, 'Keyb. assig.'], [0x503d, 'Rotary s/f'], [code(0x0d), 'Vocal On/Off'], ...upTo(16).map((i) => [code(0x0f, i), `Vocal Cstm ${i + 1}`]),
  ...['V1', 'V2', 'V3', 'V4', 'M', 'B'].map((v, i) => [code(0x55, i), `Vocal ${v} Mute`]), ...['Chord', 'Vocoder', 'Unison'].map((v, i) => [code(0x0e, i), `Vocal ${v}`]), [0xc102, 'Hardcopy']];
const plusOne = (v) => String(v + 1);
export function pedalParams({ pads }) {
  const out = [], P = (key, group, label, offset, extra) => out.push({ key, section: 'pedals', group, label, offset, ...extra });
  for (const i of upTo(3)) {
    P(`ped${i + 1}.kind`, 'Pedals', `Pedal ${i + 1}`, 0x62 + i, { options: list(['Switch', 'Continuous']), relayout: true, get: (d) => d[0x62 + i], set: (d, v) => { if (d[0x62 + i] !== v) { d[0x62 + i] = v; d[0x65 + i] = 0x80; d[0x68 + i] = 0; } } });
    P(`ped${i + 1}.does`, 'Pedals', `Pedal ${i + 1} function`, 0x65 + i, { options: PEDAL_SWITCH, ...assigned(0x65 + i, 0x68 + i), dynamic: (d) => ({ options: d[0x62 + i] ? PEDAL_CONTINUOUS : PEDAL_SWITCH }) });
  }
  if (pads) for (const i of upTo(4)) {
    const g = `Pad ${i + 1}`, fn = 0x72 + i, value = 0x82 + i, note = (at, more = {}) => ({ min: 0, max: 127, ...more, ...hide((d) => d[fn] !== 0xc0) });
    P(`pad${i + 1}.does`, g, 'Function', fn, { options: PADS, relayout: true, ...assigned(fn, value) });
    P(`pad${i + 1}.program`, g, 'P.CH.', 0x7a + i, note(0, { format: plusOne })); P(`pad${i + 1}.bank`, g, 'c#0', value, note(0, { format: plusOne })); P(`pad${i + 1}.bankLow`, g, 'c#32', 0x8a + i, note(0, { format: plusOne }));
    P(`pad${i + 1}.note`, g, 'Note', 0x92 + i, { options: NOTES, ...hide((d) => d[fn] !== 0xc0) }); P(`pad${i + 1}.dynamic`, g, 'Dynamic', 0x9a + i, note(0));
  }
  return out;
}
const PLAY = 0xf6; // the play mode, kept four times
const playMode = { key: 'play', section: 'pedals', group: 'Play mode', label: 'Play mode', offset: PLAY, options: list(['Full keyboard', 'Upper / lower', 'Multi'], 1), get: (d) => d[PLAY], set: (d, v) => { for (const at of [PLAY, 0x11a, 0x13e, 0x162]) d[at] = v; } };
// The style the unit selects with the performance. With one, tracks 9 to 16 and effect group B follow after the style is there; its number was not
// traced to the numbers of the panel.
const styleParams = [
  { key: 'style.kind', section: 'pedals', group: 'Style', label: 'Style', offset: 0xcf, options: list(['None', 'Style', 'User style']), relayout: true, help: 'The style the unit selects with this one' },
  { key: 'style.number', section: 'pedals', group: 'Style', label: 'Number', offset: 0xd0, min: 0, max: 223, dynamic: (d) => ({ hidden: !d[0xcf], max: d[0xcf] === 2 ? 31 : 223 }) },
];
export const performanceParams = (o) => [playMode, ...styleParams, ...pedalParams(o), ...effectParams(), ...upTo(TRACKS).flatMap((n) => trackParams(n, o))];

/** Settings of the performance being played that the unit takes one by one: [object, first field, offset (of the track for `track`), how many]. */
const LIVE_FX = [[0x13, 0, 0x46, 5], [0x13, 5, 0x50, 5], [0x13, 10, 0x5b, 1], [0x14, 0, 0xb6, 5], [0x14, 5, 0xc0, 5], [0x14, 10, 0xcb, 1]];
const LIVE_TRACK = [[0x16, 0, 0x16, 10], [0x17, 0, 0x20, 2], [0x17, 3, 0x24, 2], [0x18, 0, 0x26, 12], [0x19, 0, 0x32, 7], [0x1a, 0, 0x3a, 7], [0x1b, 0, 0x45, 3], [0x1c, 0, 0x4c, 8]];
/** {object, track, field, bytes} of the message for parameter `p`, or null: heard after it is stored only. */
export function liveOf(p, d) {
  if (p.live) return { object: p.live[0], track: p.live[1], field: p.live[2], bytes: p.live[3](d) };
  const n = Math.floor((p.offset - TRACK) / TRACK_SIZE), at = n < 0 ? p.offset : p.offset - track(n);
  for (const [object, field, from, count] of n < 0 ? LIVE_FX : LIVE_TRACK) if (at >= from && at < from + count) return { object, track: Math.max(0, n), field: field + at - from, bytes: [d[p.offset]] };
  return null;
}

// ------------------------------------------------------------------ global settings, at their place in the unit's global block
export const GLOBAL = 0xe98;
/** [object, field, offset, how many, step from track to track]. The SysEx switch (0A.8) and number (g225h) are never written. */
const G = [[0, 0, 0x10, 2], [2, 0, 0x28, 2], [3, 0, 0x2c, 4], [3, 4, 0x31, 9], [4, 0, 0x3a, 3], [5, 0, 0x41, 3], [7, 0, 0x21a, 2], [8, 0, 0x210, 1], [9, 2, 0x214, 1], [10, 0, 0x21c, 8], [10, 9, 0x227, 2], [11, 0, 0xe84, 10], [12, 0, 0xe8e, 10], [0x11, 0, 0x4bc, 4],
  [0x0d, 0, 0x22a, 4, 4], [0x0f, 0, 0x2bc, 7, 8], [0x10, 0, 0x3bc, 7, 8]];
export function globalPlace(offset) {
  for (const [object, field, from, n, step] of G) for (const t of step ? upTo(TRACKS) : [0]) { const at = offset - from - t * (step ?? 0); if (at >= 0 && at < n) return { object, track: t, field: field + at }; }
  return null;
}
/** What to ask for to read them: [object, track, field, offset, count, what the answer adds to each byte]. */
export const GLOBAL_READS = [[0, 0, 0, 0x10, 4, 0], [2, 0, 0, 0x28, 2, 0], [3, 0, 0, 0x2c, 17, 0], [5, 0, 0, 0x41, 3, 0], [7, 0, 0, 0x21a, 2, 64], [8, 0, 0, 0x210, 1, 0], [9, 0, 2, 0x214, 1, 24], [10, 0, 0, 0x21c, 13, 0], [11, 0, 0, 0xe84, 20, 0], [0x11, 0, 0, 0x4bc, 4, 0],
  [0x0d, 0, 0, 0x22a, 32, 0], [0x0d, 8, 0, 0x24a, 32, 0], ...[0x0f, 0x10].flatMap((o) => [0, 6, 12].map((t) => [o, t, 0, (o === 15 ? 0x2bc : 0x3bc) + 8 * t, t === 12 ? 32 : 48, 5]))];
const TOUCH = list(['Soft', 'Medium soft', 'Medium', 'Medium Hard', 'Hard'], 1);
const SCALES = list(['Equal.', 'Inverse', 'Mean tone', 'Werckmeister', 'Arabian 1', 'Arabian 2', ...upTo(8).map((i) => `User ${i + 1}`)]);
const dB = (v) => `${v - 12} dB`;
/** While Vocal P. is on, the unit gives both inputs the settings of either one, except volume, pan and the switches. */
const vocal = (d) => !!(d[0xe8d] & 2);
export function globalParams({ bassFollow, outs, polarity }) {
  const out = [], P = (group, label, offset, extra, section = 'general') => out.push({ key: `g${offset.toString(16)}${extra.shift ? `.${extra.shift}` : ''}`, section, group, label, offset, ...extra });
  P('Tuning', 'Master pitch', 0x21a, { signed: true, min: -63, max: 63, format: signed }); P('Tuning', 'Keyboard scale', 0x21b, { options: SCALES }); P('Tuning', 'M.Transpose', 0x214, { signed: true, min: -24, max: 24, format: signed, help: 'Semitones' });
  P('Keyboard', 'Velocity', 0x28, { options: TOUCH }); P('Keyboard', 'Touch', 0x29, { options: TOUCH }); P('Keyboard', 'Split point', 0x38, { options: KEYS });
  if (polarity) for (const i of upTo(3)) P('Footswitch polarity', `Footswitch ${i + 1}`, 0x3a + i, { options: list(['Normally closed', 'Normally open']) });
  P('Arrange mode', 'Chord mode', 0x2c, { options: list(['Fix ch.mode', 'Auto ch.mode']), relayout: true });
  P('Arrange mode', 'Up/low-multi', 0x2d, { options: list(['One finger', 'Fingered 1', 'Fingered 2']), ...hide((d) => !d[0x2c]) });
  P('Arrange mode', 'Full Keyboard', 0x2e, { options: list(['Free1', 'Free2'], 3), ...hide((d) => !d[0x2c]) });
  P('Arrange mode', 'Chord type', 0x2f, { options: list(['One finger', 'Fingered 1', 'Fingered 2', 'Free1', 'Free2']), ...hide((d) => !!d[0x2c]) });
  P('Arrange mode', 'Dynamic Arr.', 0x32, SWITCH); P('Arrange mode', 'Autobacking', 0x36, SWITCH); if (bassFollow) P('Arrange mode', 'Bass Follow', 0x33, SWITCH);
  P('Sound', '3D effect', 0x11, { min: 0, max: 24 }); P('Sound', 'Bass', 0x10, { min: 0, max: 24, format: dB });
  P('Display', 'Chord language', 0x41, { options: list(['English', 'Italiano']) }); P('Display', 'Help language', 0x42, { options: list(['English', 'Italiano', 'Deutsch', 'Francais', 'Dutch', 'Espanol']) }); P('Display', 'Display mode', 0x43, { options: list(['Positive', 'Negative']) });
  for (const [i, base] of [[1, 0xe84], [2, 0xe8e]]) {
    const g = `Input ${i}`, I = (label, at, extra) => P(g, label, base + at, extra, 'inputs');
    const both = (label, at, extra) => I(label, at, { ...extra, get: (d) => d[base + at], set: (d, v) => { d[base + at] = v; if (vocal(d)) d[0xe84 + at] = d[0xe8e + at] = v; }, ...(i === 2 ? hide(vocal) : {}) });
    if (i === 1) { I('Mic./Line', 9, { bits: 1, ...SWITCH }); I('Vocal P.', 9, { bits: 1, shift: 1, ...SWITCH, relayout: true, help: 'On: input 2 uses the effect and filter settings of input 1' }); }
    I('Volume', 0, { min: 0, max: 127 }); I('Pan', 7, { signed: true, min: -31, max: 31, format: pan }); both('Eff.GRP', 1, { options: list(['A', 'B']) }); both('E1.Send', 2, { min: 0, max: 127 }); both('E2.Send', 3, { min: 0, max: 127 });
    both('Filter', 4, { options: list(['Off', 'L.P.', 'H.P.', 'B.P.', 'P.B.', 'P.C.']) }); both('Reson.', 6, { min: 0, max: 127 }); both('Cut Off', 5, { min: 0, max: 127 }); if (outs) both('Anl. Out', 8, { options: list(['L+R', '1+2', '1', '2']) });
  }
  const M = (g, label, offset, extra) => P(g, label, offset, extra, 'midi');
  M('General set.', 'Midi clock', 0x210, { options: list(['Internal', 'External']) }); M('General set.', 'Clock send', 0x220, SWITCH); M('General set.', 'Midi merge', 0x221, SWITCH); M('General set.', 'Midi in transpose', 0x222, SWITCH);
  M('General set.', 'Midi in fix velocity', 0x223, { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') }); M('General set.', 'General midi', 0x227, { bits: 1, ...SWITCH }); M('General set.', 'Bank select', 0x228, SWITCH);
  M('General set.', 'SMF save format', 0x227, { bits: 1, shift: 1, options: [[0, '0'], [1, '1']] }); M('General set.', 'SMF load mode', 0x227, { bits: 1, shift: 2, options: list(['Copy 1st bar', 'Normal']) });
  M('Common', 'Common Ch', 0x21c, { options: OFF_CHANNELS }); M('Common', 'Common in', 0x21d, { options: PORTS }); M('Common', 'Common out', 0x21e, { options: PORTS });
  for (const i of [0, 1]) { M('Common', `Chord ch.${i + 1}`, 0x4bc + 2 * i, { options: OFF_CHANNELS }); M('Common', `Chord ch.${i + 1} in`, 0x4bd + 2 * i, { options: list(['1', '2']) }); }
  M('Common', 'Midi lock', 0x21f, { ...SWITCH, help: 'On: every performance uses the channels and filters of this page' });
  for (const n of upTo(TRACKS)) {
    const T = (g, label, offset, extra) => P(g, label, offset, extra, `lock${n + 1}`), at = 0x22a + 4 * n;
    T('Midi channels', 'In port', at, { options: PORTS }); T('Midi channels', 'In channel', at + 1, { options: CHANNELS }); T('Midi channels', 'Out port', at + 2, { options: PORTS }); T('Midi channels', 'Out channel', at + 3, { options: CHANNELS });
    for (const i of upTo(7)) T('In filters', `In ${i + 1}`, 0x2bc + 8 * n + i, { signed: true, options: FILTERS });
    for (const i of upTo(7)) T('Out filters', `Out ${i + 1}`, 0x3bc + 8 * n + i, { signed: true, options: FILTERS });
  }
  return out;
}
export const GLOBAL_SECTIONS = [{ key: 'general', label: 'General' }, { key: 'inputs', label: 'Mic. / Line' }, { key: 'midi', label: 'MIDI' }, ...upTo(TRACKS).map((n) => ({ key: `lock${n + 1}`, label: `Midi lock track ${n + 1}` }))];

// ------------------------------------------------------------------ Init ones of our own
const FRAME = [[0, '030901020401'], [0x19, '01ffffffff'], [0x2d, '640001'], [0x34, '3b'], [0x3e, 'ffffffff07'], [0x5c, '01fb000101'], [0xa2, 'f901f902f903f904f905f906f907f908'], [0xcf, '0000000780'], [0x184, '10'],
  [0x6e6, '7ef17b0f7bea76177f007700307f010160020a010108']];
const TRACK_FRAME = [[0x12, '01'], [0x18, 'f0ff01'], [0x1c, '01'], [0x1f, '3c'], [0x25, '01'], [0x30, '01'], [0x32, 'fbfbfbfbfbfbfbfbfbfbfbfbfbfbfbfb'], [0x42, '010201010101156c007f4040404040404040']];
const lay = (d, at, parts) => { for (const [o, hex] of parts) for (let i = 0; i < hex.length; i += 2) d[at + o + i / 2] = parseInt(hex.slice(i, i + 2), 16); };
export const NAME_LENGTH = 11;
export const performanceName = (d) => nameAt(d, 7, NAME_LENGTH);
export const namePerformance = (d, name) => { d[6] = 32; return putName(d, 7, name, NAME_LENGTH); };
export function initPerformance() {
  const d = new Uint8Array(PERFORMANCE); lay(d, 0, FRAME); namePerformance(d, 'Init');
  d.set([0, 60, 20, 10, 8], 0x46); d.set([8, 0, 5, 40, 8], 0x50); d.set([0, 60, 20, 10, 8], 0xb6); d.set([8, 0, 5, 40, 8], 0xc0);
  d.set([0, 0, 0, 0x80, 0x42, 0x40], 0x62); d.fill(0x80, 0x72, 0x7a);
  for (const at of [0xe4, 0x108, 0x12c, 0x150]) d.fill(at === 0xe4 ? 7 : 2, at, at + 16);
  d[0xf5] = 7; for (const at of [PLAY, 0x11a, 0x13e, 0x162]) d[at] = 3;
  for (const n of upTo(TRACKS)) {
    const t = track(n); lay(d, t, TRACK_FRAME); setTrackSound(d, t, 0, 0); d[0x164 + n] = n; d[0x174 + n] = 0xff;
    d[t + 0x1b] = d[t + 0x1d] = n + 1; d[t + 0x20] = 100; d[t + 0x2b] = 30; d[t + 0x31] = 2;
    d[FROM_KEYS + n] = n ? 3 : 11; d[FROM_MIDI + n] = 11; connect(d, n); // the keyboard plays track 1, MIDI IN all of them
  }
  return d;
}
export const initGlobal = () => {
  const d = new Uint8Array(GLOBAL), put = (at, ...v) => d.set(v.map((x) => x & 255), at);
  put(0x10, 12, 0); put(0x28, 3, 3); put(0x2c, 1, 1, 3, 1); put(0x32, 1, 0, 0, 1, 1, 0, 59); put(0x21d, 1, 1, 0, 1); put(0x227, 1, 1);
  for (const at of [0xe84, 0xe8e]) put(at, 127, 0, 64, 64);
  for (const n of upTo(TRACKS)) { put(0x22a + 4 * n, 1, n + 1, 1, n + 1); d.fill(0xfb, 0x2bc + 8 * n, 0x2c4 + 8 * n); d.fill(0xfb, 0x3bc + 8 * n, 0x3c4 + 8 * n); }
  return d;
};
