// The S-760 editor against the unit's own program (tools/roland/s760/check_s760.mjs); skipped without its start program and system disk.
// S760_FULL=1: every step (about 1 minute); else a short set.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/s760/check_s760.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null, SHORT = ['headers', 'texts', 'whole', 'sysdump', 'lists', 'programs'], all = !!process.env.S760_FULL;
for (const s of m?.steps ?? ['none']) test(`S-760 ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!all && !SHORT.includes(s)) }, async () => {
  const r = await m.run(s); assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
