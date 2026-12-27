// Moog Messenger (system 1.1.0): the words of a preset, of its sequence and of the settings, the messages that carry them and
// the settings of the editor. Read from the unit's own program; what was checked and how: docs/devices/moog-messenger.md.
//
// F0 04 31 <type> <number, 14 bits> <value> ... The head is 16 bytes long. Data follows as seven bytes (0 0 0 0 0 0 1) and words of
// three bytes: 4x (bits 15-12), bits 11-6, bits 5-0. A record is a head of 7 words (kind and version, length, words of the name,
// switches, words, amounts, sum of all that follows), the name, the switches 16 in a word, the words two in a word, the amounts
// (-1..+1 as -8191..+8191). A preset is two records, the sound and its sequence; the settings are one.
// Never sent: type 3F (erases), 13, 40, 41, 43, 7F and 3B (tests and calibration), 03 (all presets at once), 02 (stores over the preset in use).

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const u16 = (d, i) => (d[2 * i] << 8) | d[2 * i + 1];
export const put16 = (d, i, v) => { d[2 * i] = (v >> 8) & 255; d[2 * i + 1] = v & 255; };
const HEAD = 7, FULL = 8191;

/** The three kinds of record: where each part starts, in words. */
const record = (kind, version, name, bools, words, floats) => {
  const nameAt = HEAD, boolAt = nameAt + name, wordAt = boolAt + Math.ceil(bools / 16), floatAt = wordAt + Math.ceil(words / 2);
  return { kind, version, name, bools, words, floats, nameAt, boolAt, wordAt, floatAt, length: floatAt + floats };
};
export const SOUND = record(0xef00, 7, 12, 0x55, 0x1c, 0x2b), SEQ = record(0xee00, 7, 0, 0x180, 0xf4, 0x53), SETTINGS = record(0xfe00, 4, 0, 0x0f, 0x0e, 2);
export const SEQ_AT = SOUND.length, WORDS = SOUND.length + SEQ.length, PSIZE = 2 * WORDS, GSIZE = 2 * SETTINGS.length, NAME_LEN = SOUND.name;

const signed = (v) => (v > 0x7fff ? v - 0x10000 : v);
/** One value of a record that starts at word `at`: kind b (switch), w (word) or f (amount, -8191..8191). */
export function peek(d, at, r, kind, i) {
  if (kind === 'b') return (u16(d, at + r.boolAt + (i >> 4)) >> (i & 15)) & 1;
  if (kind === 'w') return d[2 * (at + r.wordAt) + i];
  return signed(u16(d, at + r.floatAt + i));
}
export function poke(d, at, r, kind, i, v) {
  if (kind === 'b') { const k = at + r.boolAt + (i >> 4), m = 1 << (i & 15); put16(d, k, v ? u16(d, k) | m : u16(d, k) & ~m); } else if (kind === 'w') d[2 * (at + r.wordAt) + i] = v & 255;
  else put16(d, at + r.floatAt + i, Math.max(-FULL, Math.min(FULL, Math.round(v))) & 0xffff);
}
function closeRecord(d, at, r) {
  [r.kind | r.version, r.length, r.name, r.bools, r.words, r.floats, 0].forEach((v, i) => put16(d, at + i, v));
  let s = 0; for (let i = HEAD; i < r.length; i++) s += u16(d, at + i);
  put16(d, at + 6, s & 0xffff);
}
/** Heads and sums as the unit writes them. */
export const closed = (d) => { const o = Uint8Array.from(d); if (o.length === GSIZE) closeRecord(o, 0, SETTINGS); else { closeRecord(o, 0, SOUND); closeRecord(o, SEQ_AT, SEQ); } return o; };

/** A record of this or an older system, written into `out` at word `to`. Returns its length, or 0 when the unit would refuse it. */
function readRecord(src, from, out, to, r, oldest) {
  const have = src.length / 2 - from, h = (i) => u16(src, from + i), version = h(0) & 255, len = have >= HEAD ? h(1) : 0;
  if (!len || len > have || (h(0) & 0xff00) !== r.kind || version > r.version || version < oldest) return 0;
  const old = record(r.kind, version, h(2), h(3), h(4), h(5));
  if (old.length !== len || old.name > r.name || old.bools > r.bools || old.words > r.words || old.floats > r.floats) return 0;
  let s = 0; for (let i = HEAD; i < len; i++) s += h(i);
  if ((s & 0xffff) !== h(6)) return 0;
  for (const i of range(old.name)) put16(out, to + r.nameAt + i, h(old.nameAt + i));
  for (const [k, n] of [['b', old.bools], ['w', old.words], ['f', old.floats]]) for (const i of range(n)) poke(out, to, r, k, i, peek(src, from, old, k, i));
  // what the unit itself changes in older ones
  if (r === SOUND && version < 7 && old.words > 20) poke(out, to, r, 'w', 20, 15 - peek(src, from, old, 'w', 20));
  if (r === SEQ && version === 3) { for (const i of range(64)) poke(out, to, r, 'b', 320 + i, 0); poke(out, to, r, 'f', 81, peek(src, from, old, 'w', 1) * 0.01 * FULL); poke(out, to, r, 'f', 82, peek(src, from, old, 'w', 2) * 0.01 * FULL); }
  if (r === SETTINGS && version === 2) { poke(out, to, r, 'f', 0, 0); poke(out, to, r, 'f', 1, 0); }
  return len;
}

// ------------------------------------------------------------------ messages
export const TYPE = { current: 2, all: 3, panel: 4, preset: 5, request: 6, settings: 7, keep: 0x10, set: 0x11, changed: 0x12 };
const OWN = [0xf0, 0x04, 0x31], DATA = new Set([2, 3, 4, 5, 7]), LEAD = 16 + 7;
const three = (v) => [0x40 | ((v >> 12) & 15), (v >> 6) & 63, v & 63];
const head = (type, number, value = [], tail = 0) => [...OWN, type, (number >> 7) & 127, number & 127, ...value, ...new Array(8 - value.length).fill(0), tail, 0];
const packed = (d) => { const o = []; for (let i = 0; i < d.length; i += 2) o.push(...three(u16(d, i / 2))); return o; };
const load = (type, number, value, d) => [...head(type, number, value, 0x60), 0, 0, 0, 0, 0, 0, 1, ...packed(closed(d)), 0xf7];
const FORM = SOUND.version << 7;
export const M = {
  askPanel: () => [...head(TYPE.request, 0), 0xf7],
  askPreset: (n) => [...head(TYPE.request, 0x80 | (n >> 4), [n & 15]), 0xf7],
  askSettings: () => [...head(TYPE.request, 4 << 7), 0xf7],
  panel: (d) => load(TYPE.panel, FORM, [], d),
  preset: (n, d) => load(TYPE.preset, FORM | (n >> 4), [n & 15], d),
  settings: (d) => load(TYPE.settings, SETTINGS.version << 7, [], d),
  /** The unit takes single settings for one second after "keep", and only over USB. */
  set: (number, v) => [[...head(TYPE.keep, 0), 0xf7], [...head(TYPE.set, number, three(v & 0xffff)), 0xf7]],
};
export const kindOf = (raw) => (raw?.length >= 17 && OWN.every((v, i) => raw[i] === v) ? raw[3] : null);
/** The preset a message belongs to, 0..255. */
export const numberOf = (raw) => ((raw[5] & 15) << 4) | (raw[6] & 15);
export const isPreset = (raw) => [TYPE.current, TYPE.panel, TYPE.preset].includes(kindOf(raw)) && raw.length > LEAD + 30;
export const isSettings = (raw) => kindOf(raw) === TYPE.settings && raw.length > LEAD + 30;
function bytesOf(raw, from, words) {
  const o = new Uint8Array(2 * words);
  for (let i = 0, at = from; i < words; i++, at += 3) { if (!((raw[at] ?? 0) & 0x40)) return o.slice(0, 2 * i); put16(o, i, ((raw[at] & 15) << 12) | ((raw[at + 1] & 63) << 6) | (raw[at + 2] & 63)); }
  return o;
}
const wordsIn = (raw) => Math.floor((raw.length - 1 - LEAD) / 3);
const noData = (what) => { throw new Error(`These ${what} are damaged or come from a newer system.`); };
// what the systems before the heads held: switches, words and amounts of the sound and of the sequence, by the version in the message
const OLD = [[[17, 18, 37]], [[17, 20, 39]], [[81, 22, 39]], [[81, 22, 41], [320, 243, 81]], [[83, 23, 41], [384, 243, 83]], [[83, 24, 42], [384, 243, 83]], [[84, 24, 42], [384, 244, 83]]];
function withHeads(bytes, version) {
  if (version > 6) return bytes;
  const parts = []; let at = 0;
  OLD[version].forEach(([b, w, f], k) => {
    const r = record([0xef00, 0xee00][k], version, k ? 0 : NAME_LEN, b, w, f), o = new Uint8Array(2 * r.length);
    o.set(bytes.subarray(2 * at, 2 * (at + r.length - HEAD)), 2 * HEAD); at += r.length - HEAD; closeRecord(o, 0, r); parts.push(...o);
  });
  return Uint8Array.from(parts);
}
function presetFrom(data, version) {
  const o = initPreset(), bytes = withHeads(data, version), n = readRecord(bytes, 0, o, 0, SOUND, 0);
  if (!n || (version > 2 && !readRecord(bytes, n, o, SEQ_AT, SEQ, 3))) noData('preset data');
  return closed(o);
}
export const decodePreset = (raw) => presetFrom(bytesOf(raw, LEAD, wordsIn(raw)), raw[4]);
export function decodeSettings(raw) { const o = initSettings(); if (!readRecord(bytesOf(raw, LEAD, wordsIn(raw)), 0, o, 0, SETTINGS, 2)) noData('settings'); return closed(o); }
/** "Send All Presets" of the unit: one message with the settings and then every preset. */
export function decodeAll(raw) {
  if (kindOf(raw) !== TYPE.all) return null;
  const size = (raw[6] << 7) | raw[7], first = (raw[8] << 7) | raw[9], out = { settings: null, presets: [] };
  if (!size || !first) return null;
  let at = 16;
  for (let k = 0; at + 7 < raw.length - 1 && k < 257; k++) {
    const n = k ? size : first, b = bytesOf(raw, at + 7, n); at += 7 + 3 * n;
    if (k) out.presets.push(presetFrom(b, raw[5])); else { const o = initSettings(); if (readRecord(b, 0, o, 0, SETTINGS, 2)) out.settings = closed(o); }
  }
  return out;
}
/** {number, value} of a single setting from the unit (type 12) or to it (type 11). */
export const oneOf = (raw) => ([TYPE.set, TYPE.changed].includes(kindOf(raw)) && raw.length === 17 ? { number: (raw[4] << 7) | raw[5], value: ((raw[6] & 15) << 12) | ((raw[7] & 63) << 6) | (raw[8] & 63) } : null);
const GROUPS = [[0, 'b'], [0, 'w'], [0, 'f'], [1, 'b'], [1, 'w'], [1, 'f'], [2, 'b'], [2, 'w'], [2, 'f']], RECORDS = [SOUND, SEQ, SETTINGS], BLOCK = 1800;
export const numberFor = (rec, kind, i) => GROUPS.findIndex(([r, k]) => RECORDS[r] === rec && k === kind) * BLOCK + i;
/** Puts a single setting into the preset (or the settings); null when it belongs to the other one. */
export function putOne(d, { number, value }) {
  const g = GROUPS[Math.floor(number / BLOCK)], i = number % BLOCK, r = g && RECORDS[g[0]];
  if (!r || i >= { b: r.bools, w: r.words, f: r.floats }[g[1]] || (d.length === GSIZE) !== (r === SETTINGS)) return null;
  const o = Uint8Array.from(d); poke(o, r === SEQ ? SEQ_AT : 0, r, g[1], i, g[1] === 'f' ? signed(value) : value);
  return closed(o);
}

// ------------------------------------------------------------------ the name and the starting values
const PRINT = (c) => c > 31 && c < 127;
export const presetName = (d) => range(NAME_LEN).map((i) => u16(d, SOUND.nameAt + i)).map((c) => (PRINT(c) ? String.fromCharCode(c) : '')).join('').trimEnd();
export const putName = (d, t) => { const o = Uint8Array.from(d), s = [...String(t)].filter((c) => PRINT(c.charCodeAt(0))).slice(0, NAME_LEN); for (const i of range(NAME_LEN)) put16(o, SOUND.nameAt + i, i < s.length ? s[i].charCodeAt(0) : 0); return closed(o); };
const START = {
  b: [10, ...range(64, 17)], w: { 0: 2, 1: 2, 8: 2, 12: 12, 16: 6, 17: 6, 20: 12 },
  f: { 1: 0.5, 2: 0.5, 4: 0.5, 6: 0.5, 11: 1, 16: 0.4, 17: 0.5, 21: 1, 24: 0.4, 27: 0.8, 33: 1, 35: 0.5, 38: 0.3, 39: 0.5 },
};
/** The plain preset that the unit starts from (PANEL held for two seconds). */
export function initPreset() {
  const d = new Uint8Array(PSIZE), a = (k, i, v) => poke(d, 0, SOUND, k, i, v), s = (k, i, v) => poke(d, SEQ_AT, SEQ, k, i, v);
  START.b.forEach((i) => a('b', i, 1)); Object.entries(START.w).forEach(([i, v]) => a('w', Number(i), v)); Object.entries(START.f).forEach(([i, v]) => a('f', Number(i), Math.trunc(v * FULL)));
  for (const i of range(64)) { s('b', i, 1); s('w', 3 + i, 60); s('w', 67 + i, 100); s('b', 320 + i, 1); }
  for (const i of range(16)) { s('b', 256 + i, 1); s('w', 195 + i, 60); s('w', 211 + i, 100); }
  for (const i of [0, 81, 82]) s('f', i, Math.trunc(0.5 * FULL));
  return closed(d);
}
export function initSettings() {
  const d = new Uint8Array(GSIZE);
  [0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1].forEach((v, i) => poke(d, 0, SETTINGS, 'b', i, v));
  [0, 0, 0, 0, 0, 1, 3, 3].forEach((v, i) => poke(d, 0, SETTINGS, 'w', i, v));
  return closed(d);
}

// ------------------------------------------------------------------ the settings of the editor
const list = (s) => s.split('~').map((x, i) => [i, x]), trim = (v, n = 1) => String(Number(v.toFixed(n)));
const TARGETS = [[0, 'None'], [1, 'Tune of both oscillators'], [2, 'Oscillator 2 frequency'], [3, 'Oscillator 1 wave'], [4, 'Oscillator 2 wave'], [5, 'Oscillator 1 level'], [6, 'Oscillator 2 level'], [8, 'Sub oscillator wave'], [9, 'Sub oscillator level'], [10, 'Noise level'], [11, 'FB/EXT IN level'],
  [12, 'Cutoff'], [13, 'Resonance'], [14, 'Oscillator 2 to cutoff'], [15, 'Filter envelope amount'], [17, 'Oscillator mod amount'], [18, 'LFO 2 rate'], [19, 'LFO 1 rate'], [20, 'LFO 1 depth'], [21, 'Mod wheel'],
  [22, 'Amp attack'], [23, 'Amp decay'], [24, 'Amp sustain'], [25, 'Amp release'], [26, 'Filter attack'], [27, 'Filter decay'], [28, 'Filter sustain'], [29, 'Filter release'], [30, 'Glide time']];
const BEND_UP = [...range(12, 1), 14, 17, 19, 24], BEND_DOWN = [...range(12, 1), 17, 19, 22, 24];
const PATTERNS = 'Up~Down~As played~Random~Leapfrog up (+2 -1)~Leapfrog down (-2 +1)~Inner to outer, up~Inner to outer, down~Outer to inner, up~Outer to inner, down~Pedal tone, up~Pedal tone, down~Pedal tone, random';
const OCTAVES = '1 octave~2 octaves, by pattern~3 octaves, by pattern~4 octaves, by pattern~2 octaves, by note~3 octaves, by note~4 octaves, by note~2 octaves, random~3 octaves, random~4 octaves, random';
const DIVISIONS = '1/32~1/16 triplet~1/32 dotted~1/16~1/8 triplet~1/16 dotted~1/8~1/4 triplet~1/8 dotted~1/4~1/2 triplet~1/4 dotted~1/2~1/1 triplet~1/2 dotted~1/1';
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
export const noteOf = (s) => { const m = /^\s*([a-g])(#|b)?\s*(-?\d)\s*$/i.exec(String(s)); if (m) return Math.max(0, Math.min(127, { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1))); const n = Number(s); return String(s).trim() !== '' && Number.isInteger(n) && n >= 0 && n < 128 ? n : null; };
const num = (s) => { const m = /[-+]?\d+(?:[.,]\d+)?/.exec(String(s)); return m ? Number(m[0].replace(',', '.')) : null; };
const pct = (v) => `${trim((100 * v) / FULL)}%`, plus = (v) => `${v > 0 ? '+' : ''}${pct(v)}`, held = (v, lo) => Math.max(lo, Math.min(FULL, Math.round(v)));
const LOOK = {
  pct: { format: pct, parse: (s) => { const n = num(s); return n === null ? null : held((n * FULL) / 100, 0); } },
  bip: { min: -FULL, format: plus, parse: (s) => { const n = num(s); return n === null ? null : held((n * FULL) / 100, -FULL); } },
  semi: { min: -FULL, format: (v) => `${v > 0 ? '+' : ''}${((7 * v) / FULL).toFixed(2)} semitones`, parse: (s) => { const n = num(s); return n === null ? null : held((n * FULL) / 7, -FULL); } },
  bpm: { format: (v) => `${Math.round(30 + (270 * v) / FULL)} BPM`, parse: (s) => { const n = num(s); return n === null ? null : held(((n - 30) * FULL) / 270, 0); } },
  fade: { min: -FULL, format: (v) => (v ? `${v < 0 ? 'In' : 'Out'} ${pct(Math.abs(v))}` : 'Off'), parse: (s) => { const n = num(s); return n === null ? (/off/i.test(s) ? 0 : null) : held(((/in/i.test(s) ? -Math.abs(n) : n) * FULL) / 100, -FULL); } },
};
const HIDDEN = 'Not in the manual';
// section, card, then the rows: label, kind and index, look or choices, CC, help
const T = {
  osc: {
    'Oscillator 1': [['Octave', 'w0', "16'~8'~4'~2'", 75], ['Wave', 'f1', 'pct', 9], ['Tune of both', 'f0', 'semi', 10]],
    'Oscillator 2': [['Octave', 'w1', "16'~8'~4'~2'", 76], ['Wave', 'f4', 'pct', 14], ['Frequency', 'f3', 'semi', 12], ['Hard sync 2 to 1', 'b0', '', 77]],
    'Oscillator modulation': [['Destination', 'w2', 'Oscillator 1 to 2 FM~Filter envelope to osc 2 frequency~Filter envelope to osc 2 wave~Filter envelope to sub wave', 72], ['Amount', 'f8', 'bip', 13], ['Separate notes', 'b84', '', null, `${HIDDEN}: the oscillators play the lowest and the highest key held (hold SYNC on the unit)`]],
    Mixer: [['Oscillator 1', 'f2', 'pct', 15], ['Oscillator 2', 'f5', 'pct', 16], ['Sub', 'f7', 'pct', 17], ['Sub wave', 'f6', 'pct', 71], ['Noise', 'f9', 'pct', 8], ['FB/EXT IN', 'f10', 'pct', 18, 'Feedback, or the signal at EXT IN']],
    Output: [['Volume', 'f38', 'pct', 7, 'A preset that is loaded brings its volume only with "Use the volume of the preset" on (Settings)']],
  },
  filter: {
    Filter: [['Cutoff', 'f11', 'pct', 19], ['Resonance', 'f12', 'pct', 21], ['Mode', 'w3', '4-pole low pass~2-pole low pass~Band pass~High pass', 109], ['Envelope amount', 'f13', 'bip', 22], ['Oscillator 2 to cutoff', 'f14', 'pct', 20], ['Keyboard tracking', 'b1', '', 78], ['Resonance bass', 'b2', '', 79, 'Keeps the low end as the resonance goes up']],
    'Filter envelope': [['Attack', 'f15', 'pct', 23], ['Decay', 'f16', 'pct', 24], ['Sustain', 'f17', 'pct', 25], ['Release', 'f18', 'pct', 26], ['Velocity', 'b4', '', 80], ['Loop', 'b5', '', 112], ['Reset', 'b15', '', null, 'Each key starts the envelope from zero']],
    'Amplitude envelope': [['Attack', 'f19', 'pct', 28], ['Decay', 'f20', 'pct', 29], ['Sustain', 'f21', 'pct', 30], ['Release', 'f22', 'pct', 31], ['Velocity', 'b6', '', 81], ['Loop', 'b7', '', 113], ['Reset', 'b16', '', null, 'Each key starts the envelope from zero'], ['Cumulative', 'b83', '', null, 'A new key goes on from the level reached']],
  },
  lfo: {
    'LFO 1': [['Rate', 'f24', 'pct', 3, 'With Sync on: the note length'], ['Range', 'w15', '0.05 - 12 Hz~0.5 - 120 Hz~5 Hz - 1.2 kHz'], ['Wave', 'w5', 'Triangle~Sawtooth~Ramp~Square', 83], ['Depth', 'f25', 'bip', 4], ['Destination', 'w6', 'Cutoff~Oscillator 2 frequency~Oscillator 1 wave~Sub wave', 85], ['Fade', 'f36', 'fade', null, 'In: the LFO comes in after a key. Out: it goes away. Up to 10 seconds'], ['Sync', 'b8', '', 102], ['Key reset', 'b9', '', 93]],
    'LFO 2': [['Rate', 'f27', 'pct', 27], ['Mod wheel', 'f29', 'pct', 1, 'The depth of LFO 2'], ['To pitch', 'b10', '', 116], ['To cutoff', 'b11', '', 117], ['To amplitude', 'b12', '', 118]],
    'Assigned modulation': [['LFO 1', 7, 26], ['LFO 2', 27, 42, `${HIDDEN}`], ['Filter envelope', 4, 23], ['Amplitude envelope', 23, 41], ['Keyboard', 9, 30], ['Velocity', 10, 31], ['Aftertouch', 11, 32], ['Expression pedal', 12, 33], ['Random per key', 13, 34, 'KB S+H on the unit']]
      .flatMap(([label, w, f, help]) => [[`${label} destination`, `w${w}`, TARGETS, null, help], [`${label} depth`, `f${f}`, 'bip', null, help]]),
  },
  key: {
    Keyboard: [['Octave', 'w8', '-2~-1~0~+1~+2', 89], ['Multi trigger', 'b3', '', 114, 'Each key starts the envelopes, also while another one is held'], ['Bend up', 'w16', BEND_UP.map((n, i) => [i, `+${n} semitone${n > 1 ? 's' : ''}`])], ['Bend down', 'w17', BEND_DOWN.map((n, i) => [i, `-${n} semitone${n > 1 ? 's' : ''}`])]],
    Glide: [['Time', 'f28', 'pct', 5], ['Type', 'w14', 'Exponential~Linear, constant rate~Linear, constant time'], ['Legato only', 'b13', ''], ['Gated', 'b14', '', null, 'The glide stops when the key is released']],
  },
  arp: {
    'Arpeggiator and clock': [['Direction', 'w22', 'Random (RND)~Pattern (PAT)~Sequencer (SEQ)', null, 'RND and PAT play the arpeggiator, SEQ the sequence'], ['Arpeggiator', 'b82', '', null, 'PLAY with DIRECTION on RND or PAT'], ['Pattern', 'w18', PATTERNS], ['Octaves', 'w19', OCTAVES], ['Pendulum', 'b81', '', null, 'Forward, then backward'], ['Dark steps', 'w21', 'Rest~Skip', null, 'What a rhythm step that is off does'],
      ['Tempo', 'f35', 'bpm', 2], ['Clock division', 'w20', DIVISIONS], ['Swing', 'f37', 'pct', null, '50% is no swing'], ['Gate length', 'f39', 'pct']],
    Rhythm: range(16).map((i) => [`Step ${i + 1}`, `b${17 + i}`, 'Off~On']),
  },
};
const SEQ_CARD = 'Sequence', STEP_CARD = 'Steps', POOL = 'Note pool';
const Q = [
  ...[['Sequence mode', 'w243', 'Play starts it, keys transpose~A key starts and transposes it~Play starts it, keys play the sound', 'The third one is not in the manual'], ['Length', 'w0', range(65).map((n) => [n, n ? String(n) : 'Empty'])], ['Gate probability', 'f81', 'pct', 'How often a step marked Chance to play is heard'], ['Note probability', 'f82', 'pct', 'How often a step marked Chance of another note changes']].map((r) => [SEQ_CARD, ...r]),
  ...range(64).flatMap((i) => [['Note', `w${3 + i}`, 'note'], ['Velocity', `w${67 + i}`, 'vel'], ['Rest', `b${i}`, 'Play~Rest'], ['Tie', `b${64 + i}`, 'Off~Tie'], ['Chance to play', `b${128 + i}`, 'Off~On'], ['Chance of another note', `b${192 + i}`, 'Off~On'], ['Moves', `w${131 + i}`, TARGETS], ['Depth', `f${1 + i}`, 'bip'], ['Movement', `b${320 + i}`, 'On~Off']].map(([l, k, x]) => [STEP_CARD, `Step ${i + 1} ${l}`, k, x])),
  ...range(16).flatMap((i) => [['use', `b${256 + i}`, 'Used~Empty'], ['note', `w${195 + i}`, 'note'], ['velocity', `w${211 + i}`, 'vel']].map(([l, k, x]) => [POOL, `Note ${i + 1} ${l}`, k, x])),
];
const S = {
  MIDI: [['MIDI in channel', 'w3', range(16).map((i) => [i, String(i + 1)])], ['Receive on every channel', 'b0', ''], ['MIDI out channel', 'w2', range(16).map((i) => [i, String(i + 1)])], ['MIDI in', 'w6', 'Off~DIN~USB~DIN and USB'], ['MIDI out', 'w7', 'Off~DIN~USB~DIN and USB'], ['Pass USB in on to', 'w8', 'Off~DIN~USB~DIN and USB'], ['Pass DIN in on to', 'w9', 'Off~DIN~USB~DIN and USB'],
    ['MIDI out sends', 'w10', 'Everything~Everything but volume~Keys and wheels~Notes only'], ['Send program changes', 'b5', ''], ['Receive program changes', 'b6', ''], ['Follow start and stop', 'b7', ''], ['Send start and stop', 'b13', '', HIDDEN], ['14-bit controllers', 'b14', '', `${HIDDEN}. Off: the unit sends 7-bit controllers`]],
  Panel: [['Local keyboard', 'b4', ''], ['Local wheels', 'b8', ''], ['Local panel', 'b9', ''], ['Knob mode', 'w5', 'Relative~Snap~Pass through'], ['Note priority', 'w4', 'Last~Low~High'], ['Aftertouch sensitivity', 'f0', 'pct', HIDDEN], ['Velocity sensitivity', 'f1', 'pct', HIDDEN]],
  Presets: [['Use the volume of the preset', 'b1', ''], ['Use the mod wheel of the preset', 'b2', ''], ['Use the octave of the preset', 'b3', '']],
  'Sequencer and CV': [['Play starts', 'w11', 'At the first step~Where it stopped'], ['Sequence to MIDI', 'b10', ''], ['Keyboard to MIDI while it plays', 'b11', ''], ['Keep the transposition', 'b12', '', `${HIDDEN}. Off: a new preset plays its sequence untransposed`], ['CV and gate out', 'w12', 'What the sound plays~Local keyboard~MIDI notes~CV and gate in~MIDI notes from DIN~MIDI notes from USB', HIDDEN], ['Clock in', 'w13', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 24, 48].map((n, i) => [i, `${n} pulse${n > 1 ? 's' : ''} per quarter note`]), HIDDEN]],
};
function makeParam(rec, at, section, group, [label, spot, look = '', cc = null, help = '']) {
  const kind = spot[0], i = Number(spot.slice(1)), key = `${rec === SEQ ? 'q' : ''}${spot}`, offset = 2 * (at + { b: rec.boolAt + (i >> 4), w: rec.wordAt, f: rec.floatAt + i }[kind]) + (kind === 'w' ? i : 0);
  const base = { key, offset, ...(kind === 'f' ? { size: 2 } : {}), ...(section ? { section } : {}), group, label, cc, number: numberFor(rec, kind, i), kind, get: (d) => peek(d, at, rec, kind, i), raw: (d) => (kind === 'f' ? peek(d, at, rec, kind, i) & 0xffff : peek(d, at, rec, kind, i)), set: (d, v) => poke(d, at, rec, kind, i, v), ...(help ? { help } : {}) };
  if (kind === 'f') return { ...base, min: 0, max: FULL, control: 'knob', ...LOOK[look] };
  if (look === 'note') return { ...base, min: 0, max: 127, format: noteText, parse: noteOf };
  if (look === 'vel') return { ...base, min: 1, max: 127 };
  // the unit's list of targets has gaps: the editor counts its choices without them
  if (look === TARGETS) return { ...base, get: (d) => Math.max(0, TARGETS.findIndex(([v]) => v === peek(d, at, rec, kind, i))), set: (d, v) => poke(d, at, rec, kind, i, TARGETS[v][0]), options: TARGETS.map(([, name], n) => [n, name]), control: 'list' };
  return look === '' ? { ...base, options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { ...base, options: Array.isArray(look) ? look : list(look), control: 'list' };
}
export const presetParams = [
  ...Object.entries(T).flatMap(([section, cards]) => Object.entries(cards).flatMap(([group, rows]) => rows.map((r) => makeParam(SOUND, 0, section, group, r)))),
  ...Q.map(([group, label, spot, look, help]) => makeParam(SEQ, SEQ_AT, 'seq', group, [label, spot, look, null, help])),
];
export const settingParams = Object.entries(S).flatMap(([group, rows]) => rows.map(([label, spot, look, help]) => makeParam(SETTINGS, 0, null, group, [label, spot, look, null, help])));
export const CARDS = { STEP: STEP_CARD, RHYTHM: 'Rhythm', POOL, MOD: 'Assigned modulation' };
export const TARGET_LIST = TARGETS, BEND = { up: BEND_UP, down: BEND_DOWN };

// ------------------------------------------------------------------ controllers: 14 bits for the knobs (the fine part 32 higher)
export const BY_CC = new Map(presetParams.filter((p) => p.cc !== null).map((p) => [p.cc, p]));
const steps = (p) => p.options.length;
/** The messages for one setting, or null when it has no controller. */
export function controlOf(p, d, ch) {
  if (p.cc === null) return null;
  const s = 0xb0 | ch, v = p.get(d);
  if (p.kind === 'b') return [[s, p.cc, v ? 127 : 0]];
  if (p.kind === 'w') { const n = steps(p), size = 128 / n; return [[s, p.cc, Math.min(127, Math.floor(size * v + size / 2))]]; }
  if (p.cc > 31) return [[s, p.cc, Math.min(127, Math.round((v * 16383) / FULL / 128))]];
  const x = Math.round((p.min < 0 ? (v + FULL) / 2 : v) * (16383 / FULL));
  return [[s, p.cc, x >> 7], [s, p.cc + 32, x & 127]];
}
/** A controller of the unit put into the preset; `fine` remembers the coarse part. */
export function hearControl(d, fine, cc, v) {
  const low = cc > 31 && cc < 64, p = BY_CC.get(low ? cc - 32 : cc);
  if (!p || (low && p.kind !== 'f')) return null;
  let x;
  if (p.kind === 'b') x = v > 63 ? 1 : 0; else if (p.kind === 'w') x = Math.min(steps(p) - 1, Math.floor((v * steps(p)) / 128));
  else if (p.cc > 31) x = Math.round((v * 128 * FULL) / 16383);
  else { if (!low) fine[p.cc] = v; const w = low ? ((fine[p.cc] ?? 64) << 7) | v : v === 127 ? 16383 : v << 7; x = p.min < 0 ? Math.round((2 * w * FULL) / 16383) - FULL : Math.round((w * FULL) / 16383); }
  const o = Uint8Array.from(d); p.set(o, x); return closed(o);
}
