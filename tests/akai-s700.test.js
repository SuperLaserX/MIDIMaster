// Akai S700 / X7000 editors (js/devices/defs/akai-s700-common.js): the bytes, the demo unit, samples, OS 1.2 of the X7000,
// the library. The checks against the units' own code: akai-s700-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import s700 from '../js/devices/defs/akai-s700.js';
import x7000 from '../js/devices/defs/akai-x7000.js';
import * as D from '../js/devices/defs/akai-s700-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), P = Object.fromEntries(D.SOUND_PARAMS.map((p) => [p.key, p]));
function device(def, { count = 16, lossy = false, deaf = null } = {}) {
  const T = def._test, sim = T.simulator(count, lossy), sent = [], said = [], subs = new Set(); Object.assign(T.cur, { sound: 0, program: 0, quick: false });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {} }, go = (b) => { sent.push(b); if (deaf?.(b)) return; for (const m of sim.handle(u8(b))) [...subs].forEach((f) => f(m)); };
  g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = { g, data: null, confirm: async () => true, toast: (t) => said.push(t), send: go }, ctx = { loaded: g.loadedKeys };
  const read = async (o) => { const d = await o.fetch(api); g.objectData[o.key] = d; g.loadedKeys.add(o.key); return d; };
  const set = async (o, key, v) => { const p = o.params.find((x) => x.key === key), d = g.objectData[o.key]; writeParam(d, p, v); for (const m of [].concat(o.sendParam(p, v, d, ctx))) go(m); };
  return { T, sim, g, api, ctx, sent, said, read, set, objects: Object.fromEntries(def.objects.map((o) => [o.key, o])) };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('S700: every value of a sound is kept and stays valid; the points keep their distance', () => {
  for (const p of D.SOUND_PARAMS.filter((q) => !q.readOnly)) {
    const vals = p.options ? p.options.map((o) => o[0]) : Array.from({ length: Math.min(200, p.max - p.min + 1) }, (_, i) => p.min + Math.floor((i * (p.max - p.min)) / Math.min(199, p.max - p.min)));
    for (const v of vals) { const d = D.initSound(); writeParam(d, p, v); assert.ok(D.valid(d), `${p.key} ${v}`); if (p.group !== 'Points') assert.equal(readParam(d, p), v, p.key); eq(D.soundOf(D.soundMsg(d, 0)), d); }
  }
  const d = D.initSound(); D.setPoints(d, { start: 0, end: 1000, loop: 999 }, 'end'); assert.equal(D.points(d).loop, 990); writeParam(d, P.mode, 4); assert.equal(D.points(d).loop, 800);
  writeParam(d, P.start, 990); assert.deepEqual(D.points(d), { start: 990, end: 1190, loop: 800 });
});

test('S700: programs over the sounds, 6 or 16 of them; each change sends one sound with its other values', () => fast(async () => {
  for (const count of [6, 16]) {
    const x = device(s700, { count }), o = x.objects.program; await x.read(o); assert.equal(x.T.stateOf(x.g).count, count);
    x.sent.length = 0; await x.set(o, 'low2', 41); await x.set(o, 'trans2', -5); await x.set(o, 'fix2', 128); assert.equal(x.sent.length, 3);
    const s = x.sim.state.sounds[2]; assert.deepEqual([s[0], s[2] & 127, s[2] >> 7], [41, 123, 1]); assert.equal(readParam(s, P.level), 75); assert.equal(o.params[6 * 15].dynamic(o.init(), x.ctx).hidden, count === 6);
    if (count === 6) { x.T.cur.sound = 9; await assert.rejects(x.read(x.objects.sound), /has 6 sounds/); }
  }
}));

test('S700: a sample goes out after a copy of the old one, keeps the sound\'s values, comes back with Put back', () => fast(async () => {
  const x = device(s700), { wave, sound } = x.objects; x.T.cur.sound = 1; await x.read(sound); await x.set(sound, 'filter', 33); const was = u8(x.sim.state.sounds[1]), mem = u8(x.sim.state.waves[1]);
  const d = D.initWave(5000, 65); for (let i = 9; i < d.length; i++) d[i] = i & 1 ? (i % 32) << 2 : i % 128; eq(D.waveOf(D.waveMsg(d, 3)), d);
  await wave.actions[0].run({ ...x.api, data: d }); eq(x.sim.state.waves[1].subarray(0, 10000), d.subarray(9)); assert.equal(readParam(x.sim.state.sounds[1], P.filter), 33); assert.equal(readParam(x.sim.state.sounds[1], P.rate), 65); eq(await x.read(wave), d);
  await wave.actions[1].run(x.api); eq(x.sim.state.waves[1].subarray(0, 18000), mem.subarray(0, 18000)); eq(x.sim.state.sounds[1], was); assert.equal(x.said.length, 2);
  const y = device(s700, { deaf: (b) => b.length === 6 && b[2] === 0 }), before = u8(y.sim.state.sounds[0]);
  await assert.rejects(y.objects.wave.actions[0].run({ ...y.api, data: d }), /did not send the whole wave/); assert.ok(!y.sent.some(D.isWave), 'nothing sent when the copy fails'); eq(y.sim.state.sounds[0], before);
}));

test('X7000 with OS 1.2: found, and values it would misread are never sent', () => fast(async () => {
  const good = device(x7000); await good.read(good.objects.sound); assert.equal(good.T.stateOf(good.g).lossy, false); assert.equal(good.objects.sound.warning(good.ctx), null);
  const x = device(x7000, { lossy: true }), { program, midi, sound } = x.objects; await x.read(program); await x.read(midi); await x.read(sound); assert.match(sound.warning(x.ctx), /OS 1\.2/);
  await x.set(program, 'high1', 80); await x.set(midi, 'wheel', 2); await x.set(sound, 'end', 5000);
  assert.ok(x.sim.state.sounds.every((s) => s[3] === 0xbc)); assert.equal(x.sim.state.system[3], 0x80); assert.equal(D.points(x.sim.state.sounds[0]).end, 4991); assert.equal(program.params.find((p) => p.key === 'trig1').dynamic(program.init(), x.ctx).readOnly, true);
}));

test('S700: files, library items, translators, monitor text', () => {
  const st = s700._test.simulator(16).state, msgs = [D.systemMsg(st.system), ...st.sounds.map((s, i) => D.soundMsg(s, i)), D.waveMsg(D.initWave(500), 2)], items = s700.libraryItems(msgs);
  assert.deepEqual([...new Set(items.map((i) => i.object))].sort(), ['midi', 'program', 'sound', 'wave']); for (const m of msgs) { assert.ok(s700.recognise(m)); assert.ok(s700.describe(m)); }
  const objs = Object.fromEntries(s700.objects.map((o) => [o.key, o]));
  for (const it of items.filter((i) => ['program', 'wave'].includes(i.object))) { const o = objs[it.object], c = o.toCommon(it.data); eq(o.fromCommon(c, o.init()).data, it.data); }
  const a = u8(st.sounds[0]); writeParam(a, P.filter, 20); writeParam(a, P.velLevel, 70); writeParam(a, P.speed, 9); const c = objs.sound.toCommon(a); eq(objs.sound.fromCommon(c, D.initSound(4)).data.subarray(129), a.subarray(129)); delete c.extra;
  const r = objs.sound.fromCommon(c, D.initSound()); for (const k of ['filter', 'velLevel', 'speed', 'level', 'release']) assert.equal(readParam(r.data, P[k]), readParam(a, P[k]), k); assert.ok(r.report.dropped.length);
  const bad = D.waveMsg(D.initWave(500), 2); bad[100] ^= 1; assert.equal(D.waveOf(bad), null); assert.ok(!s700.recognise(u8([0xf0, 0x7e, 1, 6, 1, 0xf7])));
});
