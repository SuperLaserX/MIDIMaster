// The XBase09's settings with its display's texts (three digits of seven segments), from its OS 2.09; the names are those on
// its panel and in its manual. The bytes: jomox-xbase09-memory.js.
import * as M from './jomox-xbase09-memory.js';

const { S, P, STEP, STEPS } = M;
/** A knob's byte as the display shows it, 0-127; the unit keeps half steps (its knobs add to what is stored). */
export const half = (v) => `${v >> 1}${v & 1 ? '.5' : ''}`;
const parseHalf = (t) => { const x = Number(String(t).trim().replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 2) : null; };
const KNOB = { min: 0, max: 255, format: half, parse: parseHalf };

// [key, label, how many steps the sound circuit gets of it, what it does], in the order of the bytes and of controllers 100-116
export const SOUNDS = [
  { key: 'bd', label: 'BASS DRUM', at: S.kick, knobs: [
    ['tune', 'Tune', 64, 'How far the pitch drops at the start'], ['pitch', 'Pitch', 256, 'The pitch of the drum'], ['decay', 'Decay', 64, 'How long it sounds'],
    ['harm', 'Harmonics', 64, 'Bends the sine wave: more harmonics'], ['pulse', 'Pulse', 16, 'The pulse in the attack'], ['noise', 'Noise', 16, 'The noise in the attack'],
    ['attack', 'Attack', 16, 'How much of pulse and noise is added'], ['eq', 'EQ', 8, 'A gentle filter over the whole drum']] },
  { key: 'sd', label: 'SNARE DRUM', at: S.snare, knobs: [
    ['tune', 'Tune', 128, 'The pitch of the two oscillators'], ['snap', 'XSnapp', 64, 'How much filtered noise'], ['decay', 'Decay', 64, 'How long the noise sounds'],
    ['detune', 'Detune', 16, 'The oscillators apart'], ['ntune', 'Noise Tune', 64, 'The noise filter; 0 turns the noise off']] },
  { key: 'hh', label: 'HI HAT', at: S.hat, knobs: [
    ['tune', 'Tune', 256, 'The speed of the sample'], ['bal', 'HH Balance', 16, 'CLOSED against OPEN HI HAT'], ['chd', 'CH Decay', 64, 'How long CLOSED HI HAT sounds'], ['ohd', 'OH Decay', 64, 'How long OPEN HI HAT sounds']] },
];
export const CC = 100, LEVEL_CC = 117, LEVEL_AT = M.KIT; // the three level knobs follow the kit on its page
export const KIT_SIZE = M.KIT + 3;
const cc = (at, n) => (v, ctx) => [0xb0 | (ctx?.channel ?? 0) & 15, n, v >> 1 & 127];
export const KIT_PARAMS = [
  ...SOUNDS.flatMap((x) => x.knobs.map(([key, label, steps, help], i) => ({ key: `${x.key}.${key}`, label, group: x.label, offset: x.at + i, ...KNOB, help: `${help}. ${steps} steps in sound`, send: cc(x.at + i, CC + x.at + i) }))),
  ...['BD', 'SD', 'HH'].map((n, i) => ({ key: `level.${n.toLowerCase()}`, label: `${n} Level`, group: 'Level', offset: LEVEL_AT + i, ...KNOB, help: 'As the knob on the panel', send: cc(LEVEL_AT + i, LEVEL_CC + i), generator: false })),
];
/** The controllers of a kit (the levels are not part of one). */
export const kitControllers = (d, ctx) => Array.from({ length: 17 }, (_, i) => cc(i, CC + i)(d[i], ctx));

// ------------------------------------------------------------------ a pattern: 16 steps, each with its own sounds
export const SAMPLES = ['HH', 'CLP', 'CrH', 'rid']; // the choice shown by HH Sample select; and noi
export const SAMPLE_OPTIONS = [[0, 'HH'], [1, 'CLP'], [2, 'CrH'], [3, 'rid'], [4, 'HH rEV'], [5, 'CLP rEV'], [6, 'CrH rEV'], [7, 'noi']];
export const NOTES = ['C', 'd-', 'd', 'E-', 'E', 'F', 'g-', 'g', 'A-', 'A', 'b-', 'b'];
/** A track's note as the display spells it: a flat is a minus, then the octave. */
export const noteText = (v) => `${NOTES[v % 12]}${NOTES[v % 12].length > 1 ? '' : ' '}${Math.floor(v / 12)}`;
const parseNote = (t) => { const m = /^\s*([a-g])\s*([-b#]?)\s*([0-5])\s*$/i.exec(t); if (!m) return null; const n = NOTES.findIndex((x) => x.toLowerCase() === m[1].toLowerCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * Number(m[3]); return n >= 0 && n < 64 ? n : null; };
export const WAVES = ['SuP', 'Sdo', 'tri', 'rCt'], TARGETS = ['bPi', 'Stu', 'SSn', 'Snt', 'Htu', 'LF2'];
const TARGET_HELP = 'bPi BASS DRUM Pitch, Stu SNARE Tune, SSn SNARE XSnapp, Snt SNARE Noise Tune, Htu HI HAT Tune';
const each = (f) => Array.from({ length: STEPS }, (_, k) => f(k, k * STEP));
const bit = (label, group, key, byte, mask, options = [[0, '-'], [1, 'on']]) => each((k, o) => ({ key: `${key}${k + 1}`, label: `Step ${k + 1} ${label}`.trim(), group, offset: o + byte, shift: Math.log2(mask), bits: 1, options }));
const scaleText = M.SCALES.map((s, i) => [i, s.label]);
const PLAYS = 'Plays', STEPSET = 'Pattern';

const patternParams = [
  { key: 'last', label: 'Last Step', group: STEPSET, offset: P.last, min: 1, max: 255, control: 'number', format: (v) => `L${String(v).padStart(2, '0')}`, parse: (t) => Number(String(t).replace(/^\s*l/i, '')), help: 'The length. Over 16 the pattern goes on in the next places of its bank; their steps are edited there' },
  { key: 'scale', label: 'Scale', group: STEPSET, offset: P.scale, options: scaleText, relayout: true, get: (d) => M.scaleOf(d), set: (d, v) => { d.set(M.withScale(d, v)); }, help: 'The length of a step, as the Scale lamps. A change sets Last Step too, as on the unit. 1/32 and 1/16 T take two places' },
];
const plays = [
  ...bit('BASS DRUM', PLAYS, 'bd', S.trig, M.TRIG.bd), ...bit('SNARE DRUM', PLAYS, 'sd', S.trig, M.TRIG.sd),
  ...each((k, o) => ({ key: `hh${k + 1}`, label: `Step ${k + 1} HI HAT`, group: PLAYS, offset: o + S.trig, min: 0, max: 2, options: [[0, '-'], [1, 'CLOSED'], [2, 'OPEN']],
    get: (d) => (d[o + S.trig] & M.TRIG.ch ? 1 : d[o + S.trig] & M.TRIG.oh ? 2 : 0), set: (d, v) => { d[o + S.trig] = d[o + S.trig] & 0xcf | [0, M.TRIG.ch, M.TRIG.oh][v]; } })),
  ...each((k, o) => ({ key: `smp${k + 1}`, label: `Step ${k + 1} HH Sample`, group: PLAYS, offset: o + S.sample, bits: 3, options: SAMPLE_OPTIONS })),
  ...bit('BD Accent', PLAYS, 'abd', S.accent, M.ACCENT.bd), ...bit('SD Accent', PLAYS, 'asd', S.accent, M.ACCENT.sd), ...bit('HH Accent', PLAYS, 'ahh', S.accent, M.ACCENT.hh),
  ...each((k, o) => ({ key: `shu${k + 1}`, label: `Step ${k + 1} Shuffle`, group: PLAYS, offset: o + S.shift, min: -8, max: 8, format: (v) => String(v),
    get: (d) => M.shiftOf(d, k), set: (d, v) => M.setShift(d, k, v), dynamic: (d) => { const h = M.SCALES[M.scaleOf(d)].ticks >> 1; return { min: -h, max: h }; } })),
];
const sounds = SOUNDS.flatMap((x) => x.knobs.flatMap(([key, label], i) => each((k, o) => ({ key: `${x.key}.${key}${k + 1}`, label: `Step ${k + 1} ${label}`, group: x.label, offset: o + x.at + i, ...KNOB }))));
const TRACK = [0, 1, 2].map((t) => `Track ${t + 1}`);
const tracks = TRACK.flatMap((group, t) => [
  { key: `t${t}.ch`, label: 'Channel', group: `${group} out`, offset: P.tracks[t], bits: 4, control: 'list', options: Array.from({ length: 16 }, (_, i) => [i, `C${String(i + 1).padStart(2, '0')}`]), help: 'The MIDI channel it sends on' },
  { key: `t${t}.len`, label: 'Length', group: `${group} out`, offset: P.tracks[t], shift: 7, bits: 1, options: [[1, 'StA'], [0, 'LEo']], help: 'StA: every step starts its note. LEo (legato): the same note on the next step goes on' },
  ...bit('', group, `t${t}.on`, S.track + t, 0x80).map((p) => ({ ...p, label: p.label.replace(/^Step (\d+)$/, 'Step $1 On') })),
  ...each((k, o) => ({ key: `t${t}.note${k + 1}`, label: `Step ${k + 1} Note`, group, offset: o + S.track + t, bits: 6, min: 0, max: 63, format: noteText, parse: parseNote })),
  ...bit('Accent', group, `t${t}.acc`, S.track + t, 0x40),
]);
const lfos = P.lfo.flatMap((l, n) => {
  const group = `LFO ${n + 1}`, at = (key, label, offset, more) => ({ key: `lfo${n + 1}.${key}`, label, group, offset, ...more });
  const targets = TARGETS.slice(0, n ? 5 : 6).map((t, i) => [i, t]);
  return [
    at('wave', 'Waveform', l.wave, { bits: 2, options: WAVES.map((t, i) => [i, t]), help: 'SuP saw up, Sdo saw down, tri triangle, rCt rectangle' }),
    // a number above the list acts as its last entry
    at('target', 'Target', l.target, { options: targets, get: (d) => Math.min(targets.length - 1, d[l.target]), help: `${TARGET_HELP}${n ? '' : ', LF2 the frequency of LFO 2'}` }),
    at('amount', 'Intensity', l.amount, { ...KNOB, help: '0 turns the LFO off' }),
    at('freq', 'Frequency', l.freq, { ...KNOB, help: 'Follows the tempo; the LFOs move only while the pattern plays' }),
    at('sync', 'Sync', l.flags, { shift: 2, bits: 1, options: [[0, 'FrE'], [1, 'SYn']], help: 'SYn: starts again with every hit of its target\'s drum. FrE: runs on' }),
  ];
});
export const PATTERN_PARAMS = [
  ...patternParams.map((p) => ({ ...p, section: 'steps' })), ...plays.map((p) => ({ ...p, section: 'steps' })),
  ...sounds.map((p) => ({ ...p, section: 'sounds' })), ...tracks.map((p) => ({ ...p, section: 'tracks' })), ...lfos.map((p) => ({ ...p, section: 'lfo' })),
];
export const PATTERN_SECTIONS = [{ key: 'steps', label: 'Steps' }, { key: 'sounds', label: 'Step sounds' }, { key: 'tracks', label: 'Track page' }, { key: 'lfo', label: 'LFO page' }];
const wide = (group) => ({ group, wide: true });
export const PATTERN_LAYOUT = [{ group: STEPSET }, wide(PLAYS), ...SOUNDS.map((x) => wide(x.label)), ...TRACK.flatMap((t) => [{ group: `${t} out` }, wide(t)]), { group: 'LFO 1' }, { group: 'LFO 2' }];
const endOf = (d) => Math.min(STEPS, M.lastOf(d));
const lanes = (labels) => Object.fromEntries(labels.map((l) => [l, l]));
export const PATTERN_INFO = {
  [PLAYS]: { note: 'What each step plays. HH Sample: what its HI HAT hit sounds as (rEV backwards; CLP is the Rim Shot when CLOSED, the Hand Clap when OPEN, and only the first turns round). Shuffle: how much later (+) or earlier (-) the step comes, in 1/192 of a bar.',
    steps: { end: endOf, lanes: lanes(['BASS DRUM', 'SNARE DRUM', 'HI HAT', 'HH Sample', 'BD Accent', 'SD Accent', 'HH Accent', 'Shuffle']), height: 40, zero: { Shuffle: 0 }, short: { 'HI HAT': ['-', 'CH', 'OH'], 'HH Sample': ['HH', 'CLP', 'CrH', 'rid', 'HHr', 'CLr', 'Crr', 'noi'] } } },
  ...Object.fromEntries(SOUNDS.map((x) => [x.label, { note: `The knobs of each step, 0-127: heard in PATT and SONG mode. In PERF mode the kit sounds instead.`, steps: { end: endOf, lanes: lanes(x.knobs.map((k) => k[1])), height: 36 }, envelope: false }])),
  ...Object.fromEntries(TRACK.map((t) => [t, { note: 'Notes for another instrument on MIDI OUT. Note: as the display spells it (d-1 is D flat, octave 1; C 0 is MIDI note 36).', steps: { end: endOf, lanes: lanes(['On', 'Note', 'Accent']), height: 48 } }])),
};

// ------------------------------------------------------------------ the unit's settings: shown only
const show = (key, label, group, offset, o) => ({ key, label, group, offset, size: 1, min: 0, max: 255, control: 'list', readOnly: true, ...o });
const { SYS } = M;
export const SETTINGS = [
  show('channel', 'Midi Channel', 'MIDI', SYS.channel, { format: (v) => `C${String((v & 15) + 1).padStart(2, '0')}` }),
  show('mode', 'Midi Mode', 'MIDI', SYS.flags, { shift: 1, bits: 1, options: [[0, 'SM1'], [1, 'SM2']], help: 'SM1: a note for each sound. SM2: ranges of notes that play them at a pitch' }),
  show('clock', 'Clock select', 'MIDI', SYS.flags, { shift: 3, bits: 1, options: [[0, 'int'], [1, 'Mid']] }),
  show('tempo', 'Tempo', 'Playing', SYS.tempo, { format: (v) => String(Math.min(254, v) + 38) }),
  show('metro', 'Metronome', 'Playing', SYS.flags, { shift: 2, bits: 1, options: [[0, 'oFF'], [1, 'on']] }),
  show('btune', 'Pitch knob', 'Playing', SYS.flags, { shift: 4, bits: 1, options: [[0, 'bFr'], [1, 'btn']], help: 'In the Midi Mode list. bFr: free. btn: the BASS DRUM Pitch knob goes in semitones' }),
  show('updown', 'UP / DOWN', 'Playing', SYS.flags, { shift: 5, bits: 1, options: [[0, 'ud'], [1, 'du']] }),
  show('pattern', 'Pattern', 'Chosen', SYS.pattern, { format: (v) => M.AREAS.patterns.name(v & 63) }),
  show('kit', 'Kit', 'Chosen', SYS.kit, { get: (d) => d[SYS.kit] | (d[SYS.flags] & 0x40 ? 0x100 : 0), max: 0x1ff, format: (v) => `${v & 0x100 ? 'r' : 'F'}${String(v & 255).padStart(2, '0')}`, help: 'r: a ROM kit, F: a kit of its own' }),
];
