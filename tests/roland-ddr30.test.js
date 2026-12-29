// Roland DDR-30 (js/devices/defs/roland-ddr30*.js): messages, settings, reading, storing, library, translator. All from its manual: no emulator and no unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const { def, _test } = await import('../js/devices/defs/roland-ddr30.js'), { P } = _test, { readParam, writeParam, formatParam } = await import('../js/core/model/memmap.js');
const [kit, sound] = def.objects, { upTo } = P, hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), list = (x) => (typeof x[0] === 'number' ? [x] : x), param = (o, k) => o.params.find((p) => p.key === k);

/** The demo unit; ctx is new at every use, as in the app. */
const bench = () => {
  const unit = def.simulate(), data = {}, sent = [], got = [];
  const send = (out) => { for (const m of list(out)) { sent.push(m); got.push(...unit.handle(m)); } };
  const client = { request: async (m, { match }) => { sent.push([...m]); const r = unit.handle(m).find((x) => match(null, x)); if (!r) throw new Error('No reply'); return { raw: r }; } };
  const g = { client, objectData: data, get ctx() { return { channel: 4, data }; } };
  return { unit, g, sent, got, send, api: { g, get ctx() { return g.ctx; }, send } };
};

test('messages as the manual prints them', () => {
  assert.deepEqual(P.ask(4, 0, 7), hex('F0 41 34 04 22 20 01 00 07 01 F7')); assert.deepEqual(P.store(4, null, 31), hex('F0 41 34 04 22 30 00 00 1F 02 F7'));
  assert.deepEqual(P.change(0, 5, 10, 24), hex('F0 41 36 00 22 20 06 0A 18 F7')); assert.deepEqual(P.all(0, null, [0, 1, 2, 3, 4, 5]), hex('F0 41 35 00 22 30 00 00 01 02 03 04 05 F7'));
  assert.deepEqual([P.setNo(0), P.setNo(31), P.soundNo(2, 7)], ['11', '48', 'TM1-8']);
  for (const bad of ['F0 41 34 04 22 20 07 00 07 01 F7', 'F0 41 34 04 22 20 01 00 08 01 F7', 'F0 41 36 00 22 20 06 10 18 F7', 'F0 41 36 00 22 30 00 02 08 F7', 'F0 41 35 00 22 30 00 00 01 F7']) assert.equal(P.parse(hex(bad)), null, bad);
  const block = [6, ...Array(192).fill(3)], sum = (128 - (block.reduce((a, b) => a + b) % 128)) % 128; assert.equal(P.parse([...hex('F0 41 42 00 22'), ...block, sum, 0xf7]).k, 6); assert.equal(P.parse([...hex('F0 41 42 00 22'), ...block, sum ^ 1, 0xf7]), null);
  assert.equal(def.recognise(hex('F0 41 43 00 22 F7')), false); assert.match(def.describe(hex('F0 41 43 00 22 F7')), /taken/); assert.match(def.describe(P.store(0, 1, 2)), /store as drum sound SD-3/);
});

test('settings: each byte once, every value kept, numbers as the display shows them', () => {
  for (const [o, first] of [[kit, P.firstKit()], [sound, P.firstSound(3)]]) {
    assert.deepEqual(o.params.map((p) => p.offset).sort((a, b) => a - b), upTo(o.size)); assert.equal(new Set(o.params.map((p) => p.key)).size, o.size);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : upTo(p.max - p.min + 1).map((i) => i + p.min)) { const d = first.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(d.every((x, i) => i === p.offset || x === first[i])); }
  }
  const d = P.firstSound(0), raw = (k, v) => { const p = param(sound, k); writeParam(d, p, v); return d[p.offset]; };
  assert.deepEqual([raw('pitch', -24), raw('pitch', 24), raw('source', 1), raw('decay', 1), raw('decay', 99), raw('level', 99), raw('treble', -6), raw('bass', 6)], [48, 0, 0, 0, 98, 99, 0, 12]); assert.equal(formatParam(param(sound, 'pitch'), 5), '+5');
});

test('reading a set and its sounds; a change is one message; another sound comes from the unit', async () => {
  const x = bench(), d = await kit.slots.fetch(x.api, 1, 2); assert.equal(x.sent.length, 7); assert.deepEqual([...d.slice(0, 6)], [...x.unit.memory.sets[10]]); for (const v of upTo(6)) assert.deepEqual(P.soundOf(d, v), x.unit.memory.sounds[v][d[v]]);
  assert.deepEqual(await kit.fetch(x.api), d); assert.deepEqual(kit.slots.recall(3, 7, x.g.ctx), [0xc4, 31]); assert.equal((await kit.fetch(x.api))[0], x.unit.memory.sets[31][0]);
  const e = await kit.slots.fetch(x.api, 0, 0); for (const p of kit.params.filter((q) => q.offset >= 6)) { const v = p.options ? 2 : readParam(e, p) === p.max ? p.min : p.max; writeParam(e, p, v); x.send(kit.sendParam(p, v, e, x.g.ctx)); } assert.deepEqual(x.unit.use.sounds.flatMap((s) => [...s]), [...e.slice(6)]);
  x.got.length = 0; e[2] = 5; x.send(kit.sendParam(param(kit, '2.sound'), 5, e, x.g.ctx)); assert.equal(x.got.length, 1); const f = kit.receive(x.got[0], e); assert.deepEqual(P.soundOf(f, 2), x.unit.memory.sounds[2][5]); assert.deepEqual(P.soundOf(f, 1), P.soundOf(e, 1));
  x.send(kit.sendAll.build(d, x.g.ctx)); assert.deepEqual([...x.unit.use.set, ...x.unit.use.sounds.flatMap((s) => [...s])], [...d]);
});

test('store: a set with the sounds that are new, a sound in another place', async () => {
  const x = bench(), before = JSON.stringify(x.unit.memory.sounds), d = await kit.slots.fetch(x.api, 0, 1); assert.match(kit.slots.storeQuestion(2, 3, x.g.ctx, d), /drum set 34\? This replaces the set\.$/);
  x.send(kit.slots.store(2, 3, x.g.ctx, d)); assert.deepEqual([...x.unit.memory.sets[19]], [...d.slice(0, 6)]); assert.equal(JSON.stringify(x.unit.memory.sounds), before);
  writeParam(d, param(kit, '1.level'), 7); assert.match(kit.slots.storeQuestion(2, 4, x.g.ctx, d), /the drum sound SD-2, which other sets/); x.send(kit.slots.store(2, 4, x.g.ctx, d)); assert.deepEqual(x.unit.memory.sounds[1][1], P.soundOf(d, 1)); assert.deepEqual([...x.unit.memory.sets[20]], [...d.slice(0, 6)]);
  const s = await sound.slots.fetch(x.api, 4, 6); assert.equal(s[0], 4); x.g.objectData.sound = s; assert.deepEqual(await sound.fetch(x.api), s); x.send(sound.slots.store(2, 0, x.g.ctx, s)); assert.deepEqual(x.unit.memory.sounds[2][0], s.slice(1));
  s[0] = 1; x.send(sound.sendParam(param(sound, 'voice'), 1, s, x.g.ctx)); assert.deepEqual(x.unit.use.sounds[1], s.slice(1));
});

test('a complete dump: 32 sets, back into another unit', async () => {
  const x = bench(), msgs = def.fullDump.flatMap((s) => { const m = s.bytes(x.g.ctx), r = x.unit.handle(m); assert.ok(r.length === 1 && s.accept(r[0])); return [Uint8Array.from(m), ...r]; }); assert.equal(msgs.length, 160);
  const items = def.libraryItems(msgs); assert.equal(items.filter((i) => i.object === 'kit').length, 32); assert.ok(items.every((i) => i.object)); assert.match(def.sendQuestion(msgs), /48 drum sounds and 32 drum sets/);
  const y = bench(); y.unit.memory.sounds.forEach((l) => l.forEach((d) => d.fill(0))); y.unit.memory.sets.forEach((s) => s.fill(0)); y.send(def.tidySend(msgs, { channel: 9 })); assert.ok(y.sent.every((m) => m[3] === 9));
  assert.deepEqual(y.unit.memory.sounds, x.unit.memory.sounds); assert.deepEqual(y.unit.memory.sets, x.unit.memory.sets);
  for (const i of [items[3], items.at(-1)]) { const again = def.libraryItems(i.msgs); assert.equal(again.length, 1); assert.equal(again[0].label, i.label); assert.deepEqual(again[0].data, i.data); }
  const now = def.libraryItems(kit.sendAll.build(items[3].data, {})); assert.equal(now[0].label, 'Drum set in use'); assert.deepEqual(now[0].data, items[3].data); assert.equal(def.sendQuestion(now[0].msgs), null);
});

test('translator', () => {
  const d = P.firstKit(); d[7] = 33; assert.deepEqual(kit.fromCommon(kit.toCommon(d), P.firstKit()).data, d); const s = P.firstSound(4); s[3] = 9; assert.deepEqual(sound.fromCommon(sound.toCommon(s), P.firstSound(0)).data, s);
  const into = kit.fromCommon(sound.toCommon(s), P.firstKit()).data; assert.deepEqual(P.soundOf(into, 4), s.slice(1));
  const far = kit.fromCommon({ model: 1, kind: 'rhythm', name: 'Kit', notes: [{ note: 36, level: 1, coarse: -3 }, { note: 38, level: 0.5 }, { note: 41, level: 0.2 }, { note: 42, level: 1 }] }, P.firstKit()); assert.deepEqual([readParam(far.data, param(kit, '0.level')), readParam(far.data, param(kit, '0.pitch')), readParam(far.data, param(kit, '1.level')), readParam(far.data, param(kit, '5.level'))], [99, -3, 50, 20]); assert.ok(far.report.dropped.some((t) => /1 more drum/.test(t)));
  const plain = kit.toCommon(d); delete plain.extra; const e = kit.fromCommon(plain, P.firstKit()).data; for (const v of upTo(6)) assert.equal(readParam(e, param(kit, `${v}.pitch`)), readParam(d, param(kit, `${v}.pitch`)));
});
