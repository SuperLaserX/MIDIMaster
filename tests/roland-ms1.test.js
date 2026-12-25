// Roland MS-1 editor (js/devices/defs/roland-ms1.js) with the demo unit: settings, messages, memory, cards, WAV and MIDI files, the bulk
// dump. Against the unit's own OS: roland-ms1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { harmful } from '../js/devices/defs/roland-ms1.js';
import * as D from '../js/devices/defs/roland-ms1-data.js';
import * as W from '../js/devices/defs/roland-ms1-wave.js';
import * as F from '../js/devices/defs/roland-ms1-files.js';
import { receive, transmit, stateOf } from '../js/devices/defs/roland-ms1-page.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';

const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ'), tone = (n, p) => Int16Array.from({ length: n }, (_, i) => Math.round(8000 * Math.sin(i / p)));
const unit = () => { const sim = def.simulate(), x = bench(def, demoUnit(sim), 16); x.sim = sim; return x; }, values = (p) => (p.options ? p.options.map(([v]) => v) : p.input ? [1024, 4096, 8000] : [p.min, p.max]), wav = (name, ch, rate, loop = null) => ({ name, bytes: new Uint8Array(writeWav(ch, rate, loop)) });
const memory = () => { const m = D.emptyMemory(), p = D.memoryPart(m); D.addSound(p, 0, W.encode([tone(5000, 9)])); D.addSound(p, 3, W.encode([tone(3000, 9), tone(3000, 20)]), { stereo: true, loop: { start: 160, end: 2000 } }); D.putSequence(m, 1, [{ time: 0, pad: 0, velocity: 99 }, { time: 70000, pad: 0, velocity: 0 }]); return m; };

test('MS-1: every setting keeps its value and changes no other', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: a key used twice`); const probe = o.params.filter((p) => !p.readOnly && !/^note([2-9]|\d\d)$/.test(p.key)), d = o.init(); if (o.key === 'pad') { d[0] = 1; for (const a of [5, 17]) d[a + 2] = 100; }
    for (const p of probe) for (const v of values(p)) { const rest = probe.filter((q) => q !== p && !(p.key.startsWith('note') && q.key.startsWith('note'))), before = rest.map((q) => readParam(d, q)); writeParam(d, p, v); if (p.key !== 'start' && p.key !== 'loopAt') assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); rest.forEach((q, i) => assert.equal(readParam(d, q), before[i], `${p.key} changes ${q.key}`)); if (p.key === 'start' || p.key === 'loopAt') writeParam(d, p, 0); if (p.key === 'end') writeParam(d, p, 12000); }
  }
});

test('MS-1: messages, and those that are never sent by itself', () => {
  assert.deepEqual([...D.ask(1, 0x10, 0)], [0xf0, 0x41, 0x10, 0x75, 0x11, 0x7f, 1, 0x10, 0, 0, 0x70, 0xf7]); assert.equal(D.parse(D.ask(1, 0x10, 0)).cmd, 0x11); const bad = D.ask(1, 0x10, 0); bad[10] ^= 1; assert.equal(D.parse(bad), null);
  for (const m of [D.set(0, 0, 1, 0), D.set(0, 1, 0x0c, 2), D.set(0x30, 1, 0x28, 0), D.set(0x30, 1, 0x2a, 0), D.set(0x30, 0, 0x28, 0), D.set(20, 0, 0x0a, 0, 0, 0, 0), u8([0xf0, 0x41, 0x10, 0x42, 0x12, 1, 0, 0xf7])]) { assert.equal(harmful(m), true); for (const f of [def.skipOnSend, def.neverSend]) assert.match(f(m), /erase/); }
  for (const m of [D.set(1, 0, 0x0a, 0, 0, 0, 0), D.set(0x30, 2, 1, 0), D.enterRemote(), D.ask(1, 0x10, 0), D.ask(20, 0, 0x0a), ...D.bulkMessages(memory())]) assert.equal(def.skipOnSend(m), null); assert.match(def.describe(D.set(1, 0, 1, 100)), /pad A1, play/); assert.match(def.describe(D.bulkMessages(memory())[0]), /bulk dump/); assert.match(def.sendQuestion([D.bulkMessages(memory())[0]]), /replaces/);
});

test('MS-1: remote mode only when asked for, then pages read and change live', async () => {
  const x = unit(); await x.run(async () => {
    await assert.rejects(x.read('pad'), /remote mode/); assert.ok(!x.sent.some((b) => b[6] === 0x7f), 'nothing starts it by itself'); assert.deepEqual(def.objects[1].sendParam(def.objects[1].params[0], 3, def.objects[1].init(), x.ctx), []);
    assert.equal(await def.objects[1].actions[0].run(x.apiFor('unit')), true); assert.equal(x.sim.state.remote, true); await x.read('unit');
    for (const p of def.objects[1].params.filter((q) => !q.readOnly && q.key !== 'hold')) for (const v of values(p)) { await x.set('unit', p, v); assert.equal(readParam(await x.read('unit'), p), v, p.key); }
    for (const i of [0, 1, 3]) { await x.read('pad', i); assert.equal(def.objects[0].warning(x.ctx), null); for (const p of def.objects[0].params.filter((q) => !q.readOnly)) for (const v of values(p)) { await x.set('pad', p, v); const d = u8(x.g.objectData.pad); eq(await x.read('pad', i), d, p.key); } }
    def._test.cur.pad = 2; assert.match(def.objects[0].warning(x.ctx), /not read/); const n = x.sent.length, act = (t) => def.objects[0].actions.find((a) => a.label === t); await x.read('pad', 2); assert.equal(await act('Truncate').run(x.apiFor('pad')), false); assert.equal(await act('Record').run(x.apiFor('pad')), true); assert.equal(await act('Stop recording').run(x.apiFor('pad')), true); assert.equal((await x.read('pad', 2))[0], 1); assert.equal(await act('Record').run(x.apiFor('pad')), false); assert.ok(x.sent.length > n);
    const buf = (t) => def.objects[1].actions.find((a) => a.label === t).run(x.apiFor('unit')); assert.equal(await buf('Load BUF'), false); assert.equal(await buf('Save to BUF'), true); assert.equal(await buf('Load BUF'), true); assert.ok(!x.sent.some(harmful));
  });
});

test('MS-1: the sound format', () => {
  const x = tone(16 * 300, 7), b = W.encode([x]), [y] = W.decode(b, false); assert.equal(b.length, 2400); let s = 0, e = 0; x.forEach((v, i) => { s += v * v; e += (v - y[i]) ** 2; }); assert.ok(10 * Math.log10(s / e) > 40); eq(W.encode([y]), b);
  const two = W.encode([tone(100, 5), tone(100, 9)]); assert.equal(two.length, 7 * 16); const [l, r] = W.decode(two, true); assert.equal(l.length, 112); assert.ok(Math.abs(l[50] - tone(100, 5)[50]) < 300 && Math.abs(r[50] - tone(100, 9)[50]) < 300); assert.equal(W.ROWS.length, 31); assert.deepEqual([D.rateOf(3, 0x4a), D.rateOf(1, 0x4a), D.rateOf(2, 0x4a), D.rateOf(0, 0x4a)], [44100, 22050, 30405, 15203]);
});

test('MS-1: memory and card, to WAV files and back byte for byte; changed and new sounds', async () => {
  const c = D.emptyCard(4096, 2); D.addSound(c.bank, 1, W.encode([tone(50000, 9)])); D.addSound(c.bank, 9, W.encode([tone(40000, 30), tone(40000, 13)]), { stereo: true, loop: { start: 6000, end: 30000 } }); D.putBuf(c, 1, memory()); c.swap = true;
  for (const src of [memory(), D.cardImage(c)]) {
    const img = F.openImage(src, 'Mine'), files = await F.toFiles(img), r = await F.fromFiles(files); eq(F.bytesOf(r.img), src); assert.deepEqual(r.changed, []);
    const rate = F.rateOf(img, img.parts[0]); files[0] = wav(files[0].name, [tone(7000, 5)], rate, { start: 480, end: 6991 }); const q = await F.fromFiles(files); assert.equal(q.changed.length, 1); const [first] = D.padsOf(q.img.parts[0].part).filter(Boolean); assert.deepEqual([first.length, first.loop, first.loopAt, first.end], [7008, 2, 480, 6992]);
    const again = await F.fromFiles(await F.toFiles(q.img)); eq(F.bytesOf(again.img), F.bytesOf(q.img)); assert.deepEqual(again.changed, []); await assert.rejects(F.fromFiles(files.slice(1)), /missing/);
    const made = await F.addFiles(q.img, q.img.parts[0], [wav('b.wav', [tone(3000, 5), tone(3000, 8)], 44100), wav('a.wav', [tone(500, 5)], rate)]); assert.equal(made.length, 2); assert.match(made[1], /44100 Hz changed/);
  }
  const m = memory(), p = D.memoryPart(m), before = m.slice(); D.addSound(p, 7, W.encode([tone(9000, 4)])); D.clearPad(p, 7); eq(m, before); assert.throws(() => D.addSound(p, 0, W.encode([tone(16, 4)])), /not empty/); assert.throws(() => D.addSound(p, 7, new Uint8Array(D.ROOM)), /KB/); assert.throws(() => F.openImage(new Uint8Array(4096), 'x'), /not the image/);
});

test('MS-1: a bulk dump there and back, whole or not at all', async () => {
  const m = memory(), msgs = D.bulkMessages(m); assert.equal(msgs.length, 3583); eq(D.memoryOf(msgs).memory, m); const flat = (l) => { const o = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let p = 0; for (const b of l) { o.set(b, p); p += b.length; } return o; }; eq(F.openImage(flat(msgs)).memory, m); assert.throws(() => F.openImage(flat(msgs.slice(0, 900))), /not complete/);
  const x = unit(); x.g.demo = true; x.g.entry = { model: 'MS-1' }; await x.run(async () => { let n = 0; x.unit.step = 60; x.unit.take = () => (n < msgs.length ? [msgs[n++]] : []); eq(await receive(x.g), m); });
  const y = unit(); y.g.entry = { model: 'MS-1' }; const t0 = y.unit.now; await y.run(async () => { assert.equal(await transmit(y.g, m), true); }); eq(D.memoryOf(y.sent).memory, m); const s = (y.unit.now - t0) / 1000; assert.ok(s > 360 && s < 480, `${s} s`);
});

test('MS-1: sequences to MIDI files and back', () => {
  const m = memory(), [s] = D.sequencesOf(m); assert.deepEqual([s.n, s.events.length, s.ticks], [1, 2, 70000]); const r = F.sequenceFrom(m, F.sequenceFile(m, s)); assert.equal(r.left, 0); assert.deepEqual(r.events.map((e) => [e.pad, e.velocity]), [[0, 99], [0, 0]]); assert.ok(Math.abs(r.events[1].time - 70000) < 2);
  D.putSequence(m, 3, r.events); D.putSequence(m, 1, null); assert.deepEqual(D.sequencesOf(m).map((q) => q.n), [3]); assert.throws(() => D.putSequence(m, 0, Array.from({ length: 2000 }, (_, i) => ({ time: i, pad: 1, velocity: 1 }))), /bytes/); assert.ok(stateOf({}).open === null);
});
