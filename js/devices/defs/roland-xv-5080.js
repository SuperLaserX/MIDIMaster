// Roland XV-5080: the XV editor (roland-xv.js) with this unit's ranges, banks and identity. docs/devices/roland-xv-5080.md

import { xv } from './roland-xv.js';

const { def, _test } = xv({
  id: 'roland-xv-5080', name: 'XV-5080', model: '5080',
  identity: [0x10, 0x01, 0x01, 0x01, 0x02, 0x00, 0x00, 0x00],
  presets: 7, card: true, jv80: true, samples: true, keyboard: false, eq: true, userRhythm: 4,
  unitSetup: [
    { name: 'System Exclusive: Receive Sw', value: 'ON', where: 'SYSTEM MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Internal Write Protect', value: 'OFF', where: 'UTILITY Protect', need: 'storing in the user memories.' },
    { name: 'System Exclusive Protect', value: 'OFF', where: 'UTILITY Protect', need: 'storing in the user memories.' },
    { name: 'MIDI Tx: EditData', value: 'ON', where: 'SYSTEM MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the XV-5080\'s patches, performances, rhythm sets and system settings, read from and written to the unit. Every byte of its SysEx memory map has the range, first value and value texts of the unit\'s own firmware. Not checked on hardware.',
});

export default def;
export { _test };
