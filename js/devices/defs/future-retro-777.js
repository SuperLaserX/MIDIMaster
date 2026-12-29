// Future Retro 777, the reissue with a sequencer that takes controllers and NRPNs: every step of the current pattern, and the settings for
// playing it. It cannot be read: its SysEx format is not published. fromDocs. See docs/devices/future-retro-777.md.
//   NRPN: CC 99 = field 1-13, CC 98 = step 0-15, CC 6 = value

import { openTable, fx, sw, simulateAll } from './cc-unknown.js';
import { steps, chan, ONOFF, CENTER } from './cc-live.js';

const run = (n, f) => Array.from({ length: n }, (_, i) => f(i)), whole = (t) => { const m = /[+-]?\d+/.exec(t); return m ? Number(m[0]) : null; };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = ['Off', 'Major', 'Nat.Minor', 'Har.Minor', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Locrian', 'Maj.Penta', 'Min.Penta', 'Maj.Hungarian', 'Min.Hungarian', 'Roma', 'Lydian Aug', 'Lydian Dim', 'Ukrain.Dorian', 'Octatonic 1', 'Octatonic 2', 'Hirajoshi', 'In', 'Insen', 'Iwato', 'Yo', 'Arabic',
  'MajorTriad', 'MinorTriad', 'Dim.Triad', 'Aug.Triad', 'Sus4Triad', 'Sus2Triad', 'Major7th', 'Dom.7th', '7b5', 'Minor7th', 'HalfDim.7th', 'Dim.7th', 'Min-Maj7th', 'Major6th', 'Minor6th', '7b9', 'Ninth', '7#9', 'Maj7#11', 'Maj6-9', 'Min6-9', 'm-maj7-9', 'Eleventh', 'Thirteenth', '13#11'];
const NOTE = { format: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) + 1}`, parse: (t) => { const m = /^\s*([A-G])([#b]?)(\d)\s*$/i.exec(t); if (!m) return null; return NOTES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) - 1); } };
/** 1 to 100 are per cent, 101 to 108 every 2nd to 9th time; named: texts of single values. */
const chance = (named) => ({ max: 108, format: (v) => named[v] ?? (v > 100 ? `1/${v - 99}` : `${v}%`), parse: (t) => { const s = String(t).trim().toLowerCase(), k = Object.keys(named).find((n) => named[n].toLowerCase() === s), m = /^1\s*\/\s*([2-9])$/.exec(s); return k !== undefined ? Number(k) : m ? Number(m[1]) + 99 : whole(s); } });
const semitones = { max: 72, def: 36, format: (v) => (v > 36 ? `+${v - 36}` : String(v - 36)), parse: (t) => { const n = whole(t); return n === null ? null : n + 36; } }, FIXED = { generator: false };
/** Fields of a step: key, label, the number in CC 99, the setting. */
export const FIELDS = [
  ['pitch', 'Pitch', 1, { max: 63, def: 24, ...NOTE }], ['active', 'Gate on', 9, { ...ONOFF, def: 1 }], ['gate', 'Gate length', 2, { min: 1, max: 100, def: 75, format: (v) => `${v}%`, parse: whole }],
  ['tie', 'Tie', 10, { ...ONOFF, ...FIXED }], ['accent', 'Accent', 11, ONOFF], ['glide', 'Glide', 12, ONOFF], ['slide', 'Slide', 13, { ...ONOFF, ...FIXED }],
  ['gprob', 'Gate chance', 3, { min: 1, def: 100, ...chance({ 100: 'Always' }), ...FIXED }], ['pprob', 'Pitch chance', 4, { def: 0, ...chance({ 0: 'Off' }), ...FIXED }], ['low', 'Pitch range, low', 5, { ...semitones, ...FIXED }], ['high', 'Pitch range, high', 6, { ...semitones, ...FIXED }],
  ['hits', 'Ratchets', 7, { min: 1, max: 9, def: 1, format: (v) => (v === 1 ? 'Off' : String(v)), parse: (t) => (/off/i.test(t) ? 1 : whole(t)), ...FIXED }], ['rprob', 'Ratchet chance', 8, { min: 1, def: 100, ...chance({}), ...FIXED }],
];
export const STEP_ROWS = FIELDS.flatMap(([key, label, n, more]) => run(16, (i) => ({ key: `${key}${i + 1}`, section: 'all', group: 'Steps', label: `Step ${i + 1} ${label}`, nrpn: [n, i], ...more })));

const one = (v) => String(v + 1), counted = (max, more) => ({ max, format: one, parse: (t) => { const n = whole(t); return n === null ? null : n - 1; }, ...more }), percent = { format: (v) => `${Math.round((v / 127) * 100)}%`, parse: (t) => { const n = whole(t); return n === null ? null : Math.round((n / 100) * 127); } };
const swing = { def: 64, format: (v) => `${(v <= 64 ? (v / 64) * 50 : 50 + ((v - 64) / 63) * 50).toFixed(1)}%`, parse: (t) => { const m = /\d+(?:[.,]\d+)?/.exec(t); if (!m) return null; const x = Number(m[0].replace(',', '.')); return Math.round(x <= 50 ? (x / 50) * 64 : 64 + ((x - 50) / 50) * 63); } };
const row = (key, group, label, cc, more) => fx(key, 'all', group, label, cc, more);
export const PLAY_ROWS = [
  { key: 'tempo', section: 'all', group: 'Time', label: 'Tempo', cc2: [20, 52], min: 100, max: 9999, def: 1200, format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const m = /\d+(?:[.,]\d+)?/.exec(t); return m ? Math.round(Number(m[0].replace(',', '.')) * 10) : null; }, ...FIXED },
  row('swing', 'Time', 'Swing', 102, { ...swing, help: '50% is straight' }), row('timing', 'Time', 'Step timing', 103, { max: 30, def: null, ...FIXED, help: 'The note value of a step, from the longest at 0 to the shortest at 30' }), row('signature', 'Time', 'Time signature', 119, { max: 10, def: null, ...FIXED, help: 'It changes at the next start of the loop. The manual does not name the values' }),
  row('gate', 'Time', 'Gate scale', 72, { ...CENTER, help: 'Shorter or longer gates of all steps. Never stored' }),
  row('scale', 'Pitch', 'Scale', 104, { ...steps(...SCALES.map((n, i) => [i, n])), control: 'list', def: 0 }), row('root', 'Pitch', 'Root', 105, { ...steps(...NOTES.map((n, i) => [i, n])), def: 0 }), row('transpose', 'Pitch', 'Transpose', 106, semitones),
  row('first', 'Loop', 'First step', 107, counted(15, { def: 0, ...FIXED, help: 'After the last step the loop plays backwards' })), row('last', 'Loop', 'Last step', 108, counted(15, { def: 15, ...FIXED })),
  row('direction', 'Loop', 'Direction', 112, { ...steps([0, 'Forward'], [64, 'Reverse']), def: 0 }), sw('pendulum', 'all', 'Loop', 'Pendulum', 113, { def: 0 }),
  sw('remix', 'all', 'Remix', 'Remix', 111, { def: 0 }), row('x', 'Remix', 'Remix X', 109, { max: 15, def: 0 }), row('y', 'Remix', 'Remix Y', 110, { max: 15, def: 0 }),
  ...['pitches', 'gates', 'accents', 'glides'].map((n, i) => row(`p.${n}`, 'Randomize', `Random ${n}`, 114 + i, { ...percent, def: 64, help: 'How much "Randomize now" changes' })),
];
const stepsT = openTable(STEP_ROWS), play = openTable(PLAY_ROWS);
/** Pattern 0-255: bank select, then a program change. */
export const choose = (n, ch) => [[0xb0 | ch, 0, n >> 7], [0xc0 | ch, n & 127]];

const list = (n, f) => run(n, (i) => ({ value: String(i), label: f(i) }));
const pick = (blank) => ({ label: 'Select a pattern...', title: 'Selects a stored pattern. All settings are "?" then', run: async (api) => {
  const f = await api.form('Select a pattern', [{ key: 'b', label: 'Bank', type: 'select', value: '0', options: list(16, one) }, { key: 'n', label: 'Pattern', type: 'select', value: '0', options: list(16, one) }], 'Select', 'The unit needs Program Change on, and works in Pattern mode. Changes of the Playing page are lost unless you save the pattern on the unit.');
  if (!f) return; for (const m of choose(16 * (Number(f.b) & 15) + (Number(f.n) & 15), chan(api.ctx))) api.send(m); api.setData(blank());
} });
const CHOICES = [[15, 'All'], [1, 'Pitches'], [2, 'Gates'], [4, 'Accents'], [8, 'Glides'], [3, 'Pitches and gates'], [12, 'Accents and glides']];
const randomize = { label: 'Randomize now...', title: 'The unit makes new random steps in the loop', run: async (api) => {
  const f = await api.form('Randomize now', [{ key: 'n', label: 'New', type: 'select', value: '15', options: CHOICES.map(([v, label]) => ({ value: String(v), label })) }], 'Randomize', 'It changes the steps of the loop in the pattern that plays. The Steps page cannot follow that. Saving is up to you.');
  if (f) api.send([0xb0 | chan(api.ctx), 118, Number(f.n) & 15]);
} };
const LANES = Object.fromEntries(FIELDS.map(([, label]) => [label, label]));
const ZERO = Object.fromEntries(['Gate on', 'Tie', 'Accent', 'Glide', 'Slide', 'Pitch range, low', 'Pitch range, high'].map((l) => [l, -1])); // below the lowest value: "?" has no bar

export default {
  coverage: 'The sequencer of the 777, live: all 13 settings of each of the 16 steps of the current pattern, the settings for playing it, and the choice of the 256 patterns. The analog voice is set by its knobs only. The unit cannot be read: a setting is unknown ("?") until it is set here. Its SysEx format is not published. Built from the manual, not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false, minGap: 5,
  unitSetup: [
    { name: 'MIDI Channel', value: 'the channel on this page', where: 'SONG, then ACCENT/MIDI', need: 'everything.', required: true }, { name: 'CC Edit', value: 'on', where: 'Global Settings', need: 'all controls.', required: true, more: 'It is on when the unit leaves the factory.' },
    { name: 'Program Change', value: 'on', where: 'SONG, then ACCENT/MIDI', need: 'Select a pattern.' },
  ],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => simulateAll({ steps: stepsT, play }),
  panelDump: { text: 'Press SONG, then GLIDE/SYSEX, choose Send Pattern, Send Bank or Send Song, and hold the Data encoder', quiet: 3000, expect: 1 },
  objects: [
    stepsT.page({ key: 'steps', page: 'Steps', icon: '▦', label: 'Steps', unit: '777', follows: false, mainlib: false, cols: 1, note: 'The unit stores each change in the current pattern at once.', send: { title: 'Replaces these steps in the current pattern. The unit stores them', memory: true }, actions: [pick(stepsT.init)],
      layout: [{ group: 'Steps', wide: true }], groupInfo: { Steps: { note: 'One column is one step. Chances: per cent, or every 2nd to 9th loop (1/2 to 1/9).', steps: { lanes: LANES, zero: ZERO } } } }),
    play.page({ key: 'play', page: 'Playing', icon: '▶', label: 'Playing', unit: '777', follows: false, mainlib: false, note: 'These changes are not stored: save the pattern on the unit (press TIME/COPY twice) to keep them.', actions: [randomize, pick(play.init)] }),
  ],
  midiNotes: ['Notes 24 to 87 play the voice when Clock Source is MIDI and the sequencer is stopped. A high velocity is an accent, overlapping notes glide.', 'Program Change 0 to 127 selects patterns 1 to 128, after Bank Select 1 patterns 129 to 256.', 'To put a dump back: SX Receive ON and the same Device ID on the unit.'],
  _test: { steps: stepsT, play },
};
