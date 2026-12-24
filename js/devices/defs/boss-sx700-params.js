// Boss SX-700 effects processor: the parameters of a patch and of the system settings, as its OS 1.02 shows and takes them
// (docs/devices/boss-sx700.md). A patch is 270 bytes (name, algorithm, 126 words of 16 bits) and the harmonist's 48 notes.
// What a word is depends on the type of its effect; ROWS are the unit's own tables of it, `P` its 240 numbered parameters.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programList } from '../generic/program-list.js';
import { INTERVALS } from './boss-gx700-params.js';

export const MODEL = [0x7a];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
const list = (...t) => t.map((x, i) => [i, x]);

// ------------------------------------------------------------------ layout
export const CHARS = 16, ALGORITHM = 17, WORDS = 18, WORD_COUNT = 126, SCALE = 270, SIZE = 318;
export const get16 = (d, w) => { const v = d[WORDS + 2 * w] * 256 + d[WORDS + 2 * w + 1]; return v > 32767 ? v - 65536 : v; };
export const put16 = (d, w, v) => { d[WORDS + 2 * w] = (v >> 8) & 255; d[WORDS + 2 * w + 1] = v & 255; };
/** Addresses as numbers, three times seven bits: changes, the patch being played, the message that makes the unit take it. */
const LIVE = 0x180000, DONE = 0x184080;
export const TEMP = 0x80000;
const put = (ctx, at, data) => dt1(MODEL, ctx?.deviceId ?? 0, intToAddr(at, 3), data);
/** One word of the patch being played. */
export const change = (ctx, d, w) => { const v = get16(d, w) & 0xffff; return put(ctx, LIVE + 0x24 + 4 * w, [v >> 12, (v >> 8) & 15, (v >> 4) & 15, v & 15]); };
/** The whole patch: 540 nibbles and the 48 notes, cut as the unit cuts its own (it puts the notes elsewhere when cut otherwise). */
export function patchMessages(d, ctx, at) {
  const all = [...Array.from(d.slice(0, SCALE)).flatMap((b) => [b >> 4, b & 15]), ...d.slice(SCALE, SIZE)];
  return range(5).map((i) => put(ctx, at + 128 * i, all.slice(128 * i, 128 * i + 128)));
}
/** The patch being played, all of it, and the message that makes the unit take it. */
export const playMessages = (d, ctx) => [...patchMessages(d, ctx, TEMP), put(ctx, DONE, [0])];

// ------------------------------------------------------------------ what each word is
const FIXED = [...range(20), 28, 29, 30, 22, 23, 163, 20, 21, 60, 24, 25, 121, 26, 27, 233, 31, 33, 34, 35, 36, 37, 38, 39, 40, 41, 32];
const PS4 = [141, 142, 176, 209, 196, 210, 197, 211, 198, 212, 199, 200, 204, 201, 205, 202, 206, 203, 207];
const HALL = [108, 109, 113, 111, 110, 114, 115, 116, 117, 118, 119, 120, 112], ROOM2 = HALL.filter((p) => p !== 116);
/** Per effect: its first word, the word of its type, and the parameters of each type in the order of the words. */
export const BLOCKS = {
  mod: { at: 46, size: 22, type: 47, rows: [
    [141, 142, 162, 143, 146, 149, 152, 155, 158, 159, 160], [141, 142, 162, 143, 146, 187, 188, 152, 155, 213, 214, 215, 216], [141, 142, 162, 175, 143, 146, 187, 188, 155],
    [141, 142, 190, 191, 192, 193, 200, 204, 201, 205, 189, 238, 208], [141, 142, 176, 209, 196, 210, 197, 200, 204, 201, 205, 189, 238],
    [141, 142, 162, 144, 147, 150, 153, 156, 145, 148, 151, 154, 157, 161, 158], [141, 142, 190, 191, 192, 193, 194, 195, 200, 204, 201, 205, 202, 206, 203, 207, 189, 238, 208],
    [...PS4, 189, 238], [141, 142, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 178, 179, 180, 181, 186, 182, 183, 184, 185], [141, 142, 162, 177], PS4] },
  dly: { at: 68, size: 26, type: 69, rows: [
    [42, 43, 44, 53, 76, 68, 69, 70, 71, 86, 87, 88], [42, 43, 47, 48, 49, 52, 53, 63, 64, 65, 79, 80, 81, 68, 69, 70, 71, 86, 87, 91],
    [42, 43, 47, 48, 49, 50, 52, 53, 63, 64, 65, 66, 79, 80, 81, 82, 70, 71, 86, 87, 91, 92, 93, 94, 95], [42, 43, 45, 46, 54, 55, 61, 62, 77, 78, 72, 74, 73, 75, 84, 85, 86, 87, 89, 90],
    [42, 43, 47, 48, 49, 50, 56, 57, 58, 59, 63, 64, 65, 66, 79, 80, 81, 82, 70, 71], [42, 43, 47, 48, 49, 52, 53, 63, 64, 65, 79, 80, 81, 70, 71, 96, 97, 98, 99, 86, 87, 91, 92, 93, 95],
    [42, 43, 47, 48, 49, 50, 51, 53, 63, 64, 65, 66, 67, 79, 80, 81, 82, 83, 100, 101, 102, 103, 104, 105, 106, 107], [42, 43, 47, 48, 49, 50, 52, 53, 86, 87, 91, 92, 93, 94, 95]] },
  rev: { at: 94, size: 18, type: 95, rows: [[...HALL, 136, 137, 138, 139, 140], ROOM2, HALL, ROOM2, HALL, HALL, [108, 109, 113, 111, 110, 122, 123, 124, 114, 115, 117, 118, 119, 120, 112], [108, 109, 111, 114, 115, 125, 133, 126, 127, 128, 129, 130, 131, 132, 135, 134, 112]] },
  rss: { at: 112, size: 14, type: 113, rows: [[217, 218, 219, 220, 221, 228, 222, 239], [217, 218, 223, 228, 239], [217, 218, 224, 225, 229, 230, 234, 235, 239], [217, 218, 224, 229, 225, 230, 226, 231, 227, 232, 234, 235, 236, 237, 239]] },
};
const EFFECT = ['mod', 'dly', 'rev', 'rss'];
export const TYPES = {
  mod: ['Chorus', 'Flanger', 'Phaser', '2-voice harmonist', '2-voice pitch shifter', '2-band chorus', '4-voice harmonist', '4-voice pitch shifter', 'Rotary', 'Space chorus', '4-voice pitch shifter'],
  dly: ['Simple', '3 tap', '4 tap', 'Stereo', 'Quad', 'Ducking', 'Band pass', '4 tap'], rev: ['Room1', 'Room2', 'Room3', 'Hall1', 'Hall2', 'Garage', 'Plate', 'NLR'], rss: ['3D panner', 'Single 3D', 'Dual 3D', 'Quad 3D'],
};
const names = [...range(9, 1).map((n) => `A${n}`), ...range(9, 1).map((n) => `B${n}`), 'C1'];
const SHAPE = ['serial', '5 beside 3', '5 beside 3-4', '5 beside 2-3-4', '5 beside 1-2-3-4', '4-5 beside 1-2-3', '3 beside 2, 5 beside 4', 'left 1-2-3, right 4-5', 'left 1-2, right 3-4, then 5'];
export const ALGORITHMS = names.map((n, i) => [i, `${n}: ${i === 18 ? 'EQ, delay + modulation, reverb beside RSS' : SHAPE[i % 9]}`]);
const C1 = 18, classOf = (d) => (d[ALGORITHM] >= C1 ? 2 : d[ALGORITHM] >= 9 ? 1 : 0);
/** The types an algorithm allows. */
const ALLOWED = { mod: [range(5), range(10), [10]], dly: [range(7), range(4), [7]], rev: [range(8), range(8), range(8)], rss: [range(4), range(3), range(3)] };
export const allowed = (d, block) => ALLOWED[block][classOf(d)];
export const typeOf = (d, block) => { const t = get16(d, BLOCKS[block].type); return allowed(d, block).includes(t) ? t : allowed(d, block)[0]; };
export const rowOf = (d, block) => BLOCKS[block].rows[typeOf(d, block)];
/** The word of parameter p in this patch; -1 when it has none now. */
export function wordOf(d, p) { const f = FIXED.indexOf(p); if (f >= 0) return f; for (const b of EFFECT) { const k = rowOf(d, b).indexOf(p); if (k >= 0) return BLOCKS[b].at + k; } return -1; }

// ------------------------------------------------------------------ texts
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const number = (t) => { const m = /[-+]?\d+(\.\d+)?/.exec(String(t).replace(/\s+/g, '')); return m ? Number(m[0]) : NaN; };
/** A number with a unit: shown = stored * step + add. */
const num = ({ add = 0, step = 1, unit = '', plus = false, digits = 0, special = null, control = undefined } = {}) => ({
  control,
  format: (v) => { if (special && v === special[0]) return special[1]; const n = v * step + add; return `${plus && n > 0 ? '+' : ''}${n.toFixed(digits)}${unit}`; },
  parse: (t) => { if (special && String(t).trim().toUpperCase() === special[1].toUpperCase()) return special[0]; const n = number(t); return Number.isFinite(n) ? Math.round((n - add) / step) : undefined; },
});
const FREQ = '50 53 56 59 63 67 71 75 80 84 89 94 100 106 112 118 126 133 141 150 158 167 177 188 200 211 223 236 250 265 281 298 315 334 354 375 397 421 446 472 500 530 562 595 630 668 708 750 794 841 891 944 1.00k 1.06k 1.12k 1.19k 1.26k 1.33k 1.42k 1.49k 1.58k 1.68k 1.78k 1.88k 2.00k 2.19k 2.24k 2.38k 2.52k 2.67k 2.83k 2.99k 3.17k 3.36k 3.56k 3.77k 4.00k 4.24k 4.49k 4.75k 5.04k 5.34k 5.65k 5.99k 6.35k 6.73k 7.12k 7.55k 8.00k 8.46k 8.98k 9.51k 10.1k 10.6k 11.3k 11.9k 12.7k 13.4k 14.2k 15.1k 16.0k 16.9k 17.9k 19.0k 20.1k'.split(' ').map((t, i) => [15 + i, t.endsWith('k') ? `${t.slice(0, -1)} kHz` : `${t} Hz`]);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const db = (v) => (v < 24 ? v - 36 : (v - 48) / 2);
const CC = range(121, 1).map((n) => `MIDI CC#${n}`);
export const SOURCES = [[-1, 'None'], ...list('Expression pedal', 'Control switch', 'Pitch bend', 'Aftertouch', 'Note number', 'Velocity', ...CC)];
/** The notes as parts of a beat, by their number; the first two set no time. */
const BEATS = [null, null, [1, 4], [1, 3], [3, 8], [1, 2], [2, 3], [3, 4], [1, 1]];
const KIND = {
  n: num(), onoff: { options: list('OFF', 'ON'), control: 'switch' }, freq: { options: FREQ, control: 'list' },
  gain: { format: (v) => `${db(v) > 0 ? '+' : ''}${db(v).toFixed(1)}dB`, parse: (t) => { const n = number(t); return Number.isFinite(n) ? Math.round(n < -12 ? n + 36 : 2 * n + 48) : undefined; } },
  q: { options: range(99, 2).map((v) => [v, v === 2 ? 'Shelving' : (v / 10).toFixed(1)]), control: 'list' }, thru: num({ special: [101, 'Thru'] }),
  pan: { format: (v) => `L${100 - v}:${v}R`, parse: (t) => { const m = /^\s*(L)?\s*(\d+)\s*(R)?/i.exec(t); return m ? (m[3] && !m[1] ? Number(m[2]) : 100 - Number(m[2])) : undefined; } },
  bal: { format: (v) => `${100 - v}:${v}`, parse: (t) => { const n = number(t); return Number.isFinite(n) ? 100 - n : undefined; } },
  pm: num({ add: -100, plus: true }), cents: num({ add: -50, plus: true }), semi: { options: range(49).map((v) => [v, signed(v - 24)]), control: 'list' },
  ms: num({ unit: 'ms', control: 'number' }), tenth: num({ step: 0.1, digits: 1, unit: 'ms' }), out: num({ step: 0.1, digits: 1, unit: 'ms', special: [0, 'Pitch shifter'] }), pct: num({ unit: '%', control: 'number' }),
  sec: num({ step: 0.01, digits: 2, unit: 's' }), hz: num({ step: 0.01, digits: 2, unit: 'Hz' }), deg: num({ unit: '°' }), metre: num({ step: 0.1, digits: 1, unit: 'm' }), bpm: num({ control: 'number' }),
  note: { options: list('Time as set', '< 1/4 beat', '1/4 beat', '1/3 beat', '3/8 beat', '1/2 beat', '2/3 beat', '3/4 beat', '1 beat'), control: 'list', relayout: true },
  tempo: { relayout: true, options: list('None', 'Manual', 'Control switch', 'MIDI clock', ...range(122, 1).map((n) => `MIDI CC#${n}`)), control: 'list' },
  bpf: { options: range(97).map((n) => [n, `${NOTES[n % 12]} (${Math.floor(n / 12)})`]), control: 'list' }, bpfq: { options: list('1.0', '1.4', '2.0', '2.8', '4.0', '5.6', '8.0', '11.2', '16.0', '24.0'), control: 'list' },
  wave: { options: list('Triangle', 'Sine', 'Exponential', 'Ofw1', 'Ofw2'), control: 'list' }, input: { options: list('Mono', 'Stereo'), control: 'list' },
  gate: { options: list('Thru', 'Gate', 'Ducking'), control: 'list' }, mgate: { options: list('OFF', 'Effect', 'Effect + direct'), control: 'list' }, speed: { options: list('SLOW', 'FAST'), control: 'list' }, mic: { options: list('Off mic', 'On mic'), control: 'list' }, stage: { options: list('4 stage', '8 stage'), control: 'list' },
  pshift: { options: list('1', '2', '3', '4', '5', 'MONO'), control: 'list', relayout: true }, space: { options: list('1', '2', '3', '4', '1+4', '2+4', '3+4'), control: 'list' }, detect: { options: list('Normal', 'L ch', 'R ch'), control: 'list' }, source: { options: list('General 1', 'General 2', 'Vocal'), control: 'list' },
  scale: { options: list('Major', 'Minor'), control: 'list', relayout: true }, key: { options: list('C', 'C# / D♭', 'D', 'D# / E♭', 'E', 'F', 'F# / G♭', 'G', 'G# / A♭', 'A', 'B♭', 'B'), control: 'list', relayout: true }, interval: { options: INTERVALS, control: 'list', relayout: true }, edit: num(),
  nlr: { options: list('L → R', 'Normal', 'L ← R'), control: 'list' }, dir: { options: list('CW 5 turns', 'CW 4 turns', 'CW 3 turns', 'CW 2 turns', 'CW 1 turn', 'CW', 'CCW', 'CCW 1 turn', 'CCW 2 turns', 'CCW 3 turns', 'CCW 4 turns', 'CCW 5 turns'), control: 'list' },
  azimuth: { options: range(61).map((v) => [v, v === 30 ? '0°' : `${v < 30 ? 'L' : 'R'}${Math.abs(v - 30) * 6}°`]), control: 'list' }, elevation: { options: range(7).map((v) => [v, `${signed((v - 3) * 18)}°`]), control: 'list' }, trigger: { options: list('None', 'Control switch', 'Signal'), control: 'list' },
  type: { control: 'list', relayout: true },
};

// ------------------------------------------------------------------ the unit's parameters 20-239: label, kind, min, max, value a type starts with
const T = {}, def = (p, ...x) => { T[p] = x; }, some = (first, labels, ...x) => labels.forEach((l, i) => def(first + i, l, ...x));
some(20, ['Balance L', 'Balance R', 'Balance L', 'Balance R', 'Balance L', 'Balance R', 'Balance L', 'Balance R'], 'bal', 0, 100, 50);
def(28, 'Output level L', 'n', 0, 199, 100); def(29, 'Output level R', 'n', 0, 199, 100); def(30, 'Direct level', 'thru', 0, 101, 0);
def(31, 'Effect', 'onoff', 0, 1, 1); def(32, 'Total gain', 'gain', 24, 72, 48); def(33, 'Low frequency', 'freq', 39, 79, 39); def(34, 'Low gain', 'gain', 24, 72, 48); def(35, 'Low Q', 'q', 2, 100, 2);
def(36, 'Mid frequency', 'freq', 39, 103, 39); def(37, 'Mid gain', 'gain', 24, 72, 48); def(38, 'Mid Q', 'q', 3, 100, 10); def(39, 'High frequency', 'freq', 79, 119, 79); def(40, 'High gain', 'gain', 24, 72, 48); def(41, 'High Q', 'q', 2, 100, 2);
def(42, 'Effect', 'onoff', 0, 1, 0); def(43, 'Type', 'type', 0, 7, 0); def(44, 'Time', 'tenth', 1, 14000, 2000); def(45, 'Time L', 'tenth', 1, 7000, 2000); def(46, 'Time R', 'tenth', 1, 7000, 2500);
[1000, 2000, 3000, 4000, 5000].forEach((v, i) => def(47 + i, `Time ${i + 1}`, 'tenth', 1, 14000, v)); def(52, 'Feedback time', 'tenth', 1, 14000, 4000); def(53, 'Feedback', 'pm', 0, 200, 100);
some(54, ['Feedback L', 'Feedback R', 'Feedback 1', 'Feedback 2', 'Feedback 3', 'Feedback 4'], 'pm', 0, 200, 100); def(60, 'Level', 'n', 0, 100, 100); some(61, ['Level L', 'Level R', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5'], 'n', 0, 100, 80);
def(68, 'Low damp frequency', 'freq', 15, 91, 27); def(69, 'Low damp gain', 'gain', 16, 48, 48); def(70, 'High damp frequency', 'freq', 43, 115, 103); def(71, 'High damp gain', 'gain', 16, 48, 48); def(72, 'High damp frequency L', 'freq', 43, 115, 103); def(73, 'High damp frequency R', 'freq', 43, 115, 103); def(74, 'High damp gain L', 'gain', 16, 48, 48); def(75, 'High damp gain R', 'gain', 16, 48, 48);
[['Pan', 50], ['Pan L', 0], ['Pan R', 100], ['Pan 1', 50], ['Pan 2', 25], ['Pan 3', 75], ['Pan 4', 0], ['Pan 5', 100]].forEach(([l, v], i) => def(76 + i, l, 'pan', 0, 100, v)); some(84, ['Cross feedback L', 'Cross feedback R'], 'pm', 0, 200, 100);
def(86, 'Tempo', 'bpm', 25, 250, 120); def(87, 'Tempo source', 'tempo', 0, 125, 0); some(88, ['Time in beats', 'Time L in beats', 'Time R in beats', 'Time 1 in beats', 'Time 2 in beats', 'Time 3 in beats', 'Time 4 in beats', 'Feedback in beats'], 'note', 0, 8, 0);
def(96, 'Ducking', 'onoff', 0, 1, 0); def(97, 'Sensitivity', 'n', 0, 100, 50); def(98, 'Depth', 'n', 0, 100, 80); def(99, 'Rise time', 'n', 0, 100, 40); range(5).forEach((i) => def(100 + i, `Filter ${i + 1} note`, 'bpf', 0, 96, 24 + 12 * i)); def(105, 'Filter 1, 2 Q', 'bpfq', 0, 9, 6); def(106, 'Filter 3, 4, 5 Q', 'bpfq', 0, 9, 6); def(107, 'Filter mix', 'bal', 0, 100, 50);
def(108, 'Effect', 'onoff', 0, 1, 1); def(109, 'Type', 'type', 0, 7, 0); def(110, 'Room size', 'n', 1, 326, 5); def(111, 'Pre delay', 'ms', 0, 200, 0); def(112, 'High cut', 'freq', 39, 119, 119); def(113, 'Time', 'sec', 6, 3200, 300); def(114, 'Density', 'n', 0, 99, 60); def(115, 'Early reflections', 'n', 0, 99, 0); def(116, 'Release density', 'n', 0, 99, 20);
def(117, 'Low damp frequency', 'freq', 15, 91, 27); def(118, 'Low damp gain', 'gain', 0, 48, 48); def(119, 'High damp frequency', 'freq', 91, 119, 115); def(120, 'High damp gain', 'gain', 0, 48, 47); def(121, 'Level', 'n', 0, 100, 100); def(122, 'Plate', 'n', 1, 4, 3); def(123, 'Brilliance', 'n', 0, 100, 40); def(124, 'Depth', 'n', 0, 100, 40);
def(125, 'Direction', 'nlr', 0, 2, 1); [100, 100, 500, 100].forEach((v, i) => def(126 + i, `Envelope time ${i + 1}`, 'ms', 0, 1000, v)); [0, 100, 80].forEach((v, i) => def(130 + i, `Envelope level ${i + 1}`, 'n', 0, 100, v)); def(133, 'Envelope time ratio', 'pct', 50, 120, 100); def(134, 'Feedback', 'pm', 0, 200, 100); def(135, 'Feedback time', 'ms', 1, 1000, 800);
def(136, 'Gate', 'gate', 0, 2, 0); def(137, 'Gate threshold', 'n', 0, 100, 80); def(138, 'Gate attack', 'n', 1, 100, 50); def(139, 'Gate hold', 'n', 1, 100, 70); def(140, 'Gate release', 'n', 1, 100, 20);
def(141, 'Effect', 'onoff', 0, 1, 0); def(142, 'Type', 'type', 0, 10, 0); def(143, 'Rate', 'n', 0, 100, 50); def(144, 'Low rate', 'n', 0, 100, 30); def(145, 'High rate', 'n', 0, 100, 40); def(146, 'Depth', 'n', 0, 100, 50); def(147, 'Low depth', 'n', 0, 100, 50); def(148, 'High depth', 'n', 0, 100, 50); def(149, 'Pre delay', 'tenth', 0, 500, 0); def(150, 'Low pre delay', 'tenth', 0, 500, 200); def(151, 'High pre delay', 'tenth', 0, 500, 200);
def(152, 'LFO wave', 'wave', 0, 1, 0); def(153, 'Low LFO wave', 'wave', 0, 1, 0); def(154, 'High LFO wave', 'wave', 0, 1, 1); some(155, ['Phase', 'Low phase', 'High phase'], 'deg', 0, 360, 0); def(158, 'Cross mix', 'n', 0, 100, 0); def(159, 'Pan L', 'pan', 0, 100, 0); def(160, 'Pan R', 'pan', 0, 100, 100); def(161, 'Crossover', 'freq', 27, 91, 79); def(162, 'Input', 'input', 0, 1, 1); def(163, 'Level', 'n', 0, 100, 100);
def(164, 'Speed', 'speed', 0, 1, 1); def(165, 'Horn, fast', 'hz', 500, 1000, 1000); def(166, 'Rotor, fast', 'hz', 500, 1000, 1000); def(167, 'Horn, slow', 'hz', 5, 500, 5); def(168, 'Rotor, slow', 'hz', 5, 500, 5); some(169, ['Horn rise time', 'Rotor rise time', 'Horn fall time', 'Rotor fall time'], 'n', 1, 100, 50); def(173, 'Rotor : horn', 'bal', 10, 90, 20); def(174, 'Microphone', 'mic', 0, 1, 1);
def(175, 'Stages', 'stage', 0, 1, 1); def(176, 'Mode', 'pshift', 0, 5, 0); def(177, 'Mode', 'space', 0, 6, 3); some(178, ['Horn depth', 'Rotor depth', 'Horn tremolo', 'Rotor tremolo'], 'n', 0, 100, 50); def(182, 'Overdrive', 'onoff', 0, 1, 0); def(183, 'Overdrive gain', 'n', 0, 100, 70); def(184, 'Overdrive drive', 'n', 1, 100, 80); def(185, 'Overdrive level', 'n', 0, 100, 50); def(186, 'Diffusion', 'n', 0, 100, 50);
def(187, 'Manual', 'n', 0, 100, 50); def(188, 'Resonance', 'pm', 0, 200, 160); def(189, 'Pitch from', 'detect', 0, 2, 0); def(190, 'Scale', 'scale', 0, 1, 0); def(191, 'Key', 'key', 0, 11, 0); [7, 21, 16, 21].forEach((v, i) => def(192 + i, `Voice ${i + 1} interval`, 'interval', 0, 28, v)); [40, 60, 50, 50].forEach((v, i) => def(196 + i, `Voice ${i + 1} fine`, 'cents', 0, 100, v));
range(4).forEach((i) => def(200 + i, `Voice ${i + 1} level`, 'n', 0, 100, 80)); [0, 100, 25, 75].forEach((v, i) => def(204 + i, `Voice ${i + 1} pan`, 'pan', 0, 100, v)); def(208, 'Scale table', 'edit', 0, 256, 0); [24, 24, 27, 29].forEach((v, i) => def(209 + i, `Voice ${i + 1} pitch`, 'semi', 0, 48, v));
def(213, 'Gate', 'mgate', 0, 2, 0); def(214, 'Gate slope', 'n', 0, 100, 20); def(215, 'Gate rate', 'n', 0, 100, 20); def(216, 'Gate width', 'n', 0, 100, 50);
def(217, 'Effect', 'onoff', 0, 1, 0); def(218, 'Type', 'type', 0, 3, 2); def(219, 'Speed', 'n', 1, 10, 5); def(220, 'Rotation', 'dir', 0, 11, 5); def(221, 'Start position', 'azimuth', 0, 60, 30); def(222, 'Trigger', 'trigger', 0, 2, 0); def(223, 'Azimuth', 'azimuth', 0, 60, 30); [15, 45, 15, 45].forEach((v, i) => def(224 + i, `Azimuth ${i + 1}`, 'azimuth', 0, 60, v));
def(228, 'Elevation', 'elevation', 0, 6, 3); range(4).forEach((i) => def(229 + i, `Elevation ${i + 1}`, 'elevation', 0, 6, 3)); def(233, 'Level', 'n', 0, 100, 100); range(4).forEach((i) => def(234 + i, `Level ${i + 1}`, 'n', 0, 100, 100)); def(238, 'Listens for', 'source', 0, 2, 0); def(239, 'Bypass', 'onoff', 0, 1, 0);
/** Where a type has other limits: [type][parameter] = [min, max, start, kind]. */
const tap = (o) => ({ 80: [0, 100, 75], 81: [0, 100, 50], 79: [0, 100, 25], ...o });
const OTHER = {
  mod: { 1: { 143: [0, 100, 30], 152: [0, 4, 0] }, 2: { 143: [1, 100, 50], 146: [0, 100, 60], 187: [0, 100, 60], 188: [0, 100, 70, 'n'] }, 4: { 176: [0, 5, 5] }, 5: { 158: [0, 100, 50, 'bal'] }, 6: { 193: [0, 28, 11] }, 7: { 196: [0, 100, 62], 197: [0, 100, 40] }, 10: { 176: [0, 4, 0], 196: [0, 100, 62], 197: [0, 100, 40] } },
  dly: { 1: { 47: [1, 14000, 2500], 48: [1, 200, 50, 'pct'], 49: [1, 200, 150, 'pct'], 52: [1, 200, 100, 'pct'] }, 4: tap({ 81: [0, 100, 0], 82: [0, 100, 100] }), 5: tap({ 52: [1, 14000, 3000], 53: [0, 200, 130] }), 7: { 52: [0, 14000, 0, 'out'] } },
  rev: { 0: { 110: [56, 326, 106, 'metre'] }, 1: { 110: [1, 10, 5] }, 2: { 110: [1, 8, 4] }, 3: { 110: [1, 10, 5] }, 4: { 110: [1, 8, 4] }, 5: { 110: [1, 8, 4] }, 6: { 110: [1, 6, 4] } },
  rss: { 3: { 224: [0, 60, 20], 225: [0, 60, 40] } },
};
const TYPE_OF = { 142: 'mod', 43: 'dly', 109: 'rev', 218: 'rss' };
const blockOf = (p) => EFFECT.find((b) => BLOCKS[b].rows.some((r) => r.includes(p)));
/** Parameter p under type t of its effect: {label, min, max, start, format / options ...}. */
export function specOf(p, t) {
  const [label, kind, min, max, start] = T[p], o = OTHER[blockOf(p)]?.[t]?.[p], k = KIND[o?.[3] ?? kind], lo = o?.[0] ?? min, hi = o?.[1] ?? max;
  return { label, start: o?.[2] ?? start, min: lo, max: hi, format: k.format, parse: k.parse && ((x) => { const v = k.parse(x); return v === undefined ? v : Math.max(lo, Math.min(hi, v)); }), options: k.options?.filter(([v]) => v >= lo && v <= hi), control: k.control, ...(k.relayout ? { relayout: true } : {}) };
}
/** Parameter p as this patch has it. In a quad delay the four times share 1400 ms. */
export function specIn(d, p) {
  const b = blockOf(p), t = b ? typeOf(d, b) : 0;
  if (TYPE_OF[p]) { const a = allowed(d, b); return { ...specOf(p, t), min: a[0], max: a.at(-1), options: a.map((v) => [v, TYPES[b][v]]) }; }
  const s = specOf(p, t);
  if (b === 'dly' && t === 4 && p >= 47 && p <= 50) s.max = Math.max(1, Math.min(14000, 14000 - [47, 48, 49, 50].filter((x) => x !== p).reduce((a, x) => a + get16(d, wordOf(d, x)), 0)));
  return s;
}

// ------------------------------------------------------------------ rules of the unit
const STEP = ['000000000000', '222222222222', '433334343343', '555556555555', '767677676776', '999889898898', ';::9:;::9:::'];
/** The unit's own harmonies: 12 notes (24 = no shift). A minor key plays the notes of its parallel major key. */
export const scaleOf = (minor, key, interval) => { const k = (key + (minor ? 3 : 0)) % 12, i = interval - 14, s = ((i % 7) + 7) % 7; return range(12).map((n) => 24 + 12 * Math.floor(i / 7) + STEP[s].charCodeAt((n - k + 12) % 12) - 48); };
export const voicesOf = (d) => ({ 3: 2, 6: 4 })[typeOf(d, 'mod')] ?? 0;
/** The rows of notes of voice v: with two voices one for notes going up, one for notes going down. */
const rowsOf = (d, v) => (voicesOf(d) === 2 ? [2 * v, 2 * v + 1] : [v]);
const interval = (d, v) => Math.max(0, Math.min(28, get16(d, wordOf(d, 192 + v)))), scaleKey = (d) => [get16(d, wordOf(d, 190)) ? 1 : 0, Math.max(0, Math.min(11, get16(d, wordOf(d, 191))))];
const fillVoice = (d, v) => { const s = scaleOf(...scaleKey(d), interval(d, v)); for (const r of rowsOf(d, v)) d.set(s, SCALE + 12 * r); };
const fillVoices = (d) => range(voicesOf(d)).forEach((v) => fillVoice(d, v));
export const isUser = (d, v) => { const s = scaleOf(...scaleKey(d), interval(d, v)); return rowsOf(d, v).some((r) => s.some((x, n) => d[SCALE + 12 * r + n] !== x)); };
const USER = 29;
/** The note that sets each delay time once the tempo has a source. */
const NOTE_OF = { 44: 88, 45: 89, 46: 90, 47: 91, 48: 92, 49: 93, 50: 94, 52: 95 };
const pairs = (d) => Object.entries(NOTE_OF).map(([t, n]) => [Number(t), wordOf(d, Number(t)), wordOf(d, n)]).filter(([, t, n]) => t >= 0 && n >= 0);
/** The tempo has a source: the notes set the times. Without one the unit only works out notes from the times, for its display. */
export const byTempo = (d) => { const w = wordOf(d, 87); return w >= 0 && get16(d, w) > 0; };
export const noteWords = (d) => pairs(d).map(([, , n]) => n);
function tempoTimes(d) {
  if (!byTempo(d)) return;
  const beat = Math.floor(600000 / Math.max(25, get16(d, wordOf(d, 86))));
  for (const [time, t, n] of pairs(d)) { const b = BEATS[get16(d, n)]; if (b) put16(d, t, Math.min(specIn(d, time).max, Math.floor((beat * b[0]) / b[1]))); }
}
/** The parameters a control can change in this patch. */
export function targetsOf(d) {
  const c1 = d[ALGORITHM] === C1, quad = typeOf(d, 'dly') === 4, out = (p) => p < 20 || [43, 109, 142, 208, 218].includes(p) || (quad && p >= 47 && p <= 50) || (c1 && [20, 21, 60].includes(p));
  return [...FIXED, ...EFFECT.flatMap((b) => rowOf(d, b))].filter((p) => !out(p)).sort((a, b) => a - b);
}
const NO_TARGET = 28;
export const setTarget = (d, n, p) => { const s = specIn(d, p); put16(d, 5 + 5 * n, p); put16(d, 6 + 5 * n, s.min); put16(d, 7 + 5 * n, s.max); };
/** A control whose target the patch no longer has goes back to the output level, without a source. */
function dropTargets(d) { const t = targetsOf(d); range(3).forEach((n) => { if (!t.includes(get16(d, 5 + 5 * n))) { setTarget(d, n, NO_TARGET); put16(d, 8 + 5 * n, -1); } }); }
/** Choose a type: its settings start afresh, as on the unit. Reverbs but NLR keep the settings they share; the room size becomes the nearest of the other kind (Room1 counts metres). */
export function setType(d, block, t) {
  const { at, type, rows } = BLOCKS[block], was = rows[get16(d, type)] ?? [], keep = block === 'rev' && was.length && t !== 7 && get16(d, type) !== 7, bypass = wordOf(d, 239), old = new Map(was.map((p, k) => [p, get16(d, at + k)]));
  if (bypass >= 0 && bypass < WORD_COUNT) old.set(239, get16(d, bypass)); else old.set(239, 0);
  if (keep) { const size = old.get(110), room = get16(d, type) === 0, s = specOf(110, t); old.set(110, room === (t === 0) ? size : room ? Math.round((size - 56) / 26) + 1 : 56 + 26 * size); old.set(110, Math.max(s.min, Math.min(s.max, old.get(110)))); }
  put16(d, type, t);
  rows[t].forEach((p, k) => { if (k > 1 && at + k < WORD_COUNT) put16(d, at + k, p === 239 || (keep && old.has(p)) ? old.get(p) : specOf(p, t).start); });
  if (block === 'mod') fillVoices(d); dropTargets(d);
}
export function setAlgorithm(d, a) {
  const was = Object.fromEntries(EFFECT.map((b) => [b, get16(d, BLOCKS[b].type)])); d[ALGORITHM] = a;
  if (a === C1) put5(d, [0, 1, 3, 2, 4]);
  for (const b of EFFECT) if (!allowed(d, b).includes(was[b])) setType(d, b, was[b] === 10 && b === 'mod' ? (allowed(d, b).includes(7) ? 7 : 4) : was[b] === 7 && b === 'dly' ? 2 : allowed(d, b)[0]);
  dropTargets(d);
}
const put5 = (d, u) => u.forEach((x, i) => put16(d, i, x));
export const EFFECTS = ['EQ', 'Delay', 'Reverb', 'Modulation', 'RSS'];
export const unitsOf = (d) => { const u = range(5).map((i) => get16(d, i)); return new Set(u).size === 5 && u.every((x) => x >= 0 && x < 5) ? u : d[ALGORITHM] === C1 ? [0, 1, 3, 2, 4] : range(5); };

// ------------------------------------------------------------------ parameters of the editor
const params = [], add = (p) => { params.push({ size: 2, ...p, offset: p.offset ?? WORDS + 2 * p.word }); };
const whole = (_v, ctx, d) => playMessages(d, ctx), one = (w) => (_v, ctx, d) => change(ctx, d, w);
const at = (w) => ({ word: w, get: (d) => get16(d, w), set: (d, v) => put16(d, w, v), send: w === WORD_COUNT - 1 ? whole : one(w) }); // the last word alone lands in the harmonist's notes
const view = ({ min, max, format, parse, options, control }) => ({ min, max, format, parse, options, control });

add({ key: 'algorithm', label: 'Algorithm', section: 'patch', group: 'Chain', offset: ALGORITHM, size: 1, options: ALGORITHMS, control: 'list', relayout: true, generator: false, get: (d) => Math.min(C1, d[ALGORITHM]), set: setAlgorithm, send: whole, help: 'How the five units are connected. A1-A9 have more delays, B1-B9 more modulations' });
range(5).forEach((i) => add({ key: `unit${i + 1}`, label: `Unit ${i + 1}`, section: 'patch', group: 'Chain', ...at(i), options: list(...EFFECTS), control: 'list', relayout: true, generator: false, help: 'The effect in this unit. The one that was here takes the other\'s place',
  get: (d) => unitsOf(d)[i], set: (d, v) => { const u = unitsOf(d), j = u.indexOf(v); if (j < 0) return; u[j] = u[i]; u[i] = v; put5(d, u); }, send: (_v, ctx, d) => range(5).map((w) => change(ctx, d, w)), dynamic: (d) => (d[ALGORITHM] === C1 ? { hidden: true } : {}) }));
const HELP = { 30: 'Thru: the direct sound does not go through the converters', 20: 'Direct : effect', 21: 'Direct : effect', 22: 'Direct : effect', 23: 'Direct : effect', 24: 'Direct : effect', 25: 'Direct : effect', 26: 'Direct : effect', 27: 'Direct : effect', 87: 'What sets the tempo. None: each time as set in ms. Manual: the Tempo setting', 96: 'The delay gets quieter while you play', 107: 'Without filters : through the filters', 133: 'All envelope times together', 136: 'Ducking: the reverb gets quieter while you play', 173: 'Rotor : horn', 176: '1-5 take chords: higher is slower and smoother. MONO: single notes', 189: 'The input whose pitch is followed', 238: 'General 1: strings, 2: horns', 222: 'What starts the turn', 158: 'How much of each side goes to the other' };
const fixedPlace = { 28: ['patch', 'Output'], 29: ['patch', 'Output'], 30: ['patch', 'Output'], 22: ['patch', 'Modulation level'], 23: ['patch', 'Modulation level'], 163: ['patch', 'Modulation level'], 20: ['patch', 'Delay level'], 21: ['patch', 'Delay level'], 60: ['patch', 'Delay level'], 24: ['patch', 'Reverb level'], 25: ['patch', 'Reverb level'], 121: ['patch', 'Reverb level'], 26: ['patch', 'RSS level'], 27: ['patch', 'RSS level'], 233: ['patch', 'RSS level'] };
const s0 = (p) => T[p][0].split(' ')[0];
// the curve's card first
[...FIXED.keys()].sort((a, b) => (FIXED[b] === 31) - (FIXED[a] === 31) || (FIXED[b] === 32) - (FIXED[a] === 32) || a - b).forEach((w) => { const p = FIXED[w]; if (p < 20) return; const [section, group] = fixedPlace[p] ?? ['eq', p === 31 || p === 32 ? 'EQ' : s0(p)], s = specOf(p, 0); add({ key: `p${p}`, label: s.label, section, group, ...at(w), ...view(s), help: HELP[p] || undefined }); });

const NAME = { mod: 'Modulation', dly: 'Delay', rev: 'Reverb', rss: 'RSS' };
const cardOf = (b, p) => { // the card of a parameter
  const v = /^Voice (\d)/.exec(T[p][0]); if (v) return `Voice ${v[1]}`;
  if (p === 239) return 'Output';
  if (b === 'mod') return p >= 213 && p <= 216 ? 'Gate' : /^Low/.test(T[p][0]) ? 'Low band' : /^High/.test(T[p][0]) ? 'High band' : (p >= 165 && p <= 172) || (p >= 178 && p <= 181) ? 'Horn and rotor' : p >= 182 && p <= 185 ? 'Overdrive' : NAME.mod;
  if (b === 'dly') return (p >= 86 && p <= 95) ? 'Tempo' : /damp/.test(T[p][0]) ? 'Damping' : /^(Level|Pan)/.test(T[p][0]) ? 'Levels' : /[Ff]eedback/.test(T[p][0]) ? 'Feedback' : p >= 96 && p <= 99 ? 'Ducking' : p >= 100 && p <= 107 ? 'Filters' : NAME.dly;
  if (b === 'rev') return /damp|High cut/.test(T[p][0]) ? 'Damping' : /^Gate/.test(T[p][0]) ? 'Gate' : /^Envelope/.test(T[p][0]) ? 'Envelope' : NAME.rev;
  return /\d$/.test(T[p][0]) ? `Position ${T[p][0].slice(-1)}` : NAME.rss;
};
for (const b of EFFECT) {
  const { rows, at: base } = BLOCKS[b], seen = new Map();
  rows.forEach((r, t) => r.forEach((p, k) => { if (p === 208 || base + k >= WORD_COUNT) return; // the bypass of a quad 3D lies outside the patch
    const id = `${p}_${base + k}`; if (!seen.has(id)) seen.set(id, { p, w: base + k, types: [] }); seen.get(id).types.push(t); }));
  for (const [id, { p, w, types }] of seen) {
    const specs = types.map((t) => specOf(p, t)), s = specs[0], lo = Math.min(...specs.map((x) => x.min)), hi = Math.max(...specs.map((x) => x.max)), first = types.length === rows.length ? `p${p}` : `p${id}`;
    const now = (d) => { const t = typeOf(d, b); if (!types.includes(t)) return { hidden: true }; if (p !== 87 && p >= 86 && p <= 95 && !byTempo(d)) return { hidden: true }; if (p >= 183 && p <= 185 && !get16(d, base + 18)) return { hidden: true }; if ((p === 189 || p === 238) && (t === 4 || t === 7) && get16(d, base + 2) !== 5) return { hidden: true }; return view(specIn(d, p)); };
    const inside = (d, v) => { const x = specIn(d, p); return Math.max(x.min, Math.min(x.max, v)); }, more = { set: (d, v) => put16(d, w, types.includes(typeOf(d, b)) ? inside(d, v) : v) };
    if (TYPE_OF[p]) Object.assign(more, { options: TYPES[b].map((x, i) => [i, x]), get: (d) => typeOf(d, b), set: (d, v) => { if (v !== get16(d, w)) setType(d, b, v); }, send: whole, generator: false }); // sent whole: the unit alone leaves odd values in what the new type adds
    else if (p === 86) more.set = (d, v) => { put16(d, w, v); tempoTimes(d); };
    else if (p >= 88 && p <= 95) more.set = (d, v) => { put16(d, w, v); tempoTimes(d); };
    else if (p === 87) { // the unit keeps the notes it worked out; here a note is one that was chosen
      more.set = (d, v) => { put16(d, w, v); if (v) for (const n of noteWords(d)) if (get16(d, n) > 8) put16(d, n, 0); tempoTimes(d); };
      more.send = (_v, ctx, d) => [w, ...(byTempo(d) ? noteWords(d) : [])].map((x) => change(ctx, d, x));
    } else if (NOTE_OF[p]) { // a time set by hand is no longer the note's
      const note = (d) => (byTempo(d) ? wordOf(d, NOTE_OF[p]) : -1);
      more.set = (d, v) => { put16(d, w, inside(d, v)); if (note(d) >= 0) put16(d, note(d), 0); };
      more.send = (_v, ctx, d) => (typeOf(d, 'dly') === 4 ? playMessages(d, ctx) : [...(note(d) >= 0 ? [note(d)] : []), w].map((x) => change(ctx, d, x))); // of a quad delay's times the unit takes a quarter of what is left of the 1400 ms
    }
    else if (p === 190 || p === 191) { // the intervals go after it: from the key alone the unit works out some notes differently
      more.set = (d, v) => { put16(d, w, v); fillVoices(d); };
      more.send = (_v, ctx, d) => [w, ...range(voicesOf(d)).map((v) => wordOf(d, 192 + v))].map((x) => change(ctx, d, x));
    }
    else if (p >= 192 && p <= 195) { const v = p - 192; Object.assign(more, { options: [...INTERVALS, [USER, 'USER']], get: (d) => (voicesOf(d) > v && isUser(d, v) ? USER : get16(d, w)), set: (d, x) => { if (x === USER) return; put16(d, w, x); fillVoice(d, v); }, help: 'In the key. USER: the notes selected under User scale' }); }
    const dynamic = (d) => { const n = now(d); if (!n.hidden && p >= 192 && p <= 195) n.options = more.options; return n; };
    add({ key: first, label: s.label, section: p === 239 ? 'patch' : b, group: cardOf(b, p), ...at(w), ...view(s), min: lo, max: hi, ...(s.relayout ? { relayout: true } : {}), ...(p === 86 || p === 182 || NOTE_OF[p] ? { relayout: true } : {}), help: HELP[p] || undefined, ...more, dynamic });
  }
}
/** The harmonist's notes, one by one. */
range(48).forEach((i) => {
  const r = Math.floor(i / 12), n = i % 12;
  add({ key: `note${r + 1}_${n}`, label: NOTES[n], section: 'scale', group: `User scale ${r + 1}`, offset: SCALE + i, size: 1, options: range(49).map((x) => [x, `${NOTES[(n + x) % 12]} (${signed(x - 24)})`]), control: 'list', relayout: true, generator: false, send: whole, get: (d) => d[SCALE + i], set: (d, v) => { d[SCALE + i] = v; }, dynamic: (d) => (voicesOf(d) ? {} : { hidden: true }) });
});
// parameter 208 is a page of the unit (copy a scale), not a setting

// ------------------------------------------------------------------ controls
const TARGET_GROUPS = ['Output', 'EQ', 'Modulation', 'Delay', 'Reverb', 'RSS'];
const groupOf = (p) => (p === 239 || (p >= 28 && p <= 30) ? 0 : p >= 31 && p <= 41 ? 1 : [22, 23, 163].includes(p) || blockOf(p) === 'mod' ? 2 : [20, 21, 60].includes(p) || blockOf(p) === 'dly' ? 3 : [24, 25, 121].includes(p) || blockOf(p) === 'rev' ? 4 : 5);
const targetLabel = (p) => (T[p][0] === 'Effect' ? 'On/Off' : T[p][0]);
const everyTarget = range(220, 20).filter((p) => T[p] && ![43, 109, 142, 208, 218].includes(p)).map((p) => [p, `${TARGET_GROUPS[groupOf(p)]}: ${targetLabel(p)}`]);
for (let n = 0; n < 3; n++) {
  const w = 5 + 5 * n, base = { section: 'control', group: `Control ${n + 1}`, generator: false }, key = `ctl${n + 1}`, target = (d) => get16(d, w), all = (_v, ctx, d) => [change(ctx, d, w), change(ctx, d, w + 1), change(ctx, d, w + 2)];
  const setT = (d, p) => { if (p !== target(d) && targetsOf(d).includes(p)) setTarget(d, n, p); }, ends = (d) => { const s = view(specIn(d, targetsOf(d).includes(target(d)) ? target(d) : NO_TARGET)); return { ...s, control: s.options ? 'list' : s.control }; };
  const hold = (x) => (d, v) => { const s = ends(d); put16(d, x, Math.max(s.min, Math.min(s.max, v))); };
  add({ ...base, key: `${key}_source`, label: 'Source', ...at(w + 3), options: SOURCES, control: 'list', help: 'The pedal, switch or MIDI message that moves the target' });
  add({ ...base, key: `${key}_mode`, label: 'Switch', ...at(w + 4), options: list('Normal', 'Toggle'), control: 'list', help: 'Normal: on while the switch is held. Toggle: each press changes over' });
  add({ ...base, key: `${key}_group`, label: 'Changes', ...at(w), options: list(...TARGET_GROUPS), control: 'list', relayout: true, get: (d) => groupOf(target(d)), set: (d, g) => { if (g !== groupOf(target(d))) setT(d, targetsOf(d).find((p) => groupOf(p) === g)); }, send: all });
  add({ ...base, key: `${key}_target`, label: 'Target', ...at(w), options: everyTarget, control: 'list', relayout: true, set: setT, send: all, dynamic: (d) => ({ options: targetsOf(d).filter((p) => groupOf(p) === groupOf(target(d))).map((p) => [p, targetLabel(p)]) }) });
  add({ ...base, key: `${key}_min`, label: 'Min', ...at(w + 1), set: hold(w + 1), min: 0, max: 14000, dynamic: ends, help: 'The value when the control is at its lowest or off' });
  add({ ...base, key: `${key}_max`, label: 'Max', ...at(w + 2), set: hold(w + 2), min: 0, max: 14000, dynamic: ends, help: 'The value when the control is at its highest or on. Below Min: it works the other way round' });
}
export const PARAMS = params;
export const SECTIONS = [{ key: 'patch', label: 'Patch' }, { key: 'eq', label: 'EQ' }, { key: 'mod', label: 'Modulation' }, { key: 'scale', label: 'User scale' }, { key: 'dly', label: 'Delay' }, { key: 'rev', label: 'Reverb' }, { key: 'rss', label: 'RSS' }, { key: 'control', label: 'Controls' }];

// ------------------------------------------------------------------ a patch to start from, and the unit's limits
export const CODES = { 0x7e: '→', 0x7f: '←', 0xa5: '·' };
/** All effects off, plain settings (made here, not a factory sound). */
export function blank() {
  const d = new Uint8Array(SIZE); d.fill(32, 0, CHARS); d.set(Array.from('INIT', (c) => c.charCodeAt(0)), 0); d.fill(24, SCALE);
  put5(d, [0, 3, 1, 2, 4]); FIXED.forEach((p, w) => { if (p >= 20) put16(d, w, T[p][4]); }); put16(d, wordOf(d, 30), 100); put16(d, wordOf(d, 31), 0);
  for (const b of EFFECT) { put16(d, BLOCKS[b].type, -1); setType(d, b, 0); put16(d, BLOCKS[b].at, 0); }
  range(3).forEach((n) => { setTarget(d, n, NO_TARGET); put16(d, 8 + 5 * n, -1); });
  return d;
}
/** The same patch with everything inside the unit's limits: its memories keep whatever they are sent, and a bad type sent alone stops it. */
export function fit(src) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => src[i] ?? 0); d[16] = 0; if (d[ALGORITHM] > C1) d[ALGORITHM] = 0;
  for (let i = 0; i < CHARS; i++) if (!CODES[d[i]] && (d[i] < 32 || d[i] > 126)) d[i] = 32;
  put5(d, unitsOf(d)); for (const b of EFFECT) if (get16(d, BLOCKS[b].type) !== typeOf(d, b)) setType(d, b, typeOf(d, b));
  const hold = (w, lo, hi) => put16(d, w, Math.max(lo, Math.min(hi, get16(d, w))));
  FIXED.forEach((p, w) => { if (p >= 20) hold(w, T[p][2], T[p][3]); });
  for (const b of EFFECT) rowOf(d, b).forEach((p, k) => { const s = specOf(p, typeOf(d, b)); if (k !== 1 && !(p >= 88 && p <= 95) && BLOCKS[b].at + k < WORD_COUNT) hold(BLOCKS[b].at + k, s.min, s.max); });
  if (byTempo(d)) for (const w of noteWords(d)) if (get16(d, w) > 8) put16(d, w, 0);
  tempoTimes(d);
  if (typeOf(d, 'dly') === 4) for (let w = 73, over = [70, 71, 72, 73].reduce((a, x) => a + get16(d, x), 0) - 14000; w >= 70 && over > 0; w--) { const cut = Math.min(over, get16(d, w) - 1); put16(d, w, get16(d, w) - cut); over -= cut; }
  for (let i = SCALE; i < SIZE; i++) if (d[i] > 48) d[i] = 24;
  dropTargets(d); range(3).forEach((n) => { const s = specIn(d, get16(d, 5 + 5 * n)); hold(6 + 5 * n, s.min, s.max); hold(7 + 5 * n, s.min, s.max); hold(8 + 5 * n, -1, 126); hold(9 + 5 * n, 0, 1); });
  return d;
}

// ------------------------------------------------------------------ system settings
export const SYSTEM = 6, MAP = 128, SYSTEM_SIZE = SYSTEM + 2 * MAP;
export const patchLabel = (n) => `${n < 128 ? 'U' : 'P'}${String((n % 128) + 1).padStart(3, '0')}`;
const PATCHES = { object: 'patch', values: range(256), label: patchLabel, slot: (v) => [v < 128 ? 0 : 1, v % 128] };
const sys = (key, label, group, offset, options, extra = {}) => ({ key, label, group, section: 'set', offset, options, control: options.length === 2 && options[0][1] === 'OFF' ? 'switch' : 'list', ...extra });
export const SYSTEM_PARAMS = [
  sys('pitch', 'Standard pitch', 'Settings', 0, range(11).map((i) => [i, `A = ${435 + i}Hz`]), { help: 'For the harmonist' }), sys('mode', 'Bypass switch', 'Settings', 1, list('BYPASS', 'MUTE'), { help: 'BYPASS: the input goes out as it is. MUTE: silence' }), sys('bypass', 'Bypass', 'Settings', 2, list('OFF', 'ON')),
  sys('help', 'Parameter help', 'Settings', 3, list('OFF', 'ON'), { help: 'Full names on the display while a value is turned' }), sys('contrast', 'LCD contrast', 'Settings', 4, range(16).map((i) => [i, String(i)])),
  sys('receive', 'Rx program change', 'Settings', 5, list('OFF', 'ON'), { readOnly: true, help: 'Only shown: the SX-700 does not take it by MIDI' }),
  ...range(MAP).map((i) => ({ key: `map${i}`, label: `Program change ${i + 1}`, group: `Program changes ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, section: `map${i >> 6}`, offset: SYSTEM + 2 * i, size: 2, min: 0, max: 255, get: (d) => d[SYSTEM + 2 * i] * 16 + d[SYSTEM + 2 * i + 1], set: (d, v) => { d[SYSTEM + 2 * i] = v >> 4; d[SYSTEM + 2 * i + 1] = v & 15; }, ...programList(PATCHES), control: 'list' })),
];
export const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'map0', label: 'Program changes 1-64' }, { key: 'map1', label: 'Program changes 65-128' }];
export function initSystem() { const d = new Uint8Array(SYSTEM_SIZE); d.set([5, 0, 0, 1, 8, 1]); range(MAP).forEach((i) => d.set([i >> 4, i & 15], SYSTEM + 2 * i)); return d; }
