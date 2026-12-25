// The MS-1 editor against the unit's own OS 1.12 (tools/roland/ms1/check_ms1.mjs); skipped without the OS.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/roland/ms1/check_ms1.mjs', import.meta.url), m = fs.existsSync(tool) ? await import(tool.href) : null;
for (const s of m?.steps ?? ['none']) test(`MS-1 ${s}: against its own OS in the emulator`, { skip: !m?.haveImage() }, async () => { const r = await m.run(s); assert.ok(r.length); for (const x of r) assert.ok(x.ok, x.text); });
