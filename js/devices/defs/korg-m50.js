// Korg M50 (OS 1.1.0; M50-61, M50-73, M50-88: one program): programs, combinations, songs, drum kits, arpeggio patterns, global settings,
// .PCG files. Everything from its own program: tools/korg/m50, docs/devices/korg-m50.md.
import { m50Def } from './korg-m50-objects.js';
import { M50 } from './korg-m50-model.js';
import { M50_SETUP } from './korg-m50-unit.js';

const { def, test } = m50Def(M50, {
  unitSetup: M50_SETUP,
  coverage: 'Edits programs, combinations, song settings, drum kits, arpeggio and drum patterns, cue lists and global settings over USB or MIDI. Reads and stores all banks. Opens and saves .PCG and .SNG files; saves songs as MIDI files. Checked with its own OS in an emulator, not on hardware.',
});
export default def;
export const _test = test;
