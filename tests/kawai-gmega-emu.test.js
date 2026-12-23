// The Kawai GMega editor against the unit's own OS 1.0 in an emulator (tools/kawai/check_k11.mjs): the whole dumps must be equal.
// Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k11.mjs', import.meta.url);
test('Kawai GMega: the editor against the unit\'s own OS run in an emulator', { timeout: 600000 }, async (t) => {
  const T = existsSync(TOOL) ? await import(TOOL.href) : null; if (!T?.have('gmega')) { t.skip('firmware or tools not present'); return; }
  const def = T.UNITS.gmega.def;
  const r = T.compare('gmega', (sim) => [...T.session(def, { ctx: T.ready(def, sim.state, false), keyboard: false }), ...T.nonsense(false)]);
  assert.deepEqual(r.diff, []);
  assert.ok(r.sent > 900, `${r.sent} messages`);
  assert.deepEqual([r.n1, r.count, r.wanted, r.order, r.overruns], [298, 298, 298, true, 0]);
  assert.ok(Math.abs(r.took - def.fullDump[0].seconds) < 10, `${r.took} s`);
});
