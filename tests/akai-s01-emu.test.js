// The Akai S01 editor against the unit's own code (tools/akai/check_s01.mjs); skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s01.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
test('S01 editor against its own software in the emulator', { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run()) assert.ok(s.ok, s.text);
});
