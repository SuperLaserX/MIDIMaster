// Zoom 9030: the packing of the manual, module switches, patches kept whole, stores with a copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { M, kind, pack, unpack } from '../js/devices/defs/zoom-9030.js';

const [modules, patch] = def.objects, ctx = { channel: 2 };
test('packing and sizes as in the manual', () => {
  assert.deepEqual(pack([0x80, 0x01, 0xff]), [0b101, 0, 1, 0x7f]); const d = Uint8Array.from({ length: 129 }, (_, i) => (i * 73) & 255); assert.deepEqual(unpack(pack(d)), d);
  assert.equal(pack(d).length, 148); assert.equal(pack(new Uint8Array(12900)).length, 14743); assert.deepEqual(M.store(98), [0xf0, 0x52, 0x7f, 3, 0x12, 99, 0xf7]);
  assert.equal(kind([0xf0, 0x52, 0, 5, 0x11, 0xf7]), null); assert.equal(kind(M.now(d).slice(0, -2)), null); assert.ok(def.skipOnSend([0xf0, 0x52, 0, 3, 0x33, 0xf7]));
});
test('module switches', () => {
  assert.deepEqual(modules.params.map((p) => p.send(127, ctx)[0]), [70, 71, 72, 73, 74, 75, 76, 78, 77, 91, 7].map((c) => [0xb2, c, 127]));
  assert.equal(modules.sendAll.build(modules.init(), ctx).length, 11); const d = modules.receive([0xb2, 72, 0], modules.init(), ctx); assert.notDeepEqual(d, modules.init()); assert.equal(modules.receive([0xb1, 72, 0], d, ctx), null);
});
test('a patch is read, sent and stored; all patches are kept first and can be put back', async () => {
  const unit = def.simulate(), put = [], ask = (b, ok, get) => { const r = unit.handle(b).find(ok); if (!r) throw new Error('none'); return get(r); };
  const api = { ctx, g: { entry: { id: 'zoom-9030' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true, form: async () => ({ n: '41' }), request: async (...a) => ask(...a) };
  const d = ask(patch.request(), patch.match, patch.decode); assert.deepEqual(d, unit.state.edit); assert.deepEqual(patch.fromSyx([patch.toSyx(d)]), d); assert.deepEqual(patch.sendAll.build(patch.init()), []);
  const all = Uint8Array.from(unit.state.all), mine = d.map((x) => x ^ 0x55); for (const m of patch.sendAll.build(mine)) unit.handle(m);
  await patch.actions[0].run(api); assert.deepEqual(unit.state.all.slice(41 * 129, 42 * 129), mine); assert.deepEqual(unpack(put[0].bytes.slice(5, -1)), all);
  await patch.actions[1].run(api); assert.deepEqual(unit.state.all, all); assert.equal(def.libraryItems([M.now(d)]).length, 1);
});
