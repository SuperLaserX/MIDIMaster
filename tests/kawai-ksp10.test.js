// Kawai KSP10: the messages that its own program takes and sends (docs/devices/kawai-ksp10.md, tools/kawai/check_ksp10.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { own, parse, SOUNDS, STYLES, KITS, TONES, LOWER, PROGRAM, GM, _test } from '../js/devices/defs/kawai-ksp10.js';
import { UNKNOWN } from '../js/devices/defs/live-rows.js';

const { piano, parts } = _test, cx = { channel: 2 }, P = (o, k) => { const p = o.params.find((x) => x.key === k); assert.ok(p, k); return p; }, set = (d, o) => { for (const [k, v] of Object.entries(o)) P(piano, k).set(d, v); return d; };

test('KSP10: lists and single messages', () => {
  assert.deepEqual([SOUNDS, STYLES, KITS, TONES, LOWER, PROGRAM, GM].map((l) => l.length), [128, 32, 7, 15, 21, 15, 12]); assert.deepEqual([...PROGRAM].sort((a, b) => a - b), PROGRAM.map((_, i) => i));
  const d = piano.init(); assert.deepEqual(P(piano, 'style').send(37, cx, d), [[0xf0, 0x40, 0, 0x10, 4, 3, 2, 37, 0xf7]]); assert.deepEqual(P(piano, 'local').send(0, cx, d), [[0xb2, 122, 0]]);
  assert.deepEqual(P(piano, 'bal1').send(40, cx, d), [own(0x23, 40, 99)]); assert.equal(P(piano, 'style').options.find(([v]) => v === 63)[1], '*BEGUINE');
});

test('KSP10: the tones go out together, and Multi timber stays as it was', () => {
  const d = piano.init(); assert.deepEqual(P(piano, 'tone').send(1, cx, d), [own(0x0c, 0), [0xc2, 6], own(0x0c, 127)]);
  set(d, { multi: 0 }); assert.deepEqual(P(piano, 'tone').send(1, cx, d), [own(0x0c, 0), [0xc2, 6]]);
  set(d, { mode: 1, dual: 3 }); assert.deepEqual(P(piano, 'tone').send(1, cx, d), [own(0x20, 1, 3)]); set(d, { mode: 2, lower: 16 }); assert.deepEqual(P(piano, 'tone').send(1, cx, d), [own(0x21, 16, 1)]);
  assert.deepEqual(piano.sendAll.build(piano.init(), cx), []); set(d, { tone: 1, style: 5, drums: 9 }); assert.deepEqual(piano.sendAll.build(d, cx), [own(0x0c, 0), own(2, 5), own(0x21, 16, 1), own(0x11, 9)]);
});

test('KSP10: the page follows the panel', () => {
  let d = piano.init(); const get = (k) => P(piano, k).get(d), rx = (m) => { d = piano.receive(m, d, cx) ?? d; };
  rx(own(0x21, 16, 2)); assert.deepEqual(['mode', 'lower', 'tone'].map(get), [2, 16, 2]); rx([0xc2, 61]); assert.deepEqual(['mode', 'tone'].map(get), [0, 1]); rx([0xc2, 62]); assert.equal(get('tone'), UNKNOWN);
  rx(own(0x0c, 0)); rx([0xc2, 1]); assert.equal(get('tone'), 2); rx([0xc3, 61]); assert.equal(get('tone'), 2); rx(own(0x23, 10, 20)); assert.deepEqual(['bal1', 'bal2'].map(get), [10, 20]);
  rx(own(0x16, 127)); assert.equal(get('tone'), UNKNOWN); set(d, { tone: 4 }); rx(own(2, 8)); assert.deepEqual(['style', 'tone'].map(get), [8, UNKNOWN]);
  assert.equal(def.recognise(own(2, 8)), true); assert.equal(def.recognise(own(0x20, 8)), false); assert.equal(parse([0xf0, 0x40, 0, 0x10, 0, 3, 2, 8, 0xf7]), null); assert.match(def.describe(own(2, 8)), /style/);
});

test('KSP10: GM parts', () => {
  assert.deepEqual(P(parts, 'p3.sound').send(5, cx), [[0xc2, 5]]); assert.deepEqual(P(parts, 'p3.sound').send(130, cx), [[0xf0, 0x40, 2, 0x10, 4, 3, 8, 2, 0xf7]]); assert.equal(P(parts, 'p10.sound').options.length, 7);
  assert.deepEqual(P(parts, 'p1.fine').send(32, cx)[2], [0xb0, 6, 32]); assert.deepEqual(P(parts, 'p1.reverb').send(127, cx), [[0xb0, 91, 127]]); assert.equal(parts.params.some((p) => p.key === 'p10.coarse'), false);
  let d, sent; parts.actions[0].run({ setData: (x) => { d = x; }, send: (x) => { sent = x; } }); assert.deepEqual(sent, [0xf0, 0x7e, 0x7f, 9, 1, 0xf7]); assert.equal(P(parts, 'p10.sound').get(d), 128); assert.equal(parts.sendAll.build(d, cx).filter((m) => m[1] === 7).length, 16);
  const sim = def.simulate(); assert.deepEqual(sim.handle(own(2, 4), cx), []); assert.equal(P(piano, 'style').get(sim.state.piano), 4);
});
