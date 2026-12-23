// The Akai S900 / S950 editors against the units' own code (tools/akai/check_s900.mjs, its quick steps; the tool runs all);
// skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s900.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of ['s900_12a', 's950_12b']) test(`S900 / S950 editor against ${v} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v], m.QUICK)) assert.ok(s.ok, s.text);
});
