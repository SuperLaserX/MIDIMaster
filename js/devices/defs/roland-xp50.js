// Roland XP-50, from the MIDI implementation in its owner's manual (docs/devices/roland-xp50.md): the data of the XP-60 without the
// arpeggiator and the pedals 3 and 4. The editor is roland-jv-gen2.js; the sequencer is not part of the SysEx data.

import { jvGen2 } from './roland-jv-gen2.js';
import { JV1010_PERFORMANCES } from './roland-jv1010-fw.js';
import { XP60_BLOCKS } from './roland-xp30-data.js';
import { place } from './roland-jv1010.js';

const NAME = 'XP-50', NOT = '(not used)';
const upTo = (block, size, max) => ({ size, ranges: block.ranges.slice(0, size).map(([def, min, m], i) => [Math.min(def, max[i] ?? m), min, max[i] ?? m]) });
export const XP50_BLOCKS = {
  ...XP60_BLOCKS,
  system: upTo(XP60_BLOCKS.system, 0x52, { 0x31: 102, 0x34: 102 }), // ends after the bank select groups
  patchTone: upTo(XP60_BLOCKS.patchTone, XP60_BLOCKS.patchTone.size, { 9: 6 }), // no TEMPO-SYNC
};

const { def, _test } = jvGen2({
  name: NAME, blocks: XP50_BLOCKS, slots: 4, card: false, presetKeys: ['PR-A', 'PR-B', 'PR-C', 'PR-D'], gmLabel: 'PR-D (GM)',
  fromDocs: true,
  performances: JV1010_PERFORMANCES,
  // identity: none. Its list of received messages has no identity request
  partXpStored: true,
  keyboard: { styles: [], motifs: [], beats: [], pedalMax: 102 },
  texts: {
    toneOut: ['MIX', 'EFX', `OUTPUT-1 ${NOT}`, `OUTPUT-2 ${NOT}`], partOut: ['MIX', 'EFX', `OUTPUT-1 ${NOT}`, `OUTPUT-2 ${NOT}`, 'PATCH'], efxOut: ['MIX', `OUTPUT-1 ${NOT}`, `OUTPUT-2 ${NOT}`],
    patchClock: ['PATCH', 'SEQUENCER'], perfClock: ['PERFORMANCE', 'SEQUENCER'], preview: ['SINGLE', 'CHORD'],
    delayMode: ['NORMAL', 'HOLD', 'PLAYMATE', 'CLOCK-SYNC', `TAP-SYNC ${NOT}`, 'KEY-OFF-N', 'KEY-OFF-D'], extSync: ['OFF', 'CLOCK', `TAP ${NOT}`],
  },
  unused: ['Clock source', 'Tap control', 'Rx control change', 'Rx modulation', 'Rx volume', 'Rx hold-1', 'Rx pitch bend', 'Rx aftertouch', 'Rhythm edit source',
    'Preview mode', ...[1, 2, 3, 4].flatMap((n) => [`Preview key ${n}`, `Preview velocity ${n}`])],
  simBoards: [9, 5, 0, 0],
  translator: { id: 'roland-xp50', name: NAME, arpeggio: `the ${NAME} has no arpeggiator` },
  prefer: { place, own: ['system', 'patch'] }, // a performance has the JV-1010's size; a patch the XP-60's
  unitSetup: [
    { name: 'Rx.Exc', value: 'ON', where: 'SYSTEM, MIDI: SYS-EXC MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Unit#', value: '17', where: 'SYSTEM, MIDI: SYS-EXC MIDI', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Exclusive', value: 'OFF', where: 'DISK/UTILITY, UTIL, PROTECT', need: 'Store.', when: 'you store' },
  ],
  coverage: `Edits the patches, performances, rhythm sets and system settings of the ${NAME}, with the keyboard, pedal and transmit settings. Reads and writes the patch, performance and rhythm memories. Also expansion boards. Songs stay in the unit. Built from Roland's manual, not checked on a unit.`,
});

export default def;
export { _test };
