// The Legend One editor against the unit's own operating system 1.06 (tools/viscount/check_legendone.mjs); skipped without the update file, Python or Unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, have, run } from '../tools/viscount/check_legendone.mjs';

test("Legend One: the editor against the unit's operating system", { skip: !have() }, async (t) => {
  const got = new Map((await run()).map((r) => [r.name, r.bad]));
  for (const name of Object.keys(STEPS)) await t.test(name, () => assert.equal(got.get(name), ''));
});
