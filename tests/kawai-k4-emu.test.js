// The K4 and K4r editors against the units' own OS 1.4 run in an emulator (tools/kawai/check_k4.mjs): every message the
// editor sends goes through the code the units run. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k4.mjs', import.meta.url);
for (const [key, name, least] of [['k4', 'Kawai K4', 16000], ['k4r', 'Kawai K4r', 15600]]) {
  test(`${name}: the editor against its own OS run in an emulator (skipped without the firmware)`, { timeout: 300000 }, async (t) => {
    const need = [TOOL, new URL(`../re/kawai/fw/${key}.bin`, import.meta.url), new URL('../re/kawai/pages.json', import.meta.url)];
    if (!need.every((u) => existsSync(u))) { t.skip('firmware or tools not present'); return; }
    const { checkK4 } = await import(TOOL.href);
    const r = await checkK4(key);
    assert.deepEqual(r.bad, []);
    assert.ok(r.total >= least, `${r.total} checks`);
  });
}
