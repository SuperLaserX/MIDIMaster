// Roland Juno-Di: the Fantom editor (roland-fantom.js) with the tables of its own OS (1.12). docs/devices/roland-juno-di.md
//
// A JUNO-Stage with fewer memories: 128 user patches, 64 user performances and 8 user rhythm sets, no user memory for styles. It has the family number
// and the model ID of the JUNO-DS; the two bytes after them tell them apart.

import { fantom } from './roland-fantom.js';
import * as fw from './roland-juno-di-fw.js';

const A = (s) => s.split(' ').reduce((n, x) => n * 128 + parseInt(x, 16), 0);
const names = (s) => s.split('|');

/** Its display has USER, PRST and GM; the preset patches count through. */
function banks(fixed, user, S, gm, gmKits) {
  const run = (msb, list) => list.map((s, k) => { const b = fixed('', msb, 64 + k, names(s)); return { ...b, from: k * 128, label: list.length > 1 ? `PRST ${k * 128 + 1}-${k * 128 + b.count}` : 'PRST' }; });
  return {
    patch: [...user(87, 'patch'), ...run(87, S.patch), ...gm.flatMap((l, lsb) => (l ? [fixed(lsb ? `GM variation ${lsb}` : 'GM', 121, lsb, Array.from({ length: 128 }, (_, i) => l[i] ?? ''))] : []))],
    rhythm: [...user(86, 'rhythm'), ...run(86, S.rhythm), fixed('GM', 120, 0, Array.from({ length: 57 }, (_, i) => names(S.rhythmGM)[gmKits.indexOf(i + 1)] ?? ''))],
    performance: [...user(85, 'performance'), ...run(85, S.performance)],
  };
}

const { def, _test } = fantom({
  id: 'roland-juno-di', name: 'Juno-Di', sysex: [0x00, 0x00, 0x3a], fw,
  identity: [0x3a, 0x02, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x3a && b[1] === 2 && b[2] === 0,
  second: { of: 'the rhythm part', where: 'rhythm part', bank: 'Rhythm part bank', sound: 'Rhythm part sound' },
  oneStyle: true, groupPatterns: 'pad 1', groupKit: true, noChord: true, autoSave: 'alone', gmResets: true, banks,
  user: { patch: [A('30 00 00 00'), A('00 01 00 00'), 128], performance: [A('20 00 00 00'), A('00 01 00 00'), 64], rhythm: [A('40 00 00 00'), A('00 10 00 00'), 8], arp: null, chord: null, group: null, pattern: null },
  presets: { arp: 128, chord: 17, group: 24, pattern: 256 },
  waveBanks: ['INT'], sampleIds: null,
  groupNote: 'The rhythm pattern each of the six pads plays.',
  refused: 'Check the connection and the device ID. Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU button: SYSTEM', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU button: SYSTEM', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Tx Edit Data', value: 'ON', where: 'MENU button: SYSTEM', need: 'following what you change on the unit.' },
    { name: 'USB Driver', value: 'GENERIC', where: 'MENU button: SYSTEM', need: 'MIDI over the USB cable without a driver from Roland.', when: 'over USB', more: 'It counts after you switch the unit off and on. With VENDER, install Roland\'s driver first.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, rhythm groups and the system settings. The song player cannot be reached over MIDI. Checked with its own OS in an emulator, not on hardware.',
});

export default def;
export { _test };
