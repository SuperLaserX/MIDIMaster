// Roland MC-505 (OS 1.07). Shared editor: roland-mc505-common.js; docs/devices/roland-mc505.md.
import { mc505Family } from './roland-mc505-common.js';
import { WAVES_A, WAVES_B, CC_MC505 } from './roland-mc505-fw.js';

const NAME = 'MC-505';
/** What the family needs set on the unit itself. */
export const setup = (N) => [
  { name: 'Rx.Sys-Ex', value: 'ON', where: 'SYS, MIDI Rx SW', required: true, need: 'everything this editor reads and sends.' },
  { name: 'Rx.PG and Rx.Bank Sel', value: 'ON', where: 'SYS, MIDI Rx SW', need: 'choosing patches and rhythm sets from here.' },
  { name: 'BULK: RECEIVE', value: 'on the display', where: 'SYS, last pages', need: 'sending a pattern. Reading one works at any time.', more: `The ${N} takes a pattern on this page only.` },
  { name: 'Sync Mode', value: 'SLAVE', where: 'SYS', need: 'Start, Stop and tempo from here.' },
];
const { def, _test } = mc505Family({
  name: NAME, id: 'roland-mc505', head: 119, keyboard: false, ccNames: CC_MC505,
  waves: { 1: WAVES_A, 2: WAVES_B }, waveLabels: { 1: 'INT-A', 2: 'INT-B' }, presets: 4, rhythmPresets: [['Preset', 'P:', 26, 0]],
  patchLabel: (b, i) => `${b.short}:${'ABCD'[b.at]}${String(i + 1).padStart(3, '0')}`,
  identity: [0x0b, 0x01, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00], unitSetup: setup(NAME),
  coverage: `Edits what the ${NAME} is playing: the setup with parts 1 to 7 and R, their patches, the rhythm set, the effects, the system settings, and the pattern in use with every note and knob movement. Storing is done with WRITE on the unit; songs and pattern sets are not on MIDI. From its own OS 1.07, whose message and display routines were run in an emulator, not on hardware.`,
});
export default def;
export { _test };
