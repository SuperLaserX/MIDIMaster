// Yamaha SY85 (OS 1.10S): voices, drum sets, performances, multis, system settings and sequencer setup as editor data, and their messages
// (docs/devices/yamaha-sy85.md). Its voices, performances, drum sets and multis have the TG500's bytes, so the settings come from
// yamaha-tg500-format.js; this module holds what the SY85's own program does in another way. System: 32 settings, then for each of
// 64 sounds the bank select (two bytes) and program number it sends. Sequencer setup: 32 bytes.
import * as T from './yamaha-tg500-format.js';
import * as D from './yamaha-tg500-data.js';
import { programChoices } from '../generic/program-list.js';

export { YAMAHA, MODEL, NAME_AT, NAME_LEN, KEYS, FIRST_KEY, RX_AT, DEVICE_AT, PROTECT_AT, PROGRAM_AT, EDIT, DRUM_NO, layerAt, partAt, keyAt, change, tuneMsg, protectOff, parseChange, typeAt, effectStart, writeSetting, readSetting, settingOf, settingMax, nameOf, setName, nameChanges, EFFECT_LAYOUT, waveText } from './yamaha-tg500-format.js';
export const SIZE = { voice: 162, performance: 168, drum: 552, multi: 198, system: 224, sequencer: 32 };
export const TABLE_AT = 0x20, MULTIS = 10, LAST_OFFSET = 0xa1;
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i));
/** The memories: [name, the bank number of program changes, the bank bits in layers and parts, the dump type]. */
export const BANKS = [['Internal 1', 0, 0, 0], ['Internal 2', 3, 1, 3], ['Internal 3', 6, 2, 6], ['Internal 4', 9, 3, 9]];
export const PERFORMANCE_BANKS = [['Internal 1', 64, 0, 0], ['Internal 2', 67, 2, 3]];

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const OWN = { voice: '0065VC', system: '0065SY', sequencer: '0065SS' }, text = (s) => Array.from(s, (c) => c.charCodeAt(0));
const asSame = (kind) => !OWN[kind]; // drum set, performance and multi: the TG500's dumps, byte for byte
export const askDump = (ctx, kind, from = 0, number = 0) => (OWN[kind] ? [0xf0, T.YAMAHA, 0x20 | dev(ctx), 0x7a, ...text(`LM  ${OWN[kind]}`), ...new Array(14).fill(0), from, number, 0xf7] : T.askDump(ctx, kind, from, number));
/** Bytes sent as two. */
const WIDE = { voice: new Set([...seq(10, 12), ...seq(24, 12), 63, 64, 68, 69, 73, 74, 75, 76, 88, 89, 102, 125, 126, 127, 128, 129, 157, 158, 159, 160]), system: new Set(), sequencer: new Set([0x12, 0x18]) };
const WORD = 0x3a, SENT = { ...SIZE, voice: LAST_OFFSET }; // a voice's last byte is not in its dump
export function dumpMsg(ctx, kind, to, number, d) {
  if (asSame(kind)) {
    const m = T.dumpMsg(ctx, kind, to, number, d);
    if (kind === 'drum' && to === T.EDIT) { m[31] = 0; m[m.length - 2] = (m[m.length - 2] + T.DRUM_NO) & 127; } // what plays has the number 0 in the unit's own dump
    return m;
  }
  const w = WIDE[kind], data = Array.from(d.subarray(0, SENT[kind])).flatMap((b, i) => (kind === 'voice' && i === WORD ? [((b << 1) | (d[i + 1] >> 7)) & 127] : w.has(i) ? [b >> 7, b & 127] : [b & 127])), body = [...text(`LM  ${OWN[kind]}`), ...new Array(14).fill(0), to, number, ...data];
  return [0xf0, T.YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
}
/** What else the SY85 can send in a dump of the same family: not edited here. */
const OTHER = { '0065RY': 'rhythm', '0065SQ': 'song', '0040WV': 'wave', '0040SA': 'sample' };
/** A dump taken apart: { kind, from, no, data }; null: another message. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== T.YAMAHA || raw[2] & 0xf0 || raw[3] !== 0x7a || raw.at(-1) !== 0xf7 || raw.length !== raw[4] * 128 + raw[5] + 8 || raw.length < 34) return null;
  const id = String.fromCharCode(...raw.slice(6, 16)), kind = Object.keys(OWN).find((k) => id === `LM  ${OWN[k]}`), other = OTHER[id.slice(4)];
  if (!kind && !other) { const x = T.parseDump(raw); return x && asSame(x.kind) ? x : null; }
  let sum = 0;
  for (let i = 6; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127) return null;
  const at = { from: raw[30], no: raw[31] }, b = raw.slice(32, -2);
  if (!kind) return { kind: other, ...at, data: Uint8Array.from(b) };
  const w = WIDE[kind];
  if (b.length !== SENT[kind] + w.size) return null;
  const data = new Uint8Array(SIZE[kind]);
  for (let i = 0, j = 0; i < SENT[kind]; i++) { data[i] = w.has(i) ? (b[j] << 7) | b[j + 1] : b[j]; j += w.has(i) ? 2 : 1; }
  if (kind === 'voice') { const x = (data[WORD] << 7) | data[WORD + 1]; data[WORD] = x >> 8; data[WORD + 1] = x & 255; data[LAST_OFFSET] = 128; }
  return { kind, ...at, data };
}
/** What of a voice does not fit its dump: the LFO phase over 127, the sign of Velocity to Rate (82h) and the last offset of the filter scaling. */
export const asDumped = (kind, d) => { if (kind !== 'voice') return T.asDumped(kind, d); const x = Uint8Array.from(d); x[0x6e] &= 127; x[0x82] &= 127; x[LAST_OFFSET] = 128; return x; };
const at = (ctx, kind, d, i) => T.change(ctx, ...addressOf(kind, i), d[i]);
export const afterDump = (ctx, kind, d) => (kind === 'voice' ? [0x6e, 0x82].filter((i) => d[i] & 128).concat(LAST_OFFSET).map((i) => at(ctx, kind, d, i)) : []);
/** [group, sub, param] of a byte; null for the effects' own settings. */
export function addressOf(kind, i) {
  if (kind === 'system') return i < TABLE_AT ? [4, 0, i] : [5, Math.floor((i - TABLE_AT) / 3), (i - TABLE_AT) % 3];
  if (kind === 'sequencer') return i < 16 ? [4, 1, i] : [4, 2, i - 16];
  return T.addressOf(kind, i);
}
export function placeOf(m) {
  if (m.group === 5) return m.sub < 64 && m.param < 3 ? { kind: 'system', at: TABLE_AT + 3 * m.sub + m.param } : null;
  if (m.group === 4) return m.sub === 0 && m.param < TABLE_AT ? { kind: 'system', at: m.param } : (m.sub === 1 || m.sub === 2) && m.param < 16 ? { kind: 'sequencer', at: 16 * (m.sub - 1) + m.param } : null;
  return m.group < 4 ? T.placeOf(m) : null;
}
/** The TG500's measured pauses and half as much again: the SY85's own are not known (the part of its program that takes messages is missing). */
export const gapAfter = (b) => Math.ceil(T.gapAfter(b) * 1.5);

// ------------------------------------------------------------------ the TG500's settings, with the SY85's differences
const NAMES = [[/^MC1\b/, 'Mod Wheel'], [/^MC2\b/, 'Foot Controller'], [/^MC3\b/, 'CS3'], [/^MC4\b/, 'CS4']], named = (s) => NAMES.reduce((x, [re, to]) => x.replace(re, to), s);
const own = (d, i) => { if ((d[i] & 3) !== 1) return d; const x = Uint8Array.from(d); x[i] &= ~3; return x; }; // wave bank 1 is the same as 0 here
const waveBank = (p) => ({ ...p, options: [[0, 'Preset'], [3, 'Internal'], [2, 'Card']], get: (d) => p.get(own(d, p.offset)), help: 'Internal: samples in the SY85\'s own wave memory. Card: the waves of a card.' });
const waveOf = (p, bankAt) => ({ ...p, dynamic: (d, ctx) => p.dynamic(own(d, bankAt), ctx) });
// two of the effects' value lists: a hall's width, and a modulation delay that starts at 0.1 ms
const WIDTH = { 17: '5.2 m', 18: '5.4 m', 19: '5.4 m' }, TEXTS = new Map([[D.KINDS[13], (v, s) => WIDTH[v] ?? s], [D.KINDS[54], (v) => `${((v + 1) / 10).toFixed(1)} ms`]]);
const effectSetting = (p) => ({ ...p, dynamic: (d, ctx) => { const v = p.dynamic(d, ctx), t = v.hidden ? null : TEXTS.get(T.settingOf(d, p.fx, p.setting)?.kind); return !t ? v : v.options ? { ...v, options: v.options.map(([x, s]) => [x, t(x, s)]) } : { ...v, format: (x) => t(x, v.format(x)) }; } });
const effects = (p) => (p.setting === undefined ? p : effectSetting(p));
const bit = (i, n) => ({ options: [[0, 'off'], [1, 'on']], control: 'switch', get: (d) => (d[i] >> n) & 1, set: (d, v) => { d[i] = (d[i] & ~(1 << n)) | (v << n); } });
const after = (list, key, ...more) => { const i = list.findIndex((p) => p.key === key); if (i < 0) throw new Error(`no ${key}`); return [...list.slice(0, i + 1), ...more, ...list.slice(i + 1)]; };
const LOST = { lph: 'Over 127 the unit leaves 128 out of its dumps: a stored or saved voice has another phase then.', avr: 'The unit leaves the minus sign out of its dumps: a stored or saved voice loses it.', fof4: 'The unit leaves this offset out of its dumps: after reading a voice it shows 0 here, and a stored voice may lose it.' };

export const VOICE_PARAMS = after(T.VOICE_PARAMS.filter((p) => p.key !== 'slot').map((p) => {
  const q = { ...effects(p), label: named(p.label), ...(LOST[p.key] ? { help: LOST[p.key] } : {}) };
  if (p.key === 'bank') return waveBank(q);
  if (p.key === 'wave') return waveOf(q, 0x57);
  return /^mc\dto$/.test(p.key) ? { ...q, options: p.options.map(([v, s]) => [v, named(s)]) } : q;
}), 'atmode', { key: 'sus', label: 'Sustain Pedal', group: 'Voice', section: 'voice', offset: 0x4d, size: 1, ...bit(0x4d, 6) });
export const VOICE_SECTIONS = T.VOICE_SECTIONS;

const isOut = (p) => /^out\d+$|_out$/.test(p.key);
export const DRUM_PARAMS = T.DRUM_PARAMS.filter((p) => !isOut(p)).map((p) => (/^bank\d/.test(p.key) ? waveBank(p) : /^wave\d/.test(p.key) ? waveOf(p, p.offset - 1) : effects(p)));
export const DRUM_SECTIONS = T.DRUM_SECTIONS;
export const DRUM_KIT = { ...T.DRUM_KIT, columns: T.DRUM_KIT.columns.filter((c) => c.key !== 'out'), param: (() => { const by = new Map(DRUM_PARAMS.map((x) => [x.key, x])); return (_m, c, note) => by.get(`${c}${note}`); })(), maps: (d) => { const x = Uint8Array.from(d); for (let i = 0; i < T.KEYS; i++) if ((x[T.keyAt(i)] & 3) === 1) x[T.keyAt(i)] &= ~3; return T.DRUM_KIT.maps(x); } };

// ------------------------------------------------------------------ choosing sounds: A1 to H8, as the unit's buttons
export const bankText = (v) => `${'ABCDEFGH'[v >> 3]}${(v & 7) + 1}`;
function choices(ctx, kind, bank, count) {
  return programChoices(ctx, { count, label: bankText, names: { get: (k) => { const v = Number(k.split(':')[1]); return kind === 'performance' ? ctx?.names?.performance?.get?.(`${bank}:${v}`) : v === T.DRUM_NO ? ctx?.names?.drum?.get?.(`${bank}:0`) ?? 'Drum set' : ctx?.names?.voice?.get?.(`${bank}:${v}`); } } });
}
const index = (list, code) => Math.max(0, list.findIndex((b) => b[2] === code)), bankOptions = (list) => list.map((b, i) => [i, b[0]]);
const layerNo = (p) => 'ABCD'.indexOf(p.key[0]);
export const PERFORMANCE_PARAMS = T.PERFORMANCE_PARAMS.flatMap((p) => {
  const k = p.key.slice(1), a = T.layerAt(layerNo(p)), q = { ...effects(p), label: named(p.label) };
  if (/^[A-D]bank$/.test(p.key)) return [{ ...q, options: bankOptions(BANKS), get: (d) => index(BANKS, d[a] & 15), set: (d, v) => { d[a] = (d[a] & 0xf0) | BANKS[v][2]; } }];
  if (/^[A-D]voice$/.test(p.key)) return [{ ...q, options: choices(null, 'voice', 0, 63), dynamic: (d, ctx) => (d[a + 1] & 128 ? { options: choices(ctx, 'voice', index(BANKS, d[a] & 15), 63) } : { hidden: true }) }];
  if (/^[A-D]mc1$/.test(p.key)) { // the wheel and aftertouch may take each other's part
    const more = (key, label, n, help) => ({ key: p.key[0] + key, label, group: p.group, section: p.section, offset: a + 0x17, size: 1, ...bit(a + 0x17, n), help, dynamic: p.dynamic });
    return [q, more('atmw', 'Aftertouch as Mod Wheel', 3, 'The unit shows this as AT>MW.'), more('mwat', 'Mod Wheel as Aftertouch', 7, 'The unit shows this as MW>AT.')];
  }
  return k ? [q] : [p];
});
export const PERFORMANCE_SECTIONS = T.PERFORMANCE_SECTIONS;

const MODE = (d, i) => ((d[i] & 0xc0) === 0xc0 ? 2 : d[i] & 128 ? 1 : 0);
export const MULTI_PARAMS = T.MULTI_PARAMS.filter((p) => !isOut(p)).flatMap((p) => {
  const m = /^p(\d+)_(bank|sound|send)$/.exec(p.key);
  if (!m) return [effects(p)];
  const a = T.partAt(m[1] - 1), banks = (d) => (MODE(d, a + 1) === 1 ? PERFORMANCE_BANKS : BANKS), when = (f) => (d, ctx) => (MODE(d, a + 1) ? f(d, ctx) : { hidden: true });
  if (m[2] === 'bank') return [{ ...p, options: bankOptions(BANKS), get: (d) => index(banks(d), d[a] & 15), set: (d, v) => { const b = banks(d); d[a] = (d[a] & 0xf0) | b[Math.min(v, b.length - 1)][2]; }, dynamic: when((d) => ({ options: bankOptions(banks(d)) })) }];
  if (m[2] === 'sound') return [{ ...p, options: choices(null, 'voice', 0, 64), dynamic: when((d, ctx) => ({ options: choices(ctx, MODE(d, a + 1) === 1 ? 'performance' : 'voice', index(banks(d), d[a] & 15), 64) })) }];
  // with the sends of the sound itself the unit shows no switches and no level here
  const own = (d) => (d[a + 6] & 64 ? { hidden: true } : {}), q = (key, label, more, f = own) => ({ key: `p${m[1]}_${key}`, label, group: p.group, section: p.section, offset: a + 6, size: 1, dynamic: when(f), ...more });
  return [q('src', 'Sends From', { options: [[0, 'multi'], [1, 'sound']], relayout: true, get: (d) => (d[a + 6] >> 6) & 1, set: (d, v) => { d[a + 6] = (d[a + 6] & ~64) | (v << 6); }, help: 'Where the effect sends of this channel come from: the switches and the level here, or the voice or performance itself.' }, () => ({})), { ...p, dynamic: when(own) },
    ...[['s1a', 'Effect 1a', 0], ['s1b', 'Effect 1b', 1], ['s2a', 'Effect 2a', 2], ['s2b', 'Effect 2b', 3], ['dry1', 'Dry Out 1', 4], ['dry2', 'Dry Out 2', 5]].map(([key, label, n]) => q(key, label, bit(a + 6, n)))];
});
export const MULTI_SECTIONS = T.MULTI_SECTIONS;

// ------------------------------------------------------------------ system and sequencer setup
const p = (key, label, group, offset, more = {}) => ({ key, label, group, offset, size: 1, ...more });
const list = (names) => names.map((n, i) => [i, n]), numbers = (a, n, f = String) => seq(a, n, (v) => [v, f(v)]);
const CHANNELS = numbers(0, 16, (v) => String(v + 1)), SWITCH = { options: list(['off', 'on']), control: 'switch' }, fromT = (key) => T.SYSTEM_PARAMS.find((x) => x.key === key), again = (key, more) => ({ ...fromT(key), ...more });
export const SYSTEM_PARAMS = [
  again('tune'), again('trans'), p('local', 'Local Control', 'Unit', 4, { ...SWITCH, help: 'off: the keyboard does not play the SY85\'s own sounds, only MIDI.' }), again('ctlrst'),
  p('velfix', 'Fixed Velocity', 'Unit', 0x15, { options: numbers(0, 128, (v) => (v ? String(v) : 'off')), control: 'list' }), p('velcrv', 'Velocity Curve', 'Unit', 0x16, { options: list(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard', 'cross 1', 'cross 2']) }),
  p('tx', 'Transmit Channel', 'MIDI', 2, { options: CHANNELS }), again('rx', { help: 'For voices and performances. A song\'s multi listens to all 16 channels.' }),
  again('prog', { options: list(['off', 'normal', 'direct', 'table']), help: 'normal: numbers of the bank in use. direct: a bank select message selects voices and performances; this editor sets it to select sounds. table: the keyboard sends the numbers of the Program changes page.' }),
  again('protect'), again('dev'), again('volcc', { group: 'MIDI' }),
].map((x) => ({ ...x, section: 'system' })).concat(seq(0, 64).flatMap((n) => {
  const i = TABLE_AT + 3 * n, g = `Sounds ${'ABCDEFGH'[n >> 3]}1 - ${'ABCDEFGH'[n >> 3]}8`, o = { options: numbers(0, 128), control: 'list', section: 'table' };
  return [p(`t${n}m`, `${bankText(n)} Bank MSB`, g, i, o), p(`t${n}l`, `${bankText(n)} Bank LSB`, g, i + 1, o), p(`t${n}p`, `${bankText(n)} Program`, g, i + 2, o)];
}));
export const SYSTEM_SECTIONS = T.SYSTEM_SECTIONS;
export const SEQUENCER_PARAMS = [
  p('click', 'Click', 'Playing', 0, SWITCH), p('beat', 'Click Beat', 'Playing', 0x13, { options: list(['1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32']) }), p('clock', 'Clock', 'Playing', 1, { options: list(['internal', 'MIDI']) }), p('ctrl', 'MIDI Control', 'Playing', 7, { ...SWITCH, help: 'Start, stop and continue over MIDI.' }), p('loop', 'Song Loop', 'Playing', 8, SWITCH), p('chain', 'Song Chain', 'Playing', 9, SWITCH),
  p('rch', 'Receive Channel', 'Recording', 2, { options: [...CHANNELS, [16, 'omni'], [17, 'keyboard']] }), p('at', 'Aftertouch', 'Recording', 3, SWITCH), ...[1, 2, 3].map((n) => p(`acc${n}`, `Accent ${n}`, 'Recording', 0x14 + n, { min: 1, max: 127 })), p('fix', 'Fixed Velocity', 'Recording', 0x18, { options: numbers(1, 128, (v) => (v === 128 ? 'keyboard' : String(v))), control: 'list' }),
].map((x) => ({ ...x, section: 'setup' }));

/** What a changed setting sends. */
export function sendParam(kind, x, d, ctx) {
  if (kind === 'system') return x.offset === 1 ? T.tuneMsg(ctx, d[1]) : at(ctx, kind, d, x.offset);
  return kind === 'sequencer' ? at(ctx, kind, d, x.offset) : T.sendParam(kind, x, d, ctx);
}
/** The system settings as they may be sent: with the unit's own device number, the protection off. */
export function systemToSend(d, ctx) {
  const now = ctx?.data?.system, out = Uint8Array.from(d);
  out[T.DEVICE_AT] = now?.length === SIZE.system && now !== d ? now[T.DEVICE_AT] : dev(ctx) + 1;
  out[T.PROTECT_AT] = 0;
  return out;
}

// ------------------------------------------------------------------ start contents
const SENDS = 0x3f; // all six switches of a multi's part, as the unit's own new songs have them
export function multiInit() { const d = T.multiInit(); for (let n = 0; n < 16; n++) d[T.partAt(n) + 6] = SENDS; return d; }
export function systemInit() {
  const d = new Uint8Array(SIZE.system);
  d.set([64, 64, 0, 16, 1, 1, 0, 2, 7, 0, 0, 0, 0, 1, 0, 1, 0, 1, 4, 18, 19]);
  for (let n = 0; n < 64; n++) d.set([0, 0, n], TABLE_AT + 3 * n);
  return d;
}
export function sequencerInit() { const d = new Uint8Array(SIZE.sequencer); d[2] = 17; d.set([110, 120, 127, 128], 0x15); return d; }
export const INIT = { voice: T.voiceInit, drum: T.drumInit, performance: T.performanceInit, multi: multiInit, system: systemInit, sequencer: sequencerInit };
