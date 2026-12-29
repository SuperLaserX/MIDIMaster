// TC Electronic G-Major 2 (OS 1.02), a guitar effects processor: the G-Major with more algorithms and another model byte; see docs/devices/tcelectronic-gmajor2.md.
// Shared modules: tcelectronic-gmajor-common.js (messages, memory, simulator), -preset.js (controls, translator), -device.js (page, stores).
import { BLOCKS, TEXTS } from './tcelectronic-gmajor2-data.js';
import { CHO, COM, DLY, FLT, NG, PIT, REV, gmajorModel } from './tcelectronic-gmajor-common.js';
import { gmajorPreset } from './tcelectronic-gmajor-preset.js';
import { gmajorDevice } from './tcelectronic-gmajor-device.js';

const MODEL = 0x66, UNIT = 'G-Major 2';
export const X = gmajorModel({
  MODEL, VERSION: [1, 0, 2], BROADCAST: true, FLAGS: 0, BLOCKS, ALGORITHMS: [0, 7, 5, 13, 4, 4, 0],
  INIT: [
    { 0: -20, 1: 9, 2: 9, 3: 16 }, { 0: 1, 1: 0, 2: 5, 3: 1, 4: 100, 5: 50, 6: 0, 8: 50, 9: 0, 11: 45, 12: 0, 13: 50 }, { 1: 9, 2: -9, 5: 20, 6: 22, 7: 0, 8: 0, 12: 50 }, { 1: 104, 3: 40, 5: 57, 6: 0, 7: 57, 8: 100, 13: 50 },
    { 1: 400, 2: 300, 4: 100, 5: 30, 6: 30, 7: 53, 8: 14, 9: 0, 10: -30, 11: 12, 12: 15, 13: 30 }, { 1: 20, 2: 20, 3: 1, 4: 4, 5: 2, 7: 2, 12: 25 }, { 1: -60, 2: 40, 3: 100, 5: 70, 7: 10, 8: 126, 10: 10, 11: 184, 13: 10 },
  ],
  DEMO: [['Clean Comp', [COM, REV]], ['Soft Chorus', [CHO, REV], [CHO, 1]], ['Two Delays', [DLY], [DLY, 2]], ['Slow Phaser', [CHO, DLY], [CHO, 10]], ['Fifth Above', [PIT, DLY], [PIT, 3]], ['Trembling', [FLT, REV], [FLT, 5]], ['Jet Flanger', [CHO, DLY], [CHO, 6]], ['Ducked Echo', [DLY, REV], [DLY, 1]], ['Big Plate', [REV], [REV, 3]], ['Gate and EQ', [NG]]],
});
export const P = gmajorPreset(X, {
  BLOCKS, TEXTS, FAMILY: 'tcelectronic-gmajor2', UNIT_NAME: UNIT,
  NAMES: [
    [], ['Wah wah', 'Touch wah', 'Auto wah', 'Resonance filter', 'Touch resonance', 'Tremolo', 'Panner'], ['Detune', 'Whammy', 'Octaver', 'Pitch shifter', 'Diatonic shifter'],
    ['Classic chorus', 'Advanced chorus', 'Classic flanger', 'Advanced flanger', 'Tri chorus, normal', 'Tri chorus, asymmetric', 'Through-zero flanger, negative', 'Through-zero flanger, positive', 'Vibrato', 'Vintage phaser', 'Smooth phaser', 'Vintage univibe', 'Modern univibe'],
    ['Ping pong', 'Dynamic', 'Dual', 'Reverse'], ['Spring', 'Hall', 'Room', 'Plate'], [],
  ],
  LONG: { speedused: ['Speed 1', 'Speed 2'], scale: ['Ionian (major)', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian (minor)', 'Locrian', 'Minor pentatonic', 'Major pentatonic', 'Blues', 'Diminished, half-whole', 'Diminished, whole-half', 'Whole tone', 'Melodic minor', 'Harmonic minor', 'Super Locrian', 'Lydian flat 7', 'Phrygian major'] },
  ROUTING: ['Serial', 'Semi-parallel', 'Parallel', 'Serial 2'], ROUTING_HELP: 'The order of the effects. With RoutingLck on, the unit keeps its own routing',
});
export const { M, def } = gmajorDevice(X, P, {
  UNIT, OS: '1.02', MODEL, BROADCAST: true,
  NOTES: ['The unit sends type 32 (204, no name) when another preset plays and type 33 with the number when it stored one. The unit also takes messages to ID 127. Type 47 asks for a name, but the answer is right for some presets only: the editor reads whole presets.'],
});
export default def;
