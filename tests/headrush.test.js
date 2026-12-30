// Headrush remote pages (js/devices/defs/headrush-remote.js), against the controller lists of the user guides (docs/devices/headrush.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNITS, buttonsOf, headrush } from '../js/devices/defs/headrush-remote.js';

const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), ctx = { channel: 4 };
/** The lists of the guides, controller by controller. */
const GUIDE = {
  pedalboard: [...span(49, 60), ...span(64, 85)], gigboard: [...span(50, 53), ...span(64, 85)], mx5: [...span(50, 52), ...span(64, 85)],
  prime: [1, 2, ...span(12, 19), ...span(21, 28), ...span(31, 47), ...span(49, 97), 99, ...span(102, 120), 123],
  core: [1, 12, 13, 14, ...span(16, 47), ...span(49, 53), ...span(64, 98), ...span(102, 112)],
  flex: [1, 2, 12, 13, 14, ...span(16, 26), ...span(31, 47), 49, 50, 51, ...span(64, 88), ...span(90, 97), ...span(102, 117)],
};

test('each unit has the controllers of its guide, once', () => {
  for (const [id, list] of Object.entries(GUIDE)) {
    const u = UNITS[id], have = [...buttonsOf(u).flatMap(([, l]) => l.map((b) => b[1])), ...(u.moves ?? []).map((m) => m[1])].sort((a, b) => a - b); assert.deepEqual(have, list, id);
    for (const [name, l] of buttonsOf(u)) assert.equal(new Set(l.map((b) => b[0])).size, l.length, name);
  }
});

test('rigs, pedals and faders go out as the guides say', () => {
  for (const id of Object.keys(UNITS)) {
    const def = headrush(id), sim = def.simulate(), { page } = def._test, d = page.init(); assert.equal(d.length, page.size); assert.ok(def.fromDocs && def.noSysex);
    for (const p of page.params) for (const v of [p.min, p.max]) { d[p.offset] = v; const [m] = page.sendParam(p, v, d, ctx); assert.deepEqual(Array.from(m), p.key === 'rig' ? [0xc4, v] : [0xb4, p.cc, v]); assert.deepEqual(sim.handle(m), []); assert.equal(p.key === 'rig' ? sim.state.rig : sim.state.cc[p.cc], v); }
  }
  assert.deepEqual(headrush('prime')._test.page.params.slice(0, 2).map((p) => p.label), ['Rig with number', 'Expression pedal']); assert.equal(headrush('gigboard')._test.page.params.length, 1);
});

test('the Looperboard: 28 faders, 54 actions by controller 3, and never Clear', () => {
  const u = UNITS.looperboard, all = buttonsOf(u).flatMap(([, l]) => l); assert.ok(all.every((b) => b[1] === 3)); assert.deepEqual(all.map((b) => b[2]).sort((a, b) => a - b), span(0, 66).filter((n) => ![5, 49, 50, 51, 52, 61, 62, ...span(19, 24)].includes(n)));
  assert.deepEqual(headrush('looperboard')._test.page.params.map((p) => p.cc).sort((a, b) => a - b), [7, 9, 14, 15, ...span(20, 29), ...span(85, 98)]);
});
