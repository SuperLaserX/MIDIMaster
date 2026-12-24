// Yamaha SPX1000 (V1.1): the editor's messages, parameters, Send, tables and settings, demo-mode model, translator and
// pacing. The OS run in an emulator checks the same against the unit itself: tests/yamaha-spx1000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import spx, * as D from '../js/devices/defs/yamaha-spx1000.js';
import * as M from '../js/devices/defs/yamaha-spx1000-common.js';

const { effect, er, system, unit } = D._test;
const { O, S } = M;
const hex = M.hex;
const ctx = (extra = {}) => ({ channel: 0, data: { system: D.initSystem(), ...extra }, names: {} });
const view = (p, d, c = ctx()) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);
const E = (d, label, group) => effect.params.find((p) => p.label === label && (!group || p.group === group) && !view(p, d).hidden);
const fresh = () => Object.assign(unit, { bank: null, target: 99, er: 0, erRead: false, sysRead: false });

test('SPX1000: dumps and requests: nybbles, count, checksum', () => {
  const d = D.start(28), m = M.memoryDump(2, 45, d), x = M.parse(m);
  assert.deepEqual(m.slice(0, 6), [0xf0, 0x43, 2, 0x7e, 0x02, 0x0a]);
  assert.deepEqual([x.kind, x.ch, x.m, x.ok, hex(x.data)], ['memory', 2, 45, true, hex(d)]);
  m[20] ^= 1;
  assert.equal(M.parse(m).ok, false);
  assert.deepEqual(M.request(0, 'S'), [0xf0, 0x43, 0x20, 0x7e, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x37, 0x38, 0x53, 0x20, 0xf7]);
  const s = D.initSystem(); M.setWord(s, S.att, -45);
  assert.equal(hex(M.parse(M.settingsDump(0, s)).data), hex(s.subarray(S.channel)));
  assert.equal(M.parse([0xf0, 0x43, 0, 0x7e, 0, 0, 0xf7]), null);
});

test('SPX1000: every shown parameter of a new memory has its text; the page can write every choice', () => {
  for (let n = 0; n < 40; n++) {
    const d = D.start(n + 1);
    assert.equal(d[O.type], n + 1);
    assert.equal(hex(D.fit(d)), hex(d), `type ${n + 1} is inside its ranges`);
    for (const p of effect.params) {
      const v = view(p, d);
      if (v.hidden) continue;
      const x = readParam(d, v), a = paramRange(p), b = paramRange(v);
      assert.ok(b.min >= a.min && b.max <= a.max, `${n} ${p.key}`);
      if (v.options) assert.ok(v.options.some(([y]) => y === x), `${n} ${p.key} ${x}`);
      assert.ok(String(formatParam(v, x)).trim(), `${n} ${p.key}`);
      const was = hex(d); writeParam(d, v, x);
      assert.equal(hex(d), was, `${n} ${p.key} writes what it read`);
    }
  }
  const s = D.initSystem();
  for (const p of system.params) { const a = paramRange(p), b = paramRange(view(p, s)); assert.ok(b.min >= a.min && b.max <= a.max, p.key); }
});

test('SPX1000: only what the unit shows: multi effect parts, equaliser, dynamic filter', () => {
  const d = D.start(28);
  const labels = () => effect.params.filter((p) => !view(p, d).hidden).map((p) => `${p.group}/${p.label}`);
  writeParam(d, E(d, 'Chorus'), 0);
  assert.ok(!labels().some((l) => l.startsWith('Chorus/')));
  writeParam(d, E(d, 'Chorus'), 1);
  assert.ok(labels().some((l) => l.startsWith('Chorus/')));
  writeParam(d, E(d, 'EQ'), 1);
  assert.ok(!labels().some((l) => /band|Dynamic/.test(l)));
  writeParam(d, E(d, 'EQ'), 0);
  writeParam(d, E(d, 'TYPE', 'Low band'), 1);
  assert.ok(!labels().includes('Low band/Q'));
  writeParam(d, E(d, 'EQ'), 2);
  assert.ok(labels().some((l) => l.startsWith('Dynamic filter/')) && !labels().some((l) => /band/.test(l)));
});

test('SPX1000: a new program type starts with neutral values, an own title kept; typed values', () => {
  const d = D.setTitle(D.start(1), 'Äbc My sound');
  assert.equal(D.titleOf(D.setTitle(d, 'My sound')), 'My sound');
  const p = E(d, 'Program type');
  writeParam(d, p, 12); p.after?.(d, 12, ctx());
  assert.equal(D.nameOf(d), 'My sound');
  assert.equal(hex(d.subarray(16, 126)), hex(D.start(12).subarray(16, 126)));
  assert.equal(d[O.type], 12);
  const q = D.start(1), w = E(q, 'Program type');
  writeParam(q, w, 25); w.after(q, 25, ctx());
  assert.equal(hex(q), hex(D.start(25)), 'a title nobody changed follows the type');
  const r = D.start(1), t = E(r, 'REV TIME');
  assert.match(String(formatParam(t, t.parse('2.6s'))), /^2\.6/);
});

test('SPX1000: Send stores in a user memory and plays it with a program change', () => {
  fresh(); unit.target = 52;
  const c = ctx(), d = D.start(6), out = effect.sendAll.build(d, c);
  assert.deepEqual([M.parse(out[0]).kind, M.parse(out[0]).m], ['memory', 52]);
  assert.deepEqual(out.at(-1), [0xc0, 51]);
  c.data.system.fill(0, 0, 512); c.data.system[128 * 2 + 9] = 52; c.data.system[S.channel + 2] = 0;
  assert.deepEqual(D.playMessages(52, c), [M.selectBank(0, 3), [0xc0, 9]]);
  assert.deepEqual(D.playMessages(53, c), [], 'no table holds it');
  assert.match(effect.sendAll.question(d, c), /memory 52/);
  assert.equal(effect.slots.writable(0), false);
  fresh();
});

test('SPX1000: patterns and settings change the unit only once read', () => {
  fresh();
  const s = D.initSystem(), p = system.params.find((x) => x.key === 'ass1');
  assert.deepEqual(system.sendParam(p, 1, s, ctx()), []);
  assert.deepEqual(er.sendParam(null, 0, er.init(), ctx()), []);
  assert.match(system.sendAll.question(), /have not been read/);
  system.sendAll.build(s, ctx());
  assert.equal(M.parse(system.sendParam(p, 1, s, ctx())[0]).kind, 'settings');
  assert.equal(M.parse(system.sendParam(system.params.find((x) => x.key === 'b2p3'), 1, s, ctx())[0]).b, 3);
  assert.equal(hex(system.fromSyx(system.sendAll.build(s, ctx()).map((m) => Uint8Array.from(m)))), hex(s));
  fresh();
});

test('SPX1000: the pattern the editor starts with is inside the page\'s ranges', () => {
  for (const n of [0, 1, 2, 3]) {
    const d = D.startEr(n);
    for (const p of D._test.erParams) { const x = readParam(d, p); assert.ok(x >= p.min && x <= p.max, `${n} ${p.key} ${x}`); }
  }
});

test('SPX1000: the demo model acts as the OS', () => {
  const sim = spx.simulate(), one = (m) => sim.handle(Uint8Array.from(m)), d = D.start(21);
  one(M.memoryDump(0, 60, d)); one(M.memoryDump(0, 5, d));
  assert.equal(hex(sim.state.memories[59]), hex(d));
  assert.notEqual(hex(sim.state.memories[4]), hex(d), 'ROM');
  assert.notEqual(hex(sim.state.buffer), hex(d), 'stored, not played');
  one([0xc0, 59]);
  assert.equal(hex(sim.state.buffer), hex(d));
  const s = D.initSystem(); s[S.channel] = 17;
  one(M.settingsDump(0, s));
  assert.deepEqual(one(M.request(0, 'S')), [], 'channel OFF');
});

test('SPX1000: translator exact within the family, approximate from others', () => {
  const d = D.start(33), back = effect.fromCommon(effect.toCommon(d), effect.init());
  assert.equal(hex(back.data), hex(d));
  const x = effect.fromCommon({ kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, seconds: 2.5 }, delay: { level: 0.3, ms: 300 } } }, effect.init()).data;
  assert.deepEqual([x[O.type], D.nameOf(x)], [33, 'Other']);
  assert.ok(Math.abs(effect.toCommon(x).effects.reverb.seconds - 2.5) < 0.2);
  assert.equal(effect.toCommon(x).effects.delay.ms, 300);
});

test('SPX1000: pacing, library items, complete dump, Set on the unit first', () => {
  const g = (m) => spx.gapAfter(Uint8Array.from(m)), dump = M.memoryDump(0, 41, D.start(1));
  assert.ok(g([0xc0, 1]) >= 380 && g(dump) >= 700 + dump.length * 0.32);
  assert.ok(spx.recognise(Uint8Array.from(dump)) && !spx.recognise(Uint8Array.from(M.request(0, 'S'))));
  const items = spx.libraryItems([dump, M.erDump(0, 2, er.init()), M.settingsDump(0, D.initSystem())].map((m) => Uint8Array.from(m)));
  assert.deepEqual(items.map((x) => x.object), ['effect', 'er', 'system']);
  assert.equal(spx.fullDump.length, 59 + 4 + 4 + 1);
  assert.ok(spx.fullDump.every((s) => s.entry && s.seconds > 0));
  assert.match(spx.describe(Uint8Array.from(dump)), /memory 41/);
  for (const u of spx.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}`);
});

test('SPX1000: a ROM memory is read from the unit; the editor holds its title only', async () => {
  const sim = spx.simulate(), sent = [], rom = Uint8Array.from({ length: M.SIZE }, (_, i) => D.demoPreset(3)[i]);
  rom[M.O.data] = 77; // settings no table of the editor has
  sim.state.memories[3] = rom;
  const take = (m) => { sent.push(...m); return m.flatMap((x) => sim.handle(Uint8Array.from(x))); };
  const api = { ctx: { channel: 0, data: {}, names: {} }, send: take, g: { connected: true, client: { request: async (b, { match }) => { const raw = Uint8Array.from(take([b])[0]); assert.ok(match(null, raw)); return { raw }; } } } };
  const d = await effect.slots.fetch(api, 0, 3);
  assert.equal(hex(d), hex(rom));
  assert.equal(hex(sim.state.buffer), hex(rom), 'and played');
  assert.equal(await effect.slots.fetchName(api, 0, 3), effect.slots.names(0)[3]);
  const before = sent.length;
  await assert.rejects(effect.slots.fetch({ ...api, g: { connected: false } }, 0, 0), /Connect the SPX1000 first/);
  assert.equal(sent.length, before);
  assert.match(effect.slots.note(0), /^Edit reads the memory from the unit, which has to be connected/);
});
