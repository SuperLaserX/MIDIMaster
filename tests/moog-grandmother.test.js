// Moog Grandmother: settings, live values, controller numbers, messages, the demo unit.
// The unit's own firmware is run in tests/moog-grandmother-emu.test.js to -emu3.
import test from 'node:test';
import assert from 'node:assert/strict';
import gm, { F, channelOf } from '../js/devices/defs/moog-grandmother.js';
import { DIVISIONS } from '../js/devices/defs/moog-mother-format.js';
import { initTuning, putTuningName, tuningName } from '../js/devices/defs/moog-lp-format.js';
import { formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => gm.objects.find((o) => o.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
const list = (m) => (typeof m?.[0] === 'number' ? [m] : m ?? []);
const zeros = (n) => new Array(n).fill(0);
const answer = (id, v) => { const m = M.set(id, v); m[14] = 1; m.splice(15, 1); return m; };

test('48 settings and 38 live values without a gap; keys, groups and lists are sound', () => {
  assert.deepEqual(F.settings.map((p) => p.id).sort((a, b) => a - b), Array.from({ length: 48 }, (_, i) => i));
  assert.deepEqual(F.panel.map((p) => p.id).sort((a, b) => a - b), Array.from({ length: 38 }, (_, i) => i + 1));
  for (const o of gm.objects) {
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
  assert.equal(DIVISIONS.length, 31); assert.equal(new Set(DIVISIONS).size, 31);
});

test('messages are Moog\'s own', () => {
  assert.deepEqual(M.set(22, 8200), [0xf0, 4, 0x16, 0x23, 22, 64, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7]);
  assert.deepEqual(M.ask(47), [0xf0, 4, 0x16, 0x3e, 47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7]);
  assert.deepEqual(M.live(31, 16383), [0xf0, 4, 0x16, 0x37, 0x7f, 3, 47, 127, 127, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  assert.deepEqual(M.mapRequest(), [0xf0, 4, 0x16, 0x18, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  assert.deepEqual(M.map([[20, 24]]), [0xf0, 4, 0x16, 0x18, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 0, 24, 0xf7]);
});

test('its own messages only; no dangerous one is built or taken', () => {
  const HEAD = [0xf0, 4, 0x16];
  for (const bad of [[...HEAD, 0, ...new Array(60).fill(1), 0xf7], [...HEAD, 0x11, 0, 0, 0xf7], [...HEAD, 0x38, ...zeros(12), 0xf7], [0xf0, 4, 0x17, 0x23, ...zeros(12), 0xf7]]) assert.equal(F.kindOf(bad), null);
  assert.ok(gm.recognise(answer(3, 1))); assert.equal(answer(3, 1).length, 16); assert.ok(gm.recognise([...answer(3, 1).slice(0, 15), 0, 0xf7]), 'as Moog\'s text has it'); assert.ok(!gm.recognise(M.ask(3))); assert.ok(gm.isRequest(M.ask(3)));
  const all = [...gm.requests, ...gm.fullDump.filter((s) => s.bytes)].map((r) => r.bytes());
  for (const o of gm.objects) for (const p of o.params) { const d = o.init(); all.push(...list(o.sendParam(p, p.get ? p.get(d) : 0, d, ctx()))); }
  for (const o of gm.objects) if (o.sendAll) all.push(...list(o.sendAll.build(o.init())));
  assert.ok(all.length > 200);
  for (const m of all) {
    assert.ok([0x18, 0x23, 0x37, 0x3e].includes(m[3]), String(m[3]));
    assert.ok(m.slice(1, -1).every((b) => b < 128));
    if (m[3] === 0x23) assert.equal(m[14], 0);
  }
});

test('settings: read one by one, saved as answers, sent back as settings', async () => {
  const unit = gm.simulate(), o = obj('global');
  for (const m of [M.set(3, 0), M.set(22, 9000), M.set(0, 9), M.set(34, 13)]) unit.handle(m);
  const asked = [];
  const d = await o.fetch({ request: async (m, match, decode) => { asked.push(m[4]); return decode(unit.handle(m).find(match)); } });
  assert.equal(asked.length, 48);
  assert.deepEqual([3, 22, 0, 34].map((id) => F.bySetting.get(id).get(d)), [0, 9000, 9, 2], '13 semitones are refused');
  const steps = gm.fullDump.filter((s) => s.bytes), saved = steps.map((s) => unit.handle(s.bytes())[0]);
  assert.ok(saved.every((m, i) => steps[i].accept(m) && m[14] === 1 && m.length === 16));
  const [item] = gm.libraryItems(saved);
  assert.equal(item.msgs.length, 48); assert.ok(item.msgs.every((m) => m[14] === 0 && m[15] === 0x7f));
  assert.deepEqual([...item.data], [...d]); assert.deepEqual([...o.fromSyx(o.toSyx(d))], [...d]);
  assert.equal(gm.libraryItems(saved.slice(0, 3))[0].msgs.length, 3, 'only what the file holds');
});

test('the panel: live messages, controllers and NRPN followed across separate contexts', () => {
  const o = obj('panel'), data = { panel: o.init() }, s = F.initSettings();
  assert.deepEqual(o.sendParam(F.byLive.get(9), 2), M.live(9, 2));
  assert.equal(o.sendParam(F.byLive.get(37), 2), null);
  // the module makes a new context for every message: what came before must not be lost
  const follow = (id, ...raws) => { let d = o.init(); for (const r of raws) d = o.receive(r, d, { ...ctx(data), loaded: new Set() }) ?? d; return F.byLive.get(id).get(d); };
  assert.equal(follow(24, [0xb3, 3, 5], [0xb3, 35, 9]), 5 * 128 + 9);
  assert.equal(follow(24, [0xb3, 99, 3], [0xb3, 98, 40], [0xb3, 6, 5], [0xb3, 38, 9]), 5 * 128 + 9);
  assert.equal(follow(9, [0xb3, 91, 85]), 2); assert.equal(follow(14, [0xb3, 90, 127]), 30);
  assert.equal(follow(24, [0xb4, 3, 5]), 0, 'another channel');
  F.bySetting.get(11).set(s, 7); F.bySetting.get(10).set(s, 5);
  assert.ok(o.receive([0xb7, 3, 5], o.init(), ctx({ global: s }))); assert.equal(channelOf(ctx({ global: s })), 5);
  F.bySetting.get(10).set(s, 16); assert.equal(channelOf(ctx({ global: s })), 3);
  const g = obj('global').receive([0xb3, 85, 127], F.initSettings(), ctx());
  assert.equal(F.bySetting.get(37).get(g), 2, 'glide type is a setting');
});

test('controller numbers: one controller each, the answer turned into a message that writes', () => {
  const o = obj('map'), d = o.init(), unit = gm.simulate(), c = (n) => o.params.find((p) => p.key === `c${n}`);
  c(20).set(d, 24);
  assert.deepEqual([d[20], d[3]], [24, 0]);
  unit.handle(o.sendParam(c(20), 24, d));
  const raw = unit.handle(M.mapRequest())[0];
  assert.equal(raw[3], 0); assert.ok(o.match(raw)); assert.deepEqual([...o.decode(raw)], [...d]);
  const [item] = gm.libraryItems([raw]); assert.ok(item.msgs.every((m) => m[3] === 0x18));
});

test('values in the unit\'s terms, and back', () => {
  const s = (id, v) => formatParam(F.bySetting.get(id), v), p = (id, v) => formatParam(F.byLive.get(id), v);
  assert.deepEqual([s(43, 125), s(43, 0), s(47, 20), s(22, 8192), s(10, 16), s(32, 13), s(35, 0)], ['12.5 ct', 'Off', '20 ms', '50.0 %', 'All', '48 PPQN', '-2']);
  assert.deepEqual([p(3, 0), p(3, 16383), p(14, 19), p(26, 0)], ['20 BPM', '279 BPM', '1/16', "32'"]);
  for (const q of [...F.settings, ...F.panel].filter((x) => x.parse)) for (const v of [q.min, 100, 3000, 8192, q.max].filter((x) => x >= q.min && x <= q.max)) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${q.label} ${v}`);
});

test('the demo unit, tuning scales, the name', () => {
  const unit = gm.simulate(), id = unit.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0];
  assert.equal(gm.describeIdentity(id), 'Grandmother, firmware 1.1.3'); assert.ok(gm.identity(id));
  const t = putTuningName(initTuning(), 'Mine'), o = obj('tuning');
  unit.handle(o.slots.store(0, 4, ctx(), t)); assert.equal(tuningName(unit.state.tunings[5]), 'Mine');
  for (const m of o.slots.recall(0, 4)) unit.handle(m);
  assert.equal(F.bySetting.get(1).get(unit.state.settings), 5);
  unit.handle(M.live(22, 1)); assert.equal(F.valueOf(unit.handle(M.ask(39))[0]), 1);
});
