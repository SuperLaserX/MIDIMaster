// Roland RD-600: messages and values of the manual, every setting once, tones shared by parts, setups, system, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-rd600.js';
import { TONES, EFX } from '../js/devices/defs/roland-rd600-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';

const ctx = { deviceId: 0x10 }, [setup, system] = def.objects, T = def._test, p = (k, o = setup) => o.params.find((x) => x.key === k), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const client = (unit) => ({ request: async (bytes, { collect }) => { for (const r of unit.handle(Uint8Array.from(bytes))) collect({ raw: Uint8Array.from(r) }); }, send: async (m) => unit.handle(m) });
const apiOf = (unit) => ({ ctx, g: { demo: true, client: client(unit) }, send: async (m) => unit.handle(m) });

test('the two example messages of the manual (p. 72)', () => {
  const d = setup.init(); writeParam(d, p('fx_0'), 0);
  assert.equal(hex(p('fx_0').send(0, ctx, d)), 'f0 41 10 00 09 12 01 00 30 00 00 4f f7');
  assert.equal(hex(T.ask(ctx, T.NOW[6].address, 9)), 'f0 41 10 00 09 11 01 00 21 00 00 00 00 09 55 f7'); // printed as 20 01: one byte apart would overlap, the checksum is the same
  assert.equal(TONES[73], 'SA E.Grand 2'); assert.equal(p('p0_0').options[73][1], 'B22 SA E.Grand 2'); // program 74 is B22
});
test('lists have the lengths of the manual', () => {
  assert.equal(TONES.length, 128); assert.equal(new Set(TONES).size, 128); assert.equal(EFX.length, 41); assert.equal(TONES[125], 'Standard Set');
  const f = (k, v, o) => p(k, o).format(v); assert.deepEqual([f('s_1', 1, system), f('s_1', 64, system), f('s_1', 127, system)], ['427.4 Hz', '440.0 Hz', '452.6 Hz']); assert.deepEqual([f('i0_0', 21), f('i0_0', 108)], ['A0', 'C8']);
  assert.deepEqual([f('p0t0', 0), f('p0t0', 64), f('p0t0', 127), f('p0t6', 16), f('i0_4', 112), f('c_3', 28)], ['L64', '0', '63R', '-48', '+48', '-36']); assert.equal(T.STORED(63).at(0).address, addrToInt([2, 63, 0, 0]));
});
test('every setting reaches the unit', () => {
  for (const o of [setup, system]) {
    assert.equal(new Set(o.params.map((x) => x.key)).size, o.params.length);
    for (const x of o.params) for (const v of x.options ? x.options.map((q) => q[0]) : [x.min, x.max]) {
      if (x.key === 's_0') continue;
      const unit = def.simulate(), start = o === setup ? T.demoSetup(3) : o.init(), key = o === setup ? 'now' : 'system'; unit.state[key] = Uint8Array.from(start);
      const d = Uint8Array.from(start); writeParam(d, x, v); assert.equal(readParam(d, x), v, x.key);
      for (const m of [x.send(v, ctx, d)].flat(typeof x.send(v, ctx, d)[0] === 'number' ? 0 : 1)) unit.handle(m);
      assert.deepEqual(unit.state[key], d, `${x.key} ${v}`);
    }
  }
});
test('parts with the same tone share its settings; EFX goes to the EFX that plays too', () => {
  const d = setup.init(); writeParam(d, p('p3_0'), 0); writeParam(d, p('p3t0'), 20); assert.equal(readParam(d, p('p0t0')), 20); assert.equal(d[T.KNOWN], 1);
  assert.equal(p('p0t13').send(5, ctx, d).length, 2); assert.equal(p('p1t13').send(5, ctx, d).length, 1); assert.equal(parseDt1(p('p0t13').send(5, ctx, d)[1], [0, 9]).data[0], 5);
  writeParam(d, p('p0t11'), 1); assert.equal(p('p0t14').dynamic(d).label, 'Amp type'); writeParam(d, p('p0t11'), 40); assert.equal(p('p0t14').dynamic(d).hidden, true);
});
test('reading, sending, storing and selecting', async () => {
  const unit = def.simulate(), api = apiOf(unit), now = await setup.fetch(api); assert.deepEqual(now, unit.state.now); assert.equal(now.slice(T.KNOWN).reduce((a, b) => a + b, 0), 128);
  const s = await setup.slots.fetch(api, 0, 9); assert.deepEqual(s, T.demoSetup(9)); assert.equal(await setup.slots.fetchName(api, 0, 10), T.title(T.demoSetup(10)));
  // a setup from memory writes only the tones it knows
  const before = Uint8Array.from(unit.state.now), msgs = setup.sendAll.build(s, ctx); for (const m of msgs) unit.handle(m); assert.ok(msgs.every((m) => m.length <= 128 + 12));
  for (let n = 0; n < 128; n++) assert.deepEqual(unit.state.now.slice(T.toneAt(n), T.toneAt(n) + 15), (s[T.KNOWN + n] ? s : before).slice(T.toneAt(n), T.toneAt(n) + 15)); assert.deepEqual(unit.state.now.slice(0, T.toneAt(0)), s.slice(0, T.toneAt(0)));
  const mine = T.demoSetup(21); for (const m of setup.slots.store(0, 5, ctx, mine)) unit.handle(m); assert.deepEqual(await setup.slots.fetch(api, 0, 5), mine); assert.deepEqual(unit.state.mem[6], T.demoSetup(6));
  unit.handle(setup.slots.recall(0, 5, ctx)); assert.deepEqual(unit.state.now.slice(0, T.toneAt(0)), mine.slice(0, T.toneAt(0))); assert.equal(unit.state.system[0], 5);
});
test('files and complete dumps', () => {
  const unit = def.simulate(), all = [];
  for (const step of def.fullDump) { const b = step.bytes(ctx), l = (typeof b[0] === 'number' ? [b] : b).flatMap((m) => unit.handle(m)); assert.equal(l.length, step.expect, step.label); for (const m of l) { assert.ok(step.accept(m) && def.recognise(m)); assert.ok(def.describe(m)); } all.push(...l); }
  const items = def.libraryItems(all); assert.equal(items.length, 66); assert.deepEqual(items.find((x) => x.label === 'Setup S88').data, T.demoSetup(63)); assert.deepEqual(items[0].data, unit.state.now);
  const d = T.demoSetup(7), back = setup.fromSyx(setup.sendAll.build(d, ctx)); assert.deepEqual(back, d); assert.equal(setup.fromSyx([p('c_1').send(1, ctx, d)]), null);
  const sys = system.init(); sys[1] = 70; assert.deepEqual(system.fromSyx(system.sendAll.build(sys, ctx)), sys);
});
test('values out of range from a file', () => { const d = T.safe(new Uint8Array(T.SIZE).fill(127)); for (const x of setup.params) { const v = readParam(d, x); assert.ok(v >= (x.min ?? 0) && v <= (x.max ?? x.options.length - 1), x.key); } });
test('translator', () => {
  for (let i = 0; i < 12; i++) { const d = T.demoSetup(i), c = setup.toCommon(d); assert.deepEqual(setup.fromCommon(c).data, d); assert.equal(T.title(setup.fromCommon({ ...c, extra: undefined }).data), T.title(d)); }
  const { data: d, report } = setup.fromCommon({ kind: 'patch', name: 'x', osc: [{ wave: 'saw' }, { wave: 'rom:Warm Strings', coarse: 12, level: 0.5 }], effects: { reverb: { type: 'Room', level: 0.5 }, modulation: { type: 'Phaser', level: 1 } } });
  assert.equal(T.title(d), 'Sawteeth + Warm Strings'); assert.equal(d[T.FX_OFF], 0); assert.equal(readParam(d, p('p0t11')), 3); assert.equal(readParam(d, p('i1_4')), 76); assert.ok(report.approximated.length);
});
