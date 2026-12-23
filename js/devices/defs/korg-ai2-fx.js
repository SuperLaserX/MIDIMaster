// Korg X5 family effects: the block of 29 bytes in programs (135), combinations (11) and the multi (0).
//
//   0, 1  types   2, 3 / 4, 5  balances   6, 7  outputs 3 and 4 (pans, or in Paralel3 levels: L in the high half)
//   8  bits 0-1 effect 1 on, 2-3 effect 2 on, 4-5 placement   9-16, 17, 18  effect 1: values, modulation source and intensity
//   19-26, 27, 28  the same of effect 2
// Each type's rows are in the order of their parameter numbers; labels and values as on the display.

import { EFFECTS, FX_DEFAULTS } from './korg-ai2-data.js';

export const PLACEMENTS = ['Serial', 'Parallel', 'Paralel2', 'Paralel3'];
export const SOURCES = ['NONE', 'JS(+Y)', 'JS(-Y)', 'AFTT', 'PEDAL1', 'PEDAL2', 'VDA-EG'];
const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const speedText = (v) => `${v < 100 ? ((v + 1) * 0.03).toFixed(2) : v < 200 ? (3 + (v - 99) / 10).toFixed(1) : `${v - 186}.0`} Hz`;
const shapeText = (v) => (v < 0 ? `T${v < -11 ? '+' : v > -11 ? '-' : ''}${Math.abs(v + 11)}` : `S${v > 10 ? '+' : v < 10 ? '-' : ''}${Math.abs(v - 10)}`);

const n = (label, at, max = 99, min = 0) => ({ label, at, min, max });
const s = (label, at, max = 99) => ({ label, at, min: -max, max, signed: true, format: signed });
const db = (label, at) => ({ label, at, min: -12, max: 12, signed: true, format: (v) => `${signed(v)} dB` });
const ms = (label, at, max) => ({ label, at, min: 0, max, format: (v) => `${v} ms` });
const word = (label, at) => ({ label, at, word: true, min: 0, max: 500, format: (v) => `${v} ms` });
const rev = (label, at, max) => ({ label, at, min: 0, max, format: (v) => `${((v + 2) / 10).toFixed(1)} s` });
const hz = (at) => ({ label: 'Mod Speed', at, min: 0, max: 216, format: speedText });
const wave = (at) => ({ label: 'Waveform', at, bit: true, min: 0, max: 1, options: [[0, 'SIN'], [1, 'TRI']] });
const low = (at) => db('EQ Low', at);
const high = (at) => db('EQ High', at);
const eq = [low(16), high(15)]; // the reverbs and the older effects keep High first
const eq2 = [low(15), high(16)];

const hall = (max) => [rev('Time', 9, max), ms('Pre Delay', 12, 200), n('E.R Level', 13), n('High Damp', 11), ...eq];
const plate = [n('Time', 12), ms('Pre Delay', 9, 200), n('E.R Level', 11, 10, 1), n('High Damp', 13), ...eq2];
const early = [{ label: 'E.R Time', at: 9, min: 0, max: 70, format: (v) => `${100 + 10 * v} ms` }, ms('Pre Delay', 10, 200), ...eq];
const stereo = [word('Delay Time L', 9), word('Delay Time R', 13), s('Feedback', 11), n('High Damp', 12), ...eq];
const tap = [word('Delay Time 1', 9), word('Delay Time 2', 11), s('Feedback', 13), ...eq2];
const chorus = [ms('Delay Time', 13, 200), hz(10), n('Mod Depth', 9), wave(11), ...eq];
const quad = [ms('Delay Time L', 9, 250), ms('Delay Time R', 10, 250), n('Mod Speed', 11, 99, 1), n('Mod Depth', 12), { label: 'Mod Shape', at: 13, min: -21, max: 20, signed: true, format: shapeText }, ...eq2];
const flanger = [n('Delay Time', 9, 200), n('Mod Depth', 10), n('Mod Speed', 11, 99, 1), s('Resonance', 12), ...eq2];
const drive = [n('Drive', 9, 111, 1), n('Hot Spot', 10), n('Resonance', 11), ...eq2, n('Level', 12)];
const phaser = [n('Manual', 13), hz(10), n('Mod Depth', 9), s('Feedback', 12), wave(11)];
const pan = [wave(11), s('Mod Shape', 12), hz(10), n('Mod Depth', 9), ...eq];
const chorusDelay = [ms('Chorus Delay Time', 9, 50), s('Chorus Feedback', 12), n('Mod Speed', 10, 99, 1), n('Mod Depth', 11), { label: 'Delay Time', at: 13, min: 0, max: 225, format: (v) => `${2 * v} ms` }, s('Delay Feedback', 14)];
const delay = [word('Delay Time', 9), s('Delay Feedback', 11)];
const damp = n('Delay High Damp', 12);
const delayHall = (max) => [...delay, damp, rev('Reverb Time', 13, max), ms('Pre Delay', 16, 150), n('High Damp', 15)];
const delayDrive = [...delay, n('Drive', 12, 111, 1), n('Hot Spot', 13, 99, 1), n('Resonance', 14), n('Level', 15, 99, 1)];

export const ROWS = [
  [], hall(97), hall(97), hall(97), hall(47), hall(47), hall(47), plate, plate, plate, early, early, early, stereo, stereo,
  [word('Delay Time L', 9), s('Feedback L', 11), n('High Damp L', 12), word('Delay Time R', 13), s('Feedback R', 15), n('High Damp R', 16)],
  tap, tap, tap, chorus, chorus, quad, quad,
  [word('Delay Time 1', 9), word('Delay Time 2', 11), n('Mod Speed', 13, 99, 1), n('Mod Depth', 14), n('F.Split Point', 15, 18)],
  [n('Mod Depth', 9), ...eq], flanger, flanger, flanger, [s('Blend', 9), n('Emphatic Point', 10, 10, 1), ...eq],
  [n('Harmonic Density', 9, 99, 1), n('Hot Spot', 10, 20, 1), n('Stereo Width', 11), n('Delay Time', 12, 99, 1), ...eq2],
  drive, drive, phaser, phaser,
  [n('Vibrato Depth', 9, 15), n('Acceleration', 10, 15, 1), n('Speed Slow', 11, 99, 1), n('Speed Fast', 12, 99, 1)], pan, pan,
  [n('Low Freq', 9, 29), db('Low Gain', 10), n('Mid Freq', 11), db('Mid Gain', 12), n('Mid Width', 13), n('High Freq', 14, 29), db('High Gain', 15)],
  chorusDelay, chorusDelay, delayHall(97), delayHall(47),
  [...delay, damp, hz(14), n('Mod Depth', 13), wave(15)], [...delay, damp, hz(14), n('Mod Depth', 13), s('Feedback', 16)],
  delayDrive, delayDrive, [...delay, damp, hz(14), n('Mod Depth', 13), s('Feedback', 15)],
  [...delay, n('Acceleration', 12, 15, 1), n('Speed Slow', 13, 99, 1), n('Speed Fast', 14, 99, 1)],
];
/** Wet Plate, Dry Plate, Spring. */
export const PLATES = [7, 8, 9];
/** Types with a balance of their own for each half, and what the display calls the halves; in the two with a drive the second has no page. */
const DELAY = 'Delay(L)';
const HALVES = { 15: [DELAY, 'Delay(R)'], 40: [DELAY, 'Hall(R)'], 41: [DELAY, 'Room(R)'], 42: [DELAY, 'Chorus(R)'], 43: [DELAY, 'Flanger(R)'], 44: [DELAY], 45: [DELAY], 46: [DELAY, 'Phaser(R)'], 47: [DELAY, 'Rot.SP(R)'] };
// Symphonic Ensemble (24) takes the unit's modulation whole: it does not go with an effect that has a modulation of its own.
const ENSEMBLE = 24;
const MODULATED = new Set([19, 20, 21, 22, 23, 24, 25, 26, 27, 32, 33, 34, 35, 36, 38, 39, 42, 43, 46, 47]);
/** Whether the unit offers `type` beside an effect of type `other`. */
export const fits = (type, other) => !((type === ENSEMBLE && MODULATED.has(other)) || (other === ENSEMBLE && MODULATED.has(type)));
export const halves = (type) => HALVES[type] ?? null;

/** Where effect e (0, 1) of the block at `at` keeps things. */
export const place = (at, e) => ({ type: at + e, balance: at + 2 + 2 * e, rows: at + 10 * e, source: at + 17 + 10 * e, intensity: at + 18 + 10 * e, on: 2 * e });
export function readRow(d, base, row) {
  const a = base + row.at;
  if (row.word) return d[a] | (d[a + 1] << 8);
  if (row.bit) return d[a] & 1;
  return row.signed && d[a] > 127 ? d[a] - 256 : d[a];
}
export function writeRow(d, base, row, v) {
  const a = base + row.at;
  if (row.word) { d[a] = v & 255; d[a + 1] = v >> 8; } else if (row.bit) d[a] = (d[a] & 0xfe) | (v & 1); else d[a] = v & 255;
}
/** The type with its starting values, as the unit loads them. */
export function setType(d, at, e, type) {
  const p = place(at, e);
  d[p.type] = type;
  const [b1, b2, ...rows] = FX_DEFAULTS[type];
  d[p.balance] = b1; d[p.balance + 1] = b2;
  rows.forEach((v, i) => { d[p.rows + 9 + i] = v; });
}
/** The placement; outputs 3 and 4 start again when they change between pans and levels. */
export function setPlacement(d, at, v) {
  const was = (d[at + 8] >> 4) & 3;
  d[at + 8] = (d[at + 8] & 0xcf) | (v << 4);
  if (v === 3 && was !== 3) d[at + 6] = d[at + 7] = 0x55;
  if (v !== 3 && was === 3) { d[at + 6] = 101; d[at + 7] = 1; }
}
/** No effects, serial, outputs 3 and 4 left and right. */
export function initFx(d, at) { d.fill(0, at, at + 29); d[at + 6] = 101; d[at + 7] = 1; d[at + 8] = 15; for (const e of [0, 1]) d[place(at, e).source] = 1; }
/** Pan of output 3 or 4 as the display writes it. */
export const outPan = (v) => (v === 0 ? 'OFF' : v === 1 ? 'R' : v === 101 ? 'L' : `${v - 1}:${101 - v}`);
export const balanceText = (v) => (v === 0 ? 'DRY' : v === 100 ? 'FX' : `${100 - v}:${v}`);
export { EFFECTS };
