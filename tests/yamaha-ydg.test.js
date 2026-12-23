// Yamaha YDG2030 / YDP2006 (V1.1): the editors' messages, modes, linked channels, tables, demo-mode model, translator, pacing.
// The OS run in an emulator checks the same against the units themselves: tests/yamaha-ydg-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import ydg, { _test as G } from '../js/devices/defs/yamaha-ydg2030.js';
import ydp, { _test as Y } from '../js/devices/defs/yamaha-ydp2006.js';
import * as D from '../js/devices/defs/yamaha-ydg.js';
import * as M from '../js/devices/defs/yamaha-ydg-common.js';

const { O, S, hex } = M, U8 = (m) => Uint8Array.from(m);
const ctx = (T, extra = {}) => ({ channel: 0, data: { system: T.system.init(), ...extra }, names: {} });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx(Y)) } : p);
const P = (T, key) => T.effect.params.find((p) => p.key === key);
const fresh = () => [G, Y].forEach((T) => Object.assign(T.unit, { playing: null, bank: null, target: 1, sysRead: false, link: 0 }));
const set = (T, d, key, v) => { const p = P(T, key); writeParam(d, view(p, d), v); const out = T.effect.sendParam(p, readParam(d, p), d, ctx(T)); p.after?.(d, v, ctx(T)); return out; };

test('YDG: dumps, requests, parameter changes', () => {
  const d = D.preset(2), m = M.memoryDump('ydp2006', 3, 7, d), x = M.parse(m);
  assert.deepEqual(m.slice(0, 16), [0xf0, 0x43, 3, 0x7e, 2, 12, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x41, 0x33, 0x32, 0x4d, 7]);
  assert.deepEqual([x.model, x.kind, x.ch, x.m, x.ok, hex(x.data)], ['ydp2006', 'memory', 3, 7, true, hex(d)]);
  m[30] ^= 1; assert.equal(M.parse(m).ok, false);
  assert.deepEqual(M.param('ydg2030', 0, 1, 0x3e, -12, true), [0xf0, 0x43, 0x10, 0x1e, 1, 0x11, 3, 14, 0, 15, 15, 15, 4, 0xf7]);
  assert.deepEqual([ydg.recognise(U8(m)), ydg.isOwn(U8(m)), ydp.isOwn(U8(m))], [false, false, true]);
  assert.equal(M.parse(M.selectBank('ydg2030', 0, 2)).b, 2);
  assert.equal(M.selectBank('ydg2030', 0, 2).length, 21);
});

test('YDG: the panel names the selected filter or band by its number', () => {
  assert.deepEqual([[0x71, 1], [0x72, 4], [0x71, 5], [0x73, 6], [0x71, 7], [0x75, 1], [0x78, 12], [0x7a, 2], [0x7e, 6], [0x74, 3], [0x24, 0]].map(([p, i]) => M.plain(p, i)), [0x28, 0x32, 0x25, 0x36, 0x5f, 7, 0x55, 0x62, 0x52, null, 0x24]);
  const d = D.preset(2), x = M.parse([0xf0, 0x43, 0x10, 0x1e, 2, 0x20, 7, 6, 2, 0, 0, 15, 14, 0xf7]);
  assert.equal(readParam(Y.applyParam(d, x), P(Y, 'leftb1g')), -2, 'a gain below 0 dB comes as one byte');
});

test('YDG: every parameter of every mode reads, shows and writes its values', () => {
  for (const T of [G, Y]) {
    assert.equal(new Set(T.effect.params.map((p) => p.key)).size, T.effect.params.length);
    for (const mode of D.MODES_OF[T.model]) {
      const d = D.preset(mode);
      assert.equal(hex(T.fit(d)), hex(d));
      for (const p of T.effect.params) {
        const v = view(p, d);
        if (v.hidden) continue;
        const x = readParam(d, v), a = paramRange(p), b = paramRange(v);
        assert.ok(b.min >= a.min && b.max <= a.max, p.key);
        if (v.options) assert.ok(v.options.some(([y]) => y === x) && v.options.every(([, t]) => t && !/undefined|NaN/.test(t)), `${mode} ${p.key} ${x}`);
        assert.ok(formatParam(v, x), p.key);
        const was = hex(d); writeParam(d, v, x); assert.equal(hex(d), was, p.key);
      }
    }
  }
  assert.ok(view(P(Y, 'rightdelay'), D.preset(4)).hidden && view(P(Y, 'righthpf'), D.preset(4)).hidden, 'one delay, HPF and LPF in the Mono modes');
  assert.equal(view(P(Y, 'leftdelay'), D.preset(4)).max, 62976);
  const q = (mode, key) => view(P(Y, key), D.preset(mode)).options[0][1];
  assert.deepEqual([q(2, 'leftb0q'), q(2, 'leftb5q'), q(4, 'leftb5q'), q(4, 'rightb0q'), q(4, 'rightb5q')], ['LSH', 'HSH', '.50', '.50', 'HSH']);
});

test('YDG: texts', () => {
  assert.deepEqual([0, 1, 441, 31488].map((v) => D.delayText(v)), ['0.000 ms', '0.023 ms', '10.000 ms', '714.014 ms']);
  assert.deepEqual([D.delayText(441, 1), D.delayText(44, 1), D.delayText(441, 2), D.delayText(3, 2)], ['3 m 400 mm', '339.2 mm', '11 ft 1.8 in', '0.91 in']);
  assert.deepEqual(['10', '10 ms', '3.4 m', '1 s', 'x'].map(D.parseDelay), [441, 441, 441, 44100, null]);
  assert.deepEqual([D.attText(0), D.attText(1), D.attText(141), D.freqText(137), D.gainText(-3)], ['∞', '50 dB', '0.0 dB', '1.00 kHz', '-1.5 dB']);
});

test('YDG: a new mode keeps what fits; its changes wait for Send', () => {
  fresh();
  const d = D.preset(0); G.unit.playing = 0;
  assert.equal(M.parse(set(G, d, 'leftg3', 24)[0]).v, 24);
  assert.deepEqual(set(G, d, 'mode', 1), []);
  assert.equal(readParam(d, P(G, 'leftg3')), 12);
  assert.deepEqual(set(G, d, 'leftg4', 3), [], 'the unit is still in the other mode');
  assert.match(G.effect.warning({ data: { effect: d } }), /GEQ 12dB mode/);
  const out = G.effect.sendAll.build(d, ctx(G));
  assert.deepEqual([M.parse(out[0]).m, out[1], out[2]], [1, M.selectBank('ydg2030', 0, 1), [0xc0, 0]]);
  assert.equal(M.parse(set(G, d, 'leftg4', 5)[0]).mode, 1);
  fresh();
});

test('YDG: both channels at once, BYPASS, copy', () => {
  fresh(); G.unit.link = 1;
  const d = D.preset(0), x = M.parse(set(G, d, 'rightg9', -7)[0]);
  assert.deepEqual([x.both, x.p, readParam(d, P(G, 'leftg9'))], [true, 0x37 + 16, -7]);
  G.unit.link = 0;
  const y = M.parse(set(G, d, 'bypass', 1)[0]);
  assert.deepEqual([y.p, y.v, d[O.mode]], [0x6e, 0x80, 0x80]);
  set(G, d, 'leftn1on', 1);
  let got; G.effect.actions[0].run({ data: d, setData: (z) => { got = z; } });
  assert.equal(hex(got.subarray(O.left, O.right)), hex(got.subarray(O.right, O.mode)));
  Y.unit.link = 1; assert.equal(M.parse(set(Y, D.preset(4), 'leftb0g', 3)[0]).both, false, 'the Mono modes have no other channel'); fresh();
});

test('YDG: settings go out only once read, never with SOFTWARE PROTECT ON', () => {
  fresh();
  const s = Y.system.init(), p = Y.system.params.find((q) => q.key === 'emphasis');
  assert.deepEqual(Y.system.sendParam(p, 1, s, ctx(Y)), []);
  s[S.protect] = 1; Y.unit.sysRead = true;
  assert.equal(M.parse(Y.system.sendParam(p, 1, s, ctx(Y))[0]).data[S.protect - S.channel], 0);
  s[S.protect] = 0;
  assert.equal(hex(Y.system.fromSyx(Y.system.sendAll.build(s, ctx(Y)).map(U8))), hex(s));
  assert.deepEqual([G, Y].map((T) => T.sysParams.some((q) => q.key === 'input')), [false, true]);
  fresh();
});

test('YDG: the curve: peaks reach their gain, shelves settle at it, notches go down, LPF falls 24 dB an octave', () => {
  const d = D.preset(2), at = (hz) => D.responseOf(d, 0, [hz])[0], near = (a, b, e = 0.3) => assert.ok(Math.abs(a - b) < e, `${a} ${b}`);
  set(Y, d, 'leftb2f', 137); set(Y, d, 'leftb2g', 24); near(at(1000), 12, 0.05); set(Y, d, 'leftb2g', 0);
  set(Y, d, 'leftb0q', 13); set(Y, d, 'leftb0g', -10); near(at(1), -5); near(at(5000), 0); set(Y, d, 'leftb0g', 0);
  set(Y, d, 'leftn1f', 137); set(Y, d, 'leftn1on', 1); assert.ok(at(1000) < -40); set(Y, d, 'leftn1on', 0);
  set(Y, d, 'leftlpf', 137); set(Y, d, 'leftlpfon', 1); near(at(1000), -3, 0.1); near(at(8000) - at(4000), -24);
  const g = D.preset(0); set(G, g, 'leftg16', 24); near(D.responseOf(g, 0, [1000])[0], 12, 0.05);
});

test('YDG: the demo model acts as the OS', () => {
  const sim = ydp.simulate(), one = (m) => sim.handle(U8(m)), d = D.setTitle(D.preset(3), 'Hall');
  one(M.memoryDump('ydp2006', 0, 12, d));
  assert.equal(sim.state.playing, 1);
  one([0xc0, 11]); assert.equal(hex(sim.state.buffer), hex(d));
  one(M.param('ydp2006', 0, 2, 8, 5)); assert.equal(hex(sim.state.buffer), hex(d), 'another mode: refused');
  one(M.param('ydp2006', 0, 3, 8, 20)); assert.equal(hex(sim.state.buffer), hex(d), 'out of range: refused');
  one(M.param('ydp2006', 0, 3, 8, 5)); assert.equal(D.get(sim.state.buffer, 8), 5);
  assert.deepEqual(one(M.request('ydg2030', 0, 'M', 1)), [], 'the other unit\'s request');
  sim.state.system[S.channel] = 17; assert.deepEqual(one(M.request('ydp2006', 0, 'M', 1)), [], 'channel OFF');
});

test('YDG: translator: exact within a unit, by the curve between them', () => {
  const p = D.preset(2); set(Y, p, 'leftb1g', 12); set(Y, p, 'rightb4g', -16); set(Y, p, 'leftn1on', 1); set(Y, p, 'leftlpfon', 1); D.setTitle(p, 'Room');
  assert.equal(hex(Y.fromCommon(Y.toCommon(p), Y.effect.init()).data), hex(p));
  const { data: g, report } = G.fromCommon(Y.toCommon(p), D.preset(0));
  assert.equal(D.nameOf(g), 'Room');
  assert.equal(readParam(g, P(G, 'leftn0on')), 1); assert.equal(readParam(g, P(G, 'leftlpfon')), 1); assert.equal(readParam(g, P(G, 'rightlpfon')), 0);
  // the channels' EQ alone, away from the notch and the LPF
  const hz = [40, 63, 125, 160, 250]; const a = D.responseOf(p, 0, hz), b = D.responseOf(g, 0, hz);
  assert.ok(a.every((x, i) => Math.abs(x - b[i]) < 1.5), `${a.map((x) => x.toFixed(1))} / ${b.map((x) => x.toFixed(1))}`);
  assert.ok(report);
  const back = Y.fromCommon(G.toCommon(g), D.preset(3)).data;
  assert.equal(hex(Y.fit(back)), hex(back));
  const other = Y.fromCommon({ kind: 'effect', name: 'Other', effects: { eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }, { kind: 'peak', hz: 1000, gain: -6, q: 2 }] }, reverb: {} } }, D.preset(2)).data;
  assert.deepEqual([readParam(other, P(Y, 'leftb0q')), readParam(other, P(Y, 'leftb0g')), readParam(other, P(Y, 'leftb1g'))], [13, 8, -12]);
  assert.equal(hex(G.fromCommon({ name: '', effects: {} }, D.preset(1)).data), hex(D.preset(1)));
});

test('YDG: pacing, library items, complete dump, descriptions, Set on the unit first', () => {
  const dump = M.memoryDump('ydg2030', 0, 4, D.preset(1));
  assert.ok(ydg.gapAfter(U8(dump)) >= dump.length * 0.32 + 40 && ydg.gapAfter(U8([0xc0, 1])) >= 200);
  assert.deepEqual(ydg.libraryItems([dump, M.bankDump('ydg2030', 0, 2, G.system.init()), M.settingsDump('ydg2030', 0, G.system.init())].map(U8)).map((x) => x.object), ['effect', 'system', 'system']);
  assert.equal(ydg.fullDump.length, 45);
  assert.ok(ydg.fullDump.every((s) => s.entry && s.seconds > 0));
  assert.match(ydg.describe(U8(dump)), /YDG2030 memory 4: GEQ {2}6dB mode/);
  assert.equal(ydp.describe(U8(M.param('ydp2006', 0, 2, 0x5f, 137))), 'YDP2006 Right NOT1 F = 1.00 kHz');
  assert.deepEqual([ydg, ydp].map((d) => [d.keyboard, d.identity, d.deviceId]), [[false, false, false], [false, false, false]]);
});
