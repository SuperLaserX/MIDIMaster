// The DJ-70 and DJ-70 MkII editors against the units' own programs (tools/roland/dj70/check_dj70.mjs); skipped without the firmware.
// DJ70_FULL=1: every step for both units (about 4 minutes); else a short set, under a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/dj70/check_dj70.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null, SHORT = ['dj70 headers', 'dj70mk2 headers', 'dj70mk2 texts', 'dj70 texts', 'dj70mk2 whole', 'dj70 programs', 'dj70 dump'], all = !!process.env.DJ70_FULL;
for (const v of Object.keys(m?.UNITS ?? { dj70: 1 })) for (const s of m?.steps ?? ['none']) test(`${v} ${s}: against its own program in the emulator`, { skip: !m?.haveRom() || (!all && !SHORT.includes(`${v} ${s}`)) }, async () => {
  const r = await m.run([v], s); assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text);
});
