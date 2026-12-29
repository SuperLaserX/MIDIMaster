// Yamaha W7 (Main V1.20): voices, drum voices, tones, the song's multi and the system settings as editor data, and their messages
// (docs/devices/yamaha-w7.md). A byte's place in the data is the number of its setting in the unit's messages.
// Voice: 72 bytes for all, then four elements of 46. An element plays one of the tones: 114 bytes, the voice of a TG500 or SY85 without
// its effects, so their settings come from yamaha-tg500-format.js. Drum voice: 54 bytes for all, then 73 keys of 9.
import * as T from './yamaha-tg500-format.js';
import * as D from './yamaha-w7-data.js';
import { programChoices } from '../generic/program-list.js';

export const YAMAHA = 0x43, MODEL = 0x33, NAME_LEN = 10, TONE_NAME_LEN = 8, noteName = T.noteName;
export const COMMON = 0x48, ELEMENT = 0x2e, KIT = 0x36, KEY = 9, KEYS = 73, FIRST_KEY = 24, SONG = 0x80, PART = 10, DRUM_PART = 9;
export const SIZE = { voice: COMMON + 4 * ELEMENT, drum: KIT + KEYS * KEY, tone: 0x72, multi: SONG + 16 * PART, system: 0x56, map: 16 };
export const elementAt = (n) => COMMON + ELEMENT * n, keyAt = (i) => KIT + KEY * i, partAt = (n) => SONG + PART * n;
export const DEVICE_AT = 0x2d, PROTECT_AT = 0x2e, PROGRAM_AT = 0x2f, SELECTED_AT = 0x48;
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i)), text = (s) => Array.from(s, (c) => c.charCodeAt(0));
/** The memories: [name, the unit's own number of the bank, the bank of its dumps or null: it does not send them]. */
export const VOICE_BANKS = [['Internal', 1, 3], ['Song', 2, 0], ['Preset', 3, null], ['General MIDI', 4, null]];
export const EDIT = 0x7f, TONE_BANK = 3;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const change = (ctx, group, sub, param, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, group, sub, param >> 7, param & 127, (v >> 7) & 127, v & 127, 0xf7];
export const protectOff = (ctx) => change(ctx, 7, 0, PROTECT_AT, 0);
const ID = { voice: 'VC', drum: 'DR', tone: 'EL', multi: 'MU', system: 'SY', map: 'EM' };
export const askDump = (ctx, kind, bank = 0, no = 0) => [0xf0, YAMAHA, 0x20 | dev(ctx), 0x7a, ...text(`LM  0147${ID[kind]}`), ...new Array(14).fill(0), bank, no, 0xf7];
// how a dump holds the bytes: b one byte (7 bits), w two bytes as 14 bits, x a whole byte as two, - not in the dump
const run = (s) => s.split(' ').flatMap((x) => { const [, n, k] = /^(\d+)(\D)$/.exec(x); return new Array(Number(n)).fill(k); });
const CODE = {
  voice: [...run('20b 8w 36b'), ...seq(0, 4).flatMap(() => run('46b'))],
  drum: [...run('20b 8w 18b'), ...seq(0, KEYS).flatMap(() => run('2x 4b 3x'))],
  tone: run('8b 1b 1w 25- 2b 1b 2x 2b 10b 1x 7b 1x 2b 9b 4b 4x 1x 27b 4x 1-'),
  multi: [...run('24b 26w 44b 1w 6b'), ...seq(0, 16).flatMap(() => run('2x 8b'))],
  system: run('86b'), map: run('16x'),
};
for (const i of [0x39, 0x3a, 0x3e, 0x3f, 0x43, 0x44, 0x45, 0x46]) CODE.voice[i - 8] = 'x'; // eight words before them
for (let e = 0; e < 4; e++) for (const i of [0, 1, 6, 0x0d, 0x25, 0x26, 0x27, 0x29, 0x2a, 0x2b, 0x2c, 0x2d]) CODE.voice[elementAt(e) - 8 + i] = 'x';
export const pack = (kind, d) => { const out = []; let i = 0; for (const k of CODE[kind]) { if (k === 'b') out.push(d[i++] & 127); else if (k === 'x') { out.push(d[i] >> 7, d[i] & 127); i++; } else if (k === 'w') { const v = (d[i] << 8) | d[i + 1]; out.push((v >> 7) & 127, v & 127); i += 2; } else i++; } return out; };
const SENT = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [k, c.reduce((n, x) => n + (x === '-' ? 0 : x === 'b' ? 1 : 2), 0)]));
function unpack(kind, b) {
  const d = new Uint8Array(SIZE[kind]);
  let i = 0, j = 0;
  for (const k of CODE[kind]) { if (k === 'b') d[i++] = b[j++]; else if (k === 'x') { d[i++] = ((b[j] & 1) << 7) | b[j + 1]; j += 2; } else if (k === 'w') { const v = (b[j] << 7) | b[j + 1]; d[i] = v >> 8; d[i + 1] = v & 255; i += 2; j += 2; } else i++; }
  return d;
}
const PUNCH = [0x4c, 0x4e], TEMPO = 0x0a, TEMPO_AGAIN = 0x78, INSERTS = [0x10, 0x0e]; // which channels go through the insertion effect: 1 - 8, 9 - 16
/** What of the multi the unit cuts to seven bits in its dump: the tempo and the switches of channels 8 and 16. All three are elsewhere in it. */
function mend(d) {
  const t = (d[TEMPO_AGAIN] << 8) | d[TEMPO_AGAIN + 1];
  if ((t & 127) === (d[TEMPO + 1] & 127)) { d[TEMPO] = t >> 8; d[TEMPO + 1] = t & 255; }
  INSERTS.forEach((at, n) => { d[at] = (d[at] & 127) | (d[partAt(8 * n + 7)] & 64 ? 128 : 0); });
  return d;
}
const IS_DRUM = 0x0d; // 1 in a drum voice, 0 in a voice; a drum part with 0 here no longer answers
export function dumpMsg(ctx, kind, bank, no, given) {
  const d = Uint8Array.from(given);
  if (kind === 'voice' || kind === 'drum') d[IS_DRUM] = kind === 'drum' ? 1 : 0;
  const body = [...text(`LM  0147${ID[kind]}`), ...new Array(14).fill(0), bank, no, ...pack(kind, d)];
  return [0xf0, YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
}
/** What else the unit's message family knows; nothing of it is edited here. */
const OTHER = { '0147WH': 'other', '0147PT': 'pattern', '0147PR': 'pattern', '0147SA': 'song', '0147PA': 'pattern', '0147SQ': 'song', '0147PQ': 'pattern', '0086SQ': 'song', '0086QY': 'pattern' };
/** A dump taken apart: { kind, bank, no, data }; null: another message. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || raw[2] & 0xf0 || raw[3] !== 0x7a || raw.at(-1) !== 0xf7 || raw.length !== raw[4] * 128 + raw[5] + 8 || raw.length < 34) return null;
  const id = String.fromCharCode(...raw.slice(6, 16)), kind = Object.keys(ID).find((k) => id === `LM  0147${ID[k]}`), other = id.startsWith('LM  ') && OTHER[id.slice(4)];
  if (!kind && !other) return null;
  let sum = 0;
  for (let i = 6; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const at = { bank: raw[30], no: raw[31] }, b = raw.slice(32, -2);
  if (!kind) return { kind: other, ...at, data: Uint8Array.from(b) };
  if (b.length !== SENT[kind]) return null;
  const d = unpack(kind, b);
  return { kind, ...at, data: kind === 'multi' ? mend(d) : d };
}
export const isAsk = (raw) => raw?.length === 31 && raw[0] === 0xf0 && raw[1] === YAMAHA && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a && /^LM {2}0147(VC|DR|EL|MU|SY|EM|WH)$/.test(String.fromCharCode(...raw.slice(4, 14)));
/** A single setting: { group, sub, param, value }; null: another message. */
export const parseChange = (raw) => (raw?.length === 11 && raw[0] === 0xf0 && raw[1] === YAMAHA && (raw[2] & 0xf0) === 0x10 && raw[3] === MODEL && raw[10] === 0xf7 ? { group: raw[4], sub: raw[5], param: (raw[6] << 7) | raw[7], value: (raw[8] << 7) | raw[9] } : null);

/** The part an editor page works on: the channel's own, for a drum voice part 10; a drum part has no voice. */
export const partOf = (kind, ctx) => (kind === 'drum' ? DRUM_PART : (ctx?.channel ?? 0) === DRUM_PART ? 0 : ctx?.channel ?? 0);
const isWord = (kind, i) => (kind === 'voice' || kind === 'drum' ? i >= 0x14 && i < 0x24 : kind === 'multi' ? i === TEMPO || (i >= 0x18 && i < 0x4c) || i === TEMPO_AGAIN : kind === 'system' && PUNCH.includes(i));
/** [group, sub, param] of a byte of an object. */
export function addressOf(kind, i, part) {
  if (kind === 'voice') return i < COMMON ? [1, part * 8, i] : [1, part * 8 + 1 + Math.floor((i - COMMON) / ELEMENT), (i - COMMON) % ELEMENT];
  if (kind === 'drum') return i < KIT ? [2, part * 8, i] : [2, part * 8 + 1, ((FIRST_KEY + Math.floor((i - KIT) / KEY)) << 7) | (i - KIT) % KEY];
  if (kind === 'multi') return i < SONG ? [4, 0, i] : [5, 1 + Math.floor((i - SONG) / PART), (i - SONG) % PART];
  return [7, 0, i];
}
export function placeOf({ group, sub, param }) {
  const e = (sub & 7) - 1;
  if (group === 1) return e < 0 ? (param < COMMON ? { kind: 'voice', at: param, part: sub >> 3 } : null) : e < 4 && param < ELEMENT ? { kind: 'voice', at: elementAt(e) + param, part: sub >> 3 } : null;
  if (group === 2) { if (e < 0) return param < KIT ? { kind: 'drum', at: param, part: sub >> 3 } : null; const k = (param >> 7) - FIRST_KEY; return e === 0 && k >= 0 && k < KEYS && (param & 127) < KEY ? { kind: 'drum', at: keyAt(k) + (param & 127), part: sub >> 3 } : null; }
  if (group === 4) return sub === 0 && param < SONG ? { kind: 'multi', at: param } : null;
  if (group === 5) return sub >= 1 && sub <= 16 && param < PART ? { kind: 'multi', at: partAt(sub - 1) + param } : null;
  return group === 7 && sub === 0 && param < SIZE.system ? { kind: 'system', at: param } : null;
}
export const one = (ctx, kind, d, i, part = partOf(kind, ctx)) => change(ctx, ...addressOf(kind, i, part), isWord(kind, i) ? (d[i] << 8) | d[i + 1] : d[i]);
/** A setting as the unit takes it. */
export function writeChange(d, kind, at, v) { if (isWord(kind, at)) { d[at] = v >> 8; d[at + 1] = v & 255; if (kind === 'multi' && at === TEMPO) d.set([v >> 8, v & 255], TEMPO_AGAIN); } else d[at] = v & 255; }
/** What of a dump is damaged on the way: sent again as settings. */
export const afterDump = (ctx, kind, d) => (kind === 'multi' ? [TEMPO, ...INSERTS].filter((i) => (i === TEMPO ? d[TEMPO] || d[TEMPO + 1] > 127 : d[i] & 128)).map((i) => one(ctx, 'multi', d, i)) : kind === 'system' ? PUNCH.filter((i) => d[i + 1] > 127).map((i) => one(ctx, 'system', d, i)) : []);
/** What a dump gives back of these contents. */
export const asDumped = (kind, d) => parseDump(dumpMsg({}, kind, 0, 0, d)).data;
/** A part's bank and sound. The unit starts the bank's first sound at the bank, then the number is taken. */
export const choose = (ctx, part, bank, no, drum = false) => [change(ctx, 5, part + 1, 0, 0x80 | (drum ? 16 : 0) | bank), change(ctx, 5, part + 1, 1, no)];
/** A tone's setting while it plays: only for an element that is on, and only these. */
export const toneLive = (i) => i >= 0x26 && ![0x28, 0x29, 0x2a, 0x36, 0x40, 0x52, 0x56].includes(i);
export const toneChange = (ctx, part, element, i, v) => change(ctx, 0, part * 8 + element + 1, i + 0x31, v);
const KEYS_GROUP = 0x0d, YES = 0x2c;
const press = (ctx, key) => [change(ctx, KEYS_GROUP, 0, key, 64), change(ctx, KEYS_GROUP, 0, key, 0)];
/** The panel's own way to keep the song's setup, which no message does: Voice Play, the settings, Store, F2 Multi, Enter, Yes. It goes to the song that is
 *  selected. Voice Play comes first: when the unit changes to it, only the shown channel stays in its insertion effect.
 *  -> two parts: between them the unit needs AFTER_DUMP ms, in which it shows that it took a dump. A key only ends that. */
export const AFTER_DUMP = 3000;
export const storeSong = (ctx, settings) => [[...press(ctx, 0), ...settings], [9, 0x1f, 0x31, YES].flatMap((key) => press(ctx, key))];
/** Pauses: in the emulator the unit takes messages back to back, also a setting right after a new effect type; some room for the real one. */
export function gapAfter(b) {
  if (b[0] !== 0xf0) return 0;
  if (b[1] !== YAMAHA) return 20;
  const m = parseChange(b);
  if (m?.group === KEYS_GROUP) return m.value ? 60 : m.param === YES ? 2500 : 700;
  if (m) return m.group === 5 && m.param < 2 ? 40 : (m.group === 1 || m.group === 2) && !(m.sub & 7) && m.param === INSERT_TYPE ? 60 : m.group === 4 && [0x12, 0x14, 0x16].includes(m.param) ? 60 : m.group === 4 && m.param >= 0x4c && m.param < 0x70 ? 24 : 3;
  return 30;
}

// ------------------------------------------------------------------ settings
const plus = (v) => (v > 0 ? `+${v}` : String(v)), percent = (v) => `${v} %`;
const list = (names, from = 0) => names.map((n, i) => [from + i, n]), range = (a, b, f = String) => seq(a, b - a + 1, (v) => [v, f(v)]);
const p = (key, label, group, offset, more = {}) => ({ key, label, group, offset, size: 1, ...more });
const upTo = (max, more = {}) => ({ min: 0, max, ...more }), FULL = upTo(127), CENTRE = { bias: 64, min: -63, max: 63, format: plus }, PERCENT = upTo(100, { format: percent });
const NOTE = { options: range(0, 127, noteName), control: 'list' }, SWITCH = { options: list(['off', 'on']), control: 'switch' };
const bits = (at, shift, width) => { const mask = ((1 << width) - 1) << shift; return { get: (d) => (d[at] & mask) >> shift, set: (d, v) => { d[at] = (d[at] & ~mask) | ((v << shift) & mask); } }; };
const bit = (at, n) => ({ ...SWITCH, ...bits(at, n, 1) }), not = (at, n, names) => ({ options: list(names), ...bits(at, n, 1) });
/** An amount added to the tone's own: two's complement in 7 or 8 bits. */
const more = (at, max, width = 7, extra = {}) => { const top = 1 << (width - 1), all = 2 * top - 1; return { min: -max, max, format: plus, get: (d) => ((d[at] & all) ^ top) - top, set: (d, v) => { d[at] = (d[at] & ~all & 255) | (v & all); }, ...extra }; };
/** Sign and size: `sign` is the minus. */
const sized = (at, max, sign = 128) => ({ min: -max, max, format: plus, get: (d) => { const v = d[at] & (sign - 1); return d[at] & sign && v ? -v : v; }, set: (d, v) => { d[at] = (d[at] & ~(2 * sign - 1)) | (v < 0 ? sign | -v : v); } });
const PAN = { bias: 32, min: -31, max: 31, format: (v) => (!v ? 'C' : v < 0 ? `L${-v}` : `R${v}`) };
const inSection = (section, ps) => ps.map((x) => ({ ...x, section })), when = (test, x) => ({ ...x, dynamic: (d, ctx) => (test(d) ? x.dynamic?.(d, ctx) ?? {} : { hidden: true }) });
const CC = { 1: 'Modulation', 2: 'Breath', 4: 'Foot Controller', 5: 'Portamento Time', 6: 'Data Entry', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 16: 'General 1', 17: 'General 2', 18: 'General 3', 19: 'General 4', 64: 'Sustain', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 69: 'Hold 2', 84: 'Portamento Control', 91: 'Effect 1', 92: 'Effect 2', 93: 'Effect 3', 94: 'Effect 4', 95: 'Effect 5', 96: 'Data Increment', 97: 'Data Decrement', 98: 'NRPN LSB', 99: 'NRPN MSB', 100: 'RPN LSB', 101: 'RPN MSB' };
const CONTROLLER = { options: range(0, 119, (v) => (v && v !== 32 ? `CC ${v}${CC[v] ? ` ${CC[v]}` : ''}` : v ? 'CC 32 (off)' : 'off')), control: 'list' };
const TARGETS = ['off', 'Insertion Effect', 'System Effect 1', 'System Effect 2', 'System Effect 3', 'Volume', 'Velocity', 'Volume Attack', 'Volume Decay', 'Volume Release', 'Filter Cutoff', 'Filter Resonance', 'Filter Band Width', 'Filter Velocity', 'Filter Attack', 'Filter Decay', 'Filter Release', 'Pitch Velocity', 'Pitch Attack', 'Pitch Decay', 'Pitch Release', 'Random Pitch', 'Tune', 'Pan', 'Expression Limit', 'LFO Speed', 'LFO Delay', 'LFO to Pitch', 'LFO to Volume', 'LFO to Filter'];

// ------------------------------------------------------------------ effects: a type and up to eight words, the shares of its parts for the insertion effect
const kindText = ([from, unit, t], v) => { const s = typeof t[0] === 'number' ? (() => { const x = t[0] + t[1] * (v - from), n = x.toFixed(t[3]).replace(/^-(0\.?0*)$/, '$1'); return t[4] && x > 0 ? `+${n}` : n; })() : t[v - from] ?? String(v); return unit ? `${s} ${unit}` : s; };
const kindMax = ([from, , t]) => from + (typeof t[0] === 'number' ? t[2] : t.length - 1), isList = ([, , t]) => typeof t[0] !== 'number' && t.length < 9;
export const INSERT_TYPE = 0x28;
/** The effects: where the type is, its list, and how many settings a type has at most. fx 0: insertion; 1 - 3: the song's system effects. */
export const EFFECTS = [{ at: INSERT_TYPE, types: D.INSERTIONS, most: 12, words: 0x14 }, ...D.SYSTEM_EFFECTS.map((types, i) => ({ at: 0x12 + 2 * i, types, most: 8, words: 0x18 + 16 * i }))];
/** Setting i of effect fx with the type in d: { label, at, kind, word, moved }; null: none. */
export function settingOf(d, fx, i) { const e = EFFECTS[fx], s = e.types[d[e.at] - 1]?.[1][i]; return s ? { label: s[0], at: s[1], kind: D.KINDS[s[2]], word: fx > 0 || s[1] >= 0x14, moved: !!s[3] } : null; }
export const readSetting = (d, s) => (s.word ? (d[s.at] << 8) | d[s.at + 1] : d[s.at]);
export const writeSetting = (d, s, v) => { if (s.word) { d[s.at] = v >> 8; d[s.at + 1] = v & 255; } else d[s.at] = v; };
// our own start values, by what a setting is, as a share of its range; the unit loads its own with a new type, so the editor sends these after it
const START = [[/Reverb Time/, 0.3], [/High Ratio|Feedback High/, 0.6], [/Diffusion|Density|Liveness/, 0.8], [/Delay.*(Left|Right|Centre)|(Left|Right|Centre) Delay|Feedback Delay/, 0.35], [/^(Initial|Reverb) Delay|Mod Delay/, 0.05], [/Feedback|Fine|Pitch$|Gain$/, 0.5], [/Input|Low Pass/, 1], [/High Pass|Phase/, 0], [/Speed/, 0.08], [/ : Dry|Early/, 0.5], [/Dry Level/, 0.6], [/Level|Mix/, 0.7], [/Drive|Depth/, 0.4]];
export function effectStart(d, fx) {
  const e = EFFECTS[fx];
  d.fill(0, e.words, e.words + 16);
  if (!fx) d.fill(0, 0x10, 0x14);
  for (let i = 0; i < e.most; i++) { const s = settingOf(d, fx, i); if (s) { const lo = s.kind[0], hi = kindMax(s.kind); writeSetting(d, s, lo + Math.round((hi - lo) * (START.find(([re]) => re.test(s.label))?.[1] ?? 0.3))); } }
}
/** Everything of an effect, for a new type: the type first, it loads the unit's own settings. */
export const effectMessages = (ctx, kind, d, fx, part) => {
  const e = EFFECTS[fx], at = [];
  for (let i = 0; i < e.most; i++) { const s = settingOf(d, fx, i); if (s) at.push(s.at); }
  // the unit loads a new type's settings into the voice of the channel that is selected on its panel: so that one first
  return [...(fx ? [] : [change(ctx, 7, 0, SELECTED_AT, part)]), one(ctx, kind, d, e.at, part), ...at.map((i) => one(ctx, kind, d, i, part))];
};
const effect = (fx, group, section, typeLabel = 'Type') => {
  const e = EFFECTS[fx], k = `fx${fx}`;
  return inSection(section, [
    { ...p(`${k}type`, typeLabel, group, e.at, { options: list(e.types.map((t) => t[0]), 1), control: 'list', relayout: true, set: (d, v) => { if (d[e.at] !== v) { d[e.at] = v; effectStart(d, fx); } } }), fx, whole: true },
    ...seq(0, e.most, (i) => ({ ...p(`${k}_${i + 1}`, `Setting ${i + 1}`, group, i < 8 ? e.words + 2 * i : 0x10 + i - 8, { min: 0, max: 13599, get: (d) => { const s = settingOf(d, fx, i); return s ? readSetting(d, s) : 0; }, set: (d, v) => { const s = settingOf(d, fx, i); if (s) writeSetting(d, s, v); }, dynamic: (d) => {
      const s = settingOf(d, fx, i);
      if (!s) return { hidden: true };
      const min = s.kind[0], max = kindMax(s.kind), show = (v) => kindText(s.kind, v);
      return isList(s.kind) ? { label: s.label, options: range(min, max, show), min, max } : { label: s.label, min, max, format: show };
    } }), fx, setting: i })),
  ]);
};
const moved = (d) => [[0, 'off'], ...seq(0, 12, (i) => settingOf(d, 0, i)).flatMap((s, i) => (s?.moved ? [[i + 1, s.label]] : []))];
const insertion = (section) => [
  ...effect(0, 'Insertion effect', section),
  ...inSection(section, [
    p('fxmove', 'Moves', 'Effect control', 0x25, { options: range(0, 12, (v) => (v ? `Setting ${v}` : 'off')), dynamic: (d) => ({ options: moved(d) }), help: 'The setting that a controller with the target Insertion Effect moves. The unit leaves out settings it cannot move while a note sounds.' }),
    p('fxlo', 'Minimum', 'Effect control', 0x26, PERCENT), p('fxhi', 'Maximum', 'Effect control', 0x27, PERCENT), p('fxauto', 'Auto', 'Effect control', 0x24, { ...SWITCH, help: 'The unit shows this as EF Mode, auto on or off.' }),
    p('send1', 'Send to Effect 1', 'Sends', 0x31, FULL), p('send2', 'Send to Effect 2', 'Sends', 0x32, FULL), p('send3', 'Send to Effect 3', 'Sends', 0x33, FULL),
  ]),
];
const freeControllers = (section, targets) => inSection(section, [[1, 0x29], [2, 0x2d]].flatMap(([n, at]) => [p(`mc${n}by`, `MC${n} Controller`, 'Free controllers', at, CONTROLLER), p(`mc${n}to`, `MC${n} Controls`, 'Free controllers', at + 1, { options: list(TARGETS.slice(0, targets)), control: 'list' }), p(`mc${n}lo`, `MC${n} Minimum`, 'Free controllers', at + 2, PERCENT), p(`mc${n}hi`, `MC${n} Maximum`, 'Free controllers', at + 3, PERCENT)]));

// ------------------------------------------------------------------ tones by bank and number
export const TONE_BANKS = [[3, 'Preset 1'], [4, 'Preset 2'], [1, 'Internal'], [2, 'Song'], [0, 'External']];
const TONES = { 3: D.PRESET_TONES_1, 4: D.PRESET_TONES_2 };
export const toneName = (bank, no, ctx) => TONES[bank]?.[no] ?? (bank === 1 ? ctx?.names?.tone?.get?.(`0:${no}`) : null) ?? null;
const toneCount = (bank) => TONES[bank]?.length ?? (bank ? 128 : 256);
const threeDigits = (v) => String(v + 1).padStart(3, '0');
const toneOptions = (bank, ctx) => programChoices(ctx, { count: toneCount(bank), label: threeDigits, names: { get: (k) => toneName(bank, Number(k.split(':')[1]), ctx) } });
const bankOf = (at, no) => ({ options: TONE_BANKS, relayout: true, ...bits(at, 0, 4), set: (d, v) => { bits(at, 0, 4).set(d, v); d[no] = Math.min(d[no], toneCount(v) - 1); }, help: 'Internal: the 128 tones of the Tone page. Song: the current song\'s own.' });
const toneAt = (at) => ({ options: toneOptions(3), control: 'list', dynamic: (d, ctx) => { const o = toneOptions(d[at] & 15, ctx); return { options: o, min: 0, max: o.length - 1 }; } });

// ------------------------------------------------------------------ voices
const shapes = (names) => ({ options: names.map((n, i) => [i, i ? `${i} ${n}` : 'as the tone']), control: 'list' });
const scales = ['normal', '50 cents a key', '20 cents a key', '10 cents a key', '5 cents a key'];
const element = (n) => {
  const a = elementAt(n), k = `e${n + 1}`, on = (d) => !!(d[a] & 128), g = (s) => `Element ${n + 1} ${s}`, q = (key, label, group, o, x) => p(`${k}${key}`, label, g(group), a + o, when(on, x)), fixed = (d) => !!(d[a + 6] & 128);
  const shape = (key, label, group, o, x) => q(key, label, group, o, x);
  return inSection(k, [
    p(`${k}on`, 'On', g('tone'), a, { ...bit(a, 7), relayout: true }), q('bank', 'Tone Bank', 'tone', 0, bankOf(a, a + 1)), q('tone', 'Tone', 'tone', 1, toneAt(a)), q('rev', 'Reverse', 'tone', 0, { ...bit(a, 5) }), q('ins', 'Insertion Effect', 'tone', 0, bit(a, 6)),
    q('vol', 'Level', 'tone', 2, FULL), q('pan', 'Pan', 'tone', 3, PAN), q('fix', 'Frequency Mode', 'tone', 6, { ...not(a + 6, 7, ['normal', 'fixed']), relayout: true, help: 'fixed: every key plays the note selected here.' }),
    q('shift', 'Note Shift', 'tone', 5, when((d) => !fixed(d), CENTRE)), q('note', 'Fixed Note', 'tone', 6, when(fixed, { ...NOTE, ...bits(a + 6, 0, 7) })), q('tune', 'Tune', 'tone', 4, CENTRE), q('rnd', 'Random Pitch', 'tone', 7, { ...upTo(7), ...bits(a + 7, 4, 3) }), q('scale', 'Scale', 'tone', 7, { options: list(scales), ...bits(a + 7, 0, 4) }),
    q('nlo', 'Lowest Note', 'range', 8, NOTE), q('nhi', 'Highest Note', 'range', 9, NOTE), q('vlo', 'Lowest Velocity', 'range', 0x0a, { min: 1, max: 127 }), q('vhi', 'Highest Velocity', 'range', 0x0b, { min: 1, max: 127 }),
    shape('at', 'Shape', 'volume', 0x16, shapes(D.AMP_TYPES)), shape('aa', 'Attack', 'volume', 0x17, more(a + 0x17, 63)), shape('ad1', 'Decay 1', 'volume', 0x18, more(a + 0x18, 63)), shape('ad2', 'Decay 2', 'volume', 0x19, more(a + 0x19, 63)), shape('ar', 'Release', 'volume', 0x1a, more(a + 0x1a, 63)), shape('av', 'Velocity', 'volume', 0x1c, more(a + 0x1c, 14)),
    shape('ft', 'Shape', 'filter', 0x1e, shapes(D.FILTER_TYPES)), shape('fc', 'Cutoff', 'filter', 0x26, more(a + 0x26, 127, 8)), shape('fr', 'Resonance / Band Width', 'filter', 0x27, more(a + 0x27, 99, 8, { help: 'Resonance of a low pass, band width of a band filter.' })),
    shape('fa', 'Attack', 'filter', 0x1f, more(a + 0x1f, 63)), shape('fd1', 'Decay 1', 'filter', 0x20, more(a + 0x20, 63)), shape('fd2', 'Decay 2', 'filter', 0x21, more(a + 0x21, 63)), shape('frl', 'Release', 'filter', 0x22, more(a + 0x22, 63)), shape('fv', 'Velocity', 'filter', 0x25, more(a + 0x25, 127, 8)), shape('fvb', 'Velocity to Band Width', 'filter', 0x24, more(a + 0x24, 63)),
    shape('pt', 'Shape', 'pitch', 0x0e, shapes(D.PITCH_TYPES)), shape('pe', 'Depth', 'pitch', 0x13, more(a + 0x13, 63, 7, { format: (v) => `${plus(v)} (${plus(Math.trunc(v * 3.125))} %)`, help: 'How far the tone\'s pitch envelope goes: +32 is 100 %, a minus turns it upside down.' })), shape('pa', 'Attack', 'pitch', 0x0f, more(a + 0x0f, 63)), shape('pd1', 'Decay 1', 'pitch', 0x10, more(a + 0x10, 63)), shape('pd2', 'Decay 2', 'pitch', 0x11, more(a + 0x11, 63)), shape('pr', 'Release', 'pitch', 0x12, more(a + 0x12, 63)), shape('pv', 'Velocity', 'pitch', 0x14, more(a + 0x14, 14)),
    shape('lt', 'Shape', 'LFO', 0x28, shapes(D.LFO_TYPES)), shape('ls', 'Speed', 'LFO', 0x29, more(a + 0x29, 99, 8)), shape('ld', 'Delay', 'LFO', 0x2a, more(a + 0x2a, 99, 8)), shape('lp', 'To Pitch', 'LFO', 0x2b, more(a + 0x2b, 99, 8)), shape('la', 'To Volume', 'LFO', 0x2c, more(a + 0x2c, 99, 8)), shape('lf', 'To Filter', 'LFO', 0x2d, more(a + 0x2d, 99, 8)),
    ...[['Aftertouch', 0], ['Pitch Bend', 1], ['Mod Wheel', 2], ['Sustain Pedal', 3], ['Foot Controller', 4], ['MC1', 5], ['MC2', 6]].map(([label, b]) => q(`c${b}`, label, 'takes', 0x0d, bit(a + 0x0d, b))), q('exp', 'Expression Limit', 'takes', 0x0c, { ...FULL, help: 'What is left with expression at 0.' }),
  ]);
};
const CATEGORY = { options: list(D.CATEGORIES), control: 'list' };
export const VOICE_PARAMS = [
  ...inSection('voice', [
    p('volume', 'Volume', 'Voice', 0x34, FULL), p('cat', 'Category', 'Voice', 0x0a, CATEGORY), p('cat2', 'Second Category', 'Voice', 0x0b, { ...CATEGORY, help: 'A second place in the unit\'s lists by category.' }),
    p('bend', 'Pitch Bend Range', 'Voice', 0x47, upTo(12)),
    ...[['mw', 'Mod Wheel', 0x36], ['fc', 'Foot Controller', 0x3b], ['at', 'Aftertouch', 0x40]].flatMap(([k, label, at]) => [p(`${k}p`, `${label} to Pitch Mod`, 'Controllers', at, FULL), p(`${k}a`, `${label} to Volume Mod`, 'Controllers', at + 1, FULL), p(`${k}f`, `${label} to Filter Mod`, 'Controllers', at + 2, FULL), p(`${k}c`, `${label} to Cutoff`, 'Controllers', at + 3, sized(at + 3, 127)), p(`${k}e`, `${label} to EG Bias`, 'Controllers', at + 4, sized(at + 4, 127))]),
    p('atb', 'Aftertouch to Pitch', 'Controllers', 0x45, sized(0x45, 12, 16)),
  ]),
  ...freeControllers('voice', 30), ...seq(0, 4).flatMap(element), ...insertion('effect'),
];
export const VOICE_SECTIONS = [{ key: 'voice', label: 'Voice' }, ...seq(1, 4, (n) => ({ key: `e${n}`, label: `Element ${n}` })), { key: 'effect', label: 'Effect' }];

// ------------------------------------------------------------------ drum voices
const GATES = ['while held', '200 ms', '400 ms', '650 ms', '1000 ms', '1400 ms', '2000 ms', '2600 ms'];
export const DRUM_PARAMS = [
  ...inSection('keys', seq(0, KEYS).flatMap((i) => {
    const a = keyAt(i), n = FIRST_KEY + i, g = noteName(n), q = (k, label, o, x) => p(`${k}${n}`, label, g, a + o, x);
    return [
      q('on', 'On', 0, bit(a, 7)), q('bank', 'Tone Bank', 0, bankOf(a, a + 1)), q('tone', 'Tone', 1, { ...toneAt(a), relayout: true }), q('vol', 'Volume', 2, FULL), q('pan', 'Pan', 3, PAN), q('shift', 'Note Shift', 5, CENTRE), q('tune', 'Tune', 4, CENTRE), q('rev', 'Reverse', 0, bit(a, 5)),
      q('dec', 'Decay', 8, { ...upTo(31), ...bits(a + 8, 0, 5) }), q('gate', 'Gate Time', 8, { options: list(GATES), ...bits(a + 8, 5, 3) }), q('alt', 'Alternate Group', 7, { options: list(['off', ...seq(1, 8, String)]), ...bits(a + 7, 4, 4), help: 'Keys of one group cut each other off (closed and open hi-hat).' }),
      q('ins', 'Insertion Effect', 0, bit(a, 6)), q('s1', 'Send to Effect 1', 6, { ...upTo(15), ...bits(a + 6, 0, 4) }), q('s2', 'Send to Effect 2', 6, { ...upTo(15), ...bits(a + 6, 4, 4) }), q('s3', 'Send to Effect 3', 7, { ...upTo(15), ...bits(a + 7, 0, 4) }),
    ];
  })),
  ...inSection('set', [p('volume', 'Volume', 'Drum voice', 0x34, FULL), p('exp', 'Expression Limit', 'Drum voice', 0x35, { ...FULL, help: 'What is left with expression at 0.' }), p('cat', 'Category', 'Drum voice', 0x0a, CATEGORY), p('cat2', 'Second Category', 'Drum voice', 0x0b, CATEGORY)]),
  ...freeControllers('set', 5), ...insertion('effect'),
];
export const DRUM_SECTIONS = [{ key: 'keys', label: 'Keys' }, { key: 'set', label: 'Drum voice' }, { key: 'effect', label: 'Effect' }];
export const DRUM_KIT = {
  section: 'keys', label: 'Keys C0 - C6', octave: -2,
  maps: (d, g) => [{ key: 'set', label: nameOf(d), kit: { label: nameOf(d), notes: seq(0, KEYS, (i) => { const a = keyAt(i); return { note: FIRST_KEY + i, label: d[a] & 128 ? toneName(d[a] & 15, d[a + 1], g?.ctx) ?? `Tone ${threeDigits(d[a + 1])}` : 'off' }; }) } }],
  columns: [['on', 'On'], ['bank', 'Bank'], ['tone', 'Tone'], ['vol', 'Volume'], ['pan', 'Pan'], ['shift', 'Shift'], ['tune', 'Tune'], ['rev', 'Reverse'], ['dec', 'Decay'], ['gate', 'Gate'], ['alt', 'Alt. Group'], ['ins', 'Insertion'], ['s1', 'Send 1'], ['s2', 'Send 2'], ['s3', 'Send 3']].map(([key, label]) => ({ key, label })),
  param: (() => { const by = new Map(DRUM_PARAMS.map((x) => [x.key, x])); return (_m, c, note) => by.get(`${c}${note}`); })(),
  channel: () => DRUM_PART,
};

// ------------------------------------------------------------------ tones: the TG500's voice from its name on, without the bytes the unit keeps from dumps
const TONE_AT = 0x31, asVoice = (d) => { const x = new Uint8Array(T.SIZE.voice); x.set(d.subarray(0, T.SIZE.voice - TONE_AT), TONE_AT); return x; };
const WAVE_BANKS = [[0, 'Bank 1'], [1, 'Bank 2']], waveLabel = (bank, v) => { const n = D.WAVES[bank]?.[v]; return n ? `${v} ${n}` : String(v); };
const waveCount = (bank) => (D.WAVES[bank]?.length ?? 256);
const STORED = 'Heard after the tone is stored: the unit takes no change of this while it plays.';
const toneParam = (x) => {
  const q = { ...x, offset: x.offset - TONE_AT, ...(x.get ? { get: (d) => x.get(asVoice(d)), set: (d, v) => { const y = asVoice(d); x.set(y, v); d.set(y.subarray(TONE_AT, TONE_AT + d.length)); } } : {}), ...(x.dynamic ? { dynamic: (d, ctx) => x.dynamic(asVoice(d), ctx) } : {}) };
  if (!toneLive(q.offset)) q.help = [x.help && !/dumps/.test(x.help) ? x.help : null, STORED].filter(Boolean).join(' '); else if (/dumps/.test(x.help ?? '')) delete q.help;
  return q;
};
const KEEP = new Set(['volume', 'send', 'bank', 'wave']), GROUPS = new Set(['Wave', 'LFO', 'Amplitude EG', 'Level scaling', 'Pitch EG', 'Filter', 'Filter EG', 'Filter scaling']);
export const TONE_PARAMS = T.VOICE_PARAMS.filter((x) => (KEEP.has(x.key) || GROUPS.has(x.group)) && x.key !== 'slot').map((x) => {
  const q = toneParam(x);
  if (x.group === 'Voice') q.group = 'Tone';
  if (x.key === 'bank') return { ...q, options: WAVE_BANKS, help: undefined, set: (d, v) => { d[0x26] = (d[0x26] & ~3) | v; d[0x27] = Math.min(d[0x27], waveCount(v) - 1); } };
  if (x.key === 'wave') return { ...q, options: range(0, 255, (v) => waveLabel(0, v)), dynamic: (d) => { const b = d[0x26] & 3; return { options: range(0, waveCount(b) - 1, (v) => waveLabel(b, v)), min: 0, max: waveCount(b) - 1 }; }, help: 'The names are ours, by the preset tones that play a wave; the unit has none.' };
  return q;
});
export const TONE_SECTIONS = T.VOICE_SECTIONS.filter((s) => ['voice', 'amp', 'filter'].includes(s.key)).map((s) => (s.key === 'voice' ? { ...s, label: 'Tone' } : s));

// ------------------------------------------------------------------ the song's multi
const ownPart = (n) => (d) => (d[partAt(n)] & 16 ? 'drum' : 'voice');
const KIT_NAMES = { 3: D.PRESET_KITS, 4: D.GM_KITS }, VOICE_NAMES = { 3: D.PRESET_VOICES, 4: D.GM_VOICES };
export const soundName = (drum, bank, no, ctx) => (drum ? KIT_NAMES : VOICE_NAMES)[bank]?.[no] ?? (bank === 1 || bank === 2 ? ctx?.names?.[drum ? 'drum' : 'voice']?.get?.(`${bank - 1}:${no}`) : null) ?? null;
export const soundCount = (drum, bank) => (drum ? { 0: 16, 1: 2, 2: 2, 3: 2, 4: 8 }[bank] ?? 1 : 128);
const soundOptions = (drum, bank, ctx) => programChoices(ctx, { count: soundCount(drum, bank), label: (v) => (drum ? `D${String(v + 1).padStart(2, '0')}` : threeDigits(v)), names: { get: (k) => soundName(drum, bank, Number(k.split(':')[1]), ctx) } });
const PART_BANKS = [[1, 'Internal'], [2, 'Song'], [3, 'Preset'], [4, 'General MIDI'], [0, 'External']];
const insertOf = (n) => ({ at: INSERTS[n >> 3], bit: n & 7 });
export const insertsOn = (d) => seq(0, 16).filter((n) => { const x = insertOf(n); return d[x.at] & (1 << x.bit); });
export const MULTI_PARAMS = [
  ...seq(0, 16).flatMap((n) => {
    const a = partAt(n), g = `Channel ${n + 1}`, drum = ownPart(n), q = (k, label, o, x) => p(`p${n + 1}_${k}`, label, g, a + o, x), x = insertOf(n), own = (b) => bits(a + 9, b, 1);
    const send = (k, label, o, b) => [q(`${k}own`, `${label} From`, 9, { options: list(['multi', 'voice']), relayout: true, ...own(b) }), q(k, label, o, when((d) => !(d[a + 9] & (1 << b)), FULL))];
    return inSection(`p${n + 1}`, [
      q('plays', 'Plays', 0, bit(a, 7)), ...(n === DRUM_PART ? [] : [q('kind', 'Kind', 0, { options: list(['voice', 'drum voice']), relayout: true, ...bits(a, 4, 1), set: (d, v) => { bits(a, 4, 1).set(d, v); d[a + 1] = Math.min(d[a + 1], soundCount(!!v, d[a] & 15) - 1); } })]),
      q('bank', 'Bank', 0, { options: PART_BANKS, relayout: true, ...bits(a, 0, 4), set: (d, v) => { bits(a, 0, 4).set(d, v); d[a + 1] = Math.min(d[a + 1], soundCount(drum(d) === 'drum', v) - 1); }, help: 'External: the part plays nothing in the unit.' }), q('sound', 'Sound', 1, { options: soundOptions(n === DRUM_PART, 4), control: 'list', dynamic: (d, ctx) => { const o = soundOptions(drum(d) === 'drum', d[a] & 15, ctx); return { options: o, min: 0, max: o.length - 1 }; } }),
      q('vol', 'Volume', 2, FULL), q('pan', 'Pan', 3, { ...PAN, bias: undefined, get: (d) => Math.max(1, d[a + 3] & 63) - 32, set: (d, v) => { d[a + 3] = (d[a + 3] & 64) | (v + 32); } }), q('shift', 'Note Shift', 5, CENTRE), q('tune', 'Tune', 4, CENTRE),
      ...send('s1', 'Effect 1 Send', 6, 4), ...send('s2', 'Effect 2 Send', 7, 5), ...send('s3', 'Effect 3 Send', 8, 6),
      q('bendown', 'Pitch Bend From', 3, { options: list(['multi', 'voice']), relayout: true, ...bits(a + 3, 6, 1) }), q('bend', 'Pitch Bend Range', 9, when((d) => !(d[a + 3] & 64), { ...upTo(12), ...bits(a + 9, 0, 4) })),
      p(`p${n + 1}_ins`, 'Insertion Effect', g, x.at, { ...bits(x.at, x.bit, 1), options: list(['off', 'on']), control: 'switch', relayout: true, set: (d, v) => { if (!v || insertsOn(d).length < 3 || d[x.at] & (1 << x.bit)) { bits(x.at, x.bit, 1).set(d, v); d[a] = (d[a] & ~64) | (v ? 64 : 0); } }, help: 'Through the insertion effect of the part\'s voice. The unit has room for three channels: switch one off before a fourth.' }),
    ]);
  }),
  ...inSection('common', [
    p('tempo', 'Tempo', 'Song', TEMPO, { min: 30, max: 250, size: 2, get: (d) => (d[TEMPO] << 8) | d[TEMPO + 1], set: (d, v) => { for (const a of [TEMPO, TEMPO_AGAIN]) { d[a] = v >> 8; d[a + 1] = v & 255; } } }), p('trans', 'Transpose', 'Song', 0x77, CENTRE), p('next', 'Next Song', 'Song', 0x0c, { options: list(['off', 'loop', 'chain stop', 'chain play', 'chain continue']) }),
    p('loc1', 'Location 1', 'Song', 0x48, { min: 1, max: 999, ...measure(0x48) }), p('loc2', 'Location 2', 'Song', 0x4a, { min: 1, max: 999, ...measure(0x4a) }),
    p('click', 'Click', 'Song', 0x75, { options: list(['off', 'recording', 'playing', 'always']) }), p('beat', 'Click Beat', 'Song', 0x76, { options: list(['1/4', '1/8', '1/16']) }), p('sync', 'Sync', 'Song', 0x74, { options: list(['internal', 'MIDI']), ...bits(0x74, 0, 6) }), p('mctrl', 'MIDI Control', 'Song', 0x74, { ...bit(0x74, 6), help: 'Start, stop and continue over MIDI.' }),
    ...[['Program Change', 1], ['Control Change', 2], ['Bank Select', 3]].map(([label, b]) => p(`fp${b}`, label, 'Plays from a track', 0x73, { ...not(0x73, b, ['play', 'ignore']) })), ...[['Aftertouch', 4], ['Control Change', 5], ['System Exclusive', 6]].map(([label, b]) => p(`fr${b}`, label, 'Records', 0x73, { ...not(0x73, b, ['record', 'ignore']) })),
    p('tracks', 'Tracks', 'Song', 0x73, { options: list(['16 tracks', '8 tracks and patterns']), ...bits(0x73, 0, 1) }),
  ]),
  ...inSection('keyboard', [
    p('kmode', 'Keyboard Mode', 'Keyboard', 0x4c, { options: list(['normal', 'split', 'layer', 'four zones']), relayout: true, ...bits(0x4c, 0, 2) }), p('split', 'Split Point', 'Keyboard', 0x4d, when((d) => (d[0x4c] & 3) === 1, NOTE)),
    ...seq(0, 4).flatMap((z) => {
      const zone = (d) => { const m = d[0x4c] & 3; return m === 3 || (m && z < 2); }, g = `Zone ${z + 1}`, q = (k, label, at, x) => p(`z${z + 1}${k}`, label, g, at, when(zone, x)), zones = (x) => when((d) => (d[0x4c] & 3) === 3, x);
      return [q('trk', 'Track', 0x50 + z, { options: range(0, 15, (v) => `Track ${v + 1}`), ...bits(0x50 + z, 0, 4) }), q('oct', 'Octave', 0x50 + z, { min: -3, max: 3, format: plus, get: (d) => (((d[0x50 + z] >> 4) & 7) ^ 4) - 4, set: (d, v) => { d[0x50 + z] = (d[0x50 + z] & 15) | ((v & 7) << 4); } }), q('lo', 'Lowest Note', 0x54 + z, zones(NOTE)), q('hi', 'Highest Note', 0x58 + z, zones(NOTE)),
        ...['Aftertouch', 'Pitch Bend', 'Mod Wheel', 'Foot Controller', 'Foot Volume', 'Sustain Pedal', 'Foot Switch'].map((label, b) => q(`c${b}`, label, 0x5c + z, bit(0x5c + z, b)))];
    }),
  ]),
  ...inSection('tracks', seq(0, 16).flatMap((n) => { const at = 0x60 + n, g = `Track ${n + 1}`; return [p(`t${n + 1}ch`, 'Channel', g, at, { options: range(0, 15, (v) => String(v + 1)), ...bits(at, 0, 4) }), p(`t${n + 1}ext`, 'To MIDI OUT', g, at, bit(at, 4)), p(`t${n + 1}int`, 'To the unit', g, at, bit(at, 5))]; })),
  ...effect(1, 'Effect 1', 'effects'), ...inSection('effects', [p('ret1', 'Return', 'Effect 1', 0x13, FULL)]), ...effect(2, 'Effect 2', 'effects'), ...inSection('effects', [p('ret2', 'Return', 'Effect 2', 0x15, FULL)]), ...effect(3, 'Effect 3', 'effects'), ...inSection('effects', [p('ret3', 'Return', 'Effect 3', 0x17, FULL)]),
];
function measure(at) { return { size: 2, get: (d) => ((d[at] << 8) | d[at + 1]) + 1, set: (d, v) => { d[at] = (v - 1) >> 8; d[at + 1] = (v - 1) & 255; } }; }
export const MULTI_SECTIONS = [['common', 'Song'], ['effects', 'Effects'], ['keyboard', 'Keyboard'], ['tracks', 'Tracks']].map(([key, label]) => ({ key, label })).concat(seq(1, 16, (n) => ({ key: `p${n}`, label: `Channel ${n}` })));

// ------------------------------------------------------------------ system
const PUNCHED = 'A measure. Read from the unit it may be 128 too low: the unit cuts it in its dump. What you set here arrives as shown.';
export const SYSTEM_PARAMS = [
  p('tune', 'Master Tune', 'Unit', 0x29, CENTRE), p('trans', 'Master Note Shift', 'Unit', 0x28, CENTRE), p('volume', 'Master Volume', 'Unit', 0x33, FULL), p('local', 'Local Control', 'Unit', 0x2c, { ...SWITCH, help: 'off: the keyboard does not play the unit\'s own sounds, only MIDI.' }),
  p('velfix', 'Fixed Velocity', 'Unit', 0x3d, { options: range(0, 127, (v) => (v ? String(v) : 'off')), control: 'list' }), p('velcrv', 'Velocity Curve', 'Unit', 0x3e, { options: list(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard', 'cross 1', 'cross 2']) }), p('confirm', 'Edit Confirm', 'Unit', 0x32, SWITCH),
  p('dev', 'Device Number', 'MIDI', DEVICE_AT, { options: range(0, 17, (v) => (v === 0 ? 'off' : v === 17 ? 'all' : String(v))), help: 'off: the unit takes and sends no System Exclusive, and this editor no longer reaches it.' }), p('protect', 'Bulk Protect', 'MIDI', PROTECT_AT, { ...SWITCH, help: 'on: the unit refuses every dump. It has no page for this setting. This editor switches it off before it sends a dump.' }), p('prog', 'Program Change', 'MIDI', PROGRAM_AT, { options: list(['off', 'without Bank Select', 'on']) }),
  p('cs', 'Slider Sends', 'Controllers', 0x39, { ...CONTROLLER, help: 'The unit shows this as CS Assign.' }), p('fv', 'Foot Volume Sends', 'Controllers', 0x3b, { options: list(['CC 7 Volume', 'CC 11 Expression']) }), p('fc', 'Foot Controller at Start', 'Controllers', 0x3c, FULL), p('reset', 'Controllers at a New Sound', 'Controllers', 0x31, { options: list(['hold', 'reset']) }),
  p('rmode', 'Record Mode', 'Recording', 0x49, { options: list(['step overdub', 'overdub', 'replace', 'punch in']) }), p('quant', 'Quantize', 'Recording', 0x4a, { options: list(['off', '1/32', '1/24', '1/16', '1/12', '1/8', '1/4', '1/2']) }),
  p('punchin', 'Punch In', 'Recording', 0x4c, { min: 1, max: 999, ...measure(0x4c), help: PUNCHED }), p('punchout', 'Punch Out', 'Recording', 0x4e, { min: 1, max: 999, ...measure(0x4e), help: PUNCHED }),
].map((x) => ({ ...x, section: 'system' }));
export const SYSTEM_SECTIONS = [{ key: 'system', label: 'System' }];

/** What a changed setting sends: its byte, or for a new effect type everything of the effect. */
export function sendParam(kind, x, d, ctx) {
  const part = partOf(kind, ctx);
  if (x.fx !== undefined && x.whole) return effectMessages(ctx, kind, d, x.fx, part);
  if (x.fx !== undefined) { const s = settingOf(d, x.fx, x.setting); return s ? [one(ctx, kind, d, s.at, part)] : []; }
  if (kind === 'voice' && x.key === 'cat2') return [protectOff(ctx), dumpMsg(ctx, kind, EDIT, part, d)]; // the unit takes no single change of it
  if (kind === 'voice' && /^e\dbank$/.test(x.key)) return [one(ctx, kind, d, x.offset + 1, part), one(ctx, kind, d, x.offset, part)];
  if (kind === 'drum' && /^bank/.test(x.key)) return [one(ctx, kind, d, x.offset + 1, part), one(ctx, kind, d, x.offset, part)];
  // the unit resets the channel's sends and the insertion switches with some of these: the whole channel follows
  if (kind === 'multi' && /_(bank|kind|ins)$/.test(x.key)) { const n = Number(/^p(\d+)/.exec(x.key)[1]) - 1, a = partAt(n), rest = seq(a + 2, PART - 2), own = [a, a + 1], sw = [insertOf(n).at]; return (/ins$/.test(x.key) ? [...sw, ...rest] : [...own, ...(/kind$/.test(x.key) ? INSERTS : []), ...rest]).map((i) => one(ctx, kind, d, i)); }
  return [one(ctx, kind, d, x.offset, part)];
}
/** The system settings as they may be sent: with the unit's own device number, the protection off. */
export function systemToSend(d, ctx) {
  const now = ctx?.data?.system, out = Uint8Array.from(d);
  out[DEVICE_AT] = now?.length === SIZE.system && now !== d ? now[DEVICE_AT] : dev(ctx) + 1;
  out[PROTECT_AT] = 0;
  return out;
}

// ------------------------------------------------------------------ names
const clean = (c) => (c >= 32 && c < 127 ? c : 32);
const lengthOf = (d) => (d.length === SIZE.tone ? TONE_NAME_LEN : NAME_LEN);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, lengthOf(d)), clean)).trimEnd();
export const setName = (d, s) => { for (let i = 0; i < lengthOf(d); i++) d[i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const nameChanges = (ctx, kind, d, before) => seq(0, kind === 'system' ? 40 : NAME_LEN).filter((i) => d[i] !== before?.[i]).map((i) => one(ctx, kind, d, i));
export const greetingOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, 40), clean)).trimEnd();
/** A place in the song's memory that holds no voice. */
export const isEmpty = (d) => /^\*+$/.test(nameOf(d));

// ------------------------------------------------------------------ start contents
function elementStart(d, a, on) { d.fill(0, a, a + ELEMENT); d.set([(on ? 0x80 : 0) | 0x43, 0, 100, 32, 64, 64, 60, 0, 0, 127, 1, 127, 0, 0x7f], a); d[a + 0x13] = 32; }
export function voiceInit() {
  const d = setName(new Uint8Array(SIZE.voice), 'Init Voice');
  d[INSERT_TYPE] = 1; effectStart(d, 0);
  d[0x27] = d[0x2c] = d[0x30] = 100; d[0x31] = 64; d[0x34] = 127; d[0x36] = 18; d[0x47] = 2;
  for (let n = 0; n < 4; n++) elementStart(d, elementAt(n), n === 0);
  return d;
}
export function drumInit() {
  const d = setName(new Uint8Array(SIZE.drum), 'Init Drum');
  d[0x0a] = 17; d[IS_DRUM] = 1; d[INSERT_TYPE] = 1; effectStart(d, 0);
  d[0x27] = d[0x2c] = d[0x30] = 100; d[0x31] = 64; d[0x34] = 127;
  for (let i = 0; i < KEYS; i++) d.set([0x84, 0, 100, 32, 64, 64, 8, 0, 0xff & ((7 << 5) | 20)], keyAt(i));
  return d;
}
export function toneInit() { const d = new Uint8Array(SIZE.tone); d.set(T.voiceInit().slice(TONE_AT, TONE_AT + SIZE.tone)); d.fill(0, 8, 0x24); d[0x26] = 0; d[0x27] = 1; return setName(d, 'InitTone'); }
export function multiInit() {
  const d = setName(new Uint8Array(SIZE.multi), 'Init Song');
  d[TEMPO + 1] = d[TEMPO_AGAIN + 1] = 120; d[0x0d] = 1; d.set([1, 60, 1, 100, 1, 40], 0x12);
  for (const fx of [1, 2, 3]) effectStart(d, fx);
  d.set([60, 36, 59, 0, 1, 2, 3, 0, 0, 0, 0, 127, 127, 127, 127, 127, 127, 127, 127], 0x4d);
  for (let n = 0; n < 16; n++) d[0x60 + n] = 0x30 | n;
  d[0x74] = 64; d[0x75] = 1; d[0x77] = 64;
  d.set([64, 0], 0x0d); d[0x0f] = 0; d[0x11] = 64; d.set([1, 0], 0x4e); // where a stored song has 77h, 73h, 74h, 75h and 76h
  for (let n = 0; n < 16; n++) d.set([n === DRUM_PART ? 0x94 : 0x84, 0, 100, 0x60, 64, 64, 64, 0, 0, 0x72], partAt(n));
  return d;
}
export function systemInit() {
  const d = new Uint8Array(SIZE.system).fill(32, 0, 40);
  setGreeting(d, 'Welcome To \'W\' World    I am ready !!');
  Object.entries({ 0x28: 64, 0x29: 64, 0x2c: 1, 0x2d: 17, 0x2f: 2, 0x32: 1, 0x33: 127, 0x35: 127, 0x36: 127, 0x37: 127, 0x38: 15, 0x39: 16, 0x47: 1, 0x50: 15, 0x52: 32, 0x53: 64, 0x54: 96, 0x55: 127 }).forEach(([i, v]) => { d[i] = v; });
  return d;
}
export function setGreeting(d, s) { for (let i = 0; i < 40; i++) d[i] = clean(String(s ?? '').charCodeAt(i)); return d; }
export const INIT = { voice: voiceInit, drum: drumInit, tone: toneInit, multi: multiInit, system: systemInit };
