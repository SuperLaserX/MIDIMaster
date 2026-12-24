// Roland SRV-2000 (v1.5): the editor's messages, texts, memory format, translator and demo-mode model. The firmware run
// in an emulator checks the same against the unit itself: tests/roland-srv2000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import srv, * as S from '../js/devices/defs/roland-srv2000.js';
import * as M from '../js/devices/defs/roland-srv2000-common.js';

const effect = srv.objects.find((o) => o.key === 'effect');
const system = srv.objects.find((o) => o.key === 'system');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const P = (key) => effect.params.find((p) => p.key === key);
const label = (key, d) => { const p = view(P(key), d); return formatParam(p, readParam(d, p)); };
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');

test('SRV-2000: display texts from the firmware', () => {
  assert.deepEqual(S.TEXTS.sel.texts, ['R0.3', 'R1.0', 'R7.0', 'R15', 'R22', 'R26', 'R32', 'R37', 'H15', 'H22', 'H26', 'H32', 'H37', 'P-B', 'P-A']);
  assert.deepEqual([S.text('rt', -9), S.text('rt', 1), S.text('rt', 99), S.text('rt', 100), S.text('rt', 105), S.text('rt', 990)], ['-.9', '0.1', '9.9', '10', '10', '99']);
  assert.equal(S.rtText(105), '10 (10.5 inside)');
  assert.deepEqual([S.text('boost', -24), S.text('boost', -9), S.text('boost', 0), S.text('boost', 12)], ['-24', '-9', '0', '+12']);
  assert.deepEqual([S.text('hiF', 40), S.text('hiF', 127), S.text('midF', 0), S.text('lowF', 0), S.text('lowF', 29)], ['0.80', '9.99', '0.25', '0.04', '1.00']);
  assert.deepEqual([S.text('q', 2), S.text('q', 90), S.text('hf', 5), S.text('hf', 100), S.text('gate', 450)], ['0.2', '9.0', '0.05', '1.00', '450']);
  assert.deepEqual(S.RT_LIMITS[0], [1, 5], 'R0.3: 0.1-0.5 s');
  assert.deepEqual(S.RT_LIMITS[14], [5, 990], 'P-A: 0.5-99 s');
  assert.equal(S.TEXTS.pd.texts.length, 128, 'PRE DELAY: what a data byte carries');
});

test('SRV-2000: the 16 LOAD PRESET settings, as the manual\'s example settings', () => {
  const d = S.preset(0);
  assert.equal(S.PRESET_NAMES[0], 'VOCAL I');
  assert.equal(label('mode', d), 'Reverb');
  const nl = S.preset(15);
  assert.equal(label('mode', nl), 'Non linear');
  assert.equal(label('rPd', nl), '160 (sent as 127)', 'the Reverb half keeps 160 ms, which a message cannot carry');
  for (let i = 0; i < 16; i++) assert.equal(hex(M.fromMemory(M.toMemory(S.preset(i)))), hex(S.preset(i)));
});

test('SRV-2000: messages as the firmware parses them', () => {
  const d = S.preset(0); M.setValue(d, 'rRt', 30); M.setValue(d, 'rHiB', -6);
  const a1 = M.apr1(2, d);
  assert.equal(a1.length, 30);
  assert.deepEqual(a1.slice(0, 7), [0xf0, 0x41, 0x35, 2, 0x51, 0x20, 1]);
  assert.deepEqual(a1.slice(9, 13), [14, 1, 0, 0], 'REV TIME 30 in nibbles, low first');
  assert.equal(a1[18], 0x7a, 'HI -6 as 7 bits');
  const inverse = S.preset(15); M.setValue(inverse, 'nRt', -9);
  const a2 = M.apr2(0, inverse);
  assert.equal(a2.length, 27);
  assert.deepEqual(a2.slice(9, 13), [7, 15, 15, 15], 'REV TIME -0.9 as a 16-bit nibble word');
  assert.deepEqual(M.parse(a2).values.nRt, -9);
  assert.deepEqual(M.pgr(0, 31, 2), [0xf0, 0x41, 0x34, 0, 0x51, 0x20, 0, 0, 31, 2, 0xf7]);
  const map = system.init();
  const bld = M.bld(0, map.slice(0, 128));
  assert.equal(bld.length - 2, 0x88, 'the longest BLD the unit takes');
  assert.ok(M.parse(bld).safe);
  assert.equal(M.parse(M.bld(0, [1, 2], 127)).map.length, 1, 'never past program 127 (memory 1 follows the map)');
  assert.equal(M.apr1(0, S.preset(15))[8], 127, 'PRE DELAY above 127 ms goes as 127');
  for (let i = 0; i < 16; i++) {
    const x = S.preset(i);
    const back = S.fromMessages(M.both(0, x));
    const want = Uint8Array.from(x);
    if (M.value(want, 'rPd') > 127) M.setValue(want, 'rPd', 127);
    assert.equal(hex(back), hex(want), `preset ${i + 1} through its messages`);
  }
  assert.match(srv.describe(M.recall(0, 4)), /recall memory 5/);
  assert.match(srv.describe(M.omni(0, true)), /OMNI ON/);
});

test('SRV-2000: REV TIME follows REV SEL, Room simulate sets the Reverb values', () => {
  const d = S.preset(0);
  writeParam(d, view(P('rRt'), d), 990);
  writeParam(d, P('rSel'), 1);
  P('rSel').after(d);
  assert.equal(M.value(d, 'rRt'), 5, 'R0.3 keeps at most 0.5 s');
  assert.deepEqual(view(P('rRt'), d).options.map(([v]) => v), [1, 2, 3, 4, 5]);
  writeParam(d, P('room'), 1);
  P('room').after(d);
  for (const [k, v] of Object.entries(S.ROOM[0])) assert.equal(M.value(d, k), v, k);
  assert.ok(view(P('rHf'), d).readOnly && view(P('rRt'), d).readOnly && !view(P('rSel'), d).readOnly && !view(P('rOut'), d).readOnly);
  // sent per mode: Reverb values in APR 01, Non linear in APR 02, the mode in its own mode's APR
  assert.equal(effect.sendParam(P('rOut'), 1, d, {})[6], 1);
  assert.equal(effect.sendParam(P('nOut'), 1, d, {})[6], 2);
  writeParam(d, P('mode'), 1);
  assert.equal(effect.sendParam(P('mode'), 1, d, {})[6], 2);
});

test('SRV-2000: every value is one of its options, every option has the display\'s text', () => {
  for (let i = 0; i < 16; i++) {
    const d = S.preset(i);
    for (const p0 of effect.params) {
      const p = view(p0, d);
      const v = readParam(d, p);
      assert.ok(p.options.some(([x]) => x === v), `preset ${i + 1} ${p.key} ${v}`);
    }
  }
  for (const p of effect.params) for (const [, t] of p.options) assert.ok(t && !/undefined|NaN/.test(t), `${p.key} "${t}"`);
  assert.equal(system.params.length, 129);
  assert.deepEqual(system.params.find((p) => p.key === 'pc5').options[0], [0, '1']);
});

test('SRV-2000: translator exact within the family, approximate from others', () => {
  const d = S.preset(9); M.setValue(d, 'rSel', 15); M.setValue(d, 'rRt', 30);
  const c = effect.toCommon(d);
  assert.equal(c.effects.reverb.type, 'P-A');
  assert.equal(c.effects.reverb.seconds, 3);
  assert.equal(c.effects.eq.bands.length, 3);
  assert.equal(hex(effect.fromCommon(c, null).data), hex(d));
  const other = effect.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { type: 'LARGE HALL', seconds: 2.4, preDelayMs: 200, level: 0.5 }, eq: { bands: [{ hz: 8000, gain: -3 }, { hz: 100, gain: 4 }] }, delay: { time: 0.3 } } }, null);
  const x = other.data;
  assert.equal(S.selText(M.value(x, 'rSel')), 'H37');
  assert.equal(M.value(x, 'rRt'), 24);
  assert.equal(M.value(x, 'rPd'), 127);
  assert.equal(M.value(x, 'rHiB'), -3);
  assert.equal(M.value(x, 'rLowB'), 4);
  assert.ok(other.report.dropped.some((r) => /delay/.test(r)));
  const gate = effect.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { type: 'REVERSE GATE', seconds: 0.5, gateMs: 300 } } }, null).data;
  assert.equal(M.value(gate, 'nRt'), -5);
  assert.equal(M.value(gate, 'nGate'), 300);
  assert.equal(gate[0] & 1, 1);
});

test('SRV-2000: the demo model takes the editor\'s messages, answers nothing', () => {
  const sim = srv.simulate();
  const send = (m) => { for (const x of (typeof m[0] === 'number' ? [m] : m)) assert.deepEqual(sim.handle(Uint8Array.from(x)), []); };
  send(effect.slots.store(0, 20, { channel: 0 }, S.preset(12)));
  assert.equal(hex(sim.state.memories[20]), hex(S.preset(12)));
  send(effect.slots.recall(0, 3, { channel: 0 }));
  assert.equal(hex(sim.state.current), hex(sim.state.memories[3]));
  send(system.sendParam(system.params.find((p) => p.key === 'pc7'), 20, null, { channel: 0 }));
  send([0xc0, 7]);
  assert.equal(hex(sim.state.current), hex(S.preset(12)));
  send(effect.sendAll.build(S.preset(5), { channel: 4 }));
  assert.equal(hex(sim.state.current), hex(S.preset(12)), 'another channel: ignored');
  assert.deepEqual(srv.link({ output: 'x' }).can, ['sysex', 'cc', 'pc']);
});

const file = firmware('Roland/Roland SRV-2000 - Version 1.5.zip'), old = firmware('Roland/Roland SRV-2000 - Version 1.2.zip');
test('SRV-2000: the 16 settings from the firmware, from the one chip or the two', { skip: !(file && old) && NO_FIRMWARE }, async () => {
  const t = await S.firmware.read(file); assert.equal(hex(S.firmware.needed(t)), hex(S.firmware.tables())); assert.equal(hex(await S.firmware.read(old)), hex(t));
  assert.ok(effect.actions.some((a) => a.label === 'Load from firmware…'));
  for (let i = 0; i < 16; i++) assert.notEqual(hex(effect.init()), hex(S.preset(i)), 'a new setting is no preset');
});
