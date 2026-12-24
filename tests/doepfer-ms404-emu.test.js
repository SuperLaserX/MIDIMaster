// The MS-404 editor's own messages through the unit's own OS in an emulator (tools/doepfer/ms404/): needs the ROMs under re/ (git-ignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/doepfer/ms404/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;
for (const v of ['210', '105', '104']) test(`MS-404 ${v}: settings, converters, teaching, memory, demo unit`, { skip: !T?.present() && 'no firmware here' }, async () => {
  const l = await T.run(v); assert.deepEqual(l.filter((x) => x.r), []); assert.ok(l.length > 20);
});
