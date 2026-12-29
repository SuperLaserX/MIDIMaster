import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/behringer-rev2496.js';
import { ROM_COMBI, ROM_ENGINE } from '../js/devices/defs/behringer-rev2496-data.js';

const ctx = { channel: 4 }, [a, b, combi] = def.objects, P = (o, key) => o.params.find((p) => p.key === key);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
/** Own test sound: every setting of the algorithm at another place of its range. */
const demo = (alg, k = 1) => { const d = T.start(alg); T.ALGS[alg].order.forEach((n, i) => T.put(d, n, ((i + 1) * 37 * k) % (T.maxOf(T.ALGS[alg], n) + 1))); return d; };
const all = T.ALGS.map((_, i) => i);

test('REV2496: tables', () => {
  assert.equal(T.ALGS.length, 14); assert.deepEqual([ROM_ENGINE.length, ROM_COMBI.length], [100, 100]); assert.ok([...ROM_ENGINE, ...ROM_COMBI].every((n) => n && n.length <= 12));
  assert.deepEqual(T.ALGS.map((x) => x.order.length), [30, 21, 20, 21, 28, 10, 13, 12, 20, 30, 27, 19, 9, 16]);
  const used = new Set(); for (const x of T.ALGS) { assert.equal(new Set(x.order).size, x.order.length); for (const n of x.order) { assert.ok(T.SETTINGS[n], `${x.name} ${n}`); used.add(n); } for (const n of Object.keys({ ...x.max, ...x.format })) assert.ok(x.order.includes(+n)); }
  assert.equal(used.size, Object.keys(T.SETTINGS).length); assert.equal(new Set(a.params.map((p) => p.key)).size, a.params.length);
  assert.equal(new Set(T.SETUP.map((s) => s[0])).size, T.SETUP.length);
});
test('REV2496: messages of a setting, a recall and a whole preset', () => {
  assert.deepEqual(T.nrpn(0, 126, 400), [[0xb0, 99, 0], [0xb0, 98, 126], [0xb0, 6, 3], [0xb0, 38, 16]]);
  assert.deepEqual(P(combi, 'routing').send(9, ctx), [[0xb6, 99, 1], [0xb6, 98, 72], [0xb6, 6, 0], [0xb6, 38, 9]]);
  assert.deepEqual(a.slots.recall(0, 0, ctx), [[0xb4, 0, 0], [0xb4, 32, 0], [0xc4, 1]]); assert.deepEqual(b.slots.recall(1, 99, ctx), [[0xb5, 0, 0], [0xb5, 32, 1], [0xc5, 100]]);
  assert.deepEqual(combi.slots.recall(1, 4, { channel: 15 }), [[0xb1, 0, 0], [0xb1, 32, 1], [0xc1, 5]]); // (channels go round after 16)
  for (const i of all) { const out = a.sendAll.build(demo(i), ctx); assert.deepEqual(out.slice(0, 3), a.slots.recall(0, i, ctx)); assert.equal(out.length, 3 + 4 * T.ALGS[i].order.length); assert.ok(out.every((m) => m.slice(1).every((v) => v >= 0 && v < 128) && !def.neverSend(m))); }
  assert.ok(def.gapAfter([0xc0, 1]) > 0 && def.gapAfter([0xb0, 38, 0]) > 0 && def.gapAfter([0xb0, 99, 0]) === 0);
});
test('REV2496: each algorithm shows its own settings only', () => {
  for (const i of all) {
    const d = demo(i), seen = a.params.filter((p) => !view(p, d).hidden); assert.equal(seen.length, T.ALGS[i].order.length + 1, T.ALGS[i].name);
    for (const p of seen) { const v = view(p, d), x = p.get ? p.get(d) : d[p.offset]; if (v.options) assert.ok(v.options.some(([o]) => o === x)); else { assert.ok(x >= v.min && x <= v.max, p.key); if (v.format) assert.ok(v.format(x)); } }
    const n = T.ALGS[i].order.at(-1), before = d.slice(); T.put(d, n, 9999); assert.equal(T.get(d, n), T.maxOf(T.ALGS[i], n)); assert.ok(d.filter((v, k) => v !== before[k]).length <= 2);
  }
  const d = T.start(1); P(a, 'alg').set(d, 13); assert.ok(T.same(d, T.start(13))); assert.equal(T.put(d, 1, 5), false);
  assert.equal(view(P(a, 'phase'), T.start(12)).format(36), '0°'); assert.equal(view(P(a, 'feedback'), T.start(10)).format(0), '-100%');
});
test('REV2496: simulator, both engines and the setup', () => {
  const sim = def.simulate(), play = (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), x = { channel: 0 };
  for (const i of all) { play(a.sendAll.build(demo(i), x)); play(b.sendAll.build(demo(13 - i, 2), x)); assert.ok(T.same(sim.state.engines[0], demo(i))); assert.ok(T.same(sim.state.engines[1], demo(13 - i, 2))); }
  const u = Uint8Array.from(T.SETUP.map((s) => (Array.isArray(s[4]) ? s[4].length - 1 : 7))); play(combi.sendAll.build(u, x)); assert.deepEqual(Array.from(sim.state.combi), Array.from(u));
  play(combi.slots.recall(1, 11, x)); assert.deepEqual(sim.state.recalled[2], [1, 12]);
});
test('REV2496: knobs of the unit move the page, other messages do not', async () => {
  let hear; const emitted = [], offs = [], g = { ctx, offs, objectData: { a: T.start(5), b: T.start(5), combi: combi.init() }, emit: (_e, k) => emitted.push(k), transport: { on: (_e, f) => { hear = f; return () => { hear = null; }; } } };
  def.opened(g); const send = (l) => l.forEach((m) => hear(Uint8Array.from(m)));
  send(T.nrpn(4, 16, 77)); send(T.nrpn(5, 16, 12)); send(T.nrpn(6, 227, 1)); send(T.nrpn(4, 117, 50)); send(T.nrpn(7, 16, 1)); send(T.nrpn(4, 16, 5000)); send([[0xc4, 3], [0xb4, 7, 100]]);
  assert.deepEqual([T.get(g.objectData.a, 16), T.get(g.objectData.b, 16), g.objectData.combi[1]], [77, 12, 1]);
  await new Promise((ok) => setTimeout(ok, 120)); assert.deepEqual(emitted.sort(), ['a', 'b', 'combi']); offs.forEach((f) => f()); assert.equal(hear, null);
});
test('REV2496: files, never sent as they are', () => {
  for (const i of all) {
    const d = demo(i, 3), m = Uint8Array.from(a.toSyx(d)); assert.ok(m.slice(1, -1).every((v) => v < 128)); assert.ok(def.recognise(m) && def.neverSend(m)); assert.ok(T.same(a.fromSyx([m]), d));
    assert.deepEqual(def.rewriteOnSend(m, ctx), a.sendAll.build(d, ctx)); const [item] = def.libraryItems([m]); assert.equal(item.object, 'a'); assert.ok(T.same(item.data, d)); assert.match(def.describe(m), new RegExp(T.ALGS[i].name.slice(0, 5)));
  }
  const update = Uint8Array.from([0xf0, 0, 0x20, 0x32, 0x7f, 0x16, 0x34, 1, 2, 0xf7]), dump = update.slice(); dump[4] = 0; dump[6] = 0x20;
  for (const m of [update, dump]) { assert.ok(def.recognise(m) && def.neverSend(m)); assert.deepEqual(def.libraryItems([m])[0].msgs, []); assert.equal(def.rewriteOnSend(m, ctx), null); }
  assert.match(def.describe(update), /firmware update/); assert.ok(!def.recognise(Uint8Array.from([0xf0, 0, 0x20, 0x32, 0, 0x10, 0x40, 0xf7])));
  assert.ok(T.same(T.fit([99]), T.start(0))); assert.ok(T.same(T.fit(new Uint8Array(62).fill(255)), T.start(0)));
});
test('REV2496: Head Library', () => {
  for (const i of all) {
    const d = demo(i), c = a.toCommon(d); assert.ok(T.same(a.fromCommon(c, null).data, d)); assert.equal(Object.keys(c.effects).length, 1);
    const plain = a.fromCommon({ ...c, extra: undefined }, null); assert.ok(plain.report.approximated.length); assert.equal('RDMC'.indexOf(T.ALGS[plain.data[0]].kind), 'RDMC'.indexOf(T.ALGS[i].kind));
  }
  for (const [type, want] of [['Large Hall', 'Concert Hall'], ['Plate', 'Gold Plate'], ['Gated', 'Gated Reverb'], ['Reverb', 'V-Verb']]) assert.equal(T.ALGS[a.fromCommon({ effects: { reverb: { type, time: 0.5 } } }, null).data[0]].name, want);
  const base = demo(3); assert.ok(T.same(a.fromCommon({ effects: {} }, base).data, base));
});
test('REV2496: ROM presets from a firmware image', () => {
  const image = new Uint8Array(0x6000), put = (o, i, alg, nm) => { const at = o + Math.floor(i / 25) * 0x1000 + (i % 25) * 160, d = demo(alg); image.fill(0xff, at + 128, at + 160); for (let k = 0; k < 31; k++) { image[at + 4 * k] = d[2 * k]; image[at + 4 * k + 1] = d[2 * k + 1]; } image.set(Uint8Array.from(nm.padEnd(12), (c) => c.charCodeAt(0)), at + 128); image[at + 158] = 0xcd; image[at + 159] = 0x50; };
  for (let i = 0; i < 100; i++) put(0x1000, i, i % 14, ROM_ENGINE[i]);
  const all100 = T.findRom(image); assert.equal(all100.length, 16000); assert.equal(T.findRom(image.slice(0, 0x4000)), null); image[0x1000 + 158] = 0; assert.equal(T.findRom(image), null);
  assert.equal(a.slots.readable(0), false); assert.match(a.slots.cannotRead(0, 1), /Load from firmware/);
  T.firmware.use?.(all100); assert.equal(T.firmware.own, true); assert.ok(T.same(T.romPreset(15), demo(1))); assert.equal(a.slots.cannotRead(0, 1), null); assert.ok(a.slots.cannotRead(1, 1)); T.firmware.clear();
});
test('REV2496: the scales of the MIDI document', () => {
  const f = (alg, key, v) => view(P(a, key), T.start(alg)).format(v), ends = (alg, key) => { const p = view(P(a, key), T.start(alg)); return [p.format(0), p.format(p.max)]; };
  for (const [alg, key, lo, hi] of [[0, 'dry', '-∞ dB', '0.0 dB'], [0, 'erPre', '0 ms', '150 ms'], [1, 'erPre', '0 ms', '200 ms'], [0, 'loCut', '10.0 Hz', '500 Hz'], [0, 'hiFreq', '1.00 kHz', '20.0 kHz'], [0, 'hiGain', '-30.0 dB', '0.0 dB'], [0, 'loX', '20.0 Hz', '20.0 kHz'],
    [4, 'echoTime1', '0 ms', '500 ms'], [4, 'echoBal1', '100 L', '100 R'], [6, 'attack', '1', '30'], [8, 'eqLoFreq', '20.0 Hz', '1.00 kHz'], [8, 'dlTime1', '0 ms', '1000 ms'], [9, 'dlTime1', '0 ms', '600 ms'], [8, 'dlFb1', '-100%', '+100%'],
    [10, 'gain', '-6.0 dB', '+6.0 dB'], [10, 'speed', '1', '200'], [11, 'speed', '1', '100'], [10, 'modDelay', '0.50 ms', '20.0 ms'], [10, 'phase', 'Phase 180°', 'Spread 100%'], [11, 'wave', '-50', '+50'], [12, 'wave', '1', '100'], [12, 'phase', '-180°', '180°'], [10, 'envHold', '1.00 ms', '2000 ms'],
    [13, 'threshold', '-60.0 dB', '0.0 dB'], [13, 'makeUp', '0.0 dB', '+30.0 dB'], [13, 'cAttack', '0.50 ms', '50.0 ms'], [13, 'cHold', '20.0 ms', '2000 ms'], [13, 'cRelease', '10.0 ms', '2000 ms'], [13, 'scQ', '0.10', '1.00'], [13, 'transient', 'Off', '50.0 ms']]) assert.deepEqual(ends(alg, key), [lo, hi], `${alg} ${key}`);
  assert.equal(f(13, 'transient', 1), '0.51 ms'); // the lowest value of the table: the logarithmic scale is the right one
  assert.deepEqual([1, 51, 52].map((v) => f(0, 'dry', v)), ['-60.0 dB', '-10.0 dB', '-9.5 dB']); assert.deepEqual([19, 20, 21].map((v) => f(0, 'hiGain', v)), ['-11.0 dB', '-10.0 dB', '-9.5 dB']); assert.equal(f(4, 'echoBal1', 50), 'Center'); assert.equal(f(10, 'phase', 37), 'Spread 2%');
  assert.match(view(P(a, 'decay'), T.start(2)).help, /2 to 20 s/); assert.equal(T.SETUP.find((s) => s[1] === 'contrast')[0], 204);
});
test('REV2496: what plays is read and put back, everything else in SysEx is blocked', () => {
  const [q] = def.requests, sim = def.simulate(), ask = q.bytes({ channel: 0 }); assert.deepEqual(ask, [0xf0, 0, 0x20, 0x32, 2, 0x16, 0x60, 0, 0, 0xf7]);
  const [got] = sim.handle(Uint8Array.from(ask)); assert.ok(q.accept(got) && def.recognise(got) && !def.neverSend(got) && !def.neverSend(ask) && def.isRequest(ask) && !def.isRequest(got)); assert.match(def.describe(got), /edit buffer/);
  const [item] = def.libraryItems([got]); assert.equal(item.object, null); assert.deepEqual(item.msgs, [got]); const other = got.slice(); other[10] = 9; sim.handle(other); assert.equal(sim.state.buffer[0], 9);
  const [id] = sim.handle(Uint8Array.from(def.probe.bytes())); assert.ok(def.probe.match(id)); assert.match(T.nameIn(id), /REV2496/); assert.ok(!def.probe.match(got));
  for (const body of [[0x20, 0, 1, 2, 5, 5], [0x20, 1, 0, 2, 5, 5], [0x21, 0, 0, 2, 5, 5], [0x34, 1, 2], [0x22, 3], [0x76]]) assert.ok(def.neverSend(Uint8Array.from(T.sys(2, ...body))), body.join(' '));
});
test('REV2496: the channels of the unit, after a question', async () => {
  const run = async (yes) => { const sent = []; await combi.actions[0].run({ ctx: { channel: 15 }, confirm: async () => yes, send: async (m) => sent.push(m), toast() {} }); return sent; };
  assert.deepEqual(await run(false), []); assert.deepEqual(await run(true), [T.sys(0x7f, 0x22, 15), T.sys(0x7f, 0x23, 0), T.sys(0x7f, 0x24, 1)]);
});
