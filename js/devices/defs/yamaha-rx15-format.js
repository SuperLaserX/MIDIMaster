// Yamaha RX15: the bytes of its patterns and songs as its cassette recordings hold them, from its OS 1.0. No DOM. docs/devices/yamaha-rx15.md.
import { rxTimes } from './yamaha-rx-times.js';

/** The pads, in the order the unit counts its sounds. */
export const PADS = ['RIM', 'TOM1', 'TOM2', 'HHOP', 'RIDE', 'SHAK', 'SD', 'TOM3', 'BD', 'HHCL', 'CRSH', 'CLAP', 'COWB'];
/** The notes of a unit as it was made; the user can change them there (FUNCTION 8). */
export const NOTES = [51, 53, 50, 59, 62, 56, 52, 48, 45, 57, 60, 54, 55];
/** The recording: 78FEh-85FFh of its memory, and the ones and zeros after the leader (yamaha-rx-tape.js). */
export const TAPE = { size: 0xd02, marks: [20, 20] };
export { PATTERNS, SONGS, PPQ, UNITS, emptyPattern, barTicks, patternTicks, meterOf, fit, GRIDS, IMPORT_GRID, LONGEST, lengths, PATTERN_COST, playOrder } from './yamaha-rx-times.js';
export const { hitsOf, withHits, emptySong, songBytes, parse, build, empty, patternUse, patternFree, songUse, PATTERN_ROOM, SONG_ROOM } = rxTimes({
  pads: PADS.length, wide: (i) => (i < 6 ? [0, 1 << i] : [1, 1 << (i - 6)]), size: TAPE.size, base: 0x78fe, dir: 2, patAt: 0xca, patEnd: 0x9fc, patFree: 0,
  songDir: 0xa02, songFree: 0xa2b, songAt: 0xa2d, songEnd: 0xd01, back: 0xa0, none: 0xff,
  rest: [...Array.from({ length: 6 }, (_, i) => [0x9fc + i, 0]), [0xa2a, 0]],
});
