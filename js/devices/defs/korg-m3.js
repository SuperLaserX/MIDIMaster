// Korg M3 (OS 2.0.5, "M3 XPANDED"; M3-61, -73, -88 and M3-M: one program): the pages and messages of the M50 family (korg-m50-*.js) with
// the M3's own tables, RADIAS programs and KARMA. Everything from its own program: tools/korg/m3, docs/devices/korg-m3.md.
import { m50Def } from './korg-m50-objects.js';
import { M3 } from './korg-m3-model.js';
import { M3_SETUP } from './korg-m3-unit.js';

const { def, test } = m50Def(M3, {
  usb: /\bm3\b/i, unitSetup: M3_SETUP,
  coverage: 'Edits EDS and RADIAS programs, combinations, song settings, KARMA, drum kits, drum patterns, cue lists and global settings over USB or MIDI. Reads and stores all banks, user GEs and formant motions. Opens and saves .PCG and .SNG files; saves songs as MIDI files.',
});
export default def;
export const _test = test;
