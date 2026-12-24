// Boss SY-200 (boss-sy200*.js): its value conversions against the OS 1.03 code (tests/boss-sy200.vectors.json, made by
// tools/boss/sy200_vectors.py), the messages sent and followed, the controller numbers and the simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { toCc, fromCc, toCc14, fromCc14, ccFor, shownFor, factory, firmware, follow, controlMsgs, PARAMS, CONTROLS, simulate, _test as T } from '../js/devices/defs/boss-sy200.js';
import { TYPES, KNOB2, MEMORY_NAMES } from '../js/devices/defs/boss-sy200-data.js';

import { firmware as firmwareFiles, NO_FIRMWARE } from './helpers/firmware.js';

const files = firmwareFiles('Boss/SY-200/sy200_sys_v103.zip');
test('SY-200 factory memories: the table here is that of OS 1.03', { skip: !files && NO_FIRMWARE }, async () => {
  assert.deepEqual(firmware.needed(await firmware.read(files)), firmware.tables());
});

const V = JSON.parse(readFileSync(new URL('./boss-sy200.vectors.json', import.meta.url), 'utf8'));
const setup = T.factoryNumbers(), ctx = { channel: 0, data: { setup } };
const P = Object.fromEntries(PARAMS.map((p) => [p.key, p]));
const msgsOf = (p, d, c = ctx) => p.send(readParam(d, p), c, d) || [];

test('SY-200: values to controllers and back, as the OS does it', () => {
  let n = 0;
  for (const [k, lo, hi] of [['knob', 0, 100], ['pitch', 0, 48]]) {
    V[k].tx.forEach((c, i) => { assert.equal(toCc(lo + i, lo, hi), c, `${k} ${lo + i}`); n++; });
    V[k].rx.forEach((v, c) => { assert.equal(fromCc(c, lo, hi), v, `${k} CC ${c}`); n++; });
    for (let v = lo; v <= hi; v++) {
      assert.equal(fromCc(ccFor(v, lo, hi), lo, hi), v, `${k} ${v} arrives as sent`);
      assert.equal(shownFor(toCc(v, lo, hi), lo, hi), v, `${k} ${v} is read as shown`);
    }
  }
  V.tempo.tx.forEach((c, i) => { assert.equal(toCc14(40 + i), c, `tempo ${40 + i}`); n++; });
  V.tempo.rx.forEach((v, i) => { assert.equal(fromCc14((i * 37) % 16384), v); n++; });
  for (let v = 40; v <= 250; v++) assert.equal(fromCc14(toCc14(v)), v, `tempo ${v} arrives as sent`);
  assert.equal(n, 101 + 128 + 49 + 128 + 211 + 400);
});

test('SY-200: 171 variations, knob 2 by variation, 128 factory memories', () => {
  assert.equal(TYPES.length, 12);
  assert.equal(KNOB2.join('').length, 171);
  const kinds = { 32: 'r', 31: 'a', 34: 'p', 16: 't' };
  V.knobs.forEach((t, i) => assert.equal(t.map((k) => kinds[k[1]]).join(''), KNOB2[i]));
  assert.equal(MEMORY_NAMES.length, 128);
  const t = firmware.tables();
  MEMORY_NAMES.forEach((name, n) => { const [type, variation, tempo] = t.subarray(3 * n); assert.ok(name && name.length <= 16 && KNOB2[type][variation] && tempo >= 40 && tempo <= 250, name); });
});

test('SY-200: every control reaches the unit and is followed back', () => {
  const st = simulate();
  for (let type = 0; type < 12; type++) for (let variation = 0; variation < KNOB2[type].length; variation++) {
    let d = factory(0); d[T.O.type] = type; d[T.O.variation] = variation;
    const k = T.KIND2[KNOB2[type][variation]];
    const shown = P.knob2.dynamic(d, ctx);
    assert.equal(shown.label, k.label);
    st.state.page = Uint8Array.from(d);
    for (const v of [k.min, k.middle, k.max]) {
      writeParam(d, P.knob2, v);
      for (const m of msgsOf(P.knob2, d)) st.handle(Uint8Array.from(m));
      assert.equal(st.state.page[T.O.knob2], v);
    }
  }
  for (const [key] of CONTROLS) for (const v of [0, 1]) {
    const d = factory(0); d[T.O[key]] = v; st.state.page = factory(0);
    for (const m of controlMsgs(key, d, ctx)) st.handle(Uint8Array.from(m));
    if (key !== 'knob2') assert.equal(st.state.page[T.O[key]], v, key);
  }
  const d = factory(0); d[T.O.memory] = 19;
  assert.deepEqual(msgsOf(P.memory, d), [[0xc0, 19]]);
  st.handle(Uint8Array.from([0xc0, 19]));
  assert.equal(MEMORY_NAMES[st.state.page[0]], 'ARPEGGIO 1');
});

test('SY-200: the factory controller numbers, OFF, other channels, the tempo on a number without a second half', () => {
  assert.deepEqual(Array.from(setup), [20, 21, 22, 18, 19, 28, 82, 80, 81, 16, 27]);
  const off = { channel: 2, data: { setup: Uint8Array.from(setup, (n, i) => (i ? n : 0)) } }, d = factory(0);
  assert.deepEqual(controlMsgs('knob1', d, off), []);
  assert.equal(P.knob1.dynamic(d, off).readOnly, true);
  assert.deepEqual(controlMsgs('knob3', d, off), [[0xb2, 22, ccFor(50, 0, 100)]]);
  assert.equal(follow([0xb0, 22, 64], d, off), null, 'another channel');
  assert.equal(follow([0xb2, 23, 64], d, off), null, 'no control');
  const arp = factory(127), high = { channel: 0, data: { setup: Uint8Array.from(setup, (n, i) => (i === 1 ? 70 : n)) } };
  assert.equal(controlMsgs('knob2', arp, ctx).length, 2);
  assert.equal(controlMsgs('knob2', arp, high).length, 1);
  assert.equal(def.objects[0].sendAll.build(arp, ctx).length, 6);
});

test('SY-200: follows the unit through the connection', () => {
  let fn; const said = [];
  const g = { ctx, objectData: {}, transport: { on: (t, f) => { assert.equal(t, 'midi'); fn = f; return () => {}; } }, emit: (...a) => said.push(a) };
  T.startFollowing({ g });
  fn(Uint8Array.from([0xb0, 20, 127]));
  assert.equal(g.objectData.utility[T.O.knob1], 100);
  assert.deepEqual(said, [['object', 'utility']]);
  fn(Uint8Array.from([0xf8])); fn(Uint8Array.from([0x90, 60, 100]));
  assert.equal(said.length, 1);
});
