// The Proformance editor's own messages through the unit's own OS in an emulator (tools/emu/proformance/): needs the ROMs under re/ (git-ignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/emu/proformance/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;
for (const v of ['a', 'b', 'v4092']) test(`Proformance OS ${v}: every value, panel, presets, pitch, split, demo unit`, { skip: !T?.present() && 'no firmware here' }, async () => {
  const l = await T.run(v); assert.deepEqual(l.filter((x) => x.r), []); assert.ok(l.length > 20);
});
