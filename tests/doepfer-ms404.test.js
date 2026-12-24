// Doepfer MS-404 editor (js/devices/defs/doepfer-ms404.js): its messages per OS version and the demo unit. The checks against the unit's own
// OS: doepfer-ms404-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/doepfer-ms404.js';

const { B } = def._test, panel = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p])), ctx = { channel: 2 };
const msgs = (key, v, os = D.V210) => { const d = D.init(); d[B.os] = os; d[B[key]] = v; return panel.sendParam(P[key], v, d, ctx); };

test('MS-404: each version has its own program numbers', () => {
  assert.deepEqual([0, 1, 2, 3].map((v) => msgs('noteMode', v)[0]), [0x0e, 0x0f, 0x10, 0x11].map((n) => [0xc2, n]));
  assert.deepEqual([0, 1, 2, 3].map((v) => msgs('noteMode', v, D.V105)[0]), [0x0a, 0x0b, 0x0c, 0x0d].map((n) => [0xc2, n]));
  assert.deepEqual(msgs('noteMode', 1, D.V104), []);
  assert.deepEqual([msgs('accVolume', 1), msgs('accVolume', 1, D.V105), msgs('accFilter', 0, D.V105), msgs('lamp', 1), msgs('lamp', 1, D.V105)], [[[0xc2, 0x0b]], [[0xc2, 7]], [[0xc2, 8]], [[0xc2, 7]], []]);
  assert.deepEqual(msgs('velVolume', 1), [[0xc2, 1], [0xb2, 7, 127]], 'the volume again: the program changed it');
  assert.deepEqual(msgs('retrigger', 1, D.V104), [[0xc2, 5], [0xb2, 68, 0]]);
});

test('MS-404: Send all sets the demo unit as the page; 1.04 gets no programs', () => {
  for (const os of [D.V210, D.V105]) {
    const sim = D.simulate({ os, channel: 2 }), d = D.init(); d[B.os] = os;
    for (const p of D.PARAMS) if (!['os', 'base', 'filterCc', ...(os ? ['lamp'] : [])].includes(p.key)) d[B[p.key]] = p.options ? p.options.at(-1)[0] : 77;
    for (const m of panel.sendAll.build(d, ctx)) sim.handle(m);
    assert.deepEqual([...sim.state.data], [...d]);
  }
  const d = D.init(); d[B.os] = D.V104; assert.ok(panel.sendAll.build(d, ctx).every((m) => m[0] === 0xb2));
});

test('MS-404: teaching', async () => {
  const sim = D.simulate(), d = D.init(), sent = []; d[B.base] = 40; d[B.filterCc] = 74; d[B.filter] = 5;
  const api = { data: d, toast() {}, g: { ctx, client: { send: async (m) => { sent.push([...m]); sim.handle(m); } } } };
  sim.state.learning = true; await panel.actions[0].run(api); sim.state.learning = true; await panel.actions[1].run(api);
  assert.deepEqual(sent, [[0x92, 40, 100], [0x82, 40, 0], [0xb2, 74, 5]]);
  assert.deepEqual([sim.state.channel, sim.state.data[B.base], sim.state.data[B.filterCc], sim.state.learning], [2, 40, 74, false]);
  for (const n of [0, 7, 32, 64, 65, 68, 123]) assert.ok(!P.filterCc.options.some(([v]) => v === n), `CC ${n} has its own work`);
});
