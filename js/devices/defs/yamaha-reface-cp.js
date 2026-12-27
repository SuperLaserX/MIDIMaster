// Yamaha reface CP (OS 1.30): its panel live over MIDI, and the system settings. docs/devices/yamaha-reface-cp.md.

import { TONE } from './yamaha-reface-cp-tone.js';
import { panelDef } from './yamaha-reface-panel.js';
import { cpSimulator } from './yamaha-reface-sim.js';
import { cpToCommon, cpFromCommon } from './yamaha-reface-keys-translate.js';

export default panelDef({
  name: 'reface CP', tone: TONE, family: [0x00, 0x41, 0x52, 0x06], simulate: cpSimulator,
  coverage: 'Edits the reface CP live: every knob, switch and slider of its panel, and the system settings. Checked with its own OS in an emulator, not on hardware.',
  layout: [
    { group: 'Volume' }, { group: 'Type' }, { group: 'Tremolo / Wah', rows: [{ keys: ['tremolo'] }, { keys: ['tremoloDepth', 'tremoloRate'] }] }, { group: 'Chorus / Phaser', rows: [{ keys: ['chorus'] }, { keys: ['chorusDepth', 'chorusSpeed'] }] },
    { group: 'Delay', rows: [{ keys: ['delay'] }, { keys: ['delayDepth', 'delayTime'] }] }, { group: 'Reverb' },
  ],
  toCommon: cpToCommon, fromCommon: cpFromCommon,
});
