// Ensoniq DP/2 (OS v1.02): the editor's messages, parameters, Send, system pages, demo-mode model, translator and
// pacing. The OS run in an emulator checks the same against the unit itself: tests/ensoniq-dp2-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import dp2, * as S from '../js/devices/defs/ensoniq-dp2.js';
import * as M from '../js/devices/defs/ensoniq-dp2-common.js';
import { FIRMWARE, ALGS, USED } from '../js/devices/defs/ensoniq-dp2-fw.js';

const T = S._test;
const { edit, system } = T;
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { data: { edit: d } }) } : p);
const E = (key) => edit.params.find((p) => p.key === key);
const Y = (key) => system.params.find((p) => p.key === key);
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const parse = (m) => M.parse(Uint8Array.from(m));
const reset = () => Object.assign(T.unit, { algs: null, type: null, active: null, target: 149, last: null, mapPage: false });
const ctx = (d, sys = M.initSystem()) => ({ deviceId: 0, data: { edit: d, system: sys }, names: {} });

test('DP/2: the OS data: algorithms, factory presets, cold start', () => {
  assert.equal(FIRMWARE.version, '1.02');
  assert.equal(ALGS.length, 83, 'the names of the OS table');
  assert.equal(ALGS.filter((_, a) => M.algExists(a)).length, 76, 'the algorithms it runs');
  assert.equal(USED.length, 69, 'in the factory presets');
  assert.deepEqual([M.algName(0), M.algName(1), M.algName(43), M.algName(68), M.algName(82)], ['No Effect', 'Hall Reverb', '3.6 sec DDL 2U', 'GuitarTuner 2U', 'FuzzBox']);
  assert.deepEqual(T.NO_PRESET, [56, 57]);
  assert.deepEqual([...T.TEST_ALGS], [30, 31, 49, 60, 61]);
  assert.equal(T.OFFERED_1U.length, 65, 'without the 2U halves and the factory tests');
  assert.equal(T.OFFERED_2U.length, 68);
  for (const a of T.OFFERED_2U) for (const p of T.preset2.params.filter((q) => q.a === a)) assert.ok(p.label.trim(), `${M.algName(a)} ${p.n} has a label`);
  assert.equal(M.presetName(M.factory(0, 2)), 'Hall Reverb');
  assert.equal(M.presetName(M.factory(0, 2, true)), 'Vocal Plate 2');
  assert.equal(M.initSystem().length, M.SYS_SIZE);
  assert.deepEqual(Array.from(M.initSystem().slice(0, 2)), [1, 2], 'the OS version in the system dump');
  assert.equal(M.initEdit().length, 91);
  assert.equal(hex(S._test.algDefaults(57).subarray(1)), hex(S._test.algDefaults(14).subarray(1)), 'Octave Divider starts as the algorithm with the same parameters');
});

test('DP/2: preset numbers: 200 of each type, RAM 00-49 and 00.-49.', () => {
  assert.deepEqual([0, 49, 50, 100, 149, 157, 199].map(M.presetNo), ['00', '49', '50', '00.', '49.', '57.', '99.']);
  assert.deepEqual([0, 49, 50, 99, 100, 149, 150, 199].map(M.isRam), [true, true, false, false, true, true, false, false]);
  const d = M.factory(2, 9);
  for (const n of [12, 112]) {
    const x = parse(M.presetDump(0, M.CONFIG, n, d));
    assert.deepEqual([x.kind, x.t, x.n], ['preset', 2, n]);
    assert.equal(hex(x.data), hex(d));
  }
  for (const half of [0, 1]) {
    const x = parse(M.bankDump(0, 1, half, M.factoryBank(1, half)));
    assert.deepEqual([x.kind, x.t, x.half], ['bank', 1, half]);
  }
});

test('DP/2: messages, identity', () => {
  assert.deepEqual(M.param(0, 0, 1, 50), [0xf0, 0x0f, 0x40, 0x02, 0x00, 0x01, 0, 1, 0, 0, 0, 1, 0, 0, 3, 2, 0xf7]);
  assert.deepEqual(M.button(0, 2, true), [0xf0, 0x0f, 0x40, 0x02, 0x00, 0x01, 0, 2, 8, 2, 0xf7]);
  assert.deepEqual(M.requestEdit(3), [0xf0, 0x0f, 0x40, 0x02, 0x03, 0x15, 0xf7]);
  assert.ok(dp2.identity(Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01, 0x02, 0xf7])));
  assert.ok(!dp2.identity(Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x0f, 0xf7])), 'a DP/4');
  assert.equal(M.parse(Uint8Array.from([0xf0, 0x0f, 0x40, 0x00, 0x00, 0x15, 0xf7])), null, 'a DP/4 message');
});

test('DP/2: a unit\'s parameters follow its algorithm; 2U pairs', () => {
  reset();
  const d = M.initEdit();
  writeParam(d, E('Aalg'), 1);
  const shown = edit.params.filter((p) => p.section === 'A' && !p.isAlg && !view(p, d).hidden);
  assert.ok(shown.length > 20 && shown.every((p) => p.a === 1));
  for (const p of shown) {
    if (p.options) assert.ok(p.options.some(([v]) => v === readParam(d, p)), `${p.label}: its value is one of the options`);
    assert.ok(formatParam(view(p, d), readParam(d, p)).length > 0);
  }
  for (const [a, b] of [[36, 37], [43, 44], [68, 69]]) {
    writeParam(d, E('Aalg'), a);
    assert.deepEqual([d[17], d[51], d[85]], [a, b, 6]);
    assert.deepEqual(view(E('Balg'), d).options.map(([v]) => v), [b]);
  }
  writeParam(d, E('Aalg'), 2);
  assert.deepEqual([d[17], d[51], d[85], d[86]], [2, 0, 0, 0]);
  assert.deepEqual(view(E('c0_2'), d).options.map(([v]) => v), [0, 1, 2, 3]);
  // a factory test held: shown and kept, asked about before a send
  d[17] = 60;
  assert.ok(view(E('Aalg'), d).options.some(([v, t]) => v === 60 && /factory test/.test(t)));
  assert.match(edit.sendAll.question(d, ctx(d)), /test signal on the outputs/);
});

test('DP/2: the configuration by Send: Config active first, unit A\'s button last, not after the tuner', () => {
  reset();
  const d = M.initEdit();
  edit.receive(Uint8Array.from(M.editDump(0, 2, d)));
  const tp = E('type');
  writeParam(d, tp, 1);
  assert.deepEqual(edit.sendParam(tp, 1, d, ctx(d)), []);
  assert.match(edit.warning(ctx(d)), /config type/);
  const out = edit.sendAll.build(d, ctx(d));
  // Config by its first parameter, not its button (which switches the bypass when Config is active already)
  assert.deepEqual([out[0], out[2], out[3]], [M.param(0, 2, 1, 0), M.button(0, 0, false), M.button(0, 0, true)]);
  const x = parse(out[1]);
  assert.deepEqual([x.kind, x.t, x.n, x.data[M.C.type]], ['preset', 2, 149, 1]);
  assert.equal(edit.warning(ctx(d)), null);
  writeParam(d, tp, 0);
  writeParam(d, E('Aalg'), 68);
  assert.equal(edit.sendAll.build(d, ctx(d)).length, 2, 'the tuner makes A active itself: its button would bypass it');
});

test('DP/2: live edits: only the algorithm the unit runs; a change ends the unit\'s bypass', () => {
  reset();
  const d = M.initEdit();
  writeParam(d, E('Aalg'), 1);
  edit.sendAll.build(d, ctx(d));
  d[M.C.status] = 0x0f;
  const p = E('A1_1');
  writeParam(d, p, 64);
  assert.deepEqual(edit.sendParam(p, 64, d, ctx(d)), [M.param(0, 0, 1, 64)]);
  assert.equal(d[M.C.status], 0x0e, 'A no longer bypassed; B and the kill choices as they were');
  writeParam(d, E('Aalg'), 10);
  assert.match(edit.warning(ctx(d)), /Unit A: a new algorithm/);
  assert.deepEqual(edit.sendParam(E('A10_1'), 3, d, ctx(d)), []);
  // the 3.6 sec DDL just loaded: its first change stops the loop mode, as the OS does
  writeParam(d, E('Aalg'), 43);
  edit.sendAll.build(d, ctx(d));
  d[17 + 10] = 2; d[17 + 12] = 127;
  edit.sendParam(E('A43_1'), 5, d, ctx(d));
  assert.deepEqual([d[27], d[29]], [1, 0]);
});

test('DP/2: recall: program change on the Config channel, the other hundred through the map', () => {
  reset();
  const d = M.initEdit();
  assert.deepEqual(edit.slots.recall(1, 5, ctx(d)), [[0xc2, 55]]);
  assert.deepEqual(edit.slots.recall(3, 5, ctx(d)), [], 'no program change reaches 55. with the map off');
  const sys = M.initSystem();
  sys[17] = 1;
  writeParam(sys, Y('map2_9'), 155);
  assert.deepEqual(S.recallMessages(155, ctx(d, sys)), [[0xc2, 9]]);
  assert.equal(Y('map2_9').label, 'Prog Change 009', 'the DP/2 counts program changes from 0');
  // right after a map entry the unit shows its map editor, where a program change loads nothing: left first
  assert.deepEqual(system.sendParam(Y('map2_9'), 155, sys, ctx(null, sys)), [M.param(0, 3, 18, 9), M.param(0, 3, 19, 155)]);
  assert.deepEqual(S.recallMessages(155, ctx(d, sys)), [M.param(0, 3, 14, 2), [0xc2, 9]]);
  assert.deepEqual(S.recallMessages(155, ctx(d, sys)), [[0xc2, 9]]);
  sys[14] = 0;
  assert.deepEqual(S.recallMessages(155, ctx(d, sys)), [], 'program changes ignored');
});

test('DP/2: system pages: channels, songs', () => {
  reset();
  const s = M.initSystem();
  assert.equal(system.multi.count, 3);
  assert.equal(formatParam(Y('s14'), readParam(s, Y('s14'))), '03', 'the Config channel');
  writeParam(s, Y('song7_1'), 200);
  assert.deepEqual(Array.from(s.subarray(440 + 35 + 1, 440 + 41)), [200, 200, 200, 200, s[480]], 'GotoStep1 fills the song\'s later steps');
  assert.notEqual(s[480], 200, 'the next song untouched');
  assert.equal(system.sendParam(Y('song7_1'), 200, s, ctx(null, s)).length, 3);
});

test('DP/2: the demo model answers as the OS', () => {
  reset();
  const sim = dp2.simulate();
  const one = (m) => sim.handle(Uint8Array.from(m));
  const st = sim.state;
  const holds = (f) => hex(st.edit.subarray(17, 90)) === hex(f.subarray(17, 90));
  assert.ok(dp2.identity(Uint8Array.from(one([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0])));
  assert.deepEqual(one(M.param(0, 0, 1, 64)), [[0xf0, 0x0f, 0x40, 0x02, 0x00, 0x02, 0x00, 0xf7]]);
  assert.equal(one(M.presetDump(0, 0, 3, M.factory(0, 2)))[0][6], 10, 'a 1U preset in One Source: saved, not loaded');
  one([0xc2, 55]);
  assert.ok(holds(M.factory(2, 5)));
  one(M.param(0, 3, 18, 9)); // the map editor on the display: a program change picks its entry
  one([0xc2, 56]);
  assert.ok(holds(M.factory(2, 5)));
  assert.equal(st.system[20], 56);
  one(M.param(0, 3, 14, 2));
  one([0xc2, 56]);
  assert.ok(holds(M.factory(2, 6)));
  // the active unit's button again switches its bypass; a parameter change ends it
  st.edit[M.C.status] = 0;
  const press = (n) => { one(M.button(0, n, false)); one(M.button(0, n, true)); };
  press(0); assert.equal(st.edit[M.C.status], 0);
  press(0); assert.equal(st.edit[M.C.status], 1);
  one(M.param(0, 0, 1, 20)); assert.equal(st.edit[M.C.status], 0);
});

test('DP/2: translator exact within the family, approximate from others', () => {
  reset();
  const d = M.factory(2, 9);
  const c = edit.toCommon(d);
  assert.equal(c.extra.family, 'ensoniq-dp2');
  const back = edit.fromCommon(c, M.initEdit()).data;
  assert.equal(hex(back.subarray(1, 90)), hex(d.subarray(1, 90)));
  assert.ok(T.preset1.toCommon(M.factory(0, 2)).effects.reverb, 'Hall Reverb is a reverb');
  const x = edit.fromCommon({ kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, decay: 2.5 }, delay: { level: 0.3, time: 300 } } }, M.initEdit()).data;
  assert.ok(x[17] && x[51], 'reverb and delay placed in units A and B');
  assert.equal(M.presetName(x), 'Other');
});

test('DP/2: ROM presets are read from the unit; the alternate set by loading each', async () => {
  reset();
  const sim = dp2.simulate(), sent = [];
  const client = {
    send: async (m) => { sent.push(Array.from(m)); sim.handle(m); },
    request: async (m, { match }) => { for (const r of sim.handle(m)) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error('no reply'); },
  };
  const sys = M.initSystem();
  const api = { ctx: ctx(M.initEdit(), sys), send: () => {}, g: { client } };
  assert.equal(hex(await T.preset1.slots.fetch(api, 3, 2)), hex(M.factory(0, 52)));
  assert.equal(sent.length, 0);
  sys[427] = 1; sim.state.system[427] = 1;
  const before = hex(sim.state.system.subarray(24));
  assert.equal(hex(await T.preset1.slots.fetch(api, 1, 6)), hex(M.factory(0, 6, true)));
  assert.equal(hex(await T.preset1.slots.fetch(api, 3, 6)), hex(M.factory(0, 56, true)), 'through a map entry');
  assert.equal(hex(await T.preset2.slots.fetch(api, 1, 6)), hex(M.factory(1, 6, true)), 'with the 1 Source configuration');
  assert.equal(hex(sim.state.system.subarray(24)), before, 'the maps as before');
  assert.equal(sim.state.system[15], 0);
  sim.state.system[12] = 0;
  await assert.rejects(T.preset1.slots.fetch(api, 1, 7), /Program Changes of A to on/);
});

test('DP/2: pacing, library items, complete dump, Set on the unit first', () => {
  reset();
  const g = (m) => T.gapAfter(Uint8Array.from(m));
  assert.ok(g(M.param(0, 0, 1, 1)) >= 600, 'another unit first');
  assert.ok(g(M.param(0, 0, 1, 2)) < 60, 'the same parameter again');
  assert.ok(g(M.param(0, 0, 2, 2)) >= 200, 'another parameter');
  assert.ok(g(M.presetDump(0, 2, 1, M.initEdit())) >= 3000, 'a preset load');
  assert.ok(g(M.systemDump(0, M.initSystem())) >= 1095 * 0.32 + 3300);
  const items = dp2.libraryItems([Uint8Array.from(M.bankDump(0, 2, 1, M.factoryBank(2, 1, true)))]);
  assert.equal(items.length, 50);
  assert.equal(items[0].object, 'edit');
  assert.equal(M.parse(items[3].msgs[0]).n, 103);
  assert.equal(dp2.fullDump.length, 7, 'six RAM banks and the system');
  assert.ok(dp2.fullDump.every((s) => s.entry && s.expect === 1 && s.seconds > 0));
  assert.deepEqual(dp2.unitSetup.filter((u) => u.required).map((u) => u.name), ['MIDI SysEx ID', 'SysEx Receive']);
  for (const u of dp2.unitSetup) for (const [k, n] of [['name', 50], ['value', 45], ['where', 90], ['need', 80], ['more', 170]]) assert.ok((u[k] ?? '').length <= n, `${u.name} ${k}: ${(u[k] ?? '').length}`);
});
