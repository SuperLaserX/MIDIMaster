// Roland E-660: addresses and values of the manual, every setting once, modes, the dump from the panel, storing, table, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-e660.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0 }, [patch, input, table] = def.objects, T = def._test, p = (k, o = patch) => o.params.find((x) => x.key === k), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const apiOf = (unit) => { let on = null; return { ctx, toast() {}, g: { transport: { on: (_e, f) => { on = f; return () => { on = null; }; }, sim: unit, _reply: (m) => queueMicrotask(() => on?.(Uint8Array.from(m))) } } }; };

test('addresses of the manual', () => {
  assert.deepEqual(T.memoryMsgs(98, patch.init(), ctx).map((m) => [hex(m.slice(0, 7)), m.length]), [['f0 41 00 24 12 63 00', 87], ['f0 41 00 24 12 6a 10', 17]]);
  assert.deepEqual(table.sendAll.build(table.init(), ctx).map((m) => hex(m.slice(5, 7))), ['6a 18', '6a 58']);
  assert.deepEqual(T.play(patch.init(), ctx).map((m) => [hex(m.slice(5, 7)), m.length - 9]), [...[0, 8, 16, 24, 32, 40, 48, 56].map((a) => [`00 ${a.toString(16).padStart(2, '0')}`, 8]), ['00 40', 4], ['00 44', 4], ['00 48', 4], ['00 56', 1], ['00 57', 1]]);
  for (const m of T.play(patch.init(), ctx)) assert.equal(m.slice(5, -1).reduce((a, b) => a + b, 0) & 127, 0);
  const d = T.setName(patch.init(), 'az 09!?='); assert.deepEqual([...d.slice(78)], [1, 26, 0, 27, 36, 37, 52, 51]); assert.equal(T.nameOf(d), 'AZ 09!?=');
});
test('band numbers of the 8-band modes and their ranges', () => {
  const d = patch.init(); writeParam(d, p('mode'), 1);
  const f = patch.params.filter((x) => /^e\df$/.test(x.key)); assert.deepEqual(f.map((x) => [x.label, x.offset - 2, x.min, x.max]), [['Band 1', 0, 30, 960], ['Band 2', 32, 30, 960], ['Band 3', 8, 200, 6400], ['Band 4', 40, 200, 6400], ['Band 5', 48, 500, 16000], ['Band 6', 16, 500, 16000], ['Band 7', 56, 800, 20000], ['Band 8', 24, 800, 20000]].map(([n, ...x]) => [`${n} frequency`, ...x]));
  assert.deepEqual(patch.params.filter((x) => /^e\dt$/.test(x.key)).map((x) => x.label), ['Band 1 type', 'Band 8 type']);
});
test('every setting reaches the unit; hidden ones belong to another mode', () => {
  const of = { s: 8, p: 10, e: 9 };
  for (const o of [patch, input]) for (const x of o.params) {
    const start = o.init(); if (o === patch) start[76] = of[x.key[0]] && x.key.length === 3 ? of[x.key[0]] : x.key === 'side' ? 0 : 8;
    assert.ok(!x.dynamic?.(start)?.hidden, x.key);
    for (const v of x.options ? x.options.map((q) => q[0]) : [x.min, x.max]) {
      const unit = def.simulate(), k = o === patch ? 'now' : 'input'; unit.state[k] = Uint8Array.from(start); const d = Uint8Array.from(start); writeParam(d, x, v); assert.equal(readParam(d, x), v, x.key);
      unit.handle(x.send(v, ctx, d)); assert.deepEqual(unit.state[k], d, `${x.key} ${v}`); if (o === patch) assert.deepEqual(T.safe(d), d, x.key); if (x.format && x.parse) assert.equal(x.parse(x.format(v)), v, x.key);
    }
  }
  const shown = (m, side = 0) => { const d = patch.init(); d[76] = m; d[77] = side; return [...new Set(patch.params.filter((x) => !x.dynamic?.(d)?.hidden).map((x) => x.group))]; };
  assert.deepEqual(shown(8), ['Mode', 'Channel A', 'Channel B', 'Delay']); assert.deepEqual(shown(0, 1), ['Mode', 'Channel B', 'Delay']); assert.deepEqual(shown(2), ['Mode', 'Channel A: band filters', 'Delay']); assert.deepEqual(shown(3), ['Mode', 'Eight bands', 'Delay']);
});
test('a wrong length is ignored, and is not sent', () => { const unit = def.simulate(), before = Uint8Array.from(unit.state.now), body = [0, 0, 1, 2, 3], m = [0xf0, 0x41, 0, 0x24, 0x12, ...body, 122, 0xf7]; assert.ok(T.parse(m)); unit.handle(m); assert.deepEqual(unit.state.now, before); assert.ok(def.skipOnSend(m)); assert.ok(!def.recognise(m)); });
test('memories from the panel, storing, playing by the table', async () => {
  const unit = def.simulate(), api = apiOf(unit); T.unit.memories = null; const s = patch.slots;
  assert.deepEqual(await s.fetch(api, 0, 41), unit.state.mem[41]); const names = []; await s.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 99); assert.equal(names[98], 'DEMO 99');
  const mine = T.demo(7); T.setName(mine, 'MINE'); for (const m of s.store(0, 4, ctx, mine)) unit.handle(m); assert.deepEqual(unit.state.mem[4], mine); assert.deepEqual(await s.fetch(api, 0, 4), mine);
  const t = table.init(); t[99] = 4; t[4] = 0; for (const m of table.sendAll.build(t, ctx)) unit.handle(m); assert.deepEqual(await table.fetch(api), t); unit.handle(s.recall(0, 4, { ...ctx, data: { table: t } })); assert.deepEqual(unit.state.now, mine); T.unit.memories = null;
});
test('files', () => {
  const unit = def.simulate(), all = [...unit.dump('memory'), ...unit.dump('table')], items = def.libraryItems(all); assert.equal(items.length, 100); assert.deepEqual(items[9].data, unit.state.mem[9]); assert.equal(items[9].msgs.length, 2); for (const m of all) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  assert.match(def.sendQuestion(all), /99 memories \(1-99\)/); const d = T.setName(T.demo(3), ''); assert.deepEqual(patch.fromSyx(T.play(d, ctx)), d); assert.equal(patch.fromSyx([p('pre0').send(1, ctx, d)]), null);
});
test('curve and translator', () => {
  const d = patch.init(); writeParam(d, p('s0t'), 1); const c = T.curve(patch.params.filter((x) => x.group === 'Channel A'), d); assert.deepEqual(c.bands.map((b) => b.type), ['lowshelf', 'peak', 'peak', 'peak']); assert.deepEqual(T.curve(patch.params.filter((x) => /filters/.test(x.group)), d), []);
  for (let i = 0; i < 8; i++) { const x = T.demo(i); assert.deepEqual(patch.fromCommon(patch.toCommon(x)).data, x); }
  const { data, report } = patch.fromCommon({ name: 'Bright', effects: { eq: { bands: [{ kind: 'highshelf', hz: 8000, gain: 4 }, { kind: 'peak', hz: 300, q: 1.5, gain: -3.5 }, { kind: 'lowshelf', hz: 80, gain: 20 }] }, reverb: { type: 'Hall' } } }), e = patch.toCommon(data).effects.eq.bands;
  assert.equal(T.nameOf(data), 'BRIGHT'); assert.deepEqual(e.filter((b) => b.gain).map((b) => [b.kind, b.hz, b.gain]), [['lowshelf', 80, 12], ['peak', 300, -3.5], ['highshelf', 8000, 4]]); assert.equal(report.dropped.length, 1);
});
