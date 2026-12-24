// Ensoniq DP Pro (OS 1.10): the editor's messages, parameters, Send, system page, demo-mode model, translator and
// pacing. The OS run in an emulator checks the same against the unit itself: tests/ensoniq-dppro-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import dppro, { recallMessages, _test as T } from '../js/devices/defs/ensoniq-dppro.js';
import * as M from '../js/devices/defs/ensoniq-dppro-common.js';

const { preset, system } = T;
const { P, S, ALGS } = M;
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const parse = (m) => M.parse(Uint8Array.from(m));
const ctx = (d, sys = M.initSystem()) => ({ deviceId: 0, data: { preset: d, system: sys }, names: {} });
const view = (p, d, c = ctx(d)) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);
const E = (key) => preset.params.find((p) => p.key === key);
const Y = (key) => system.params.find((p) => p.key === key);

test('DP Pro: algorithms, ROM presets, unused RAM presets', () => {
  assert.equal(ALGS.length, 42);
  assert.equal(M.presetNo(0, 5), '0005');
  assert.equal(M.presetNo(3, 5), '3005');
  for (const [b, n] of [[2, 0], [2, 127], [3, 5]]) assert.ok(M.isValid(M.factory(b, n)) && M.presetName(M.factory(b, n)).trim());
  const u = M.undefinedPreset(1, 7);
  assert.ok(!M.isValid(u));
  assert.equal(String.fromCharCode(...u.subarray(0, 14)), 'Undefined 1:7\0');
});

test('DP Pro: dumps: nybbles, the checksum of the data bytes, wrong ones refused', () => {
  const d = M.factory(2, 5);
  const m = M.presetDump(3, 1, 9, d), x = parse(m);
  assert.deepEqual([x.kind, x.dev, x.bank, x.n], ['preset', 3, 1, 9]);
  assert.equal(hex(x.data), hex(d));
  assert.equal(m[m.length - 2], d.reduce((a, v) => a + v, 0) & 0x7f);
  m[m.length - 2] ^= 1;
  assert.equal(parse(m), null);
  assert.deepEqual(M.requestPreset(0, 2, 5), [0xf0, 0x0f, 0x41, 0, 0, 0x10, 2, 5, 0xf7]);
  assert.ok(dppro.identity(Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x0f, 0x41, 0, 0, 0, 0, 0, 0, 0, 0xf7])));
  assert.ok(!dppro.identity(Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x0f, 0x40, 0, 0, 0, 0, 0, 0, 0, 0xf7])), 'a DP/4');
});

test('DP Pro: every shown parameter of the ROM presets has its text; only the chosen algorithm shows', () => {
  for (const n of [0, 33, 77, 127]) {
    const d = M.factory(2, n);
    for (const p of preset.params) {
      const v = view(p, d);
      if (v.hidden) continue;
      if (p.a !== undefined) assert.equal(p.a, M.algOf(d, p.key[0] === 'A' ? 0 : 1));
      const x = readParam(d, v);
      if (v.options) assert.ok(v.options.some(([y]) => y === x), `${n} ${p.key} ${x}`);
      assert.ok(String(formatParam(v, x)).trim(), `${n} ${p.key}`);
    }
  }
});

test('DP Pro: the page can write every choice it offers', () => {
  const s = M.initSystem();
  for (let n = 0; n < 128; n++) {
    const d = M.factory(2, n);
    for (const p of [...preset.params, ...(n ? [] : system.params)]) {
      if (!p.dynamic) continue;
      const v = view(p, preset.params.includes(p) ? d : s, ctx(d, s));
      if (v.hidden) continue;
      const a = paramRange(p), b = paramRange(v);
      assert.ok(b.min >= a.min && b.max <= a.max, `${n} ${p.key}: ${a.min}-${a.max} holds ${b.min}-${b.max}`);
    }
  }
  const d = M.finished(M.factory(2, 0));
  writeParam(d, E('mA0dest'), 3);
  writeParam(d, E('twA0'), 4);
  assert.deepEqual([readParam(d, E('mA0dest')), readParam(d, E('twA0'))], [3, 4]);
});

test('DP Pro: choosing an algorithm loads its first variation; copy and swap', () => {
  const d = Uint8Array.from(M.factory(2, 0));
  writeParam(d, E('algA'), 17);
  assert.equal(M.algOf(d, 0), 17);
  assert.equal(M.variationOf(d, 0), 0);
  M.loadAlgorithm(d, 0, 17, 2);
  assert.equal(readParam(d, E('A17_41')), 20, 'a factory setting below the range is raised as the unit does');
  assert.equal(M.variationOf(d, 0), 2);
  M.loadAlgorithm(d, 1, 4, 1);
  M.copySide(d, 0, 1, [1, 2], true);
  assert.deepEqual([M.algOf(d, 0), M.algOf(d, 1)], [4, 17]);
});

test('DP Pro: modulator destinations start as on the unit; a tempo value is not moved', () => {
  const d = M.finished(M.factory(2, 0));
  d[P.routing] = 1;
  M.loadAlgorithm(d, 0, 17, 0);
  const dest = E('mA0dest'), list = view(dest, d).options;
  assert.equal(list[0][1], 'Off');
  const [n] = list.find(([, t]) => t === 'HF Damping');
  writeParam(d, view(dest, d), n);
  assert.deepEqual(M.amounts(d, 0, 0), [17466, 1999]);
  assert.equal(formatParam(view(E('mA0range'), d), readParam(d, E('mA0range'))), '10%');
  M.loadAlgorithm(d, 0, 14, 0);
  const tempo = view(dest, d).options.find(([, t]) => t.endsWith(' [Tempo]'));
  assert.ok(tempo, 'Ping-Pong Delay\'s times are in beats');
  writeParam(d, view(dest, d), tempo[0]);
  assert.ok(['method', 'range', 'from', 'to'].every((k) => view(E(`mA0${k}`), d).hidden));
});

test('DP Pro: Send stores in a RAM slot and loads it; the program map', () => {
  const d = M.factory(2, 3);
  T.unit.target = M.indexOf(1, 20);
  const out = preset.sendAll.build(d, ctx(d));
  assert.deepEqual([parse(out[0]).kind, parse(out[0]).bank, parse(out[0]).n], ['preset', 1, 20]);
  const ch = M.word(M.initSystem(), S.channel);
  assert.deepEqual(out.slice(1), [[0xb0 | ch, 32, 1], [0xc0 | ch, 20]]);
  const s = M.initSystem();
  M.setWord(s, S.programs, 2);
  assert.deepEqual(recallMessages(2, 7, ctx(d, s)), [], 'not in the map');
  M.setWord(s, (S.map >> 1) + 11, M.indexOf(2, 7) + 1);
  assert.deepEqual(recallMessages(2, 7, ctx(d, s)), [[0xb0 | ch, 32, 0], [0xc0 | ch, 11]]);
  M.setWord(s, S.acceptProgram, 0);
  assert.deepEqual(recallMessages(2, 7, ctx(d, s)), []);
});

test('DP Pro: system page: clock, foot switches, an older OS', () => {
  const s = M.initSystem();
  M.setWord(s, 1, 3);
  assert.equal(M.word(parse(system.sendAll.build(s, ctx(null, s))[0]).data, 2), 3, 'the analog clock goes into the word the unit reads');
  assert.deepEqual(view(Y('s1'), s).options.map(([v]) => v), [3, 4]);
  M.setWord(s, S.cntlr, 5); M.setWord(s, S.ftsw[0], 2);
  assert.equal(formatParam(view(Y(`s${S.cntlr}`), s), 5), 'L FootSw N/A');
  M.setWord(s, S.ftsw[0], 1);
  assert.equal(formatParam(view(Y(`s${S.cntlr}`), s), 5), 'L FootSw');
  Object.assign(T.unit, { sysRead: false, old: false });
  assert.match(system.sendAll.question(s, ctx(null, s)), /have not been read/);
  system.receive(Uint8Array.from(M.systemDump(0, s)));
  assert.match(system.sendAll.question(s, ctx(null, s)), /^Replace all system settings/);
  const old = Uint8Array.from(s); M.setWord(old, 77, 0x4e71);
  system.receive(Uint8Array.from(M.systemDump(0, old)));
  assert.match(system.sendAll.question(s, ctx(null, s)), /before 1\.10/);
  Object.assign(T.unit, { sysRead: false, old: false });
});

test('DP Pro: the demo model answers as the OS', () => {
  const sim = dppro.simulate(), one = (m) => sim.handle(Uint8Array.from(m));
  assert.ok(dppro.identity(Uint8Array.from(one([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])));
  const d = M.factory(2, 9);
  assert.deepEqual(one(M.presetDump(0, 0, 4, d)), [[0xf0, 0x0f, 0x41, 0, 0, 2, 0, 0xf7]]);
  one([0xb0, 32, 0]); one([0xc0, 5]);
  assert.deepEqual(sim.state.preset, [2, 0], 'an unused preset is not loaded');
  one([0xc0, 4]);
  assert.deepEqual(sim.state.preset, [0, 4]);
  assert.deepEqual(one(M.presetDump(0, 2, 4, d)), [], 'ROM');
  one([0xb0, 32, 3]); one([0xc0, 6]);
  assert.deepEqual(sim.state.preset, [0, 4], 'six templates');
  assert.equal(parse(one(M.requestBank(0, 1))[0]).kind, 'bank');
});

test('DP Pro: translator exact within the family, approximate from others', () => {
  const d = M.factory(2, 9);
  const c = preset.toCommon(d);
  const back = preset.fromCommon(c, preset.init()).data;
  assert.equal(hex(M.finished(back).subarray(P.alg[0])), hex(M.finished(d).subarray(P.alg[0])));
  const x = preset.fromCommon({ kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, decay: 2.5 }, delay: { level: 0.3, time: 300 } } }, preset.init()).data;
  assert.ok(M.algOf(x, 0) >= 0 && M.algOf(x, 1) >= 0);
  assert.equal(M.presetName(x).trim(), 'Other');
});

test('DP Pro: ROM presets are read from the unit', async () => {
  const sim = dppro.simulate(), asked = [], sent = [];
  const client = { request: async (m, { match }) => { asked.push(hex(m)); for (const r of sim.handle(m)) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error('no reply'); } };
  const api = { ctx: ctx(M.emptyPreset()), send: (x) => sent.push(...x), g: { client } };
  assert.equal(hex(await preset.slots.fetch(api, 3, 4)), hex(M.factory(3, 4)));
  assert.deepEqual(asked, [hex(M.requestPreset(0, 3, 4))]);
  assert.equal(sent.length, 2, 'and loaded there');
  assert.equal(await preset.slots.fetchName(api, 2, 0), preset.slots.names(2)[0]);
  await assert.rejects(preset.slots.fetch({ ...api, g: { client, connected: false } }, 2, 0), /Connect the DP Pro first/);
});

test('DP Pro: pacing, library items, complete dump, Set on the unit first', () => {
  const g = (m) => T.gapAfter(Uint8Array.from(m));
  assert.ok(g([0xc0, 1]) >= 1500 && g(M.systemDump(0, M.initSystem())) >= 1993 * 0.32 + 1500);
  assert.ok(g(M.presetDump(0, 0, 1, M.factory(2, 0))) >= 691 * 0.32);
  const bank = new Uint8Array(M.SIZE * 128);
  for (let n = 0; n < 128; n++) bank.set(n < 100 ? M.factory(2, n) : M.undefinedPreset(0, n), M.SIZE * n);
  assert.equal(dppro.libraryItems([Uint8Array.from(M.bankDump(0, 0, bank))]).length, 100, 'without the unused ones');
  assert.equal(dppro.fullDump.length, 3);
  assert.ok(dppro.fullDump.every((s) => s.entry && s.seconds > 0));
  for (const u of dppro.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}: ${(u[k] ?? '').length}`);
});
