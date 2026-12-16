// Korg modwave over MIDI (js/devices/defs/korg-modwave-midi.js): the messages as the OS 2.2.1 receivers take them
// (re/korg/modwave/midi/receivers.md), identity, MIDI-CI through the demo unit, the Set List slot list, the probes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/devices/defs/korg-modwave-midi.js';
import * as CI from '../js/devices/defs/korg-opsix-ci.js';
import { readParam } from '../js/core/model/memmap.js';

const { AT } = M;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ident = (fam, model, gch = 0) => [0xf0, 0x7e, gch, 0x06, 0x02, 0x42, ...fam, ...model, 0x02, 0x02, 0x01, 0x00, 0xf7];
const rd14 = (d, at) => (d[at] << 8) | d[at + 1];
const rdS16 = (d, at) => { const v = rd14(d, at); return v >= 0x8000 ? v - 0x10000 : v; };

/** A device state over the demo unit: MIDI-CI requests answered by simulate(), the rest delivered as the client would. */
function rig({ gch = 0, model = 1, port = 'modwave', channel = 5 } = {}) {
  const sim = M.simulate({ gch, model });
  const sent = [];
  const on = { unsolicited: new Set(), midi: new Set(), destroyed: new Set() };
  const names = new Map();
  const deliver = (replies) => { for (const r of replies) for (const fn of [...on.unsolicited]) fn({ raw: r }, r); };
  const transport = { output: { name: port }, on: (t, fn) => { on[t].add(fn); return () => on[t].delete(fn); } };
  const g = {
    objectData: {}, transport, ctx: { channel }, emitted: [],
    get link() { return M.link({ output: transport.output.name }); },
    client: {
      async request(bytes, { collect, match } = {}) {
        const b = Array.from(bytes);
        sent.push(b);
        const replies = sim.handle(b);
        if (collect) {
          const mine = replies.filter((r) => collect(null, r));
          deliver(replies.filter((r) => !mine.includes(r)));
          if (!mine.length) throw new Error('No reply from the modwave within 6000 ms');
          return { messages: mine.map((raw) => ({ raw })) };
        }
        if (match) {
          const r = replies.find((x) => match(null, x));
          if (!r) throw new Error('No reply from the modwave within 2500 ms');
          return { name: 'UNIVERSAL', raw: r };
        }
        deliver(replies);
        return { sent: true };
      },
      async send(bytes) { const b = Array.from(bytes); sent.push(b); deliver(sim.handle(b)); return { sent: true }; },
      sendNow(bytes) { const b = Array.from(bytes); sent.push(b); deliver(sim.handle(b)); },
      on(t, fn) { on[t].add(fn); },
      off(t, fn) { on[t].delete(fn); },
    },
    on(t, fn) { on[t].add(fn); },
    setSlotName(k, bank, i, name) { names.set(`${k}:${bank}:${i}`, name); },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); },
    emit(ev, k) { this.emitted.push([ev, k]); },
  };
  const api = { g, get ctx() { return g.ctx; }, send: (out) => { for (const m of (Array.isArray(out[0]) ? out : [out])) g.client.sendNow(m); } };
  const destroy = () => { for (const fn of [...on.destroyed]) fn(); };
  return { sim, g, api, sent, on, names, deliver, destroy };
}

// ------------------------------------------------------------------ identity
test('modwave identity: the three models of family 65 01, OS 2.2.1; other Korg families are not the modwave', () => {
  assert.deepEqual(M.identityRequest(), [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.deepEqual(M.identityRequest(3), [0xf0, 0x7e, 0x03, 0x06, 0x01, 0xf7]);
  const cases = [[[0x01, 0x00], 'original', 'modwave'], [[0x1d, 0x00], 'mk2', 'modwave mkII'], [[0x14, 0x00], 'module', 'modwave module']];
  for (const [code, key, label] of cases) {
    const i = M.parseIdentity(ident(M.FAMILY, code, 2));
    assert.equal(i.model, key);
    assert.equal(i.label, label);
    assert.equal(i.channel, 2);
    assert.equal(i.os, '2.2.1');
    assert.equal(M.describeIdentity(ident(M.FAMILY, code)), `${label} (OS 2.2.1)`);
    assert.ok(M.isOwn(ident(M.FAMILY, code)));
  }
  assert.equal(M.parseIdentity(ident([0x65, 0x01], [0x7a, 0x00])).label, 'modwave (model 7A 00)', 'an unknown model still names the family');
  assert.equal(M.parseIdentity(ident([0x60, 0x01], [0x01, 0x00])), null, 'another family');
  assert.equal(M.parseIdentity([0xf0, 0x7e, 0, 0x06, 0x02, 0x43, 0x65, 0x01, 1, 0, 2, 2, 1, 0, 0xf7]), null, 'not Korg');
  assert.equal(M.parseIdentity(ident(M.FAMILY, [1, 0]).slice(0, 12)), null, 'too short');
  assert.deepEqual(M.IDENTITY, { family: [0x65, 0x01] });
  assert.ok(M.isRequest(M.identityRequest()));
  assert.ok(M.isRequest(CI.discovery(1)));
  assert.ok(M.isRequest(CI.peGetMessage(1, 2, 3, { resource: 'ChannelList' })));
  assert.ok(!M.isRequest(ident(M.FAMILY, [1, 0])));
  assert.ok(!M.isRequest([0xb0, 24, 64]));
});

test('modwave demo unit: identity only for exactly 6 bytes to 7F or the Global Channel; every message answered with a list', () => {
  const sim = M.simulate({ gch: 4, model: 2 });
  assert.deepEqual(Array.from(sim.handle(M.identityRequest())[0]), ident(M.FAMILY, [0x14, 0x00], 4));
  assert.equal(sim.handle(M.identityRequest(4)).length, 1);
  assert.deepEqual(sim.handle(M.identityRequest(5)), [], 'another channel');
  assert.deepEqual(sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7]), [], '7 bytes');
  assert.deepEqual(sim.handle([0xf0, 0x42, 0x34, 0x64, 0x00, 0, 0, 0, 0, 0, 0x40, 0, 0x40, 0xf7]), [], 'the Kaoss SysEx (the loopback must not answer it)');
  assert.deepEqual(sim.handle([0x94, 60, 100]), []);
});

// ------------------------------------------------------------------ channel messages
test('modwave program change: slots A1-D16 of the current Set List, PC 0-63 on the Global Channel', () => {
  assert.deepEqual(M.programChange(0, 0), [[0xc0, 0]]);
  assert.deepEqual(M.programChange(15, 63), [[0xcf, 63]]);
  assert.deepEqual([0, 15, 16, 31, 32, 48, 63].map(M.slotLabel), ['A1', 'A16', 'B1', 'B16', 'C1', 'D1', 'D16']);
  assert.deepEqual(M.SET_LIST_BANKS, [[0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']]);
});

test('modwave controller scaling: 64 is the middle; the 14-bit Kaoss position 0x2000 is the middle', () => {
  assert.equal(M.posOf7(0), 0);
  assert.equal(M.posOf7(64), 0.5);
  assert.equal(M.posOf7(127), 1);
  assert.equal(M.cc7Of(0.5), 64);
  assert.equal(M.cc7Of(1), 127);
  assert.equal(M.posOf14(0x2000), 0.5);
  assert.equal(M.posOf14(0x3fff), 1);
  assert.equal(M.u14Of(0.5), 0x2000);
  assert.equal(M.u14Of(1), 0x3fff);
  assert.equal(M.u14Of(0), 0);
  for (let v = 0; v < 128; v++) assert.ok(Math.abs(M.cc7Of(M.posOf7(v)) - v) <= 1, `CC ${v}`);
  for (let u = 0; u < 0x4000; u += 37) assert.ok(Math.abs(M.u14Of(M.posOf14(u)) - u) <= 1, `${u}`);
});

test('modwave Kaoss Physics: the five CC assignments and the SysEx, as the modwave sends a touch and a throw', () => {
  assert.deepEqual(M.KAOSS.map((k) => [k.value, k.text]), [[1, '18-20, 105-110'], [2, '18-20, 114-119'], [3, '102-110'], [4, '111-119'], [5, '18-19 + SysEx']]);
  // "18-20, 105-110": X MSB 18, Y MSB 19, touch 20, X LSB 105, Y LSB 106, velocity X 107 / 108, Y 109 / 110
  assert.deepEqual(M.kaossDown(1, 0, 0x2000, 0x2001), [[0xb0, 18, 64], [0xb0, 105, 0], [0xb0, 19, 64], [0xb0, 106, 1], [0xb0, 20, 127]]);
  assert.deepEqual(M.kaossMove(1, 2, 0x3fff, 0, 'x'), [[0xb2, 18, 127], [0xb2, 105, 127]]);
  assert.deepEqual(M.kaossMove(1, 2, 0x3fff, 0, 'y'), [[0xb2, 19, 0], [0xb2, 106, 0]]);
  assert.deepEqual(M.kaossRelease(1, 0, 0, 0x3fff, -1, 100), [
    [0xb0, 18, 0], [0xb0, 105, 0], [0xb0, 19, 127], [0xb0, 106, 127],
    [0xb0, 107, 127], [0xb0, 108, 127], [0xb0, 109, 0], [0xb0, 110, 100], [0xb0, 20, 0]]);
  assert.deepEqual(M.kaossDown(2, 0, 0, 0).map((m) => m[1]), [18, 114, 19, 115, 20]);
  assert.deepEqual(M.kaossRelease(3, 0, 0, 0).map((m) => m[1]), [102, 105, 103, 106, 107, 108, 109, 110, 104]);
  assert.deepEqual(M.kaossRelease(4, 0, 0, 0).map((m) => m[1]), [111, 114, 112, 115, 116, 117, 118, 119, 113]);
  // "18-19 + SysEx": CC 18 / 19 7-bit positions, a throw as F0 42 3g 64 00 ... F7 (velocity + 0x2000)
  assert.deepEqual(M.kaossDown(5, 1, 0x2000, 0x3fff), [[0xb1, 18, 64], [0xb1, 19, 127]]);
  assert.deepEqual(M.kaossRelease(5, 1, 0, 0x3fff, 0, -8192), [[0xf0, 0x42, 0x31, 0x64, 0x00, 0, 0, 0x7f, 0x7f, 0x00, 0x40, 0x00, 0x00, 0xf7]]);
  const sx = M.kaossSysex(9, 0x1234, 0x0567, 300, -300);
  assert.equal(sx.length, 14);
  assert.deepEqual(M.parseKaossSysex(sx), { channel: 9, x: 0x1234, y: 0x0567, vx: 300, vy: -300 });
  assert.equal(M.parseKaossSysex([0xf0, 0x42, 0x22, 0x64, 0x00, 0, 0, 0, 0, 0, 0x40, 0, 0x40, 0xf7]), null);
  assert.equal(M.throwValue(0), 0);
  assert.equal(M.throwValue(100), 0x1fff);
  assert.equal(M.throwValue(-100), -0x2000);
});

test('modwave Mod Knob values: the unit\'s value for each CC, its texts; a shown text gives back the CC', () => {
  // the unit (every CC swept on a bipolar and a unipolar knob): bipolar in 0.5 steps with a sign, unipolar in 0.1
  // steps without one; near posOf7 but rounded its own way
  const bi = [[0, -1000], [1, -985], [4, -940], [5, -920], [63, -15], [64, 0], [65, 15], [67, 50], [84, 320], [96, 510], [124, 955], [126, 985], [127, 1000]];
  const uni = [[0, 0], [1, 7], [6, 46], [11, 86], [63, 492], [64, 500], [65, 508], [73, 571], [81, 635], [109, 857], [126, 993], [127, 1000]];
  for (const [cc, t] of bi) assert.equal(M.knobTenths(cc, true), t, `bipolar CC ${cc}`);
  for (const [cc, t] of uni) assert.equal(M.knobTenths(cc, false), t, `unipolar CC ${cc}`);
  for (let c = 1; c < 128; c++) {
    assert.ok(M.knobTenths(c, true) > M.knobTenths(c - 1, true) && M.knobTenths(c, false) > M.knobTenths(c - 1, false), `CC ${c}: one value per CC`);
    assert.equal(Math.abs(M.knobTenths(c, true) % 5), 0, `bipolar CC ${c}: 0.5 steps`);
  }
  assert.equal(M.knobTenths(200, true), 1000, 'clamped');
  // the unit's texts: "+100.0", "0.0", "-0.2" (bipolar); "63.8", "100.0" (unipolar)
  assert.deepEqual([157, -2, 0, -0, 1000].map(M.tenthsText), ['+15.7', '-0.2', '0.0', '0.0', '+100.0']);
  assert.deepEqual([[1000, true], [0, true], [-1000, true], [-2, true], [1000, false], [638, false], [0, false]].map(([t, b]) => M.knobText(t, b)),
    ['+100.0', '0.0', '-100.0', '-0.2', '100.0', '63.8', '0.0']);
  for (let c = 0; c < 128; c++) {
    assert.equal(M.knobCcFromShown(0, M.knobText(M.knobTenths(c, true), true), true), c, `bipolar CC ${c}`);
    assert.equal(M.knobCcFromShown(0, M.knobText(M.knobTenths(c, false), false), false), c, `unipolar CC ${c}`);
  }
  assert.equal(M.knobCcFromShown(99, 'On', false), 99, 'a text that is no number: the value');
  assert.equal(M.knobCcFromShown(0, '63.8', false), 81, 'a stored value between two CCs: the nearer');
  assert.equal(M.knobCcFromShown(0, '-0.2', true), 64);
});

test('modwave channel messages the unit sends: knobs, slot, scale and the pad follow on the Global Channel', () => {
  const d0 = M.initPanel();
  assert.equal(d0[AT.slot], M.NO_SLOT);
  assert.equal(d0[AT.kaossCc], 1);
  assert.deepEqual(Array.from(d0.slice(AT.knobCc, AT.knobCc + 4)), [24, 25, 26, 27]);
  assert.equal(d0[AT.scaleCc], 9);
  d0[AT.gch] = 2;
  assert.equal(M.applyChannel([0xb3, 24, 100], d0), null, 'another channel');
  assert.equal(M.applyChannel([0xc2, 64], d0), null, 'PC 64 is ignored');
  assert.equal(M.applyChannel([0xc2, 17], d0)[AT.slot], 17);
  assert.equal(M.applyChannel([0xb2, 26, 99], d0)[AT.knob + 2], 99);
  assert.equal(M.applyChannel([0xb2, 9, 70], d0)[AT.scale], 127);
  let d = d0;
  for (const m of M.kaossDown(1, 2, 0x1234, 0x0567)) d = M.applyChannel(m, d) || d;
  assert.equal(rd14(d, AT.kx), 0x1234);
  assert.equal(rd14(d, AT.ky), 0x0567);
  assert.equal(d[AT.touch], 1);
  for (const m of M.kaossRelease(1, 2, 0x1234, 0x0567, -300, 2000)) d = M.applyChannel(m, d) || d;
  assert.equal(d[AT.touch], 0);
  assert.equal(rdS16(d, AT.vx), -300);
  assert.equal(rdS16(d, AT.vy), 2000);
  const s = Uint8Array.from(d0);
  s[AT.kaossCc] = 5;
  const e = M.applyChannel([0xb2, 18, 127], s);
  assert.equal(rd14(e, AT.kx), 0x3fff);
  assert.equal(e[AT.touch], 1);
  // before the Global Channel is known every channel counts
  assert.equal(M.applyChannel([0xc9, 3], M.initPanel())[AT.slot], 3);
});

// ------------------------------------------------------------------ global
test('modwave global: master volume, Master Tune and Transpose as universal SysEx, as the OS sets them', () => {
  const p = (k) => M.GLOBAL_PARAMS.find((x) => x.key === k);
  assert.deepEqual(p('volume').send(16383), [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7]);
  assert.deepEqual(p('volume').send(0), [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x00, 0x00, 0xf7]);
  assert.equal(p('volume').format(16383), '100%');
  // FUN_0068a5f0: Master Tune = trunc((v - 8192) x 100 / 8192), also in single precision
  for (let c = -50; c <= 50; c++) {
    const v = M.tuneValue(c);
    assert.ok(v >= 0 && v <= 16383);
    assert.equal(Math.trunc(((v - 8192) * 100) / 8192), c, `${c} cents`);
    assert.equal(Math.trunc(Math.fround(Math.fround(v - 8192) * 100) / 8192), c, `${c} cents (float)`);
  }
  assert.deepEqual(p('fine').send(50), [0xf0, 0x7f, 0x7f, 0x04, 0x03, 0x00, 0x40, 0xf7]);
  assert.deepEqual(p('fine').send(100), [0xf0, 0x7f, 0x7f, 0x04, 0x03, 0x00, 0x60, 0xf7]);
  // the unit's texts (System Preferences > Master Tune) and the manual's range 427.47 - 452.89 Hz
  assert.equal(p('fine').format(50), '0 cents (440.00 Hz)');
  assert.equal(p('fine').format(51), '+1 cents (440.25 Hz)');
  assert.equal(p('fine').format(0), '-50 cents (427.47 Hz)');
  assert.equal(p('fine').format(100), '+50 cents (452.89 Hz)');
  assert.deepEqual(p('coarse').send(76), [0xf0, 0x7f, 0x7f, 0x04, 0x04, 0x00, 76, 0xf7]);
  assert.deepEqual(p('coarse').send(52), [0xf0, 0x7f, 0x7f, 0x04, 0x04, 0x00, 52, 0xf7]);
  assert.deepEqual([52, 63, 64, 65, 76].map(p('coarse').format), ['-12', '-1', '0', '+1', '+12']);
  const d = M.initGlobal();
  assert.equal(d.length, M.GLOBAL_SIZE);
  assert.deepEqual(M.GLOBAL_PARAMS.map((q) => readParam(d, q)), [16383, 50, 64]);
  const o = M.globalObject();
  assert.equal(o.key, 'global');
  assert.equal(o.params, M.GLOBAL_PARAMS);
  // the demo unit takes them as the OS does
  const sim = M.simulate();
  sim.handle(p('fine').send(43));
  assert.equal(sim.state.tune, -7);
  sim.handle(p('coarse').send(70));
  assert.equal(sim.state.transpose, 6);
  sim.handle([0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x00, 0x20, 0x00, 0xf7]);
  assert.equal(sim.state.volume, 16383, 'master volume of 9 bytes is not taken');
});

// ------------------------------------------------------------------ the MIDI page
test('modwave MIDI page: Mod Knob, Scale Select and slot messages on the Global Channel the unit reported', () => {
  const midi = M.modwaveMidi();
  const p = (k) => midi.params.find((x) => x.key === k);
  const d = M.initPanel();
  assert.deepEqual(p('knob1').send(127, { channel: 5 }, d), [0xb5, 24, 127], 'the editor\'s channel before the unit reports one');
  d[AT.gch] = 2;
  d[AT.knobCc + 3] = 30;
  assert.deepEqual(p('knob4').send(0, { channel: 5 }, d), [0xb2, 30, 0], 'the CC the unit reports');
  assert.deepEqual(p('scale').send(127, {}, d), [0xb2, 9, 127]);
  assert.deepEqual(p('scale').send(0, {}, d), [0xb2, 9, 0]);
  assert.deepEqual(p('slot').send(17, {}, d), [[0xc2, 17]]);
  assert.equal(p('slot').send(M.NO_SLOT, {}, d), null);
  assert.equal(p('kaossCc').send, undefined, 'the assignment is not sent');
  assert.equal(p('scaleCc').send, undefined);
  assert.ok(p('gch').readOnly && p('knobCc1').readOnly);
  // Kaoss X with Touch off: put the ball there and let it go; with Touch on: move
  wrPos(d, 0x3000, 0x2000);
  assert.deepEqual(p('kaossX').send(0x3000, {}, d), [...M.kaossDown(1, 2, 0x3000, 0x2000), ...M.kaossRelease(1, 2, 0x3000, 0x2000)]);
  d[AT.touch] = 1;
  assert.deepEqual(p('kaossY').send(0x2000, {}, d), M.kaossMove(1, 2, 0x3000, 0x2000, 'y'));
  assert.deepEqual(p('kaossTouch').send(1, {}, d), M.kaossDown(1, 2, 0x3000, 0x2000));
  d[AT.vx] = 0xff; d[AT.vx + 1] = 0x00; // -256
  assert.deepEqual(p('kaossTouch').send(0, {}, d), M.kaossRelease(1, 2, 0x3000, 0x2000, -256, 0));
  assert.equal(p('kaossX').format(0x2000), '50.0');
  // the knob texts as the unit shows them until it reports its own (unipolar until X-ParameterList says)
  assert.equal(p('knob1').dynamic(d).format(64), '50.0%');
  assert.equal(p('knob1').dynamic(d).format(81), '63.5%');
  d[AT.bipolar] = 1;
  assert.equal(p('knob1').dynamic(d).format(64), '0.0%');
  assert.equal(p('knob1').dynamic(d).format(0), '-100.0%');
  assert.equal(p('knob1').dynamic(d).format(65), '+1.5%');
  assert.equal(p('knob1').dynamic(d).label, 'Mod Knob 1');
  // every program-like choice is a list
  assert.ok(Array.isArray(p('slot').options) && p('slot').options.length === 64);
});

function wrPos(d, x, y) { d[AT.kx] = x >> 8; d[AT.kx + 1] = x & 0xff; d[AT.ky] = y >> 8; d[AT.ky + 1] = y & 0xff; }

test('modwave Set List slot list: number and name per slot, the current Performance when it is in no slot', () => {
  const midi = M.modwaveMidi();
  const p = midi.params.find((x) => x.key === 'slot');
  assert.deepEqual(p.options.slice(0, 2), [[0, 'A1'], [1, 'A2']]);
  assert.deepEqual(p.options.at(-1), [63, 'D16']);
  const names = new Map([['0:0', 'Cassini  '], ['3:15', 'Last One']]);
  const d = M.initPanel();
  d[AT.slot] = 0;
  const o = p.dynamic(d, { names: { midi: names } }).options;
  assert.equal(o.length, 64);
  assert.deepEqual(o[0], [0, 'A1 Cassini']);
  assert.deepEqual(o[63], [63, 'D16 Last One']);
  assert.deepEqual(o[17], [17, 'B2']);
  d[AT.slot] = M.NO_SLOT;
  assert.deepEqual(p.dynamic(d, { names: {} }).options.at(-1), [M.NO_SLOT, '-1'], 'the unit\'s own text for "no slot"');
  midi.state.title = 'Cassini';
  assert.deepEqual(p.dynamic(d, { names: {} }).options.at(-1), [M.NO_SLOT, 'Cassini']);
  // the slot table: labels, recall, names keyed as the list reads them
  const s = midi.object.slots;
  assert.equal(s.slotLabel(1, 0), 'B1');
  assert.deepEqual(s.recall(3, 15, { channel: 4, data: {} }), [[0xc4, 63]]);
  assert.deepEqual(s.autoNames, [0, 1, 2, 3]);
  assert.deepEqual(midi.object.namesFrom, ['midi']);
  // a definition key other than 'midi' names its own slots
  const other = M.modwaveMidi({ key: 'mw' });
  assert.deepEqual(other.params.find((x) => x.key === 'slot').dynamic(Uint8Array.of(...M.initPanel().fill(0, 5, 6)), { names: { mw: names } }).options[0], [0, 'A1 Cassini']);
});

test('modwave MIDI-CI: the page read from the demo unit (names, texts, CCs, Global Channel, slot)', async () => {
  const r = rig({ gch: 2, model: 1 });
  const midi = M.modwaveMidi();
  const d = await midi.fetchPanel(r.api);
  r.g.objectData.midi = d;
  const disc = r.sent.find((m) => m[4] === 0x70);
  assert.ok(disc, 'Discovery first');
  const size = (m) => m[26] | (m[27] << 7) | (m[28] << 14) | (m[29] << 21);
  assert.equal(size(disc), 0x3fff, 'USB: the large size');
  assert.ok(r.sent.some((m) => m[4] === 0x30), 'PE capabilities');
  const gets = r.sent.filter((m) => m[4] === 0x34).map((m) => CI.parsePeReply(m, [0x34]).header.resource);
  assert.deepEqual(gets, ['X-ParameterList', 'ChannelList', 'X-ProgramEdit']);
  assert.equal(d[AT.gch], 2);
  assert.equal(d[AT.slot], 0);
  assert.deepEqual(Array.from(d.slice(AT.knobCc, AT.knobCc + 4)), [24, 25, 26, 27]);
  assert.deepEqual(Array.from(d.slice(AT.bipolar, AT.bipolar + 4)), [1, 1, 0, 0]);
  assert.deepEqual(midi.state.knobs.map((k) => k.name), ['Balance', 'Envelope', 'Animator', 'Process']);
  assert.equal(midi.state.title, 'Demo A1');
  assert.equal(midi.state.setList, 'Demo Set List');
  assert.match(midi.object.slots.note(), /Set List \("Demo Set List"\)/);
  const k1 = midi.params.find((x) => x.key === 'knob1');
  assert.equal(k1.dynamic(d).label, 'Balance');
  assert.equal(k1.dynamic(d).format(d[AT.knob]), '-0.2%', 'the unit\'s own text');
  assert.equal(midi.params.find((x) => x.key === 'knob4').dynamic(d).format(d[AT.knob + 3]), '63.8%');
  assert.equal(d[AT.knob + 3], 81);
  assert.equal(M.sessionOf(r.g).max, 0x3fff);
  // the unit's Discovery reply and message size: 128 bytes declared, every message at most 125 bytes
  assert.equal(M.sessionOf(r.g).info.maxSysex, 128);
  assert.deepEqual(M.sessionOf(r.g).info.version, [0x15, 0, 2, 0]);
  const s = M.sessionOf(r.g);
  const all = r.sim.handle(CI.peGetMessage(s.me, s.dev, 9, { resource: 'ProgramList' }));
  assert.equal(CI.parsePeReply(all[0]).chunks, all.length);
  assert.ok(all.every((m) => m.length <= 125), 'at most 125 bytes');
  assert.equal(all.slice(0, -1).filter((m) => m.length !== 125).length, 0, 'full messages but the last');
  const past = await M.peGet(r.api, { resource: 'ProgramList', offset: 64, limit: 16 });
  assert.deepEqual([past.header.totalCount, past.body], [64, null], 'past the end: no data');
  // the set list's names, a bank (16) at a time
  const got = [];
  await midi.scanBank(r.api, 3, (i, name) => got.push([i, name]));
  assert.equal(got.length, 16);
  assert.deepEqual(got[0], [0, 'Demo D1']);
  assert.deepEqual(got[15], [15, 'Demo D16']);
  const pl = CI.parsePeReply(r.sent.filter((m) => m[4] === 0x34).at(-1), [0x34]).header;
  assert.deepEqual(pl, { resource: 'ProgramList', offset: 48, limit: 16 });
  // a slot's Edit: program change, then the page again (and the slot's name: the Performance the unit reports)
  const e = await midi.object.slots.fetch(r.api, 1, 4);
  assert.ok(r.sent.some((m) => m[0] === 0xc2 && m[1] === 20));
  assert.equal(e[AT.slot], 20);
  assert.equal(midi.object.slots.name(e), 'Demo B5');
  const me = M.sessionOf(r.g).me;
  await M.endSession(r.g);
  assert.deepEqual(r.sent.at(-1), CI.invalidateMuid(me));
  assert.equal(M.sessionOf(r.g), null);
});

test('modwave MIDI-CI over DIN: 128-byte messages asked for; no Discovery reply says what is needed', async () => {
  const r = rig({ port: 'MIDI (OCTA-CAPTURE)' });
  assert.equal(M.link({ output: 'MIDI (OCTA-CAPTURE)' }).key, 'din');
  assert.equal(M.link({ output: 'modwave' }).key, 'usb');
  assert.equal(M.link({ input: 'modwave MIDI' }).key, 'usb');
  const s = await M.ciSession(r.api);
  assert.equal(s.max, 128);
  const disc = r.sent.find((m) => m[4] === 0x70);
  assert.equal(disc[26] | (disc[27] << 7), 128);
  await M.endSession(r.g);
  const q = rig();
  q.g.client.request = async () => { throw new Error('No reply from the modwave within 2500 ms'); };
  await assert.rejects(M.ciSession(q.api), /did not answer MIDI-CI Discovery/);
});

test('modwave MIDI-CI: a Get with no reply is asked once more in a new session', async () => {
  const r = rig();
  const first = await M.ciSession(r.api);
  const orig = r.g.client.request;
  let drop = 1; // the first Get goes unanswered, as after the modwave took a new MUID
  r.g.client.request = async function (bytes, opts) {
    if (bytes[4] === 0x34 && drop-- > 0) { r.sent.push(Array.from(bytes)); throw new Error('No reply from the modwave within 6000 ms'); }
    return orig.call(this, bytes, opts);
  };
  const got = await M.peGet(r.api, { resource: 'ChannelList' });
  assert.equal(got.body[0].title, 'modwave');
  assert.notEqual(M.sessionOf(r.g).me, first.me);
  assert.deepEqual(r.sent.find((m) => m[4] === 0x7e), CI.invalidateMuid(first.me));
  await assert.rejects(M.peGet(r.api, { resource: 'X-Unknown' }), /refused X-Unknown \(status 404\)/);
  await M.endSession(r.g);
});

test('modwave MIDI-CI: the unit\'s replies (captured) and partial bodies', () => {
  const midi = M.modwaveMidi();
  // the factory Performance "Cassini" on Global Channel 1, as the unit sent it
  const links = [{ resource: 'ProgramList', resId: 'setlist', title: 'Taste of Modwave' }, { resource: 'X-ParameterList' }, { resource: 'X-ProgramEdit' }];
  const d = midi.panelFromPe({
    parameterList: [{ name: 'Balance', controlcc: 24, default: 64 }, { name: 'Envelope', controlcc: 25, default: 64 }, { name: 'Animator', controlcc: 26, default: 0 }, { name: 'Process', controlcc: 27, default: 0 }],
    programEdit: { currentValues: [
      { name: 'Balance', value: 63, displayValue: '-0.2', displayUnit: '%' }, { name: 'Envelope', value: 64, displayValue: '0.0', displayUnit: '%' },
      { name: 'Animator', value: 0, displayValue: '0.0', displayUnit: '%' }, { name: 'Process', value: 81, displayValue: '63.8', displayUnit: '%' }] },
    channelList: [{ title: 'modwave', channel: 1, programTitle: 'Cassini', bankPC: [0, 0, 0], links }],
  });
  assert.equal(d[AT.gch], 0);
  assert.equal(d[AT.slot], 0);
  assert.deepEqual(Array.from(d.slice(AT.knobCc, AT.knobCc + 4)), [24, 25, 26, 27]);
  assert.deepEqual(Array.from(d.slice(AT.bipolar, AT.bipolar + 4)), [1, 1, 0, 0]);
  assert.deepEqual(Array.from(d.slice(AT.knob, AT.knob + 4)), [64, 64, 0, 81]);
  assert.equal(midi.state.title, 'Cassini');
  assert.equal(midi.state.setList, 'Taste of Modwave');
  assert.deepEqual(midi.state.knobs.map((k) => k.text), ['-0.2%', '0.0%', '0.0%', '63.8%']);
  // another channel and MIDI CC Assign
  const f = midi.panelFromPe({ parameterList: [{}, {}, {}, { name: 'Level', controlcc: 31, default: 0 }], channelList: [{ title: 'modwave', channel: 16, programTitle: 'Cassini  ', bankPC: [0, 0, 17] }] }, d);
  assert.equal(f[AT.gch], 15);
  assert.equal(f[AT.slot], 17);
  assert.equal(f[AT.knobCc + 3], 31);
  assert.equal(midi.state.knobs[3].name, 'Level');
  // a Performance that no slot of the Set List holds: no bankPC, no slot
  const e = midi.panelFromPe({ channelList: [{ title: 'modwave', channel: 1, programTitle: 'Init Performance', links }] }, d);
  assert.equal(e[AT.slot], M.NO_SLOT);
  assert.equal(e[AT.gch], 0);
  assert.equal(midi.state.title, 'Init Performance');
  assert.equal(M.slotOfBankPC([0, 0, 64]), M.NO_SLOT);
  assert.equal(M.slotOfBankPC([0, 1, 3]), M.NO_SLOT);
  assert.equal(M.slotOfBankPC([0, 0, 63]), 63);
  assert.deepEqual(M.patchEntries({ '/currentValues/2/displayValue': '+1.0', '/3/controlcc': 30, '/x/name': 'no', other: 1 }), [[2, 'displayValue', '+1.0'], [3, 'controlcc', 30]]);
  assert.deepEqual(M.patchEntries([1, 2]), []);
  assert.deepEqual(M.SUBSCRIBE_IDS, { chlst: 'ChannelList', pglst: 'ProgramList', modcc: 'X-ParameterList', param: 'X-ProgramEdit' });
});

test('modwave MIDI-CI follow: subscriptions, partials, notifies, the unit\'s own CCs and program changes', async () => {
  const r = rig({ gch: 1 });
  const midi = M.modwaveMidi();
  r.g.objectData.midi = await midi.fetchPanel(r.api);
  assert.equal(midi.connectTask.run, midi.follow);
  assert.deepEqual(midi.connectTask.needs, ['sysex', 'reply']);
  await midi.follow(r.api);
  const subs = r.sent.filter((m) => m[4] === 0x38).map((m) => CI.parseSubscription(m).header);
  assert.deepEqual(subs, ['ChannelList', 'X-ParameterList', 'X-ProgramEdit', 'ProgramList'].map((resource) => ({ command: 'start', resource })));
  assert.deepEqual([...r.sim.state.subs.keys()].sort(), ['chlst', 'modcc', 'param', 'pglst']);
  await midi.follow(r.api);
  assert.equal(r.sent.filter((m) => m[4] === 0x38).length, 4, 'once per session');
  // the editor turns knob 1: the unit's two partials (text, then value) bring its text
  const answered = r.sent.filter((m) => m[4] === 0x39).length;
  r.g.client.sendNow([0xb1, 24, 127]);
  const d = r.g.objectData.midi;
  assert.equal(d[AT.knob], 127);
  assert.equal(midi.state.knobs[0].text, '+100.0%');
  assert.equal(r.sent.filter((m) => m[4] === 0x39).length - answered, 2, 'each subscription message answered');
  r.g.client.sendNow([0xb1, 24, 65]);
  assert.equal(r.g.objectData.midi[AT.knob], 65, 'the value partial (64) does not override the CC the text gives');
  assert.equal(midi.state.knobs[0].text, '+1.5%');
  // the knob's Type changed on the unit (no X-ParameterList notification): its unsigned text says unipolar
  r.sim.state.knobs[0].bipolar = false;
  r.g.client.sendNow([0xb1, 24, 100]);
  assert.equal(r.g.objectData.midi[AT.bipolar], 0);
  assert.equal(r.g.objectData.midi[AT.knob], 100);
  assert.equal(midi.state.knobs[0].text, '78.6%');
  await wait(250);
  assert.equal(r.g.objectData.midi[AT.bipolar], 0, 'read again: X-ParameterList default 0');
  r.sim.state.knobs[0].bipolar = true;
  r.g.client.sendNow([0xb1, 24, 127]);
  assert.equal(r.g.objectData.midi[AT.bipolar], 1, 'a signed text: bipolar');
  await wait(250);
  // the unit's own knob and pad (channel messages)
  for (const fn of r.on.midi) fn(Uint8Array.of(0xb1, 25, 0));
  assert.equal(r.g.objectData.midi[AT.knob + 1], 0);
  for (const fn of r.on.midi) fn(Uint8Array.of(0xb0, 25, 99));
  assert.equal(r.g.objectData.midi[AT.knob + 1], 0, 'another channel');
  r.deliver([M.kaossSysex(1, 0x100, 0x3f00, 5, 5)]);
  assert.equal(rd14(r.g.objectData.midi, AT.kx), 0x100);
  // a slot picked on the unit: ChannelList / X-ParameterList / X-ProgramEdit notify, the page is read again
  const n0 = r.sent.filter((m) => m[4] === 0x39).length;
  r.g.client.sendNow([0xc1, 5]);
  assert.equal(r.sent.filter((m) => m[4] === 0x39).length - n0, 3, 'notify chlst, modcc, param');
  await wait(250);
  assert.equal(r.g.objectData.midi[AT.slot], 5);
  assert.equal(midi.state.title, 'Demo A6');
  r.g.client.sendNow([0xc1, 5]);
  assert.equal(r.sent.filter((m) => m[4] === 0x39).length - n0, 3, 'the slot in use: nothing');
  // the set list changed: its names read again
  r.sim.state.names[0] = 'Renamed';
  const s = M.sessionOf(r.g);
  const notify = [0xf0, 0x7e, 0x7f, 0x0d, 0x38, CI.CI_VERSION, ...CI.muidBytes(s.dev), ...CI.muidBytes(s.me), 9, ...u14len('{"command":"notify","subscribeId":"pglst"}'), 1, 0, 1, 0, 0, 0, 0xf7];
  r.deliver([notify]);
  await wait(1200);
  assert.equal(r.names.get('midi:0:0'), 'Renamed');
  assert.equal(r.names.get('midi:3:15'), 'Demo D16');
  assert.ok(r.g.emitted.some(([ev, k]) => ev === 'object' && k === 'midi'), 'the page repainted');
  // closing the editor ends the session (the unit drops the subscriptions)
  r.destroy();
  await wait(5);
  assert.deepEqual([...r.sim.state.subs.keys()], []);
  assert.equal(r.on.unsolicited.size, 0);
  assert.equal(r.on.midi.size, 0);
});

function u14len(json) {
  const b = Array.from(new TextEncoder().encode(json));
  return [b.length & 0x7f, b.length >> 7, ...b];
}

// ------------------------------------------------------------------ monitor, connection
test('modwave describe: identity, MIDI-CI, universal SysEx and the Kaoss throw in words', () => {
  assert.equal(M.describe(ident(M.FAMILY, [0x1d, 0x00], 2)), 'Identity reply: modwave mkII, OS 2.2.1, Global Channel 3');
  assert.equal(M.describe(M.identityRequest()), 'Identity request');
  assert.match(M.describe(CI.peGetMessage(1, 2, 3, { resource: 'X-ProgramEdit' })), /^MIDI-CI Get property \{"resource":"X-ProgramEdit"\}/);
  assert.equal(M.describe(CI.discovery(1)), 'MIDI-CI Discovery');
  assert.equal(M.describe([0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7]), 'Universal master volume 16383');
  assert.equal(M.describe([0xf0, 0x7f, 0x7f, 0x04, 0x04, 0x00, 0x40, 0xf7]), 'Universal master coarse tuning 8192');
  assert.match(M.describe(M.kaossSysex(0, 0x2000, 0x2000, 10, -10)), /^Kaoss Physics throw: X 50\.0, Y 50\.0, velocity 10 \/ -10/);
  assert.match(M.describe([0xf0, 0x42, 0x22, 0x01, 0xf7]), /factory test/);
  assert.equal(M.describe([0xb0, 1, 2]), null);
  assert.deepEqual(M.LINK_NEEDS.reply.length > 0 && M.LINK_NEEDS.sysex.length > 0, true);
  assert.ok(M.PORTS.output.test('modwave') && M.PORTS.input.test('MIDIIN2 (modwave)'));
});

// ------------------------------------------------------------------ probes
test('modwave probes: valid MIDI only; no memory writes, no factory test SysEx, no DX7 bank', () => {
  const o = { gch: 0, other: 1, me: 0x1234567, dev: 0x0234567, rid: 3 };
  const lengthOf = (s) => (s >= 0xf8 ? 1 : s === 0xf2 ? 3 : s === 0xf3 || s === 0xf1 ? 2 : s === 0xf6 ? 1 : (s & 0xf0) === 0xc0 || (s & 0xf0) === 0xd0 ? 2 : 3);
  const valid = (m) => {
    if (m[0] === 0xf0) return m.at(-1) === 0xf7 && m.slice(1, -1).every((b) => b >= 0 && b < 0x80);
    return m[0] >= 0x80 && m.length === lengthOf(m[0]) && m.slice(1).every((b) => b >= 0 && b < 0x80);
  };
  const ids = new Set();
  const risks = new Set(['none', 'sound', 'state', 'edit', 'select']);
  for (const p of M.PROBES) {
    assert.ok(!ids.has(p.id), `${p.id} once`);
    ids.add(p.id);
    assert.ok(risks.has(p.risk), `${p.id} risk`);
    assert.ok(p.what && p.expect, `${p.id} says what it does`);
    const all = [...p.bytes(o), ...(p.restore ? p.restore(o) : []), ...(p.repeat ? [p.repeat.bytes] : [])];
    assert.ok(all.length > 0, `${p.id} sends something`);
    for (const m of all) {
      const b = Array.from(m);
      assert.ok(valid(b), `${p.id}: ${b.map((x) => x.toString(16)).join(' ')}`);
      assert.ok(!(b[0] === 0xf0 && b[1] === 0x42 && b[2] === 0x22), `${p.id}: no factory test SysEx`);
      assert.ok(!(b[0] === 0xf0 && b[1] === 0x7f && b[3] === 0x04 && (b[4] === 0x03 || b[4] === 0x04)), `${p.id}: no stored tuning`);
      assert.ok(!(b[0] === 0xf0 && b[1] === 0x43), `${p.id}: no Yamaha SysEx`);
    }
  }
  assert.ok(M.NOT_PROBED.some((x) => /42 22/.test(x.bytes)));
  // the demo unit refuses a Set (no reply), as the OS does
  const sim = M.simulate();
  const disc = sim.handle(CI.discovery(o.me))[0];
  const dev = CI.parseDiscoveryReply(disc).muid;
  assert.equal(disc.length, 31, 'the modwave\'s Discovery reply: 29 bytes inside F0 / F7');
  assert.deepEqual(Array.from(disc.slice(14)), [0x42, 0, 0, 0x65, 0x01, 0x01, 0x00, 0x15, 0x00, 0x02, 0x00, 0x08, 0x00, 0x01, 0x00, 0x00, 0xf7], 'the unit\'s bytes');
  const set = M.PROBES.find((p) => p.id === 'ci-set-programedit').bytes({ ...o, dev });
  assert.deepEqual(sim.handle(set[0]), []);
  // Discovery again from that MUID: the unit invalidates it instead of answering
  const again = sim.handle(CI.discovery(o.me));
  assert.equal(again.length, 1);
  assert.deepEqual([again[0][4], CI.muidOf(again[0], 14)], [0x7e, o.me]);
  // what the unit did: one entry per probe
  assert.deepEqual(Object.keys(M.PROBES_FOUND).sort(), M.PROBES.map((p) => p.id).sort());
});

// ------------------------------------------------------------------ drawn
test('modwave MIDI page draws (fake DOM); the pad sends a touch, a move and a throw', async () => {
  const { Emitter } = await import('../js/core/emitter.js');
  const { installFakeDom, settle } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const midi = M.modwaveMidi();
    const def = { id: 'korg-modwave-test', name: 'modwave', objects: [midi.object, M.globalObject()] };
    const errors = [];
    const out = [];
    const make = () => {
      const g = new Emitter();
      Object.assign(g, {
        def, entry: { model: 'modwave' }, ctx: { deviceId: 0, channel: 0, names: {} }, objectData: { midi: M.initPanel(), global: M.initGlobal() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
        setBusy() {}, error: (e) => { errors.push(e); }, connected: false,
        client: { on() {}, off() {}, sendNow(b) { out.push(Array.from(b)); }, send: async (b) => { out.push(Array.from(b)); } },
        setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
      });
      return g;
    };
    const g = make();
    const root = document.createElement('div');
    const v = editorView(root, g, { autoFetch: false }, midi.object);
    await settle(2);
    const titles = root.findAll((e) => e.tagName === 'H2').map((e) => e.textContent);
    assert.deepEqual(titles, ['Mod Knobs', 'Kaoss Physics', 'Performance', 'MIDI CC Assign', 'Set List']);
    // labels inside a card drop the card's name ("Kaoss Physics CC Assignment" -> "CC Assignment")
    for (const t of ['Mod Knob 1', 'CC Assignment', 'Set List Slot', 'Scale Select', 'Global Channel', 'A1', 'D16']) assert.ok(root.textContent.includes(t), t);
    const pad = root.findAll((e) => e.classList?.contains('mw-kaoss'))[0];
    assert.ok(pad, 'the x-y pad');
    pad.dispatchEvent({ type: 'pointerdown', clientX: 0.25, clientY: 0.75, timeStamp: 1000, pointerId: 1 });
    assert.deepEqual(out.splice(0), M.kaossDown(1, 0, M.u14Of(0.25), M.u14Of(0.25)));
    pad.dispatchEvent({ type: 'pointermove', clientX: 0.5, clientY: 0.75, timeStamp: 1040, pointerId: 1 });
    assert.deepEqual(out.splice(0), M.kaossMove(1, 0, 0x2000, M.u14Of(0.25), 'x'));
    pad.dispatchEvent({ type: 'pointerup', clientX: 0.75, clientY: 0.75, timeStamp: 1080, pointerId: 1 });
    const vx = M.throwValue((0.75 - 0.25) / 0.08);
    assert.deepEqual(out.splice(0), M.kaossRelease(1, 0, M.u14Of(0.75), M.u14Of(0.25), vx, 0));
    assert.equal(g.objectData.midi[AT.touch], 0);
    assert.equal(rd14(g.objectData.midi, AT.vx), 0, 'the throw\'s velocity is not kept');
    v.destroy?.();
    const gr = document.createElement('div');
    const gv = editorView(gr, make(), { autoFetch: false }, M.globalObject());
    await settle(2);
    // the "Master" card (as the opsix's): Volume, Tune, Transpose
    for (const t of ['Master', 'Volume', 'Tune', 'Transpose', '0 cents (440.00 Hz)']) assert.ok(gr.textContent.includes(t), t);
    gv.destroy?.();
    assert.deepEqual(errors.map(String), []);
  } finally { restore(); }
});
