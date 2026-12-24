// Moog Matriarch: settings, live values, controller numbers, messages, the demo unit. What it shares with the Grandmother is
// tested there; the unit's own firmware is run in tests/moog-matriarch-emu.test.js to -emu3.
import test from 'node:test';
import assert from 'node:assert/strict';
import mat, { F, channelOf } from '../js/devices/defs/moog-matriarch.js';
import gm from '../js/devices/defs/moog-grandmother.js';
import { putTuningName, tuningName } from '../js/devices/defs/moog-lp-format.js';
import { formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => mat.objects.find((o) => o.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
const list = (m) => (typeof m?.[0] === 'number' ? [m] : m ?? []);

test('76 settings and 53 live values without a gap; keys, groups and lists are sound', () => {
  assert.deepEqual(F.settings.map((p) => p.id).sort((a, b) => a - b), Array.from({ length: 76 }, (_, i) => i));
  assert.deepEqual(F.panel.map((p) => p.id).sort((a, b) => a - b), Array.from({ length: 53 }, (_, i) => i + 1));
  for (const o of mat.objects) {
    const keys = new Set(), groups = new Set(o.layout.map((l) => l.group)), names = new Set();
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      if (p.options) assert.equal(p.control, 'list', p.key);
      assert.ok(p.offset + (p.size || 1) <= o.size);
      if (p.hidden) continue;
      assert.ok(groups.has(p.group), p.group);
      assert.ok(!names.has(p.group + p.label), p.label); names.add(p.group + p.label);
    }
  }
  for (const p of F.panel.filter((q) => q.setting !== undefined)) { const s = F.bySetting.get(p.setting); assert.equal(p.label, s.label); assert.equal(p.max, s.max, p.label); }
  for (const p of F.settings) { const v = p.get(F.initSettings()); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.label); }
});

test('messages are Moog\'s own, with the Matriarch\'s number', () => {
  assert.deepEqual(M.set(23, 8200), [0xf0, 4, 0x17, 0x23, 23, 64, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7]);
  assert.deepEqual(M.ask(75), [0xf0, 4, 0x17, 0x3e, 75, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7]);
  assert.deepEqual(M.live(47, 16383), [0xf0, 4, 0x17, 0x37, 0x7f, 1, 19, 127, 127, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  assert.equal(M.mapRequest()[2], 0x17);
  assert.equal(mat.recognise(gm.objects[0].sendParam(gm.objects[0].params[0], 1)), false, 'a Grandmother\'s setting');
});

test('no dangerous message is built or taken', () => {
  for (const bad of [[0xf0, 4, 0x17, 0, ...new Array(60).fill(1), 0xf7], [0xf0, 4, 0x17, 0x11, 0, 0, 0xf7], [0xf0, 4, 0x17, 0x38, ...new Array(12).fill(0), 0xf7]]) assert.equal(F.kindOf(bad), null);
  const all = [...mat.requests, ...mat.fullDump.filter((s) => s.bytes)].map((r) => r.bytes());
  for (const o of mat.objects) for (const p of o.params) { const d = o.init(); all.push(...list(o.sendParam(p, p.get ? p.get(d) : 0, d, ctx()))); }
  for (const o of mat.objects) if (o.sendAll) all.push(...list(o.sendAll.build(o.init())));
  assert.ok(all.length > 300);
  for (const m of all) { assert.ok([0x18, 0x23, 0x37, 0x3e].includes(m[3]), String(m[3])); assert.ok(m.slice(1, -1).every((b) => b < 128)); }
});

test('settings read one by one and sent back from a file', async () => {
  const unit = mat.simulate(), o = obj('global');
  for (const m of [M.set(3, 0), M.set(23, 9000), M.set(75, 3), M.set(37, 13), M.set(58, 401)]) unit.handle(m);
  const d = await o.fetch({ request: async (m, match, decode) => decode(unit.handle(m).find(match)) });
  assert.deepEqual([3, 23, 75, 37, 58].map((id) => F.bySetting.get(id).get(d)), [0, 9000, 3, 2, 0], 'beyond the list is refused');
  const saved = mat.fullDump.filter((s) => s.bytes).map((s) => unit.handle(s.bytes())[0]);
  assert.equal(saved.length, 76);
  const [item] = mat.libraryItems(saved);
  assert.equal(item.msgs.length, 76); assert.ok(item.msgs.every((m) => m[14] === 0));
  assert.deepEqual([...item.data], [...d]);
});

test('the panel: live messages, controllers and NRPN 400 and up', () => {
  const o = obj('panel'), s = F.initSettings();
  const follow = (id, ...raws) => { const c = ctx({}); let d = o.init(); for (const r of raws) d = o.receive(r, d, c) ?? d; return F.byLive.get(id).get(d); };
  assert.equal(follow(47, [0xb3, 12, 5], [0xb3, 44, 9]), 5 * 128 + 9);
  assert.equal(follow(48, [0xb3, 99, 3], [0xb3, 98, 64], [0xb3, 6, 5], [0xb3, 38, 9]), 5 * 128 + 9);
  assert.equal(follow(29, [0xb3, 77, 0]), 0); assert.equal(follow(9, [0xb3, 91, 85]), 2);
  assert.equal(o.sendParam(F.byLive.get(9), 2), null, 'the switch on the unit wins');
  F.bySetting.get(10).set(s, 5); assert.equal(channelOf(ctx({ global: s })), 5);
  const g = obj('global').receive([0xb3, 94, 127], F.initSettings(), ctx());
  assert.equal(F.bySetting.get(55).get(g), 2, 'the voice mode is a setting');
});

test('controller numbers: the answer has the type of the message that writes', () => {
  const o = obj('map'), unit = mat.simulate(), raw = unit.handle(M.mapRequest())[0];
  assert.equal(raw[3], 0x18); assert.deepEqual([...o.decode(raw)], [...o.init()]);
  assert.equal(o.init()[15], 13); assert.equal(o.init()[106], 13, 'the gate length has two');
});

test('tuning scales: number n + 1 in the message is scale n in the unit, which uses it at once', () => {
  const o = obj('tuning'), unit = mat.simulate(), m = o.slots.store(0, 6, ctx(), putTuningName(o.init(), 'Mine'));
  assert.equal(m[6], 8); assert.deepEqual(o.slots.recall(0, 6), [M.set(1, 7)]);
  unit.handle(m); assert.equal(tuningName(unit.state.tunings[7]), 'Mine'); assert.equal(F.bySetting.get(1).get(unit.state.settings), 7);
  assert.equal(mat.libraryItems([m])[0].label, 'Tuning scale 7');
  assert.equal(o.slots.store(0, 30, ctx(), o.init())[6], 32);
});

test('values in the unit\'s terms; the name', () => {
  const s = (id, v) => formatParam(F.bySetting.get(id), v), p = (id, v) => formatParam(F.byLive.get(id), v);
  assert.deepEqual([s(58, 125), s(23, 8192), s(10, 16), s(35, 13), s(38, 0), s(30, 1), s(67, 1)], ['12.5 ct', '50.0 %', 'All', '48 PPQN', '-2', 'Only when playing', 'On, first note resets']);
  assert.deepEqual([p(3, 0), p(26, 0), p(29, 3), p(14, 16)], ['20 BPM', "16'", "2'", '1/8']);
  const id = mat.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0];
  assert.equal(mat.describeIdentity(id), 'Matriarch, firmware 1.3.0'); assert.ok(!gm.identity(id));
});
