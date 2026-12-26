// Roland DEP-5 (v1.6): the editor's messages, texts, translator and demo unit. The same against the unit's own program, run in
// an emulator: tests/roland-dep5-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import dep5, * as D from '../js/devices/defs/roland-dep5.js';
import * as M from '../js/devices/defs/roland-dep5-common.js';

const [effect, system] = dep5.objects, O = M.O;
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), P = (key) => effect.params.find((p) => p.key === key);
const label = (key, d) => { const p = view(P(key), d); return formatParam(p, readParam(d, p)); };
const set = (d, key, v) => { writeParam(d, P(key), v); P(key).after?.(d); return d; };
const seen = (d) => effect.params.filter((p) => !view(p, d).hidden).map((p) => p.key).join(' ');

test('DEP-5: the texts of its display', () => {
  assert.equal(D.TEXTS.sel.map(([, t]) => t).join(' '), 'S1 S2 P1 P2 H14 H20 H27 H36 H48 H61 H76 R0.3 R1.4 R3.1 R8.2 R14 R20 R27 R36 R48 R61 R76');
  const ends = (l) => [D.TEXTS[l][0][1], D.TEXTS[l].at(-1)[1]];
  assert.deepEqual(['fb', 'rate', 'depth', 'eq', 'pre', 'delay', 'time', 'gateTime', 'damp', 'gate', 'q', 'freq'].map(ends),
    [['0.0', '100'], ['0.3', '10.0'], ['0.0', '50.0'], ['-12', '12'], ['0', '500'], ['0', '2.00'], ['0.1', '99'], ['-0.9', '99'], ['1.00', '0.05'], ['10', '999'], ['0.2', '9.0'], ['0.30', '12.0']], 'the ranges of the manual');
  assert.deepEqual([D.text('delay', 250), D.text('delay', 100), D.text('eq', 133), D.text('eq', 0), D.shown('delay', 255)], ['1.92 s', '317 ms', '+1', '-12', 2000]);
});

test('DEP-5: each algorithm shows its own values', () => {
  const eq = 'low mid high q freq', d = M.initial(), of = (n) => { set(d, 'alg', D.TEXTS.alg[n - 1][0]); assert.equal(D.algorithm(d), n); return seen(d); };
  assert.deepEqual([1, 2, 3, 7, 9, 10, 11].map(of), [`alg level fb rate depth ${eq}`, `alg level sel pre time damp ${eq}`, `alg level rate depth sel pre time damp ${eq}`, `alg level nOut nPre nTime nGate ${eq}`,
    `alg level fb rate depth nOut nPre nTime nGate ${eq}`, `alg level fb rate depth dOut dTime dFb dDamp ${eq}`, `alg level rate depth nOut nPre nTime nGate ${eq}`]);
});

test('DEP-5: a list holds each text once and keeps the exact value', () => {
  const d = M.initial(); d[O.low] = 128;
  const o = view(P('low'), d).options;
  assert.equal(o.length, 25); assert.deepEqual(o[12], [128, '0']); assert.equal(label('low', d), '0');
  set(d, 'sel', 11);
  assert.equal(label('time', d), '0.5', 'R0.3 takes at most 0.5 s'); assert.deepEqual(view(P('time'), d).options.map(([, t]) => t), ['0.1', '0.2', '0.3', '0.4', '0.5']);
  set(d, 'sel', 0);
  assert.equal(label('time', d), '1.0'); assert.equal(view(P('time'), d).options[0][0], 35);
  for (let i = 0; i < 29; i++) { const x = D.preset(i); for (const p0 of effect.params) { const p = view(p0, x); if (!p.hidden && p.options) assert.ok(p.options.some(([v]) => v === readParam(x, p)), `preset ${i + 1} ${p.key}`); } }
});

test('DEP-5: messages', () => {
  const d = M.initial(), a = M.apr(2, d);
  assert.equal(a.length, 32); assert.deepEqual(a.slice(0, 13), [0xf0, 0x41, 0x35, 2, 0x52, 0x20, 1, 7, 60, 7, 42, 11, 7]);
  assert.deepEqual(M.parse(a).data, d);
  assert.deepEqual(M.recall(0, 98), [0xf0, 0x41, 0x34, 0, 0x52, 0x20, 0, 0, 98, 1, 0xf7]); assert.equal(M.parse(M.write(3, 0)).op, 2);
  assert.equal(M.parse(M.recall(0, 99)), null); assert.equal(M.parse(a.slice(0, -2).concat(0xf7)), null);
  const map = system.init(); map[5] = 98;
  assert.equal(M.bld(0, map).length, 138); assert.equal(system.fromSyx([M.bld(0, map)])[5], 98);
  assert.equal(system.sendParam(system.params.find((p) => p.key === 'pc5'), 3, map, {}), null, 'one program alone would replace the whole table'); assert.ok(system.sendAll.question && system.sendAll.memory);
  assert.match(dep5.describe(M.write(0, 4)), /into memory 5/); assert.match(dep5.describe(a), /H36 2.1s/);
  assert.deepEqual(dep5.libraryItems([a, M.write(2, 4), a, M.bld(0, map)]).map((x) => x.label), ['Memory 5', 'Program changes', 'Current setting']);
});

test('DEP-5: a table of program changes saved in the app', async () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), box = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } } });
  try {
    const act = (label) => system.actions.find((a) => a.label === label).run, mine = system.init(); mine[3] = 77; mine[128] = 0;
    await assert.rejects(act('Open table…')({}), /no saved table/);
    await act('Save table…')({ data: mine, form: async () => ({ name: ' Stage ' }) }); await act('Save table…')({ data: system.init(), form: async () => null });
    assert.deepEqual(Object.keys(D.savedTables()), ['Stage']);
    let got; await act('Open table…')({ form: async (_t, [f]) => { assert.equal(f.options[0].label, 'Stage'); return { n: '0' }; }, setData: (d) => { got = d; } }); assert.deepEqual(got, mine);
    box.set([...box.keys()][0], '{"Bad":[1,2]}'); assert.deepEqual(D.savedTables(), {});
  } finally { if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage; }
});

test('DEP-5: the translator', () => {
  for (let i = 0; i < 29; i++) assert.deepEqual(effect.fromCommon(effect.toCommon(D.preset(i)), null).data, D.preset(i), `preset ${i + 1}`);
  const from = (effects) => effect.fromCommon({ model: 1, kind: 'effect', effects }, null), hall = from({ reverb: { type: 'LARGE HALL', seconds: 2.4, preDelayMs: 200, level: 0.5 }, eq: { bands: [{ hz: 8000, gain: -3 }, { hz: 100, gain: 4 }] }, phaser: {} });
  assert.deepEqual(['alg', 'sel', 'time', 'pre', 'level', 'low', 'high'].map((k) => label(k, hall.data)), ['2 Reverb', 'H36', '2.4', '199', '50', '+4', '-3']); assert.ok(hall.report.dropped.some((x) => /phaser/.test(x)));
  const delay = from({ delay: { type: 'PING PONG', time: 0.25, feedback: 0.4 }, chorus: { rate: 0.1, depth: 0.2 } }).data;
  assert.deepEqual(['alg', 'dOut', 'dTime', 'dFb', 'rate'].map((k) => label(k, delay)), ['10 Chorus and delay in parallel', '3 Panning', '498 ms', '40.1', '1.0']);
  assert.equal(label('nTime', from({ reverb: { type: 'REVERSE GATE', seconds: 0.5, gateMs: 300 } }).data), '-0.5');
});

test('DEP-5: the demo unit takes the messages and answers nothing', () => {
  const sim = dep5.simulate(), st = sim.state, send = (m) => { for (const x of typeof m[0] === 'number' ? [m] : m) assert.deepEqual(sim.handle(Uint8Array.from(x)), []); }, d = D.preset(7);
  send(effect.slots.store(0, 20, { channel: 0 }, d)); assert.deepEqual(st.memories[20], d);
  send(effect.slots.recall(0, 3, { channel: 0 })); assert.deepEqual(st.current, st.memories[3]);
  const map = system.init(); map[7] = 20; map[128] = 0; send(system.sendAll.build(map, { channel: 0 })); send([0xc5, 7]); assert.deepEqual(st.current, st.memories[3], 'OMNI off: another channel');
  send([0xc0, 7]); assert.deepEqual(st.current, d);
  send(effect.sendAll.build(D.preset(1), { channel: 4 })); assert.deepEqual(st.current, d, 'another channel');
});

const file = firmware('Roland/Roland - DEP-5 - ROM -  V1.6.zip');
test('DEP-5: the 29 settings from the firmware', { skip: !file && NO_FIRMWARE }, async () => {
  assert.deepEqual(Array.from(await D.firmware.read(file)), Array.from(D.firmware.tables()));
  assert.ok(effect.actions.some((a) => a.label === 'Load from firmware…')); for (let i = 0; i < 29; i++) assert.notDeepEqual(effect.init(), D.preset(i));
});
