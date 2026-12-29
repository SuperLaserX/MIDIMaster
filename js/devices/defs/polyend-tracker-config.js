// Polyend Tracker Mini and Tracker+: the settings of the unit itself, which it keeps on its card as trackerConfig (the first Tracker has them
// inside). A head of 12 bytes, then nine parts, each with its size in front; the names, lists and limits are those of the Config page.
// Compared with the units' own programs in tools/polyend/check_tracker.mjs. docs/devices/polyend-tracker-mini.md.
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import { byte, knob, listed, inDb, number } from './polyend-tracker-instrument.js';
import { fixed } from './polyend-play-protocol.js';
import { performance } from './polyend-tracker-project.js';

export const CONFIG_FILE = 'trackerConfig', CONFIG_SIZE = 0xf4;
const PARTS = [[0xc, 0x10], [0x1c, 8], [0x24, 0xe], [0x32, 0x96], [0xc8, 0x10], [0xd8, 0xc], [0xe4, 8], [0xec, 4], [0xf0, 4]], MAGIC = 'EEPROM', range = (n) => Array.from({ length: n }, (_, i) => i);
/** The places in the file. */
export const G = {
  volume: 0x1b, clockIn: 0x26, clockOut: 0x27, transportIn: 0x28, transportOut: 0x29, notesIn: 0x2a, notesChannel: 0x2b, midiOut: 0x2c, ccIn: 0x2d, ccChannel: 0x2e, middleC: 0x2f, clockShift: 0x30, perfPattern: 0x38, perfEffect: 0x48, perfValues: 0x54, perfSlot: 0xb4, perfOn: 0xc0,
  region: 0xca, brightness: 0xcb, pads: 0xcc, recording: 0xce, presets: 0xcf, numbering: 0xd0, padsPreview: 0xd1, arrangement: 0xd2, topInfo: 0xd3, lineIn: 0xd4, theme: 0xd5, font: 0xd6, preview: 0xd7, fxHelp: 0xda, buttons: 0xdb, metronome: 0xe6, preRoll: 0xe7, beats: 0xe8, beatOf: 0xe9, click: 0xea, slices: 0xf2, audio: 0xf3,
};
/** As the unit makes it; mini: the version of its program, which stands in the file. */
export function initConfig(mini = false) {
  const d = new Uint8Array(CONFIG_SIZE), put = (at, ...v) => d.set(v, at); [...MAGIC].forEach((c, i) => { d[i] = c.charCodeAt(0); }); put(6, 0, 0xa, 0xf4, 0); for (const [at, n] of PARTS) X.set16(d, at, n);
  put(0xe, 1, 1); X.setFloat(d, 0x10, 81); put(0x14, 0x23, 0, 0, 15, 15, 29, 29, 81); put(0x1e, ...(mini ? [2, 2, 1] : [1, 2, 0]), 0xff, 10); d[G.middleC] = 2; d[G.clockShift] = 6; put(0x34, 10, 31, 5);
  for (const k of range(8)) X.set16(d, G.perfPattern + 2 * k, 1); for (const k of range(12)) d[G.perfEffect + k] = k + 1; put(G.brightness, 2, 2); put(G.numbering, 1, 2); put(G.preview, 86); put(G.buttons + 1, 1, 2, 3, 4, 5, 6, 7); put(G.beats, 3, 3, 50); put(G.slices, 8); return d;
}
/** null: no settings, or parts of another size (another version of the program). */
export function readConfig(b) { return b?.length >= CONFIG_SIZE && X.textAt(b, 0, 8) === MAGIC && X.u16(b, 6) === 0xa00 && X.u16(b, 8) === CONFIG_SIZE && PARTS.every(([at, n]) => X.u16(b, at) === n) ? Uint8Array.from(b.subarray(0, CONFIG_SIZE)) : null; }
export const writeConfig = (d) => Uint8Array.from(d);

const IN = ['Off', 'USB', 'MIDI In jack', 'USB + MIDI In jack'], OUT = ['Off', 'USB', 'MIDI Out jack', 'USB + MIDI Out jack'], SYNC = ['Internal', 'USB', 'MIDI In jack'], CHANNEL = ['All', ...range(16).map((k) => `Channel ${k + 1}`)], LEVELS = ['Low', 'Medium', 'High'], onOff = listed(['Off', 'On']), ONE_TO_12 = listed(range(12).map((i) => String(i + 1)));
const PAGES = ['Pattern', 'Instrument Parameters', 'Sample Playback', 'Master', 'Song', 'Sample Loader', 'File', 'Config', 'Perform', 'Sample Editor', 'Sample Recorder', 'Games'], list = (names) => ({ ...listed(names), control: 'list' });
const volumeText = (v) => (v === 81 ? '0.00 dB' : `${fixed(Math.fround(63.5 * Math.fround(v / 100) - 51.5), 2)} dB`);
const one = (key, label, group, how, help) => ({ key, label, group, ...byte(G[key]), ...how, ...(help ? { help } : {}) });
/** The Global page of the Mini or the Tracker+. */
export function configPage({ mini = false, effects = T.PERFORMANCE } = {}) {
  const params = [
    one('volume', 'Master volume', 'Levels', { ...knob(0, 100), format: volumeText, parse: (t) => { const n = number(t); return n == null ? null : Math.max(0, Math.min(100, Math.round((n + 51.5) / 0.635))); } }), one('preview', 'Preview volume', 'Levels', inDb(T.TRACK_DB), 'For samples heard in a list'), one('lineIn', 'Line in', 'Levels', listed(['Stereo', 'Mono left', 'Mono right'])), one('audio', 'USB audio', 'Levels', list(['Off', 'Input', 'Output', 'Input + Output'])),
    one('clockIn', 'Clock in', 'MIDI', listed(SYNC)), one('clockOut', 'Clock out', 'MIDI', list(OUT)), one('transportIn', 'Transport in', 'MIDI', listed(SYNC)), one('transportOut', 'Transport out', 'MIDI', list(OUT)), one('notesIn', 'Notes in', 'MIDI', list(IN)), one('notesChannel', 'Notes in channel', 'MIDI', list(CHANNEL)), one('midiOut', 'MIDI out', 'MIDI', list(OUT)), one('ccIn', 'CC in', 'MIDI', list(IN), 'The Live page and the live values of an instrument need it'), one('ccChannel', 'CC in channel', 'MIDI', list(CHANNEL)),
    one('middleC', 'Middle C', 'MIDI', listed(['C-3', 'C-4', 'C-5', 'C-6'])), one('clockShift', 'Clock correction', 'MIDI', { ...listed(range(13).map((i) => String(i - 6))), control: 'list' }, 'In clock pulses, a sixth of a step each: against a clock that comes late'),
    one('metronome', 'Metronome', 'Metronome', onOff), one('preRoll', 'Pre roll', 'Metronome', onOff), one('beats', 'Beats', 'Metronome', { ...ONE_TO_12, control: 'list' }, 'The upper number of the time signature'), one('beatOf', 'Beat unit', 'Metronome', { ...ONE_TO_12, control: 'list' }, 'The lower number of the time signature'), one('click', 'Volume', 'Metronome', knob(0, 100)),
    one('brightness', 'Display brightness', 'Display', listed(LEVELS)), one('theme', 'Theme', 'Display', listed(['Original', 'Monochrome', 'Anniversary'])), one('font', 'Font', 'Display', listed(['Original', 'New'])), ...(mini ? [] : [one('pads', 'Pads brightness', 'Display', listed(LEVELS)), one('padsPreview', 'Pads preview', 'Display', listed(['Off', 'Track', 'Pattern']), 'The pads show the notes of the line played: of one track or of all')]),
    one('numbering', 'Step numbers', 'Pattern editor', list(['Decimal, from 0', 'Decimal, from 1', 'Hexadecimal'])), one('arrangement', 'Arrangement', 'Pattern editor', list(['Vertical Revolver', 'Vertical Original', 'Horizontal'])), one('topInfo', 'Top line', 'Pattern editor', listed(['Additional info', 'Track names', 'Off'])), one('fxHelp', 'Effect descriptions', 'Pattern editor', onOff, 'In the list of effects'), one('recording', 'Recording', 'Pattern editor', list(['Only notes', 'Microtiming', 'Velocity', 'Microtiming + Velocity']), 'What it keeps of the notes you play'), one('slices', 'Slices made at once', 'Pattern editor', knob(1, 48), 'How many equal slices it makes on Sample Playback'), ...(mini ? [] : [one('region', 'Radio region', 'Pattern editor', listed(['Europe', 'US', 'Australia', 'Japan']))]),
    ...(mini ? range(8).map((k) => ({ key: `fn${k}`, label: `Fn${(k % 4) + 1}${k > 3 ? ' + Shift' : ''}`, group: 'Fn buttons', ...byte(G.buttons + k), ...list(PAGES), relayout: true, set: (d, v) => { const other = range(8).find((j) => j !== k && d[G.buttons + j] === v); if (other != null) d[G.buttons + other] = d[G.buttons + k]; d[G.buttons + k] = v; }, help: 'The page that it opens. A page has one button: the two change places' })) : []),
    one('presets', 'Performance settings', 'Performance', listed(['Global', 'Per project']), 'Global: those below for every project. Per project: those of the Project page'),
  ].map((p) => ({ section: 'unit', ...p }));
  const groups = ['MIDI', 'Levels', 'Metronome', 'Display', 'Pattern editor', ...(mini ? ['Fn buttons'] : []), 'Performance', 'Tracks played', 'Patterns', ...range(12).map((k) => `Place ${k + 1}`)];
  return { params: [...params.map((p) => (p.key === 'presets' ? { ...p, section: 'performance' } : p)), ...performance(effects, { pattern: G.perfPattern, effect: G.perfEffect, values: G.perfValues, slot: G.perfSlot, on: G.perfOn })], sections: [{ key: 'unit', label: 'Unit' }, { key: 'performance', label: 'Performance' }], layout: groups.map((group) => ({ group })), init: () => initConfig(mini) };
}
