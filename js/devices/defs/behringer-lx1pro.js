// Behringer V-Amp Pro (LX1PRO): editor (docs/devices/behringer-vamp.md; shared parts in behringer-vamp-kit.js).
import { makeVamp } from './behringer-vamp-kit.js';

const { def, test } = makeVamp({
  id: 'behringer-lx1pro', name: 'V-Amp Pro', who: 'V-AMP-PRO', version: '2.2.3', bass: false, digital: true, configs: ['S1', 'S2', 'S3', 'L1', 'L2'], live: 'L1 and L2',
  coverage: 'Edits the preset that plays (amp, speaker, all its effects), the 125 presets with Put back, and the settings of the unit. Checked with its own software 2.2.3 in an emulator, not on hardware.',
});
export default def;
export const _test = test;
