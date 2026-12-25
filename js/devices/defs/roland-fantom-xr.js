// Roland Fantom-XR: the Fantom editor (roland-fantom.js) with the tables of its own OS 2.02. docs/devices/roland-fantom-xr.md

import { fantom } from './roland-fantom.js';
import * as fw from './roland-fantom-xr-fw.js';

const { def, _test } = fantom({
  id: 'roland-fantom-xr', name: 'Fantom-XR', sysex: [0x00, 0x6b], fw, samples: true,
  identity: [0x6b, 0x01, 0x01, 0x01, 0x03, 0x00, 0x00, 0x01], answers: (b) => b[0] === 0x6b && b[1] === 1 && b[2] <= 1 && b[3] === 1 && b[4] === 3,
  second: null,
  groupNote: 'Each note starts or stops a rhythm pattern. The panel shows 12 of these 16 notes (C to B).',
  refused: 'Exclusive Protect is probably on, because the unit did not go to PC mode. On the Fantom-XR, press MENU, choose Librarian and press ENTER. Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: System, MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: System, MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'MENU: System, USB', need: 'MIDI over the USB cable.', when: 'over USB', more: 'Set it before you connect the cable.' },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: System, MIDI', need: 'following what you change on the unit.' },
    { name: 'Librarian', value: 'open', where: 'MENU: Librarian, ENTER', need: 'Store, only if the unit refuses it.', more: 'The unit keeps its user memories closed (Exclusive Protect) while this page is not open. The editor opens them itself when you store.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The Samples page changes and processes samples and saves them as WAV files, with functions that are not in the manual. Checked with routines of its own OS 2.02 in an emulator, not on hardware.',
});

export default def;
export { _test };
