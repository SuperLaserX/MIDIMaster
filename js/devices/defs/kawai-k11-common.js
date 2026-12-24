// Kawai K11 and GMega: one editor, as both run nearly the same OS 1.0. The K11 adds a keyboard and 64 performances. Everything here
// is read from their OS 1.0 and checked by running it in an emulator (tools/kawai/check_k11.mjs). See docs/devices/kawai-k11.md.
//
//   F0 40 <channel> 10 00 08 <kind> ... F7      a value is two half bytes, high one first
//
//   one value    00 num 00 v      system            one block    07   system, 13 values
//                01 num sec v     section                        08   section, 19 values
//                02 what n name   a name                         0C   where each single lies (its place, 128 plain bytes)
//                03 num n s1 s2   single, both sources           09   single: 36 x (S1, S2), name
//                04 num n v       drum sound (PC)                0A   drum sound: 22 values, name
//                05 kit key pc 0  the sound of a key             0B   drum kit: 128 plain bytes
//                0D num 00 v      K11: keyboard, play mode       0E   K11: keyboard; 0F, 10: a part and the name of a performance
//
//   F0 40 <channel> 01 00 08 F7                 asks for everything, answered only while bank USER is chosen
//
// Found running the program:
//   - there is no request for one sound: only for the whole memory (3 1/2 minutes, GMega 2 1/4). readAll() keeps what came
//   - a byte too many in the request restarts the unit, so request() is the only thing here that builds one
//   - every message stores at once: there is no edit buffer. So a page only changes a sound live while it shows what the unit holds
//   - a single has the sources its place has: 64 places have two, 64 have one. "Swap places" is how the unit itself changes that
//   - for a single of one source the second values come back as ONE below: that is how a dump tells the two apart
//   - AM or DCF LINK turned on clears the key on delay of a single with two sources, and so does a whole single that has one of
//     them on: the delay goes after it again
//   - a message for both sources is refused whole when either value is out of range
//   - a key track message puts both sources back: coarse to 0 or the fixed key to 60, the filter's cutoff to 0 or 60. So the
//     values of the other source follow it
//   - while a new effect type fades in (1.9 seconds) the unit takes one message in a tenth of a second and loses the rest
//   - a performance is copied into the section memory when it is chosen: section messages then change what sounds, not what is stored
//   - after some messages the unit throws away what comes next: gapAfter()

import { readParam } from '../../core/model/memmap.js';
import { charRange } from '../generic/namefield.js';
import { GM_NAMES, SP_NAMES, KIT_NAMES, PC_NAMES, FACTORY_PLACES } from './kawai-k11-data.js';
import { demoKit } from './demo-sounds.js';
import { k11Translator } from './kawai-k11-translate.js';

export const SECTIONS = 32, SEC = 19, SRC = 36, NAME = 72, TWO = 80, SINGLE = 81, PC = 30, PCV = 22, KIT = 128, PERF = 84, SYSTEM = 16, KITS = 7, PERFS = 64;
const USER = 2, SECONDS = { k11: 210, gmega: 138 };

const hi = (v) => (v >> 4) & 15, nib = (v) => [hi(v), v & 15], nibs = (a) => Array.from(a).flatMap(nib);
const join = (b, at, n) => Uint8Array.from({ length: n }, (_, i) => b[at + 2 * i] << 4 | b[at + 2 * i + 1]);
const u8 = (a) => Uint8Array.from(a);
const num = (v, n = 3) => String(v).padStart(n, '0');
const signed = (centre) => (v) => { const x = v - centre; return x > 0 ? `+${x}` : String(x); };
const list = (a) => a.map((t, i) => [i, t]);
const KEY = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${KEY[n % 12]} ${Math.floor(n / 12) - 2}`;
const KEYS = Array.from({ length: 128 }, (_, n) => [n, keyName(n)]);
export const channelText = (v) => `${num((v & 15) + 1, 2)}${v < 16 ? 'A' : 'B'}`;
export const panText = (v) => (v === 128 ? 'RND' : v === 64 ? '00' : v < 64 ? `L${num(64 - v, 2)}` : `R${num(v - 64, 2)}`);
export const perfText = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
const nameAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 8)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putName = (d, at, t) => { const s = String(t ?? '').padEnd(8).slice(0, 8); for (let i = 0; i < 8; i++) d[at + i] = s.charCodeAt(i) & 0x7f; return d; };

// ------------------------------------------------------------------ messages
const head = (ctx, kind) => [0xf0, 0x40, (ctx?.deviceId ?? 0) & 15, 0x10, 0x00, 0x08, kind];
export const one = (ctx, kind, n, i, ...v) => [...head(ctx, kind), n, i, ...nibs(v), 0xf7];
/** Asks for everything. Exactly these seven bytes: with one more the unit's program jumps to its start. */
export const request = (ctx) => [0xf0, 0x40, (ctx?.deviceId ?? 0) & 15, 0x01, 0x00, 0x08, 0xf7];
const nameMsg = (ctx, what, i, d, at) => [...head(ctx, 2), what, i, ...d.subarray(at, at + 8), 0xf7];
export const systemMsg = (ctx, d) => [...head(ctx, 7), ...nibs(d.subarray(0, 13)), 0xf7];
export const keyboardMsg = (ctx, d) => [...head(ctx, 14), ...nibs(d.subarray(13, 16)), 0xf7];
export const sectionMsg = (ctx, s, d) => [...head(ctx, 8), s, ...nibs(d.subarray(s * SEC, (s + 1) * SEC)), 0xf7];
export const placesMsg = (ctx, p) => [...head(ctx, 12), ...p, 0xf7];
export const singleMsg = (ctx, i, d) => { const v = []; for (let n = 0; n < SRC; n++) v.push(d[n], d[TWO] ? d[SRC + n] : ONE[n]); return [...head(ctx, 9), i, ...nibs(v), ...nibs(d.subarray(NAME, NAME + 8)), 0xf7]; };
/** The delay a whole single loses with AM or DCF LINK on: sent after it. */
const delayMsg = (ctx, i, d) => (two(d) && (d[10] || d[11]) && (d[6] || d[SRC + 6]) ? [one(ctx, 3, 6, i, d[6], d[SRC + 6])] : []);
export const pcMsg = (ctx, i, d) => [...head(ctx, 10), i, ...nibs(d), 0xf7];
export const kitMsg = (ctx, k, d) => [...head(ctx, 11), k, ...d, 0xf7];
export const perfMsgs = (ctx, i, d) => [...[0, 1, 2, 3].map((s) => [...head(ctx, 15), i, s, ...nibs(d.subarray(s * SEC, (s + 1) * SEC)), 0xf7]), [...head(ctx, 16), i, ...d.subarray(4 * SEC, PERF), 0xf7]];

/** What a single of one source sends for its second. */
export const ONE = u8(Array.from({ length: SRC }, (_, n) => (n >= 10 && n <= 14 ? 0 : 1)));
const LENGTH = { 0: 12, 1: 12, 2: 18, 3: 14, 4: 12, 5: 12, 6: 136, 7: 34, 8: 47, 9: 169, 10: 69, 11: 137, 12: 136, 13: 12, 14: 14, 15: 48, 16: 17 };
const isK = (b) => b?.[0] === 0xf0 && b[1] === 0x40 && b[4] === 0x00 && b[5] === 0x08 && b[b.length - 1] === 0xf7;

/** A message of the unit: {kind, i, ...} or null. Values out of range are no message, as the unit skips them. */
export function decode(raw, keyboard = true) {
  if (!isK(raw) || raw[3] !== 0x10) return null;
  const b = Uint8Array.from(raw), kind = b[6];
  if (LENGTH[kind] !== b.length || (!keyboard && kind > 12)) return null;
  if (b.some((x, i) => i > 0 && i < b.length - 1 && x > 127)) return null;
  const half = { 0: 9, 1: 9, 3: 9, 4: 9, 7: 7, 8: 8, 9: 8, 10: 8, 13: 9, 14: 7, 15: 9 }[kind];
  if (half !== undefined && b.subarray(half, -1).some((x) => x > 15)) return null;
  switch (kind) {
    case 0: case 1: case 4: case 13: return { kind, num: b[7], i: b[8], v: b[9] << 4 | b[10] };
    case 2: return { kind, what: b[7], i: b[8], name: b.subarray(9, 17) };
    case 3: return { kind, num: b[7], i: b[8], v: b[9] << 4 | b[10], v2: b[11] << 4 | b[12] };
    case 5: return b[7] < KITS ? { kind, i: b[7], key: b[8], v: b[9] } : null;
    case 6: case 12: return { kind, i: 0, data: b.slice(7, -1) };
    case 7: return { kind, i: 0, data: join(b, 7, 13) };
    case 8: return b[7] < SECTIONS ? { kind, i: b[7], data: join(b, 8, SEC) } : null;
    case 9: {
      const v = join(b, 8, 80), d = new Uint8Array(SINGLE);
      for (let n = 0; n < SRC; n++) { d[n] = v[2 * n]; d[SRC + n] = v[2 * n + 1]; }
      d.set(v.subarray(72), NAME); d[TWO] = ONE.some((x, n) => x !== d[SRC + n]) ? 1 : 0;
      return { kind, i: b[7], data: tidySingle(d) };
    }
    case 10: return { kind, i: b[7], data: join(b, 8, PC) };
    case 11: return b[7] < KITS ? { kind, i: b[7], data: b.slice(8, -1) } : null;
    case 14: return { kind, i: 0, data: join(b, 7, 3) };
    case 15: return b[7] < PERFS && b[8] < 4 ? { kind, i: b[7], part: b[8], data: join(b, 9, SEC) } : null;
    case 16: return b[7] < PERFS ? { kind, i: b[7], name: b.slice(8, -1) } : null;
    default: return null;
  }
}
const isBlock = (x) => !!x && x.kind >= 6 && x.kind !== 13;

/**
 * Time the unit needs after a message (measured in the emulator: docs/devices/kawai-k11.md). What comes sooner is lost: 1.9 seconds after
 * an effect type, 2.0 after the system settings.
 */
export function gapAfter(b) {
  if (!isK(b) || b[3] !== 0x10) return 0;
  const kind = b[6];
  if (kind === 7) return 2600;
  if (kind === 0) return b[7] === 1 ? 2300 : b[7] === 0 ? 250 : 0;
  if (kind === 13) return 40;
  return kind >= 6 ? 120 : 0;
}

// ------------------------------------------------------------------ system
const amount = (text = String) => ({ min: 1, max: 10, format: (v) => text(v) });
const rev = (group) => (d) => (group === (d[1] < 3) ? {} : { hidden: true });
const SHIFTS = Array.from({ length: 68 }, (_, v) => [v, signed(36)(v)]);
function systemParams(model, keyboard) {
  const S = (n, group, label, o) => ({ key: `y${n}`, num: n, group, label, offset: n, size: 1, ...o });
  const pair = (a, label, o) => [S(a, 'Effect', label, { ...o, dynamic: rev(true) }), S(a + 1, 'Effect', label, { ...o, dynamic: rev(false) })];
  return [
    S(0, 'Unit', 'Single bank', { options: [[0, 'GM'], [1, 'SP'], [2, 'USER']], relayout: true, help: 'SNGL BANK SEL. The singles, drum sounds and kits edited here play in bank USER. It has sections of its own; GM and SP share theirs' }),
    S(10, 'Unit', 'Tune', { min: 0, max: 255, format: signed(128) }),
    S(11, 'Unit', 'Receive program change', { options: list(['OFF', 'ON']) }),
    S(12, 'Unit', 'Receive mode', { options: list(['ALL', 'ODD', 'EVEN']), help: 'Which notes play. ODD and EVEN share the notes between two units' }),
    S(1, 'Effect', 'Type', { options: list(['REV1', 'REV2', 'REV3', 'REV4', 'REV5', 'REV6']), relayout: true, help: 'REV1 to REV3 share one set of values, REV4 to REV6 another' }),
    ...pair(2, 'Reverb time', amount()), ...pair(4, 'Pre delay', { min: 0, max: 10 }),
    ...pair(6, 'Depth HI', { ...amount(), help: 'For sections with effect level HI' }), ...pair(8, 'Depth LO', { ...amount(), help: 'For sections with effect level LO' }),
    ...(keyboard ? [
      { ...S(0, 'Keyboard', 'Local', { options: list(['OFF', 'ON']) }), key: 'k0', offset: 13, kind: 13 },
      { ...S(1, 'Keyboard', 'Shift', { options: SHIFTS, control: 'list', help: 'In semitones' }), key: 'k1', offset: 14, kind: 13 },
      { ...S(2, 'Keyboard', 'Transmit channel', { options: [[0, 'UNIT'], [1, 'SEC']], help: 'UNIT: the unit channel. SEC: the channels of the sections' }), key: 'k2', offset: 15, kind: 13 },
    ] : []),
  ];
}
export const initSystem = () => u8([USER, 0, 7, 7, 5, 3, 6, 6, 2, 3, 128, 1, 0, 1, 36, 1]);

// ------------------------------------------------------------------ sections
const FACTORY_SECTION = [0, 0, 100, 1, 64, 24, 128, 1, 26, 64, 64, 64, 0, 127, 127, 0, 1, 0, 0];
/** The sections of the factory setting: channels 01A to 16B, the tenth of each sixteen on the first drum kit. */
export const initSections = () => { const d = new Uint8Array(SECTIONS * SEC); for (let s = 0; s < SECTIONS; s++) { d.set(FACTORY_SECTION, s * SEC); d[s * SEC] = (s & 15) === 9 ? 128 : 0; d[s * SEC + 1] = s; } return d; };
const initPerf = () => { const d = new Uint8Array(PERF); for (let s = 0; s < 4; s++) { d.set(FACTORY_SECTION, s * SEC); d[s * SEC + 3] = s ? 0 : 1; } return putName(d, 4 * SEC, 'Init'); };

const bankOf = (ctx) => ctx?.data?.system?.[0] ?? USER;
/** The sounds a section can play: 001-128 of the bank chosen, then DR1 to DR7. */
function soundList(ctx) {
  const bank = bankOf(ctx), read = ctx?.names?.single, names = bank === 0 ? GM_NAMES : bank === 1 ? SP_NAMES : null;
  return [...Array.from({ length: 128 }, (_, i) => { const n = names ? names[i] : read?.get?.(`0:${i}`); return [i, n ? `${num(i + 1)} ${n}` : num(i + 1)]; }), ...KIT_NAMES.map((n, i) => [128 + i, `DR${i + 1} ${n}`])];
}
const SOUNDS = soundList(null);
/** The 19 values of section s at `base`; `section` its tab. The K11's performances hold the same for their four. */
function sectionParams(s, base, section, k) {
  const S = (n, group, label, o) => ({ key: `${k}${s}_${n}`, num: n, sec: s, section, group, label, offset: base + n, size: 1, ...o });
  return [
    S(0, 'Sound', 'Sound', { options: SOUNDS, control: 'list', dynamic: (_d, ctx) => ({ options: soundList(ctx) }) }),
    S(1, 'Sound', 'Channel', { options: Array.from({ length: 32 }, (_, v) => [v, channelText(v)]), control: 'list', help: 'A: the MIDI socket or the first sixteen channels. B: the second sixteen' }),
    S(3, 'Sound', 'Mode', { options: list(['OFF', 'ON', 'SOLO']), help: 'SOLO silences the other sections; one section at a time' }),
    S(2, 'Sound', 'Level', { min: 0, max: 127 }),
    S(4, 'Sound', 'Pan', { min: 0, max: 128, format: panText, help: 'RND: a new place for each note' }),
    S(7, 'Sound', 'Effect level', { options: list(['LO', 'HI']), help: 'Which effect depth of the System page it gets' }),
    S(5, 'Pitch', 'Transpose', { min: 0, max: 48, format: signed(24) }),
    S(6, 'Pitch', 'Tune', { min: 0, max: 255, format: signed(128) }),
    S(8, 'Pitch', 'Bend depth', { min: 0, max: 48, format: signed(24) }),
    S(17, 'Pitch', 'Temperament', { options: Array.from({ length: 55 }, (_, v) => [v, num(v + 1, 2)]), control: 'list', help: 'TEMP TYPE' }),
    S(18, 'Pitch', 'Temperament key', { options: list(KEY) }),
    S(9, 'Offsets', 'Cutoff', { min: 0, max: 127, format: signed(64) }),
    S(10, 'Offsets', 'Attack', { min: 0, max: 127, format: signed(64) }),
    S(11, 'Offsets', 'Release', { min: 0, max: 127, format: signed(64) }),
    S(12, 'Zone and control', 'Zone low', { options: KEYS, control: 'list' }),
    S(13, 'Zone and control', 'Zone high', { options: KEYS, control: 'list' }),
    S(14, 'Zone and control', 'Mod wheel vibrato', { min: 0, max: 127 }),
    S(15, 'Zone and control', 'Pressure vibrato', { min: 0, max: 127 }),
    S(16, 'Zone and control', 'Receive hold', { options: list(['OFF', 'ON']) }),
  ];
}
const OFFSETS = { Offsets: { envelope: false, note: 'Added to the values of the sound.' } };
const partMulti = (page, tab, count, section, label) => ({
  page, label: 'Sections', count, tab, section, partLabel: label, on: (n, d) => d[n * SEC + 3] !== 0, channels: Array.from({ length: 32 }, (_, v) => [v, channelText(v)]),
  columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Mode', params: ['Mode'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] },
    { label: 'Zone', params: ['Zone low', 'Zone high'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Effect', params: ['Effect level'] }],
});

// ------------------------------------------------------------------ singles
const two = (d) => d[TWO] === 1;
const time = { min: 0, max: 63 }, lev = { min: 0, max: 63 }, sig7 = { min: 0, max: 127, format: signed(64) }, CURVES = [[0, '1'], [1, '2']], ON = list(['OFF', 'ON']);
function sourceParams(s) {
  const second = (d) => (s && !two(d) ? { hidden: true } : {});
  const at = s * SRC;
  const S = (n, group, label, o) => ({ key: `s${s + 1}_${n}`, num: n, src: s, section: `s${s + 1}`, group, label, offset: at + n, size: 1, dynamic: second, ...o });
  return [
    S(0, 'Oscillator', 'Source', { options: [[0, 'MUTE'], [1, 'ON']], help: 'MONITR on the unit. A muted source is silent' }),
    S(1, 'Oscillator', 'Wave', { options: Array.from({ length: 256 }, (_, v) => [v, num(v)]), control: 'list', help: 'The unit shows waves by number only' }),
    S(2, 'Oscillator', 'Key track', { options: ON, relayout: true, help: 'OFF: every key plays the fixed key. A change puts Coarse to 0 or the fixed key to 60, as the unit does' }),
    S(3, 'Oscillator', 'Fixed key', { options: KEYS, control: 'list', dynamic: (d) => (d[at + 2] || (s && !two(d)) ? { hidden: true } : {}) }),
    S(4, 'Oscillator', 'Coarse', { min: 0, max: 72, format: signed(36), dynamic: (d) => (!d[at + 2] || (s && !two(d)) ? { hidden: true } : {}), help: 'In semitones' }),
    S(5, 'Oscillator', 'Fine', { min: 0, max: 255, format: signed(128) }),
    S(6, 'Oscillator', 'Key on delay', { min: 0, max: 255 }),
    S(7, 'Vibrato', 'Depth', { min: 0, max: 255, format: signed(128) }),
    S(8, 'Vibrato', 'Shape', { options: list(['TRI', 'SAW', 'SQR', 'RND']) }),
    S(9, 'Vibrato', 'Speed', { min: 0, max: 15, format: (v) => String(v + 1) }),
    S(12, 'Filter', 'Type', { options: list(['LPF', 'HPF']) }),
    S(13, 'Filter', 'Cutoff', { min: 0, max: 255 }),
    S(14, 'Filter', 'Resonance', { min: 0, max: 3 }),
    S(15, 'Filter', 'Key track', { options: ON, relayout: true, help: 'A change puts the cutoff to 0 (ON) or 60 (OFF), as the unit does' }),
    S(16, 'Filter', 'Velocity curve', { options: CURVES }),
    S(17, 'Filter', 'Velocity depth', { min: 0, max: 63 }),
    S(18, 'Filter', 'Velocity to', { options: [[0, 'CTF'], [1, 'ENV']], help: 'CTF: velocity moves the cutoff. ENV: the envelope depth' }),
    S(19, 'Filter envelope', 'Depth', { min: 0, max: 63 }),
    S(20, 'Filter envelope', 'Attack level', sig7), S(21, 'Filter envelope', 'Attack time', time), S(22, 'Filter envelope', 'Decay time', time), S(23, 'Filter envelope', 'Sustain 1', sig7),
    S(24, 'Filter envelope', 'Mod time', time), S(25, 'Filter envelope', 'Sustain 2', sig7), S(26, 'Filter envelope', 'Release time', time),
    S(28, 'Amplifier', 'Velocity curve', { options: CURVES }), S(29, 'Amplifier', 'Velocity depth', { min: 0, max: 63 }),
    S(27, 'Amplifier envelope', 'Attack level', lev), S(30, 'Amplifier envelope', 'Attack time', time), S(31, 'Amplifier envelope', 'Decay time', time), S(32, 'Amplifier envelope', 'Sustain 1', lev),
    S(33, 'Amplifier envelope', 'Mod time', time), S(34, 'Amplifier envelope', 'Sustain 2', lev), S(35, 'Amplifier envelope', 'Release time', time),
  ];
}
const BOTH = [
  { key: 'am', num: 10, section: 's1', group: 'Both sources', label: 'AM S1~S2', offset: 10, size: 1, options: ON, relayout: true, dynamic: (d) => (two(d) ? {} : { hidden: true }), help: 'The sources modulate each other. Clears the key on delay' },
  { key: 'link', num: 11, section: 's1', group: 'Both sources', label: 'DCF link', offset: 11, size: 1, options: ON, relayout: true, dynamic: (d) => (two(d) ? {} : { hidden: true }), help: 'Puts the two filters together. Clears the key on delay' },
];
export const SINGLE_PARAMS = [...BOTH, ...sourceParams(0), ...sourceParams(1)];
const env = (s, at, l1, sus1, sus2, t, bi) => ({ times: t.map((n) => `s${s}_${n}`), levels: [`s${s}_${l1}`, `s${s}_${sus1}`, `s${s}_${sus2}`, bi ? 0.5 : 0], start: bi ? 0.5 : 0, sustain: 2 });
const byKeys = (a, b) => (ps) => { const s = ps[0]?.section === 's2' ? 2 : 1; return a === 'dcf' ? env(s, 0, 20, 23, 25, [21, 22, 24, 26], b) : env(s, 0, 27, 32, 34, [30, 31, 33, 35], b); };

/** The pitch byte is one, read as a key or as semitones; what does not apply gets the unit's own answer. */
export function tidySingle(d) {
  for (const s of d[TWO] ? [0, SRC] : [0]) { if (d[s + 2]) d[s + 3] = d[s + 4] - 36; else d[s + 4] = d[s + 3] + 36; }
  if (!d[TWO]) { d.set(ONE, SRC); d[10] = 0; d[11] = 0; }
  d[SRC + 10] = d[TWO] ? 0 : ONE[10]; d[SRC + 11] = d[TWO] ? 0 : ONE[11];
  return d;
}
const SOURCE_INIT = [1, 0, 1, 0, 36, 128, 0, 128, 0, 8, 0, 0, 0, 255, 0, 1, 0, 0, 0, 0, 64, 0, 0, 64, 0, 64, 0, 63, 0, 30, 0, 30, 63, 30, 63, 10];
export function initSingle(sources = 2) { const d = new Uint8Array(SINGLE); d.set(SOURCE_INIT); d.set(SOURCE_INIT, SRC); d[SRC] = 0; d[TWO] = sources === 2 ? 1 : 0; return tidySingle(putName(d, NAME, 'Init')); }
/** d as a place with `sources` sources takes it: a second source added is muted, one too many is left out. */
export function fitSingle(d, sources) {
  const o = Uint8Array.from(d); if ((sources === 2) === two(o)) return tidySingle(o);
  if (sources === 2) { o.copyWithin(SRC, 0, SRC); o[SRC] = 0; o[TWO] = 1; } else o[TWO] = 0;
  return tidySingle(o);
}

// ------------------------------------------------------------------ drum sounds and kits
const sig0 = { min: 0, max: 127, format: (v) => String(v - 64) }; // the unit writes no + here
const P = (n, group, label, o) => ({ key: `d${n}`, num: n, group, label, offset: n, size: 1, ...o });
export const PC_PARAMS = [
  P(3, 'Oscillator', 'Wave', { options: Array.from({ length: 256 }, (_, v) => [v, num(v)]), control: 'list', help: 'The unit shows waves by number only' }),
  P(4, 'Oscillator', 'Pitch', { min: 0, max: 127 }), P(5, 'Oscillator', 'Fine', { min: 0, max: 255, format: signed(128) }),
  P(21, 'Filter', 'Type', { options: list(['LPF', 'HPF']) }), P(6, 'Filter', 'Cutoff', { min: 0, max: 255 }), P(7, 'Filter', 'Resonance', { min: 0, max: 3 }),
  P(8, 'Filter', 'Velocity curve', { options: CURVES }), P(9, 'Filter', 'Velocity depth', { min: 0, max: 63 }), P(10, 'Filter', 'Velocity to', { options: [[0, 'CTF'], [1, 'ENV']], help: 'CTF: velocity moves the cutoff. ENV: the envelope depth' }),
  P(20, 'Filter envelope', 'Depth', { min: 0, max: 63 }), P(18, 'Filter envelope', 'Attack level', sig0), P(11, 'Filter envelope', 'Attack time', time), P(12, 'Filter envelope', 'Decay time', time), P(19, 'Filter envelope', 'Sustain level', sig0),
  P(0, 'Amplifier', 'Level', { min: 0, max: 127 }), P(1, 'Amplifier', 'Pan', { min: 0, max: 127, format: panText }), P(2, 'Amplifier', 'Effect level', { options: list(['LO', 'HI']) }),
  P(13, 'Amplifier', 'Velocity curve', { options: CURVES }), P(14, 'Amplifier', 'Velocity depth', { min: 0, max: 63 }), P(15, 'Amplifier', 'Attack time', time), P(16, 'Amplifier', 'Decay time', time),
  P(17, 'Amplifier', 'Gate time', { min: 1, max: 255 }),
];
export const initPc = () => putName(u8([100, 64, 1, 0, 60, 128, 255, 0, 0, 0, 0, 0, 0, 0, 30, 0, 30, 128, 64, 64, 0, 0, ...Array(8).fill(32)]), PCV, 'Init');
function pcList(ctx) { const m = ctx?.names?.pc; return Array.from({ length: 128 }, (_, i) => { const n = m?.get?.(`0:${i}`) ?? PC_NAMES[i]; return [i, `${num(i + 1)} ${n}`]; }); }
const PCS = pcList(null);
const KIT_PARAMS = KEYS.map(([n, t]) => ({ key: `n${n}`, note: n, group: `Octave ${Math.floor(n / 12) - 2}`, label: t, offset: n, size: 1, options: PCS, control: 'list', dynamic: (_d, ctx) => ({ options: pcList(ctx) }) }));

// ------------------------------------------------------------------ what the unit holds, as far as it was read or sent
const states = new WeakMap(), NONE = {};
export function stateOf(ctx) {
  const key = ctx?.loaded ?? ctx ?? NONE;
  if (!states.has(key)) states.set(key, { ready: false, reading: null, places: u8(FACTORY_PLACES), single: [], pc: [], kit: [], perf: [], system: null, sections: null, other: null });
  return states.get(key);
}
/** Takes a message into the memory kept of the unit: the object it belongs to, or null. */
export function take(st, x) {
  if (!x) return null;
  const { kind, i, v } = x, put = (list, make, f) => { const d = Uint8Array.from(list[i] || make()); f(d); list[i] = d; };
  switch (kind) {
    case 0: case 13: { const at = kind ? 13 + x.num : x.num; if (kind ? x.num > 2 : x.num > 12) return null; st.system = Uint8Array.from(st.system || initSystem()); st.system[at] = v; return 'system'; }
    case 7: case 14: st.system = Uint8Array.from(st.system || initSystem()); st.system.set(x.data, kind === 7 ? 0 : 13); return 'system';
    case 1: if (x.num >= SEC || i >= SECTIONS) return null; st.sections = Uint8Array.from(st.sections || initSections()); st.sections[i * SEC + x.num] = v; if (x.num === 3) oneSolo(st.sections, i); return 'section';
    case 8: st.sections = Uint8Array.from(st.sections || initSections()); st.sections.set(x.data, i * SEC); oneSolo(st.sections, i); return 'section';
    case 2: { const at = [NAME, PCV][x.what], l = [st.single, st.pc][x.what]; if (!l?.[i]) return null; put(l, null, (d) => d.set(x.name, at)); return x.what ? 'pc' : 'single'; }
    case 3: if (x.num >= SRC || !st.single[i]) return null; put(st.single, null, (d) => setSingle(d, x.num, v, x.v2)); return 'single';
    case 4: if (x.num >= PCV || !st.pc[i]) return null; put(st.pc, null, (d) => { d[x.num] = v; }); return 'pc';
    case 5: if (!st.kit[i]) return null; put(st.kit, null, (d) => { d[x.key] = v; }); return 'kit';
    case 9: st.single[i] = fitSingle(x.data, sourcesAt(st, i)); return 'single';
    case 10: st.pc[i] = x.data; return 'pc';
    case 11: st.kit[i] = x.data; return 'kit';
    case 12: replace(st, x.data); return 'places';
    case 15: put(st.perf, initPerf, (d) => d.set(x.data, x.part * SEC)); return 'perf';
    case 16: put(st.perf, initPerf, (d) => d.set(x.name, 4 * SEC)); return 'perf';
    default: return null;
  }
}
/** One section at a time has SOLO: the one before is ON again. */
function oneSolo(d, i) { if (d[i * SEC + 3] === 2) for (let s = 0; s < SECTIONS; s++) if (s !== i && d[s * SEC + 3] === 2) d[s * SEC + 3] = 1; }
/** Another table of places: the sounds stay where they are, so each number gets the sound of its new place. The names stay with the numbers. */
function replace(st, places) {
  const at = new Map(Array.from(st.places, (p, i) => [p, st.single[i]]));
  st.places = Uint8Array.from(places);
  st.single = st.single.length ? Array.from(st.places, (p, i) => { const d = at.get(p) && st.single[i] ? Uint8Array.from(at.get(p)) : undefined; if (d) d.set(st.single[i].subarray(NAME, NAME + 8), NAME); return d; }) : [];
}
export const sourcesAt = (st, i) => (st.places[i] & 0x40 ? 1 : 2);
/** One value of a single for both sources, as the unit stores it. */
function setSingle(d, n, v, v2) {
  if (n === 10 || n === 11) { if (two(d)) { d[n] = v & 1; if (v) d[6] = d[SRC + 6] = 0; } return tidySingle(d); }
  for (const [s, x] of [[0, v], [1, v2]]) {
    if (s && !two(d)) break;
    const at = s * SRC;
    if (n !== 3 && n !== 4) d[at + n] = x; else if ((n === 3) === !d[at + 2]) d[at + n] = x;
    if (n === 2 || n === 15) tracked(d, s, n);
  }
  return tidySingle(d);
}
/** A source's value for a message: one that does not apply to it still has to be in range, or the unit takes neither. */
const valueFor = (d, s, n) => { const at = s * SRC; return n === 3 && d[at + 2] ? 0 : n === 4 && !d[at + 2] ? 36 : d[at + n]; };
/** What a key track message leaves of the value it changes the meaning of. */
function tracked(d, s, n) { const at = s * SRC; if (n === 15) d[at + 13] = d[at + 15] ? 0 : 60; else if (d[at + 2]) d[at + 4] = 36; else d[at + 3] = 60; }
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

/** A new kit: each key plays the drum sound of its own number. */
const initKit = () => Uint8Array.from({ length: KIT }, (_, n) => n);

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its OS does
export function simulator(keyboard) {
  const st = stateOf({});
  Object.assign(st, { ready: true, system: initSystem(), sections: initSections(), other: initSections() });
  st.single = GM_NAMES.map((n, i) => putName(initSingle(sourcesAt(st, i)), NAME, n));
  st.pc = PC_NAMES.map((n) => putName(initPc(), PCV, n)); st.kit = KIT_NAMES.map((_, n) => { const d = initKit(); if (n) for (const x of demoKit(n, PC_NAMES)) d[x.note] = x.sound; return d; }); // made up
  if (keyboard) st.perf = Array.from({ length: PERFS }, () => initPerf());
  const top = [...systemParams('', true).map((p) => [`${p.kind || 0}/${p.num}`, p])], limits = new Map(top), sec = sectionParams(0, 0, '', 'x'), okay = (p, v) => !!p && (p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max);
  const src = new Map(SINGLE_PARAMS.map((p) => [p.num, p]));
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { if (st.system[11]) for (let s = 0; s < 16; s++) if (st.sections[s * SEC + 1] === (b[0] & 15)) st.sections[s * SEC] = b[1] & 127; return []; }
      if (!isK(b) || b[2] !== 0) return null;
      if (b[3] === 0x01) return b.length === 7 && st.system[0] === USER ? everything(st, keyboard) : [];
      const x = decode(b, keyboard); if (!x || x.kind === 6) return [];
      if ((x.kind === 0 || x.kind === 13) && !okay(limits.get(`${x.kind}/${x.num}`), x.v)) return [];
      if (x.kind === 1 && !okay(sec.find((p) => p.num === x.num), x.v)) return [];
      if (x.kind === 3 && !okay(src.get(x.num), x.v)) return [];
      if (x.kind === 4 && !okay(PC_PARAMS.find((p) => p.num === x.num), x.v)) return [];
      if ((x.kind === 0 && x.num === 0) || x.kind === 7) { const to = x.kind ? x.data[0] : x.v; if ((to === USER) !== (st.system[0] === USER)) [st.sections, st.other] = [st.other, st.sections]; }
      if (x.kind === 9 && sourcesAt(st, x.i) === 2 && (x.data[10] || x.data[11])) x.data[6] = x.data[SRC + 6] = 0;
      take(st, x); return [];
    },
  };
}
/** The whole dump, in the unit's order. */
export function everything(st, keyboard, ctx = { deviceId: 0 }) {
  const names = [], out = [];
  if (keyboard) out.push([...head(ctx, 13), 3, 0, 0, 0, 0xf7], keyboardMsg(ctx, st.system));
  out.push(systemMsg(ctx, st.system));
  for (let s = 0; s < SECTIONS; s++) out.push(sectionMsg(ctx, s, st.sections));
  out.push(placesMsg(ctx, st.places));
  st.single.forEach((d, i) => out.push(singleMsg(ctx, i, d))); st.pc.forEach((d, i) => out.push(pcMsg(ctx, i, d))); st.kit.forEach((d, i) => out.push(kitMsg(ctx, i, d)));
  out.push([...head(ctx, 6), ...Array.from(st.places, (x) => (x & 0x40 ? 1 : 2)), 0xf7]);
  if (keyboard) { st.perf.forEach((d, i) => { const m = perfMsgs(ctx, i, d); out.push(...m.slice(0, 4)); names.push(m[4]); }); out.push(...names); }
  return out.map((m) => u8(m));
}

// ------------------------------------------------------------------ the definition
/** What of a whole dump is still missing: 0 when all of it is there. */
function missing(got, keyboard) { const c = {}; for (const x of got) c[x.kind] = (c[x.kind] || new Set()).add(`${x.i}/${x.part ?? 0}`); const want = { 7: 1, 8: SECTIONS, 9: 128, 10: 128, 11: KITS, 12: 1, ...(keyboard ? { 14: 1, 15: 4 * PERFS, 16: PERFS } : {}) }; return Object.entries(want).reduce((n, [k, w]) => n + w - (c[k]?.size || 0), 0); }

export function kawaiK11({ id, model, keyboard }) {
  const seconds = keyboard ? SECONDS.k11 : SECONDS.gmega, long = keyboard ? '3½ minutes' : '2½ minutes', total = keyboard ? 620 : 298;
  const last = keyboard ? (x) => x.kind === 16 && x.i === PERFS - 1 : (x) => x.kind === 6;
  const MAKE = { single: () => initSingle(), pc: initPc, kit: initKit, perf: initPerf };
  const P_SYSTEM = systemParams(model, keyboard);
  const P_SECTION = Array.from({ length: SECTIONS }, (_, s) => sectionParams(s, s * SEC, `x${s}`, 'x')).flat();
  const P_PERF = Array.from({ length: 4 }, (_, s) => sectionParams(s, s * SEC, `x${s}`, 'f')).flat();
  const TR = k11Translator({ id, init: { single: initSingle, perf: initPerf, pc: initPc, sections: initSections }, fitSingle, tidySingle, nameAt, putName });
  // the sound each page shows; quick: another one was chosen on the page, so what was read before will do
  const cur = { single: 0, pc: 0, kit: 0, perf: 0 };
  let quick = false;
  const NAMES = { single: [NAME, 0], pc: [PCV, 1], perf: [4 * SEC, 2] };

  // ------------------------------------------------ the whole memory at once
  function show(g, st) { // what was read, on every page and in the lists of names
    g.setObjectData('system', st.system); g.setObjectData('section', st.sections);
    for (const [k, l] of Object.entries({ single: st.single, pc: st.pc, kit: st.kit, ...(keyboard ? { perf: st.perf } : {}) })) {
      g.setObjectData(k, l[cur[k]]); if (NAMES[k]) l.forEach((d, i) => g.setSlotName(k, 0, i, nameAt(d, NAMES[k][0])));
    }
  }
  async function readAll(api) {
    const g = api.g, st = stateOf(api.ctx);
    if (st.reading) return st.reading;
    const got = [];
    return (st.reading = (async () => {
      try {
        await g.client.send(u8(one(api.ctx, 0, 0, 0, USER)));
        const answer = (_m, raw) => { const x = decode(raw, keyboard); if (!isBlock(x)) return false; got.push(x); g.setBusy?.(1, `Reading the whole memory: ${Math.round((100 * got.length) / total)} %`); return true; };
        try { await g.client.request(u8(request(api.ctx)), { collect: answer, complete: () => got.length > 0 && last(got[got.length - 1]), quiet: 5000, timeout: 5000 }); }
        catch (err) { if (!got.length) throw err; }
        if (!got.length) throw new Error(`The ${model} does not answer. Set UNIT RCV EXCL to ON and the device ID here to its ${keyboard ? 'UNIT CH' : 'UNIT RCV CH'}, less 1.`);
        const lost = missing(got, keyboard); if (lost) throw new Error(`${lost} parts of the memory did not arrive. Read it again.`);
        keep(st, got); show(g, st);
        return st;
      } finally { st.reading = null; }
    })());
  }
  function keep(st, got) { for (const x of got.filter((y) => y.kind === 12)) take(st, x); for (const x of got) if (x.kind !== 12) take(st, x); st.ready = true; }
  const fetch = (key, pick) => async (api) => { const st = stateOf(api.ctx); if (!quick || !st.ready) await readAll(api); quick = false; return Uint8Array.from(pick(st)); };

  // ------------------------------------------------ changes: live only while the page shows what the unit holds
  const LABEL = { single: (i) => num(i + 1), pc: (i) => num(i + 1), kit: (i) => `DR${i + 1}`, perf: (i) => `PF ${perfText(i)}` };
  /** The page's data d after a change by message(s) x; true when nothing else differs from the unit's. */
  function live(ctx, key, d, xs) {
    const st = stateOf(ctx), i = cur[key], was = st[key][i]; if (!was) return false;
    const next = Uint8Array.from(was), t = { ...st, [key]: Object.assign([], { [i]: next }) };
    for (const x of xs) take(t, x);
    if (!same(t[key][i], d)) return false;
    st[key][i] = t[key][i]; return true;
  }
  const unsent = (key, what) => (ctx) => {
    const st = stateOf(ctx), d = ctx.data?.[key];
    if (!st.ready) return `Not read yet, so changes stay in the editor. Get from device reads the whole memory, about ${long}: the ${model} cannot send one sound alone.`;
    return d && st[key][cur[key]] && !same(d, st[key][cur[key]]) ? `This is not what ${what} ${LABEL[key](cur[key])} holds, so changes stay in the editor. Send stores it there.` : null;
  };
  const sendWith = (key, xs) => (d, ctx) => (live(ctx, key, d, xs.map((m) => decode(m, keyboard))) ? xs : []);
  const nameBox = (key) => { const [at, what] = NAMES[key]; return {
    length: 8, get: (d) => nameAt(d, at), set: (d, t) => putName(d, at, t), chars: charRange(32, 126), help: 'Eight characters: letters, digits, space and signs',
    send: (d, ctx) => { const xs = key === 'perf' ? sendPerf(d, ctx, [4]) : sendWith(key, [nameMsg(ctx, what, cur[key], d, at)])(d, ctx); return xs.length ? xs : null; },
  }; };
  /** A performance has no messages for single values: the part that changed goes whole. */
  function sendPerf(d, ctx, which) {
    const st = stateOf(ctx), i = cur.perf, m = perfMsgs(ctx, i, d), xs = which.map((n) => m[n]);
    return live(ctx, 'perf', d, xs.map((b) => decode(b))) ? [...xs, one(ctx, 13, 4, 0, i)] : [];
  }
  const STORE = {
    single: (ctx, i, d) => { const st = stateOf(ctx), x = fitSingle(d, sourcesAt(st, i)); st.single[i] = x; return [singleMsg(ctx, i, x), ...delayMsg(ctx, i, x)]; },
    pc: (ctx, i, d) => { stateOf(ctx).pc[i] = Uint8Array.from(d); return [pcMsg(ctx, i, d)]; },
    kit: (ctx, i, d) => { stateOf(ctx).kit[i] = Uint8Array.from(d); return [kitMsg(ctx, i, d)]; },
    perf: (ctx, i, d) => { stateOf(ctx).perf[i] = Uint8Array.from(d); return [...perfMsgs(ctx, i, d), one(ctx, 13, 4, 0, i)]; },
  };
  const COUNT = { single: 128, pc: 128, kit: KITS, perf: PERFS }, WHAT = { single: 'single', pc: 'drum sound', kit: 'drum kit', perf: 'performance' };
  const nameIn = (ctx, key, i) => (key === 'kit' ? KIT_NAMES[i] : ctx?.names?.[key]?.get?.(`0:${i}`) ?? '');
  const labelled = (ctx, key, i) => `${LABEL[key](i)}${nameIn(ctx, key, i) ? ` ${nameIn(ctx, key, i)}` : ''}`;
  const lostSource = (ctx, i, d) => (two(d) && sourcesAt(stateOf(ctx), i) === 1 ? ` That place has one source, so S2 is left out: use Swap places first to keep it.` : '');
  /** What a page of stored sounds has in common: which one it shows, reading, sending, the list of slots. */
  function stored(key, params, size, play) {
    const put = (d, ctx) => STORE[key](ctx, cur[key], d);
    return {
      size, params, init: MAKE[key], fetchOnOpen: false, autoLoad: false,
      target: {
        label: WHAT[key][0].toUpperCase() + WHAT[key].slice(1), title: `The ${WHAT[key]} edited here. Every change is stored in it at once`,
        options: (ctx) => Array.from({ length: COUNT[key] }, (_, i) => [i, `${labelled(ctx, key, i)}${key === 'single' ? ` (${sourcesAt(stateOf(ctx), i)})` : ''}`]),
        value: () => cur[key], set: (v) => { cur[key] = Number(v); quick = true; },
      },
      fetch: fetch(key, (st) => st[key][cur[key]]),
      warning: unsent(key, WHAT[key]),
      sendAll: {
        label: 'Send', title: `Store this in the ${WHAT[key]} chosen`,
        question: (d, ctx) => `This replaces ${WHAT[key]} ${labelled(ctx, key, cur[key])} in the ${model}.${key === 'single' ? lostSource(ctx, cur.single, d) : ''}`,
        build: (d, ctx) => { const m = put(d, ctx); d.set(stateOf(ctx)[key][cur[key]]); return m; },
      },
      slots: {
        label: `${WHAT[key][0].toUpperCase()}${WHAT[key].slice(1)}s`, banks: [[0, 'USER']], count: COUNT[key], slotLabel: (_b, i) => LABEL[key](i), namesOnOpen: false,
        ...(key === 'kit' ? { names: () => KIT_NAMES } : { name: (d) => nameAt(d, NAMES[key][0]) }),
        scanNote: () => `This reads the whole memory and takes about ${long}. The ${model} changes to bank USER for it.`,
        scanBank: async (api, _b, onName) => { const st = await readAll(api); st[key].forEach((d, i) => onName(i, nameAt(d, NAMES[key][0]))); },
        fetch: async (api, _b, i) => { const st = stateOf(api.ctx); if (!st.ready) await readAll(api); cur[key] = i; return Uint8Array.from(st[key][i]); },
        store: (_b, i, ctx, d) => { const m = STORE[key](ctx, i, d); cur[key] = i; d.set?.(stateOf(ctx)[key][i]); return m; },
        ...(key === 'single' ? { storeQuestion: (_b, i, ctx, d) => `Store this into ${labelled(ctx, key, i)}? This replaces what is there.${lostSource(ctx, i, d)}` } : {}),
        ...(play ? { recall: play } : {}),
      },
      receive: hear(key),
    };
  }
  /** A change made on the unit, or a dump it sends: kept, and shown when it is of this page. */
  const hear = (key) => (raw, _d, ctx) => {
    const x = decode(raw, keyboard); if (!x) return null;
    const st = stateOf(ctx), what = x.kind === 13 && x.num > 2 ? null : take(st, x);
    if (what !== key) return null;
    return key === 'system' ? st.system : key === 'section' ? st.sections : x.i === cur[key] ? st[key][x.i] : null;
  };

  // ------------------------------------------------ pages
  const settings = (d, ctx) => { stateOf(ctx).system = Uint8Array.from(d); return [...(keyboard ? [keyboardMsg(ctx, d)] : []), systemMsg(ctx, d)]; };
  const system = {
    key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: SYSTEM, mainlib: false, init: initSystem, params: P_SYSTEM, cols: 3, name: () => '', fetchOnOpen: false,
    fetch: fetch('system', (st) => st.system),
    note: `Get from device reads the whole memory, about ${long}: the ${model} cannot send one page alone. Changes go out at once.`,
    sendParam: (p, v, _d, ctx) => {
      const st = stateOf(ctx), was = st.system?.[0] ?? USER, m = one(ctx, p.kind || 0, p.num, 0, v);
      take(st, decode(m));
      if (p.key === 'y0' && (v === USER) !== (was === USER)) { [st.sections, st.other] = [st.other, ctx.data?.section ?? st.sections]; if (ctx.data?.section) ctx.data.section = Uint8Array.from(st.sections || initSections()); }
      return m;
    },
    sendAll: { label: 'Send', title: 'Send all of these settings (about 3 seconds)', build: settings },
    toSyx: (d, ctx) => [...(keyboard ? [keyboardMsg(ctx, d)] : []), systemMsg(ctx, d)],
    fromSyx: (msgs) => { const t = {}; for (const m of msgs) { const x = decode(m, keyboard); if (x?.kind === 7 || x?.kind === 14) take(t, x); } return t.system ?? null; },
    receive: hear('system'),
  };
  const allSections = (d, ctx) => Array.from({ length: SECTIONS }, (_, s) => sectionMsg(ctx, s, d));
  const section = {
    key: 'section', page: 'Sections', icon: '▤', label: 'Sections', size: SECTIONS * SEC, init: initSections, params: P_SECTION, cols: 3, name: () => '', namesFrom: ['single'], fetchOnOpen: false,
    sections: [{ key: 'channels', label: 'MIDI channels' }, ...Array.from({ length: SECTIONS }, (_, s) => ({ key: `x${s}`, label: `Section ${s + 1}` }))],
    multi: { ...partMulti('MIDI channels', 'channels', SECTIONS, (n) => `x${n}`, (n) => `Section ${n + 1}`), note: 'Each section plays its sound on its own channel. A section set to OFF is silent.' },
    groupInfo: OFFSETS,
    fetch: fetch('section', (st) => st.sections),
    note: `The 32 sections of ${keyboard ? 'play mode PL' : 'the unit'}. Changes are heard and stored at once.`,
    sendParam: (p, v, d, ctx) => {
      stateOf(ctx).sections = Uint8Array.from(d); const m = one(ctx, 1, p.num, p.sec, v);
      if (p.num === 3 && v === 2) for (let s = 0; s < SECTIONS; s++) if (s !== p.sec && d[s * SEC + 3] === 2) { d[s * SEC + 3] = 1; stateOf(ctx).sections[s * SEC + 3] = 1; }
      return m;
    },
    sendAll: { label: 'Send', title: 'Send all 32 sections (about 5 seconds)', build: (d, ctx) => { stateOf(ctx).sections = Uint8Array.from(d); return allSections(d, ctx); } },
    toSyx: allSections,
    fromSyx: (msgs) => { const t = {}; for (const m of msgs) { const x = decode(m, keyboard); if (x?.kind === 8) take(t, x); } return t.sections ?? null; },
    receive: hear('section'), toCommon: TR.sectionsToCommon, fromCommon: TR.sectionsFromCommon,
  };
  const fromFile = (kind) => (msgs) => { for (const m of msgs) { const x = decode(m, keyboard); if (x?.kind === kind) return x.data; } return null; };
  const single = {
    key: 'single', page: 'Single', icon: '◆', label: 'Single', ...stored('single', SINGLE_PARAMS, SINGLE, (_b, i, ctx) => { const st = stateOf(ctx); if (st.sections) st.sections[0] = i; if (ctx.data?.section) ctx.data.section[0] = i; return [one(ctx, 0, 0, 0, USER), one(ctx, 1, 0, 0, i)]; }), cols: 3,
    sections: [{ key: 's1', label: 'Source 1' }, { key: 's2', label: 'Source 2' }], emptySection: () => 'This single has one source.',
    name: (d) => nameAt(d, NAME), nameField: nameBox('single'),
    groupInfo: { 'Filter envelope': { envelope: byKeys('dcf', true) }, 'Amplifier envelope': { envelope: byKeys('dca', false) } },
    note: `Changes are stored at once: the ${model} has no edit buffer. Play puts the single on section 1. The number after a name is its sources: 64 places have two, 64 have one, and Swap places is the way to move a sound from one to the other.`,
    sendParam: (p, _v, d, ctx) => {
      const i = cur.single, m = (n) => one(ctx, 3, n, i, valueFor(d, 0, n), two(d) ? valueFor(d, 1, n) : ONE[n]), on = [d[2], two(d) ? d[SRC + 2] : d[2]];
      if (p.num === 2 || p.num === 15) tracked(d, p.src, p.num);
      if ((p.num === 10 || p.num === 11) && d[p.num]) d[6] = d[SRC + 6] = 0;
      tidySingle(d);
      const more = p.num === 15 ? [m(13)] : p.num !== 2 ? [] : [...(on.includes(1) ? [m(4)] : []), ...(on.includes(0) ? [m(3)] : [])];
      return sendWith('single', [m(p.num), ...more])(d, ctx);
    },
    actions: [{ label: 'Swap places', title: `Exchange this single with another one, as SI/EXCH SINGLES does: the way to give a sound two sources`, run: (api) => swap(api) }],
    toSyx: (d, ctx) => singleMsg(ctx, cur.single, d), fromSyx: fromFile(9),
    toCommon: TR.singleToCommon, fromCommon: TR.singleFromCommon,
  };
  /** The two singles exchange numbers: their places in the table and their names. */
  function swapWith(ctx, a, b) {
    const st = stateOf(ctx), names = [a, b].map((i) => st.single[i].slice(NAME, NAME + 8)), p = Uint8Array.from(st.places); [p[a], p[b]] = [p[b], p[a]];
    replace(st, p); st.single[a].set(names[1], NAME); st.single[b].set(names[0], NAME);
    return [placesMsg(ctx, st.places), nameMsg(ctx, 0, a, st.single[a], NAME), nameMsg(ctx, 0, b, st.single[b], NAME)];
  }
  async function swap(api) {
    const st = stateOf(api.ctx), a = cur.single;
    if (!st.ready) { api.toast('Get from device first: the places of all singles have to be known.', 'warn', 5000); return; }
    const r = await api.form('Swap places', [{ key: 'to', label: `${labelled(api.ctx, 'single', a)} with`, type: 'select', options: Array.from({ length: 128 }, (_, i) => ({ value: String(i), label: `${labelled(api.ctx, 'single', i)} (${sourcesAt(st, i)})` })).filter((o) => o.value !== String(a)), value: a ? '0' : '1' }], 'Swap');
    if (!r) return;
    const b = Number(r.to); api.send(swapWith(api.ctx, a, b));
    for (const i of [a, b]) api.g.setSlotName('single', 0, i, nameAt(st.single[i], NAME));
    api.setData(st.single[a]); api.toast(`Swapped ${LABEL.single(a)} and ${LABEL.single(b)}.`, 'good', 3000);
  }
  const pc = {
    key: 'pc', page: 'Drum sound', icon: '●', label: 'Drum sound', ...stored('pc', PC_PARAMS, PC), cols: 3, name: (d) => nameAt(d, PCV), nameField: nameBox('pc'),
    groupInfo: { 'Filter envelope': { envelope: { times: ['d11', 'd12'], levels: ['d18', 'd19'], start: 0.5 } } },
    note: 'The 128 drum sounds (PC) the kits play. Changes are stored at once, in every kit that uses the sound.',
    sendParam: (p, v, d, ctx) => sendWith('pc', [one(ctx, 4, p.num, cur.pc, v)])(d, ctx),
    toSyx: (d, ctx) => pcMsg(ctx, cur.pc, d), fromSyx: fromFile(10), toCommon: TR.pcToCommon, fromCommon: TR.pcFromCommon,
  };
  const kit = {
    key: 'kit', page: 'Drum kit', icon: '▦', label: 'Drum kit', ...stored('kit', KIT_PARAMS, KIT, (_b, i, ctx) => { const st = stateOf(ctx); if (st.sections) st.sections[9 * SEC] = 128 + i; if (ctx.data?.section) ctx.data.section[9 * SEC] = 128 + i; return [one(ctx, 0, 0, 0, USER), one(ctx, 1, 0, 9, 128 + i)]; }),
    cols: 4, name: () => '', namesFrom: ['pc'],
    note: 'The drum sound each key plays. Changes are stored at once. Play puts the kit on section 10. The names of the kits are fixed.',
    sendParam: (p, v, d, ctx) => sendWith('kit', [[...head(ctx, 5), cur.kit, p.note, v, 0, 0xf7]])(d, ctx),
    toSyx: (d, ctx) => kitMsg(ctx, cur.kit, d), fromSyx: fromFile(11), toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
  };
  const perf = {
    key: 'perf', page: 'Performance', icon: '❖', label: 'Performance', ...stored('perf', P_PERF, PERF, (_b, i, ctx) => [one(ctx, 13, 3, 0, 1), one(ctx, 13, 4, 0, i)]), cols: 3, namesFrom: ['single'],
    name: (d) => nameAt(d, 4 * SEC), nameField: nameBox('perf'), groupInfo: OFFSETS,
    sections: [{ key: 'channels', label: 'MIDI channels' }, ...[0, 1, 2, 3].map((s) => ({ key: `x${s}`, label: `Section ${s + 1}` }))],
    multi: { ...partMulti('MIDI channels', 'channels', 4, (n) => `x${n}`, (n) => `Section ${n + 1}`), note: 'The four sections of the performance. Its sounds are those of the bank chosen on the System page.' },
    note: 'Changes are stored at once and the performance is chosen again, so that they are heard in play mode PF. Play turns that mode on.',
    sendParam: (p, _v, d, ctx) => sendPerf(d, ctx, [p.sec]),
    actions: [{ label: 'Back to PL', title: 'Leave the performances: the 32 sections play again', run: (api) => { api.send(one(api.ctx, 13, 3, 0, 0)); } }],
    toSyx: (d, ctx) => perfMsgs(ctx, cur.perf, d),
    fromSyx: (msgs) => { const t = { perf: [] }; let i = null; for (const m of msgs) { const x = decode(m); if (x && (x.kind === 15 || x.kind === 16) && (i ?? x.i) === x.i) { i = x.i; take(t, x); } } return i === null ? null : t.perf[i]; },
    toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
  };
  const objects = [section, single, ...(keyboard ? [perf] : []), pc, kit, system];

  // ------------------------------------------------ files and dumps
  const text = (x) => ({ 0: `system value ${x.num}`, 1: `section ${x.i + 1}, value ${x.num}`, 2: 'a name', 3: `single ${num(x.i + 1)}, value ${x.num}`, 4: `drum sound ${num(x.i + 1)}, value ${x.num}`, 5: `drum kit DR${x.i + 1}, ${keyName(x.key ?? 0)}`, 6: 'sources of the singles', 7: 'system settings', 8: `section ${x.i + 1}`, 9: `single ${num(x.i + 1)}`, 10: `drum sound ${num(x.i + 1)}`, 11: `drum kit DR${x.i + 1}`, 12: 'places of the singles', 13: x.num === 3 ? 'play mode' : x.num === 4 ? `performance ${perfText(x.v)}` : 'keyboard setting', 14: 'keyboard settings', 15: `performance ${perfText(x.i)}, section ${x.part + 1}`, 16: `performance ${perfText(x.i)}, name` }[x.kind]);
  function libraryItems(msgs) {
    const out = [], group = (key, label, object, m) => { let it = out.find((o) => o.key === key); if (!it) out.push(it = { key, label, name: '', object, msgs: [] }); it.msgs.push(m); return it; };
    msgs.forEach((m, n) => {
      const x = decode(m, keyboard);
      if (!x || !isBlock(x)) { out.push({ key: `m${n}`, label: x ? text(x).replace(/^./, (c) => c.toUpperCase()) : `Message ${n + 1}`, name: '', msgs: [m] }); return; }
      if (x.kind === 9) out.push({ key: `s${n}`, label: `Single ${num(x.i + 1)}`, name: nameAt(x.data, NAME), object: 'single', data: x.data, msgs: [m, ...delayMsg({ deviceId: m[2] }, x.i, x.data)] });
      else if (x.kind === 10) out.push({ key: `d${n}`, label: `Drum sound ${num(x.i + 1)}`, name: nameAt(x.data, PCV), object: 'pc', data: x.data, msgs: [m] });
      else if (x.kind === 11) out.push({ key: `k${n}`, label: `Drum kit DR${x.i + 1}`, name: KIT_NAMES[x.i], object: 'kit', data: x.data, msgs: [m] });
      else if (x.kind === 15 || x.kind === 16) { const it = group(`p${x.i}`, `Performance ${perfText(x.i)}`, 'perf', m); it.data = perf.fromSyx(it.msgs); it.name = nameAt(it.data, 4 * SEC); }
      else if (x.kind === 8) { const it = group('sections', 'Sections', 'section', m); it.data = section.fromSyx(it.msgs); }
      else if (x.kind === 7 || x.kind === 14) { const it = group('system', 'System settings', 'system', m); it.data = system.fromSyx(it.msgs); }
      else out.push({ key: `t${n}`, label: x.kind === 12 ? 'Places of the singles' : 'Sources of the singles', name: '', msgs: [m] });
    });
    return out;
  }
  const BANKS = [['Singles', [12, 9]], ...(keyboard ? [['Performances', [15, 16]]] : []), ['Drum sounds', [10]], ['Drum kits', [11]], ['Sections', [8]], ['System settings', [7, 14]]];
  return {
    coverage: `Edits everything the ${model} takes over MIDI: ${keyboard ? '32 sections, 64 performances' : '32 sections'}, 128 singles, 128 drum sounds, 7 drum kits and the system settings. Every value as the display writes it. Checked with the unit's own OS 1.0 in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
    identity: false, // an identity request is not answered
    unitSetup: [
      { name: 'UNIT RCV EXCL', value: 'ON', where: 'SY pages', need: 'everything this editor reads and sends.', required: true },
      { name: keyboard ? 'UNIT CH' : 'UNIT RCV CH', value: 'the device ID set here, plus 1', where: 'SY pages', need: 'everything this editor reads and sends.', required: true, more: `Device ID 0 is channel 01A.` },
    ],
    minGap: 5, gapAfter,
    deviceIds: ['kawai-k11', 'kawai-gmega'],
    recognise: (raw) => decode(raw, keyboard) !== null,
    isOwn: isK,
    isRequest: (raw) => isK(raw) && raw[3] === 0x01,
    simulate: () => simulator(keyboard),
    describe: (raw) => { if (!isK(raw)) return null; if (raw[3] === 1) return `${model}: ask for everything`; const x = decode(raw); return x ? `${model}: ${text(x)}` : `${model} message`; },
    libraryItems,
    skipOnSend: (raw) => { const x = decode(raw); return x?.kind === 6 ? 'the unit ignores it' : null; },
    sendQuestion: (msgs) => {
      const hit = new Map(); for (const m of msgs) { const x = decode(m, keyboard); if (!x || x.kind === 13) continue; const k = { 9: 'singles', 3: 'singles', 12: 'the places of the singles', 10: 'drum sounds', 4: 'drum sounds', 11: 'drum kits', 5: 'drum kits', 15: 'performances', 16: 'performances', 8: 'sections', 1: 'sections', 7: 'the system settings', 14: 'the system settings', 0: 'the system settings' }[x.kind]; if (k) (hit.get(k) || hit.set(k, new Set()).get(k)).add(x.i); }
      if (!hit.size) return null;
      const all = [...hit].map(([k, n]) => (k.startsWith('the ') ? k : n.size === 1 ? `one of the ${k}` : `${n.size} ${k}`));
      return { title: `Overwrite the ${model}'s memory`, text: `This replaces ${all.join(', ')} in the ${model}. There is no edit buffer: everything is stored.`, ok: 'Replace' };
    },
    // one request brings everything; afterFullDump puts each bank into an entry of its own
    fullDump: [{ label: 'The whole memory', bytes: (ctx) => [one(ctx, 0, 0, 0, USER), request(ctx)], accept: (raw) => isBlock(decode(raw, keyboard)), expect: (got) => { const x = got.length ? decode(got[got.length - 1], keyboard) : null; return !!x && last(x); }, timeout: 5000, seconds }],
    afterFullDump: ({ ctx, g, results }) => {
      const r = results[0]; if (!r?.count) return;
      const all = r.messages.map((m) => [m, decode(m, keyboard)]);
      if (!missing(all.map(([, x]) => x), keyboard) && g?.setObjectData) { const st = stateOf(ctx); keep(st, all.map(([, x]) => x)); show(g, st); }
      results.splice(0, results.length, ...BANKS.map(([label, kinds]) => { const messages = kinds.flatMap((k) => all.filter(([, x]) => x.kind === k).map(([m]) => m)); return { label, count: messages.length, bytes: messages.reduce((n, m) => n + m.length, 0), messages, step: { label, separate: true } }; }));
    },
    requests: [{ label: `The whole memory, about ${long}`, bytes: (ctx) => [one(ctx, 0, 0, 0, USER), request(ctx)] }],
    objects,
    midiNotes: ['Notes, velocity, pitch bend, modulation wheel, hold, pressure; program change chooses the sound of the sections on that channel.'],
    _test: { stateOf, readAll, swapWith, missing, cur, keep, readParam },
  };
}
