// The Kawai K5 / K5m definition without the firmware: messages, dumps, the demo unit, sections, waves, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k5, * as K from '../js/devices/defs/kawai-k5.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 };
const [single, multi] = k5.objects;
const by = (o, key) => o.params.find((p) => p.key === key);
const range = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max, ...(p.min < 0 ? [0, -1] : [])]);
const list = (m) => (!m.length || Array.isArray(m[0]) ? m : [m]);
const odd = (o, seed) => {
  const d = o.init(); let i = seed;
  for (const p of o.params) { const r = range(p); writeParam(d, p, r[i++ % r.length]); }
  if (o === multi) for (let n = 0; n < 15; n++) { d[n * 11 + 1] = n; d[n * 11 + 2] = 100 + n; d[n * 11 + 3] = [2, 0xff, 0, 1][(n + seed) % 4]; }
  return d;
};

test('K5: the parameters hold their values and share no bits', () => {
  for (const o of k5.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) for (const start of [o.init(), odd(o, 1)]) {
      const others = o.params.filter((q) => q !== p), before = others.map((q) => readParam(start, q));
      for (const v of range(p).filter((_, i, a) => i < 3 || i === a.length - 1)) {
        const d = start.slice(); writeParam(d, p, v);
        assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
        assert.deepEqual(others.map((q) => readParam(d, q)), before, `${p.key} moves another`);
      }
    }
  }
});

test('K5: messages as the unit takes them', () => {
  assert.deepEqual(K.request('multi', 47, { deviceId: 3 }), [0xf0, 0x40, 3, 0x00, 0, 2, 1, 47, 0xf7]);
  assert.deepEqual(list(single.sendParam(by(single, 's2coarse'), -12, (() => { const d = single.init(); writeParam(d, by(single, 's2coarse'), -12); return d; })(), ctx)), [[0xf0, 0x40, 0, 0x10, 0, 2, 2, 0, 15, 4, 0xf7]]);
  assert.deepEqual(list(single.sendParam(by(single, 's1h40'), 7, (() => { const d = single.init(); writeParam(d, by(single, 's1h40'), 7); return d; })(), ctx)), [K.param(0x28, 0, 40, ctx), K.param(0x29, 0, 7, ctx)]);
  for (const o of k5.objects) {
    const b = K.dump(o.key, 60, odd(o, 2), ctx);
    assert.equal(b.length, o === single ? 993 : 361);
    const x = K.decode(b);
    assert.deepEqual([x.object, x.card, x.slot], [o.key, 1, 12]);
    assert.deepEqual(x.data, odd(o, 2));
    b[20] ^= 1;
    assert.equal(K.decode(b), null, 'a wrong sum is no dump');
    assert.equal(K.decode(b.slice(0, 100)), null);
    assert.deepEqual(o.fromSyx([o.toSyx(o.init(), ctx)]), o.init());
  }
  assert.equal(k5.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 4, 0, 0, 0xf7])), false, 'a K4 message is not a K5\'s');
});

test('K5: a multi leaves in the unit\'s order of sections, never with a zone that stops its program', () => {
  const d = odd(multi, 3); d[1] = 90; d[2] = 20;
  const out = K.arrange(d), kind = (v) => (v === 0xff ? 1 : v === 0 ? 2 : 0);
  const kinds = Array.from({ length: 15 }, (_, i) => kind(out[i * 11 + 3]));
  assert.deepEqual(kinds, [...kinds].sort());
  for (let i = 0; i < 15; i++) assert.ok(out[i * 11 + 1] <= out[i * 11 + 2]);
  const back = K.sections(out);
  assert.deepEqual([back[1], back[2]], [20, 90]);
  assert.deepEqual(back.subarray(3), d.subarray(3));
  // the POLY list offers what is left of the 16 notes
  const e = multi.init(); e[3] = 10; e[14] = 4; e[25] = 0; e[36] = 0;
  assert.deepEqual(by(multi, 'p3poly').dynamic(e).options.map(([v]) => v), [0, 1, 2, 0xff]);
});

test('K5: a single sent live is the editor\'s single, whatever the unit played before', () => {
  const sim = k5.simulate();
  for (const seed of [0, 1, 5, 2]) {
    const d = odd(single, seed);
    for (const m of single.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m));
    for (const p of single.params) if (!p.page) assert.equal(readParam(sim.state.edit.single, p), readParam(d, p), p.key);
    for (const m of single.slots.store(0, 7, ctx, d)) sim.handle(Uint8Array.from(m));
    assert.deepEqual(sim.state.edit.single, d, 'after Store all of it is there');
  }
});

test('K5: a complete dump of the demo unit comes back in the library, each item to its place', () => {
  const sim = k5.simulate(), got = [];
  for (const s of k5.fullDump) {
    const r = s.bytes(ctx).flatMap((b) => sim.handle(Uint8Array.from(b)) || []).filter((m) => s.accept(m));
    assert.equal(r.length, s.optional ? 0 : 1, s.label);
    got.push(...r);
  }
  const items = k5.libraryItems(got, ctx);
  assert.equal(items.length, 96);
  const other = k5.simulate();
  for (const o of ['single', 'multi']) other.state.mem[o].forEach((d) => d.fill(0));
  for (const it of items) for (const m of it.msgs) assert.equal(other.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
  assert.deepEqual(other.state.mem, sim.state.mem);
  assert.match(k5.sendQuestion(got, ctx).text, /single IA-1/);
  assert.equal(k5.sendQuestion([K.param(3, 0, 1, ctx)], ctx), null);
  other.state.protect = true;
  assert.equal(K.statusOf(other.handle(Uint8Array.from(items[0].msgs[0]))[0]), 0x42);
});

test('K5: after a read nothing but requests goes out for two seconds; a program change waits its turn', async () => {
  const sent = [], g = { ctx, client: { send: (b, o) => { sent.push([Array.from(b), o?.gapAfter]); return Promise.resolve(); } } };
  const api = { g, ctx, request: async (b, accept, turn) => { const r = k5.simulate().handle(Uint8Array.from(b)).find((m) => accept(m)); return turn ? turn(r) : r; }, send: (m) => list(m).forEach((b) => sent.push([Array.from(b)])) };
  const names = [];
  await single.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names[0], 'ADDITIVE');
  assert.equal(sent.length, 48, 'one acknowledge for each dump');
  assert.ok(sent.at(-1)[1] >= 2100);
  sent.length = 0;
  await single.slots.fetch(api, 0, 3);
  assert.deepEqual(sent.map(([b]) => b), [K.acknowledge(ctx), K.acknowledge(ctx), [0xc0, 3]]);
  assert.ok(sent[0][1] >= 2100);
});

test('K5: harmonics become one cycle and back, also 127 of them', () => {
  for (const s of [0, 1, 2]) {
    const d = odd(single, 4); writeParam(d, by(single, 'mode'), s === 2 ? 1 : 0);
    for (let h = 1; h <= 63; h++) for (const k of [1, 2]) writeParam(d, by(single, `s${k}h${h}`), (h * 7 * k) % 99 + (h === 5 ? 99 - (35 * k) % 99 : 0));
    const out = single.init();
    assert.equal(K.fromCycle(out, s, K.toCycle(d, s)), true);
    for (let h = 1; h <= 63; h++) for (const k of s === 2 ? [1, 2] : [s + 1]) assert.ok(Math.abs(readParam(out, by(single, `s${k}h${h}`)) - readParam(d, by(single, `s${k}h${h}`))) <= 1, `S${k} ${h}`);
  }
  assert.equal(K.fromCycle(single.init(), 0, new Float32Array(256)), false, 'silence is refused');
  const W = k5.wavetables, t = W.fromDevice(Uint8Array.from(K.dump('single', 0, single.init(), ctx)), { slot: 0 });
  assert.equal(t.frames[0].length, W.frameLength);
  assert.equal(W.files[0].read(W.files[0].write(t).buffer).length, 2);
  assert.throws(() => W.files[0].read(new Uint8Array([1, 2, 3]).buffer), /No K5 single/);
});

test('K5: sending a wave reads the single first and changes only that source\'s harmonics', async () => {
  const sim = k5.simulate(), before = sim.state.mem.single[2].slice();
  const t = { frames: [Float32Array.from({ length: 256 }, (_, i) => Math.sin(i / 128 * Math.PI))] };
  const d = K.decode(sim.handle(Uint8Array.from(K.request('single', 2, ctx)))[0]).data;
  K.fromCycle(d, 1, t.frames[0]);
  assert.deepEqual([readParam(d, by(single, 's2h1')), readParam(d, by(single, 's2h2'))], [99, 0]);
  for (const p of single.params) if (!/^s2h\d+$/.test(p.key)) assert.equal(readParam(d, p), readParam(before, p), p.key);
});

test('K5: singles and multis go to the shared model and back, whole; from other sounds in range', () => {
  for (const o of k5.objects) for (const d of [o.init(), odd(o, 1), odd(o, 4)]) {
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d);
    delete c.extra;
    const other = o.fromCommon(c);
    for (const p of o.params) { const v = readParam(other.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${p.key} = ${v}`); }
  }
  const d = single.init(); writeParam(d, by(single, 's1ddf'), 1); writeParam(d, by(single, 's1coarse'), -12);
  const c = single.toCommon(d, ctx); delete c.extra;
  assert.equal(c.osc[0].coarse, -12);
  const e = single.fromCommon(c).data;
  for (const k of ['s1coarse', 's1ddf', 's1cutoff', 's1slope', 'speed', 'shape', 'vol', 's1h9', 's2h40']) assert.equal(readParam(e, by(single, k)), readParam(d, by(single, k)), k);
  const saw = single.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }], filter: { type: 'lpf', cutoff: 0.5 } }).data;
  assert.equal(readParam(saw, by(single, 's1h1')), 99);
  assert.ok(readParam(saw, by(single, 's1h2')) < 99 && readParam(saw, by(single, 's2h1')) === 0);
});

test('K5: changes made on the unit show in the editor, answers to a Store do not', () => {
  const d = single.init();
  assert.equal(readParam(single.receive(Uint8Array.from(K.param(0x6b, 1, 33, ctx)), d), by(single, 's2cutoff')), 33);
  assert.equal(single.receive(Uint8Array.from(K.param(0x7f & 0x07, 0, 3, ctx)), d), null, 'no such parameter');
  const x = single.receive(Uint8Array.from(K.param(0x1f, 0, 3, ctx)), d); // ODD to envelope 4
  assert.deepEqual([1, 2, 3].map((h) => readParam(x, by(single, `s1e${h}`)) & 3), [3, readParam(d, by(single, 's1e2')) & 3, 3]);
  assert.equal(single.receive(Uint8Array.from([0xf0, 0x40, 0, 0x40, 0, 2, 0xf7]), d), null);
});

test('K5: nothing asks for the sound being played; setup texts fit', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js');
  assert.ok(k5.objects.every((o) => !o.fetch && !o.request && o.slots.fetch));
  assert.equal(speedPlan(k5).method, 'read');
  const probe = k5.speedTest.read.probe;
  assert.ok(probe.match(Uint8Array.from(k5.simulate().handle(Uint8Array.from(probe.bytes(ctx)))[0])));
  for (const x of k5.unitSetup) assert.ok(x.name.length <= 50 && x.value.length <= 45 && x.where.length <= 90 && x.need.length <= 80 && x.need.endsWith('.') && (x.more || '').length <= 170, x.name);
});
