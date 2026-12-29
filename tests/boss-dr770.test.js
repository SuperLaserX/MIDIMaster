// Boss DR-770: the printed messages, every byte has a setting, reading, sending with a copy, dumps, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { INSTRUMENTS, NUANCE, NOPAN, PRESETS } from '../js/devices/defs/boss-dr770.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 9 }, all = (n) => Array.from({ length: n }, (_, i) => i), [kit, glob] = def.objects, T = def._test;
const apiFor = (unit, put = [], cut = (m) => [m]) => ({ ctx, toast() {}, confirm: async () => true, send: async (m) => unit.handle(m), g: { demo: true, entry: { id: 'x' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } },
  request: async (b, ok, get) => { for (const r of unit.handle(b).flatMap(cut)) if (ok(r)) return get(r); throw new Error('No reply'); } });
const hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), state = (u, obj) => (obj === kit ? u.state.kits[u.state.sel] : u.state.global);

test('the printed messages, sizes and lists', () => {
  const p = kit.params.find((x) => x.key === 'inst2'), d = kit.init(); writeParam(d, p, 181); assert.deepEqual(p.send(181, ctx, d)[0], hex('F0 41 09 00 1C 12 00 00 02 00 0B 05 6E F7'));
  assert.deepEqual(T.KIT.ask(ctx, T.KIT.blocks[16]), hex('F0 41 09 00 1C 11 00 00 10 00 00 00 00 0C 64 F7'));
  assert.deepEqual(T.WHOLE.map((w) => T.ask(ctx, w[1], w[2]).slice(6, 14)), [hex('02 00 00 00 00 03 12 00'), hex('03 00 00 00 00 02 4E 30'), hex('04 00 00 00 00 05 37 28')]);
  assert.equal(T.KIT.size, 739); assert.equal(T.GLOBAL.size, 74); assert.equal(INSTRUMENTS.length, 256); assert.equal(new Set(INSTRUMENTS).size, 256); assert.equal(PRESETS.length, 64);
  assert.deepEqual([1, 47, 95, 141, 142, 188, 235, 236, 256].map((n) => INSTRUMENTS[n - 1]), ['AttckK', '808 K2', 'BrRlS1', 'RealT2', 'RingT1', 'Cowbel', 'JnglHH', 'HiQ', 'Off']);
  assert.deepEqual([1, 2, 17, 64, 95, 152, 157, 175, 245, 246, 252].map((n) => NUANCE(n - 1)), [true, false, false, false, false, true, false, true, true, false, true]); assert.equal(all(256).filter(NOPAN).length, 16); assert.ok(!all(256).some((i) => NOPAN(i) && NUANCE(i)));
  assert.deepEqual([...T.NOTE].sort((a, b) => a - b), all(55).map((i) => i + 27)); assert.deepEqual(kit.slots.recall(1, 63, ctx), [[0xc9, 127]]); assert.equal(T.KIT.addressOf(660 + 54), 128 * (128 + 54));
});
test('every byte has a setting, and each change reaches the unit alone', () => {
  for (const obj of [kit, glob]) {
    const seen = new Set(); for (const p of obj.params) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i); assert.deepEqual(all(obj === kit ? 732 : 74).filter((i) => !seen.has(i)), []); const unit = def.simulate();
    for (const p of obj.params) for (const v of [p.max, p.min]) { const d = Uint8Array.from(state(unit, obj)); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); for (const m of p.send(v, ctx, d)) unit.handle(m); assert.deepEqual(state(unit, obj), d, p.key); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key); }
  }
  const eq = kit.params.find((p) => p.key === 'eqh'); assert.deepEqual([0, 6, 12].map(eq.format), ['-12 dB', '0 dB', '+12 dB']);
});
test('names with arrows', () => { const unit = def.simulate(), d = kit.setName(kit.init(), 'a→b←~}z9'); assert.equal(kit.name(d), 'a→b← }z'); for (const m of kit.nameField.send(d, ctx)) unit.handle(m); assert.equal(kit.name(state(unit, kit)), 'a→b← }z'); });
test('reading in whole or single bytes, a copy before a send', async () => {
  const pieces = (m) => { const p = T.parse(m); return p.data.map((x, i) => T.set(ctx, p.at + i, [x])); };
  for (const cut of [(m) => [m], pieces]) { const unit = def.simulate(), api = apiFor(unit, [], cut); assert.deepEqual(await kit.fetch(api), state(unit, kit)); assert.deepEqual(await glob.fetch(api), unit.state.global); }
  const unit = def.simulate(), put = [], api = apiFor(unit, put), old = Uint8Array.from(state(unit, kit)), d = kit.setName(kit.init(), 'New'); d[0] ^= 1; const msgs = kit.sendAll.build(d, ctx);
  assert.equal(await def.beforeWrite(api, msgs.slice(-3), {}), true); assert.equal(put.length, 1); for (const m of msgs) unit.handle(m); assert.deepEqual(state(unit, kit), d); await kit.actions[1].run(api); assert.deepEqual(state(unit, kit).slice(-24), old.slice(-24));
});
test('kits are opened by their number, and not with PRG off', async () => {
  const unit = def.simulate(), api = apiFor(unit); assert.equal(kit.name(await kit.slots.fetch(api, 1, 4)), 'Kit 69'); assert.equal(kit.name(await kit.slots.fetch(api, 0, 63)), 'AcoBass'); unit.state.global[1] = 0; await assert.rejects(kit.slots.fetch(api, 1, 4), /PRG/);
});
test('complete dump, and back; damaged messages', () => {
  const unit = def.simulate(), got = []; for (const s of def.fullDump) { const r = unit.handle(s.bytes(ctx)); assert.ok(r.length && r.every(s.accept), s.label); assert.equal(s.expect(r), true, s.label); assert.equal(s.expect(r.slice(0, -1)), false); got.push(...r); }
  assert.ok(got.every((m) => def.recognise(m) && !def.skipOnSend(m) && m.length < 270)); const other = def.simulate(); for (const w of other.state.whole) w.fill(0); for (const m of got) other.handle(m); assert.deepEqual(other.state.whole, unit.state.whole);
  assert.deepEqual(kit.fromSyx(kit.sendAll.build(kit.init(), ctx)), kit.init()); assert.equal(def.libraryItems(got).length, 1); const bad = [...got[0]]; bad[bad.length - 2] ^= 1; assert.equal(T.parse(bad), null); assert.ok(def.skipOnSend(bad)); assert.ok(def.skipOnSend(T.set(ctx, 5 * 128 ** 3, [1])));
});
test('translator', () => {
  const d = def.simulate().state.kits[3], c = kit.toCommon(d); assert.deepEqual(kit.fromCommon(c).data, d); const back = kit.fromCommon({ ...c, extra: undefined }).data; assert.equal(kit.name(back), kit.name(d)); for (const p of kit.params) { const v = readParam(back, p); assert.ok(v >= p.min && v <= p.max, p.key); }
  assert.deepEqual(kit.toCommon(back).notes.map((n) => n.name), c.notes.map((n) => n.name));
});
