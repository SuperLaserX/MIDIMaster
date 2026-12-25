// Roland MC-909 Sampling Groovebox: the editor of roland-mc909-common.js with the tables of its own OS 1.23. docs/devices/roland-mc909.md

import { mcUnit } from './roland-mc909-common.js';
import * as fw from './roland-mc909-fw.js';

const { def, _test } = mcUnit({
  id: 'roland-mc909', name: 'MC-909', sysex: [0x00, 0x59], fw,
  // the OS sends 59 01 01 00; the manual prints 59 01 00 00
  identity: [0x59, 0x01, 0x01, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x59 && b[1] === 1 && b[2] <= 1 && b[3] === 0 && b[4] === 0 && b[5] === 3,
  banks: { msb: { patch: 81, rhythm: 82 }, user: { patch: 256, rhythm: 128 }, srx: { patch: 93, rhythm: 92 } },
  waveTypes: ['INT', '---', 'SRX', 'SAMPLE'],
  user: { patch: ['30 00 00 00', '00 01 00 00', 256], rhythm: ['40 00 00 00', '00 10 00 00', 128], arp: ['50 00 00 00', '00 01 00 00', 128], chord: ['60 00 00 00', '00 00 02 00', 128] },
  keyboard: 'Set Remote Keyboard Switch to OFF on the unit, or every channel plays the current part.',
  sync: 'Set Sync Mode to REMOTE or SLAVE on the unit first.',
  pattern: {
    note: 'The MC-909 takes patterns as MIDI files over its USB drive, not over MIDI. Copy the file to the folder TMP/SMF of its USB drive, then use Utility, Import SMF on the unit.',
    save: 'Save as a Standard MIDI File for Import SMF on the MC-909: a track for each part, with its sound',
  },
  sampleGroups: [1, 2, 3], wholeNames: true, board: true,
  saveSystem: '[F6 (System Write)] in the System menu',
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: System, F2 (Seq/MIDI), F4 (MIDI Rx)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'MENU: System, F2 (Seq/MIDI), F4 (MIDI Rx)', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Remote Keyboard Switch', value: 'OFF', where: 'MENU: System, F2 (Seq/MIDI), F4 (MIDI Rx)', need: 'playing the 16 parts on their own channels.', when: 'the editor plays a pattern', more: 'It is ON from the factory: then all channels play the part chosen on the unit.' },
    { name: 'Transmit Edit Data', value: 'ON', where: 'MENU: System, F2 (Seq/MIDI), F3 (MIDI Tx)', need: 'following what you change on the unit.', more: 'Set Transmit Patch Edit Type to TYPE-QUICK to follow the knobs too.' },
    { name: 'Sync Mode', value: 'REMOTE', where: 'MENU: System, F2 (Seq/MIDI), F1 (Seq Sync)', need: 'Start and Stop from the editor.', when: 'the editor starts the unit', more: 'With SLAVE the unit also needs the clock from the editor.' },
  ],
  coverage: 'Edits patches, rhythm sets, the 16 parts with their effects, arpeggios, chords and the system settings. Patterns go as MIDI files over USB; songs and samples do not go over MIDI. The names of samples and the expansion board come from messages that the manual does not name. Checked with routines of its own OS 1.23 in an emulator, not on hardware.',
});

export default def;
export { _test };
