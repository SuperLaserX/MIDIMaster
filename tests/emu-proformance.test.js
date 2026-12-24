// E-mu Proformance editor (js/devices/defs/emu-proformance.js): messages, the panel, what it announces, the demo unit. The checks against the
// unit's own OS: emu-proformance-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/emu-proformance.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { B, PLAIN } = def._test, panel = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p])), ctx = { channel: 2 };
const hex = (l) => l.map((m) => Buffer.from(m).toString('hex'));
const set = (d, k, v) => { writeParam(d, P[k], v); return hex(panel.sendParam(P[k], v, d, ctx)); };

test('Proformance: messages', () => {
  const d = D.init();
  assert.deepEqual(set(d, 'mod', 5), ['b20105'], 'its knobs in charge: the channel of the page');
  assert.deepEqual(set(d, 'preset', 17), ['f01805020001' + '0611' + 'f7']);
  assert.equal(readParam(d, P.remote), 1, 'the page takes over');
  assert.deepEqual(set(d, 'tune', -1), ['f018050200010201037ff7']);
  assert.deepEqual(set(d, 'transpose', -12), ['f018050200010474f7']);
  assert.deepEqual(set(d, 'channel', 6), ['f018050200010506f7']);
  assert.deepEqual(set(d, 'cc7', 9), ['b60709'], 'its own channel once it is known');
  assert.deepEqual(set(d, 'split', 48), ['f01805020730f7']);
  assert.deepEqual(set(d, 'remote', 0), ['f01805020000f7']);
});

test('Proformance: the unit without + has its own fifteen presets', () => {
  const d = D.init(); d[B.preset] = 7; writeParam(d, P.model, PLAIN);
  const l = P.preset.dynamic(d).options; assert.equal(l.length, 15); assert.deepEqual([l[4], l[11]], [[17, '05 Honky Tonk'], [30, '12 Dark Patterns']]);
  assert.equal(d[B.preset], 0, 'Rock Organ is not one of them'); assert.equal(P.split.dynamic(d).hidden, true);
  assert.ok(panel.sendAll.build(d, ctx).every((m) => m[4] !== 7));
});

test('Proformance: Send all sets the demo unit; its announcement reaches the page', () => {
  const d = D.init(), sim = D.simulate(); for (const p of D.PARAMS) if (p.key !== 'model') writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max - 5);
  const answers = panel.sendAll.build(d, ctx).flatMap((m) => sim.handle(Array.from(m)));
  assert.deepEqual([...sim.state.data], [...d]);
  const page = panel.receive(Uint8Array.from(answers[0]), D.init(), ctx); assert.equal(page[B.preset], 31);
  assert.equal(panel.receive(Uint8Array.from(answers[0]), page, ctx), null, 'nothing new');
  assert.equal(panel.receive(Uint8Array.from(D.syx(0, 1, 6, 3)), page, ctx), null, 'the echo of our own message');
  assert.equal(def.describe(answers[0]), 'Preset Classic Patterns chosen');
});
