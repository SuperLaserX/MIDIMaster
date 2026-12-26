// The Lexicon MPX 500 and MPX 100 editors against the units' own OSs run in an emulator (tools/lexicon/mpx500): the check that stands in for a hardware
// check (no unit is connected). Skipped when the tools or the EPROM images (re/fx/, not in git) are absent. ALL_MPX=1 also runs the long step `patches`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/lexicon/mpx500/check_editor.mjs', import.meta.url), C = existsSync(TOOLS) ? await import(TOOLS.href) : null;
for (const [id, least] of [['mpx500', 1600], ['mpx500v104', 160], ['mpx100', 160]]) test(`${id}: the editor against its own OS run in an emulator`, { timeout: 600000, skip: !C?.present(id) }, async () => {
  const { steps, res } = await C.check(id); for (const [k, f] of Object.entries(steps)) if (k !== 'patches' || process.env.ALL_MPX) await f();
  assert.deepEqual(res.bad.slice(0, 20), []); assert.ok(res.ok > least, `${res.ok} checks`);
});
