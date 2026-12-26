// Roland Fantom-S and Fantom-S88: the Fantom editor (roland-fantom.js) with the tables of their OS 1.09. docs/devices/roland-fantom-s.md

import { fantom } from './roland-fantom.js';
import * as fw from './roland-fantom-s-fw.js';

const { def, _test } = fantom({
  id: 'roland-fantom-s', name: 'Fantom-S', sysex: [0x00, 0x6b], fw,
  identity: [0x6b, 0x01, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x6b && b[1] === 1 && b[2] <= 1 && b[3] === 0, // b[2]: 1 = S88
  autoSave: true, waveBanks: ['1'], presetNotes: { F: 'S88 only' },
  groupKit: true, refused: 'Its Librarian page is probably not open. On the Fantom-S, press MENU, choose Librarian and press ENTER. Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: System, MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: System, MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: System, MIDI', need: 'following what you change on the unit.' },
    { name: 'Librarian', value: 'open', where: 'MENU: Librarian, ENTER', need: 'Store. The unit refuses every store while this page is closed.', when: 'for Store', more: 'The panel is locked while this page is open. EXIT closes it.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The sequencer, songs and samples cannot be reached over MIDI. Checked with routines of its own OS 1.09 in an emulator, not on hardware.',
});

export default def;
export { _test };
