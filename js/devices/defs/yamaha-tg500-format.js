// Yamaha TG500 (OS 1.20): voices, drum sets, performances, multis and the system settings as editor data, and the messages for them
// (docs/devices/yamaha-tg500.md). The data are the unit's own memories:
//   voice 162 bytes, performance 168, drum set 552, multi 198: effects and name 0-39h in all four, then
//   a performance has four layers of 27 bytes at 3Ch, a drum set 49 keys (C1-C5) of 10 bytes at 3Eh, a multi 16 parts of 8 bytes at 46h;
//   system 288: 32 settings, then 128 pairs of bytes for program changes
import * as D from './yamaha-tg500-data.js';
import { programChoices } from '../generic/program-list.js';

export const YAMAHA = 0x43, MODEL = 0x29, NAME_AT = 0x31, NAME_LEN = 8;
export const SIZE = { voice: 162, performance: 168, drum: 552, multi: 198, system: 288 };
export const LAYER_AT = 0x3c, LAYER_SIZE = 27, KEY_AT = 0x3e, KEY_SIZE = 10, KEYS = 49, FIRST_KEY = 36, PART_AT = 0x46, PART_SIZE = 8, TABLE_AT = 0x20;
export const RX_AT = 3, DEVICE_AT = 5, PROTECT_AT = 6, PROGRAM_AT = 7;
export const FX = [0x0a, 0x18]; // the two effects' twelve bytes each: four pairs, then four single ones
const FX_PARAM = [0x0a, 0x14];
export const layerAt = (n) => LAYER_AT + LAYER_SIZE * n, partAt = (n) => PART_AT + PART_SIZE * n, keyAt = (i) => KEY_AT + KEY_SIZE * i;
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i));
/** The memories of voices and drum sets: [name, the bank number of program changes, the bank bits in layers and parts, the dump type or null (preset)]. */
export const BANKS = [['Internal 1', 0, 0, 0], ['Internal 2', 3, 1, 3], ['Preset 1', 2, 8, null], ['Preset 2', 5, 9, null], ['Preset 3', 8, 10, null], ['Preset 4', 11, 11, null]];
export const PERFORMANCE_BANKS = [['Internal', 64, 0, 0], ['Preset 1', 66, 8, null], ['Preset 2', 69, 10, null]];
export const MULTI_BANK = 16;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const change = (ctx, group, sub, param, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, group, sub, param >> 7, param & 127, (v >> 7) & 127, v & 127, 0xf7];
export const tuneMsg = (ctx, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), 4, 0x40, v & 127, 0xf7];
export const protectOff = (ctx) => change(ctx, 4, 0, PROTECT_AT, 0);
const ID = { voice: '0065VC', drum: '0065DR', performance: '0065PF', multi: '0065MU', system: '0066SY' }, text = (s) => Array.from(s, (c) => c.charCodeAt(0));
export const EDIT = 0x7f, DRUM_NO = 63;
const numberOf = (kind, number) => (kind === 'drum' ? DRUM_NO : number); // a bank's drum set has the number 63; the unit answers no other
export const askDump = (ctx, kind, from = 0, number = 0) => [0xf0, YAMAHA, 0x20 | dev(ctx), 0x7a, ...text(`LM  ${ID[kind]}`), ...new Array(14).fill(0), from, numberOf(kind, number), 0xf7];
/** The bytes with 8 bits: two bytes in a dump. */
const WIDE = (() => {
  const fx = [...seq(10, 12), ...seq(24, 12)], S = (a) => new Set([...fx, ...a]);
  return {
    voice: S([63, 64, 68, 69, 73, 74, 75, 76, 88, 89, 102, 126, 127, 128, 129, 130, 158, 159, 160, 161]),
    performance: S([0, 1, 2, 3].flatMap((n) => [0, 1, 8, ...seq(13, 13)].map((o) => layerAt(n) + o))),
    multi: S(seq(0, 16).flatMap((n) => [partAt(n), partAt(n) + 1])), drum: S(seq(0, KEYS).flatMap((i) => [keyAt(i) + 1, keyAt(i) + 2])), system: new Set(),
  };
})();
const WORD = { voice: 0x3a, drum: 0x3a }; // two bytes sent as one number of 14 bits (no page shows them)
const PAD = { drum: 1 }; // one byte more at the end
/** A dump: to a memory (type `to`, number) or to what plays (EDIT). */
export function dumpMsg(ctx, kind, to, number, d) {
  const w = WIDE[kind], n = WORD[kind], data = Array.from(d).flatMap((b, i) => (i === n ? [((b << 1) | (d[i + 1] >> 7)) & 127] : w.has(i) ? [b >> 7, b & 127] : [b & 127])), body = [...text(`LM  ${ID[kind]}`), ...new Array(14).fill(0), to, numberOf(kind, number), ...data, ...new Array(PAD[kind] ?? 0).fill(0)];
  return [0xf0, YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
}
/** A dump taken apart: { kind: 'voice' | 'drum' | 'performance' | 'multi' | 'system' | 'wave' | 'sample', from, no, data }; null: another message. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || raw[2] & 0xf0 || raw[3] !== 0x7a || raw.at(-1) !== 0xf7) return null;
  const n = raw[4] * 128 + raw[5], id = String.fromCharCode(...raw.slice(6, 16)), kind = Object.keys(ID).find((k) => id === `LM  ${ID[k]}`) ?? { 'LM  0040WV': 'wave', 'LM  0040SA': 'sample' }[id];
  if (raw.length !== n + 8 || !kind) return null;
  let sum = 0;
  for (let i = 6; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const b = raw.slice(32, -2), at = { from: raw[30], no: raw[31] };
  if (!ID[kind]) return { kind, ...at, data: Uint8Array.from(b) };
  const w = WIDE[kind], size = SIZE[kind];
  if (b.length !== size + w.size + (PAD[kind] ?? 0)) return null;
  const data = new Uint8Array(size);
  for (let i = 0, j = 0; i < size; i++) { data[i] = w.has(i) ? (b[j] << 7) | b[j + 1] : b[j]; j += w.has(i) ? 2 : 1; }
  const two = WORD[kind];
  if (two) { const x = (data[two] << 7) | data[two + 1]; data[two] = x >> 8; data[two + 1] = x & 255; }
  return { kind, ...at, data };
}
/** Bytes that may be over 127 while the unit sends and takes only 7 bits in a dump: the LFO phase and the drum keys' output 4. */
const LOST = { voice: [0x6e], drum: seq(0, KEYS, keyAt) };
export const asDumped = (kind, d) => { const x = Uint8Array.from(d); for (const i of LOST[kind] ?? []) x[i] &= 127; return x; };
export const afterDump = (ctx, kind, d) => (LOST[kind] ?? []).filter((i) => d[i] & 128).map((i) => at(ctx, kind, d, i));
/** A setting's message taken apart: { group, sub, param, value }; { tune } for the master tune. */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw.at(-1) !== 0xf7) return null;
  if (raw.length === 7 && raw[3] === 4 && raw[4] === 0x40) return { tune: raw[5] };
  if (raw.length !== 11 || raw[3] !== MODEL) return null;
  return { group: raw[4], sub: raw[5], param: (raw[6] << 7) | raw[7], value: (raw[8] << 7) | raw[9] };
}

// ------------------------------------------------------------------ where a byte is in the messages
const GROUP = { multi: 0, performance: 1, voice: 2, drum: 3, system: 4 };
/** [group, sub, param] of a byte; null for the effects' own settings (settingMsg). */
export function addressOf(kind, at) {
  const g = GROUP[kind];
  if (kind === 'system') return at < TABLE_AT ? [4, 0, at] : [7, (at - TABLE_AT) >> 1, at & 1];
  if (at < 0x0a) return [g, 0, at];
  if (at < 0x16 || (at >= 0x18 && at < 0x24)) return null;
  if (at < 0x31) return [g, 0, at < 0x18 ? at - 4 : at - 8];
  const [from, size, count, first] = { performance: [LAYER_AT, LAYER_SIZE, 4, 1], drum: [KEY_AT, KEY_SIZE, KEYS, FIRST_KEY], multi: [PART_AT, PART_SIZE, 16, 1], voice: [SIZE.voice, 1, 0, 0] }[kind], i = Math.floor((at - from) / size);
  return at >= from && i < count ? [g, first + i, (at - from) % size] : [g, 0, at];
}
/** What a message of the unit changes: { kind, at } a byte, { kind, fx, setting } an effect's own setting; null: nothing the editor knows. */
export function placeOf({ group, sub, param }) {
  if (group === 7) return param < 2 ? { kind: 'system', at: TABLE_AT + 2 * sub + param } : null;
  const kind = Object.keys(GROUP).find((k) => GROUP[k] === group);
  if (!kind) return null;
  if (kind === 'system') return param < TABLE_AT ? { kind, at: param } : null;
  if (sub) {
    const [from, size, count, first] = { performance: [LAYER_AT, LAYER_SIZE, 4, 1], drum: [KEY_AT, KEY_SIZE, KEYS, FIRST_KEY], multi: [PART_AT, PART_SIZE, 16, 1] }[kind] ?? [0, 0, 0, 0], i = sub - first;
    return i >= 0 && i < count && param < size ? { kind, at: from + size * i + param } : null;
  }
  for (const fx of [0, 1]) if (param >= FX_PARAM[fx] && param < FX_PARAM[fx] + 8) return { kind, fx, setting: param - FX_PARAM[fx] };
  const at = param < 0x0a ? param : param < 0x14 ? param + 4 : param < 0x29 ? param + 8 : param;
  return at < { voice: SIZE.voice, performance: LAYER_AT, drum: KEY_AT, multi: PART_AT }[kind] ? { kind, at } : null;
}
/** ms from the start of a message until the unit is ready for the next (measured with its OS). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 80;
  if (isPause(b)) return PAUSE_MS;
  if (b[0] !== 0xf0 || b[1] !== YAMAHA) return 0;
  const wire = Math.ceil(b.length * 0.32), kind = b[2] & 0xf0, id = String.fromCharCode(b[12], b[13]);
  if (kind === 0x20) return { DR: 270, SY: 130 }[id] ?? 120;
  if (kind === 0x10) return b[3] === MODEL && !b[5] && !b[6] && (b[4] < 4 ? b[7] >= 1 && b[7] <= 3 : b[4] === 4 && b[7] === 12) ? 300 : wire + 3; // effect mode, types, bypass: until then it takes no request and no setting of the new type
  if (b.length < 32) return wire + 40;
  return wire + (String.fromCharCode(b[14], b[15]) === 'MU' ? 340 : b[30] === EDIT ? 260 : 40); // what plays also loads its effects: a new type at once after it would lose its settings
}

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v)), percent = (v) => `${v} %`;
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const p = (k, label, group, offset, more = {}) => ({ key: k, label, group, offset, size: 1, ...more });
const upTo = (max, more = {}) => ({ min: 0, max, ...more });
const RATE = upTo(63), FULL = upTo(127);
const CENTRE = { bias: 64, min: -63, max: 63, format: plus };
const NOTE = { options: range(0, 127, noteName), control: 'list' };
const SWITCH = { options: list(['off', 'on']), control: 'switch' };
/** Some bits of a byte; the others stay. */
const bits = (at, shift, width) => { const mask = ((1 << width) - 1) << shift; return { get: (d) => (d[at] & mask) >> shift, set: (d, v) => { d[at] = (d[at] & ~mask) | ((v << shift) & mask); } }; };
const bit = (at, n) => bits(at, n, 1);
/** Sign and size in one byte: the bit `sign` is the minus, `shift` moves both. */
const sized = (at, max, sign, shift = 0) => {
  const all = ((sign << 1) - 1) << shift;
  return { min: -max, max, format: plus, get: (d) => { const b = (d[at] & all) >> shift, v = b & (sign - 1); return b & sign && v ? -v : v; }, set: (d, v) => { d[at] = (d[at] & ~all) | ((v < 0 ? sign | -v : v) << shift); } };
};
const seven = (at, shift = 0) => sized(at, 7, 8, shift), wide = (at, max = 127) => sized(at, max, 128);
/** An offset of a performance: a signed byte. */
const offset = (at, max) => ({ min: -max, max, format: plus, get: (d) => (d[at] << 24) >> 24, set: (d, v) => { d[at] = v & 255; } });
const around = (at) => ({ min: -127, max: 127, format: plus, get: (d) => d[at] - 128, set: (d, v) => { d[at] = v + 128; } });
const panText = (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`);
const PAN = { bias: 32, min: -31, max: 31, format: panText };
export const waveText = (bank, v) => (bank < 2 ? (D.WAVES[bank][v - 1] ? `${v} ${D.WAVES[bank][v - 1]}` : String(v)) : bank === 2 ? `Card ${v}` : `Internal ${v}`);
const waveCount = (bank) => (bank < 2 ? D.WAVES[bank].length : 64);
const waveBank = (at, wave) => ({ options: [[0, 'Preset 1'], [1, 'Preset 2'], [3, 'Internal'], [2, 'Card']], relayout: true, help: 'Internal: samples in the unit\'s own wave memory. Card: the waves of a card; without one the unit takes no number.', get: bits(at, 0, 2).get, set: (d, v) => { bits(at, 0, 2).set(d, v); d[wave] = Math.max(1, Math.min(waveCount(v), d[wave])); } });
const waveOf = (bankAt) => ({ options: range(1, 244, (v) => waveText(0, v)), control: 'list', dynamic: (d) => { const b = d[bankAt] & 3; return { options: range(1, waveCount(b), (v) => waveText(b, v)), min: 1, max: waveCount(b) }; } });

// ------------------------------------------------------------------ effects: the same bytes in voices, drum sets, performances and multis
const kindText = ([unit, t], v) => { const s = Array.isArray(t) && typeof t[0] === 'number' ? (() => { const x = t[0] + t[1] * v, n = x.toFixed(t[3]).replace(/^-(0\.?0*)$/, '$1'); return t[4] && x > 0 ? `+${n}` : n; })() : t[v] ?? String(v); return unit && !/^thru/.test(s) ? `${s} ${unit}` : s; };
const kindMax = ([, t]) => (typeof t[0] === 'number' ? t[2] : t.length - 1);
const isList = ([, t]) => typeof t[0] !== 'number' && t.length < 7;
export const typeAt = (fx) => 2 + fx;
/** What setting i of effect fx is with the type in d: { label, kind, at (its byte), wide (two bytes) }; null: none. */
export function settingOf(d, fx, i) {
  const s = D.EFFECTS[d[typeAt(fx)]]?.[1][i];
  if (!s) return null;
  const [label, kind, o] = s, two = o < 8;
  return { label, kind: D.KINDS[kind], at: FX[fx] + (two ? o & ~1 : o), two };
}
export const readSetting = (d, fx, i) => { const s = settingOf(d, fx, i); return !s ? 0 : s.two ? (d[s.at] << 8) | d[s.at + 1] : d[s.at]; };
export function writeSetting(d, fx, i, v) { const s = settingOf(d, fx, i); if (!s) return; if (s.two) { d[s.at] = v >> 8; d[s.at + 1] = v & 255; } else d[s.at] = v; }
export const settingMax = (d, fx, i) => { const s = settingOf(d, fx, i); return s ? kindMax(s.kind) : 0; };
// our own start values, by what a setting is; the unit loads its own when a type is chosen, so the editor sends these along
const START = [[/Reverb Time/, 0.25], [/High Ratio/, 0.6], [/Diffusion|Density/, 0.8], [/(Left|Right|Centre) (Delay|Initial)|Delay Time/, 0.45], [/Feedback (1 |2 )?Delay/, 0.45], [/Right Feedback Delay|Left Feedback Delay/, 0.45], [/Feedback/, 0.6], [/Initial Delay|Reverb Delay|Mod Delay/, 0.1], [/Pitch$|Pitch \d|Fine/, 0.5], [/Gain|Balance|Early/, 0.5], [/LPF/, 0.8], [/HPF/, 0], [/Mod Speed|Speed/, 0.05], [/Depth|Level|Distortion|Enhance/, 0.6], [/Fade/, 0.5]];
export function effectStart(d, fx) {
  d.fill(0, FX[fx], FX[fx] + 12);
  for (let i = 0; i < 8; i++) { const s = settingOf(d, fx, i); if (s) writeSetting(d, fx, i, Math.round(kindMax(s.kind) * (START.find(([re]) => re.test(s.label))?.[1] ?? 0.3))); }
}
const DEVICE_NAMES = { 1: 'Modulation', 2: 'Breath', 4: 'Foot Controller', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 32: 'Bank Select', 64: 'Hold 1', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 69: 'Hold 2', 91: 'Effect Depth', 92: 'Tremolo Depth', 93: 'Chorus Depth', 94: 'Celeste Depth', 95: 'Phaser Depth', 96: 'Data increment', 97: 'Data decrement', 98: 'NRPN', 99: 'NRPN', 100: 'RPN', 101: 'RPN' };
const controllerText = (v) => `CC ${v}${DEVICE_NAMES[v] ? ` ${DEVICE_NAMES[v]}` : ''}`;
const DEVICES = { options: range(0, 124, (v) => (v === 0 ? 'off' : { 121: 'Aftertouch', 122: 'Velocity', 123: 'Key', 124: 'Effect LFO' }[v] ?? (v === 120 ? 'CC 120 All Sound Off' : controllerText(v)))), control: 'list' };
const targetText = (d, v) => {
  const name = (fx, i) => { const s = settingOf(d, fx, i); return `Effect ${fx + 1}: ${s ? s.label : `setting ${i + 1}`}`; };
  if (v >= 1 && v <= 8) return name(0, v - 1);
  if (v >= 11 && v <= 18) return name(1, v - 11);
  return { 0: 'off', 9: 'Level 1a', 10: 'Level 1b', 19: 'Level 2a', 20: 'Level 2b', 21: 'Effect 2 Mix', 22: 'Wet Out 1', 23: 'Wet Out 2', 24: 'Control 1 Minimum', 25: 'Control 1 Maximum', 26: 'LFO Wave', 27: 'LFO Speed', 28: 'LFO Delay' }[v];
};
const TARGETS = { options: range(0, 28, (v) => targetText(new Uint8Array(4), v)), control: 'list', dynamic: (d) => ({ options: range(0, 28, (v) => targetText(d, v)) }), help: 'What the controller moves. The unit leaves out settings it cannot move while a note sounds.' };
export const effectParams = (section) => {
  const off = (d) => d[1] === 0, hide = (more) => (d, ctx) => (off(d) ? { hidden: true } : more?.(d, ctx) ?? {});
  const q = (k, label, group, o, more = {}) => ({ ...p(k, label, group, o, more), section, dynamic: hide(more.dynamic) });
  const effect = (fx) => {
    const g = `Effect ${fx + 1}`, n = fx + 1, out = fx ? 0x24 : 0x16;
    return [
      q(`fx${n}type`, 'Type', g, typeAt(fx), { options: list(D.EFFECTS.map((e) => e[0])), control: 'list', relayout: true, set: (d, v) => { if (d[typeAt(fx)] !== v) { d[typeAt(fx)] = v; effectStart(d, fx); } } }),
      ...seq(0, 8).map((i) => ({ ...q(`fx${n}_${i + 1}`, `Setting ${i + 1}`, g, FX[fx] + i, { min: 0, max: 1998, get: (d) => readSetting(d, fx, i), set: (d, v) => writeSetting(d, fx, i, v), dynamic: (d) => {
        const s = settingOf(d, fx, i);
        if (!s) return { hidden: true };
        const max = kindMax(s.kind), show = (v) => kindText(s.kind, v);
        return isList(s.kind) ? { label: s.label, options: range(0, max, show), min: 0, max } : { label: s.label, min: 0, max, format: show };
      } }), fx, setting: i })),
      q(`fx${n}a`, `Level ${n}a`, g, out, upTo(100, { format: percent })), q(`fx${n}b`, `Level ${n}b`, g, out + 1, upTo(100, { format: percent })),
      ...(fx ? [q('fx2mix', 'Effect 2 Mix', g, 0x26, upTo(100, { format: percent }))] : []),
    ];
  };
  const M = 'Effect mix', C = 'Effect control';
  return [
    { ...p('fxmode', 'Mode', M, 1, { options: list(['off', 'serial', 'parallel']), relayout: true }), section },
    q('wet1', 'Wet Out 1', M, 0x27, upTo(100, { format: percent, help: 'The effect\'s share at output 1; the rest is the dry sound.' })), q('wet2', 'Wet Out 2', M, 0x28, upTo(100, { format: percent, help: 'The effect\'s share at output 2; the rest is the dry sound.' })),
    q('ins1b', 'Insert 1b', M, 0x2e, upTo(100, { format: percent })), q('ins2a', 'Insert 2a', M, 0x2f, upTo(100, { format: percent })), q('ins2b', 'Insert 2b', M, 0x30, upTo(100, { format: percent })),
    ...effect(0), ...effect(1),
    ...[1, 2].flatMap((n) => { const [to, lo, hi] = n === 1 ? [4, 0x29, 0x2a] : [6, 8, 9]; return [q(`ct${n}dev`, `Controller ${n}`, C, to + 1, DEVICES), q(`ct${n}to`, `Controls ${n}`, C, to, TARGETS), q(`ct${n}lo`, `Minimum ${n}`, C, lo, upTo(100, { format: percent })), q(`ct${n}hi`, `Maximum ${n}`, C, hi, upTo(100, { format: percent }))]; }),
    q('fxlfo', 'LFO Wave', C, 0x2b, { options: list(['triangle', 'saw down', 'saw up', 'square', 'sine', 'sample & hold', 'one time']) }), q('fxlspd', 'LFO Speed', C, 0x2c, upTo(99)), q('fxldly', 'LFO Delay', C, 0x2d, upTo(99)),
  ];
};
export const EFFECT_LAYOUT = [{ group: 'Effect mix' }, { group: 'Effect 1' }, { group: 'Effect 2' }, { group: 'Effect control' }];

// ------------------------------------------------------------------ voices
/** A chain of break points: each stays between its neighbours, as on the unit. */
const breakPoint = (at, i) => (d) => { const min = i ? d[at + i - 1] + 1 : 0, max = i < 3 ? d[at + i + 1] - 1 : 127; return { options: range(Math.min(min, d[at + i]), Math.max(max, d[at + i]), noteName) }; };
const scaling = (k, group, at) => seq(0, 4).flatMap((i) => [p(`${k}bp${i + 1}`, `Break Point ${i + 1}`, group, at + i, { ...NOTE, relayout: true, dynamic: breakPoint(at, i) }), p(`${k}of${i + 1}`, `Offset ${i + 1}`, group, at + 4 + i, around(at + 4 + i))]);
const inSection = (section, params) => params.map((x) => ({ ...x, section }));
const CONTROL_NAMES = { CT: '', MW: 'MC1', FC: 'MC2', AT: 'Aftertouch', Pmod: 'Pitch Mod', Amod: 'Amplitude Mod', Fmod: 'Filter Mod', Cof: 'Cutoff', EGBs: 'EG Bias', PtBs: 'Pitch Bias', PBRange: 'Pitch Bend Range', VLLoLim: 'Volume Minimum', TotalLevel: 'Total Level', EF: 'Effect', SendLvl: 'Send Level', OS: 'Wave', FrqFine: 'Fine Tune', Random: 'Random Pitch', NoteSft: 'Note Shift', PEG: 'Pitch EG', AEG: 'Amplitude EG', FLT: 'Filter', LFO: 'LFO', RlsRt: 'Release Rate', RlsRt1: 'Release Rate 1', RlsRt2: 'Release Rate 2', RlsLvl: 'Release Level', RlsLv1: 'Release Level 1', RlsLv2: 'Release Level 2', LvlVel: 'Velocity to Level', RtVel: 'Velocity to Rate', SpdVel: 'Velocity to Speed', SpdRnd: 'Random Speed', Reso: 'Resonance', CofVel: 'Velocity to Cutoff', ARVel: 'Velocity to Rate', CofFrq: 'Cutoff', Band: 'Band Width' };
export const controlText = (v) => { const s = D.CONTROLS[v]; return !v ? 'off' : s.split('_').map((x) => CONTROL_NAMES[x] ?? x.replace(/^(Rate|Level)(\d)$/, '$1 $2').replace(/^BPLvl(\d)$/, 'Scaling Offset $1')).filter(Boolean).join(' '); };
const CONTROL = { options: range(0, 75, controlText), control: 'list' };
const fixed = (d) => !!(d[0x59] & 128), filterOn = (d) => (d[0x84] & 7) !== 0, byLfo = (d) => !!(d[0x84] & 32), when = (test, more) => ({ ...more, dynamic: (d, ctx) => (test(d) ? more.dynamic?.(d, ctx) ?? {} : { hidden: true }) });
const F = (k, label, group, at, more) => p(k, label, group, at, when(filterOn, more)), FE = (k, label, at, more) => p(k, label, 'Filter EG', at, when((d) => filterOn(d) && !byLfo(d), more));
const cutoffText = (d, v) => { const hz = D.CUTOFF[(d[0x84] & 7) === 2 ? 1 : 0][v]; return hz ? `${v} (${hz})` : String(v); };
export const VOICE_PARAMS = [
  ...inSection('voice', [
    p('volume', 'Total Level', 'Voice', 0x55, FULL), p('vollow', 'Volume Minimum', 'Voice', 0x4e, { ...FULL, help: 'What is left with the volume controller at 0.' }), p('send', 'Effect Send', 'Voice', 0x56, FULL),
    p('bend', 'Pitch Bend Range', 'Voice', 0x4d, { ...upTo(12), ...bits(0x4d, 0, 4) }), p('atmode', 'Aftertouch', 'Voice', 0x4c, { options: list(['channel', 'poly']) }),
    p('bank', 'Wave Bank', 'Wave', 0x57, waveBank(0x57, 0x58)), p('slot', 'Card Slot', 'Wave', 0x39, { options: list(['1', '2']), dynamic: (d) => ((d[0x57] & 3) === 2 ? {} : { hidden: true }) }), p('wave', 'Wave', 'Wave', 0x58, waveOf(0x57)), p('reverse', 'Reverse', 'Wave', 0x57, { ...SWITCH, ...bit(0x57, 2) }),
    p('mode', 'Frequency Mode', 'Wave', 0x59, { options: list(['normal', 'fixed']), relayout: true, ...bit(0x59, 7), help: 'fixed: every key plays the note selected here.' }),
    p('shift', 'Note Shift', 'Wave', 0x59, when((d) => !fixed(d), { min: -64, max: 63, format: plus, get: (d) => (d[0x59] & 127) - 64, set: (d, v) => { d[0x59] = (d[0x59] & 128) | (v + 64); } })), p('note', 'Fixed Note', 'Wave', 0x59, when(fixed, { ...NOTE, ...bits(0x59, 0, 7) })),
    p('fine', 'Fine Tune', 'Wave', 0x5a, CENTRE), p('random', 'Random Pitch', 'Wave', 0x5b, { ...upTo(7), ...bits(0x5b, 4, 3) }),
    p('lwave', 'Wave', 'LFO', 0x6d, { options: list(['triangle', 'saw down', 'saw up', 'square', 'sine', 'sample & hold']) }), p('lspd', 'Speed', 'LFO', 0x68, upTo(99)), p('ldly', 'Delay', 'LFO', 0x69, upTo(99)), p('lph', 'Phase', 'LFO', 0x6e, upTo(180, { format: (v) => `${v}°`, help: 'Over 127 the unit leaves 128 out of its dumps: a stored or saved voice has another phase then.' })),
    p('lpm', 'Pitch Mod Depth', 'LFO', 0x6a, FULL), p('lam', 'Amplitude Mod Depth', 'LFO', 0x6b, FULL), p('lfm', 'Filter Mod Depth', 'LFO', 0x6c, FULL),
    p('lrnd', 'Random Speed', 'LFO', 0x6f, { ...upTo(7), ...bits(0x6f, 4, 3) }), p('lvel', 'Velocity to Speed', 'LFO', 0x6f, seven(0x6f)), p('lscl', 'Speed Scaling', 'LFO', 0x70, seven(0x70)),
  ]),
  ...inSection('amp', [
    p('amode', 'Mode', 'Amplitude EG', 0x72, { options: list(['attack', 'hold']), relayout: true, ...bit(0x72, 6), help: 'hold: starts at full level for the Hold Time, without an attack.' }), p('ar1', 'Rate 1', 'Amplitude EG', 0x73, { ...RATE, dynamic: (d) => ({ label: d[0x72] & 64 ? 'Hold Time' : 'Rate 1' }) }),
    p('ar2', 'Rate 2', 'Amplitude EG', 0x74, RATE), p('al2', 'Level 2', 'Amplitude EG', 0x78, RATE), p('ar3', 'Rate 3', 'Amplitude EG', 0x75, RATE), p('al3', 'Level 3', 'Amplitude EG', 0x79, RATE), p('ar4', 'Rate 4', 'Amplitude EG', 0x76, RATE), p('arr', 'Release Rate', 'Amplitude EG', 0x77, RATE), p('ars', 'Rate Scaling', 'Amplitude EG', 0x72, seven(0x72)),
    p('avel', 'Velocity', 'Amplitude EG', 0x82, seven(0x82)), p('avr', 'Velocity to Rate', 'Amplitude EG', 0x82, seven(0x82, 4)), ...scaling('a', 'Level scaling', 0x7a),
    ...[1, 2, 3].map((n) => p(`pr${n}`, `Rate ${n}`, 'Pitch EG', 0x5b + n, RATE)), p('prr', 'Release Rate', 'Pitch EG', 0x5f, RATE), ...[0, 1, 2, 3].map((n) => p(`pl${n}`, `Level ${n}`, 'Pitch EG', 0x60 + n, CENTRE)), p('prl', 'Release Level', 'Pitch EG', 0x64, CENTRE),
    p('ploop', 'Loop', 'Pitch EG', 0x65, { ...SWITCH, ...bit(0x65, 6) }), p('prng', 'Range', 'Pitch EG', 0x65, { options: list(['1/8 octave', '1/2 octave', '1 octave', '2 octaves']), ...bits(0x65, 4, 2) }), p('prs', 'Rate Scaling', 'Pitch EG', 0x65, seven(0x65)), p('pvel', 'Velocity', 'Pitch EG', 0x66, seven(0x66)), p('pvr', 'Velocity to Rate', 'Pitch EG', 0x66, seven(0x66, 4)),
  ]),
  ...inSection('filter', [
    p('ftype', 'Type', 'Filter', 0x84, { options: list(['through', 'low pass 24 dB', 'high pass', 'band pass', 'band elimination', 'low pass 12 dB']), relayout: true, ...bits(0x84, 0, 3) }), F('cut', 'Cutoff', 'Filter', 0x8b, upTo(127, { dynamic: (d) => ({ format: (v) => cutoffText(d, v) }) })),
    p('res', 'Resonance', 'Filter', 0x85, when((d) => (d[0x84] & 7) === 1, upTo(99))), p('band', 'Band Width', 'Filter', 0x8a, when((d) => [3, 4].includes(d[0x84] & 7), FULL)), F('fctl', 'Moved by', 'Filter', 0x84, { options: list(['envelope', 'LFO']), relayout: true, ...bit(0x84, 5) }),
    F('fvel', 'Velocity', 'Filter', 0x86, sized(0x86, 63, 64)), F('fvr', 'Velocity to Rate', 'Filter', 0x88, sized(0x88, 63, 64)), F('fvt', 'Velocity Moves', 'Filter', 0x84, { options: list(['the attack', 'the whole envelope']), ...bit(0x84, 3) }),
    ...[1, 2, 3, 4].map((n) => FE(`fr${n}`, `Rate ${n}`, 0x8b + n, RATE)), FE('frr1', 'Release Rate 1', 0x90, RATE), FE('frr2', 'Release Rate 2', 0x91, RATE), ...[0, 1, 2, 3, 4].map((n) => FE(`fl${n}`, `Level ${n}`, 0x92 + n, CENTRE)), FE('frl1', 'Release Level 1', 0x97, CENTRE), FE('frl2', 'Release Level 2', 0x98, CENTRE), FE('frs', 'Rate Scaling', 0x99, seven(0x99)),
    ...scaling('f', 'Filter scaling', 0x9a).map((x) => ({ ...x, dynamic: (d) => (filterOn(d) ? x.dynamic?.(d) ?? {} : { hidden: true }) })),
  ]),
  ...inSection('control', [
    ...[[1, 0x3c], [2, 0x41]].flatMap(([n, at]) => [['p', 'Pitch Mod', 0], ['a', 'Amplitude Mod', 1], ['f', 'Filter Mod', 2]].map(([k, label, o]) => p(`mc${n}${k}`, `MC${n} ${label}`, 'Controllers', at + o, FULL)).concat([p(`mc${n}c`, `MC${n} Cutoff`, 'Controllers', at + 3, wide(at + 3)), p(`mc${n}e`, `MC${n} EG Bias`, 'Controllers', at + 4, wide(at + 4))])),
    p('atp', 'Aftertouch Pitch Mod', 'Controllers', 0x46, FULL), p('ata', 'Aftertouch Amplitude Mod', 'Controllers', 0x47, FULL), p('atf', 'Aftertouch Filter Mod', 'Controllers', 0x48, FULL), p('atc', 'Aftertouch Cutoff', 'Controllers', 0x49, wide(0x49)), p('ate', 'Aftertouch EG Bias', 'Controllers', 0x4a, wide(0x4a)), p('atb', 'Aftertouch Pitch Bias', 'Controllers', 0x4b, sized(0x4b, 12, 16)),
    ...[[3, 0x4f], [4, 0x52]].flatMap(([n, at]) => [p(`mc${n}to`, `MC${n} Controls`, 'Free controllers', at, CONTROL), p(`mc${n}lo`, `MC${n} Minimum`, 'Free controllers', at + 1, upTo(100, { format: percent })), p(`mc${n}hi`, `MC${n} Maximum`, 'Free controllers', at + 2, upTo(100, { format: percent }))]),
  ]),
  ...effectParams('effects'),
];
export const VOICE_SECTIONS = [['voice', 'Voice'], ['amp', 'Envelopes'], ['filter', 'Filter'], ['control', 'Controllers'], ['effects', 'Effects']].map(([key, label]) => ({ key, label }));

// ------------------------------------------------------------------ choosing sounds
export const bankText = (v) => String(v).padStart(2, '0');
/** The sounds of a bank by number and name; voice 63 is the bank's drum set. */
function choices(ctx, kind, bank, count) {
  const names = kind === 'performance' ? ctx?.names?.performance : ctx?.names?.voice, preset = bank < 2 && kind === 'voice' ? null : kind === 'voice' ? D.PRESET_VOICES[bank - 2] : kind === 'performance' && bank ? D.PRESET_PERFORMANCES[bank - 1] : null;
  return programChoices(ctx, { count, label: bankText, names: { get: (k) => { const v = Number(k.split(':')[1]); return kind === 'multi' ? ctx?.names?.multi?.get?.(`0:${v}`) : kind === 'voice' && v === DRUM_NO ? (preset ? D.PRESET_DRUMS[bank - 2] : ctx?.names?.drum?.get?.(`${bank}:0`) ?? 'Drum set') : preset?.[v] ?? names?.get?.(`${bank}:${v}`); } } });
}
const bankIndex = (list, code) => Math.max(0, list.findIndex((b) => b[2] === code));

// ------------------------------------------------------------------ drum sets
export const DRUM_PARAMS = [
  ...inSection('set', [p('volume', 'Total Level', 'Drum set', 0x3d, FULL), p('vollow', 'Volume Minimum', 'Drum set', 0x3c, { ...FULL, help: 'What is left with the volume controller at 0.' })]),
  ...inSection('keys', seq(0, KEYS).flatMap((i) => {
    const at = keyAt(i), n = FIRST_KEY + i, g = noteName(n), q = (k, label, o, more) => p(`${k}${n}`, label, g, at + o, more);
    return [
      q('bank', 'Wave Bank', 0, waveBank(at, at + 1)), q('wave', 'Wave', 1, { ...waveOf(at), relayout: true }), q('rev', 'Reverse', 0, { ...SWITCH, ...bit(at, 2) }), q('vol', 'Volume', 2, FULL), q('shift', 'Note Shift', 4, { bias: 64, min: -48, max: 36, format: plus }), q('fine', 'Fine Tune', 3, CENTRE), q('pan', 'Pan', 5, PAN),
      q('gate', 'Gate Time', 9, { options: list(['short', 'normal', 'long', 'very long']), ...bits(at + 9, 5, 2) }), q('alt', 'Alternate Group', 9, { options: list(['off', '1', '2', '3', '4', '5']), help: 'Keys of one group cut each other off (closed and open hi-hat).', get: (d) => ((d[at + 9] & 31) ? 32 - Math.clz32(d[at + 9] & 31) : 0), set: (d, v) => { d[at + 9] = (d[at + 9] & 0x60) | (v ? 1 << (v - 1) : 0); } }),
      q('out', 'Single Output', 0, { ...OUTPUT(at), help: 'The unit leaves output 4 out of its dumps: a stored or saved drum set loses it.' }), q('send', 'Effect Send', 7, FULL), q('svel', 'Send Velocity', 8, seven(at + 8)),
      ...[['s1a', '1a', 0], ['s1b', '1b', 1], ['s2a', '2a', 2], ['s2b', '2b', 3], ['dry1', 'Dry 1', 4], ['dry2', 'Dry 2', 5]].map(([k, label, b]) => q(k, label, 6, { ...SWITCH, ...bit(at + 6, b) })),
    ];
  })),
  ...effectParams('effects'),
];
/** The four single outputs: one bit each, at most one on. */
function OUTPUT(at) { return { options: list(['off', '1', '2', '3', '4']), get: (d) => (d[at] >> 4 ? 32 - Math.clz32(d[at] >> 4) : 0), set: (d, v) => { d[at] = (d[at] & 15) | (v ? 8 << v : 0); } }; }
export const DRUM_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'set', label: 'Set' }, { key: 'effects', label: 'Effects' }];
/** The keys of a drum set as the page's table. */
export const DRUM_KIT = {
  section: 'keys', label: 'Keys C1 - C5', octave: -2,
  maps: (d) => [{ key: 'set', label: nameOf(d), kit: { label: nameOf(d), notes: seq(0, KEYS).map((i) => ({ note: FIRST_KEY + i, label: waveText(d[keyAt(i)] & 3, d[keyAt(i) + 1]).replace(/^\d+ /, '') })) } }],
  columns: [['bank', 'Bank'], ['wave', 'Wave'], ['vol', 'Volume'], ['shift', 'Shift'], ['fine', 'Fine'], ['pan', 'Pan'], ['rev', 'Reverse'], ['gate', 'Gate'], ['alt', 'Alt. Group'], ['out', 'Output'], ['send', 'Send'], ['svel', 'Send Vel.'], ['s1a', '1a'], ['s1b', '1b'], ['s2a', '2a'], ['s2b', '2b'], ['dry1', 'Dry 1'], ['dry2', 'Dry 2']].map(([key, label]) => ({ key, label })),
  param: (() => { const by = new Map(DRUM_PARAMS.map((x) => [x.key, x])); return (_m, c, note) => by.get(`${c}${note}`); })(),
  channel: (_m, g) => g.ctx.channel,
};

// ------------------------------------------------------------------ performances
const LAYER = ['A', 'B', 'C', 'D'], SOURCE = list(['off', 'layer A', 'layer B', 'layer C', 'layer D']);
const bankParam = (list_, at, more) => ({ options: list_.map((b, i) => [i, b[0]]), relayout: true, get: (d) => bankIndex(list_, d[at] & 15), set: (d, v) => { d[at] = (d[at] & 0xf0) | list_[v][2]; }, ...more });
export const PERFORMANCE_PARAMS = [
  ...inSection('common', [p('volume', 'Total Level', 'Performance', 0x3b, FULL)]),
  ...LAYER.flatMap((L, n) => {
    const at = layerAt(n), on = (d) => !!(d[at + 1] & 128), q = (k, label, group, o, more) => p(`${L}${k}`, label, group, at + o, k === 'on' ? more : when(on, more));
    return inSection(`l${n + 1}`, [
      q('on', 'On', 'Voice', 1, { ...SWITCH, relayout: true, get: (d) => d[at + 1] >> 7, set: (d, v) => { d[at + 1] = v ? 128 | (d[at + 1] & 63) : 0; } }), q('bank', 'Bank', 'Voice', 0, bankParam(BANKS, at)),
      q('voice', 'Voice', 'Voice', 1, { options: choices(null, 'voice', 0, 63), control: 'list', get: (d) => Math.min(62, d[at + 1] & 63), set: (d, v) => { d[at + 1] = 128 | v; }, dynamic: (d, ctx) => ({ options: choices(ctx, 'voice', bankIndex(BANKS, d[at] & 15), 63) }) }),
      q('vol', 'Volume', 'Voice', 2, FULL), q('pan', 'Pan', 'Voice', 5, PAN), q('shift', 'Note Shift', 'Voice', 4, CENTRE), q('tune', 'Tune', 'Voice', 3, seven(at + 3)),
      q('fix', 'Fixed', 'Voice', 0x19, { ...SWITCH, relayout: true, ...bit(at + 0x19, 7), help: 'Every key plays the note selected here.' }), q('fnote', 'Fixed Note', 'Voice', 0x19, { ...NOTE, ...bits(at + 0x19, 0, 7), dynamic: (d) => (d[at + 0x19] & 128 ? {} : { hidden: true }) }), q('sus', 'Sustain Pedal', 'Voice', 0x18, { ...SWITCH, ...bit(at + 0x18, 5) }), q('peg', 'Pitch EG', 'Voice', 0x18, { ...SWITCH, ...bit(at + 0x18, 4) }),
      q('nlo', 'Note Limit Low', 'Limits', 9, NOTE), q('nhi', 'Note Limit High', 'Limits', 10, NOTE), q('vlo', 'Velocity Limit Low', 'Limits', 11, { min: 1, max: 127 }), q('vhi', 'Velocity Limit High', 'Limits', 12, { min: 1, max: 127 }),
      q('ar1', 'Attack Rate', 'Changes to the voice', 13, offset(at + 13, 63)), q('ar23', 'Decay Rates', 'Changes to the voice', 14, offset(at + 14, 63)), q('ar4', 'Sustain Rate', 'Changes to the voice', 15, offset(at + 15, 63)), q('arr', 'Release Rate', 'Changes to the voice', 16, offset(at + 16, 63)), q('avel', 'Velocity', 'Changes to the voice', 17, offset(at + 17, 14)),
      q('cut', 'Cutoff', 'Changes to the voice', 18, offset(at + 18, 127)), q('res', 'Resonance', 'Changes to the voice', 20, offset(at + 20, 99)), q('fvel', 'Velocity to Cutoff', 'Changes to the voice', 19, offset(at + 19, 127)), q('lspd', 'LFO Speed', 'Changes to the voice', 21, offset(at + 21, 99)), q('ldep', 'LFO Depth', 'Changes to the voice', 22, offset(at + 22, 99)),
      q('at', 'Aftertouch', 'Controllers', 0x17, { options: SOURCE, ...bits(at + 0x17, 0, 3), help: 'The layer whose voice says what the controller does here.' }), q('mc1', 'MC1', 'Controllers', 0x17, { options: SOURCE, ...bits(at + 0x17, 4, 3), help: 'The layer whose voice says what the controller does here.' }), q('mc2', 'MC2', 'Controllers', 0x18, { options: SOURCE, ...bits(at + 0x18, 0, 3), help: 'The layer whose voice says what the controller does here.' }), q('mc3', 'MC3', 'Controllers', 3, { ...SWITCH, ...bit(at + 3, 4) }), q('mc4', 'MC4', 'Controllers', 3, { ...SWITCH, ...bit(at + 3, 5) }),
      q('send', 'Send Level', 'Effect sends', 7, FULL), q('svel', 'Send Velocity', 'Effect sends', 8, seven(at + 8)), q('sscl', 'Send Scaling', 'Effect sends', 8, seven(at + 8, 4)),
      ...[['s1a', 'Effect 1a', 0], ['s1b', 'Effect 1b', 1], ['s2a', 'Effect 2a', 2], ['s2b', 'Effect 2b', 3], ['dry1', 'Dry Out 1', 4], ['dry2', 'Dry Out 2', 5]].map(([k, label, b]) => q(k, label, 'Effect sends', 6, { ...SWITCH, ...bit(at + 6, b) })),
    ]);
  }),
  ...effectParams('effects'),
];
export const PERFORMANCE_SECTIONS = [{ key: 'common', label: 'Performance' }, ...LAYER.map((L, n) => ({ key: `l${n + 1}`, label: `Layer ${L}` })), { key: 'effects', label: 'Effects' }];

// ------------------------------------------------------------------ multis
const partKind = (b) => ((b & 0xc0) === 0xc0 ? 2 : b & 0x80 ? 1 : 0);
export const MULTI_PARAMS = [
  ...seq(0, 16).flatMap((n) => {
    const at = partAt(n), g = `Channel ${n + 1}`, kind = (d) => partKind(d[at + 1]), banks = (d) => (kind(d) === 1 ? PERFORMANCE_BANKS : BANKS), q = (k, label, o, more) => p(`p${n + 1}_${k}`, label, g, at + o, when((d) => kind(d) > 0, more));
    const soundText = (v) => (v === 32 ? 'sound' : panText(v));
    return inSection(`p${n + 1}`, [
      p(`p${n + 1}_plays`, 'Plays', g, at + 1, { options: list(['off', 'performance', 'voice']), relayout: true, get: kind, set: (d, v) => { if (v !== kind(d)) { d[at + 1] = v ? (v === 2 ? 0xc0 : 0x80) : 0; d[at] &= 0xf0; d.set([64, 64, 64], at + 3); if (!d[at + 2]) d[at + 2] = 127; } } }),
      q('bank', 'Bank', 0, { options: BANKS.map((b, i) => [i, b[0]]), relayout: true, get: (d) => bankIndex(banks(d), d[at] & 15), set: (d, v) => { const b = banks(d); d[at] = (d[at] & 0xf0) | b[Math.min(v, b.length - 1)][2]; }, dynamic: (d) => ({ options: banks(d).map((b, i) => [i, b[0]]) }) }),
      q('sound', 'Sound', 1, { options: choices(null, 'voice', 0, 64), control: 'list', ...bits(at + 1, 0, 6), dynamic: (d, ctx) => ({ options: choices(ctx, kind(d) === 1 ? 'performance' : 'voice', bankIndex(banks(d), d[at] & 15), 64) }) }),
      q('vol', 'Volume', 2, FULL), q('pan', 'Pan', 5, { bias: 32, min: -31, max: 32, format: soundText, help: 'sound: as the voice or performance has it.' }), q('shift', 'Note Shift', 4, CENTRE), q('tune', 'Tune', 3, CENTRE), q('send', 'Effect Send', 7, FULL), q('out', 'Single Output', 0, OUTPUT(at)),
    ]);
  }),
  ...effectParams('common'),
];
export const MULTI_SECTIONS = [{ key: 'common', label: 'Multi' }, ...seq(0, 16).map((n) => ({ key: `p${n + 1}`, label: `Channel ${n + 1}` }))];

// ------------------------------------------------------------------ the system
const CHANNELS = range(0, 15, (v) => String(v + 1));
const SOURCES = [...BANKS.map((b) => [b[1], `Voice ${b[0]}`]), ...PERFORMANCE_BANKS.map((b) => [b[1], `Performance ${b[0]}`]), [MULTI_BANK, 'Multi'], [1, 'Voice Card 1'], [4, 'Voice Card 2'], [7, 'Voice Card 3'], [10, 'Voice Card 4'], [65, 'Performance Card 1'], [68, 'Performance Card 2']];
const tableChoices = (ctx, bank) => { const v = BANKS.findIndex((b) => b[1] === bank), f = PERFORMANCE_BANKS.findIndex((b) => b[1] === bank); return bank === MULTI_BANK ? choices(ctx, 'multi', 0, 16) : v >= 0 ? choices(ctx, 'voice', v, 64) : f >= 0 ? choices(ctx, 'performance', f, 64) : range(0, 63, bankText); };
export const SYSTEM_PARAMS = [
  ...inSection('system', [
    p('tune', 'Master Tune', 'Unit', 1, CENTRE), p('trans', 'Transpose', 'Unit', 0, CENTRE), p('bypass', 'Effect Bypass', 'Unit', 12, SWITCH), p('output', 'Outputs', 'Unit', 16, { options: list(['normal', 'individual']) }), p('ctlrst', 'Controller Reset', 'Unit', 9, { ...SWITCH, help: 'Controllers go back to their start when another sound is selected.' }), p('card1', 'Card Slot 1 Bank', 'Unit', 10, { options: list(['1', '2']) }), p('card2', 'Card Slot 2 Bank', 'Unit', 11, { options: list(['1', '2']) }),
    p('rx', 'Receive Channel', 'MIDI', RX_AT, { options: [...CHANNELS, [16, 'omni']], help: 'For voices and performances. A multi listens to all 16 channels.' }), p('prog', 'Program Change', 'MIDI', PROGRAM_AT, { options: list(['off', 'normal', 'direct', 'table']), help: 'normal: numbers of the bank in use. direct: a bank select message selects voices, performances and multis; this editor sets it to select sounds. table: as on the Program changes page.' }),
    p('protect', 'Bulk Protect', 'MIDI', PROTECT_AT, { ...SWITCH, help: 'On: the unit takes no dumps. Store and Send switch it off.' }), p('dev', 'Device Number', 'MIDI', DEVICE_AT, { options: [[0, 'off'], ...range(1, 16), [17, 'all']], readOnly: true, help: 'Set on the unit: with another number it stops answering this editor.' }),
    p('rxpoly', 'Poly Aftertouch', 'MIDI', 14, { ...SWITCH, help: 'The unit\'s receive filter.' }), p('rxctl', 'Controller Filter', 'MIDI', 15, SWITCH),
    ...[1, 2, 3, 4].map((n) => p(`mc${n}`, `Controller MC${n}`, 'Controllers', 16 + n, { options: range(0, 119, controllerText), control: 'list' })), p('volcc', 'Volume Controller', 'Controllers', 8, { options: range(0, 119, controllerText), control: 'list' }),
  ]),
  ...inSection('table', seq(0, 128).flatMap((n) => {
    const at = TABLE_AT + 2 * n, g = `Programs ${n - (n % 16)} - ${n - (n % 16) + 15}`;
    return [p(`t${n}`, `${n} Bank`, g, at, { options: SOURCES, control: 'list', relayout: true, set: (d, v) => { d[at] = v; if (v === MULTI_BANK) d[at + 1] &= 15; } }), p(`t${n}n`, `${n} Sound`, g, at + 1, { options: range(0, 63, bankText), control: 'list', dynamic: (d, ctx) => ({ options: tableChoices(ctx, d[at]) }) })];
  })),
];
export const SYSTEM_SECTIONS = [{ key: 'system', label: 'System' }, { key: 'table', label: 'Program changes' }];

// ------------------------------------------------------------------ what a changed setting sends
const at = (ctx, kind, d, i) => change(ctx, ...addressOf(kind, i), d[i]);
export const settingMsg = (ctx, kind, d, fx, i) => change(ctx, GROUP[kind], 0, FX_PARAM[fx] + i, readSetting(d, fx, i));
// After many effect settings in a row the unit is behind with its work: a new type's settings would be lost then. So a type that follows
// a burst starts with a message the unit leaves alone (an identity request, which it does not answer), and gapAfter waits after that.
const PAUSE = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], PAUSE_MS = 400, BURST = 8, BURST_MS = 1500, SENT = new WeakMap(); // ctx.data -> when effect settings went
const isPause = (b) => b.length === PAUSE.length && PAUSE.every((v, i) => v === b[i]);
const noteSetting = (ctx) => { if (ctx?.data) SENT.set(ctx.data, [...(SENT.get(ctx.data) ?? []).slice(1 - BURST), Date.now()]); };
const afterBurst = (ctx) => { const t = ctx?.data && SENT.get(ctx.data); return t?.length === BURST && Date.now() - t[0] < BURST_MS; };
export function sendParam(kind, x, d, ctx) {
  if (kind === 'system') return x.offset === 1 ? tuneMsg(ctx, d[1]) : /^t\d+$/.test(x.key) ? [at(ctx, kind, d, x.offset), at(ctx, kind, d, x.offset + 1)] : at(ctx, kind, d, x.offset);
  if (x.section !== undefined && /^fx/.test(x.key) && !/type$/.test(x.key)) noteSetting(ctx);
  if (x.setting !== undefined) return settingMsg(ctx, kind, d, x.fx, x.setting);
  const type = /^fx([12])type$/.exec(x.key);
  if (type) { const fx = type[1] - 1; return [...(afterBurst(ctx) ? [PAUSE] : []), at(ctx, kind, d, typeAt(fx)), ...seq(0, 8).filter((i) => settingOf(d, fx, i)).map((i) => settingMsg(ctx, kind, d, fx, i))]; }
  if (kind === 'voice' && /^(bank|wave)$/.test(x.key)) return [0x57, 0x3a, 0x58].map((i) => at(ctx, kind, d, i));
  if (kind === 'drum' && /^(bank|wave)\d/.test(x.key)) { const k = x.offset - ((x.offset - KEY_AT) % KEY_SIZE); return [k, k + 1].map((i) => at(ctx, kind, d, i)); }
  if (kind === 'performance' && /^[A-D](on|bank|voice)$/.test(x.key)) { const k = x.offset - ((x.offset - LAYER_AT) % LAYER_SIZE); return [k, k + 1].map((i) => at(ctx, kind, d, i)); }
  if (kind === 'multi' && /_(plays|bank|sound)$/.test(x.key)) { const k = x.offset - ((x.offset - PART_AT) % PART_SIZE); return seq(k, 8).map((i) => at(ctx, kind, d, i)); } // another sound sets the unit's own tune, shift and pan
  return at(ctx, kind, d, x.offset);
}
/** The system settings as they may be sent: with the unit's own device number, the protection off. */
export function systemToSend(d, ctx) {
  const own = ctx?.data?.system, out = Uint8Array.from(d);
  out[DEVICE_AT] = own?.length === SIZE.system && own !== d ? own[DEVICE_AT] : dev(ctx) + 1;
  out[PROTECT_AT] = 0;
  return out;
}

// ------------------------------------------------------------------ names, start contents
const clean = (c) => (c >= 32 && c < 126 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LEN), clean)).trimEnd();
export const setName = (d, s) => { for (let i = 0; i < NAME_LEN; i++) d[NAME_AT + i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const nameChanges = (ctx, kind, d, before) => seq(NAME_AT, NAME_LEN).filter((i) => d[i] !== before?.[i]).map((i) => at(ctx, kind, d, i));

function start(kind) {
  const d = new Uint8Array(SIZE[kind]);
  setName(d, 'Init');
  d.set([2, 1, 0], 1); effectStart(d, 0); effectStart(d, 1); // a hall alone
  d.set([0, 0, 0, 0, 0, 100], 4);
  d.set([100, 100], 0x16); d.set([100, 100, 0, 30, 30, 0, 100, 0, 30, 0, 100, 100, 100], 0x24);
  return d;
}
export function voiceInit() {
  const d = start('voice');
  d.set([40, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0x3c); d.set([0, 0, 0, 0, 0, 0, 0, 0x42, 0, 0, 0, 100, 0, 0, 100, 127, 60], 0x46);
  d.set([0, 220, 64, 64, 0, 63, 63, 63, 63, 64, 64, 64, 64, 64, 0x20, 0], 0x57); // the analogue saw wave
  d.set([60, 0, 0, 0, 0, 0, 0, 0, 0], 0x68);
  d.set([0, 63, 40, 30, 0, 45, 63, 63, 24, 48, 72, 96, 128, 128, 128, 128, 4], 0x72);
  d.set([1, 0, 0, 0, 0, 0, 0, 127, 63, 63, 63, 63, 63, 63, 64, 64, 64, 64, 64, 64, 64, 0, 24, 48, 72, 96, 128, 128, 128, 128], 0x84);
  return d;
}
export function drumInit() {
  const d = start('drum');
  d[0x3d] = 127;
  const wave = { 36: 151, 37: 168, 38: 159, 39: 193, 40: 160, 41: 169, 42: 175, 43: 169, 44: 172, 45: 170, 46: 171, 47: 170, 48: 170, 49: 176, 50: 170, 51: 177, 53: 178, 54: 198, 56: 196, 57: 176, 59: 177, 60: 187, 61: 187, 62: 190, 63: 190, 64: 189, 65: 201, 66: 201, 67: 186, 69: 188, 70: 197, 71: 204, 72: 204, 75: 194, 76: 200, 77: 200, 80: 203, 81: 203 }; // plain waves of our choice where General MIDI has them
  for (let i = 0; i < KEYS; i++) { const n = FIRST_KEY + i; d.set([8, wave[n] ?? 151, wave[n] ? 110 : 0, 64, 64, 32, 63, 40, 0, [42, 44, 46].includes(n) ? 0x61 : 0x60], keyAt(i)); }
  return d;
}
export function performanceInit() {
  const d = start('performance');
  d[0x3b] = 127;
  for (let n = 0; n < 4; n++) d.set([0, n ? 0 : 128, 127, 0x30, 64, 32, 63, 60, 0, 0, 127, 1, 127, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (n + 1) * 17, 0x31 + n, 60, 0], layerAt(n));
  return d;
}
/** With the first change of a multi the unit writes 40h into the parts that are off, and 2 into byte 43h: here from the start. */
export function multiInit() { const d = start('multi'); d[0x43] = 2; for (let n = 0; n < 16; n++) d.set([0, n ? 0x40 : 0xc0, 127, 64, 64, 64, 0, 50], partAt(n)); return d; }
export function systemInit() {
  const d = new Uint8Array(SIZE.system);
  d.set([64, 64, 0, 16, 0, 1, 0, 2, 7, 1, 0, 0, 0, 0, 1, 0, 0, 1, 4, 18, 19]);
  d[26] = 1; // bytes 24-26 are the unit's own: it does not take them from a dump
  for (let n = 0; n < 128; n++) d.set([n < 64 ? 0 : 64, n & 63], TABLE_AT + 2 * n);
  return d;
}
export const INIT = { voice: voiceInit, drum: drumInit, performance: performanceInit, multi: multiInit, system: systemInit };
