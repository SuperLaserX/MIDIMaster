// The editor of the Ketron SD60 (without and with keyboard) and SD90 against the units' own program 2.1.2 (tools/ketron/check_sd.mjs); skipped
// without the update files, Python or Unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, have, run } from '../tools/ketron/check_sd.mjs';

for (const id of ['sd60', 'sd60k', 'sd90']) test(`Ketron ${id.toUpperCase()}: the editor against the unit's program`, { skip: !have(id) }, async (t) => {
  const got = new Map((await run(id)).map((r) => [r.name, r.bad])); for (const name of Object.keys(STEPS)) await t.test(name, () => assert.equal(got.get(name), ''));
});
