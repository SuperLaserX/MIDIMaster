// Korg 01/W and 01/WFD. The editor is the family's (korg-01w-objects.js); docs/devices/korg-01w.md.

import { w01Def } from './korg-01w-objects.js';

export const SETUP = [
  { name: 'MIDI Filter EXCL', value: 'ENA', where: 'GLOBAL, page 0', need: 'everything this editor reads and sends.', required: true },
  { name: 'MIDI Filter PROG', value: 'ENA', where: 'GLOBAL, page 0', need: 'opening a program or combination by its number.' },
  { name: 'Protect Prog', value: 'OFF', where: 'GLOBAL, page 4', need: 'storing programs.' },
  { name: 'Protect Combi', value: 'OFF', where: 'GLOBAL, page 4', need: 'storing combinations.' },
  { name: 'Protect Seq', value: 'OFF', where: 'GLOBAL, page 4', need: 'sending songs and patterns.' },
];
export const COVERAGE = 'Edits every program, combination, song setting, all four drum kits and the global settings. Reads and stores banks A and B. Reads and writes the ten songs and hundred patterns, with MIDI files. Not covered: the banks and sounds of cards. Checked with its own OS in an emulator, not on hardware.';

export default w01Def({ name: '01/W', members: [1, 0], unitSetup: SETUP, coverage: COVERAGE });
