// Roland JUNO-DS (61, 76, 88): the Fantom editor (roland-fantom.js) with the tables of its own OS (2.11). docs/devices/roland-juno-ds.md
//
// What is its own: 256 user patches, 256 user performances and 8 drum kits, 20 vocal effects (vocoder and auto pitch), no user memory for
// arpeggios and rhythm patterns, two sound banks more (DS). It takes a write to a user memory at any time and saves it by itself.

import { fantom } from './roland-fantom.js';
import * as fw from './roland-juno-ds-fw.js';

const A = (s) => s.split(' ').reduce((n, x) => n * 128 + parseInt(x, 16), 0);
const names = (s) => s.split('|');

/** Its bank buttons: DS, PRST, GM, USER. The unit numbers its user memories from 501. A bank of an expansion loaded into the unit shows with its bank numbers. */
function banks(fixed, user, S, gm, gmKits) {
  const own = (msb, kind) => user(msb, kind).map((b) => ({ ...b, plus: 500, label: kind === 'rhythm' ? 'USER' : `USER ${501 + b.from}-${500 + b.from + b.count}` }));
  const run = (label, msb, lsb, list) => list.map((s, k) => { const b = fixed('', msb, lsb + k, names(s)); return { ...b, from: k * 128, label: list.length > 1 ? `${label} ${k * 128 + 1}-${k * 128 + b.count}` : label }; });
  return {
    patch: [...own(87, 'patch'), ...run('DS', 87, 73, S.patch.slice(9)), ...run('PRST', 87, 64, S.patch.slice(0, 9)),
      ...gm.flatMap((l, lsb) => (l ? [fixed(lsb ? `GM variation ${lsb}` : 'GM', 121, lsb, Array.from({ length: 128 }, (_, i) => l[i] ?? ''))] : []))],
    rhythm: [...own(86, 'rhythm'), ...run('DS', 86, 65, S.rhythm.slice(1)), ...run('PRST', 86, 64, S.rhythm.slice(0, 1)),
      fixed('GM', 120, 0, Array.from({ length: 57 }, (_, i) => names(S.rhythmGM)[gmKits.indexOf(i + 1)] ?? ''))],
    performance: [...own(85, 'performance'), ...run('DS', 85, 65, S.performance.slice(1)), ...run('PRST', 85, 64, S.performance.slice(0, 1))],
  };
}

const { def, _test } = fantom({
  id: 'roland-juno-ds', name: 'JUNO-DS', sysex: [0x00, 0x00, 0x3a], fw,
  identity: [0x3a, 0x02, 0x02, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x3a && b[1] === 2 && b[2] === 2, // the Juno-Di has 0 there and the same model ID
  second: { of: 'the rhythm part', where: 'rhythm part', bank: 'Rhythm part bank', sound: 'Rhythm part sound' },
  kit: 'Drum kit', oneStyle: true, groupPatterns: 8, groupKit: true, noChord: true, autoSave: 'alone', banks,
  user: { patch: [A('30 00 00 00'), A('00 01 00 00'), 256], performance: [A('20 00 00 00'), A('00 01 00 00'), 256], rhythm: [A('40 00 00 00'), A('00 10 00 00'), 8], arp: null, chord: null, group: null, pattern: null },
  presets: { arp: 128, chord: 17, group: 30, pattern: 256 },
  waveBanks: ['INTA', 'INTB'], waveIds: { srx: 99 }, sampleIds: [[1, 'USER']], // the ID of an expansion comes from the expansion: a number
  extra: [{
    kind: 'vocal', fw: 'vocal', at: A('1E 15 00 00'), user: [A('60 00 00 00'), A('00 00 02 00'), 20], label: 'Vocal effect', plural: 'User vocal effects', icon: '◍',
    rename: (l) => l.replace(/^(Auto Pitch|Vocoder) /, ''),
    cards: [[/^(Auto Pitch) /, 'Auto pitch'], [/^Vocoder /, 'Vocoder'], [/./, 'Vocal effect']],
    pick: [14, ['patch'], ['Recommended patch bank', 'Recommended patch']],
    note: 'The vocoder or auto pitch of the microphone. Its settings count while the VOCODER/AUTO PITCH button is lit.',
  }],
  multisamples: {
    user: [A('61 00 00 00'), A('00 02 00 00'), 256], most: 256, samples: 256,
    note: 'Not in the manual. A tone plays a multisample with the wave type MSAM.',
    keep: 'The JUNO-DS loses its multisamples at power off. Keep a file, or make a USB backup on the unit.',
  },
  groupNote: 'The rhythm pattern each pad plays. The unit has pads 1 to 8.',
  refused: 'Check the connection and the device ID. Then store again.',
  unitSetup: [
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU button: SYSTEM, MIDI tab', need: 'following what you change on the unit.', more: 'Press WRITE on that screen to keep it.' },
    { name: 'USB Driver', value: 'GENERIC', where: 'MENU button: SYSTEM, MIDI tab', need: 'MIDI over the USB cable without a driver from Roland.', when: 'over USB', more: 'It counts after you switch the unit off and on. With VENDOR, install Roland\'s driver first.' },
  ],
  coverage: 'Edits patches, performances, drum kits, vocal effects, multisamples, arpeggios, rhythm patterns, rhythm groups and the system settings. The pattern sequencer and the audio of samples cannot be reached over MIDI. Checked with its own OS in an emulator, not on hardware.',
});

export default def;
export { _test };
