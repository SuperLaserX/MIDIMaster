// Roland SE-02 (js/devices/defs/roland-se02*.js): the definition, its messages, the demo unit behind the app's own client, the
// complete dump, backup files and the translator. tests/roland-se02-emu.test.js checks the same messages against the unit's own
// operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import { COMMON_MODEL } from '../js/core/mainlib/common.js';
import { PATCH } from '../js/devices/defs/roland-se02-data.js';
import { readBackup, writeBackup, fileKind } from '../js/devices/defs/roland-se02-files.js';
import system1 from '../js/devices/defs/roland-system1.js';
import def, { ccValue, stepsPlayed } from '../js/devices/defs/roland-se02.js';

const list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o), u8 = (m) => Uint8Array.from(m), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const sum = (b) => (128 - (b.reduce((a, v) => a + v, 0) & 127)) & 127;
const dt1 = (...body) => [0xf0, 0x41, 0x10, 0, 0, 0, 0x44, 0x12, ...body, sum(body), 0xf7], rq1 = (...body) => [0xf0, 0x41, 0x10, 0, 0, 0, 0x44, 0x11, ...body, sum(body), 0xf7];
const [patch, pattern, song, system] = def.objects, X = def._test, P = (o, k) => o.params.find((p) => p.key === k);
const changed = (o, base, values) => { const d = u8(base); for (const [k, v] of Object.entries(values)) (P(o, k).set ? P(o, k).set(d, v) : writeParam(d, P(o, k), v)); return d; };
function open() {
  const t = new LoopbackTransport({ sysex: '41', model: 'SE-02' }, def), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e6 });
  const ctx = { channel: 0, loaded: new Set(), data: {} }, all = []; t.on('sysex', (raw) => all.push(raw));
  const send = async (out) => { for (const m of list(out)) await client.send(u8(m)); await client.drain?.(); };
  return { t, sim: t.sim, client, ctx, all, send, api: { g: { client, objectData: ctx.data }, ctx } };
}

test('SE-02: the definition', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size, o.params.length]), [['patch', 240, 60], ['pattern', 144, 124], ['song', 144, 69], ['system', 16, 11]]); assert.equal(PATCH.length, 60);
  assert.equal(def.deviceId, false); assert.deepEqual(def.sysex, { manufacturer: [0x41], model: [0, 0, 0, 0x44], deviceIdDefault: 0x10 }); assert.equal(deviceFamily({ id: 'roland-se02', maker: 'Roland', model: 'SE-02' }), 'analog');
  for (const obj of def.objects) {
    const laid = obj.layout.flatMap((c) => (c.rows ?? []).flatMap((r) => r.keys)), inGrid = obj.params.filter((p) => obj.groupInfo?.[p.group]?.pattern).map((p) => p.key);
    assert.deepEqual([...laid, ...inGrid].sort(), obj.params.map((p) => p.key).sort(), `${obj.key}: every value once`);
    const first = obj.init(), used = new Set();
    for (const p of obj.params) {
      for (const b of upTo(p.nibbles ?? 1)) { assert.ok(!used.has(p.offset + b), `${p.key}: a byte of its own`); used.add(p.offset + b); }
      const v = readParam(first, p); assert.ok(v >= p.min && v <= p.max, p.key); assert.equal(typeof formatParam(p, p.max), 'string');
      if (/^value\d/.test(p.key)) continue; for (const w of [p.min, p.max]) { const d = u8(first); writeParam(d, p, w); assert.equal(readParam(d, p), w, `${p.key} = ${w}`); }
    }
  }
  assert.equal(patch.name(patch.init()), 'INIT PATCH'); assert.deepEqual(patch.nameField.map((f) => f.length), [16, 16]); assert.ok(generatorOf(patch)); for (const o of [pattern, song, system]) assert.equal(generatorOf(o), null);
  assert.deepEqual(patch.slots.banks.map(([b]) => [b, patch.slots.writable(b), patch.slots.readable(b)]), [[3, true, true], [0, false, false], [1, false, false], [2, false, false], [4, false, false]]);
});

test('SE-02: the demo unit behind the app\'s client: read, edit, store, play', async () => {
  const x = open(), st = x.sim.state; assert.deepEqual(Array.from(await x.client.identity(0x7f, 500)).slice(5, 10), [0x41, 0x44, 3, 0, 0]);
  for (const obj of def.objects) {
    const d = await obj.fetch(x.api), now = () => (obj === system ? st.system : st[obj.key][0]);
    for (const p of obj.params) if (!/^(value|prm)\d/.test(p.key)) { const v = obj === song && /^bank/.test(p.key) ? 4 : p.max; writeParam(d, p, v); await x.send(p.send(v, x.ctx, d)); assert.equal(readParam(now(), p), v, p.key); }
    if (obj === system) continue;
    const n = obj === song ? 15 : 127, before = st[obj.key].map((m) => m.slice()); await x.send(obj.slots.store(3, n, x.ctx, d)); st[obj.key].forEach((m, k) => assert.deepEqual(m, k === n + 1 ? d : before[k]));
    assert.deepEqual(await obj.slots.fetch(x.api, 3, n), d); const first = obj.init(); await x.send(obj.sendAll.build(first, x.ctx)); assert.deepEqual(await obj.fetch(x.api), first);
  }
  await x.send(system.sendAll.build(system.init(), x.ctx));
  await x.send(patch.slots.recall(3, 5, x.ctx)); assert.deepEqual(await patch.fetch(x.api), st.patch[6]); assert.equal(await patch.slots.fetchName(x.api, 3, 5), patch.name(st.patch[6]));
  await x.send(patch.slots.recall(1, 5, x.ctx)); assert.equal(patch.name(await patch.fetch(x.api)), 'Preset B 006');
  const n = x.all.length; for (const m of [rq1(0x21, 0x10, 0, 0, 0, 0, 0, 2), rq1(5, 0, 0, 1, 0, 0, 0, 2), [0xf0, 0x41, 0x10, 0, 0, 0, 0x45, 0x11, 5, 0, 0, 0, 0, 0, 0, 2, 0x79, 0xf7]]) x.t.send(u8(m));
  await new Promise((r) => setTimeout(r, 60)); assert.equal(x.all.length, n, 'no answer'); x.client.dispose?.();
});

test('SE-02: the complete dump and the libraries', async () => {
  const x = open(), got = []; assert.equal(def.fullDump.length, 128 + 128 + 16 + 4);
  for (const step of def.fullDump) {
    const from = x.all.length; for (const m of list(step.bytes(x.ctx))) { assert.ok(def.isRequest(u8(m))); assert.equal(def.skipOnSend(u8(m)), null); x.t.send(m); }
    for (let i = 0; i < 100 && x.all.length === from; i++) await new Promise((r) => setTimeout(r, 2));
    const out = x.all.slice(from); assert.equal(out.length, 1, step.label); assert.ok(step.accept(out[0]), step.label); got.push(...out);
  }
  assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['USER patches', 'Patterns', 'Songs', 'Patch in use', 'Pattern in use', 'Song in use', 'System settings']);
  const items = def.libraryItems(got); assert.equal(items.length, 276); assert.deepEqual([items[0], items[128], items[271], items[275]].map((i) => i.label), ['USER 001', 'Pattern 001', 'Song 16', 'System settings']);
  items.forEach((item) => { const o = def.objects.find((q) => q.key === item.object); assert.ok(o.fromSyx(item.msgs), item.label); }); assert.deepEqual(patch.fromSyx(items[7].msgs), x.sim.state.patch[8]); assert.equal(items[7].name, patch.name(x.sim.state.patch[8]));
  assert.equal(got.filter((m) => def.skipOnSend(m)).length, 0, 'everything the unit sends may go back'); x.client.dispose?.();
});

test('SE-02: messages', () => {
  const ctx = { channel: 3 }, d = changed(patch, patch.init(), { cutoff: 0xa5 }), at = P(patch, 'cutoff').offset;
  assert.deepEqual(Array.from(P(patch, 'cutoff').send(0xa5, ctx, d)), dt1(5, 0, 0, at, 10, 5)); assert.equal(patch.sendAll.build(d, ctx).length, 1);
  assert.deepEqual(patch.slots.recall(4, 2, ctx), [[0xb3, 0, 4], [0xc3, 2]]); assert.deepEqual(Array.from(patch.slots.store(3, 127, ctx, d)[0]).slice(8, 12), [6, 0x7f, 0, 0]); assert.deepEqual(Array.from(song.slots.store(0, 15, ctx, song.init())[0]).slice(8, 12), [0x21, 15, 0, 0]);
  const heard = u8(dt1(5, 0, 0, at, 1, 2)); assert.equal(readParam(patch.receive(heard, d, ctx), P(patch, 'cutoff')), 18); assert.equal(pattern.receive(heard, pattern.init()), null); assert.match(def.describe(heard), /Patch in use: .*18$/);
  assert.equal(def.describe(u8(rq1(0x11, 4, 0, 0, 0, 0, 1, 16))), 'SE-02 request: Pattern 005'); assert.equal(def.describe(u8([0xf0, 0x41, 0x10, 0, 0, 0, 0x45, 0x12, 0, 0, 0, 0, 0, 0, 0xf7])), null);
  // a controller of the panel, on the channel of the page; a finer value already there stays
  const p = P(patch, 'cutoff'), cc = (v, ch = 3) => patch.receive([0xb0 | ch, p.cc, v], d, ctx); assert.equal(readParam(cc(10), p), ccValue(p, 10)); assert.equal(cc(10, 4), null); assert.equal(cc(0xa5 >> 1), null); assert.deepEqual([0, 127].map((v) => ccValue(p, v)), [0, 255]);
  const bad = u8(heard); bad[bad.length - 2] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.isOwn(bad), true);
  const stop = (m) => def.skipOnSend(u8(m)) ?? '';
  assert.match(stop(dt1(5, 0, 0, at, 0, 0, 0)), /^$/); assert.match(stop(dt1(5, 0, 0, P(patch, 'wave1').offset, 0, 6)), /out of range/); assert.match(stop(dt1(6, 0, 1, 0x6e, 0, 0, 0)), /longer/); assert.match(stop(dt1(2, 0, 0, 0, 0)), /version/);
  for (const a of [[5, 0, 0, 1], [5, 1, 0, 0], [0x21, 0x10, 0, 0], [7, 0, 0, 0], [0x70, 0, 0, 0], [0, 0, 0, 0x10], [0x10, 0, 0, 1], [0x10, 0, 0, 0x17]]) assert.match(stop(dt1(...a, 0)), /does not have/);
});

test('SE-02: the pattern: steps played, and a moved control with its value', () => {
  const at = (length, first, last) => stepsPlayed(changed(pattern, pattern.init(), { length, first, last }));
  assert.deepEqual([at(15, 0, 15), at(15, 4, 7), at(15, 7, 4), at(7, 2, 15), at(3, 8, 12), at(7, 9, 5)], [[0, 15], [4, 7], [4, 7], [2, 7], [0, 3], [0, 5]]);
  const wave = P(patch, 'wave1').ctl, d = changed(pattern, pattern.init(), { prm3: 0, value3: 200 }), p = P(pattern, 'prm3'); p.set(d, wave); assert.equal(P(pattern, 'value3').get(d), 5, 'limited to the positions of the switch');
  assert.deepEqual(Array.from(p.send(wave, {}, d)), dt1(0x10, 0, 0, 0x25, wave, 0, 5)); assert.equal(P(pattern, 'value3').dynamic(d).max, 5);
  const grid = pattern.groupInfo.Steps?.pattern ?? Object.values(pattern.groupInfo).find((g) => g.pattern).pattern, model = grid({ data: d, params: pattern.params, ctx: {} }); assert.equal(model.length, 16); assert.ok(model.lanes.every((l) => l.steps.length === 16 && l.steps.every(Boolean)));
});

test('SE-02: the song: "no change" is read as that', () => {
  const d = changed(song, song.init(), { bank2: 5, patch2: 0, bank3: 5, patch3: 1 }), back = song.fromSyx([u8(dt1(0x20, 0, 0, 0, ...d))]);
  assert.deepEqual(['bank1', 'bank2', 'bank3'].map((k) => readParam(back, P(song, k))), [6, 6, 5]); assert.deepEqual(Array.from(P(song, 'bank3').send(5, {}, d)), dt1(0x20, 0, 0, 0x22, 5, 1));
  assert.deepEqual(def.rewriteOnSend(u8(dt1(0x21, 3, 0, 0, ...d))).map((m) => Array.from(m)), [dt1(0x21, 3, 0, 0, ...back)]); assert.equal(def.rewriteOnSend(u8(dt1(0x21, 3, 0, 0, ...back))), null); assert.equal(def.rewriteOnSend(u8(dt1(6, 3, 0, 0, 5, 0))), null);
  const off = changed(song, d, { bank3: 6 }); assert.equal(off[0x23], 0, 'no bank, no number'); assert.deepEqual(P(song, 'patch3').dynamic(off, {}), { hidden: true });
  const names = new Map([['4:1', 'Glass']]); assert.equal(P(song, 'patch3').dynamic(d, { names: { patch: names } }).options[1][1], '002 Glass');
});

test('SE-02: backup files', async () => {
  const made = { patch: X.setName(changed(patch, patch.init(), { cutoff: 77 }), 'File 1'), pattern: changed(pattern, pattern.init(), { on2: 1, gate2: 101, prm2: 25, value2: 99, shuffle: -7, bank: -1 }), song: changed(song, song.init(), { pattern1: 128, bank1: 4, patch1: 9, repeat1: 100 }) };
  for (const o of [patch, pattern, song]) {
    const K = X.KINDS[o.key], d = made[o.key], t = writeBackup(d, K, o.key), bytes = new TextEncoder().encode(t); assert.equal(fileKind(t), o.key); assert.deepEqual(readBackup(t, K), d); assert.deepEqual(def.files[0].patches(bytes, 'x').map((e) => [e.object, e.data]), [[o.key, d]]); assert.ok(def.files[0].identify(bytes));
    let shown = null, saved = null; const api = { data: d, setData: (v) => { shown = v; }, toast: () => {}, pickFiles: async () => [{ name: 'x.PRM', arrayBuffer: async () => bytes.buffer }], formDialog: async () => ({ n: '9' }), download: (a, n) => { saved = [a, n]; } };
    await o.actions[0].run(api); assert.deepEqual(shown, d); await o.actions[1].run(api); assert.deepEqual(saved, [t, `${K.file}9.PRM`]);
    await assert.rejects(o.actions[0].run({ ...api, pickFiles: async () => [{ name: 'y.prm', arrayBuffer: async () => new ArrayBuffer(4) }] }), /is not a/);
  }
  assert.equal(def.files[0].identify(new TextEncoder().encode('hello')), null);
});

test('SE-02: translator', () => {
  const d = X.setName(changed(patch, patch.init(), { cutoff: 120, reso: 60, bend: 6, delay: 90, wave1: 4 }), 'Translate me'), c = patch.toCommon(d); assert.equal(c.model, COMMON_MODEL); assert.equal(c.name, 'Translate me');
  assert.deepEqual(patch.fromCommon(c).data, d); const inRange = (data) => { for (const p of patch.params) { const v = readParam(data, p); assert.ok(v >= p.min && v <= p.max, p.key); } };
  const again = patch.fromCommon({ ...c, extra: {} }); inRange(again.data); for (const k of ['cutoff', 'reso', 'bend', 'delay', 'wave1', 'wave2', 'range1', 'fine2', 'fa', 'fd', 'fs', 'ad', 'rel']) assert.equal(readParam(again.data, P(patch, k)), readParam(d, P(patch, k)), k);
  const o = system1.objects[0], r = patch.fromCommon(o.toCommon(o.init())); inRange(r.data); assert.equal(patch.name(r.data), 'INIT PATCH'); assert.ok(r.report.mapped.length > 5);
});
