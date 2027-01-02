// Roland SP-700 editor (js/devices/defs/roland-sp700.js) with the demo unit: settings, messages, records, templates, samples as WAV
// files, library. Against the unit's own program: roland-sp700-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-sp700.js';
import * as D from '../js/devices/defs/roland-sp700-data.js';
import * as L from '../js/devices/defs/roland-sp700-lists.js';
import * as B from '../js/devices/defs/roland-dj70-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav } from '../js/core/wav.js';
import { bench, demoUnit, u8 } from './helpers/roland-dj70-bench.js';

const eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m || 'bytes differ'), KEYS = ['perf', 'patch', 'partial', 'template'];
const file = (name, n, loop = null, rate = 44100) => { const bytes = new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / 9)))], rate, loop)); return { name, arrayBuffer: async () => bytes.slice().buffer }; };
const unit = () => { const sim = def.simulate(), x = bench(def, demoUnit(sim), 0); x.sim = sim; return x; }, list = (p) => (p.options ? p.options.map(([v]) => v) : [p.min ?? 0, p.max]);

test('SP-700: every setting keeps its value and changes no other', () => {
  for (const o of def.objects.filter((x) => x.params.length)) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: a key used twice`);
    const probe = o.params.filter((p) => !p.readOnly && (o.key !== 'perf' || /_(1|2|16|32)$/.test(p.key)) && !/^(partial|assign)\d\d/.test(p.key)), d = o.init(); if (o.key === 'sample') { d[0x2a] = 0xff; d[0x2b] = 1; }
    for (const p of probe) for (const v of list(p)) { const rest = probe.filter((q) => q !== p), before = rest.map((q) => readParam(d, q)); writeParam(d, p, v); assert.equal(readParam(d, p), p.input ? Math.min(v, B.wordsOf(d) - 1) : v, `${o.key} ${p.key} ${v}`); assert.deepEqual(rest.map((q) => readParam(d, q)), before, `${o.key} ${p.key} ${v} changes another`); }
  }
});

test('SP-700: messages of the unit and what they are', () => {
  const [ask] = [def.fullDump[0].bytes({ deviceId: 0 })]; assert.deepEqual([...ask], [0xf0, 0x41, 0, 0x34, 0x11, 0, 0, 0, 0, 0, 0, 0, 0x20, 0x60, 0xf7]); assert.equal(def.isRequest(u8(ask)), true);
  const o = def.objects[1], [m] = o.toSyx(o.init(), { deviceId: 0 }); assert.equal(def.recognise(u8(m)), true); assert.match(def.describe(u8(m)), /patch 1/); const bad = u8(m); bad[12] ^= 1; assert.equal(def.recognise(bad), false);
  const no = u8([0xf0, 0x41, 0, 0x34, 0x4e, 0xf7]); assert.match(def.describe(no), /refused/); assert.equal(def.isOwn(no), true); assert.equal(def.recognise(no), false);
});

test('SP-700: pages read, changes live, records stored, names listed', async () => {
  const x = unit(); await x.run(async () => {
    for (const key of [...KEYS, 'sample', 'volume']) {
      const o = x.objects[key]; if (o.params.length) { const d = o.init(), p = o.params.find((q) => !q.readOnly); assert.deepEqual(o.sendParam(p, 1, d, x.ctx), [], 'nothing goes out before a read'); } assert.match(o.warning(x.ctx), /Not read|not read/);
      await x.read(key); assert.equal(o.warning(x.ctx), null); for (const p of o.params.filter((q) => !q.readOnly)) for (const v of list(p).slice(-2)) await x.set(key, p, p.input ? 77 : v); const d = u8(x.g.objectData[key]); eq(await x.read(key), d, key);
    }
    for (const [key, i] of [['perf', 40], ['patch', 100], ['partial', 254], ['template', 7]]) {
      const o = x.objects[key], d = o.nameField[0].set(o.init(), 'Here'), api = x.apiFor(key); assert.match(o.slots.storeQuestion(0, i, x.ctx), new RegExp(`${i + 1}`)); await x.send(o.slots.store(0, i, x.ctx, d)); assert.equal(await o.slots.stored(api, 0, i, d), true); assert.equal(await o.slots.stored(api, 0, i - 1, d), false);
      const names = []; await o.slots.scanBank(api, 0, (k, n) => { names[k] = n; }); assert.equal(names.length, o.slots.count); assert.equal(names[i], await o.slots.fetchName(api, 0, i)); assert.match(names[i], /Here$/);
    }
  });
});

test('SP-700: with Exclusive RX off the message says what to set', async () => {
  const x = unit(), all = x.sim.handle; await x.run(async () => {
    x.sim.handle = () => [u8([0xf0, 0x41, 0, 0x34, 0x4e, 0xf7])]; await assert.rejects(x.read('patch'), /Exclusive RX to On/); x.sim.handle = () => []; await assert.rejects(x.read('patch'), /does not answer/); x.sim.handle = all; await x.read('patch');
  });
});

test('SP-700: templates made from a partial and put into another', async () => {
  const x = unit(); await x.run(async () => {
    await x.read('partial', 1); const src = u8(x.g.objectData.partial), api = x.apiFor('partial'), [use, make] = x.objects.partial.actions; api.form = async (_t, l) => Object.fromEntries(l.map((q) => [q.key, q.key === 'i' ? '4' : q.value]));
    await make.run(api); await x.read('partial', 0); const other = u8(x.g.objectData.partial); await use.run(api); await x.g.client.drain(); const now = await x.read('partial', 0); eq(now, D.withTemplate(other, D.templateOf(src, 'x'))); eq(now.subarray(0x4b, 0x70), src.subarray(0x4b, 0x70)); eq(now.subarray(0, 0x4b), other.subarray(0, 0x4b));
    await x.read('patch', 1); const p = x.apiFor('patch'); p.form = async () => ({ partial: '9', assign: '3', from: '10', to: '5' }); await x.objects.patch.actions[0].run(p); await x.g.client.drain(); assert.deepEqual([...(await x.read('patch')).subarray(0x25, 0x2b)], [9, 9, 9, 9, 9, 9]);
  });
});

test('SP-700: volume IDs, quick load lists, mark sets, preset templates', async () => {
  const x = unit(), page = def._test.lists; assert.deepEqual(def.pages.map((p) => p.key), ['lists']);
  await x.run(async () => {
    const d = await page.load(x.g); assert.deepEqual(L.idsOf(d.ids), ['BAS', 'DRM', 'KEY', 'MY ']); assert.equal(L.selectedId(d.ids), 'BAS'); assert.deepEqual(L.entriesOf(d.quick, 0), [{ i: 0, name: 'BAS:Demo B', time: '12.5', drive: '0' }, { i: 1, name: 'Demo A', time: '4.0', drive: '1' }]); assert.deepEqual(L.entriesOf(d.quick, 2), []);
    assert.deepEqual(L.marksOf(d.marks).filter(Boolean), [{ set: 1, key: 'F1', page: 'Patch Common', label: 'PchCom1' }]); const rows = L.presetRows(d.preset); assert.equal(rows.length, D.TEMPLATE_PARAMS.length); assert.ok(rows.every((r) => r.values.length === 10 && r.values.every((v) => v && v !== 'undefined')));
    assert.equal(await page.change(x.g, 'ids', L.newId(d.ids, 'A')), true); await page.change(x.g, 'quick', L.sortEntries(d.quick, 0)); let now = await (async () => { const past = page.stateOf(x.g).past; const r = await page.load(x.g); page.stateOf(x.g).past = past; return r; })(); assert.equal(L.idsOf(now.ids).at(-1), 'A  '); assert.deepEqual(L.entriesOf(now.quick, 0).map((e) => e.name), ['Demo A', 'BAS:Demo B']);
    await page.undo(x.g); await page.undo(x.g); now = await page.load(x.g); eq(now.ids, d.ids); eq(now.quick, d.quick); assert.equal(await page.change(x.g, 'ids', u8(now.ids)), false, 'nothing to send');
  });
  const d = L.withIds(new Uint8Array(D.REGION.ids.size), ['ABC']); for (const [t, m] of [['', /1 to 3/], ['ABC', /already/], ['\u00e9', /1 to 3/]]) assert.throws(() => L.newId(d, t), m); assert.throws(() => L.newId(L.withIds(d, Array.from({ length: 200 }, (_, i) => String(i).padStart(3, '0'))), 'X'), /full/);
});

test('SP-700: a preset template put into a partial', async () => {
  const x = unit(); await x.run(async () => {
    await x.read('partial', 1); const before = u8(x.g.objectData.partial), api = x.apiFor('partial'); let offered; api.form = async (_t, l) => { offered = l[0].options; return { i: 'p2' }; }; await x.objects.partial.actions[0].run(api); await x.g.client.drain(); assert.equal(offered.length, 10, 'no user template yet'); const d = await page(x); eq(await x.read('partial', 1), D.withTemplate(before, L.presetOf(d.preset, 2)));
  });
  function page(y) { return def._test.lists.load(y.g); }
});

test('SP-700: complete dump, library, translators', () => {
  const x = unit(), msgs = def.fullDump.flatMap((s) => { assert.ok(s.entry); const m = x.sim.handle(u8(s.bytes(x.ctx))).filter((b) => s.accept(b)); assert.ok(s.expect(m), s.label); return m; }), items = def.libraryItems(msgs, x.ctx);
  assert.deepEqual(items.map((i) => i.object ?? i.key).sort(), ['ids', 'marks', 'partial', 'partial', 'partial', 'patch', 'patch', 'patch', 'perf', 'preset', 'quick', 'sample', 'sample', 'sample']);
  for (const it of items.filter((q) => q.object)) { const o = x.objects[it.object]; eq(o.fromSyx(it.msgs.map(u8)), it.data, it.object); if (o.toCommon) { const c = o.toCommon(it.data); assert.ok(c.name); eq(o.fromCommon(c, o.init()).data, it.data); delete c.extra; assert.equal(o.fromCommon(c, o.init()).data.length, o.size); } }
});

test('SP-700: samples as WAV files both ways', async () => {
  const x = unit(); await x.run(async () => {
    const api = x.apiFor('sample'), [save, load] = x.objects.sample.actions; let zip; api.save = (bytes, name) => { zip = { name, arrayBuffer: async () => u8(bytes).buffer }; }; await x.read('sample', 0); await save.run(api); const first = x.sim.records.get(0);
    api.pick = async () => [zip]; await load.run(api); eq(D.KIT.moveSample(x.sim.records.get(3), first), first); eq(x.sim.sound.get(3).subarray(0, 12000), x.sim.sound.get(0).subarray(0, 12000)); assert.equal(x.said.at(-1)[0], 'good');
    api.pick = async () => [file('My loop.wav', 6000, { start: 1000, end: 5999 }, 30000)]; api.form = async (_t, f) => Object.fromEntries(f.map((q) => [q.key, q.key === 'check' ? 'yes' : q.value])); await load.run(api); const d = x.sim.records.get(4); assert.equal(B.nameOf(d), 'My loop'); assert.equal(B.rateOf(d), 30000); assert.deepEqual(D.KIT.loopOf(d), { start: 1000, end: 5999 });
  });
});

test('SP-700: MIDI filters of two bits show what the unit shows, and write its bytes', () => {
  const o = def.objects.find((x) => x.key === 'perf'), p = (k) => o.params.find((q) => q.key === k), d = o.init();
  for (const [k, a, b, l] of [['at_10', 0xed, 0xef, [2, 0, 1, 2]], ['fpan_10', D.MAIN + 0x61, D.MAIN + 0x63, [0, 2, 1, 2]]]) l.forEach((v, i) => { d[a] = i & 2; d[b] = (i & 1) << 1; assert.equal(readParam(d, p(k)), v, `${k} ${i}`); });
});
