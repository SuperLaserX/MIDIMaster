// The Kawai K4 / K4r definition without the firmware: messages, dumps, the demo unit, translators, page rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k4 from '../js/devices/defs/kawai-k4.js';
import k4r from '../js/devices/defs/kawai-k4r.js';
import * as K from '../js/devices/defs/kawai-k4-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 };
const obj = (def, key) => def.objects.find((o) => o.key === key);
const range = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]);

test('K4: parameters fit their data, have unique keys and do not overlap', () => {
  for (const def of [k4, k4r]) for (const o of def.objects) {
    const size = o.init().length;
    assert.equal(size, o.size);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${def.id} ${o.key} keys`);
    const used = new Map();
    for (const p of o.params) {
      if (p.get) continue;
      assert.ok(p.offset < size, p.key);
      const mask = ((1 << (p.bits || 7)) - 1) << (p.shift || 0);
      assert.equal((used.get(p.offset) || 0) & mask, 0, `${def.id} ${o.key} ${p.key} overlaps`);
      used.set(p.offset, (used.get(p.offset) || 0) | mask);
      const d = o.init();
      for (const v of range(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
    }
    for (const p of o.params) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
  }
});

test('K4: messages as the OS takes them', () => {
  assert.deepEqual(K.param(0x24, 200, 3, ctx), [0xf0, 0x40, 0, 0x10, 0, 4, 0x24, 7, 72, 0xf7]);
  assert.deepEqual(K.select('multi', 1, 5, { deviceId: 2 }), [[0xf0, 0x40, 2, 0x30, 0, 4, 2, 0xf7], [0xc2, 69]]);
  const d = K.initSingle();
  const b = K.block('single', d, { slot: 17, card: 1 }, ctx);
  assert.deepEqual(b.slice(0, 8), [0xf0, 0x40, 0, 0x20, 0, 4, 2, 17]);
  assert.equal(b[8 + 130], (0xa5 + d.reduce((x, y) => x + y, 0)) & 0x7f);
  const x = K.decode(b)[0];
  assert.deepEqual([x.object, x.card, x.slot, !!x.edit], ['single', 1, 17, false]);
  assert.deepEqual(x.data, d);
  b[20] ^= 1;
  assert.equal(K.decode(b), null, 'a wrong checksum is no dump');
  for (const def of [k4, k4r]) for (const o of def.objects) {
    const flat = o.toSyx(o.init(), ctx);
    assert.ok(flat.every((v) => Number.isInteger(v)));
    const first = flat.slice(0, flat.indexOf(0xf7) + 1);
    assert.deepEqual(o.fromSyx([first]), o.key === 'drum' ? K.drumSums(o.init()) : o.init(), o.key);
    assert.ok(def.gapAfter(first) >= 40);
  }
});

test('K4: a complete dump of the demo unit, bank by bank, comes back in the library', () => {
  for (const def of [k4, k4r]) {
    const sim = def.simulate();
    const got = [];
    for (const s of def.fullDump) {
      const r = (sim.handle(Uint8Array.from(s.bytes(ctx))) || []).filter((m) => s.accept(m));
      assert.equal(r.length, s.optional ? 0 : 1, s.label);
      got.push(...r);
    }
    const items = def.libraryItems(got, ctx);
    assert.equal(items.length, 64 + 64 + 1 + 32);
    const sim2 = def.simulate();
    for (const o of ['single', 'multi', 'effect', 'drum']) sim2.state.mem[o].forEach((d) => d.fill(0));
    for (const it of items) for (const m of it.msgs) assert.equal(sim2.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
    assert.deepEqual(sim2.state.mem, sim.state.mem, 'every item goes back to its own slot');
    const all = sim.handle(Uint8Array.from(K.requestAll(0, ctx)))[0];
    assert.equal(all.length, 15123);
    assert.ok(def.recognise(all));
    assert.match(def.sendQuestion([all]).text, /all 64 singles, all 64 multis, the drum section/);
    assert.equal(def.sendQuestion(items[0].msgs), null);
    assert.equal(def.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 3, 0, 0, 0xf7])), false, 'a K1 message is not a K4\'s');
  }
});

test('K4: only what the source mode uses is shown', () => {
  const single = obj(k4, 'single');
  const shown = (d) => new Set(single.params.filter((p) => !p.dynamic?.(d, ctx)?.hidden).map((p) => p.section));
  const d = single.init();
  const mode = single.params.find((p) => p.label === 'Source mode');
  const want = { 0: ['common', 's1', 's2', 'f1'], 1: ['common', 's1', 's2', 's3', 's4', 'f1', 'f2'], 2: ['common', 's1', 's2', 's3', 's4', 'f1'] };
  for (const [v, sections] of Object.entries(want)) { writeParam(d, mode, Number(v)); assert.deepEqual([...shown(d)].sort(), sections.sort(), `mode ${v}`); }
});

test('K4: sounds go to the shared model and back, whole', () => {
  for (const def of [k4, k4r]) for (const o of def.objects) {
    const d = o.init();
    let i = 0;
    for (const p of o.params) { const r = range(p); writeParam(d, p, r[i++ % r.length]); }
    if (o.key === 'drum') K.drumSums(d);
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d, `${def.id} ${o.key}`);
    if (o.key === 'effect' && def === k4r) continue;
    delete c.extra;
    const other = o.fromCommon(c);
    assert.equal(other.data.length, d.length);
    for (const p of o.params) { const v = readParam(other.data, p); const r = range(p); assert.ok(p.options ? r.includes(v) : v >= p.min && v <= p.max, `${o.key} ${p.key} = ${v}`); }
  }
});

test('K4: nothing takes the memory for the edit buffer', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js');
  for (const def of [k4, k4r]) {
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && o.slots.fetch));
    assert.equal(speedPlan(def).method, 'read');
    const probe = def.speedTest.read.probe;
    assert.ok(probe.match(Uint8Array.from(def.simulate().handle(Uint8Array.from(probe.bytes(ctx)))[0])));
  }
});

test('K4: names and demo unit', () => {
  const o = obj(k4, 'single');
  const d = o.init();
  const before = Uint8Array.from(d);
  o.nameField.set(d, 'BRASS');
  assert.equal(o.nameField.get(d).trimEnd(), 'BRASS');
  const sim = k4.simulate();
  for (const m of K.loadSingle(before, ctx)) sim.handle(Uint8Array.from(m));
  for (const m of o.nameField.send(d, ctx, before)) sim.handle(Uint8Array.from(m));
  assert.deepEqual(sim.state.edit.single, d);
  assert.deepEqual(sim.handle(Uint8Array.from(K.block('multi', K.initMulti(), { edit: true }, ctx)))[0][3], 0x41, 'a multi is refused in SINGLE mode');
  for (const x of k4.unitSetup) { assert.ok(x.name.length <= 50 && x.value.length <= 45 && x.where.length <= 90 && x.need.length <= 80); assert.ok(x.need.endsWith('.') && (x.more || '').length <= 170); }
});
