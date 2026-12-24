// The Alesis DM10 editor against the unit's own OS 1.00 in the Blackfin emulator (tools/alesis/emu/check_dm10.mjs). Skipped
// without the firmware images (re/alesis/dm10, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const part of ['texts', 'factory', 'triggers', 'memory', 'edits', 'starts']) {
  test(`Alesis DM10 against its own OS: ${part}`, { timeout: 400000 }, async (t) => {
    if (!['../tools/alesis/emu/check_dm10.mjs', '../re/alesis/dm10/app.bin', '../re/alesis/dm10/sound.bin', '../re/alesis/dm10/props.json'].every((p) => existsSync(here(p)))) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/alesis/emu/check_dm10.mjs');
    const [r] = check([part]);
    assert.deepEqual(r.bad, [], r.name);
  });
}
