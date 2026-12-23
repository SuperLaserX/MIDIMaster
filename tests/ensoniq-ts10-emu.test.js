// The TS-10 / TS-12 editors' own messages through the units' own OS in an emulator (tools/ensoniq/ts/): needs the firmware images
// under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/ts/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/ts/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, only] of [['ts10', ['live', 'effects', 'texts', 'tracks', 'sequences']], ['ts12', ['texts', 'store', 'tracks']]]) {
  test(`${m.toUpperCase()} 3.10: the unit holds and shows what the editor says`, { skip: !T?.ready() && 'no firmware here' }, () => {
    const res = T.check(m, { quick: true, only });
    assert.deepEqual(res.flatMap((x) => x.bad), []);
    assert.ok(res.length === only.length && res.every((x) => x.n > 0));
  });
}
