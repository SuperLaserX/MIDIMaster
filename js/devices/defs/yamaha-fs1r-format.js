// Yamaha FS1R (OS 1.20): a voice, a performance, a formant sequence and the system settings as editor data, and the messages for them
// (docs/devices/yamaha-fs1r.md).
//   voice:       608 bytes: common 0-111, then eight operators of 62 bytes (voiced part 35, unvoiced part 27)
//   performance: 400 bytes: common 0-79, effects 80-191, then four parts of 52 bytes
//   sequence:    32 bytes, then 50 for each frame (128, 256, 384 or 512 frames); in the editor always room for 512
//   system:      76 bytes
// Values of two bytes are 7 bits each, high first.
import * as D from './yamaha-fs1r-data.js';

export const YAMAHA = 0x43, MODEL = 0x5e;
export const VOICE_SIZE = 608, OPS = 112, OP_SIZE = 62, UNVOICED = 35, PERF_SIZE = 400, PARTS = 192, PART_SIZE = 52, SYSTEM_SIZE = 76, FSEQ_HEAD = 32, FRAME = 50, FSEQ_SIZE = FSEQ_HEAD + 512 * FRAME;
export const VOICE_NAME = 10, PERF_NAME = 12, FSEQ_NAME = 8, CATEGORY = 14;
export const ALGORITHM = 0x2c, FEEDBACK = 0x3d, REVERB = 0xa8, VARIATION = 0xab, INSERTION = 0xaf, FSEQ_PART = 0x15, FSEQ_BANK = 0x16, FSEQ_NO = 0x17, FSEQ_FORMAT = 0x1b;
export const FSEQ_MEMORY = 0x47;
export const op = (o) => OPS + o * OP_SIZE;
export const part = (p) => PARTS + p * PART_SIZE;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const askDump = (ctx, a) => [0xf0, YAMAHA, 0x20 | dev(ctx), MODEL, ...a, 0xf7];
/** One setting; the value always takes two bytes. */
export const change = (ctx, a, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...a, (v >> 7) & 127, v & 127, 0xf7];
export function dumpMsg(ctx, a, data) {
  const n = a[0] >> 1 === 0x30 ? data.length / 2 : data.length; // a sequence counts in pairs
  const body = [n >> 7, n & 127, ...a, ...Array.from(data, (b) => b & 127)];
  return [0xf0, YAMAHA, dev(ctx), MODEL, ...body, -body.reduce((x, y) => x + y, 0) & 127, 0xf7];
}
export const addressOf = {
  system: () => [0, 0, 0], performance: () => [0x10, 0, 0], storedPerformance: (i) => [0x11, 0, i], voice: (p) => [0x40 | p, 0, 0], storedVoice: (i) => [0x51, 0, i], fseq: () => [0x60, 0, 0], storedFseq: (i) => [0x61, 0, i],
};
export const frames = (d) => 128 * ((d[FSEQ_FORMAT] & 3) + 1);
export const fseqBytes = (d) => d.subarray(0, FSEQ_HEAD + frames(d) * FRAME);
/** A dump taken apart: { kind: 'system' | 'performance' | 'voice' | 'fseq', stored, no (memory, or the part of an edited voice), data }; null: another message, a wrong length or checksum. */
export function parseDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0 || raw[3] !== MODEL || raw.at(-1) !== 0xf7 || raw.length < 12) return null;
  const n = raw.length - 11, [h, m, l] = [raw[6], raw[7], raw[8]];
  let sum = 0;
  for (let i = 4; i < raw.length - 1; i++) { if (raw[i] > 127) return null; sum += raw[i]; }
  if (sum & 127 || m) return null;
  const count = raw[4] * 128 + raw[5], data = Uint8Array.from(raw.slice(9, 9 + n)), is = (kind, size, more) => (n === size && count === size ? { kind, stored: false, no: 0, data, ...more } : null);
  if (h === 0 && l === 0) return is('system', SYSTEM_SIZE);
  if (h === 0x10 && l === 0) return is('performance', PERF_SIZE);
  if (h === 0x11) return is('performance', PERF_SIZE, { stored: true, no: l });
  if (h >= 0x40 && h < 0x44 && l === 0) return is('voice', VOICE_SIZE, { no: h & 3 });
  if (h === 0x51) return is('voice', VOICE_SIZE, { stored: true, no: l });
  if ((h !== 0x60 || l) && h !== 0x61) return null;
  if (n !== FSEQ_HEAD + frames(data) * FRAME || (count !== n / 2 && count !== n)) return null;
  const whole = new Uint8Array(FSEQ_SIZE);
  whole.set(data);
  return { kind: 'fseq', stored: h === 0x61, no: l, data: whole };
}
/** A change of one setting: { kind: 'system' | 'performance' | 'voice', no (part), at, value }. */
export function parseChange(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== YAMAHA || (raw[2] & 0xf0) !== 0x10 || raw[3] !== MODEL || raw.length !== 10 || raw.at(-1) !== 0xf7) return null;
  const [h, m, l] = [raw[4], raw[5], raw[6]], value = raw[7] * 128 + raw[8], p = h & 3;
  if (h === 0 && m === 0) return l < SYSTEM_SIZE ? { kind: 'system', no: 0, at: l, value } : null;
  if (h === 0x10) return m * 128 + l < PARTS ? { kind: 'performance', no: 0, at: m * 128 + l, value } : null;
  if ((h & 0x7c) === 0x30) return m === 0 && l < PART_SIZE ? { kind: 'performance', no: 0, at: part(p) + l, value } : null;
  if ((h & 0x7c) === 0x40) return m === 0 && l < OPS ? { kind: 'voice', no: p, at: l, value } : null;
  if ((h & 0x7c) === 0x60) return m < 8 && l < OP_SIZE ? { kind: 'voice', no: p, at: op(m) + l, value } : null;
  return null;
}
/** The address of byte at of a performance, of a voice (played by part p). */
export const perfAddress = (at) => (at < PARTS ? [0x10, at >> 7, at & 127] : [0x30 | Math.floor((at - PARTS) / PART_SIZE), 0, (at - PARTS) % PART_SIZE]);
export const voiceAddress = (at, p = 0) => (at < OPS ? [0x40 | p, 0, at] : [0x60 | p, Math.floor((at - OPS) / OP_SIZE), (at - OPS) % OP_SIZE]);
/** The bytes of a performance that belong to a value of two bytes (its first). */
export const isWide = (at) => (at === 0x18 || at === 0x1a || at === 0x1c || at === 0x1e || (at >= 0x30 && at < 0x40 && !(at & 1)) || (at >= 0x50 && at < 0x62 && !(at & 1)) || (at >= 0x68 && at < REVERB && !(at & 1)));

// ------------------------------------------------------------------ the parts' channels
/** MIDI channels the parts take up together: parts 1 and 2 their whole range (it goes on at 1 after 16), parts 3 and 4 one each. */
export function channelTotal(d) {
  const at = (i, k) => d[part(i) + k], range = (i) => { const c = at(i, 4), m = at(i, 3); return c > 15 ? Number(c === 16) : m > 15 ? 1 : m >= c ? m - c + 1 : m - c + 17; };
  return range(0) + range(1) + Number(at(2, 4) <= 16) + Number(at(3, 4) <= 16);
}
/** OS 1.20 narrows the ranges until 16 channels are enough, but a part 1 or 2 whose Channel Max is off makes it try for ever: the FS1R stops until it
 *  is switched off, each time the performance is loaded. */
export const stopsUnit = (d) => channelTotal(d) > 16 && (d[part(0) + 3] > 15 || d[part(1) + 3] > 15);
/** A performance that may be sent: one that asks for more than 16 channels gets Channel Max off in part 2, then in part 1. */
export function safeChannels(d) {
  const out = Uint8Array.from(d);
  for (const i of [1, 0]) if (channelTotal(out) > 16) out[part(i) + 3] = 127;
  return out;
}
export const perfDump = (ctx, a, d) => dumpMsg(ctx, a, safeChannels(d));

const word = (d, at) => d[at] * 128 + d[at + 1];
export const sendPerf = (ctx, d, at) => change(ctx, perfAddress(at), isWide(at) ? word(d, at) : d[at]);
export const sendVoice = (ctx, d, at, p) => change(ctx, voiceAddress(at, p), d[at]);

// ------------------------------------------------------------------ names
const clean = (s, n) => String(s).replace(/[^\x20-\x7e]/g, ' ').slice(0, n).padEnd(n);
const nameIO = (n) => [(d) => String.fromCharCode(...d.subarray(0, n)).trimEnd(), (d, s) => { d.set([...clean(s, n)].map((c) => c.charCodeAt(0))); return d; }];
export const [voiceName, setVoiceName] = nameIO(VOICE_NAME), [perfName, setPerfName] = nameIO(PERF_NAME), [fseqName, setFseqName] = nameIO(FSEQ_NAME);
export const nameChanges = (n, address) => (d, ctx, before) => Array.from({ length: n }, (_, i) => i).filter((i) => d[i] !== before?.[i]).map((i) => change(ctx, address(i), d[i]));

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const around = (bias, n = bias) => ({ bias, min: -n, max: n, format: plus });
const SIGNED = { bias: 64, min: -64, max: 63, format: plus }, SENS = around(7), FIFTY = around(50), SHIFT = { ...around(24), help: 'Semitones.' };
const AMOUNT = { min: 0, max: 127 }, V99 = { min: 0, max: 99 }, V7 = { min: 0, max: 7 }, NOTE = { options: range(0, 127, noteName) }, SWITCH = { options: list(['off', 'on']), control: 'switch' };
const bits = (shift, n, more) => ({ shift, bits: n, ...more });
const p = (key, label, group, offset, more = {}) => ({ key, label, group, offset, size: 1, ...more });
const two = (at) => ({ size: 2, get: (d) => word(d, at), set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } });
const inSection = (section, params) => params.map((x) => ({ ...x, section }));
const PAN = { min: 1, max: 127, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`) }, PART_PAN = { ...PAN, min: 0, format: (v) => (v ? PAN.format(v) : 'random') };
const CATEGORIES = { options: list(D.CATEGORIES), control: 'list' }, WAVES = { options: list(['triangle', 'saw down', 'saw up', 'square', 'sine', 'sample & hold']) };

// ---- voice
/** Hz of a fixed frequency: coarse 0-21 (an octave each), fine 0-127. */
export const fixedHz = (coarse, fine) => (coarse ? 880.5 * 2 ** (coarse - 17 + fine / 128) : 0);
export const ratio = (coarse, fine) => (coarse || 0.5) * (1 + fine / 100);
const cut = (x, n) => (Math.floor(x * 10 ** n + 1e-6) / 10 ** n).toFixed(n), digits = (x) => cut(x, x >= 1000 ? 0 : x >= 100 ? 1 : x >= 10 ? 2 : 3); // cut, not rounded, as the display has it
export const FORMS = ['sine', 'all 1', 'all 2', 'odd 1', 'odd 2', 'res 1', 'res 2', 'formant'];
const OP_BITS = (o) => (o < 7 ? [1, o] : [0, 0]); // operators 1-7 in the second byte, 8 in the first
const CONTROL_TO = Array.from({ length: 64 }, (_, v) => [v, `${['off', 'level', 'frequency', 'width'][v >> 4]}${v >> 4 ? `, ${v & 8 ? 'unvoiced' : 'voiced'} ${(v & 7) + 1}` : ''}`]).filter(([v]) => v === 0 || v > 15);
/** A destination: operator and unvoiced bits stay when it is off. */
const target = (at) => ({ options: CONTROL_TO, control: 'list', get: (d) => (d[at] & 0x30 ? d[at] : 0), set: (d, v) => { d[at] = v; } });

const COMMON = inSection('voice', [
  p('cat', 'Category', 'Voice', CATEGORY, CATEGORIES),
  p('alg', 'Algorithm', 'Voice', ALGORITHM, { options: range(0, 87, (v) => String(v + 1)), control: 'list' }), p('fb', 'Feedback', 'Voice', FEEDBACK, V7), p('shift', 'Note Shift', 'Voice', 0x1e, SHIFT),
  p('l1w', 'Wave', 'LFO 1', 0x10, WAVES), p('l1s', 'Speed', 'LFO 1', 0x11, V99), p('l1d', 'Delay', 'LFO 1', 0x12, V99), p('l1k', 'Key Sync', 'LFO 1', 0x13, SWITCH),
  p('l1p', 'Pitch Mod', 'LFO 1', 0x15, V99), p('l1a', 'Amp Mod', 'LFO 1', 0x16, V99), p('l1f', 'Freq Mod', 'LFO 1', 0x17, V99), p('l1c', 'Filter Mod', 'LFO 1', 0x59, V99),
  p('l2w', 'Wave', 'LFO 2', 0x18, WAVES), p('l2s', 'Speed', 'LFO 2', 0x19, AMOUNT), p('l2p', 'Phase', 'LFO 2', 0x1c, { options: list(['0', '90', '180', '270']) }), p('l2k', 'Key Sync', 'LFO 2', 0x1d, SWITCH), p('l2c', 'Filter Mod', 'LFO 2', 0x5a, V99),
  ...[[0x1f, 0], [0x20, 1], [0x21, 2], [0x3e, 3], [0x22, 4]].map(([at, i]) => p(`pl${i}`, `Level ${i}`, 'Pitch EG', at, FIFTY)), ...[1, 2, 3, 4].map((i) => p(`pt${i}`, `Time ${i}`, 'Pitch EG', 0x22 + i, V99)),
  p('pr', 'Range', 'Pitch EG', 0x3b, { options: list(['8 octaves', '2 octaves', '1 octave', '1/2 octave']) }), p('ps', 'Time Scaling', 'Pitch EG', 0x3c, V7), p('pv', 'Velocity', 'Pitch EG', 0x27, V7),
]);
const FILTER = inSection('filter', [
  p('ft', 'Type', 'Filter', 0x54, { options: list(['low pass 24 dB', 'low pass 18 dB', 'low pass 12 dB', 'high pass', 'band pass', 'band elimination']) }), p('fc', 'Cutoff', 'Filter', 0x57, AMOUNT), p('fr', 'Resonance', 'Filter', 0x55, { bias: 16, min: -16, max: 100, format: plus }),
  p('fg', 'Input Gain', 'Filter', 0x5d, { ...around(12), format: (v) => `${plus(v)} dB` }), p('fk', 'Freq Scaling', 'Filter', 0x5b, SIGNED), p('fb0', 'Scaling BP', 'Filter', 0x5c, NOTE), p('frv', 'Resonance Vel', 'Filter', 0x56, SENS),
  p('fd', 'Depth', 'Filter EG', 0x64, SIGNED), p('fdv', 'Depth Vel', 'Filter EG', 0x58, SENS), p('fav', 'Attack Time Vel', 'Filter EG', 0x6e, bits(3, 3, V7)), p('fts', 'Time Scaling', 'Filter EG', 0x6e, bits(0, 3, V7)),
  ...[[0x66, 1], [0x67, 2], [0x68, 3], [0x65, 4]].map(([at, i]) => p(`fl${i}`, `Level ${i}`, 'Filter EG', at, FIFTY)), ...[1, 2, 3, 4].map((i) => p(`ft${i}`, `Time ${i}`, 'Filter EG', 0x68 + i, V99)),
]);
const CONTROL = inSection('control', [['fo', 'Formant control', 0x40], ['fm', 'FM control', 0x4a]].flatMap(([k, group, at]) => [0, 1, 2, 3, 4].flatMap((i) => [
  p(`${k}${i}t`, `Destination ${i + 1}`, group, at + i, target(at + i)), p(`${k}${i}d`, `Depth ${i + 1}`, group, at + 5 + i, SIGNED),
])));

const isFixed = (d, at) => !!(d[at + 5] & 0x40), form = (d, at) => d[at + 4] & 7, normal = (d, at) => !(d[at + 0x24] & 0x60);
const when = (test, more = {}) => (d) => ({ hidden: !test(d), ...more });
/** A formant has a fixed frequency; an operator that stops being one goes back to a ratio, and its unvoiced partner cannot follow a formant (as the unit does it). */
function setForm(d, at, v) {
  const was = form(d, at);
  d[at + 4] = (d[at + 4] & 0x78) | v;
  if (v === 7) { d[at + 5] |= 0x40; d[at + 1] = Math.min(21, d[at + 1]); } else if (was === 7) { d[at + 5] &= 0x3f; d[at + 2] = Math.min(99, d[at + 2]); if ((d[at + 0x24] & 0x60) === 0x40) d[at + 0x24] = (d[at + 0x24] & 31) | 0x20; }
}
function operator(o) {
  const at = op(o), g = `Voiced operator ${o + 1}`, n = `Unvoiced operator ${o + 1}`, k = (x) => `o${o + 1}${x}`, [byte, bit] = OP_BITS(o), q = (key, label, group, off, more) => p(k(key), label, group, at + off, more);
  const levels = (key, group, off) => [1, 2, 3, 4].map((i) => q(`${key}${i}`, `Level ${i}`, group, off + i - 1, V99)), times = (key, group, off) => [1, 2, 3, 4].map((i) => q(`${key}${i}`, `Time ${i}`, group, off + i - 1, V99));
  const fixed = (d) => isFixed(d, at), rat = (d) => !isFixed(d, at), frmt = (d) => form(d, at) === 7;
  return inSection(`op${o + 1}`, [
    q('fo', 'Form', g, 4, { options: list(FORMS), relayout: true, get: (d) => form(d, at), set: (d, v) => setForm(d, at, v), help: 'The spectrum. all, odd: harmonics of a pulse; res: with a resonance; formant: a band of its own at the operator\'s frequency.' }),
    q('fx', 'Freq Mode', g, 5, { get: (d) => (d[at + 5] >> 6) & 1, set: (d, v) => { d[at + 5] = (d[at + 5] & 0x3f) | (v << 6); if (v) d[at + 1] = Math.min(21, d[at + 1]); else d[at + 2] = Math.min(99, d[at + 2]); }, options: list(['ratio', 'fixed']), relayout: true, dynamic: when((d) => !frmt(d)) }),
    q('co', 'Coarse', g, 1, { min: 0, max: 31, dynamic: (d) => (fixed(d) ? { max: 21, format: (v) => `${digits(fixedHz(v, d[at + 2]))} Hz` } : { max: 31, format: (v) => digits(ratio(v, d[at + 2])) }) }),
    q('fi', 'Fine', g, 2, { min: 0, max: 127, dynamic: (d) => (fixed(d) ? { max: 127, format: (v) => `${digits(fixedHz(d[at + 1], v))} Hz` } : { max: 99, format: (v) => digits(ratio(d[at + 1], v)) }) }),
    q('de', 'Detune', g, 7, around(15)), q('tr', 'Transpose', g, 0, bits(0, 6, { ...SHIFT, dynamic: when(rat) })), q('fs', 'Freq Scaling', g, 3, { ...V99, dynamic: when(fixed) }),
    q('bw', 'Band Width', g, 6, { ...V99, dynamic: (d) => ({ hidden: form(d, at) < 5, label: form(d, at) === 7 ? 'Band Width' : 'Resonance' }) }), q('sk', 'Skirt', g, 5, bits(3, 3, { ...V7, dynamic: when((d) => form(d, at) > 0) })),
    q('ks', 'Key Sync', g, 0, bits(6, 1, { ...SWITCH, dynamic: when((d) => !frmt(d)) })),
    q('ol', 'Output Level', g, 0x16, V99), p(k('oa'), 'Attenuation', g, 0x2d + o, { min: 0, max: 15, format: (v) => (v ? `-${(v * 1.5).toFixed(1)} dB` : '0 dB') }),
    p(k('sw'), 'Fseq', g, 0x28 + byte, bits(bit, 1, { ...SWITCH, relayout: true, help: 'The formant sequence moves this operator.' })), q('ft', 'Fseq Track', g, 5, bits(0, 3, { options: range(0, 7, (v) => String(v + 1)), dynamic: when((d) => (d[0x28 + byte] >> bit) & 1) })),
    q('ho', 'Hold', `${g} EG`, 0x14, V99), ...times('et', `${g} EG`, 0x10), ...levels('el', `${g} EG`, 0x0c), q('es', 'Time Scaling', `${g} EG`, 0x15, V7),
    q('bp', 'Break Point', `${g} level scaling`, 0x17, { options: range(0, 99, (v) => noteName(v + 21)), control: 'list' }), q('ld', 'Left Depth', `${g} level scaling`, 0x18, V99), q('lc', 'Left Curve', `${g} level scaling`, 0x1a, { options: list(['-lin', '-exp', '+exp', '+lin']) }),
    q('rd', 'Right Depth', `${g} level scaling`, 0x19, V99), q('rc', 'Right Curve', `${g} level scaling`, 0x1b, { options: list(['-lin', '-exp', '+exp', '+lin']) }),
    q('qi', 'Initial Level', `${g} frequency EG`, 8, FIFTY), q('qa', 'Attack Level', `${g} frequency EG`, 9, FIFTY), q('qt', 'Attack Time', `${g} frequency EG`, 10, V99), q('qd', 'Decay Time', `${g} frequency EG`, 11, V99),
    q('av', 'Amp Velocity', `${g} sensitivity`, 0x21, bits(0, 4, SENS)), q('ab', 'Amp EG Bias', `${g} sensitivity`, 0x22, SENS), q('am', 'Amp Mod', `${g} sensitivity`, 0x21, bits(4, 3, V7)), q('pm', 'Pitch Mod', `${g} sensitivity`, 0x1f, bits(0, 3, { ...V7, dynamic: when((d) => rat(d) || frmt(d)) })),
    q('fv', 'Freq Velocity', `${g} sensitivity`, 0x20, bits(0, 4, { ...SENS, dynamic: when(fixed) })), q('fq', 'Freq Bias', `${g} sensitivity`, 0x1f, bits(3, 4, { ...SENS, dynamic: when(fixed) })), q('fm', 'Freq Mod', `${g} sensitivity`, 0x20, bits(4, 3, { ...V7, dynamic: when(fixed) })),
    q('wb', 'Width Bias', `${g} sensitivity`, 4, bits(3, 4, { ...SENS, dynamic: when(frmt) })),
    ...unvoiced(o, at, n, q, levels, times, k),
  ]);
}
function unvoiced(o, at, n, q, levels, times, k) {
  const [byte, bit] = OP_BITS(o), own = (d) => normal(d, at), hz = (c, f) => `${digits(fixedHz(c, f))} Hz`;
  return [
    q('nm', 'Freq Mode', n, 0x24, bits(5, 2, { options: list(['normal', 'link F0', 'link FF']), relayout: true, dynamic: (d) => ({ options: list(['normal', 'link F0', ...(form(d, at) === 7 ? ['link FF'] : [])]) }), help: 'link F0, link FF: the frequency follows the voiced operator (its fundamental, its formant).' })),
    q('nc', 'Coarse', n, 0x24, bits(0, 5, { min: 0, max: 21, dynamic: (d) => ({ hidden: !own(d), format: (v) => hz(v, d[at + 0x25]) }) })), q('nf', 'Fine', n, 0x25, { min: 0, max: 127, dynamic: (d) => ({ hidden: !own(d), format: (v) => hz(d[at + 0x24] & 31, v) }) }),
    q('ns', 'Freq Scaling', n, 0x26, { ...V99, dynamic: when(own) }), q('nt', 'Transpose', n, 0x23, SHIFT), q('nw', 'Band Width', n, 0x27, V99), q('nr', 'Resonance', n, 0x29, bits(3, 3, V7)), q('nk', 'Skirt', n, 0x29, bits(0, 3, V7)),
    q('nl', 'Output Level', n, 0x2e, V99), q('nv', 'Level Scaling', n, 0x2f, SENS), p(k('ns0'), 'Fseq', n, 0x2a + byte, bits(bit, 1, { ...SWITCH, help: 'The formant sequence moves this operator.' })),
    q('nh', 'Hold', `${n} EG`, 0x38, V99), ...times('mt', `${n} EG`, 0x34), ...levels('ml', `${n} EG`, 0x30), q('ms', 'Time Scaling', `${n} EG`, 0x39, V7),
    q('ni', 'Initial Level', `${n} frequency EG`, 0x2a, FIFTY), q('na', 'Attack Level', `${n} frequency EG`, 0x2b, FIFTY), q('nx', 'Attack Time', `${n} frequency EG`, 0x2c, V99), q('ny', 'Decay Time', `${n} frequency EG`, 0x2d, V99),
    q('mv', 'Amp Velocity', `${n} sensitivity`, 0x3c, bits(0, 4, SENS)), q('mb', 'Amp EG Bias', `${n} sensitivity`, 0x3d, SENS), q('mm', 'Amp Mod', `${n} sensitivity`, 0x3c, bits(4, 3, V7)),
    q('mf', 'Freq Velocity', `${n} sensitivity`, 0x3b, bits(0, 4, { ...SENS, dynamic: when(own) })), q('mq', 'Freq Bias', `${n} sensitivity`, 0x3a, { ...SENS, dynamic: when(own) }), q('mo', 'Freq Mod', `${n} sensitivity`, 0x3b, bits(4, 3, { ...V7, dynamic: when(own) })),
    q('mw', 'Width Bias', `${n} sensitivity`, 0x28, SENS),
  ];
}
export const VOICE_PARAMS = [...COMMON, ...FILTER, ...CONTROL, ...Array.from({ length: 8 }, (_, o) => operator(o)).flat()];
export const VOICE_SECTIONS = [{ key: 'voice', label: 'Voice' }, { key: 'filter', label: 'Filter' }, { key: 'control', label: 'Formant / FM control' }, ...Array.from({ length: 8 }, (_, o) => ({ key: `op${o + 1}`, label: `OP${o + 1}` }))];
/** One operator, plain sine at the note's pitch. */
export function voiceInit() {
  const d = new Uint8Array(VOICE_SIZE);
  d.set(D.DX_COMMON);
  setVoiceName(d, 'Init');
  d[ALGORITHM] = 0; d[FEEDBACK] = 0; d.fill(0, 0x2d, 0x35);
  for (let o = 0; o < 8; o++) { d.set(D.DX_SILENT, op(o)); d.set(D.DX_UNVOICED.slice(27 * o, 27 * o + 27), op(o) + UNVOICED); d[op(o) + 5] = o; }
  d[op(0) + 0x16] = 99;
  return d;
}
const byteAt = (ps) => { const m = new Map(); for (const x of ps) for (let i = 0; i < x.size; i++) if (!m.has(x.offset + i)) m.set(x.offset + i, x); return m; };

// ---- performance
/** The settings of an effect: what they are follows its type. */
function effect(prefix, group, typeAt, types) {
  const places = [...new Set(types.flatMap(([, s]) => s.map(([, at]) => at)))].sort((a, b) => a - b), by = types.map(([, s]) => new Map(s.map((x) => [x[1], x])));
  return [
    p(`${prefix}type`, 'Type', group, typeAt, { options: list(types.map((t) => (t[0] === 'No Effect' || t[0] === 'Thru' ? 'off' : t[0]))), relayout: true, control: 'list' }),
    ...places.map((at) => p(`${prefix}${at.toString(16)}`, `${group} setting ${places.indexOf(at) + 1}`, group, at, { ...(isWide(at) ? two(at) : {}), min: 0, max: isWide(at) ? 16383 : 127, dynamic: (d) => {
      const s = by[d[typeAt]]?.get(at);
      return s ? { label: s[0], ...kindView(s[2]) } : { hidden: true };
    } })),
  ];
}
function kindView(k) {
  const [min, max, f] = D.KINDS[k];
  if (Array.isArray(f)) return max - min < 12 ? { options: list(f, min), min, max } : { min, max, format: (v) => f[v - min] ?? String(v) };
  return { min, max, format: f === '64' ? (v) => plus(v - 64) : f === '.1' ? (v) => (v / 10).toFixed(1) : f === 'ms' ? (v) => `${(v / 10).toFixed(1)} ms` : (v) => String(v + f) };
}
/** Middle values for the settings of an effect type (the unit loads its own when a type is chosen, and the page reads them). */
export function effectStart(d, typeAt) {
  const types = typeAt === REVERB ? D.REVERBS : typeAt === VARIATION ? D.VARIATIONS : D.INSERTIONS;
  const [from, to] = typeAt === REVERB ? [0x50, 0x68] : typeAt === VARIATION ? [0x68, 0x88] : [0x88, 0xa8];
  d.fill(0, from, to);
  for (const [, at, k] of types[d[typeAt]]?.[1] ?? []) {
    const [min, max, f] = D.KINDS[k], v = f === 'ms' ? 2500 : f === '64' ? 64 : Math.round((min + max) / 2);
    if (isWide(at)) { d[at] = v >> 7; d[at + 1] = v & 127; } else d[at] = v;
  }
}
export const SOURCES = [['KN1', 0x31, 0], ['KN2', 0x31, 1], ['KN3', 0x31, 2], ['KN4', 0x31, 3], ['MC1', 0x31, 4], ['MC2', 0x31, 5], ['MC3', 0x30, 4], ['MC4', 0x30, 6], ['FC', 0x30, 2], ['BC', 0x30, 3], ['MW', 0x30, 5], ['CAT', 0x30, 0], ['PAT', 0x30, 1], ['PB', 0x31, 6]];
const SOURCE_NAMES = { KN1: 'Knob 1', KN2: 'Knob 2', KN3: 'Knob 3', KN4: 'Knob 4', MC1: 'MIDI controller 1', MC2: 'MIDI controller 2', MC3: 'MIDI controller 3', MC4: 'MIDI controller 4', FC: 'Foot controller', BC: 'Breath controller', MW: 'Modulation wheel', CAT: 'Channel aftertouch', PAT: 'Poly aftertouch', PB: 'Pitch bend' };
const eq = (label, at, min, max, format) => p(`eq${at.toString(16)}`, label, 'Equalizer', at, { min, max, format });
const LOW = D.KINDS.find((k) => k[0] === 4 && k[1] === 40)[2], MID = D.KINDS.find((k) => k[0] === 14 && k[1] === 54)[2], HIGH = D.KINDS.find((k) => k[0] === 28 && k[1] === 58)[2];
const dB = (v) => `${plus(v - 64)} dB`, tenth = (v) => (v / 10).toFixed(1), SHAPE = { options: list(['shelving', 'peaking']) };
const SPEEDS = ['MIDI 1/4', 'MIDI 1/2', 'MIDI', 'MIDI 2/1', 'MIDI 4/1'];
export const pick = (i) => String(i + 1).padStart(3, '0');
/** The numbers of a bank with their names: presets by the unit's own list, the internal ones as far as they were read. */
const named = (names, map) => Array.from({ length: names ? names.length : 128 }, (_, i) => { const n = names ? names[i] : map?.get?.(`0:${i}`); return [i, n ? `${pick(i)} ${String(n).trim()}` : pick(i)]; });
const letter = (i) => `Preset ${String.fromCharCode(65 + i)}`;
export const VOICE_BANKS = ['off', 'Internal', ...D.VOICE_NAMES.map((_, i) => letter(i))], PERF_BANKS = ['Internal', ...D.PERFORMANCE_NAMES.map((_, i) => letter(i))];
const CHANNEL = [...range(0, 15, (v) => String(v + 1)), [16, 'performance'], [127, 'off']], CHANNEL_MAX = [...range(0, 15, (v) => String(v + 1)), [127, 'off']];

function partParams(i) {
  const at = part(i), k = (x) => `p${i + 1}${x}`, q = (key, label, group, off, more = AMOUNT) => p(k(key), label, group, at + off, more);
  return inSection(`part${i + 1}`, [
    q('ba', 'Voice Bank', 'Part', 1, { options: list(VOICE_BANKS), relayout: true }), q('pr', 'Voice', 'Part', 2, { options: named(null), control: 'list', dynamic: (d, ctx) => (d[at + 1] ? { options: named(D.VOICE_NAMES[d[at + 1] - 2], ctx?.names?.voice) } : { hidden: true }) }),
    q('ch', 'Channel', 'Part', 4, { options: CHANNEL, help: 'performance: the performance\'s own channel.' }), q('cm', 'Channel Max', 'Part', 3, { options: CHANNEL_MAX, help: 'The part receives from Channel up to this one; off: only Channel.' }),
    q('vo', 'Volume', 'Part', 0x0b), q('pa', 'Pan', 'Part', 0x0e, PART_PAN), q('ps', 'Pan Scaling', 'Part', 0x28, FIFTY), q('pm', 'Pan Mod', 'Part', 0x29, V99),
    q('mp', 'Mono/Poly', 'Part', 5, { options: list(['mono', 'poly']) }), q('py', 'Priority', 'Part', 6, { options: list(['last', 'top', 'bottom', 'first']) }), q('rn', 'Reserved Notes', 'Part', 0, { min: 0, max: 16, dynamic: (d) => ({ max: 16 - [0, 1, 2, 3].reduce((n, x) => n + (x === i ? 0 : d[part(x)]), 0) }), relayout: true, help: 'The four parts together: 16 at most.' }),
    q('iw', 'Insertion', 'Sends', 0x14, { ...SWITCH, help: 'on: through the insertion effect. off: straight to the outputs, by Dry Level.', relayout: true }), q('dr', 'Dry Level', 'Sends', 0x11, { ...AMOUNT, dynamic: when((d) => !d[at + 0x14]) }), q('vs', 'Variation Send', 'Sends', 0x12, { ...AMOUNT, dynamic: when((d) => !d[at + 0x14]) }), q('rs', 'Reverb Send', 'Sends', 0x13, { ...AMOUNT, dynamic: when((d) => !d[at + 0x14]) }),
    q('fo', 'Formant', 'Tone', 0x1d, SIGNED), q('fm', 'FM', 'Tone', 0x1e, SIGNED), q('vn', 'V/N Balance', 'Tone', 0x0a, { ...SIGNED, help: 'Voiced or unvoiced operators louder.' }),
    q('fw', 'Filter', 'Tone', 7, SWITCH), q('fc', 'Filter Freq', 'Tone', 0x18, SIGNED), q('fr', 'Filter Reso', 'Tone', 0x19, SIGNED), q('fd', 'Filter EG Depth', 'Tone', 0x1f, SIGNED),
    q('l1', 'LFO1 Speed', 'Tone', 0x15, SIGNED), q('lp', 'LFO1 Pitch Mod', 'Tone', 0x16, SIGNED), q('ld', 'LFO1 Delay', 'Tone', 0x17, SIGNED), q('l2', 'LFO2 Speed', 'Tone', 0x2e, SIGNED), q('lf', 'LFO2 Filter Mod', 'Tone', 0x2f, SIGNED),
    q('at', 'Attack', 'EG', 0x1a, SIGNED), q('de', 'Decay', 'EG', 0x1b, SIGNED), q('re', 'Release', 'EG', 0x1c, SIGNED), q('p1', 'Pitch EG Init Level', 'EG', 0x20, SIGNED), q('p2', 'Pitch EG Attack Time', 'EG', 0x21, SIGNED), q('p3', 'Pitch EG Release Level', 'EG', 0x22, SIGNED), q('p4', 'Pitch EG Release Time', 'EG', 0x23, SIGNED),
    q('no', 'Note Shift', 'Pitch', 8, SHIFT), q('dt', 'Detune', 'Pitch', 9, SIGNED), q('bh', 'Bend Up', 'Pitch', 0x26, { ...SIGNED, min: -48, max: 24, help: 'Semitones.' }), q('bl', 'Bend Down', 'Pitch', 0x27, { ...SIGNED, min: -48, max: 24, help: 'Semitones.' }),
    q('po', 'Portamento', 'Pitch', 0x24, bits(0, 1, { ...SWITCH, relayout: true })), q('pd', 'Portamento Mode', 'Pitch', 0x24, bits(1, 1, { options: list(['fingered', 'full']), dynamic: when((d) => d[at + 0x24] & 1) })), q('pt', 'Portamento Time', 'Pitch', 0x25),
    q('nl', 'Lowest Note', 'Range', 0x0f, NOTE), q('nh', 'Highest Note', 'Range', 0x10, NOTE), q('v1', 'Lowest Velocity', 'Range', 0x2a, { min: 1, max: 127 }), q('v2', 'Highest Velocity', 'Range', 0x2b, { min: 1, max: 127 }),
    q('vd', 'Velocity Depth', 'Range', 0x0c), q('vf', 'Velocity Offset', 'Range', 0x0d), q('xl', 'Expression Low Limit', 'Range', 0x2c), q('su', 'Sustain', 'Range', 0x2d, { ...SWITCH, help: 'The part follows the sustain pedal.' }),
  ]);
}
export const PERF_PARAMS = [
  ...inSection('perf', [
    p('cat', 'Category', 'Performance', CATEGORY, CATEGORIES), p('vol', 'Volume', 'Performance', 0x10, AMOUNT), p('pan', 'Pan', 'Performance', 0x11, PAN), p('ns', 'Note Shift', 'Performance', 0x12, SHIFT), p('io', 'Individual Out', 'Performance', 0x14, { options: list(['off', 'before insertion', 'after insertion']) }),
  ]),
  ...inSection('fseq', [
    p('qp', 'Part', 'Formant sequence', FSEQ_PART, { options: list(['off', 'Part 1', 'Part 2', 'Part 3', 'Part 4']), help: 'The part the sequence plays. It moves the operators whose Fseq is on in that part\'s voice.' }),
    p('qb', 'Bank', 'Formant sequence', FSEQ_BANK, { options: list(['Internal', 'Preset']), relayout: true }), p('qn', 'Sequence', 'Formant sequence', FSEQ_NO, { options: named(D.FSEQ_NAMES), control: 'list', dynamic: (d, ctx) => ({ options: d[FSEQ_BANK] ? named(D.FSEQ_NAMES) : named(null, ctx?.names?.fseq).slice(0, 6) }) }),
    p('qm', 'Mode', 'Formant sequence', 0x21, { options: list(['scratch', 'fseq'], 1), help: 'scratch: it stands still and the control destination FseqScratch moves through it.' }),
    p('qs', 'Speed', 'Formant sequence', 0x18, { ...two(0x18), min: 0, max: 5000, get: (d) => { const v = word(d, 0x18); return v > 4 && v < 100 ? 100 : v; }, set: (d, v) => { const x = v > 4 && v < 100 ? 100 : v; d[0x18] = x >> 7; d[0x19] = x & 127; }, format: (v) => SPEEDS[v] ?? `${(v / 10).toFixed(1)} %`, control: 'number', help: '0-4 follow the MIDI clock; 100-5000 are 10.0 to 500.0 %.' }),
    p('qv', 'Speed Velocity', 'Formant sequence', 0x22, V7), p('qi', 'Pitch', 'Formant sequence', 0x23, { options: list(['fseq', 'fixed']), help: 'fseq: the sequence brings its own melody.' }), p('qt', 'Key On Trigger', 'Formant sequence', 0x24, { options: list(['first', 'all']) }),
    p('ql', 'Level Velocity', 'Formant sequence', 0x27, SIGNED), p('qd', 'Start Delay', 'Formant sequence', 0x26, V99),
    ...[['qo', 'Start Offset', 0x1a], ['q1', 'Loop Start', 0x1c], ['q2', 'Loop End', 0x1e]].map(([k, l, at]) => p(k, l, 'Formant sequence', at, { ...two(at), min: 0, max: 511, control: 'number' })), p('qx', 'Loop Mode', 'Formant sequence', 0x20, { options: list(['one way', 'round']) }),
  ]),
  ...inSection('control', Array.from({ length: 8 }, (_, i) => [
    p(`c${i}t`, 'Destination', `Control ${i + 1}`, 0x40 + i, { options: list(D.DESTINATIONS), control: 'list', help: 'I: a setting of the insertion effect.' }), p(`c${i}d`, 'Depth', `Control ${i + 1}`, 0x48 + i, SIGNED),
    ...[0, 1, 2, 3].map((x) => p(`c${i}p${x + 1}`, `Part ${x + 1}`, `Control ${i + 1}`, 0x28 + i, bits(x, 1, SWITCH))), ...SOURCES.map(([n, at, b]) => p(`c${i}${n}`, n, `Control ${i + 1}`, at + 2 * i, bits(b, 1, { ...SWITCH, help: `${SOURCE_NAMES[n]}.` }))),
  ]).flat()),
  ...inSection('fx', [
    ...effect('r', 'Reverb', REVERB, D.REVERBS), p('rpan', 'Pan', 'Reverb', 0xa9, PAN), p('rret', 'Return', 'Reverb', 0xaa, AMOUNT),
    ...effect('v', 'Variation', VARIATION, D.VARIATIONS), p('vpan', 'Pan', 'Variation', 0xac, PAN), p('vret', 'Return', 'Variation', 0xad, AMOUNT), p('vrev', 'Send to Reverb', 'Variation', 0xae, AMOUNT),
    ...effect('i', 'Insertion', INSERTION, D.INSERTIONS), p('ipan', 'Pan', 'Insertion', 0xb0, PAN), p('irev', 'Send to Reverb', 'Insertion', 0xb1, AMOUNT), p('ivar', 'Send to Variation', 'Insertion', 0xb2, AMOUNT), p('ilev', 'Level', 'Insertion', 0xb3, AMOUNT),
    eq('Low Gain', 0xb4, 52, 76, dB), eq('Low Freq', 0xb5, 4, 40, (v) => LOW[v - 4]), eq('Low Q', 0xb6, 1, 120, tenth), p('eqb7', 'Low Shape', 'Equalizer', 0xb7, SHAPE), eq('Mid Gain', 0xb8, 52, 76, dB), eq('Mid Freq', 0xb9, 14, 54, (v) => MID[v - 14]), eq('Mid Q', 0xba, 1, 120, tenth),
    eq('High Gain', 0xbb, 52, 76, dB), eq('High Freq', 0xbc, 28, 58, (v) => HIGH[v - 28]), eq('High Q', 0xbd, 1, 120, tenth), p('eqbe', 'High Shape', 'Equalizer', 0xbe, SHAPE),
  ]),
  ...[0, 1, 2, 3].flatMap(partParams),
];
export const PERF_SECTIONS = [{ key: 'perf', label: 'Performance' }, ...[1, 2, 3, 4].map((i) => ({ key: `part${i}`, label: `Part ${i}` })), { key: 'fx', label: 'Effects' }, { key: 'control', label: 'Control' }, { key: 'fseq', label: 'Fseq' }];
export function performanceInit() {
  const d = new Uint8Array(PERF_SIZE), put = (at, bytes) => bytes.forEach((b, i) => { d[at + i] = b; });
  setPerfName(d, 'Init');
  put(0x10, [100, 64, 24, 0, 0, 0, 1, 0, 7, 104, 0, 0, 0, 0, 0, 127, 0, 2, 0, 0, 0, 0, 0, 64]);
  for (let i = 0; i < 8; i++) { d[0x28 + i] = 15; d[0x48 + i] = 64; }
  d[REVERB] = 1; d[VARIATION] = 0; d[INSERTION] = 0;
  [REVERB, VARIATION, INSERTION].forEach((t) => effectStart(d, t));
  put(0xa9, [64, 64]); put(0xac, [64, 64, 0]); put(0xb0, [64, 0, 0, 127, 64, 12, 7, 0, 64, 34, 7, 64, 46, 7, 0]);
  for (let i = 0; i < 4; i++) {
    const at = part(i);
    d.fill(64, at, at + PART_SIZE);
    put(at, [4, i ? 0 : 1, 0, 127, 16, 1, 0, 1, 24, 64, 64, 100, 64, 64, 64, 0, 127, 127, 0, 0, 0]);
    put(at + 0x24, [0, 0, 66, 62, 50, 0, 1, 127, 0, 1, 64, 64, 0, 0, 0, 0]);
  }
  return d;
}

// ---- system
const controller = (v) => `${v}${D.CONTROLLERS[v] ? ` ${D.CONTROLLERS[v]}` : ''}`;
const CC = { options: range(1, 95, controller).filter(([v]) => v !== 32), control: 'list' };
export const SYSTEM_PARAMS = [
  p('tune', 'Tune', 'Master', 0, { ...SIGNED, format: (v) => `${plus(v)} (${D.TUNE[v + 64]} Hz)` }), p('shift', 'Note Shift', 'Master', 6, SIGNED), p('vc', 'Velocity Curve', 'Master', 0x0e, { options: list(['thru', 'soft 1', 'soft 2', 'wide', 'hard']) }),
  p('bc', 'Breath Curve', 'Master', 0x0d, { options: list(['thru', '1', '2', '3']) }), p('knob', 'Knob Mode', 'Master', 0x0b, { options: list(['absolute', 'relative']) }),
  p('pch', 'Performance Channel', 'MIDI', 9, { options: [...range(0, 15, (v) => String(v + 1)), [16, 'all'], [127, 'off']] }), p('pm', 'Program Mode', 'MIDI', 8, { options: list(['performance', 'multi']), help: 'performance: a program change on the performance channel selects a performance. multi: a program change selects the voice of the parts on its channel.' }),
  p('rb', 'Receive Bank Select', 'MIDI', 0x12, SWITCH), p('rp', 'Receive Program Change', 'MIDI', 0x13, SWITCH), p('rn', 'Receive Notes', 'MIDI', 0x11, { options: list(['all', 'odd', 'even']) }), p('rk', 'Receive Knobs', 'MIDI', 0x14, SWITCH), p('tk', 'Send Knobs', 'MIDI', 0x15, SWITCH),
  p('di', 'Dump Interval', 'MIDI', 7, { options: list(['50 ms', '100 ms', '150 ms', '200 ms', '300 ms']) }), p('bulk', 'Receive Bulk Dump', 'MIDI', 0x4a, { ...SWITCH, readOnly: true, help: 'Set it on the FS1R.' }),
  ...['Knob 1', 'Knob 2', 'Knob 3', 'Knob 4', 'MIDI controller 1', 'MIDI controller 2', 'MIDI controller 3', 'MIDI controller 4', 'Foot controller', 'Breath controller', 'Formant', 'FM'].map((n, i) => p(`cc${i}`, n, 'Controller numbers', 0x16 + i, CC)),
  ...[0, 1, 2, 3].flatMap((i) => [p(`pn${i}`, `Note ${i + 1}`, 'PLAY key', 0x22 + 2 * i, NOTE), p(`pv${i}`, `Velocity ${i + 1}`, 'PLAY key', 0x23 + 2 * i, AMOUNT)]),
  p('mem', 'Voice memory', 'Memory', FSEQ_MEMORY, { options: list(['128 voices', '64 voices, 6 Fseqs']), readOnly: true, help: 'Changed on the FS1R only; that erases voices or sequences.' }),
];
export function systemInit() {
  const d = new Uint8Array(SYSTEM_SIZE);
  d[0] = 64; d[6] = 64; d[7] = 2; d[0x10] = 1; d.fill(1, 0x12, 0x16);
  d.set([70, 71, 72, 73, 16, 17, 18, 19, 4, 2, 80, 81, 60, 100, 64, 100, 67, 100, 72, 100], 0x16);
  d[0x48] = 1; d[0x49] = 16; d[0x4a] = 1;
  return d;
}

// ------------------------------------------------------------------ live
export function sendVoiceParam(x, _v, d, ctx, no) {
  if (/^o\dfo$/.test(x.key)) return [4, 5, 1, 2, 0x24].map((i) => sendVoice(ctx, d, x.offset - 4 + i, no));
  if (/^o\dfx$/.test(x.key)) return [5, 1, 2].map((i) => sendVoice(ctx, d, x.offset - 5 + i, no));
  return sendVoice(ctx, d, x.offset, no);
}
export function sendPerfParam(x, _v, d, ctx) { return sendPerf(ctx, d, x.offset - (x.offset >= 0x30 && x.offset < 0x40 ? x.offset & 1 : 0)); }
export const sendSystemParam = (x, _v, d, ctx) => change(ctx, [0, 0, x.offset], d[x.offset]);
/** Put a change into data (it follows the first byte of a value of two). */
export function applyChange(d, m) {
  const out = Uint8Array.from(d);
  if (m.kind === 'performance' && isWide(m.at)) { out[m.at] = m.value >> 7; out[m.at + 1] = m.value & 127; } else out[m.at] = m.value & 127;
  return out;
}
export const PLACE = { voice: byteAt(VOICE_PARAMS), performance: byteAt(PERF_PARAMS), system: byteAt(SYSTEM_PARAMS) };
