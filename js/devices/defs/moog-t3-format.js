// Moog Taurus 3: the words of a preset and of the settings, its SysEx and its controllers.
// Read from its own system 2.0.2 run in an emulator (tools/moog/tau/check_tau.mjs). Every word: docs/devices/moog-taurus-3.md.
//
// F0 04 07 <type> 01 ..., no device ID and no channel. A header of 16 bytes, zeros and a 01, then 16-bit words of three bytes
// (4x with bits 15-12, bits 11-6, bits 5-0). The unit takes whatever stands between two words as filling.
// Never sent: type 00 (firmware), 07 (settings alone: its receiver writes to the wrong place), 09 (writes over the factory
// presets kept inside). Types 02 and 04 are stored over the preset selected now: read only.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { u16, put16 } from './moog-codebox.js';

export { u16, put16 };
export const WORDS = 70, GWORDS = 31, PRESETS = 52;
export const PSIZE = 2 * WORDS, GSIZE = 2 * GWORDS;
const range = (n) => Array.from({ length: n }, (_, i) => i);
/** A preset's place as the display writes it: A1-A4 ... M1-M4. */
export const slotName = (i) => `${String.fromCharCode(65 + (i >> 2))}${(i & 3) + 1}`;

// ------------------------------------------------------------------ names
export const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz!#$%&()*?@';
export const NAME_LEN = 12;
export const presetName = (d) => range(NAME_LEN).map((i) => CHARS[u16(d, 1 + i)] ?? ' ').join('').trimEnd();
export function putName(d, text) {
  const o = Uint8Array.from(d), t = String(text ?? '');
  for (let i = 0; i < NAME_LEN; i++) put16(o, 1 + i, Math.max(0, CHARS.indexOf(t[i] ?? ' ')));
  return o;
}

// ------------------------------------------------------------------ old presets
const FORMAT = 0xca, VERSION = 0x43, SUM = 0x45;
const step = (v, tops) => { const i = tops.findIndex((t) => v <= t); return i < 0 ? tops.length : i; };
/** A preset written by an older system, turned into today's the way the unit does it (30901B). */
export function migrate(d) {
  const v = u16(d, VERSION);
  if (v >= 0xc8 && v <= FORMAT) return d;
  const o = Uint8Array.from(d), g = (i) => u16(o, i), p = (i, x) => put16(o, i, x);
  p(0x3d, 0x40); p(0x41, 0); p(0x3f, 0x40); p(0x25, 0x40); p(0x24, 0x40); p(0x40, g(0x10));
  if (v < 0x7b || v > FORMAT) {
    p(0x1d, g(0x1d) >= 3 ? 0 : g(0x1d) + 1);
    p(0x35, Math.floor(g(0x36) / 0xccd)); p(0x42, Math.floor(g(0x2a) / 0xccd));
    p(0x39, step(g(0x39), [0x4000, 0x7fff, 0xbfff]));
    p(0x38, 0); // the unit tests its own result once more: always LOOP
    p(0x37, step(g(0x37), [0x2492, 0x4924, 0x6db6, 0x9248, 0xb6da, 0xdb6c]));
    p(0x1f, step(g(0x1f), [0x5555, 0xaaab]));
    for (const i of [0x33, 0x2f, 0x31, 0x22, 0x3a]) p(i, g(i) > 0x7fff ? 1 : 0);
    const sync = g(0x2b);
    p(0x3e, sync === 0xaaa8 ? 1 : 0); p(0x2b, sync === 0xfffc ? 1 : 0);
  }
  p(VERSION, FORMAT);
  return o;
}

// ------------------------------------------------------------------ SysEx
export const TYPE = { all: 1, current: 2, bulk: 3, panel: 4, preset: 5, request: 6, factory: 9 };
const HEAD = [0xf0, 0x04, 0x07];
const GAP = [0, 0, 0, 0, 0, 0, 1];
const NEED = { 1: PRESETS * WORDS, 2: WORDS, 3: PRESETS * WORDS + GWORDS, 4: WORDS, 5: WORDS, 9: PRESETS * WORDS };
function pack(d) {
  const o = [];
  for (let i = 0; i < d.length; i += 2) { const w = (d[i] << 8) | d[i + 1]; o.push(0x40 | (w >> 12), (w >> 6) & 63, w & 63); }
  return o;
}
/** All words of a message, as bytes. */
function unpack(raw) {
  const o = [];
  for (let i = 16; i < raw.length - 1;) {
    if (!(raw[i] & 0x40)) { i++; continue; }
    const w = ((raw[i] & 15) << 12) | ((raw[i + 1] & 63) << 6) | (raw[i + 2] & 63);
    o.push(w >> 8, w & 0xff); i += 3;
  }
  return Uint8Array.from(o);
}
/** The preset as the unit keeps it: its number in front, today's format, the word at the end that makes the sum 0. */
export function closed(d, n) {
  const o = Uint8Array.from(d);
  put16(o, 0, n); put16(o, VERSION, FORMAT); put16(o, SUM, 0);
  put16(o, SUM, -range(WORDS).reduce((s, i) => s + u16(o, i), 0) & 0xffff);
  return o;
}
const head = (type, n, flag = 0) => [...HEAD, type, 1, n, 0, 0, 0, 0, 0, 0, flag, 0x3f, 0x04, 0];
const bank = (list) => list.flatMap((d, n) => [...GAP, ...pack(closed(d, n))]);
export const M = {
  /** 'all': the 52 presets; 'bulk': with the settings. The system answers no request for one preset. */
  request: (what) => [...HEAD, TYPE.request, what === 'bulk' ? 2 : 0, ...new Array(12).fill(0), 0xf7],
  preset: (n, d) => [...head(TYPE.preset, n), ...GAP, ...pack(closed(d, n)), 0xf7],
  all: (list) => [...head(TYPE.all, 1), ...bank(list), ...GAP, 0xf7],
  bulk: (g, list) => [...head(TYPE.bulk, 1, 1), ...bank(list), ...GAP, ...pack(g), 0xf7],
};
/** The type of a whole Taurus 3 message (TYPE), or null. A request counts; firmware and the settings alone do not. */
export function kindOf(raw) {
  if (!raw || raw.length < 17 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[3];
  if (t === TYPE.request) return raw[4] <= 4 && raw.length <= 24 ? t : null;
  if (!NEED[t] || raw[4] !== 1 || raw.length < NEED[t] * 3 + 17) return null;
  let n = 0;
  for (let i = 16; i < raw.length - 1;) if (raw[i] & 0x40) { n++; i += 3; } else i++;
  return n === NEED[t] ? t : null;
}
export const decodePreset = (raw) => migrate(unpack(raw).slice(0, PSIZE));
/** {presets, global}: a bank, a bulk dump or Moog's own factory bank. */
export function decodeMany(raw) {
  const d = unpack(raw), end = PRESETS * PSIZE;
  return { presets: range(PRESETS).map((i) => migrate(d.slice(i * PSIZE, (i + 1) * PSIZE))), global: raw[3] === TYPE.bulk ? d.slice(end, end + GSIZE) : null };
}

// ------------------------------------------------------------------ preset parameters
export const G = {
  osc: 'Oscillators', amp: 'Volume envelope', filter: 'Filter', fenv: 'Filter envelope', lfo: 'LFO', trig: 'Triggering', pedals: 'Pedals', vel: 'Velocity', arp: 'Arpeggiator', panel: 'Active parameter', rest: 'Reserved',
};
const plain = (i, max) => ({ offset: 2 * i, size: 2, min: 0, max, get: (d) => u16(d, i), set: (d, v) => put16(d, i, v) });
const list = (options) => ({ options: Array.isArray(options[0]) ? options : named(options), control: 'list' });
const ONOFF = [[0, 'OFF'], [1, 'ON']];
const key = (i) => `w${i.toString(16).padStart(2, '0')}`;
/** A knob as the display counts it, 0-4095, in 16 bits. Controller cc and cc + 32. */
const knob = (i, cc, group, label, more = {}) => [key(i), group, label, { offset: 2 * i, size: 2, min: 0, max: 4095, get: (d) => u16(d, i) >> 4, set: (d, v) => put16(d, i, v >= 4095 ? 0xffff : v << 4), control: 'knob', cc, wide14: true, ...more }];
/** A list on a controller: value = floor(controller x n / 128). */
const pick = (i, cc, group, label, options, more = {}) => [key(i), group, label, { ...plain(i, options.length - 1), ...list(options), ...(cc === null ? { stored: true } : { cc, steps: options.length }), ...more }];
const centred = { format: (v) => (v > 2048 ? `+${v - 2048}` : String(v - 2048)), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? x + 2048 : null; } };
const signed = { format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? x + 64 : null; } };
const sens = (i, cc, label) => [key(i), G.vel, label, { ...plain(i, 128), ...signed, control: 'knob', cc, raw: true }];
export const DIVS = ['4 WH', '3 WH', '2 WH', 'WH D', 'WH', '1/2 D', 'WH T', '1/2', '1/4 D', '1/2 T', '1/4', '1/8 D', '1/4 T', '1/8', '1/16D', '1/8 T', '1/16', '1/16T', '1/32', '1/32T', '1/64T'];
export const BEND = [0, 2, 3, 4, 5, 7, 12, 24];
/** The parameters the CONTROL footwheel and the VALUE knob can move, as the display names them. */
export const ACTIVE = ['NULL', 'B-FREQ', 'SQUARE', 'BEAT', 'TRIANGLE', 'GLIDE', 'RAMP', 'OCTAVE', 'SAW', 'MIX', 'RATE', 'V ATK', 'FLT-MOD', 'V SUS', 'PIT-MOD', 'V DCY', 'SYNC', 'F AMNT', 'ORDER', 'F ATK', 'PATTERN', 'F DCY', 'ARP OCT', 'CUTOFF', 'ARP RUN', 'RESON', 'ARP LATCH', 'ARP RT', 'MODWHEEL', 'ARP CLK', 'LFO CLK'];

/** The LFO's rate as the display gives it. */
export const lfoHz = (w) => 1e6 / (w ? 10000 + (9.9e6 * (65535 - (65536 * Math.log(w)) / Math.log(65536))) / 65536 : 1e7);
const wordOfHz = (hz) => Math.exp(((65535 - ((1e6 / hz - 10000) * 65536) / 9.9e6) / 65536) * Math.log(65536));
/** The arpeggiator's rate in tenths of a BPM. */
export const MIN_BPM = 200, MAX_BPM = 6200;
export const bpmOf = (w) => Math.min(MAX_BPM, MIN_BPM + Math.floor((w * 10) / 109.225 + 1e-6));
export const wordOfBpm = (t) => Math.min(0xffff, Math.ceil(((t - MIN_BPM) * 109.225) / 10));

const STORE = 'No controller: heard after Store';
const hiddenWord = (i, label, group = G.rest) => [key(i), group, label, { ...plain(i, 0xffff), readOnly: true, hidden: true }];
const PRESET_ROWS = [
  pick(0x1f, 74, G.osc, 'Octave', ['LO', 'MED', 'HI'], { help: "32', 16' and 8'" }),
  knob(0x20, 10, G.osc, 'B freq', { ...centred, help: 'Oscillator B against A, about an octave each way' }), knob(0x21, 11, G.osc, 'Beat', { ...centred, help: 'Fine tuning of oscillator B' }),
  knob(0x23, 15, G.osc, 'Mix', { help: '0: oscillator A only. 4095: B only' }), pick(0x31, 65, G.osc, 'Glide', ONOFF), knob(0x32, 5, G.osc, 'Glide rate'), pick(0x41, 94, G.osc, 'Legato glide', ONOFF),
  knob(0x17, 28, G.amp, 'Attack'), knob(0x18, 29, G.amp, 'Decay'), knob(0x19, 30, G.amp, 'Sustain'), pick(0x2f, 88, G.amp, 'Decay switch', ONOFF, { help: 'ON: the sound decays when the pedal is released' }),
  knob(0x26, 19, G.filter, 'Cutoff'), knob(0x27, 21, G.filter, 'Resonance'), knob(0x1c, 27, G.filter, 'EG amount'),
  knob(0x1a, 23, G.fenv, 'Attack'), knob(0x1b, 24, G.fenv, 'Decay'),
  pick(0x2c, 68, G.lfo, 'Wave', [[5, 'SQUARE'], [6, 'TRIANGLE'], [3, 'RAMP'], [2, 'SAW']], { max: 6, steps: 0, help: 'SQUARE and TRIANGLE have no controller: heard after Store' }),
  knob(0x2a, 3, G.lfo, 'Rate', { format: (v) => `${lfoHz(v >= 4095 ? 0xffff : v << 4).toFixed(2)} Hz`, parse: (t) => { const x = parseFloat(t); return x > 0 ? Math.max(0, Math.min(4095, Math.round(wordOfHz(Math.max(0.1, Math.min(101.3, x))) / 16))) : null; } }),
  knob(0x29, 8, G.lfo, 'Amount pitch'), knob(0x28, 6, G.lfo, 'Amount filter'), knob(0x3c, 1, G.lfo, 'Modwheel', { help: 'Moves both amounts' }),
  pick(0x2b, 102, G.lfo, 'Sync', ['INTRNAL', 'MIDI']), pick(0x42, null, G.lfo, 'Clock division', DIVS, { help: `With MIDI sync. ${STORE}` }), pick(0x3e, 93, G.lfo, 'Key trig', ONOFF, { help: 'A note restarts the LFO' }),
  pick(0x1d, 112, G.trig, 'Trigger', ['GLOBAL', 'LEG ON', 'LEG OFF', 'RESET']), pick(0x40, 111, G.trig, 'KB priority', ['GLOBAL', 'LOW', 'HIGH', 'LAST'], { raw: true }), pick(0x3b, 64, G.trig, 'Note latch', ONOFF),
  pick(0x22, 89, G.pedals, 'Octave', ['OFF', '+1'], { help: 'The OCTAVE footswitch' }),
  pick(0x2d, 107, G.pedals, 'PW up', BEND.map((v) => (v ? `+${v}` : '0'))), pick(0x2e, 108, G.pedals, 'PW down', BEND.map((v) => (v ? `-${v}` : '0'))),
  ['w3d', G.pedals, 'MIDI out transpose', { ...plain(0x3d, 128), format: (v) => (v === 64 ? 'GLOBAL' : `${v > 64 ? '+' : ''}${v - 64} SEMI`), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? x + 64 : /glob/i.test(t) ? 64 : null; }, control: 'knob', stored: true, help: STORE }],
  sens(0x25, 92, 'Volume'), sens(0x24, 110, 'Filter'), sens(0x3f, 79, 'Resonance'),
  pick(0x33, 90, G.arp, 'Run', ONOFF), pick(0x3a, 91, G.arp, 'Latch', ONOFF), pick(0x34, 114, G.arp, 'Clock', ['INT', 'MIDI']),
  [key(0x36), G.arp, 'Rate', { offset: 0x6c, size: 2, min: MIN_BPM, max: MAX_BPM, get: (d) => bpmOf(u16(d, 0x36)), set: (d, v) => put16(d, 0x36, wordOfBpm(v)), control: 'number', cc: 4, format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round(x * 10) : null; } }],
  pick(0x35, 115, G.arp, 'Clock division', DIVS, { help: 'With the MIDI clock' }), pick(0x37, 116, G.arp, 'Octaves', ['-2.1', '-2', '-1', '0', '1', '2', '2.1']), pick(0x38, 117, G.arp, 'Pattern', ['LOOP', 'B/F', 'ONCE']), pick(0x39, 118, G.arp, 'Order', ['UP', 'DN', 'ORDER', 'RAND']),
  pick(0x0d, null, G.panel, 'Select level', ['Lower: LFO, arpeggiator', 'Upper: oscillators, filter'], { help: STORE }), pick(0x0e, null, G.panel, 'Upper level', ACTIVE, { help: `What the CONTROL footwheel moves. ${STORE}` }), pick(0x0f, null, G.panel, 'Lower level', ACTIVE, { help: `What the CONTROL footwheel moves. ${STORE}` }),
  hiddenWord(0, 'Number'), hiddenWord(0x10, 'KB priority before version 2'), ...range(6).map((i) => hiddenWord(0x11 + i, `Word ${(0x11 + i).toString(16)}`)), hiddenWord(0x1e, 'Word 1e'), hiddenWord(0x30, 'Fine tune when stored'),
  hiddenWord(VERSION, 'Format'), hiddenWord(0x44, 'Word 44'), hiddenWord(SUM, 'Checksum'),
];
const SECTION = { [G.osc]: 'sound', [G.amp]: 'sound', [G.filter]: 'sound', [G.fenv]: 'sound', [G.lfo]: 'mod', [G.vel]: 'mod', [G.trig]: 'mod', [G.pedals]: 'mod', [G.arp]: 'arp', [G.panel]: 'arp', [G.rest]: 'arp' };
export const presetParams = PRESET_ROWS.map(([k, group, label, spec]) => ({ key: k, group, label, section: SECTION[group], ...spec }));
const byCc = new Map(presetParams.filter((p) => p.cc !== undefined).map((p) => [p.cc, p]));
const WAVE = byCc.get(68), RATE = byCc.get(4);

/** The controllers for a changed value, or null when the unit has none for it. */
export function controlOf(p, d, ch) {
  if (p.cc === undefined) return null;
  const s = 0xb0 | ch, w = u16(d, p.offset / 2);
  if (p.wide14) return [[s, p.cc, w >> 9], [s, p.cc + 32, (w >> 2) & 127]];
  if (p === RATE) { const t = bpmOf(w); return [[s, 4, Math.floor(t / 60)], [s, 36, t % 60]]; }
  if (p === WAVE) return w === 2 ? [[s, 68, 64]] : w === 3 ? [[s, 68, 96]] : null; // 0-63 would leave no valid wave
  if (p.raw) return [[s, p.cc, Math.min(127, w)]];
  return [[s, p.cc, Math.min(127, Math.ceil((w * 128) / p.steps))]];
}
/** A preset after a controller the unit sent, or null. Each half of a 14-bit pair counts by itself. */
export function withControl(d, cc, v) {
  const o = Uint8Array.from(d);
  const hi = byCc.get(cc), lo = !hi && cc >= 32 && cc < 64 ? byCc.get(cc - 32) : null;
  if (hi === RATE || lo === RATE) {
    const was = MIN_BPM + Math.round((u16(d, 0x36) * 10) / 109.225); // the unit cuts its word off, a hair below the tenth
    put16(o, 0x36, wordOfBpm(Math.max(MIN_BPM, Math.min(MAX_BPM, hi ? 60 * v : was - (was % 60) + v))));
    return o;
  }
  if (lo?.wide14) { const i = lo.offset / 2; put16(o, i, (u16(d, i) & 0xfe00) | (v << 2)); return o; }
  if (!hi) return null;
  const i = hi.offset / 2;
  if (hi.wide14) put16(o, i, Math.trunc((v * 0xffff) / 127));
  else if (hi === WAVE) put16(o, i, [5, 6, 3, 2][v >> 5]);
  else if (hi.raw) put16(o, i, Math.min(v, hi.max));
  else put16(o, i, Math.trunc((v * hi.steps) / 128));
  return o;
}
/** Every value a controller can set, as the unit's own messages: heard at once, nothing stored. */
export const asControls = (d, ch) => presetParams.filter((p) => p.cc !== undefined && p !== byCc.get(90)).concat(byCc.get(90)).flatMap((p) => controlOf(p, d, ch) ?? []);

/** A plain sound: oscillators A and B in tune, the filter half open, nothing modulated. */
export function initPreset() {
  const d = new Uint8Array(PSIZE);
  const set = (i, v) => put16(d, i, v);
  for (const [i, v] of [[0x0d, 1], [0x0e, 0x17], [0x0f, 0x1c], [0x11, 1], [0x1e, 1], [0x17, 0], [0x18, 0x8000], [0x19, 0xffff], [0x1b, 0x8000], [0x1f, 1], [0x20, 0x8000], [0x21, 0x8000], [0x23, 0x8000], [0x24, 0x40], [0x25, 0x40], [0x26, 0x8000], [0x2a, 0x8000],
    [0x2c, 6], [0x2d, 1], [0x2e, 1], [0x30, 0x8000], [0x35, 0x0d], [0x36, wordOfBpm(1200)], [0x37, 3], [0x3d, 0x40], [0x3f, 0x40], [0x42, 0x0a], [VERSION, FORMAT]]) set(i, v);
  return closed(putName(d, 'INIT'), 0);
}

// ------------------------------------------------------------------ settings
const CHANNELS = [[0, 'OFF'], ...range(16).map((i) => [i + 1, String(i + 1)])];
const PORTS = ['NONE', 'DIN', 'USB', 'DIN/USB'], MERGE = ['NONE', 'DIN OUT', 'USB OUT', 'BOTH OUT'];
const set = (i, group, label, options, more = {}) => [`g${i.toString(16).padStart(2, '0')}`, group, label, { ...plain(i, options.length - 1), ...list(options), ...more }];
const semis = (i, label) => [`g${i.toString(16)}`, 'MIDI notes', label, { ...plain(i, 128), format: (v) => (v === 64 ? 'OFF' : `${v > 64 ? '+' : ''}${v - 64} SEMI`), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? x + 64 : /off/i.test(t) ? 64 : null; }, control: 'knob' }];
const spare = (i, label) => [`g${i.toString(16).padStart(2, '0')}`, G.rest, label, { ...plain(i, 0xffff), readOnly: true, hidden: true }];
const GLOBAL_ROWS = [
  set(5, 'MIDI', 'MIDI channel in', CHANNELS), set(6, 'MIDI', 'MIDI channel out', CHANNELS), set(1, 'MIDI', 'Local control', ONOFF),
  set(0x11, 'MIDI', 'Program change', ['OFF', 'Receive', 'Send', 'Send and receive']), set(0x12, 'MIDI', '14-bit MIDI', ONOFF), set(0x0a, 'MIDI', 'Velocity resolution', ['FULL', '32', '16', '8', '4', '2', '1']),
  set(0x13, 'Ports', 'MIDI in', PORTS), set(0x14, 'Ports', 'MIDI out', PORTS), set(0x15, 'Ports', 'From USB to', MERGE), set(0x16, 'Ports', 'From DIN to', MERGE),
  semis(0x1a, 'Transpose in'), semis(0x19, 'Transpose out'), set(0x1b, 'MIDI notes', 'Filter in', ['ALL', 'NOTES+PCH/MW', 'NOTES ONLY'], { help: 'What the unit takes in' }), set(0x1c, 'MIDI notes', 'Filter out', ['ALL', 'ALL -VOLUME', 'NOTES ONLY', 'NONE'], { help: 'What the unit sends' }),
  set(0x1d, 'MIDI clock', 'Sync start', ['ANY CLOCK', 'START MSG']), set(0x1e, 'MIDI clock', 'Sync stop', ['INTRNL CLK', 'DEAD STOP']),
  set(7, 'Pedals', 'KB priority', ['LOW', 'HIGH', 'LAST']), set(0x0b, 'Pedals', 'Trigger mode', ['LEGATO: ON', 'LEGATO: OFF', 'RESET']), [
    'poly', 'Pedals', 'Poly', { offset: 0x18, size: 2, control: 'list', options: [[0, 'OFF'], ...range(15).flatMap((k) => range(k + 2).map((i) => [(k + 2) * 256 + i + 1, `${i + 1} OF ${k + 2}`]))], help: 'Several units play as one: this one\'s place',
      get: (d) => (u16(d, 0x0d) ? u16(d, 0x0c) * 256 + u16(d, 0x0d) : 0), set: (d, v) => { if (v) put16(d, 0x0c, v >> 8); put16(d, 0x0d, v & 0xff); } }],
  ['g08', 'Sound', 'Fine tune', { ...plain(8, 0x7ff), control: 'knob', format: (v) => (v > 1024 ? `+${v - 1024}` : String(v - 1024)), parse: (t) => { const x = parseInt(t, 10); return Number.isFinite(x) ? x + 1024 : null; } }], ['g09', 'Sound', 'Master volume', { ...plain(9, 256), control: 'knob' }],
  set(3, 'Panel', 'Analogue mode', ['PASS-THRU', 'SNAP', 'TRACK'], { help: 'What a footwheel does when it stands elsewhere than the stored value' }), set(2, 'Panel', 'Footwheel lights', ['OFF', 'ON', 'LFO']), set(0x17, 'Panel', 'Menu wrap', ONOFF),
  ['g04', 'Panel', 'Current preset', { ...plain(4, PRESETS - 1), ...programList({ object: 'preset', count: PRESETS, label: slotName }), control: 'list', readOnly: true, help: 'Chosen with Play on the Preset page' }],
  spare(0, 'Mark'), ['g0d', G.rest, 'Poly: this unit', { ...plain(0x0d, 16), readOnly: true, hidden: true }], spare(0x0e, 'Word 0e'), spare(0x0f, 'Word 0f'), spare(0x10, 'Word 10'), spare(0x18, 'Second mark'),
];
export const globalParams = GLOBAL_ROWS.map(([k, group, label, spec]) => ({ key: k, group, label, ...spec }));
export const isSettings = (g) => u16(g, 0) === 0xa528 && u16(g, 0x18) === 0xf0d1;
/** The settings the unit starts with. */
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  [0xa528, 1, 2, 2, 0, 1, 1, 2, 0x400, 0x100, 0, 0, 3, 0, 1, 0xffff, 0xffff, 3, 0, 3, 3, 0, 0, 1, 0xf0d1, 0x40, 0x40, 0, 0, 0, 0].forEach((v, i) => put16(d, i, v));
  return d;
}
