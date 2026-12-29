// TC Electronic G-Major (OS 1.27), a guitar effects processor; see docs/devices/tcelectronic-gmajor.md. The G-Major 2 shares the modules:
// tcelectronic-gmajor-common.js (messages, memory, simulator), -preset.js (controls, translator), -device.js (page, stores). -data.js is the OS's own list of the values.
import { BLOCKS, TEXTS } from './tcelectronic-gmajor-data.js';
import { CHO, COM, DLY, FLT, NG, PIT, REV, gmajorModel } from './tcelectronic-gmajor-common.js';
import { gmajorPreset } from './tcelectronic-gmajor-preset.js';
import { gmajorDevice } from './tcelectronic-gmajor-device.js';

const MODEL = 0x48, UNIT = 'G-Major';
export const X = gmajorModel({
  MODEL, VERSION: [0, 0, 0, 0, 0, 1, 0x0b], FLAGS: 3 << 11, BLOCKS, ALGORITHMS: [0, 6, 4, 5, 3, 4, 0],
  INIT: [
    { 0: -20, 1: 9, 2: 9, 3: 16 }, { 2: 5, 3: 1, 4: 100, 5: 50, 6: 50, 8: 50, 11: 45, 13: 50 }, { 1: 9, 2: -9, 5: 20, 6: 22, 12: 50 }, { 1: 104, 2: 40, 4: 57, 6: 57, 7: 100, 10: 50 },
    { 1: 400, 2: 300, 4: 100, 5: 30, 6: 30, 7: 53, 8: 14, 9: 0, 10: -30, 11: 12, 12: 15, 13: 30 }, { 1: 20, 2: 20, 3: 1, 4: 4, 5: 2, 7: 2, 12: 25 }, { 1: -60, 2: 40, 3: 100, 5: 70, 7: 10, 8: 126, 10: 10, 11: 184, 13: 10 },
  ],
  DEMO: [['Clean Comp', [COM, REV]], ['Soft Chorus', [CHO, REV], [CHO, 1]], ['Two Delays', [DLY], [DLY, 2]], ['Slow Phaser', [FLT, DLY], [FLT, 2]], ['Fifth Above', [PIT, DLY], [PIT, 3]], ['Trembling', [FLT, REV], [FLT, 4]], ['Jet Flanger', [CHO, DLY], [CHO, 2]], ['Ducked Echo', [DLY, REV], [DLY, 1]], ['Big Plate', [REV], [REV, 3]], ['Gate and EQ', [NG]]],
});
export const P = gmajorPreset(X, {
  BLOCKS, TEXTS, FAMILY: 'tcelectronic-gmajor', UNIT_NAME: UNIT,
  NAMES: [[], ['Auto resonance', 'Resonance filter', 'Vintage phaser', 'Smooth phaser', 'Tremolo', 'Panner'], ['Detune', 'Whammy', 'Octaver', 'Pitch shifter'], ['Classic chorus', 'Advanced chorus', 'Classic flanger', 'Advanced flanger', 'Vibrato'], ['Ping pong', 'Dynamic', 'Dual'], ['Spring', 'Hall', 'Room', 'Plate'], []],
  ROUTING: ['Serial', 'Semi-parallel', 'Parallel'], ROUTING_HELP: 'Serial: all effects one after the other. Semi-parallel: delay and reverb side by side. Parallel: pitch, chorus, delay and reverb side by side. With RoutingLck on, the unit keeps its own routing',
});
export const { M, def } = gmajorDevice(X, P, { UNIT, OS: '1.27', MODEL });
export default def;
