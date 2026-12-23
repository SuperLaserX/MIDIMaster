// E-mu ProCussion: the parameters of a kit (zones, custom stacks, layers) and of the master settings, numbered as in the unit's own
// SysEx. Numbers, ranges and texts are those its OS 1.01 takes and shows (tools/emu/procussion, docs/devices/emu-procussion.md).
// An object's bytes are its values in the order of the unit's messages, 14 bits each, low seven bits first.
import { fromBase64 } from '../../core/mainlib/format.js';
import { programChoices } from '../generic/program-list.js';
import * as FW from './emu-procussion-fw.js';

export const ZONES = 24, STACKS = 8, LAYERS = 4, NAME_LENGTH = 12, STACK_NAME_LENGTH = 10, FIRST_ROM_STACK = STACKS + 1;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key names as the unit counts them: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
export const three = (n) => String(n).padStart(3, '0');
export const zoneLabel = (z) => `Z${String(z + 1).padStart(2, '0')}`;
export const stackLabel = (n) => `S${three(n)}`;

export const word = (d, i) => { const v = (d[2 * i] & 127) | ((d[2 * i + 1] & 127) << 7); return v > 8191 ? v - 16384 : v; };
export const setWord = (d, i, v) => { d[2 * i] = v & 127; d[2 * i + 1] = (v >> 7) & 127; return d; };

// ------------------------------------------------------------------ the order of the values and how the dumps pack them
const seq = (from, n) => Array.from({ length: n }, (_, i) => from + i);
export const zoneNum = (z, i) => 0x1000 + 0x80 * z + i, stackNum = (s, i) => 0x2000 + 0x200 * s + i, layerNum = (s, l, i) => 0x2040 + 0x200 * s + 0x80 * l + i, channelNum = (c, i) => 0x3040 + 0x80 * c + i;
const KIT_WORDS = 22, ZONE_WORDS = 14, STACK_WORDS = 34, LAYER_WORDS = 15, WHOLE_STACK = STACK_WORDS + LAYERS * LAYER_WORDS;
export const kitAt = (i) => i, zoneAt = (z, i) => KIT_WORDS + ZONE_WORDS * z + i, stackAt = (s, i) => KIT_WORDS + ZONE_WORDS * ZONES + WHOLE_STACK * s + i, layerAt = (s, l, i) => stackAt(s, STACK_WORDS + LAYER_WORDS * l + i);
const stackNums = (s) => [...seq(stackNum(s, 0), STACK_WORDS), ...seq(0, LAYERS).flatMap((l) => seq(layerNum(s, l, 0), LAYER_WORDS))];
/** The parameter number of each value of a kit, and of the master settings (their last is not in the unit's own dump). */
export const KIT_NUMS = [...seq(0, KIT_WORDS), ...seq(0, ZONES).flatMap((z) => seq(zoneNum(z, 0), ZONE_WORDS)), ...seq(0, STACKS).flatMap(stackNums)];
export const AUDITION = 0x3013;
export const MASTER_NUMS = [...seq(0x3000, 19), ...seq(0x3020, 16), ...seq(0, 16).flatMap((c) => seq(channelNum(c, 0), 8)), AUDITION];
export const KIT_SIZE = 2 * KIT_NUMS.length, MASTER_SIZE = 2 * MASTER_NUMS.length;
const indexOf = (nums) => new Map(nums.map((n, i) => [n, i]));
export const KIT_INDEX = indexOf(KIT_NUMS), MASTER_INDEX = indexOf(MASTER_NUMS);
export const masterAt = (n) => MASTER_INDEX.get(n);

// in a dump: 0 seven bits, 1 seven bits signed, 2 fourteen bits signed
const wide = (n, two, one = []) => seq(0, n).map((i) => (two.includes(i) ? 2 : one.includes(i) ? 1 : 0));
const KIT_TYPES = wide(KIT_WORDS, [14, 17, 20]), ZONE_TYPES = wide(ZONE_WORDS, [0], [3, 4, 6]), STACK_TYPES = [...wide(STACK_WORDS, [12, 15, 18, 21, 24]), ...seq(0, LAYERS).flatMap(() => wide(LAYER_WORDS, [0, 7, 14], [1, 2, 4]))];
const KIT_PACK = [...KIT_TYPES, ...seq(0, ZONES).flatMap(() => ZONE_TYPES), ...seq(0, STACKS).flatMap(() => STACK_TYPES)];
const MASTER_PACK = [...wide(19, [16], [1, 2]), ...wide(16, []), ...seq(0, 16).flatMap(() => wide(8, [0], [2]))];
const packedSize = (types) => types.reduce((a, t) => a + (t === 2 ? 2 : 1), 0);
function pack(types, d, from = 0) { const o = []; types.forEach((t, i) => { const v = word(d, from + i); o.push(v & 127); if (t === 2) o.push((v >> 7) & 127); }); return o; }
function unpack(types, x, d, from = 0) {
  let k = 0;
  types.forEach((t, i) => { let v = x[k++]; if (t === 2) { v |= x[k++] << 7; if (v > 8191) v -= 16384; } else if (t === 1 && v > 63) v -= 128; setWord(d, from + i, v); });
  return d;
}
export const KIT_PACKED = packedSize(KIT_PACK), MASTER_PACKED = packedSize(MASTER_PACK), KIT_PART = packedSize(KIT_PACK.slice(0, stackAt(0, 0))), STACK_PART = packedSize(STACK_TYPES);
export const packKit = (d) => pack(KIT_PACK, d), unpackKit = (x) => unpack(KIT_PACK, x, new Uint8Array(KIT_SIZE));
export const packMaster = (d) => pack(MASTER_PACK, d), unpackMaster = (x) => unpack(MASTER_PACK, x, new Uint8Array(MASTER_SIZE));

// ------------------------------------------------------------------ what is in the ROM
let rom = null;
const ROM = () => (rom ??= { kits: fromBase64(FW.ROM_KITS), stacks: fromBase64(FW.ROM_STACKS), fresh: fromBase64(FW.DEFAULT_KIT) });
export const ROM_KITS = 64, KITS = 128;
/** The kit a new unit has in its user places. */
export const initKit = () => unpackKit(ROM().fresh);
/** ROM kit n, with the custom stacks the unit gives it. */
export const romKit = (n) => { const x = Uint8Array.from(ROM().fresh); x.set(ROM().kits.subarray(KIT_PART * n, KIT_PART * (n + 1))); return unpackKit(x); };
/** The values of ROM stack n (9 is the first) or custom stack 1-8 of kit d, as words of a stack; null: not known here. */
export function stackWords(d, n) {
  const one = new Uint8Array(2 * WHOLE_STACK);
  if (n >= 1 && n <= STACKS) return Uint8Array.from(d.subarray(2 * stackAt(n - 1, 0), 2 * stackAt(n, 0)));
  const x = ROM().stacks.subarray(STACK_PART * (n - FIRST_ROM_STACK), STACK_PART * (n - STACKS));
  return n >= FIRST_ROM_STACK && x.length === STACK_PART ? unpack(STACK_TYPES, x, one) : null;
}
const text = (d, at, n) => String.fromCharCode(...seq(at, n).map((i) => word(d, i) & 127));
const putText = (d, at, n, t) => { const s = String(t).padEnd(n); for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); setWord(d, at + i, c >= 32 && c <= (i ? 122 : 127) ? c : 32); } return d; };
export const kitName = (d) => text(d, 0, NAME_LENGTH).trimEnd(), setKitName = (d, t) => putText(d, 0, NAME_LENGTH, t);
export const stackName = (d, s) => text(d, stackAt(s, 0), STACK_NAME_LENGTH).trimEnd(), setStackName = (d, s, t) => putText(d, stackAt(s, 0), STACK_NAME_LENGTH, t);
export const ROM_KIT_NAMES = seq(0, ROM_KITS).map((n) => String.fromCharCode(...ROM().kits.subarray(KIT_PART * n, KIT_PART * n + NAME_LENGTH)).trimEnd());
const ROM_STACK_NAMES = seq(0, ROM().stacks.length / STACK_PART).map((n) => String.fromCharCode(...ROM().stacks.subarray(STACK_PART * n, STACK_PART * n + STACK_NAME_LENGTH)).trimEnd());
rom = null;

/** The stacks (S009 first) and instruments (I001 first) of a unit without more sounds in it. */
export const LAYOUT = { stacks: ROM_STACK_NAMES, instruments: FW.INSTRUMENTS };
/** What the unit connected last holds (ctx.settings), else the built-in lists. */
export const layoutOf = (ctx) => { const l = ctx?.settings?.procussionLayout; return Array.isArray(l?.stacks) && Array.isArray(l?.instruments) ? l : LAYOUT; };
const kept = new WeakMap(); // the long lists, made once for each layout
const lists = (l) => { if (!kept.has(l)) kept.set(l, { stacks: l.stacks.map((t, i) => [i + FIRST_ROM_STACK, `${stackLabel(i + FIRST_ROM_STACK)} ${t}`]), instruments: [[0, 'I000 None'], ...l.instruments.map((t, i) => [i + 1, `I${three(i + 1)} ${t}`])], byName: new Map() }); return kept.get(l); };
export const instrumentOptions = (ctx) => lists(layoutOf(ctx)).instruments;
/** Every stack a zone of this kit can play. */
export function stackOptions(d, ctx) {
  const l = lists(layoutOf(ctx)), own = seq(0, STACKS).map((s) => (d ? stackName(d, s) : `Custom #${s + 1}`)), key = own.join('\n');
  if (l.byName.size > 20) l.byName.clear();
  if (!l.byName.has(key)) l.byName.set(key, [[0, 'S000 None'], ...own.map((t, s) => [s + 1, `${stackLabel(s + 1)} ${t}`]), ...l.stacks]);
  return l.byName.get(key);
}
export const stackText = (d, n, ctx) => (n === 0 ? 'None' : n <= STACKS ? stackName(d, n - 1) : layoutOf(ctx).stacks[n - FIRST_ROM_STACK] ?? `Stack ${n}`);

// ------------------------------------------------------------------ a kit
const list = (names) => ({ options: names.map((n, i) => (Array.isArray(n) ? n : [i, n])) });
const signed = (max, min = -max) => ({ min, max, format: (v) => (v > 0 ? `+${v}` : String(v)) });
const upto = (max) => ({ min: 0, max });
const ON = list(['Off', 'On']), KEY = { ...upto(127), control: 'number', format: (v) => keyName(v) };
const pan = (inherit) => ({ min: inherit ? -8 : -7, max: 7, format: (v) => (v === -8 ? inherit : v > 0 ? `+${v}` : String(v)) });
const adder = (out, at) => (num, key, section, group, label, more) => { const i = at.get(num); out.push({ key, num, section, group, label, offset: 2 * i, size: 2, get: (d) => word(d, i), set: (d, v) => { setWord(d, i, v); }, ...more }); return out.at(-1); };
const character = (i) => ({ min: 32, max: i ? 122 : 127, hidden: true, format: (v) => String.fromCharCode(v) });

export const KIT_SECTIONS = [{ key: 'zones', label: 'Zones' }, { key: 'more', label: 'Zone tuning and modulation' }, { key: 'kit', label: 'Kit modulation' }, ...seq(1, STACKS).map((s) => ({ key: `s${s}`, label: stackLabel(s) }))];
const rowsOf = (n, label, keys) => seq(0, n).map((i) => ({ label: label(i), keys: keys(i) }));

export function kitParams() {
  const out = [], add = adder(out, KIT_INDEX);
  for (let i = 0; i < NAME_LENGTH; i++) add(i, `n${i}`, 'kit', 'Kit name', `Character ${i + 1}`, character(i));
  for (let z = 0; z < ZONES; z++) {
    const p = (i, group, label, more) => add(zoneNum(z, i), `z${z + 1}.${i}`, group === 'Zones' ? 'zones' : 'more', group, label, more), n = zoneLabel(z);
    p(0, 'Zones', 'Stack', { control: 'list', options: stackOptions(null, null), dynamic: (d, ctx) => ({ options: stackOptions(d, ctx) }), help: `${n}: S001-S008 are this kit's own stacks, the others are in ROM` });
    p(1, 'Zones', 'Low key', { ...KEY, help: `${n}: lowest key; a channel with a zone map uses the map's keys` });
    p(2, 'Zones', 'High key', { ...KEY, help: `${n}: highest key; a channel with a zone map uses the map's keys` });
    p(5, 'Zones', 'Volume', { ...upto(127), control: 'number' });
    p(6, 'Zones', 'Pan', { ...pan('=Stack'), control: 'list', help: '=Stack: each layer where its stack puts it' });
    p(7, 'Zones', 'Submix', { ...list(FW.SUBMIXES), help: 'The outputs of each submix are on the Master page' });
    p(8, 'Zones', 'Assignment', { ...list(FW.ASSIGNMENTS), help: 'How many voices it may use; zones of one Exclusive group cut each other off' });
    p(3, 'Zone tuning and modulation', 'Coarse', { min: -48, max: 48, control: 'number', help: `${n}: semitones` });
    p(4, 'Zone tuning and modulation', 'Fine', { min: -64, max: 63, control: 'number', help: `${n}: 1/64 of a semitone` });
    p(9, 'Zone tuning and modulation', 'Nontranspose', { ...ON, control: 'switch', help: 'On: every key of the zone sounds at the same pitch' });
    p(10, 'Zone tuning and modulation', 'Modulation 1', { ...ON, control: 'switch', help: "The kit's modulation 1 reaches this zone" });
    p(11, 'Zone tuning and modulation', 'Modulation 2', { ...ON, control: 'switch', help: "The kit's modulation 2 reaches this zone" });
    p(12, 'Zone tuning and modulation', 'Footswitch 1', { ...ON, control: 'switch', help: "The kit's footswitch 1 reaches this zone" });
    p(13, 'Zone tuning and modulation', 'Footswitch 2', { ...ON, control: 'switch', help: "The kit's footswitch 2 reaches this zone" });
  }
  const modulation = (first, num, key, section, group, m) => { // (a source, a destination, an amount)
    add(num(first), key(first), section, group, 'Source', list(FW.SOURCES));
    add(num(first + 1), key(first + 1), section, group, 'Destination', { ...list(FW.DESTINATIONS), help: 'A number at the end: that layer only' });
    add(num(first + 2), key(first + 2), section, group, 'Amount', { ...signed(127, -128), help: `Modulation ${m}` });
  };
  for (let m = 0; m < 2; m++) modulation(12 + 3 * m, (i) => i, (i) => `k${i}`, 'kit', 'Kit modulation', m + 1);
  for (let f = 0; f < 2; f++) add(18 + f, `k${18 + f}`, 'kit', 'Kit footswitches', `Footswitch ${f + 1}`, { ...list(FW.KIT_SWITCHES), help: 'What the pedal does in the zones that let it' });
  add(20, 'k20', 'kit', 'Triggers', 'Trigger tempo', { ...upto(240), format: (v) => `${v + 20} BPM`, help: 'For the source Trig (how fast you hit), unless the Master page sets one for all kits' });
  add(21, 'k21', 'kit', 'Triggers', 'Velocity curve', { ...list(FW.CURVES), help: 'Used by the channels whose own curve is Kit' });

  for (let s = 0; s < STACKS; s++) {
    const sec = `s${s + 1}`, L = stackLabel(s + 1), g = (t) => `${L} ${t}`, p = (i, group, label, more) => add(stackNum(s, i), `${sec}.${i}`, sec, g(group), label, more);
    for (let i = 0; i < STACK_NAME_LENGTH; i++) p(i, 'name', `Character ${i + 1}`, character(i));
    for (let l = 0; l < LAYERS; l++) {
      const q = (i, group, label, more) => add(layerNum(s, l, i), `${sec}l${l + 1}.${i}`, sec, g(group), label, { layer: l, ...more });
      q(0, 'layers', 'Instrument', { control: 'list', options: instrumentOptions(null), dynamic: (d, ctx) => ({ options: instrumentOptions(ctx) }) });
      q(1, 'layers', 'Coarse', { ...signed(48), help: 'Semitones' });
      q(2, 'layers', 'Fine', { ...signed(63, -64), help: '1/64 of a semitone' });
      q(3, 'layers', 'Volume', upto(127));
      q(4, 'layers', 'Pan', pan(null));
      q(6, 'layers', 'Delay', upto(63));
      q(7, 'layers', 'Start', { ...upto(255), help: 'Where in the sound it begins' });
      q(5, 'layers', 'Reverse', { ...ON, control: 'switch' });
      q(8, 'volume envelope', 'Alternate', { ...ON, control: 'switch', help: "Off: the instrument's own envelope" });
      q(9, 'volume envelope', 'Attack', upto(63)); q(10, 'volume envelope', 'Hold', upto(63)); q(11, 'volume envelope', 'Decay', upto(63));
      q(12, 'pitch envelope', 'On', { ...ON, control: 'switch' });
      q(13, 'pitch envelope', 'Decay', upto(63)); q(14, 'pitch envelope', 'Amount', signed(255, -256));
    }
    p(28, 'layer switching', 'Switch mode', { ...list(FW.SWITCH_MODES), help: 'How the layers take turns' });
    p(29, 'layer switching', 'Switch group', { ...list(FW.SWITCH_GROUPS), help: 'Four layers one by one, or in pairs' });
    p(30, 'layer switching', 'Switch source', { ...list(FW.SWITCH_SOURCES), help: 'What moves from one layer to the next' });
    for (let i = 0; i < 3; i++) p(31 + i, 'layer switching', `Switch point ${i + 1}`, upto(127));
    p(26, 'LFO', 'Rate', upto(63)); p(25, 'LFO', 'Shape', list(FW.LFO_SHAPES)); p(27, 'LFO', 'Destination', list(FW.LFO_TO)); p(24, 'LFO', 'Amount', signed(127, -128));
    for (let m = 0; m < 4; m++) modulation(10 + 3 * m, (i) => stackNum(s, i), (i) => `${sec}.${i}`, sec, g('modulation'), m + 1);
    for (let f = 0; f < 2; f++) p(22 + f, 'footswitches', `Footswitch ${f + 1}`, list(FW.STACK_SWITCHES));
  }
  return out;
}
/** The stacks a custom stack can be copied from, those whose values are known here: the kit's own and the ProCussion's ROM. */
export const copySources = (d, ctx) => stackOptions(d, ctx).filter(([v]) => v && v < FIRST_ROM_STACK + ROM_STACK_NAMES.length);
/** Kit d with stack `from` (as a zone numbers it) in custom stack s (0-7). */
export function copyStack(d, from, s) { const out = Uint8Array.from(d), x = stackWords(d, from); if (x) out.set(x, 2 * stackAt(s, 0)); return out; }

export const KIT_LAYOUT = [
  { group: 'Zones', wide: true, rows: rowsOf(ZONES, zoneLabel, (z) => [0, 1, 2, 5, 6, 7, 8].map((i) => `z${z + 1}.${i}`)) },
  { group: 'Zone tuning and modulation', wide: true, rows: rowsOf(ZONES, zoneLabel, (z) => [3, 4, 9, 10, 11, 12, 13].map((i) => `z${z + 1}.${i}`)) },
  { group: 'Kit modulation', rows: rowsOf(2, (m) => String(m + 1), (m) => [0, 1, 2].map((i) => `k${12 + 3 * m + i}`)) }, { group: 'Kit footswitches' }, { group: 'Triggers' },
  ...seq(0, STACKS).flatMap((s) => {
    const L = stackLabel(s + 1), q = `s${s + 1}`, layer = (ids) => rowsOf(LAYERS, (l) => `L${l + 1}`, (l) => ids.map((i) => `${q}l${l + 1}.${i}`));
    return [
      { group: `${L} layers`, wide: true, rows: layer([0, 1, 2, 3, 4, 6, 7, 5]) }, { group: `${L} volume envelope`, rows: layer([8, 9, 10, 11]) }, { group: `${L} pitch envelope`, rows: layer([12, 13, 14]) },
      { group: `${L} layer switching` }, { group: `${L} LFO` }, { group: `${L} modulation`, rows: rowsOf(4, (m) => String(m + 1), (m) => [0, 1, 2].map((i) => `${q}.${10 + 3 * m + i}`)) }, { group: `${L} footswitches` },
    ];
  }),
];

// ------------------------------------------------------------------ master settings, zone maps, program map
/** Kits as the unit numbers them, with their names. */
export const kitChoices = (ctx) => programChoices(ctx, { object: 'kit', count: KITS, label: three, slot: (v) => [v >> 6, v & 63] }).map(([v, t]) => [v, t === three(v) && v < ROM_KITS ? `${t} ${ROM_KIT_NAMES[v]}` : t]);
export const KIT_PICK = { control: 'list', options: kitChoices({}), dynamic: (d, ctx) => ({ options: kitChoices(ctx) }) };

export function masterParams() {
  const out = [], add = adder(out, MASTER_INDEX), m = (i, group, label, more) => add(0x3000 + i, `m${i}`, 'master', group, label, more);
  const cc = { ...upto(95), control: 'cc' };
  m(0, 'General', 'Channel shown', { options: seq(0, 16).map((c) => [c, String(c + 1)]), help: 'The channel whose kit the unit shows, plays by its audition button and lets you edit' });
  m(1, 'General', 'Master tune', { ...signed(64), help: '1/64 of a semitone' }); m(2, 'General', 'Transpose', { ...signed(12), help: 'Semitones' });
  m(16, 'General', 'Trigger tempo', { ...upto(242), format: (v) => (v === 0 ? 'Per Kit' : v === 1 ? 'Use MIDI Clocks' : `${v + 18} BPM`), help: 'For all kits, unless Per Kit' });
  m(17, 'General', 'Auto-select', { ...ON, control: 'switch', help: 'The panel follows the zone you play' }); m(18, 'General', 'Remote edit', { ...ON, control: 'switch', help: 'Notes and controllers move the values on the panel' });
  add(AUDITION, 'm19', 'master', 'General', 'Audition layer', { ...list(['Off', 'Layer 1', 'Layer 2', 'Layer 3', 'Layer 4']), help: 'Hear one layer of the stacks alone' });
  m(3, 'MIDI settings', 'MIDI mode', { ...list(['Omni', 'Poly', 'Multi']), help: 'Multi: a kit for each channel' }); m(5, 'MIDI settings', 'MIDI mode change', { ...list(['Disabled', 'Enabled']), help: 'Mode messages (CC 124-127) change the MIDI mode' });
  m(4, 'MIDI settings', 'Device ID', { options: seq(0, 16).map((i) => [i, String(i).padStart(2, '0')]), readOnly: true, help: 'Set it on the unit (MIDI MODE page) and on the Connect page' });
  m(6, 'Controllers', 'Volume', cc); m(7, 'Controllers', 'Pan', cc);
  for (let i = 0; i < 4; i++) m(8 + i, 'Controllers', `Controller ${'ABCD'[i]}`, cc);
  for (let i = 0; i < 4; i++) m(12 + i, 'Controllers', `Footswitch ${i + 1}`, cc);
  FW.SUBMIXES.forEach((name, i) => add(0x3020 + i, `o${i}`, 'master', 'Submix outputs', name, list(FW.OUTPUTS)));
  for (let c = 0; c < 16; c++) {
    const p = (i, label, more) => add(channelNum(c, i), `c${c + 1}.${i}`, `ch${c + 1}`, `Channel ${c + 1}`, label, { ch: c, ...more });
    p(5, 'MIDI', { ...ON, control: 'switch' }); p(0, 'Kit', KIT_PICK); p(1, 'Volume', upto(127)); p(2, 'Pan', { ...pan('=K'), help: '=K: as the kit says' });
    p(7, 'Zone map', { ...list(FW.ZONE_MAPS), help: "Kit: each kit's own keys; else the keys of this map" }); p(3, 'Velocity curve', list(FW.CHANNEL_CURVES)); p(4, 'Envelope mode', { ...list(['Trigger', 'Gate']), help: 'Gate: the sound ends with the note' }); p(6, 'Program change', { ...ON, control: 'switch' });
  }
  return out;
}
export const MASTER_LAYOUT = ['General', 'MIDI settings', 'Controllers', 'Submix outputs', ...seq(1, 16).map((c) => `Channel ${c}`)].map((group) => ({ group }));
export const initMaster = () => {
  const d = new Uint8Array(MASTER_SIZE), put = (n, v) => setWord(d, masterAt(n), v);
  [[6, 7], [7, 10], [8, 1], [9, 2], [10, 3], [11, 4], [12, 64], [13, 65], [14, 66], [15, 67], [16, 102], [17, 1]].forEach(([i, v]) => put(0x3000 + i, v));
  for (let i = 0; i < 16; i++) { put(0x3020 + i, 1); put(channelNum(i, 0), i); put(channelNum(i, 1), 127); put(channelNum(i, 2), -8); put(channelNum(i, 5), 1); put(channelNum(i, 6), 1); }
  return d;
};

export const MAP_SIZE = 256, ZONE_MAP = 48;
export const initProgramMap = () => { const d = new Uint8Array(MAP_SIZE); for (let i = 0; i < 128; i++) setWord(d, i, i); return d; };
export const QUARTERS = seq(0, 4).map((q) => ({ key: `q${q}`, label: `${three(32 * q)}-${three(32 * q + 31)}` }));
export const programParams = () => seq(0, 128).map((n) => ({ key: `p${n}`, num: n, section: `q${n >> 5}`, group: `Programs ${three(n & ~7)}-${three(n | 7)}`, label: `Program ${three(n)}`, offset: 2 * n, size: 2, get: (d) => word(d, n), set: (d, v) => { setWord(d, n, v); }, ...KIT_PICK }));
/** Both user zone maps: 24 times low key, high key each. */
export const initZoneMaps = () => Uint8Array.from([...FW.MAPS[0], ...FW.MAPS[0]]);
export const zoneMapParams = () => [0, 1].flatMap((m) => seq(0, ZONES).flatMap((z) => ['Low key', 'High key'].map((label, i) => ({ key: `u${m + 1}z${z + 1}.${i}`, map: m, section: `u${m + 1}`, group: `User ${m + 1}`, label, offset: ZONE_MAP * m + 2 * z + i, ...KEY }))));
export const ZONE_MAP_LAYOUT = [1, 2].map((m) => ({ group: `User ${m}`, wide: true, rows: rowsOf(ZONES, zoneLabel, (z) => [0, 1].map((i) => `u${m}z${z + 1}.${i}`)) }));
