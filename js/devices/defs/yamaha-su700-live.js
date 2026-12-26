// Yamaha SU700, live over MIDI: controllers move the values of the track that receives on a channel, a note plays it. One way: the unit has
// no SysEx for its settings and answers nothing. What it takes was tried in its operating system 1.03 (docs/devices/yamaha-su700.md).
//
// The object: 17 controller numbers (Song: SYSTEM, CONTROL NUMBERS), then 17 values for each of the 16 MIDI channels.

import { CONTROLS, DEFAULT_CONTROLS } from './yamaha-su700-files.js';
import { panText } from './yamaha-su700-params.js';

export const COUNT = CONTROLS.length, CHANNELS = 16, SIZE = COUNT * (CHANNELS + 1);
export const at = (ch, i) => COUNT * (ch + 1) + i;
const START = { 0: 100, 1: 64, 2: 64, 4: 45, 5: 64, 6: 25, 10: 64, 11: 64, 12: 127, 13: 16 };
export function init() {
  const d = new Uint8Array(SIZE);
  d.set(DEFAULT_CONTROLS);
  for (let c = 0; c < CHANNELS; c++) for (let i = 0; i < COUNT; i++) d[at(c, i)] = START[i] ?? 0;
  return d;
}
const plus = (v) => (v > 0 ? `+${v}` : String(v));
// pitch: the unit doubles the distance from 64; 127 is its highest, +127
const TEXT = { 1: panText, 2: (v) => plus(v === 127 ? 127 : (v - 64) * 2), 5: (v) => plus(v - 64), 10: (v) => plus(v - 64), 11: (v) => plus(v - 64) };
const GROUP = ['Mix', 'Mix', 'Sound', 'Sound', 'Sound', 'Sound', 'LFO', 'LFO', 'LFO', 'LFO', 'EQ', 'EQ', 'Filter', 'Filter', 'Effects', 'Effects', 'Effects'];
const NUMBERS = [[0, 'Off'], ...Array.from({ length: 119 }, (_, i) => [i + 1, String(i + 1)])];
export const PARAMS = [
  ...Array.from({ length: CHANNELS }, (_, c) => CONTROLS.map((label, i) => ({ key: `c${c}_${i}`, section: `c${c}`, group: GROUP[i], label, offset: at(c, i), min: 0, max: 127, channel: c, control: i === 0 ? 'fader' : undefined, control17: i, format: TEXT[i],
    dynamic: (d) => (d[i] ? {} : { hidden: true }) }))).flat(),
  ...CONTROLS.map((label, i) => ({ key: `n${i}`, section: 'numbers', group: 'Controller numbers', label, offset: i, min: 0, max: 119, options: NUMBERS, number17: i, silent: true, relayout: true })),
];
export const channelLabel = (c) => `Channel ${c + 1}`;
/** The message of one value: a controller, when the song gives it one. */
export function sendParam(p, _v, d) {
  if (p.channel === undefined || !d[p.control17]) return [];
  return [[0xb0 | p.channel, d[p.control17], d[p.offset]]];
}
export const messages = (d, only = null) => PARAMS.flatMap((p) => (only === null || p.channel === only ? sendParam(p, null, d) : []));
/** Controllers put into the data: { data, count }. */
export function apply(msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const m of msgs) if ((m?.[0] & 0xf0) === 0xb0) for (let i = 0; i < COUNT; i++) if (d[i] && d[i] === m[1]) { d[at(m[0] & 15, i)] = m[2] & 127; count++; }
  return { data: d, count };
}
