// The Magicstomp editor against the unit's own program 2.10 in the emulator (tools/yamaha/magicstomp). Skipped without the firmware or the
// tools. Every value: node tools/yamaha/magicstomp/check.mjs (about 90 s)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = (n) => new URL(`../tools/yamaha/magicstomp/${n}`, import.meta.url);
const B = fs.existsSync(url('check.mjs')) ? await import(url('board.mjs').href) : null;
test('Magicstomp program: the editor\'s messages, texts, reads, stores and pauses', { skip: B?.haveImage() ? false : 'no Magicstomp firmware here' }, async () => {
  const r = await (await import(url('check.mjs').href)).check({ quick: true });
  assert.ok(r.length >= 15); assert.deepEqual(r.filter((x) => x.bad.length).map((x) => [x.what, x.bad.slice(0, 5)]), []);
});
