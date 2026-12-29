// Oberheim (Viscount) OB-12, OS 1.52: the messages and every setting of a timbre and of a program. All of it was read from the unit's own OS
// and checked by running it (docs/devices/oberheim-ob12.md).
//
//   F0 31 30 00 <command> [content] <check> F7        check: 7F minus the sum of the bytes from 31 on, 7 bits
//   04 <key: 2 x 7 bits> <value>    a key, knob or wheel step of the panel. Key 159 asks for data: value 0-3 the timbre of a part,
//                                   4 the program, 5 / 6 the timbres of bank A / B, 7 / 8 the programs of bank A / B
//   40 + value, five hex digits     the size of the data that follows. 40-44 are taken by the unit too (its edit memories)
//   7F <address: five hex digits> <count> <7 bytes, then their top bits> ...     up to 42 bytes
// A dump that is started at the unit has other headers (6D, 6E, 7A-7C ...) and the addresses of the memory.
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';

export const TIMBRE = 167, PROGRAM = 158, SYSTEM = 386, HALF = 128, NAME = 12, PART_COUNT = 4;
export const REQUEST = 159, KEYS = { up: 65, down: 66, escape: 67, write: 129, program: 124, timbre: 125 };
export const ASK = { program: 4, timbreBank: 5, programBank: 7 };
const HEAD = [0x31, 0x30, 0x00], BLOCK = 42, BUFFER = 0xf0000;

// ---------------------------------------------------------------- messages
export const msg = (...content) => { const b = [...HEAD, ...content]; return [0xf0, ...b, 0x7f - (b.reduce((a, x) => a + x, 0) & 0x7f), 0xf7]; };
export const panelKey = (key, value = 1) => msg(0x04, key >> 7, key & 0x7f, value);
export const ask = (what) => panelKey(REQUEST, what);
const digits = (n) => [...n.toString(16).padStart(5, '0')].map((c) => c.charCodeAt(0));
const number = (b, at) => { const s = String.fromCharCode(...b.slice(at, at + 5)); return /^[0-9a-f]{5}$/i.test(s) ? parseInt(s, 16) : null; };
/** The messages of an edit memory: what 0-3 is the timbre of a part, 4 the program. */
export const write = (what, data) => dump(0x40 + what, BUFFER, data);
export function dump(command, base, data) {
  const out = [msg(command, ...digits(data.length))];
  for (let at = 0; at < data.length; at += BLOCK) {
    const d = Array.from(data.slice(at, at + BLOCK)), b = [];
    for (let i = 0; i < d.length; i += 7) { const g = Array.from({ length: 7 }, (_, k) => d[i + k] ?? 0); b.push(...g.map((x) => x & 0x7f), g.reduce((t, x, k) => t | ((x >> 7) << k), 0)); }
    out.push(msg(0x7f, ...digits(base + at), d.length, ...b));
  }
  return out;
}
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x30 && raw[3] === 0;
/** { command, ... } of a whole message of the unit, else null. */
export function parse(raw) {
  if (!isOwn(raw) || raw.length < 7 || raw[raw.length - 1] !== 0xf7) return null;
  let sum = 0; for (let i = 1; i < raw.length - 1; i++) sum += raw[i];
  if ((sum & 0x7f) !== 0x7f) return null;
  const m = { command: raw[4], body: raw.slice(5, -2) };
  if (m.command === 0x7f) {
    const at = number(raw, 5), count = raw[10], d = new Uint8Array(count);
    if (at === null || raw.length < 11 + 8 * Math.ceil(count / 7) + 2) return null;
    for (let i = 0; i < count; i++) { const g = 11 + 8 * Math.floor(i / 7); d[i] = raw[g + (i % 7)] | (((raw[g + 7] >> (i % 7)) & 1) << 7); }
    return { ...m, at, data: d };
  }
  if (m.command === 4) return { ...m, key: (raw[5] << 7) | raw[6], value: raw[7] };
  if (m.body.length === 5) m.size = number(raw, 5);
  return m;
}
/** Headers of data. A dump that is started at the unit gives the addresses of its memory. */
export const SYSTEM_AT = 0xfa000;
const TIMBRES_AT = 0xc0000, PROGRAMS_AT = 0xd0000;
/** The data of a list of messages, put together: [{ command, data, at }], at: the first address. Data with a gap is left out. */
export function blocks(msgs) {
  const out = [];
  let now = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    if (m.command === 0x7f) { if (now) now.parts.push(m); } else if (m.size !== undefined && m.command >= 0x40) { now = { command: m.command, size: m.size, parts: [], msgs: [] }; out.push(now); } else if (m.command !== 4) now = null;
    now?.msgs.push(raw);
  }
  return out.map((b) => {
    if (!b.parts.length) return null;
    const at = b.parts[0].at, data = new Uint8Array(b.parts.reduce((n, p) => n + p.data.length, 0));
    let next = at; for (const p of b.parts) { if (p.at !== next) return null; data.set(p.data, p.at - at); next += p.data.length; }
    return { command: b.command, size: b.size, at, data, msgs: b.msgs };
  }).filter(Boolean);
}
/** The sounds in one block: [{ object, bank, slot, data }]; slot null: an edit memory. */
export function soundsOf(b) {
  const c = b.command, cut = (object, size, first) => Array.from({ length: Math.floor(b.data.length / size) }, (_, i) => ({ object, bank: (first + i) >> 7, slot: (first + i) & 127, data: b.data.slice(i * size, (i + 1) * size) }));
  if (c >= 0x40 && c <= 0x43 && b.data.length === TIMBRE) return [{ object: 'timbre', slot: null, part: c - 0x40, data: b.data }];
  if (c === 0x44 && b.data.length === PROGRAM) return [{ object: 'program', slot: null, data: b.data }];
  if ((c === 0x45 || c === 0x46) && b.data.length === TIMBRE * HALF) return cut('timbre', TIMBRE, c === 0x46 ? HALF : 0);
  if ((c === 0x47 || c === 0x48) && b.data.length === PROGRAM * HALF) return cut('program', PROGRAM, c === 0x48 ? HALF : 0);
  const first = (base, size) => { const n = (b.at - base) / size; return Number.isInteger(n) && n >= 0 && n + b.data.length / size <= 2 * HALF && b.data.length % size === 0 ? n : null; };
  if (c === 0x7c || c === 0x6d) { const n = first(TIMBRES_AT, TIMBRE); return n === null ? [] : cut('timbre', TIMBRE, n); }
  if (c === 0x7b || c === 0x6e) { const n = first(PROGRAMS_AT, PROGRAM); return n === null ? [] : cut('program', PROGRAM, n); }
  if (c === 0x7a && b.at === SYSTEM_AT && b.data.length === SYSTEM) return [{ object: 'system', slot: null, data: b.data }];
  return [];
}
export const slotName = (n) => `${n > 127 ? 'B' : 'A'}-${String((n & 127) + 1).padStart(3, '0')}`;

// ---------------------------------------------------------------- names
export const NAME_CHARS = charRange(32, 126);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export const putName = (d, text) => { const t = String(text).replace(/[^\x20-\x7e]/g, ' ').slice(0, NAME).padEnd(NAME); for (let i = 0; i < NAME; i++) d[i] = t.charCodeAt(i); d[NAME] = 0; return d; };

// ---------------------------------------------------------------- texts and ranges, as on the unit's screen
/** The unit's own table: 0 to 127 as 0 to 100 (63 is 49, 64 is 50). */
const percent = (v) => (v === 63 ? 49 : Math.round((v * 100) / 127)), sign = (v) => (v > 0 ? `+${v}` : `${v}`);
const s8 = (v) => (v << 24) >> 24;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const list = (...t) => ({ options: t.map((x, i) => [i, x]) }), only = (...pairs) => ({ options: pairs });
const PCT = { min: 0, max: 127, format: (v) => `${percent(v)}` };
const HOLD = { ...PCT, format: (v) => (v === 127 ? 'Off' : `${percent(v)}`) };
const BI = { min: 0, max: 127, center: 64, format: (v) => sign(percent(v) - 50) };
const S100 = { min: -100, max: 100, center: 0, signed: true, bits: 8, format: sign };
const DB12 = { min: 52, max: 76, center: 64, format: (v) => sign(v - 64) };
const ONOFF = list('Off', 'On');
const WAVES = list('Saw', 'Triangle', 'Square', 'Random'), RATIO = list('-1/2', '0', '1/2', '1', '1+1/2', '2', '3', 'Off');
const FILTER = list('Low pass', 'Band pass', 'High pass', 'Flat'), SOURCE = list('Osc mix', 'Osc 1', 'Osc 2', 'Ring mod', 'Noise');
const DAMP = list('Off', '19K', '18K', '17K', '16K', '14K5', '12K5', '11K5', '10K', '9K', '8K', '6K35', '5K05', '4K', '2K', '1K');
const KEY = { min: 21, max: 108, format: noteName }, SPLIT = { min: 36, max: 84, format: noteName };
const TEMPO = { min: 25, max: 250, unit: 'BPM' };

// ---------------------------------------------------------------- how a setting travels
export const nrpn = (ch, n, v) => { const s = 0xb0 | ch; return [[s, 0x63, n >> 7], [s, 0x62, n & 0x7f], [s, 0x26, v]]; };
/** What the unit makes of the 128 values of the wheel influences: hundredths in steps of two, for some values twice. */
export const INFLUENCE = [-100, -98, -96, -96, -94, -92, -90, -88, -88, -86, -84, -82, -82, -80, -78, -76, -74, -74, -72, -70, -68, -66, -66, -64, -62, -60, -60, -58, -56, -54, -52, -52, -50, -48, -46, -44, -44, -42, -40, -38, -38, -36, -34, -32, -30, -30, -28, -26, -24, -22, -22, -20, -18, -16, -14, -14, -12, -10, -8, -8, -6, -4, -2, -2, 0, 2, 4, 6, 8, 8, 10, 12, 14, 14, 16, 18, 20, 22, 22, 24, 26, 28, 30, 30, 32, 34, 36, 38, 38, 40, 42, 44, 44, 46, 48, 50, 52, 52, 54, 56, 58, 60, 60, 62, 64, 66, 66, 68, 70, 72, 74, 74, 76, 78, 80, 82, 82, 84, 86, 88, 88, 90, 92, 94, 96, 96, 98, 100];
const WIRE = { on: (v) => (v ? 127 : 0), influence: (v) => { const i = INFLUENCE.indexOf(v); return i < 0 ? null : i; }, two: (v) => (v % 2 ? null : 64 + v / 2) };
/** The channel messages of one setting, or null: then the whole edit memory has to go. */
export function single(p, v, ch = 0) {
  if (p.cc !== undefined) return p.cc(ch, v);
  if (p.nrpn === undefined) return null;
  const w = p.wire ? WIRE[p.wire](v) : v & 0x7f;
  return w === null ? null : nrpn(ch, p.nrpn, w);
}
/** The byte for a value that came by NRPN. */
export function taken(p, w) {
  if (p.wire === 'on') return w > 63 ? 1 : 0;
  if (p.wire === 'influence') return INFLUENCE[w] & 255;
  if (p.wire === 'two') return Math.max(-100, Math.min(100, 2 * (w - 64))) & 255;
  const values = p.options?.map((o) => o[0]);
  return Math.max(values ? values[0] : p.min, Math.min(values ? values[values.length - 1] : p.max, w));
}
/** What the unit makes of a program that it takes: with the arpeggio and the phrase recorder on it keeps the phrase recorder, bit 3 of the
 *  keyboard byte (its Timbre page is open) goes, and the part on the panel is one that is on. */
export function settle(from) {
  const d = Uint8Array.from(from), on = [0, 1, 2, 3].filter((p) => d[partAt(p) + 2]);
  if (d[0x30] && d[0x3e]) d[0x30] = 0;
  d[0x0e] = d[0x0e] & 7 || 1;
  if (on.length && !on.includes(d[0x0f])) d[0x0f] = on[0];
  return d;
}
/** Switches a part off. The panel then goes to the first part that is on; the last part stays on. */
export function partOff(d, part) {
  const others = [0, 1, 2, 3].filter((p) => p !== part && d[partAt(p) + 2]), last = d[0x0f] === part && !others.length;
  if (d[partAt(part) + 2] && last) return;
  d[partAt(part) + 2] = 0; if (d[0x0f] === part && others.length) d[0x0f] = others[0];
}
/** The unit keeps the lowest key of a part at or below its highest: a number that crosses the other one stops there. */
export function takeProgram(p, w, d) {
  if (p.wire === 'on' && p.offset >= 0x10 && p.offset < 0x30 && !taken(p, w)) return partOff(d, (p.offset - 0x12) >> 3);
  const k = p.offset - 0x10, field = k >= 0 && k < 32 ? k & 7 : 0, v = taken(p, w);
  d[p.offset] = field === 3 ? Math.min(v, d[p.offset + 1]) : field === 4 ? Math.max(v, d[p.offset - 1]) : v;
}
const cc = (n, f = (v) => v) => (ch, v) => [[0xb0 | ch, n, f(v)]];
const MODE = (ch, v) => (v === 0 ? [[0xb0 | ch, 127, 0]] : v === 1 ? [[0xb0 | ch, 126, 1]] : [[0xb0 | ch, 68, 127]]);
const BEND = (ch, v) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, 0], [0xb0 | ch, 6, v]];

const rows = (section, group, ...l) => l.map(([offset, nrpnNo, label, spec, more]) => ({ key: `b${offset.toString(16)}`, offset, label, group, section, ...(nrpnNo === null ? {} : { nrpn: nrpnNo }), ...spec, ...more }));
const SW = { wire: 'on' };

// ---------------------------------------------------------------- the timbre
const VELOCITY = ['Amplifier amount', 'Amplifier attack', 'Amplifier decay', 'Filter cutoff', 'Filter attack', 'Filter decay', 'Filter envelope depth', 'Osc 2 level', 'Ring mod level', 'Noise level', 'Osc envelope attack', 'Osc envelope decay', 'Osc 1 envelope depth', 'Osc 2 envelope depth', 'Osc 1 pulse width', 'Osc 2 pulse width', 'LFO 1 fade time', 'Osc 1 FM', 'Osc 2 detune'];
const AFTERTOUCH = ['Amplifier amount', 'Filter cutoff', 'Osc 2 level', 'Ring mod level', 'Noise level', 'Osc 1 pulse width', 'Osc 2 pulse width', 'Osc 1 LFO 1 depth', 'Osc 2 LFO 1 depth', 'Filter LFO 1 depth', 'Amplifier LFO 1 depth', 'Osc 1 FM', 'Osc 2 detune', 'LFO 1 rate', 'LFO 2 rate'];
/** What a ribbon or a pedal can move; the last word says whether its range is 0 to 100 or -50 to +50. */
const RIBBON = ['Disabled', 'LFO 1 fade', 'LFO 1 rate', 'Osc 2 level', 'Ring mod level', 'Noise level', 'Osc envelope attack', 'Osc envelope decay', 'Osc 1 envelope depth ±', 'Osc 2 envelope depth ±', 'Osc 1 saw level', 'Osc 1 saw spread', 'Osc 1 triangle level', 'Osc 1 triangle wrap', 'Osc 1 pulse level', 'Osc 1 pulse width', 'Osc 1 FM', 'Osc 1 LFO 1 depth ±', 'Osc 1 PWM from LFO 1 ±', 'Osc 1 PWM from LFO 2 ±', 'Osc 1 PWM from envelope ±', 'Osc 2 saw level', 'Osc 2 triangle level', 'Osc 2 pulse level', 'Osc 2 pulse width', 'Osc 2 LFO 1 depth ±', 'Osc 2 PWM from LFO 1 ±', 'Osc 2 PWM from LFO 2 ±', 'Osc 2 PWM from envelope ±', 'Filter frequency', 'Filter resonance', 'Filter attack', 'Filter decay', 'Filter sustain', 'Filter release', 'Filter envelope depth ±', 'Filter LFO 1 depth ±', 'Amplifier attack', 'Amplifier decay', 'Amplifier sustain', 'Amplifier release', 'Amplifier amount', 'Amplifier LFO 1 depth ±', 'LFO 2 rate', 'LFO 2 depth on osc 1 ±', 'LFO 2 depth on osc 2 ±', 'LFO 2 depth on filter ±', 'LFO 2 depth on amplifier ±', 'Portamento time', 'Pitch bend ±'];
const PEDAL = [...RIBBON.slice(0, 11), 'Osc 1 triangle level', 'Osc 1 pulse level', 'Osc 1 saw spread', 'Osc 1 triangle wrap', ...RIBBON.slice(15, 49)];
const plain = (l) => ({ options: l.map((t, i) => [i, t.replace(/ ±$/, '')]) }), both = (l, i) => / ±$/.test(l[i] ?? '');
/** The end of a range: 0 to 255 in the byte, 0 to 100 or -50 to +50 on the screen. The unit's table: how many bytes give each of the 100 steps. */
export const STEPS = [...'3232323233232323323232323323232323323232332323232332323232332323233232323233232323233232323323232322'].reduce((l, n) => [...l, l[l.length - 1] + Number(n)], [0]);
const step = (v) => { let i = 100; while (STEPS[i] > v) i--; return i; };
const ends = (names, at) => ({ min: 0, max: 255, format: (v) => `${step(v)}`, dynamic: (d) => ({ hidden: !d[at], format: (v) => (both(names, d[at]) ? sign(step(v) - 50) : `${step(v)}`) }) });

export const TIMBRE_PARAMS = [
  ...rows('osc', 'Balance', [0x1a, 33, 'Osc 2', PCT], [0x1b, 34, 'Ring mod', PCT], [0x1c, 35, 'Noise', PCT]),
  ...rows('osc', 'Envelope', [0x1d, 36, 'Attack', PCT], [0x1e, 37, 'Decay 1', PCT], [0x1f, 38, 'Decay break point', BI], [0x20, 39, 'Decay 2', PCT]),
  ...rows('osc', 'Envelope depth', [0x21, 12, 'Osc 1', BI], [0x22, 31, 'Osc 2', BI], [0x23, null, 'Panel knob', list('Osc 1', 'Osc 2')]),
  ...rows('osc', 'Octave', [0x70, 0, 'Osc 1', { min: 62, max: 66, center: 64, format: (v) => sign(v - 64) }], [0x71, 14, 'Osc 2', { min: 62, max: 66, center: 64, format: (v) => sign(v - 64) }], [0x72, null, 'Panel keys', list('Osc 1', 'Osc 2')]),
  ...rows('osc1', 'Saw', [0x24, 208, 'Saw', ONOFF, SW], [0x25, 1, 'Level', PCT], [0x26, 4, 'Spread', PCT]),
  ...rows('osc1', 'Triangle', [0x27, 209, 'Triangle', ONOFF, SW], [0x28, 2, 'Level', PCT], [0x29, 5, 'Wrap', PCT]),
  ...rows('osc1', 'Pulse', [0x2a, 210, 'Pulse', ONOFF, SW], [0x2b, 3, 'Level', PCT], [0x2c, 6, 'Width', PCT]),
  ...rows('osc1', 'Modulation', [0x32, 7, 'FM from osc 2', PCT], [0x2d, 8, 'LFO 1 depth', BI], [0x2f, 9, 'PWM from LFO 1', BI], [0x30, 10, 'PWM from LFO 2', BI], [0x31, 11, 'PWM from envelope', BI], [0x2e, null, 'PWM knob', list('LFO 1', 'LFO 2', 'Envelope')]),
  ...rows('osc2', 'Waves', [0x33, 211, 'Saw', ONOFF, SW], [0x34, 15, 'Saw level', PCT], [0x36, 212, 'Triangle', ONOFF, SW], [0x37, 16, 'Triangle level', PCT], [0x39, 213, 'Pulse', ONOFF, SW], [0x3a, 17, 'Pulse level', PCT], [0x3b, 20, 'Pulse width', PCT]),
  ...rows('osc2', 'Pitch', [0x41, 25, 'Sync to osc 1', ONOFF, SW], [0x42, 26, 'Follows keyboard', list('No', 'Yes'), { ...SW, relayout: true }],
    [0x45, 29, 'Range', { min: 40, max: 88, center: 64, format: (v) => sign(v - 64) }, { unit: 'semi', dynamic: (d) => ({ hidden: !d[0x42] }) }], [0x46, 30, 'Fine', { min: 14, max: 114, center: 64, format: (v) => sign(v - 64) }, { dynamic: (d) => ({ hidden: !d[0x42] }) }],
    [0x43, 27, 'Fixed pitch', { min: 0, max: 127, format: (v) => `${v}` }, { dynamic: (d) => ({ hidden: !!d[0x42] }) }], [0x44, 28, 'Fixed fine', { min: 14, max: 114, center: 64, format: (v) => sign(v - 64) }, { dynamic: (d) => ({ hidden: !!d[0x42] }) }]),
  ...rows('osc2', 'Modulation', [0x3c, 21, 'LFO 1 depth', BI], [0x3e, 22, 'PWM from LFO 1', BI], [0x3f, 23, 'PWM from LFO 2', BI], [0x40, 24, 'PWM from envelope', BI], [0x3d, null, 'PWM knob', list('LFO 1', 'LFO 2', 'Envelope')]),
  ...rows('filter', 'Filters', [0x54, 59, 'Filter 1', FILTER], [0x51, 60, 'Filter 1 frequency', PCT], [0x55, 61, 'Filter 2', FILTER], [0x53, 62, 'Filter 2 offset', { min: 7, max: 127, center: 103, format: (v) => sign(v - 103) }], [0x52, 63, 'Resonance', PCT]),
  ...rows('filter', 'Depth', [0x4f, 64, 'Envelope', BI], [0x50, 65, 'LFO 1', BI], [0x57, 66, 'Keyboard', BI]),
  ...rows('filter', 'Routing', [0x56, 67, 'Routing', list('Serial', 'Parallel', 'Split'), { relayout: true }], [0x58, 68, 'Balance', PCT, { dynamic: (d) => ({ hidden: !d[0x56] }) }], [0x59, 69, 'Filter 1 input', SOURCE, { dynamic: (d) => ({ hidden: d[0x56] !== 2 }) }], [0x5a, 70, 'Filter 2 input', SOURCE, { dynamic: (d) => ({ hidden: d[0x56] !== 2 }) }]),
  ...rows('filter', 'Envelope', [0x47, 55, 'Delay', PCT], [0x48, 51, 'Attack', PCT], [0x49, 52, 'Decay 1', PCT], [0x4a, 56, 'Decay break point', PCT], [0x4b, 57, 'Decay 2', PCT], [0x4c, 53, 'Sustain', PCT], [0x4d, 58, 'Sustain time', HOLD], [0x4e, 54, 'Release', PCT]),
  ...rows('amp', 'Level', [0x63, null, 'Amount', PCT, { cc: cc(7) }], [0x66, null, 'Pan', { min: 0, max: 127, center: 64, format: (v) => `L ${100 - percent(v)} R ${percent(v)}` }, { cc: cc(10) }], [0x65, 49, 'Autopan', ONOFF, SW], [0x64, 48, 'LFO 1 depth', BI]),
  ...rows('amp', 'Envelope', [0x5b, 44, 'Delay', PCT], [0x5c, 40, 'Attack', PCT], [0x5d, 41, 'Decay 1', PCT], [0x5e, 45, 'Decay break point', PCT], [0x5f, 46, 'Decay 2', PCT], [0x60, 42, 'Sustain', PCT], [0x61, 47, 'Sustain time', HOLD], [0x62, 43, 'Release', PCT]),
  ...rows('lfo', 'LFO 1', [0x0e, 72, 'Wave', WAVES], [0x0d, 73, 'Rate', PCT], [0x10, 74, 'Delay', PCT], [0x11, 75, 'Fade in', PCT], [0x0f, 76, 'Cutoff ratio', RATIO]),
  ...rows('lfo', 'LFO 2', [0x13, 77, 'Wave', WAVES], [0x12, 78, 'Rate', PCT], [0x15, 13, 'Depth on osc 1', BI], [0x16, 32, 'Depth on osc 2', BI], [0x17, 71, 'Depth on filter', BI], [0x18, 50, 'Depth on amplifier', BI], [0x14, 79, 'Cutoff ratio', RATIO], [0x19, null, 'Depth knob', list('Osc 1', 'Osc 2', 'Filter', 'Amplifier')]),
  ...rows('mode', 'Keyboard mode', [0x69, null, 'Mode', list('Poly', 'Mono', 'Legato'), { cc: MODE }], [0x6a, null, 'Mono priority', list('Time', 'High key', 'Low key')], [0x6f, 84, 'Voice reserve', { min: 1, max: 12 }]),
  ...rows('mode', 'Portamento', [0x67, null, 'Portamento', ONOFF, { cc: cc(65, (v) => (v ? 127 : 0)) }], [0x68, null, 'Time', PCT, { cc: cc(5) }]),
  ...rows('mode', 'Unison', [0x6b, 80, 'Unison', ONOFF, SW], [0x6c, 82, 'Detune coarse', { min: 0, max: 24 }], [0x6d, 81, 'Detune fine', { min: 0, max: 100 }], [0x6e, 83, 'Random fine tuning', { ...PCT, format: (v) => `${percent(v)}%` }]),
  ...rows('ctl', 'Wheels', [0x9b, 125, 'Pitch wheel', ONOFF, SW], [0x9c, null, 'Pitch wheel range', { min: 0, max: 24 }, { unit: 'semi', cc: BEND }], [0x9e, 126, 'Mod wheel', ONOFF, SW], [0xa5, null, 'Wheel plays', list('Modulation', 'Aftertouch')]),
  ...rows('ctl', 'Ribbon 1', [0x9f, null, 'Function', plain(RIBBON), { relayout: true }], [0xa0, null, 'From', ends(RIBBON, 0x9f)], [0xa1, null, 'To', ends(RIBBON, 0x9f)]),
  ...rows('ctl', 'Ribbon 2', [0xa2, null, 'Function', plain(RIBBON), { relayout: true }], [0xa3, null, 'From', ends(RIBBON, 0xa2)], [0xa4, null, 'To', ends(RIBBON, 0xa2)]),
  ...rows('vel', 'Velocity', [0x73, 85, 'Velocity', ONOFF, SW], [0x74, 86, 'Type', list('Flat', 'Curve'), { relayout: true }], [0x76, 88, 'Fixed value', { min: 1, max: 127 }, { dynamic: (d) => ({ hidden: !!d[0x74] }) }],
    [0x75, 87, 'Curve', list('Light', 'Feel light', 'Linear', 'Feel heavy', 'Heavy', 'Custom', 'Reversed 1', 'Reversed 2'), { dynamic: (d) => ({ hidden: !d[0x74] }) }]),
  ...rows('vel', 'Velocity influence', ...VELOCITY.map((t, i) => [0x77 + i, 89 + i, t, S100, { wire: 'influence' }])),
  ...rows('aft', 'Aftertouch', [0x8a, 108, 'Aftertouch', ONOFF, SW], [0x8b, 109, 'Curve', list('Soft 1', 'Soft 2', 'Linear', 'Heavy 1', 'Heavy 2', 'Custom', 'Delayed', 'Inverted')]),
  ...rows('aft', 'Aftertouch influence', ...AFTERTOUCH.map((t, i) => [0x8c + i, 110 + i, t, S100, { wire: 'influence' }])),
];
export const TIMBRE_SECTIONS = [['osc', 'Osc common'], ['osc1', 'Osc 1'], ['osc2', 'Osc 2'], ['filter', 'Filters'], ['amp', 'Amplifier'], ['lfo', 'LFOs'], ['mode', 'Keyboard'], ['ctl', 'Wheels and ribbon'], ['vel', 'Velocity'], ['aft', 'Aftertouch']].map(([key, label]) => ({ key, label }));

// ---------------------------------------------------------------- the program
const LINK = list('Off', 'Arpeggio', 'Phrase recorder', 'MIDI'), INSERT = list('Bypassed', 'Inserted');
export const BUSES = list('Main stereo', 'Main mono L', 'Main mono R', 'Aux stereo', 'Aux mono 1', 'Aux mono 2');
const SWITCH = list('Disabled', 'Sustain', 'Timbre up', 'Timbre down', 'Osc 1 saw', 'Osc 1 triangle', 'Osc 1 pulse', 'Osc 2 saw', 'Osc 2 triangle', 'Osc 2 pulse', 'Osc 2 sync', 'Osc 2 keyboard tracking', 'Filter routing', 'Filter 1 type', 'Filter 2 type', 'Autopan', 'LFO 1 wave', 'LFO 2 wave', 'Portamento', 'Unison', 'Mono / poly', 'Legato', 'Osc 1 octave', 'Osc 2 octave', 'Velocity', 'Velocity type', 'Aftertouch', 'Aftertouch type', 'Pitch bend', 'Modulation');
export const partAt = (p) => 0x10 + 8 * p;
const CHORD = ['C D O R', 'C D R O', 'C O D R', 'C O R D', 'C R D O', 'C R O D', 'D C O R', 'D C R O', 'D O C R', 'D O R C', 'D R C O', 'D R O C', 'O C D R', 'O C R D', 'O D C R', 'O D R C', 'O R C D', 'O R D C', 'R C D O', 'R C O D', 'R D C O', 'R D O C', 'R O C D', 'R O D C'];
const LETTER = { C: 'chorus', D: 'delay', O: 'overdrive', R: 'reverb' };
const ORDER = { options: CHORD.map((t, i) => { const s = t.split(' ').map((c) => LETTER[c]).join(', '); return [i, s[0].toUpperCase() + s.slice(1)]; }) };
const NR = { on: [null, 215, 216, 217], low: [181, 183, 185, 187], high: [182, 184, 186, 188], shift: [189, 190, 191, 192], bus: [167, 168, 169, 170], level: [171, 172, 173, 174], link: [175, 176, 177, 178] };
const transposeText = { min: 52, max: 76, center: 64, format: (v) => sign(v - 64) };
/** The equalizer's middle frequencies, from the unit's screen. */
export const MID_HZ = [60, 62, 65, 67, 69, 72, 75, 77, 80, 83, 86, 89, 93, 96, 100, 103, 107, 111, 115, 120, 125, 130, 135, 140, 145, 150, 155, 160, 165, 170, 180, 185, 190, 200, 205, 215, 220, 230, 240, 245, 255, 265, 275, 285, 295, 305, 320, 330, 340, 355, 370, 380, 395, 410, 425, 440, 455, 475, 490, 510, 530, 550, 570, 590, 610, 635, 655, 680, 705, 730, 760, 790, 815, 845, 880, 910, 940, 980, 1020, 1050, 1090, 1130, 1170, 1220, 1260, 1310, 1360, 1410, 1460, 1510, 1570, 1630, 1690, 1750, 1810, 1880, 1950, 2020, 2100, 2170, 2250, 2340, 2420, 2510, 2610, 2700, 2800, 2900, 3000, 3100, 3250, 3350, 3500, 3600, 3750, 3900, 4050, 4200, 4350, 4500, 4650, 4850, 5000, 5200, 5400, 5600, 5800, 6000];
const eq = (kind) => (d) => ({ hidden: d[0x6d] !== kind });

export const PROGRAM_PARAMS = [
  ...rows('parts', 'Program', [0x0e, null, 'Keyboard', only([1, 'Single'], [2, 'Layer'], [4, 'Split']), { title: 'Single plays part 1, Layer all parts that are on, Split each part on its keys.' }], [0x0f, null, 'Part on the panel', list('Part 1', 'Part 2', 'Part 3', 'Part 4')], [0x0d, 193, 'Keyboard transpose', transposeText, { unit: 'semi' }]),
  ...Array.from({ length: PART_COUNT }, (_, p) => { const a = partAt(p); return rows('parts', `Part ${p + 1}`, [a + 2, NR.on[p], 'On', ONOFF, { ...(p ? SW : {}), relayout: true, title: 'The last part that is on stays on.' }], [a, null, 'Timbre', programList({ object: 'timbre', count: 256, label: slotName, slot: (v) => [v >> 7, v & 127] })], [a + 7, NR.level[p], 'Level', PCT], [a + 5, NR.shift[p], 'Transpose', transposeText, { unit: 'semi' }], [a + 3, NR.low[p], 'Lowest key', { ...KEY, dynamic: (d) => ({ max: d[a + 4] }) }], [a + 4, NR.high[p], 'Highest key', { ...KEY, dynamic: (d) => ({ min: d[a + 3] }) }], [a + 6, NR.bus[p], 'Output', BUSES], [0x98 + p, NR.link[p], 'LFO 1 clock', LINK]); }).flat(),
  ...rows('fx', 'Routing', [0x69, 140, 'Router', list('Serial 1', 'Serial 2', 'Clean / solo', 'Solo 1', 'Solo 2', 'Single')], [0x6a, 141, 'Order', ORDER], [0x6b, 142, 'Aux mode', list('Standard', 'Coupled')], [0x4c, null, 'Effect knobs', list('Level', 'Parameter')]),
  ...rows('fx', 'Overdrive', [0x4d, 143, 'Overdrive', INSERT, SW], [0x4e, 145, 'Drive', { min: 0, max: 64 }], [0x4f, 146, 'Type', list('Standard', 'US tubes', 'Modern ovd', 'MOS-FET #1', 'Boosted 1', 'Boosted 2', 'Heavytube1', 'Heavytube2', 'High nrg 1', 'High nrg 2')], [0x50, 147, 'High damp', DAMP], [0x51, 144, 'Level', PCT], [0x52, null, 'Panel knob', list('Drive', 'Type', 'High damp')]),
  ...rows('fx', 'Chorus', [0x53, 148, 'Chorus', INSERT, SW], [0x54, 150, 'Rate', PCT], [0x55, 151, 'Depth', PCT], [0x56, 152, 'Feedback', S100, { wire: 'two' }], [0x57, 153, 'Pre-delay', { min: 0, max: 100 }], [0x58, 149, 'Level', PCT], [0x59, null, 'Panel knob', list('Rate', 'Depth', 'Feedback', 'Pre-delay')], [0x9c, 179, 'Rate clock', LINK]),
  ...rows('fx', 'Delay', [0x5a, 154, 'Delay', INSERT, SW], [0x5b, 156, 'Time', PCT], [0x5c, 157, 'Feedback', S100, { wire: 'two' }], [0x5d, 158, 'High damp', DAMP], [0x5e, 159, 'Mod depth', PCT], [0x5f, 160, 'Mod rate', PCT], [0x60, 155, 'Level', PCT], [0x61, null, 'Panel knob', list('Time', 'Feedback', 'High damp', 'Mod depth', 'Mod rate')], [0x9d, 180, 'Time clock', LINK]),
  ...rows('fx', 'Reverb', [0x62, 161, 'Reverb', INSERT, SW], [0x63, 163, 'Time', { min: 0, max: 119, format: (v) => ((v + 1) / 5).toFixed(1) }, { unit: 's' }], [0x64, 164, 'Type', list('Hall 1', 'Hall 2', 'Room 1', 'Room 2', 'Vocal', 'Plate')], [0x65, 165, 'Pre-delay', { min: 0, max: 100 }], [0x66, 166, 'High damp', DAMP], [0x67, 162, 'Level', PCT], [0x68, null, 'Panel knob', list('Time', 'Type', 'Pre-delay', 'High damp')]),
  ...rows('eq', 'Equalizer', [0x6c, 128, 'Equalizer', ONOFF, SW], [0x6d, 129, 'Type', list('Graphic', 'Parametric'), { relayout: true }],
    ...[[0x6e, 130, 'Low'], [0x6f, 131, 'Mid low'], [0x70, 132, 'Mid center'], [0x71, 133, 'Mid high'], [0x72, 134, 'High']].map(([o, n, t]) => [o, n, t, DB12, { unit: 'dB', dynamic: eq(0) }]),
    [0x73, 135, 'Low', DB12, { unit: 'dB', dynamic: eq(1) }], [0x74, 136, 'Mid frequency', { min: 0, max: 127, format: (v) => `${MID_HZ[v]}` }, { unit: 'Hz', dynamic: eq(1) }], [0x76, 138, 'Mid boost / cut', DB12, { unit: 'dB', dynamic: eq(1) }], [0x75, 137, 'Mid Q', list('0.5', '1', '2', '4'), { dynamic: eq(1) }], [0x77, 139, 'High', DB12, { unit: 'dB', dynamic: eq(1) }]),
  ...rows('arp', 'Arpeggio', [0x30, null, 'Arpeggio', ONOFF, { relayout: true, title: 'The unit plays the arpeggio or the phrase recorder, not both.' }], [0x31, null, 'Mode', list('Up', 'Down', 'Up / down', 'Random')], [0x32, null, 'Range', list('+0 octaves', '+1 octave', '+2 octaves', '+3 octaves')], [0x33, null, 'Tempo', TEMPO], [0x34, null, 'Hold', ONOFF]),
  ...rows('arp', 'Pattern', [0x3b, null, 'Type', list('Regular', 'Irregular'), { relayout: true }], [0x3a, null, 'Family', list('1/4', '1/4t', '1/8', '1/8t', '1/16', '1/16t', '1/32'), { dynamic: (d) => ({ hidden: !!d[0x3b] }) }], [0x3d, null, 'Family', list('Irregular 1', 'Irregular 2', 'Irregular 3', 'Irregular 4', 'Irregular 5', 'Irregular 6', 'Irregular 7'), { dynamic: (d) => ({ hidden: !d[0x3b] }) }], [0x3c, null, 'Velocity', list('Linear', 'Most significant', 'Fixed 40', 'Fixed 64', 'Fixed 100')]),
  ...rows('arp', 'Arpeggio keyboard', [0x35, null, 'Split key', SPLIT], ...[0, 1, 2, 3].map((p) => [0x36 + p, null, `Part ${p + 1}`, ONOFF])),
  ...rows('phr', 'Phrase recorder', [0x3e, null, 'Phrase recorder', ONOFF, { relayout: true, title: 'The unit plays the arpeggio or the phrase recorder, not both.' }], [0x3f, null, 'Set', list('1', '2', '3', '4')], [0x40, null, 'Tempo', TEMPO]),
  ...rows('phr', 'Phrase keyboard', [0x41, null, 'Split key', SPLIT], ...[0, 1, 2, 3].map((p) => [0x42 + p, null, `Part ${p + 1}`, ONOFF])),
  ...rows('phr', 'Automatic morph', [0x48, null, 'Type', list('Time', 'Measure'), { relayout: true }], [0x49, null, 'Time', { min: 0, max: 100 }, { dynamic: (d) => ({ hidden: !!d[0x48] }) }], [0x4a, null, 'Measures', { min: 1, max: 100 }, { dynamic: (d) => ({ hidden: !d[0x48] }) }]),
  ...[['Foot switch 1', 0x78], ['Foot switch 2', 0x7c]].flatMap(([g, a]) => rows('foot', g, ...[0, 1, 2, 3].map((p) => [a + p, null, `Part ${p + 1}`, SWITCH]))),
  ...[['Pedal 1', 0x80], ['Pedal 2', 0x8c]].flatMap(([g, a]) => rows('foot', g, ...[0, 1, 2, 3].flatMap((p) => { const o = a + 3 * p; return [[o, null, `Part ${p + 1}`, plain(PEDAL), { relayout: true, lineStart: true }], [o + 1, null, `Part ${p + 1} from`, ends(PEDAL, o)], [o + 2, null, `Part ${p + 1} to`, ends(PEDAL, o)]]; }))),
];
export const PROGRAM_SECTIONS = [['parts', 'Parts'], ['fx', 'Effects'], ['eq', 'Equalizer'], ['arp', 'Arpeggio'], ['phr', 'Phrases and morph'], ['foot', 'Foot controls']].map(([key, label]) => ({ key, label }));

// ---------------------------------------------------------------- plain sounds of our own
const start = (size, params, values) => { const d = new Uint8Array(size); for (const p of params) if (p.center === 64) d[p.offset] = 64; for (const [o, v] of values) d[o] = v; return putName(d, 'Init'); };
export const initTimbre = () => start(TIMBRE, TIMBRE_PARAMS, [
  [0x0d, 70], [0x12, 95], [0x0f, 7], [0x14, 7], [0x24, 1], [0x25, 127], [0x2c, 64], [0x33, 1], [0x34, 127], [0x3b, 64], [0x42, 1], [0x43, 60], [0x51, 127], [0x53, 103], [0x55, 3], [0x58, 64], [0x4c, 127], [0x4d, 127], [0x5c, 0], [0x60, 127], [0x61, 127], [0x62, 13], [0x63, 127],
  [0x6f, 1], [0x76, 100], [0x75, 2], [0x8b, 2], [0x9b, 1], [0x9c, 2], [0x9d, 64], [0x9e, 1], [0xa1, 255], [0xa4, 255], [0x1f, 64]]);
export const initProgram = () => start(PROGRAM, PROGRAM_PARAMS, [
  [0x0e, 1], ...[0, 1, 2, 3].flatMap((p) => { const a = partAt(p); return [[a, p], [a + 2, p ? 0 : 1], [a + 3, 21], [a + 4, 108], [a + 7, 127]]; }),
  [0x31, 0], [0x33, 120], [0x35, 52], [0x36, 1], [0x3a, 4], [0x40, 120], [0x41, 48], [0x42, 1], [0x49, 20], [0x4a, 4], [0x4e, 32], [0x51, 127], [0x54, 50], [0x55, 50], [0x57, 10], [0x58, 90], [0x5b, 32], [0x5c, 10], [0x5d, 4], [0x60, 80], [0x63, 9], [0x65, 10], [0x66, 4], [0x67, 30], [0x6a, 12], [0x6c, 1], [0x74, 32], [0x75, 1],
  ...[0, 1, 2, 3].flatMap((p) => [[0x82 + 3 * p, 255], [0x8e + 3 * p, 255]])]);
