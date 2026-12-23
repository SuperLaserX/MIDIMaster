// The Akai S700 / X7000 editors against the units' own code (tools/akai/check_s700.mjs); skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/akai/check_s700.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const v of m?.VERSIONS ?? ['none']) test(`S700 / X7000 editor against ${v} in the emulator`, { skip: !m?.haveRom() }, async () => {
  for (const s of await m.run([v])) assert.ok(s.ok, s.text);
});
