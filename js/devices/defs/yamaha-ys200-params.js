// Yamaha YS200 / TQ5: parameters outside the 4-operator voice, with the words of the unit's own screens: the effect of a
// voice, the MULTI mode (eight parts), the settings of JOB > MIDI, and a song's setup. Values and limits read from the
// OS and checked in its emulator (tools/yamaha/check_ys200.mjs); docs/devices/yamaha-ys200.md.

import { PRESET_NAMES } from './yamaha-ys200-presets.js';
import { BEATS } from './yamaha-ys200-seq.js';

const opts = (l) => l.map((t, i) => [i, t]);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteName(n)]);
const signed = (v) => `${v > 0 ? '+' : ''}${v}`;
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ effect (type, time, balance)
export const EFFECTS = ['Through', 'Rev. Hall', 'Rev. Room', 'Rev. Plate', 'Delay', 'Delay L/R', 'Streo Echo', 'Dist.+Rev.', 'Dist.+Echo', 'Gate Rev.', 'Reverse Gt'];
/** The time the unit sets with a new type; its balance goes to 50 (Through: 0). */
export const EFFECT_TIME = [0, 20, 12, 15, 15, 64, 75, 20, 75, 21, 21];
const kindOf = (type) => ([4, 5, 6, 8].includes(type) ? 'delay' : type === 9 || type === 10 ? 'room' : 'reverb');
export const timeMax = (type) => ({ delay: 75, room: 27, reverb: 36 }[kindOf(type)]);
const tenth = (x) => `${Math.floor(x / 10)}.${x % 10}`;
/** The time as the unit writes it beside its number. */
export function timeText(type, v) {
  const kind = kindOf(type);
  if (kind === 'delay') return v ? `${4 * v}msec` : '0.1msec';
  if (kind === 'room') return tenth(v + 5);
  return `${tenth(v < 17 ? v + 3 : v < 27 ? 20 + 2 * (v - 17) : v < 33 ? 40 + 5 * (v - 27) : 70 + 10 * (v - 33))}sec`;
}
/** A new effect type, with what the unit sets along. */
export function setEffect(d, at, v) {
  if (d[at] === v) return;
  d[at] = v; d[at + 1] = EFFECT_TIME[v] ?? 0; d[at + 2] = v ? 50 : 0;
}
export function effectParams(at, prefix = 'fx', section = 'voice') {
  const g = 'Effect';
  return [
    { key: `${prefix}_type`, label: 'Effect', offset: at, min: 0, max: 10, group: g, section, options: opts(EFFECTS), relayout: true, fx: 0,
      set: (d, v) => setEffect(d, at, v),
      help: 'A new type starts with its own Time and Balance 50, as on the unit.' },
    { key: `${prefix}_time`, label: 'Time', offset: at + 1, min: 0, max: 75, group: g, section, fx: 1,
      dynamic: (d) => ({ hidden: !d[at], label: kindOf(d[at]) === 'room' ? 'Room size' : 'Time', max: timeMax(d[at]), options: Array.from({ length: timeMax(d[at]) + 1 }, (_, v) => [v, `${timeText(d[at], v)} (${two(v)})`]) }) },
    { key: `${prefix}_bal`, label: 'Balance', offset: at + 2, min: 0, max: 99, group: g, section, fx: 2, dynamic: (d) => ({ hidden: !d[at] }), help: 'How much of the effect is heard.' },
  ];
}

// ------------------------------------------------------------------ voices by bank and number
export const BANKS = [[0, 'Preset'], [1, 'User'], [2, 'Card']];
const LETTER = ['P', 'U', 'C'];
/** The voices of a bank as options; user names once read (the Voice page's list). */
export const voiceOptions = (bank, ctx) => Array.from({ length: 100 }, (_, v) => {
  const name = bank === 0 ? PRESET_NAMES[v] : ctx?.names?.voice?.get?.(`${bank}:${v}`);
  return [v, `${LETTER[bank] ?? '?'}${two(v)}${name ? ` ${String(name).trim()}` : ''}`];
});

// ------------------------------------------------------------------ MULTI (8 parts x 12 bytes)
export const PARTS = 8;
export const PART_SIZE = 12;
export const MULTI_SIZE = PARTS * PART_SIZE;
const free = (d, i, at) => Math.max(0, 8 - Array.from({ length: PARTS }, (_, k) => (k === i ? 0 : d[at(k)])).reduce((a, b) => a + b, 0));
/** The notes of a whole multi as the unit takes them: in order, while some of the 8 are left. */
export function shareNotes(d, step = PART_SIZE) {
  let left = 8;
  for (let i = 0; i < PARTS; i++) { d[i * step] = Math.min(d[i * step], left); left -= d[i * step]; }
  return d;
}
function multiParams() {
  const ps = [];
  for (let i = 0; i < PARTS; i++) {
    const b = i * PART_SIZE;
    const P = (o, key, label, extra) => ps.push({ key: `p${i + 1}_${key}`, label, offset: b + o, group: `Part ${i + 1}`, section: `part${i}`, ...extra });
    P(0, 'notes', 'Max Notes', { min: 0, max: 8, options: opts([...'012345678']), help: 'How many of the 8 notes the part gets: no more than the others leave. 0: it is silent.', after: (d) => { d[b] = Math.min(d[b], free(d, i, (k) => k * PART_SIZE)); } });
    P(3, 'ch', 'Receive Ch', { min: 0, max: 16, options: Array.from({ length: 17 }, (_, c) => [c, c < 16 ? String(c + 1) : 'omni']) });
    P(1, 'bank', 'Voice bank', { min: 0, max: 2, options: BANKS, relayout: true });
    P(2, 'voice', 'Voice No.', { min: 0, max: 99, options: voiceOptions(-1), dynamic: (d, ctx) => ({ options: voiceOptions(d[b + 1], ctx) }), help: 'User names show once read (Voice page, Read names).' });
    P(8, 'vol', 'Volume', { min: 0, max: 99 });
    P(9, 'pan', 'Pan', { min: 0, max: 3, options: opts(['off (no sound)', '< left', 'right >', '< both >']) });
    P(6, 'detune', 'Detune', { min: 0, max: 14, format: (v) => signed(v - 7) });
    P(7, 'shift', 'Note shift', { min: 0, max: 48, format: (v) => signed(v - 24), help: 'The unit sets it back to 0 each time MULTI mode is entered, and has no page for it.' });
    P(4, 'low', 'Limit low', { min: 0, max: 127, options: NOTES });
    P(5, 'high', 'Limit high', { min: 0, max: 127, options: NOTES });
    P(10, 'lfo', 'LFO', { min: 0, max: 3, options: opts(['off', 'LFOa', 'LFOb', 'vib']) });
    P(11, 'res', 'Not used', { min: 0, max: 127, hidden: true, readOnly: true });
  }
  return ps;
}
export const MULTI = multiParams();
/** One part with all 8 notes on channel 1, preset 00. */
export const initMulti = () => Uint8Array.from(Array.from({ length: PARTS }, (_, i) => [i ? 0 : 8, 0, 0, i, 0, 127, 7, 24, 99, 3, 0, 0]).flat());

// ------------------------------------------------------------------ settings (JOB > MIDI, tuning, memory protect)
const CH = Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]);
export const SYSTEM = [
  { key: 'tune', label: 'Tuning', offset: 0, min: 0, max: 127, group: 'Play', format: (v) => signed(v - 64) },
  { key: 'receive', label: 'Receive channel', offset: 1, min: 0, max: 17, group: 'MIDI', options: [...CH, [16, 'omni on'], [17, 'off']], help: 'Also the channel of this editor\'s messages: set MIDI channel on the Connect page to the same. "off" shuts the editor out.' },
  { key: 'transmit', label: 'Transmit channel', offset: 2, min: 0, max: 16, group: 'MIDI', options: [...CH, [16, 'off']], help: '"off": the unit answers no request.' },
  { key: 'protect', label: 'Memory Protect', offset: 3, min: 0, max: 1, group: 'Memory', options: opts(['off', 'on']), help: 'Store switches it off.' },
];

// ------------------------------------------------------------------ song setup (38 bytes)
export const SONG_SIZE = 38;
export const SONG_NAME = 27;
function songParams() {
  const ps = [];
  const P = (key, label, offset, group, extra) => ps.push({ key, label, offset, group, section: 'song', ...extra });
  P('tempo', 'Tempo', 35, 'Song', { min: 0, max: 120, options: Array.from({ length: 121 }, (_, v) => [v, String(v + 60)]) });
  P('beat', 'Beat', 36, 'Song', { min: 0, max: 11, options: BEATS.map(([n, d], i) => [i, `${n}/${d}`]) });
  for (let i = 0; i < 8; i++) P(`name${i + 1}`, `Name character ${i + 1}`, SONG_NAME + i, 'Song', { min: 0, max: 127, hidden: true });
  P('res', 'Not used', 37, 'Song', { min: 0, max: 127, hidden: true, readOnly: true });
  for (const p of effectParams(24, 'fx', 'song')) ps.push(p);
  for (let i = 0; i < 8; i++) {
    const b = i * 3;
    const T = (o, key, label, extra) => ps.push({ key: `t${i + 1}_${key}`, label, offset: b + o, group: `Track ${i + 1}`, section: 'tracks', ...extra });
    T(0, 'notes', 'Max notes', { min: 0, max: 8, options: opts([...'012345678']), help: 'How many of the 8 notes the track gets: no more than the others leave.', after: (d) => { d[b] = Math.min(d[b], free(d, i, (k) => k * 3)); } });
    T(1, 'bank', 'Voice bank', { min: 0, max: 2, options: BANKS, relayout: true });
    T(2, 'voice', 'Voice', { min: 0, max: 99, options: voiceOptions(-1), dynamic: (d, ctx) => ({ options: voiceOptions(d[b + 1], ctx) }) });
  }
  return ps;
}
export const SONG = songParams();
export const initSong = () => { const d = new Uint8Array(SONG_SIZE); d[0] = 8; d.set([...'        '].map(() => 32), SONG_NAME); d[35] = 60; d[36] = 3; return d; };
