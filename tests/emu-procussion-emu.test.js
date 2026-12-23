// The ProCussion editor's own messages through the unit's own OS 1.01 in an emulator (tools/emu/procussion/): needs the firmware image
// and the value table under re/ (git-ignored); skipped without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/procussion/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

test('ProCussion 1.01: texts, live edits, copied stacks, stores, master settings, maps and dumps', { skip: !T?.ready() && 'no firmware here' }, async () => {
  const all = await T.check({ quick: true });
  assert.deepEqual(all.flatMap((x) => x.bad), []);
  assert.ok(all.every((x) => x.n > 0));
});
