// Roland JUNO-G: the Fantom editor (roland-fantom.js) with the tables of its own OS (2008/12/25). docs/devices/roland-juno-g.md

import { fantom } from './roland-fantom.js';
import * as fw from './roland-juno-g-fw.js';

const { def, _test } = fantom({
  id: 'roland-juno-g', name: 'JUNO-G', sysex: [0x00, 0x00, 0x15], fw,
  identity: [0x15, 0x02, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x15 && b[1] === 2, // its manual prints the Fantom-Xa's reply
  second: { of: 'the rhythm part', where: 'rhythm part', bank: 'Rhythm part bank', sound: 'Rhythm part sound' },
  waveBanks: ['1', '2 (not in the manual)'],
  groupNote: 'The rhythm pattern each function button (F1 PAD 1 to F6 PAD 6) plays.',
  refused: 'Exclusive Protect is probably on, because the unit did not go to PC mode. If its display shows a message, close it. Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: 2. System, F3 (MIDI), F3 (RX)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: 2. System, F3 (MIDI), F1 (GENERL)', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'MODE [USB], F2 (MIDI)', need: 'MIDI over the USB cable. The MIDI IN connector then receives nothing.', when: 'over USB', more: 'Set it before you connect the cable.' },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: 2. System, F3 (MIDI), F2 (TX)', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The song recorder and the samples cannot be reached over MIDI. Checked with routines of its own OS in an emulator, not on hardware.',
});

export default def;
export { _test };
