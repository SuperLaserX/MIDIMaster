// Yamaha SPX990 (V1.4): the editor's messages, parameters, Send, scales, tables, demo-mode model, translator and pacing.
// The OS run in an emulator checks the same against the unit itself: tests/yamaha-spx990-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import spx, * as D from '../js/devices/defs/yamaha-spx990.js';
import * as M from '../js/devices/defs/yamaha-spx990-common.js';

const { effect, system, scales, unit } = D._test;
const { O, S, hex } = M;
const ctx = (extra = {}) => ({ channel: 0, data: { system: D.initSystem(), ...extra }, names: {} });
const view = (p, d, c = ctx()) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);
const P = (key) => effect.params.find((p) => p.key === key);
const E = (d, label, group) => effect.params.find((p) => p.label === label && (!group || p.group === group) && !view(p, d).hidden);
const set = (d, p, v) => { writeParam(d, p, v); p.after?.(d, v, ctx()); };
const fresh = () => Object.assign(unit, { bank: null, target: 100, sysRead: false, scalesRead: false });
const type = (n) => D.TYPES.findIndex((T) => T?.[0] === n) + 1;

test('SPX990: dumps and requests: nybbles, count, checksum', () => {
  const d = D.preset(26), m = M.memoryDump(2, 45, d), x = M.parse(m);
  assert.deepEqual(m.slice(0, 6), [0xf0, 0x43, 2, 0x7e, 0x02, 0x34]);
  assert.deepEqual([x.kind, x.ch, x.m, x.ok, hex(x.data)], ['memory', 2, 45, true, hex(d)]);
  m[20] ^= 1;
  assert.equal(M.parse(m).ok, false);
  assert.deepEqual(M.request(0, 'T', 2), [0xf0, 0x43, 0x20, 0x7e, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x41, 0x32, 0x31, 0x54, 2, 0xf7]);
  const s = D.initSystem(); s[S.channel + 2] = 17; s[S.bank] = 3; M.setWord(s, S.range + 2, 280);
  assert.equal(hex(M.parse(M.settingsDump(0, s)).data), hex(s.subarray(S.channel)));
  assert.equal(hex(M.parse(M.scalesDump(0, D.initScales())).data), hex(D.initScales()));
  assert.equal(M.parse([0xf0, 0x43, 0, 0x7e, 0, 0, 0xf7]), null);
});

test('SPX990: every shown parameter of the presets has its text; the page can write every choice', () => {
  for (let i = 0; i < 80; i++) {
    const d = D.preset(i);
    assert.equal(hex(D.fit(d)), hex(d), `preset ${i + 1} is inside its ranges`);
    for (const p of effect.params) {
      const v = view(p, d);
      if (v.hidden) continue;
      const x = readParam(d, v), a = paramRange(p), b = paramRange(v);
      assert.ok(b.min >= a.min && b.max <= a.max, `${i} ${p.key}`);
      if (v.options) assert.ok(v.options.some(([y]) => y === x), `${i} ${p.key} ${x}`);
      assert.ok(String(formatParam(v, x)).trim(), `${i} ${p.key}`);
      const was = hex(d); writeParam(d, v, x);
      assert.equal(hex(d), was, `${i} ${p.key} writes what it read`);
    }
  }
  assert.equal(new Set(effect.params.map((p) => p.key)).size, effect.params.length, 'keys are unique');
  for (const [obj, d] of [[system, D.initSystem()], [scales, D.initScales()]]) for (const p of obj.params) { const v = view(p, d), a = paramRange(p), b = paramRange(v), x = readParam(d, p); assert.ok(b.min >= a.min && b.max <= a.max, p.key); if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key} ${x}`); }
});

test('SPX990: a new main effect keeps the first and last effect and an own title; a controller of the old one starts over', () => {
  const d = D.setTitle(D.preset(0), 'My sound'), ends = hex(d.subarray(O.pre, O.on));
  d[O.control[0]] = 1; d[O.control[0] + 1] = 4; d[O.control[1]] = 0; d[O.control[1] + 1] = 3;
  set(d, P('type'), type('Echo'));
  assert.equal(D.nameOf(d), 'My sound');
  assert.equal(hex(d.subarray(O.data, O.pre)), hex(D.preset(D.presetWith(type('Echo'))).subarray(O.data, O.pre)));
  assert.equal(hex(d.subarray(O.pre, O.on)), ends);
  assert.deepEqual([d[O.control[0] + 1], d[O.control[1] + 1]], [0, 3]);
  assert.equal(view(P('c1param'), d).options.length, D.ASSIGN[`main${type('Echo')}`].length);
  assert.ok(E(D.preset(D.presetWith(type('Rev/Rev'))), 'RvT', 'Plate reverb'));
});

test('SPX990: the first effect: its types, the stereo link', () => {
  const d = D.preset(0);
  set(d, P('pretype'), 0);
  assert.equal(hex(d.subarray(O.pre + 2, O.pre + 27)), D.FACTORY.pre[0]);
  const l = E(d, 'LoG', 'PreFx: Equaliser left'), r = E(d, 'LoG', 'PreFx: Equaliser right');
  d[O.pre + 2] = 0; set(d, l, 3); assert.notEqual(readParam(d, r), 3);
  d[O.pre + 2] = 1; set(d, l, 5); assert.equal(readParam(d, r), 5);
  set(d, r, -4); assert.equal(readParam(d, l), -4);
  set(d, P('pretype'), 3);
  assert.ok(view(P('prelink'), d).hidden && E(d, 'Drive', 'Distortion') && !E(d, 'LoG', 'PreFx: Equaliser left'));
});

test('SPX990: the tempo echoes show the time their note lasts; typed values', () => {
  const t = type('TmpEch1'), d = D.preset(D.presetWith(t)), time = effect.params.find((p) => p.t === t && p.name === 'Time');
  M.setWord(d, O.data, 120); M.setWord(d, O.data + 2, 6); writeParam(d, time, 0);
  assert.equal(formatParam(view(time, d), 0), '500.0');
  assert.equal(view(time, d).parse('505'), 50);
  const r = D.preset(0), rev = E(r, 'RevTime'), hpf = E(r, 'HPF', 'Filters');
  assert.equal(formatParam(rev, rev.parse('2.6 s')), '2.6');
  assert.equal(formatParam(rev, rev.parse('2600 ms')), '2.6');
  assert.match(formatParam(hpf, hpf.parse('1k')), /^1\.0k$/);
  assert.equal(formatParam(hpf, hpf.parse('THRU')), 'THRU');
  assert.equal(P('c1max').parse('50 %'), 500);
});

test('SPX990: Send stores in a user memory and plays it; a preset plays only from a table that holds it', () => {
  fresh(); unit.target = 52;
  const c = ctx(), d = D.preset(5), out = effect.sendAll.build(d, c);
  assert.deepEqual([M.parse(out[0]).kind, M.parse(out[0]).m], ['memory', 52]);
  assert.deepEqual(out.slice(1), [M.selectBank(0, 1), [0xc0, 51]], 'the bank in use is not known yet');
  assert.deepEqual(D.playMessages(M.numberOf(1, 52), c), [[0xc0, 51]], 'now it is');
  assert.deepEqual(D.playMessages(5, c), [], 'the factory tables hold no preset');
  M.setWord(c.data.system, 2 * (128 * 2 + 9), 5);
  assert.deepEqual(D.playMessages(5, c), [M.selectBank(0, 3), [0xc0, 9]]);
  c.data.system[S.channel + 1] = 7; M.setWord(c.data.system, 2 * (128 + 9), 6);
  assert.deepEqual(D.playMessages(6, c), [], 'bank B listens on another channel');
  assert.match(effect.sendAll.question(d, c), /memory U52/);
  assert.deepEqual([0, 1].map((b) => [effect.slots.writable(b), effect.slots.count(b)]), [[false, 80], [true, 100]]);
  fresh();
});

test('SPX990: tables, settings and scales change the unit only once read', () => {
  fresh();
  const s = D.initSystem(), p = system.params.find((x) => x.key === 'b2p3'), q = scales.params[1];
  assert.deepEqual([system.sendParam(p, 1, s, ctx()), scales.sendParam(q, 1, D.initScales(), ctx())], [[], []]);
  assert.match(system.sendAll.question(), /not been read/);
  system.sendAll.build(s, ctx()); scales.sendAll.build(D.initScales(), ctx());
  assert.equal(M.parse(system.sendParam(p, 1, s, ctx())[0]).b, 3);
  assert.equal(M.parse(scales.sendParam(q, 1, D.initScales(), ctx())[0]).kind, 'scales');
  assert.equal(hex(system.fromSyx(system.sendAll.build(s, ctx()).map((m) => Uint8Array.from(m)))), hex(s));
  assert.deepEqual(system.params.filter((x) => x.readOnly).map((x) => x.key), ['input', 'protect']);
  fresh();
});

test('SPX990: the demo model acts as the OS', () => {
  const sim = spx.simulate(), one = (m) => sim.handle(Uint8Array.from(m)), d = D.preset(20);
  one(M.memoryDump(0, 60, d));
  assert.equal(hex(sim.state.memories[59]), hex(d));
  assert.notEqual(hex(sim.state.buffer), hex(d), 'stored, not played');
  one([0xc0, 59]);
  assert.equal(hex(sim.state.buffer), hex(d));
  sim.state.system[S.protect] = 1; one(M.memoryDump(0, 61, d));
  assert.notEqual(hex(sim.state.memories[60]), hex(d), 'protected');
  sim.state.system[S.channel] = 17;
  assert.deepEqual(one(M.request(0, 'M', 1)), [], 'channel OFF');
});

test('SPX990: translator exact within the family, approximate from others', () => {
  for (const t of [0, 7, 28, 79]) assert.equal(hex(effect.fromCommon(effect.toCommon(D.preset(t)), effect.init()).data), hex(D.preset(t)));
  for (let i = 0; i < 80; i++) for (const e of Object.values(effect.toCommon(D.preset(i)).effects)) for (const [k, v] of Object.entries(e)) assert.ok(typeof v !== 'number' || Number.isFinite(v), `preset ${i + 1} ${k}`);
  const { data: x, report } = effect.fromCommon({ kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, seconds: 2.5 }, delay: { level: 0.3, ms: 300 }, distortion: { level: 1, drive: 0.6 }, eq: { bands: [{ hz: 100, gain: 4 }, { hz: 1000, gain: -3, q: 1 }] } } }, effect.init());
  assert.deepEqual([D.typeName(x[O.type]), D.nameOf(x)], ['Ech/Rev', 'Other']);
  const c = effect.toCommon(x);
  assert.ok(Math.abs(c.effects.reverb.seconds - 2.5) < 0.2 && Math.abs(c.effects.delay.ms - 300) < 1 && Math.abs(c.effects.distortion.drive - 0.6) < 0.05);
  assert.deepEqual(D._test.eqBandsOf(x).map((b) => b.gain), [4, -3, 0]);
  assert.ok(report);
  assert.equal(hex(D.fit(x)), hex(x));
  assert.equal(effect.fromCommon({ name: 'Bare', effects: {} }, D.preset(7)).data[O.type], D.preset(7)[O.type]);
});

test('SPX990: pacing, library items, complete dump, Set on the unit first', () => {
  const g = (m) => spx.gapAfter(Uint8Array.from(m)), dump = M.memoryDump(0, 41, D.preset(1));
  assert.ok(g([0xc0, 1]) >= 630 && g(dump) >= dump.length * 0.32);
  assert.ok(spx.recognise(Uint8Array.from(dump)) && !spx.recognise(Uint8Array.from(M.request(0, 'T', 1))));
  const items = spx.libraryItems([dump, M.bankDump(0, 2, D.initSystem().subarray(0, 256)), M.scalesDump(0, D.initScales())].map((m) => Uint8Array.from(m)));
  assert.deepEqual(items.map((x) => x.object), ['effect', 'system', 'scales']);
  assert.equal(spx.fullDump.length, 100 + 4 + 2);
  assert.ok(spx.fullDump.every((s) => s.entry && s.seconds > 0));
  assert.match(spx.describe(Uint8Array.from(dump)), /memory U41/);
  for (const u of spx.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}`);
});

const file = firmware('Yamaha/yamaha_spx990.zip'), other = firmware('Yamaha/Yamaha SPX990.zip');
test('SPX990: the presets from the firmware; Init and the demo unit hold none of them', { skip: !(file && other) && NO_FIRMWARE }, async () => {
  const t = D.firmware.needed(await D.firmware.read(file)); assert.ok(hex(t) === hex(D.firmware.tables()), 'the version the editor was made from');
  const u = D.firmware.needed(await D.firmware.read(other)); assert.deepEqual([...new Set(Array.from(u, (v, i) => (v === t[i] ? 0 : Math.floor(i / M.SIZE) + 1)))], [0, 51], 'another version has another P51');
  assert.ok(effect.actions.some((a) => a.label === 'Load from firmware…'));
  const all = new Set(Array.from({ length: 80 }, (_, i) => hex(D.preset(i)))), init = effect.init(); assert.ok(!all.has(hex(init)) && hex(D.fit(init)) === hex(init));
  assert.deepEqual([D.typeName(init[O.type]), formatParam(E(init, 'RevTime'), readParam(init, E(init, 'RevTime')))], ['Reverb', '2.0']);
  const { memories } = spx.simulate().state; assert.ok(memories.length === 100 && memories.every((d) => !all.has(hex(d))));
});
