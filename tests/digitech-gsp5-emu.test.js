// The GSP-5 editor against the unit's own program v1.02 in the emulator (tools/digitech/gsp5). Skipped without the firmware or the
// tools. Every value: node tools/digitech/gsp5/check.mjs (about 35 s)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = (n) => new URL(`../tools/digitech/gsp5/${n}`, import.meta.url);
const B = fs.existsSync(url('check.mjs')) ? await import(url('board.mjs').href) : null;
test('GSP-5 OS: the editor\'s messages, texts, panel order and pauses', { skip: B?.haveImage() ? false : 'no GSP-5 firmware here' }, async () => {
  const r = await (await import(url('check.mjs').href)).check({ quick: true });
  assert.ok(r.length >= 15); assert.deepEqual(r.filter((x) => x.bad.length).map((x) => [x.what, x.bad.slice(0, 5)]), []);
});
