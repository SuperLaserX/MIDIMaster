// Roland XV-5050: the XV editor (roland-xv.js) with this unit's ranges, banks and identity. docs/devices/roland-xv-5050.md

import { xv } from './roland-xv.js';

const { def, _test } = xv({
  id: 'roland-xv-5050', name: 'XV-5050', model: '5050',
  identity: [0x10, 0x01, 0x02, 0x02, 0x03, 0x00, 0x00, 0x00],
  presets: 8, card: false, jv80: false, samples: false, keyboard: false, eq: true, userRhythm: 8,
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI&USB', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI&USB', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Exclusive (write protect)', value: 'off', where: 'WRITE PROTECT', need: 'storing in the user memories.' },
    { name: 'Tx Edit Data', value: 'ON', where: 'SYSTEM: MIDI&USB', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the XV-5050\'s patches, performances, rhythm sets and system settings, read from and written to the unit. Every byte of its SysEx memory map has the range, first value and text of the unit\'s own firmware. Not checked on hardware.',
});

export default def;
export { _test };
