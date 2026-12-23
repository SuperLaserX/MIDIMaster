// The Kawai K1 / K1rII definition without the firmware: messages, dumps, the demo unit, translators, page rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k1 from '../js/devices/defs/kawai-k1.js';
import k1r2 from '../js/devices/defs/kawai-k1r2.js';
import * as K from '../js/devices/defs/kawai-k1-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 };
const obj = (def, key) => def.objects.find((o) => o.key === key);
const range = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]);
const list = (m) => (Array.isArray(m[0]) ? m : [m]);

test('K1: parameters fit their data, have unique keys and do not overlap', () => {
  for (const def of [k1, k1r2]) for (const o of def.objects) {
    assert.equal(o.init().length, o.size);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const used = new Map();
    for (const p of o.params) {
      const d = o.init();
      for (const v of range(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); assert.ok(d.every((x) => x < 128), p.key); }
      if (p.get || /_1d$/.test(p.key)) continue; // coarse and fixed key are one byte
      const mask = ((1 << (p.bits || 7)) - 1) << (p.shift || 0);
      assert.equal((used.get(p.offset) || 0) & mask, 0, `${def.id} ${o.key} ${p.key} overlaps`);
      used.set(p.offset, (used.get(p.offset) || 0) | mask);
    }
    for (const p of o.params) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
  }
});

test('K1: messages as the OS takes them', () => {
  assert.deepEqual(K.param(0x23, 200, 3, ctx), [0xf0, 0x40, 0, 0x10, 0, 3, 0x23, 7, 72, 0xf7]);
  assert.deepEqual(K.select('multi', 5, { deviceId: 2 }), [0xc2, 69]);
  const d = K.initSingle();
  const b = K.sound('single', d, { slot: 17, card: 1 }, ctx);
  assert.deepEqual(b.slice(0, 8), [0xf0, 0x40, 0, 0x20, 0, 3, 1, 17]);
  assert.equal(b[8 + 87], (0xa5 + d.reduce((x, y) => x + y, 0)) & 0x7f);
  const x = K.decode(b)[0];
  assert.deepEqual([x.object, x.card, x.slot], ['single', 1, 17]);
  assert.deepEqual(x.data, d);
  b[20] ^= 1;
  assert.equal(K.decode(b), null, 'a wrong checksum is no dump');
  assert.deepEqual([0, 8, 31, 32, 63].map((i) => K.slotText(0, i)), ['IA-1', 'IB-1', 'ID-8', 'iA-1', 'iD-8']);
  for (const def of [k1, k1r2]) for (const o of def.objects) assert.deepEqual(o.fromSyx([o.toSyx(o.init(), ctx)]), o.init());
});

test('K1: REV is stored but never sent live, and a stored one is set right once chosen', () => {
  const o = obj(k1, 'single');
  const d = o.init(); d[0x0b] = 4 | 2 << 3 | 2 << 5;
  const store = list(o.slots.store(0, 3, ctx, d));
  assert.equal(K.decode(store[0])[0].data[0x0b], d[0x0b]);
  assert.deepEqual(store[1], [0xc0, 3]);
  assert.equal(store.length, 2 + 2 + 76);
  for (const m of [...store.slice(2), ...list(o.sendAll.build(d, ctx))]) if (m[0] === 0xf0 && (m[6] === 0x24 || m[6] === 0x25)) assert.equal(m[8], 1);
  assert.equal(list(o.slots.store(0, 3, ctx, o.init())).length, 2);
  const am = o.params.find((p) => p.key === 'c24');
  assert.deepEqual(list(o.sendParam(am, 2, d, ctx)), [K.param(0x24, 1, 0, ctx)]);
  // chosen without reading it, it may hold a REV: the change goes with the whole sound
  o.slots.recall(0, 9, ctx);
  const whole = list(o.sendParam(am, 0, d, ctx));
  assert.deepEqual(whole[0], [0xc0, 9]);
  assert.ok(whole.length > 90);
  // the source switches have no message
  assert.deepEqual(o.sendParam(o.params.find((p) => p.key === 'mute0'), 1, d, ctx), []);
});

test('K1: a multi keeps its Poly numbers within the 8 the unit plays', () => {
  const o = obj(k1, 'multi');
  const d = o.init();
  const poly = (n) => o.params.find((p) => p.key === `p${n}poly`);
  const top = (n) => Math.max(...poly(n).dynamic(d, ctx).options.map(([v]) => v));
  for (let n = 1; n <= 8; n++) writeParam(d, poly(n), 1);
  assert.equal(top(1), 9);
  writeParam(d, poly(1), 6); // 5 notes
  assert.equal(top(2), 4);
  assert.equal(top(1), 9);
  assert.equal(o.slots.storeQuestion(0, 0, ctx, d), null);
  writeParam(d, poly(2), 5);
  assert.match(o.slots.storeQuestion(0, 0, ctx, d), /add up to 9/);
  const sim = k1.simulate();
  for (const m of list(o.slots.store(0, 2, ctx, d))) sim.handle(Uint8Array.from(m));
  assert.deepEqual(sim.state.edit.multi, K.initMulti(), 'the unit plays INIT in its place');
});

test('K1: a complete dump of the demo unit, bank by bank, comes back in the library', () => {
  for (const def of [k1, k1r2]) {
    const sim = def.simulate();
    const got = [];
    for (const s of def.fullDump) {
      const r = (sim.handle(Uint8Array.from(s.bytes(ctx))) || []).filter((m) => s.accept(m));
      assert.equal(r.length, s.optional ? 0 : 1, s.label);
      got.push(...r);
    }
    const items = def.libraryItems(got, ctx);
    assert.equal(items.length, 64 + 32);
    const sim2 = def.simulate();
    for (const o of ['single', 'multi']) sim2.state.mem[o].forEach((d) => d.fill(0));
    for (const it of items) for (const m of it.msgs) assert.equal(sim2.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
    assert.deepEqual(sim2.state.mem, sim.state.mem, 'every item goes back to its own slot');
    assert.ok(got.every((m) => def.recognise(m)));
    assert.match(def.sendQuestion(got, ctx).text, /singles IA-1 to ID-8/);
    assert.equal(def.sendQuestion([K.param(3, 1, 0, ctx)], ctx), null);
    assert.equal(def.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 4, 0, 0, 0xf7])), false, 'a K4 message is not a K1\'s');
  }
});

test('K1: a sound sent live is the editor\'s sound but for the mutes and REV', () => {
  const o = obj(k1, 'single');
  const d = o.init();
  let i = 3;
  for (const p of o.params) { const r = range(p); writeParam(d, p, r[i++ % r.length]); }
  const sim = k1.simulate();
  for (const m of list(o.sendAll.build(d, ctx))) sim.handle(Uint8Array.from(m));
  const want = Uint8Array.from(d); want[0x16] = sim.state.edit.single[0x16];
  for (const at of [3, 5]) if ((want[0x0b] >> at & 3) === 2) want[0x0b] ^= 3 << at;
  assert.deepEqual(sim.state.edit.single, want);
  const before = Uint8Array.from(d);
  o.nameField.set(d, 'BRASS');
  for (const m of o.nameField.send(d, ctx, before)) sim.handle(Uint8Array.from(m));
  assert.equal(o.name(sim.state.edit.single), 'BRASS');
});

test('K1: sources 3 and 4 show only in a four-source sound, one pitch control at a time', () => {
  const o = obj(k1, 'single');
  const d = o.init();
  const shown = () => o.params.filter((p) => !p.dynamic?.(d, ctx)?.hidden);
  d[0x0b] = 0; assert.deepEqual([...new Set(shown().map((p) => p.section))], ['common', 's1', 's2']);
  d[0x0b] = 4; assert.equal(new Set(shown().map((p) => p.section)).size, 5);
  for (const track of [0, 2]) { d[0x23] = d[0x23] & ~2 | track; assert.deepEqual(shown().filter((p) => ['s1_1c', 's1_1d'].includes(p.key)).map((p) => p.label), [track ? 'Coarse' : 'Fixed key']); }
});

test('K1: sounds go to the shared model and back, whole', () => {
  for (const def of [k1, k1r2]) for (const o of def.objects) {
    const d = o.init();
    let i = 0;
    for (const p of o.params) { const r = range(p); if (p.label !== 'Poly') writeParam(d, p, r[i++ % r.length]); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d, `${def.id} ${o.key}`);
    delete c.extra;
    const other = o.fromCommon(c);
    assert.equal(other.data.length, d.length);
    for (const p of o.params) { const v = readParam(other.data, p); const r = range(p); assert.ok(p.options ? r.includes(v) : v >= p.min && v <= p.max, `${o.key} ${p.key} = ${v}`); }
    if (o.key === 'multi') assert.equal(o.slots.storeQuestion(0, 0, ctx, other.data), null);
  }
});

test('K1: nothing takes the memory for the sound being edited', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js');
  for (const def of [k1, k1r2]) {
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && o.slots.fetch));
    assert.equal(speedPlan(def).method, 'read');
    const probe = def.speedTest.read.probe;
    assert.ok(probe.match(Uint8Array.from(def.simulate().handle(Uint8Array.from(probe.bytes(ctx)))[0])));
    for (const x of def.unitSetup) { assert.ok(x.name.length <= 50 && x.value.length <= 45 && x.where.length <= 90 && x.need.length <= 80); assert.ok(x.need.endsWith('.') && (x.more || '').length <= 170); }
  }
});
