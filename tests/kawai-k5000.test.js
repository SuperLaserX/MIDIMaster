// The Kawai K5000S / K5000R definition without the firmware: messages, dumps, disk files, the demo unit, waves, translators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import k5000, * as K from '../js/devices/defs/kawai-k5000.js';
import * as P from '../js/devices/defs/kawai-k5000-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0 };
const [single, multi] = k5000.objects;
const by = (o, key) => o.params.find((p) => p.key === key);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx) : {}) });
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const list = (m) => (!m.length || Array.isArray(m[0]) ? m : [m]);
const early = (p) => /^t\d$|sources|type$/.test(p.key);
const odd = (o, seed) => {
  const d = o.init(); let i = seed;
  for (const p of [...o.params.filter(early), ...o.params.filter((x) => !early(x))]) { if (p.view) continue; const q = view(p, d); if (q.hidden) continue; const v = values(q); writeParam(d, p, v[(i += 7) % v.length]); }
  return o === single ? P.unpack(P.pack(d), o.init()).data : K.decode(K.dump('multi', 0, 0, d, ctx)).data;
};

test('K5000: the parameters hold their values and share no bits', () => {
  assert.equal(new Set(single.params.map((p) => p.key)).size, single.params.length);
  const few = single.params.filter((p) => (p.src === undefined || p.src < 2) && !p.view && !(p.harmonic > 2) && !(p.band > 2));
  for (const [o, ps] of [[single, few], [multi, multi.params]]) for (const p of ps) {
    const start = o.init();
    if (o === single) { writeParam(start, by(o, 's1type'), 1); }
    const q = view(p, start), changes = /^t\d$/.test(p.key) || p.label === 'Wave Type' || /wave$/.test(p.key);
    if (q.hidden) continue;
    const before = ps.map((x) => readParam(start, x));
    for (const v of values(q).filter((_, i, a) => i < 2 || i === a.length - 1)) {
      const d = start.slice(); writeParam(d, p, v);
      assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
      if (!changes) ps.forEach((x, i) => { if (x !== p) assert.equal(readParam(d, x), before[i], `${p.key} moves ${x.key}`); });
    }
  }
});

test('K5000: a sound has the unit\'s length and sums, and comes back whole', () => {
  for (const seed of [1, 5, 9]) for (const o of [single, multi]) {
    const d = odd(o, seed), b = K.dump(o.key, 2, 9, d, { deviceId: 3 }), x = K.decode(b);
    assert.deepEqual([x.object, x.slot, b[2]], [o.key, 9, 3]);
    assert.deepEqual(x.data, d);
    if (o === single) { const n = P.sourcesOf(d); assert.equal(b.length, 10 + 82 + 86 * n + 806 * Array.from({ length: n }, (_, s) => P.hasKit(d, s)).filter(Boolean).length); }
    assert.ok(b.slice(1, -1).every((v) => v < 128));
    b[30] ^= 1;
    assert.equal(K.decode(b), null, 'a wrong sum is no dump');
    assert.equal(K.decode(b.slice(0, 100)), null);
    assert.deepEqual(o.fromSyx([o.toSyx(d, ctx)]), d);
  }
  assert.equal(k5000.recognise(Uint8Array.from([0xf0, 0x40, 0, 0x20, 0, 2, 0, 0, 0xf7])), false, 'a K5 message is not a K5000\'s');
  assert.deepEqual(K.choose('single', 2, 40, ctx), [[0xb0, 0, 102], [0xc0, 40]]);
});

test('K5000: a single sent live is the editor\'s single, whatever the unit played before', () => {
  const sim = k5000.simulate();
  const sameHeard = (a, b, what) => assert.deepEqual(P.pack(a), P.pack(b), what);
  for (const seed of [3, 8, 2]) {
    const d = odd(single, seed);
    for (const p of single.params) if (/x\d+[l]$/.test(p.key)) writeParam(d, p, readParam(d, p)); // loops as the unit keeps them
    for (const m of single.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m));
    d[39] = sim.state.edit[39]; d[50] = sim.state.edit[50];
    sameHeard(sim.state.edit, d, `seed ${seed}`);
  }
  // Sources up, and a source turned to ADD: all of it follows
  const d = P.unpack(P.pack(sim.state.edit), single.init()).data;
  for (const [key, v] of [['sources', 2], ['sources', 5], ['s4type', 0], ['s4type', 1], ['s4x3l', 1], ['s4x3d', 9], ['s4mp1', 100], ['s4mq1', 7], ['t2', 33], ['f22', 9], ['eq3', -6], ['s1l1', 3]]) {
    const p = by(single, key); writeParam(d, p, v);
    for (const m of list(single.sendParam(p, v, d, ctx))) sim.handle(Uint8Array.from(m));
    sameHeard(sim.state.edit, d, key);
  }
  assert.deepEqual(single.sendParam(by(single, 's1eight'), 2, d, ctx), [], 'the page\'s own choices send nothing');
});

test('K5000: a multi sent live is the editor\'s multi, but for the sections\' channels', () => {
  const multi = k5000.objects.find((o) => o.key === 'multi'), sim = k5000.simulate(), d = odd(multi, 5);
  sim.handle(Uint8Array.from([0xb0, 0, 101])); sim.handle(Uint8Array.from([0xc0, 2]));
  const kept = (x) => [0, 1, 2, 3].forEach((n) => { x[55 + n * 12 + 11] = 0; });
  const heard = (what) => { const a = Array.from(sim.state.multiEdit), b = Array.from(d); kept(a); kept(b); assert.deepEqual(a.slice(1), b.slice(1), what); };
  for (const m of multi.sendAll.build(d, ctx)) sim.handle(Uint8Array.from(m));
  heard('whole');
  for (const p of multi.params) {
    const v = (p.options ? p.options.map(([x]) => x) : [p.min, p.max]).at(-1); writeParam(d, p, v);
    const out = list(multi.sendParam(p, v, d, ctx)); assert.equal(out.length > 0, !/^p\dch$/.test(p.key), p.key);
    for (const m of out) sim.handle(Uint8Array.from(m)); heard(p.key);
  }
  multi.nameField.set(d, 'Live'); for (const m of multi.nameField.send(d, ctx)) sim.handle(Uint8Array.from(m)); heard('name');
});

test('K5000: a complete dump of the demo unit comes back in the library, each item to its place', () => {
  const sim = k5000.simulate(), got = [];
  for (const s of k5000.fullDump) {
    const r = list(s.bytes(ctx)).flatMap((b) => sim.handle(Uint8Array.from(b)) || []).filter((m) => s.accept(m));
    assert.equal(r.length, 1, s.label);
    got.push(...r);
  }
  const items = k5000.libraryItems(got, ctx);
  assert.equal(items.length, 7 + 64);
  const other = k5000.simulate();
  other.state.mem[0].fill(null); other.state.mem[2].fill(null); other.state.mem.multi.fill(null);
  for (const it of items) for (const m of it.msgs) assert.equal(other.handle(Uint8Array.from(m))[0][3], 0x40, it.label);
  for (const b of [0, 2, 'multi']) assert.deepEqual(other.state.mem[b].map((d) => d && Array.from(d).slice(1, 80)), sim.state.mem[b].map((d) => d && Array.from(d).slice(1, 80)));
  assert.match(k5000.sendQuestion(got, ctx).text, /single A001/);
  assert.equal(k5000.sendQuestion([K.param([1, 0, 0, 0, 8], 1, ctx)], ctx), null);
  assert.equal(K.statusOf([0xf0, 0x40, 0, 0x42, 0, 0x0a, 0xf7]), 0x42);
});

test('K5000: disk files: a bank, a single, the multis', () => {
  const a = odd(single, 4), b = odd(single, 6), bank = new Uint8Array(134660), word = (i, v) => bank.set([v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255], i);
  let at = 3588; const start = 0x322000;
  for (const [slot, d] of [[0, a], [7, b]]) {
    const flat = P.pack(d), head = 82 + 86 * d[51];
    bank.set(flat, at); word(slot * 28, start + at - 3588);
    let k = at + head;
    for (let s = 0; s < 6; s++) if (P.hasKit(d, s)) { word(slot * 28 + 4 + s * 4, start + k - 3588); k += 806; }
    at += flat.length;
  }
  const got = K.readDisk(bank);
  assert.deepEqual(got.map((x) => x.slot), [0, 7]);
  assert.deepEqual(got.map((x) => x.data), [a, b]);
  assert.deepEqual(K.readDisk(P.pack(a))[0].data, a);
  assert.deepEqual(k5000.readFile('Lead.KA1', P.pack(b))[0].data, b);
  assert.equal(k5000.readFile('Lead.wav', P.pack(b)), null);
  assert.equal(K.readDisk(new Uint8Array(4000)), null);
  const m = Uint8Array.from(Array.from({ length: 64 }, () => Array.from(K.decode(K.dump('multi', 0, 0, multi.init(), ctx)).data)).flat());
  assert.equal(K.readDisk(m).length, 64);
  assert.equal(k5000.files[0].patches(m).length, 64);
});

test('K5000: harmonics become one cycle and back', () => {
  const d = odd(single, 4); d[P.srcAt(0) + 28] = 4; d[P.srcAt(0) + 29] = 0; d[P.kitAt(0) + 3] = 0;
  for (let h = 1; h <= 63; h++) writeParam(d, by(single, `s1m${h}`), h === 5 ? 127 : 60 + (h * 7) % 60);
  writeParam(d, by(single, 's1m64'), 0); // the cycle's half-way harmonic has no phase to keep
  const out = Uint8Array.from(d);
  assert.equal(K.fromCycle(out, 0, K.toCycle(d, 0)), true);
  for (let h = 1; h <= 63; h++) assert.ok(Math.abs(readParam(out, by(single, `s1m${h}`)) - readParam(d, by(single, `s1m${h}`))) <= 1, String(h));
  assert.equal(K.fromCycle(single.init(), 0, new Float32Array(256)), false, 'silence is refused');
  const W = k5000.wavetables, slot = 1, t = W.fromDevice(Uint8Array.from(W.toDevice({ frames: [Float32Array.from({ length: 256 }, (_, i) => Math.sin(i / 128 * Math.PI))] }, { slot, ctx })), { slot });
  assert.equal(t.frames[0].length, W.frameLength);
  assert.ok(Math.abs(t.frames[0][64] - 1) < 0.01);
  assert.equal(W.files[0].read(W.files[0].write(t, { slot }).buffer).length, 1);
  assert.throws(() => W.files[0].read(new Uint8Array([1, 2, 3]).buffer), /No K5000 single/);
});

test('K5000: singles and multis go to the shared model and back, whole; from other sounds in range', () => {
  for (const o of k5000.objects) for (const d of [o.init(), odd(o, 1), odd(o, 4)]) {
    const c = JSON.parse(JSON.stringify(o.toCommon(d, ctx)));
    assert.deepEqual(o.fromCommon(c).data, d);
    delete c.extra;
    const other = o.fromCommon(c);
    for (const p of o.params) { if (p.view) continue; const q = view(p, other.data), v = readParam(other.data, p); if (q.hidden) continue; assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${p.key} = ${v}`); }
    assert.ok(K.decode(K.dump(o.key, 0, 0, other.data, ctx)), 'a sound the unit takes');
  }
  const saw = single.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }, { wave: 'rom:Choir Voice' }, { wave: 'noise' }], filter: { type: 'lpf', cutoff: 0.5 }, effects: { modulation: { type: 'Chorus', level: 0.5 }, reverb: { type: 'Plate', level: 0.3 } } }).data;
  assert.deepEqual([1, 2, 4].map((h) => readParam(saw, by(single, `s1m${h}`))), [127, 119, 111]);
  assert.equal(readParam(saw, by(single, 's3wave')), 360);
  assert.equal(readParam(saw, by(single, 's1cutoff')), 64);
  assert.equal(P.fxType(saw, 0)[0], 'Plate1');
  assert.equal(P.fxType(saw, 1)[0], 'Chorus1');
});
