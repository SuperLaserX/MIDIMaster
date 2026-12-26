// Boss GT-100: parameters, the chain, FX by type, assigns, messages, memories, system settings, translator, demo unit. Against the unit's
// own OS in an emulator: tests/boss-gt100-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { identityTakes } from '../js/devices/identify.js';
import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gt, { P, T as TR, patchName, _test as T } from '../js/devices/defs/boss-gt100.js';
import * as D from '../js/devices/defs/boss-gt100-data.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} }), range = (n) => Array.from({ length: n }, (_, i) => i);
const K = (key) => P.byKey.get(key), S = (key) => P.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
const shown = (d, re) => P.PARAMS.filter((p) => re.test(p.key) && !view(p, d).hidden).map((p) => p.label);
function rig() {
  const sim = gt.simulate(), told = [], sent = [];
  const client = { send: async (m) => { sent.push(m); sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); complete(); } };
  return { sim, told, sent, put: (msgs) => { for (const m of msgs) sim.handle(U8(m)); }, api: { ctx: ctx(), g: { client, ctx: {} }, toast: (t) => told.push(t), data: null } };
}

test('GT-100: every parameter shows, writes and takes its text; the unused places are the unit\'s', () => {
  assert.equal(P.SIZE, 2108); assert.equal(P.KNOWN.filter((x) => x).length, 2108 - 527); assert.equal(P.SYSTEM_KNOWN.filter((x) => x).length, 1576 - 231);
  for (const p of [...P.PARAMS, ...P.SYSTEM_PARAMS]) {
    if (/_(group|target_min|target_max)$|^chain_/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
    const { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { const d = P.SYSTEM_PARAMS.includes(p) ? P.initSystem() : P.blank(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN|[\n\x00-\x1f]/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} ${t}`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(P.fitSystem(P.initSystem())), hex(P.initSystem()));
  for (const l of [P.PARAMS, P.SYSTEM_PARAMS]) { const seen = new Set(); for (const p of l) { if (/^chain_/.test(p.key)) continue; for (let i = 0; i < (p.size ?? 1); i++) { const k = `${p.offset + i}${/group$/.test(p.key) ? 'g' : ''}`; assert.ok(!seen.has(k), p.key); seen.add(k); } } }
});

test('GT-100: only the settings of the chosen type show', () => {
  const d = P.blank(), one = D.FX_KINDS.map(([, a, , rows], k) => (a == null ? 0 : shown(set(P.blank(), 'fx1_type', k), /^fx1_(?!on$|type$)/).length));
  assert.deepEqual(one, [7, 7, 6, 5, 6, 7, 11, 11, 5, 5, 3, 7, 8, 7, 3, 8, 6, 3, 7, 8, 8, 4, 7, 3, 6, 5, 5, 4, 8, 10, 6, 4, 9, 0, 0]); assert.equal(K('fx1_type').options.length, 33); assert.equal(K('fx2_type').options.length, 35);
  assert.deepEqual(shown(set(P.blank(), 'fx2_type', 33), /^fx2_tera/), ['Mode', 'Spread time', 'Feedback', 'Tone', 'Effect level', 'Direct mix', 'Hold']);
  set(d, 'fx1_type', 16); set(d, 'fx1_harmonist_hr1_harmony', 29); assert.equal(shown(d, /^fx1_harmonist_hr1/).length, 16); assert.equal(show(d, 'fx1_harmonist_hr1_c'), '0 (C)'); set(d, 'fx1_harmonist_hr1_fs', 31); assert.equal(show(d, 'fx1_harmonist_hr1_fs'), '+7 (Db)');
  assert.deepEqual(range(10).map((t) => shown(set(d, 'dly_type', t), /^dly_/).length), [7, 8, 7, 12, 12, 12, 7, 7, 7, 9].map((n, i) => (i > 2 && i < 6 ? n : n)));
  assert.ok(view(K('od_custom_type'), d).hidden); set(d, 'od_type', 21); assert.ok(!view(K('od_custom_type'), d).hidden); set(d, 'pre_a_type', 25); assert.ok(!view(K('pre_a_custom_edge'), d).hidden && view(K('pre_b_custom_edge'), d).hidden);
  assert.deepEqual(range(6).map((t) => shown(set(d, 'acc_type', t), /^(sb|lb|rm|tw|wp|fb)_/).length), [3, 4, 6, 3, 3, 8]); assert.equal(K('od_type').options.at(-1)[1], 'CUSTOM'); assert.equal(K('dly_delay_time').parse('BPM 1/4'), 2007); assert.equal(formatParam(K('fx1_pitch_shifter_ps1_pre_delay'), 110), '110ms');
});

test('GT-100: the chain keeps every element once, and divider, channel B and mixer in their order; it goes whole', () => {
  const d = P.blank(); assert.deepEqual(P.chainOf(d), D.CHAIN_ORDER); const { sim, put } = rig();
  set(d, 'chain_reverb', 0); assert.equal(P.chainOf(d)[0], 9); assert.ok(P.validChain(P.chainOf(d))); set(d, 'chain_divider', 19); assert.ok(P.chainOf(d).indexOf(17) < P.chainOf(d).indexOf(18), 'refused'); assert.ok(view(K('chain_divider'), d).options.length < 20);
  for (const e of range(20)) for (const i of P.placesFor(P.chainOf(d), e)) assert.ok(P.validChain(P.moved(P.chainOf(d), e, i)));
  const m = K('chain_reverb').send(0, ctx(), d); assert.equal(m.length, 33); put([m]); assert.deepEqual(P.chainOf(sim.state.live), P.chainOf(d)); d.fill(3, P.CHAIN, P.CHAIN + 20); assert.deepEqual(P.chainOf(P.fit(d)), D.CHAIN_ORDER); assert.ok(patch.groupInfo.Place.draw({ data: d }));
});

test('GT-100: assigns: 685 targets, a new one takes its whole range', () => {
  assert.equal(P.TARGETS.length, 685); const d = P.blank(), free = range(685).filter((i) => !D.REFUSED.includes(i)); assert.equal(new Set(free.map((i) => `${P.TARGETS[i].category}: ${P.TARGETS[i].label}`)).size, 679, 'every target has its own name');
  for (const t of free) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const [, , lo, hi] = P.TARGETS[t].row; assert.deepEqual([get(d, 'as1_target_min'), get(d, 'as1_target_max')], [lo, hi]); assert.ok(!/undefined/.test(show(d, 'as1_target_max') + show(d, 'as1_target'))); }
  assert.deepEqual([0, 7, 97, 304, 624, 684].map((t) => `${P.TARGETS[t].category}: ${P.TARGETS[t].label}`), ['COMP: On', 'OD/DS: Type', 'FX1: Type', 'FX2: Type', 'TUNER: On', 'FX2: 2X2 CHORUS: Direct mix']);
  set(d, 'as1_target', 304); writeParam(d, view(K('as1_target_max'), d), 34); assert.equal(show(d, 'as1_target_max'), 'TERA ECHO', 'in the order of the unit\'s list'); set(d, 'as8_group', P.CATEGORIES.indexOf('REVERB')); assert.equal(show(d, 'as8_target'), 'On');
  set(d, 'as1_target', 0); d[P.assignAt(0) + 9] = 90; d[P.assignAt(0) + 10] = 20; d[P.assignAt(0) + 1] = 5; d[P.assignAt(0) + 2] = 3; const f = P.fit(d); assert.deepEqual([get(f, 'as1_active_from'), get(f, 'as1_active_to'), get(f, 'as1_target')], [19, 20, 6]);
  assert.equal(K('as1_target').send(0, ctx(), d).length, 19); assert.equal(K('sc1_function').options.length, 36, 'the last three functions are refused here'); assert.equal(K('ctl_function').options.length, 37);
});

test('GT-100: messages of at most 242 bytes; files come back; names', () => {
  const d = T.demoPatch(6), m = T.patchMessages(d, ctx()), s = P.initSystem(), sm = T.systemMessages(s, ctx()); assert.ok([...m, ...sm].every((x) => x.length <= 242 + 13)); assert.equal(m.length, 10); assert.equal(sm.length, 8);
  assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete'); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.ok([...m, ...sm].every((x) => gt.recognise(U8(x))));
  for (const x of [...m, ...sm, ...gt.requests.flatMap((r) => { const b = r.bytes(ctx()); return Array.isArray(b[0]) ? b : [b]; })]) assert.match(gt.describe(U8(x)), /^GT-100(?!.*undefined)/);
  const f = patch.nameField; assert.equal(f.length, 55); f[0].set(d, 'My patch'); assert.equal(patch.name(d), 'My patch'); f[1].set(d, 'SOFT COMP'); assert.equal(f[1].get(d), 'SOFT COMP'); assert.equal(f[1].send(d, ctx()).length, 12 + 13); assert.equal(f[54].label, 'FX: OVERTONE');
  const store = patch.slots.store(0, 3, ctx(), d).map(U8); assert.deepEqual(store.map((x) => gt.gapAfter(x)).filter((x) => x), [500]); assert.equal(gt.gapAfter(store.at(-1)), 500); assert.equal(gt.gapAfter(U8(m.at(-1))), 0);
});

test('GT-100: memories: names, Edit selects, Store is read back; the editor mode is left again', async () => {
  const { sim, api, sent, put } = rig(); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHORUS'); assert.equal(await patch.slots.fetchName(api, 1, 199), 'PRESET 200');
  assert.equal(patch.name(await patch.slots.fetch(api, 0, 2)), 'BIG LEAD'); assert.equal(sim.state.number, 2); assert.equal(sim.state.editor, 0); assert.equal(patch.name(await patch.slots.fetch(api, 1, 5)), 'PRESET 6'); assert.equal(sim.state.number, 205);
  assert.deepEqual([[0, 0], [0, 199], [1, 0], [1, 199]].map((x) => patch.slots.slotLabel(...x)), ['U01-1', 'U50-4', 'P01-1', 'P50-4']); assert.equal(patchName(4), 'U02-1');
  const d = T.demoPatch(5); put(patch.slots.store(0, 135, api.ctx, d)); assert.equal(hex(sim.state.user[135]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 135, d), true); assert.equal(await patch.slots.stored(api, 0, 134, d), false);
  const [on, off] = patch.actions; assert.ok(on.available(api.g) && !off.available(api.g)); await on.run(api); assert.equal(sim.state.editor, 1); assert.ok(off.available(api.g)); await patch.slots.play(api, 0, 7); assert.equal(sim.state.editor, 1, 'still following'); await off.run(api); assert.equal(sim.state.editor, 0);
  assert.ok(sent.every((m) => m[7] !== 0x7f || (m[8] === 0 && m[9] === 0 && m[10] === 1)), 'no other command is sent'); assert.ok(identityTakes({ sysex: '41' }, gt, sim.handle(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
  const live = patch.receive(U8(K('dly_on').send(1, ctx(), set(P.blank(), 'dly_on', 1))), P.blank()); assert.equal(get(live, 'dly_on'), 1);
});

test('GT-100: system settings and program map', async () => {
  const { sim, api, put } = rig(), d = await system.fetch(api); assert.equal(hex(d), hex(P.initSystem())); assert.equal(readParam(d, S('map_140')), 112); assert.equal(readParam(d, S('map_120')), 99);
  writeParam(d, S('map_300'), 399); writeParam(d, S('sys3b_type'), 25); writeParam(d, S('play_bank_range_from'), 60); writeParam(d, S('play_bank_range_to'), 80); writeParam(d, S('knob_knob_1'), 82); put(system.sendAll.build(d, api.ctx)); assert.equal(hex(sim.state.system), hex(d));
  assert.equal(view(S('play_bank_range_from'), d).options.length, 81); assert.equal(formatParam(S('knob_knob_1'), 82), 'DELAY'); assert.deepEqual(S('map_300').send(0, ctx(), d).slice(7, 11), [0, 2, 5, 88]); put([S('sys3b_type').send(0, ctx(), d)]);
  const bad = Uint8Array.from(d); writeParam(bad, { ...S('play_bank_range_from'), min: 0 }, 99); assert.ok(readParam(P.fitSystem(bad), S('play_bank_range_from')) <= 80); assert.equal(P.SYSTEM_PARAMS.filter((p) => /^sys/.test(p.key)).length, 6 * 32);
});

test('GT-100: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(8)) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  for (const type of ['Uni-V', 'Auto pan', 'Tremolo', 'Rotary', 'Flanger', 'Phaser', 'Vibrato', 'Wah', 'Chorus']) assert.equal(from({ modulation: { type, rate: 0.5, depth: 0.5, level: 1 } }).c.modulation.type, type);
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 357, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 3000, q: 2, gain: -4 }] } });
  assert.deepEqual([a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.seconds, a.c.reverb.type, a.c.eq.bands[2].gain, a.c.eq.bands[2].q], [0.7, 357, 0.4, 2.5, 'PLATE', -4, 2]); assert.match(a.c.distortion.type, /FUZZ/);
  const b = from({ pitch: { cents: -730, level: 0.5 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(TR.summary(b.d), 'PITCH SHIFTER > COMP'); assert.equal(from({ distortion: { type: 'TWEED', drive: 0.5, level: 1 } }).c.distortion.type, 'TWEED');
  assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/); const e = set(set(set(P.blank(), 'dly_on', 1), 'dly_delay_time', 2007), 'mst_bpm', 100); assert.equal(patch.toCommon(e).effects.delay.ms, 600);
});

test('GT-100: demo unit and complete dump', () => {
  const sim = gt.simulate(), got = gt.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gt.libraryItems(got); assert.equal(items.length, 401); assert.deepEqual([items.at(-1).name, items.at(-1).label], ['PRESET 200', 'Preset P50-4']); assert.ok(gt.unitSetup.every((u) => u.required));
});
