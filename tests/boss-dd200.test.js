// Boss DD-200 (boss-dd200.js): its values, times and program map against the OS 1.14 code (tests/boss-dd200.vectors.json, made
// by tools/boss/dd200_vectors.py), the messages sent and followed, the settings kept here, the library.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { fromCc } from '../js/devices/defs/boss-sy200.js';
import def, { MODES, CONTROLS, SOUND_PARAMS, PLAY_PARAMS, ccFor, timeTo14, timeFrom14, timeTo7, timeFrom7, knobMsgs, memoryMsgs, follow, initSound, toCommon, fromCommon, simulate, _test as T } from '../js/devices/defs/boss-dd200.js';

const V = JSON.parse(readFileSync(new URL('./boss-dd200.vectors.json', import.meta.url), 'utf8'));
const ctx = { channel: 0, data: { setup: T.factoryNumbers(), map: T.factoryMap() } };
const P = Object.fromEntries([...SOUND_PARAMS, ...PLAY_PARAMS].map((p) => [p.key, p]));

test('DD-200: controllers to values, as the OS does it', () => {
  let n = 0;
  for (const [k, hi] of [['feedback', 100], ['level', 120], ['tone', 100], ['mod', 100]]) V[k].forEach((v, c) => { assert.equal(fromCc(c, 0, hi), v, `${k} CC ${c}`); n++; });
  V.modes.forEach((m, i) => {
    const { time, param, name } = MODES[i];
    m.param.forEach((v, c) => { assert.equal(fromCc(c, param.min ?? 0, param.max), v, `${name} PARAM CC ${c}`); n++; });
    m.time.forEach((v, k) => { assert.equal(timeFrom14(k * 211, time), v, `${name} time ${k * 211}`); n++; });
    [0, 1, 2, 64, 126, 127].forEach((c, k) => { assert.equal(timeFrom14(c << 7, time), m.ends[k], `${name} time CC ${c} alone`); n++; });
  });
  V.time7.forEach((v, c) => { assert.equal(timeFrom7(c, MODES[0].time), v); n++; });
  assert.equal(V.pc.length, 128); V.pc.forEach((m, p) => { assert.equal(T.factoryMap()[p] - 1, m, `program ${p}`); assert.deepEqual(memoryMsgs(m, ctx), [[0xc0, p]]); });
  assert.equal(n, 4 * 128 + 12 * (128 + V.modes[0].time.length + 6) + 128);
});

test('DD-200: every value of every knob arrives as shown', () => {
  for (const { time, param } of MODES) {
    for (let v = time[0]; v <= time[1]; v++) assert.equal(timeFrom14(timeTo14(v, time), time), v);
    for (let v = param.min ?? 0; v <= param.max; v++) assert.equal(fromCc(ccFor(v, param.min ?? 0, param.max), param.min ?? 0, param.max), v);
    assert.equal(timeFrom7(timeTo7(time[1], time), time), time[1]);
  }
  const sim = simulate();
  MODES.forEach((m, mode) => {
    const d = initSound(); d[T.S.mode] = mode; T.fit(d); T.putTime(d, m.time[1] - 7); d.set([33, 117, 8, 91, m.param.max], T.S.feedback);
    sim.state.sound = initSound(); sim.state.sound[T.S.mode] = mode;
    for (const b of def.objects[0].sendAll.build(d, ctx)) sim.handle(Uint8Array.from(b));
    assert.deepEqual(sim.state.sound.slice(16), d.slice(16), m.name);
    const shown = P.param.dynamic(d, ctx); assert.equal(shown.max, m.param.max); if (m.param.options) assert.equal(m.param.options.length, m.param.max + 1);
  });
});

test('DD-200: a mode change keeps time and PARAM in its range', () => {
  const d = initSound(); writeParam(d, P.time, 5000); writeParam(d, P.mode, 5); P.mode.after(d);
  assert.equal(readParam(d, P.time), 700);
  writeParam(d, P.mode, 9); P.mode.after(d); assert.equal(d[T.S.param], 75);
});

test('DD-200: the numbers: factory, OFF, from 64 up, other channels', () => {
  assert.deepEqual(Array.from(ctx.data.setup), [17, 18, 19, 22, 20, 21, 28, 82, 80, 81, 16, 27]);
  const d = initSound(), own = (o) => ({ channel: 2, data: { map: T.factoryMap(), setup: Uint8Array.from(T.factoryNumbers(), (n, i) => o[i] ?? n) } });
  assert.deepEqual(knobMsgs('time', d, own({ 0: 0 })), []); assert.equal(P.time.dynamic(d, own({ 0: 0 })).readOnly, true);
  assert.deepEqual(knobMsgs('time', d, own({ 0: 70 })), [[0xb2, 70, 10]]);
  assert.equal(T.timeOf(follow([0xb2, 70, 64], { sound: d }, own({ 0: 70 })).sound), V.time7[64]);
  assert.equal(knobMsgs('time', d, ctx).length, 2);
  assert.equal(follow([0xb0, 18, 64], { sound: d }, own({})), null);
  assert.equal(follow([0xb2, 23, 64], { sound: d }, own({})), null);
  for (const [key] of CONTROLS.slice(6)) { const p = new Uint8Array(7); p[T.U[key]] = 1; const [m] = P[key].send(1, ctx, p); assert.equal(m[2], key === 'exp' ? 1 : 127); }
});

test('DD-200: memories go through the program map; the unit sends the memory itself', () => {
  const map = new Uint8Array(128); map[4] = 3; map[5] = 1; const c = { channel: 0, data: { setup: T.factoryNumbers(), map } };
  assert.deepEqual(P.memory.send(2, c), [[0xc0, 4]]); assert.deepEqual(P.memory.send(0, c), [[0xc0, 5]]); assert.deepEqual(P.memory.send(7, c), []);
  const p = new Uint8Array(7); assert.deepEqual(P.memory.dynamic(p, c).options, [[0, 'MANUAL'], [2, 'Memory 2']]);
  assert.equal(follow([0xc0, 9], {}, c).play[T.U.memory], 9);
});

test('DD-200: follows the unit through the connection', () => {
  let fn; const said = [], g = { ctx, objectData: {}, transport: { on: (t, f) => { assert.equal(t, 'midi'); fn = f; return () => {}; } }, emit: (...a) => said.push(a[1]) };
  T.startFollowing({ g });
  for (const b of [[0xb0, 18, 127], [0xb0, 17, 64], [0xb0, 49, 0], [0xb0, 27, 0], [0xf8], [0x90, 60, 100]]) fn(Uint8Array.from(b));
  assert.equal(g.objectData.sound[T.S.feedback], 100); assert.equal(T.timeOf(g.objectData.sound), 2501); assert.equal(g.objectData.play[T.U.on], 0);
  assert.deepEqual(said, ['sound', 'sound', 'sound', 'play']);
});

test('DD-200: named delays in the library', () => {
  const o = def.objects[0], d = o.nameField.set(initSound(), 'Slapback'); d[T.S.mode] = 2; d[T.S.param] = 12; T.putTime(d, 120);
  assert.deepEqual(fromCommon(toCommon(d)).data, d); assert.equal(o.name(d), 'Slapback');
  const c = fromCommon({ kind: 'effect', name: 'Other', effects: { delay: { type: 'Tera echo', ms: 900, feedback: 0.4, level: 0.5 }, reverb: { type: 'Hall', level: 1 } } });
  assert.equal(T.timeOf(c.data), 700); assert.equal(c.data[T.S.level], 60); assert.equal(c.report.approximated.length, 1); assert.deepEqual(c.report.dropped, ['Effect reverb']);
});

test('DD-200: the numbers and the map are kept in the browser', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), box = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) } });
  try {
    for (const key of ['map', 'setup']) { const o = def.objects.find((x) => x.key === key), d = o.init(); d[3] = 0; o.params[3].after(d); assert.deepEqual(o.init(), d); let now; o.actions[0].run({ setData: (x) => { now = x; } }); assert.deepEqual(o.init(), now); assert.notEqual(now[3], 0); }
  } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; }
});
