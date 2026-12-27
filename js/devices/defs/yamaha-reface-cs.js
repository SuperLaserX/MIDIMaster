// Yamaha reface CS (OS 1.30): its panel live over MIDI, and the system settings. docs/devices/yamaha-reface-cs.md.

import { TONE } from './yamaha-reface-cs-tone.js';
import { panelDef } from './yamaha-reface-panel.js';
import { csSimulator } from './yamaha-reface-sim.js';
import * as TR from './yamaha-reface-translate.js';

export default panelDef({
  name: 'reface CS', tone: TONE, family: [0x00, 0x41, 0x51, 0x06], simulate: csSimulator,
  coverage: 'Edits the reface CS live: every slider and switch of its panel but the octave lever, and the system settings. Checked with its own OS in an emulator, not on hardware.',
  layout: [
    { group: 'Volume' }, { group: 'LFO', rows: [{ keys: ['lfoAssign'] }, { keys: ['lfoDepth', 'lfoSpeed'] }] }, { group: 'Portamento' }, { group: 'OSC', rows: [{ keys: ['oscType'] }, { keys: ['texture', 'mod'] }] },
    { group: 'Filter' }, { group: 'EG' }, { group: 'Effect', rows: [{ keys: ['effect'] }, { keys: ['effectDepth', 'effectRate'] }] },
  ],
  groupInfo: { EG: { envelope: { keys: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' } } } },
  toCommon: TR.csToCommon, fromCommon: TR.csFromCommon,
});
