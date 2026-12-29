// Rhodes VK-1000 (js/devices/defs/rhodes-vk1000*.js): messages, settings, the dump that the panel starts, storing, library, translator. All from its manual:
// no emulator and no unit is behind these tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const { def, _test } = await import('../js/devices/defs/rhodes-vk1000.js'), { P } = _test;
const { readParam, writeParam, paramRange, formatParam } = await import('../js/core/model/memmap.js'), { Emitter } = await import('../js/core/emitter.js');
const [patch] = def.objects, { upTo } = P, hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), param = (k) => patch.params.find((p) => p.key === k);

/** The demo unit behind a transport; ctx is new at every use, as in the app. */
const bench = () => {
  const unit = def.simulate(), transport = new Emitter(), data = {}, sent = [], told = []; transport.sim = unit;
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : out.length ? [out] : []) { sent.push(m); unit.handle(m); } };
  const g = { entry: { model: 'VK-1000' }, transport, objectData: data, emit() {}, get ctx() { return { channel: 2, deviceId: 16, data }; } };
  const api = { g, get ctx() { return g.ctx; }, get data() { return data.patch ?? P.first(); }, setData: (d) => { data.patch = d; }, send, toast: (t) => told.push(t), confirm: async () => true };
  return { unit, g, sent, send, api, told };
};

test('messages: address, sum and size of the manual', () => {
  const m = P.message(16, P.place(0, 0) + 0x0f, [100]); assert.deepEqual(m, [...hex('F0 41 10 48 12 01 00 0F 64'), (128 - (1 + 15 + 100)) & 127, 0xf7]);
  const at = (...a) => P.message(16, P.place(...a), [0]).slice(5, 8);
  assert.deepEqual([at(0, -1), at(0, 2), at(1, -1, 1), at(1, -1, 63), at(1, 0, 1), at(1, 0, 63), at(2, -1, 0), at(2, 2, 63)], ['00 00 00', '03 00 00', '04 02 00', '04 7E 00', '05 00 40', '05 1F 40', '08 00 00', '0B 1F 40'].map(hex));
  for (const a of [0, 1, 2]) for (const k of [-1, 0, 1, 2]) for (const n of a ? [0, 5, 63] : [0]) assert.deepEqual(P.whereIs(P.place(a, k, n) + 9), { area: a, k, n, at: 9 });
  assert.equal(P.whereIs(hex('01 00 40').reduce((s, v) => s * 128 + v, 0)), null); assert.equal(P.whereIs(12 << 14), null);
  const bad = [...m]; bad[8] ^= 1; assert.equal(P.parse(bad), null); assert.equal(def.recognise(m), true); assert.equal(def.recognise(bad), false); assert.match(def.describe(m), /Upper tone in use/); assert.match(def.describe(bad), /damaged/);
  assert.deepEqual([P.patchNo(1, 0), P.patchNo(1, 63), P.patchNo(2, 8), P.toneNo(0, 0), P.toneNo(2, 63)], ['A11', 'A88', 'B21', 'U11', 'P88']);
});

test('settings: every value kept, one byte each, every byte that means something has one', () => {
  const spare = [0x0f, 0x10, ...[0x14, 0x18, 0x1c, 0x20, 0x24, 0x28, 0x2c, 0x30, 0x34, 0x38], ...upTo(16).map((i) => 0x3c + i), 0x6b, ...upTo(4).map((i) => 0x7c + i), 0x83, 0x87, 0x8b, 0x8f, 0x93, 0x97, ...upTo(75).map((i) => 0xb5 + i)];
  const tone = [0x1f, ...upTo(20).map((i) => 0x2c + i)], seen = new Set([...upTo(12), ...spare, ...upTo(3).flatMap((k) => [...upTo(12), ...tone].map((i) => P.toneAt(k) + i))]);
  assert.equal(new Set(patch.params.map((p) => p.key)).size, patch.params.length);
  for (const p0 of patch.params) {
    const base = P.first(); if (p0.offset < 256 && p0.offset >= 0x80 && /\.cc$/.test(p0.key)) base[p0.offset + 1] = 1;
    const p = { ...p0, ...p0.dynamic?.(base, {}) }, { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : [min, max]; assert.ok(!seen.has(p.offset), p.key); seen.add(p.offset); assert.ok(values.includes(base[p.offset]) || (base[p.offset] >= min && base[p.offset] <= max), p.key);
    for (const v of values) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.equal(d[p.offset], v); assert.ok(d.every((x, i) => i === p.offset || x === base[i])); assert.doesNotMatch(p.options ? String(p.options.find(([x]) => x === v)[1]) : formatParam(p, v), /undefined|NaN/); }
  }
  assert.deepEqual(upTo(P.SIZE).filter((i) => !seen.has(i)), []);
  const at = { 'upper.level': 0x11, 'pedal.vibratoType': 0x3b, 'eq.total': 0x59, 'rotary.lowLow': undefined, 'rotary.depthLow': 0x64, 'rotary.levelHigh': 0x67, 'reverb.timeRight': 0x78, 'extUpper.program': 0xab, 'extLower.program': 0xb3, motorOff: 0xb4, 'pedal3.what': 0x96, 't1.bar9': 256 + 64 + 0x17, 't2.temperament': 256 + 128 + 0x2b };
  for (const [k, o] of Object.entries(at)) assert.equal(param(k)?.offset, o, k);
  assert.equal(formatParam(param('eq.low'), 0), '-12 dB'); assert.equal(formatParam(param('eq.low'), 100), '+12 dB'); assert.equal(formatParam(param('upperZone.to'), 75), formatParam({ ...param('upperZone.to'), max: 200 }, 75));
});

test('a change is one message for the patch or the tone in use', () => {
  const x = bench(), d = P.first(); x.send(patch.sendAll.build(d, x.g.ctx)); assert.deepEqual(x.unit.sound(), d); assert.equal(patch.sendAll.memory, false);
  for (const p of patch.params) {
    const now = d[p.offset], v = p.options ? p.options[p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min; writeParam(d, p, v); x.sent.length = 0; x.send(patch.sendParam(p, v, d, x.g.ctx));
    assert.equal(x.sent[0].length, 11, p.key); assert.equal(x.sent.length, /\.tone$/.test(p.key) && p.offset < 15 ? 2 : 1, p.key); assert.deepEqual(x.unit.sound(), d, p.key);
  }
  patch.nameField.forEach((f, i) => { const e = f.set(d, `Name ${i}`) ?? d; x.send([f.send(e, x.g.ctx)].flatMap((m) => (Array.isArray(m[0]) ? m : [m]))); assert.deepEqual(x.unit.sound(), e); d.set(e); }); assert.equal(P.nameOf(d), 'Name 0'); assert.equal(P.toneName(d, 2), 'Name 3');
});

test('reading: the dump started on the panel fills the list; Edit plays the patch', async () => {
  const x = bench(); assert.equal(patch.slots.names(0, x.g.ctx), null); await assert.rejects(patch.slots.fetch(x.api, 0, 1), /Get from device/); await patch.actions[0].run(x.api); assert.match(x.told[0], /Read the memory first/);
  const d = await patch.fetch(x.api); assert.deepEqual(d, x.unit.sound()); assert.deepEqual(patch.slots.names(0, x.g.ctx).slice(0, 2), ['Demo Organ', 'Demo Full']); assert.equal(patch.slots.names(1, x.g.ctx), null);
  const e = await patch.slots.fetch(x.api, 0, 1); assert.deepEqual(x.unit.sound(), e); assert.equal(P.nameOf(e), 'Demo Full'); assert.match(param('lower.tone').dynamic(e, x.g.ctx).options[0][1], /L11 Init Lower/);
  const w = e.slice(); w[P.SELECT] = 2; x.g.objectData.patch = w; await patch.actions[0].run(x.api); assert.equal(readParam(x.api.data, param('t0.source')), 2); assert.deepEqual(x.unit.sound(), x.api.data);
  assert.deepEqual([patch.slots.recall(0, 5, x.g.ctx), patch.slots.recall(1, 5, x.g.ctx)], [[0xc2, 5], [0xc2, 69]]);
  // a dump of the memory alone, in messages of another size: the first patch is played, so the page and the unit agree
  const y = bench(), all = x.unit.memory, raw = upTo(4).flatMap((k) => { const size = k ? 64 : 256, whole = upTo(64).flatMap((n) => Array.from(all.whole(1, k - 1, n))); return upTo(Math.ceil(64 * size / 100)).map((i) => P.message(16, P.place(1, k - 1) + i * 100, whole.slice(i * 100, i * 100 + 100))); });
  y.unit.dump = () => raw; y.unit.handle([0xc0, 9]); const f = await patch.fetch(y.api); assert.equal(P.nameOf(f), 'Demo Organ'); assert.deepEqual(y.unit.sound(), f);
  const z = bench(); def.status(z.g); raw.slice(0, 3).forEach((m) => z.g.transport.emit('sysex', Uint8Array.from(m))); assert.equal(patch.slots.names(0, z.g.ctx)[0], 'Demo Organ'); def.status(null);
});

test('Store: the patch and the tones that are new, with a question that names them', async () => {
  const x = bench(), d0 = P.first('Mine'); assert.match(patch.slots.storeQuestion(0, 3, x.g.ctx, d0), /patch A14\? This replaces the patch and the tones U11, L11, P11\. Other patches may/);
  await patch.fetch(x.api); const d = (await patch.slots.fetch(x.api, 0, 1)).slice(); d[P.toneAt(1) + 0x0f] = 33; d[P.SELECT + 1] = 0; assert.match(patch.slots.storeQuestion(0, 3, x.g.ctx, d), /"Demo E\.Piano" and the tones L11\. 1 other patch plays them too/);
  x.sent.length = 0; x.send(patch.slots.store(0, 3, x.g.ctx, d)); assert.equal(x.sent.length, 2); assert.deepEqual(x.unit.memory.sound(1, 3), d); assert.equal(patch.slots.names(0, x.g.ctx)[3], 'Demo Full');
  assert.match(patch.slots.storeQuestion(0, 3, x.g.ctx, d), /replaces "Demo Full"\.$/); assert.equal(patch.slots.writable(1), false);
});

test('library: every patch with its tones, tones of no patch, a question before memory is written', () => {
  const { unit, g } = bench(), dump = unit.dump(), items = def.libraryItems(dump); assert.equal(items.length, 65); assert.equal(items[2].name, 'Demo Full'); assert.equal(items[2].msgs.length, 4); assert.deepEqual(P.gather(items[2].msgs).sound(1, 1), items[2].data); assert.deepEqual(patch.fromSyx(items[2].msgs), items[2].data);
  const lone = def.libraryItems(dump.filter((m) => m[5] !== 4)); assert.equal(lone.length, 1 + 192); assert.equal(lone[1].object, null); assert.match(lone[1].label, /Upper tone U11/);
  assert.match(def.sendQuestion(dump), /64 patches and 192 tones/); assert.match(def.sendQuestion(items[2].msgs), /1 patch and 3 tones/); assert.equal(def.sendQuestion(patch.toSyx(P.first(), g.ctx)), null);
  const bad = [...dump[0]]; bad[20] ^= 1; assert.equal(def.tidySend([bad, dump[1], [0xc0, 1]], g.ctx).length, 2);
});

test('Head Library: whole at home, bars and effects elsewhere', () => {
  const m = bench().unit.memory;
  for (const n of upTo(4)) {
    const d = m.sound(1, n), c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const { extra: _x, ...plain } = c, r = patch.fromCommon(plain).data; assert.equal(P.nameOf(r), P.nameOf(d));
    for (const k of ['t0.source', 'upper.level', 'rotary.on', 'rotary.type', 'drive.on', 'reverb.on', ...(n < 2 ? upTo(9).map((i) => `t0.bar${i + 1}`) : [])]) assert.equal(readParam(r, param(k)), readParam(d, param(k)), `${n} ${k}`);
    for (const p of patch.params) { const { min, max } = paramRange(p); if (!p.options) assert.ok(r[p.offset] >= min && r[p.offset] <= max, p.key); }
  }
  const o = patch.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'saw' }], filter: { cutoff: 0.4 } }); assert.equal(readParam(o.data, param('t0.source')), 4); assert.ok(o.report.dropped.includes('Filter'));
});
