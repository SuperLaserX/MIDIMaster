// Lexicon MPX 500 (1999): OS 1.04 and 2.02, both read from their EPROMs and run in an emulator. All of it is in lexicon-mpx500-common.js.
// Protocol, hidden functions and what is blocked: docs/devices/lexicon-mpx500.md.
import { makeMpx } from './lexicon-mpx500-common.js';

const made = makeMpx({
  id: 'lexicon-mpx500', model: 'MPX 500', h100: false, product: 0x14,
  coverage: 'Edits the current program live: all settings of the nine algorithms, also those that the panel does not show, with the Adjust and tempo patches and the compressor. Reads the presets. Reads and writes the user programs, all settings and the learned controllers. For OS 1.04 and 2.02. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI Channel', value: 'A channel, not Off', where: 'System button, MIDI Channel', need: 'everything this editor reads and sends.', required: true, more: 'It is also the device number of the SysEx messages. "Find the MIDI channel" on the Program page asks the unit.' },
    { name: 'MIDI Out/Thru', value: 'Out', where: 'System button, MIDI Out/Thru', need: 'reading the unit. With Thru it never answers.', required: true, more: 'Out is the factory setting.' },
    { name: 'Program Change', value: 'Enabled', where: 'System button, MIDI Program Change', need: 'loading user programs from the list.' },
  ],
  midiNotes: [
    'SysEx F0 06 14 <device> <class> ... F7, each data byte as two nibbles, the low one first. The device number is the MIDI channel; 127 reaches all.',
    'Class 06 asks for a class: 01 path (a value), 0F (the current program), 0E (user programs), 0D (settings). Class 01 sets a value at a path of the parameter tree.',
    'OS 2.02 sends the 64 user programs in four banks of 16: value [1, 0] = 0-3. OS 1.04 has 30, in one bank. A bank has a checksum, a mask of its programs and only the programs of that mask.',
    'A user program holds a name, the number of a preset, 20 knob values and the tempo. All other settings come from the preset.',
    'A bank takes 5 s (OS 2.02) or 8 s (OS 1.04) to write. The unit does not answer in that time.',
    'Controller 32 = 26 (OS 1.04: 24), then a program change: a user program. The program changes learned for Bypass and Tap work on every channel.',
    'Never send a request for a text (class 02), a preset above the last one or a value of a wrong length: the unit stops until it is switched off.',
  ],
});
export default made.def;
export const _test = made._test;
