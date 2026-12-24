// Ensoniq DP/4 (OS v1.15): the editor's messages, parameters, Send, system pages, demo-mode model, translator and
// pacing. The OS run in an emulator checks the same against the unit itself: tests/ensoniq-dp4-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import dp4, * as S from '../js/devices/defs/ensoniq-dp4.js';
import * as M from '../js/devices/defs/ensoniq-dp4-common.js';
import { FIRMWARE, ALGS, USED } from '../js/devices/defs/ensoniq-dp4-fw.js';

const T = S._test;
const { edit, system } = T;
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { data: { edit: d } }) } : p);
const E = (key) => edit.params.find((p) => p.key === key);
const Y = (key) => system.params.find((p) => p.key === key);
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const reset = () => Object.assign(T.unit, { algs: null, type: null, active: null, target: 49, last: null, mapPage: false });
const ctx = (d, sys = M.initSystem()) => ({ deviceId: 0, data: { edit: d, system: sys }, names: {} });

test('DP/4: the OS data: algorithms, factory presets, cold start', () => {
  assert.equal(FIRMWARE.version, '1.15');
  assert.equal(ALGS.length, 62);
  assert.equal(USED.length, 52, 'the algorithms the factory presets use');
  assert.deepEqual([M.algName(0), M.algName(1), M.algName(36), M.algName(43)], ['No Effect', 'Hall Reverb', 'Pitch Shift 2U', '3.3 sec DDL 2U']);
  // offered: the 52 of the factory presets and 18, 56, 57 (in no preset, not tests), without the 2U halves
  assert.equal(T.OFFERED_1U.length, 51, 'without the 2U halves');
  assert.equal(T.OFFERED_2U.length, 53);
  // the ROM bank (EPROM banks 0-2: ROM 50-99, a ROM bank request) and the alternate one (0Bh-0Dh: the RAM's own)
  assert.equal(M.presetName(M.romPreset(0, 2)), 'Hall Reverb');
  assert.equal(M.presetName(M.romPreset(0, 0, true)), 'Vocal Plate 1');
  assert.equal(M.presetName(M.romPreset(3, 5)), '2 Src: Stereo In');
  assert.equal(M.presetName(M.romPreset(3, 5, true)), 'Lead Vox  BG Vox');
  assert.equal(M.initSystem().length, M.SYS_SIZE);
  assert.deepEqual([M.initSystem()[0], M.initSystem()[1]], [1, 15], 'the OS version in the system dump');
  assert.equal(M.initEdit().length, 163);
  assert.equal(S.algDefaults(1)[0], 1);
});

test('DP/4: every algorithm of the OS table: 3 in no preset offered, the factory tests shown when held, asked before a send', () => {
  // the OS table (CF47h, the algorithm parameter's list, 0-61): 52 in the factory presets, 3 more, 7 factory tests
  assert.deepEqual(T.NO_PRESET, [18, 56, 57]);
  assert.deepEqual([...T.TEST_ALGS], [30, 31, 49, 51, 52, 60, 61]);
  assert.equal(USED.length + T.NO_PRESET.length + T.TEST_ALGS.size, ALGS.length);
  for (const a of T.NO_PRESET) assert.ok(T.OFFERED_1U.includes(a) && T.OFFERED_2U.includes(a), `${a} offered`);
  for (const a of T.TEST_ALGS) assert.ok(!T.OFFERED_2U.includes(a), `${a} not offered`);
  const alg = E('Aalg');
  const d = M.initEdit();
  assert.match(view(alg, d).options.find(([v]) => v === 57)[1], /^Octave Divider \(no factory preset\)$/);
  assert.match(view(alg, d).help, /Inv\.Compressor has only Mix, Volume and Mod/);
  assert.match(view(alg, d).help, /only a preset that holds one reaches them/);
  // start like the algorithm with the same OS parameter list; only the bytes of that list
  const same = (a, b) => assert.deepEqual(Array.from(S.algDefaults(a)).slice(1), Array.from(S.algDefaults(b)).slice(1), `${a} as ${b}`);
  same(57, 14);
  same(18, 0);
  { const b = S.algDefaults(56), v = S.algDefaults(28), at = new Set(M.algList(56).flatMap((pd) => (M.isWord(pd) ? [pd.o, pd.o + 1] : [pd.o]))); assert.ok(b.every((x, i) => !i || i >= 24 || x === (at.has(i) ? v[i] : 0)), 'Ring Modulator: as VandrPolFilter, its own parameters only'); }
  // a test algorithm held: shown, kept, its pages; any send of it asks first with the warning
  const held = Uint8Array.from(d);
  held[17] = 60;
  const v = view(alg, held);
  assert.ok(v.options.some(([x, t]) => x === 60 && t === 'Sweep I/O Test (factory test)'));
  assert.match(v.help, /test signal on the outputs/);
  assert.equal(readParam(held, alg), 60);
  assert.ok(edit.params.some((p) => p.a === 60 && !view(p, held).hidden), 'its parameters shown');
  assert.match(edit.sendAll.question(held, ctx(held)), /^It holds the factory test algorithm Sweep I\/O Test, which may put a test signal on the outputs\. Write/);
  assert.doesNotMatch(edit.sendAll.question(d, ctx(d)), /test/);
  const p1 = M.romPreset(0, 2);
  p1[17] = 31;
  assert.match(T.preset1.slots.storeQuestion(0, 3, ctx(d), p1), /^It holds the factory test algorithm ESP DRAM Test/);
  // Branch Library / Head Library sends: preset, bank, edit dumps
  assert.equal(dp4.sendQuestion([M.presetDump(0, 0, 3, M.romPreset(0, 2))]), null);
  assert.match(dp4.sendQuestion([M.presetDump(0, 0, 3, p1)]).text, /ESP DRAM Test, which may put a test signal on the outputs\. Send it/);
  const bank = M.romBank(2);
  bank[M.SIZE[2] * 7 + 87] = 61;
  assert.match(dp4.sendQuestion([M.bankDump(0, 2, bank)]).text, /MAC Test/);
  assert.equal(dp4.sendQuestion([M.bankDump(0, 2, M.romBank(2))]), null);
  assert.match(dp4.sendQuestion([M.editDump(0, 0, held)]).text, /Sweep I\/O Test/);
});

test('DP/4: messages and dumps', () => {
  assert.deepEqual(M.param(0, 0, 1, 50), [0xf0, 0x0f, 0x40, 0x00, 0x00, 0x01, 0, 1, 0, 0, 0, 1, 0, 0, 3, 2, 0xf7]);
  assert.deepEqual(M.button(0, 4, true), [0xf0, 0x0f, 0x40, 0x00, 0x00, 0x01, 0, 2, 8, 4, 0xf7]);
  assert.deepEqual(M.requestEdit(3), [0xf0, 0x0f, 0x40, 0x00, 0x03, 0x15, 0xf7]);
  assert.deepEqual(M.requestBank(0, 3, 2), [0xf0, 0x0f, 0x40, 0x00, 0x00, 0x11, 0x23, 0xf7]);
  const d = M.romPreset(3, 9);
  const dump = Uint8Array.from(M.presetDump(0, 3, 12, d));
  const x = M.parse(dump);
  assert.deepEqual([x.kind, x.t, x.n], ['preset', 3, 12]);
  assert.equal(hex(x.data), hex(d));
  assert.deepEqual(M.parse(Uint8Array.from([0xf0, 0x0f, 0x40, 0x00, 0x00, 0x02, 0x07, 0xf7])).kind, 'error');
  const p = M.parse(Uint8Array.from(M.param(2, 4, 3, 1)));
  assert.deepEqual([p.kind, p.dev, p.unit, p.n, p.v], ['param', 2, 4, 3, 1]);
  assert.ok(dp4.identity(Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x0f, 0xf7])));
  assert.ok(!dp4.identity(Uint8Array.from([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x0f, 0x40, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01, 0x02, 0xf7])), 'a DP/2');
  assert.match(dp4.describe(Uint8Array.from(M.param(0, 5, 50, 0))), /System parameter 50 \(MIDI SysEx ID\)/);
});

test('DP/4: a unit\'s parameters follow its algorithm; values as the display shows them', () => {
  reset();
  const d = M.initEdit();
  writeParam(d, E('Aalg'), 1);
  assert.equal(d[17], 1);
  const shown = edit.params.filter((p) => p.section === 'A' && !p.isAlg && !view(p, d).hidden);
  assert.equal(shown.length, 30, 'Hall Reverb\'s pages');
  assert.ok(shown.every((p) => p.a === 1));
  for (const p of shown) {
    if (p.options) assert.ok(p.options.some(([v]) => v === readParam(d, p)), `${p.label}: its value is one of the options`);
    assert.ok(formatParam(view(p, d), readParam(d, p)).length > 0);
  }
  // a 2U algorithm fills its partner and the pair's routing (Not Available); leaving it puts No Effect there
  writeParam(d, E('Aalg'), 36);
  assert.deepEqual([d[17], d[51], d[85]], [36, 37, 6]);
  assert.deepEqual(view(E('c0_2'), d).options.map(([v]) => v), [6], 'the pair\'s routing while it runs a 2U algorithm');
  assert.deepEqual(view(E('Balg'), d).options.map(([v]) => v), [37]);
  writeParam(d, E('Aalg'), 2);
  assert.deepEqual([d[17], d[51], d[85], d[86]], [2, 0, 0, 0]);
  assert.deepEqual(view(E('c0_2'), d).options.map(([v, t]) => [v, t]), [[0, '[A→B] serial'], [1, '[A+B] parallel'], [2, '[A⇄B] feedback1'], [3, '[A⇄B] feedback2']]);
  // the 3.3 sec DDL's loop mode
  assert.match(E('C43_7').help, /no loop recorded the DP\/4 sets Loop\/Muted/);
});

test('DP/4: the configuration: type by Send only, routing as the OS sets it', () => {
  reset();
  const d = M.initEdit();
  edit.receive(Uint8Array.from(M.editDump(0, 4, d)));
  assert.equal(edit.warning(ctx(d)), null);
  // parallel to feedback1 zeroes the pair's dry / feedback amount, as the OS does
  writeParam(d, E('c0_2'), 1); writeParam(d, E('c0_4'), 64); writeParam(d, E('c0_2'), 2);
  assert.equal(d[86], 0);
  assert.equal(view(E('c0_4'), d).label, 'Feedback B to A Amount', 'its label follows the routing');
  d[85] = 0;
  assert.equal(view(E('c0_4'), d).label, 'Dry Path Around AB Amt');
  d[85] = 2;
  // the config type: nothing sent live, a warning, and Send
  const tp = E('type');
  assert.ok(tp.sendOnly);
  writeParam(d, tp, 3);
  assert.equal(d[M.C.type], 3);
  assert.deepEqual(edit.sendParam(tp, 3, d, ctx(d)), []);
  assert.match(edit.warning(ctx(d)), /config type/);
  assert.deepEqual(edit.sendParam(E('c3_1'), 1, d, ctx(d)), [], 'the new type\'s pages wait for Send');
  const out = edit.sendAll.build(d, ctx(d));
  assert.equal(out.length, 5);
  assert.deepEqual([out[0], out[1], out[3], out[4]], [M.button(0, 4, false), M.button(0, 4, true), M.button(0, 0, false), M.button(0, 0, true)]);
  const x = M.parse(Uint8Array.from(out[2]));
  assert.deepEqual([x.kind, x.t, x.n, x.data[0], x.data[M.C.type]], ['preset', 3, 49, 163, 3]);
  assert.ok(!out.some((m) => { const y = M.parse(Uint8Array.from(m)); return y.kind === 'param' && y.unit === 4 && y.n === 0; }), 'never a config select');
  assert.equal(edit.warning(ctx(d)), null);
  assert.equal(edit.sendParam(E('c3_1'), 1, d, ctx(d)).length, 1, 'after Send the pages go live');
  // a type that cannot run a 2U algorithm in A+B takes it out of the pair
  const e = M.initEdit();
  writeParam(e, E('Aalg'), 36);
  writeParam(e, tp, 2);
  assert.deepEqual([e[17], e[51], e[85]], [0, 0, 0]);
});

test('DP/4: live unit edits only for the algorithm the unit runs', () => {
  reset();
  const d = M.initEdit();
  writeParam(d, E('Aalg'), 1);
  edit.sendAll.build(d, ctx(d));
  const p = E('A1_1');
  writeParam(d, p, 64);
  assert.deepEqual(edit.sendParam(p, 64, d, ctx(d)), [M.param(0, 0, 1, 64)]);
  writeParam(d, E('Aalg'), 10);
  assert.match(edit.warning(ctx(d)), /Unit A: a new algorithm/);
  assert.deepEqual(edit.sendParam(E('A10_1'), 3, d, ctx(d)), []);
  assert.deepEqual(edit.sendParam(E('Aalg'), 10, d, ctx(d)), []);
  // Store writes the slot the same way; recall is a program change on the Config channel (map off: the number)
  const st = edit.slots.store(0, 7, ctx(d), d);
  assert.equal(M.parse(Uint8Array.from(st[2])).n, 7);
  assert.deepEqual(edit.slots.recall(1, 5, ctx(d)), [[0xc4, 55]]);
  const sys = M.initSystem(); sys[25] = 1; sys[S._test.sysParams.find((q) => q.key === 'map4_9').offset] = 55;
  assert.deepEqual(S.recallMessages(55, { data: { system: sys } }), [[0xc4, 9]], 'through the Config map');
  // after a map entry was sent the unit shows its map editor, where a program change loads nothing: left first
  system.sendParam(Y('map4_9'), 55, sys, ctx(null, sys));
  assert.deepEqual(S.recallMessages(55, { data: { system: sys } }), [M.param(0, 5, 28, 4), [0xc4, 9]]);
  assert.deepEqual(S.recallMessages(55, { data: { system: sys } }), [[0xc4, 9]]);
  sys[20] = 0;
  assert.deepEqual(S.recallMessages(55, { data: { system: sys } }), [], 'program changes ignored');
});

test('DP/4: system pages: channels, maps, songs, Turned Off', () => {
  reset();
  const s = M.initSystem();
  const m = system.multi;
  assert.equal(m.count, 5);
  assert.deepEqual(m.columns.map((c) => c.role ?? null), ['channel', 'on', null, null, null]);
  assert.equal(formatParam(Y('s28'), readParam(s, Y('s28'))), '05', 'the Config channel');
  assert.deepEqual(system.sendParam(Y('map4_9'), 55, s, ctx(null, s)), [M.param(0, 5, 32, 9), M.param(0, 5, 33, 55)]);
  const cm = Y('map4_9').dynamic(s, { names: { edit: new Map([['0:5', 'My Setup']]) } }).options;
  assert.deepEqual([cm[5], cm[55], cm[100]], [[5, 'Selects Preset05 My Setup'], [55, 'Selects Preset55 2 Src: Stereo In'], [100, 'Bypasses Unit']], 'the Config map: Config presets by name');
  // GotoStep1 fills the song's later steps and, as the OS does, the next song's first step
  writeParam(s, Y('song7_1'), 100);
  assert.deepEqual(Array.from(s.subarray(706 + 35, 706 + 41)), [0, 100, 100, 100, 100, 100]);
  assert.deepEqual(system.sendParam(Y('song7_1'), 100, s, ctx(null, s)), [M.param(0, 5, 47, 7), M.param(0, 5, 48, 1), M.param(0, 5, 49, 100)]);
  // a controller Turned Off (89h) goes as a system dump: a parameter message takes 0-88h only
  const by = Y('s6');
  assert.equal(by.options[by.options.length - 1][1], 'Turned Off');
  assert.deepEqual(system.sendParam(by, 136, s, ctx(null, s)), [M.param(0, 5, 6, 136)]);
  writeParam(s, by, 137);
  const out = system.sendParam(by, 137, s, ctx(null, s));
  assert.equal(M.parse(Uint8Array.from(out[0])).kind, 'system');
  assert.equal(M.parse(Uint8Array.from(out[0])).data[696], 137);
});

test('DP/4: the demo model answers as the OS', () => {
  reset();
  const sim = dp4.simulate();
  const one = (m) => sim.handle(Uint8Array.from(m));
  assert.equal(one([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0][4], 0x02);
  assert.deepEqual(one(M.param(0, 0, 1, 64)), [[0xf0, 0x0f, 0x40, 0x00, 0x00, 0x02, 0x00, 0xf7]]);
  assert.equal(one(M.param(0, 4, 4, 128))[0][6], 7, 'the dry amount 0-127');
  assert.equal(one(M.param(0, 5, 6, 137))[0][6], 7, 'Turned Off as a parameter');
  assert.equal(one(M.requestPreset(0, 3, 50))[0][6], 6, 'single ROM presets are not sent');
  assert.equal(hex(M.parse(Uint8Array.from(one(M.requestBank(0, 0, 0))[0])).data), hex(M.romBank(0, true)), 'the RAM after a cold start: the alternate ROM presets');
  // a 1U preset with Config active: saved, not loaded (10); with unit A active and the 4 source config: loaded
  assert.equal(one(M.presetDump(0, 0, 3, M.romPreset(0, 2)))[0][6], 10);
  sim.state.edit[M.C.type] = 3;
  one(M.button(0, 0, false));
  assert.equal(one(M.presetDump(0, 0, 3, M.romPreset(0, 2)))[0][6], 0);
  assert.equal(sim.state.edit[17], M.romPreset(0, 2)[17]);
  // a program change on the Config channel loads a Config preset (ROM 50-99 by Use Alternate ROM Presets)
  one([0xc4, 55]);
  assert.equal(hex(sim.state.edit.subarray(17, 161)), hex(M.romPreset(3, 5).subarray(17, 161)));
  // with the map editor on the display a program change picks its entry instead
  one(M.param(0, 5, 32, 9));
  one([0xc4, 56]);
  assert.equal(hex(sim.state.edit.subarray(17, 161)), hex(M.romPreset(3, 5).subarray(17, 161)));
  one(M.param(0, 5, 28, 4));
  one([0xc4, 56]);
  assert.equal(hex(sim.state.edit.subarray(17, 161)), hex(M.romPreset(3, 6).subarray(17, 161)));
  // the 3.3 sec DDL: Loop/Replay with no loop recorded stores Loop/Muted
  const st = sim.state;
  st.edit.set(S.algDefaults(43), 87);
  one(M.param(0, 2, 7, 3));
  assert.equal(st.edit[97], 1);
});

test('DP/4: translator exact within the family, approximate from others', () => {
  reset();
  const d = M.romPreset(3, 9, true);
  const c = edit.toCommon(d);
  assert.equal(c.extra.family, 'ensoniq-dp4');
  assert.equal(c.name, M.presetName(d));
  const back = edit.fromCommon(c, M.initEdit()).data;
  assert.equal(hex(back.subarray(1, 163)), hex(d.subarray(1, 163)));
  const p1 = dp4.objects.find((o) => o.key === 'preset1U');
  const one = p1.toCommon(M.romPreset(0, 2));
  assert.ok(one.effects.reverb, 'Hall Reverb is a reverb');
  const into4 = edit.fromCommon(one, M.initEdit()).data;
  assert.equal(into4[17], 1, 'a 1U preset into unit A of the edit buffer');
  const other = { kind: 'effect', name: 'Other', effects: { reverb: { level: 0.5, decay: 2.5 }, delay: { level: 0.3, time: 300 } } };
  const x = edit.fromCommon(other, M.initEdit()).data;
  assert.ok(x[17] && x[51], 'reverb and delay placed in units A and B');
  assert.equal(M.presetName(x), 'Other');
});

test('DP/4: ROM presets are read from the unit', async () => {
  reset();
  const sim = dp4.simulate(), asked = [];
  const client = { request: async (m, { match }) => { asked.push(M.parse(m)); for (const r of sim.handle(m)) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error('no reply'); } };
  const sys = M.initSystem(), sent = [];
  const api = { ctx: ctx(M.initEdit(), sys), send: (x) => sent.push(x), g: { client } };
  assert.equal(hex(await T.preset1.slots.fetch(api, 1, 2)), hex(M.romPreset(0, 2)));
  assert.equal(hex(await T.preset1.slots.fetch(api, 1, 3)), hex(M.romPreset(0, 3)));
  assert.deepEqual(asked.map((x) => [x.what, x.t, x.select]), [['bank', 0, 1]], 'one bank, once');
  sys[1308] = 1;
  assert.equal(hex(await edit.slots.fetch(api, 1, 5)), hex(M.romPreset(3, 5, true)));
  assert.equal(asked[1].select, 2, 'the alternate set');
  assert.equal(sent.length, 1, 'and loaded there');
  await assert.rejects(edit.slots.fetch({ ...api, g: { client, connected: false } }, 1, 5), /Connect the DP\/4 first/);
});

test('DP/4: pacing as the OS takes messages', () => {
  reset();
  const g = (m) => T.gapAfter(Uint8Array.from(m));
  assert.ok(g(M.param(0, 0, 1, 1)) >= 600, 'another unit first');
  assert.ok(g(M.param(0, 0, 1, 2)) < 60, 'the same parameter again');
  assert.ok(g(M.param(0, 0, 2, 2)) >= 200, 'another parameter');
  assert.ok(g(M.param(0, 4, 2, 1)) >= 1200, 'a configuration parameter');
  assert.ok(g(M.presetDump(0, 3, 1, M.initEdit())) >= 3000, 'a Config preset load');
  assert.ok(g(M.systemDump(0, M.initSystem())) >= 4160, 'a system dump (4.2 s to its ACK)');
  assert.ok(g(M.bankDump(0, 3, M.romBank(3))) >= 6811, 'a Config bank (6.8 s to its ACK)');
  assert.ok(g([0xc4, 3]) >= 3000);
});

test('DP/4: library items, complete dump, Set on the unit first', () => {
  const bank = Uint8Array.from(M.bankDump(0, 3, M.romBank(3, true)));
  const items = dp4.libraryItems([bank]);
  assert.equal(items.length, 50);
  assert.equal(items[0].object, 'edit');
  assert.equal(M.parse(items[3].msgs[0]).n, 3);
  assert.equal(dp4.fullDump.length, 5, 'four RAM banks and the system: one entry each');
  assert.ok(dp4.fullDump.every((s) => s.expect === 1 && s.seconds > 0));
  const need = dp4.unitSetup.filter((u) => u.required).map((u) => u.name);
  assert.deepEqual(need, ['MIDI SysEx ID', 'SysEx Receive']);
});
