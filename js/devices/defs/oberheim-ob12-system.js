// The system settings of the OB-12 (386 bytes at FA000 of its flash). The unit has no request and no write message for them, so the editor
// presses the keys of the panel by SysEx: SYSTEM > 4-BULK DUMP sends them, and each setting that differs is set on its own page of the
// SYSTEM menu with the cursor and the wheel. The Program key then leaves the menu, and the OS stores the settings by itself.
// docs/devices/oberheim-ob12.md has the proof (its own OS in an emulator).
import * as D from './oberheim-ob12-data.js';
import { programList } from '../generic/program-list.js';

export const KEY = { up: 65, down: 66, escape: 67, enter: 68, left: 61, above: 62, right: 63, below: 64, system: 127, program: 124 };
const press = (k, v = 1) => D.panelKey(k, v), MENU = 137, TAB = 56;
const list = (...t) => t.map((x, i) => [i, x]), ONOFF = { options: list('Off', 'On') }, CHANNEL = { min: 0, max: 15, format: (v) => `${v + 1}` };
const sign = (v) => (v > 0 ? `+${v}` : `${v}`);

// ---------------------------------------------------------------- ranges of a pedal: the byte of every step of the wheel
const E64 = Array.from({ length: 65 }, (_, i) => Math.min(255, 4 * i)), E24 = Array.from({ length: 25 }, (_, i) => Math.round(i * 10.625));
const E200 = Array.from({ length: 201 }, (_, i) => Math.round(i * 1.275));
const E100 = D.STEPS;
/** Function of a system pedal: [name, lowest value on the screen, steps]. */
const PEDAL = [['Disabled', 0, E100], ['Master volume', 0, E100], ['Manual morph', 0, E100], ['Overdrive level', 0, E100], ['Overdrive drive', 0, E64], ['Chorus level', 0, E100], ['Chorus rate', 0, E100], ['Chorus depth', 0, E100], ['Chorus feedback', -100, E200], ['Chorus pre-delay', 0, E100],
  ['Delay level', 0, E100], ['Delay feedback', -100, E200], ['Delay mod depth', 0, E100], ['Delay mod rate', 0, E100], ['Reverb level', 0, E100], ['Reverb pre-delay', 0, E100], ...['Low', 'Mid 1', 'Mid 2', 'Mid 3', 'High'].map((t) => [`${t} level`, -12, E24])];
const stepOf = (steps, v) => { let i = steps.length - 1; while (i > 0 && steps[i] > v) i--; return i; };
const range = (at) => ({ min: 0, max: 255, format: (v) => `${stepOf(E100, v)}`, dynamic: (d) => { const [, low, steps] = PEDAL[d[at]] ?? PEDAL[0]; return { hidden: !d[at], format: (v) => (low ? sign(low + stepOf(steps, v)) : `${stepOf(steps, v)}`) }; }, clicks: (v, d) => stepOf((PEDAL[d[at]] ?? PEDAL[0])[2], v), steps: (d) => (PEDAL[d[at]] ?? PEDAL[0])[2] });

const FOOT = list('Disabled', 'Program up', 'Program down', 'Arpeggio on / off', 'Arpeggio and phrase hold', 'Arpeggio mode up', 'Arpeggio mode down', 'Arpeggio octave up', 'Arpeggio octave down', 'Phrase on / off', 'Motion 1 start / stop', 'Motion 2 start / stop', 'Automatic morph', 'Manual morph', 'Start morph', 'Ribbon hold', 'Ribbon release', 'Overdrive bypass', 'Chorus bypass', 'Delay bypass', 'Reverb bypass', 'Equalizer bypass');
const RATE = { options: list('Off', '0.10x', '0.25x', '0.50x', '0.75x', '1.00x', '2.00x', '4.00x', '8.00x') };
/** One cent a step. */
const TUNE = { min: 0, max: 100, center: 50, unit: 'Hz', format: (v) => (440 * 2 ** ((v - 50) / 1200)).toFixed(1) };
export const SLIDERS = [['LFO 1', 'Rate', 'Fade'], ['Osc common', 'Osc 2 balance', 'Ring mod balance', 'Noise balance', 'Attack', 'Decay', 'Envelope depth'], ['Osc 1', 'Saw level', 'Triangle level', 'Pulse level', 'FM', 'LFO 1 depth', 'Wave control', 'PWM depth'],
  ['Osc 2', 'Saw level', 'Triangle level', 'Pulse level', 'LFO 1 depth', 'Fine', 'Width', 'PWM depth', 'Range'], ['Filter', 'Frequency', 'Keyboard tracking', 'Resonance', 'Attack', 'Decay', 'Sustain', 'Release', 'Envelope depth', 'LFO 1 depth'],
  ['Amplifier', 'Attack', 'Decay', 'Sustain', 'Release', 'Amount', 'LFO 1 depth'], ['LFO 2', 'Rate', 'Depth'], ['Portamento', 'Time'], ['Effects', 'Overdrive', 'Chorus', 'Delay', 'Reverb'], ['Equalizer', 'Low', 'Mid 1', 'Mid 2', 'Mid 3', 'High']];

// ---------------------------------------------------------------- every setting: its byte and its place in the SYSTEM menu
// at: [menu item, tab, row, column]; gate: [byte, value] that shows the row; pick: the place in a list, chosen in the row above
const rows = (section, group, ...l) => l.map(([offset, label, at, spec, more]) => ({ key: `s${offset.toString(16)}`, offset, label, group, section, at, ...spec, ...more }));
const filter = (group, first, tab) => rows('midi', group, [first, 'Notes', [1, tab, 0, 0], ONOFF], [first + 1, 'Program changes', [1, tab, 1, 0], ONOFF], [first + 2, 'Controllers', [1, tab, 1, 1], ONOFF], [first + 3, 'Aftertouch', [1, tab, 2, 0], ONOFF], [first + 4, 'Pitch bend', [1, tab, 2, 1], ONOFF],
  [first + 5, 'SysEx', [1, tab, 3, 0], ONOFF, { readOnly: true, title: 'On ends the link with this editor. Change it on the unit.' }], [first + 6, 'Clock, start and stop', [1, tab, 4, 0], ONOFF]);
const multi = (label, i) => [0x18 + i, label, [1, 1, 1 + i, 0], CHANNEL, { gate: [0x17, 1], dynamic: (d) => ({ hidden: !d[0x17] }) }];
export const MAP_TYPE = 0x2e, MAP_PLACE = 0xae, SLIDER_CC = 0x12f;
export const PARAMS = [
  ...rows('global', 'Tuning and display', [0x17a, 'Master tune', [7, 1, 0, 0], TUNE], [0x07, 'Contrast', [7, 2, 1, 0], { min: 0, max: 15, format: (v) => `${v + 1}` }], [0x08, 'Display', [7, 2, 0, 0], { options: list('Normal', 'Reverse') }]),
  ...rows('global', 'Panel', [0x00, 'Pages stay for', [7, 3, 1, 0], { min: 1, max: 10 }, { title: 'Freeze time: how long the page of a knob stays on the display' }], [0x04, 'Pages change on programs', [7, 3, 0, 0], { options: list('No', 'Yes') }], [0x06, 'Knobs', [7, 3, 2, 0], { options: list('Change at once', 'Wait for the stored value') }, { title: 'Pot link mode: Value or Hook' }], [0x181, 'Local', [2, 3, 0, 0], ONOFF, { readOnly: true, title: 'With Off, OS 1.52 stops answering over MIDI. Change it on the unit.' }]),
  ...rows('global', 'Power on', [0x05, 'Start', [7, 4, 0, 0], { options: list('Standard', 'Slow') }], [0x02, 'Program', [7, 4, 1, 0], programList({ object: 'program', count: 256, label: D.slotName, slot: (v) => [v >> 7, v & 127] })]),
  ...rows('global', 'Digital output', [0x09, 'Output', [6, 1, 0, 0], ONOFF], [0x0a, 'Source', [6, 1, 1, 0], { options: list('Main', 'Aux') }]),
  ...rows('midi', 'Channels', [0x17, 'Mode', [1, 1, 0, 0], { options: list('Global', 'Multi') }, { relayout: true }], [0x1c, 'Channel', [1, 1, 1, 0], CHANNEL, { gate: [0x17, 0], dynamic: (d) => ({ hidden: !!d[0x17] }) }], ...[0, 1, 2, 3].map((i) => multi(`Channel ${i + 1}`, i))),
  ...filter('Keep out (in)', 0x1d, 2), ...filter('Keep out (out)', 0x25, 3),
  ...rows('sync', 'Send clock', [0x162, 'Send', [3, 1, 0, 0], ONOFF], [0x163, 'Source', [3, 1, 1, 0], { options: list('LFO 1', 'LFO 2', 'Arpeggio', 'Phrase recorder') }], [0x164, 'Multiplier', [3, 1, 2, 0], { min: 1, max: 100, format: (v) => `${(v / 10).toFixed(1)}x` }]),
  ...rows('sync', 'Send start and stop', [0x165, 'Send', [3, 2, 0, 0], ONOFF], [0x166, 'Source', [3, 2, 1, 0], { options: list('Arpeggio', 'Phrase recorder', 'Motion 1', 'Motion 2', 'Automatic morph') }], [0x167, 'Stop goes as', [3, 2, 2, 0], { options: list('Stop', 'Continue') }]),
  ...rows('sync', 'Receive start and stop', [0x168, 'Receive', [3, 3, 0, 0], ONOFF], [0x169, 'Starts', [3, 3, 1, 0], { options: list('Motion 1', 'Motion 2', 'Automatic morph') }]),
  ...rows('sync', 'Receive clock', [0x16b, 'Arpeggio', [3, 4, 0, 0], RATE], [0x16c, 'Phrase recorder', [3, 4, 1, 0], RATE], [0x16d, 'Automatic morph', [3, 4, 2, 0], RATE]),
  ...[1, 2].flatMap((n) => rows('foot', `Foot switch ${n}`, [0x16e + 2 * n, 'Polarity', [5, n, 0, 0], { options: list('+', '-') }], [0x16f + 2 * n, 'Function', [5, n, 1, 0], { options: FOOT }])),
  ...[1, 2].flatMap((n) => { const f = 0x171 + 3 * n; return rows('foot', `Pedal ${n}`, [f, 'Function', [5, 2 + n, 0, 0], { options: PEDAL.map(([t], i) => [i, t]) }, { relayout: true }], [f + 1, 'From', [5, 2 + n, 1, 0], range(f), { gate: [f, null] }], [f + 2, 'To', [5, 2 + n, 1, 1], range(f), { gate: [f, null], fromTop: true }]); }),
  ...rows('knobs', 'Panel', [0x12e, 'Knobs send', [2, 1, 0, 0], { options: list('Preset numbers', 'Controllers of your choice') }, { title: 'Preset numbers let the editor follow the knobs.' }], [0x161, 'Keys send SysEx', [2, 2, 0, 0], ONOFF]),
  ...SLIDERS.flatMap(([group, ...l], k) => { const first = SLIDERS.slice(0, k).reduce((n, x) => n + x.length - 1, 0); return rows('knobs', `${group} controllers`, ...l.map((t, i) => [SLIDER_CC + first + i, t, [2, 1, 2, 0], { min: 0, max: 127 }, { gate: [0x12e, 1], pick: first + i }])); }),
  ...rows('map0', 'Program map', [0x2d, 'Program map', [1, 4, 0, 0], ONOFF]),
  ...Array.from({ length: 128 }, (_, i) => rows(`map${i >> 5}`, `Program change ${i + 1}`, [MAP_TYPE + i, 'Plays a', [1, 4, 2, 0], { options: list('Timbre', 'Program') }, { pick: i, relayout: true }],
    [MAP_PLACE + i, 'Place', [1, 4, 3, 0], (() => { const l = (object) => programList({ object, count: 256, label: D.slotName, slot: (v) => [v >> 7, v & 127] }), kind = [l('timbre'), l('program')]; return { options: kind[0].options, dynamic: (d, ctx) => kind[d[MAP_TYPE + i] ? 1 : 0].dynamic(d, ctx) }; })(), { pick: i }])).flat(),
];
export const SECTIONS = [['global', 'Global'], ['midi', 'MIDI'], ['sync', 'Clock and commands'], ['foot', 'Foot controls'], ['knobs', 'Knobs'], ...[0, 1, 2, 3].map((i) => [`map${i}`, i ? `Map ${32 * i + 1}-${32 * i + 32}` : 'Program map 1-32'])].map(([key, label]) => ({ key, label }));

export const init = () => { const d = new Uint8Array(D.SYSTEM); for (const [o, v] of [[0, 4], [4, 1], [5, 1], [6, 1], [7, 9], [9, 1], [0x19, 1], [0x1a, 2], [0x1b, 3], [0x163, 2], [0x164, 10], [0x167, 1], [0x176, 255], [0x179, 255], [0x17a, 50], [0x181, 1]]) d[o] = v; for (let i = 0; i < 128; i++) { d[MAP_TYPE + i] = 1; d[MAP_PLACE + i] = i; } for (let i = 0; i < 50; i++) d[SLIDER_CC + i] = i; return d; };

/** A unit that was never set has 255 for some switches: the OS reads that as On. */
export const clean = (b) => { const d = Uint8Array.from(b); d[0x181] = d[0x181] ? 1 : 0; return d; };

// ---------------------------------------------------------------- the keys
/** The keys that make the unit send its system settings: SYSTEM > 4-BULK DUMP, SECTION = SYSTEM PARAM. (the last one of the wheel), ENTER. */
export const readKeys = () => [...Array(4).fill(press(KEY.escape)), press(KEY.system), press(MENU + 4), ...Array(3).fill(press(KEY.above)), press(KEY.below), press(KEY.up, 100), press(KEY.enter)];
export const done = () => press(KEY.program);
const clicksOf = (p, v, d) => (p.clicks ? p.clicks(v, d) : v - (p.options ? p.options[0][0] : p.min)), countOf = (p) => (p.options ? p.options.length : p.max - p.min + 1);
const wheel = (count, n, top = false) => { const [home, away] = top ? [KEY.up, KEY.down] : [KEY.down, KEY.up]; const out = []; for (let i = 0; i < Math.ceil(count / 100); i++) out.push(press(home, 100)); for (let left = n; left > 0; left -= 100) out.push(press(away, Math.min(100, left))); return out; };
/** The unit keeps the lower end of a pedal at or below its upper end. */
export const fit = (d) => { const o = Uint8Array.from(d); for (const f of [0x174, 0x177]) o[f + 1] = Math.min(o[f + 1], o[f + 2]); return o; };
/** The settings that the keys have to change to make `from` into `to`. What a page does not show (the range of a pedal that is off) stays. */
export const changes = (from, to) => PARAMS.filter((p) => { const o = p.offset, off = p.gate && p.gate[1] === null && !to[p.gate[0]]; return !p.readOnly && !off && from[o] !== to[o] && (!p.clicks || p.clicks(from[o], to) !== p.clicks(to[o], to)); });
/** The keys that change the unit's system settings from `from` to `to`; [] when nothing differs. */
export function writeKeys(from, wanted) {
  const to = fit(wanted);
  const now = Uint8Array.from(from), out = [], pages = new Map();
  for (const p of changes(from, to)) { const k = `${p.at[0]}.${p.at[1]}`; if (!pages.has(k)) pages.set(k, []); pages.get(k).push(p); }
  for (const l of pages.values()) {
    const [m, tab] = l[0].at; let row = 0, col = 0;
    out.push(press(out.length ? KEY.escape : KEY.system), press(MENU + m), press(TAB + tab), press(KEY.left), ...Array(4).fill(press(KEY.above))); // a page keeps its cursor from the last visit
    const wide = new Set(PARAMS.filter((p) => p.at[0] === m && p.at[1] === tab && p.at[3]).map((p) => p.at[2])); // rows of two fields: the column is kept too
    const go = (r, c) => { if (col) { out.push(press(KEY.left)); col = 0; } while (row < r) { out.push(press(KEY.below)); row++; } while (row > r) { out.push(press(KEY.above)); row--; } if (c) { out.push(press(KEY.right)); col = 1; } else if (wide.has(r)) out.push(press(KEY.left)); };
    const set = (p, v) => { go(p.at[2], p.at[3]); out.push(...(p.fromTop ? wheel(300, clicksOf(p, 255, to) - clicksOf(p, v, to), true) : wheel(countOf(p), clicksOf(p, v, to)))); now[p.offset] = v; };
    const gates = [...new Set(l.filter((p) => p.gate && p.gate[1] !== null).map((p) => p.gate[0]))], gate = gates.length ? PARAMS.find((p) => p.offset === gates[0]) : null;
    // a switch that hides the rest of its page: for each of its states the rows of that state, last the state wanted
    const order = gate ? [...gate.options.map((o) => o[0]).filter((v) => v !== to[gate.offset]), to[gate.offset]] : [null];
    for (const state of order) {
      const mine = l.filter((p) => p !== gate && (state === null || !p.gate || p.gate[1] === state));
      if (gate && now[gate.offset] !== state && (mine.length || state === to[gate.offset])) set(gate, state);
      let pick = null;
      for (const p of mine.sort((a, b) => (a.pick ?? -1) - (b.pick ?? -1) || a.at[2] - b.at[2] || a.at[3] - b.at[3])) {
        if (p.pick !== undefined && p.pick !== pick) { go(1, 0); out.push(...(pick === null ? wheel(128, p.pick) : [press(KEY.up, p.pick - pick)])); pick = p.pick; }
        set(p, to[p.offset]);
      }
    }
  }
  return out.length ? [...Array(4).fill(press(KEY.escape)), ...out, done()] : [];
}
/** What n clicks of the wheel make of a setting (demo mode). */
export function turn(p, d, n) {
  const last = p.steps ? p.steps(d).length - 1 : countOf(p) - 1, at = Math.max(0, Math.min(last, clicksOf(p, d[p.offset], d) + n)), o = p.offset;
  d[o] = p.steps ? p.steps(d)[at] : at + (p.options ? p.options[0][0] : p.min);
  for (const f of [0x174, 0x177]) { if (o === f + 1) d[f + 2] = Math.max(d[f + 2], d[o]); if (o === f + 2) d[f + 1] = Math.min(d[f + 1], d[o]); }
}
export const same = (a, b) => !changes(a, b).length;
