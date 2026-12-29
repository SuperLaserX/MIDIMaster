// Yamaha P-80, from its manual (docs/devices/yamaha-p-120.md). The factory: yamaha-stage-pianos.js.
import { BEATS, FUNCTIONS, stagePiano } from './yamaha-stage-pianos.js';

const pair = (name, a, b) => [[...a, name], [...b, `${name} Variation`]];
export default stagePiano({
  id: 'yamaha-p-80', name: 'P-80', stamp: '98', songId: 0x66, own: [0x66], transpose: true, metronome: BEATS(2, 3, 4, 6), metronomeOff: 0,
  voices: [
    ...pair('Grand Piano', [112, 0], [113, 0]), ...pair('Classical Piano', [114, 0], [115, 0]), ...pair('Jazz Piano', [112, 1], [113, 1]), ...pair('Rock Piano', [114, 1], [115, 1]), ...pair('E.Piano 1', [112, 5], [112, 88]), ...pair('E.Piano 2', [112, 4], [118, 4]),
    ...pair('Harpsichord', [112, 6], [115, 6]), ...pair('Strings', [112, 48], [113, 49]), ...pair('Pipe Organ', [112, 19], [113, 19]), ...pair('Church Organ', [115, 19], [114, 19]), ...pair('Jazz Organ', [112, 16], [113, 16]), ...pair('Bass', [112, 32], [114, 32]),
  ],
  reverbs: [[2, 0x10, 'Room'], [1, 0x10, 'Hall 1'], [1, 0x11, 'Hall 2'], [3, 0x10, 'Stage']], effects: [[0, 0, 'Off'], [0x42, 0x10, 'Chorus'], [0x44, 0x10, 'Symphonic'], [0x46, 0x10, 'Tremolo'], [5, 0x10, 'Delay']],
  coverage: 'Keeps its panel settings (F8.7) and the user song (F8.8) as dumps that you start on the unit, and sends them back.',
  unitSetup: FUNCTIONS('All'), midiNotes: ['Panel settings and the user song go out from the functions F8.7 and F8.8 only.'],
});
