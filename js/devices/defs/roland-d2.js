// Roland D2 (2001), from the MIDI implementation in its owner's manual (docs/devices/roland-d2.md): the MC-307's addresses, sizes and reserved bytes,
// with waves A and B only and five preset banks.
import { mc505Family } from './roland-mc505-common.js';
import { EFX, WAVES_A, WAVES_B, CC_JX305 } from './roland-mc505-fw.js';
import { PATCHES, RHYTHMS } from './roland-mc307-names.js';
import { RESERVED, tableOf } from './roland-mc307.js';
import { PRESET_E, RHYTHMS_B } from './roland-d2-names.js';
import { named } from '../../core/model/memmap.js';

const NAME = 'D2', NOTE_SWITCH = 0x36;
const reserved = (b, i) => (RESERVED[tableOf(b)] ?? []).some(([a, z]) => i >= a && i <= z);
const EFX_NAMES = [...EFX.map((x) => (x.name === 'TETRA-CHORS' ? 'TETRA CHORUS' : x.name)), 'ISOLATOR'];
const words = (row, b, i) => {
  const table = tableOf(b);
  if (row.label === 'EFX type') return { options: named(EFX_NAMES), max: 24, help: 'MFX Type on the unit. A new type starts with its own first values.' };
  if (row.label === 'Delay output') return { options: named(['LINE', 'REV', 'LINE+REV']) };
  // the manual gives a key of a rhythm set 2 and 3 for OFF and ON, a part 0 and 1
  if (row.label === 'Output assign') return { options: named(table === 'part' ? ['OFF', 'ON', '2 (reserved)', '3 (reserved)', 'RHY'] : ['0 (not in the manual)', '1 (not in the manual)', 'OFF', 'ON']), help: 'MFX Switch on the unit' };
  if (table === 'system' && i >= 0x28 && i <= 0x29) return { group: 'MIDI send' };
  if (row.label === 'Source key') return { max: 120 };
  if (table === 'patch' && i === 0x32) return { max: 48 };
  return null;
};
const where = 'SYSTEM several times to the MIDI reception settings, then ENTER';
const { def, _test } = mc505Family({
  name: NAME, id: 'roland-d2', head: 0, keyboard: false, ccNames: CC_JX305, words, reserved, pattern: false, scaleR: false, setupOnly: true, fixedChannels: true, score: 0.7,
  waves: { 1: WAVES_A, 2: WAVES_B }, waveLabels: { 1: 'A', 2: 'B' }, presets: 5, presetMsb: 84, lastPreset: 88, card: false,
  rhythmPresets: [['Preset A', 'P:A', 26, 0], ['Preset B', 'P:B', 4, 4]], rhythmTags: ['U:'], patchNames: [...PATCHES.slice(0, 4), PRESET_E], rhythmNames: [RHYTHMS[0], RHYTHMS_B],
  patchLabel: (b, i) => `${b.short}:${b.short === 'P' ? 'ABCDE'[b.at] : ''}${String(b.short === 'P' ? i + 1 : 128 * b.at + i + 1).padStart(3, '0')}`,
  identity: [0x0b, 0x01, 0x03, 0x00, 0x00, 0x03, 0x00, 0x00],
  unitSetup: [
    { name: 'RX SYSEX', value: 'ON', where, required: true, need: 'everything this editor reads and sends.' },
    { name: 'DEVICE ID', value: '17', where, required: true, need: 'every message: it must match the device ID.', more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
  ],
  coverage: `Edits what the ${NAME} is playing: the setup with its effects and parts 1 to 7 and R, their patches, the rhythm set and system settings. To store, press WRITE on the unit. Not covered: patterns, songs and pattern sets. Built from the owner's manual and not checked on a unit.`,
});
/** A rhythm set from another unit of the family has 0 and 1 for the effect switch of its keys. */
const rhythm = def.objects.find((o) => o.key === 'rhythm'), switches = _test.rhythmBuilt.parts.slice(1).map((x) => x.offset + NOTE_SWITCH), fit = (d) => { for (const i of switches) if (d[i] < 2) d[i] += 2; return d; };
const { init, fromCommon } = rhythm; rhythm.init = (...a) => fit(init(...a)); if (fromCommon) rhythm.fromCommon = (...a) => { const r = fromCommon(...a); if (r?.data) fit(r.data); return r; };
def.fromDocs = true;
def.midiNotes = [
  'Parts 1 to 7 play on channels 1 to 7 and part R on 10. These channels cannot be changed.',
  'Changes made here reach what is being played. The unit has no message that stores: use WRITE on it.',
  'Patterns and all data can be saved from its panel: SYSTEM, MIDI transmission settings, TX BULK.',
];
export default def;
export { _test };
