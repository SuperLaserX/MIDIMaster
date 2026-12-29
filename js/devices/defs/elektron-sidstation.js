// Elektron SidStation: one SID chip, 100 patch places. From the owner's manual p. 38-43 only (fromDocs): its program is not read.
//
// F0 00 20 3C 01 00 02 00 <size, high 2 bits> <low 7 bits> 2D x 24, 45 <10 name characters> <the other bytes, high nibble first> F7
//   a patch, both ways. The unit takes it into the place selected, or into the next free one when that is taken: nothing is lost.
// F0 00 20 3C 01 00 04 <place, high 3 bits> <low 7 bits> <mask> <shift> <value> F7      one setting of the patch that plays
// No question exists: the unit sends patches from its System menu only.
// STAYS OUT: 01 (clears the patch memory) and 03 (steps on to the next place). The manual warns that a value that is not in its list
// can crash the unit and damage the patch memory: only listed values go out (dp), and the settings that its two tables tell apart
// (controller limits) or that do not fit (update speed, 8 bits) go only with a whole patch.

import { readParam, paramRange } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

const ID = 'elektron-sidstation', UNIT = 'SidStation', HEAD = [0xf0, 0x00, 0x20, 0x3c, 0x01, 0x00], NAME = 10, FIXED = 143, ROWS = 32, TABLE = 2 * ROWS;
export const SIZE = FIXED + 3 * TABLE;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const OSC = (x) => 36 + 21 * x, LFO = (x) => 99 + 11 * x, TAB = (x) => FIXED + TABLE * x, WHEN = 0xff, LOOP = 0xfe;
/** Where a byte of the page is in the memory of the patch that plays. */
export const placeOf = (i) => (i < 36 ? i : i < 99 ? i + 35 : i < FIXED ? 134 + 28 * Math.floor((i - 99) / 11) + ((i - 99) % 11) : 246 + 130 * Math.floor((i - FIXED) / TABLE) + ((i - FIXED) % TABLE));
const direct = (place, mask, shift, value) => [...HEAD, 0x04, place >> 7, place & 127, mask, shift, value, 0xf7];

// ------------------------------------------------------------------ the messages
const rowsOf = (d, t) => { const at = TAB(t); for (let r = 0; r < ROWS; r++) if (d[at + 2 * r] >= LOOP) return r + 1; return ROWS; }; // with its end
/** A loop may only go back: any other would hold the unit in a circle. Such a step ends the table. */
const safe = (d) => { const o = Uint8Array.from(d); for (let t = 0; t < 3; t++) for (let r = 0; r < ROWS; r++) { const i = TAB(t) + 2 * r; if (o[i] === LOOP && o[i + 1] >= r) o[i] = o[i + 1] = WHEN; } return o; };
export function dump(data) {
  const d = safe(data), b = Array.from(d.slice(0, FIXED));
  for (let t = 0; t < 3; t++) for (let r = 0, n = rowsOf(d, t); r < n; r++) { const i = TAB(t) + 2 * r; b.push(d[i]); if (d[i] !== WHEN) b.push(d[i + 1]); }
  return [...HEAD, 0x02, 0x00, b.length >> 7, b.length & 127, ...Array(24).fill(0x2d), 0x45, ...b.slice(0, NAME).map((x) => x & 127), ...b.slice(NAME).flatMap((x) => [x >> 4, x & 15]), 0xf7];
}
const ours = (raw) => !!raw && raw.length > 7 && HEAD.every((x, i) => raw[i] === x) && raw.at(-1) === 0xf7;
/** The patch of a message, or null. */
export function read(raw) {
  if (!ours(raw) || raw[6] !== 0x02 || raw[7] !== 0) return null;
  let at = 10; while (raw[at] === 0x2d) at++;
  if (raw[at] !== 0x45) return null;
  const b = Array.from(raw.slice(at + 1, -1)), rest = b.slice(NAME), all = b.slice(0, NAME);
  if (rest.length % 2 || rest.some((x) => x > 15)) return null;
  for (let i = 0; i < rest.length; i += 2) all.push((rest[i] << 4) | rest[i + 1]);
  if (all.length < FIXED) return null;
  const d = new Uint8Array(SIZE).fill(WHEN, FIXED); d.set(all.slice(0, FIXED));
  let p = FIXED;
  for (let t = 0; t < 3; t++) for (let r = 0; r < ROWS && p < all.length; r++) {
    const a = all[p++]; if (a === WHEN) break;
    d[TAB(t) + 2 * r] = a; d[TAB(t) + 2 * r + 1] = all[p++] ?? 0; if (a === LOOP) break;
  }
  return d;
}

// ------------------------------------------------------------------ the settings
const onoff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, names = (a, from = 0) => ({ options: a.map((x, i) => [i + from, x]), control: 'list' }), knob = (max, min = 0) => ({ min, max, control: 'knob' });
const LFOS = names(['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']), WAVES = [[1, 'Triangle'], [2, 'Sawtooth'], [4, 'Pulse'], [5, 'Mixed'], [8, 'Noise']];
const each = (n, f) => [1, 2, 3, 4].slice(0, n).flatMap(f);
// what a direct controller moves: the settings with a controller number of their own, in the order of the manual's list
export const DESTS = ['Oscillator 1 active', 'Oscillator 2 active', 'Oscillator 3 active', 'Filter cutoff', 'Filter envelope depth', 'Filter LFO depth', 'Filter envelope attack', 'Filter envelope decay', 'Filter envelope sustain', 'Filter envelope release',
  ...each(3, (n) => ['arpeggiator speed', 'pitch/track', 'transpose', 'vibrato depth', 'detune', 'portamento speed', 'synchronize', 'ring modulation', 'PWM start', 'PWM add', 'PWM LFO depth', 'delay', 'attack', 'decay', 'sustain', 'release'].map((x) => `Osc ${n} ${x}`)),
  ...each(4, (n) => ['speed', 'depth', 'add depth', 'fade in', 'sample and hold', 'lace speed'].map((x) => `LFO ${n} ${x}`))];
const CC_OSC = [40, 56, 78], ONLY = 'Goes to the unit with Add to the unit, not at once';
const P = (section, group, key, offset, label, x = {}) => ({ section, group, key, offset, label, ...x });
const bit = (shift, x = {}) => ({ bits: 1, shift, ...onoff, ...x }), part = (bits, shift = 0) => ({ bits, shift });
const signed7 = { bits: 7, signed: true, control: 'knob', format: (v) => (v > 0 ? `+${v}` : String(v)) };
const off0 = (max, word = 'Off') => ({ ...knob(max), format: (v) => (v ? String(v) : word) });
const osc = (x) => { const s = `osc${x + 1}`, a = OSC(x), n = `Osc ${x + 1}`; return [
  P('voice', 'Oscillators', `${s}.on`, 22, n, bit(x)),
  P(s, `${n} Wave`, `${s}.wave`, a + 15, 'Waveform', { ...part(4, 4), options: WAVES, control: 'list' }), P(s, `${n} Wave`, `${s}.sync`, a + 15, 'Sync', bit(1, { cc: CC_OSC[x], help: 'With the oscillator before it' })), P(s, `${n} Wave`, `${s}.ring`, a + 15, 'Ring modulation', bit(2, { cc: CC_OSC[x] + 1, help: 'With the oscillator before it' })),
  P(s, `${n} Pulse width`, `${s}.pw`, a + 11, 'Start', knob(127)), P(s, `${n} Pulse width`, `${s}.pwadd`, a + 12, 'Add', { ...knob(127), help: 'Moves the pulse width all the time' }), P(s, `${n} Pulse width`, `${s}.pwsync`, a, 'Sync to note', bit(0)), P(s, `${n} Pulse width`, `${s}.pwlfo`, a + 13, 'LFO', { ...part(2), ...LFOS }), P(s, `${n} Pulse width`, `${s}.pwdepth`, a + 14, 'LFO depth', knob(127)),
  P(s, `${n} Envelope`, `${s}.a`, a + 6, 'Attack', knob(15)), P(s, `${n} Envelope`, `${s}.d`, a + 7, 'Decay', knob(15)), P(s, `${n} Envelope`, `${s}.s`, a + 8, 'Sustain', knob(15)), P(s, `${n} Envelope`, `${s}.r`, a + 9, 'Release', knob(15)), P(s, `${n} Envelope`, `${s}.gate`, a, 'Gate', bit(1, { help: 'On: the note is only on or off, with the level of Sustain' })), P(s, `${n} Envelope`, `${s}.delay`, a + 10, 'Delay', { ...knob(127), help: 'In updates of the sound' }),
  P(s, `${n} Pitch`, `${s}.track`, a + 1, 'Pitch', { min: 0, max: 99, control: 'number', format: (v) => (v ? `Note ${v}` : 'Key'), parse: (t) => (/^\s*key/i.test(t) ? 0 : Number.parseInt(String(t).replace(/^\D+/, ''), 10)), help: 'Key: it follows the keyboard. A number: always that note' }), P(s, `${n} Pitch`, `${s}.trans`, a + 3, 'Transpose', { ...signed7, min: -24, max: 24 }), P(s, `${n} Pitch`, `${s}.detune`, a + 4, 'Detune', { ...signed7, min: -64, max: 63 }), P(s, `${n} Pitch`, `${s}.arp`, a + 2, 'Arpeggio speed', { ...off0(127), help: 'In updates of the sound: high is slow. Not in poly mode' }), P(s, `${n} Pitch`, `${s}.bend`, a + 5, 'Pitch bend range', knob(24)), P(s, `${n} Pitch`, `${s}.porta`, a + 16, 'Portamento', knob(99)),
  P(s, `${n} Vibrato`, `${s}.viblfo`, a + 17, 'LFO', { ...part(2), ...LFOS }), P(s, `${n} Vibrato`, `${s}.vib`, a + 18, 'Depth', knob(127)), P(s, `${n} Vibrato`, `${s}.vibwheel`, a + 19, 'Wheel depth', knob(127)),
]; };
const lfo = (x) => { const s = 'lfo', k = `lfo${x + 1}`, a = LFO(x), g = `LFO ${x + 1}`; return [
  P(s, g, `${k}.type`, a, 'Waveform', { ...part(3), options: [[0, 'Triangle'], [1, 'Sawtooth'], [2, 'Ramp'], [3, 'Square'], [4, 'Random'], [7, 'Flat']], control: 'list', liveMax: 4, help: `Flat: always the highest value. ${ONLY}` }),
  P(s, g, `${k}.speed`, a + 2, 'Speed', { ...knob(127), help: 'High is slow' }), P(s, g, `${k}.depth`, a + 4, 'Depth', knob(127)), P(s, g, `${k}.fade`, a + 10, 'Fade in', off0(127)), P(s, g, `${k}.sh`, a + 3, 'Sample and hold', off0(127)),
  P(s, g, `${k}.inv`, a + 1, 'Invert', bit(1)), P(s, g, `${k}.abz`, a + 1, 'Above zero', bit(2)), P(s, g, `${k}.on`, a + 1, 'Sync to note on', bit(0)), P(s, g, `${k}.noff`, a + 1, 'Sync to note off', bit(3)),
  P(s, g, `${k}.lace`, a + 6, 'Lace speed', { ...off0(127), help: 'Puts values of a second source between its own' }), P(s, g, `${k}.with`, a + 7, 'Lace with', { ...part(3), ...names(['Zero', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']) }), P(s, g, `${k}.add`, a + 5, 'Add', { ...part(2), ...LFOS }), P(s, g, `${k}.addd`, a + 8, 'Add depth', knob(127)),
  P(s, g, `${k}.src`, a, 'Control', { ...part(4, 4), ...names(['Modulation wheel', 'Pitch bend', 'Velocity', 'Aftertouch', 'Controller 20', 'Controller 21', 'Controller 22', 'Controller 23', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']) }), P(s, g, `${k}.dst`, a + 1, 'Control moves', { ...part(3, 4), ...names(['None', 'Depth', 'Speed', 'Sample and hold', 'Lace speed']) }), P(s, g, `${k}.val`, a + 9, 'Control amount', knob(127)),
]; };
const swapped = (d, a) => d[a + 1] > d[a + 2];
const knobs = (x) => { const a = 10 + 3 * x, g = `Knob ${x + 1}`, end = (i) => ({ ...knob(127), live: false, dynamic: (d) => { const low = (i === 1) !== swapped(d, a), other = d[a + 3 - i]; return { label: low ? 'Lowest value' : 'Highest value', ...(low ? { min: 0, max: Math.max(0, Math.min(127, other) - 1) } : { min: Math.min(127, other + 1), max: 127 }) }; }, help: ONLY }); return [
  P('knobs', g, `dc${x + 1}`, a, 'Moves', names(['No control', ...DESTS])), P('knobs', g, `dc${x + 1}.a`, a + 1, 'Lowest value', end(1)), P('knobs', g, `dc${x + 1}.b`, a + 2, 'Highest value', end(2)),
]; };
export const PARAMS = [
  P('voice', 'Oscillators', 'poly', 22, 'Mode', { ...part(1, 3), options: [[0, 'Single: 3 oscillators for a note'], [1, 'Poly: 3 notes, one oscillator each']], control: 'list' }), ...range(3).flatMap(osc),
  P('voice', 'Playing', 'legato', 22, 'Legato', bit(5, { help: 'On: portamento only between tied notes' })), P('voice', 'Playing', 'reinit', 25, 'Start again at each note', bit(6, { help: 'Envelopes, LFOs and tables' })),
  P('voice', 'Update', 'speed', 34, 'Speed (per second)', { min: 50, max: 200, control: 'number', live: false, help: `Used while the sync source of the unit is Patch. ${ONLY}` }), P('voice', 'Update', 'hcut', 35, 'Hard cut', { ...knob(15), help: 'Silence before a note, in updates. It makes the start of notes exact, and later' }),
  P('filter', 'Filter', 'cutoff', 26, 'Cutoff', knob(127)), P('filter', 'Filter', 'reso', 24, 'Resonance', { ...part(4, 4), ...knob(15) }), P('filter', 'Filter', 'ftype', 25, 'Type', { ...part(3), ...names(['None', 'Low pass', 'Band pass', 'Low + band', 'High pass', 'Low + high (notch)', 'Band + high', 'All']) }), P('filter', 'Filter', 'wrap', 22, 'Wrap', bit(6, { help: 'Past the top it starts again from the bottom' })), ...range(3).map((x) => P('filter', 'Filter', `route${x + 1}`, 24, `Osc ${x + 1} through filter`, bit(x, { wire: 3 }))),
  P('filter', 'Filter envelope', 'fdepth', 27, 'Depth', knob(127)), P('filter', 'Filter envelope', 'fa', 28, 'Attack', knob(127)), P('filter', 'Filter envelope', 'fd', 29, 'Decay', knob(127)), P('filter', 'Filter envelope', 'fs', 30, 'Sustain', knob(127)), P('filter', 'Filter envelope', 'fr', 31, 'Release', knob(127)), P('filter', 'Filter envelope', 'finv', 22, 'Invert', bit(7)), P('filter', 'Filter envelope', 'fsync', 22, 'Sync to note on', bit(4)),
  P('filter', 'Filter LFO', 'flfo', 25, 'LFO', { ...part(2, 4), ...LFOS }), P('filter', 'Filter LFO', 'flfod', 32, 'Depth', knob(127)), P('filter', 'Filter LFO', 'fwheel', 33, 'Wheel depth', knob(127)),
  ...range(4).flatMap(lfo), ...range(4).flatMap(knobs),
];

// ------------------------------------------------------------------ the tables: 32 steps for each oscillator, two bytes a step
const STEPS = [[0, 'Off (silent)'], [1, 'Triangle'], [2, 'Sawtooth'], [4, 'Pulse'], [5, 'Mixed'], [8, 'Noise'], [9, 'As the oscillator'], [14, 'Loop'], [15, 'End']], KEYS = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const noteName = (v) => `${KEYS[v % 12]}${Math.floor(v / 12)}`, mode = (b) => (b & 0x80 ? (b & 63 ? (b & 0x40 ? 3 : 2) : 1) : 0);
const table = (x) => range(ROWS).flatMap((r) => {
  const i = TAB(x) + 2 * r, s = `osc${x + 1}`, k = `t${x + 1}.${r}`, g = `Table ${x + 1}`, over = (d) => r > 0 && rowsOf(d, x) <= r, plain = (d) => d[i] < LOOP && !over(d); // over: behind the end of the table
  const step = { row: { t: x, r }, live: true };
  return [
    P(s, g, `${k}.w`, i, 'Step', { ...step, relayout: true, options: STEPS.filter(([v]) => r > 0 || v !== 14), control: 'list', dynamic: (d) => ({ hidden: over(d) }), get: (d) => (d[i] === WHEN ? 15 : d[i] === LOOP ? 14 : d[i] >> 4), set: (d, v) => { const was = d[i] < LOOP; d[i] = v === 15 ? WHEN : v === 14 ? LOOP : (v << 4) | (was ? d[i] & 15 : 0); if (v === 15) d[i + 1] = WHEN; else if (v === 14) d[i + 1] = 0; else if (!was) d[i + 1] = 0xc0; } }),
    P(s, g, `${k}.y`, i, 'Sync', { ...step, ...bit(1), dynamic: (d) => ({ hidden: !plain(d) }) }), P(s, g, `${k}.x`, i, 'Ring', { ...step, ...bit(2), dynamic: (d) => ({ hidden: !plain(d) }) }),
    P(s, g, `${k}.m`, i + 1, 'Pitch', { ...step, relayout: true, options: [[0, 'Fixed note'], [1, 'No change'], [2, 'Down'], [3, 'Up']], control: 'list', dynamic: (d) => ({ hidden: !plain(d) }), get: (d) => mode(d[i + 1]), set: (d, v) => { if (mode(d[i + 1]) !== v) d[i + 1] = [36, 0xc0, 0x8c, 0xcc][v]; } }),
    P(s, g, `${k}.n`, i + 1, 'Note', { ...step, min: 0, max: 81, control: 'number', get: (d) => (d[i] === LOOP ? d[i + 1] : d[i + 1] & 0x80 ? d[i + 1] & 63 : d[i + 1]), set: (d, v) => { d[i + 1] = d[i] === LOOP ? Math.min(v, r - 1) : d[i + 1] & 0x80 ? (d[i + 1] & 0xc0) | Math.min(v, 47) : Math.min(v, 81); },
      dynamic: (d) => (d[i] === WHEN || over(d) || (plain(d) && mode(d[i + 1]) === 1) ? { hidden: true } : d[i] === LOOP ? { label: 'Go to step', max: Math.max(0, r - 1) } : d[i + 1] & 0x80 ? { label: 'Semitones', min: 1, max: 47 } : { format: noteName, parse: (t) => { const m = /^\s*([A-G])([-#]?)(\d)\s*$/i.exec(t); return m ? KEYS.indexOf(`${m[1].toUpperCase()}${m[2] === '#' ? '#' : '-'}`) + 12 * Number(m[3]) : Number.parseInt(t, 10); } }) }),
  ];
});
const SPEEDS = range(3).map((x) => P(`osc${x + 1}`, `Osc ${x + 1} Table`, `osc${x + 1}.table`, OSC(x) + 20, 'Speed', { ...off0(127), help: 'Off: the table is not played. High is slow' }));
const TABLES = range(3).flatMap(table);

// ------------------------------------------------------------------ one setting at once: only values of the manual's list
const once = (key, msgs) => (msgs.length ? Object.assign(msgs, { sendKey: key }) : null);
function rowMsgs(d, t, r) {
  if (r >= ROWS) return [];
  const o = safe(d), i = TAB(t) + 2 * r, a = o[i], b = o[i + 1], p = placeOf(i);
  if (!STEPS.some(([v]) => v === a >> 4) || (a < LOOP && ((a & 9) || (b < 0x80 ? b > 81 : (b & 63) > 47)))) return [];
  return [direct(p, 0x0f, 4, a >> 4), direct(p, 0x0f, 0, a & 15), direct(p + 1, 0x0f, 4, b >> 4), direct(p + 1, 0x0f, 0, b & 15)];
}
/** The messages of one setting, or none when its value may not go out alone. */
function dp(p, d, ch) {
  if (p.live === false) return [];
  if (p.row) return [...rowMsgs(d, p.row.t, p.row.r), ...(d[TAB(p.row.t) + 2 * p.row.r] < LOOP ? rowMsgs(d, p.row.t, p.row.r + 1) : [])];
  const v = readParam(d, p), { min, max } = paramRange(p), bits = p.bits ?? 7;
  if (p.options ? !p.options.some(([o]) => o === v) || v > (p.liveMax ?? 999) : v < min || v > max) return [];
  if (p.cc) return [[0xb0 | ch, p.cc, v ? 127 : 0]];
  if (p.wire) return [direct(placeOf(p.offset), (1 << p.wire) - 1, 0, d[p.offset] & ((1 << p.wire) - 1))]; // the manual sends these bits together
  return [direct(placeOf(p.offset), (1 << bits) - 1, p.shift ?? 0, v & ((1 << bits) - 1))];
}
const nameMsgs = (d) => range(NAME).map((i) => direct(i, 0x7f, 0, d[i] >= 32 && d[i] < 127 ? d[i] : 32));
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
export const playNow = (d, ctx) => once('patch', [...nameMsgs(d), ...range(3).flatMap((t) => range(rowsOf(d, t)).flatMap((r) => rowMsgs(d, t, r))), ...[...PARAMS, ...SPEEDS].flatMap((p) => dp(p, d, chan(ctx)))]);
const ALL = [...PARAMS, ...SPEEDS];
/** Is a "one setting" message in the manual's list? */
function listed(raw) {
  if (raw.length !== 13 || raw[6] !== 0x04) return false;
  const place = (raw[7] << 7) | raw[8], [mask, shift, v] = raw.slice(9, 12);
  if (place < NAME) return mask === 0x7f && shift === 0 && v >= 32;
  return ALL.some((p) => p.live !== false && !p.cc && placeOf(p.offset) === place && (p.wire ? mask === (1 << p.wire) - 1 && shift === 0 && v <= mask : ((1 << (p.bits ?? 7)) - 1) === mask && (p.shift ?? 0) === shift && (p.options ? p.options.some(([o]) => o === v) && v <= (p.liveMax ?? 999) : p.signed ? true : v >= paramRange(p).min && v <= paramRange(p).max)));
}

// ------------------------------------------------------------------ the page
const text = (d) => String.fromCharCode(...d.slice(0, NAME)).replace(/[^ -~]/g, '?').trimEnd();
const putText = (d, t) => { const o = Uint8Array.from(d); range(NAME).forEach((i) => { const c = String(t).charCodeAt(i); o[i] = c >= 32 && c < 127 ? c : Number.isNaN(c) ? 32 : 63; }); return o; };
export function initPatch() {
  const d = new Uint8Array(SIZE).fill(WHEN, FIXED), set = (at, v) => { d[at] = v; };
  for (let x = 0; x < 4; x++) { set(12 + 3 * x, 127); set(LFO(x) + 2, 40); }
  set(22, 0x01); set(24, 0x01); set(25, 0x01); set(26, 100); set(30, 127); set(34, 100); set(35, 2);
  for (let x = 0; x < 3; x++) for (const [i, v] of [[5, 2], [7, 6], [8, 12], [9, 5], [11, 64], [15, 0x20]]) set(OSC(x) + i, v);
  return putText(d, 'Init');
}
const SEND = 'System, MIDI, SYSEXDump', HOW = `On the unit select ${SEND}, then Patch`;
const groupsOf = (s) => [...new Set([...PARAMS, ...SPEEDS].filter((p) => p.section === s).map((p) => p.group))];
const envelope = (a, d, s, r) => ({ envelope: { keys: { attack: a, decay: d, sustain: s, release: r } } });
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, init: initPatch, cols: 3, name: text,
  nameField: { length: NAME, get: text, set: putText, allow: (c) => c >= 32 && c < 127, help: 'Up to 10 letters, digits and signs', send: (d) => once('name', nameMsgs(d)) },
  sections: [{ key: 'voice', label: 'Voice' }, { key: 'osc1', label: 'Osc 1' }, { key: 'osc2', label: 'Osc 2' }, { key: 'osc3', label: 'Osc 3' }, { key: 'filter', label: 'Filter' }, { key: 'lfo', label: 'LFOs' }, { key: 'knobs', label: 'Knobs' }],
  params: [...PARAMS, ...SPEEDS, ...TABLES].map((p) => ({ ...p, send: (_v, ctx, d) => once(p.row ? `t${p.row.t}.${p.row.r}` : p.key, dp(p, d, chan(ctx))) })),
  layout: [...['voice', ...range(3).map((x) => `osc${x + 1}`), 'filter', 'lfo', 'knobs'].flatMap(groupsOf).map((group) => ({ group })), ...range(3).map((x) => ({ group: `Table ${x + 1}`, wide: true, rows: range(ROWS).map((r) => ({ label: String(r), keys: ['w', 'y', 'x', 'm', 'n'].map((k) => `t${x + 1}.${r}.${k}`) })) }))],
  groupInfo: {
    'Filter envelope': envelope('fa', 'fd', 'fs', 'fr'), ...Object.fromEntries(range(3).map((x) => [`Osc ${x + 1} Envelope`, envelope(...'adsr'.split('').map((k) => `osc${x + 1}.${k}`))])),
    ...Object.fromEntries(range(3).map((x) => [`Table ${x + 1}`, { note: 'Each step sets the waveform and the pitch while a note plays, from step 0 to End or Loop. Steps after that are not played.' }])),
    'Knob 1': { note: 'What the four knobs of the unit move in this patch, and between which values.' },
  },
  note: `Changes are heard at once in the patch that plays. The unit cannot be asked for it: ${HOW[0].toLowerCase()}${HOW.slice(1)}, and this page shows it.`,
  sendAll: { label: 'Play on the unit', title: 'Puts the whole sound into the patch that plays. It is not stored', memory: false, build: (d, ctx) => playNow(d, ctx) },
  toSyx: (d) => dump(d), fromSyx: (msgs) => msgs.map(read).find(Boolean) ?? null, receive: (raw) => (raw[0] === 0xf0 ? read(raw) : null),
  actions: [
    { label: 'Add to the unit', needs: 'sysex', title: 'Stores the patch in the selected place, or in the next free one. No patch is replaced', run: async (api) => {
      if (!(await api.confirm('Add to the unit', 'Store this patch in the unit? It goes into the selected place if that is free, else into the next free one. No patch is replaced.', 'Add'))) return false;
      await api.g.client.send(Uint8Array.from(dump(api.data))); api.toast('The patch was sent. Select it on the unit to play it.', 'good'); return false;
    } },
    { label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Play on the unit)', run: (api) => api.setData(initPatch()) },
  ],
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ translator
const byKey = new Map(PARAMS.map((p) => [p.key, p]));
const COMMON_WAVE = { 1: 'triangle', 2: 'saw', 4: 'square', 5: 'square', 8: 'noise' }, LFO_WAVE = { 0: 'triangle', 1: 'saw', 2: 'saw', 3: 'square', 4: 'sample-hold', 7: 'square' };
const semis = (v) => (v + 64) % 128 - 64;
function toCommon(d) {
  const v = (k) => readParam(d, byKey.get(k)), poly = v('poly'), used = poly ? [0] : [0, 1, 2].filter((x) => v(`osc${x + 1}.on`)), env = (x) => ({ attack: v(`osc${x + 1}.a`) / 15, decay: v(`osc${x + 1}.d`) / 15, sustain: v(`osc${x + 1}.s`) / 15, release: v(`osc${x + 1}.r`) / 15 });
  const f = v('ftype');
  return {
    model: COMMON_MODEL, kind: 'patch', name: text(d),
    voice: { mode: poly ? 'poly' : v('legato') ? 'legato' : 'mono', portamento: { on: v('osc1.porta') > 0, time: v('osc1.porta') / 99 }, bendUp: v('osc1.bend'), bendDown: v('osc1.bend') },
    osc: used.map((x) => ({ wave: COMMON_WAVE[v(`osc${x + 1}.wave`)] ?? 'saw', coarse: v(`osc${x + 1}.trans`), fine: Math.round((v(`osc${x + 1}.detune`) * 100) / 64), pulseWidth: Math.min(1, v(`osc${x + 1}.pw`) / 128), sync: !!v(`osc${x + 1}.sync`), level: 1 })),
    mix: { ring: used.some((x) => v(`osc${x + 1}.ring`)) ? 1 : 0 },
    filter: { type: f & 1 ? 'lpf' : f & 2 ? 'bpf' : f & 4 ? 'hpf' : 'lpf', cutoff: v('cutoff') / 127, resonance: v('reso') / 15, envDepth: ((v('finv') ? -1 : 1) * v('fdepth')) / 127, env: { attack: v('fa') / 127, decay: v('fd') / 127, sustain: v('fs') / 127, release: v('fr') / 127 } },
    amp: { env: env(used[0] ?? 0) },
    lfo: range(4).map((x) => ({ wave: LFO_WAVE[v(`lfo${x + 1}.type`)] ?? 'triangle', rate: 1 - v(`lfo${x + 1}.speed`) / 127, depth: v(`lfo${x + 1}.depth`) / 127, fade: v(`lfo${x + 1}.fade`) / 127 })),
    extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Patch (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  let d = initPatch(); if (c?.kind && c.kind !== 'patch') { r.dropped.push('This sound is no synth patch'); return { data: base ? Uint8Array.from(base) : d, report: tidy(r) }; }
  if (c?.name) { d = putText(d, c.name); r.mapped.push('Name'); }
  const set = (k, v) => { const p = byKey.get(k), bits = p.bits ?? 8, m = ((1 << bits) - 1) << (p.shift ?? 0), y = p.options ? v : clamp(v, p.min, p.max); d[p.offset] = (d[p.offset] & ~m) | ((y << (p.shift ?? 0)) & m); }, up = (k, v, top = 127) => { if (Number.isFinite(v)) set(k, Math.round(v * top)); };
  const oscs = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), poly = c?.voice?.mode === 'poly' && oscs.length === 1;
  set('poly', poly ? 1 : 0); set('legato', c?.voice?.mode === 'legato' ? 1 : 0); if (c?.voice?.mode === 'poly' && !poly) r.approximated.push('Poly → one note with its oscillators');
  const e = c?.amp?.env || {}, port = c?.voice?.portamento;
  range(3).forEach((n) => {
    const o = oscs[n] ?? (poly ? oscs[0] : null), k = `osc${n + 1}`; set(`${k}.on`, o || !n ? 1 : 0); set(`route${n + 1}`, 1);
    for (const [a, b] of [['attack', 'a'], ['decay', 'd'], ['sustain', 's'], ['release', 'r']]) up(`${k}.${b}`, e[a], 15);
    if (port) up(`${k}.porta`, port.on === false ? 0 : port.time, 99); if (Number.isFinite(c?.voice?.bendUp)) set(`${k}.bend`, c.voice.bendUp);
    if (!o) return;
    const w = String(o.wave || ''), known = /noise/.test(w) ? 8 : /saw/.test(w) ? 2 : /pulse|square/.test(w) ? 4 : /tri|sine/.test(w) ? 1 : 0; set(`${k}.wave`, known || 2); if (!known) r.approximated.push(`${w || 'A wave'} → Sawtooth (Osc ${n + 1})`);
    if (Number.isFinite(o.coarse)) set(`${k}.trans`, o.coarse); up(`${k}.detune`, o.fine, 0.64); up(`${k}.pw`, o.pulseWidth, 128); set(`${k}.sync`, o.sync ? 1 : 0);
  });
  if (oscs.length) r.mapped.push('Oscillators'); if (oscs.length > 3) r.dropped.push(`Oscillators 4-${oscs.length}`);
  if (Object.keys(e).length) r.mapped.push('Amp envelope'); if (c?.mix?.ring) { set('osc1.ring', 1); r.approximated.push('Ring modulation'); }
  const f = c?.filter || {}; if (f.type) set('ftype', { lpf: 1, bpf: 2, hpf: 4 }[f.type] ?? 1);
  up('cutoff', f.cutoff); up('reso', f.resonance, 15); if (Number.isFinite(f.envDepth)) { up('fdepth', Math.abs(f.envDepth)); set('finv', f.envDepth < 0 ? 1 : 0); } for (const [a, b] of [['attack', 'fa'], ['decay', 'fd'], ['sustain', 'fs'], ['release', 'fr']]) up(b, f.env?.[a]); if (Object.keys(f).length) r.mapped.push('Filter');
  (c?.lfo || []).slice(0, 4).forEach((l, i) => { if (!l) return; const k = `lfo${i + 1}`; if (Number.isFinite(l.rate)) up(`${k}.speed`, 1 - l.rate); up(`${k}.depth`, l.depth); up(`${k}.fade`, l.fade); if (l.wave) set(`${k}.type`, { square: 3, pulse: 3, saw: 1, ramp: 2, 'sample-hold': 4, random: 4 }[l.wave] ?? 0); r.approximated.push(`LFO ${i + 1}`); });
  if (Object.values(c?.effects || {}).some((q) => q?.level)) r.dropped.push('Effects: the unit has none');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the demo unit
function simulate() {
  const st = { mem: new Uint8Array(1024), places: Array(100).fill(null), at: 0, cleared: 0 };
  const load = (d) => d.forEach((v, i) => { st.mem[placeOf(i)] = v; });
  st.page = () => Uint8Array.from({ length: SIZE }, (_, i) => st.mem[placeOf(i)]);
  range(8).forEach((i) => { const d = putText(initPatch(), `Demo ${i + 1}`); d[OSC(0) + 15] = [0x20, 0x40, 0x10, 0x80][i % 4]; d[26] = 30 + 12 * i; d[OSC(0) + 20] = i % 2 ? 4 : 0; d.set([0x80, 45, 0x20, 0xc7, LOOP, 1], TAB(0)); st.places[i] = d; }); load(st.places[0]);
  st.dump = () => [dump(st.page())];
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xb0) { const x = CC_OSC.findIndex((c) => raw[1] === c || raw[1] === c + 1); if (x >= 0) { const m = raw[1] === CC_OSC[x] ? 2 : 4, i = placeOf(OSC(x) + 15); st.mem[i] = raw[2] >= 64 ? st.mem[i] | m : st.mem[i] & ~m; } return []; }
    if (!ours(raw)) return [];
    if (raw[6] === 0x01) st.cleared++;
    if (raw[6] === 0x02) { const d = read(raw), free = [...range(100 - st.at, st.at), ...range(st.at)].find((i) => !st.places[i]); if (d && free !== undefined) st.places[free] = d; }
    if (raw[6] === 0x04) { const i = (raw[7] << 7) | raw[8], m = (raw[9] << raw[10]) & 255; st.mem[i] = (st.mem[i] & ~m) | ((raw[11] << raw[10]) & m); }
    return [];
  } };
}

const kindOf = (raw) => (!ours(raw) ? null : read(raw) ? `patch ${text(read(raw))}` : { 0x01: 'clear the patch memory', 0x03: 'next place', 0x04: 'one setting' }[raw[6]] ?? null);
export default {
  coverage: 'Edits every setting of a patch while it plays, with the three waveform tables, and adds patches to the unit. The unit sends its patches from its System menu. Built from the owner\'s manual, not checked on hardware.',
  fromDocs: true, deviceId: false, identity: false, sysex: { manufacturer: [0x00, 0x20, 0x3c], model: 0x01 },
  unitSetup: [
    { name: 'BaseCh', value: 'the channel on this page', where: 'System, MIDI', need: 'notes, Sync and Ring modulation.' },
    { name: 'SYSEXDump', value: 'Patch', where: 'System, MIDI', when: 'to show a patch here', need: 'reading a patch.', more: 'The unit asks which patch, then ENTER sends it.' },
  ],
  recognise: (raw) => ours(raw) && [0x01, 0x02, 0x03, 0x04].includes(raw[6]), isOwn: ours, isRequest: () => false,
  describe: (raw) => { const k = kindOf(raw); return k ? `${UNIT} ${k}` : null; },
  skipOnSend: (raw) => (!ours(raw) || read(raw) || listed(raw) ? null : raw[6] === 0x01 ? 'it clears the patch memory' : raw[6] === 0x03 ? 'it moves to the next patch place' : 'the manual does not list it'),
  sendQuestion: (msgs) => { const n = msgs.filter((m) => read(m)).length; return n ? `This adds ${n === 1 ? 'a patch' : `${n} patches`} to the ${UNIT}, in free places. No patch is replaced. Go on?` : null; },
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : b[6] === 0x02 ? 300 : 5), simulate,
  panelDump: { text: `select ${SEND}, then AllPatch, and press ENTER`, quiet: 4000 },
  libraryItems: (msgs) => msgs.map((m, i) => { const d = read(m); return d ? { key: String(i), label: 'Patch', msgs: [m], name: text(d), object: 'patch', data: d } : null; }).filter(Boolean),
  objects: [patch],
  midiNotes: ['Controllers 20 to 23 are free sources for the LFOs of the unit.', 'The knobs of the unit send controllers 16 to 19.'],
  _test: { dp, listed, rowMsgs },
};
