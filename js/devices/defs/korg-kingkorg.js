// Korg KingKORG (OS 1.13): 300 programs of two timbres, vocoder, effects, arpeggiator, and the global settings. Checked
// against its own program in an emulator (docs/devices/korg-kingkorg.md). The code is shared with its family: korg-king-*.js.

import { MODELS } from './korg-king-models.js';
import { kingDevice } from './korg-king-def.js';

/**
 * What a model gives: id (of its translator data), name, member (identity reply), version (the demo unit's), programs, size,
 * its oscillator types with the first DWGS wave, the first PCM wave and the mic input, and what must be set on the unit.
 * A model without some of the global settings lists their sets or keys (korg-king-data.js) in withoutGlobals. other: the
 * model whose programs look the same; protectPage: where Memory Protect is.
 */
export const KINGKORG = {
  id: 'korg-kingkorg', name: 'KingKORG', member: 1, version: [1, 13, 0, 0], programs: 300, size: { program: 320, global: 224 },
  ...MODELS['korg-kingkorg'], other: 'KingKORG NEO', protectPage: 'g12',
  unitSetup: [
    { name: 'SysEx', value: 'Enable', where: 'GLOBAL (SHIFT + PROGRAM), page g27 MIDI Filter', need: 'everything this editor reads and sends.', required: true },
    { name: 'Routing', value: 'MIDI+USB', where: 'GLOBAL, page g18 MIDI Basic', need: 'both ways to connect it: MIDI is the sockets only, USB the cable only.', required: true },
    { name: 'Protect', value: 'Off', where: 'GLOBAL, page g12 Common', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits every program (two timbres, virtual patches, effects, vocoder, arpeggiator) and the global settings. Reads, stores and dumps all 300. Checked with its own OS in an emulator, not on hardware.',
};
export default kingDevice(KINGKORG);
