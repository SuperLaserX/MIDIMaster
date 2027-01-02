// Roland S-760 editor (js/devices/defs/roland-s760.js) with the demo unit: settings, messages, records, samples as WAV
// files, library. Against the unit's own program: roland-s760-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-s760.js';
import * as D from '../js/devices/defs/roland-s760-data.js';
import { disk } from '../js/devices/defs/roland-s760-disk.js';
import { openDisks as openDJ70, fromFiles as fromDJ70 } from '../js/devices/defs/roland-dj70-disk.js';
import * as B from '../js/devices/defs/roland-dj70-data.js';
import * as L from '../js/devices/defs/roland-sp700-lists.js';
import { marksOf, withMarks, pagesFor } from '../js/devices/defs/roland-s760-lists.js';
import { MARK_PAGES } from '../js/devices/defs/roland-s760-marks.js';
import { putMsgs } from '../js/devices/defs/roland-dj70-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';

const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ'), KEYS = ['perf', 'patch', 'partial'];
const file = (name, n, loop = null, rate = 44100) => { const bytes = new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / 9)))], rate, loop)); return { name, arrayBuffer: async () => bytes.slice().buffer }; };
const unit = () => { const sim = def.simulate(), x = bench(def, demoUnit(sim), 0); x.sim = sim; return x; }, list = (p) => (p.options ? p.options.map(([v]) => v) : [p.min ?? 0, p.max]);

test('S-760: every setting keeps its value and changes no other', () => {
  for (const o of def.objects.filter((x) => x.params.length)) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: a key used twice`);
    const probe = o.params.filter((p) => !p.readOnly && (o.key !== 'perf' || /_(1|2|16|32)$/.test(p.key)) && !/^(partial|assign)\d\d/.test(p.key)), d = o.init(); if (o.key === 'sample') { d[0x2a] = 0xff; d[0x2b] = 1; }
    for (const p of probe) for (const v of list(p)) { const rest = probe.filter((q) => q !== p), before = rest.map((q) => readParam(d, q)); writeParam(d, p, v); assert.equal(readParam(d, p), p.input ? Math.min(v, B.wordsOf(d) - 1) : v, `${o.key} ${p.key} ${v}`); assert.deepEqual(rest.map((q) => readParam(d, q)), before, `${o.key} ${p.key} ${v} changes another`); }
  }
});

test('S-760: messages of the unit and what they are', () => {
  const [ask] = [def.fullDump[0].bytes({ deviceId: 0 })]; assert.deepEqual([...ask], [0xf0, 0x41, 0, 0x34, 0x11, 0, 0, 0, 0, 0, 0, 0, 0x20, 0x60, 0xf7]); assert.equal(def.isRequest(u8(ask)), true);
  const o = def.objects[1], [m] = o.toSyx(o.init(), { deviceId: 0 }); assert.equal(def.recognise(u8(m)), true); assert.match(def.describe(u8(m)), /patch 1/); const bad = u8(m); bad[12] ^= 1; assert.equal(def.recognise(bad), false);
  const no = u8([0xf0, 0x41, 0, 0x34, 0x4e, 0xf7]); assert.match(def.describe(no), /refused/); assert.equal(def.isOwn(no), true); assert.equal(def.recognise(no), false);
});

test('S-760: pages read, changes live, records stored, names listed', async () => {
  const x = unit(); await x.run(async () => {
    for (const key of [...KEYS, 'sample', 'volume']) {
      const o = x.objects[key]; if (o.params.length) { const d = o.init(), p = o.params.find((q) => !q.readOnly); assert.deepEqual(o.sendParam(p, 1, d, x.ctx), [], 'nothing goes out before a read'); } assert.match(o.warning(x.ctx), /Not read|not read/);
      await x.read(key); assert.equal(o.warning(x.ctx), null); for (const p of o.params.filter((q) => !q.readOnly)) for (const v of list(p).slice(-2)) await x.set(key, p, p.input ? 77 : v); const d = u8(x.g.objectData[key]); eq(await x.read(key), d, key);
    }
    for (const [key, i] of [['perf', 40], ['patch', 100], ['partial', 254]]) {
      const o = x.objects[key], d = o.nameField[0].set(o.init(), 'Here'), api = x.apiFor(key); assert.match(o.slots.storeQuestion(0, i, x.ctx), new RegExp(`${i + 1}`)); await x.send(o.slots.store(0, i, x.ctx, d)); assert.equal(await o.slots.stored(api, 0, i, d), true); assert.equal(await o.slots.stored(api, 0, i - 1, d), false);
      const names = []; await o.slots.scanBank(api, 0, (k, n) => { names[k] = n; }); assert.equal(names.length, o.slots.count); assert.equal(names[i], await o.slots.fetchName(api, 0, i)); assert.match(names[i], /Here$/);
    }
  });
});

test('S-760: with Exclusive RX off the message says what to set', async () => {
  const x = unit(), all = x.sim.handle; await x.run(async () => {
    x.sim.handle = () => [u8([0xf0, 0x41, 0, 0x34, 0x4e, 0xf7])]; await assert.rejects(x.read('patch'), /Exclusive RX to On/); x.sim.handle = () => []; await assert.rejects(x.read('patch'), /does not answer/); x.sim.handle = all; await x.read('patch');
  });
});

test('S-760: complete dump, library, translators', () => {
  const x = unit(), msgs = def.fullDump.flatMap((s) => { assert.ok(s.entry); const m = x.sim.handle(u8(s.bytes(x.ctx))).filter((b) => s.accept(b)); assert.ok(s.expect(m), s.label); return m; }), items = def.libraryItems(msgs, x.ctx);
  assert.deepEqual(items.map((i) => i.object ?? i.key).sort(), ['partial', 'partial', 'partial', 'patch', 'patch', 'patch', 'perf', 'sample', 'sample', 'sample']);
  for (const it of items.filter((q) => q.object)) { const o = x.objects[it.object]; eq(o.fromSyx(it.msgs.map(u8)), it.data, it.object); if (o.toCommon) { const c = o.toCommon(it.data); assert.ok(c.name); eq(o.fromCommon(c, o.init()).data, it.data); delete c.extra; assert.equal(o.fromCommon(c, o.init()).data.length, o.size); } }
});

test('S-760: samples as WAV files both ways', async () => {
  const x = unit(); await x.run(async () => {
    const api = x.apiFor('sample'), [save, load] = x.objects.sample.actions; let zip; api.save = (bytes, name) => { zip = { name, arrayBuffer: async () => u8(bytes).buffer }; }; await x.read('sample', 0); await save.run(api); const first = x.sim.records.get(0);
    api.pick = async () => [zip]; await load.run(api); eq(D.KIT.moveSample(x.sim.records.get(3), first), first); eq(x.sim.sound.get(3).subarray(0, 12000), x.sim.sound.get(0).subarray(0, 12000)); assert.equal(x.said.at(-1)[0], 'good');
    api.pick = async () => [file('My loop.wav', 6000, { start: 1000, end: 5999 }, 30000)]; api.form = async (_t, f) => Object.fromEntries(f.map((q) => [q.key, q.key === 'check' ? 'yes' : q.value])); await load.run(api); const d = x.sim.records.get(4); assert.equal(B.nameOf(d), 'My loop'); assert.equal(B.rateOf(d), 30000); assert.deepEqual(D.KIT.loopOf(d), { start: 1000, end: 5999 });
  });
});

test('S-760: MIDI filters of two bits show what the unit shows, and write its bytes', () => {
  const o = def.objects.find((x) => x.key === 'perf'), p = (k) => o.params.find((q) => q.key === k), d = o.init(); assert.equal(readParam(d, p('fpan_1')), 2, 'a new performance: D');
  for (const [k, a, b, l] of [['at_10', 0xed, 0xef, [2, 0, 1, 2]], ['fpan_10', D.MAIN + 0x61, D.MAIN + 0x63, [0, 2, 1, 2]]]) l.forEach((v, i) => { d[a] = i & 2; d[b] = (i & 1) << 1; assert.equal(readParam(d, p(k)), v, `${k} ${i}`); });
});

test('S-760: disks as WAV files and disks from WAV files', async () => {
  const w = (name, n, loop = null, rate = 44100) => { const f = file(name, n, loop, rate); return f.arrayBuffer().then((x) => ({ name, bytes: new Uint8Array(x) })); };
  const made = await disk.fromFiles([await w('b.wav', 6000, { start: 0, end: 5999 }), await w('a.wav', 300, null, 32000)]), d = disk.openDisks(made.disks); assert.deepEqual(d.samples.map((s) => [s.seg, s.there]), [[5, true], [6, true]]); assert.equal(D.KIT.rateOf(d.samples[0].d), 32000); assert.equal(made.disks[0][0x0f], 0x32);
  const files = await disk.toFiles(d, 'x'), back = await disk.fromFiles(files); eq(back.disks[0], made.disks[0]); assert.equal(back.changed.length, 0); eq(disk.again(d)[0], made.disks[0]);
  const long = await disk.fromFiles([...files.filter((f) => !/ a\.wav$/.test(f.name)), { ...(await w('x', 800000)), name: files.find((f) => / a\.wav$/.test(f.name)).name }]), l = disk.openDisks(long.disks); assert.equal(long.disks.length, 2); assert.equal(long.changed.length, 1); eq(disk.wordsOf(l, l.samples[1]), disk.wordsOf(d, d.samples[1])); eq(long.disks[0].subarray(0x1f800, 0x25800), made.disks[0].subarray(0x1f800, 0x25800));
  assert.throws(() => openDJ70(made.disks), /another Roland sampler/); const dj = await fromDJ70([await w('a.wav', 300)]); assert.throws(() => disk.openDisks(dj.disks), /not a sound disk of the S-760/); assert.deepEqual(def.pages.map((p) => p.key), ['lists', 'disksamples']);
});

const K = def._test.K, LISTS = ['ids', 'quick', 'marks', 'preset', 'tname', 'tdata'];
/** The unit with the traffic of its cable shown to the editor, as the app does; dump(): SysDump started on the unit. */
const heard = () => {
  const x = unit(), { emit, send } = x.t, mem = (k) => x.sim.mem.get(k); x.g.offs = []; x.g.demo = false;
  x.t.emit = function (e, b) { if (e === 'sysex') emit.call(this, 'traffic', { dir: 'in', data: b }); return emit.call(this, e, b); }; x.t.send = (b, at) => { emit.call(x.t, 'traffic', { dir: 'out', data: u8(b) }); return send(b, at); }; def.opened(x.g);
  return { ...x, mem, dump() { for (const k of LISTS) for (const m of putMsgs(0, D.REGION[k].at, mem(k), [0x34])) x.t.emit('sysex', u8(m)); } };
};

test('S-760: templates and lists come with a SysDump only', async () => {
  const x = heard(), page = def._test.lists; await x.run(async () => {
    await assert.rejects(x.read('template', 0), /SysDump/); assert.equal(K.has(x.g), false); assert.ok(!def.fullDump.some((s) => /emplate|ists/.test(s.label))); assert.match(def.fullDumpNote, /SysDump/);
    for (const m of putMsgs(0, D.REGION.ids.at, x.mem('ids'), [0x34]).slice(0, 2)) x.t.emit('sysex', u8(m)); assert.equal(K.of(x.g).unit.ids, undefined, 'a part is not taken'); x.dump(); assert.equal(K.has(x.g), true); for (const k of LISTS) eq(K.of(x.g).unit[k], x.mem(k), k);
    // a template made from a partial, and put into another
    await x.read('partial', 1); const src = u8(x.g.objectData.partial), api = x.apiFor('partial'), [use, make] = x.objects.partial.actions; api.form = async (_t, l) => Object.fromEntries(l.map((q) => [q.key, q.key === 'i' ? '4' : q.value])); await make.run(api); await x.send([]); eq(D.templateOf(src, 'x').subarray(D.TNAME), x.mem('tdata').subarray(4 * D.TDATA, 5 * D.TDATA));
    const t = await x.read('template', 4); eq(t.subarray(D.TNAME), D.templateOf(src, 'x').subarray(D.TNAME)); await x.read('partial', 0); const other = u8(x.g.objectData.partial); await use.run(api); await x.send([]); eq(await x.read('partial', 0), D.withTemplate(other, t));
    // lists: changed here, sent whole, put back
    const ids = u8(x.mem('ids')), quick = u8(x.mem('quick')); assert.equal(page.change(x.g, 'ids', L.newId(page.now(x.g, 'ids'), 'A')), true); page.change(x.g, 'quick', L.sortEntries(page.now(x.g, 'quick'), 0)); eq(x.mem('ids'), ids, 'not sent yet'); assert.equal(page.changed(x.g, 'ids'), true);
    await page.send(x.g, 'ids'); await x.send([]); assert.deepEqual(L.idsOf(x.mem('ids')), ['BAS', 'DRM', 'KEY', 'MY ', 'A  ']); assert.equal(page.changed(x.g, 'ids'), false); eq(x.mem('quick'), quick, 'the other list stays'); eq(K.of(x.g).unit.ids, x.mem('ids')); eq(K.of(x.g).orig.ids, ids, 'the copy for Put back');
    page.undo(x.g); assert.equal(page.changed(x.g, 'quick'), false); page.change(x.g, 'ids', K.of(x.g).orig.ids.slice()); await page.send(x.g, 'ids'); await x.send([]); eq(x.mem('ids'), ids); for (const k of page.KEYS) assert.match(page.question(k), /^This replaces/); assert.match(page.question('quick'), /are lost.*Quick Load/);
  });
});

test('S-760: page marks', () => {
  const size = D.REGION.marks.size; let d = new Uint8Array(size).fill(0x55); const lists = MARK_PAGES.map((l) => l.slice(-20)); lists.forEach((l, k) => { d = withMarks(d, k, l); });
  lists.forEach((l, k) => { assert.deepEqual(marksOf(d, k).map((m) => ({ ...m, title: m.title.trim() })), l.map((m) => ({ ...m, title: m.title.trim() }))); eq(withMarks(d, k, marksOf(d, k)), d); const p = pagesFor(d, k); assert.equal(p.length, MARK_PAGES[k].length); assert.equal(new Set(p.map((q) => q.label)).size, p.length, 'every page has a name of its own'); });
  assert.throws(() => withMarks(d, 0, Array.from({ length: 20 }, () => ({ title: 'x', mode: [0, 0], path: Array(26).fill(1), cursor: Array(26).fill(0) }))), /more room/);
});
