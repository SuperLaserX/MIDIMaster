// The editor of the Ketron SD9, SD7 and SD40 against the units' own program (tools/ketron/check_sd.mjs), of the SD9 2.1.2, the SD7 1.4.1 and
// the SD40 1.3.1; skipped without the update files, Python or Unicorn. SD60 and SD90: ketron-sd60-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, have, run } from '../tools/ketron/check_sd.mjs';

for (const id of ['sd9', 'sd7', 'sd40']) test(`Ketron ${id.toUpperCase()}: the editor against the unit's program`, { skip: !have(id) }, async (t) => {
  const got = new Map((await run(id)).map((r) => [r.name, r.bad])); for (const name of Object.keys(STEPS)) await t.test(name, () => assert.equal(got.get(name), ''));
});
