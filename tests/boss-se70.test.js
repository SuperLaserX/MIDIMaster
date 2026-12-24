// Boss SE-70: settings by algorithm, assigns, messages, memories, presets by program change, system settings, translator, demo unit.
// Against the unit's own OS in an emulator: tests/boss-se70-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import def, { _test as T, simulate } from '../js/devices/defs/boss-se70.js';
import * as P from '../js/devices/defs/boss-se70-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, utility } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) }), K = (k) => P.PARAMS.find((p) => p.key === k) ?? P.UTILITY_PARAMS.find((p) => p.key === k);
const set = (d, k, v) => { writeParam(d, K(k), v); return d; }, get = (d, k) => readParam(d, K(k)), show = (d, k) => formatParam(view(K(k), d), get(d, k));
const find = (d, group, label) => P.PARAMS.find((p) => p.group === group && p.label === label && !view(p, d).hidden)?.key;
function rig(opt) {
  const sim = simulate(opt), told = [], sent = [];
  const client = { send: async (m) => { sent.push(Array.from(m)); sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('timeout'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, sent, api: { ctx: ctx(), g: { client, demo: true }, toast: (t) => told.push(t), data: null } };
}

test('SE-70: every setting of every algorithm shows, writes and takes its text', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length); assert.equal(P.ALGOS.length, 45); let n = 0;
  for (const p of P.PARAMS) {
    if (p.algo === undefined) continue; const d = P.blank(p.algo), when = p.setting?.when; if (when) d[when[0]] = when[1]; assert.ok(!view(p, d).hidden, p.key); assert.ok(view(p, P.blank((p.algo + 1) % 45)).hidden);
    const { min, max } = paramRange(p); for (const v of new Set([min, max, (min + max) >> 1])) { writeParam(d, p, v); n++; assert.equal(readParam(d, p), v); const text = formatParam(p, v); assert.ok(text && !/undefined|NaN|[{}]/.test(text), `${p.key} ${text}`); if (p.parse) assert.equal(p.parse(text), v, `${p.key} "${text}"`); }
  }
  assert.ok(n > 4000);
  for (const a of P.ALGOS) { const d = P.blank(a.n); assert.equal(hex(P.fit(d)), hex(d), a.name); assert.equal(P.patchData(d).length, P.itemsOf(a.n).length); assert.ok(P.patchData(d).every((v) => v < 128)); assert.equal(hex(P.take(new Uint8Array(P.SIZE), 0, P.patchData(d))), hex(d), a.name); }
});

test('SE-70: only what applies shows', () => {
  const d = P.blank(16); assert.ok(find(d, 'Pitch Shifter 1', 'Pitch')); assert.equal(find(d, 'Pitch Shifter 3', 'Pitch'), undefined); set(d, find(d, 'Pitch Shifter', 'Voice'), 2); assert.ok(find(d, 'Pitch Shifter 3', 'Pitch')); assert.equal(find(d, 'Pitch Shifter 4', 'Pitch'), undefined);
  const g = P.blank(25); set(g, find(g, 'Comp/Limiter', 'Mode'), 1); assert.ok(find(g, 'Comp/Limiter', 'Sustain')); assert.equal(find(g, 'Comp/Limiter', 'Ratio'), undefined);
  const u = P.initUtility(); assert.ok(view(K('max'), u).hidden); writeParam(u, K('control2'), 0); assert.ok(!view(K('max'), u).hidden); writeParam(u, K('min'), 30); writeParam(u, K('max'), 20); assert.equal(readParam(u, K('min')), 20, 'never above the last');
});

test('SE-70: assigns take the texts of their target; another algorithm drops them', () => {
  const d = P.blank(16); assert.equal(show(d, 'as1_target'), 'Effect On/Off'); set(d, 'as2_target', 1); assert.equal(show(d, 'as2_target'), 'P.Shift: Pitch 1'); assert.deepEqual([show(d, 'as2_min'), show(d, 'as2_max')], ['-2400', '+2400']);
  set(d, 'as2_source', 3); set(d, 'as2_mode', 1); assert.equal(show(d, 'as2_mode'), 'FS-5U Momentary'); set(d, 'as2_source', 20); assert.equal(show(d, 'as2_mode'), 'Momentary'); set(d, 'as2_source', 5); assert.ok(view(K('as2_mode'), d).hidden);
  assert.equal(show(set(d, 'as2_source', 95), 'as2_source'), 'MIDI CC#119'); set(d, 'algorithm', 0); assert.equal(get(d, 'as2_target'), 0); assert.ok(view(K('as2_min'), d).hidden); assert.equal(show(d, 'as1_target'), 'Effect On/Off');
  d[105] = 99; d[109] = 120; assert.deepEqual([P.fit(d)[105], P.fit(d)[109]], [0, 0]);
});

test('SE-70: messages: one for a patch, a change ends with the byte that makes it heard', () => {
  const d = P.blank(0), [m] = P.playMessages(d, ctx()); assert.equal(P.playMessages(d, ctx()).length, 1); assert.deepEqual(m.slice(0, 8), [0xf0, 0x41, 0, 0x61, 0x12, 100, 0, 0]); assert.equal(m.at(-3), 0); assert.equal(m.length, 74);
  set(d, 'a0_4', 300); const c = K('a0_4').send(300, ctx(), d); assert.deepEqual(c.map((x) => x.slice(5, -2)), [[100, 0, 3, 2, 44], [100, 0, 63, 0]]); assert.equal(T.gapAfter(c[0]), 0); assert.equal(T.gapAfter(c[1]), 250); assert.equal(T.gapAfter(m), 250);
  assert.equal(hex(patch.fromSyx([U8(m)])), hex(P.blank(0))); assert.equal(patch.fromSyx([U8(c[0])]), null); assert.ok(def.recognise(U8(m)) && !def.recognise(U8(c[0]))); const bad = U8(m); bad[12] ^= 1; assert.ok(!def.recognise(bad));
  const e = P.blank(11), [s] = patch.slots.store(0, 5, ctx(), e); assert.equal(s[5], 5); assert.equal(s.length, 138 + 10); assert.equal(hex(patch.fromSyx([U8(s)])), hex(e));
  const u = P.initUtility(), list = [P.settingsMessage(u, ctx()), ...P.mapMessages(u, ctx())]; assert.equal(hex(utility.fromSyx(list.map(U8))), hex(u));
  for (const x of [m, ...c, s, ...list, ...def.requests.map((r) => r.bytes(ctx()))]) assert.match(def.describe(U8(x)), /^SE-70(?!.*undefined)/);
});

test('SE-70: names', () => { const d = P.blank(0); patch.nameField.set(d, 'A→b←9~ and more'); assert.equal(patch.nameField.get(d), 'A→b←9→ and m'); assert.equal(d[P.NAME + 1], 126); });

test('SE-70: memories: Edit plays, Store is read back and says when the unit was not ready', async () => {
  const { sim, api, told } = rig(), d = T.demoPatch(6); assert.equal(await patch.slots.fetchName(api, 0, 1), 'Warm Hall'); assert.equal(patch.slots.slotLabel(1, 4), '105');
  assert.equal(hex(await patch.slots.fetch(api, 0, 4)), hex(sim.state.user[4])); assert.equal(hex(sim.state.temp), hex(sim.state.user[4])); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp));
  for (const m of patch.slots.store(0, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(hex(sim.state.user[40]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 40, d), true); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
  sim.state.bulkLoad = false; for (const m of patch.slots.store(0, 41, api.ctx, d)) sim.handle(U8(m)); assert.equal(await patch.slots.stored(api, 0, 41, d), false); assert.match(told[0], /MIDI Bulk Load/); assert.match(patch.slots.storeQuestion(0, 40, api.ctx, d), /user patch 41/);
});

test('SE-70: presets are chosen by the program change that leads to them', async () => {
  const { sim, api, sent } = rig(); assert.equal(hex(await patch.slots.fetch(api, 1, 3)), hex(sim.state.temp)); assert.equal(sim.state.temp[0], 3); assert.deepEqual(sent.at(-1), [0xc0, 103]);
  await patch.slots.fetch(api, 1, 3); assert.equal(sent.length, 3, 'chosen again by way of another'); await assert.rejects(patch.slots.fetch(api, 1, 40), /preset 141/);
  const handle = sim.handle; sim.handle = (m) => ((m[0] & 0xf0) === 0xc0 ? [] : handle(m)); await assert.rejects(patch.slots.fetch(api, 1, 3), /play page/); await assert.rejects(patch.slots.fetch(api, 1, 5), /play page/);
});

test('SE-70: system settings: read first, sent, checked', async () => {
  const { sim, api, told } = rig(), d = await utility.fetch(api); writeParam(d, K('map_3'), 144); writeParam(d, K('tempo'), 275); assert.deepEqual([d[4], d[5]], [1, 127]); api.data = d; await T.sendUtility(api);
  assert.equal(told.length, 1); assert.equal(hex(sim.state.utility), hex(d)); assert.match(view(K('map_3'), d).options[144][1], /145 Delay\+Chorus/); const off = rig({ bulkLoad: false }); off.api.data = d; await assert.rejects(T.sendUtility(off.api), /MIDI Bulk Load/);
  api.g.client.request = async () => { throw new Error('timeout'); }; let n = 0; api.g.client.send = async () => { n++; }; await assert.rejects(T.sendUtility(api), /MIDI Out/); assert.equal(n, 0);
});

test('SE-70: translator: exact within the unit, the nearest effects from others', () => {
  for (const a of P.ALGOS) { const d = P.blank(a.n), c = patch.toCommon(d); assert.equal(hex(patch.fromCommon(c).data), hex(d)); assert.equal(c.kind, 'effect'); if (a.effects.length && !/Sampler|Repeat|Vo Canc|Hum/.test(a.name)) assert.ok(Object.keys(c.effects).length, a.name); }
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ delay: { ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, distortion: { type: 'Fuzz', drive: 0.7 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1250, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.delay.ms, a.c.delay.feedback, a.c.reverb.type, a.c.reverb.seconds, a.c.reverb.preDelayMs, a.c.modulation.type, a.c.modulation.rate, a.c.distortion.type, a.c.distortion.drive], [350, 0.4, 'Plate', 2.5, 30, 'Phaser', 0.3, 'Fuzz', 0.7]); assert.deepEqual(a.c.eq.bands.map((b) => [b.hz, b.gain]), [[100, 5], [500, 0], [1250, -4], [10000, 0]]);
  assert.equal(from({ pitch: { cents: -730, level: 0.5 } }).c.pitch.cents, -730); assert.match(T.summary(from({ chorus: { rate: 0.5 } }).d), /CE/); assert.match(from({}).report.dropped.join(), /all effects are off/);
});

test('SE-70: a drawing for each algorithm, equalizer curves', () => {
  for (const a of P.ALGOS) { assert.ok(patch.galleries[0].draw({ value: a.n }).childNodes.length > 1); assert.ok(patch.groupInfo.Algorithm.draw({ data: P.blank(a.n) })); }
  assert.ok(patch.groupInfo.Equalizer.draw({ data: P.blank(0), set() {} })); assert.equal(patch.groupInfo.Equalizer.draw({ data: P.blank(36), set() {} }), null);
});

test('SE-70: demo unit and complete dump', () => {
  const sim = simulate(), got = def.fullDump.flatMap((s) => { const r = sim.handle(U8(s.bytes(ctx()))); assert.ok(s.entry && r.length && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = def.libraryItems(got); assert.equal(items.length, 101); assert.deepEqual([items[0].object, items[1].name, items[100].label], ['utility', 'Init', 'User patch 100']);
});
