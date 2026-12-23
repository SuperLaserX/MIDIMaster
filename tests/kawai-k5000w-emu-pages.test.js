// The K5000W's own sounds against the unit's own OS 4.03 run in an emulator (tools/kawai/check_k5000w.mjs): the unit's own pages and the names of its fixed sounds.
// One of nine files, so that they run side by side. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k5000w.mjs', import.meta.url);
test('Kawai K5000W 4.03, the unit\'s own pages and the names of its fixed sounds: the editor against its own program run in an emulator (skipped without the firmware)', { timeout: 900000 }, async (t) => {
  if (!existsSync(TOOL)) { t.skip('tools not present'); return; }
  const { checkK5000W, present } = await import(TOOL.href);
  if (!present()) { t.skip('firmware not present'); return; }
  const r = await checkK5000W({ parts: ['pages'] });
  assert.deepEqual(r.bad, []);
  assert.ok(r.total >= 1000, `${r.total} checks`);
});
