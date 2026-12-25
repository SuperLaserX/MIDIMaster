// Korg ELECTRIBE SX (ESX-1) and ELECTRIBE MX (EMX-1), 2003: messages, and the bytes of a pattern, a song and the global
// settings. From the units' own programs (1.0.2 both), run in an emulator (tools/korg/esx); names from the ESX-1 owner's
// manual and the displays. docs/devices/korg-esx1.md, korg-emx1.md. mm = 71 (ESX-1) or 69 (EMX-1), n = the global MIDI
// channel. Data bytes go 7 to 8, bit 7 first; numbers of two bytes have the high byte first.
//   F0 42 3n mm 10 F7       -> 40 + the pattern being edited; sent to the unit it goes there (answer 23)
//               11 bb pp    -> 21    writes it into pattern bb x 128 + pp
//               1C bb       -> 4C bb + 64 patterns (bank A, B, C or D)
//               0A, 1A ss, 0B        the same for songs: 58 the song being edited, write into song ss, 57 all 64
//               0E          -> 51 + 192 bytes of global settings
//   answers: 21 written, 22 not written (Protect is on), 23 taken, 24 refused (it plays; with Protect also all songs and banks), 26 not understood
//   NRPN and control changes (their numbers are global settings): one setting, heard at once.
//   Bank select and program change: a pattern (Pattern mode). F3 ss: a song (Song mode).

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const two = (v) => String(v).padStart(2, '0');
const three = (v) => String(v).padStart(3, '0');
export const PATTERNS = 256, SONGS = 64, BANK = 64, SONG_HEAD = 0x210, GLOBAL = 192, STEPS = 128, MOTIONS = 24, FREE = 0xffff, EVENTS_MAX = 20000;
export const patternLabel = (i) => `${'ABCD'[i >> 6]}${two(i % 64 + 1)}`, songLabel = (i) => `Song ${two(i + 1)}`;
export const noteName = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const destStep = (n) => (n > 4 ? 16 : n === 4 ? 32 : 43);
const ONOFF = [[0, 'Off'], [1, 'On']];
export const BEATS = ['16', '32', '8Tri', '16Tri'], TICKS = 4; // ticks of a step
const PPQ = [4, 8, 3, 6].map((n) => n * TICKS);
export const SCALES = ['Chromatic', 'Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian', 'Major Blues', 'Minor Blues', 'Diminished', 'Combination Dim.', 'Major Pentatonic', 'Minor Pentatonic', 'Raga 1', 'Raga 2', 'Raga 3', 'Spanish', 'Gypsy', 'Arabian', 'Egyptian', 'Hawaiian', 'Pelog', 'Japanese', 'Ryukyu', 'Whole Tone', 'Minor 3rd', 'Major 3rd', '4th', '5th', 'Octave'];

// ------------------------------------------------------------------ how values read
const sign = (v) => (v > 0 ? `+${v}` : String(v));
export const centre = (v) => sign(Math.max(-63, v - 64)), pan = (v) => (v === 64 ? 'CNT' : v < 64 ? `L${Math.min(63, 64 - v)}` : `R${v - 64}`);
const FRACTIONS = ['1/64', '1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '3/16', '1/4', '1/3', '3/8', '1/2', '3/4', '1/1'], FROM = [0, 9, 18, 27, 36, 45, 54, 63, 72, 83, 92, 101, 110, 119];
const at = (from, words) => (v) => { let i = 0; while (i + 1 < from.length && v >= from[i + 1]) i++; return words[i]; };
export const fraction = at(FROM, FRACTIONS);
/** The Pitch Shifter's pitch in cents: 50 a step outside an octave, 100 in 3 steps inside, 60-67 none. */
export const cents = (v) => sign(v < 24 ? 50 * v - 2400 : v < 60 ? Math.round((v - 60) * 100 / 3) : v < 68 ? 0 : v < 103 ? Math.round((v - 67) * 100 / 3) : 1200 + 50 * (v - 103));
const CHORDS = ['Major', '6th', '7th', 'Maj7', 'M7(b5)', 'minor', 'm6', 'm7', 'mMaj7', 'dim', 'dim7', 'm7(b5)', 'aug', 'aug7', 'sus4', 'sus7'];
const chord = (v) => CHORDS[v >> 3], voicing = at([0, 19, 37, 55, 74, 92, 110], ['-3', '-2', '-1', '0', '+1', '+2', '+3']), harmonic = (v) => ((v + 1) / 4).toFixed(2);
export const EFFECTS = [
  ['Reverb', 'Time', 'Level'], ['BPM Sync Delay', 'Time', 'Depth', fraction], ['Short Delay', 'Time', 'Depth'], ['Mod Delay', 'Time', 'Depth', fraction], ['Grain Shifter', 'Speed', 'Balance'], ['Chorus/Flanger', 'Speed', 'Depth'],
  ['Phaser', 'Speed', 'Depth'], ['Ring Mod', 'Osc Freq', 'Balance'], ['Talking Mod', 'Formant', 'Offset', null, centre], ['Pitch Shifter', 'Pitch', 'Balance', cents], ['Compressor', 'Sens', 'Attack'], ['Distortion', 'Gain', 'Level'],
  ['Decimator', 'Freq', 'Bit'], ['EQ', 'Low Gain', 'High Gain', centre, centre], ['LPF', 'Cutoff', 'Resonance'], ['HPF', 'Cutoff', 'Resonance'],
];
const FOUR = ['Saw', 'Squ', 'Tri', 'Sin'], PLAIN = ['Saw', 'Pulse', 'Tri', 'Sin'], PAIRS = FOUR.flatMap((a) => [...FOUR, 'Ns'].map((b) => a + b)), PCM = upTo(76).map((i) => `PCM ${three(i + 1)}`), NONE = ['-'];
/** The EMX-1's oscillators: name, waves, Osc Edit 1 and 2, how their values read. */
export const OSCILLATORS = [
  ['Waveform', PLAIN, 'Waveform', 'OSC2 Pitch', null, centre], ['Dual OSC', PAIRS, 'OSC Balance', 'OSC2 Pitch', null, centre], ['Chord', FOUR, 'Chord Name', 'Voicing', chord, voicing],
  ['Unison', FOUR.flatMap((a) => [3, 4, 5, 6].map((n) => n + a)), 'Detune', 'OSC1 Pitch', null, centre], ['Ring Mod', PAIRS, 'Mod Depth', 'Mod Pitch', null, centre], ['OSC Sync', PLAIN, 'Waveform', 'Mod Pitch'],
  ['Cross Mod', PAIRS, 'Mod Depth', 'Mod Pitch', null, centre], ['VPM', FOUR, 'Mod Depth', 'Mod Harmonic', null, harmonic], ['Wave Shape', ['Type1', 'Type2'], 'Wave Shape', 'OSC2 Pitch', null, centre],
  ['Additive', FOUR, 'OSC2 Harmonic', 'OSC3 Harmonic', harmonic, harmonic], ['Comb', [...FOUR, 'Noise'], 'Feedback', 'Comb Pitch'], ['Formant', NONE, 'Formant', 'Offset', null, centre], ['Noise', NONE, 'Rate', 'Color', null, centre],
  ['PCM + Comb', PCM, 'Feedback', 'Comb Pitch'], ['PCM + Wave Shape', PCM, 'Wave Shape', 'Character'], ['Audio In + Comb', NONE, 'Feedback', 'Comb Pitch'],
];

// ------------------------------------------------------------------ the parts
/** Gate time: the byte -> ticks (4 a step: 0.25 steps), and back. */
export const gateTicks = (v) => (v < 128 ? v + 1 : v < 192 ? 128 + 2 * (v - 127) : 256 + 4 * (v - 191)), gateText = (v) => (gateTicks(v) / TICKS).toFixed(2);
export const gateByte = (t) => Math.max(0, Math.min(255, Math.round(t <= 128 ? t - 1 : t <= 256 ? 127 + (t - 128) / 2 : 191 + (t - 256) / 4)));
const LFO = ['Saw', 'Squ', 'Tri', 'S&H', 'Env'], FILTER = ['LPF', 'HPF', 'BPF', 'BPF+'], FX = ['FX 1', 'FX 2', 'FX 3'], MOTION = ['Off', 'Smooth', 'Trig Hold'];
// name -> [label, group, shift, bits, choices | null, step of its values in a message, how it reads]
const FIELDS = {
  pitch: ['Pitch', 'Part', 0, 7, null, 1, centre], glide: ['Glide', 'Part', 0, 7], level: ['Level', 'Part', 0, 7], pan: ['Pan', 'Part', 0, 7, null, 1, pan], time: ['EG Time', 'Part', 0, 7], start: ['Start Point', 'Part', 0, 7],
  amp: ['Amp EG', 'Part', 4, 1], roll: ['Roll', 'Part', 3, 1], rev: ['Reverse', 'Part', 5, 1], send: ['FX Send', 'Part', 2, 1], sel: ['FX Select', 'Part', 0, 2, FX, 43],
  ed1: ['Osc Edit 1', 'Oscillator', 0, 7], ed2: ['Osc Edit 2', 'Oscillator', 0, 7],
  ftype: ['Type', 'Filter', 0, 2, FILTER, 32], cutoff: ['Cutoff', 'Filter', 0, 7], reso: ['Resonance', 'Filter', 0, 7], egint: ['EG Int', 'Filter', 0, 7, null, 1, centre], drive: ['Drive', 'Filter', 0, 7],
  mtype: ['Type', 'Modulation', 4, 3, LFO, 16], dest: ['Destination', 'Modulation', 0, 2, null, 16], speed: ['Speed', 'Modulation', 0, 7], depth: ['Depth', 'Modulation', 0, 7, null, 1, centre], sync: ['BPM Sync', 'Modulation', 7, 1],
  motion: ['Motion Seq', 'Part', 0, 2, MOTION, 43],
};
/** kind -> where each field is in the part (at), and its number in NRPN messages and motion destinations (id). */
const list = (text) => Object.fromEntries(text.split(' ').map((x) => { const [k, v] = x.split(':'); return [k, Number(v)]; }));
const sw = (n, rev = true) => ` sel:${n} send:${n} roll:${n} amp:${n}${rev ? ` rev:${n}` : ''}`, md = (n) => ` mtype:${n} dest:${n} sync:${n} speed:${n + 1} depth:${n + 2} motion:${n + 3}`;
const SX = list('pitch:4 glide:4 ftype:5 cutoff:6 reso:7 egint:8 start:9 level:10 pan:11 time:12 amp:13 roll:14 rev:15 send:16 sel:17 mtype:18 depth:19 speed:20 dest:21 sync:22 motion:23');
const SX_DEST = ['Pitch', 'Cutoff', 'Amp', 'Pan'];
const KINDS = {
  drum: { size: 0x22, sample: 0, slice: 2, at: list(`ftype:4 cutoff:5 reso:6 egint:7 pitch:8 level:9 pan:10 time:11 start:12${sw(13)}${md(14)}`), steps: 18, id: SX, dest: SX_DEST },
  keys: { size: 0x112, sample: 0, slice: 2, at: list(`glide:4 ftype:5 cutoff:6 reso:7 egint:8 level:9 pan:10 time:11 start:12${sw(13)}${md(14)}`), notes: 18, gates: 146, id: SX, dest: SX_DEST },
  loop: { size: 0x20, sample: 0, at: list(`ftype:2 cutoff:3 reso:4 egint:5 pitch:6 level:7 pan:8 time:9 start:10${sw(11)}${md(12)}`), steps: 16, id: SX, dest: SX_DEST },
  audio: { size: 0x9c, at: list(`ftype:0 cutoff:1 reso:2 egint:3 level:4 pan:5 time:6${sw(7, false)}${md(8)}`), steps: 12, gates: 28, id: SX, dest: SX_DEST, noPitch: true },
  mdrum: { size: 0x1a, wave: 0, at: list(`pitch:1 level:2 pan:3 time:4${sw(5, false)}${md(6)}`), steps: 10, id: list('pitch:1 level:7 pan:8 time:9 amp:10 roll:11 send:13 sel:14 mtype:15 depth:16 speed:17 dest:18 sync:19 motion:20'), dest: ['Pitch', 'Amp', 'Pan'], codes: [0, 4, 5] },
  synth: { size: 0x114, osc: true, at: list(`ed1:3 ed2:4 glide:5 ftype:6 cutoff:7 reso:8 egint:9 drive:10 level:11 pan:12 time:13${sw(14, false)}${md(16)}`), notes: 20, gates: 148, id: list('ed1:3 ed2:4 glide:5 ftype:6 cutoff:7 reso:8 egint:9 drive:10 level:11 pan:12 time:13 amp:14 roll:15 send:17 sel:18 mtype:19 depth:20 speed:21 dest:22 sync:23'), dest: ['Pitch', 'Osc Edit 1', 'Osc Edit 2', 'Cutoff', 'Amp', 'Pan'] },
};
const DRUMS = ['1', '2', '3', '4', '5', '6A', '6B', '7A', '7B'].map((n) => `Drum ${n}`);
const many = (names, kind, at0, id0, bit0) => names.map((name, i) => ({ name, kind, at: at0 + i * KINDS[kind].size, id: id0 + i * 32, bit: bit0 + i }));
const SPECS = {
  esx1: {
    id: 'korg-esx1', name: 'ESX-1', full: 'Korg ELECTRIBE SX (ESX-1)', model: 0x71, size: 0x10b8, fx: 0x47c, motion: 0x488, nrpn: 0x600, // (0C00 as two 7-bit halves)
    parts: [...many(DRUMS, 'drum', 0x18, 0, 0), ...many(['Keyboard 1', 'Keyboard 2'], 'keys', 0x14a, 0x120, 10), ...many(['Stretch 1', 'Stretch 2'], 'loop', 0x36e, 0x160, 12), ...many(['Slice'], 'loop', 0x3ae, 0x1a0, 14), ...many(['Audio In'], 'audio', 0x3ce, 0x1c0, 15)],
    accents: [{ name: 'Accent', at: 0x46a, id: 0x1e0, bit: 9 }],
    order: [0, 1, 2, 3, 4, 5, 6, 7, 8, -1, 9, 10, 11, 12, 13, 14], // the unit's order of the 16 part keys -> parts
    all: 0xffff, swingOff: 0x7fff,
    global: { bend: 6, channels: [7, 8, 9], channelNames: ['Keyboard 1 and global', 'Keyboard 2', 'Drums'], channelOf: { drum: 9, keys: 7, loop: 9, audio: 9 }, notes: 10, cc: 0x17, clock: 4, filter: 5, audio: 3 },
    cc: ['speed', 'depth', 'mtype', 'dest', 'sync', 'cutoff', 'reso', 'egint', 'ftype', 'pitch', 'pan', 'time', 'level', 'start', 'amp', 'roll', 'rev', 'send', 'sel', 'motion'],
    ccStart: [89, 90, 87, 88, 82, 74, 71, 79, 83, 5, 10, 75, 7, 18, 86, 85, 19, 91, 81, 80, 12, 92, 93, 20, 13, 94, 95, 21, 24, 25, 26, 22, 23], // the factory's, by the manual
  },
  emx1: {
    id: 'korg-emx1', name: 'EMX-1', full: 'Korg ELECTRIBE MX (EMX-1)', model: 0x69, size: 0x12c6, fx: 0x68a, motion: 0x696, nrpn: 0x400,
    parts: [...many(DRUMS, 'mdrum', 0x18, 0xa0, 0), ...many(upTo(5).map((i) => `Synth ${i + 1}`), 'synth', 0x102, 0, 9)],
    accents: [{ name: 'Drum Accent', at: 0x666, id: 0x1e2, bit: -1 }, { name: 'Synth Accent', at: 0x678, id: 0x1e0, bit: -1 }],
    order: [0, 1, 2, 3, 4, 5, 6, 7, 8, -1, 9, 10, 11, 12, 13, -2],
    all: 0x3fff, swingOff: 0x3fff,
    global: { bend: 6, channels: [7, 8, 9, 10, 11, 12], channelNames: ['Synth 1 and global', 'Synth 2', 'Synth 3', 'Synth 4', 'Synth 5', 'Drums'], channelOf: { mdrum: 12, synth: 7 }, notes: 13, cc: 0x16, clock: 4, filter: 5, audio: 3 },
    cc: ['otype', 'ed1', 'ed2', 'speed', 'depth', 'mtype', 'dest', 'sync', 'cutoff', 'reso', 'egint', 'drive', 'ftype', 'glide', 'pan', 'time', 'level', 'amp', 'roll', 'send', 'sel', 'motion'],
    ccStart: null,
  },
};
const NOTES = [36, 38, 40, 41, 43, 42, 46, 49, 51, 60, 61, 62, 63]; // our own start where the unit's were not read
const FX_IDS = [[0x1e5, 'FX 1 Edit 1'], [0x1e6, 'FX 1 Edit 2'], [0x1e9, 'FX 2 Edit 1'], [0x1ea, 'FX 2 Edit 2'], [0x1ed, 'FX 3 Edit 1'], [0x1ee, 'FX 3 Edit 2']];

export function pack(d) {
  const out = new Uint8Array(d.length + Math.ceil(d.length / 7));
  for (let i = 0, o = 0; i < d.length; i += 7) { const top = o++; for (let k = 0; k < 7 && i + k < d.length; k++) { out[top] |= d[i + k] >> 7 << k; out[o++] = d[i + k] & 127; } }
  return out;
}
export function unpack(p) {
  const out = new Uint8Array(p.length - Math.ceil(p.length / 8));
  for (let i = 0, o = 0; i < p.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < p.length; k++) out[o++] = p[i + 1 + k] | (p[i] >> k & 1) << 7;
  return out;
}
export const bit = (d, at0, s) => d[at0 + (s >> 3)] >> (s & 7) & 1;
export const setBit = (d, at0, s, on) => { const o = at0 + (s >> 3), m = 1 << (s & 7); d[o] = on ? d[o] | m : d[o] & ~m; };
export const u16 = (d, o) => d[o] << 8 | d[o + 1], put16 = (d, o, v) => { d[o] = v >> 8 & 255; d[o + 1] = v & 255; };
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const lengthOf = (d) => (d[0x0b] & 7) + 1, beatOf = (d) => d[0x0b] >> 4 & 3, lastOf = (d) => d[0x0d] & 15, tempoOf = (d) => u16(d, 8) / 128;
/** Whether the pattern plays step s of its 128: a bar ends with its last step. */
/** The card of step s: the step grid shows up to 64 steps, so the steps of a part are on two cards. */
export const LATER = ', steps 65-128', half = (group, s) => (s < 64 ? group : group + LATER);
export const plays = (d, s) => s < 16 * lengthOf(d) && s % 16 <= lastOf(d);
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, 8)).replace(/[^ -~]/g, ' ').trimEnd();
export const setName = (d, t) => { const e = Uint8Array.from(d); for (let i = 0; i < 8; i++) e[i] = t.charCodeAt(i) || 32; return e; };

const BARS = ['00000000', '01010101', '01220122', '01230123', '01234123', '01234523', '01234563', '01234567'].map((s) => [...s].map(Number));
/** Everything of one unit: which = 'esx1' or 'emx1'. */
export function unitData(which) {
  const U = SPECS[which], X = which === 'esx1', { parts, accents, size: PATTERN, model: MODEL, global: GL } = U, P0 = parts.length;
  for (const p of parts) p.k = KINDS[p.kind];

  // ---------------------------------------------------------------- messages
  const isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b.at(-1) === 0xf7;
  const fnOf = (b) => (isOurs(b) ? b[4] : null), is = (...fns) => (b) => fns.includes(fnOf(b));
  const say = (c, fn, data = []) => { const m = new Uint8Array(6 + data.length); m.set([0xf0, 0x42, 0x30 | chOf(c), MODEL, fn]); m.set(data, 5); m[m.length - 1] = 0xf7; return m; };
  const M = {
    askPattern: (c) => say(c, 0x10), askBank: (c, b) => say(c, 0x1c, [b & 3]), askSongs: (c) => say(c, 0x0b), askSong: (c) => say(c, 0x0a), askGlobal: (c) => say(c, 0x0e),
    pattern: (c, d) => say(c, 0x40, pack(d)), bank: (c, b, d) => say(c, 0x4c, [b & 3, ...pack(d)]), song: (c, d) => say(c, 0x58, pack(d)), songs: (c, d) => say(c, 0x57, pack(d)), global: (c, d) => say(c, 0x51, pack(d)),
    writePattern: (c, i) => say(c, 0x11, [i >> 7, i & 127]), writeSong: (c, i) => say(c, 0x1a, [i & 63]),
    select: (c, i) => { const n = chOf(c); return Uint8Array.of(0xb0 | n, 0, 0, 0xb0 | n, 32, i >> 7 & 1, 0xc0 | n, i & 127); }, selectSong: (i) => Uint8Array.of(0xf3, i & 63),
    cc: (ch, cc, v) => Uint8Array.of(0xb0 | ch, cc & 127, v & 127),
    nrpn: (ch, n, v) => { const s = 0xb0 | ch; return Uint8Array.of(s, 99, n >> 7, s, 98, n & 127, s, 6, v & 127); },
  };
  const eventsIn = (d, i) => u16(d, i * SONG_HEAD + 14);
  /** The data of a dump (of 4C: 64 patterns), or null when it is not whole. */
  function dump(b) {
    const fn = fnOf(b); if (![0x40, 0x4c, 0x58, 0x57, 0x51].includes(fn)) return null;
    const d = unpack(b.subarray(fn === 0x4c ? 6 : 5, b.length - 1)), n = d.length;
    if (fn === 0x40) return n === PATTERN ? d : null;
    if (fn === 0x4c) return n === PATTERN * BANK && b[5] < 4 ? d : null;
    if (fn === 0x51) return n === GLOBAL ? d : null;
    if (fn === 0x58) return n >= SONG_HEAD && n === SONG_HEAD + 8 * eventsIn(d, 0) ? d : null;
    return n >= SONGS * SONG_HEAD && n === SONGS * SONG_HEAD + 8 * upTo(SONGS).reduce((s, i) => s + eventsIn(d, i), 0) ? d : null;
  }

  // ---------------------------------------------------------------- pattern
  const field = (n, key) => { const p = parts[n], [, , shift, bits] = FIELDS[key], n2 = key === 'dest' && p.k.dest.length !== 4 ? 3 : bits; return p.k.at[key] === undefined ? null : { at: p.at + p.k.at[key], shift, mask: (1 << n2) - 1, count: key === 'dest' ? p.k.dest.length : FIELDS[key][4]?.length ?? 1 << n2, codes: key === 'dest' ? p.k.codes : undefined }; };
  const get = (d, f) => { const v = d[f.at] >> f.shift & f.mask; return f.codes ? Math.max(0, f.codes.indexOf(v)) : v; };
  const put = (d, f, w) => { const v = f.codes ? f.codes[w] : w; d[f.at] = d[f.at] & ~(f.mask << f.shift) | (v & f.mask) << f.shift; };
  /** Our own start: no notes, plain settings, no samples (as the unit's Clear Pattern, without its bass drum). */
  function initPattern() {
    const d = new Uint8Array(PATTERN); d.fill(32, 0, 8); d.set([0x3c, 0, 0, 0, 0, 15, 0, 0x3c], 8);
    for (const o of [0x12, 0x14, 0x16]) put16(d, o, U.swingOff);
    for (const p of parts) {
      const o = p.at, a = p.k.at;
      if (p.k.sample !== undefined) put16(d, o, FREE); if (p.k.slice) d[o + p.k.slice] = 0xff;
      if (a.cutoff !== undefined) { d[o + a.cutoff] = 127; d[o + a.egint] = 64; } if (a.pitch !== undefined) d[o + a.pitch] = 64;
      d[o + a.level] = 100; d[o + a.pan] = 64; d[o + a.time] = p.kind === 'synth' ? 64 : 127; d[o + a.mtype] = p.kind === 'audio' ? 0x21 : 0x20; d[o + a.speed] = d[o + a.depth] = 64;
      if (p.k.osc) { d[o + 1] = 50; d[o + a.ed2] = 64; }
      if (p.k.notes) d.fill(0xbc, o + p.k.notes, o + p.k.notes + STEPS); if (p.k.gates) d.fill(2, o + p.k.gates, o + p.k.gates + STEPS);
    }
    for (const a of accents) { d[a.at] = 64; d.fill(0xff, a.at + 2, a.at + 18); }
    for (const i of [0, 1, 2]) d.set([1, 64, 64, 0], U.fx + 4 * i);
    for (const i of upTo(MOTIONS)) { put16(d, U.motion + 130 * i, FREE); d.fill(0x80, U.motion + 130 * i + 2, U.motion + 130 * (i + 1)); }
    return d;
  }
  const onAt = (d, n, s) => { const p = parts[n]; return p.k.notes ? !(d[p.at + p.k.notes + s] & 0x80) : !!bit(d, p.at + p.k.steps, s); };
  /** The pattern as the unit stores it: Write fills the bars behind its length with its own (BARS: which one comes from where). */
  function filled(d) {
    const e = Uint8Array.from(d), from = BARS[lengthOf(d) - 1];
    const lane = (at, n) => upTo(8).forEach((k) => e.set(d.subarray(at + from[k] * n, at + from[k] * n + n), at + k * n));
    for (const { at, k } of parts) { if (k.steps !== undefined) lane(at + k.steps, 2); if (k.notes) lane(at + k.notes, 16); if (k.gates) lane(at + k.gates, 16); }
    accents.forEach((a) => lane(a.at + 2, 2)); upTo(MOTIONS).forEach((i) => lane(motionAt(i) + 2, 16));
    return e;
  }
  const isEmpty = (d) => upTo(P0).every((n) => !upTo(16 * lengthOf(d)).some((s) => onAt(d, n, s)));
  const patternWord = (d) => [nameOf(d), `${Math.round(tempoOf(d) * 10) / 10} BPM`, isEmpty(d) ? 'empty' : ''].filter(Boolean).join(', ');

  // motion sequences: 24, each for one setting of one part
  const motionAt = (i) => U.motion + 130 * i, destAt = (d, i) => u16(d, motionAt(i));
  const DESTS = [
    ...parts.flatMap((p, n) => Object.entries(p.k.id).filter(([k]) => k !== 'motion' && p.k.at[k] !== undefined).map(([k, id]) => ({ id: p.id + id, n, k, name: `${p.name} ${['ftype', 'mtype'].includes(k) ? `${FIELDS[k][1]} ` : k === 'dest' ? 'Mod ' : ''}${['speed', 'depth'].includes(k) ? 'Mod ' : ''}${FIELDS[k][0]}` }))),
    ...accents.map((a, i) => ({ id: a.id, accent: i, name: `${a.name} Level` })), ...FX_IDS.map(([id, name], i) => ({ id, fx: i, name })),
  ];
  const DEST = new Map(DESTS.map((x) => [x.id, x])), destName = (id) => (id === FREE ? 'Free' : DEST.get(id)?.name ?? `Number ${id}`);
  /** A value of 0-127 as the setting `id` reads it. */
  function valueText(id, v, d = null) {
    const x = DEST.get(id); if (!x) return String(v);
    if (x.fx !== undefined) { const e = d && EFFECTS[d[U.fx + 4 * (x.fx >> 1)]]; return String(e?.[3 + (x.fx & 1)]?.(v) ?? v); }
    if (x.accent !== undefined) return String(v);
    if (d && (x.k === 'ed1' || x.k === 'ed2')) return String(OSCILLATORS[d[parts[x.n].at + 2] & 15][x.k === 'ed1' ? 4 : 5]?.(v) ?? v);
    const [, , , bits, choices, step0, show] = FIELDS[x.k], step = x.k === 'dest' ? destStep(parts[x.n].k.dest.length) : step0, words = x.k === 'dest' ? parts[x.n].k.dest : choices;
    return words ? words[Math.min(words.length - 1, Math.floor(v / step))] : bits === 1 ? (v < 64 ? 'Off' : 'On') : show ? show(v) : String(v);
  }

  // ---------------------------------------------------------------- one setting as a message, there and back
  const chOfPart = (gl, n) => { const c = GL.channelOf[parts[n].kind]; return gl[c + (c === 7 ? parts.slice(0, n).filter((p) => p.kind === parts[n].kind).length : 0)] & 15; };
  const ccAt = (gl, i) => { const v = gl[GL.cc + i], all = gl.subarray(GL.cc, GL.cc + U.cc.length + 13); return v < 120 && ![0, 6, 32, 38, 98, 99, 100, 101].includes(v) && all.indexOf(v) === all.lastIndexOf(v) ? v : null; };
  const melodic = (n) => !!parts[n].k.notes, ccName = (n, key) => (X && key === 'glide' ? 'pitch' : key);
  const FXCC = U.cc.length, fxField = (i, k) => ({ at: U.fx + 4 * i + k, shift: 0, mask: k === 3 ? 1 : k === 0 ? 15 : 127, count: [16, 128, 128, 2][k] }), CHAIN = { at: 0x0c, shift: 0, mask: 3, count: 4 };
  const stepOf = (key, f) => (key === 'otype' ? 8 : key === 'dest' ? destStep(f.count) : FIELDS[key]?.[5] ?? (f.mask === 1 ? 64 : 1));
  const oscField = (n) => ({ at: parts[n].at + 2, shift: 0, mask: 15, count: 16 }), partField = (n, key) => (key === 'otype' ? (parts[n].k.osc ? oscField(n) : null) : field(n, key));
  /** Setting `key` of part n (or of 'fx0'...'fx2', 'chain') as its message, by the global settings gl; null: the whole pattern has to go. */
  function liveOf(d, n, key, gl) {
    if (!gl) return null;
    const send = (ch, cc, f, step) => { const v = Math.min(127, get(d, f) * step); return cc === null ? null : M.cc(ch, cc, v); };
    if (n === 'chain') { const cc = ccAt(gl, FXCC + 12); return cc === null ? null : M.cc(gl[7] & 15, cc, get(d, CHAIN) * 32 + 16); } // (the middle of each range)
    if (typeof n === 'string') { const i = Number(n[2]); return send(gl[7] & 15, ccAt(gl, FXCC + 4 * i + key), fxField(i, key), [8, 1, 1, 64][key]); }
    const f = partField(n, key), k = parts[n].k; if (!f) return null;
    if (melodic(n)) { const i = U.cc.indexOf(ccName(n, key)); return i < 0 ? null : send(chOfPart(gl, n), ccAt(gl, i), f, stepOf(key, f)); }
    return k.id[key] === undefined ? null : M.nrpn(chOfPart(gl, n), U.nrpn + parts[n].id + k.id[key], Math.min(127, get(d, f) * stepOf(key, f)));
  }
  const fromMsg = (f, v, step) => Math.min(f.count - 1, Math.floor(v / step));
  /** A setting heard from the unit, put into d. nrpn: its number, or null and cc. -> true when it was one of the pattern's. */
  function takeLive(d, ch, nrpn, cc, v, gl) {
    if (nrpn !== null) {
      const id = nrpn - U.nrpn, n = parts.findIndex((p) => !p.k.notes && id >= p.id && id < p.id + 32); if (n < 0) return false;
      const key = Object.keys(parts[n].k.id).find((k) => parts[n].k.id[k] === id - parts[n].id && parts[n].k.at[k] !== undefined); if (!key) return false;
      const f = field(n, key); put(d, f, fromMsg(f, v, stepOf(key, f))); return true;
    }
    if (!gl) return false;
    const i = upTo(U.cc.length + 13).find((k) => ccAt(gl, k) === cc); if (i === undefined) return false;
    if (i >= FXCC) { if (ch !== (gl[7] & 15)) return false; const k = i - FXCC, f = k === 12 ? CHAIN : fxField(k >> 2, k & 3); put(d, f, fromMsg(f, v, k === 12 ? 32 : [8, 1, 1, 64][k & 3])); return true; }
    const n = parts.findIndex((p, j) => p.k.notes && chOfPart(gl, j) === ch); if (n < 0) return false;
    const key = U.cc[i] === 'pitch' && X ? 'glide' : U.cc[i], f = partField(n, key); if (!f) return false;
    put(d, f, fromMsg(f, v, stepOf(key, f))); return true;
  }

  // ---------------------------------------------------------------- settings of a pattern
  const OFF = -1, hidden = (s) => ({ dynamic: (d) => ({ hidden: !plays(d, s) }) });
  const words = (o) => (o.length === 2 && o[0] === 'Off' ? ONOFF : o.map((x, i) => [i, x]));
  const sampleText = (v) => (v === OFF ? 'OFF' : v < 256 ? three(v) : `${three(v - 256)} stereo`);
  const SAMPLES = X ? [[OFF, 'OFF'], ...upTo(384).map((i) => [i, sampleText(i)])] : null, WAVES = X ? null : upTo(207).map((i) => [i, three(i + 1)]);
  const names = { list: null }; // number -> name, from an opened card file (korg-esx-pages.js)
  let named = null, namedOf = null;
  const sampleList = () => { if (namedOf !== names.list) { namedOf = names.list; named = SAMPLES.map(([v, t]) => [v, names.list?.get(v) ? `${t} ${names.list.get(v)}` : t]); } return named ?? SAMPLES; };
  const sampleOf = (d, n) => { const p = parts[n]; if (p.k.sample !== undefined) { const v = u16(d, p.at); return v >= 384 ? OFF : v; } return p.k.wave !== undefined ? d[p.at] : OFF; };
  const soundOf = (d, n) => { const p = parts[n]; if (p.k.osc) { const o = OSCILLATORS[d[p.at + 2] & 15]; return `${o[0]}${o[1] === NONE ? '' : ` ${o[1][d[p.at]] ?? ''}`}`; } if (p.k.wave !== undefined) return `Wave ${three(d[p.at] + 1)}`; if (p.k.sample === undefined) return 'Audio In'; const v = sampleOf(d, n); return v === OFF ? 'OFF' : `${sampleText(v)}${names.list?.get(v) ? ` ${names.list.get(v)}` : ''}`; };

  function patternParams() {
    const ps = [], P = (key, label, group, section, o) => ps.push({ key, label, group, section, ...o }), C = 'pattern', K = { min: 0, max: 127, size: 1 };
    P('tempo', 'Tempo', 'Pattern', C, { offset: 8, size: 2, min: 20 * 128, max: 300 * 128, control: 'knob', format: (v) => (v / 128).toFixed(1), unit: 'BPM', get: (d) => u16(d, 8), set: (d, v) => put16(d, 8, v), parse: (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 128) : null; } });
    P('swing', 'Swing', 'Pattern', C, { offset: 0x0a, size: 1, min: 0, max: 25, format: (v) => `${v + 50} %`, parse: (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? v - 50 : null; }, help: 'Moves every second step of the parts with Swing on.' });
    P('length', 'Length', 'Pattern', C, { offset: 0x0b, shift: 0, bits: 3, options: upTo(8).map((i) => [i, String(i + 1)]), relayout: true, help: 'Bars of 16 steps, or of Last Step steps.' });
    P('beat', 'Beat', 'Pattern', C, { offset: 0x0b, shift: 4, bits: 2, options: words(BEATS), relayout: true, get: beatOf, set: (d, v) => { d[0x0b] = d[0x0b] & 0xcf | v << 4; d[0x0d] = v > 1 ? 11 : 15; }, help: 'What a step is. A new Beat sets Last Step to 16 or 12.' });
    P('last', 'Last Step', 'Pattern', C, { offset: 0x0d, shift: 0, bits: 4, options: upTo(16).map((i) => [i, String(i + 1)]), relayout: true, help: 'Each bar ends after this step. Later steps are kept, and silent.' });
    P('rolltype', 'Roll Type', 'Pattern', C, { offset: 0x0b, shift: 6, bits: 2, options: [[0, '2'], [1, '3'], [2, '4']], help: 'How many times a step sounds in a part with Roll on.' });
    P('scale', 'Arp Scale', 'Arpeggiator', C, { offset: 0x0e, size: 1, options: words(SCALES), control: 'list' });
    P('centre', 'Center Note', 'Arpeggiator', C, { offset: 0x0f, size: 1, min: 0, max: 127, format: noteName });
    P('chain', 'FX Chain', 'Effects', C, { offset: 0x0c, shift: 0, bits: 2, options: [[0, 'Off'], [1, 'FX 1 to FX 2'], [2, 'FX 2 to FX 3'], [3, 'FX 1 to FX 2 to FX 3']], live: ['chain'] });
    for (const i of [0, 1, 2]) {
      const o = U.fx + 4 * i, G = `FX ${i + 1}`, fx = (d) => EFFECTS[d[o]] ?? EFFECTS[0];
      P(`fx${i}type`, 'Type', G, C, { offset: o, size: 1, options: EFFECTS.map((e, k) => [k, e[0]]), relayout: true, live: [`fx${i}`, 0] });
      for (const k of [1, 2]) P(`fx${i}ed${k}`, `Edit ${k}`, G, C, { offset: o + k, ...K, live: [`fx${i}`, k], dynamic: (d) => ({ label: fx(d)[k], ...(fx(d)[2 + k] ? { format: fx(d)[2 + k] } : {}) }) });
      P(`fx${i}motion`, 'Motion Seq', G, C, { offset: o + 3, shift: 0, bits: 1, options: ONOFF, live: [`fx${i}`, 3], help: 'Plays the motion sequences of Edit 1 and Edit 2.' });
    }
    parts.forEach((p, n) => {
      const S = `p${n}`, N = p.name, k = p.k, o = p.at, G = (g) => (g === 'Part' ? N : `${N} ${g}`);
      if (k.sample !== undefined) P(`${S}sample`, 'Sample', G('Part'), S, { offset: o, size: 2, options: SAMPLES, control: 'list', get: (d) => sampleOf(d, n), set: (d, v) => put16(d, o, v < 0 ? FREE : v), dynamic: () => ({ options: sampleList() }), help: p.name === 'Slice' ? 'Only a sliced sample sounds here.' : p.kind === 'loop' ? 'Only a sample with a Stretch Step sounds here.' : undefined });
      if (k.slice) P(`${S}slice`, 'Slice No.', G('Part'), S, { offset: o + k.slice, size: 1, options: [[0xff, 'All'], ...upTo(128).map((i) => [i, three(i + 1)])], control: 'list', help: 'One slice of a sliced sample.' });
      if (k.wave !== undefined) P(`${S}wave`, 'Waveform', G('Part'), S, { offset: o, size: 1, options: WAVES, control: 'list', help: 'The names are on the display of the unit.' });
      if (k.osc) {
        const osc = (d) => OSCILLATORS[d[o + 2] & 15];
        P(`${S}otype`, 'Type', G('Oscillator'), S, { offset: o + 2, size: 1, options: OSCILLATORS.map((x, i) => [i, x[0]]), relayout: true, live: [n, 'otype'], set: (d, v) => { d[o + 2] = v; if (d[o] >= OSCILLATORS[v][1].length) d[o] = 0; } });
        P(`${S}wave`, 'Waveform', G('Oscillator'), S, { offset: o, size: 1, options: upTo(76).map((i) => [i, String(i + 1)]), control: 'list', dynamic: (d) => ({ options: osc(d)[1].map((x, i) => [i, x]), hidden: osc(d)[1] === NONE }) });
        P(`${S}tune`, 'Synth Tune', G('Oscillator'), S, { offset: o + 1, size: 1, min: 0, max: 100, format: (v) => sign(v - 50) });
      }
      for (const key of Object.keys(FIELDS)) {
        const f = field(n, key); if (!f) continue;
        const [label, group, shift, bits, choices, , show] = FIELDS[key], osc = key === 'ed1' ? 0 : 1, opts = key === 'dest' ? k.dest : choices ?? (bits === 1 ? ['Off', 'On'] : null);
        P(`${S}${key}`, label, G(group), S, {
          offset: f.at, live: [n, key], ...(opts ? { shift, bits: key === 'dest' && k.dest.length !== 4 ? 3 : bits, options: key === 'dest' && k.codes ? opts.map((x, i) => [k.codes[i], x]) : k.noPitch && key === 'dest' ? words(opts).slice(1) : words(opts), ...(bits === 1 ? { control: 'switch' } : {}) } : { ...K, ...(show ? { format: show } : {}) }),
          ...(group === 'Oscillator' ? { dynamic: (d) => { const x = OSCILLATORS[d[o + 2] & 15]; return { label: x[2 + osc], ...(x[4 + osc] ? { format: x[4 + osc] } : {}) }; } } : {}),
          ...(key === 'amp' ? { help: 'Off: the sound decays with EG Time. On: it stays.' } : key === 'motion' ? { help: 'Smooth: values glide. Trig Hold: a note takes the value of its step.' } : key === 'glide' ? { help: 'Works when a gate reaches the next note.' } : {}),
        });
      }
      const flag = (key, label, word, invert, help) => P(`${S}${key}`, label, G('Part'), S, { offset: word + (p.bit > 7 ? 0 : 1), options: invert ? [[0, 'Out 3/4'], [1, 'L/R']] : ONOFF, control: invert ? undefined : 'switch', get: (d) => u16(d, word) >> p.bit & 1, set: (d, v) => put16(d, word, u16(d, word) & ~(1 << p.bit) | v << p.bit), help });
      flag('bus', 'Output Bus', 0x14, true, 'Out 3/4: without the effects.'); flag('swing', 'Swing', 0x12, false); flag('accent', 'Accent', 0x16, false, 'This part follows the accent steps.'); flag('mute', 'Mute', 0x10, false);
      for (const s of upTo(STEPS)) {
        if (k.notes) {
          const a = o + k.notes + s;
          P(`${S}on${s}`, `Step ${s + 1}`, half(`Steps ${N}`, s), S, { offset: a, options: ONOFF, get: (d) => (d[a] & 0x80 ? 0 : 1), set: (d, v) => { d[a] = d[a] & 127 | (v ? 0 : 0x80); }, ...hidden(s) });
          P(`${S}note${s}`, `Step ${s + 1} Note`, half(`Steps ${N}`, s), S, { offset: a, shift: 0, bits: 7, min: 0, max: 127, format: noteName, ...hidden(s) });
        } else P(`${S}on${s}`, `Step ${s + 1}`, half(`Steps ${N}`, s), S, { offset: o + k.steps + (s >> 3), options: ONOFF, get: (d) => bit(d, o + k.steps, s), set: (d, v) => setBit(d, o + k.steps, s, v), ...hidden(s) });
        if (k.gates) P(`${S}gate${s}`, `Step ${s + 1} Gate`, half(`Steps ${N}`, s), S, { offset: o + k.gates + s, size: 1, min: 0, max: 255, format: gateText, ...hidden(s) });
      }
    });
    accents.forEach((a, i) => {
      P(`ac${i}level`, 'Level', a.name, 'accent', { offset: a.at, ...K, help: 'How much louder an accented step is.' });
      P(`ac${i}motion`, 'Motion Seq', a.name, 'accent', { offset: a.at + 1, size: 1, options: words(MOTION) });
      if (a.bit >= 0) P(`ac${i}swing`, 'Swing', a.name, 'accent', { offset: 0x12, options: ONOFF, control: 'switch', get: (d) => u16(d, 0x12) >> a.bit & 1, set: (d, v) => put16(d, 0x12, u16(d, 0x12) & ~(1 << a.bit) | v << a.bit) });
      if (a.bit >= 0) P(`ac${i}mute`, 'Mute', a.name, 'accent', { offset: 0x10, options: ONOFF, control: 'switch', get: (d) => u16(d, 0x10) >> a.bit & 1, set: (d, v) => put16(d, 0x10, u16(d, 0x10) & ~(1 << a.bit) | v << a.bit) });
      for (const s of upTo(STEPS)) P(`ac${i}on${s}`, `Step ${s + 1}`, half(`Steps ${a.name}`, s), 'accent', { offset: a.at + 2 + (s >> 3), options: ONOFF, get: (d) => bit(d, a.at + 2, s), set: (d, v) => setBit(d, a.at + 2, s, v), ...hidden(s) });
    });
    for (const i of upTo(MOTIONS)) {
      const o = motionAt(i), G = `Motion ${i + 1}`, S = `m${i >> 3}`;
      P(`mo${i}dest`, 'Setting', G, S, { offset: o, size: 2, options: [[FREE, 'Free'], ...DESTS.map((x) => [x.id, x.name])], control: 'list', relayout: true, get: (d) => destAt(d, i), set: (d, v) => put16(d, o, v), help: 'What this sequence moves. One setting goes in one sequence only.' });
      for (const s of upTo(STEPS)) P(`mo${i}v${s}`, `Step ${s + 1}`, half(G, s), S, { offset: o + 2 + s, min: OFF, max: 127, get: (d) => (d[o + 2 + s] & 0x80 ? OFF : d[o + 2 + s]), set: (d, v) => { d[o + 2 + s] = v < 0 ? 0x80 : v; }, dynamic: (d) => ({ hidden: destAt(d, i) === FREE || !plays(d, s), format: (v) => (v < 0 ? 'Off' : valueText(destAt(d, i), v, d)) }) });
    }
    return ps;
  }

  // ---------------------------------------------------------------- pattern <-> the shared groove model
  const drumRows = upTo(P0).filter((n) => !melodic(n)), keyParts = upTo(P0).filter(melodic), rowNotes = (gl) => { const l = gl ? drumRows.map((_, i) => gl[GL.notes + i] & 127) : null; return l && new Set(l).size === l.length ? l : NOTES.slice(0, drumRows.length); };
  const modelParts = (gl) => [{ key: 'D', label: X ? 'Drums and samples' : 'Drums', kind: 'drum', channel: gl ? gl[GL.channelOf[parts[0].kind]] & 15 : 9, kit: 'parts' }, ...keyParts.map((n) => ({ key: `p${n}`, label: parts[n].name, kind: 'melodic', channel: gl ? chOfPart(gl, n) : n - keyParts[0], range: [0, 127] }))];
  const barSteps = (d) => lastOf(d) + 1, tickOf = (d, s) => ((s >> 4) * barSteps(d) + s % 16) * TICKS;
  const partOfDest = (id) => { const x = DEST.get(id); return x?.n !== undefined && melodic(x.n) ? `p${x.n}` : 'D'; };
  /** gl: the global settings (channels, notes) or null. */
  function toModel(d, gl = null) {
    const events = [], notes = rowNotes(gl);
    for (const s of upTo(16 * lengthOf(d))) if (plays(d, s)) {
      const tick = tickOf(d, s);
      drumRows.forEach((n, i) => { const p = parts[n]; if (onAt(d, n, s)) events.push({ part: 'D', tick, note: notes[i], vel: 100, gate: p.k.gates ? gateTicks(d[p.at + p.k.gates + s]) : TICKS, track: n }); });
      for (const n of keyParts) { const p = parts[n]; if (onAt(d, n, s)) events.push({ part: `p${n}`, tick, note: d[p.at + p.k.notes + s] & 127, vel: 100, gate: gateTicks(d[p.at + p.k.gates + s]) }); }
      accents.forEach((a, i) => { if (bit(d, a.at + 2, s)) events.push({ part: 'D', tick, ctl: `accent${i}`, value: 1 }); });
      for (const i of upTo(MOTIONS)) { const v = d[motionAt(i) + 2 + s]; if (destAt(d, i) !== FREE && !(v & 0x80)) events.push({ part: partOfDest(destAt(d, i)), tick, ctl: `m${i}`, value: v }); }
    }
    return {
      name: nameOf(d), ppq: PPQ[beatOf(d)], timeSig: [4, 4], tempo: Math.round(tempoOf(d) * 10) / 10, swing: (50 + d[0x0a]) / 100, length: lengthOf(d) * barSteps(d) * TICKS,
      parts: modelParts(gl), events, dests: upTo(MOTIONS).map((i) => destAt(d, i)), looks: { data: d }, notes, bar: barSteps(d) * TICKS,
    };
  }
  /** The groove pattern back into the bytes: only what differs from them changes. other: notes that no part has; many: chords cut to one note. */
  function fromModel(p, d0) {
    const d = Uint8Array.from(d0), notes = p.notes ?? NOTES.slice(0, drumRows.length), bar = barSteps(d); let other = 0, more = 0;
    if (Math.abs((p.tempo ?? tempoOf(d)) - tempoOf(d)) > 0.0501) put16(d, 8, Math.round(Math.max(20, Math.min(300, p.tempo)) * 128));
    const bars = Math.max(1, Math.min(8, Math.ceil((p.length ?? lengthOf(d) * bar * TICKS) / (bar * TICKS)))), was = lengthOf(d);
    d[0x0b] = d[0x0b] & ~7 | bars - 1;
    const hit = new Map(), ctl = new Map();
    for (const e of [...p.events].sort((a, b) => a.tick - b.tick)) {
      const u = Math.floor(e.tick / TICKS + 0.001), s = Math.floor(u / bar) * 16 + u % bar; if (e.tick < 0 || s >= 16 * bars) continue;
      if (e.ctl !== undefined) { ctl.set(`${e.ctl}@${s}`, e.value); continue; }
      const n = e.part === 'D' ? drumRows[notes.indexOf(e.note)] : Number(e.part?.slice(1)); if (n === undefined || !parts[n]) { other++; continue; }
      if (hit.has(`${n}@${s}`)) { if (melodic(n)) more++; } else hit.set(`${n}@${s}`, e);
    }
    for (const s of upTo(16 * Math.max(bars, was))) if (s % 16 < bar) {
      if (s >= 16 * bars) continue; // (bars left out keep their steps, as on the unit)
      upTo(P0).forEach((n) => {
        const q = parts[n], e = hit.get(`${n}@${s}`), o = q.at;
        if (q.k.notes) { const a = o + q.k.notes + s; d[a] = e ? Math.max(0, Math.min(127, e.note)) : d[a] | 0x80; } else setBit(d, o + q.k.steps, s, !!e);
        if (q.k.gates && e && gateTicks(d[o + q.k.gates + s]) !== e.gate) d[o + q.k.gates + s] = gateByte(e.gate ?? TICKS);
      });
      accents.forEach((a, i) => setBit(d, a.at + 2, s, ctl.get(`accent${i}@${s}`) > 0));
      for (const i of upTo(MOTIONS)) if (destAt(d, i) !== FREE) { const v = ctl.get(`m${i}@${s}`), a = motionAt(i) + 2 + s; if (v === undefined) { if (!(d[a] & 0x80)) d[a] = 0x80; } else d[a] = Math.max(0, Math.min(127, Math.round(v))); }
    }
    return { data: d, other, more };
  }
  /** The rows under the grid of a part: accents (with the drums) and its motion sequences. */
  function controls(p, part) {
    const drums = !part || part.key === 'D' || part === 'D', key = part?.key ?? part;
    return [
      ...(drums ? accents.map((a, i) => ({ key: `accent${i}`, label: a.name, min: 0, max: 1, format: (v) => (v ? 'On' : 'Off') })) : []),
      ...(p?.dests ?? []).flatMap((id, i) => (id === FREE || part && partOfDest(id) !== key ? [] : [{ key: `m${i}`, label: destName(id), min: 0, max: 127, format: (v) => valueText(id, v, p.looks?.data) }])),
    ];
  }

  // ---------------------------------------------------------------- songs
  const eventsOf = (d) => (d.length - SONG_HEAD) / 8, songLength = (d) => d[0x0b] + 1, songTempo = (d) => u16(d, 8) / 128;
  const initSong = () => { const d = new Uint8Array(SONG_HEAD); d.fill(32, 0, 8); d[8] = 0x3c; return d; };
  const songWord = (d) => [nameOf(d), `${Math.round(songTempo(d) * 10) / 10} BPM`, `${songLength(d)} position${d[0x0b] ? 's' : ''}`, eventsOf(d) ? `${eventsOf(d)} events` : ''].filter(Boolean).join(', ');
  /** Song i of 64 as the bytes of one song (head and events). */
  function songsOf(d) {
    let o = SONGS * SONG_HEAD;
    return upTo(SONGS).map((i) => { const n = 8 * eventsIn(d, i), s = new Uint8Array(SONG_HEAD + n); s.set(d.subarray(i * SONG_HEAD, (i + 1) * SONG_HEAD)); s.set(d.subarray(o, o + n), SONG_HEAD); o += n; return s; });
  }
  function joinSongs(all) {
    const out = new Uint8Array(all.reduce((n, s) => n + s.length, 0)); let o = SONGS * SONG_HEAD;
    all.forEach((s, i) => { out.set(s.subarray(0, SONG_HEAD), i * SONG_HEAD); out.set(s.subarray(SONG_HEAD), o); o += s.length - SONG_HEAD; });
    return out;
  }
  /** Its positions: { pattern, offset, events: [[step, kind, value, tag]] }. */
  function songSteps(d) {
    const steps = upTo(songLength(d)).map((i) => ({ pattern: d[0x10 + i], offset: d[0x110 + i] << 24 >> 24, events: [] }));
    for (let o = SONG_HEAD; o < d.length; o += 8) steps[d[o]]?.events.push([d[o + 1], u16(d, o + 2), u16(d, o + 4), u16(d, o + 6)]);
    return steps;
  }
  /** Positions -> the song's bytes. old: its name, tempo and the rest stay. */
  function songBytes(steps, old) {
    const l = steps.slice(0, 256), all = l.flatMap((s, i) => (s.events ?? []).map((e) => [i, ...e])), d = new Uint8Array(SONG_HEAD + 8 * all.length);
    d.set(old.subarray(0, SONG_HEAD)); d[0x0b] = Math.max(0, l.length - 1); put16(d, 14, all.length);
    if (!l.length) d[0x10] = 0; l.forEach((s, i) => { d[0x10 + i] = s.pattern; d[0x110 + i] = (s.offset ?? 0) & 255; });
    all.forEach((e, k) => { const o = SONG_HEAD + 8 * k; d[o] = e[0]; d[o + 1] = e[1]; put16(d, o + 2, e[2]); put16(d, o + 4, e[3]); put16(d, o + 6, e[4]); });
    return d;
  }
  const NOTE = 0x4000, MUTES = 0x1f7, TEMPO = 0x203, keyName = (i) => { const n = U.order[i]; return n === undefined ? '?' : n < 0 ? accents[-1 - n]?.name ?? '?' : parts[n].name; };
  const EVENT_KINDS = [[NOTE, 'Note'], ...DESTS.map((x) => [x.id, x.name]), [MUTES, 'Mutes'], [TEMPO, 'Tempo']], KIND = new Map(EVENT_KINDS);
  const eventName = (k) => KIND.get(k) ?? `Number ${k}`;
  const muteNames = (tag) => [...parts, ...accents.filter((a) => a.bit >= 0)].filter((p) => tag >> p.bit & 1).map((p) => p.name).join(', ') || 'none';
  /** An event of a new kind: a plain one. */
  const newEvent = (step, kind) => (kind === NOTE ? [step, NOTE, 0, 0] : kind === MUTES ? [step, MUTES, 0, 0] : kind === TEMPO ? [step, TEMPO, 0, 120 * 128] : [step, kind, 64, 0xaaaa]);
  const SONG_PARAMS = [
    { key: 'tempo', label: 'Tempo', group: 'Song', offset: 8, size: 2, min: 20 * 128, max: 300 * 128, control: 'knob', format: (v) => (v / 128).toFixed(1), unit: 'BPM', get: (d) => u16(d, 8), set: (d, v) => put16(d, 8, v), parse: (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 128) : null; } },
    { key: 'hold', label: 'Mute Hold', group: 'Song', offset: 0x0c, shift: 0, bits: 1, options: ONOFF, control: 'switch', help: 'On: mutes stay from one position to the next.' },
    { key: 'next', label: 'Next Song', group: 'Song', offset: 0x0d, size: 1, options: [[0, 'Off'], ...upTo(SONGS).map((i) => [i + 1, songLabel(i)])], control: 'list', help: 'The song that plays after this one.' },
  ];

  // ---------------------------------------------------------------- global settings
  function initGlobal() {
    const d = new Uint8Array(GLOBAL); d[GL.bend] = 14; GL.channels.forEach((o, i) => { d[o] = i; }); d[GL.channels.at(-1)] = 9; d[GL.filter] = 15;
    d.set(NOTES.slice(0, drumRows.length), GL.notes); if (U.ccStart) d.set(U.ccStart, GL.cc); for (const i of upTo(128)) d[0x40 + i] = i;
    return d;
  }
  const CC_NAMES = [...U.cc.map((k) => (k === 'otype' ? 'Osc Type' : `${{ mtype: 'Mod ', dest: 'Mod ', speed: 'Mod ', depth: 'Mod ', ftype: 'Filter ' }[k] ?? ''}${X && k === 'pitch' ? 'Glide' : FIELDS[k][0]}`)), ...[1, 2, 3].flatMap((i) => ['Type', 'Edit 1', 'Edit 2', 'Motion Seq'].map((t) => `FX ${i} ${t}`)), 'FX Chain'];
  const SET_THERE = 'Set it on the unit: it keeps its own when it takes these settings.', KEPT = [0, GL.filter, ...GL.channels]; // (its program puts its own back in)
  const GLOBAL_PARAMS = [
    { key: 'clock', label: 'Clock', group: 'MIDI', offset: GL.clock, size: 1, options: [[0, 'Int'], [1, 'Ext'], [2, 'Auto']], help: 'Ext: the unit follows the tempo, Start and Stop from MIDI. Auto: when a clock comes in.' },
    { key: 'bend', label: 'Bend Range', group: 'MIDI', offset: GL.bend, size: 1, min: 0, max: 24, format: (v) => sign(v - 12) },
    ...[['Program Change', 3], ['Control Change', 2], ['System Exclusive', 1], ['Note', 0]].map(([label, b]) => ({ key: `filter${b}`, label, group: 'MIDI', offset: GL.filter, shift: b, bits: 1, options: ONOFF, readOnly: true, help: b === 1 ? `Off: the unit does not answer this editor. ${SET_THERE}` : SET_THERE })),
    ...GL.channels.map((o, i) => ({ key: `ch${i}`, label: GL.channelNames[i], group: 'MIDI ch', offset: o, size: 1, options: upTo(16).map((c) => [c, String(c + 1)]), readOnly: true, help: i ? SET_THERE : `The channel selected for this device here has to be the same. ${SET_THERE}` })),
    { key: 'arp', label: 'Arp Control', group: 'Unit', offset: 2, size: 1, options: [[0, 'Normal'], [1, 'Reverse']], help: 'Reverse: the ribbon and the slider change places.' },
    { key: 'audio', label: 'Audio In Mode', group: 'Unit', offset: GL.audio, size: 1, options: [[0, 'L/Mono'], [1, 'Stereo']] },
    { key: 'protect', label: 'Protect', group: 'Unit', offset: 0, shift: 0, bits: 1, options: ONOFF, readOnly: true, help: `On: the unit refuses to write patterns and songs. ${SET_THERE}` },
    ...drumRows.map((n, i) => ({ key: `note${i}`, label: parts[n].name, group: 'Drum Note No.', offset: GL.notes + i, size: 1, min: 0, max: 127, format: noteName, control: 'number' })),
    ...CC_NAMES.map((label, i) => ({ key: `cc${i}`, label, group: 'CC Assign', offset: GL.cc + i, size: 1, min: 0, max: 127, control: 'number' })),
    ...upTo(128).map((i) => ({ key: `set${i}`, label: `Key ${i % 16 + 1}`, group: `Pattern Set ${(i >> 4) + 1}`, section: 'sets', offset: 0x40 + i, size: 1, options: upTo(PATTERNS).map((p) => [p, patternLabel(p)]), control: 'list' })),
  ];
  return {
    ...U, which, X, MODEL, PATTERN, PARTS: P0, isOurs, fnOf, is, M, dump, initPattern, isEmpty, patternWord, field, get, put, liveOf, takeLive, onAt, melodic, PATTERN_PARAMS: patternParams(), sampleOf, sampleText, soundOf, names, OFF,
    filled, motionAt, destAt, DESTS, destName, valueText, partOfDest, toModel, fromModel, controls, modelParts, rowNotes, drumRows, keyParts, chOfPart, barSteps,
    eventsOf, songLength, songTempo, initSong, songWord, songsOf, joinSongs, songSteps, songBytes, SONG_PARAMS, NOTE, MUTES, TEMPO, keyName, EVENT_KINDS, eventName, muteNames, newEvent,
    initGlobal, GLOBAL_PARAMS, KEPT, accents, parts,
  };
}
