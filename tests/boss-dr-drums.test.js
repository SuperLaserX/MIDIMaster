// Boss DR-660 and DR-5: addresses of the manuals, every byte has a setting, reading, storing with a copy, dumps, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import dr660, { INSTRUMENTS as I660, NUANCE } from '../js/devices/defs/boss-dr660.js';
import dr5, { INSTRUMENTS as I5 } from '../js/devices/defs/boss-dr5.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2, deviceId: 2 }, all = (n) => Array.from({ length: n }, (_, i) => i);
const apiFor = (def, unit, put = [], cut = (m) => [m]) => ({ ctx, toast() {}, confirm: async () => true, send: async (m) => unit.handle(m), g: { demo: true, entry: { id: 'x' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } },
  request: async (b, ok, get) => { for (const r of unit.handle(b).flatMap(cut)) if (ok(r)) return get(r); throw new Error('No reply'); } });
const pieces = (def) => (m) => { const p = def._test.parse(m); return p.data.map((x, i) => def._test.set(ctx, p.at + i, [x])); };

test('addresses, sizes and lists as in the manuals', () => {
  assert.deepEqual(dr660._test.ask(ctx, dr660._test.WHOLE[0][1], 25600), [0xf0, 0x41, 2, 0x52, 0x11, 2, 0, 0, 0, 0, 1, 0x48, 0, 0x35, 0xf7]);
  assert.deepEqual(dr660._test.ask(ctx, 0, 28020).slice(9, 13), [0, 1, 0x5a, 0x74]); assert.deepEqual(dr660._test.ask(ctx, 0, 4000).slice(9, 13), [0, 0, 0x1f, 0x20]);
  assert.deepEqual(dr5._test.ask(ctx, dr5._test.KIT.blocks[2].at + 3 * 16384, 3).slice(3, 11), [0x65, 0x11, 3, 2, 0x1e, 0, 0, 3]);
  assert.equal(dr660._test.KIT.size, 738); assert.equal(dr5._test.KIT.size, 294); assert.equal(I660.length, 256); assert.equal(I5.length, 256);
  assert.deepEqual([I660[42], I660[178], I660[255], I5[82], I5[199]], ['TR808K', 'CrshC1', 'OFF', 'Ambo K', 'Cowbel']); assert.ok(NUANCE(0) && NUANCE(182) && !NUANCE(178) && !NUANCE(171));
  assert.deepEqual([...dr660._test.NOTE].sort((a, b) => a - b), all(55).map((i) => i + 27)); assert.equal(new Set(dr5._test.NOTE).size, 30);
  assert.deepEqual(dr5.objects[0].slots.recall(0, 15, ctx), [[0xc2, 119]]); assert.deepEqual(dr5.objects[0].slots.recall(1, 44, ctx), [[0xc2, 25]]); assert.deepEqual(dr660.objects[0].slots.recall(1, 31, ctx), [[0xc2, 95]]);
  const tune = dr5.objects[1].params.find((p) => p.key === 'tune'), d = dr5.objects[1].init(); assert.equal(readParam(d, tune), 1024); writeParam(d, tune, 2024); assert.deepEqual([...d.slice(0, 4)], [0, 7, 14, 8]);
});
for (const [title, def] of [['DR-660', dr660], ['DR-5', dr5]]) {
  const [kit, sys] = def.objects;
  test(`${title}: every byte has a setting, and each change reaches the unit`, () => {
    for (const [obj, state] of [[kit, (u) => u.state.kits[title === 'DR-5' ? 0 : u.state.sel]], [sys, (u) => u.state.global ?? u.state.system]]) {
      const seen = new Set(); for (const p of obj.params) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i);
      const last = obj === kit ? obj.size - kit.nameField.length : obj.size; assert.deepEqual(all(last).filter((i) => !seen.has(i)), []);
      const unit = def.simulate();
      for (const p of obj.params) for (const v of [p.max, p.min]) { const d = Uint8Array.from(state(unit)); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); for (const m of p.send(v, ctx, d)) unit.handle(m); assert.deepEqual(state(unit), d, p.key); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key); }
    }
    const unit = def.simulate(), d = kit.setName(kit.init(), 'Mine'); for (const m of kit.nameField.send(d, ctx)) unit.handle(m); assert.equal(kit.name(unit.state.kits[title === 'DR-5' ? 0 : 7]), 'Mine');
  });
  test(`${title}: reading in whole or single bytes, a copy before a store`, async () => {
    for (const cut of [(m) => [m], pieces(def)]) { const unit = def.simulate(), api = apiFor(def, unit, [], cut); assert.deepEqual(await kit.fetch(api), unit.state.kits[title === 'DR-5' ? 0 : 7]); assert.deepEqual(await sys.fetch(api), unit.state.global ?? unit.state.system); }
    const unit = def.simulate(), put = [], api = apiFor(def, unit, put), n = title === 'DR-5' ? 0 : 7, old = Uint8Array.from(unit.state.kits[n]), d = kit.setName(kit.init(), 'New'); d[0] ^= 1;
    const msgs = kit.sendAll.build(d, ctx), some = msgs.slice(-3); assert.equal(await def.beforeWrite(api, some, {}), true); assert.equal(put.length, 1); for (const m of msgs) unit.handle(m); assert.deepEqual(unit.state.kits[n], d);
    await kit.actions[1].run(api); assert.deepEqual(unit.state.kits[n].slice(-6), old.slice(-6));
  });
  test(`${title}: complete dump, and back`, () => {
    const unit = def.simulate(), got = [];
    for (const s of def.fullDump) { const r = unit.handle(s.bytes(ctx)); assert.ok(r.length && r.every(s.accept), s.label); if (s.expect) { assert.equal(s.expect(r), true, s.label); assert.equal(s.expect(r.slice(0, -1)), false); } got.push(...r); }
    assert.ok(got.every((m) => def.recognise(m) && !def.skipOnSend(m) && m.length < 270)); const other = def.simulate(); for (const w of other.state.whole) w.fill(0); for (const m of got) other.handle(m); assert.deepEqual(other.state.whole, unit.state.whole);
    if (title === 'DR-5') assert.equal(def.libraryItems(got).length, 17);
    assert.deepEqual(kit.fromSyx(kit.sendAll.build(kit.init(), ctx)), kit.init());
  });
  test(`${title}: translator`, () => {
    const d = def.simulate().state.kits[3], c = kit.toCommon(d); assert.deepEqual(kit.fromCommon(c).data, d); const back = kit.fromCommon({ ...c, extra: undefined }).data; assert.equal(kit.name(back), kit.name(d)); for (const p of kit.params) { const v = readParam(back, p); assert.ok(v >= p.min && v <= p.max, p.key); }
    for (let p = 0; p < c.notes.length; p++) assert.equal(kit.toCommon(back).notes[p].name, c.notes[p].name);
  });
}
test('DR-660: with PRG off no kit is read by mistake', async () => { const unit = dr660.simulate(); unit.state.global[1] = 0; await assert.rejects(dr660.objects[0].slots.fetch(apiFor(dr660, unit), 1, 4), /PRG/); unit.state.global[1] = 1; assert.equal(dr660.objects[0].name(await dr660.objects[0].slots.fetch(apiFor(dr660, unit), 1, 4)), 'Kit 11'); });
test('DR-5: changes go into the kit that was opened', async () => {
  const unit = dr5.simulate(), c = { ...ctx, loaded: new Set() }, api = { ...apiFor(dr5, unit), ctx: c }, [kit] = dr5.objects, d = await kit.slots.fetch(api, 0, 5), p = kit.params.find((x) => x.key === 'level3'); assert.equal(unit.state.program, 109); writeParam(d, p, 2); for (const m of p.send(2, c, d)) unit.handle(m);
  assert.deepEqual(unit.state.kits[5], d); const mine = kit.init(); for (const m of kit.slots.store(0, 9, c, mine)) unit.handle(m); assert.equal(await kit.slots.stored(api, 0, 9, mine), true); assert.equal(await kit.slots.fetchName(api, 0, 9), 'Init');
});
