// Roland Fantom-Xa: the Fantom editor (roland-fantom.js) with the tables of its own OS 1.05. docs/devices/roland-fantom-xa.md

import { fantom } from './roland-fantom.js';
import * as fw from './roland-fantom-xa-fw.js';

const { def, _test } = fantom({
  id: 'roland-fantom-xa', name: 'Fantom-Xa', sysex: [0x00, 0x6b], fw,
  identity: [0x6b, 0x01, 0x02, 0x01, 0x04, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x6b && b[1] === 1 && b[2] === 2 && b[3] === 1,
  autoSave: true, waveBanks: ['1', '2 (not in the manual)'],
  refused: 'Its Librarian page is probably not open. On the Fantom-Xa, press MENU, choose Utility, press ENTER, then F5 (Librarian). Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: 1. System, F3 (MIDI), F3 (RX)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: 1. System, F3 (MIDI), F1 (GENERL)', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'MENU: 1. System, F1 (GENERAL), F4 (USB)', need: 'MIDI over the USB cable.', when: 'over USB', more: 'Set it before you connect the cable.' },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: 1. System, F3 (MIDI), F2 (TX)', need: 'following what you change on the unit.' },
    { name: 'Librarian', value: 'open', where: 'MENU: 2. Utility, F5 (Librarian)', need: 'Store. The unit refuses every store while this page is closed.', when: 'for Store', more: 'The panel is locked while this page is open. EXIT closes it.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The sequencer, songs and samples cannot be reached over MIDI. Checked with routines of its own OS 1.05 in an emulator, not on hardware.',
});

export default def;
export { _test };
