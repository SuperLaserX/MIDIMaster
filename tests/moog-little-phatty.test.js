// Moog Little Phatty: parameters, messages, live edits, dumps, the demo unit and the translator. The unit's own system is
// run in tests/moog-little-phatty-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import lp, { channelOf } from '../js/devices/defs/moog-little-phatty.js';
import * as F from '../js/devices/defs/moog-lp-format.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => lp.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (g) => ({ deviceId: 0x7f, channel: 3, data: g ? { global: g } : {}, loaded: new Set(g ? ['global'] : []), names: {} });

test('every bit belongs to a parameter or a name; options are lists; every group and section is listed', () => {
  for (const o of lp.objects) {
    const seen = new Uint8Array(o.size), keys = new Set(), groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) {
      if (p.key === 'lock') continue; // shares its bit with OS 3.12's clock source
      for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] |= p.bits ? ((1 << p.bits) - 1) << (p.shift || 0) : 255;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group);
      if (p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    const name = o.key === 'preset' ? [1, 13] : o.key === 'tuning' ? [0, 13] : [0, 0];
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 255 && !(i >= name[0] && i < name[0] + name[1])), [], o.key);
  }
});

test('messages: the unit\'s layout, read back exactly', () => {
  const d = F.initPreset();
  const m = M.preset(7, d);
  assert.deepEqual(m.slice(0, 23), [0xf0, 4, 5, 5, 3, 7, 0, 0, 0, 0, 0, 0, 1, 0x28, 5, 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual([m.length, M.panel(d).length, M.global(F.initGlobal()).length, M.sets(F.initSets()).length], [193, 193, 107, 75]);
  const noisy = Uint8Array.from({ length: F.PSIZE }, (_, i) => (i * 91 + 7) & 255);
  assert.deepEqual([...F.decodePreset(M.panel(noisy))], [...noisy]);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  const list = Array.from({ length: 101 }, (_, i) => F.putName(d, `P${i}`));
  const bulk = M.bulk(F.initGlobal(), F.initSets(), list);
  assert.deepEqual([bulk.length, M.bulk(F.initGlobal(680), F.initSets(), list).length, M.all(list).length], [17277, 17276, 17144]);
  assert.deepEqual([...F.decodeMany(bulk).global], [...F.initGlobal()]);
  const items = lp.libraryItems([bulk]);
  assert.equal(items.length, 102);
  assert.equal(items[42].name, 'P42'); assert.deepEqual(items[42].msgs, [M.preset(42, list[42])]);
});

test('its own messages only: no request, firmware or other message is taken for a dump', () => {
  for (const m of [M.panel(F.initPreset()), M.preset(1, F.initPreset()), M.global(F.initGlobal()), M.sets(F.initSets())]) assert.ok(lp.recognise(m));
  for (const m of [M.request('all'), [0xf0, 4, 5, 0, 1, 2, 0xf7], [0xf0, 4, 5, 1, 1, ...new Array(30).fill(0), 0xf7], [0xf0, 4, 0x54, 1, 0xf7], [0xf0, 0x41, 5, 4, 0xf7], M.panel(F.initPreset()).slice(0, 100)]) assert.ok(!lp.recognise(m));
  // the "current preset" message would be stored over the unit's preset: nothing sends it
  const d = F.initPreset();
  const [item] = lp.libraryItems([M.current(d)]);
  assert.equal(F.kindOf(item.msgs[0]), F.TYPE.panel);
  const steps = [...lp.requests, ...lp.fullDump].flatMap((r) => (r.bytes ? [r.bytes()] : []));
  assert.ok(steps.every((m) => lp.isRequest(m)));
});

test('live edits: controllers with the values the unit takes', () => {
  const d = F.initPreset(), o = obj('preset');
  const edit = (key, v) => { const p = param('preset', key); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };
  assert.deepEqual(edit('p4b', 4095), [[0xb3, 19, 127], [0xb3, 51, 127]]);
  assert.deepEqual(edit('p4b', 0), [[0xb3, 19, 0], [0xb3, 51, 0]]);
  assert.deepEqual([0, 1, 2, 3].map((v) => edit('p12_0', v)[0][2]), [16, 32, 48, 64], 'octaves start one step up');
  assert.deepEqual(edit('p61', 1234), [[0xb3, 4, 41], [0xb3, 36, 4], [0xb3, 36, 4]]);
  assert.deepEqual(edit('p28_0', 3), [[0xb3, 116, 0]]);
  assert.equal(edit('map0', 20).length, 193, 'no controller: the whole preset to the edit buffer');
  assert.equal(edit('mapm0', 1), null, 'only a stored preset brings it');
  // every controller comes back as the value it was sent for
  for (const p of o.params.filter((q) => q.cc)) {
    for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max, (p.min + p.max) >> 1]) {
      const x = F.initPreset(); writeParam(x, p, v);
      let y = F.initPreset(); for (const m of o.sendParam(p, v, x, ctx())) y = F.withControl(y, m[1], m[2]) ?? y;
      assert.equal(readParam(y, p), v, `${p.key} ${v}`);
    }
  }
});

test('the channel and the preset in use come from the unit\'s settings', () => {
  const g = F.initGlobal(); g[4] = 7; g[5] = 9;
  const c = ctx(g), o = obj('preset');
  assert.equal(channelOf(c), 6); assert.equal(channelOf(ctx()), 3);
  assert.deepEqual(o.slots.recall(0, 42, c), [[0xc6, 42]]); assert.equal(g[0], 42);
  assert.equal(o.receive([0xc0, 5], F.initPreset(), c), null); assert.equal(g[0], 42, 'another channel');
  o.receive([0xc8, 5], F.initPreset(), c); assert.equal(g[0], 5, 'its own knob');
  assert.equal(o.receive([0xb8, 74, 48], F.initPreset(), c)[0x12], 2);
  assert.equal(o.receive([0xb0, 74, 48], F.initPreset(), c), null);
  // the module page has a new context for each message: the two halves of a knob still make one value
  let d = F.initPreset(); for (const m of [[0xb8, 19, 5], [0xb8, 51, 3]]) d = o.receive(m, d, ctx(g)) ?? d;
  assert.equal((0xffff - ((d[0x4b] << 8) | d[0x4c])) >> 2, (5 << 7) | 3);
});

test('settings: OS 3.12 and 3.21 each in their own layout, read back exactly', () => {
  for (const [build, n] of [[680, 0x34], [690, 0x35], [691, 0x35]]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
    const d = F.fromBytes(bytes, build, 2), m = M.global(d);
    assert.deepEqual([m.length, m[12], m[13] | (m[14] << 7)], [n === 0x34 ? 105 : 107, 2, build]);
    assert.deepEqual([...F.decodeGlobal(m)], [...d]);
    assert.deepEqual([...M.global(F.decodeGlobal(m))], [...m]);
  }
  assert.match(lp.describeIdentity([0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 5, 0, 2, 0, 0, 0x32, 5, 0xf7]), /Slim Phatty \(OS 3.21, build 690\)/);
});

test('settings go out in the layout of the unit they are for', async () => {
  const o = obj('global'), old = F.initGlobal(680), now = F.initGlobal(691);
  for (const [k, v] of [['g0e_4', 0], ['g2f_0', 1], ['g28', 9], ['g31', 7]]) { writeParam(old, param('global', k), v); writeParam(now, param('global', k), v); }
  writeParam(now, param('global', 'lock'), 0);
  const c = ctx(); c.data = {};
  assert.ok(o.sendAll.question(old, c), 'the unit\'s OS is not known: asked');
  assert.ok(lp.sendQuestion([M.global(old)], c));
  assert.equal(lp.sendQuestion([M.panel(F.initPreset())], c), null);
  const read = await o.fetch({ ctx: c, request: async (_m, match, decode) => { const raw = M.global(F.initGlobal(691)); assert.ok(match(raw)); return decode(raw); } });
  c.data.global = read;
  assert.equal(o.sendAll.question(old, c), null);
  assert.match(lp.sendQuestion([M.global(old)], c).text, /3\.12.*3\.21/);
  assert.equal(lp.sendQuestion([M.global(now)], c), null);
  const sent = o.sendAll.build(old, c), back = F.decodeGlobal(sent);
  assert.equal(sent.length, 107);
  for (const k of ['g0e_4', 'g2f_0', 'g28', 'g31', 'g0e_7']) assert.equal(readParam(back, param('global', k)), readParam(old, param('global', k)), k);
  assert.equal(readParam(back, param('global', 'lock')), 1, 'the new OS\'s own default');
  assert.equal(lp.libraryItems([M.global(old)], c)[0].msgs[0].length, 107);
  // and the other way
  o.receive(M.global(F.initGlobal(680)), read, c);
  const older = o.sendAll.build(now, c);
  assert.equal(older.length, 105);
  for (const k of ['g0e_4', 'g2f_0', 'g28', 'g31', 'g0e_7']) assert.equal(readParam(F.decodeGlobal(older), param('global', k)), readParam(now, param('global', k)), k);
  assert.deepEqual([F.initGlobal(680), F.initGlobal(691)].map((d) => param('global', 'lock').dynamic(d).hidden), [true, false]);
  assert.deepEqual(o.receive([0xb0, 87, 0], F.initGlobal(691), c)[0x2f] & 1, 0);
  assert.equal(o.receive([0xb0, 87, 0], F.initGlobal(680), c), null);
});

test('values as the unit shows them; the Tribute\'s own settings', () => {
  const p = param('preset', 'p61'), d = F.initPreset();
  assert.equal(formatParam(p, readParam(d, p)), '120.0 BPM');
  assert.equal(formatParam(param('preset', 'p0e_1'), 0), '-8');
  for (let t = 200; t <= F.MAX_BPM; t++) assert.equal(F.bpmOf(F.wordOfBpm(t)), t);
  const g = F.initGlobal(), trib = Uint8Array.from(g); trib[0x1d] = 0;
  const hidden = (x) => ['g1d', 'g13_2'].map((k) => param('global', k).dynamic(x).hidden);
  assert.deepEqual([hidden(g), hidden(trib)], [[false, true], [true, false]]);
  assert.equal(param('global', 'g1d').min, 1);
});

test('tuning scales: the standard\'s message, exact', () => {
  const t = F.putTuningName(F.initTuning(), 'Just'); t[15] = 2;
  for (let i = 0; i < 12; i++) F.putTuning(t, i, i * 80 - 500);
  const m = F.tuningMessage(5, t);
  assert.deepEqual(m.slice(0, 7), [0xf0, 0x7e, 0x7f, 8, 6, 0, 5]); assert.equal(m.length, 49);
  assert.equal(m.slice(1, 48).reduce((a, b) => a ^ b, 0) & 127, 0);
  assert.deepEqual([...F.decodeTuning(m).slice(0, 40)], [...t.slice(0, 40)]);
  assert.deepEqual(obj('tuning').slots.store(0, 0, ctx(), t)[6], 1, 'slot 0 is the unit\'s own');
});

test('the demo unit answers, stores and follows', () => {
  const unit = lp.simulate();
  assert.ok(lp.identity(unit.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  for (const s of lp.fullDump.filter((x) => x.bytes)) assert.ok(s.accept(unit.handle(s.bytes())[0]), s.label);
  const d = F.putName(F.initPreset(), 'Mine');
  unit.handle(M.preset(12, d)); unit.handle([0xc0, 12]);
  assert.equal(F.presetName(F.decodePreset(unit.handle(M.request('panel'))[0])), 'Mine');
  unit.handle([0xb0, 74, 64]);
  assert.equal(F.decodePreset(unit.handle(M.request('panel'))[0])[0x12], 3);
  for (const r of lp.requests) assert.ok(lp.recognise(unit.handle(r.bytes())[0]), r.label);
});

test('the translator brings back its own preset and gives a sound for others', () => {
  const o = obj('preset'), d = F.putName(F.initPreset(), 'Trip'); d[0x55] = 9;
  const c = o.toCommon(d);
  const back = o.fromCommon(c, o.init());
  const out = back?.data ?? back;
  assert.deepEqual([...out], [...d]);
});

test('the translator maps a plain sound without the exact copy', () => {
  const o = obj('preset'), d = F.initPreset();
  writeParam(d, param('preset', 'p4b'), 1800); writeParam(d, param('preset', 'p13_0'), 2); writeParam(d, param('preset', 'p10_0'), 3);
  const c = o.toCommon(d); delete c.extra;
  const { data } = o.fromCommon(c, o.init());
  for (const k of ['p4b', 'p12_0', 'p13_0', 'p10_0', 'p2f', 'p49', 'p61', 'pf_3', 'p24_5']) assert.equal(readParam(data, param('preset', k)), readParam(d, param('preset', k)), k);
});
