// Boss GT-PRO: parameters, the chain, pedals and assigns, quick settings, phrases, messages, memories, system settings, translator,
// demo unit. Against the unit's own OS in an emulator: tests/boss-gtpro-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { identityTakes } from '../js/devices/identify.js';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gt, { _test as T, T as TR } from '../js/devices/defs/boss-gtpro.js';
import { P, QK, SY, PRESETS, PATCHES, QUICK_NAMES } from '../js/devices/defs/boss-gtpro-params.js';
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

test('GT-PRO: every byte of a patch has a parameter, and every parameter shows, writes and takes its text', () => {
  assert.equal(P.SIZE, 737); const bytes = new Set([...range(P.CHARS).map((i) => P.NAME + i), ...P.spec.recall.map(P.at)]); // the places that recall a quick setting stay 0
  for (const p of P.PARAMS) for (let i = 0; i < (p.size ?? 1); i++) bytes.add(p.offset + i);
  assert.deepEqual(range(P.SIZE).filter((i) => !bytes.has(i)), []);
  const all = new Set(); for (const p of SY.SYSTEM_PARAMS) for (let i = 0; i < (p.size ?? 1); i++) all.add(p.offset + i); for (const o of SY.KEEP) all.add(o); assert.equal(all.size, SY.SYSTEM_SIZE); assert.equal(SY.KEEP.length, 2, 'left as the unit has them');
  for (const p of [...P.PARAMS, ...SY.SYSTEM_PARAMS]) {
    if (/_(group|min|max)$/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
    const d = SY.SYSTEM_PARAMS.includes(p) ? SY.initSystem() : P.blank(), { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(SY.fitSystem(SY.initSystem())), hex(SY.initSystem()));
});

test('GT-PRO: only the settings of the chosen kind show, in both FX; note lengths have their own texts', () => {
  const shown = (fx, more) => { const d = P.blank(); for (const [k, v] of Object.entries(more)) set(d, k, v); const kind = K(`${fx}_kind`).options[get(d, `${fx}_kind`)][1].split(':')[0]; return P.PARAMS.filter((p) => p.key.startsWith(`${fx}_`) && !/_(on|kind)$/.test(p.key) && !view(p, d).hidden).map((p) => { assert.equal(p.tag, kind); return p; }).length; };
  const ONE = [5, 6, 7, 7, 4, 4, 3, 8, 8, 3, 4, 3, 4, 2, 7, 7, 7, 6, 7, 3, 8, 11];
  assert.deepEqual(range(22).map((k) => shown('fx1', { fx1_kind: k })), ONE); assert.deepEqual(range(33).map((k) => shown('fx2', { fx2_kind: k })), [...ONE, 7, 8, 5, 3, 6, 9, 9, 15, 7, 3, 3]);
  assert.deepEqual([shown('fx1', { fx1_kind: 16, fx1_fb_mode: 1 }), shown('fx1', { fx1_kind: 4, fx1_tm_type: 5 }), shown('fx2', { fx2_kind: 5, fx2_gs_type: 7 }), shown('fx2', { fx2_kind: 22, fx2_hr_voice: 1 }), shown('fx2', { fx2_kind: 23, fx2_ps_voice: 2 })], [2, 5, 5, 10, 13]);
  const dd = (t) => P.PARAMS.filter((p) => p.tag === 'DD' && !/_on$/.test(p.key) && !view(p, set(P.blank(), 'dd_type', t)).hidden).length; assert.deepEqual(range(12).map(dd), [6, 7, 6, 10, 10, 10, 6, 6, 6, 10, 8, 4]);
  const d = P.blank(); set(d, 'fx1_ph_step_rate', 0); assert.equal(show(d, 'fx1_ph_step_rate'), 'Off'); set(d, 'fx1_ph_step_rate', 1); assert.equal(show(d, 'fx1_ph_step_rate'), '0'); set(d, 'fx1_ph_step_rate', 114); assert.equal(show(d, 'fx1_ph_step_rate'), 'BPM 1/16'); set(d, 'dd_dlytime', 1813); assert.equal(show(d, 'dd_dlytime'), 'BPM 1/1'); set(d, 'fx2_sdd_dlytime', 401); assert.equal(show(d, 'fx2_sdd_dlytime'), 'BPM 1/16'); set(d, 'mst_patch_level', 100); assert.equal(show(d, 'mst_patch_level'), '200');
  assert.ok(view(K('pre_delay'), d).hidden); set(d, 'pre_mode', 2); assert.ok(!view(K('pre_delay'), d).hidden); set(d, 'pre_b_type', 13); assert.ok(view(K('pre_b_bright'), d).hidden && !view(K('pre_a_bright'), d).hidden);
});

test('GT-PRO: the chain holds every effect once and goes as one message', () => {
  const d = P.blank(); set(d, 'chain1', 9); const c = P.chainOf(d); assert.equal(c[0], 9); assert.equal(new Set(c).size, 14);
  const { sim, put } = rig(), m = K('chain1').send(0, ctx(), d); assert.equal(m.length, 27); put([m]); assert.deepEqual(P.chainOf(sim.state.temp), c);
  d.fill(3, P.CHAIN, P.CHAIN + 14); assert.equal(new Set(P.chainOf(P.fit(d))).size, 14); assert.ok(patch.groupInfo['Effect Chain'].draw({ data: d }));
});

test('GT-PRO: pedals and assigns: 493 targets, a new one takes its whole range and goes with it', () => {
  assert.equal(P.TARGETS.length, 493); assert.equal(new Set(P.TARGETS.map((t) => t[0])).size, 493, 'every target has its own name'); const d = P.blank();
  for (const t of range(493)) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const v = P.targetValues(t); assert.deepEqual([get(d, 'as1_min'), get(d, 'as1_max')], [v.min, v.max], P.TARGETS[t][0]); assert.ok(!/undefined/.test(show(d, 'as1_max') + show(d, 'as1_target'))); }
  const go = K('as1_target').send(0, ctx(), d); assert.deepEqual([go.length, go[0].length, K('as1_min').send(0, ctx(), d).length], [18, 19, 17], 'the unit puts back the setting of the old target: the effects follow a new one');
  assert.deepEqual([0, 1, 100, 200, 300, 400, 450, 480, 492].map((t) => P.TARGETS[t][0]), ['FX1: On/Off', 'FX1: FX Select', 'FX1 HU: Vowel 1', 'EQ: Low Cut', 'FX2 FB: F.B.Level', 'FX2 SYN: PWM Depth', 'CE: Depth', 'MIDI Start/Stop', 'Patch Bank Dec']);
  set(d, 'as1_lo', 100); set(d, 'as1_hi', 50); assert.ok(get(d, 'as1_lo') < get(d, 'as1_hi')); set(d, 'as1_source', 8); assert.ok(!view(K('as1_trig'), d).hidden && view(K('as1_wave'), d).hidden); set(d, 'as1_source', 9); assert.ok(view(K('as1_trig'), d).hidden && !view(K('as1_wave'), d).hidden);
});

test('GT-PRO: messages: a patch is 32, files come back', () => {
  const d = T.demoPatch(6), m = T.patchMessages(d, ctx(), T.TEMP); assert.equal(m.length, 32); assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  const s = SY.initSystem(), sm = T.systemMessages(s, ctx()); assert.equal(sm.reduce((a, x) => a + x.length - 13, 0), SY.SYSTEM_SIZE); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.equal(sm.length, 5 + 16 + 1 + 1 + 1 + 29 + 11, 'every custom type is a message of its own'); assert.equal(sm.filter((x) => gt.gapAfter(U8(x)) > 800).length, 11, 'each is waited for'); assert.equal(sm.filter((x) => gt.gapAfter(U8(x)) === 350).length, 6, 'so are the output, system and MIDI settings, the meter and the system preamp');
  assert.ok([...m, ...sm].every((x) => gt.recognise(U8(x)))); const now = T.playMessages(d, ctx()).map(U8); assert.deepEqual(now.map((x) => gt.gapAfter(x)).filter((x) => x), [700]); assert.equal(gt.gapAfter(now.at(-1)), 700, 'after the last'); assert.ok(now.every((x) => gt.recognise(x))); assert.equal(hex(patch.toSyx(d, ctx())), now.map(hex).join('')); assert.equal(hex(patch.fromSyx(now)), hex(d)); assert.ok(!gt.recognise(U8(K('od_drive').send(5, ctx(), d))), 'a change made on the unit'); assert.deepEqual(gt.libraryItems(now).map((x) => [x.object, x.name]), [['patch', patch.name(d)]]); const bad = U8(m[0]); bad[13] ^= 1; assert.ok(!gt.recognise(bad));
  for (const x of [...m, ...sm, ...T.playMessages(d, ctx()), T.phraseRequest(ctx()), ...gt.requests.flatMap((r) => { const b = r.bytes(ctx()); return Array.isArray(b[0]) ? b : [b]; })]) assert.match(gt.describe(U8(x)), /^GT-PRO(?!.*undefined)/);
});

test('GT-PRO: memories: names, Edit plays, Store is read back, on every page', async () => {
  const { sim, api, told, put } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHORUS');
  assert.equal(patch.name(await patch.slots.fetch(api, 1, 120)), PRESETS[120]); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp)); assert.equal(PRESETS.length, 200);
  assert.ok(identityTakes({ sysex: '41' }, gt, sim.handle(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]), 'its identity reply');
  assert.deepEqual([[0, 0], [0, 199], [1, 0], [1, 199]].map((x) => patch.slots.slotLabel(...x)), ['U1-1', 'U20-10', 'P21-1', 'P40-10']);
  put(patch.slots.store(0, 135, api.ctx, d)); assert.equal(hex(sim.state.user[135]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 135, d), true);
  sim.state.bulkLoad = false; /* no answer */ const other = T.demoPatch(3); put(patch.slots.store(0, 135, api.ctx, other)); assert.equal(await patch.slots.stored(api, 0, 135, other), false); assert.match(told[0], /did not confirm/); await assert.rejects(patch.fetch(api), /Device ID/);
  put(patch.sendAll.build(other, api.ctx)); assert.equal(hex(sim.state.temp), hex(other), 'played on every page'); assert.match(patch.slots.storeQuestion(0, 135, api.ctx, d), /user patch U14-6[^.]*\?$/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
});

test('GT-PRO: quick settings: 43 kinds, taken from a patch and put back, each in the places it fits', async () => {
  const { api, asked, sim, put, told } = rig(), d = T.demoPatch(6); assert.equal(QK.QUICK.length, 43);
  for (const q of QK.QUICK) for (const [n, to] of q.places.entries()) {
    const x = QK.takeQuick(d, q.kind, undefined, to), back = QK.layQuick(x, U8(d), to); quick.setName(x, 'MINE'); if (to.set) assert.equal(back[to.set[0]], to.set[1]); set(back, 'fx1_kind', get(d, 'fx1_kind')); set(back, 'fx2_kind', get(d, 'fx2_kind')); assert.equal(hex(back), hex(d), `${q.label} ${to.label}`);
    assert.equal(hex(QK.decodeQuick(q.kind, QK.encodeQuick(x))), hex(x.slice(1, 1 + q.size)), q.label); assert.equal(hex(quick.fromSyx(T.quickMessages(x, ctx(), 0).map(U8))), hex(x), q.label); if (!n) assert.equal(QUICK_NAMES[q.kind].length, q.presets, q.label);
  }
  assert.equal(quick.slots.banks.length, 86); assert.deepEqual([quick.slots.count(0), quick.slots.count(33), quick.slots.count(43), quick.slots.writable(0), quick.slots.writable(43)], [5, 10, 6, true, false]); assert.equal(quick.slots.names(43 + 7)[0], 'VINTAGE PH');
  await quick.slots.fetch(api, 43, 0); const n = asked(); for (const i of range(4)) await quick.slots.fetch(api, 50, i); assert.equal(asked(), n, 'one answer holds them all');
  // the loop's type and selection come first in its quick setting, last in the patch
  const lp = set(set(set(P.blank(), 'lp_type', 3), 'lp_select', 1), 'lp_send1_level', 77); assert.deepEqual([...QK.decodeQuick(35, QK.encodeQuick(QK.takeQuick(lp, 35)))].slice(0, 4), [3, 1, 0, 77]);
  // the flanger of FX-1 goes into FX-2, the preamp into channel B
  const P2 = quick.params.find((p) => p.key === 'q_place'), src = set(set(U8(d), 'fx1_fl_rate', 91), 'pre_a_gain', 111); let x = QK.takeQuick(src, 8); assert.deepEqual(P2.dynamic(x).options, [[0, 'FX-1'], [1, 'FX-2']]); writeParam(x, P2, 1); api.data = x; api.ctx.data = { patch: d };
  await quick.actions[0].run(api); assert.deepEqual([get(d, 'fx2_kind'), get(d, 'fx2_fl_rate'), get(sim.state.temp, 'fx2_fl_rate'), get(d, 'fx1_fl_rate')], [8, 91, 91, 30]); assert.match(told.at(-1), /FX-2/);
  x = QK.takeQuick(src, 37); writeParam(x, P2, 1); api.data = x; await quick.actions[0].run(api); assert.deepEqual([get(sim.state.temp, 'pre_b_gain'), get(d, 'pre_a_gain')], [111, 50]);
  quick.setName(x, 'MY AMP'); put(quick.slots.store(37, 3, api.ctx, x)); assert.equal(await quick.slots.stored(api, 37, 3, x), true); assert.equal(await quick.slots.fetchName(api, 37, 3), 'MY AMP'); assert.deepEqual(quick.slots.store(36, 3, api.ctx, x), [], 'only among its own kind');
});

test('GT-PRO: phrases: twelve notes of sixteen steps, stored and read back', async () => {
  const { api, put } = rig(), d = initPhrase(); d[5] = 49; d[6] = END; assert.equal(hex(fitPhrase(d)), hex(d)); assert.equal(phrase.params.length, 192); put(phrase.slots.store(0, 9, api.ctx, d)); assert.equal(await phrase.slots.stored(api, 0, 9, d), true); assert.equal(hex(await phrase.slots.fetch(api, 0, 9)), hex(d));
  assert.deepEqual(phrase.params[0].options.slice(-3).map((o) => o[1]), ['C (+24)', 'Pause', 'End']); assert.equal(hex(phrase.fromSyx([U8(phrase.toSyx(d, ctx()))])), hex(d));
});

test('GT-PRO: system settings: read first, sent whole, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map3_5'), 339); writeParam(d, S('select'), 1); writeParam(d, S('scale29_4'), 31); writeParam(d, S('manual6'), 17); writeParam(d, S('sp2_cabinet'), 1); writeParam(d, S('wah2_type'), 4); writeParam(d, S('amp_b_gain'), 120); api.data = d;
  const hidden = (x) => SY.SYSTEM_PARAMS.filter((p) => view(p, x).hidden).map((p) => p.key), amp = U8(d); writeParam(amp, S('amp_mode'), 0); writeParam(amp, S('amp_a_type'), 3); assert.ok(['amp_sens', 'amp_delay', 'amp_a_bright'].every((k) => hidden(amp).includes(k))); writeParam(amp, S('amp_mode'), 3); writeParam(amp, S('amp_a_type'), 0); assert.ok(!hidden(amp).includes('amp_sens') && !hidden(amp).includes('amp_a_bright'));
  const id = SY.KEEP[1]; sim.state.system[id] = 5; await T.sendSystem(api); assert.equal(sim.state.system[id], 5, 'the device ID of the unit is left alone'); d[id] = 5; assert.equal(hex(sim.state.system), hex(d)); assert.equal(told.length, 1); assert.equal(PATCHES.values.length, 400);
  sim.state.bulkLoad = false; await assert.rejects(T.sendSystem(api), /Device ID/);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendSystem(api)); assert.equal(sent, 0);
});

test('GT-PRO: names keep the arrows of the display', () => { const d = P.blank(); patch.nameField.set(d, 'Ab→9 ←¥# much too long'); assert.equal(patch.nameField.get(d), 'Ab→9 ←¥# much to'); patch.nameField.set(d, 'A\\B'); assert.equal(patch.nameField.get(d), 'A¥B'); });

test('GT-PRO: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(8)) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  assert.equal(from({ modulation: { type: 'Uni-V', rate: 0.5, depth: 0.5 } }).c.modulation.type, 'Uni-V'); assert.equal(from({ modulation: { type: 'Auto pan' } }).c.modulation.type, 'Auto pan');
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 357, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1200, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.seconds, a.c.modulation.type, a.c.eq.bands[2].gain, a.c.eq.bands[2].q], [0.7, 357, 0.4, 2.5, 'Phaser', -4, 2]); assert.match(a.c.reverb.type, /plate/i); assert.match(a.c.distortion.type, /fuzz/i);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.equal(TR.summary(b.d), 'CS > PS > CE > NS');
  assert.equal(from({ modulation: { type: 'Tremolo', rate: 0.5, depth: 0.5 } }).c.modulation.type, 'Tremolo'); assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/); assert.deepEqual(from({ modulation: { type: 'Flanger' }, pitch: { cents: 100 } }).c.modulation.type, 'Flanger'); assert.equal(from({ dynamics: { type: 'limiter' } }).c.dynamics.type, 'limiter'); assert.match(from({ modulation: { type: 'Rotary' }, pitch: { cents: 100 } }).report.dropped.join(), /in use/);
});

test('GT-PRO: demo unit and complete dump by banks', () => {
  const sim = gt.simulate(), got = gt.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gt.libraryItems(got); assert.equal(items.length, 1 + 10 + QK.QUICK.reduce((n, q) => n + q.users + q.presets, 0) + 200 + 200); assert.equal(items.at(-1).name, PRESETS[199]); assert.equal(items.at(-1).label, 'Preset P40-10');
});

test('GT-PRO: the loop shows the settings of its type, and what to set on the unit first', () => {
  const rows = (t) => P.PARAMS.filter((p) => /^lp_/.test(p.key) && !/_(on|type)$/.test(p.key) && !view(p, set(P.blank(), 'lp_type', t)).hidden).map((p) => p.label); const types = K('lp_type').options;
  assert.deepEqual(types.map(([t]) => rows(t).length), types.map(([, n]) => (/^Stereo/.test(n) ? 3 : 7)));
  assert.deepEqual(gt.unitSetup.map((u) => u.name), ['USB:Driver Mode', 'MIDI:Device ID']); assert.ok(gt.unitSetup.every((u) => u.required));
});

test('GT-PRO: the program map comes in blocks of 128 bytes', () => {
  const d = SY.initSystem(); writeParam(d, S('map0_40'), 399); writeParam(d, S('map3_127'), 201); const m = T.systemMessages(d, ctx()), is = (x) => x[7] === 1 && x[8] === 4 && x[9] >= 48, map = m.filter(is), out = m.filter((x) => !is(x)).map(U8); assert.equal(map.length, 16);
  for (let i = 0; i < 16; i += 2) { const body = [...map[i].slice(7, -2), ...map[i + 1].slice(11, -2)]; out.push(U8([...map[i].slice(0, 7), ...body, (128 - (body.reduce((a, b) => a + b) & 127)) & 127, 0xf7])); }
  assert.equal(hex(T.gather(out, 'system', SY.SYSTEM_SIZE)), hex(d)); assert.ok(out.every((x) => gt.recognise(x)));
});
