// Moog Taurus 3: parameters, messages, live edits, old presets, settings, the demo unit and the translator. The unit's own
// system is run in tests/moog-taurus-3-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import tau, { channelOf, _test } from '../js/devices/defs/moog-taurus-3.js';
import * as F from '../js/devices/defs/moog-t3-format.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { M, u16, put16 } = F;
const obj = (key) => tau.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (g) => ({ deviceId: 0x7f, channel: 3, data: g ? { global: g } : {}, loaded: new Set(g ? ['global'] : []), names: {} });
const sum = (d) => Array.from({ length: d.length / 2 }, (_, i) => u16(d, i)).reduce((a, b) => a + b, 0) & 0xffff;
const text = (o, key, v) => formatParam(param(o, key), v);

test('every word belongs to a parameter or the name; options are lists; every group and section is listed', () => {
  for (const o of tau.objects) {
    const seen = new Set(), keys = new Set(), groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) {
      seen.add(p.offset / 2);
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group);
      if (p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    const missing = Array.from({ length: o.size / 2 }, (_, i) => i).filter((i) => !seen.has(i) && !(o.key === 'preset' && i >= 1 && i <= 12));
    assert.deepEqual(missing, [], o.key);
  }
});

test('messages: the unit\'s layout, a checksum that makes the sum 0, read back exactly', () => {
  const d = F.initPreset(), m = M.preset(7, d);
  assert.deepEqual(m.slice(0, 26), [0xf0, 4, 7, 5, 1, 7, 0, 0, 0, 0, 0, 0, 0, 0x3f, 4, 0, 0, 0, 0, 0, 0, 0, 1, 0x40, 0, 7]);
  assert.equal(m.length, 234);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  const back = F.decodePreset(m);
  assert.equal(sum(back), 0); assert.equal(u16(back, 0), 7); assert.equal(F.presetName(back), 'INIT');
  const list = Array.from({ length: 52 }, (_, i) => F.putName(d, `P${i}`)), g = F.initGlobal();
  assert.deepEqual([M.all(list).length, M.bulk(g, list).length], [11308, 11401], 'as long as the unit\'s own dumps');
  const x = F.decodeMany(M.bulk(g, list));
  assert.deepEqual([...x.global], [...g]); assert.ok(x.presets.every((p, i) => F.presetName(p) === `P${i}` && sum(p) === 0));
  const items = tau.libraryItems([M.bulk(g, list)]);
  assert.equal(items.length, 53); assert.equal(items[51].label, 'Preset M4'); assert.deepEqual(items[42].msgs, [M.preset(42, list[42])]);
});

test('dangerous messages: none is built, sent or taken for a dump', () => {
  const d = F.initPreset();
  for (const t of [0, 7, 9]) assert.ok(tau.neverSend([0xf0, 4, 7, t, 1, 0xf7]));
  for (const m of [[0xf0, 4, 7, 0, 1, 2, 0xf7], [0xf0, 4, 7, 7, 1, ...new Array(120).fill(0x40), 0xf7], M.request('all'), M.preset(1, d).slice(0, 100), [0xf0, 4, 5, ...M.preset(1, d).slice(3)]]) assert.ok(!tau.recognise(m));
  // a "current preset" message would be stored over the unit's preset: it goes out as controllers
  for (const t of [2, 4]) { const m = M.preset(3, d); m[3] = t; assert.ok(tau.recognise(m)); assert.ok(tau.rewriteOnSend(m, ctx()).every((x) => x[0] === 0xb3)); assert.deepEqual(tau.libraryItems([m])[0].msgs, []); }
  // Moog's own file of the factory presets becomes an ordinary bank
  const factory = M.all(Array.from({ length: 52 }, () => d)); factory[3] = 9;
  const [bank] = tau.rewriteOnSend(factory, ctx());
  assert.equal(bank[3], 1); assert.ok(tau.libraryItems([factory]).every((it) => it.msgs[0][3] === 5));
  const steps = [...tau.requests.map((r) => r.bytes()), M.request('bulk')];
  assert.ok(steps.every((m) => tau.isRequest(m)));
  // wrong checksums, as the unit itself writes them for converted presets, are put right
  const bad = M.preset(3, d); bad[bad.length - 2] ^= 5;
  assert.deepEqual(tau.rewriteOnSend(bad, ctx()), [M.preset(3, d)]);
});

test('live edits: controllers with the values the unit takes', () => {
  const o = obj('preset');
  const edit = (key, v) => { const d = F.initPreset(), p = param('preset', key); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };
  assert.deepEqual(edit('w26', 4095), [[0xb3, 19, 127], [0xb3, 51, 127]]);
  assert.deepEqual(edit('w26', 1), [[0xb3, 19, 0], [0xb3, 51, 4]]);
  assert.deepEqual([0, 1, 2].map((v) => edit('w1f', v)[0]), [[0xb3, 74, 0], [0xb3, 74, 43], [0xb3, 74, 86]]);
  assert.deepEqual(edit('w36', 1234), [[0xb3, 4, 20], [0xb3, 36, 34]]);
  assert.deepEqual([2, 3].map((v) => edit('w2c', v)[0][2]), [64, 96]);
  for (const [k, v] of [['w2c', 5], ['w2c', 6], ['w42', 3], ['w3d', 60], ['w0e', 5]]) assert.equal(edit(k, v), null, `${k}: only Store brings it`);
  for (const p of o.params.filter((q) => q.cc !== undefined && q.key !== 'w2c')) {
    for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.raw ? 127 : p.max, (p.min + p.max) >> 1]) {
      const x = F.initPreset(); writeParam(x, p, v);
      let y = F.initPreset(); for (const m of o.sendParam(p, v, x, ctx())) y = o.receive(m, y, ctx()) ?? y;
      assert.equal(readParam(y, p), v, `${p.key} ${v}`);
    }
  }
  // the unit names its waves in another order than it takes them
  assert.deepEqual([0, 32, 64, 96].map((v) => text('preset', 'w2c', readParam(o.receive([0xb3, 68, v], F.initPreset(), ctx()), param('preset', 'w2c')))), ['SQUARE', 'TRIANGLE', 'RAMP', 'SAW']);
  assert.ok(o.sendAll.build(F.initPreset(), ctx()).every((m) => m[0] === 0xb3 && m[1] < 128 && m[2] < 128 && m[1] < 120));
});

test('the channels and the preset in use come from the unit\'s settings', () => {
  const g = F.initGlobal(); put16(g, 5, 7); put16(g, 6, 9);
  const c = ctx(g), o = obj('preset');
  assert.equal(channelOf(c), 6); assert.equal(channelOf(ctx()), 3);
  assert.deepEqual(o.slots.recall(0, 42, c), [[0xc6, 42]]); assert.equal(u16(g, 4), 42);
  o.receive([0xc0, 5], F.initPreset(), c); assert.equal(u16(g, 4), 42, 'another channel');
  o.receive([0xc8, 5], F.initPreset(), c); assert.equal(u16(g, 4), 5, 'its own knob');
  assert.equal(o.receive([0xb0, 74, 127], F.initPreset(), c), null);
  assert.equal(u16(o.receive([0xb8, 74, 127], F.initPreset(), c), 0x1f), 2);
  // a new context for each message, as the module page gives: the halves of a knob still make one value
  let d = F.initPreset(); for (const m of [[0xb8, 19, 5], [0xb8, 51, 3]]) d = o.receive(m, d, ctx(g)) ?? d;
  assert.equal(u16(d, 0x26) >> 2, (5 << 7) | 3);
});

test('values as the unit shows them', () => {
  assert.equal(text('preset', 'w36', 1057), '105.7 BPM');
  assert.equal(text('preset', 'w20', 2047), '-1');
  assert.equal(text('preset', 'w2a', 2047), '1.59 Hz');
  assert.equal(text('preset', 'w2a', 4095), '101.39 Hz');
  assert.equal(text('preset', 'w3d', 64), 'GLOBAL');
  assert.equal(text('global', 'g08', 1024), '0');
  for (let t = F.MIN_BPM; t <= F.MAX_BPM; t++) assert.equal(F.bpmOf(F.wordOfBpm(t)), t);
  const rate = param('preset', 'w2a');
  for (const v of [0, 700, 2047, 4000, 4095]) assert.equal(rate.format(rate.parse(rate.format(v))), rate.format(v));
  assert.deepEqual([F.slotName(0), F.slotName(17), F.slotName(51)], ['A1', 'E2', 'M4']);
});

test('a preset of an older system is converted as the unit does', () => {
  const d = F.initPreset();
  for (const [i, v] of [[0x43, 0x47], [0x10, 2], [0x1d, 1], [0x1f, 0xaaac], [0x2a, 0xffff], [0x2b, 0xaaa8], [0x2f, 0x8000], [0x31, 0x7fff], [0x36, 0x8000], [0x37, 0x5000], [0x38, 0xffff], [0x39, 0xc000], [0x3d, 5]]) put16(d, i, v);
  const o = F.migrate(d);
  assert.deepEqual([0x43, 0x40, 0x1d, 0x1f, 0x42, 0x2b, 0x3e, 0x2f, 0x31, 0x35, 0x37, 0x38, 0x39, 0x3d].map((i) => u16(o, i)), [0xca, 2, 2, 2, 19, 0, 1, 1, 0, 9, 2, 0, 3, 0x40]);
  assert.equal(F.migrate(o), o, 'a preset of today stays as it is');
});

test('settings: written with the presets the unit holds at that moment, its marks kept', async () => {
  const unit = tau.simulate(), sent = [];
  unit.state.presets[8] = F.closed(F.putName(F.initPreset(), 'Just stored'), 8);
  put16(unit.state.global, 0x0f, 0x1234);
  const data = F.initGlobal(); writeParam(data, param('global', 'g07'), 0); writeParam(data, param('global', 'poly'), 3 * 256 + 2);
  const api = { data, ctx: ctx(data), toast() {}, send: (m) => { sent.push(m); unit.handle(m); }, g: { client: { request: async (m) => unit.handle(Array.from(m))[0] } } };
  await _test.writeSettings(api);
  assert.equal(sent.length, 1);
  assert.equal(F.presetName(unit.state.presets[8]), 'Just stored');
  assert.deepEqual([7, 0x0c, 0x0d, 0x0f].map((i) => u16(unit.state.global, i)), [0, 3, 2, 0x1234]);
  await assert.rejects(_test.writeSettings({ ...api, ctx: ctx() }), /Get from device/, 'never the starting values');
  put16(unit.state.global, 0, 0);
  await assert.rejects(_test.writeSettings(api)); assert.equal(sent.length, 1, 'settings of an unknown form: nothing sent');
});

test('the demo unit: one read serves both pages, a store makes the next one fresh', async () => {
  const unit = tau.simulate(), o = obj('preset'); let reads = 0;
  assert.ok(tau.identity(unit.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  const c = ctx(F.initGlobal());
  const api = { ctx: c, send: (l) => (Array.isArray(l[0]) ? l : [l]).forEach((m) => unit.handle(m)), g: { client: { request: async (m) => { reads++; return unit.handle(Array.from(m))[0]; } } } };
  await Promise.all([o.fetch(api), obj('global').fetch(api)]);
  assert.equal(reads, 1);
  for (const m of o.slots.store(0, 20, c, F.putName(F.initPreset(), 'Mine'))) unit.handle(m);
  assert.equal(F.presetName(await o.slots.fetch(api, 0, 20)), 'Mine'); assert.equal(reads, 2);
  assert.equal(F.presetName(await o.fetch(api)), 'Mine', 'it is the one in use');
  const names = []; await o.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 52); assert.equal(names[20], 'Mine');
  for (const r of tau.requests) assert.ok(tau.recognise(unit.handle(r.bytes())[0]), r.label);
});

test('the translator brings back its own preset and gives a sound for others', () => {
  const o = obj('preset'), d = F.putName(F.initPreset(), 'Trip'); put16(d, 0x12, 9);
  const c = o.toCommon(d);
  assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
  delete c.extra;
  for (const [k, v] of [['w26', 1800], ['w1f', 2], ['w2c', 3], ['w20', 3071], ['w21', 2300], ['w2f', 1], ['w19', 2000]]) writeParam(d, param('preset', k), v);
  const e = o.toCommon(d); delete e.extra;
  const { data } = o.fromCommon(e, o.init());
  for (const k of ['w26', 'w1f', 'w2c', 'w2f', 'w19', 'w18', 'w36', 'w2d', 'w2e', 'w2a']) assert.equal(readParam(data, param('preset', k)), readParam(d, param('preset', k)), k);
  assert.ok(Math.abs(readParam(data, param('preset', 'w20')) - 3071) < 3);
  const r = o.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'square', coarse: -12 }, { wave: 'saw' }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 0.5 } }, o.init()).report;
  assert.ok(r.dropped.includes('Noise') && r.approximated.some((x) => /sawtooth/.test(x)));
});
