// Hammond XK-1c: where each value of its memory lies, its live messages, and what this organ has (OS 1.012, docs/devices/hammond-xk1c.md).
// Values are numbered as the OS does: group.index ("09.3" is group 9, value 3), groups in hexadecimal.
import { PATCH, NOW, NOW_TAKEN, patchTag } from './hammond-xk1c-memory.js';
import { organParams, range, ZONES } from './hammond-organ-params.js';

// ------------------------------------------------------------------ where a value lies
const FROM = { '00': 0, '01': 0x16, '02': 0x22, '03': 0x2e, '04': 0x3c, '05': 0x4c, '06': 0x5c, '07': 0x6c, '08': 0x7a, '09': 0x8c, '0A': 0xa2, '1E': 10,
  '0C': 0, '0D': 4, '0E': 0x0c, '0F': 0x14, 10: 0x18, 11: 0x28, 12: 0x2c, '1F': 0x130, 20: 0x136, 21: 0x140 };
const AFTER_WIDE = ['12.1', '12.2', '10.13']; // behind a value of two bytes
const offsetOf = (id) => { const [g, i] = id.split('.'), n = Number(i); return FROM[g] + n + (AFTER_WIDE.includes(id) ? 1 : 0); };

// ------------------------------------------------------------------ the live message of a value: [group, index, form]; form 1: the value; 0: value + 40h
const LIVE = new Map();
const live = (group, g, list, signed = []) => list.forEach((n) => LIVE.set(`${g}.${n}`, [group, n, signed.includes(n) ? 0 : 1]));
live(2, '0F', [0]); [1, 2, 3].forEach((n) => LIVE.set(`0F.${n}`, [2, n + 7, 1]));
live(3, 10, range(0, 11)); LIVE.set('0C.2', [4, 0, 1]);
LIVE.set('12.1', [1, 0, 0]);
live(6, '1E', range(0, 17)); live(7, '07', range(0, 13), [7, 8, 12, 13]); live(8, '03', range(0, 12)); live(9, '08', range(0, 17)); live(0x0a, '0A', range(0, 6));
live(0x20, '00', range(0, 11), [0]); live(0x21, '01', [0, 1, 2], [0]); live(0x22, '02', range(0, 9), [0]); live(0x30, '09', range(0, 21));
ZONES.forEach((g, k) => live(0x40 + k, g, range(0, 15), [8]));
live(0x60, '0E', range(0, 7));
export const P = organParams({
  offsetOf, LIVE, family: 'XK', full: true, size: PATCH, hidden: ['00.21', '03.13', '0A.7'], keys: [36, 96], pedalKeys: [36, 60], zoneKeys: [36, 96, [[97, 'Off']]], fast: 46,
  level: [['09.21', 'Patch level', [0, 127], 'The volume of the whole patch', { control: 'knob' }]], pedalSounds: ['Normal', 'Muted', 'Synth1', 'Synth2'], pedalModes: ['Mono', 'Poly'],
  sources: [[[0, 'Expression pedal'], [1, 'LFO']], [[0, 'Expression pedal'], [1, 'LFO'], [2, 'Note']]], lfo: 1, voices: [], instruments: [], groups: 0,
  favorites: 128, patchTag, nowTaken: NOW_TAKEN, pipesReadOnly: NOW_TAKEN - NOW.pipes,
  settings: {
    transpose: true, masterEq: ['10.8', '10.9', '10.10', '10.6', '10.11', '10.7'], foot: [['Damper', 'Manual bass'], []], ring: 38, dampers: [], keyboard: [], display: [],
    loads: ['Upper drawbars', 'Lower and pedal drawbars', 'Split, manual bass and octaves', 'External zones', 'Patch level and effects', 'Vibrato and Leslie', 'Organ type and percussion', 'Reverb'].map((t, i) => [`0E.${i}`, t]),
    favorites: { label: 'Buttons 1-8', modes: ['Associate', 'Overwrite', 'Locked to 1-8', 'Direct'], list: [['Favorites', range(0, 7).map((i) => `0D.${i}`)]] },
    midiIn: ['Lower', 'Pedal', 'Lower + pedal', 'Sequence', 'Upper', 'Upper + pedal'],
    // the last ones are a table of 2 x 128 values nothing reads
    hidden: [...['0C.0', '0C.1', '0C.3', '10.12', '10.13', '11.3', '12.2', '1F.3', '20.0', '20.9'].map(offsetOf), offsetOf('10.12') + 1, offsetOf('10.13') + 1, ...range(0x30, 0x12f), 0x148, 0x149],
  },
});
