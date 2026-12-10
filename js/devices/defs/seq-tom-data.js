// Sequential Circuits TOM (Model 420, 1985): what its MIDI messages and its program memory mean. Everything here is
// read from its OS v1.6 (16 KB Z80; re/sequential/tom) and checked by running that OS in an emulator
// (tools/sequential/check_tom.mjs); docs/devices/seq-tom.md has the evidence. No owner's manual or MIDIGUIDE is
// online: the names are the panel's (its function lists and keys) and the four-digit display's.
//
// - Program Dump Request `F0 01 00` (2510: the F7 is not read): the OS answers at once (2522) with `F0 01 0E`, every
//   byte from 82DC up to the end pointer kept at 846C as two nibbles (the low one first), `F7`. The length follows
//   the memory in use. `F0 01 0E <nibbles>` loads from 82DC on (2553, no limit) until a status byte; its F7 restarts
//   the OS (24E1, JP 0000), which keeps the memory only when the byte before the end pointer is 0 and song 00 starts
//   at 846E (0817), else it clears it (082A).
// - The memory: 200 pointers (songs 00-99 at 82DC, patterns 00-99 at 83A4), the end pointer at 846C (inside the
//   dump), then the songs and patterns packed in that order from 846E (each ends where the next starts; an empty one
//   is a single 00). The settings at 82D4-82DB (clock out, footswitch, MIDI channel, mode, options) and the
//   instrument table at 82A4 lie below 82DC: the dump does not carry them.
// - Pattern Marker `F0 01 7F F7` at the end of every pattern pass (054D), as the Drumtraks sends.

// ------------------------------------------------------------------ the program memory
export const BASE = 0x82dc; // the dump's first byte in the unit's RAM
export const COUNT = 100; // songs 00-99 and patterns 00-99
export const POINTERS = 200;
export const PATTERN_PTRS = 0x00c8; // offset of pattern 00's pointer (83A4)
export const END_PTR = 0x0190; // offset of the end pointer (846C)
export const DATA = 0x846e; // song 00 always starts here
export const HEAD = DATA - BASE; // 402 bytes before the first song
/** RAM installed (Model 871 adds 8 KB chips): the last address the OS uses (8205, counted at power-up, 07E0). */
export const RAM = { 8: 0x9fff, 16: 0xbfff, 24: 0xdfff, 32: 0xffff };
export const RAM_KB = [8, 16, 24, 32];
/** The OS's "% free" step for each RAM size (351E: 69 / 152 / 234 / 317 bytes for 1 %; Memory Status page 1). */
const PERCENT_STEP = { 8: 69, 16: 152, 24: 234, 32: 317 };
/** Room the OS keeps free for recording (146B refuses to record a new pattern with less: "FULL"). */
export const RECORD_ROOM = 0x58;
const ptr = (m, o) => m[o] | (m[o + 1] << 8);
const putPtr = (m, o, v) => { m[o] = v & 0xff; m[o + 1] = (v >> 8) & 0xff; };

// ------------------------------------------------------------------ the sounds (instruments)
/** Sounds 0-15 as the panel's pads name them; 8-14 are a cartridge's (its pads 1-7 with CARTRIDGE lit), 15 the
 *  Trigger Out (the Claps pad with CARTRIDGE). key: the MIDI key the TOM sends for it (3459); keys: the keys that play
 *  it (the receive table 343F, keys 35-60). */
export const SOUNDS = [
  { pad: 'Bass', key: 36, keys: [35, 36] },
  { pad: 'Snare', key: 40, keys: [38, 40] },
  { pad: 'Tom 1', key: 43, keys: [41, 43] },
  { pad: 'Tom 2', key: 47, keys: [45, 47] },
  { pad: 'Open', type: 'Hi Hat', key: 46, keys: [46] },
  { pad: 'Closed', type: 'Hi Hat', key: 44, keys: [42, 44] },
  { pad: 'Crash', key: 51, keys: [49, 51] },
  { pad: 'Claps', key: 39, keys: [37, 39] },
  { pad: 'Cart 1', key: 48, keys: [48], cart: true },
  { pad: 'Cart 2', key: 50, keys: [50], cart: true },
  { pad: 'Cart 3', key: 52, keys: [52], cart: true },
  { pad: 'Cart 4', key: 53, keys: [53], cart: true },
  { pad: 'Cart 5', key: 55, keys: [55], cart: true },
  { pad: 'Cart 6', key: 57, keys: [57], cart: true },
  { pad: 'Cart 7', key: 59, keys: [59], cart: true },
  { pad: 'Trigger Out', key: 60, keys: [60], trigger: true },
];
export const TRIGGER = 15;
export const INTERNAL = 8;
/** The sound a received key plays in MIDI modes 1 / 3 (null: none). */
export const soundOfKey = (k) => { const i = SOUNDS.findIndex((s) => s.keys.includes(k)); return i < 0 ? null : i; };
/** Keys 65-96 hold a tuning (65 = 00 ... 96 = 31) for the notes after them (23B4, with Option 1 at 1). */
export const TUNE_KEY = 65;
/** Keys 61-64 (Option 8 on): 61 reverses the next notes, 62 / 63 / 64 set the pan of the next note's sound to left /
 *  centre / right (2132). */
export const REVERSE_KEY = 61;
export const PAN_KEYS = { 1: 62, 3: 63, 2: 64 };

// ------------------------------------------------------------------ values as the display shows them
/** Pan: 2 bits, 01 left, 10 right, 11 centre (Control 3 "P  L" / "P  r" / "P  C"; 00 is never stored). */
export const PAN = [[1, 'L'], [3, 'C'], [2, 'r']];
export const PAN_NAME = { 1: 'Left', 2: 'Right', 3: 'Centre' };
/** The beat note of a time signature (3 bits; Pattern 11 "0404": beats, note; the table 33B0) and its ticks
 *  (33BA, 24 a quarter note). */
export const BEAT_NOTES = ['02', '04', '06', '08', '12', '16', '24', '32'];
export const BEAT_TICKS = [48, 24, 16, 12, 8, 6, 4, 3];
/** Error correct (Pattern 3 "1-16"), metronome (Pattern 2 "on04") values: 33B0 / 33BA, panel settings only. */
export const ERROR_CORRECT = ['02', '04', '06', '08', '12', '16', '24', '32', '48', '96'];
export const ERROR_TICKS = [48, 24, 16, 12, 8, 6, 4, 3, 2, 1];
export const TICKS_PER_QUARTER = 24;
export const TEMPO_MIN = 40, TEMPO_MAX = 240; // the panel's tempo (8191) and a song's initial tempo, BPM
export const POWER_ON_TEMPO = 120; // 088C
/** The OS's tick period for each tempo 40-240: 2FD8 (whole) + 30D8 (BCD hundredths) of its 1.024 ms interrupt
 *  (U136: 2 MHz / 2048). The table is uneven (e.g. 97 plays at 94.2 BPM); the exact BPM it plays: */
const PERIODS = [
  6104, 5955, 5813, 5678, 5549, 5425, 5307, 5194, 5086, 4982, 4883, 4787, 4695, 4606, 4521, 4439, 4360, 4283, 4209,
  4138, 4069, 4002, 3938, 3875, 3815, 3756, 3699, 3644, 3590, 3538, 3488, 3439, 3391, 3344, 3299, 3255, 3212, 3171,
  3130, 3090, 3052, 3014, 2977, 2941, 2906, 2872, 2839, 2806, 2774, 2743, 2713, 2683, 2654, 2625, 2570, 2543, 2517,
  2591, 2466, 2441, 2417, 2494, 2370, 2348, 2325, 2303, 2382, 2260, 2240, 2219, 2299, 2180, 2160, 2142, 2123, 2105,
  2187, 2069, 2052, 2034, 2018, 2001, 2085, 1969, 1953, 1938, 1922, 1907, 1992, 1878, 1864, 1850, 1836, 1822, 1808,
  1895, 1782, 1769, 1756, 1744, 1731, 1719, 1707, 1795, 1684, 1672, 1661, 1650, 1638, 1628, 1617, 1606, 1696, 1585,
  1575, 1565, 1555, 1545, 1535, 1526, 1516, 1507, 1598, 1489, 1480, 1471, 1462, 1453, 1445, 1436, 1428, 1419, 1411,
  1403, 1495, 1387, 1379, 1372, 1364, 1356, 1349, 1341, 1334, 1327, 1320, 1312, 1306, 1399, 1292, 1285, 1278, 1272,
  1265, 1258, 1252, 1246, 1239, 1233, 1227, 1221, 1215, 1209, 1203, 1297, 1191, 1185, 1179, 1174, 1169, 1162, 1157,
  1152, 1145, 1141, 1136, 1130, 1125, 1120, 1115, 1110, 1105, 1100, 1195, 1090, 1085, 1080, 1076, 1071, 1066, 1061,
  1057, 1052, 1048, 1043, 1039, 1034, 1030, 1026, 1022, 1017, 1013];
export const tickPeriod = (bpm) => PERIODS[Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, bpm)) - TEMPO_MIN] / 100 * 2048 / 2e6;
export const exactBpm = (bpm) => 60 / (TICKS_PER_QUARTER * tickPeriod(bpm));
/** A two-digit value as the display shows it. */
export const pp2 = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ patterns
/** A new pattern's settings (09B9: 04 32 81): 4/4, improv 50 %, one measure, stack off. */
export const NEW_PATTERN = Uint8Array.of(0x04, 0x32, 0x81);
export const FILLER = [0xde, 0x00]; // sound 15 with volume and tuning 0: carries time only (the OS's closing event)
export const MAX_TIME = 0x3fff; // an event's time: 1 byte, or 2 when the second's top two bits are 00 (14 bits)

/**
 * A pattern's bytes as the OS reads them (0971 the header, 02D5 / 0336 the events):
 *   b0 = n2 S bbbbbb  beats per measure (1-63), S Stack, n2 the beat note's top bit
 *   b1 = n1 iiiiiii   improv % (0-99)
 *   b2 = n0 mmmmmmm   number of measures (1-99)        (n2 n1 n0: the beat note, BEAT_NOTES)
 *   then events: time (ticks since the event before: one byte, or a low byte and a high byte 00hhhhhh), then
 *   p p I s s s s R   pan (01 L, 10 R, 11 C), I improv, s the sound (0-15), R reverse
 *   t t t t t v v v   tuning (0-31), volume (0-7)
 *   Sound 15 with tuning and volume 0 (DE 00) only carries time: the OS ends every pattern with one up to its loop
 *   point; sound 15 otherwise pulses the Trigger Out. A single 00 is an empty pattern.
 */
export function decodePattern(bytes) {
  const b = bytes && bytes.length ? bytes : Uint8Array.of(0);
  const empty = b[0] === 0;
  const h = empty ? NEW_PATTERN : b;
  const out = {
    empty, beats: h[0] & 0x3f, stack: !!(h[0] & 0x40), improv: h[1] & 0x7f, measures: h[2] & 0x7f,
    beatNote: ((h[0] >> 5) & 4) | ((h[1] >> 6) & 2) | ((h[2] >> 7) & 1), events: [], fillers: 0, length: 0,
  };
  out.loop = patternTicks(out);
  if (empty) { out.size = 1; return out; }
  let i = 3, tick = 0;
  while (i < b.length) {
    let t = b[i++];
    if (i < b.length && (b[i] & 0xc0) === 0) t |= b[i++] << 8;
    tick += t;
    if (i + 1 >= b.length) { out.truncated = true; i = b.length; break; } // a time without its event
    const b1 = b[i], b2 = b[i + 1];
    i += 2;
    const sound = (b1 >> 1) & 15;
    if (sound === TRIGGER && b2 === 0) { out.fillers++; continue; }
    out.events.push({ tick, sound, pan: b1 >> 6, improv: !!(b1 & 0x20), reverse: !!(b1 & 1), tuning: b2 >> 3, volume: b2 & 7 });
  }
  out.length = tick;
  out.size = i;
  return out;
}

/** The ticks of a measure and of the pattern by its time signature and measures: the loop the OS plays (it counts
 *  beats and measures, 024A / 0286, and starts the pattern again after the last; the times add up to it). */
export function measureTicks(p) { return p.beats * BEAT_TICKS[p.beatNote & 7]; }
export function patternTicks(p) { return p.measures * measureTicks(p); }

/** One event time: a byte, or the low byte and the high byte (00hhhhhh) when it does not fit. */
const timeBytes = (t) => (t > 0xff ? [t & 0xff, t >> 8] : [t]);

/**
 * A pattern's bytes: the header, the events in time order (those at or past the loop left out), the time to each in
 * one or two bytes (longer gaps carried by DE 00 events of 3FFF ticks, as the OS lays them), then a DE 00 at the
 * loop point (the time signature times the measures, as the OS closes a recording, 064A). `empty: true` gives the
 * single 00 of an erased pattern.
 */
export function encodePattern(p) {
  if (p.empty) return Uint8Array.of(0);
  const n = p.beatNote & 7;
  const q = { beats: Math.max(1, Math.min(63, Math.round(p.beats))), beatNote: n, measures: Math.max(1, Math.min(99, Math.round(p.measures))) };
  const out = [((n & 4) << 5) | (p.stack ? 0x40 : 0) | q.beats,
    ((n & 2) << 6) | (Math.max(0, Math.min(99, Math.round(p.improv ?? 0))) & 0x7f),
    ((n & 1) << 7) | q.measures];
  const length = patternTicks(q);
  const evs = (p.events || []).map((e, k) => ({ ...e, k, tick: Math.max(0, Math.round(e.tick)) })).filter((e) => e.tick < length).sort((a, b) => a.tick - b.tick || a.k - b.k);
  let at = 0;
  const gap = (t) => { let d = t - at; while (d > MAX_TIME) { out.push(0xff, 0x3f, ...FILLER); d -= MAX_TIME; } at = t; return d; };
  for (const e of evs) {
    const d = gap(e.tick);
    const pan = e.pan & 3 || 3;
    out.push(...timeBytes(d), (pan << 6) | (e.improv ? 0x20 : 0) | ((e.sound & 15) << 1) | (e.reverse ? 1 : 0), ((e.tuning & 31) << 3) | (e.volume & 7));
  }
  out.push(...timeBytes(gap(length)), ...FILLER);
  return Uint8Array.from(out);
}

/**
 * Copy/Append to as the OS does it (1277, 12A8): onto an empty pattern the source's bytes; onto a pattern of the same
 * time signature (beats and beat note) its events after the destination's (the destination keeps its other
 * settings, the measures add up); null when the OS refuses (another time signature, or 100 measures or more).
 */
export function appendPattern(dst, src) {
  if (src[0] === 0) return null;
  if (dst[0] === 0) return Uint8Array.from(src);
  if (((dst[0] ^ src[0]) & 0xbf) || ((dst[1] ^ src[1]) & 0x80) || ((dst[2] ^ src[2]) & 0x80)) return null;
  const measures = (dst[2] & 0x7f) + (src[2] & 0x7f);
  if (measures >= 100) return null;
  const out = new Uint8Array(dst.length + src.length - 3);
  out.set(dst, 0);
  out[2] = (dst[2] & 0x80) | measures;
  out.set(src.subarray(3), dst.length);
  return out;
}

/** Reframe (Pattern 7, 0 pressed while it plays, 81DC / 0482): the pattern starts at tick `at`, the notes before it
 *  moving to the end (the OS keeps its bytes in another order; the notes play the same). */
export function reframeEvents(events, at, loop) {
  return events.map((e) => ({ ...e, tick: (e.tick - at + loop) % loop })).sort((a, b) => a.tick - b.tick);
}

// ------------------------------------------------------------------ songs
/** A new song's settings (09F0: 64 00): initial tempo 100 (off), human factor 0. */
export const NEW_SONG = Uint8Array.of(0x64, 0x00);
export const SONG_END = 0xff;
export const MAX_REPEATS = 8; // nested Start Repeats the OS keeps (81ED, 80D0-80DF)
/** A tempo change's BPM for its 1-9 (30C9: 3 n - 2; DP lit: slower). */
export const tempoStep = (n) => 3 * n - 2;

/**
 * A song's bytes (09BC, 1A52; played at 0568, displayed at 196B):
 *   the initial tempo (40-240 BPM), then T hhhhhhh: T the initial tempo on, h the human factor (0-99),
 *   then steps: 00-63 a pattern, 64-C7 a sub song (the song 00-99), C8 Start Repeat ("["), C9-D1 End Repeat with
 *   its number 1-9 ("]n": the part plays n + 1 times), D2-DA / DB-E3 a tempo change "Tn" faster / slower (DP lit)
 *   by 3 n - 2 BPM, E4-E9 / EA-EF a volume change "Un" louder / softer (DP lit) by 1-6, FF the end ("E"; the OS
 *   takes F0-FE as the end too). A single 00 is an empty song.
 */
export function decodeSong(bytes) {
  const b = bytes && bytes.length ? bytes : Uint8Array.of(0);
  const empty = b[0] === 0;
  const h = empty ? NEW_SONG : b;
  const out = { empty, tempo: h[0], tempoOn: !!(h[1] & 0x80), human: h[1] & 0x7f, steps: [], ended: false };
  if (empty) { out.size = 1; return out; }
  let i = 2;
  for (; i < b.length; i++) {
    const s = stepOf(b[i]);
    if (s.kind === 'end') { out.ended = true; out.endCode = b[i]; i++; break; }
    out.steps.push(s);
  }
  out.size = i;
  return out;
}
/** A song step from its code. */
export function stepOf(x) {
  if (x < 0x64) return { kind: 'pattern', n: x };
  if (x < 0xc8) return { kind: 'subsong', n: x - 0x64 };
  if (x === 0xc8) return { kind: 'repeat' };
  if (x < 0xd2) return { kind: 'endRepeat', n: x - 0xc8 };
  if (x < 0xdb) return { kind: 'tempo', n: x - 0xd1, slower: false };
  if (x < 0xe4) return { kind: 'tempo', n: x - 0xda, slower: true };
  if (x < 0xea) return { kind: 'volume', n: x - 0xe3, softer: false };
  if (x < 0xf0) return { kind: 'volume', n: x - 0xe9, softer: true };
  return { kind: 'end' };
}
/** A step's code. */
export function stepCode(s) {
  const n = Math.round(s.n ?? 0);
  switch (s.kind) {
    case 'pattern': return Math.max(0, Math.min(99, n));
    case 'subsong': return 0x64 + Math.max(0, Math.min(99, n));
    case 'repeat': return 0xc8;
    case 'endRepeat': return 0xc8 + Math.max(1, Math.min(9, n));
    case 'tempo': return (s.slower ? 0xda : 0xd1) + Math.max(1, Math.min(9, n));
    case 'volume': return (s.softer ? 0xe9 : 0xe3) + Math.max(1, Math.min(6, n));
    default: return SONG_END;
  }
}
/** A step as the display shows it in Build Song (196B): its last two digits ("05", "07" with DP for a sub song,
 *  " [", "]3", "T2", "U4", " E"); dp: the decimal point lit. */
export function stepText(s) {
  switch (s.kind) {
    case 'pattern': return { text: pp2(s.n), dp: false };
    case 'subsong': return { text: pp2(s.n), dp: true };
    case 'repeat': return { text: ' [', dp: false };
    case 'endRepeat': return { text: `]${s.n}`, dp: false };
    case 'tempo': return { text: `T${s.n}`, dp: !!s.slower };
    case 'volume': return { text: `U${s.n}`, dp: !!s.softer };
    default: return { text: ' E', dp: false };
  }
}
/** Song 10 (Initial Tempo) as the display shows it (180C): "  0F" off, else the BPM in three digits (" 097"). */
export const initialTempoText = (s) => (s.tempoOn ? ` ${String(s.tempo).padStart(3, '0')}` : '  0F');
/** Copy/Append to as the OS does it (18AF): onto an empty song the source's bytes; else the source's steps before the
 *  destination's end (the destination keeps its initial tempo and human factor). */
export function appendSong(dst, src) {
  if (src[0] === 0) return null;
  if (dst[0] === 0) return Uint8Array.from(src);
  const steps = decodeSong(src).steps.map(stepCode);
  const head = dst.subarray(0, Math.max(2, decodeSong(dst).size - 1));
  return Uint8Array.from([...head, ...steps, SONG_END]);
}
export function encodeSong(s) {
  if (s.empty) return Uint8Array.of(0);
  const out = [Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, s.tempo ?? 100)), (s.tempoOn ? 0x80 : 0) | (Math.max(0, Math.min(99, s.human ?? 0)) & 0x7f)];
  for (const st of s.steps || []) out.push(stepCode(st));
  out.push(SONG_END);
  return Uint8Array.from(out);
}

/** The DAC level (0-15) the wonder chip gets for a note's volume at a song's volume level (3422; level 7 unless a
 *  volume change moved it, 1-13; volume 0 is silent whatever the level, 0C00). */
const VOLUME_DAC = [0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 5, 7, 10, 15, 15, 15, 15, 15, 15, 15];
export const volumeDac = (v, level = 7) => (v ? VOLUME_DAC[Math.max(0, Math.min(20, level + v))] : 0);

/**
 * What a song plays, as the OS steps through it once (0568-079D): each pattern with its start tick, the tempo and
 * the volume level in force. Sub songs play their steps (their initial tempo too, when on) and come back; a Start
 * Repeat keeps its place (8 at most), an End Repeat n goes back there n times (into the level playing: a repeat
 * begun before a sub song and ended inside it carries on in the song that called it); the end of a song or sub song
 * forgets the repeats (059E). An empty pattern stops the song; a sub song that is empty sends the OS astray (05D8): both end the
 * plan, with `stop` saying why. The OS then starts the song again (it loops once a pattern has played).
 */
export function songPlan(songs, patterns, n, startTempo = POWER_ON_TEMPO) {
  const song = songs[n];
  const out = { steps: [], ticks: 0, stop: null };
  if (!song || song.empty) { out.stop = 'empty'; return out; }
  let tempo = song.tempoOn ? song.tempo : startTempo, level = 7, tick = 0, guard = 0;
  const stack = [{ song: n, i: 0 }], repeats = [];
  while (guard++ < 20000) {
    const f = stack[stack.length - 1], steps = songs[f.song].steps;
    if (f.i >= steps.length) {
      repeats.length = 0;
      if (stack.length > 1) { stack.pop(); continue; }
      break;
    }
    const at = f.i, s = steps[f.i++];
    if (s.kind === 'pattern') {
      const p = patterns[s.n];
      if (!p || p.empty) { out.stop = `pattern ${pp2(s.n)} is empty`; break; }
      out.steps.push({ kind: 'pattern', n: s.n, tick, tempo, level, song: f.song, step: at });
      tick += p.loop;
    } else if (s.kind === 'subsong') {
      if (stack.length >= 8) continue;
      const sub = songs[s.n];
      if (!sub || sub.empty) { out.stop = `sub song ${pp2(s.n)} is empty`; break; }
      stack.push({ song: s.n, i: 0 });
      if (sub.tempoOn) tempo = sub.tempo;
    } else if (s.kind === 'repeat') {
      if (repeats.length < MAX_REPEATS) repeats.push({ song: f.song, i: f.i, count: 0 });
    } else if (s.kind === 'endRepeat') {
      const r = repeats[repeats.length - 1];
      if (!r) continue;
      if (!r.count) r.count = s.n + 1;
      r.count--;
      if (r.count) { f.song = r.song; f.i = r.i; } else repeats.pop(); // the place kept goes into this level's pointer (0737)
    } else if (s.kind === 'tempo') tempo = Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, tempo + (s.slower ? -1 : 1) * tempoStep(s.n)));
    else if (s.kind === 'volume') level = s.softer ? Math.max(1, level - s.n) : Math.min(13, level + s.n);
  }
  out.ticks = tick;
  return out;
}

// ------------------------------------------------------------------ the whole memory
/** The songs and patterns a memory holds (each with its bytes: the slices the pointers give), its end, whether the
 *  OS keeps it at a restart (0817) and whether its pointers make sense. */
export function parseMemory(mem) {
  const m = mem;
  const end = m.length >= HEAD ? ptr(m, END_PTR) : BASE;
  const at = (k) => ptr(m, 2 * k);
  const songs = [], patterns = [];
  let ordered = m.length >= HEAD && end === BASE + m.length;
  for (let k = 0; k < POINTERS; k++) {
    const a = m.length >= HEAD ? at(k) : DATA, z = k < POINTERS - 1 ? (m.length >= HEAD ? at(k + 1) : DATA) : end;
    const ok = a >= DATA && z > a && z <= end && z - BASE <= m.length;
    if (!ok) ordered = false;
    const bytes = ok ? m.slice(a - BASE, z - BASE) : Uint8Array.of(0);
    if (k < COUNT) songs.push({ n: k, addr: a, bytes, ...decodeSong(bytes) });
    else patterns.push({ n: k - COUNT, addr: a, bytes, ...decodePattern(bytes) });
  }
  const kept = m.length >= HEAD && at(0) === DATA && end > BASE && m[end - 1 - BASE] === 0; // the restart's check
  return { songs, patterns, end, length: m.length, kept, ordered, valid: kept && ordered };
}

/** The memory the OS would hold with these song and pattern bytes (100 each; missing or empty: a single 00). */
export function buildMemory(songBytes, patternBytes) {
  const items = [];
  for (let k = 0; k < COUNT; k++) items.push(songBytes[k] && songBytes[k].length ? songBytes[k] : Uint8Array.of(0));
  for (let k = 0; k < COUNT; k++) items.push(patternBytes[k] && patternBytes[k].length ? patternBytes[k] : Uint8Array.of(0));
  const total = HEAD + items.reduce((n, x) => n + x.length, 0);
  const m = new Uint8Array(total);
  let a = DATA;
  items.forEach((x, k) => { putPtr(m, 2 * k, a); m.set(x, a - BASE); a += x.length; });
  putPtr(m, END_PTR, a);
  return m;
}
/** The memory of a TOM cleared (082A): every song and pattern empty (602 bytes). */
export const emptyMemory = () => buildMemory([], []);
/** Bytes free with this much RAM (the OS's top 8205 less the end). */
export const freeBytes = (mem, kb = 8) => RAM[kb] + 1 - (BASE + mem.length);
/** The OS's "% free" (Control 5, Memory Status page 1, 1CD9): the free bytes over its step for the RAM size. */
export const percentFree = (mem, kb = 8) => Math.max(0, Math.min(99, Math.floor((RAM[kb] - (BASE + mem.length)) / PERCENT_STEP[kb])));
/** Whether a memory fits the RAM (a load past the RAM is lost: the OS clears itself at the restart). */
export const fits = (mem, kb = 8) => BASE + mem.length - 1 <= RAM[kb];
/** A copy of the memory with song k's or pattern k's bytes replaced. */
export function replaceSong(mem, k, bytes) {
  const p = parseMemory(mem);
  return buildMemory(p.songs.map((s, i) => (i === k ? bytes : s.bytes)), p.patterns.map((x) => x.bytes));
}
export function replacePattern(mem, k, bytes) {
  const p = parseMemory(mem);
  return buildMemory(p.songs.map((s) => s.bytes), p.patterns.map((x, i) => (i === k ? bytes : x.bytes)));
}

// ------------------------------------------------------------------ messages
export const REQUEST = [0xf0, 0x01, 0x00, 0xf7];
export const isRequest = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00 && (raw.length === 4 || raw.length === 3);
export const isDump = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x0e && raw.length >= 4 + 2 * HEAD && raw.length % 2 === 0 && raw[raw.length - 1] === 0xf7;
export const isMarker = (raw) => raw?.length === 4 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x7f && raw[3] === 0xf7;
/** `F0 01 0E`, each byte as its low then its high nibble, `F7` (2522). */
export function dumpFrame(mem) {
  const out = new Array(4 + 2 * mem.length);
  out[0] = 0xf0; out[1] = 0x01; out[2] = 0x0e;
  for (let i = 0; i < mem.length; i++) { out[3 + 2 * i] = mem[i] & 15; out[4 + 2 * i] = mem[i] >> 4; }
  out[out.length - 1] = 0xf7;
  return out;
}
/** The memory a dump carries (the load at 2553 ORs the low nibble with the high one shifted up). */
export function decodeDump(raw) {
  const n = (raw.length - 4) >> 1;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = (raw[3 + 2 * i] | (raw[4 + 2 * i] << 4)) & 0xff;
  return m;
}
