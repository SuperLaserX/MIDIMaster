// The sequencer memory of the Ensoniq TS-10 and TS-12, as their OS keeps and dumps it (docs/devices/ensoniq-ts10.md,
// "Sequencer"): read from sequences recorded in the emulated unit. The format is in ensoniq-places.js; here E00h bytes come before
// it and the tail has 38. A header's own part: 280-290 as 63-65 of a preset, 292-331 the effect, 332 the length of its data.
import { sequencer, setL } from './ensoniq-places.js';
import { controlName as sqControl } from './ensoniq-sq-sequences.js';

export * from './ensoniq-places.js';
export const HEADER_EFFECT = 292;
export const { HEADER, splitMemory, joinMemory, memorySize, placeSize, placeBytes, splitPlace } = sequencer({
  FRONT: 0xe00, HEADER: 338, TAIL: 38, marks: [0xffffaeb6, 0xffffaeba], setLength(h, n) { setL(h, 332, n); h[336] = 0; h[337] = 255; },
});

const CONTROLS = { 0xb2: 'Patch select', 0xb3: 'Foot', 0xb4: 'Volume pedal', 0xb5: 'Sustain', 0xb6: 'Sostenuto', 0xb8: 'XCtrl', 0xb9: 'Timbre', 0xba: 'Brightness', 0xbb: 'Release', 0xbc: 'Attack', 0xbd: 'Rate', 0xbe: 'Pressure', 0xc0: 'Pan' };
/** The controllers the unit sends for them when it plays. */
export const CONTROL_CC = { 0xb1: 1, 0xb2: 70, 0xb3: 4, 0xb4: 7, 0xb5: 64, 0xb6: 66, 0xb9: 71, 0xba: 74, 0xbb: 72, 0xbc: 73, 0xbd: 75, 0xc0: 10 };
export const controlName = (type) => CONTROLS[type] ?? sqControl(type);
export const PRESSURE = 0xbe;
