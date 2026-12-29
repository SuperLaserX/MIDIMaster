// Yamaha CP33, from its manual (docs/devices/yamaha-p-120.md). The factory: yamaha-stage-pianos.js.
import { MOD_ROW, PAN_ROW, PITCH_ROWS, stagePiano } from './yamaha-stage-pianos.js';

const pair = (name, a, b) => [[a[0], a[1] - 1, name], [b[0], b[1] - 1, `${name} Variation`]]; // its table counts programs from 1
export default stagePiano({
  id: 'yamaha-cp33', name: 'CP33', stamp: '05', own: [0x7f, 0x4c], setting: [0x7f, 5], sustain: 'Sustain', more: [PAN_ROW, MOD_ROW, ...PITCH_ROWS], metronome: [[127, 'Off'], [0, 'No accent'], ...Array.from({ length: 15 }, (_, i) => [i + 1, `${i + 1}/4`])], metronomeOff: 127,
  voices: [
    ...pair('Grand Piano 1', [122, 1], [123, 1]), ...pair('Grand Piano 2', [112, 1], [112, 2]), ...pair('Mono Piano', [123, 2], [114, 2]), ...pair('E.Piano 1', [122, 5], [123, 5]), ...pair('E.Piano 2', [122, 6], [122, 89]), ...pair('E.Clavichord', [122, 8], [123, 8]), ...pair('Vibraphone', [122, 12], [122, 13]),
    ...pair('Church Organ', [123, 20], [122, 20]), ...pair('Jazz Organ', [122, 17], [123, 17]), ...pair('Harpsichord', [122, 7], [123, 7]), ...pair('Strings/Choir', [122, 49], [122, 53]), ...pair('Guitar', [122, 25], [122, 26]), ...pair('Wood Bass', [122, 33], [124, 33]), ...pair('E.Bass', [122, 34], [122, 36]),
  ],
  reverbs: [[0, 0, 'Off'], [2, 0x10, 'Room'], [1, 0x10, 'Hall 1'], [1, 0x11, 'Hall 2'], [3, 0x10, 'Stage']], effects: [[0, 0, 'Off'], [0x42, 0x10, 'Chorus'], [0x48, 0x10, 'Phaser'], [0x46, 0x10, 'Tremolo'], [0x47, 0x10, 'Rotary Speaker']],
  coverage: 'Reads its Master settings as one dump and sends them back; a dump of the panel settings that you start on the unit is kept too.',
  unitSetup: [
    { name: 'F7.2 MIDI Receive Channel', value: 'All', where: 'Function F7.2', need: 'the 16 parts on their channels.', required: true },
    { name: 'F7.4 Program Change', value: 'On', where: 'Function F7.4', need: 'the voices.', required: true }, { name: 'F7.5 Control Change', value: 'On', where: 'Function F7.5', need: 'volume, pan, pedals and sends.', required: true },
  ],
  midiNotes: ['The contents of the Master settings are not described, so they are one block here.'],
});
