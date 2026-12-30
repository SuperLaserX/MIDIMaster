// Roland GP-8 and GP-16: messages of the manuals, every setting once, names, slots, copies before a store, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import gp8 from '../js/devices/defs/roland-gp8.js';
import gp16 from '../js/devices/defs/roland-gp16.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0 };
test('addresses and sums as in the manuals', () => {
  assert.deepEqual(gp8._test.ask(ctx, 0).slice(5, 9), [0x40, 0, 0, 50]); assert.deepEqual(gp8._test.ask(ctx, 127).slice(5, 7), [0x7f, 0x40]);
  // GP-16 owner's manual p. 73 and 74: ask for the output channel of patch B-1-1, all effects off, sound change request
  assert.deepEqual(gp16._test.parse([0xf0, 0x41, 0, 0x2a, 0x11, 1, 0x40, 0x63, 0, 0, 1, 0x5b, 0xf7]), { cmd: 0x11, slot: 64, at: 0x63, data: [0, 0, 1] });
  assert.deepEqual(gp16._test.set(ctx, -1, [0, 0], 0x0d), [0xf0, 0x41, 0, 0x2a, 0x12, 0, 0, 0x0d, 0, 0, 0x73, 0xf7]);
  assert.deepEqual(gp16.objects[0].sendAll.build(gp16.objects[0].init(), ctx).at(-1), [0xf0, 0x41, 0, 0x2a, 0x12, 0, 0, 0x75, 0, 0x0b, 0xf7]);
  for (const a of [1, 3, 5, 7, 9, 15]) assert.equal(gp16._test.parse([0xf0, 0x41, 0, 0x2a, 0x12, a, 5, 0, 1, 0, 0xf7]).slot, 5); assert.equal(gp16._test.parse([0xf0, 0x41, 0, 0x2a, 0x12, 2, 5, 0, 1, 0, 0xf7]), null);
  for (const def of [gp8, gp16]) { for (let s = -1; s < def.fullDump.length; s++) assert.equal(def._test.parse(def._test.ask(ctx, s)).slot, s); assert.equal(def.objects[0].slots.slotLabel(1, 63), 'B-8-8'); }
});
test('GP-16: the request to play the changed patch is known: a file that holds it goes back whole', () => {
  const m = [0xf0, 0x41, 3, 0x2a, 0x12, 0, 0, 0x75, 0, 0x0b, 0xf7], p = gp16.objects[0].params.find((x) => x.key === 'target');
  assert.equal(gp16.skipOnSend(m, ctx), null); assert.match(gp16.describe(m), /changed patch/); for (const x of p.send(0, ctx, gp16.objects[0].init())) assert.equal(gp16.skipOnSend(x, ctx), null);
  assert.match(gp16.skipOnSend([0xf0, 0x41, 3, 0x2a, 0x12, 0, 0, 0x76, 0, 0x0a, 0xf7], ctx), /not one of the unit/); assert.equal(gp8.describe(gp8._test.ask(ctx, 0)).includes('changed'), false);
});
test('the lists of what the pedal moves are as long as in the manuals', () => {
  const o8 = gp8.objects[0].params.find((p) => p.key === 'ev5').options, o16 = gp16.objects[0].params.find((p) => p.key === 'target').options;
  assert.equal(o8.length, 28); assert.equal(o8[27][1], 'Master volume'); assert.equal(o8[1][1], 'Dynamic filter: Sensitivity');
  assert.equal(o16.length, 72); for (const [n, t] of [[8, 'Overdrive: Drive'], [20, 'Parametric equalizer: High frequency'], [44, 'Pitch shifter: Balance'], [49, 'Space-D: Space-D mode'], [53, 'Tap delay: Center tap'], [61, 'Reverb: Decay'], [66, 'Line out filter: Presence'], [70, 'Master volume']]) assert.equal(o16.find((x) => x[0] === n)[1], t);
});
for (const [def, spare] of [[gp8, [49]], [gp16, [5, 11, 116]]]) {
  const [patch] = def.objects, name = patch.sendAll.label;
  test(`${name}: every byte has a setting, and each change reaches the unit`, () => {
    const seen = new Set(); for (const p of patch.params) for (let i = 0; i < (p.key[0] === 'o' && p.bytes ? 5 : p.size ?? 1); i++) seen.add(p.offset + i); const at = def === gp8 ? 0x21 : 0x64; for (let i = 0; i < 16; i++) seen.add(at + i);
    assert.deepEqual(Array.from({ length: patch.size }, (_, i) => i).filter((i) => !seen.has(i)), spare);
    for (const p of patch.params) for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max]) {
      const unit = def.simulate(), d = Uint8Array.from(unit.state.edit); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key);
      for (const m of p.send(v, ctx, d)) unit.handle(m); assert.deepEqual(unit.state.edit, d, p.key); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key);
    }
    for (const p of patch.params.filter((x) => x.format && x.parse)) for (let v = p.min; v <= p.max; v++) assert.equal(p.parse(p.format(v)), v, `${p.key} ${v}`);
    const unit = def.simulate(), d = Uint8Array.from(unit.state.edit); patch.nameField.set(d, 'My sound'); for (const m of patch.nameField.send(d, ctx)) unit.handle(m); assert.equal(patch.name(unit.state.edit), 'My sound');
  });
  test(`${name}: reading, storing with a copy, back again`, async () => {
    const unit = def.simulate(), put = [], send = async (m) => unit.handle(m), api = { ctx, g: { entry: { id: 'x' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send } }, toast() {}, confirm: async () => true, send,
      request: async (b, ok, get) => { for (const r of unit.handle(b)) if (ok(r)) return get(r); throw new Error('No reply'); } };
    const s = patch.slots, old = Uint8Array.from(unit.state.mem[67]); assert.deepEqual(await s.fetch(api, 1, 3), old); assert.deepEqual(unit.state.edit, old); assert.deepEqual(await patch.fetch(api), old); assert.equal(await s.fetchName(api, 1, 3), 'Demo 68');
    const mine = patch.init(), msgs = s.store(1, 3, ctx, mine); assert.equal(await def.beforeWrite(api, msgs, {}), true); assert.equal(put.length, 1); for (const m of msgs) unit.handle(m); assert.equal(await s.stored(api, 1, 3, mine), true);
    await patch.actions[1].run(api); assert.deepEqual(unit.state.mem[67], old); assert.equal(def.libraryItems(unit.handle(def.fullDump[67].bytes(ctx))).length, 1);
  });
  test(`${name}: translator`, () => {
    for (let i = 0; i < 40; i++) { const d = def.simulate().state.mem[i], c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const back = patch.fromCommon({ ...c, extra: undefined }).data; assert.equal(patch.name(back), `Demo ${i + 1}`); for (const p of patch.params) { const v = readParam(back, p); assert.ok(p.options ? p.options.some((o) => o[0] === v) : v >= p.min && v <= p.max, p.key); } assert.deepEqual(Object.keys(patch.toCommon(back).effects).sort(), Object.keys(c.effects).sort()); }
  });
}
test('GP-16: a new effect in the order changes places with the old one', () => {
  const d = gp16.objects[0].init(), p = (k) => gp16.objects[0].params.find((x) => x.key === k); writeParam(d, p('o0'), 3); writeParam(d, p('o10'), 6);
  assert.deepEqual([...d.slice(0, 12)], [3, 1, 2, 0, 4, 5, 10, 7, 8, 9, 6, 11]);
});
