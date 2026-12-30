// Buchla Music Easel: the settings on their fixed channels, the triggers, the reset, the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS, TRIGGERS, RESET } from '../js/devices/defs/buchla-music-easel.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [page] = def.objects, t = def._test.table, ctx = { channel: 11, settings: {} };

test('Music Easel: every setting on its own channel, whatever channel is chosen', () => {
  const want = { timbre: [0xb1, 1], mod: [0xb1, 2], 'port.c': [0xb1, 5], 'port.m': [0xb2, 5], 'port.k': [0xb0, 5], bend: [0xb0, 9], press: [0xb0, 14], slew: [0xb0, 3] };
  assert.deepEqual(ROWS.map((r) => r.key).sort(), Object.keys(want).sort());
  assert.deepEqual(page.sendAll.build(page.init(), ctx), []);
  const d = page.init(), sim = def.simulate();
  for (const p of page.params) { const v = p.options ? 70 : 99; writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.deepEqual(p.send(v, ctx, d).flat(), [...want[p.key], v]); assert.ok(!/undefined|NaN/.test(formatParam({ ...p, ...p.dynamic(d) }, v))); }
  const msgs = page.sendAll.build(d, ctx); assert.equal(msgs.length, 8); for (const m of msgs) sim.handle(m); assert.deepEqual(sim.state.data, d);
});

test('Music Easel: triggers and reset', async () => {
  const sent = [], api = { send: (m) => sent.push(m), data: page.init(), setData(d) { this.data = d; } }, act = (re) => page.actions.find((a) => re.test(a.label));
  assert.deepEqual(TRIGGERS.map(([, n]) => n), [0, 3, 6, 9]);
  act(/pulser/).run(api); await new Promise((r) => setTimeout(r, 120)); assert.deepEqual(sent, [[0x94, 9, 100], [0x84, 9, 0]]);
  sent.length = 0; act(/Reset/).run(api); assert.deepEqual(sent, RESET); assert.equal(t.value(api.data, 'timbre'), 0); assert.equal(t.value(api.data, 'bend'), null);
});
