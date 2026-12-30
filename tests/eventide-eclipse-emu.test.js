// The Eventide Eclipse editor against its own OS 4.01 run in an emulator (tools/eventide/eclipse): the check that stands in for a hardware check.
// Skipped when the tools or the unpacked OS (re/, not in git) are absent. All algorithms: node tools/eventide/eclipse/check_editor.mjs every
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/eventide/eclipse/check_editor.mjs', import.meta.url);
test('Eclipse: the editor against its own OS run in an emulator (skipped without it)', { timeout: 900000 }, async (t) => {
  if (!existsSync(TOOLS)) { t.skip('tools not present'); return; }
  const C = await import(TOOLS.href); if (!C.present()) { t.skip('firmware not present'); return; }
  const { steps, res } = C.check(); await steps.program(); await steps.whole(); await steps.store();
  assert.deepEqual(res.bad.slice(0, 20), []); assert.ok(res.ok > 1000, `${res.ok} checks`);
});
