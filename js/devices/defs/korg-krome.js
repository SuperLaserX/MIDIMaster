// Korg KROME (OS 1.0.4; KROME-61, -73, -88: one program): the pages and messages of the M50 family (korg-m50-*.js) with the KROME's own
// tables, names and byte order. Everything from its own program: tools/korg/m50, tools/korg/krome, docs/devices/korg-krome.md.
import { m50Def } from './korg-m50-objects.js';
import { KROME } from './korg-krome-model.js';
import { KROME_SETUP } from './korg-krome-unit.js';

const { def, test } = m50Def(KROME, {
  usb: /krome/i, unitSetup: KROME_SETUP,
  coverage: 'Edits programs, combinations, song settings, drum kits, arpeggio and drum patterns, cue lists and global settings over USB or MIDI. Reads and stores all banks. Opens and saves .PCG and .SNG files; saves songs as MIDI files. Checked with its own OS in an emulator, not on hardware.',
});
export default def;
export const _test = test;
