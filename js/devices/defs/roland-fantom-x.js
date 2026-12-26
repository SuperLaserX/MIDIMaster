// Roland Fantom-X6, X7 and X8: the Fantom editor (roland-fantom.js) with the tables of their OS 2.10. docs/devices/roland-fantom-x.md

import { fantom } from './roland-fantom.js';
import * as fw from './roland-fantom-fw.js';

const { def, _test } = fantom({
  id: 'roland-fantom-x', name: 'Fantom-X', sysex: [0x00, 0x6b], fw, samples: true,
  identity: [0x6b, 0x01, 0x01, 0x01, 0x00, 0x03, 0x00, 0x01], answers: (b) => b[0] === 0x6b && b[1] === 1 && b[2] <= 1 && b[3] === 1 && b[4] <= 2, // the last: X6, X7, X8
  groupKit: true, refused: 'Exclusive Protect is probably on. On the Fantom-X, press MENU, choose Utility and press F4 (Librarian). Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: System, MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: System, MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'MENU: System, USB', need: 'MIDI over the USB cable.', when: 'over USB', more: 'Set it before you connect the cable.' },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: System, MIDI', need: 'following what you change on the unit.' },
    { name: 'Librarian', value: 'open', where: 'MENU: Utility, F4 (Librarian)', need: 'Store, only if the unit refuses it.', more: 'The unit keeps its user memories closed (Exclusive Protect) while this page is not open. The editor opens them itself when you store.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The Samples page changes and processes samples and saves them as WAV files, with functions that are not in the manual. The sequencer and songs cannot be reached over MIDI. Checked with routines of its own OS 2.10 in an emulator, not on hardware.',
});

export default def;
export { _test };
