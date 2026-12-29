// Roland XP-30, from its owner's manual (docs/devices/roland-xp30.md): the JV-2080's sounds and the waves of three expansion boards
// with 61 keys. Its data has the JV-1010's sizes and ranges, so the editor is roland-jv-gen2.js.

import { jvGen2 } from './roland-jv-gen2.js';
import { JV1010_BLOCKS, JV1010_PERFORMANCES, SESSION_PATCHES } from './roland-jv1010-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { ARP_STYLES, ARP_MOTIFS, ARP_BEATS, TECHNO_PATCHES } from './roland-xp30-data.js';
import { place } from './roland-jv1010.js';

const NAME = 'XP-30';
// The built-in banks XP-A, XP-B and XP-C answer with the numbers of the SR-JV80-09, -02 and -11
const [SESSION, ORCHESTRAL, TECHNO] = [9, 2, 11];
const pedal = (n) => ['assign', 'output mode', 'polarity'].map((x) => `Pedal ${n} ${x}`);

const { def, _test } = jvGen2({
  name: NAME, blocks: JV1010_BLOCKS, slots: 5, card: false, direct: false, builtIn: [SESSION, ORCHESTRAL, TECHNO],
  fromDocs: true, gmLabel: 'GM', deviceIds: ['roland-jv1010', 'roland-xp30'],
  performances: JV1010_PERFORMANCES,
  identity: [0x6a, 0x00, 0x04, 0x00, 0x00, 0x01, 0x00, 0x00],
  boards: {
    [SESSION]: { ...SRJV80_BOARDS[SESSION], patches: SESSION_PATCHES, patchSource: 'list' },
    [TECHNO]: { ...SRJV80_BOARDS[TECHNO], patches: TECHNO_PATCHES, patchSource: 'list' },
  },
  boardNames: { [SESSION]: 'Session', [ORCHESTRAL]: 'Orchestral', [TECHNO]: 'Techno Collection' },
  boardRhythm: {
    [SESSION]: [...[1, 2, 3, 4, 5, 6, 7].map((n) => `SessionSet ${n}`), 'Demo Drum'],
    [ORCHESTRAL]: [],
    [TECHNO]: ['TR-909 SET', 'TR-808 SET', 'TR-606 SET', 'Techno SET', 'House SET', 'Jungle SET', 'Gabba SET', 'Indust. SET'],
  },
  partXpStored: true,
  keyboard: { styles: ARP_STYLES, motifs: ARP_MOTIFS, beats: ARP_BEATS, noPedal: ['START/STOP', 'PUNCH-IN/OUT'] },
  texts: { keySens: ['LIGHT', 'MEDIUM', 'HEAVY'] },
  systemExtra: ({ xp, C_ASSIGN, OUT_MODE }) => [
    xp('C3 assign', { options: C_ASSIGN }), xp('C3 output mode', { options: OUT_MODE }),
    xp('C4 assign', { options: C_ASSIGN }), xp('C4 output mode', { options: OUT_MODE }),
  ],
  unused: ['Tap control', 'Rx control change', 'Rx modulation', 'Rx volume', 'Rx hold-1', 'Rx pitch bend', 'Rx aftertouch', 'Rhythm edit source',
    ...pedal(2), ...pedal(3), ...pedal(4)],
  simBoards: [SESSION, ORCHESTRAL, TECHNO, 5, 0],
  translator: { id: 'roland-xp30', name: NAME, builtIn: [SESSION, ORCHESTRAL, TECHNO], arpeggio: `the ${NAME} keeps it in its system settings` },
  prefer: { place, own: ['system', 'performance'] }, // laid out as the JV-1010's: the data cannot tell the two apart
  unitSetup: [
    { name: 'COMPUTER switch', value: 'MIDI', where: `rear panel; switch the ${NAME} off first`, need: 'the MIDI connectors: everything this editor reads and sends.', required: true },
    { name: 'Rx.Exc', value: 'ON', where: 'SYSTEM, MIDI: SYS-EXC MIDI page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device#', value: '17', where: 'SYSTEM, MIDI: SYS-EXC MIDI page', need: 'every SysEx message: it must match the device ID.', required: true, more: 'Number 17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Exclusive (protect)', value: 'OFF', where: 'UTILITY, UTIL 1: PROTECT page', need: 'Store.', when: 'you store', more: 'It is ON again after each power on.' },
  ],
  coverage: `Edits the ${NAME}'s patches, performances, rhythm sets and system settings, with the keyboard, pedal and arpeggio settings. Reads and writes the patch, performance and rhythm memories. Also the built-in Session, Orchestral and Techno sounds and two expansion boards. Built from Roland's manual, not checked on an ${NAME}.`,
});

export default def;
export { _test };
