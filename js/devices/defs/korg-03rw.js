// Korg 03R/W (its program calls itself #13). The X5 family's editor (korg-ai2-*.js) with its own records; docs/devices/korg-03rw.md.

import { ai2Def } from './korg-ai2-objects.js';
import { simulate } from './korg-ai2-sim.js';
import { X } from './korg-03rw-codec.js';
import * as P from './korg-03rw-params.js';
import * as I from './korg-03rw-init.js';
import * as names from './korg-03rw-data.js';
import { translators } from './korg-03rw-translate.js';

export default ai2Def({
  name: '03R/W', member: 0x00, os: 13, tracks: false, pageFirst: true, bankPage: '2B', parts: { X, P, I, names, G_PROGRAMS: names.G_PROGRAMS, translators, simulate }, have: P.FULL,
  unitSetup: [
    { name: 'MIDI FILTER EX', value: 'ENA', where: 'GLOBAL, page 2C', need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI FILTER PRG', value: 'ENA', where: 'GLOBAL, page 2B', need: 'opening the fixed programs of bank G and the banks of a card.' },
    { name: 'PROGRAM protect', value: 'OFF', where: 'GLOBAL, page 3A', need: 'storing programs.' },
    { name: 'COMBINATION protect', value: 'OFF', where: 'GLOBAL, page 3B', need: 'storing combinations.' },
  ],
  coverage: 'Edits programs, combinations, the multi, both drum kits and the global settings. Reads and stores the 100 programs and 100 combinations of the unit and of a program card; opens the 129 fixed programs. The unit takes changes to its multi\'s tracks but does not send them. Checked with its own OS in an emulator, not on hardware.',
});
