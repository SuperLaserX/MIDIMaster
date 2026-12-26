// The S-50 editor against the unit's own program (tools/roland/s50/check_s50.mjs); skipped without the firmware.
// S50_FULL=1: every step (about 6 minutes); else a short set, about a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/s50/check_s50.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null, SHORT = ['headers', 'settings', 'parts', 'dump'], all = !!process.env.S50_FULL;
for (const s of m?.steps ?? ['none']) test(`S-50 ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!all && !SHORT.includes(s)) }, async () => {
  const r = await m.run(s); assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
