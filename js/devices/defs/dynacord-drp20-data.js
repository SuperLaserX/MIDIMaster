// Dynacord DRP 20 / DRP 20X: the bytes of a program, the unit's texts and its messages. Read from the host processor's own
// program (host V4.2, HD6303) and compared with it running in an emulator (tools/dynacord/drp20/check_editor.mjs).
//
// A program is 44 bytes: 16 characters of name, a byte of switches, the algorithm, 26 bytes of settings whose meaning the
// algorithm gives. Messages (receive only: the unit has no MIDI OUT code):
//   F0 30 14 00 <program 0-127> <44 bytes> F7       a user program
//   F0 30 14 01 <240 bytes> F7                      the 60 controller patches, for all programs
//   F0 30 14 02 <map 0-4> <128 bytes> F7            a program change map
// each byte as two: its low 7 bits, then its high bit.

export const PROGRAM = 44, PROGRAMS = 128, FACTORY = 100, NAME = 16, FLAGS = 16, ALG = 17, SETTINGS = 18;
export const PATCHES = 60, PATCH = 4, MAPS = 5;
export const FREE = 0xff; // a controller patch not in use; a map entry that does nothing
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------ times
// Kept in samples at 35156.25 Hz, shown in whole ms.
const RATE = 35.15625;
export const samples = (ms) => Math.round(ms * RATE);
/** The ms the unit shows for a count of samples (its own sum, E4A9: 16 bits, so not always the nearest ms). */
export function msOf(x) {
  const n = Math.abs(x), hi = n >> 8, lo = n & 0xff;
  const v = (((hi * 233 + ((lo * 233) >> 8) + ((hi * 5) >> 8)) >> 4) + 1) >> 1;
  return x < 0 ? -v || 0 : v;
}
/** The most ms whose samples stay within `max` (for a negative limit: the fewest). */
const msWithin = (max) => { let v = Math.trunc(max / RATE) + Math.sign(max); while (Math.abs(samples(v)) > Math.abs(max)) v -= Math.sign(max); return v; };

// ------------------------------------------------------------------ the kinds of values: range and the unit's text
const db = (v) => `${v} dB`;
export const PROPORTIONS = ['CATHEDRAL', 'CAVE', 'TUBE', 'CUBE', 'SHATTERING'];
export const CLUSTERS = ['SMALL ROOM', 'MEDIUM ROOM', 'LARGE ROOM', 'SMALL HALL', 'MEDIUM HALL', 'LARGE HALL', 'PLATE SMALL', 'PLATE MEDIUM', 'PLATE LARGE', 'SPRING SHORT', 'SPRING MEDIUM', 'SPRING LONG', 'REVERS SHORT', 'REVERS MEDIUM', 'REVERS LONG'];
const CLUSTER_ROOM = [808, 1195, 1582, 1652, 3269, 6433, 457, 949, 1863, 808, 1195, 1582, 2425, 4886, 6925]; // samples
/** A room size: (v + 1) cubed / 100 cubic metres, as many places as the unit has room for. */
export function roomText(v) { const x = (v + 1) ** 3; return x < 10000 ? (x / 100).toFixed(2) : x < 100000 ? (Math.floor(x / 10) / 10).toFixed(1) : String(Math.floor(x / 100)); }
/** GATE-TIME as the unit steps it: 1 ms up to 999, 10 ms up to 9.99 s, 100 ms up to 60 s. */
export const gateStep = (v) => { const x = clamp(v, 1, 60000); return x < 1000 ? x : x < 10000 ? Math.floor(x / 10) * 10 : Math.floor(x / 100) * 100; };
const gateText = (v) => (v < 1000 ? `${v} ms` : v < 10000 ? `${(v / 1000).toFixed(2)} s` : `${(v / 1000).toFixed(1)} s`);
const gateParse = (t) => { const x = parseFloat(String(t).replace(',', '.')); return Number.isFinite(x) ? gateStep(Math.round(/m\s*s/i.test(t) || !/s/i.test(t) ? x : x * 1000)) : null; };
const list = (names) => ({ max: names.length - 1, options: names.map((t, i) => [i, t]) });
/** start: what the editor puts there when an algorithm brings the setting in (our own choice). */
export const KINDS = {
  level: { max: 100, start: 80, format: (v) => (v ? db(v - 80) : 'OFF') },
  tone: { max: 50, start: 25, format: (v) => db(v - 25) },
  feedback: { max: 198, start: 119, format: (v) => `${v - 99} %` },
  damp: { max: 50, start: 23, format: (v) => `x ${(v / 25).toFixed(2)}` },
  decay: { max: 100, start: 75, format: (v) => (v ? db(v - 100) : 'OFF') },
  percent: { max: 200, start: 150, format: (v) => `${v - 100} %` },
  depth: { max: 100, start: 25, format: (v) => `${Math.min(v, 100)} %` },
  speed: { max: 100, start: 8, format: (v) => `${(v / 10).toFixed(1)} Hz` },
  ratio: { max: 100, start: 50, format: (v) => `x ${(v / 100).toFixed(2)}` },
  room: { max: 214, start: 79, format: (v) => `${roomText(v)} m³` },
  proportion: { ...list(PROPORTIONS), start: 0 },
  reflex: { ...list(CLUSTERS), start: 1 },
  type: { ...list(upTo(9).map((i) => `TYPE ${i + 1}`)), start: 0 },
  ms: { size: 2, max: 900, start: 250, unit: ' ms' },
  ms1: { size: 2, max: 499, start: 199, format: (v) => `${v + 1} ms`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round(x) - 1 : null; } },
  gate: { size: 2, min: 1, max: 60000, start: 300, format: gateText, parse: gateParse },
  time: { size: 2, max: 49219, start: samples(250) }, // bytes: samples; on the page: ms
  offset: { size: 2, max: 0, start: 0 }, // signed samples
};

// ------------------------------------------------------------------ the algorithms
// A setting: [name on the unit, byte (from the switches byte), kind, highest value when it is not the kind's]
const ORIGINAL = [['ORIGINAL LEFT', 2, 'level'], ['ORIGINAL RIGHT', 3, 'level']];
const LEVELS = [...ORIGINAL, ['EFFECT LEFT', 4, 'level'], ['EFFECT RIGHT', 5, 'level']];
const TONES = [['BASS LEFT', 22, 'tone'], ['BASS RIGHT', 23, 'tone'], ['TREBLE LEFT', 6, 'tone'], ['TREBLE RIGHT', 7, 'tone']];
const TONE2 = [['BASS', 7, 'tone'], ['TREBLE', 6, 'tone']];
const FEEDBACKS = [['FEEDBACK LEFT', 8, 'feedback'], ['FEEDBACK RIGHT', 9, 'feedback']];
const TIMES = [['DELAY-TIME LEFT', 10, 'time'], ['DELAY-TIME RIGHT', 12, 'time']];
const HF = [['HF-DAMP LEFT', 14, 'damp', 25], ['HF-DAMP RIGHT', 15, 'damp', 25]];
const DAMP = [['LO-DAMP', 10, 'damp'], ['HI-DAMP', 11, 'damp', 25]];
const ROOM = [['TONE', 6, 'tone'], ['PROPORTION', 7, 'proportion'], ['ROOM-SIZE', 8, 'room']];
const REFLEX = [['REFLEXION VOLUME', 15, 'level'], ['REFLEX-CLUSTER', 14, 'reflex'], ['PRE-DELAY', 12, 'time', 9349], ['REFL.-REV. DELAY', 16, 'offset']];
const REVERB = [...LEVELS, ...ROOM, ['DECAY', 9, 'decay'], ...DAMP, ...REFLEX];
const echo = (max) => [['ECHO RETURN', 20, 'level'], ['ECHO DELAYTIME', 18, 'time', max], ['ECHO FEEDBACK', 21, 'feedback']];
const VCO = [['ECHO VCO-DEPTH', 22, 'time', 1757], ['ECHO VCO-SPEED', 24, 'speed']];
const left = (max, vco) => [...ORIGINAL, ['L ECHO RETURN', 4, 'level'], ['L ECHO TONE', 20, 'tone'], ['L ECHO DELAYTIME', 18, 'time', max], ['L ECHO FEEDBACK', 21, 'feedback'],
  ...(vco ? [['L ECHO VCO-DEPTH', 22, 'time', 1757], ['L ECHO VCO-SPEED', 24, 'speed']] : [])];
const RIGHT = [['REVERB RETURN R', 5, 'level'], ['REVERB TONE R', 6, 'tone']], RIGHT_ROOM = [['REV. PROPORTION R', 7, 'proportion'], ['REV. ROOM-SIZE R', 8, 'room']];
const RIGHT_END = [['REVERB DECAY R', 9, 'decay'], ['REVERB LO-DAMP R', 10, 'damp'], ['REVERB HI-DAMP R', 11, 'damp', 25], ['REFL. VOLUME R', 15, 'level'], ['REFL.-CLUSTER R', 14, 'reflex'], ['REV. PRE-DELAY R', 12, 'time', 9349], ['REFL.-REV. DELAY R', 16, 'offset']];
const SPLIT = [...RIGHT, ...RIGHT_ROOM, ...RIGHT_END];
const FREEZE = [...LEVELS, ...ROOM, ['DECAY', 9, 'decay'], ...DAMP, ['PRE-DELAY', 12, 'time', 9771]];
const TRIGGER = (name) => [name, -1, 'trigger'];
const GATE = [...LEVELS, ...ROOM, ['DECAY', 21, 'decay'], ['RELEASE', 9, 'decay'], ...DAMP, ...REFLEX, ['THRESHOLD', 18, 'depth', 101], ['GATE-TIME', 19, 'gate'], TRIGGER('GATE-TRIGGER')];
const GATED = [...LEVELS, ['TONE', 6, 'tone'], ['DECAY', 9, 'decay', 199], ...DAMP, ['GATE-TIME', 7, 'ms1'], ...REFLEX];
const tap = (n, side, at) => [[`DELAY-TIME ${side}${n}`, at, 'time', 31640], [`DELAY-GAIN ${side}${n}`, at + 2, 'percent']];
const LIVE = 49286, PLAIN = 53920, WITH_VCO = 53105, GATED_ECHO = 54169; // most samples of the echo: see echoMost

/** [name, the blocks of its picture, its settings]; a setting's place in the list is its number in a controller patch. */
export const ALGORITHMS = [
  ['ORIGINAL THROUGH', [], ORIGINAL],
  ['TWO CHANNEL ECHO', ['L ECHO', 'R ECHO'], [...LEVELS, ...TONES, ...TIMES, ...FEEDBACKS, ...HF]],
  ['VCO-ECHO STEREO', ['L VCO-ECHO', 'R VCO-ECHO'], [...LEVELS, ...TONES, ...TIMES, ['VCO-DEPTH LEFT', 16, 'time', 1757], ['VCO-DEPTH RIGHT', 18, 'time', 1757], ['VCO-SPEED LEFT', 20, 'speed'], ['VCO-SPEED RIGHT', 21, 'speed'], ...FEEDBACKS, ...HF]],
  ['PLATE-REVERB', ['PLATE'], REVERB],
  ['ROOM-REVERB', ['ROOM'], REVERB],
  ['ECHO + PLATE', ['ECHO', 'PLATE'], [...REVERB, ...echo(PLAIN)]],
  ['ECHO + ROOM', ['ECHO', 'ROOM'], [...REVERB, ...echo(PLAIN)]],
  ['VCO-ECHO + PLATE', ['VCO-ECHO', 'PLATE'], [...REVERB, ...echo(WITH_VCO), ...VCO]],
  ['VCO-ECHO + ROOM', ['VCO-ECHO', 'ROOM'], [...REVERB, ...echo(WITH_VCO), ...VCO]],
  ['ECHO + LIVE-REVB.', ['ECHO', 'LIVE REVERB'], [...LEVELS, ['TONE', 6, 'tone'], ['DELAY RATIO', 22, 'ratio'], ['REVERB-DELAYTIME', 7, 'time', 14062], ['DECAY', 9, 'decay'], ...DAMP, ...REFLEX, ...echo(LIVE)]],
  ['L=ECHO / R=PLATE', ['L ECHO', 'R PLATE'], [...left(PLAIN), ...SPLIT]],
  ['L=ECHO / R=ROOM', ['L ECHO', 'R ROOM'], [...left(PLAIN), ...SPLIT]],
  ['L=VCO / R=PLATE', ['L VCO-ECHO', 'R PLATE'], [...left(WITH_VCO, true), ...SPLIT]],
  ['L=VCO / R=ROOM', ['L VCO-ECHO', 'R ROOM'], [...left(WITH_VCO, true), ...SPLIT]],
  ['L=ECHO / R=LIVE', ['L ECHO', 'R LIVE REVERB'], [...left(LIVE), ...RIGHT, ['DELAY RATIO R', 22, 'ratio'], ['REV.-DELAYTIME R', 7, 'time', 14062], ...RIGHT_END]],
  ['FREEZE AUTOMATIC', ['FREEZE', 'REVERB'], [...FREEZE, ['THRESHOLD ON', 17, 'depth'], ['THRESHOLD OFF', 18, 'depth', 40], TRIGGER('FREEZE-TRIGGER')]],
  ['FREEZE MANUAL', ['FREEZE', 'REVERB'], [...FREEZE, TRIGGER('FREEZE-TRIGGER'), TRIGGER('INPUT-TRIGGER')]],
  ['PLATE-REV. & GATE', ['PLATE', 'GATE'], GATE],
  ['ROOM-REV. & GATE', ['ROOM', 'GATE'], GATE],
  ['GATED REVERB', ['GATED REVERB'], GATED],
  ['ECHO + GATED REV.', ['ECHO', 'GATED REVERB'], [...GATED, ...echo(GATED_ECHO)]],
  ['MULTITAP 2 X 3', ['L 3 TAPS', 'R 3 TAPS'], [...LEVELS, ['TREBLE LEFT', 6, 'tone'], ['TREBLE RIGHT', 7, 'tone'], ...FEEDBACKS, ...upTo(6).flatMap((i) => tap((i >> 1) + 1, i & 1 ? 'R' : 'L', 10 + 3 * i))]],
  ['MULTITAP 2X6 SYN', ['6 TAPS'], [...LEVELS, ...TONE2, ['FEEDBACK', 8, 'feedback'], ...upTo(6).flatMap((i) => tap(i + 1, '', 9 + 3 * i))]],
  ['MULTITAP PRESETS', ['L CLUSTER', 'R CLUSTER'], [...LEVELS, ...TONES, ...FEEDBACKS, ['CLUSTER LEFT', 10, 'type'], ['CLUSTER RIGHT', 11, 'type'], ['CLUSTER-TIME L', 12, 'ms'], ['CLUSTER-TIME R', 14, 'ms'], ['DECAY-BALANCE L', 16, 'percent'], ['DECAY-BALANCE R', 17, 'percent']]],
  ['STEREO-FLANGER', ['FLANGER'], [...LEVELS, ...TONE2, ['MODULATION DEPTH', 8, 'depth'], ['MODULATION SPEED', 9, 'speed', 200], ['INTENSITY', 10, 'percent'], ['FEEDBACK', 11, 'feedback']]],
  ['STEREO-CHORUS', ['CHORUS'], [...LEVELS, ...TONE2, ['MODULATION DEPTH', 8, 'depth'], ['MODULATION SPEED', 9, 'depth'], ['INTENSITY', 10, 'percent'], ['FEEDBACK', 11, 'feedback'], ['DELAY-TIME', 12, 'time', 31640], ['DELAY RATIO', 14, 'ratio']]],
];
export const algOf = (d) => clamp(d[ALG], 0, ALGORITHMS.length - 1);
export const slotsOf = (d) => ALGORITHMS[algOf(d)][2];
export const maxOf = ([, , kind, max]) => max ?? KINDS[kind].max;
/** The setting named so in a program's algorithm (the side letters left out: "ECHO DELAYTIME" finds "L ECHO DELAYTIME"), or undefined. */
const bare = (t) => t.replace(/^L | R$/g, '').replace(/^REV\. |^REVERB (?=DECAY|LO|HI|TONE)/, '').replace(/^REFL\. VOLUME/, 'REFLEXION VOLUME').replace(/^REFL\.-CLUSTER/, 'REFLEX-CLUSTER');
export const find = (d, name) => slotsOf(d).find((s) => s[0] === name) ?? slotsOf(d).find((s) => bare(s[0]) === name);

// ------------------------------------------------------------------ values in the bytes
const u16 = (d, at) => d[at] << 8 | d[at + 1];
/** A setting's value: a byte or a word; an offset is signed. */
export function get(d, [, off, kind]) {
  const at = FLAGS + off;
  if (KINDS[kind].size !== 2) return d[at];
  const v = u16(d, at);
  return kind === 'offset' && v > 0x7fff ? v - 0x10000 : v;
}
export function put(d, [, off, kind], v) {
  const at = FLAGS + off;
  if (KINDS[kind].size === 2) { d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; } else d[at] = v;
}
/** On the page a time is in ms. */
export function shown(d, slot) {
  const v = get(d, slot);
  if (slot[2] !== 'time' && slot[2] !== 'offset') return v;
  return slot[0] === 'PRE-DELAY' ? Math.min(277, msOf(v)) : msOf(v); // (the unit's text for its longest pre-delay, 277.9 ms)
}

// ------------------------------------------------------------------ what the algorithm's memory allows
const BOTH = 0xe975; // two echoes: samples together
/** The most samples of the echo beside a reverb: the unit takes what the room needs off its memory (it cuts a longer echo as it loads the program). At most 3 samples above the unit's own sum. */
const PER_ROOM = { [PLAIN]: [54171, [249.743, 249.738, 249.738, 232.547, 249.738]], [WITH_VCO]: [53291, [194.556, 230.065, 218.855, 184.888, 184.107]] };
function echoMost(d, max) {
  const by = PER_ROOM[max];
  if (by) return Math.floor(by[0] - by[1][Math.min(4, d[FLAGS + 7])] * (Math.min(214, d[FLAGS + 8]) + 1));
  if (max === GATED_ECHO) return Math.floor(max + 1 - 97.55 * Math.min(499, u16(d, FLAGS + 7)));
  return Math.floor(54984 - Math.min(14062, u16(d, FLAGS + 7)) * (1 + Math.min(100, d[FLAGS + 22]) * 0.01001)); // a live reverb: its two delays
}
/** [lowest, highest] a setting may have in this program (a time in samples). */
export function limits(d, slot) {
  const [name, , kind] = slot, max = maxOf(slot), lo = KINDS[kind].min ?? 0;
  if (kind === 'offset' || (kind === 'time' && /PRE-DELAY/.test(name))) {
    const cluster = find(d, 'REFLEX-CLUSTER');
    if (!cluster) return [lo, max]; // a freeze: only the pre-delay
    const room = CLUSTER_ROOM[Math.min(14, get(d, cluster))], pre = kind === 'offset' ? Math.min(0x2930 - room, get(d, find(d, 'PRE-DELAY'))) : 0;
    return kind === 'offset' ? [-(room + pre), 0x2932 - (room + pre)] : [0, 0x2930 - room];
  }
  if (/^DELAY-TIME (LEFT|RIGHT)$/.test(name)) return [0, name.endsWith('LEFT') ? max : Math.min(max, BOTH - Math.min(max, u16(d, FLAGS + 10)))];
  if (/ECHO DELAYTIME$/.test(name)) return [0, echoMost(d, max)];
  if (name === 'THRESHOLD OFF') return [0, Math.min(max, d[FLAGS + 17])];
  return [lo, max];
}
/** The same in ms for a time. */
export function range(d, slot) {
  const [lo, hi] = limits(d, slot);
  return slot[2] === 'time' || slot[2] === 'offset' ? [msWithin(lo), msWithin(hi)] : [lo, hi];
}

// ------------------------------------------------------------------ the switches byte
export const FLAG = { mute: 1, effectOff: 2, loop: 4, patches: 8, mono: 16 };
export const CONNECTIONS = [[0, 'SERIES'], [1, 'LOOP'], [2, 'MONO SERIES']];
export const connection = (d) => (!(d[FLAGS] & FLAG.loop) ? 0 : d[FLAGS] & FLAG.mono ? 2 : 1);
export function setConnection(d, v) { d[FLAGS] = (d[FLAGS] & ~(FLAG.loop | FLAG.mono)) | [0, FLAG.loop, FLAG.loop | FLAG.mono][v]; }
/** Does the unit play this original (0 left, 1 right)? LOOP turns both off, MONO SERIES the right one; not in ORIGINAL THROUGH. */
export const originalPlays = (d, side) => !algOf(d) || connection(d) === 0 || (connection(d) === 2 && side === 0);

// ------------------------------------------------------------------ names
// 01-1Ah are capitals (with bit 7: a point after the letter), 1Fh a small d, the rest ASCII.
const CHAR = (c) => { const v = c & 0x7f; return v >= 1 && v <= 0x1a ? String.fromCharCode(0x40 + v) : c === 0x1f ? 'd' : v >= 0x20 && v < 0x7f ? String.fromCharCode(v) : ' '; };
const pointed = (c) => (c & 0x80) !== 0 && /[A-Z]/.test(CHAR(c));
/** What the program is called: a letter with a point is two characters here and one on the unit. */
export const nameOf = (d) => Array.from(d.subarray(0, NAME), (c) => CHAR(c) + (pointed(c) ? '.' : '')).join('').trimEnd();
export function nameBytes(text) {
  const out = [];
  for (const ch of String(text).toUpperCase()) {
    if (out.length === NAME) break;
    const c = ch.charCodeAt(0);
    out.push(c > 0x40 && c < 0x5b ? c - 0x40 : c >= 0x20 && c < 0x7f ? c : 0x20);
  }
  while (out.length < NAME) out.push(0x20);
  return out;
}
export const withName = (d, text) => { const o = Uint8Array.from(d); if (text !== nameOf(d)) o.set(nameBytes(text)); return o; };

// ------------------------------------------------------------------ whole programs
export function initProgram(alg = 4) {
  const d = new Uint8Array(PROGRAM);
  d.set(nameBytes('INIT')); d[ALG] = alg;
  for (const s of ALGORITHMS[alg][2]) if (s[1] >= 0) put(d, s, start(s));
  return fit(d);
}
const start = (slot) => { const [name, , kind] = slot; return name === 'THRESHOLD OFF' ? 15 : /^DELAY-TIME .?[1-6]$/.test(name) ? samples(100 * Number(name.at(-1))) : /PRE-DELAY/.test(name) ? 0 : /VCO-DEPTH/.test(name) ? samples(1) : Math.min(KINDS[kind].start, maxOf(slot)); };
/** Every value within what the unit takes: it loads a program without looking. */
export function fit(data) {
  const d = Uint8Array.from({ length: PROGRAM }, (_, i) => data[i] ?? 0);
  for (let i = 0; i < NAME; i++) if (CHAR(d[i]) === ' ') d[i] = 0x20;
  d[FLAGS] &= 0x1f; if (!(d[FLAGS] & FLAG.loop)) d[FLAGS] &= ~FLAG.mono;
  d[ALG] = algOf(d);
  const list = slotsOf(d).filter((s) => s[1] >= 0), last = (s) => (s[2] === 'offset' || /ECHO DELAYTIME$/.test(s[0]) ? 1 : 0);
  for (const s of [...list].sort((a, b) => last(a) - last(b))) { // (these two depend on the others)
    const [lo, hi] = limits(d, s), v = get(d, s), w = s[2] === 'gate' ? gateStep(v) : clamp(v, lo, hi);
    if (w !== v) put(d, s, w);
  }
  return d;
}
/** The program with another algorithm: settings it has too keep their values, the others start at the editor's. */
export function withAlgorithm(data, alg) {
  const d = Uint8Array.from(data), was = slotsOf(d);
  const kept = ALGORITHMS[alg][2].map((s) => (s[1] < 0 ? null : was.find((w) => w[1] === s[1] && w[2] === s[2])));
  const out = Uint8Array.from(d); out.fill(0, SETTINGS); out[ALG] = alg;
  ALGORITHMS[alg][2].forEach((s, i) => { if (s[1] >= 0) put(out, s, kept[i] ? Math.min(get(d, kept[i]), maxOf(s) || 0xffff) : start(s)); });
  return fit(out);
}

// ------------------------------------------------------------------ controller patches and maps
const three = (n) => String(n).padStart(3, '0'), two = (n) => String(n).padStart(2, '0');
/** What can move a setting: the number in a patch, the unit's words. */
export const SOURCES = [[0, 'NO MIDI-CONTROL'], ...upTo(32).map((i) => [1 + i, `CONTR. ${two(i)}`]), [33, 'PITCH-WHL'], [34, 'CH.PRESS.'], [35, 'AFT.TOUCH'], [36, 'VELOCITY'], [37, 'RELEASE'], [38, 'NOTE ON'], [39, 'NOTE OFF'], ...upTo(32).map((i) => [40 + i, `SWITCH ${64 + i}`])];
export const SOURCE_MAX = 71, AMOUNT_MAX = 200;
export const initPatches = () => Uint8Array.from({ length: PATCHES * PATCH }, (_, i) => [FREE, 0, 100, 0][i % PATCH]);
export function fitPatches(data) {
  const d = initPatches();
  for (let i = 0; i < PATCHES; i++) {
    const [p, s, a, n] = data.slice(i * PATCH, i * PATCH + PATCH);
    if (p < PROGRAMS) d.set([p, Math.min(s, SOURCE_MAX), Math.min(a, AMOUNT_MAX), Math.min(n, 19)], i * PATCH);
  }
  return d;
}
/** Map entries: 0-127 user program 1-128, 128-227 factory program 1-100; others do nothing. */
export const entryName = (v, names) => (v < PROGRAMS ? `USER ${three(v + 1)}${names?.(v) ? ` ${names(v)}` : ''}` : v < PROGRAMS + FACTORY ? `FACTORY ${three(v - PROGRAMS + 1)} ${FACTORY_NAMES[v - PROGRAMS]}` : 'Nothing');
/** The maps as the unit's GENERAL RESET leaves them. */
export const initMaps = () => Uint8Array.from({ length: MAPS * 128 }, (_, i) => { const m = i >> 7, n = i & 127; return m === 1 ? 128 + (n % FACTORY) : m === 2 ? (n < FACTORY ? 128 + n : FREE) : n; });
export const fitMaps = (data) => Uint8Array.from({ length: MAPS * 128 }, (_, i) => { const v = data[i] ?? FREE; return v < PROGRAMS + FACTORY ? v : FREE; });

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x30, 0x14];
const pairs = (bytes) => Array.from(bytes).flatMap((v) => [v & 0x7f, v >> 7]);
export const programMsg = (n, d) => Uint8Array.from([...HEAD, 0, n & 0x7f, ...pairs(fit(d)), 0xf7]);
export const patchesMsg = (d) => Uint8Array.from([...HEAD, 1, ...pairs(fitPatches(d)), 0xf7]);
export const mapMsg = (m, d) => Uint8Array.from([...HEAD, 2, m, ...pairs(fitMaps(d).subarray(m * 128, m * 128 + 128)), 0xf7]);
export const isOwn = (b) => HEAD.every((v, i) => b?.[i] === v);
/** What one of these messages carries: { kind, n, data }, or null for one that is not whole. */
export function parse(b) {
  if (!isOwn(b) || b.at(-1) !== 0xf7) return null;
  const body = (at, size) => { const p = b.slice(at, -1); return p.length === 2 * size && p.every((v, i) => v < (i & 1 ? 2 : 128)) ? Uint8Array.from({ length: size }, (_, i) => p[2 * i] | p[2 * i + 1] << 7) : null; };
  const [kind, at, size] = [['program', 5, PROGRAM], ['patches', 4, PATCHES * PATCH], ['map', 5, 128]][b[3]] ?? [];
  const data = kind && body(at, size);
  if (!data || (kind === 'program' && b[4] > 127) || (kind === 'map' && b[4] >= MAPS)) return null;
  return { kind, n: at === 5 ? b[4] : 0, data };
}

export const FACTORY_NAMES = [
  'ORIGINAL THROUGH', 'AMS AMBIENCE LNG', 'DUX TEN COM VOC', 'TALK LONG', 'NICE ROOM LONG',
  'LEX 70 SMALLROOM', 'LEX 70 BRIGHT', 'DEBBIE REMIX', 'PLATE LONG', 'THANK YOU .....',
  'PARK DECK', 'HIGHLANDS', 'DISCOVERY', 'SAFE SEX 1', 'SAFE SEX 2',
  'THE CONGA 1', 'THE CONGA 2', 'AMS VOC ENHANCE', 'CONGA ROOM 1', 'CONGA ROOM 2',
  'VOC NON LIN', 'VCO AND ROOM', 'VCO AND PLATE', 'ECHO AND PLATE', 'VOC REV/DEL FX',
  'VOC REV/DELAY', 'ECHO AND ROOM', 'VOC/PERC DOUBLER', 'VOC/PERC DOUBL 2', 'EARLY REFLECTION',
  'MULTITAP 2 X 6', 'MULTITAP CLUSTER', 'HIMALAYA', 'OHWELL VOC DELAY', 'GETREADY VOC FX',
  'GOOD OLD TAPES', 'GT SOLO', 'GT STAGE REV', 'GT ROOM LONG', 'GT ROOM SHORT',
  'GT HEAVY ROOM', 'GT HEAVY GATE', 'GT SOLO GATE', 'GT CHORUS', 'GT SOLO FLANGE',
  'GT FLANGE PLATE', 'SNARE ROOM LONG', 'PERC SMALL ROOM', 'GOOD GATE REV1', 'IN THE AIR......',
  'CHINA SN', 'WOODEN FLOOR', 'CARPET FLOOR', 'SHORT LIVE ROOM', 'DRY LIKE BOURBON',
  'SOLID GATE', 'LEX 70 GATE', 'AMS NONLIN GATE', 'PLATE GATE', 'ROOM GATE',
  'BD GATE REV7', 'GATE BD HEAVY', 'GP MELISSA SN', 'MELISSA SNARE', 'REVERSE ANGEL',
  'REVERSE SN FX', 'CHINA BD', 'TUBULAR ROCK SN', 'PERCUSSION GATE', 'PIANO BIG ROOM',
  'PIANO BRIGHTROOM', 'PIANO JAZZ CLUB', 'PIANO MED ROOM', 'PIANO SMALL ROOM', 'PIANO TIGHT ROOM',
  'PIANO SOLO', 'PIANO CHORUS', 'PIANO HONKY TONK', 'VOC CHORUS 1', 'VOC CHORUS 2',
  'STEREO CHORUS', 'VOC CHORUS', 'VOC FLANGE', 'STEREO FLANGER', 'IN A CAR',
  'ROUND AND ROUND', 'MOSKWA VOC FX', 'PIANO SPACE', 'VOC VCO STEREO', 'ECHO AND GTD RVB',
  'REVERB GATE', 'GET BACK', 'VOC DELAY ROOM', 'TAJ MAHAL', 'TUBELL FREEZE FX',
  'MODWHL ROBOT', 'PTCWHL LATE 70\'S', 'MODWHL ECHO', 'PLATE PWHL DECAY', 'MODWHL LESLIE',
];
