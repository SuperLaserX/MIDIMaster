// MiniFreak 5.0.1: the controls it takes as control changes, and the choices made on its panel that name them.
// Free of any transport: another way to reach the unit can use the same tables (docs/devices/arturia-minifreak.md).
//
// Data: one byte 0-127 for each control of CONTROLS, then the panel choices (LOCAL), which the unit neither sends nor takes
// over MIDI: they pick the right names and values here.

import { TABLES, OSC1, OSC2, FX, FIXED, CYC } from './arturia-minifreak-data.js';

const RAW = -1; // no number on the display: the MIDI value
// [key, control change, group, the unit's own number of the parameter ([group, id], what the emulator test compares)]
export const CONTROLS = [
  ['tune1', 70, 'Osc 1', ['syn', 1]], ['wave1', 14, 'Osc 1', ['syn', 4]], ['timbre1', 15, 'Osc 1', ['syn', 5]], ['shape1', 16, 'Osc 1', ['syn', 6]], ['volume1', 17, 'Osc 1', ['syn', 10]],
  ['tune2', 73, 'Osc 2', ['syn', 11]], ['wave2', 18, 'Osc 2', ['syn', 14]], ['timbre2', 19, 'Osc 2', ['syn', 15]], ['shape2', 20, 'Osc 2', ['syn', 16]], ['volume2', 21, 'Osc 2', ['syn', 20]],
  ['cutoff', 74, 'Filter', ['syn', 25]], ['reso', 71, 'Filter', ['syn', 26]], ['envamt', 24, 'Filter', ['syn', 27]], ['veloenv', 94, 'Filter', ['syn', 198]],
  ['attack', 80, 'Envelope', ['syn', 29]], ['decay', 81, 'Envelope', ['syn', 30]], ['sustain', 82, 'Envelope', ['syn', 31]], ['release', 83, 'Envelope', ['syn', 32]],
  ['cycrise', 76, 'Cycling Env', ['syn', 39]], ['cycfall', 77, 'Cycling Env', ['syn', 40]], ['cychold', 78, 'Cycling Env', ['syn', 41]], ['cycrisec', 68, 'Cycling Env', ['syn', 42]], ['cycfallc', 69, 'Cycling Env', ['syn', 43]],
  ['lfo1rate', 85, 'LFO', ['syn', 48]], ['lfo2rate', 87, 'LFO', ['syn', 55]],
  ['fx1time', 22, 'FX 1', ['fx', 2]], ['fx1intensity', 23, 'FX 1', ['fx', 3]], ['fx1amount', 25, 'FX 1', ['fx', 4]],
  ['fx2time', 26, 'FX 2', ['fx', 11]], ['fx2intensity', 27, 'FX 2', ['fx', 12]], ['fx2amount', 28, 'FX 2', ['fx', 13]],
  ['fx3time', 29, 'FX 3', ['fx', 20]], ['fx3intensity', 30, 'FX 3', ['fx', 21]], ['fx3amount', 31, 'FX 3', ['fx', 22]],
  ['glide', 5, 'Play', ['syn', 21]], ['macro1', 117, 'Play', ['syn', 61]], ['macro2', 118, 'Play', ['syn', 62]],
  ['gate', 115, 'Play', ['seq', 3]], ['spice', 116, 'Play', ['seq', 29]], ['volume', 7, 'Play', ['ctl2', 41]],
];
export const LIVE = CONTROLS.length;
const LOCAL = ['osc1', 'osc2', 'fx1', 'fx1p', 'fx2', 'fx2p', 'fx3', 'fx3p', 'lfo1', 'lfo2', 'cyc', 'cycSync', 'glideSync', 'presetHi', 'presetLo'];
export const SIZE = LIVE + LOCAL.length;
export const AT = Object.fromEntries([...CONTROLS.map(([k], i) => [k, i]), ...LOCAL.map((k, i) => [k, LIVE + i])]);
export const BY_CC = new Map(CONTROLS.map(([, cc], i) => [cc, i]));
export const PRESETS = 512;

const FIXED_LABEL = { tune1: 'Semitones', tune2: 'Semitones', lfo1rate: 'LFO1 Rate', lfo2rate: 'LFO2 Rate', macro1: 'Macro 1', macro2: 'Macro 2', gate: 'Gate Length', spice: 'Spice', volume: 'Pre Master Volume' };
const within = (list, i) => list[Math.min(list.length - 1, i)];

/** [label, table] of a control as the unit shows it with the panel choices in d. */
export function shown(d, key) {
  const a = (k) => d[AT[k]];
  const m = /^(wave|timbre|shape)([12])$/.exec(key);
  if (m) return within(m[2] === '1' ? OSC1 : OSC2, a(`osc${m[2]}`))[1 + ['wave', 'timbre', 'shape'].indexOf(m[1])];
  const f = /^fx([123])(time|intensity|amount)$/.exec(key);
  if (f) return within(within(FX, a(`fx${f[1]}`))[2], a(`fx${f[1]}p`))[['time', 'intensity', 'amount'].indexOf(f[2])];
  if (key.startsWith('cyc')) return CYC[Math.min(2, a('cyc'))][a('cycSync') & 1][['cycrise', 'cycfall', 'cychold', 'cycrisec', 'cycfallc'].indexOf(key)];
  if (key === 'lfo1rate' || key === 'lfo2rate') return [FIXED_LABEL[key], FIXED[key.slice(0, 4)][a(key.slice(0, 4)) & 1][1]];
  if (key === 'glide' && a('glideSync')) return FIXED.glideSync;
  const x = FIXED[key];
  return [FIXED_LABEL[key] ?? x[0], x ? x[1] : RAW];
}

// a text that stands on both sides of the middle (Raster's Start: 100 .. 0 .. 100) gets its side
const tables = TABLES.map((t) => {
  const twice = t.some((x, i) => i && x !== t[i - 1] && t.indexOf(x) < i);
  return twice ? t.map((x, i) => (i < 63 ? `${x} left` : i > 64 ? `${x} right` : x)) : t;
});
export const textOf = (table, v) => (table === RAW ? String(v) : tables[table][v & 0x7f]);
const runs = tables.map((t) => { const r = []; t.forEach((x, i) => { if (i && t[i - 1] === x) r.at(-1)[1] = i; else r.push([i, i, x]); }); return r; });
const LIST = 30; // so many texts or fewer: a list

const number = (s) => { const m = /^\s*(?:x\s*)?([+-]?\d+(?:\.\d+)?)\s*(ms|s)?/i.exec(s); return m ? Number(m[1]) * (/^ms$/i.test(m[2] ?? '') ? 0.001 : 1) : null; };
/** The control change value for a typed text: the same text, else the nearest number. */
export function valueFrom(table, typed) {
  const t = String(typed).trim().toLowerCase();
  if (table === RAW) { const n = Math.round(Number(t)); return Number.isFinite(n) && t ? Math.max(0, Math.min(127, n)) : null; }
  const r = runs[table]; const mid = ([a, b]) => (a + b + 1) >> 1;
  const same = r.find(([, , x]) => x === String(typed).trim()) ?? r.find(([, , x]) => x.toLowerCase() === t);
  if (same) return mid(same);
  const n = number(t);
  if (n === null) return null;
  const side = /right|wavefold/.test(t) ? /right|wavefold/i : /left|soft/.test(t) ? /left|soft/i : null;
  let best = null;
  for (const x of r) { const v = number(x[2]); if (v === null || (side && !side.test(x[2]))) continue; const e = Math.abs(v - n); if (!best || e < best[0]) best = [e, mid(x)]; }
  return best?.[1] ?? null;
}

/** A control as it is shown now: a list where the unit has a few words, else a knob with the unit's numbers. */
function view(d, i) {
  const [key] = CONTROLS[i]; const [label, table] = shown(d, key);
  if (table !== RAW && runs[table].length <= LIST) return { label, control: 'list', options: runs[table].map(([a, b, x]) => [d[i] >= a && d[i] <= b ? d[i] : (a + b + 1) >> 1, x]), format: undefined, parse: undefined };
  return { label, control: 'knob', options: undefined, format: (v) => textOf(table, v), parse: (t) => valueFrom(table, t) };
}

const HELP = {
  gate: 'The unit shows a bar without a number: this is the MIDI value.', spice: 'The unit shows a bar without a number: this is the MIDI value.',
  volume: 'The level before the Master Volume knob. This is the MIDI value.', macro1: 'What it moves is set on the unit.', macro2: 'What it moves is set on the unit.',
};
const PANEL = 'Set on the unit, not over MIDI: pick the same here, so that names and values are right.';
const local = (key, group, label, options, more = {}) => ({ key, label, group, offset: AT[key], size: 1, min: 0, max: options.length - 1, options, control: 'list', relayout: true, generator: false, help: PANEL, local: true, ...more });
const list = (names) => names.map((x, i) => [i, x]);
const ONOFF = [[0, 'Off'], [1, 'On']];
const live = (group) => CONTROLS.flatMap(([key, cc, g], i) => {
  if (g !== group) return [];
  const init = view(initData(), i);
  return [{ key, group, offset: i, size: 1, min: 0, max: 127, cc, ...init, help: `${HELP[key] ? `${HELP[key]} ` : ''}CC ${cc}.`, dynamic: (d) => view(d, i) }];
});
const fx = (n) => [
  local(`fx${n}`, `FX ${n}`, 'Type (on the unit)', list(FX.map((x) => x[0])), { after: (d) => { d[AT[`fx${n}p`]] = 0; } }),
  local(`fx${n}p`, `FX ${n}`, 'Preset (on the unit)', list(FX[0][1]), { max: 11, dynamic: (d) => { const p = within(FX, d[AT[`fx${n}`]])[1]; return p.length ? { options: list(p), max: p.length - 1 } : { hidden: true }; } }),
  ...live(`FX ${n}`),
];

/** The controls at their middle or at rest, the panel choices at the first entry. */
export function initData() {
  const d = new Uint8Array(SIZE);
  const set = { tune1: 64, tune2: 64, volume1: 127, cutoff: 127, envamt: 64, attack: 0, decay: 64, sustain: 127, release: 20, cycrise: 30, cycfall: 50, cychold: 64, lfo1rate: 64, lfo2rate: 64, gate: 64, volume: 127 };
  for (const [k, v] of Object.entries(set)) d[AT[k]] = v;
  d[AT.presetHi] = PRESETS >> 8; // none chosen yet
  return d;
}
export const presetOf = (d) => d[AT.presetHi] * 256 + d[AT.presetLo];

export const PARAMS = [
  {
    key: 'preset', label: 'Preset', group: 'Play', offset: AT.presetHi, size: 2, min: 0, max: PRESETS, control: 'list', generator: false,
    options: [[PRESETS, 'Choose'], ...Array.from({ length: PRESETS }, (_, i) => [i, String(i + 1).padStart(3, '0')])],
    help: 'The unit loads this preset (bank select and program change). Its Program Change setting must be Yes. The knobs shown here stay as they are.',
  },
  local('glideSync', 'Play', 'Glide Sync (on the unit)', ONOFF), ...live('Play'),
  local('osc1', 'Osc 1', 'Type (on the unit)', list(OSC1.map((x) => x[0]))), ...live('Osc 1'),
  local('osc2', 'Osc 2', 'Type (on the unit)', list(OSC2.map((x) => x[0]))), ...live('Osc 2'),
  ...live('Filter'), ...live('Envelope'),
  local('cyc', 'Cycling Env', 'Mode (on the unit)', list(['Env', 'Run', 'Loop'])), local('cycSync', 'Cycling Env', 'Tempo Sync (on the unit)', ONOFF), ...live('Cycling Env'),
  local('lfo1', 'LFO', 'LFO1 Sync (on the unit)', ONOFF), local('lfo2', 'LFO', 'LFO2 Sync (on the unit)', ONOFF), ...live('LFO'),
  ...fx(1), ...fx(2), ...fx(3),
];
