// Boss GT-5: parameters, the chain, pedals and assigns, quick settings, messages, memories, system settings, translator, demo unit.
// Against the unit's own OS in an emulator: tests/boss-gt5-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gt, { _test as T, playMessages, liveMessages, simulate } from '../js/devices/defs/boss-gt5.js';
import * as P from '../js/devices/defs/boss-gt5-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, quick, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} });
const K = (key) => P.PARAMS.find((p) => p.key === key), S = (key) => P.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
function rig(opt) {
  const sim = simulate(opt), told = [], c = ctx();
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, api: { ctx: c, g: { client }, toast: (t) => told.push(t), data: null } };
}

test('GT-5: every byte of a patch has a parameter, and every parameter shows, writes and takes its text', () => {
  assert.equal(P.BLOCKS.at(-1).offset + P.BLOCKS.at(-1).size, P.SIZE);
  const spare = new Set(P.SPARE), bytes = new Set(Array.from({ length: P.CHARS }, (_, i) => P.NAME + i));
  for (const p of P.PARAMS) for (let i = 0; i < (p.size ?? 1); i++) bytes.add(p.offset + i);
  for (const e of P.EFFECTS) if (e.n < 14) bytes.add(3 - (e.n >> 2));
  assert.deepEqual(Array.from({ length: P.SIZE }, (_, i) => i).filter((i) => !bytes.has(i) && !spare.has(i)), []); assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  for (const p of [...P.PARAMS, ...P.SYSTEM_PARAMS]) {
    const d = P.SYSTEM_PARAMS.includes(p) ? P.initSystem() : P.blank(), { min, max } = paramRange(p);
    if (/_(group|min|max)$/.test(p.key)) continue;
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { writeParam(d, p, v); if (/_(lo|hi)$/.test(p.key)) continue; assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank()));
});

test('GT-5: only the settings of the chosen kind show', () => {
  const shown = (key, more) => { const d = P.blank(); for (const [k, v] of Object.entries(more)) set(d, k, v); return P.PARAMS.filter((p) => p.key.startsWith(`${key}_`) && !view(p, d).hidden).length; };
  const n = Array.from({ length: 10 }, (_, m) => shown('mod', { mod_139: m })); assert.ok(new Set(n).size > 4 && n.every((x) => x > 2), n.join());
  assert.notEqual(shown('dd', { dd_20c: 0 }), 0); const d = set(P.blank(), 'dd_20c', 1); assert.ok(view(K('dd_20e'), d).hidden && !view(K('dd_210'), d).hidden);
  assert.equal(formatParam(K('rv_227'), 0), '55.0Hz'); assert.equal(formatParam(K('mod_13f'), 14), 'Tonic');
});

test('GT-5: the chain holds every effect once, and goes one effect after the other', () => {
  const d = P.blank(); set(d, 'chain1', 12); const c = P.chainOf(d); assert.equal(c[0], 12); assert.equal(new Set(c).size, 15); assert.equal(P.chainMessages(ctx(), d).length, 15);
  const { sim, api } = rig(); for (const m of P.chainMessages(api.ctx, d)) sim.handle(U8(m)); assert.deepEqual(P.chainOf(sim.state.temp), c);
  d.fill(3, P.CHAIN, P.CHAIN + 15); assert.equal(new Set(P.chainOf(P.fit(d))).size, 15); assert.ok(patch.groupInfo['Effect Chain'].draw({ data: d }));
});

test('GT-5: pedals and assigns: 126 targets, Min and Max kept inside them, no live message', () => {
  assert.equal(P.TARGETS.length, 126); const d = P.blank();
  for (let t = 0; t < 126; t++) { set(d, 'as1_target', t); d[P.ASSIGN + 4] = d[P.ASSIGN + 5] = 127; const f = P.fit(d), v = P.targetValues(t); assert.ok(get(f, 'as1_min') <= v.max && get(f, 'as1_max') <= v.max, P.TARGETS[t][0]); }
  for (const p of P.PARAMS) if (/^(exp|ctl|as\d)_/.test(p.key) && !/_on$/.test(p.key)) assert.equal(p.send, undefined, p.key);
  assert.ok(liveMessages(d, ctx()).every((m) => m[8] < 3 || m[8] === 5), 'the unit writes blocks 3 and 4 over the sound');
});

test('GT-5: messages: a patch is six and one, the map goes whole, files come back; pauses for delay times', () => {
  const d = T.demoPatch(6), m = T.wholeMessages(d, ctx()); assert.deepEqual([m.length, m.at(-1).slice(6, 10)], [7, [10, 0, 6, 0]]);
  assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  const s = P.initSystem(), sm = T.systemMessages(s, ctx()); assert.equal(sm.reduce((a, x) => a + x.length - 12, 0), P.SYSTEM_SIZE); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s));
  assert.ok(m.slice(0, 6).every((x) => gt.recognise(U8(x)))); assert.ok(!gt.recognise(U8(K('master_22b').send(0, ctx(), d)))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!gt.recognise(bad));
  for (const x of [...m, ...sm, ...liveMessages(d, ctx()), ...gt.requests.flatMap((r) => { const b = r.bytes(ctx()); return Array.isArray(b[0]) ? b : [b]; })]) assert.match(gt.describe(U8(x)), /^GT-5(?!.*undefined)/);
  assert.ok(gt.gapAfter(K('dd_20e').send(0, ctx(), d)) > 700); assert.equal(gt.gapAfter(K('master_22b').send(0, ctx(), d)), 0);
});

test('GT-5: memories: names, Edit plays, Store is read back and refused without MIDI Bulk Load', async () => {
  const { sim, api, told } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHO');
  assert.equal(patch.name(await patch.slots.fetch(api, 1, 120)), P.PRESETS[120]); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp)); assert.equal(P.PRESETS.length, 150);
  assert.deepEqual([0, 99].map((i) => patch.slots.slotLabel(0, i)), ['UG1-1-1', 'UG4-5-5']);
  for (const m of patch.slots.store(0, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(hex(sim.state.user[40]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 40, d), true);
  sim.state.bulkLoad = false; const other = T.demoPatch(3); for (const m of patch.slots.store(0, 40, api.ctx, other)) sim.handle(U8(m)); assert.equal(await patch.slots.stored(api, 0, 40, other), false); assert.match(told[0], /MIDI Bulk Load/);
  api.data = other; await assert.rejects(T.sendWhole(api), /MIDI Bulk Load/); sim.state.bulkLoad = true; await T.sendWhole(api); assert.equal(hex(sim.state.temp), hex(other));
  assert.match(patch.slots.storeQuestion(0, 40, api.ctx, d), /user patch UG.*MIDI Bulk Load/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
});

test('GT-5: quick settings: taken from a patch and put back, stored only into their own effect', async () => {
  const { sim, api } = rig(), d = T.demoPatch(6);
  for (const q of P.QUICK) { const x = P.takeQuick(d, q.kind); quick.setName(x, 'MINE'); assert.equal(hex(P.layQuick(x, Uint8Array.from(d))), hex(d), q.label); assert.equal(quick.name(x), 'MINE'); for (const m of quick.slots.store(q.kind, 3, api.ctx, x)) sim.handle(U8(m)); assert.equal(hex(await quick.slots.fetch(api, q.kind, 3)), hex(P.fitQuick(x)), q.label); }
  const od = P.takeQuick(d, 3); assert.deepEqual(quick.slots.store(5, 0, api.ctx, od), []); assert.equal(await quick.slots.stored(api, 5, 0, od), false); assert.equal(quick.slots.writable(15), false);
});

test('GT-5: system settings: read first, sent whole, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map1_5'), 233); writeParam(d, S('select'), 1); writeParam(d, S('scale3_4'), 31); api.data = d;
  await T.sendSystem(api); assert.equal(hex(sim.state.system), hex(d)); assert.equal(told.length, 1);
  sim.state.bulkLoad = false; writeParam(d, S('pitch'), 1); await assert.rejects(T.sendSystem(api), /MIDI Bulk Load/);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendSystem(api)); assert.equal(sent, 0);
});

test('GT-5: names keep the display\'s own symbols', () => { const d = P.blank(); patch.nameField.set(d, 'Ab→9 ←Ⅱ# too long'); assert.equal(patch.nameField.get(d), 'Ab→9 ←Ⅱ# to'); assert.equal(patch.nameField.send(d, ctx()).length, P.CHARS); });

test('GT-5: translator: exact within the unit, the nearest effects from others', () => {
  for (let i = 0; i < 7; i++) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1200, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.seconds, a.c.modulation.type, a.c.eq.bands[2].gain, a.c.eq.bands[2].q], [0.7, 350, 0.4, 2.5, 'Phaser', -4, 2]); assert.match(a.c.reverb.type, /plate/i); assert.match(a.c.distortion.type, /fuzz/i);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.match(T.summary(b.d), /CS > NS > HR > CE/);
  assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/);
});

test('GT-5: demo unit and complete dump by banks', () => {
  const sim = simulate(), got = gt.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gt.libraryItems(got); assert.equal(items.length, 1 + 75 + 100 + 150); assert.equal(items.at(-1).name, P.PRESETS[149]); assert.equal(items.at(-1).label, 'Preset PG6-5-5');
  sim.state.temp = Uint8Array.from(sim.state.user[4]); const before = hex(sim.state.temp); sim.state.bulkLoad = false; for (const m of playMessages(T.demoPatch(1), ctx())) sim.handle(U8(m)); assert.notEqual(hex(sim.state.temp), before); assert.equal(patch.name(sim.state.temp), 'CLEAN CHO');
});
