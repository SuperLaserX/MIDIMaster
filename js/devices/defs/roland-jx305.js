// Roland JX-305 (OS 1.07): the MC-505's sound format with a third wave group, a fifth preset bank and a keyboard mode in each
// pattern. Shared editor: roland-mc505-common.js; docs/devices/roland-jx305.md.
import { mc505Family } from './roland-mc505-common.js';
import { WAVES_A, WAVES_B, WAVES_C, CC_JX305 } from './roland-mc505-fw.js';
import { setup } from './roland-mc505.js';

const NAME = 'JX-305';
// it has no direct outputs: its screens show Multi-FX on or off, and OFF for the other two values of the sound format
const WORDS = { 'Delay output': { names: ['LINE', 'REV', 'LINE+REV'] }, 'Output assign': { names: ['OFF', 'ON', 'OFF (2)', 'OFF (3)', 'RHY'], help: 'Multi-FX SW on the unit' } };
const words = ({ label, options }) => { const w = WORDS[label]; return w && options ? { options: options.map(([v]) => [v, w.names[v]]), ...(w.help ? { help: w.help } : {}) } : null; };
const { def, _test } = mc505Family({
  name: NAME, id: 'roland-jx305', words, head: 143, keyboard: true, ccNames: CC_JX305,
  waves: { 1: WAVES_A, 2: WAVES_B, 3: WAVES_C }, waveLabels: { 1: 'INT-A', 2: 'INT-B', 3: 'INT-C' }, presets: 5, rhythmPresets: [['Preset A', 'P:A', 26, 0], ['Preset B', 'P:B', 6, 4]], rhythmTags: ['U:A', 'C:A'],
  patchLabel: (b, i) => `${b.short}:${'ABCDEFGHIJ'[b.at * 2 + (i >> 6)]}${((i >> 3) & 7) + 1}${(i & 7) + 1}`,
  identity: [0x0b, 0x01, 0x01, 0x00, 0x00, 0x03, 0x00, 0x00], unitSetup: setup(NAME),
  coverage: `Edits what the ${NAME} is playing: the setup with parts 1 to 7 and R, their patches, the rhythm set, the effects, the system settings, and the pattern in use with every note and knob movement. Storing is done with WRITE on the unit; songs and pattern sets are not on MIDI. From its own OS 1.07, whose message and display routines were run in an emulator, not on hardware.`,
});
export default def;
export { _test };
