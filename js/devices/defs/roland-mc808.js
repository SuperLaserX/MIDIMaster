// Roland MC-808 Sampling Groovebox: the editor of roland-mc909-common.js with the tables of its own OS 1.03. docs/devices/roland-mc808.md

import { mcUnit } from './roland-mc909-common.js';
import * as fw from './roland-mc808-fw.js';

const { def, _test } = mcUnit({
  id: 'roland-mc808', name: 'MC-808', sysex: [0x00, 0x00, 0x14], fw,
  identity: [0x14, 0x02, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00], answers: (b) => b[0] === 0x14 && b[1] === 2 && b[2] === 0 && b[3] === 0,
  // every sound is in a user memory; samples are sounds of their own (USAM 0001-2000, CSAM 0001-7000)
  banks: { msb: { patch: 81, rhythm: 82 }, user: { patch: 1024, rhythm: 256 }, letters: true, samples: [['USAM', 64, 2000, false], ['CSAM', 65, 7000, true]] },
  waveTypes: ['INT', '---', '---', 'SAMPLE'],
  user: { patch: ['30 00 00 00', '00 01 00 00', 1024], rhythm: ['40 00 00 00', '00 10 00 00', 256], arp: ['60 00 00 00', '00 01 00 00', 128], chord: ['70 00 00 00', '00 00 02 00', 128] },
  keyboard: 'Set Remote Kbd Switch to OFF on the unit, or every channel plays the current part.',
  sync: 'Set Sync Mode to REMOTE or SLAVE on the unit first.',
  pattern: {
    note: 'The MC-808 does not take patterns over MIDI or as MIDI files. To keep this one, record it on the unit in real time, part by part, while the editor plays it.',
    save: 'Save as a Standard MIDI File: a track for each part, with its sound',
  },
  pcMode: true, samples: true, sampleGroups: [2, 3],
  saveSystem: '[WRITE] in System mode',
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM, then hold SHIFT and press pad 4 (RX MIDI)', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM, then hold SHIFT and press pad 4 (RX MIDI)', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'SYSTEM, then hold SHIFT and press pad 8 (USB)', need: 'MIDI over USB.', when: 'you connect it over USB', more: 'Set it before you connect the cable. In this mode the unit does not listen to its MIDI IN.' },
    { name: 'Remote Kbd Switch', value: 'OFF', where: 'SYSTEM, then hold SHIFT and press pad 4 (RX MIDI)', need: 'playing the 16 parts on their own channels.', when: 'the editor plays a pattern' },
    { name: 'Tx Edit Data', value: 'ON', where: 'SYSTEM, then hold SHIFT and press pad 3 (TX MIDI)', need: 'following what you change on the unit.', more: 'Set Tx Patch Edit to QUICK to follow the faders too.' },
    { name: 'Sync Mode', value: 'REMOTE', where: 'SYSTEM, then hold SHIFT and press pad 2 (SEQUENCER)', need: 'Start and Stop from the editor.', when: 'the editor starts the unit', more: 'With SLAVE the unit also needs the clock from the editor.' },
  ],
  coverage: 'Edits patches, rhythm sets, the 16 parts with their effects, arpeggios, chords and the system settings, stores to the user memories, and has a page for the settings of samples. Patterns, songs and the audio of samples do not go over MIDI. Storing and the sample page use functions that are not in the manual. Checked with routines of its own OS 1.03 in an emulator, not on hardware.',
});

export default def;
export { _test };
