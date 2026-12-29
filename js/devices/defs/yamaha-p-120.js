// Yamaha P-120 / P-120S, from its manual (docs/devices/yamaha-p-120.md). The factory: yamaha-stage-pianos.js.
import { BEATS, FUNCTIONS, stagePiano } from './yamaha-stage-pianos.js';

const pair = (name, a, b) => [[...a, name], [...b, `${name} Variation`]];
export default stagePiano({
  id: 'yamaha-p-120', name: 'P-120', stamp: '01', songId: 0x75, own: [0x75], transpose: true, metronome: BEATS(2, 3, 4, 5, 6), metronomeOff: 0,
  voices: [
    ...pair('Grand Piano 1', [112, 0], [113, 0]), ...pair('Grand Piano 2', [112, 1], [113, 1]), ...pair('E.Piano 1', [112, 5], [112, 88]), ...pair('E.Piano 2', [112, 4], [113, 4]), ...pair('Harpsichord', [112, 6], [113, 6]), ...pair('E.Clavichord', [112, 7], [113, 7]), ...pair('Vibraphone', [112, 11], [113, 11]),
    ...pair('Church Organ', [112, 19], [113, 19]), ...pair('Jazz Organ', [112, 16], [113, 16]), ...pair('Strings', [112, 48], [113, 48]), ...pair('Choir', [112, 52], [113, 52]), ...pair('Guitar', [112, 24], [113, 24]), ...pair('Wood Bass', [112, 32], [113, 32]), ...pair('E.Bass', [112, 33], [113, 33]),
  ],
  reverbs: [[2, 0x10, 'Room'], [1, 0x10, 'Hall 1'], [1, 0x11, 'Hall 2'], [3, 0x10, 'Stage'], [3, 0x12, 'Sound Board']], effects: [[0, 0, 'Off'], [0x42, 0x10, 'Chorus'], [0x48, 0x10, 'Phaser'], [0x42, 0x12, 'Tremolo'], [5, 0x10, 'Delay']],
  coverage: 'Keeps its panel settings (F8.7) and the user song (F8.8) as dumps that you start on the unit, and sends them back.',
  unitSetup: FUNCTIONS('All'), midiNotes: ['Panel settings and the user song go out from the functions F8.7 and F8.8 only.'],
});
