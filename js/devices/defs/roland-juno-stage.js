// Roland JUNO-STAGE: the Fantom editor (roland-fantom.js) with the tables of its own OS (1.05). docs/devices/roland-juno-stage.md
//
// The memories of the JUNO-G (and its two SRX boards), but it takes a write to a user memory at any time and saves it by itself, as the JUNO-DS.

import { fantom } from './roland-fantom.js';
import { srxLabel, SRX_TITLES } from './roland-xv-map.js';
import { ROWS as FX_ROWS } from './roland-fantom-fw.js';
import * as tables from './roland-juno-stage-fw.js';

const { ROWS } = tables;
/** Its performance has the Voice Reserve bytes of the Fantom-X (MIDI Implementation, Performance Common 00 10 - 00 1F); the generated file calls them reserved. */
const fw = { ...tables, ROWS: { ...ROWS, perform: ROWS.perform.map((r, i) => (/^Voice Reserve/.test(FX_ROWS.perform[i][0]) ? FX_ROWS.perform[i] : r)) } };

const names = (s) => s.split('|');

/** Its display has USER, PRST and GM; the preset patches count through (1 to 1027). */
function banks(fixed, user, S, gm, gmKits, srx) {
  const run = (msb, list) => list.map((s, k) => { const b = fixed('', msb, 64 + k, names(s)); return { ...b, from: k * 128, label: list.length > 1 ? `PRST ${k * 128 + 1}-${k * 128 + b.count}` : 'PRST' }; });
  return {
    patch: [...user(87, 'patch'), ...run(87, S.patch), ...gm.flatMap((l, lsb) => (l ? [fixed(lsb ? `GM variation ${lsb}` : 'GM', 121, lsb, Array.from({ length: 128 }, (_, i) => l[i] ?? ''))] : [])), ...srx(93)],
    rhythm: [...user(86, 'rhythm'), ...run(86, S.rhythm), fixed('GM', 120, 0, Array.from({ length: 57 }, (_, i) => names(S.rhythmGM)[gmKits.indexOf(i + 1)] ?? '')), ...srx(92)],
    performance: [...user(85, 'performance'), ...run(85, S.performance)],
  };
}

const { def, _test } = fantom({
  id: 'roland-juno-stage', name: 'JUNO-STAGE', sysex: [0x00, 0x00, 0x25], fw,
  identity: [0x25, 0x02, 0x00, 0x01, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x25 && b[1] === 2,
  second: { of: 'the rhythm part', where: 'rhythm part', bank: 'Rhythm part bank', sound: 'Rhythm part sound' },
  autoSave: 'alone', gmResets: true, groupPatterns: 'pad 1', groupKit: true, banks,
  waveBanks: ['INT'], sampleIds: null, waveIds: { 1: [...Object.keys(SRX_TITLES).map((k) => [Number(k), srxLabel(k)]), [47, '88 Stage Grand (built in)']] },
  groupNote: 'The rhythm pattern each function button (F1 PAD 1 to F6 PAD 6) plays.',
  refused: 'Check the connection and the device ID. Then store again.',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'System menu: [4] MIDI/SYNC, [4] RX', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'System menu: [4] MIDI/SYNC, [2] GENERL', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: 'System menu: [4] MIDI/SYNC, [3] TX', need: 'following what you change on the unit.' },
    { name: 'USB Driver', value: 'GENERIC', where: 'System menu: [2] GENERAL, [2] COMMON', need: 'MIDI over the USB cable without a driver from Roland.', when: 'over USB', more: 'Save the system settings, then switch the unit off and on. With VENDER, install Roland\'s driver first.' },
  ],
  coverage: 'Edits patches, performances, rhythm sets, arpeggios, rhythm patterns, chords, rhythm groups and the system settings. The song player cannot be reached over MIDI. Checked with its own OS in an emulator, not on hardware.',
});

export default def;
export { _test };
