// The Alesis Strike editor against routines of the unit's own OS 1.50 in the Blackfin emulator (tools/alesis/emu/check_strike.mjs).
// Skipped without the firmware images (re/alesis/strike, not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
for (const part of ['texts', 'files', 'factory', 'triggers', 'usb']) {
  test(`Alesis Strike against its own OS: ${part}`, { timeout: 120000 }, async (t) => {
    if (!['../tools/alesis/emu/check_strike.mjs', '../re/alesis/strike/APP.bin', '../re/alesis/strike/props.json'].every((p) => existsSync(here(p)))) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/alesis/emu/check_strike.mjs');
    const [r] = check([part]);
    if (part === 'factory' && !r.n) { t.skip('the maker\'s kits are not present'); return; }
    assert.ok(r.n > 0); assert.deepEqual(r.bad, [], r.name);
  });
}
