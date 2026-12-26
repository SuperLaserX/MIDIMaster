// The SP-700 editor against the unit's own program (tools/roland/sp700/check_sp700.mjs); skipped without the firmware.
// SP700_FULL=1: every step (about 2 minutes); else a short set.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/sp700/check_sp700.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null, SHORT = ['headers', 'texts', 'whole', 'programs'], all = !!process.env.SP700_FULL;
for (const s of m?.steps ?? ['none']) test(`SP-700 ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!all && !SHORT.includes(s)) }, async () => {
  const r = await m.run(s); assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
