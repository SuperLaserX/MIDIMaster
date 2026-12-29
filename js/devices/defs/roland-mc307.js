// Roland MC-307, from the MIDI implementation in its owner's manual (docs/devices/roland-mc307.md): the MC-505's addresses and sizes. What
// the manual lists as "Reserved" is hidden here (the unit ignores it): effects of a patch, output assigns, channels of the parts.
import { mc505Family } from './roland-mc505-common.js';
import { EFX, WAVES_A, WAVES_B, CC_JX305 } from './roland-mc505-fw.js';
import { WAVES_C307, PATCHES, RHYTHMS } from './roland-mc307-names.js';
import { named } from '../../core/model/memmap.js';

const NAME = 'MC-307';
/** Bytes the manual lists as Reserved: [first, last] in each block. */
export const RESERVED = {
  system: [[0, 5], [0x0c, 0x13], [0x16, 0x27], [0x2a, 0x61]], setup: [[0, 0x0c], [0x1a, 0x1b], [0x1e, 0x21], [0x2c, 0x2f], [0x37, 0x38], [0x3a, 0x43]],
  part: [[1, 1], [0x0b, 0x0b], [0x0e, 0x19]], patch: [[0x0c, 0x30], [0x3a, 0x3f], [0x41, 0x41], [0x48, 0x49]], tone: [[9, 0x0a], [0x10, 0x14], [0x7d, 0x80]],
  note: [[9, 0x0b], [0x37, 0x37]],
};
/** The block of the shared editor -> the table of the manual (the setup and the patch both have a block 'c'). */
export const tableOf = (b) => (b.key === 's' ? 'system' : b.key === 'c' ? (b.ranges.length === 68 ? 'setup' : 'patch') : /^p\d/.test(b.key) ? 'part' : /^t\d/.test(b.key) ? 'tone' : /^k\d/.test(b.key) ? 'note' : null);
const reserved = (b, i) => (RESERVED[tableOf(b)] ?? []).some(([a, z]) => i >= a && i <= z);

const EFX_NAMES = [...EFX.map((x) => (x.name === 'TETRA-CHORS' ? 'TETRA-CHORUS' : x.name)), 'ISOLATOR'];
const words = (row, b, i) => {
  if (row.label === 'EFX type') return { options: named(EFX_NAMES), max: 24, help: 'A new type starts with its own first values.' };
  if (row.label === 'Delay output') return { options: named(['LINE', 'REV', 'LINE+REV']) };
  if (row.label === 'Output assign') return { options: named(tableOf(b) === 'part' ? ['OFF', 'ON', '2 (reserved)', '3 (reserved)', 'RHY'] : ['OFF', 'ON', '2 (reserved)', '3 (reserved)']), help: 'M-FX Switch on the unit' };
  if (tableOf(b) === 'system' && i >= 0x28 && i <= 0x29) return { group: 'MIDI send' };
  if (row.label === 'Source key') return { max: 120 };
  if (tableOf(b) === 'patch' && i === 0x32) return { max: 48 };
  return null;
};
const where = 'SYSTEM, F1 (SYS), CURSOR up, F4 (MIDI), F2 (TXRX)';
const { def, _test } = mc505Family({
  name: NAME, id: 'roland-mc307', head: 0, keyboard: false, ccNames: CC_JX305, words, reserved, pattern: false, scaleR: false, setupOnly: true, fixedChannels: true, score: 0.8,
  waves: { 1: WAVES_A, 2: WAVES_B, 3: WAVES_C307 }, waveLabels: { 1: 'A', 2: 'B', 3: 'C' }, presets: 7, presetMsb: 83, lastPreset: 32, card: false,
  rhythmPresets: [['Preset A', 'P:A', 26, 0], ['Preset B', 'P:B', 14, 4]], rhythmTags: ['U:A'], patchNames: PATCHES, rhythmNames: RHYTHMS,
  patchLabel: (b, i) => `${b.short}:${'ABCDEFG'[b.at]}${String(i + 1).padStart(3, '0')}`,
  identity: [0x0b, 0x01, 0x01, 0x00, 0x00, 0x03, 0x00, 0x00],
  unitSetup: [
    { name: 'RX.SYSEX', value: 'ON', where, required: true, need: 'everything this editor reads and sends.' },
    { name: 'DEVICE ID', value: '17', where: 'SYSTEM, F1 (SYS), CURSOR up, F4 (MIDI), F1 (CMN)', required: true, need: 'every message: it must match the device ID.', more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'RX.PROG CHANGE and RX.BANK SELECT', value: 'ON', where, need: 'selecting patches and rhythm sets from here.' },
  ],
  coverage: `Edits what the ${NAME} is playing: the setup with its effects and parts 1 to 7 and R, their patches, the rhythm set and system settings. To store, press WRITE on the unit. Not covered: patterns, songs and pattern sets. Built from the owner's manual and not checked on a unit.`,
});
def.fromDocs = true;
def.midiNotes = [
  'Parts 1 to 7 play on channels 1 to 7 and part R on 10. These channels cannot be changed.',
  'Changes made here reach what is being played. The unit has no message that stores: use WRITE on it.',
];
export default def;
export { _test };
