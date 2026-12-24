// Yamaha REV5 (V1.0): the editor's messages, parameters, Send, program change tables, demo-mode model, translator and
// pacing. The OS run in an emulator checks the same against the unit itself: tests/yamaha-rev5-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import rev, * as D from '../js/devices/defs/yamaha-rev5.js';
import * as M from '../js/devices/defs/yamaha-rev5-common.js';

const { effect, system, unit } = D._test;
const { O, hex } = M;
const ctx = (extra = {}) => ({ channel: 0, data: { system: D.initSystem(), ...extra }, names: {} });
const view = (p, d, c = ctx()) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);
const E = (d, label, group) => effect.params.find((p) => p.label === label && (!group || p.group === group) && !view(p, d).hidden);
const fresh = () => Object.assign(unit, { bank: null, target: 90, sysRead: false });

test('REV5: dumps and requests: nybbles, count, checksum', () => {
  const d = D.start(27), m = M.memoryDump(2, 45, d), x = M.parse(m);
  assert.deepEqual(m.slice(0, 6), [0xf0, 0x43, 2, 0x7e, 0x01, 0x72]);
  assert.deepEqual([x.kind, x.ch, x.m, x.ok, hex(x.data)], ['memory', 2, 45, true, hex(d)]);
  m[20] ^= 1;
  assert.equal(M.parse(m).ok, false);
  assert.deepEqual(M.request(0, 'T', 2), [0xf0, 0x43, 0x20, 0x7e, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x34, 0x35, 0x54, 2, 0xf7]);
  assert.equal(M.parse([0xf0, 0x43, 0, 0x7e, 0, 0, 0xf7]), null);
});

test('REV5: every shown parameter of a new memory has its text; the page can write every choice', () => {
  for (let t = 1; t <= 39; t++) {
    const d = D.start(t);
    assert.equal(d[O.type], t);
    assert.equal(hex(D.fit(d)), hex(d), `type ${t} is inside its ranges`);
    for (const p of effect.params) {
      const v = view(p, d);
      if (v.hidden) continue;
      const x = readParam(d, v), a = paramRange(p), b = paramRange(v);
      assert.ok(b.min >= a.min && b.max <= a.max, `${t} ${p.key}`);
      if (v.options) assert.ok(v.options.some(([y]) => y === x), `${t} ${p.key} ${x}`);
      assert.ok(String(formatParam(v, x)).trim(), `${t} ${p.key}`);
      const was = hex(d); writeParam(d, v, x);
      assert.equal(hex(d), was, `${t} ${p.key} writes what it read`);
    }
  }
  const s = D.initSystem();
  for (const p of system.params) { const a = paramRange(p), b = paramRange(view(p, s)); assert.ok(b.min >= a.min && b.max <= a.max, p.key); }
});

test('REV5: a new program type starts with neutral values, an own title kept; Q only for a peak; the keys', () => {
  const d = D.setTitle(D.start(1), 'My sound'), p = E(d, 'Program type');
  writeParam(d, p, 12); p.after(d, 12, ctx());
  assert.equal(D.nameOf(d), 'My sound');
  assert.equal(hex(d.subarray(16)), hex(D.start(12).subarray(16)));
  const q = D.start(1);
  writeParam(q, p, 39); p.after(q, 39, ctx());
  assert.equal(hex(q), hex(D.start(39)), 'a title nobody changed follows the type');
  writeParam(q, E(q, 'TYPE', 'High band'), 0);
  assert.ok(E(q, 'Q', 'High band'));
  writeParam(q, E(q, 'TYPE', 'High band'), 1);
  assert.ok(!E(q, 'Q', 'High band') && E(q, 'Q', 'Mid band'));
  writeParam(q, E(q, 'MUTE'), 1);
  assert.equal(q[O.keys], 2);
  writeParam(q, E(q, 'BYPASS'), 1); writeParam(q, E(q, 'MUTE'), 0);
  assert.equal(q[O.keys], 1);
  const r = D.start(1), t = E(r, 'REV TIME');
  assert.match(String(formatParam(t, t.parse('2.6s'))), /^2\.6/);
});

test('REV5: Send stores in a user memory and plays it whatever bank is selected', () => {
  fresh(); unit.target = 52;
  const c = ctx(), d = D.start(5), out = effect.sendAll.build(d, c);
  assert.deepEqual([M.parse(out[0]).kind, M.parse(out[0]).m], ['memory', 52]);
  assert.deepEqual(out.slice(1), [[0xc0, 51]], 'every bank plays it: no bank select');
  c.data.system.fill(0); c.data.system[128 * 2 + 9] = 52;
  assert.deepEqual(D.playMessages(52, c), [M.selectBank(0, 3), [0xc0, 9]]);
  assert.deepEqual(D.playMessages(52, c), [[0xc0, 9]], 'the bank is known now');
  assert.deepEqual(D.playMessages(53, c), [], 'no table holds it');
  assert.match(effect.sendAll.question(d, c), /memory 52/);
  assert.deepEqual([0, 1, 2].map((b) => effect.slots.writable(b)), [false, true, false]);
  assert.deepEqual([0, 1, 2].map((b) => effect.slots.count(b)), [30, 60, 9]);
  assert.equal(effect.slots.slotLabel(2, 8), '99');
  fresh();
});

test('REV5: the tables change the unit only once read', () => {
  fresh();
  const s = D.initSystem(), p = system.params.find((x) => x.key === 'b2p3');
  assert.deepEqual(system.sendParam(p, 1, s, ctx()), []);
  assert.match(system.sendAll.question(), /have not been read/);
  system.sendAll.build(s, ctx());
  assert.equal(M.parse(system.sendParam(p, 1, s, ctx())[0]).b, 3);
  assert.equal(hex(system.fromSyx(system.sendAll.build(s, ctx()).map((m) => Uint8Array.from(m)))), hex(s));
  fresh();
});

test('REV5: the demo model acts as the OS', () => {
  const sim = rev.simulate(), one = (m) => sim.handle(Uint8Array.from(m)), d = D.start(20);
  one(M.memoryDump(0, 60, d)); one(M.memoryDump(0, 5, d));
  assert.equal(hex(sim.state.memories[59]), hex(d));
  assert.notEqual(hex(sim.state.memories[4]), hex(d), 'ROM');
  assert.notEqual(hex(sim.state.buffer), hex(d), 'stored, not played');
  one([0xc0, 59]);
  assert.equal(hex(sim.state.buffer), hex(d));
  sim.state.channel = 17;
  assert.deepEqual(one(M.request(0, 'M', 1)), [], 'channel OFF');
});

test('REV5: translator exact within the family, approximate from others', () => {
  for (const t of [1, 8, 28, 39]) assert.equal(hex(effect.fromCommon(effect.toCommon(D.start(t)), effect.init()).data), hex(D.start(t)));
  const c = effect.toCommon(D.start(31));
  assert.ok(Math.abs(c.effects.reverb.seconds - 2) < 0.05 && c.effects.delay.ms > 0);
  const { data: x, report } = effect.fromCommon({ kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, seconds: 2.5 }, delay: { level: 0.3, ms: 300 }, eq: { bands: [{ hz: 100, gain: 4, kind: 'lowshelf' }, { hz: 1000, gain: -3, q: 1 }] } } }, effect.init());
  assert.deepEqual([x[O.type], D.nameOf(x)], [31, 'Other']);
  assert.ok(Math.abs(effect.toCommon(x).effects.reverb.seconds - 2.5) < 0.2);
  assert.equal(effect.toCommon(x).effects.delay.ms, 300);
  assert.deepEqual(effect.toCommon(x).effects.eq.bands.map((b) => [b.kind, b.hz, b.gain]).slice(0, 2), [['lowshelf', 100, 4], ['peak', 1000, -3]]);
  assert.ok(report);
  assert.equal(effect.fromCommon({ name: 'Bare', effects: {} }, D.start(7)).data[O.type], 7);
});

test('REV5: pacing, library items, complete dump, Set on the unit first', () => {
  const g = (m) => rev.gapAfter(Uint8Array.from(m)), dump = M.memoryDump(0, 41, D.start(1));
  assert.ok(g([0xc0, 1]) >= 270 && g(dump) >= 300 + dump.length * 0.32);
  assert.ok(rev.recognise(Uint8Array.from(dump)) && !rev.recognise(Uint8Array.from(M.request(0, 'T', 1))));
  const items = rev.libraryItems([dump, M.bankDump(0, 2, D.initSystem().subarray(0, 128))].map((m) => Uint8Array.from(m)));
  assert.deepEqual(items.map((x) => x.object), ['effect', 'system']);
  assert.equal(rev.fullDump.length, 60 + 4);
  assert.ok(rev.fullDump.every((s) => s.entry && s.seconds > 0));
  assert.match(rev.describe(Uint8Array.from(dump)), /memory 41/);
  for (const u of rev.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}`);
});

test('REV5: a ROM memory is read from the unit; the editor holds its title only', async () => {
  const sim = rev.simulate(), sent = [], rom = Uint8Array.from({ length: M.SIZE }, (_, i) => D.demoPreset(4)[i]);
  rom[M.O.data] = 77; // settings no table of the editor has
  sim.state.memories[3] = rom;
  const take = (m) => { sent.push(...m); return m.flatMap((x) => sim.handle(Uint8Array.from(x))); };
  const api = { ctx: { channel: 0, data: {}, names: {} }, send: take, g: { connected: true, client: { request: async (b, { match }) => { const raw = Uint8Array.from(take([b])[0]); assert.ok(match(null, raw)); return { raw }; } } } };
  const d = await effect.slots.fetch(api, 0, 3);
  assert.equal(hex(d), hex(rom));
  assert.equal(hex(sim.state.buffer), hex(rom), 'and played');
  assert.equal(await effect.slots.fetchName(api, 0, 3), effect.slots.names(0)[3]);
  const before = sent.length;
  await assert.rejects(effect.slots.fetch({ ...api, g: { connected: false } }, 0, 0), /Connect the REV5 first/);
  assert.equal(sent.length, before);
  assert.match(effect.slots.note(0), /^Edit reads the memory from the unit, which has to be connected/);
});
