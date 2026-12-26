// Yamaha RX11: the bytes of its patterns, songs and song chain, from its OS 1.0. No DOM. docs/devices/yamaha-rx11.md.
import { lmBulk } from './yamaha-lm.js';
import { rxTimes } from './yamaha-rx-times.js';

const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const BULK = lmBulk({ id: 'LM  8464  ', size: 4096, block: 4096, plain: true });
export const SETUP_BULK = lmBulk({ id: 'LM  8464  ', size: 89, kind: 0x0b, plain: true });
/** The pads, in the order the unit counts its sounds. */
export const PADS = ['SD1', 'TOM1', 'TOM2', 'BD1', 'HHOP', 'RIDE', 'COWB', 'SHAK', 'SD2', 'TOM3', 'TOM4', 'BD2', 'HHCL', 'CRSH', 'RIM', 'CLAP'];
/** Pads with more than one sound, in the order of the setup: [pad, sounds]. */
const SD = ['HEAVY', 'MEDIUM', 'LIGHT', ...each(5, (i) => `HI TUNE ${i + 1}`)], BD = ['MD 1', 'MD 2', 'HEAVY'];
export const CHOICES = [[0, SD], [8, SD], [3, BD], [11, BD], [12, ['CLOSED 1', 'CLOSED 2', 'PEDAL']], [4, ['OPEN 1', 'OPEN 2']], [6, ['COWBELL 1', 'COWBELL 2']], [14, ['RIMSHOT 1', 'RIMSHOT 2']], [15, ['CLAPS 1', 'CLAPS 2']]];
/** The setup: for 16 pads channel, note, INST LEVEL, ACCENT LEVEL, PAN, then the chosen sounds. */
export const SETUP = 89;
export const NOTES = [0x34, 0x35, 0x32, 0x2d, 0x3b, 0x3e, 0x37, 0x38, 0x31, 0x30, 0x2f, 0x2c, 0x39, 0x3c, 0x33, 0x36];
export const emptySetup = () => Uint8Array.from([...Array(16).fill(0), ...NOTES, ...Array(16).fill(20), ...Array(16).fill(31), ...Array(16).fill(8), ...Array(9).fill(0)]);
export const STEPS = 10, CHAIN_AT = 0xff5;
const SETS = [['level', 0xc0], ['accent', 0xd0], ['pan', 0xe0]];
/** 16 values (levels 0-31, pan 1-15) -> the 9 bytes of a set, and back; levels lose their lowest bit. */
export function setOf(key, v) {
  const x = v.map((n) => (key === 'pan' ? n : n >> 1) & 15);
  return [x[0], ...each(7, (i) => (x[1 + 2 * i] << 4) | x[2 + 2 * i]), x[15]].map((b, i) => (i % 8 ? b : b | SETS.find(([k]) => k === key)[1]));
}
export const setValues = (key, b) => [b[0] & 15, ...b.slice(1, 8).flatMap((x) => [x >> 4, x & 15]), b[8] & 15].map((n) => (key === 'pan' ? n : 2 * n));

export { PATTERNS, SONGS, PPQ, UNITS, emptyPattern, barTicks, patternTicks, meterOf, fit, GRIDS, IMPORT_GRID, LONGEST, lengths, PATTERN_COST, playOrder } from './yamaha-rx-times.js';
export const { hitsOf, withHits, emptySong, songBytes, parse, build, empty, patternUse, patternFree, songUse, PATTERN_ROOM, SONG_ROOM } = rxTimes({
  pads: 16, wide: (i) => [i >> 3, 1 << (i & 7)], size: 4096, base: 0x2800, dir: 0, patAt: 0xcb, patEnd: 0xd00, patFree: 0xc8,
  songDir: 0xd00, songFree: 0xd29, songAt: 0xd2b, songEnd: 0xff4, sets: SETS, back: 0xb8, none: 0xfe, chainAt: CHAIN_AT, steps: STEPS, rest: [[0xca, 0], [0xd28, 0], [0xfff, 0xfe]],
});
/** Its cassette recordings hold the same memory (yamaha-rx-tape.js): the ones and zeros after the leader. */
export const TAPE = { size: 4096, marks: [20, 21] };
