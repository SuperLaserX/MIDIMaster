// E-mu Proteus MPS: the values of a preset, a performance map, the master settings and the four program maps, numbered as in its
// owner's manual (p. 150-154). The first 128 values of a preset are those of the Proteus/1 (emu-proteus-params.js).
//
// PLAIN: where the manual names the choices of a setting but not their order, the editor shows the numbers and says what they
// choose between (docs/devices/emu-proteusmps.md). Nothing is guessed there.
import { programChoices } from '../generic/program-list.js';
import { MODELS } from './emu-proteus-models.js';
import { KEYS, keyName, word, setWord, presetParams, initPreset, setPresetName, presetName, presetLabel, layoutOf, layoutFor } from './emu-proteus-params.js';
import { EFFECTS_A, EFFECTS_B, ROM_PRESETS } from './emu-proteusmps-data.js';

export const BANK = 100, PRESET_WORDS = 155, FX_AT = 130, OFF = -1;
const ONE = MODELS[1], EFFECT_WORDS = 25, VALUES = 10;
/** The first of the effects' settings that change with the type; where the types and amounts are, counted from the first number. */
const FX = { typeA: 0, amountA: 1, a: 2, typeB: 12, amountB: 13, b: 14, bToA: 24 };
const INIT_FX = Object.assign(Array(EFFECT_WORDS).fill(0), { [FX.amountA]: 0, [FX.amountB]: 0 });
export const MODEL = {
  ...ONE, id: 'emu-proteusmps', name: 'Proteus MPS', product: 0x08, words: PRESET_WORDS, chorus: 15, lists: { ...ONE.lists, TUNINGS: [...ONE.lists.TUNINGS.slice(0, 5), 'User 1', 'User 2', 'User 3', 'User 4'] },
  fallback: [...ONE.fallback, 0, 0, ...INIT_FX],
};
MODEL.layout = layoutFor(200, MODEL.names, [0]);
MODEL.presets = [...ROM_PRESETS, ...ROM_PRESETS.map((n, i) => (i < BANK - 1 ? n : 'Default'))];

const at = (i) => ({ offset: 2 * i, size: 2, get: (d) => word(d, i), set: (d, v) => { setWord(d, i, v); } });
const upto = (max) => ({ min: 0, max }), list = (names) => ({ options: names.map((n, i) => [i, n]) }), ON = list(['Off', 'On']);
const signed = (max, min = -max) => ({ min, max, format: (v) => (v > 0 ? `+${v}` : String(v)) });
const plain = (n, what, from = 0) => ({ options: Array.from({ length: n }, (_, i) => [i + from, String(i + from)]), help: `${what}. The manual does not give their numbers: look at the unit's display` });
export const digits = (n, l = 2) => String(n).padStart(l, '0');
const TENS = (l) => Array.from({ length: Math.ceil(l.presets / BANK) }, (_, b) => b);
export const banksOf = (l) => TENS(l).map((b) => [b, ['ROM', 'RAM', 'Card'][b] ?? `Bank ${b}`]);
const presetChoices = (l, ctx, off) => [...(off ? [[OFF, 'Off']] : []), ...programChoices(ctx, { object: 'preset', count: l.presets, label: (n) => presetLabel(n), slot: (v) => [Math.floor(v / BANK), v % BANK] })];
const presetList = (off = false) => ({ control: 'list', options: presetChoices(MODEL.layout, null, off), dynamic: (_d, ctx) => ({ options: presetChoices(layoutOf(MODEL, ctx), ctx, off) }) });

// ------------------------------------------------------------------ the two effects, the same way in a preset and in a performance map
const find = (effects, v) => effects.find(([n]) => n === v);
/** What a setting starts with when its effect is chosen here (the unit's own start values are not printed). */
const START = { Feedback: 0, 'LFO Rate': 50, 'LFO Depth': 50, 'Min Delay': 15, Mix: 50 };
const start = ([label, [lo, hi]]) => Math.max(lo, Math.min(hi, START[label] ?? (/^(Frequency|Bandwidth)/.test(label) ? 60 : /^Boost/.test(label) ? 0 : 100)));
const HALVES = [[FX.typeA, FX.a, EFFECTS_A, 'Effect A'], [FX.typeB, FX.b, EFFECTS_B, 'Effect B']];
function effectParams(add, first, base) {
  for (const [t, v, effects, group] of HALVES) {
    const T = first - base + t;
    add(first + t, group, 'Type', { control: 'list', options: effects.map(([n, name]) => [n, name]), fx: first, help: 'The settings of a new effect start with plain values',
      set: (d, x) => { if (word(d, T) === x) return; setWord(d, T, x); const s = find(effects, x)?.[2] ?? []; for (let i = 0; i < VALUES; i++) setWord(d, first - base + v + i, s[i] ? start(s[i]) : 0); } });
    for (let i = 0; i < VALUES; i++) add(first + v + i, group, `Setting ${i + 1}`, { min: -255, max: 255, dynamic: (d) => { const s = find(effects, word(d, T))?.[2][i]; return s ? { hidden: false, label: s[0], min: s[1][0], max: s[1][1] } : { hidden: true }; } });
  }
  const amount = (n, label, max, help) => add(first + n, 'Effect amounts', label, { min: 0, max, format: (v) => (v > 100 ? 'Only' : `${v}%`), help });
  amount(FX.amountA, 'A', 100, 'How much of the sound is effect A'); amount(FX.amountB, 'B', 100, 'How much of the sound is effect B'); amount(FX.bToA, 'B into A', 101, 'Effect B through effect A. Only: effect B is not heard by itself');
}
/** The places of an object that count now: the settings an effect has not are left out. */
export const inUse = (d, count, fx) => { const off = new Set(); for (const [t, v, effects] of HALVES) for (let i = find(effects, word(d, fx + t))?.[2].length ?? VALUES; i < VALUES; i++) off.add(fx + v + i); return Array.from({ length: count }, (_, i) => i).filter((i) => !off.has(i)); };
/** What goes out with a new effect type: the type, then its settings. */
export const effectPlaces = (d, count, fx, i) => { const v = HALVES.find(([t]) => fx + t === i)[1] + fx; return [i, ...inUse(d, count, fx).filter((n) => n >= v && n < v + VALUES)]; };

// ------------------------------------------------------------------ a preset
export const SECTIONS = [{ key: 'pri', label: 'Primary' }, { key: 'sec', label: 'Secondary' }, { key: 'common', label: 'Crossfade, keys and links' }, { key: 'mod', label: 'LFOs and modulation' }, { key: 'ctl', label: 'Controllers' }, { key: 'fx', label: 'Effects' }];
export function mpsPresetParams() {
  // 126 (submix) is not used on this unit: 128 and 129 are
  const out = presetParams(MODEL).filter((p) => p.num !== 126), by = new Map(out.map((p) => [p.num, p]));
  for (const n of [39, 57]) by.get(n).label = 'Double + detune';
  by.get(127).help = 'User 1-4: the User tuning page'; by.get(118).label = 'Mod wheel'; by.get(115).label = 'Footswitch Local';
  for (const n of [12, 13, 14]) Object.assign(by.get(n), presetList(true));
  const add = (num, group, label, more) => out.push({ key: `p${num}`, num, section: 'fx', group, label, ...at(num), ...more });
  const BUS = plain(4, 'Effect A, effect B, dry or the submix outputs');
  add(128, 'Effect bus', 'Primary', BUS); add(129, 'Effect bus', 'Secondary', BUS);
  effectParams(add, FX_AT, 0);
  return out;
}
export const mpsInit = (name = 'Init') => initPreset(MODEL, name);
export { presetName, setPresetName };

// ------------------------------------------------------------------ a performance map
export const MAP_FIRST = 1024, MAP_WORDS = 489, MAP_NAME = 10, MAP_FX = 1475 - MAP_FIRST, KEYS_COUNT = 10, ZONES = 4, INTERNAL_MAPS = 5, MAPS = 10;
/** The ten fields of a zone, in the order of their numbers. */
const FIELDS = [
  ['p', 'Preset', presetList(), 0], ['c', 'MIDI program', { options: Array.from({ length: 129 }, (_, i) => [i - 1, i ? String(i - 1) : 'Off']), help: 'Program change sent when the quick key is pressed' }, -1],
  ['ch', 'Channel', { options: [[-1, 'Off'], ...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)])], help: 'MIDI channel sent on. Off: the zone does not play' }, 0], ['lo', 'Key low', { options: KEYS }, 0], ['hi', 'Key high', { options: KEYS }, 127],
  ['v', 'Volume', upto(127), 127], ['pan', 'Pan', { min: -8, max: 7, format: (v) => (v === -8 ? 'P' : signed(7).format(v)), help: 'P: as the preset says' }, -8], ['o', 'Octave', signed(3), 0],
  ['e', 'Enable', { min: 0, max: 127, control: 'number', help: 'One bit each: pitch wheel, mod wheel, pressure, footswitch, pedal, MIDI send. The manual does not give their order' }, 63],
];
export const ZONE_COLS = FIELDS.map(([, label]) => label), zoneKeys = (q, z) => FIELDS.map(([k]) => `q${q}.${z}${k}`);
const ZONE_AT = 1034 - MAP_FIRST, zonePlace = (f, z, q) => ZONE_AT + 40 * f + 10 * z + q;
const CH = { volume: 1394, pan: 1410, preset: 1426, multi: 1442, receive: 1443, bus: 1459 }, CMDS = 1501;
export const MAP_SECTIONS = [{ key: 'map', label: 'Map' }, ...Array.from({ length: KEYS_COUNT }, (_, q) => ({ key: `q${q}`, label: `Key ${q}` })), ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c + 1}`, label: `Ch ${c + 1}` }))];
export function mapParams() {
  const out = [], put = (num, section, group, label, more, key = `n${num}`) => out.push({ key, num, section, group, label, ...at(num - MAP_FIRST), ...more });
  for (let i = 0; i < MAP_NAME; i++) put(MAP_FIRST + i, 'map', 'Name', `Character ${i + 1}`, { min: 32, max: 127, hidden: true, format: (v) => String.fromCharCode(v) });
  effectParams((num, group, label, more) => put(num, 'map', group, label, more), MAP_FIRST + MAP_FX, MAP_FIRST);
  put(1500, 'map', 'MIDI', 'Program map', { min: -1, max: 4, control: 'number', help: 'Off or program map 1-4. The manual does not give their numbers: look at the unit\'s display' });
  put(CH.multi, 'map', 'MIDI', 'Multi mode', plain(2, 'Polyphonic or monophonic'));
  for (let i = 0; i < 4; i++) {
    const g = 'Commands sent with the map', n = (k) => CMDS + 4 * k + i;
    put(n(0), 'map', g, `${i + 1} Channel`, { options: Array.from({ length: 17 }, (_, c) => [c - 1, c ? String(c) : 'Off']) });
    put(n(1), 'map', g, `${i + 1} Type`, plain(7, 'Program Change, Song Select, Song Start, Song Stop, Volume, Pan')); put(n(2), 'map', g, `${i + 1} Value`, { ...upto(127), control: 'number' });
  }
  for (let q = 0; q < KEYS_COUNT; q++) for (let z = 0; z < ZONES; z++) FIELDS.forEach(([k, label, more], f) => put(MAP_FIRST + zonePlace(f, z, q), `q${q}`, `Quick key ${q}`, `Zone ${z + 1} ${label.toLowerCase()}`, more, `q${q}.${z + 1}${k}`));
  for (let c = 0; c < 16; c++) {
    const p = (first, label, more) => put(first + c, `ch${c + 1}`, `Channel ${c + 1}`, label, more);
    p(CH.preset, 'Preset', presetList()); p(CH.volume, 'Volume', upto(127)); p(CH.pan, 'Pan', FIELDS[6][2]); p(CH.receive, 'Program change', { ...ON, help: 'Takes program changes' });
    p(CH.bus, 'Effect bus', plain(5, 'Effect A, effect B, dry, the submix outputs, or as the preset says'));
  }
  return out;
}
export const mapName = (d) => String.fromCharCode(...Array.from({ length: MAP_NAME }, (_, i) => Math.max(32, word(d, i)))).trimEnd();
export function setMapName(d, name) { const s = String(name ?? '').padEnd(MAP_NAME).slice(0, MAP_NAME); for (let i = 0; i < MAP_NAME; i++) { const c = s.charCodeAt(i); setWord(d, i, c >= 32 && c <= 126 ? c : 32); } return d; }
export function initPerf(name = 'Init') {
  const d = new Uint8Array(2 * MAP_WORDS), s = (num, v) => setWord(d, num - MAP_FIRST, v);
  for (let q = 0; q < KEYS_COUNT; q++) for (let z = 0; z < ZONES; z++) FIELDS.forEach(([k, , , v], f) => setWord(d, zonePlace(f, z, q), k === 'p' ? q : k === 'ch' ? (z ? -1 : 0) : v));
  for (let c = 0; c < 16; c++) { s(CH.volume + c, 127); s(CH.pan + c, -8); s(CH.preset + c, c); s(CH.receive + c, 1); }
  return setMapName(d, name);
}

// ------------------------------------------------------------------ the master settings
const LINE = 281, LINE_LENGTH = 15;
export const MASTER = [...Array.from({ length: 41 }, (_, i) => 256 + i), ...Array.from({ length: 16 }, (_, i) => 384 + i)], DEVICE_ID = 274;
const place = new Map(MASTER.map((n, i) => [n, i]));
export const masterAt = (n) => place.get(n);
export function masterParams() {
  const out = [], add = (num, group, label, more) => out.push({ key: `m${num}`, num, group, label, section: num < 384 ? 'master' : 'enable', ...at(masterAt(num)), ...more });
  add(260, 'Tuning', 'Master tune', { ...signed(64), help: '1/64 of a semitone' }); add(261, 'Tuning', 'Transpose', { ...signed(12), help: 'Semitones; the unit\'s own keyboard only' });
  add(262, 'Playing', 'Global bend', { ...upto(12), format: (v) => `+/-${v}`, help: 'For presets with Pitch bend range at Global' }); add(263, 'Playing', 'Global velocity curve', list(['Off', '1', '2', '3', '4'])); add(275, 'Playing', 'Global pressure amount', upto(127));
  add(256, 'Channel shown', 'Channel', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), help: 'The basic channel; the Preset page edits the preset of this channel' });
  add(259, 'Channel shown', 'Preset', presetList()); add(257, 'Channel shown', 'Volume', upto(127)); add(258, 'Channel shown', 'Pan', FIELDS[6][2]);
  add(264, 'MIDI', 'Mode', { ...list(MODEL.lists.MIDI_MODES), help: 'Multi: a preset on each of the 16 channels, from the performance map' }); add(273, 'MIDI', 'Mode change', { ...list(['Disabled', 'Enabled']), help: 'Mode messages from MIDI' });
  add(265, 'MIDI', 'Overflow', { ...ON, help: 'Notes beyond 32 voices go to MIDI Out' }); add(277, 'MIDI', 'Local control', { ...ON, help: 'Off: the keyboard plays only over MIDI. Always On after power-up' });
  add(278, 'MIDI', 'Receive program change', ON); add(279, 'MIDI', 'Send program change', ON); add(280, 'MIDI', 'Send controllers', ON);
  add(DEVICE_ID, 'MIDI', 'Device ID', { options: Array.from({ length: 16 }, (_, i) => [i, String(i)]), readOnly: true, help: 'Set it on the unit (MIDI MODE screen) and on the Connect page' });
  add(266, 'Controllers', 'Mod wheel', { ...upto(120), control: 'cc', help: 'MIDI controller number' }); ['B', 'C', 'D'].forEach((l, i) => add(267 + i, 'Controllers', `Controller ${l}`, { min: 1, max: 31, control: 'cc', help: 'MIDI controller number' }));
  ['Local', '2', '3'].forEach((l, i) => add(270 + i, 'Controllers', `Footswitch ${l}`, { min: 64, max: 79, control: 'cc', help: 'MIDI controller number' }));
  add(276, 'Controllers', 'Pedal control', plain(2, 'Volume or controller B')); add(296, 'Effects', 'FX transition', plain(2, 'The sound is muted or not when the type of an effect changes'));
  for (let i = 0; i < LINE_LENGTH; i++) add(LINE + i, 'Startup message', `Character ${i + 1}`, { min: 32, max: 127, hidden: true, format: (v) => String.fromCharCode(v) });
  for (let c = 0; c < 16; c++) add(384 + c, 'MIDI enable', `Channel ${c + 1}`, { ...ON, help: 'Counts in Multi mode' });
  return out;
}
export const lineText = (d) => String.fromCharCode(...Array.from({ length: LINE_LENGTH }, (_, i) => Math.max(32, word(d, masterAt(LINE) + i)))).trimEnd();
export function setLine(d, text) { const s = String(text ?? '').padEnd(LINE_LENGTH).slice(0, LINE_LENGTH); for (let i = 0; i < LINE_LENGTH; i++) { const c = s.charCodeAt(i); setWord(d, masterAt(LINE) + i, c >= 32 && c <= 126 ? c : 32); } return d; }
export const LINE_NUMBERS = Array.from({ length: LINE_LENGTH }, (_, i) => LINE + i);
export function initMaster() {
  const d = new Uint8Array(2 * MASTER.length), s = (n, v) => setWord(d, masterAt(n), v);
  s(257, 127); s(262, 2); s(275, 127); [277, 278, 279, 280].forEach((n) => s(n, 1)); [1, 2, 3, 4].forEach((v, i) => s(266 + i, v)); [64, 65, 66].forEach((v, i) => s(270 + i, v));
  for (let c = 0; c < 16; c++) s(384 + c, 1);
  return setLine(d, '');
}

// ------------------------------------------------------------------ the four program maps, 128 preset numbers each
export const TABLES = 4, TABLE_SIZE = 256;
export const mapSections = [0, 1, 2, 3].map((m) => ({ key: `m${m}`, label: `Map ${m + 1}` }));
export const programParams = () => Array.from({ length: 128 * TABLES }, (_, i) => { const m = i >> 7, n = i & 127; return { key: `m${m}.${n}`, map: m, n, section: `m${m}`, group: `Map ${m + 1} programs ${presetLabel(n & ~15)}-${presetLabel(n | 15)}`, label: `Program ${presetLabel(n)}`, ...at(i), ...presetList() }; });
export const initPrograms = () => { const d = new Uint8Array(TABLES * TABLE_SIZE); for (let i = 0; i < 128 * TABLES; i++) setWord(d, i, i & 127); return d; };
export const initTunings = () => { const d = new Uint8Array(TABLES * TABLE_SIZE); for (let i = 0; i < 128 * TABLES; i++) setWord(d, i, (i & 127) * 64); return d; };
/** All four user tunings: the key it sounds as and 1/64 of a semitone. */
export const tuningParams = () => Array.from({ length: 128 * TABLES }, (_, i) => {
  const t = i >> 7, n = i & 127, base = { table: t, section: `m${t}`, group: `Table ${t + 1} key ${keyName(n)}`, offset: 2 * i, size: 2, sendKey: `t${t}` };
  return [{ key: `t${t}k${n}`, ...base, label: 'Sounds as', options: KEYS.map(([k, name]) => [k, `${name} (${presetLabel(k)})`]), get: (d) => word(d, i) >> 6, set: (d, v) => { setWord(d, i, (v << 6) | (word(d, i) & 63)); } },
    { key: `t${t}f${n}`, ...base, label: 'Fine', min: 0, max: 63, control: 'number', help: '1/64 of a semitone', get: (d) => word(d, i) & 63, set: (d, v) => { setWord(d, i, (word(d, i) & ~63) | v); } }];
}).flat();
