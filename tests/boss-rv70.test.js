// Boss RV-70: example 1 of its MIDI document, the tables, every setting once, storing, system, dump, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { ALGOS, placesOf, limits, parse, gather } from '../js/devices/defs/boss-rv70.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0 }, [prog, system] = def.objects, T = def._test, p = (k) => prog.params.find((x) => x.key === k), hex = (m) => Buffer.from(m).toString('hex');
const apiOf = (unit, more = {}) => ({ ctx, g: { demo: true, entry: { id: 'x' }, host: { library: { put: async () => {} } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true, send: async (m) => unit.handle(m),
  request: async (b, ok, get) => { for (const r of unit.handle(b)) if (ok(r)) return get(r); throw new Error('No reply'); }, ...more });

test('messages as printed: example 1, addresses, places', () => {
  const d = T.init(0); writeParam(d, p('lg'), -12); assert.equal(hex(p('lg').send(-12, ctx, d)[0]), 'f0410069122002000d00040f0f0f20f7');
  assert.equal(parse([0xf0, 0x41, 0, 0x69, 0x12, 0x10, 0x20, 0x7a, 2, 1, 0, 7, 9, 4, 0x3f, 0xf7]).slot, 14); // example 3: program 15, place 21
  assert.deepEqual(T.askProgram(ctx, 0).slice(5, 11), [0, 4, 0, 0, 1, 0x54]); assert.deepEqual(T.askProgram(ctx, 196).slice(5, 8), [3, 0x0c, 0]); assert.deepEqual(T.askProgram(ctx, 198).slice(5, 8), [3, 0x10, 0]);
  assert.deepEqual([0, 6, 7].map((a) => placesOf(a).length), [21, 34, 29]); assert.deepEqual([placesOf(6)[13], placesOf(6)[33], placesOf(9)[11], placesOf(9)[28]], [30, 47, 29, 48]);
  assert.deepEqual([limits(0, 0), limits(3, 0), limits(5, 0), limits(8, 1), limits(1, 10), limits(6, 11)], [[56, 326], [1, 10], [1, 8], [0, 200], [0, 0], [0, 100]]);
  for (let a = 0; a < 11; a++) { assert.equal(new Set(placesOf(a)).size, placesOf(a).length); const w = T.wire(T.init(a)); assert.equal(w.length, 212); assert.ok(w.every((x) => x < 16)); assert.ok(T.alike(T.unwire(w), T.init(a))); }
});
test('every setting of every algorithm reaches the unit, with its ends and its text', () => {
  for (let a = 0; a < 11; a++) for (const x of prog.params.slice(1)) {
    const d0 = T.init(a), v0 = x.dynamic(d0); if (v0.hidden) { assert.ok(!placesOf(a).includes(T.K[x.key]) || limits(a, T.K[x.key])[1] === 0); assert.ok(true); continue; }
    const q = { ...x, ...v0 }, unit = def.simulate(); for (const m of T.play(d0, ctx)) unit.handle(m); assert.ok(T.alike(unit.state.edit, d0), ALGOS[a]);
    for (const v of q.options ? q.options.map((o) => o[0]) : [q.min, q.max]) { const d = Uint8Array.from(d0); writeParam(d, x, v); assert.equal(readParam(d, x), v, x.key); for (const m of x.send(v, ctx, d)) unit.handle(m); assert.ok(T.alike(unit.state.edit, d), `${ALGOS[a]} ${x.key}`); if (q.format) assert.ok(Math.abs(q.parse(q.format(v)) - v) <= (v > 9999 ? 50 : v > 999 ? 5 : 0), `${x.key} ${q.format(v)}`); }
  }
});
test('another algorithm: shared settings stay, all values fit', () => {
  const d = T.init(0); T.put(d, T.K.pre, 390); T.put(d, T.K.time, 777); writeParam(d, p('algorithm'), 8); assert.equal(T.get(d, T.K.time), 777); assert.ok(T.get(d, T.K.pre) <= 200); assert.ok(T.get(d, 0) <= 10);
  const unit = def.simulate(); for (const m of p('algorithm').send(8, ctx, d)) unit.handle(m); assert.ok(T.alike(unit.state.edit, d));
});
test('reading, storing with a copy, back again, damaged messages', async () => {
  const unit = def.simulate(), api = apiOf(unit), s = prog.slots; assert.ok(T.alike(await prog.fetch(api), unit.state.edit)); const old = Uint8Array.from(unit.state.mem[150]); assert.ok(T.alike(await s.fetch(api, 1, 50), old)); assert.ok(T.alike(unit.state.edit, old));
  const mine = T.init(6), msgs = s.store(1, 50, ctx, mine); assert.equal(msgs.length, 2); assert.match(s.storeQuestion(1, 50, ctx, mine), /program 151.*does not prove.*compares/); assert.equal(await def.beforeWrite(api, msgs, {}), true); for (const m of msgs) unit.handle(m); assert.equal(await s.stored(api, 1, 50, mine), true); await prog.actions[1].run(api); assert.ok(T.alike(unit.state.mem[150], old));
  const bad = [...msgs[0]]; bad[bad.length - 2] ^= 1; assert.equal(parse(bad), null); assert.ok(def.skipOnSend(bad));
  const cut = [T.set(ctx, 0x200, T.wire(mine).slice(0, 100)), T.set(ctx, 0x264, T.wire(mine).slice(100))]; assert.ok(T.alike(gather(cut)[0].data, mine)); assert.equal(gather(cut.slice(1)).length, 0);
  const split = (m) => { const out = []; let at = 0; m.forEach((x, i) => { if (x === 0xf7) { out.push(m.slice(at, i + 1)); at = i + 1; } }); return out; }; assert.ok(T.alike(prog.fromSyx(split(prog.toSyx(mine, ctx))), mine));
});
test('system: live, whole, from a file; complete dump', async () => {
  const unit = def.simulate(), api = apiOf(unit), d = await system.fetch(api), m9 = system.params.find((x) => x.key === 'map9'); writeParam(d, m9, 198); const [m] = m9.send(198, ctx, d); assert.deepEqual(m.slice(5, 10), [0x10, 1, 0x12, 6, 12]); unit.handle(m); assert.equal(unit.state.system[11], 198); unit.handle([0xc0, 9]); assert.ok(T.alike(unit.state.edit, unit.state.mem[198]));
  d[0] = 0; for (const x of system.sendAll.build(d, ctx)) unit.handle(x); assert.deepEqual(unit.state.system, d);
  const all = []; for (const step of def.fullDump) { const r = unit.handle(step.bytes(ctx)).filter(step.accept); assert.ok(step.expect(r), step.label); assert.ok(r.every((x) => def.recognise(x) && def.describe(x))); all.push(...r); }
  const items = def.libraryItems(all); assert.equal(items.length, 200); assert.deepEqual(items[199].data, d); const other = def.simulate(); for (const x of items.flatMap((i) => i.msgs)) other.handle(x); assert.deepEqual(other.state.system, d); assert.ok(other.state.mem.every((x, i) => T.alike(x, unit.state.mem[i])));
});
test('translator', () => {
  for (let i = 0; i < 11; i++) { const d = T.init(i), c = prog.toCommon(d); assert.deepEqual(prog.fromCommon(c).data, d); const back = prog.fromCommon({ ...c, extra: undefined }).data; prog.toCommon(back); assert.equal(back[0] === 6, i === 6); }
  const x = prog.fromCommon({ name: 'A', effects: { delay: { type: 'Delay', ms: 300, level: 0.5, feedback: 0.3 }, reverb: { type: 'Hall', seconds: 2, level: 0.4 } } }).data, e = prog.toCommon(x).effects; assert.equal(e.delay.ms, 300); assert.equal(e.reverb.seconds, 2); assert.equal(e.reverb.type, 'Hall');
});
