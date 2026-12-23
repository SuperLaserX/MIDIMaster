// Moog Sub 37 and Subsequent 37 (one firmware for both): the bits of a preset, the settings and the controllers. Read from
// firmware 1.2.0 run in an emulator (tools/moog/sub37/); value texts are the ones its display shows.
// Every value and where it comes from: docs/devices/moog-sub-37.md.
//
// SysEx F0 04 0C <type> ..., no device ID and no channel. Never sent: 11 (erase), 00, 02, 03, 09, 10-17, 19-22, 06 06.

import { TYPE, u16, put16, percent, share, around, curve, ms, readMs, hz, readHz, list, ONOFF, hex2, table, DIVISIONS, FULL } from './moog-codebox.js';

export { TYPE, DIVISIONS };
const range = (n) => Array.from({ length: n }, (_, i) => i);
export const PRESETS = 256, STEPS = 64, NAME_LEN = 24;
const WORDS = 244, GWORDS = 0x42, GDUMP = 268, VERSION = 7;
export const PSIZE = WORDS * 2, GSIZE = GWORDS * 2, MSIZE = 128;
const HEAD = [0xf0, 0x04, 0x0c];

// ------------------------------------------------------------------ where each value stands: [word, [index, bits], ...] from bit 0 up
const ones = (...ids) => ids.map((i) => [i, 1]), twos = (a, n) => range(n).map((i) => [a + i, 2]);
const LAYOUT = [
  [0x0c, ...ones(0x1a, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x29, 0x2c, 0x2d, 0x2e)],
  [0x0d, ...ones(...range(16).map((i) => 0x2f + i))], [0x0e, ...ones(0x3f, 0x40, 0x41, 0x42), ...twos(0x43, 6)], [0x0f, ...twos(0x49, 8)],
  [0x10, ...twos(0x51, 5), [null, 3], [0x57, 3]], [0x11, ...range(5).map((i) => [0x58 + i, 3]), [0x5d, 1]], [0x12, [0x5e, 4], [0x5f, 4], [0x60, 5], [0xbe, 3]],
  ...range(3).map((w) => [0x13 + w, ...range(3).map((i) => [0x61 + 3 * w + i, 5])]), ...range(3).map((w) => [0x16 + w, [0x6a + 2 * w, 8], [0x6b + 2 * w, 8]]),
  [0x19, [0x18, 8], [0x19, 8]], [0x1a, ...ones(0x2a, 0x1b, 0x2b, 0x1c, 0x28, 0xba), [0x56, 3], ...ones(0xbc, 0xbd, 0xbb, 0xc3, 0xc4)], [0x1b, [0xb9, 8]],
  [0xf1, [0xc9, 8], [0xc8, 8]], [0xf2, [0xca, 8], [0xcb, 1]],
];
const PLACE = new Map(range(0x49).map((i) => [0x70 + i, [0x9e + i, 0, 16]]));
for (const [w, ...fields] of LAYOUT) { let at = 0; for (const [i, n] of fields) { if (i !== null) PLACE.set(i, [w, at, n]); at += n; } }
export function getAt(d, i) { const [w, at, n] = PLACE.get(i); return (u16(d, w) >> at) & ((1 << n) - 1); }
export function setAt(d, i, v) { const [w, at, n] = PLACE.get(i), mask = ((1 << n) - 1) << at; put16(d, w, (u16(d, w) & ~mask) | ((v << at) & mask)); }

// ------------------------------------------------------------------ messages
const pack = (d) => range(d.length >> 1).flatMap((i) => { const w = u16(d, i); return [0x40 | (w >> 12), (w >> 6) & 63, w & 63]; });
function unpack(raw, at, words) {
  const o = new Uint8Array(words * 2);
  for (let i = 0; i < words; i++, at += 3) put16(o, i, ((raw[at] & 15) << 12) | ((raw[at + 1] & 63) << 6) | (raw[at + 2] & 63));
  return o;
}
const pad = (m) => [...HEAD, ...m, ...new Array(13 - m.length).fill(0), 0xf7];
const lead = (type, sub, hi = 0, lo = 0) => [...HEAD, type, sub, hi, lo, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1];
const DATA = 23, PRESET_MSG = DATA + WORDS * 3 + 1;
/** The preset as the unit keeps it: this format, and a last word that makes the sum 0. */
export function closed(d) {
  const o = Uint8Array.from(d);
  setAt(o, 0x18, VERSION); put16(o, WORDS - 1, 0);
  put16(o, WORDS - 1, -range(WORDS).reduce((s, i) => s + u16(o, i), 0) & 0xffff);
  return o;
}
export const M = {
  /** 0 panel, 1 preset n, 4 settings */
  request: (what, n = 0) => pad([TYPE.request, what, n >> 7, n & 127]),
  panel: (d) => [...lead(TYPE.panel, VERSION), ...pack(closed(d)), 0xf7],
  preset: (n, d) => [...lead(TYPE.preset, VERSION, n >> 7, n & 127), ...pack(closed(d)), 0xf7],
  global: (g) => { const o = new Uint8Array(GDUMP * 2); o.set(g); return [...lead(TYPE.global, 2), ...pack(o), 0xf7]; },
  set: (id, v) => pad([TYPE.set, id, v >> 7, v & 127]),
  mapRequest: () => pad([TYPE.map, 1]),
  /** pairs [controller, parameter]; parameter 0 takes the controller off */
  map: (pairs) => [...HEAD, TYPE.map, 0, pairs.length, ...new Array(10).fill(0), ...pairs.flatMap(([cc, id]) => [cc, id >> 7, id & 127]), 0xf7],
};
/** The type of one of the unit's messages (TYPE), or null. A preset it sends has type 02 or 05, both with their number. */
export function kindOf(raw) {
  if (!raw || raw.length < 17 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[3], n = raw.length;
  if (t === TYPE.request || t === TYPE.set) return n === 17 ? t : null;
  if (t === TYPE.map) return raw[4] === 1 ? TYPE.request : raw[4] === 0 && n === 17 + 3 * raw[5] ? t : null;
  if (t === TYPE.global) return n === DATA + GDUMP * 3 + 1 ? t : null;
  if (t === TYPE.panel) return n === PRESET_MSG ? t : null;
  if (t === TYPE.preset || t === TYPE.current) return n === PRESET_MSG && raw[5] < 2 ? TYPE.preset : null;
  if (t === TYPE.bank || t === TYPE.both) return blocks(raw).length ? t : null;
  return null;
}
export const numberOf = (raw) => (raw[5] << 7) | raw[6];
/** Presets in one message: words start with 4x; between the presets stand zeros and a 01. */
function blocks(raw) {
  const o = [];
  let at = 15;
  for (;;) {
    while (at < raw.length && raw[at] === 0) at++;
    if (raw[at] !== 1) return raw[at] === 0xf7 ? o : [];
    let end = ++at;
    while (end < raw.length && raw[end] >= 0x40 && raw[end] < 0x50) end += 3;
    if (end - at === WORDS * 3) o.push(at);
    at = end;
  }
}
/** What the unit makes of a preset of an older system (3E1551, 3E148F). */
export function migrate(d) {
  const v = getAt(d, 0x18), o = Uint8Array.from(d);
  // note 127 is none, in any format
  let none = false;
  for (let i = 0x1c; i < 0x9c; i++) if ((u16(o, i) & 127) === 127) { put16(o, i, u16(o, i) & 0xff80); none = true; }
  if (v >= VERSION) return none ? closed(o) : o;
  const g = (i) => getAt(o, i), s = (i, x) => setAt(o, i, x);
  if (v < 2) for (const i of [0x6c, 0x6d]) s(i, g(i) > 0x39 ? g(i) - 2 : g(i) > 0x35 ? g(i) - 1 : g(i));
  if (v < 3) s(0xb5, FULL);
  if (v < 4) s(0xb6, 0x2000);
  if (v < 5) {
    s(0x56, (u16(o, 0x10) >> 10) & 7); put16(o, 0x10, u16(o, 0x10) & ~0x1c00);
    for (const [sync, rng] of [[0x37, 0x45], [0x39, 0x46]]) if (g(sync)) { if (g(rng) === 2) s(rng, 1); } else s(sync, 0);
    for (const [pgm, to] of [[0x6c, 0x5b], [0x6d, 0x5c]]) if (g(pgm) === 0x56 && g(to) === 6) { s(to, 1); s(pgm, 0); }
  }
  if (v < 6) {
    for (const i of [0x58, 0x59]) if (g(i) > 5) s(i, 0);
    for (const i of [0xb8, 0xb9, 0xba, 0xbb]) s(i, 0);
    for (const i of [0xbe, 0xc3, 0xc4]) s(i, 1);
    if (g(0x57) === 4) { s(0x23, 0); s(0x24, 0); s(0x5d, 1); s(0x5a, 3); }
    for (let i = 0; i < STEPS; i++) { put16(o, 0x1c + i, u16(o, 0x1c + i) & 0xff7f); const b = u16(o, 0x5c + i); put16(o, 0x5c + i, ((0x80 + (b >> 9)) << 8) | (b & 127)); }
    put16(o, 0x9c, ((u16(o, 0x9c) >> 8) & 63) << 6);
  }
  s(0x51, g(0x51) ? g(0x51) - 1 : 2); s(0x50, g(0x50) ? g(0x50) - 1 : 2); s(0x41, 1);
  return closed(o);
}
export const decodePreset = (raw) => migrate(unpack(raw, DATA, WORDS));
export const decodeMany = (raw) => blocks(raw).map((at) => migrate(unpack(raw, at, WORDS)));
export const decodeGlobal = (raw) => unpack(raw, DATA, GWORDS);
export const presetName = (d) => range(NAME_LEN).map((i) => (d[i] >= 0x20 && d[i] < 0x7f ? String.fromCharCode(d[i]) : ' ')).join('').trimEnd();
export function putName(d, text) {
  const o = Uint8Array.from(d), t = String(text ?? '');
  for (let i = 0; i < NAME_LEN; i++) { const c = t.charCodeAt(i); o[i] = c >= 0x20 && c < 0x7f ? c : 0x20; }
  return o;
}

// ------------------------------------------------------------------ the controllers as delivered: [controller, parameter]
const DELIVERED = [[1, 0x02], [3, 0x17], [4, 0x2d], [5, 0x11], [7, 0x95], [8, 0x30], [9, 0x50], [11, 0x2e], [12, 0x57], [13, 0x58], [14, 0x54], [15, 0x46], [16, 0x47], [17, 0x45], [18, 0x65],
  [19, 0x63], [20, 0x2c], [21, 0x64], ...range(5).map((i) => [22 + i, 0x68 + i]), [27, 0x67], ...range(4).map((i) => [28 + i, 0x7f + i]), [65, 0x16], [69, 0x0b], [70, 0x2f], [71, 0x28], [72, 0x41],
  [73, 0x0a], [74, 0x4f], [75, 0x53], [76, 0x18], [77, 0x51], [78, 0x31], [79, 0x70], [80, 0x86], [81, 0x52], [82, 0x72], [83, 0x88], [85, 0x13], [86, 0x6f], [87, 0x85], [88, 0x48], [89, 0x97],
  [90, 0x03], [91, 0x2a], [92, 0x43], [93, 0x1a], [94, 0x15], [95, 0x33], [102, 0x12], [103, 0x6d], [104, 0x83], [105, 0x6e], [106, 0x84], [107, 0x9a], [108, 0x9b], [109, 0x66], [110, 0x56],
  [111, 0x55], [112, 0x71], [113, 0x87], [114, 0x59], [115, 0x5c], [116, 0x5d], [117, 0x60], [118, 0x61], [119, 0x9d]];
const CC_OF = new Map(DELIVERED.map(([cc, id]) => [id, cc]));

// ------------------------------------------------------------------ preset parameters
export const G = { osc1: 'Oscillator 1', osc2: 'Oscillator 2', mixer: 'Mixer', glide: 'Glide', keys: 'Keys and bend', mod1: 'Mod 1', mod2: 'Mod 2', filter: 'Filter', fenv: 'Filter envelope', aenv: 'Amplifier envelope', out: 'Output', arp: 'Arpeggiator and sequencer', steps: 'Steps', cv: 'CV inputs', rest: 'Reserved' };
const place = (i) => { const [w, , n] = PLACE.get(i); return { index: i, offset: 2 * w, size: 2, min: 0, max: n > 13 ? FULL : (1 << n) - 1, get: (d) => getAt(d, i), set: (d, v) => setAt(d, i, v) }; };
const row = (id, i, group, label, more) => [`p${hex2(id)}`, group, label, { ...place(i), id, ...(CC_OF.has(id) ? { cc: CC_OF.get(id) } : {}), ...more }];
const knob = (id, i, group, label, more = percent) => row(id, i, group, label, { control: 'knob', wide14: true, ...more });
const pick = (id, i, group, label, options, more = {}) => row(id, i, group, label, { max: options.length - 1, ...list(options), ...more });
const flag = (id, i, group, label, help) => pick(id, i, group, label, ONOFF, help ? { help } : {});
const numbered = (lo, n, sign) => range(n).map((i) => [i, sign && lo + i > 0 ? `+${lo + i}` : String(lo + i)]);
const clip = (x) => Math.max(0, Math.min(FULL, Math.round(x)));
const num = (t) => { const x = parseFloat(t); return Number.isFinite(x) ? x : null; };

const time = curve(1, 10000, ms, readMs);
const LFO_BASE = [0.01, 0.1, 1], LFO_K = 0.00041973;
const lfoRate = (rng) => (d) => curve(LFO_BASE[Math.min(2, getAt(d, rng))], Math.exp(FULL * LFO_K), hz, readHz);
/** Arpeggiator: the length of a beat falls in straight lines between these points, 2048 apart. */
const BEAT = [30, 6, 2, 1, 0.5, 0.4, 0.3333, 0.27273, 0.214286];
const bpm = (v) => { const i = Math.min(7, v >> 11), f = (v - i * 2048) / 2048; return 60 / (BEAT[i] + (BEAT[i + 1] - BEAT[i]) * f); };
const tempo = {
  format: (v) => `${bpm(v).toFixed(1)} BPM`,
  parse: (t) => { const x = num(t); if (!(x > 0)) return null; let a = 0, b = FULL; while (b - a > 1) { const m = (a + b) >> 1; if (bpm(m) < x) a = m; else b = m; } return Math.abs(bpm(a) - x) <= Math.abs(bpm(b) - x) ? a : b; },
};
/** Around the middle on the unit's own curve x / (a - b x): `top` at the end. */
const bent = (top, unit, digits, a, b) => ({
  format: (v) => { const x = Math.max(-1, Math.min(1, (v - 8192) / 8191)), y = (top * x) / (a - b * Math.abs(x)); return Math.abs(y) < 10 ** -digits / 2 ? `0 ${unit}` : `${y > 0 ? '+' : ''}${y.toFixed(digits)} ${unit}`; },
  parse: (t) => { const y = num(t); if (y === null) return null; const q = Math.min(1, Math.abs(y) / top); return clip(8192 + (Math.sign(y) * 8191 * a * q) / (1 + b * q)); },
});
const amount = around(100, '%', 1);
const wave = { ...percent, help: 'Triangle, sawtooth, square, narrow pulse, from left to right' };
/** Oscillator 2 reaches further with hard sync, or in duo mode when no key moves it. */
export const osc2Span = (d) => (getAt(d, 0x3e) || (getAt(d, 0x3d) && !getAt(d, 0x49)) ? 36 : 7);
const osc2Tune = (d) => bent(osc2Span(d), 'st', 2, 1.5, 0.5);

export const DESTINATION = ['EG TIMES', 'FILT RES', 'FILT DRV', 'FILT SLP', 'F EG AMT', 'F KB AMT', 'OSC1 LEV', 'SUB LEV', 'OSC2 LEV', 'EXFB LEV', 'OSC1 ON', 'SUB ON', 'OSC2 ON', 'NOISE ON', 'EXTFB ON', 'ARP RATE',
  'ARP CKDV', 'ARP RNGE', 'ARP BKFT', 'ARP BFMD', 'ARP INV', null, 'ARP GLEN', 'ARP ON', 'GLD TIME', 'GLD OSC', 'GLD TYPE', 'GLD GATE', 'GLD LGTO', 'GLD ON', 'LFO1CKDV', 'LFO1RNGE', 'LFO1SYNC', 'LFO1KBRS', null, null,
  'LFO1KTRK', 'MOD1PAMT', 'MOD1FAMT', 'MOD1PGMA', 'MOD1PDST', 'LFO2CKDV', 'LFO2RNGE', 'LFO2SYNC', 'LFO2KBRS', null, null, 'LFO2KTRK', 'MOD2PAMT', 'MOD2FAMT', 'MOD2PGMA', 'MOD2PDST', 'OSC1 OCT', 'OSC2SYNC', 'OSCKBRST',
  'OSC2 OCT', 'OSC2KCTL', 'OSC2 DUO', 'OSC2FREQ', 'OSC2BEAT', 'F EG ATK', 'F EG DCY', 'F EG SUS', 'F EG REL', 'F EG DLY', 'F EG HLD', 'FEG VAMT', 'FEG KTRK', 'FEG MTRG', 'FEG RST', 'FEG SYNC', 'FEG LOOP', 'FEG LTCH',
  'A EG ATK', 'A EG DCY', 'A EG SUS', 'A EG REL', 'A EG DLY', 'A EG HLD', 'AEG VAMT', 'AEG KTRK', 'AEG MTRG', 'A EG RST', 'AEG SYNC', 'AEG LOOP', 'AEG LTCH', 'F CUTOFF', 'BEND UP', 'BEND DWN', 'ARP SWNG', 'LFO1SWNG',
  'LFO2SWNG', 'SQMODAMT', 'RTCHT CT', 'MODWHEEL'];
const dest = (...without) => DESTINATION.map((name, i) => [i, name]).filter(([i, name]) => name && !without.includes(i));
const PGM_DST = dest(0x5c, 0x5e), SEQ_DST = [[0x5e, 'MODWHEEL'], ...dest(0x56, 0x5e)];
const PGM_SRC = ['FILT EG', 'AMP EG', 'CONST ON', 'SINE LFO', 'NOIS.LFO', 'OSC1 PCH', 'OSC2 PCH', 'SEQ NOTE', 'SEQ VEL', 'SEQ MOD', 'PRESSURE', 'VELOCITY', 'KB TRACK'];
const MOD_SRC = ['Triangle', 'Square', 'Saw', 'Ramp', 'S&H', 'F EG / PGM'], CTRL4 = ['BREATH', 'FLT EG', 'AMP EG', 'LFO 1', 'LFO 2'];
const PAIR = ['Osc 1+2', 'Osc 1', 'Osc 2'], OCT = ["16'", "8'", "4'", "2'"], GATE = ['NOTES', 'EXT', 'BOTH'];
const CLOCK = 'Used with sync on';

const MOD = [[0x17, 0x94, 0x18, 0x45, 0x19, 0x37, 0x1a, 0x36, 0x1b, 0x61, 0x1e, 0x92, 0x23, 0x9e, 0x27, 0x5e, 0x28, 0x58, 0x29, 0x68, 0x2a, 0x5b, 0x2b, 0x6c, 0x2c, 0xa3, 0x2d, 0xa4, 0x2e, 0xa2, 0x2f, 0x47, 0xa6, 0xc3],
  [0x30, 0x9b, 0x31, 0x46, 0x32, 0x39, 0x33, 0x38, 0x34, 0x62, 0x37, 0x99, 0x3c, 0xa5, 0x40, 0x5f, 0x41, 0x59, 0x42, 0x69, 0x43, 0x5c, 0x44, 0x6d, 0x45, 0xaa, 0x46, 0xab, 0x47, 0xa9, 0x48, 0x48, 0xa7, 0xc4]];
function modRows(k) {
  const q = MOD[k], group = k ? G.mod2 : G.mod1, at = (n) => [q[2 * n], q[2 * n + 1], group], start = lfoRate(q[3]);
  return [
    pick(...at(8), 'Source', MOD_SRC, { help: 'S&H: sample and hold. F EG / PGM: the filter envelope, or the source PGM SRC picks' }),
    pick(...at(9), 'PGM SRC', PGM_SRC, { help: 'Heard with Source on F EG / PGM' }),
    knob(...at(0), 'LFO rate', { ...start(new Uint8Array(PSIZE)), dynamic: start }), pick(...at(1), 'LFO range', ['LO', 'MED', 'HI']),
    flag(...at(2), 'LFO sync', 'Follows the arpeggiator clock or MIDI clock at the clock division'), pick(...at(4), 'Clock division', DIVISIONS, { help: CLOCK }),
    flag(...at(3), 'LFO key reset'), knob(...at(5), 'LFO KBTRACK'), flag(...at(16), `LFO${k + 1} SWING`, 'A synced LFO follows the arpeggiator\'s swing'),
    knob(...at(13), 'Pitch amount', bent(60, 'st', 2, 5, 4)), pick(...at(15), 'Pitch destination', PAIR), knob(...at(14), 'Filter amount', bent(100, '%', 1, 5, 4)),
    pick(...at(10), 'Destination', [k ? 'LFO 1 rate' : 'LFO 2 rate', 'VCA level', 'Osc 1 wave', 'Osc 1+2 wave', 'Osc 2 wave', 'Noise level', 'EG times / PGM'], { help: 'Moved by the PGM amount. EG times / PGM: the destination PGM DST picks' }),
    knob(...at(12), 'PGM amount', bent(100, '%', 1, 13 / 3, 10 / 3)), pick(...at(11), 'PGM DST', PGM_DST, { max: 0x5d, help: 'Used with Destination on EG times / PGM' }),
    ...['MOD WHEEL', 'VELOCITY', 'AFTERTOUCH', 'CTRL4 AMT'].map((label, i) => knob(q[12] + i, q[13] + i, group, label, { ...amount, ...(i ? {} : { help: 'How much each controller sets the depth of this modulation' }) })),
    pick(...at(7), 'CTRL4 SRC', CTRL4),
  ];
}
const env = (group, [a, h], [d, dl], more, last) => [
  knob(...a[0], group, 'Attack', time), knob(...a[1], group, 'Decay', time), knob(...a[2], group, 'Sustain'), knob(...a[3], group, 'Release', time),
  knob(...d, group, 'Delay', { ...time, help: 'Before the attack' }), knob(...h, group, 'Hold', { ...time, help: 'Between attack and decay' }),
  knob(...dl[0], group, 'Velocity amount'), knob(...dl[1], group, 'KB amount', { ...share, help: 'Higher keys: shorter times' }), ...more, ...last,
];
const switches = (group, [multi, reset, sync, loop, latch, div, exp, gate]) => [
  flag(...multi, group, 'Multi trigger', 'Each note starts the envelope again, also in legato'), flag(...reset, group, 'Reset', 'The attack starts from zero'), flag(...loop, group, 'Loop'), flag(...latch, group, 'Latch', 'The envelope stays open'),
  flag(...sync, group, 'Sync', 'Delay and hold follow the clock, or a loop\'s length'), pick(...div, group, 'CLOCK DIV', DIVISIONS, { help: CLOCK }), flag(...exp, group, 'EXP.ATTACK'), pick(...gate, group, 'GATE SRC', GATE),
];

const STEP = (i) => {
  const a = 0x1c + i, b = 0x5c + i, bits = (w, at, n) => ({ offset: 2 * w, size: 2, min: 0, max: (1 << n) - 1, get: (d) => (u16(d, w) >> at) & ((1 << n) - 1), set: (d, v) => { const m = ((1 << n) - 1) << at; put16(d, w, (u16(d, w) & ~m) | ((v << at) & m)); } });
  const one = (k, label, spec, more = {}) => [`s${i}${k}`, G.steps, `Step ${i + 1} ${label}`, { ...spec, control: 'number', ...more }];
  return [one('n', 'note', { ...bits(a, 0, 7), max: 126 }), one('m', 'note 2', { ...bits(b, 0, 7), max: 126 }), one('v', 'velocity', bits(a, 8, 6), { format: (v) => String(2 * v), parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(63, Math.round(x / 2))); } }),
    ...[['r', 'rest', a, 14], ['t', 'tie', a, 15], ['c', 'ratchet', a, 7], ['k', 'skip', b, 7]].map(([k, label, w, at]) => one(k, label, bits(w, at, 1), { ...list(ONOFF) })),
    one('x', 'mod', bits(b, 8, 8), { format: (v) => String(v - 128), parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(255, Math.round(x) + 128)); } })];
};
const ends = (key, label, at, help) => [key, G.arp, label, { offset: 2 * 0x9c, size: 2, min: 0, max: 63, ...list(range(64).map((i) => String(i + 1))), get: (d) => (u16(d, 0x9c) >> at) & 63, set: (d, v) => put16(d, 0x9c, (u16(d, 0x9c) & ~(63 << at)) | ((v & 63) << at)), help }];
const held = (i, label) => [`w${hex2(i)}`, G.rest, label ?? `Word ${hex2(i).toUpperCase()}`, { offset: 2 * i, size: 2, min: 0, max: 0xffff, get: (d) => u16(d, i), set: (d, v) => put16(d, i, v), readOnly: true, hidden: true }];
const spare = (id, i) => [`x${hex2(i)}`, G.rest, id ? `Parameter ${hex2(id).toUpperCase()}` : i === 0x18 ? 'Format' : `Value ${hex2(i).toUpperCase()}`, { ...place(i), readOnly: true, hidden: true }];

// what a CV or gate input can move: a parameter, by the unit's own names
const CV_NAMES = { 0: 'Default', 0x03: 'ARP RATE', 0x04: 'ARP SYNC', 0x05: 'ARP RNGE', 0x06: 'ARP BKFT', 0x07: 'ARP BFMD', 0x08: 'ARP INV', 0x0a: 'ARP ON', 0x0b: 'ARPLATCH', 0x0c: 'ARP GLEN', 0x0d: 'ARP CKDV', 0x0f: 'ARP SWNG',
  0x11: 'GLD TIME', 0x12: 'GLD OSC', 0x13: 'GLD TYPE', 0x14: 'GLD GATE', 0x15: 'GLD LGTO', 0x16: 'GLD ON', 0x17: 'LFO1RATE', 0x18: 'LFO1RNGE', 0x19: 'LFO1SYNC', 0x1a: 'LFO1KBRS', 0x1b: 'LFO1CKDV', 0x1e: 'LFO1KTRK',
  0x2c: 'MOD1PGMA', 0x2d: 'MOD1PAMT', 0x2e: 'MOD1FAMT', 0x2f: 'MOD1PDST', 0x30: 'LFO2RATE', 0x31: 'LFO2RNGE', 0x32: 'LFO2SYNC', 0x33: 'LFO2KBRS', 0x34: 'LFO2CKDV', 0x37: 'LFO2KTRK', 0x45: 'MOD2PGMA', 0x46: 'MOD2PAMT',
  0x47: 'MOD2FAMT', 0x48: 'MOD2PDST', 0x4f: 'OSC1 OCT', 0x50: 'OSC1WAVE', 0x51: 'OSC2SYNC', 0x52: 'OSCKBRST', 0x53: 'OSC2 OCT', 0x54: 'OSC2WAVE', 0x55: 'OSC2KCTL', 0x56: 'OSC2 DUO', 0x57: 'OSC2FREQ', 0x58: 'OSC2BEAT',
  0x59: 'OSC1 LEV', 0x5a: 'OSC1 ON', 0x5b: 'SUB ON', 0x5c: 'SUB LEV', 0x5d: 'OSC2 LEV', 0x5e: 'OSC2 ON', 0x5f: 'NOISE ON', 0x60: 'NOIS LEV', 0x61: 'EXFB LEV', 0x62: 'EXTFB ON', 0x64: 'FILT RES', 0x65: 'FILT DRV', 0x66: 'FILT SLP',
  0x67: 'F EG AMT', 0x68: 'F KB AMT', 0x69: 'F EG ATK', 0x6a: 'F EG DCY', 0x6b: 'F EG SUS', 0x6c: 'F EG REL', 0x6d: 'F EG DLY', 0x6e: 'F EG HLD', 0x6f: 'FEG VAMT', 0x70: 'FEG KTRK', 0x71: 'FEG MTRG', 0x72: 'FEG RST',
  0x73: 'FEG SYNC', 0x74: 'FEG LOOP', 0x75: 'FEG LTCH', 0x7f: 'A EG ATK', 0x80: 'A EG DCY', 0x81: 'A EG SUS', 0x82: 'A EG REL', 0x83: 'A EG DLY', 0x84: 'A EG HLD', 0x85: 'AEG VAMT', 0x86: 'AEG KTRK', 0x87: 'AEG MTRG',
  0x88: 'A EG RST', 0x89: 'AEG SYNC', 0x8a: 'AEG LOOP', 0x8b: 'AEG LTCH', 0x99: 'RLEAS ON', 0x9a: 'BEND UP', 0x9b: 'BEND DWN', 0x9f: 'SQMODAMT', 0xa5: 'RTCHT CT', 0xfc: 'SUST PED', 0xfd: 'STEP ADV', 0xfe: 'ST1 RSET' };
const cvList = (ids) => ids.map((id) => [id, CV_NAMES[id]]);
const CV_ANY = cvList(Object.keys(CV_NAMES).map(Number).filter((id) => ![0x04, 0x0b, 0x99, 0xfc, 0xfd].includes(id)));
const CV_GATE = cvList([0, 0x04, 0x06, 0x07, 0x08, 0x0a, 0x0b, 0x14, 0x15, 0x16, 0x19, 0x1a, 0x32, 0x33, 0x51, 0x52, 0x56, 0x5a, 0x5b, 0x5e, 0x5f, 0x62, 0x71, 0x72, 0x73, 0x74, 0x75, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x99, 0xfd, 0xfc]);
const cv = (i, label, options, help) => [`cv${hex2(i)}`, G.cv, label, { ...place(i), ...list(options), ...(help ? { help } : {}) }];

const ROWS = [
  pick(0x4f, 0x53, G.osc1, 'Octave', OCT), knob(0x50, 0xb0, G.osc1, 'Wave', wave),
  pick(0x53, 0x54, G.osc2, 'Octave', OCT), knob(0x54, 0xb4, G.osc2, 'Wave', wave), knob(0x57, 0xb2, G.osc2, 'Frequency', { ...osc2Tune(new Uint8Array(PSIZE)), dynamic: osc2Tune, help: '7 semitones each way; 36 with hard sync, or in duo mode with KB CTRL on OFF' }),
  knob(0x58, 0xb1, G.osc2, 'Beat frequency', { ...around(3.5, 'Hz', 3), help: 'A steady beat against oscillator 1' }), flag(0x51, 0x3e, G.osc2, 'Hard sync'), flag(0x52, 0x3b, G.osc2, 'KB reset', 'Both oscillators start their wave with each note'),
  flag(0x56, 0x3d, G.osc2, 'Duo mode', 'Each oscillator plays its own key'), pick(0x55, 0x49, G.osc2, 'KB CTRL', ['OFF', 'LO', 'HI'], { help: 'In duo mode: the key oscillator 2 follows. OFF: it stays at its frequency' }),
  knob(0x59, 0xaf, G.mixer, 'Osc 1 level'), flag(0x5a, 0x3c, G.mixer, 'Osc 1'), knob(0x5c, 0xb7, G.mixer, 'Sub osc level'), flag(0x5b, 0x42, G.mixer, 'Sub osc'), knob(0x5d, 0xb3, G.mixer, 'Osc 2 level'), flag(0x5e, 0x3f, G.mixer, 'Osc 2'),
  knob(0x60, 0xae, G.mixer, 'Noise level'), flag(0x5f, 0x3a, G.mixer, 'Noise'), knob(0x61, 0x88, G.mixer, 'Feedback / ext level', { ...percent, help: 'Feedback when nothing is plugged into the external input' }), flag(0x62, 0x32, G.mixer, 'Feedback / ext'),
  flag(0x16, 0x35, G.glide, 'Glide'), knob(0x11, 0x8e, G.glide, 'Time'), pick(0x13, 0x44, G.glide, 'Type', ['LCR', 'LCT', 'EXP'], { help: 'Constant rate, constant time or exponential' }), pick(0x12, 0x43, G.glide, 'Oscillators', PAIR),
  flag(0x14, 0x33, G.glide, 'Gated', 'Stops when the key is let go'), flag(0x15, 0x34, G.glide, 'Legato', 'Only between overlapping notes'),
  pick(0x97, 0x56, G.keys, 'Keyboard octave', numbered(-2, 5, true)), pick(0x98, 0x52, G.keys, 'KB PRIORITY', ['LOW', 'HIGH', 'LAST'], { help: 'Used while the setting is on PRST' }), pick(0x9d, 0x67, G.keys, 'KB TRNSPOSE', numbered(-12, 25, true), { help: 'Semitones' }),
  pick(0x9a, 0x66, G.keys, 'BEND UP', numbered(0, 25), { help: 'Semitones' }), pick(0x9b, 0x65, G.keys, 'BEND DOWN', numbered(0, 25), { help: 'Semitones' }), pick(0x9c, 0x55, G.keys, 'BEND DEST', ['NONE', 'OSC 1', 'OSC 2', 'BOTH']),
  knob(0x02, 0x9d, G.keys, 'Mod wheel', { ...percent, help: 'Where the wheel stands when the preset is loaded' }),
  ...modRows(0), ...modRows(1),
  knob(0x63, 0x89, G.filter, 'Cutoff', { ...curve(20, 1000, hz, readHz), help: 'By the panel scale, 20 Hz to 20 kHz' }), knob(0x64, 0x8d, G.filter, 'Resonance'), knob(0x65, 0x8a, G.filter, 'Multidrive'), pick(0x66, 0x4a, G.filter, 'Slope', ['6 dB', '12 dB', '18 dB', '24 dB']),
  knob(0x67, 0x8b, G.filter, 'EG amount', amount), knob(0x68, 0x8c, G.filter, 'KB amount', { ...share, help: 'The filter follows the keys' }),
  ...env(G.fenv, [[[0x69, 0x7d], [0x6a, 0x7f], [0x6b, 0x86], [0x6c, 0x84]], [0x6e, 0x82]], [[0x6d, 0x81], [[0x6f, 0x87], [0x70, 0x83]]], switches(G.fenv, [[0x71, 0x2e], [0x72, 0x2f], [0x73, 0x30], [0x74, 0x2d], [0x75, 0x2c], [0x76, 0x63], [0x78, 0x29], [0x7e, 0x50]]), []),
  ...env(G.aenv, [[[0x7f, 0x70], [0x80, 0x72], [0x81, 0x79], [0x82, 0x77]], [0x84, 0x75]], [[0x83, 0x74], [[0x85, 0x7a], [0x86, 0x76]]], switches(G.aenv, [[0x87, 0x1f], [0x88, 0x20], [0x89, 0x21], [0x8a, 0x1e], [0x8b, 0x1d], [0x8c, 0x64], [0x8e, 0x1a], [0x94, 0x51]]), [flag(0x99, 0x41, G.aenv, 'RLEAS ON', 'Off: the sound ends with the key. The unit switches it on again whenever it loads a preset')]),
  knob(0x9e, 0xb5, G.out, 'PRESET VOL', { ...percent, help: 'Before the panel\'s volume knob' }), ['cat', G.out, 'CAT', { ...place(0x19), ...list(['MISC', 'CLASSIC', 'DUO', 'DRONE', 'NOISE', 'BASS', 'LEAD', 'BRASS', 'WOODWIND', 'SOUND FX', 'KEYS', 'ORGANS', 'SYNC', 'STRINGS', 'PADS', 'EVOLVING', 'DISTORTED', 'VOX', 'ARP', 'SEQUENCE', 'PERCUSSION', 'USER']), max: 21, help: 'The category the unit sorts its presets by' }],
  pick(0x09, 0x57, G.arp, 'Pattern', ['UP', 'DOWN', 'ORDER', 'RANDOM', 'SEQ', 'REC'], { help: 'SEQ plays the steps on the Steps page' }), flag(0x0a, 0x26, G.arp, 'On'), flag(0x0b, 0x25, G.arp, 'Latch', 'Goes on after the keys are let go'), knob(0x03, 0x7c, G.arp, 'Rate', tempo),
  flag(0x04, 0x27, G.arp, 'Sync', 'Follows MIDI clock at the clock division'), pick(0x0d, 0x60, G.arp, 'CLOCK DIV', DIVISIONS, { help: CLOCK }), pick(0x05, 0x5a, G.arp, 'Octave range', numbered(-3, 7, true)), flag(0x06, 0x23, G.arp, 'Back / forth'), flag(0x08, 0x24, G.arp, 'Invert'),
  pick(0x07, 0x5d, G.arp, 'END NOTES', ['ONCE', 'TWICE'], { help: 'With back / forth: how often the first and last note play' }), knob(0x0c, 0x7b, G.arp, 'GATE LENGTH'), knob(0x0f, 0xb6, G.arp, 'SWING', { ...percent, format: (v) => `${((v * 100) / 16384).toFixed(1)} %`, parse: (t) => { const x = num(t); return x === null ? null : clip((x * 16384) / 100); }, help: '50 %: even' }),
  flag(0x10, 0x28, G.arp, 'STEP1 RESET', 'LFOs start again with the first step'), pick(0xa5, 0xbe, G.arp, 'RATCHET CNT', numbered(1, 8), { help: 'How often a step with Ratchet on repeats' }),
  ends('sstart', 'START NOTE', 0, 'The first step of the sequence'), ends('send', 'END NOTE', 6, 'The last step of the sequence'),
  pick(0xa0, 0xb9, G.arp, 'MOD DST', SEQ_DST, { max: 0x5e, help: 'What the Mod row of the steps moves' }), knob(0x9f, 0xb8, G.arp, 'SEQ MOD AMT'), flag(0xa1, 0xba, G.arp, 'SEQ MOD ONLY', 'The steps move their destination and play no notes'), flag(0xa2, 0xbb, G.arp, 'MODWHL CTRL', 'The mod wheel sets the amount'),
  ...range(STEPS).flatMap(STEP),
  cv(0xc8, 'PITCH', CV_ANY, 'Used while PER PRESET is on (Settings page)'), cv(0xc9, 'VOLUME', CV_ANY), cv(0xca, 'GATE', CV_GATE), cv(0xcb, 'GATE INVERT', ONOFF),
  // read by no code that makes sound, or kept by the unit itself: they stay as they are
  ...[[0x0e, 0x4b], [0x1c, 0x4c], [0x1d, 0x93], [0x1f, 0x91], [0x20, 0x8f], [0x21, 0x90], [0x22, 0x95], [0x35, 0x4d], [0x36, 0x9a], [0x38, 0x98], [0x39, 0x96], [0x3a, 0x97], [0x3b, 0x9c], [0x49, 0x6a], [0x4a, 0x6e], [0x4b, 0xac], [0x4c, 0x6b], [0x4d, 0x6f], [0x4e, 0xad], [0x77, 0x31], [0x79, 0x2a], [0x7a, 0x7e], [0x7b, 0x80],
    [0x7c, 0x2b], [0x7d, 0x85], [0x8d, 0x22], [0x8f, 0x71], [0x90, 0x1b], [0x91, 0x73], [0x92, 0x1c], [0x93, 0x78], [0x99, 0x40], [0xa3, 0xbc], [0xa4, 0xbd], [0x00, 0x18], [0x00, 0x4e], [0x00, 0x4f]].map(([id, i]) => spare(id, i)),
  held(0x9d), ...range(0xf1 - 0xe7).map((i) => held(0xe7 + i)), held(WORDS - 1, 'Checksum'),
];
const SECTION = { osc1: 'sound', osc2: 'sound', mixer: 'sound', glide: 'sound', keys: 'sound', mod1: 'mod', mod2: 'mod', filter: 'filter', fenv: 'filter', aenv: 'amp', out: 'amp', cv: 'amp', rest: 'amp', arp: 'seq', steps: 'steps' };
export const presetParams = table(ROWS, Object.fromEntries(Object.entries(SECTION).map(([k, v]) => [G[k], v])));
const byKey = new Map(presetParams.map((p) => [p.key, p]));
const byId = new Map(presetParams.filter((p) => p.id !== undefined).map((p) => [p.id, p]));

export const first = (d) => byKey.get('sstart').get(d), last = (d) => byKey.get('send').get(d);
/** The 64 steps as lanes; the steps after the last one are dim. */
export const stepGrid = {
  wide: true, note: 'Played with Pattern on SEQ and On, while a key is held. A change here sends the whole preset to the unit.',
  pattern: ({ data }) => {
    const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], note = (v) => (v ? `${NOTE[v % 12]}${Math.floor(v / 12) - 1}` : '');
    const lane = (k, label, more) => ({ kind: 'bar', label, steps: range(STEPS).map((i) => byKey.get(`s${i}${k}`)), min: 0, zero: 0, end: () => last(data) + 1, ...more });
    const on = { max: 1, height: 24, names: ['-', '■'] };
    return {
      length: STEPS, end: last(data) + 1,
      lanes: [lane('n', 'Note', { max: 126, input: 'note', octave: -1, show: note, hint: 'A note name or number; 0: none' }), lane('m', 'Note 2', { max: 126, input: 'note', octave: -1, show: note, hint: 'The second key of duo mode; 0: none' }),
        lane('v', 'Velocity', { max: 63, show: (v) => String(2 * v) }), lane('r', 'Rest', on), lane('t', 'Tie', on), lane('c', 'Ratchet', on), lane('k', 'Skip', on), lane('x', 'Mod', { max: 255, zero: 128, offset: -128, show: (v) => String(v - 128) })],
    };
  },
};

/** The unit's own plain preset, "Init Preset". */
export function initPreset() {
  const d = new Uint8Array(PSIZE);
  for (const [i, v] of [[0x0d, 0x2848], [0x0e, 0x50d], [0x0f, 0x800e], [0x10, 0x35a], [0x11, 0xc0], [0x12, 0x3000], [0x13, 0x340a], [0x14, 0x84d], [0x15, 0x0c], [0x1a, 0x308f], ...range(STEPS).map((i) => [0x5c + i, 0x8000]),
    ...[0x9f, 0xa9, 0xaa, 0xac, 0xb9, ...range(13).map((i) => 0xcd + i), 0xdf, 0xe0, 0xe4].map((i) => [i, 0x2000]), ...[0xa0, 0xa8, 0xad, 0xba, 0xdd].map((i) => [i, 0x1000]), ...[0xa7, 0xb7, 0xcc, 0xe3].map((i) => [i, FULL]),
    [0xb5, 0x800], [0xc2, 0x2700], [0xc9, 0xd49], [0xde, 0x1789], [0xe2, 0x1789]]) put16(d, i, v);
  return closed(putName(d, 'Init Preset'));
}

// ------------------------------------------------------------------ live edits: NRPN 400 + parameter
const NRPN = 400;
export const nrpn = (ch, number, v) => [[99, number >> 7], [98, number & 127], [6, v >> 7], [38, v & 127]].map(([cc, x]) => [0xb0 | ch, cc, x]);
/** The messages that bring p to its value in d; null when only the whole panel can. */
export const editOf = (p, d, channel) => (p.id === undefined ? null : nrpn(channel, NRPN + p.id, p.get(d)));
const SYNCED = new Map([[0x17, [0x19, 0x1b]], [0x30, [0x32, 0x34]], [0x03, [0x04, 0x0d]]]); // a rate's controller moves the clock division while it is synced
/** The preset after a controller of the unit's (`st` keeps what came before); null when it moves nothing. */
export function withControl(d, st, map, cc, v) {
  const change = (p, x) => { const o = Uint8Array.from(d); p.set(o, Math.max(0, Math.min(p.max, x))); return o; };
  if (cc === 99) { st.hi = v; return null; }
  if (cc === 98) { st.lo = v; return null; }
  // the unit leaves out what has not changed since the last message
  if (cc === 6 || cc === 38) {
    if (cc === 6) st.msb = v; else st.lsb = v;
    const p = byId.get(((st.hi ?? 0) << 7 | (st.lo ?? 0)) - NRPN);
    if (!p || st.msb === undefined) return null;
    return change(p, (st.msb << 7) | (st.lsb ?? 0));
  }
  const fine = cc >= 32 && cc < 64, own = fine ? cc - 32 : cc;
  let p = byId.get(map[own]);
  if (!p) return null;
  const s = SYNCED.get(p.id);
  if (s && byId.get(s[0]).get(d)) p = byId.get(s[1]);
  if (p.max === FULL) return change(p, fine ? (p.get(d) & ~127) | v : v << 7);
  return fine ? null : change(p, Math.floor((v * (p.max + 1)) / 128 + 0.5));
}

// ------------------------------------------------------------------ the controller map: for each controller its parameter, 0 = none
export function initMap() { const d = new Uint8Array(MSIZE); for (const [cc, id] of DELIVERED) d[cc] = id; return d; }
// 2 (breath), 6 and 68 (legato) take a parameter but keep their own work: they move nothing else
const LOW = range(31).map((i) => i + 1).filter((n) => n !== 2 && n !== 6), HIGH = [...range(31).map((i) => 65 + i).filter((n) => n !== 68), ...range(18).map((i) => 102 + i)];
const nameOf = (p) => `${p.group}: ${p.label}`;
const OTHER = [[0x95, 'Output: Master volume']];
const CHOICES = [[0, 'None'], ...[...byId.values()].filter((p) => !p.readOnly).map((p) => [p.id, nameOf(p)]), ...OTHER].sort((a, b) => (a[0] && b[0] ? a[1].localeCompare(b[1]) : a[0] - b[0]));
export const MG = { low: 'Controllers 1-31 (fine)', high: 'Controllers 65-95', top: 'Controllers 102-119', rest: 'Reserved' };
/** A parameter has one controller: the unit takes it off the one it had. */
const own = (cc) => ({ get: (d) => d[cc], set: (d, v) => { if (v) for (let i = 0; i < MSIZE; i++) if (d[i] === v) d[i] = 0; d[cc] = v; } });
export const mapParams = [
  ...LOW.map((cc) => ({ key: `c${cc}`, group: MG.low, label: String(cc), offset: cc, options: CHOICES, control: 'list', ...own(cc) })),
  ...HIGH.map((cc) => ({ key: `c${cc}`, group: cc < 96 ? MG.high : MG.top, label: String(cc), offset: cc, options: CHOICES, control: 'list', ...own(cc) })),
  ...range(MSIZE).filter((cc) => !LOW.includes(cc) && !HIGH.includes(cc)).map((cc) => ({ key: `c${cc}`, group: MG.rest, label: `Controller ${cc}`, offset: cc, readOnly: true, hidden: true })),
];
export function decodeMap(raw) { const d = new Uint8Array(MSIZE); for (let i = 16; i + 2 < raw.length - 1; i += 3) d[raw[i] & 127] = (raw[i + 1] << 7) | raw[i + 2]; return d; }
const mine = [...LOW, ...HIGH];
export const mapOne = (d, cc) => M.map([[cc, d[cc]]]);
/** Every controller: the ones without a parameter first, so that none is taken off again. */
export const mapAll = (d) => M.map([...mine.filter((cc) => !d[cc]), ...mine.filter((cc) => d[cc])].map((cc) => [cc, d[cc]]));
export const mapPairs = (d) => range(120).filter((cc) => d[cc]).map((cc) => [cc, d[cc]]);

// ------------------------------------------------------------------ settings
const PORTS = ['OFF', 'DIN', 'USB', 'BOTH'], CH = range(16).map((i) => String(i + 1));
const S = { midi: 'MIDI', keys: 'Keys', panel: 'Panel', load: 'Presets', clock: 'Clock and sequencer', filters: 'Out filters', local: 'Local control', cv: 'CV mapping', chain: 'Poly chain' };
const set = (key, i, id, group, label, options, more = {}) => [key, group, label, { offset: 2 * i, size: 2, min: 0, max: options.length - 1, id, get: (d) => u16(d, i), set: (d, v) => put16(d, i, v), ...list(options), ...more }];
const keep = (i, label) => [`g${i}`, G.rest, label ?? `Word ${i}`, { offset: 2 * i, size: 2, min: 0, max: 0xffff, get: (d) => u16(d, i), set: (d, v) => put16(d, i, v), readOnly: true, hidden: true }];
const G_ROWS = [
  set('chin', 0x1e, 0x18, S.midi, 'IN CHANNEL', [...CH, 'ALL']), set('chout', 0x1f, 0x19, S.midi, 'OUT CHANNEL', CH),
  set('inports', 0x1a, 0x14, S.midi, 'IN PORTS', PORTS, { help: 'Without the port the editor is on, notes and Play do nothing' }), set('outports', 0x1b, 0x15, S.midi, 'OUT PORTS', PORTS),
  set('echousb', 0x1c, 0x16, S.midi, 'ECHO USB IN', PORTS), set('echodin', 0x1d, 0x17, S.midi, 'ECHO DIN IN', PORTS),
  set('pcin', 0x19, 0x13, S.midi, 'RCV PGM CHG', ONOFF, { help: 'Off: Play does nothing' }), set('pcout', 0x18, 0x12, S.midi, 'SEND PGM CHG', ONOFF),
  set('knobs', 0x23, 0x1d, S.midi, 'KNB NRPN/CC', ['CC', 'NRPN'], { help: 'What the unit\'s knobs send. The editor follows both; NRPN brings every value and exact ones' }), set('bits', 0x24, 0x1e, S.midi, 'CC FORMAT', [[0, '7-BIT'], [1, '14-BIT'], [2, '7-BIT, some 14-BIT']], { help: 'The third choice has no text on the display' }),
  set('fkeys', 0x20, 0x1a, S.filters, 'KEYS', ONOFF), set('fwheels', 0x21, 0x1b, S.filters, 'WHEELS', ONOFF), set('fpanel', 0x22, 0x1c, S.filters, 'PANEL', ONOFF, { help: 'Off: knobs turned on the unit are not seen here' }),
  set('lkeys', 0x2c, 0x1f, S.local, 'KEYS', ONOFF), set('lwheels', 0x2d, 0x20, S.local, 'WHEELS', ONOFF), set('lpanel', 0x2e, 0x21, S.local, 'PANEL', ONOFF),
  set('prio', 7, 0x01, S.keys, 'KB PRIORITY', ['LOW', 'HIGH', 'LAST', 'PRST'], { help: 'PRST: each preset\'s own' }), set('scale', 3, 0x29, S.keys, 'SCALE NUMBER', range(32).map(String), { help: 'The tuning scale in use. 0: equal temperament' }),
  set('ref', 0x10, 0x0a, S.keys, 'REF NOTE', ['FIRST', 'MID C'], { help: 'The key that plays a sequence as written: its first note, or note 48' }), ['variance', S.keys, 'VARIANCE', { offset: 2 * 0x39, size: 2, min: 0, max: 4000, id: 0x35, control: 'number', format: (v) => `${(v / 10).toFixed(1)} c`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(4000, Math.round(x * 10))); }, get: (d) => u16(d, 0x39), set: (d, v) => put16(d, 0x39, v), help: 'Small random pitch differences from note to note, in cents' }],
  set('pot', 6, 0x00, S.panel, 'POT MODE', ['ABS', 'THRU', 'RLTV'], { help: 'What a knob does when it stands elsewhere than the stored value' }), set('wrap', 0x0f, 0x09, S.panel, 'MENU WRAP', ONOFF), set('fine', 8, 0x30, S.panel, 'FINE TUNE', ['TUNE', 'EDIT'], { help: 'What the FINE TUNE knob does outside the menus' }),
  ['contrast', S.panel, 'CONTRAST', { offset: 2, size: 2, min: 0, max: 127, id: 0x2a, control: 'number', help: '0-127; the display shows it as a percentage', get: (d) => u16(d, 1), set: (d, v) => put16(d, 1, v) }],
  set('wheel', 0x0b, 0x05, S.load, 'PRESET MWHL', ONOFF, { help: 'On: a preset sets the mod wheel' }), set('delay', 0x3f, 0x3b, S.load, 'DLAY PGM CHG', ONOFF, { help: 'On: a preset called while a sequence plays waits for its end' }),
  set('chase', 0x14, 0x0e, S.load, 'SEQ PG CHASE', ONOFF, { help: 'The display follows the step that plays' }),
  set('clock', 0x37, 0x33, S.clock, 'SEND CLOCK', ['OFF', 'ARP', 'ON']), set('start', 0x38, 0x34, S.clock, 'SEND ST/STP', ONOFF), set('spp', 0x41, 0x3d, S.clock, 'FOLLOW SPP', ONOFF, { help: 'The song position of a sequencer' }),
  set('seqout', 0x33, 0x02, S.clock, 'MIDI OUTPUT', ['SEQ', 'KEYS'], { help: 'While the arpeggiator or a sequence runs: its notes, or the keys pressed' }), set('phase', 0x12, 0x0c, S.clock, 'PHASE RESET', ONOFF), set('latch', 0x40, 0x3c, S.clock, 'LATCH RSTRT', ONOFF),
  set('cvpitch', 0x3b, 0x37, S.cv, 'PITCH', CV_ANY, { max: 0xfe }), set('cvvol', 0x3a, 0x36, S.cv, 'VOLUME', CV_ANY, { max: 0xfe }), set('cvgate', 0x3c, 0x38, S.cv, 'GATE', CV_GATE, { max: 0xfe }), set('cvinv', 0x3d, 0x39, S.cv, 'GATE INVERT', ONOFF),
  set('cvpre', 0x3e, 0x3a, S.cv, 'PER PRESET', ONOFF, { help: 'On: every preset brings its own four values' }),
  set('polyn', 0x16, 0x10, S.chain, 'POLY NUMBER', ['Off', ...CH], { help: 'This unit\'s place in a chain of Moog units' }), set('polymax', 0x15, 0x0f, S.chain, 'POLY MAX', CH),
  // trimmed at the factory, kept by the unit itself, or without a text on the display
  keep(0, 'Settings mark'), ...[[0x25, 'Trim 1'], [0x26, 'Trim 2'], [0x27, 'Trim 3'], [0x28, 'Trim 4'], [0x29, 'Pressure MINIMUM'], [0x2a, 'Pressure MAXIMUM'], [0x2b, 'Pressure SLEW']].map(([i, t]) => keep(i, t)),
  ...[2, 4, 5, 9, 0x0a, 0x0c, 0x0d, 0x0e, 0x11, 0x13, 0x17, 0x2f, 0x30, 0x31, 0x32, 0x34, 0x35, 0x36].map((i) => keep(i)),
];
export const globalParams = table(G_ROWS);
/** The settings of a unit without any stored. */
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  for (const [i, v] of [[0, 0x420], [1, 0x40], [5, 1], [7, 2], [8, 1], ...[0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x11, 0x14, 0x17, 0x18, 0x19, 0x20, 0x21, 0x22, 0x2c, 0x2d, 0x2e, 0x2f, 0x37, 0x38, 0x40, 0x41].map((i) => [i, 1]), [0x15, 2], [0x1a, 3], [0x1b, 3],
    [0x25, 0x3520], [0x26, 0x3520], [0x27, 0x186a], [0x28, 0x2000], [0x29, 0xc8], [0x2a, 0x2000], [0x2b, 0xc8], [0x30, 2], [0x36, 0x52]]) put16(d, i, v);
  return d;
}
/** One setting as the unit takes it at once and stores it. */
export const settingOf = (p, d) => (p.readOnly ? null : [M.set(p.id, p.get(d))]);
/** All settings one by one: the unit's own trim values stay out of it. */
export const settingsOf = (d) => globalParams.filter((p) => !p.readOnly).flatMap((p) => settingOf(p, d) ?? []);
export const useTuning = (n) => [M.set(0x29, n)];
