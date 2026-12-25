// Roland DJ-70 and DJ-70 MkII editors (js/devices/defs/roland-dj70*.js) with the demo unit: settings, messages, the waits that the
// DJ-70 needs, samples as WAV files, disks, library. Against the units' own programs: roland-dj70-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import dj70 from '../js/devices/defs/roland-dj70.js';
import mk2 from '../js/devices/defs/roland-dj70mk2.js';
import * as C from '../js/devices/defs/roland-dj70-common.js';
import * as D from '../js/devices/defs/roland-dj70-data.js';
import * as K from '../js/devices/defs/roland-dj70-disk.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';

const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ');
const wav = (name, n, loop = null, rate = 44100, f = (i) => Math.round(9000 * Math.sin(i / 9))) => ({ name, bytes: new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => f(i))], rate, loop)) });
const file = (f) => ({ name: f.name, arrayBuffer: async () => u8(f.bytes).buffer });
const unit = (def) => { const sim = def.simulate(), x = bench(def, demoUnit(sim)); x.sim = sim; return x; };
const list = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]);

test('DJ-70: every setting keeps its value and changes no other', () => {
  for (const def of [dj70, mk2]) for (const o of def.objects.filter((x) => x.params.length)) {
    const ps = o.params.filter((p) => !p.readOnly); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const probe = o.key === 'perf' ? ps.filter((p) => /_(1|31)$/.test(p.key)) : ps, d = o.init(); if (o.key === 'sample') { d[0x2a] = 0xff; d[0x2b] = 1; }
    for (const p of probe) for (const v of list(p)) {
      const others = probe.filter((q) => q !== p).map((q) => readParam(d, q)); writeParam(d, p, v); const want = p.input ? Math.min(v, D.wordsOf(d) - 1) : v; assert.equal(readParam(d, p), want, `${o.key} ${p.key} ${v}`);
      const now = probe.filter((q) => q !== p).map((q) => readParam(d, q)); assert.deepEqual(now, others, `${o.key} ${p.key} ${v} changes another`);
    }
  }
});

test('DJ-70: names with and without a group', () => {
  const d = D.initPatch(); for (const [t, raw, shown] of [['Slap', '   :Slap        ', 'Slap'], ['BAS:Slap', 'BAS:Slap        ', 'BAS:Slap'], ['Twelve chars and more', '   :Twelve chars', 'Twelve chars']]) { D.putName(d, t); assert.equal(String.fromCharCode(...d.subarray(0, 16)), raw); assert.equal(D.nameOf(d), shown); }
  d[0] = 0x7f; assert.equal(D.nameOf(d), '');
});

test('DJ-70: messages; the answer about the performances put right', () => {
  assert.deepEqual([...C.askMsg(16, 0x2000, 128)], [0xf0, 0x41, 0x10, 0x53, 0x11, 0, 1, 0, 0, 0, 0, 2, 0, 0x7d, 0xf7]);
  const m = C.putMsgs(16, 0x8030, u8([1, 0xab])), x = C.dataOf(m[0]); assert.equal(m.length, 1); assert.equal(x.at, 0x8030); eq(x.data, [1, 0xab]); assert.equal(C.putMsgs(16, 0x8030, new Uint8Array(40)).length, 2);
  const bad = u8(m[0]); bad[9] ^= 1; assert.equal(C.dataOf(bad), null); assert.equal(mk2.recognise(m[0]), true); assert.match(mk2.describe(m[0]), /patch 1/);
  const real = Uint8Array.from({ length: 0x4000 }, (_, i) => (i >> 7) + (i & 3)), F = 0x2000, said = real.map((_, i) => real[i < 128 ? i : i ^ F]), one = real.slice(F, F + 128); eq(D.unfoldPerfs(said, one), real); eq(D.unfoldPerfs(real, one), real, 'a program that answers right');
});

for (const def of [dj70, mk2]) test(`${def._test.M.model}: pages read, changes live, records stored, names listed`, async () => {
  const x = unit(def), M = def._test.M; await x.run(async () => {
    for (const key of ['patch', 'perf', 'partial', 'sample', 'phrases']) {
      const o = x.objects[key]; if (key !== 'sample') { const d = o.init(), n = x.sent.length; writeParam(d, o.params[0], 1); assert.deepEqual(o.sendParam(o.params[0], 1, d, x.ctx), [], 'nothing goes out before a read'); assert.equal(x.sent.length, n); assert.match(o.warning(x.ctx), /not read|Not read/); }
      await x.read(key); assert.equal(o.warning(x.ctx), null);
      for (const p of o.params.filter((q) => !q.readOnly)) for (const v of list(p).slice(-2)) await x.set(key, p, p.input ? 77 : v); const d = u8(x.g.objectData[key]); eq(await x.read(key), d, key);
    }
    for (const [key, i] of [['patch', 100], ['perf', 40], ['partial', 254]]) {
      const o = x.objects[key], d = o.nameField[0].set(o.init(), 'Here'), api = x.apiFor(key); assert.match(o.slots.storeQuestion(0, i, x.ctx), new RegExp(`${i + 1}`)); await x.send(o.slots.store(0, i, x.ctx, d)); assert.equal(await o.slots.stored(api, 0, i, d), true); assert.equal(await o.slots.stored(api, 0, i - 1, d), false);
      const names = []; await o.slots.scanBank(api, 0, (k, n) => { names[k] = n; }); assert.equal(names.length, o.slots.count); assert.equal(names[i], 'Here'); assert.equal(await o.slots.fetchName(api, 0, i), 'Here');
    }
    // the whole memory of phrases only into the same model, and only when all of it is known
    const ph = x.objects.phrases; assert.throws(() => ph.sendAll.build(D.initPhrases(M.blocks === 60 ? 44 : 60), x.ctx), /other DJ-70/);
    // Set keys
    await x.read('patch', 1); const api = x.apiFor('patch'); api.form = async () => ({ partial: '9', assign: '3', from: '10', to: '5' }); await x.objects.patch.actions[0].run(api); await x.g.client.drain(); const d = await x.read('patch'); assert.deepEqual([...d.subarray(0x24, 0x2c)], [1, 9, 9, 9, 9, 9, 9, 1]); assert.equal(d[0x85], 3);
  });
});

test('names: a group of 3 and a name of 12, each kept when the other changes', () => {
  for (const def of [dj70, mk2]) for (const o of def.objects.filter((q) => q.nameField)) {
    const [name, group] = o.nameField, text = (d) => String.fromCharCode(...d.subarray(0, 16)); let d = group.set(name.set(o.init(), 'Slap Bass 12'), 'BAS'); assert.equal(text(d), 'BAS:Slap Bass 12'); assert.equal(o.name(d), 'BAS:Slap Bass 12');
    d = name.set(d, 'One'); assert.equal(text(d), 'BAS:One         '); d = group.set(d, ''); assert.equal(text(d), '   :One         '); assert.equal(o.name(d), 'One');
    const e = Uint8Array.from(d); e[0] = 0x7f; assert.equal(name.get(e), ''); assert.equal(text(name.set(e, 'Two')), '   :Two         ');
  }
});

test('MkII: phrases beyond what SysEx reaches are not sent', () => {
  const d = D.initPhrases(60), n = d[0x250]; assert.equal(D.beyond(d), false); d[0x250] = 10; assert.equal(D.beyond(d), true); assert.throws(() => mk2.objects.find((o) => o.key === 'phrases').sendAll.build(d, { loaded: new Set() }), /not complete/); assert.equal(n, 60);
});

test('DJ-70: no request comes too soon after a change or an answer', async () => {
  const x = unit(dj70), M = dj70._test.M, at = [], real = x.unit.send; let last = -1e9, wrote = -1e9; const ends = []; x.unit.send = function send(b) { const now = this.now, ask = b[4] === 0x11; at.push([ask, now - last, now - wrote]); const r = real.call(this, b); if (!ask) wrote = now; if (r.length) { last = now + 1 + Math.max(...r.map((m) => m.length)) * 0.32; ends.push(last); } return r; };
  await x.run(async () => {
    await x.read('patch', 1); await x.set('patch', x.objects.patch.params[0], 9); await x.read('perf', 2); await x.send(x.objects.perf.slots.store(0, 3, x.ctx, x.objects.perf.init())); await x.objects.perf.slots.stored(x.apiFor('perf'), 0, 3, x.objects.perf.init());
    await x.set('patch', x.objects.patch.params[0], 10); const s = def19(dj70, x); assert.ok(s.gap > M.settle, 'a complete dump waits too');
  });
  assert.ok(at.filter(([a]) => a).length > 6); for (const [ask, heard, told] of at) { assert.ok(heard >= (ask ? 500 : 30), `${Math.round(heard)} ms after an answer`); if (ask) assert.ok(told >= 6000, `${Math.round(told)} ms after a change`); }
  function def19(def, y) { const s = def.fullDump[1]; s.bytes(y.ctx); return s; }
});

test('DJ-70: complete dump, library, translators', async () => {
  for (const def of [dj70, mk2]) {
    const x = unit(def), results = def.fullDump.map((s) => { assert.ok(s.entry); const messages = x.sim.handle(s.bytes(x.ctx)).filter((m) => s.accept(m)); assert.ok(s.expect(messages), s.label); return { label: s.label, count: messages.length, messages }; });
    def.afterFullDump({ ctx: x.ctx, results }); const msgs = results.flatMap((r) => r.messages), items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object).sort(), ['partial', 'partial', 'partial', 'patch', 'patch', 'patch', 'perf', 'phrases', 'sample', 'sample', 'sample']);
    for (const it of items) { const o = x.objects[it.object]; eq(o.fromSyx(it.msgs.map(u8)), it.data, it.object); if (o.toCommon) { const c = o.toCommon(it.data); assert.ok(c.name); eq(o.fromCommon(c, o.init()).data, it.data); delete c.extra; assert.equal(o.fromCommon(c, o.init()).data.length, o.size); } }
    const stopped = [{ label: 'Performances', count: 9, messages: results[1].messages.slice(0, 9) }]; def.afterFullDump({ ctx: x.ctx, results: stopped }); assert.equal(stopped[0].count, 0, 'half an answer is not kept');
  }
  const p = dj70.objects.find((o) => o.key === 'partial'), r = p.fromCommon({ kind: 'patch', name: 'X', filter: { type: 'lpf', cutoff: 0.5, env: { attack: 1, decay: 0, sustain: 0, release: 0 } }, osc: [{ coarse: 7 }], lfo: [{ wave: 'square', rate: 1 }] }, p.init()).data, g = (k) => readParam(r, D.PARTIAL_PARAMS.find((q) => q.key === k)); assert.deepEqual(['fMode', 'cutoff', 'fT1', 'coarse', 'wave', 'rate'].map(g), [0, 64, 127, 7, 4, 127]);
});

test('DJ-70: samples as WAV files both ways', async () => {
  for (const def of [dj70, mk2]) {
    const x = unit(def); await x.run(async () => {
      const api = x.apiFor('sample'), [save, load] = x.objects.sample.actions; let zip; api.save = (z, name) => { zip = { name, bytes: z }; }; await x.read('sample', 0); await save.run(api); const first = x.sim.records.get(0);
      api.pick = async () => [file(zip)]; await load.run(api); const copy = x.sim.records.get(3); eq(D.moveSample(copy, first), first); eq(x.sim.sound.get(3).subarray(0, 12000), x.sim.sound.get(0).subarray(0, 12000)); assert.equal(def._test.cur.sample, 3); assert.equal(x.said.at(-1)[0], 'good');
      api.pick = async () => [file(wav('My loop.wav', 6000, { start: 1000, end: 5999 }, 30000))]; api.form = async (_t, f) => Object.fromEntries(f.map((q) => [q.key, q.key === 'check' ? 'yes' : q.value])); await load.run(api); const d = x.sim.records.get(4); assert.equal(D.nameOf(d), 'My loop'); assert.equal(D.rateOf(d), 30000); assert.deepEqual(D.loopOf(d), { start: 1000, end: 5999 });
      assert.equal(x.sim.sound.get(4)[6000], x.sim.sound.get(4)[1000], 'the loop goes on behind its end');
      // settings of a sample never move it in the memory, and an empty number has no settings
      const o = x.objects.sample; await x.read('sample', 0); const other = D.initSample('OTHER', 12000, { seg: 9 }); D.putPoint(other, 'loop', 55); await x.send(o.sendAll.build(other, x.ctx)); const now = x.sim.records.get(0); assert.equal(D.segOf(now), 0); assert.equal(D.pointOf(now, 'loop'), 55); assert.throws(() => o.sendAll.build(D.initSample('X', 100), x.ctx), /another length/); await x.read('sample', 9); assert.throws(() => o.sendAll.build(other, x.ctx), /Read this sample/);
      const all = x.sim.handle; x.sim.handle = (b) => (b[1] === 0x7e ? [] : all.call(x.sim, b)); await load.run(api); assert.match(x.g.failed.message, /did not answer/); assert.equal(D.segsOf(x.sim.records.get(5)), 0);
      x.sim.handle = (b) => (b[1] === 0x7e && b[3] === 1 ? [u8([0xf0, 0x7e, 16, 0x7d, 0, 0xf7])] : all.call(x.sim, b)); await load.run(api); assert.match(x.g.failed.message, /memory is full/);
    });
  }
});

test('DJ-70: disks as WAV files and disks from WAV files', async () => {
  const made = await K.fromFiles([wav('b.wav', 6000, { start: 0, end: 5999 }), wav('a.wav', 300), wav('A.aiff.wav', 9216, null, 32000)]), d = K.openDisks(made.disks); assert.equal(made.disks.length, 1); assert.equal(d.name, 'NEW VOLUME'); assert.deepEqual(d.patches, d.partials); assert.equal(d.samples.length, 3); assert.equal(new Set(d.patches).size, 3); assert.deepEqual(d.samples.map((s) => s.seg), [0, 3, 4].map((v, i) => d.samples.slice(0, i).reduce((n, s) => n + s.segs, 0) || v * 0));
  eq(K.again(d)[0], made.disks[0]); const files = await K.toFiles(d, 'x'), back = await K.fromFiles(files); eq(back.disks[0], made.disks[0]); assert.equal(back.changed.length, 0);
  // another sound of the same length, a longer one, a file that is missing
  const name = files.find((f) => / b\.wav$/.test(f.name)).name, swap = (f) => files.map((q) => (q.name === name ? { ...f, name } : q)), same = await K.fromFiles(swap(wav(name, 6000, { start: 0, end: 5999 }, 44100, (i) => i))), s = K.openDisks(same.disks); assert.equal(same.changed.length, 1); assert.equal(K.wordsOf(s, s.samples.find((q) => D.nameOf(q.d) === 'b'))[5] - 32768, 5);
  const long = await K.fromFiles(swap(wav(name, 40000, null, 44100, (i) => i & 1023))), l = K.openDisks(long.disks), b = l.samples.find((q) => D.nameOf(q.d) === 'b'); assert.equal(b.segs, 9); assert.equal(K.wordsOf(l, b)[1500] - 32768, 476); assert.equal(l.total, l.samples.reduce((n, q) => n + q.segs, 0)); assert.deepEqual(l.patches, d.patches);
  await assert.rejects(K.fromFiles(files.filter((f) => f.name !== name)), /missing/); assert.throws(() => K.openDisks([new Uint8Array(K.HD)]), /not a disk image/);
  // two 720 KB disks
  const two = await K.fromFiles(Array.from({ length: 3 }, (_, i) => wav(`L${i}.wav`, 130000, null, 44100, (k) => (k * (i + 1)) & 255)), { size: K.DD }), t = K.openDisks(two.disks); assert.equal(two.disks.length, 2); assert.equal(K.wordsOf(t, t.samples[2])[129999] - 32768, (129999 * 3) & 255); const again = await K.fromFiles(await K.toFiles(t, 'y')); again.disks.forEach((q, i) => eq(q, two.disks[i])); assert.throws(() => K.openDisks(two.disks.slice(0, 1)), /2 disks/); assert.throws(() => K.openDisks(two.disks.slice(1)), /disk 2/);
});
