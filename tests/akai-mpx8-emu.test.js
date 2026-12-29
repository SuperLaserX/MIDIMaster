// The Akai MPX8 editor against routines of the unit's own OS 1.1.01 in our emulator (tools/akai/check_mpx8.mjs): 130 kits through the
// OS's kit reader, its display routines and its kit writer, the steps of its dial, 760 WAV files through its check of files, and its
// MIDI parser. Skipped without the firmware image (re/akai/mpx8, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
test('MPX8: kits, dial, WAV files and MIDI against the unit\'s own OS', { timeout: 300000 }, async (t) => {
  if (!existsSync(here('re/akai/mpx8/fw.bin')) || !existsSync(here('tools/akai/check_mpx8.mjs'))) return t.skip('firmware image not here');
  const { run } = await import('../tools/akai/check_mpx8.mjs'), out = await run();
  assert.ok(out.checked > 18000); assert.deepEqual(out.bad, []);
});
