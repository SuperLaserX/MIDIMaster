// Roland XV-88: the XV editor (roland-xv.js) with this unit's ranges, banks and identity. docs/devices/roland-xv-88.md

import { xv } from './roland-xv.js';

const { def, _test } = xv({
  id: 'roland-xv-88', name: 'XV-88', model: '88',
  identity: [0x10, 0x01, 0x00, 0x00, 0x01, 0x01, 0x00, 0x00],
  presets: 7, card: true, jv80: true, samples: false, keyboard: true, userRhythm: 4,
  unitSetup: [
    { name: 'Rx Sys.Excl', value: 'ON', where: 'SYSTEM, MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM, MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'WRITE PROTECT, Internal', value: 'off', where: 'UTILITY', need: 'storing in the user memories.' },
    { name: 'WRITE PROTECT, Exclusive', value: 'off', where: 'UTILITY', need: 'storing in the user memories.' },
    { name: 'Tx Edit', value: 'ON', where: 'SYSTEM, MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits the XV-88\'s patches, performances, rhythm sets and system settings, read from and written to the unit. Every byte of its SysEx memory map has the range, first value and value texts of the unit\'s own firmware. Multi-effects 64 to 79, which the unit takes over MIDI but has no page for, are worded as on the XV-3080. Not checked on hardware.',
});

export default def;
export { _test };
