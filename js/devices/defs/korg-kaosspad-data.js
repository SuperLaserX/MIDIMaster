// The settings of the Kaoss Pad KP3+: a program memory (702 bytes, most of them the recorded pad motion) and the global settings (256 bytes,
// the board family's own layout). Every place comes from the unit's own program (docs/devices/korg-kaoss-pad-kp3.md).
import * as K from './korg-kaossilator-data.js';

const { list, upTo, field, bit, orOff, numberAt, button, control, ENABLED, NOTES, PLACES, LISTS: { CCS } } = K;
export const MEMORY_SIZE = 702, GLOBAL_SIZE = 256, MEMORIES = 8, BANKS = 4, ON = ['Off', 'On'];

// ---------------------------------------------------------------- program memory
/** A place on the pad as the unit measures it, and its ends when nobody has calibrated the pad. */
export const ENDS = { x: [182, 865], y: [191, 830] };
export const toSeven = (axis, v) => { const [a, b] = ENDS[axis]; return Math.max(0, Math.min(127, Math.round(((v - a) * 127) / (b - a)))); };
export const fromSeven = (axis, n) => { const [a, b] = ENDS[axis]; return Math.round(a + (n * (b - a)) / 127); };
const u16 = (d, o) => (d[o] << 8) | d[o + 1], put16 = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };
/** The recorded motion: every 24 ms four bytes, X and Y; the top bit of X: the pad was not touched. 26-29: the length in bytes. */
export const MOTION = { length: 26, at: 30, points: 168, ms: 24 };
export const motionLength = (d) => Math.min(MOTION.points, (((d[26] << 24) | (d[27] << 16) | u16(d, 28)) >>> 0) >> 2);
export function motionOf(d) { return upTo(motionLength(d)).map((i) => { const o = MOTION.at + 4 * i, x = u16(d, o); return { x: toSeven('x', x & 0x7fff), y: toSeven('y', u16(d, o + 2)), touch: !(x & 0x8000) }; }); }
/** Puts a drawn motion ([{ x, y, touch }], 0-127) in place of the recorded one. */
export function setMotion(d, points) {
  const l = points.slice(0, MOTION.points); d.fill(0, MOTION.length, MEMORY_SIZE); put16(d, 28, 4 * l.length);
  l.forEach((p, i) => { put16(d, MOTION.at + 4 * i, fromSeven('x', p.x) | (p.touch ? 0 : 0x8000)); put16(d, MOTION.at + 4 * i + 2, fromSeven('y', p.y)); }); return d;
}
/** A longer motion goes on without a touch. */
function setLength(d, n) {
  const was = motionLength(d), o = (i) => MOTION.at + 4 * i, last = was ? [u16(d, o(was - 1)) & 0x7fff, u16(d, o(was - 1) + 2)] : [fromSeven('x', 64), fromSeven('y', 64)];
  for (let i = was; i < n; i++) { put16(d, o(i), last[0] | 0x8000); put16(d, o(i) + 2, last[1]); } d.fill(0, o(n)); put16(d, 26, 0); put16(d, 28, 4 * n);
}
const byte = (key, label, group, offset, more) => ({ key, label, group, offset, size: 1, ...more });
const place = (key, label, axis, offset) => byte(key, label, 'Pad', offset, { size: 2, max: 127, get: (d) => toSeven(axis, u16(d, offset)), set: (d, v) => { if (toSeven(axis, u16(d, offset)) !== v) put16(d, offset, fromSeven(axis, v)); }, help: 'With Hold on, the effect starts at this place when a memory button calls the memory.' });
/** motion: false where only the place of the motion is known, not what its bytes say (KP3): it is kept as it is, and the pad's place is the unit's own number. */
const rawPlace = (key, label, offset) => byte(key, label, 'Pad', offset, { size: 2, max: 1023, control: 'number', get: (d) => u16(d, offset) & 1023, set: (d, v) => put16(d, offset, v), help: 'As the unit measures it, 0 to 1023. With Hold on, the effect starts at this place when a memory button calls the memory.' });
export const memoryParams = ({ programs, motion = true }) => [
  byte('program', 'Program', 'Program', 0, { options: programs.map((p, i) => [i, p.text]) }), byte('depth', 'FX Depth', 'Program', 6, { max: 127 }),
  byte('hold', 'Hold', 'Pad', 1, { options: list(ON), get: (d) => d[1] & 1, set: (d, v) => { d[1] = (d[1] & 254) | v; }, help: 'On: the effect stays on when the finger leaves the pad.' }), ...(motion ? [place('x', 'X', 'x', 2), place('y', 'Y', 'y', 4)] : [rawPlace('x', 'X', 2), rawPlace('y', 'Y', 4)]),
  ...(motion ? [byte('motion', 'Length', 'Pad motion', 28, { max: MOTION.points, control: 'number', get: motionLength, set: setLength, format: (v) => (v ? `${v} points, ${((v * MOTION.ms) / 1000).toFixed(2)} s` : 'No motion'), generator: false })] : []),
];
export function initMemory() { const d = new Uint8Array(MEMORY_SIZE); d[6] = 127; put16(d, 2, fromSeven('x', 64)); put16(d, 4, fromSeven('y', 64)); return d; }
export const isMemory = (d, programs, motion = true) => d?.length === MEMORY_SIZE && d[0] < programs.length && d[6] < 128 && (!motion || (u16(d, 26) === 0 && u16(d, 28) <= 4 * MOTION.points));

// ---------------------------------------------------------------- global settings
/** The live controllers: where the global settings keep their number, and the number from the factory. */
export const LIVE = { x: [0x25, 12], y: [0x26, 13], touch: [0x27, 92], depth: [0x28, 94], slider: [0x29, 93], hold: [0x2a, 95] };
/** null: Off. */
export const liveCC = (g, what) => (g ? numberAt(g, LIVE[what][0]) : LIVE[what][1]);
export const sampleNote = (g, bank) => (g ? numberAt(g, 0x21 + bank) : 36 + bank);
const BUTTONS = [...upTo(4).map((i) => [`Sample bank ${'ABCD'[i]}`, 0x50 + 4 * i, 36 + i]), ...upTo(8).map((i) => [`Memory ${i + 1}`, 0x60 + 4 * i, 49 + i]), ['Hold', 0x80, 95], ['Pad Touch', 0x84, 92]];
export const PAD_MODES = K.PAD_MODES.slice(0, 7), PLAY_MODES = ['On and off', 'While held', 'On and off, from the start', 'While held, from the start'];
const mode = (d) => Math.min(6, d[0x40]), fixed = true;
const PAD = upTo(8).flatMap((i) => control(`p${i}`, `Assignment ${i + 1}`, 0xc0 + 4 * i, { fixed, dynamic: (d) => { const label = PLACES[mode(d)][i]; return label ? { label } : { hidden: true }; } }));
const cc = (what, label) => field(what, label, 'Controllers', 'midi', LIVE[what][0], orOff(LIVE[what][0], CCS));
export const GLOBAL = [
  ...K.GLOBAL.filter((p) => ['channel', 'clock', 'inPc', 'inCc', 'inNote', 'inSys'].includes(p.key)),
  field('tempo', 'Tempo', 'Clock', 'midi', 0x12, { size: 2, min: 200, max: 3000, format: (v) => `${(v / 10).toFixed(1)} BPM`, get: (d) => u16(d, 0x12), set: (d, v) => put16(d, 0x12, v), control: 'number', help: 'The tempo that the unit starts with.' }),
  cc('x', 'Pad X'), cc('y', 'Pad Y'), cc('touch', 'Pad Touch'), cc('depth', 'FX Depth'), cc('slider', 'Level Slider'), cc('hold', 'Hold'),
  ...upTo(4).map((i) => field(`bank${i}`, `Sample bank ${'ABCD'[i]}`, 'Notes', 'midi', 0x21 + i, orOff(0x21 + i, NOTES))),
  bit('showName', 'Program Name', 'Pad lights', 'unit', 0x0d, 0, ON, { help: 'The name runs over the pad when a program is selected.' }), ...K.LIGHTS,
  field('start', 'Program Memory', 'Start', 'unit', 0x00, { options: list(upTo(8).map((i) => String(i + 1))), help: 'The program memory that the unit starts with.' }),
  field('looper', 'Looper Type', 'Loops and samples', 'unit', 0x16, { options: list(['Type 1', 'Type 2']) }),
  field('beats', 'Recording Length', 'Loops and samples', 'unit', 0x17, { options: list([1, 2, 4, 8, 16].map((n) => `${n} beat${n > 1 ? 's' : ''}`)), help: 'How long a new loop becomes.' }),
  field('loopMode', 'New loops', 'Loops and samples', 'unit', 0x14, { options: list(PLAY_MODES), get: (d) => d[0x14] & 3, set: (d, v) => { d[0x14] = v; }, help: 'How the button of a sample bank plays the loops that you record next. The display shows 1 --, 2 -G, 3 r-, 4 rG.' }),
  bit('shotMode', 'New one-shot samples', 'Loops and samples', 'unit', 0x15, 0, ['Play to the end', 'Play while the button is held'], { help: 'The display shows 3 r- or 4 rG.' }),
  field('pad', 'Pad', 'Pad', 'control', 0x40, { options: list(PAD_MODES), get: mode, set: (d, v) => { d[0x40] = v; } }), ...PAD,
  ...control('v', 'FX Depth', 0x88, { ends: true, fixed }), ...control('s', 'Level Slider', 0x8c, { ends: true, fixed }), ...BUTTONS.flatMap((b, i) => button(b, i, fixed)),
];
export const LIGHT_TEXT = K.LIGHT_TEXT, BUTTON_NAMES = BUTTONS.map(([n]) => n);

/** Global settings to start from: the numbers that the unit's program gives them. */
export function initGlobal() {
  const d = new Uint8Array(GLOBAL_SIZE); LIGHT_TEXT.set(d, 'Hello'); d[0x01] = 0; d[0x0d] = 1; d[0x0e] = 1; d[0x10] = 0x1e; put16(d, 0x12, 1200); d[0x16] = 1; d[0x17] = 2;
  for (const [at, no] of Object.values(LIVE)) d[at] = no; upTo(4).forEach((i) => { d[0x21 + i] = 36 + i; });
  for (const [n, o, no] of BUTTONS) d.set(n.startsWith('Sample') ? [128, no, 64, 100] : [n.startsWith('Memory') ? 192 : 128, 128 | no, 0, 127], o); [[0x88, 94], [0x8c, 93]].forEach(([o, no]) => d.set([0x80, no, 0, 127], o));
  upTo(8).forEach((i) => d.set([0x80, 70 + i], 0xc0 + 4 * i)); return d;
}
export const isGlobal = (d) => d?.length === GLOBAL_SIZE && d[0x20] < 16 && d[0x11] < 3 && d[0x40] < 8;
