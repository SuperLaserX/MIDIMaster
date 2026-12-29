// Boss SE-50, built from its manual alone: settings by algorithm, messages, MIDI control, patches, system, translator, demo unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import def, { _test as T, simulate } from '../js/devices/defs/boss-se50.js';
import * as P from '../js/devices/defs/boss-se50-params.js';
import { summary } from '../js/devices/defs/boss-se50-translate.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = (more) => ({ deviceId: 0, channel: 0, names: {}, loaded: new Set(), data: {}, ...more });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) }), K = (k) => P.PARAMS.find((p) => p.key === k) ?? P.SYSTEM_PARAMS.find((p) => p.key === k);
const set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => formatParam(view(K(k), d), readParam(d, K(k)));
function rig(opt) {
  const sim = simulate(opt), told = [], sent = [];
  return { sim, told, sent, api: { ctx: ctx(), g: { demo: true }, toast: (t) => told.push(t), data: null, send: async (m) => { sent.push(Array.from(m)); sim.handle(U8(m)); }, request: async (m, ok, take) => { const r = sim.handle(U8(m)).find(ok); if (!r) throw new Error('No reply'); return take(r); } } };
}

test('SE-50: every setting of all 28 algorithms shows, writes and sends both bytes', () => {
  assert.equal(P.ALGOS.length, 28); assert.equal(P.PRESETS.length, 28); assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  for (const a of P.ALGOS) { const seen = new Set([1]), take = (k) => { assert.ok(!seen.has(k) && k < 52, `${a.name} ${k}`); seen.add(k); }; for (const s of a.settings) { take(s.par); if (s.kind === 'T') take(s.par + 1); } for (const k of a.control?.at ?? []) take(k); assert.equal(hex(P.fit(P.blank(a.n))), hex(P.blank(a.n)), a.name); }
  for (const p of P.PARAMS) {
    if (p.algo === undefined) continue; const d = P.blank(p.algo); assert.ok(!view(p, d).hidden); assert.ok(view(p, P.blank((p.algo + 1) % 28)).hidden); const { min, max } = paramRange(p);
    for (const v of new Set([min, max, (min + max) >> 1])) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key); const [m, go] = patch.sendParam(p, v, d, ctx()); assert.equal(m.length, 10 + 2 * p.pars.length); assert.ok(m.slice(5, -1).every((x) => x < 128)); assert.deepEqual(go.slice(5, 9), [2, 0, 0x75, 0]); }
  }
});

test('SE-50: messages as the manual prints them', () => {
  const d = set(P.blank(8), 'a8_2', 2000); assert.deepEqual(patch.sendParam(K('a8_2'), 2000, d, ctx({ deviceId: 2 }))[0], [0xf0, 0x41, 2, 0x37, 0x12, 2, 0, 4, 0, 7, 1, 0x50, 0x22, 0xf7]);
  const [m] = P.playMessages(d, ctx()); assert.deepEqual(m.slice(0, 10), [0xf0, 0x41, 0, 0x37, 0x12, 2, 0, 0, 8, 1]); assert.equal(m.length, 118 + 10); assert.equal(m.at(-3), 0);
  const [s] = patch.slots.store(0, 99, ctx(), d); assert.deepEqual(s.slice(5, 10), [3, 99, 0, 8, 0]); assert.equal(hex(patch.fromSyx([U8(s)])), hex(d)); assert.deepEqual(P.askUser(ctx(), 0).slice(5, 11), [3, 0, 0, 0, 0, 0x76]);
  const bad = U8(m); bad[12] ^= 1; assert.ok(def.recognise(U8(m)) && !def.recognise(bad)); assert.equal(patch.fromSyx([U8(patch.sendParam(K('a8_2'), 1, d, ctx())[0])]), null);
  const u = P.initSystem(); assert.equal(hex(system.fromSyx(P.systemMessages(u, ctx()).map(U8))), hex(u)); assert.equal(system.fromSyx([U8(P.systemMessages(u, ctx())[0])]), null);
  for (const x of [m, s, bad, ...P.systemMessages(u, ctx()), ...def.requests.map((r) => r.bytes(ctx()))]) assert.match(def.describe(U8(x)), /^SE-50(?!.*undefined)/);
  patch.nameField.set(d, 'A name that is long'); assert.equal(P.nameOf(d), 'A name that'); assert.equal(patch.nameField.send(d, ctx())[0][7], 0x68);
});

test('SE-50: MIDI control takes the range of its target; a value out of range is brought in', () => {
  const d = P.blank(11); assert.equal(show(d, 'ctlTarget'), 'Pitch 1 fine'); assert.deepEqual([show(d, 'ctlMin'), show(d, 'ctlMax')], ['-2450 cents', '+2450 cents']); assert.deepEqual([P.par(d, 46), P.par(d, 47)], [9, 146]);
  set(d, 'ctlTarget', 1); assert.deepEqual([show(d, 'ctlMin'), show(d, 'ctlMax'), P.par(d, 47)], ['0', '100', 0]); set(d, 'ctlSource', 35); assert.equal(show(d, 'ctlSource'), 'CC 64'); assert.ok(view(K('ctlMin'), P.blank(0)).hidden);
  assert.equal(show(P.blank(12), 'ctlMax'), '+1250 cents'); const r = P.blank(16); set(r, 'ctlTarget', 1); assert.equal(show(r, 'ctlMax'), 'Fast'); P.setPar(r, 40, 77); assert.equal(P.par(P.fit(r), 40), 1);
  const k = P.blank(0); P.setPar(k, 2, 255); P.setPar(k, 30, 9); assert.deepEqual([P.par(P.fit(k), 2), P.par(P.fit(k), 30)], [199, 9], 'a byte without a name stays'); assert.equal(P.fit([40])[0], 0);
});

test('SE-50: patches: Edit plays, Store is read back and says when the unit was not ready', async () => {
  const { sim, api, told } = rig(), d = T.demoPatch(5); assert.equal(await patch.slots.fetchName(api, 0, 1), 'Slap Echo'); assert.equal(patch.slots.slotLabel(1, 4), '105');
  assert.equal(hex(await patch.slots.fetch(api, 0, 4)), hex(P.fit(sim.state.user[4]))); assert.equal(hex(sim.state.temp), hex(P.fit(sim.state.user[4]))); assert.equal(P.nameOf(await patch.fetch(api)), 'Robot', 'the one opened last');
  for (const m of patch.slots.store(0, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(await patch.slots.stored(api, 0, 40, d), true); sim.state.load = false; for (const m of patch.slots.store(0, 41, api.ctx, d)) sim.handle(U8(m)); assert.equal(await patch.slots.stored(api, 0, 41, d), false); assert.match(told[0], /BULK LOAD/);
  assert.throws(() => patch.slots.fetch(api, 1, 3), /does not send its presets/); assert.deepEqual(patch.slots.recall(1, 3, ctx()), [[0xc0, 103]]);
  const known = ctx({ loaded: new Set(['system']), data: { system: P.initSystem() } }); known.data.system[7] = 103; known.data.system[103] = 0; assert.deepEqual(patch.slots.recall(1, 3, known), [[0xc0, 7]]); known.data.system[7] = 7; assert.throws(() => patch.slots.recall(1, 3, known), /System page/);
});

test('SE-50: system: read first, sent, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); set(d, 'map_3', 127); set(d, 'last', 20); api.data = d; await T.sendSystem(api); assert.equal(told.length, 1); assert.equal(hex(sim.state.system), hex(d)); assert.match(show(d, 'map_3'), /128 Delay \+ Reverb/);
  const off = rig({ load: false }); off.api.data = d; await assert.rejects(T.sendSystem(off.api), /BULK LOAD/); off.api.request = async () => { throw new Error('No reply'); }; const n = off.sent.length; await assert.rejects(T.sendSystem(off.api), /did not answer/); assert.equal(off.sent.length, n);
});

test('SE-50: translator: exact within the unit, the nearest effects from others', () => {
  for (const a of P.ALGOS) { const d = P.blank(a.n), c = patch.toCommon(d); assert.equal(hex(patch.fromCommon(c).data), hex(d)); if (a.n !== 15 && a.n !== 22) assert.ok(Object.keys(c.effects).length, a.name); assert.ok(!/NaN|null/.test(JSON.stringify(c.effects)), a.name); }
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { a: P.algorithm(data).name, d: data, c: patch.toCommon(data).effects, report }; };
  const g = from({ delay: { ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Chorus', rate: 0.3, depth: 0.6 }, distortion: { type: 'Fuzz', drive: 0.7 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1250, gain: -4 }] } });
  assert.equal(g.a, 'Guitar Multi'); assert.deepEqual([g.c.delay.ms, g.c.delay.feedback, g.c.reverb.seconds, g.c.reverb.preDelayMs, g.c.modulation.rate, g.c.distortion.type, g.c.distortion.drive], [350, 0.4, 2.5, 30, 0.3, 'Distortion', 0.7]); assert.deepEqual(g.c.eq.bands.map((b) => [b.hz, b.gain]), [[100, 5], [1250, -4], [10000, 0]]);
  assert.deepEqual([{ pitch: { cents: -730 } }, { modulation: { type: 'Rotary', rate: 0.5 } }, { modulation: { type: 'Phaser', rate: 0.5 } }, { reverb: { type: 'Plate', seconds: 3 } }].map((e) => from(e).a), ['Pitch Shifter', 'Rotary', 'Keyboard Multi 2', 'Plate']); assert.equal(from({ pitch: { cents: -730, level: 0.5 } }).c.pitch.cents, -730);
  assert.match(summary(from({ chorus: { rate: 0.5 } }).d), /Guitar Multi: Chorus/); assert.match(from({}).report.dropped.join(), /all effects are off/);
});

test('SE-50: drawings, demo unit and complete dump', () => {
  for (const a of P.ALGOS) { assert.ok(patch.galleries[0].draw({ value: a.n }).childNodes.length > 1); assert.ok(patch.groupInfo.Algorithm.draw({ data: P.blank(a.n) })); }
  assert.ok(patch.groupInfo.Equalizer.draw({ data: P.blank(20), set() {} })); assert.equal(patch.groupInfo.Equalizer.draw({ data: P.blank(1), set() {} }), null);
  const sim = simulate(), got = def.fullDump.flatMap((s) => { const r = sim.handle(U8(s.bytes(ctx()))); assert.ok(r.length === 1 && s.accept(r[0]), s.label); return r; }), items = def.libraryItems(got); assert.equal(items.length, 101); assert.deepEqual([items[0].object, items[1].name], ['system', 'Wide Hall']);
});
