// Roland VP-550: the controllers of two parts on fixed channels, both ways, sounds by number, identity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS } from '../js/devices/defs/roland-vp550.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const [page] = def.objects, ctx = { channel: 7, settings: {} };

test('VP-550: controllers out and back', () => {
  const cc = (ch) => ROWS.filter((r) => r.ch() === ch).map((r) => r.cc).sort((a, b) => a - b);
  assert.deepEqual([cc(0), cc(1)], [[1, 11, 16, 17, 64], [1, 2, 4, 11, 16, 17, 64]]);
  const d = page.init(); page.params.forEach((p, i) => { const v = p.options ? 127 : 20 + i; writeParam(d, p, v); assert.ok(!/undefined|NaN/.test(formatParam({ ...p, ...p.dynamic(d) }, v))); });
  const msgs = page.sendAll.build(d, ctx); assert.equal(msgs.length, 12); assert.deepEqual([...new Set(msgs.map((m) => m[0]))].sort(), [0xb0, 0xb1]);
  let back = page.init(); for (const m of msgs) back = page.receive(m, back, ctx) ?? back; assert.deepEqual(back, d); assert.equal(page.receive([0xb2, 1, 5], back, ctx), null);
  const sim = def.simulate(); for (const m of msgs) sim.handle(m); assert.deepEqual(sim.state.data, d); assert.deepEqual(sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0].slice(5, 8), [0x41, 0x18, 2]);
});

test('VP-550: a sound by number', async () => {
  const sent = [], api = { send: (m) => sent.push(m), form: async () => ({ part: '2', n: '5' }) };
  await page.actions.find((a) => /Select a sound/.test(a.label)).run(api); assert.deepEqual(sent, [[0xc2, 5]]);
});
