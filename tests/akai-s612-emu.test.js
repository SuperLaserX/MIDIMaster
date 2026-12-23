// The Akai S612 editor against the unit's own code (tools/akai/check_s612.mjs); skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s612.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
test('S612 editor against v1.0 and v1.1 in the emulator', { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run()) assert.ok(s.ok, s.text);
});
