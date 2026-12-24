// The EM-22 editor's own messages through the unit's own OS in an emulator (tools/elka/em22/): needs the ROMs under re/ (git-ignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/elka/em22/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;
test('EM-22 OS 3.1: every value on the display, stores, Hear edits, split, demo unit', { skip: !T?.haveRom() && 'no firmware here' }, async () => {
  const l = await T.run(); assert.deepEqual(l.filter((x) => x.r), []); assert.ok(l.length > 20);
});
