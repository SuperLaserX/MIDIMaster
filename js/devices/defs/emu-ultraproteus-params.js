// E-mu UltraProteus: the parameters of a preset (278 values), a hyperpreset (237), a midimap (360) and the master settings, as the
// MIDI reference section of its manual numbers them. The values are 14 bits each, signed, low seven bits first, in order.
import { programChoices } from '../generic/program-list.js';
import { word, setWord, KEYS, NOTES, presetName, setPresetName } from './emu-proteus-params.js';
import * as D from './emu-ultraproteus-data.js';

export { word, setWord, presetName as nameOf, setPresetName as setName };
export const NAME_LENGTH = 12, WORDS = { preset: 278, hyper: 237, midimap: 360 }, BASE = { preset: 8192, hyper: 8704, midimap: 2048 }, TABLE = 128;
const at = (i) => ({ offset: 2 * i, size: 2, get: (d) => word(d, i), set: (d, v) => { setWord(d, i, v); } });
const list = (names, only = () => true) => ({ options: names.map((n, i) => [i, n]).filter(([i]) => only(i)) });
const signed = (max, min = -max) => ({ min, max, format: (v) => (v > 0 ? `+${v}` : String(v)) });
const upto = (max) => ({ min: 0, max }), ON = list(['Off', 'On']);
const AMOUNT = signed(127, -128);
const hide = (p, test) => { const own = p.dynamic; p.dynamic = (d, ctx) => { const o = own?.(d, ctx) ?? {}; return { ...o, hidden: !!o.hidden || test(d, ctx) }; }; return p; };
const three = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ what the unit has: its own lists, read when it connects
/** Before a unit has been read: the memories every unit has, and no names. */
export const EMPTY = { version: '', presets: 256, hypers: 128, maps: 16, instruments: [], filters: [], fxA: [], fxB: [] };
let known = EMPTY;
export const setKnown = (l) => { known = l?.instruments ? l : EMPTY; };
export const layoutOf = (ctx) => { const l = ctx?.settings?.ultraLayout; return l?.instruments ? l : known; };

const SETS = [9, 10].flatMap((set) => Array.from({ length: 256 }, (_, i) => [set * 256 + i, `Set ${set} no. ${i}`]));
/** A value that is in no list keeps its number. */
const withOwn = (options, v, label) => (options.some(([x]) => x === v) ? options : [...options, [v, label(v)]]);
const rawInstrument = (v) => (v & 255 ? `Set ${v >> 8} no. ${v & 255}` : 'None');
export const instrumentName = (l, v) => l.instruments.find(([n]) => n === v)?.[1] ?? (v & 255 ? null : 'None');
export const isNone = (l, v) => /^(none|off)$/i.test(l.instruments.find(([n]) => n === v)?.[1] ?? (v & 255 ? 'x' : 'none'));
export const instrumentOptions = (l, v) => {
  if (!l.instruments.length) return withOwn([[0, 'None'], ...SETS], v, rawInstrument);
  const none = /^(none|off)$/i.test(l.instruments[0][1]), o = l.instruments.map(([n, name], i) => [n, `I${three(i + (none ? 0 : 1))} ${name}`]);
  return withOwn(none ? o : [[0, 'I000 None'], ...o], v, rawInstrument);
};
const FILTER_IDS = Array.from({ length: 512 }, (_, i) => [i, `Filter ${i}`]);
export const filterOptions = (l, v) => withOwn(l.filters.length ? l.filters.map(([n, name], i) => [n, `F${three(i)} ${name}`]) : FILTER_IDS, v, (x) => `Filter ${x}`);
/** The transform number of a filter: 0 = 2 frames, 1 and 5 = 4 frames, 2 and 3 = 6 and 8; null when it is not known. */
export const transformOf = (l, v) => l.filters.find(([n]) => n === v)?.[2] ?? null;
const FX_IDS = Array.from({ length: 128 }, (_, i) => [i, `Effect ${i}`]);
export const effectOptions = (fx, v) => withOwn(fx.length ? fx.map(([n, name]) => [n, name]) : FX_IDS, v, (x) => `Effect ${x}`);
export const effectOf = (fx, v) => fx.find(([n]) => n === v) ?? null;

// ------------------------------------------------------------------ programs: 0-127 RAM, 128-255 ROM, 256-383 hyperpresets, 384-639 card
/** Where program n is stored: ['preset' | 'hyper', number there]. */
export const programPlace = (n) => (n < 256 ? ['preset', n] : n < 384 ? ['hyper', n - 256] : n < 512 ? ['preset', n - 128] : ['hyper', n - 384]);
/** The program number of a stored preset or hyperpreset. */
export const programOf = (key, n) => (key === 'preset' ? (n < 256 ? n : n + 128) : n < 128 ? n + 256 : n + 384);
export const programLabel = (n) => `${three(n & 127)} ${['RAM', 'ROM', 'Hyper', 'Card', 'Card hyper'][n >> 7]}`;
const heldPrograms = (l) => Array.from({ length: 640 }, (_, n) => n).filter((n) => { const [k, i] = programPlace(n); return i < (k === 'preset' ? Math.max(256, l.presets) : Math.max(128, l.hypers)); });
export function programOptions(ctx, l, v) {
  const names = { preset: ctx?.names?.preset, hyper: ctx?.names?.hyper }, both = { get: (k) => names[k.split('/')[0]]?.get?.(k.split('/')[1]) };
  const o = programChoices(null, { values: heldPrograms(l), label: programLabel, names: { get: (k) => both.get(k) }, slot: (n) => { const [key, i] = programPlace(n); return [`${key}/${i >> 7}`, i & 127]; } });
  return withOwn(o, v, (x) => `Program ${x}`);
}
const PROGRAMS = programOptions(null, EMPTY, 0);
export const presetOptions = (ctx, l, v, off) => {
  const o = programChoices(ctx, { object: 'preset', values: Array.from({ length: Math.max(256, l.presets) }, (_, n) => n), label: (n) => `${three(n & 127)} ${['RAM', 'ROM', 'Card'][n >> 7]}`, slot: (n) => [n >> 7, n & 127] });
  return withOwn([...(off ? [[-1, 'None']] : []), ...o], v, (x) => `Preset ${x}`);
};
const PRESETS = presetOptions(null, EMPTY, 0, true);

// ------------------------------------------------------------------ function generators
export const SEGMENTS = 8, SEG_WORDS = 6;
/** A segment's level: bits 8-9 its kind, bits 0-7 the value with its sign. A negative word is read as a plain level. */
export const levelOf = (w) => ({ type: w < 0 ? 0 : (w >> 8) & 3, value: ((w & 255) ^ 128) - 128 });
export const levelWord = (type, value) => (type << 8) | (value & 255);
export const segmentKeys = (f, i) => ['lt', 'lv', 't', 's', 'c', 'v', 'd'].map((k) => `${f}.${i}${k}`);
export const SEGMENT_COLS = ['Level is', 'Level', 'Time', 'Shape', 'Jump if', 'Condition value', 'Jump to'];
/** The 48 values of one generator from word base on; hyper: the free-run one of a hyperpreset, which has fewer conditions. */
function generator(add, f, base, section, group, hyper) {
  const no = (i) => i + 1;
  for (let i = 0; i < SEGMENTS; i++) {
    const w = base + i * SEG_WORDS, put = (k, n, label, more) => add(n, section, group, `Segment ${no(i)} ${label}`, { key: `${f}.${i}${k}`, ...more });
    put('lt', w, 'level is', { ...list(D.LEVEL_TYPES), get: (d) => levelOf(word(d, w)).type, set: (d, v) => { setWord(d, w, levelWord(v, levelOf(word(d, w)).value)); }, help: 'Delta: a change from the level before. Random: up to the level shown' });
    put('lv', w, 'level', { ...signed(127), control: 'number', get: (d) => levelOf(word(d, w)).value, set: (d, v) => { setWord(d, w, levelWord(levelOf(word(d, w)).type, v)); } });
    put('t', w + 1, 'time', { ...upto(4095), control: 'number', format: (v) => `${v} ms`, help: 'Milliseconds' });
    put('s', w + 2, 'shape', { ...list(D.SHAPES), control: 'list' });
    put('c', w + 3, 'jump if', { ...list(D.CONDITIONS, (n) => !hyper || !D.PRESET_ONLY.includes(n)), help: 'End: jumps when the segment ends. Immed.: jumps at once' });
    hide(put('v', w + 4, 'condition value', { ...signed(127), control: 'number', help: 'LFO: jumps when it is this or more. Velocity and key: over a positive value, under a negative one' }), (d) => ![6, 7, 14, 15].includes(word(d, w + 3)));
    hide(put('d', w + 5, 'jump to', { options: Array.from({ length: SEGMENTS }, (_, n) => [n, String(n + 1)]), help: 'The segment that the jump starts' }), (d) => word(d, w + 3) === 0);
  }
}
const maker = (out) => (num, section, group, label, more) => { out.push({ key: `p${num}`, num, section, group, label, ...at(num), ...more }); return out.at(-1); };
const nameChars = (add) => { for (let i = 0; i < NAME_LENGTH; i++) add(i, 'common', 'Name', `Character ${i + 1}`, { min: 32, max: 127, hidden: true, format: (v) => String.fromCharCode(v) }); };

// ------------------------------------------------------------------ a preset
export const P = { low: 12, high: 13, bend: 14, curve: 15, centre: 16, tuning: 17, mix: 18, portMode: 19, xmode: 20, on: 25, rt: 55, foot: 85, amounts: 88, pressure: 92, lfo1: 93, lfo2: 98, fg1: 103, fg2: 152, aux: 201, pri: 208, sec: 243 };
export const L = { instrument: 0, low: 1, high: 2, volume: 3, pan: 4, coarse: 5, transpose: 6, fine: 7, alt: 8, attack: 9, hold: 10, decay: 11, sustain: 12, release: 13, loop: 14, start: 19, delay: 20, solo: 21, priority: 22, portRate: 23, portShape: 24, detune: 25, reverse: 26, nontranspose: 27, filter: 28, filterReverse: 29, level: 30, morph: 31, track: 32, trans2: 33 };
export const CORDS = 10;
export const PRESET_SECTIONS = [{ key: 'pri', label: 'Primary' }, { key: 'sec', label: 'Secondary' }, { key: 'common', label: 'Crossfade and keys' }, { key: 'mod', label: 'LFOs and auxiliary envelope' }, { key: 'fg1', label: 'Function generator 1' }, { key: 'fg2', label: 'Function generator 2' }, { key: 'cords', label: 'Modulation' }];
const PSNOTE = 'P after a name: the primary instrument only, S: the secondary only';

export function presetParams() {
  const out = [], add = maker(out);
  nameChars(add);
  for (const [base, s, W] of [[P.pri, 'pri', 'Primary'], [P.sec, 'sec', 'Secondary']]) {
    const g = (x) => `${x} ${s}`, p = (k, group, label, more) => add(base + (typeof k === 'number' ? k : L[k]), s, g(group), label, more), first = out.length;
    p('instrument', 'Instrument', 'Instrument', { control: 'list', options: [[0, 'None'], ...SETS], dynamic: (d, ctx) => ({ options: instrumentOptions(layoutOf(ctx), word(d, base)) }), help: `${W} instrument, numbered as on the unit. The names come from the unit when it is connected` });
    p('start', 'Instrument', 'Sound start', upto(127)); p('delay', 'Instrument', 'Sound delay', upto(127));
    p('reverse', 'Instrument', 'Sound reverse', ON); p('nontranspose', 'Instrument', 'Nontranspose', { ...ON, help: 'On: every key plays the same pitch' });
    p('solo', 'Instrument', 'Solo mode', { ...list(['Off', 'Wind', 'Synth']), help: 'Wind: a new key does not start the envelopes again' });
    hide(p('priority', 'Instrument', 'Solo priority', list(['High', 'Low', 'First', 'Last', 'Drum'])), (d) => !word(d, base + L.solo));
    p('detune', 'Instrument', 'Double + detune', { ...upto(15), format: (v) => (v ? String(v) : 'Off'), help: 'Plays the instrument twice, out of tune: two voices for each key' });
    p('portRate', 'Instrument', 'Portamento rate', { ...upto(127), format: (v) => (v ? String(v) : 'Off') });
    hide(p('portShape', 'Instrument', 'Portamento shape', list(D.PORT_SHAPES)), (d) => !word(d, base + L.portRate));
    p('volume', 'Level and pitch', 'Volume', upto(127)); p('pan', 'Level and pitch', 'Pan', signed(7));
    p('coarse', 'Level and pitch', 'Tuning coarse', { ...signed(36), help: 'Semitones' }); p('fine', 'Level and pitch', 'Tuning fine', { ...signed(64), help: '1/64 of a semitone' });
    p('transpose', 'Level and pitch', 'Key transpose', { ...signed(36), help: 'Moves the keyboard, not the samples' });
    p('low', 'Level and pitch', 'Key range low', { options: KEYS }); p('high', 'Level and pitch', 'Key range high', { options: KEYS });
    p('alt', 'Alternate envelope', 'Alt envelope', { ...ON, help: 'Off: the instrument\'s own volume envelope' });
    for (const [k, label] of [['attack', 'Attack'], ['hold', 'Hold'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]) p(k, 'Alternate envelope', label, upto(99));
    p('filter', 'Filter', 'Type', { control: 'list', options: FILTER_IDS, dynamic: (d, ctx) => ({ options: filterOptions(layoutOf(ctx), word(d, base + L.filter)) }), help: 'A Z-plane filter: a set of filter shapes that Morph moves through. The names come from the unit when it is connected' });
    p('level', 'Filter', 'Level', upto(255)); p('morph', 'Filter', 'Morph', { ...upto(255), help: 'From the first filter shape to the last' });
    hide(p('track', 'Filter', 'Frequency tracking', upto(255)), (d, ctx) => transformOf(layoutOf(ctx), word(d, base + L.filter)) === 0);
    hide(p('trans2', 'Filter', 'Transform 2', upto(255)), (d, ctx) => [0, 1, 5].includes(transformOf(layoutOf(ctx), word(d, base + L.filter))));
    p('filterReverse', 'Filter', 'Reverse', { ...ON, help: 'Level, Morph and the others work in the other direction' });
    p('loop', 'Loop', 'Loop', { ...ON, help: 'Off: the sample plays once' });
    [['Loop start thousands', '1000 samples each, from the instrument\'s own start'], ['Loop start samples', 'Single samples, from the instrument\'s own start'], ['Loop size thousands', '1000 samples each, from the instrument\'s own size'], ['Loop size samples', 'Single samples, from the instrument\'s own size']].forEach(([label, help], i) => p(15 + i, 'Loop', label, { ...signed(999), control: 'number', help }));
    for (const q of out.slice(first + 1)) hide(q, (d, ctx) => isNone(layoutOf(ctx), word(d, base)));
  }

  add(P.xmode, 'common', 'Crossfade', 'Mode', list(['Off', 'XFade', 'XSwitch']));
  const x = (num, label, more, test) => hide(add(num, 'common', 'Crossfade', label, more), (d) => !test(word(d, P.xmode)));
  x(21, 'Direction', list(['Pri > Sec', 'Sec > Pri']), (m) => m > 0); x(22, 'Balance', upto(127), (m) => m === 1); x(23, 'Amount', upto(255), (m) => m === 1);
  x(24, 'Switch point', { options: KEYS.map(([n, k]) => [n, `${three(n)} (${k})`]), help: 'A key or a velocity' }, (m) => m === 2);
  add(P.low, 'common', 'Keyboard', 'Key range low', { options: KEYS }); add(P.high, 'common', 'Keyboard', 'Key range high', { options: KEYS });
  add(P.centre, 'common', 'Keyboard', 'Keyboard center', { options: KEYS, help: 'The key where keyboard modulation is zero' });
  add(P.tuning, 'common', 'Keyboard', 'Tuning', { ...list(D.TUNINGS), help: 'User: the User tuning page' });
  add(P.curve, 'common', 'Keyboard', 'Velocity curve', list(['Off', '1', '2', '3', '4', 'Global']));
  add(P.bend, 'common', 'Keyboard', 'Pitch bend range', { options: Array.from({ length: 14 }, (_, n) => [n, n === 13 ? 'Global' : `+/-${n}`]), help: 'In semitones' });
  add(P.portMode, 'common', 'Keyboard', 'Portamento mode', list(D.PORT_MODES));
  add(P.mix, 'common', 'Output', 'Mix select', { ...list(D.MIX), help: 'FXA and FXB: into the effects of the midimap' });

  for (const [base, g] of [[P.lfo1, 'LFO 1'], [P.lfo2, 'LFO 2']]) {
    add(base, 'mod', g, 'Shape', list(D.LFO_SHAPES));
    ['Rate', 'Delay', 'Variation'].forEach((l, i) => add(base + 1 + i, 'mod', g, l, { ...upto(127), ...(i ? {} : { help: '0.05 Hz to 25 Hz' }) }));
    add(base + 4, 'mod', g, 'Amount', AMOUNT);
  }
  add(P.aux + 6, 'mod', 'Auxiliary envelope', 'Amount', AMOUNT); add(P.aux, 'mod', 'Auxiliary envelope', 'Delay', { ...upto(127), help: '0 to 13 seconds' });
  ['Attack', 'Hold', 'Decay', 'Sustain', 'Release'].forEach((l, i) => add(P.aux + 1 + i, 'mod', 'Auxiliary envelope', l, upto(99)));

  [[P.fg1, 'fg1', 1], [P.fg2, 'fg2', 2]].forEach(([base, f, n]) => {
    add(base, f, `Function generator ${n}`, 'Amount', { ...AMOUNT, help: 'Heard only where a realtime cord brings the generator to something' });
    generator(add, f, base + 1, f, `Segments of generator ${n}`);
  });

  const cords = (base, group, from, only, help) => {
    for (let i = 0; i < CORDS; i++) {
      const w = base + 3 * i;
      add(w, 'cords', group, `${i + 1} From`, list(from)); add(w + 1, 'cords', group, `${i + 1} To`, { ...list(D.DESTS, only), help: PSNOTE }); add(w + 2, 'cords', group, `${i + 1} Amount`, { ...AMOUNT, ...(help ? { help } : {}) });
    }
  };
  cords(P.on, 'Note-on cords', D.SOURCES_ON);
  cords(P.rt, 'Realtime cords', D.SOURCES_RT, (n) => !D.NOTE_ON_ONLY.includes(n), 'Has no effect from Pitchwheel to Pitch: the pitch bend range counts there');
  ['A', 'B', 'C', 'D'].forEach((l, i) => add(P.amounts + i, 'cords', 'Controller amounts', `Control ${l}`, { ...AMOUNT, help: 'Its MIDI number is on the Master page' }));
  add(P.pressure, 'cords', 'Controller amounts', 'Pressure', AMOUNT);
  for (let i = 0; i < 3; i++) add(P.foot + i, 'cords', 'Footswitches', `Footswitch ${i + 1}`, { ...list(D.FOOT), help: PSNOTE });
  return out;
}

/** The values of a midimap that count now: an effect has up to ten settings, and the maker's Proteus FX manual says that a setting
 *  the effect has not can change another one. All of them while the unit's list is not known. */
export function mapWords(d) {
  const off = new Set();
  for (const [w, which] of FX) { const e = effectOf(known[which], word(d, w)); if (e) for (let i = e[2].length; i < M.values; i++) off.add(w + 1 + i); }
  return Array.from({ length: WORDS.midimap }, (_, i) => i).filter((i) => !off.has(i));
}

/** A plain sound: the first instrument of set 9, nothing moved but the pitch by the wheel. */
export function initPreset(name = 'Init', l = known) {
  const d = new Uint8Array(2 * WORDS.preset), s = (i, v) => setWord(d, i, v);
  s(P.high, 127); s(P.bend, 13); s(P.curve, 5); s(P.centre, 60); s(22, 64); s(23, 128); s(24, 64);
  s(P.on, 1); s(P.on + 1, 4); s(P.on + 2, 64); s(P.rt, 0); s(P.rt + 1, 1); s(P.foot, 1);
  for (const b of [P.lfo1, P.lfo2]) { s(b, 1); s(b + 1, 60); }
  for (const f of [P.fg1, P.fg2]) for (let i = 0; i < SEGMENTS; i++) s(f + 2 + i * SEG_WORDS, 100);
  s(P.aux + 4, 99);
  const flat = l.filters.find(([, n]) => /null/i.test(n))?.[0] ?? l.filters[0]?.[0] ?? 0;
  for (const b of [P.pri, P.sec]) { s(b + L.high, 127); s(b + L.volume, 127); s(b + L.sustain, 99); s(b + L.release, 20); s(b + L.loop, 1); s(b + L.filter, flat); s(b + L.level, 255); }
  s(P.pri, l.instruments.find(([, n]) => !/^(none|off)$/i.test(n))?.[0] ?? 9 * 256 + 1);
  return setPresetName(d, name);
}

// ------------------------------------------------------------------ a hyperpreset
export const H = { port: 12, fg: 13, zones: 61, count: 16, words: 11 };
export const ZONE_COLS = ['Preset', 'Volume', 'Pan', 'Key low', 'Key high', 'Velocity low', 'Velocity high', 'Velocity offset', 'Transpose', 'Tuning coarse', 'Tuning fine'];
export const zoneKeys = (z) => ZONE_COLS.map((_, i) => `p${H.zones + z * H.words + i}`);
export const HYPER_SECTIONS = [...Array.from({ length: 4 }, (_, q) => ({ key: `z${q}`, label: `Zones ${q * 4 + 1}-${q * 4 + 4}` })), { key: 'fg', label: 'Free-run generator' }];
export function hyperParams() {
  const out = [], add = maker(out);
  nameChars(add); out.forEach((p) => { p.section = 'z0'; });
  for (let z = 0; z < H.count; z++) {
    const w = H.zones + z * H.words, s = `z${z >> 2}`, g = `Zone ${z + 1}`, off = (d) => word(d, w) < 0, p = (i, more) => hide(add(w + i, s, g, ZONE_COLS[i], more), off);
    add(w, s, g, 'Preset', { control: 'list', options: PRESETS, dynamic: (d, ctx) => ({ options: presetOptions(ctx, layoutOf(ctx), word(d, w), true) }) });
    p(1, upto(127)); p(2, { ...signed(14), help: 'Added to the preset\'s own pan' }); p(3, { options: KEYS }); p(4, { options: KEYS });
    p(5, upto(127)); p(6, upto(127)); p(7, { ...signed(126), help: 'Added to the velocity of the key' });
    p(8, { ...signed(36), help: 'Moves the keyboard, not the samples' }); p(9, { ...signed(36), help: 'Semitones' }); p(10, { ...signed(64), help: '1/64 of a semitone' });
  }
  add(H.port, 'fg', 'Portamento', 'Portamento mode', list(D.PORT_MODES));
  generator(add, 'fr', H.fg, 'fg', 'Segments', true);
  return out;
}
export function initHyper(name = 'Init') {
  const d = new Uint8Array(2 * WORDS.hyper);
  for (let i = 0; i < SEGMENTS; i++) setWord(d, H.fg + 1 + i * SEG_WORDS, 100);
  for (let z = 0; z < H.count; z++) [z ? -1 : 0, 127, 0, 0, 127, 0, 127, 0, 0, 0, 0].forEach((v, i) => setWord(d, H.zones + z * H.words + i, v));
  return setPresetName(d, name);
}

// ------------------------------------------------------------------ a midimap
export const M = { channels: 12, words: 20, map: 332, fxA: 333, fxB: 344, values: 10, amountA: 355, amountB: 356, bToA: 357, outA: 358, outB: 359 };
export const ENABLES = ['MIDI', 'Preset change', 'Bank change', 'Volume', 'Pan', 'Pitch wheel', 'Mono pressure', 'Poly pressure', 'Control A', 'Control B', 'Control C', 'Control D', 'Footswitch 1', 'Footswitch 2', 'Footswitch 3'];
export const MAP_SECTIONS = [{ key: 'fx', label: 'Effects' }, ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c + 1}`, label: `Ch ${c + 1}` }))];
const FX = [[M.fxA, 'fxA', 'Effect A'], [M.fxB, 'fxB', 'Effect B']];
export function mapParams() {
  const out = [], add = maker(out);
  nameChars(add); out.forEach((p) => { p.section = 'fx'; });
  for (const [w, which, group] of FX) {
    add(w, 'fx', group, 'Type', {
      control: 'list', options: FX_IDS, dynamic: (d, ctx) => ({ options: effectOptions(layoutOf(ctx)[which], word(d, w)) }), fx: which,
      help: 'The names come from the unit when it is connected',
      // (another effect starts with its own settings, as its list gives them)
      set: (d, v) => { const was = word(d, w); setWord(d, w, v); const e = v === was ? null : effectOf(layoutOf(null)[which], v); if (e) for (let i = 0; i < M.values; i++) setWord(d, w + 1 + i, e[2][i]?.[3] ?? 0); },
    });
    for (let i = 0; i < M.values; i++) {
      add(w + 1 + i, 'fx', group, `Setting ${i + 1}`, {
        min: -128, max: 255,
        dynamic: (d, ctx) => {
          const l = layoutOf(ctx)[which], e = effectOf(l, word(d, w)), p = e?.[2][i];
          return !l.length || !e ? { hidden: false } : p ? { label: p[0], min: p[1], max: p[2], hidden: false, ...(p[1] < 0 ? { format: signed(p[2]).format } : {}) } : { hidden: true };
        },
      });
    }
  }
  const percent = { format: (v) => `${v}%` };
  add(M.amountA, 'fx', 'Amounts and outputs', 'Effect A amount', { ...upto(100), ...percent }); add(M.amountB, 'fx', 'Amounts and outputs', 'Effect B amount', { ...upto(100), ...percent });
  add(M.bToA, 'fx', 'Amounts and outputs', 'B into A', { ...upto(101), format: (v) => (v === 101 ? 'Only' : `${v}%`), help: 'Effect B through effect A. Only: effect B is not heard by itself' });
  add(M.outA, 'fx', 'Amounts and outputs', 'Effect A output', list(D.OUTS)); add(M.outB, 'fx', 'Amounts and outputs', 'Effect B output', list(D.OUTS));
  add(M.map, 'fx', 'Program changes', 'Program map', { options: [[-1, 'None'], ...[0, 1, 2, 3].map((n) => [n, String(n + 1)])], help: 'A map of the Program maps page. It counts on channels with MIDI bank 0' });
  for (let c = 0; c < 16; c++) {
    const w = M.channels + c * M.words, s = `ch${c + 1}`, g = `Channel ${c + 1}`, e = `Channel ${c + 1} receives`;
    add(w, s, g, 'Program', { control: 'list', options: PROGRAMS, dynamic: (d, ctx) => ({ options: programOptions(ctx, layoutOf(ctx), word(d, w)) }) });
    add(w + 2, s, g, 'Volume', upto(127)); add(w + 3, s, g, 'Pan', { min: -8, max: 7, format: (v) => (v === -8 ? 'P' : signed(7).format(v)), help: 'P: as the preset says' });
    add(w + 4, s, g, 'Mix', { options: [[-1, 'Preset'], ...D.MIX.map((n, i) => [i, n])], help: 'FXA and FXB: into the effects' });
    add(w + 1, s, g, 'MIDI bank', { ...list(D.BANKS), help: 'Where the program changes of this channel select' });
    ENABLES.forEach((label, i) => add(w + 5 + i, s, i ? e : g, label, ON));
  }
  return out;
}
export function initMap(name = 'Init', all = known) {
  const d = new Uint8Array(2 * WORDS.midimap), s = (i, v) => setWord(d, i, v);
  for (let c = 0; c < 16; c++) { const w = M.channels + c * M.words; [c, 0, 127, -8, -1].forEach((v, i) => s(w + i, v)); ENABLES.forEach((_, i) => s(w + 5 + i, 1)); }
  s(M.map, -1);
  for (const [w, which] of FX) { const l = all[which], e = l.find(([, n]) => /^(no effect|none|off)$/i.test(n)) ?? l[0]; s(w, e?.[0] ?? 0); e?.[2].forEach((p, i) => s(w + 1 + i, p[3])); }
  return setPresetName(d, name);
}

// ------------------------------------------------------------------ the master settings
export const MASTER = [256, 260, 261, 262, 263, 264, 266, 267, 268, 269, 270, 271, 272, 273, 274, 320, 323, 324, 325, 326];
const places = new Map(MASTER.map((n, i) => [n, i]));
export const masterAt = (num) => places.get(num);
export const midimapOptions = (ctx, l, v) => withOwn(programChoices(ctx, { object: 'midimap', values: Array.from({ length: Math.max(16, l.maps) }, (_, n) => n), label: (n) => `${String(n & 15).padStart(2, '0')} ${n < 16 ? 'RAM' : 'Card'}`, slot: (n) => [n >> 4, n & 15] }), v, (x) => `Midimap ${x}`);
export function masterParams() {
  const out = [], add = (num, group, label, more) => { out.push({ key: `m${num}`, num, group, label, ...at(masterAt(num)), ...more }); };
  add(260, 'Tuning', 'Master tune', { ...signed(64), help: '1/64 of a semitone' }); add(261, 'Tuning', 'Transpose', { ...signed(12), help: 'Semitones' });
  add(262, 'Playing', 'Global bend', { ...upto(12), format: (v) => `+/-${v}`, help: 'For presets with Pitch bend range at Global' }); add(263, 'Playing', 'Global velocity curve', list(['Off', ...'12345678']));
  add(320, 'Playing', 'Midimap', { control: 'list', options: midimapOptions(null, EMPTY, 0), dynamic: (d, ctx) => ({ options: midimapOptions(ctx, layoutOf(ctx), word(d, masterAt(320))) }), help: 'Loads the map: changes of the one before that are not stored are lost' });
  add(264, 'MIDI', 'Mode', { ...list(['Omni', 'Poly', 'Multi', 'Mono']), help: 'Multi: a program on each of the 16 channels' });
  add(256, 'MIDI', 'Basic channel', { options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), help: 'The Preset page edits the preset of this channel' });
  add(273, 'MIDI', 'Mode change', { ...list(['Disabled', 'Enabled']), help: 'Mode messages from MIDI' });
  add(274, 'MIDI', 'Device ID', { options: Array.from({ length: 16 }, (_, i) => [i, String(i)]), readOnly: true, help: 'Set it on the unit (MIDI MODE) and on the Connect page' });
  add(324, 'MIDI', 'Packet delay', { ...upto(999), control: 'number', help: 'Between the parts of long messages from the unit, about 0.6 ms each' });
  add(325, 'MIDI', 'Proteus SysEx', { ...ON, help: 'On: the unit also takes messages for a Proteus' });
  ['A', 'B', 'C', 'D'].forEach((l, i) => add(266 + i, 'Controllers', `Control ${l}`, { ...upto(31), control: 'cc', help: 'MIDI controller number' }));
  for (let i = 0; i < 3; i++) add(270 + i, 'Controllers', `Footswitch ${i + 1}`, { min: 64, max: 79, control: 'cc', help: 'MIDI controller number' });
  add(323, 'Panel', 'Auto-select', { ...ON, help: 'On: a played key selects the zone, key or note on the panel' });
  add(326, 'Panel', 'Compare', { ...ON, help: 'On: changes from here are heard only while the Preset menu is open on the unit. Leave it Off' });
  return out;
}
export function initMaster() {
  const d = new Uint8Array(2 * MASTER.length), s = (n, v) => setWord(d, masterAt(n), v);
  s(262, 2); s(264, 2); [1, 2, 3, 4].forEach((v, i) => s(266 + i, v)); [64, 65, 66].forEach((v, i) => s(270 + i, v)); s(324, 300);
  return d;
}

// ------------------------------------------------------------------ the four program maps
export const mapsParams = () => Array.from({ length: 4 * TABLE }, (_, k) => {
  const m = k >> 7, n = k & 127, q = n & ~31;
  return { key: `m${m}.${n}`, map: m, section: `m${m}`, group: `Map ${m + 1}: programs ${three(q)}-${three(q + 31)}`, label: `Program ${three(n)}`, ...at(k), sendKey: `map${m}`, control: 'list', options: PROGRAMS, dynamic: (d, ctx) => ({ options: programOptions(ctx, layoutOf(ctx), word(d, k)) }) };
});
export const initMaps = () => { const d = new Uint8Array(8 * TABLE); for (let k = 0; k < 4 * TABLE; k++) setWord(d, k, k & 127); return d; };
export { NOTES };
