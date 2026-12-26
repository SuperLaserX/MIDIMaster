// The Roland S-220 editor against the unit's own program (tools/roland/s10/check_s10.mjs s220); skipped without the
// firmware. S220_FULL=1: every value and structure (about 4 minutes); else a short set, under a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/s10/check_s10.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
const SHORT = ['headers', 'edit', 'modes', 'dumps'], all = !!process.env.S220_FULL;
for (const s of m?.steps ?? ['none']) test(`s220 ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!all && !SHORT.includes(s)) }, async () => {
  const r = await m.run(['s220'], s, s === 'dumps' && !all ? [7] : undefined);
  assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
