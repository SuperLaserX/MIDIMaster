// Waldorf Blofeld: messages, parameters, the demo unit, the library, the wavetables and the translator. The unit's own program:
// waldorf-blofeld-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { soundName, multiName } from '../js/devices/defs/waldorf-blofeld.js';
import * as X from '../js/devices/defs/waldorf-blofeld-codec.js';
import * as P from '../js/devices/defs/waldorf-blofeld-params.js';
import * as mq from '../js/devices/defs/waldorf-microq-codec.js';
import * as T from '../js/devices/defs/waldorf-blofeld-translate.js';
import * as microQ from '../js/devices/defs/waldorf-microq-translate.js';
import { demoSound } from '../js/devices/defs/waldorf-blofeld-sim.js';
import { demoSound as microQSound } from '../js/devices/defs/waldorf-microq-sim.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { fitTable, wavetableHook } from '../js/core/wavetable/hook.js';
import { sineTable } from '../js/core/wavetable/table.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')} (${x.length}, ${y.length})`); };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, key) => o.params.find((p) => p.key === key);
const OBJECTS = [['sound', X.SOUND, X.soundCheck, X.initSound, X.cleanSound], ['multi', X.MULTI, X.multiCheck, X.initMulti, X.cleanMulti], ['global', X.GLOBAL, X.globalCheck, X.initGlobal, X.cleanGlobal]];

function demo(options) {
  const sim = options ? options : def.simulate();
  const [sent, toasts] = [[], []];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = {
    ctx, can: () => true, error: (e) => { throw e; },
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
  };
  return { sim, sent, toasts, g, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => toasts.push(t) } };
}

test('every byte has a parameter, inside what the OS lets pass (its panel\'s ranges: the emulator test)', () => {
  for (const [key, size, check, init, clean] of OBJECTS) {
    const { params } = obj(key);
    same(clean(init()), init(), key);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, key);
    for (let i = 0; i < size; i++) {
      const ps = params.filter((p) => p.offset === i);
      if (!ps.length) { assert.ok(params.some((p) => p.picks && p.offset === i - 1), `${key} byte ${i}`); continue; }
      const p = ps[0];
      if (p.set || p.hidden || p.readOnly) continue;
      const v = p.options ? p.options.map((o) => o[0]) : [p.min, p.max];
      const [lo, hi] = [Math.min(...v), Math.max(...v)];
      assert.ok(lo >= check(i)[0] && hi <= check(i)[1], `${key} ${p.key}`);
    }
  }
  assert.equal(soundName(X.initSound()), 'Init'); assert.equal(multiName(X.initMulti()), 'Init Multi');
});

test('every value has a text; the effects show their own values', () => {
  for (const [key, , , init] of OBJECTS) {
    const d = init();
    for (const p of obj(key).params) {
      if (p.hidden) continue;
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
      if (q.hidden) continue;
      const values = q.options ? q.options.map((o) => o[0]) : Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i);
      for (const v of values) { const t = formatParam(q, v); assert.ok(t && !/undefined|NaN/.test(t), `${key} ${p.key} ${v}: ${t}`); }
    }
  }
  const o = obj('sound'); const d = X.initSound();
  const shown = () => o.params.filter((p) => p.group === 'Effect 2' && !p.dynamic?.(d, {}).hidden).map((p) => p.dynamic?.(d, {}).label ?? p.label);
  assert.equal(shown().length, 9, 'the unit starts with a reverb');
  d[144] = 0; same(shown(), ['Type', 'Mix']);
  d[156] = 99; writeParam(d, param(o, 's144'), 7);
  same(shown().sort(), ['Cutoff', 'Feedback', 'Length', 'Mix', 'Polarity', 'Spread', 'Type']);
  assert.equal(d[156], 15); assert.equal(list(o.sendParam(param(o, 's144'), 7, d, {})).length, 3, 'the type and the values with a list');
  d[8] = 0; d[15] = 2; assert.equal(param(o, 's8').dynamic(d).options[0][1], 'Sample B1'); d[15] = 0; assert.equal(new Map(param(o, 's8').dynamic(d).options).get(86), 'Wavetable 80 (user)');
});

test('the bit fields: voices, triggers, steps, a part\'s switches', () => {
  const o = obj('sound'); const d = X.initSound(); const m = obj('multi'); const y = X.initMulti();
  writeParam(d, param(o, 'suni'), 5); writeParam(d, param(o, 'salloc'), 1); assert.equal(d[58], 0x51);
  writeParam(d, param(o, 'st208'), 1); writeParam(d, param(o, 's208'), 4); assert.equal(d[208], 0x24);
  writeParam(d, param(o, 'step3'), 6); writeParam(d, param(o, 'acc3'), 7); writeParam(d, param(o, 'gli3'), 1); assert.equal(d[329], 0x6f);
  writeParam(d, param(o, 'len16'), 0); writeParam(d, param(o, 'tim16'), 2); assert.equal(d[358], 2);
  same(X.cleanSound(d), d);
  writeParam(y, param(m, 'i2_st'), 1); writeParam(y, param(m, 'i2_p2'), 0); assert.equal(y[X.partAt(2) + 12], 0x45); assert.equal(readParam(y, param(m, 'i2_st')), 1);
  assert.equal(m.multi.on(2, y), false); assert.equal(m.multi.on(1, y), true);
});

test('messages: lengths, checksums, what is never sent', () => {
  same(X.M.param(5, 2, 200, 9), [0xf0, 0x3e, 0x13, 5, 0x20, 2, 1, 72, 9, 0xf7]);
  assert.equal(X.M.sound(0, [1, 2], X.initSound()).length, 392); assert.equal(X.M.multi(0, [0, 2], X.initMulti()).length, 425); assert.equal(X.M.global(0, X.initGlobal()).length, 80);
  const raw = X.M.sound(0, [0, 3], X.initSound()); raw[20] ^= 1; assert.equal(X.parse(raw), null); raw[raw.length - 2] = 0x7f; assert.ok(X.parse(raw), '7F is always taken');
  assert.ok(def.neverSend([0xf0, 0x3e, 0x13, 0x7f, 0x73, 0, 0xf7])); assert.equal(def.neverSend(raw), null);
  assert.equal(X.soundSlot(7, 127) + X.multiSlot(0, 0), 'H128001');
  // the edit buffer of the multi is never asked for: OS 1.25 then spoils the names of multis
  const asked = [...def.requests, ...def.fullDump].map((r) => r.bytes({ deviceId: 0x7f }));
  assert.ok(asked.every((b) => !(b[4] === 1 && b[5] !== 0))); assert.equal(def.fullDump.length, 1 + 1024 + 128); assert.ok(def.fullDump.every((s) => s.entry));
});

test('sounds: get, edit, name, open and store, in both modes', async () => {
  const { sim, api, send, sent } = demo(def.simulate()); const s = obj('sound');
  sim.state.global[1] = 0; def._unit.part = 0;
  let d = await s.fetch(api); same(d, sim.state.parts[0]);
  d[78] = 70; send(s.sendParam(param(s, 's78'), 70, d, api.ctx)); assert.equal(sim.state.parts[0][78], 70);
  const was = Uint8Array.from(d); s.nameField.set(d, 'Hello'); send(s.nameField.send(d, api.ctx, was)); same(sim.state.parts[0], d); assert.equal(soundName(d), 'Hello');
  sim.state.global[36] = 8;
  d = await s.slots.fetch(api, 2, 3); same(d, sim.state.sounds[259]); same(sim.state.parts[0], d); assert.ok(sent.some((m) => m[0] === 0xc7 && m[1] === 3)); same(sim.state.global.slice(2, 4), [2, 3], 'the unit shows the number');
  assert.ok(!sent.some((m) => m[4] === 0x10 && m[5] === 0x7f), 'no dump was needed');
  s.target.set('4');
  try {
    d = await s.slots.fetch(api, 1, 5); same(sim.state.parts[4], d);
    assert.equal(s.receive(X.M.param(0, 1, 78, 5), d), null, 'another part\'s change'); assert.equal(s.receive(X.M.param(0, 4, 78, 5), d)[78], 5);
  } finally { s.target.set('0'); }
  send(s.slots.store(1, 5, api.ctx, X.initSound())); assert.equal(await s.slots.stored(api, 1, 5, X.initSound()), true); assert.equal(await s.slots.stored(api, 1, 6, X.initSound()), false);
  same(s.fromSyx([Uint8Array.from(s.toSyx(d, api.ctx))]), d);
});

test('multis: taken in Multi Mode only, and the page says so; settings go as a whole', async () => {
  const { sim, api, send, toasts } = demo(def.simulate()); const [m, g] = [obj('multi'), obj('global')];
  let d = await m.slots.fetch(api, 0, 7); same(sim.state.multi, d);
  const p = param(m, 'i4_0'); writeParam(d, p, 250); send(m.sendParam(p, 250, d, api.ctx)); same(sim.state.parts[4], sim.state.sounds[250]);
  send(m.slots.store(0, 3, api.ctx, d)); same(sim.state.multis[3], d); assert.equal(await m.slots.stored(api, 0, 3, d), true);
  const y = await g.fetch(api); y[34] = 3; y[40] = 70; send(g.sendParam(param(g, 'g40'), 70, y, api.ctx)); same(await g.fetch(api), y);
  same(await m.fetch(api), sim.state.multis[3]);
  assert.equal(toasts.length, 0);
  sim.state.global[1] = 0; const before = Uint8Array.from(sim.state.multi);
  d = await m.slots.fetch(api, 0, 9); same(d, sim.state.multis[9]); same(sim.state.multi, before); assert.match(toasts[0], /Sound mode/);
});

test('the library: names, wavetables as one entry, a store that is read back', () => {
  const hook = wavetableHook(def); const { table } = fitTable(sineTable(256, 'A sine with a long name'), hook);
  const waves = hook.toDevice(table, { slot: 3 });
  const msgs = [X.M.global(0, X.initGlobal()), X.M.sound(0, [1, 4], demoSound(1)), X.M.multi(0, [0, 2], X.initMulti()), ...waves].map((b) => Uint8Array.from(b));
  const items = def.libraryItems(msgs);
  same(items.map((i) => `${i.label} ${i.name}`), ['Global settings Global settings', 'Sound B005 Pulse bass 1', 'Multi 003 Init Multi', 'Wavetable 83 A sine with a']); assert.equal(items[3].msgs.length, 64);
  assert.ok(msgs.every((m) => def.recognise(m) && /^Blofeld /.test(def.describe(m))));
  const [a, b] = def.rewriteOnSend(msgs[1], { deviceId: 0x7f }); same(a, msgs[1]); same(b, X.M.soundReq(0x7f, [1, 4]));
  const w = def.awaitOnSend(b); assert.ok(w.answer(msgs[1]) && w.ok(msgs[1])); assert.equal(w.ok(Uint8Array.from(X.M.sound(0, [1, 4], X.initSound()))), false);
  assert.equal(def.rewriteOnSend(msgs[0], {}), null);
});

test('wavetables: 64 waves of 128 samples of 21 bits, out and back', () => {
  const hook = wavetableHook(def);
  const { table } = fitTable({ ...sineTable(128, 'Test'), frames: Array.from({ length: 64 }, (_, n) => Float32Array.from({ length: 128 }, (_x, i) => Math.sin((2 * Math.PI * i * (1 + (n % 5))) / 128) * (0.2 + n / 90))) }, hook);
  const file = hook.files[0].write(table, { slot: 38 }); assert.equal(file.length, 64 * 410);
  const [back] = hook.files[0].read(file); assert.equal(back.name, 'Test'); assert.equal(hook.slots.length, 39);
  back.frames.forEach((f, n) => same(f, table.frames[n], `wave ${n}`));
  assert.throws(() => hook.files[0].read(file.slice(0, 410 * 63)), /No complete/);
});

test('translator: exact with itself, near through the shared model, from a Micro Q', () => {
  for (let n = 0; n < 8; n++) {
    const d = demoSound(n); const c = T.soundToCommon(d); same(T.soundFromCommon(c).data, d);
    const near = T.soundFromCommon({ ...c, extra: undefined }).data;
    for (const b of [8, 24, 40, 61, 63, 65, 77, 78, 80, 128, 144]) assert.equal(near[b], (b === 40 && !d[65]) || (b > 127 && !d[b + 1]) ? near[b] : d[b], `sound ${n} byte ${b}`);
    for (const b of [87, 199, 201, 202, 211, 214, 217, 161]) assert.ok(Math.abs(near[b] - d[b]) <= 1, `sound ${n} byte ${b}: ${near[b]} ${d[b]}`);
    const m = microQSound(n); const { data, report } = T.soundFromCommon(microQ.soundToCommon(m)); for (const b of [8, 24, 61, 63, 78, 80, 87, 199, 201, 202, 211, 217]) assert.equal(data[b], m[b], `Micro Q ${n} byte ${b}`);
    assert.match(report.mapped.join(), /Micro Q/); same(X.cleanSound(data), data);
  }
  const d = X.initSound(); d[8] = 37; assert.equal(T.soundToCommon(d).osc[0].wave, 'rom:Glassy'); d[15] = 1; assert.equal(T.soundToCommon(d).osc[0].wave, 'rom:Sample A38');
  const m = X.initMulti(); m[X.partAt(3) + 7] = 9; m[X.partAt(3) + 8] = 40; m[X.partAt(5) + 12] |= 0x40; m[X.partAt(2)] = 5;
  const c = T.multiToCommon(m); same(T.multiFromCommon(c).data, m); assert.equal(c.parts[2].bank, 'F'); assert.equal(c.parts[5].on, false);
  const near = T.multiFromCommon({ ...c, extra: undefined, parts: c.parts.slice(0, 5) }).data; same([near[X.partAt(3) + 7], near[X.partAt(3) + 8], near[X.partAt(5) + 12] & 0x40], [9, 40, 0x40]);
  same(T.multiFromCommon(microQ.multiToCommon(mq.initMulti())).data.slice(39, 42), [2, 0, 127]);
});
