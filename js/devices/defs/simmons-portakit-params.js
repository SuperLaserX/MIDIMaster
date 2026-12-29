// Simmons Portakit: the settings of its pages, with the words of its display where it has them.
import * as F from './simmons-portakit-format.js';

const upTo = (n, f) => Array.from({ length: n }, (_x, i) => f(i)), n2 = (v) => String(v).padStart(2, '0');
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** As on the display: 60 is C3. */
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
/** The pads, in the order of the memory. */
export const PAD_NAMES = ['Cym-2', 'Perc3', 'Perc4', 'Bass', 'Perc2', 'Perc1', 'Rim', 'Tom-1', 'Snare', 'Tom-3', 'Tom-2', 'HH-Op', 'HH-Cd', 'CymFx'];
export const TRIGGER_NAMES = PAD_NAMES.slice(0, F.TRIGGERS);
export const HIDDEN = 'Not on the display';
export const kitLabel = (i) => n2(i + 1), channels = upTo(16, (i) => [i, `Channel ${i + 1}`]), numbers = (n, from, text) => upTo(n, (i) => [i + from, text(i + from)]);
const NOTE_LIST = numbers(128, 0, (v) => `${noteName(v)} (${v})`), PROGRAMS = numbers(128, 0, (v) => String(v + 1));
const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const MODES = [[0, 'Note'], [1, 'Echo'], [2, 'Chord'], [3, 'Sequence']], EFFECTS = [[0, 'Pitch bend up'], [1, 'Pitch bend down'], [2, 'Aftertouch'], [3, 'Controller'], [4, 'Guitar damp'], [5, 'Off']];

// ------------------------------------------------------------------ kits
const setProgram = (d, p, v) => { const ch = d[F.at('channel', p)]; for (let q = 0; q < F.PADS; q++) if (d[F.at('channel', q)] === ch) d[F.at('program', q)] = v; };
const PAD_FIELDS = [
  ['notes', 'mode', 'Mode', { options: MODES }],
  ['notes', 'channel', 'Channel', { options: channels, set: (d, v, p) => { const like = upTo(F.PADS, (q) => q).find((q) => q !== p && d[F.at('channel', q)] === v); d[F.at('channel', p)] = v; if (like !== undefined) d[F.at('program', p)] = d[F.at('program', like)]; }, relayout: true }],
  ['notes', 'note', 'Note', { options: NOTE_LIST, help: 'Chord mode: the lowest note, up to 115.' }],
  ['notes', 'chord', 'Chord', { options: [[0, 'Major'], [1, 'Minor'], [2, 'Major 7'], [3, 'Minor 7']], help: 'Chord mode only. Program 1.6 plays Major 7 with a minor third and Minor 7 with a major third (C Eb G B and C E G B).' }],
  ['notes', 'sequence', 'Sequence', { options: numbers(F.SEQS, 0, (v) => n2(v + 1)), help: 'Sequence mode only.' }],
  ['notes', 'program', 'Program', { options: PROGRAMS, set: (d, v, p) => setProgram(d, p, v), relayout: true, help: 'Sent when the kit is selected. One for all pads of a MIDI channel.' }],
  ['touch', 'curve', 'Curve', { options: numbers(10, 0, (v) => String(v + 1)) }],
  ['touch', 'minimum', 'Minimum', { min: 0, max: 99, help: 'The lowest velocity the pad sends.' }],
  ['touch', 'dynamic', 'By velocity', { options: [[0, 'Off'], [1, 'On']], help: 'Note and Chord: a soft hit gives a shorter note. Echo: each repeat is softer. Sequence: the hit sets how loud it plays.' }],
  ['time', 'duration', 'Length', { min: 0, max: 255, help: 'In 1/48 of a quarter note. Note and Chord: how long the notes last. Echo: the time between repeats.' }],
  ['time', 'repeats', 'Repeats', { min: 1, max: 16, help: 'Echo mode only.' }],
  ['time', 'transpose', 'Transpose', { min: -24, max: 24, format: signed, get: (d, p) => (d[F.at('transpose', p)] << 24) >> 24, set: (d, v, p) => { d[F.at('transpose', p)] = v & 255; }, help: 'In semitones. Sequence mode only.' }],
  ['time', 'once', 'Sequence plays', { options: [[0, 'Until hit again'], [1, 'Once']], help: 'Sequence mode only.' }],
  ['hidden', 'unused', 'Value', { min: 0, max: 255, help: 'Kept and copied by the unit, but used nowhere in its program.' }],
];
export const KIT_PARAMS = [
  { section: 'kit', group: 'Effect pad', key: 'effect', label: 'Effect', offset: 9, size: 1, options: EFFECTS, help: 'What pressure on the effect pad sends.' },
  { section: 'kit', group: 'Effect pad', key: 'effectChannel', label: 'Channel', offset: 8, size: 1, options: channels },
  { section: 'kit', group: 'Effect pad', key: 'effectCC', label: 'Controller', offset: 10, size: 1, options: numbers(100, 0, (v) => String(v)), help: 'With Effect on Controller. The panel goes up to 95.' },
  { section: 'kit', group: 'Tempo', key: 'loadTempo', label: 'Tempo of the kit', options: [[0, 'Keep the tempo'], [1, 'Set the tempo']], relayout: true, get: (d) => (d[11] <= 200 ? 1 : 0), set: (d, v) => { d[11] = v ? (d[11] <= 200 ? d[11] : 80) : 201; }, help: 'What happens to the tempo when the kit is selected.' },
  { section: 'kit', group: 'Tempo', key: 'tempo', label: 'BPM', min: 40, max: 240, get: (d) => (d[11] <= 200 ? d[11] : 80) + 40, set: (d, v) => { d[11] = v - 40; }, dynamic: (d) => ({ hidden: d[11] > 200 }) },
  ...upTo(F.PADS, (p) => PAD_FIELDS.map(([section, field, label, x]) => {
    const { get, set, ...more } = x, offset = F.at(field, p), o = { section, group: PAD_NAMES[p], key: `${field}${p}`, label, ...more };
    if (field === 'dynamic' && p === F.PADS - 1) return { ...o, options: [...x.options, [F.UNKNOWN, 'As on the unit']], offset, size: 1, help: `${x.help} The unit does not send this one: it stays as it is until you choose.` };
    return get || set ? { ...o, get: (d) => (get ? get(d, p) : d[offset]), set: (d, v) => set(d, v, p) } : { ...o, offset, size: 1 };
  })).flat(),
];

// ------------------------------------------------------------------ songs
const { S } = F;
export const SONG_PARAMS = [
  { section: 'song', group: 'Song', key: 'events', label: 'Events', min: 1, max: F.EVENTS, relayout: true, get: (d) => Math.min(F.EVENTS, d[S.count] + 1), set: (d, v) => { d[S.count] = v - 1; }, help: 'A foot switch or the panel goes from one to the next.' },
  ...upTo(F.EVENTS, (e) => [
    { key: `kit${e}`, label: 'Kit', options: [[-1, 'No change'], ...numbers(F.KITS, 0, kitLabel)], get: (d) => (d[S.useKit + e] ? Math.min(F.KITS - 1, d[S.kit + e]) : -1), set: (d, v) => { d[S.useKit + e] = v < 0 ? 0 : 1; if (v >= 0) d[S.kit + e] = v; } },
    { key: `command${e}`, label: 'Send', options: [[3, 'Nothing'], [2, 'Start'], [1, 'Stop'], [0, 'Continue']], offset: S.command + e, size: 1 },
    { key: `select${e}`, label: 'Song select', options: [[0x80, 'Off'], ...(e === F.EVENTS - 1 ? [[F.UNKNOWN, 'As on the unit']] : []), ...numbers(128, 0, (v) => String(v))], offset: S.select + e, size: 1, ...(e === F.EVENTS - 1 ? { help: 'The unit does not send this one: it stays as it is until you choose.' } : {}) },
  ].map((p) => ({ section: 'song', group: `Event ${e + 1}`, dynamic: (d) => ({ hidden: e > d[S.count] }), ...p }))).flat(),
];

// ------------------------------------------------------------------ trigger inputs
export const SETTING_PARAMS = upTo(F.TRIGGERS, (i) => [
  { section: 'triggers', key: `gain${i}`, label: 'Gain', options: [[1, 'P (the pad itself)'], ...numbers(8, 0, (v) => String(v + 1)).map(([v, l]) => [v * 32, l])], offset: i, size: 1, help: 'P: the built-in pad. 1 to 8: the external trigger input, with this gain.' },
  { section: 'learned', key: `scan${i}`, label: 'Scan time', min: 0, max: 255, offset: 6 + i, size: 1 },
  { section: 'learned', key: `decay${i}`, label: 'Decay', min: 0, max: 255, offset: 12 + i, size: 1 },
  { section: 'learned', key: `mask${i}`, label: 'Mask time', min: 0, max: 255, offset: 18 + i, size: 1 },
].map((p) => ({ group: TRIGGER_NAMES[i], ...p }))).flat();

// ------------------------------------------------------------------ sequences
const { Q } = F;
export const SEQ_PARAMS = [
  { group: 'Sequence', key: 'bars', label: 'Bars', min: 1, max: 255, offset: Q.bars, size: 1 },
  { group: 'Sequence', key: 'num', label: 'Beats in a bar', min: 1, max: 16, offset: Q.num, size: 1 },
  { group: 'Sequence', key: 'den', label: 'Beat', options: [[2, '1/2'], [4, '1/4'], [8, '1/8']], offset: Q.den, size: 1 },
  { group: 'Sequence', key: 'tempo', label: 'Tempo', min: 40, max: 240, get: (d) => Math.min(200, d[Q.tempo]) + 40, set: (d, v) => { d[Q.tempo] = v - 40; }, unit: ' BPM' },
  { group: 'Sequence', key: 'res', label: 'Resolution', options: [[0, 'Low'], [1, 'High']], offset: Q.res, size: 1, help: 'RES on the unit, L or H: High counts in smaller steps than a beat. It does not change how the sequence plays.' },
];
