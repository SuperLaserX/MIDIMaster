// The Roland S-10 / MKS-100 editors against the units' own programs (tools/roland/s10/check_s10.mjs); skipped without the
// firmware. S10_FULL=1: every structure (about 5 minutes); else a short set, about a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/s10/check_s10.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
const SHORT = ['s10 headers', 'mks100 headers', 's10 edit', 'mks100 values', 'mks100 dumps'];
for (const v of m?.UNITS.filter((u) => u !== 's220') ?? ['none']) for (const s of m?.steps.filter((q) => q !== 'modes') ?? ['none']) test(`${v} ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!process.env.S10_FULL && !SHORT.includes(`${v} ${s}`)) }, async () => {
  const r = await m.run([v], s, s === 'dumps' && !process.env.S10_FULL ? [7] : undefined);
  assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
