// Moog Subsequent 25: what differs from the Sub Phatty (the rest: tests/moog-sub-phatty.test.js), the demo unit, storing with a
// copy, the translator between both. The unit's own firmware is run in tests/moog-subsequent-25-emu.test.js, -emu2 and -emu3.
import test from 'node:test';
import assert from 'node:assert/strict';
import s25, { F } from '../js/devices/defs/moog-subsequent-25.js';
import sp from '../js/devices/defs/moog-sub-phatty.js';
import * as SP from '../js/devices/defs/moog-sp-format.js';
import { u16 } from '../js/devices/defs/moog-codebox.js';

const { M } = F;
const obj = (key) => s25.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
const messageWith = (words, m) => [...m.slice(0, 23), ...words.flatMap((w) => [0x40 | (w >> 12), (w >> 6) & 63, w & 63]), 0xf7];
const wordsOf = (d) => Array.from({ length: d.length >> 1 }, (_, i) => u16(d, i));

test('Subsequent 25: every byte belongs to a parameter or a name; options are lists; every group is listed', () => {
  for (const o of s25.objects) {
    const seen = new Uint8Array(o.size), keys = new Set(), groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) {
      for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i]++;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    const name = o.key === 'preset' ? [2, 34] : o.key === 'tuning' ? [0, 16] : [0, 0];
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 1 && !(i >= name[0] && i < name[1])), [], o.key);
  }
});

test('Subsequent 25: messages with its own model and preset format 0', () => {
  const d = F.initPreset(), m = M.preset(7, d), w = wordsOf(F.decodePreset(m));
  assert.deepEqual(m.slice(0, 6), [0xf0, 4, 0x1a, 5, 0, 7]); assert.equal(m.length, 420);
  assert.deepEqual([w[0], w[130], w.reduce((a, b) => a + b, 0) & 0xffff], [7, 0, 0]);
  // a format number in one of its own presets: it writes 0, nothing else
  const other = [...w]; other[130] = 3;
  assert.deepEqual(wordsOf(F.decodePreset(messageWith(other, m))), w);
  assert.ok(s25.recognise(m) && !sp.recognise(m)); assert.ok(!s25.recognise(SP.M.preset(7, SP.initPreset())));
  assert.deepEqual([s25.identity([0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x1a, 0, 0, 0, 0, 110, 0, 0xf7]), sp.identity([0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x1a, 0, 0, 0, 0, 110, 0, 0xf7])], [true, false]);
  assert.match(s25.describeIdentity([0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x1a, 0, 0, 0, 0, 110, 0, 0xf7]), /Subsequent 25 \(firmware 1\.1\.0\)/);
  for (const bad of [M.panel(d).slice(0, 100), M.request(0), M.set(3, 1), [0xf0, 4, 0x1a, 0x11, 0xf7], [0xf0, 4, 0x1a, 0, ...new Array(60).fill(0), 0xf7]]) assert.ok(!s25.recognise(bad));
});

test('Subsequent 25: duo mode and output level as the unit takes them', () => {
  const o = obj('preset'), d = F.initPreset();
  const edit = (key, v) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, ctx()); };
  assert.deepEqual([edit('p62', 1), edit('p63', 1), edit('p62', 0)], [[[0xb3, 94, 64]], [[0xb3, 95, 64]], [[0xb3, 94, 0]]]);
  assert.deepEqual([u16(d, 17 + 0x62), u16(d, 17 + 0x63)], [0, 1]);
  // parameter 7 by NRPN, the last message twice
  assert.deepEqual(edit('p3e', 5000), [[99, 0], [98, 7], [6, 39], [38, 8], [38, 8], [101, 127], [100, 127]].map((m) => [0xb3, ...m]));
  assert.equal(edit('p2b', 1).length, 420, 'glide legato has no controller');
  assert.ok(!o.params.some((p) => p.key === 'p4f' && !p.hidden));
  assert.deepEqual([F.initMap()[0x62], F.initMap()[0x63], F.initMap()[0x2b], F.initMap()[0x3e]], [94, 95, 0xff, 0xff]);
  assert.ok(!o.actions.some((a) => /panel/i.test(a.label)), 'controller 95 is no panel switch here');
});

test('Subsequent 25: no dangerous message is ever built', () => {
  const g = F.initGlobal(), all = [];
  for (const o of ['preset', 'global', 'map']) for (const p of obj(o).params) {
    const data = obj(o).init(), m = obj(o).sendParam(p, p.get?.(data), data, ctx());
    if (m) all.push(...(typeof m[0] === 'number' ? [m] : m));
  }
  all.push(...s25.requests.map((r) => r.bytes()), ...s25.fullDump.filter((s) => s.bytes).map((s) => s.bytes()), ...obj('global').sendAll.build(g, ctx()));
  const types = new Set(all.filter((m) => m[0] === 0xf0).map((m) => m[3]));
  assert.deepEqual([...types].filter((t) => ![4, 6, 0x18, 0x1c, 0x23].includes(t)), []);
  assert.equal(s25.fullDump.filter((s) => s.group === 'Presets').length, 16);
  const set = obj('global').sendAll.build(g, ctx()).filter((m) => m[3] === 0x23).map((m) => m[4]);
  assert.ok(![1, 7, 8].some((id) => set.includes(id)), 'factory trims');
});

test('Subsequent 25: the demo unit answers, stores and follows', () => {
  const unit = s25.simulate();
  assert.ok(s25.identity(unit.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  for (const s of s25.fullDump.filter((x) => x.bytes)) assert.ok(s.accept(unit.handle(s.bytes())[0]), s.label);
  unit.handle(M.preset(12, F.putName(F.initPreset(), 'Mine'))); unit.handle([0xc0, 12]); unit.handle([0xc0, 40]);
  const now = () => F.decodePreset(unit.handle(M.request(0))[0]);
  assert.equal(F.presetName(now()), 'Mine');
  const d = now(), level = param('preset', 'p3e'); level.set(d, 5000);
  for (const m of obj('preset').sendParam(level, 5000, d, { ...ctx(), channel: 0 })) unit.handle(m);
  unit.handle([0xb0, 6, 1]); unit.handle([0xb0, 94, 127]);
  assert.deepEqual([level.get(now()), param('preset', 'p62').get(now())], [5000, 1]);
});

test('Subsequent 25: a store keeps what it replaces, Put back stores it again', async () => {
  const unit = s25.simulate(), lib = [], sent = [], d = F.putName(F.initPreset(), 'New');
  const api = { ctx: ctx(), request: async (m, ok, dec) => dec(unit.handle(m).find(ok)), confirm: async () => true, toast() {}, g: { entry: { id: 'moog-subsequent-25' }, host: { library: { put: async (x) => lib.push(x) } }, emit() {}, client: { send: async (m) => sent.push(m) } } };
  const was = unit.handle(M.request(1, 5))[0];
  assert.equal(await s25.beforeWrite(api, [M.panel(d)]), true); assert.equal(lib.length, 0);
  assert.equal(await s25.beforeWrite(api, [M.preset(5, d)]), true);
  assert.deepEqual([lib.length, [...lib[0].bytes]], [1, was]); assert.match(lib[0].name, /preset 6 /);
  assert.equal(await s25.beforeWrite(api, [M.preset(5, d)]), true); assert.equal(lib.length, 1, 'one copy for each place');
  const back = obj('preset').actions.find((a) => a.label === 'Put back');
  assert.ok(back.available()); assert.equal(await back.run(api), true); assert.deepEqual(sent, [was]); assert.ok(!back.available());
  assert.equal(await s25.beforeWrite({ ...api, request: async () => { throw new Error('No answer.'); }, confirm: async () => false }, [M.preset(3, d)]), false);
  assert.deepEqual(['preset', 'map', 'global'].map((k) => obj(k).sendAll.memory), [false, true, true]);
});

test('Sub Phatty: a store keeps what it replaces too', async () => {
  const P = await import('../js/devices/defs/moog-sp-format.js');
  const unit = sp.simulate(), lib = [], sent = [], d = P.putName(P.initPreset(), 'New');
  const api = { ctx: ctx(), request: async (m, ok, dec) => dec(unit.handle(m).find(ok)), confirm: async () => true, toast() {}, g: { entry: { id: 'moog-sub-phatty' }, host: { library: { put: async (x) => lib.push(x) } }, emit() {}, client: { send: async (m) => sent.push(m) } } };
  const was = unit.handle(P.M.request(1, 100))[0];
  assert.equal(await sp.beforeWrite(api, [P.M.preset(100, d)]), true);
  assert.deepEqual([lib.length, [...lib[0].bytes]], [1, was]); assert.match(lib[0].name, /preset 101 /);
  const back = sp.objects[0].actions.find((a) => a.label === 'Put back');
  assert.equal(await back.run(api), true); assert.deepEqual(sent, [was]);
});

test('Subsequent 25: presets to and from the Sub Phatty and the shared model', () => {
  const o = obj('preset'), so = sp.objects[0], unit = s25.simulate();
  for (let n = 0; n < 16; n++) {
    const d = F.decodePreset(unit.handle(M.request(1, n))[0]); param('preset', 'p62').set(d, n & 1); param('preset', 'p63').set(d, (n >> 1) & 1);
    const c = o.toCommon(d);
    assert.equal(c.voice.mode, n & 1 ? 'poly' : 'mono');
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    // to the Sub Phatty: the same words but its own format and the duo mode
    const r = so.fromCommon(c, so.init()), diff = [...d.keys()].filter((i) => d[i] !== r.data[i]).map((i) => i >> 1);
    assert.ok(diff.every((w) => [0x60, 0x73, 0x74, 0x82].includes(w)), String(diff)); assert.equal(u16(r.data, 0x82), 7);
    assert.equal(r.report.dropped.includes('Duo mode'), !!(n & 1));
    const back = o.fromCommon(so.toCommon(r.data), o.init()).data;
    assert.deepEqual([u16(back, 0x82), u16(back, 0x73), u16(back, 0x74), F.presetName(back)], [0, 0, 0, F.presetName(d)]);
  }
  const { data } = o.fromCommon({ name: 'Two', osc: [{ wave: 'saw' }], voice: { mode: 'poly' } }, o.init());
  assert.equal(param('preset', 'p62').get(data), 1);
});
