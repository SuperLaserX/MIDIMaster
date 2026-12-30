// Boss GT-6B, made from Roland's MIDI implementation and the owner's manual: parameters, the chain, pedals and assigns, quick settings,
// phrases, messages, memories, system settings, translator, demo unit. No operating system was at hand: nothing here was compared with one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gt, { _test as T, T as TR } from '../js/devices/defs/boss-gt6b.js';
import { P, QK, SY, PATCHES, QUICK_NAMES, SLAP, patchLabel } from '../js/devices/defs/boss-gt6b-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, quick, phrase, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} }), range = (n) => Array.from({ length: n }, (_, i) => i);
const K = (key) => P.byKey.get(key), S = (key) => SY.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
const target = (name) => P.TARGETS.findIndex(([t]) => t === name);
function rig(opt) {
  const sim = gt.simulate(opt), told = [], c = ctx(); let asked = 0;
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { asked++; let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, asked: () => asked, put: (msgs) => { for (const m of msgs) sim.handle(U8(m)); }, api: { ctx: c, g: { client }, toast: (t) => told.push(t), data: null } };
}

test('GT-6B: every byte of a patch has a parameter but the reserved ones, and every parameter shows, writes and takes its text', () => {
  assert.equal(P.SIZE, 396); const bytes = new Set([...range(P.CHARS).map((i) => P.NAME + i), ...P.spec.recall.map(P.at)]);
  for (const p of P.PARAMS) for (let i = 0; i < (p.size ?? 1); i++) bytes.add(p.offset + i);
  const reserved = [0x105, 0x106, 0x10a, 0x10b, 0x641, 0x642, 0x66a, 0x66b, 0x66c, 0x66d, 0x80a, 0x812, 0x817, 0x818].map(P.at);
  assert.deepEqual(range(P.SIZE).filter((i) => !bytes.has(i)), reserved);
  const all = new Set(); for (const p of SY.SYSTEM_PARAMS) for (let i = 0; i < (p.size ?? 1); i++) all.add(p.offset + i); assert.equal(all.size, SY.SYSTEM_SIZE); assert.equal(SY.SYSTEM_SIZE, 653);
  for (const p of [...P.PARAMS, ...SY.SYSTEM_PARAMS, ...SLAP.params]) {
    if (/_(group|min|max)$/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
    const d = SY.SYSTEM_PARAMS.includes(p) ? SY.initSystem() : SLAP.params.includes(p) ? SLAP.init() : P.blank(), { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(SY.fitSystem(SY.initSystem())), hex(SY.initSystem())); assert.deepEqual([...P.blank().slice(P.at(0xf00), P.at(0xf00) + 4)], [0, 2, 4, 6]);
});

test('GT-6B: only the settings of the chosen kind show; reverb and delay show together with R&D', () => {
  const shown = (tag, more) => { const d = P.blank(); for (const [k, v] of Object.entries(more)) set(d, k, v); return P.PARAMS.filter((p) => p.tag === tag && !/_(on|kind)$/.test(p.key) && !view(p, d).hidden).length; };
  const KINDS = ['PH', 'FL', 'HR', 'PS', 'PB', '2CE', 'ASL', 'SDD', 'VB', 'HU', 'TR', 'SYN'];
  assert.deepEqual(KINDS.map((t, m) => shown(t, { fx2_kind: m })), [7, 7, 7, 8, 5, 9, 7, 3, 4, 7, 4, 12]); assert.deepEqual([shown('HR', { fx2_kind: 2, hr_voice: 1 }), shown('PS', { fx2_kind: 3, ps_voice: 1 }), shown('SYN', { fx2_kind: 11, syn_bend: 1 })], [10, 13, 15]);
  assert.deepEqual(['OCT', 'EHR', 'SG', 'DEF', 'RM'].map((t, m) => shown(t, { fx1_kind: m })), [2, 3, 2, 4, 4]); assert.deepEqual([0, 1, 2, 3].map((v) => shown('CS', { cs_type: v })), [5, 4, 4, 6]);
  assert.deepEqual([0, 1, 2, 3].map((v) => ['RV', 'DD', 'SOS'].map((t) => shown(t, { rds_kind: v }))), [[7, 0, 0], [0, 6, 0], [7, 6, 0], [0, 0, 4]]);
  assert.deepEqual(range(6).map((v) => shown('PRE', { pre_type: v })), [9, 8, 7, 8, 8, 10]);
  const d = P.blank(); set(d, 'ce_rate', 107); assert.equal(show(d, 'ce_rate'), 'BPM 1/4'); set(d, 'dd_dlytime', 70); assert.equal(show(d, 'dd_dlytime'), '1400ms'); set(d, 'dd_dlytime', 71); assert.equal(show(d, 'dd_dlytime'), 'BPM 1/16'); assert.equal(paramRange(K('dd_dlytime')).max, 0x53);
  assert.equal(paramRange(K('sdd_dlytime')).max, 3 * 128 + 0x17); assert.equal(paramRange(K('hr_hr1_pre_delay')).max, 2 * 128 + 0x33); assert.equal(formatParam(K('hr_hr1_harm'), 14), 'Unison'); assert.equal(formatParam(K('sos_tempo'), 101), 'BPM');
});

test('GT-6B: the chain holds twelve effects once each and goes as one message', () => {
  const d = P.blank(); set(d, 'chain1', 9); const c = P.chainOf(d); assert.equal(c[0], 9); assert.equal(new Set(c).size, 12);
  const { sim, put } = rig(), m = K('chain1').send(0, ctx(), d); assert.equal(m.length, 24); put([m]); assert.deepEqual(P.chainOf(sim.state.temp), c);
  d.fill(3, P.CHAIN, P.CHAIN + 12); assert.equal(new Set(P.chainOf(P.fit(d))).size, 12); assert.ok(patch.groupInfo['Effect Chain'].draw({ data: d })); assert.equal(patch.groupInfo.Equalizer.eq.bands.length, 3);
});

test('GT-6B: 219 targets with the numbers of the MIDI document; one setting a message', () => {
  assert.equal(P.TARGETS.length, 219); const d = P.blank();
  for (const [t, n] of [['CL: On/Off', 0], ['FX1: On/Off', 0x0a], ['TW: Mode', 0x1d], ['PRE: Response', 0x37], ['SPK: Type', 0x43], ['EQ: Level', 0x51], ['FL: Low Cut', 0x61], ['FL: Level', 0x62], ['2CE: Xover Freq', 0x7a], ['ASL: Attack', 0x87], ['SYN: Pedal Position', 0xaf], ['REV: Type', 0xb9], ['SOS: Playback Level', 0xca], ['MST: Effect Level', 0xce], ['FV: Level', 0xd0], ['BYPASS On/Off', 0xd1], ['Effect Level Dec2', 0xda]]) assert.equal(target(t), n, t);
  assert.ok(!P.TARGETS.some(([t]) => /^(WH|PB):|Link Preamp|Bypass EXP/.test(t)));
  for (const t of range(219)) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const v = P.targetValues(t); assert.deepEqual([get(d, 'as1_min'), get(d, 'as1_max')], [v.min, v.max], P.TARGETS[t][0]); assert.ok(!/undefined/.test(show(d, 'as1_max') + show(d, 'as1_target'))); }
  const go = K('as1_target').send(0, ctx(), d); assert.deepEqual(go.slice(0, 3).map((m) => [m[9], m.length]), [[2, 14], [4, 14], [6, 14]], 'target, Min and Max'); assert.equal(K('as1_min').send(0, ctx(), d).length, 2);
  const live = T.playMessages(d, ctx()); assert.ok(live.every((m) => m[5] === 0x12 && m[6] === 0x0b)); assert.ok(live.every((m) => m.length <= 14 || [10, 11].includes(m[8])), 'only the chain and the name are longer');
  const sent = new Set(live.map((m) => m[8] * 256 + m[9])); assert.ok(P.spec.recall.every((x) => !sent.has(x)), 'nothing recalls a quick setting'); assert.equal(new Set(live.map((m) => `${m[8]}:${m[9]}`)).size, live.length);
  set(d, 'as1_lo', 100); set(d, 'as1_hi', 50); assert.ok(get(d, 'as1_lo') < get(d, 'as1_hi')); assert.equal(paramRange(K('as1_source')).max, 0x44);
});

test('GT-6B: messages: a patch is 24, files come back', () => {
  const d = T.demoPatch(6), m = T.patchMessages(d, ctx(), T.TEMP); assert.equal(m.length, 24); assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  assert.equal(hex(m[0].slice(0, 10)), 'f0410000501' + '20a000000'); const s = SY.initSystem(), sm = T.systemMessages(s, ctx()); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.equal(sm.length, 4 + 4 + 29 + 2 + 3);
  assert.ok([...m, ...sm].every((x) => gt.recognise(U8(x)))); assert.ok(!gt.recognise(U8(T.playMessages(d, ctx())[0]))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!gt.recognise(bad));
  for (const x of [...m, ...sm, ...T.playMessages(d, ctx()), T.phraseRequest(ctx()), ...gt.requests.flatMap((r) => { const b = r.bytes(ctx()); return Array.isArray(b[0]) ? b : [b]; })]) assert.match(gt.describe(U8(x)), /^GT-6B(?!.*undefined)/);
});

test('GT-6B: memories: labels, names, Edit plays, Store is read back and refused without Bulk Load', async () => {
  const { sim, api, told, put } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHORUS'); assert.equal(await patch.slots.fetchName(api, 1, 3), 'PRESET 4'); assert.equal(patch.slots.names(1), null, 'the preset names are read');
  assert.deepEqual([0, 3, 4, 36, 39, 40, 79, 80, 119].map(patchLabel), ['U1-1', 'U1-4', 'U2-1', 'U0-1', 'U0-4', 'u1-1', 'u0-4', 'P1-1', 'P0-4']); assert.equal(PATCHES.values.length, 120);
  put(patch.slots.store(0, 79, api.ctx, d)); assert.equal(hex(sim.state.user[79]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 79, d), true);
  sim.state.bulkLoad = false; const other = T.demoPatch(3); put(patch.slots.store(0, 79, api.ctx, other)); assert.equal(await patch.slots.stored(api, 0, 79, other), false); assert.match(told[0], /Bulk Load/); await assert.rejects(patch.fetch(api), /UTILITY, then PARAMETER/);
  put(patch.sendAll.build(other, api.ctx)); assert.equal(hex(sim.state.temp), hex(other), 'played on every page'); assert.match(patch.slots.storeQuestion(0, 79, api.ctx, d), /user patch u0-4.*Bulk Load/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
});

test('GT-6B: quick settings: presets only; one goes into its own effect', async () => {
  const { api, asked, sim } = rig(), d = T.demoPatch(6); assert.deepEqual(QK.QUICK.map((q) => q.size), [9, 5, 9, 6, 14, 5, 10, 19, 6, 17, 7, 7, 10]); assert.deepEqual(QK.QUICK.map((q) => q.presets), QUICK_NAMES.map((n) => n.length)); assert.ok(QUICK_NAMES.flat().every((n) => n.length <= 12));
  for (const q of QK.QUICK) { const x = QK.takeQuick(d, q.kind); quick.setName(x, 'MINE'); assert.equal(hex(QK.layQuick(x, U8(d))), hex(d), q.label); assert.equal(hex(QK.decodeQuick(q.kind, QK.encodeQuick(x))), hex(x.slice(1, 1 + q.size)), q.label); assert.equal(hex(quick.fromSyx(T.quickMessages(x, ctx(), 0).map(U8))), hex(x), q.label); }
  assert.ok(quick.slots.banks.every(([bank]) => !quick.slots.writable(bank))); await quick.slots.fetch(api, 14, 0); const n = asked(); for (const i of range(4)) await quick.slots.fetch(api, 14, i); assert.equal(asked(), n, 'one answer holds them all');
  const x = QK.takeQuick(set(set(set(U8(d), 'fx2_kind', 6), 'asl_attack', 33), 'asl_effect_level', 44), 7); assert.deepEqual([...x.slice(1, 9)], [6, 0, 1, 50, 50, 33, 0, 44], 'a byte between Attack and Effect Level');
  api.data = x; api.ctx.data = { patch: d }; await quick.actions[0].run(api); assert.deepEqual([get(d, 'fx2_kind'), get(d, 'asl_effect_level'), get(sim.state.temp, 'asl_effect_level')], [6, 44, 44]);
});

test('GT-6B: phrases: 24 steps of four settings, End from the second step on', async () => {
  const { api, put } = rig(), d = SLAP.init(); assert.equal(phrase.params.length, 96); assert.equal(hex(SLAP.fit(d)), hex(d)); d[1] = 7; assert.equal(SLAP.fit(d)[1], 6); d[1] = 2;
  assert.equal(phrase.groupInfo.Phrase.steps.end(d), 8); put(phrase.slots.store(0, 9, api.ctx, d)); assert.equal(await phrase.slots.stored(api, 0, 9, d), true); assert.equal(hex(phrase.fromSyx([U8(phrase.toSyx(d, ctx()))])), hex(d));
  const m = phrase.slots.store(0, 9, api.ctx, d)[0]; assert.equal(hex(m.slice(6, 10)), '02051200', 'User 10'); assert.equal(m.length, 12 + 96);
});

test('GT-6B: system settings: read first, sent whole, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map0_5'), 119); writeParam(d, S('prog'), 1); writeParam(d, S('extent'), 12); writeParam(d, S('scale29_4'), 31); writeParam(d, S('wah3_presence'), 10); writeParam(d, S('od2_type'), 5); api.data = d; assert.equal(formatParam(S('extent'), 12), 'u3');
  await T.sendSystem(api); assert.equal(hex(sim.state.system), hex(d)); assert.equal(told.length, 1); sim.state.bulkLoad = false; await assert.rejects(T.sendSystem(api), /Bulk Load/);
});

test('GT-6B: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(7)) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 357, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1000, gain: -4, q: 2 }, { kind: 'highshelf', hz: 8000, gain: 3 }] } });
  assert.equal(get(a.d, 'rds_kind'), 2, 'reverb and delay together'); assert.deepEqual([a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.seconds, a.c.modulation.type], [0.7, 357, 0.4, 2.5, 'Phaser']); assert.deepEqual(a.c.eq.bands.map((b) => [b.hz, b.gain]), [[95, 5], [1000, -4], [8000, 3]]); assert.match(a.c.reverb.type, /plate/i); assert.match(a.c.distortion.type, /fuzz/i);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'limiter' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.equal(b.c.dynamics.stages[0].type, 'limiter'); assert.equal(TR.summary(b.d), 'CL > NS > P.S > CE');
  assert.match(from({ delay: { ms: 2000, level: 0.5 } }).report.approximated.join(), /1400 ms/); assert.equal(from({ modulation: { type: 'Auto pan' } }).c.modulation.type, 'Auto pan'); assert.equal(get(from({ delay: { ms: 100, level: 1 } }).d, 'rds_kind'), 1); assert.match(from({ modulation: { type: 'Flanger' }, pitch: { cents: 100 } }).report.dropped.join(), /in use/);
});

test('GT-6B: demo unit and complete dump by banks', () => {
  const sim = gt.simulate(), got = gt.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gt.libraryItems(got); assert.equal(items.length, 1 + 10 + QK.QUICK.reduce((n, q) => n + q.presets, 0) + 80 + 40); assert.equal(items.at(-1).label, 'Preset P0-4');
});
