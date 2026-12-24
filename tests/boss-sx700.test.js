// Boss SX-700: parameters by type, algorithms, harmonist scales, tempo delays, controls, messages, memories, translator, demo unit.
// Against the unit's own OS in an emulator: tests/boss-sx700-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import sx, { _test as T, playMessages, simulate } from '../js/devices/defs/boss-sx700.js';
import * as P from '../js/devices/defs/boss-sx700-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, names: {} });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
/** The parameter that shows now for a key or for a number of the unit (p44). */
const K = (d, key) => P.PARAMS.find((p) => p.key === key || (p.key.startsWith(`${key}_`) && !view(p, d).hidden));
const get = (d, k) => readParam(d, K(d, k)), set = (d, k, v) => { writeParam(d, K(d, k), v); return d; }, show = (d, k) => { const v = view(K(d, k), d); return formatParam(v, readParam(d, v)); };
const S = (key) => P.SYSTEM_PARAMS.find((p) => p.key === key), all = (alg, types = {}) => { const d = P.blank(); P.setAlgorithm(d, alg); for (const [b, t] of Object.entries(types)) P.setType(d, b, t); return d; };
function rig() {
  const sim = simulate(), told = [];
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, api: { ctx: ctx(), g: { client }, toast: (t) => told.push(t), data: null } };
}

test('SX-700: every parameter of every type shows, writes and takes its text', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length); let n = 0;
  for (const [alg, block] of [[0, 'mod'], [0, 'dly'], [0, 'rev'], [0, 'rss'], [9, 'mod'], [18, 'mod']]) for (const t of P.allowed(all(alg), block)) {
    const start = () => { const d = all(alg, { [block]: t }), w = P.wordOf(d, 87); if (w >= 0) P.put16(d, w, 1); return d; }, words = new Set(); for (const p of P.PARAMS) {
      const d = start(), v = view(p, d); if (v.hidden) continue; words.add(p.offset); if (/^(ctl\d_group|algorithm)$/.test(p.key)) continue;
      for (const x of v.options ? v.options.map(([o]) => o).filter((o) => !(o === 29 && /^p19[2-5]_/.test(p.key))) : [v.min, v.max, (v.min + v.max) >> 1]) { writeParam(d, p, x); n++; assert.equal(readParam(d, p), x, `${p.key} ${x}`); const now = view(p, start()), text = formatParam(now, x); assert.ok(text && !/undefined|NaN/.test(text), `${p.key} ${x}: ${text}`); if (now.parse && !now.options) assert.equal(now.parse(text), x, `${p.key} "${text}"`); }
    }
    const d = all(alg, { [block]: t }); P.rowOf(d, block).forEach((p, k) => { if (p !== 208 && !(p >= 183 && p <= 185) && !(p === 239 && t === 3) && !((p === 189 || p === 238) && t === 7)) assert.ok(words.has(P.WORDS + 2 * (P.BLOCKS[block].at + k)), `${block} ${t}: parameter ${p}`); });
  }
  assert.ok(n > 20000); assert.equal(hex(P.fit(P.blank())), hex(P.blank()));
  for (const p of P.SYSTEM_PARAMS) { const d = P.initSystem(), { min, max } = paramRange(p); for (const v of [min, max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v); } }
});

test('SX-700: only the settings of the chosen type show, with its limits', () => {
  const labels = (d, section, group) => P.PARAMS.filter((p) => p.section === section && p.group === group && !view(p, d).hidden).map((p) => p.label);
  assert.deepEqual(labels(all(0), 'mod', 'Modulation'), ['Effect', 'Type', 'Input', 'Rate', 'Depth', 'Pre delay', 'LFO wave', 'Phase', 'Cross mix', 'Pan L', 'Pan R']);
  assert.deepEqual(labels(all(9, { mod: 9 }), 'mod', 'Modulation'), ['Effect', 'Type', 'Input', 'Mode']);
  const r = all(9, { mod: 8 }); assert.deepEqual(labels(r, 'mod', 'Overdrive'), ['Overdrive']); set(r, 'p182', 1); assert.equal(labels(r, 'mod', 'Overdrive').length, 4);
  const p = all(0, { mod: 4 }); assert.equal(show(p, 'p176'), 'MONO'); assert.ok(K(p, 'p189')); set(p, 'p176', 0); assert.equal(K(p, 'p189'), undefined);
  assert.equal(show(all(0, { rev: 0 }), 'p110'), '10.6m'); assert.equal(show(all(0, { rev: 1 }), 'p110'), '3'); assert.equal(show(all(0, { dly: 1 }), 'p48'), '50%'); assert.equal(show(all(18), 'p52'), 'Pitch shifter');
});

test('SX-700: algorithms: their types, the units, and a drawing each', () => {
  const d = all(0, { dly: 6, rss: 3 }); assert.deepEqual(view(K(d, 'p142'), d).options.map((o) => o[0]), [0, 1, 2, 3, 4]); P.setAlgorithm(d, 9); assert.equal(P.typeOf(d, 'dly'), 0); assert.equal(P.typeOf(d, 'rss'), 0); assert.equal(view(K(d, 'p142'), d).options.length, 10);
  P.setAlgorithm(d, 18); assert.deepEqual([P.typeOf(d, 'mod'), P.typeOf(d, 'dly'), P.unitsOf(d)], [10, 7, [0, 1, 3, 2, 4]]); assert.ok(view(K(d, 'unit1'), d).hidden); P.setAlgorithm(d, 9); assert.equal(P.typeOf(d, 'mod'), 7);
  const u = all(0); set(u, 'unit1', 4); assert.deepEqual(P.unitsOf(u), [4, 3, 1, 2, 0]);
  for (let a = 0; a < 19; a++) assert.ok(patch.groupInfo.Chain.draw({ data: all(a) }).childNodes.length > 5); assert.ok(patch.groupInfo.EQ.draw({ data: u }));
  u[P.ALGORITHM] = 77; P.put16(u, P.BLOCKS.rev.type, 8); assert.equal(P.typeOf(P.fit(u), 'rev'), 0); assert.equal(P.fit(u)[P.ALGORITHM], 0);
});

test('SX-700: a type starts afresh; a control on a setting that is gone goes back to the output level', () => {
  const d = all(0); set(d, 'ctl1_target', 152); set(d, 'ctl2_target', 141); set(d, 'p143', 90); P.setType(d, 'mod', 2); assert.equal(get(d, 'p143'), 50); assert.equal(get(d, 'ctl1_target'), 28); assert.equal(get(d, 'ctl2_target'), 141); assert.equal(show(d, 'ctl1_max'), '199');
  set(d, 'ctl1_target', 36); assert.equal(show(d, 'ctl1_min'), '200 Hz'); assert.equal(show(d, 'ctl1_max'), '8.00 kHz'); set(d, 'ctl1_group', 4); assert.equal(get(d, 'ctl1_target'), 24);
  assert.ok(!P.targetsOf(all(0, { dly: 4 })).includes(47)); assert.ok(P.targetsOf(all(0, { dly: 2 })).includes(47)); assert.ok(!P.targetsOf(all(18)).includes(60));
});

test('SX-700: harmonist: the interval sets its notes, a note of your own makes it USER', () => {
  const d = all(0, { mod: 3 }); set(d, 'p192', 16); assert.equal(show(d, 'p192'), '+3rd'); assert.deepEqual([...d.slice(P.SCALE, P.SCALE + 12)], [28, 27, 27, 27, 27, 28, 27, 28, 27, 27, 28, 27]); assert.equal(hex(d.slice(P.SCALE, P.SCALE + 12)), hex(d.slice(P.SCALE + 12, P.SCALE + 24)));
  assert.deepEqual(P.scaleOf(1, 9, 18), P.scaleOf(0, 0, 18), 'A minor has the notes of C major'); set(d, 'note2_3', 40); assert.equal(show(d, 'p192'), 'USER'); assert.equal(show(d, 'note2_3'), 'G (+16)'); set(d, 'p191', 2); assert.equal(show(d, 'p192'), '+3rd');
  assert.equal(K(all(0), 'note1_0'), P.PARAMS.find((p) => p.key === 'note1_0')); assert.ok(view(K(d, 'note1_0'), all(0)).hidden);
});

test('SX-700: delay times: from the tempo, and four that share 1400 ms', () => {
  const d = all(0, { dly: 2 }); assert.equal(K(d, 'p91'), undefined); set(d, 'p87', 1); set(d, 'p91', 3); assert.equal(show(d, 'p47'), '166.6ms'); set(d, 'p86', 60); assert.equal(show(d, 'p47'), '333.3ms'); set(d, 'p47', 500); assert.equal(show(d, 'p91'), 'Time as set'); assert.equal(K(d, 'p47').send(1, ctx(), d).length, 2); set(d, 'p92', 8); set(d, 'p86', 25); assert.equal(show(d, 'p48'), '1400.0ms');
  const q = all(0, { dly: 4 }); for (const [p, v] of [['p47', 2000], ['p48', 2000], ['p49', 2000]]) set(q, p, v); assert.equal(view(K(q, 'p50'), q).max, 8000); assert.equal(K(q, 'p50').send(1, ctx(), q).length, 6); 
  P.put16(q, 73, 14000); const f = P.fit(q); assert.equal([70, 71, 72, 73].reduce((a, w) => a + P.get16(f, w), 0), 14000);
});

test('SX-700: messages: a patch is five and one that takes it; files come back', () => {
  const d = T.demoPatch(5), m = playMessages(d, ctx()); assert.deepEqual(m.map((x) => x.length - 10), [128, 128, 128, 128, 76, 1]); assert.deepEqual(m.map((x) => x.slice(5, 8)), [[32, 0, 0], [32, 1, 0], [32, 2, 0], [32, 3, 0], [32, 4, 0], [97, 1, 0]]);
  assert.equal(hex(K(d, 'p28').send(0, ctx(), d)), hex([0xf0, 0x41, 0, 0x7a, 0x12, 96, 0, 0x74, 0, 0, 6, 4, 34, 0xf7]));
  assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  const s = P.initSystem(); for (const list of [T.systemMessages(s, ctx()), T.systemDump(s, ctx())]) assert.equal(hex(system.fromSyx(list.map(U8)).slice(0, 5)), hex(s.slice(0, 5))); assert.equal(T.systemMessages(s, ctx())[0].length, 15, 'a longer one is ignored');
  assert.ok(m.slice(0, 5).every((x) => sx.recognise(U8(x)))); assert.ok(!sx.recognise(U8(K(d, 'p28').send(0, ctx(), d)))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!sx.recognise(bad));
  for (const x of [...m, ...T.systemMessages(s, ctx()), ...patch.slots.store(0, 5, ctx(), d), ...sx.requests.map((r) => r.bytes(ctx()))]) assert.match(sx.describe(U8(x)), /^SX-700(?!.*(undefined|data at))/);
  patch.nameField.set(d, 'Ab→9· and too long'); assert.equal(patch.nameField.get(d), 'Ab→9· and too lo');
});

test('SX-700: memories: names, Edit plays, Store is read back', async () => {
  const { sim, api } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'WIDE CHORUS'); assert.equal(patch.slots.slotLabel(1, 4), 'P005');
  assert.equal(hex(await patch.slots.fetch(api, 1, 4)), hex(sim.state.preset[4])); assert.equal(hex(sim.state.temp), hex(sim.state.preset[4])); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp));
  for (const m of patch.slots.store(0, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(hex(sim.state.user[40]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 40, d), true); assert.equal(await patch.slots.stored(api, 0, 41, T.demoPatch(3)), false);
  assert.match(patch.slots.storeQuestion(0, 40, api.ctx, d), /user patch U041/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
  const p = K(d, 'p28'), e = Uint8Array.from(sim.state.temp); writeParam(e, p, 33); sim.handle(U8(p.send(33, ctx(), e))); assert.equal(hex(sim.state.temp), hex(e));
});

test('SX-700: system settings: read first, sent, checked; program change receive only shown', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map3'), 150); writeParam(d, S('contrast'), 3); d[5] = 0; api.data = d; await T.sendSystem(api);
  assert.equal(told.length, 1); assert.deepEqual([sim.state.system[4], sim.state.system[5]], [3, 1]); assert.equal(formatParam(S('map3'), readParam(d, S('map3'))), 'P023'); assert.ok(S('receive').readOnly);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendSystem(api)); assert.equal(sent, 0);
});

test('SX-700: translator: exact within the unit, the nearest effects from others', () => {
  for (let i = 0; i < 8; i++) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ delay: { ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 400, gain: 5 }, { kind: 'peak', hz: 1260, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.delay.ms, a.c.delay.feedback, a.c.reverb.type, a.c.reverb.seconds, a.c.modulation.type, a.c.modulation.rate, a.c.eq.bands[1], a.c.eq.bands[0].gain], [350, 0.4, 'Plate', 2.5, 'Phaser', 0.3, { name: 'Mid', kind: 'peak', hz: 1260, gain: -4, q: 2 }, 5]);
  assert.equal(from({ pitch: { cents: -730, level: 0.5 } }).c.pitch.cents, -730); const r = from({ modulation: { type: 'Rotary', rate: 0.5, level: 1 } }); assert.equal(r.d[P.ALGORITHM], 9); assert.match(T.summary(r.d), /Rotary/);
  assert.match(from({ distortion: { type: 'Fuzz', level: 1 } }).report.dropped.join(), /distortion/);
});

test('SX-700: demo unit and complete dump by banks', () => {
  const sim = simulate(), got = sx.fullDump.flatMap((s) => { const r = sim.handle(U8(s.bytes(ctx()))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = sx.libraryItems(got); assert.equal(items.length, 257); assert.deepEqual([items[0].object, items[2].name, items[256].label], ['system', 'WIDE CHORUS', 'Preset P128']);
  sim.handle(U8([0xc0, 4])); assert.equal(patch.name(sim.state.temp), 'PLATE');
});
