// The AdrenaLinn III editor against its own OS 3.0.3 run in an emulator (tools/linn/adrenalinn): the check that stands in for a hardware check.
// Skipped when the tools or the update file (not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/linn/adrenalinn/check_editor.mjs', import.meta.url);
test('AdrenaLinn III: the editor against its own OS run in an emulator (skipped without it)', { timeout: 300000 }, async (t) => {
  if (!existsSync(TOOLS)) { t.skip('tools not present'); return; }
  const C = await import(TOOLS.href); if (!C.present()) { t.skip('firmware not present'); return; }
  const { steps, res } = C.check(); for (const k of Object.keys(steps)) await steps[k]();
  assert.deepEqual(res.bad.slice(0, 20), []); assert.ok(res.ok > 2000, `${res.ok} checks`);
});
