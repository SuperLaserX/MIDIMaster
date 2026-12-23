// The Kawai K11 editor against the unit's own OS 1.0 in an emulator (tools/kawai/check_k11.mjs): an editor session and messages out of
// range go to both, and the whole dumps must be equal. Skipped when the emulator (tools/) or the firmware (re/) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const TOOL = new URL('../tools/kawai/check_k11.mjs', import.meta.url), TEXTS = new URL('../tools/kawai/check_k11_texts.mjs', import.meta.url);
const tool = async (t, unit) => { const m = existsSync(TOOL) ? await import(TOOL.href) : null; if (!m?.have(unit)) { t.skip('firmware or tools not present'); return null; } return m; };

test('Kawai K11: the editor against the unit\'s own OS run in an emulator', { timeout: 600000 }, async (t) => {
  const T = await tool(t, 'k11'); if (!T) return;
  const r = T.compare('k11', (sim) => [...T.session(T.UNITS.k11.def, { ctx: T.ready(T.UNITS.k11.def, sim.state, true), keyboard: true }), ...T.nonsense(true)]);
  assert.deepEqual(r.diff, []);
  assert.ok(r.sent > 1500, `${r.sent} messages`);
  assert.deepEqual([r.n1, r.count, r.wanted, r.order, r.overruns], [620, 620, 620, true, 0]);
  assert.ok(Math.abs(r.took - T.UNITS.k11.def.fullDump[0].seconds) < 10, `${r.took} s`);
});

test('Kawai K11: every value reads as on the unit\'s display', async (t) => {
  if (!existsSync(TEXTS)) { t.skip('tools not present'); return; }
  const { checkTexts, havePages } = await import(TEXTS.href); if (!havePages()) { t.skip('pages not walked (tools/kawai/walk_k11.mjs)'); return; }
  const r = checkTexts();
  assert.deepEqual(r.wrong, []);
  assert.ok(r.values > 5800, `${r.values} texts`);
});
