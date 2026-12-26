// The Lexicon PCM70 editor against the unit's own software 3.0 and 2.0 run in an emulator (tools/lexicon/pcm70): the check that stands in for a hardware check
// (no unit is connected). Skipped when the tools or the EPROM images (re/fx/, not in git) are absent. ALL_PCM70=1 sets every value of every setting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/lexicon/pcm70/check_editor.mjs', import.meta.url), C = existsSync(TOOLS) ? await import(TOOLS.href) : null;
for (const [v, name, least] of [['v3', '3.0', 1500], ['v2', '2.0', 1450]]) test(`software ${name}: the editor against the unit's own software`, { timeout: 900000, skip: !C?.present(v) }, async () => {
  const r = await C.check(v, { all: !!process.env.ALL_PCM70 }); assert.deepEqual(r.bad.slice(0, 20), []); assert.ok(r.ok > least, `${r.ok} checks`);
});
