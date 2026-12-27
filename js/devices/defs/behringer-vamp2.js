// Behringer V-Amp 2: editor (docs/devices/behringer-vamp.md; shared parts in behringer-vamp-kit.js).
import { makeVamp } from './behringer-vamp-kit.js';

const { def, test } = makeVamp({
  id: 'behringer-vamp2', name: 'V-Amp 2', who: 'V-AMP-2', version: '2.2.4', bass: false, digital: false, configs: ['S1', 'S2', 'L1', 'L2', 'L3'], live: 'L1 to L3',
  coverage: 'Edits the preset that plays (amp, speaker, all its effects), the 125 presets with Put back, and the settings of the unit. Checked with its own software 2.2.4 in an emulator, not on hardware.',
});
export default def;
export const _test = test;
