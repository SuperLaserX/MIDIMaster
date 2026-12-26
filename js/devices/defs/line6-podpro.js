// Line 6 POD Pro (OS 1.2): the same programs and messages as the POD, and one more level; see docs/devices/line6-pod.md.
import { makeGuitar } from './line6-pod.js';

export const M = makeGuitar({
  id: 'line6-podpro', unit: 'POD Pro', pro: true, identity: [0, 0, 0, 4, 0x30, 0x31, 0x32, 0x30],
  coverage: 'Edits every setting of a program: amp, tone, cabinet, gate, effect, delay, reverb, wah and volume pedal. A change plays at once. Reads, stores and loads the 36 programs, and follows changes on the panel. OS 1.2. The names of the effects and cabinets are not in the OS: some may differ from the unit\'s papers. Checked with the unit\'s own OS in an emulator, not on hardware.',
});
export default M.def;
