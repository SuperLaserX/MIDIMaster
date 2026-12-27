// Behringer Bass V-Amp Pro (LX1BPRO): editor (docs/devices/behringer-vamp.md; shared parts in behringer-vamp-kit.js).
import { makeVamp } from './behringer-vamp-kit.js';

const { def, test } = makeVamp({
  id: 'behringer-lx1bpro', name: 'Bass V-Amp Pro', who: 'BASS V-AMP PRO', version: '1.09', bass: true, digital: true, configs: ['S1', 'S2', 'S3', 'L1', 'L2', 'L3'], live: 'L1 to L3',
  coverage: 'Edits the preset that plays (amp, speaker, drive pedal, compressor, all its effects), the 125 presets with Put back, and the settings of the unit. Checked with its own software 1.09 in an emulator, not on hardware.',
});
export default def;
export const _test = test;
