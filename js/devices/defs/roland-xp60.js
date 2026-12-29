// Roland XP-60 and XP-80 (one SysEx map for both), from the MIDI implementation in their owner's manual (docs/devices/roland-xp60.md):
// keyboards with the JV-1080 / JV-2080 sound engine. The editor is roland-jv-gen2.js; the sequencer is not part of the SysEx data.

import { jvGen2 } from './roland-jv-gen2.js';
import { JV1010_PERFORMANCES } from './roland-jv1010-fw.js';
import { ARP_STYLES, ARP_MOTIFS, ARP_BEATS, XP60_BLOCKS } from './roland-xp30-data.js';
import { place } from './roland-jv1010.js';

const NAME = 'XP-60/80';
const NO_OUT = 'OUTPUT-2 (no such output)';

const { def, _test } = jvGen2({
  name: NAME, blocks: XP60_BLOCKS, slots: 4, card: false, presetKeys: ['PR-A', 'PR-B', 'PR-C', 'PR-D'], gmLabel: 'GM',
  fromDocs: true,
  performances: JV1010_PERFORMANCES,
  // identity: none. Its list of received messages has no identity request
  partXpStored: true,
  keyboard: { styles: ARP_STYLES.slice(0, 33), motifs: ARP_MOTIFS.slice(0, 34), beats: ARP_BEATS.slice(0, 61).map((x) => (x === 'REGGAE1' ? 'REGGAE' : x)) },
  texts: {
    toneOut: ['MIX', 'EFX', 'DIR', NO_OUT], partOut: ['MIX', 'EFX', 'DIR', NO_OUT, 'PATCH'], efxOut: ['MIX', 'DIR', NO_OUT],
    patchClock: ['PATCH', 'SEQUENCER'], perfClock: ['PERFORMANCE', 'SEQUENCER'], preview: ['SINGLE', 'CHORD'],
  },
  unused: ['Clock source', 'Tap control', 'Rx control change', 'Rx modulation', 'Rx volume', 'Rx hold-1', 'Rx pitch bend', 'Rx aftertouch', 'Rhythm edit source',
    'Preview mode', ...[1, 2, 3, 4].flatMap((n) => [`Preview key ${n}`, `Preview velocity ${n}`])],
  simBoards: [9, 5, 0, 0],
  translator: { id: 'roland-xp60', name: NAME, arpeggio: `the ${NAME} keeps it in its system settings` },
  prefer: { place, own: ['system', 'patch'] }, // a performance has the JV-1010's size
  unitSetup: [
    { name: 'Rx.Sys.Excl', value: 'ON', where: 'SYSTEM, MIDI: MIDI Param 1 page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM, MIDI', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Protect, System Exclusive Message', value: 'OFF', where: 'UTILITY, 5 Protect', need: 'Store.', when: 'you store', more: 'It is ON again after each power on.' },
  ],
  coverage: `Edits the patches, performances, rhythm sets and system settings of the XP-60 and XP-80, with the keyboard, pedal and arpeggio settings. Reads and writes the patch, performance and rhythm memories. Also expansion boards. Songs stay in the unit. Wave and patch names are the JV-2080's. Built from Roland's manual, not checked on a unit.`,
});

export default def;
export { _test };
