// Boss GT-3: parameters, the chain, pedals and assigns, quick settings, phrases, messages, memories, system settings, translator,
// demo unit. Against the unit's own OS in an emulator: tests/boss-gt3-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gt, { _test as T, T as TR } from '../js/devices/defs/boss-gt3.js';
import { P, QK, SY, PRESETS, PATCHES } from '../js/devices/defs/boss-gt3-params.js';
import { fitPhrase, initPhrase, END } from '../js/devices/defs/boss-gt-kit-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, quick, phrase, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} }), range = (n) => Array.from({ length: n }, (_, i) => i);
const K = (key) => P.byKey.get(key), S = (key) => SY.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
function rig(opt) {
  const sim = gt.simulate(opt), told = [], c = ctx(); let asked = 0;
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { asked++; let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, asked: () => asked, put: (msgs) => { for (const m of msgs) sim.handle(U8(m)); }, api: { ctx: c, g: { client }, toast: (t) => told.push(t), data: null } };
}

test('GT-3: every byte of a patch has a parameter, and every parameter shows, writes and takes its text', () => {
  assert.equal(P.SIZE, 374); const bytes = new Set(range(P.CHARS).map((i) => P.NAME + i));
  for (const p of P.PARAMS) for (let i = 0; i < (p.size ?? 1); i++) bytes.add(p.offset + i);
  assert.deepEqual(range(P.SIZE).filter((i) => !bytes.has(i)), []);
  const all = new Set(); for (const p of SY.SYSTEM_PARAMS) for (let i = 0; i < (p.size ?? 1); i++) all.add(p.offset + i); assert.equal(all.size, SY.SYSTEM_SIZE);
  for (const p of [...P.PARAMS, ...SY.SYSTEM_PARAMS]) {
    if (/_(group|min|max)$/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
    const d = SY.SYSTEM_PARAMS.includes(p) ? SY.initSystem() : P.blank(), { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(SY.fitSystem(SY.initSystem())), hex(SY.initSystem()));
});

test('GT-3: only the settings of the chosen kind show; note lengths have their own texts', () => {
  const shown = (tag, more) => { const d = P.blank(); for (const [k, v] of Object.entries(more)) set(d, k, v); return P.PARAMS.filter((p) => p.tag === tag && !/_(on|kind)$/.test(p.key) && !view(p, d).hidden).length; };
  assert.deepEqual(range(12).map((m) => shown(['HR', 'FL', 'PH', 'AR', 'SEQ', '2CE', 'SDD', 'HU', 'VB', 'SYN', 'RM', 'SL'][m], { mod_kind: m })), [8, 6, 7, 9, 9, 9, 3, 7, 4, 15, 4, 3]); assert.equal(shown('FL', { mod_kind: 2 }), 0);
  assert.ok(view(K('hr_key'), set(P.blank(), 'mod_kind', 0)).hidden); assert.ok(!view(K('hr_key'), set(set(P.blank(), 'mod_kind', 0), 'hr_hr1_mode', 4)).hidden);
  const d = P.blank(); set(d, 'ce_rate', 107); assert.equal(show(d, 'ce_rate'), 'BPM 1/4'); set(d, 'dd_dlytime', 91); assert.equal(show(d, 'dd_dlytime'), 'BPM 1/16'); assert.ok(view(K('dd_dlytime_f'), d).hidden); assert.equal(formatParam(K('hr_hr1_harm'), 14), 'Tonic');
});

test('GT-3: the chain holds every effect once and goes as one message', () => {
  const d = P.blank(); set(d, 'chain1', 9); const c = P.chainOf(d); assert.equal(c[0], 9); assert.equal(new Set(c).size, 12);
  const { sim, put } = rig(), m = K('chain1').send(0, ctx(), d); assert.equal(m.length, 24); put([m]); assert.deepEqual(P.chainOf(sim.state.temp), c);
  d.fill(3, P.CHAIN, P.CHAIN + 12); assert.equal(new Set(P.chainOf(P.fit(d))).size, 12); assert.ok(patch.groupInfo['Effect Chain'].draw({ data: d }));
});

test('GT-3: pedals and assigns: 207 targets, a new one takes its whole range and goes with it', () => {
  assert.equal(P.TARGETS.length, 207); const d = P.blank();
  for (const t of range(207)) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const v = P.targetValues(t); assert.deepEqual([get(d, 'as1_min'), get(d, 'as1_max')], [v.min, v.max], P.TARGETS[t][0]); assert.ok(!/undefined/.test(show(d, 'as1_max') + show(d, 'as1_target'))); }
  const go = K('as1_target').send(0, ctx(), d); assert.deepEqual([go.length, go[0].length, K('as1_min').send(0, ctx(), d).length], [14, 18, 16], 'the unit puts back the setting of the old target: the effects follow a new one'); assert.deepEqual(P.TARGETS.slice(-3).map((t) => t[0]), ['Master BPM(Tap)', 'MANUAL On/Off', 'TUNER On/Off']);
  set(d, 'as1_lo', 100); set(d, 'as1_hi', 50); assert.ok(get(d, 'as1_lo') < get(d, 'as1_hi')); set(d, 'as1_source', 0); assert.ok(view(K('as1_trig'), d).hidden); set(d, 'as1_source', 5); assert.ok(!view(K('as1_trig'), d).hidden && view(K('as1_wave'), d).hidden);
});

test('GT-3: messages: a patch is 23, the MIDI settings leave the manual mode alone, files come back', () => {
  const d = T.demoPatch(6), m = T.patchMessages(d, ctx(), T.TEMP); assert.equal(m.length, 23); assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  const s = SY.initSystem(), sm = T.systemMessages(s, ctx()); assert.equal(sm.reduce((a, x) => a + x.length - 12, 0), SY.SYSTEM_SIZE); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.ok(sm.every((x) => !(x[6] === 1 && x[7] === 3 && x[8] === 0) || x.length - 12 === 9), 'the tenth byte belongs to the manual mode');
  assert.ok([...m, ...sm].every((x) => gt.recognise(U8(x)))); assert.ok(!gt.recognise(U8(T.playMessages(d, ctx())[0]))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!gt.recognise(bad));
  for (const x of [...m, ...sm, ...T.playMessages(d, ctx()), T.phraseRequest(ctx()), ...gt.requests.flatMap((r) => { const b = r.bytes(ctx()); return Array.isArray(b[0]) ? b : [b]; })]) assert.match(gt.describe(U8(x)), /^GT-3(?!.*undefined)/);
});

test('GT-3: memories: names, Edit plays, Store is read back and refused without MIDI Bulk Load', async () => {
  const { sim, api, told, put } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHO');
  assert.equal(patch.name(await patch.slots.fetch(api, 1, 120)), PRESETS[120]); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp)); assert.equal(PRESETS.length, 200);
  assert.deepEqual([[0, 0], [0, 139], [1, 0], [1, 199]].map((x) => patch.slots.slotLabel(...x)), ['1-1', '35-4', '36-1', '85-4']);
  put(patch.slots.store(0, 135, api.ctx, d)); assert.equal(hex(sim.state.user[135]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 135, d), true);
  sim.state.bulkLoad = false; const other = T.demoPatch(3); put(patch.slots.store(0, 135, api.ctx, other)); assert.equal(await patch.slots.stored(api, 0, 135, other), false); assert.match(told[0], /MIDI Bulk Load/); await assert.rejects(patch.fetch(api), /UTILITY until 4\.MIDI/);
  put(patch.sendAll.build(other, api.ctx)); assert.equal(hex(sim.state.temp), hex(other), 'played on every page'); assert.match(patch.slots.storeQuestion(0, 135, api.ctx, d), /user patch 34-4.*MIDI Bulk Load/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
});

test('GT-3: quick settings: taken from a patch and put back, stored only into their own effect, wide values as the unit has them', async () => {
  const { api, put, asked } = rig(), d = T.demoPatch(6);
  for (const q of QK.QUICK) { const x = QK.takeQuick(d, q.kind); quick.setName(x, 'MINE'); assert.equal(hex(QK.layQuick(x, U8(d))), hex(d), q.label); put(quick.slots.store(q.kind, 3, api.ctx, x)); assert.equal(await quick.slots.stored(api, q.kind, 3, x), true, q.label); assert.equal(hex(QK.decodeQuick(q.kind, QK.encodeQuick(x))), hex(x.slice(1, 1 + q.size)), q.label); }
  const n = asked(); for (const i of range(4)) await quick.slots.fetch(api, 2, i); assert.equal(asked(), n, 'one answer holds them all');
  const e = set(set(U8(d), 'exp_target', 189), 'exp_max', 210), x = QK.takeQuick(e, 10); assert.deepEqual(QK.encodeQuick(x).slice(0, 4), [0, 0, 11, 13]);
  const od = QK.takeQuick(d, 3); assert.deepEqual(quick.slots.store(5, 0, api.ctx, od), []); assert.equal(await quick.slots.stored(api, 5, 0, od), false); assert.equal(quick.slots.writable(13), false);
});

test('GT-3: phrases: twelve notes of sixteen steps, stored and read back', async () => {
  const { api, put } = rig(), d = initPhrase(); d[5] = 49; d[6] = END; assert.equal(hex(fitPhrase(d)), hex(d)); assert.equal(phrase.params.length, 192); put(phrase.slots.store(0, 9, api.ctx, d)); assert.equal(await phrase.slots.stored(api, 0, 9, d), true); assert.equal(hex(await phrase.slots.fetch(api, 0, 9)), hex(d));
  assert.deepEqual(phrase.params[0].options.slice(-3).map((o) => o[1]), ['C (+24)', 'Pause', 'End']); assert.equal(hex(phrase.fromSyx([U8(phrase.toSyx(d, ctx()))])), hex(d));
});

test('GT-3: system settings: read first, sent whole, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map3_5'), 339); writeParam(d, S('select'), 1); writeParam(d, S('scale29_4'), 31); writeParam(d, S('manual6'), 11); api.data = d;
  await T.sendSystem(api); assert.equal(hex(sim.state.system), hex(d)); assert.equal(told.length, 1); assert.equal(PATCHES.values.length, 340);
  sim.state.bulkLoad = false; await assert.rejects(T.sendSystem(api), /MIDI Bulk Load/);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendSystem(api)); assert.equal(sent, 0);
});

test('GT-3: names keep the arrows of the display', () => { const d = P.blank(); patch.nameField.set(d, 'Ab→9 ←¥# too long'); assert.equal(patch.nameField.get(d), 'Ab→9 ←¥# to'); patch.nameField.set(d, 'A\\B'); assert.equal(patch.nameField.get(d), 'A¥B'); });

test('GT-3: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(7)) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 357, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1200, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.seconds, a.c.modulation.type, a.c.eq.bands[2].gain, a.c.eq.bands[2].q], [0.7, 357, 0.4, 2.5, 'Phaser', -4, 2]); assert.match(a.c.reverb.type, /plate/i); assert.match(a.c.distortion.type, /fuzz/i);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.equal(TR.summary(b.d), 'CS > NS > HR > CE');
  assert.equal(from({ modulation: { type: 'Tremolo', rate: 0.5, depth: 0.5 } }).c.modulation.type, 'Tremolo'); assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/); assert.match(from({ modulation: { type: 'Flanger' }, pitch: { cents: 100 } }).report.dropped.join(), /in use/);
});

test('GT-3: demo unit and complete dump by banks', () => {
  const sim = gt.simulate(), got = gt.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gt.libraryItems(got); assert.equal(items.length, 1 + 10 + 52 + 233 + 140 + 200); assert.equal(items.at(-1).name, PRESETS[199]); assert.equal(items.at(-1).label, 'Preset 85-4');
});
