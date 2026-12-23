// The Kawai K3 / K3m definition without the firmware: messages, dumps, the user wave, the demo unit, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k3, * as K from '../js/devices/defs/kawai-k3.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 };
const tone = k3.objects.find((o) => o.key === 'tone');
const wave = k3.objects.find((o) => o.key === 'wave');
const by = (key) => tone.params.find((p) => p.key === key);
const range = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max, ...(p.min < 0 ? [0, -1] : [])]);
const list = (m) => (Array.isArray(m[0]) ? m : [m]);
const odd = (seed) => { const d = tone.init(); let i = seed; for (const p of tone.params) { const r = range(p); writeParam(d, p, r[i++ % r.length]); } return d; };
const WAVES = [K.waveOf([[1, 31]]), K.waveOf([[128, 31], [1, 3], [40, 17]]), K.waveOf(Array.from({ length: 32 }, (_, i) => [i * 4 + 1, 31 - (i % 31)]))];

test('K3: a tone\'s parameters hold their values, one per panel number, and share no bits', () => {
  assert.deepEqual(tone.params.map((p) => p.num).filter(Boolean).sort((a, b) => a - b), Array.from({ length: 39 }, (_, i) => i + 1).filter((n) => ![16, 22].includes(n)));
  assert.equal(new Set(tone.params.map((p) => p.key)).size, tone.params.length);
  for (const p of tone.params) for (const start of [tone.init(), odd(1)]) for (const v of range(p)) {
    const d = start.slice(), others = tone.params.filter((q) => q !== p), before = others.map((q) => readParam(d, q));
    writeParam(d, p, v);
    assert.equal(readParam(d, p), v, `${p.label} = ${v}`);
    assert.deepEqual(others.map((q) => readParam(d, q)), before, `${p.label} moves another`);
  }
});

test('K3: messages as the unit takes them', () => {
  assert.deepEqual(K.request(100, { deviceId: 3 }), [0xf0, 0x40, 3, 0x00, 0, 1, 100, 0xf7]);
  assert.deepEqual(K.param(8, 0x80 | 12, ctx), [0xf0, 0x40, 0, 0x10, 0, 1, 8, 8, 12, 0xf7]);
  assert.deepEqual(list(tone.sendParam(by('p8'), -12, tone.init(), ctx)), [K.param(8, 0x8c, ctx)]);
  assert.deepEqual(list(tone.sendParam(by('porta'), 1, tone.init(), ctx)), [[0xb0, 65, 127]]);
  for (const key of ['mono', 'dial']) assert.deepEqual(tone.sendParam(by(key), 1, tone.init(), ctx), [], 'has no message');
  const d = odd(2), b = K.dump(67, d, ctx);
  assert.equal(b.length, 78);
  const [x] = K.decode(b);
  assert.deepEqual([x.object, x.card, x.slot], ['tone', 1, 17]);
  assert.deepEqual(x.data, d);
  b[20] ^= 1;
  assert.equal(K.decode(b), null, 'a wrong sum is no dump');
  assert.equal(K.decode(b.slice(0, 60)), null);
  for (const o of k3.objects) assert.deepEqual(o.fromSyx([o.toSyx(o.init(), ctx)]), o.init());
  assert.equal(k3.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 4, 0, 0, 0xf7])), false, 'a K4 message is not a K3\'s');
});

test('K3: a tone sent live is the editor\'s tone but for MONO and the dial', () => {
  for (const seed of [0, 1, 5]) {
    const d = odd(seed), sim = k3.simulate();
    for (const m of tone.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m));
    for (const p of tone.params) if (!p.stored) assert.equal(readParam(sim.state.edit, p), readParam(d, p), p.label);
    for (const m of tone.slots.store(0, 7, ctx, d)) sim.handle(Uint8Array.from(m));
    assert.deepEqual(sim.state.edit, d, 'after Store all of it is there');
  }
});

test('K3: a complete dump of the demo unit comes back in the library, each item to its place', () => {
  const sim = k3.simulate(), got = [];
  for (const s of k3.fullDump) {
    const r = (sim.handle(Uint8Array.from(s.bytes(ctx))) || []).filter((m) => s.accept(m));
    assert.equal(r.length, s.optional ? 0 : 1, s.label);
    got.push(...r);
  }
  const items = k3.libraryItems(got, ctx);
  assert.equal(items.length, 51);
  const other = k3.simulate();
  other.state.tones.forEach((d) => d.fill(0)); other.state.wave.fill(0);
  for (const it of items) for (const m of it.msgs) assert.equal(other.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
  assert.deepEqual([other.state.tones, other.state.wave], [sim.state.tones, sim.state.wave]);
  assert.match(k3.sendQuestion(got, ctx).text, /all 50 internal tones, user wave/);
  assert.equal(k3.sendQuestion([K.param(3, 1, ctx)], ctx), null);
  other.state.protect = true;
  assert.equal(K.statusOf(other.handle(Uint8Array.from(items[0].msgs[0]))[0]), 0x42);
});

test('K3: the user wave keeps to 32 harmonics, each once, and is only sent clean', () => {
  const d = wave.init();
  for (let h = 1; h <= 40; h++) K.setLevel(d, h, 9);
  assert.equal(K.pairsOf(d).length, 32);
  const l = (h) => wave.params.find((p) => p.key === `l${h}`);
  assert.equal(l(40).dynamic(d).readOnly, true);
  assert.equal(l(5).dynamic(d).readOnly, undefined);
  K.setLevel(d, 5, 0); K.setLevel(d, 128, 31);
  assert.deepEqual([K.pairsOf(d).length, readParam(d, l(5)), readParam(d, l(128))], [32, 0, 31]);
  const bad = new Uint8Array(64); bad.set([1, 31, 1, 8, 3, 5, 200, 7, 9, 9]);
  const sent = K.decode(K.waveDump(0, bad, ctx))[0].data;
  assert.deepEqual(sent, K.waveOf([[1, 31], [3, 5]]));
});

test('K3: a wave becomes one cycle and back, on the Wavetables page too', () => {
  const W = k3.wavetables;
  // a 256-sample cycle has no room for harmonic 128 (the User wave page has)
  for (const d of WAVES.map((w) => K.waveOf(K.pairsOf(w).map(([h, l]) => [Math.min(h, 127), l])))) {
    const top = Math.max(...K.pairsOf(d).map(([, l]) => l));
    assert.equal(top, 31);
    assert.deepEqual(new Map(K.pairsOf(K.cycleToWave(K.waveToCycle(d)))), new Map(K.pairsOf(d).sort((a, b) => a[0] - b[0])));
    const t = W.fromDevice(Uint8Array.from(K.waveDump(1, d, ctx)));
    assert.equal(t.frames[0].length, W.frameLength);
    assert.ok(t.frames[0].every((v) => Math.abs(v) <= 1.0001));
    const file = W.files[0].write(t);
    assert.equal(W.files[0].read(file.buffer)[0].frames.length, 1);
  }
  assert.deepEqual(K.cycleToWave(new Float32Array(256)), wave.init(), 'silence gives a sine');
  assert.throws(() => W.files[0].read(new Uint8Array([1, 2, 3]).buffer), /No K3 user wave/);
});

test('K3: the program change after a user wave gets the time to work it out, once', () => {
  assert.equal(k3.gapAfter(K.select(3, ctx)), 60);
  k3.gapAfter(K.waveDump(0, WAVES[0], ctx));
  assert.ok(k3.gapAfter(K.select(3, ctx)) >= 800);
  assert.equal(k3.gapAfter(K.select(3, ctx)), 60);
  assert.ok(k3.gapAfter(K.param(1, 1, ctx)) >= 3);
});

test('K3: tones and waves go to the shared model and back, whole; from other sounds in range', () => {
  for (const [o, ds] of [[tone, [tone.init(), odd(1), odd(4)]], [wave, WAVES]]) for (const d of ds) {
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d);
    delete c.extra;
    const other = o.fromCommon(c);
    for (const p of o.params) { const v = readParam(other.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${p.key} = ${v}`); }
    if (o === tone) for (const n of [1, 7, 4, 8, 9, 10, 11, 13, 14, 20, 26, 5]) assert.equal(readParam(other.data, by(`p${n}`)), readParam(d, by(`p${n}`)), `${by(`p${n}`).label} survives without the bytes`);
  }
});

test('K3: changes made on the unit show in the editor, answers to a Store do not', () => {
  const d = tone.init();
  assert.equal(readParam(tone.receive(Uint8Array.from(K.param(10, 33, ctx)), d), by('p10')), 33);
  assert.equal(tone.receive(Uint8Array.from(K.param(10, 120, ctx)), d), null, 'out of range');
  assert.deepEqual(tone.receive(Uint8Array.from(K.dump(3, odd(2), ctx)), d), odd(2));
  assert.equal(tone.receive(Uint8Array.from([0xf0, 0x40, 0, 0x40, 0, 1, 0xf7]), d), null);
});

test('K3: nothing takes the memory for the tone being played; setup texts fit', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js');
  assert.ok(k3.objects.every((o) => !o.fetch && !o.request && o.slots.fetch));
  assert.equal(speedPlan(k3).method, 'read');
  const probe = k3.speedTest.read.probe;
  assert.ok(probe.match(Uint8Array.from(k3.simulate().handle(Uint8Array.from(probe.bytes(ctx)))[0])));
  for (const x of k3.unitSetup) assert.ok(x.name.length <= 50 && x.value.length <= 45 && x.where.length <= 90 && x.need.length <= 80 && x.need.endsWith('.') && (x.more || '').length <= 170, x.name);
});
