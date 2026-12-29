// Studiologic Sledge: messages, parameters, the demo unit, the library and the translator. The unit's own program:
// studiologic-sledge-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { soundName } from '../js/devices/defs/studiologic-sledge.js';
import * as X from '../js/devices/defs/studiologic-sledge-codec.js';
import * as P from '../js/devices/defs/studiologic-sledge-params.js';
import * as T from '../js/devices/defs/studiologic-sledge-translate.js';
import * as blofeld from '../js/devices/defs/waldorf-blofeld-translate.js';
import { demoSound as blofeldSound } from '../js/devices/defs/waldorf-blofeld-sim.js';
import { demoSound } from '../js/devices/defs/studiologic-sledge-sim.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')} (${x.length}, ${y.length})`); };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, key) => o.params.find((p) => p.key === key);
const OBJECTS = [['sound', X.SOUND, X.soundCheck, X.initSound, X.cleanSound], ['global', X.GLOBAL, X.globalCheck, X.initGlobal, X.cleanGlobal]];

function demo() {
  const sim = def.simulate();
  const [sent, toasts] = [[], []];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); assert.equal(def.neverSend(Uint8Array.from(raw)), null); return sim.handle(Uint8Array.from(raw)) || []; };
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = {
    ctx, can: () => true, error: (e) => { throw e; },
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
  };
  return { sim, sent, toasts, g, send: (o) => list(o).forEach(send), api: { g, ctx, data: null, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => toasts.push(t) } };
}

test('every byte has a parameter, inside what the OS lets pass', () => {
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
      assert.ok(Math.min(...v) >= check(i)[0] && Math.max(...v) <= check(i)[1], `${key} ${p.key}`);
    }
  }
  assert.equal(soundName(X.initSound()), 'Init');
});

test('every value has a text', () => {
  for (const [key, , , init] of OBJECTS) {
    const d = init();
    for (const p of obj(key).params) {
      if (p.hidden) continue;
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
      const values = q.options ? q.options.map((o) => o[0]) : Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i);
      for (const v of values) { const t = formatParam(q, v); assert.ok(t && !/undefined|NaN/.test(t), `${key} ${p.key} ${v}: ${t}`); }
    }
  }
});

test('the controls follow the shape and the types of the effects', () => {
  const o = obj('sound'); const d = X.initSound();
  const shown = (key) => { const x = param(o, key).dynamic(d, {}); return x.hidden ? null : x.label ?? param(o, key).label; };
  d[8] = 1; assert.equal(shown('s9'), 'Pulse Width'); assert.equal(shown('s14'), null);
  d[8] = 5; assert.equal(shown('s9'), 'Wave Start'); assert.equal(shown('s14'), 'Wavetable');
  d[8] = 6; assert.equal(shown('s9'), null); assert.equal(shown('s14'), 'Sample');
  d[24] = 4; assert.equal(shown('s25'), 'FM by OSC 1'); d[40] = 3; assert.equal(shown('s41'), 'FM by OSC 2'); d[40] = 2; assert.equal(shown('s41'), null);
  d[144] = 0; assert.equal(shown('s146'), null); d[144] = 1; assert.equal(shown('s146'), 'Reverb Time'); assert.equal(shown('s148'), null); d[144] = 3; assert.equal(shown('s148'), 'Delay Time');
});

test('destination and depth write the slots of the engine; both triggers go together', () => {
  const o = obj('sound'); const d = X.initSound(); const ctx = {};
  writeParam(d, param(o, 's169'), 90); writeParam(d, param(o, 's168'), 9); same(d.slice(261, 270), [1, 1, 90, 1, 4, 90, 1, 7, 90]);
  writeParam(d, param(o, 's168'), 5); same(d.slice(261, 270), [1, 20, 90, 1, 0, 64, 1, 0, 64]);
  writeParam(d, param(o, 's193'), 40); writeParam(d, param(o, 's192'), 8); same(d.slice(279, 288), [26, 4, 40, 26, 7, 40, 26, 0, 64]);
  same(X.cleanSound(d), d);
  assert.equal(list(o.sendParam(param(o, 's168'), 5, d, ctx)).length, 1, 'the unit writes its slots itself');
  writeParam(d, param(o, 'strigger'), 1); assert.equal(d[196] + d[208], 2); assert.equal(list(o.sendParam(param(o, 'strigger'), 1, d, ctx)).length, 2);
  writeParam(d, param(o, 'suni'), 3); writeParam(d, param(o, 'smono'), 1); assert.equal(d[58], 0x31);
});

test('split and layer: the mode, the key, the second sound', async () => {
  const o = obj('sound'); const d = X.initSound(); const mode = param(o, 'smode');
  writeParam(d, mode, 1); assert.equal(d[101], 60); assert.equal(formatParam(param(o, 's101'), 60).length > 1, true); writeParam(d, param(o, 's101'), 48); writeParam(d, mode, 1); assert.equal(d[101], 48);
  writeParam(d, mode, 2); assert.equal(d[101], 127); assert.equal(readParam(d, mode), 2); assert.equal(param(o, 's101').dynamic(d).hidden, true);
  writeParam(d, param(o, 's106'), 999); same(d.slice(106, 108), [7, 103]); assert.equal(readParam(d, param(o, 's106')), 999); assert.equal(param(o, 's106').options.length, 1000); assert.equal(param(o, 's106').options[999][1], '1000');
  const { api, sim, toasts } = demo(); const load = o.actions[0];
  api.data = d; await load.run(api); same(sim.state.parts[1], sim.state.sounds[999]);
  writeParam(d, mode, 0); await load.run(api); assert.equal(toasts.length, 1);
});

test('messages: lengths, checksums, what is never sent', () => {
  same(X.M.param(5, 1, 200, 9), [0xf0, 0x3e, 0x15, 5, 0x20, 1, 1, 72, 9, 0xf7]); same(X.M.setting(0x7f, 40, 64), [0xf0, 0x3e, 0x15, 0x7f, 0x50, 0x60, 40, 64, 0xf7]);
  assert.equal(X.M.sound(0, [1, 2], X.initSound()).length, 392); assert.equal(X.M.global(0, X.initGlobal()).length, 80);
  const raw = X.M.sound(0, [0, 3], X.initSound()); assert.equal(def.neverSend(raw), null); raw[20] ^= 1; assert.equal(X.parse(raw), null); assert.ok(def.neverSend(raw)); raw[raw.length - 2] = 0x7f; assert.ok(X.parse(raw), '7F is always taken');
  for (const body of [[0x73, 0], [0x6f], [1, 0, 0], [0x50, 0x52, 0x68, 0], [0x40, 0x40, 0], [0x12, 0x50, 0, 0]]) assert.ok(def.neverSend([0xf0, 0x3e, 0x15, 0x7f, ...body, 0xf7]), body.join());
  assert.equal(def.neverSend([0xf0, 0x3e, 0x13, 0x7f, 0x73, 0, 0xf7]), null, 'another unit');
  assert.equal(def.fullDump.length, 1001); assert.ok(def.fullDump.every((s) => s.entry && !def.neverSend(s.bytes({ deviceId: 0x7f })))); assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 9);
  same(obj('sound').slots.banks.map((b) => b[1]), ['001-128', '129-256', '257-384', '385-512', '513-640', '641-768', '769-896', '897-1000']); assert.equal(X.countOf(7), 104);
});

test('sounds: get, edit, name, open and store; the second buffer', async () => {
  const { sim, api, send, sent } = demo(); const s = obj('sound');
  let d = await s.fetch(api); same(d, sim.state.parts[0]);
  d[78] = 70; send(s.sendParam(param(s, 's78'), 70, d, api.ctx)); assert.equal(sim.state.parts[0][78], 70);
  writeParam(d, param(s, 's168'), 8); send(s.sendParam(param(s, 's168'), 8, d, api.ctx)); same(sim.state.parts[0], d, 'the slots too');
  const was = Uint8Array.from(d); s.nameField.set(d, 'Hello, Sledge! 123'); send(s.nameField.send(d, api.ctx, was)); same(sim.state.parts[0], d); assert.equal(soundName(d), 'Hello, Sledg');
  sim.state.global[36] = 8; sent.length = 0;
  d = await s.slots.fetch(api, 2, 3); same(d, sim.state.sounds[259]); same(sim.state.parts[0], d); assert.ok(sent.some((m) => m[0] === 0xc7 && m[1] === 3)); same(sim.state.global.slice(2, 4), [2, 3]);
  assert.ok(!sent.some((m) => m[4] === 0x10), 'no dump was needed');
  s.target.set('1');
  try {
    d = await s.slots.fetch(api, 1, 5); same(sim.state.parts[1], d); assert.equal(s.receive(X.M.param(0, 0, 78, 5), d), null); assert.equal(s.receive(X.M.param(0, 1, 78, 5), d)[78], 5); assert.equal(s.receive([0xb0, 69, 5], d, api.ctx), null);
  } finally { s.target.set('0'); }
  send(s.slots.store(7, 103, api.ctx, X.initSound())); assert.equal(await s.slots.stored(api, 7, 103, X.initSound()), true); assert.equal(await s.slots.stored(api, 1, 6, X.initSound()), false);
  same(s.fromSyx([Uint8Array.from(s.toSyx(d, api.ctx))]), d);
  const whole = list(s.sendAll.build(d, api.ctx)); assert.equal(whole.length, 2); same(whole[1].slice(5, 9), [0, 2, 70, d[326]], 'the tempo again');
});

test('knobs of the unit: a controller changes its value, the slots and both triggers', () => {
  const s = obj('sound'); const d = X.initSound(); const ctx = { channel: 0 };
  assert.equal(s.receive([0xb0, 69, 33], d, ctx)[78], 33); same(s.receive([0xb0, 17, 5], d, ctx).slice(261, 264), [1, 20, 64]); same([196, 208].map((i) => s.receive([0xb0, 98, 0], d, ctx)[i]), [0, 0]);
  assert.equal(s.receive([0xb1, 69, 33], d, ctx), null, 'another channel'); assert.equal(s.receive([0xb0, 7, 33], d, ctx), null); assert.equal(s.receive([0x90, 69, 33], d, ctx), null);
});

test('settings: one by one, or as a whole', async () => {
  const { api, send, sent } = demo(); const g = obj('global');
  const y = await g.fetch(api); y[40] = 70; send(g.sendParam(param(g, 'g40'), 70, y, api.ctx)); assert.equal(sent.at(-1).length, 9); same(await g.fetch(api), y);
  y[49] = 12; send(g.sendAll.build(y, api.ctx)); same(await g.fetch(api), y); same(g.receive(X.M.setting(0, 49, 3), y).slice(49, 50), [3]);
});

test('the library: names, a store that is read back', () => {
  const msgs = [X.M.global(0, X.initGlobal()), X.M.sound(0, [1, 4], demoSound(1))].map((b) => Uint8Array.from(b));
  same(def.libraryItems(msgs).map((i) => `${i.label} ${i.name}`), ['Global settings Global settings', 'Sound 133 Pulse bass1']);
  assert.ok(msgs.every((m) => def.recognise(m) && /^Sledge /.test(def.describe(m))));
  const [a, again, b] = def.rewriteOnSend(msgs[1], { deviceId: 0x7f }); same(a, msgs[1]); same(again, msgs[1], 'twice'); same(b, X.M.soundReq(0x7f, [1, 4]));
  const w = def.awaitOnSend(b); assert.ok(w.answer(msgs[1]) && w.ok(msgs[1])); assert.equal(w.ok(Uint8Array.from(X.M.sound(0, [1, 4], X.initSound()))), false);
});

test('the translator: a Sledge sound comes back exactly; a Blofeld\'s value by value; others by the shared model', () => {
  const d = demoSound(2); same(T.soundFromCommon(T.soundToCommon(d)).data, d);
  assert.equal(T.soundToCommon(d).osc[0].wave, 'rom:Sledge wavetable 13');
  for (let n = 0; n < 8; n++) { // through the Blofeld and back
    const a = demoSound(n); if (a[8] > 4) continue;
    const { data } = T.fromBlofeld(T.toBlofeld(a), a); const x = Uint8Array.from(a); x[101] = 0; for (const b of [144]) x[b] = 0;
    for (const b of [208]) x[b] = x[196];
    same(data, x, `sound ${n}`);
  }
  const b = blofeldSound(1); const r = T.soundFromCommon(blofeld.soundToCommon(b)); assert.equal(r.data[78], b[78]); assert.equal(r.data[9], b[9]); assert.equal(soundName(r.data), 'Pulse bass 1'); same(X.cleanSound(r.data), r.data);
  assert.ok(T.soundFromCommon(blofeld.soundToCommon(blofeldSound(2))).report.dropped.some((t) => /wavetable/.test(t)));
  const c = { ...T.soundToCommon(demoSound(3)), extra: undefined }; const back = T.soundFromCommon(c); same(X.cleanSound(back.data), back.data);
  assert.equal(back.data[144], 2); assert.equal(back.data[148], 60); assert.equal(back.data[78], demoSound(3)[78]); assert.equal(back.data[8], 2); assert.equal(back.data[24], 3); assert.equal(back.data[58] & 1, 1);
  const into = blofeld.soundFromCommon(T.soundToCommon(demoSound(0))); assert.equal(into.data[78], demoSound(0)[78]); assert.equal(into.data[8], 2);
});
