// Yamaha reface YC (OS 1.30): its panel live over MIDI, and the system settings. docs/devices/yamaha-reface-yc.md.

import { TONE } from './yamaha-reface-yc-tone.js';
import { panelDef } from './yamaha-reface-panel.js';
import { ycSimulator } from './yamaha-reface-sim.js';
import { ycToCommon, ycFromCommon } from './yamaha-reface-keys-translate.js';

export default panelDef({
  name: 'reface YC', tone: TONE, family: [0x00, 0x41, 0x54, 0x06], simulate: ycSimulator,
  coverage: 'Edits the reface YC live: every drawbar, switch and slider of its panel, and the system settings. Checked with its own OS in an emulator, not on hardware.',
  layout: [
    { group: 'Rotary speaker' }, { group: 'Volume' }, { group: 'Wave' }, { group: 'Footage', wide: true }, { group: 'Vibrato / Chorus' },
    { group: 'Percussion', rows: [{ keys: ['percussion', 'percussionType'] }, { keys: ['percussionLength'] }] }, { group: 'Effect' },
  ],
  toCommon: ycToCommon, fromCommon: ycFromCommon,
});
