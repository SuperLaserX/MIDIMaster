// Boss ME-5 and ME-10: messages of the manuals, every setting once, slots, answers in pieces, copies before a store, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import me5 from '../js/devices/defs/boss-me5.js';
import me10 from '../js/devices/defs/boss-me10.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2 };
test('addresses and sums as in the manuals', () => {
  assert.deepEqual(me5._test.ask(ctx, -1), [0xf0, 0x41, 2, 0x1f, 0x11, 0, 0, 0, 26, 102, 0xf7]);
  assert.deepEqual(me5._test.ask(ctx, 1).slice(5, 7), [0x10, 0x20]); assert.deepEqual(me5._test.ask(ctx, 63).slice(5, 7), [0x1f, 0x60]);
  assert.deepEqual(me10._test.ask(ctx, 127).slice(5, 11), [1, 127, 0, 0, 0, 56]); assert.deepEqual(me10._test.ask(ctx, 128).slice(5, 8), [2, 0, 0]);
  assert.equal(me5.objects[0].slots.slotLabel(3, 15), '4-4-4'); assert.equal(me10.objects[0].slots.slotLabel(3, 31), '4-8-4'); assert.equal(me10.objects[0].slots.slotLabel(4, 0), 'Manual');
  const last = me10.objects[0].sendAll.build(me10.objects[0].init(), ctx).at(-1); assert.deepEqual(last, [0xf0, 0x41, 2, 0x49, 0x12, 0, 0, 0x38, 0, 0x48, 0xf7]);
  for (const def of [me5, me10]) for (let s = -1; s < def.fullDump.length; s++) assert.equal(def._test.parse(def._test.ask(ctx, s)).slot, s);
});
for (const [def, spare] of [[me5, []], [me10, [0x11, 0x34, 0x36]]]) {
  const [patch] = def.objects, name = def.objects[0].sendAll.label;
  test(`${name}: every byte has a setting, and each change reaches the unit`, () => {
    const seen = new Set(); for (const p of patch.params) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i);
    assert.deepEqual(Array.from({ length: patch.size }, (_, i) => i).filter((i) => !seen.has(i)), spare);
    for (const p of patch.params) for (const v of [p.min, p.max]) {
      const unit = def.simulate(), d = Uint8Array.from(unit.state.edit), was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key);
      for (const m of p.send(v, ctx, d)) unit.handle(m); assert.deepEqual(unit.state.edit, d, p.key); if (p.bits) assert.ok(d.every((x, i) => i === p.offset || x === was[i]));
      if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key);
    }
  });
  test(`${name}: reading in one message or in many, storing with a copy, back again`, async () => {
    for (const pieces of [false, true]) {
      const unit = def.simulate(), put = [], split = (m) => { const p = def._test.parse(m); return pieces ? Array.from(p.data, (x, i) => def._test.set({ channel: m[2] }, p.slot, [x], i)) : [m]; };
      const api = { ctx, g: { entry: { id: 'x' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true, send: async (m) => unit.handle(m),
        request: async (b, ok, get) => { for (const r of unit.handle(b).flatMap(split)) if (ok(r)) return get(r); throw new Error('No reply'); } };
      const s = patch.slots, d = await s.fetch(api, 1, 3), slot = def === me5 ? 19 : 35, old = Uint8Array.from(unit.state.mem[slot]); assert.deepEqual(d, old); assert.deepEqual(unit.state.edit, old); assert.deepEqual(await patch.fetch(api), old);
      const mine = patch.init(), msgs = s.store(1, 3, ctx, mine); assert.equal(await def.beforeWrite(api, msgs, {}), true); assert.equal(put.length, pieces ? 0 : 1); for (const m of msgs) unit.handle(m);
      assert.equal(await s.stored(api, 1, 3, mine), true); await patch.actions[1].run(api); assert.deepEqual(unit.state.mem[slot], old);
      const step = def.fullDump[slot], got = unit.handle(step.bytes(ctx)).flatMap(split); assert.ok(got.every(step.accept)); assert.equal(step.expect(got.slice(0, -1)), false); assert.equal(step.expect(got), true); assert.equal(def.libraryItems(got).length, 1);
    }
    const shut = def.simulate(); shut.state.load = false; const was = Uint8Array.from(shut.state.mem[2]); for (const m of patch.slots.store(0, 2, ctx, patch.init())) shut.handle(m); assert.deepEqual(shut.state.mem[2], was);
  });
  test(`${name}: translator`, () => {
    for (let i = 0; i < 40; i++) { const d = def.simulate().state.mem[i], c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const back = patch.fromCommon({ ...c, extra: undefined }).data; for (const p of patch.params) { const v = readParam(back, p); assert.ok(v >= p.min && v <= p.max, p.key); } assert.deepEqual(Object.keys(patch.toCommon(back).effects).sort(), Object.keys(c.effects).sort()); }
  });
}
test('Manual mode of the ME-10 plays without a program change', async () => {
  const unit = me10.simulate(), s = me10.objects[0].slots; unit.state.mem[128][8] = 99; assert.deepEqual(s.recall(4, 0, ctx), []);
  await s.play({ ctx, send: async (m) => unit.handle(m), request: async (b, ok, get) => { const [r] = unit.handle(b); assert.ok(ok(r)); return get(r); } }, 4, 0); assert.equal(unit.state.edit[8], 99);
});
