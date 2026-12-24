// The Lexicon MPX 1 editor against the unit's own OS 1.10 run in an emulator (tools/lexicon/mpx1): the check that stands in for
// a hardware check (no unit is connected). Skipped when the tools or the EPROM image (re/fx/lexicon-mpx1/fw/, not in git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOLS = new URL('../tools/lexicon/mpx1/check_editor.mjs', import.meta.url);
test('MPX 1: the editor against its own OS run in an emulator (skipped without the image)', { timeout: 600000 }, async (t) => {
  if (!existsSync(TOOLS)) { t.skip('tools not present'); return; }
  const C = await import(TOOLS.href);
  if (!C.present()) { t.skip('firmware not present'); return; }
  const { steps, res } = C.check();
  for (const f of Object.values(steps)) f();
  assert.deepEqual(res.bad.slice(0, 20), []);
  assert.ok(res.ok > 6000, `${res.ok} checks`);
});
