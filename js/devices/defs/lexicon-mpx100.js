// Lexicon MPX 100 (1998): OS 1.12, read from its EPROM and run in an emulator. All of it is in lexicon-mpx500-common.js.
// Protocol, hidden functions and what is blocked: docs/devices/lexicon-mpx100.md.
import { makeMpx } from './lexicon-mpx500-common.js';

const made = makeMpx({
  id: 'lexicon-mpx100', model: 'MPX 100', h100: true, product: 0x0e,
  coverage: 'Edits the current program live: all settings of the nine algorithms, which the panel does not show, with the Adjust and tempo patches. Reads the 240 presets. Reads and writes the 16 user programs, all settings and the learned controllers. For OS 1.12. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI Out/Thru', value: 'Out (Edit LED on)', where: 'Hold Bypass for 2 seconds, Variation 5, Store', need: 'reading the unit. With Thru it never answers.', required: true, more: 'Out is the factory setting. Press Bypass to leave the System mode.' },
    { name: 'MIDI channel', value: 'As chosen here', where: 'Learned from a program change', need: 'everything this editor reads and sends.', required: true, more: 'It is 1 from the factory. "Find the MIDI channel" on the Program page asks the unit.' },
  ],
  midiNotes: [
    'SysEx F0 06 0E <device> <class> ... F7, each data byte as two nibbles, the low one first. The device number is the MIDI channel; 127 reaches all.',
    'Class 06 asks for a class: 01 path (a value), 0F (the current program), 0E (all 16 user programs), 0D (settings). Class 01 sets a value at a path of the parameter tree.',
    'The dumps have no checksum. A user program holds five bytes: the preset, Level, Adjust and the tempo.',
    'Preset numbers: 0-127 are the banks of the combined programs, 144-255 the others, 128-143 load the user programs 1-16.',
    'The tempo value is a time: BPM = 220200 / value.',
    'Never send a tempo of 0, a request for a text (class 02) or a value of a wrong length: the unit stops until it is switched off.',
  ],
});
export default made.def;
export const _test = made._test;
