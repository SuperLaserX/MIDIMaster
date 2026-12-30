// TC-Helicon VoiceLive 2 and VoiceLive Rack (js/devices/defs/tchelicon-vl2-*.js, -voicelive2.js, -voicelive-rack.js): messages, controls, steps, live
// edits, storing, files, translator, against the simulator. The units' own programs run in tchelicon-voicelive2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as two from '../js/devices/defs/tchelicon-voicelive2.js';
import * as rack from '../js/devices/defs/tchelicon-voicelive-rack.js';
import * as X from '../js/devices/defs/tchelicon-vl2-common.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';

const { range } = X, same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), ends = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max]);
/** An editor on the simulator, with the project's own request queue. */
function open({ def, M }, id = 0) {
  const { u } = M, sim = def.simulate(), entries = [], sent = [], ears = {}, ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }; sim.state.id = id; u.setSetup(sim.state.setup, u.atSetup(855), id);
  const transport = { input: {}, on: (e, f) => { (ears[e] ??= []).push(f); return () => {}; }, send: (m) => { sent.push(Array.from(m)); for (const r of sim.handle(Uint8Array.from(m))) queueMicrotask(() => (ears.sysex || []).forEach((f) => f(r))); } };
  const client = new DeviceClient(transport, { deviceName: u.UNIT, minGap: 0, timeout: 300 }), set = [], g = { ctx, connected: true, entry: { id: 'x' }, objectData: {}, setObjectData(k, d, how) { g.objectData[k] = d; set.push([k, d, how]); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport, client };
  Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0 }); clearTimeout(M.unit.timer); M.unit.reads.clear();
  return { sim, entries, sent, ctx, g, set, put: (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), api: { g, ctx, toast() {}, confirm: async () => true } };
}

for (const d0 of [two, rack]) {
  const { def, M } = d0, { u, P: C } = M, { presetParams, setupParams } = C, T = (t) => `${u.UNIT}: ${t}`, by = (k, l = presetParams) => l.find((p) => p.key === k), P = (i) => by(`p${i}`), S = (i) => by(`s${i}`, setupParams), per = u.PACKETS;

  test(T('the messages: lengths, packing, sums, both ways'), () => {
    const d = u.initPreset('Lead'); u.setCount(d, 3); d[X.AT.shown] = 1; u.put(d, 119, -24); u.setVal(d, u.VALUES - 1, -65536); X.setTags(d, 0x800001); const l = u.presetMessages(5, 400, d); assert.deepEqual([l.length, l[0].length, l[1].length], [3 * per + 1, 32, 110]);
    same(l[0].slice(0, 11), [0xf0, 0, 1, 0x38, 5, u.MODEL, 0x20, 3, 16, 1, 112]); assert.deepEqual(l.slice(1).map((m) => m[7]), range(3 * per)); const r = u.join(l)[0]; d[X.AT.shown] = 0; same(r.data, u.clean(d)); assert.deepEqual([r.n, r.id, r.msgs.length], [400, 5, 3 * per + 1]);
    const s = u.initSetup(); u.setSetup(s, u.atSetup(190), -3); const t = u.setupMessages(0, s); assert.deepEqual([t.length, t[0].length], [u.SETUP_PACKETS, 112]); same(u.join(t)[0].data, s); assert.equal(u.join(l.filter((_, i) => i !== 7)).length, 0, 'a missing part'); assert.equal(u.join([l[0], ...l.slice(2)]).length, 0);
    for (const m of [l[4], t[2]]) { const bad = Uint8Array.from(m); bad[40] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(m), null); }
    assert.deepEqual([M.parse(u.valueMessage(0, 1003, -21)).v, M.parse(u.valueMessage(0, 1003, -21)).n], [-21, 1003]); assert.equal(M.parse([0xf0, 0, 1, 0x38, 0, u.MODEL, 0xf7, 1, 0xf7]), null); assert.equal(def.describe(Uint8Array.of(0xf0, 1, 0xf7)), null);
  });

  test(T('what deletes, updates or tests the unit is never sent'), () => { for (const op of [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /delete/); assert.match(def.skipOnSend(u.msg(0, 0x33, 1)), /unknown/); assert.match(def.skipOnSend(u.valueMessage(0, 1200, 1)), /does not have/); });

  test(T('every value of the unit has a control, or is kept'), () => {
    const mapped = new Set(presetParams.map((p) => p.index)); assert.deepEqual(range(u.VALUES).filter((i) => !mapped.has(i)), C.KEPT); const set = new Set(setupParams.map((p) => p.index)); assert.deepEqual(range(u.SETTINGS).filter((i) => !set.has(i)), C.SETUP_KEPT);
    for (const l of [presetParams, setupParams]) { assert.equal(new Set(l.map((p) => p.key)).size, l.length); assert.equal(new Set(l.map((p) => `${p.group}|${p.label}`)).size, l.length); }
    for (const [rows, l] of [[u.PRESET, presetParams], [u.SETUP, setupParams]]) for (const p of l) if (p.index !== null && !p.part) { const [id, lo, hi] = rows[p.index], e = ends(p); assert.deepEqual([p.id, e[0], e.at(-1)], [id, lo, hi], p.label); }
  });

  test(T('live: each control, and the unit has the value of the editor'), () => {
    const o = open(d0, 3), d = u.initPreset('Live'); o.put(M.presetObject.sendAll.build(d, o.ctx)); const body = (x) => x.subarray(X.AT.values, X.AT.values + u.STEP); same(body(o.sim.state.edit), body(d));
    for (const p of presetParams) { if (/^(steps?|tag\d+)$/.test(p.key)) continue; const l = ends(p); for (const v of [l[0], l.at(-1), l[l.length >> 1]]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); M.unit.dumpAt = -1e9; const out = M.live(p, v, d, o.ctx); assert.equal(out.length, p.index === u.at(948) ? 2 : 1, p.label); o.put(out); same(body(o.sim.state.edit), body(d), p.label); } }
    assert.deepEqual(M.live(by('steps'), 2, d, o.ctx), []); assert.deepEqual(M.live(by('tag3'), 1, d, o.ctx), [], 'tags go with Store'); M.live(by('step'), 1, d, o.ctx); assert.equal(M.live(P(276), 0, d, o.ctx).length, per + 1 + (u === rack.unit ? 2 : 0), 'after a whole send everything goes whole for a moment');
    const s = u.initSetup(); u.setSetup(s, u.atSetup(855), 3); o.put(u.setupMessages(3, s)); M.unit.own = Uint8Array.from(s); for (const p of setupParams) { const l = ends(p); for (const v of [l[0], l.at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; o.put(M.liveSetup(p, v, s, o.ctx)); assert.equal(u.setupVal(o.sim.state.setup, p.index), v, p.label); } } clearTimeout(M.unit.timer); M.unit.reads.clear();
  });

  test(T('values as the display writes them, and typed ones'), () => {
    const d = u.initPreset(), type = (i, s) => { writeParam(d, P(i), P(i).parse(s)); return formatParam(P(i), readParam(d, P(i))); };
    assert.equal(type(226, '-6 dB'), '-6 dB'); assert.equal(type(226, 'off'), 'OFF'); assert.match(type(212, 'L30'), /^L\s?30$/); assert.equal(type(285, '1.5 kHz'), '1478.9 Hz'); assert.match(type(276, '96'), /^96/); assert.match(type(277, '375'), /^375/); const l = P(289).options.map((o) => o[1]); assert.equal(new Set(l).size, l.length, 'no choice twice');
  });

  test(T('after a style the editor reads what the unit made of it, also in the setup'), async () => {
    const o = open(d0); o.g.objectData.preset = await M.presetObject.fetch(o.api); o.g.objectData.setup = await M.setupObject.fetch(o.api); const e = o.g.objectData.preset; writeParam(e, P(289), 3); o.put(M.live(P(289), 3, e, o.ctx)); u.put(o.sim.state.edit, 295, 5); writeParam(o.g.objectData.setup, S(237), 2); o.put(M.liveSetup(S(237), 2, o.g.objectData.setup, o.ctx)); u.setSetup(o.sim.state.setup, u.atSetup(243), 44);
    await wait(1400); assert.deepEqual(o.set.map((q) => q[0]).sort(), ['preset', 'setup']); assert.equal(u.get(o.g.objectData.preset, 295), 5); assert.equal(u.setupVal(o.g.objectData.setup, u.atSetup(243)), 44); assert.deepEqual(o.set[0][2], { edit: true, key: 'style', sent: true });
  });

  test(T('steps: the shown one is heard, a new one is a copy, and the unit\'s step is found again'), async () => {
    const d = u.initPreset(), q = by('step'), n = by('steps'), at = u.at(890); assert.ok(view(q, d).hidden); writeParam(d, n, 3); assert.equal(view(q, d).options.length, 3); writeParam(d, q, 2); writeParam(d, P(890), 1); assert.deepEqual(range(3).map((s) => u.valAt(d, s, at)), [0, 1, 0]); const h = u.join(u.presetMessages(0, 0, d))[0].data; assert.deepEqual([u.valAt(h, 0, at), X.countOf(h)], [1, 1]);
    writeParam(d, n, 1); assert.equal(X.shownOf(d), 0); same(u.clean(d), d); writeParam(d, n, 10); same(u.clean(d), d);
    const o = open(d0), p = u.initPreset('Song'); u.setCount(p, 3); range(3).forEach((s) => u.putAt(p, s, u.at(276), 100 + s)); o.sim.state.presets[4] = p; o.sim.load(5); o.sim.state.edit = u.oneStep(p, 2); u.put(o.sim.state.edit, 226, -9); const r = await M.presetObject.fetch(o.api); assert.deepEqual([X.countOf(r), X.shownOf(r), u.get(r, 276), u.get(r, 226), u.valAt(r, 0, u.at(226)), M.unit.target], [3, 2, 102, -9, u.valAt(p, 0, u.at(226)), 4]);
    u.setSetup(o.sim.state.setup, u.atSetup(952), 1); const alone = await M.presetObject.fetch(o.api); assert.equal(X.countOf(alone), 1, 'the number belongs to another preset');
  });

  test(T('the custom scales: notes of HardTune and semitones for each voice'), () => {
    const d = u.initPreset(); writeParam(d, P(826), 0); assert.ok(view(by('note0'), d).hidden); writeParam(d, P(826), 1); writeParam(d, P(834), 5); assert.ok(!view(by('note0'), d).hidden); u.put(d, 948, 0); writeParam(d, by('note0'), 1); writeParam(d, by('note11'), 1); assert.equal(u.get(d, 948), 0x801);
    writeParam(d, P(105), 0); assert.ok(view(by('map1_0'), d).hidden); writeParam(d, P(105), 4); writeParam(d, P(107), 6); assert.ok(!view(by('map1_0'), d).hidden); u.put(d, 927, 0); u.put(d, 939, 0); writeParam(d, by('map2_3'), -5); writeParam(d, by('map1_3'), 30); writeParam(d, by('map4_3'), 24); assert.deepEqual([u.get(d, 927), u.get(d, 939)], [30 << 6 | 59, 24]); assert.deepEqual([1, 2, 3, 4].map((v) => readParam(d, by(`map${v}_3`))), [30, -5, 0, 24]);
    writeParam(d, by('tag23'), 1); assert.equal(X.tagsOf(d) >> 23 & 1, 1);
  });

  test(T('presets: names, store with a backup, Put back, empty places'), async () => {
    const o = open(d0, 9), L = M.presetObject.slots, names = [], d = u.initPreset('Mine'); u.setCount(d, 2); await L.scanBank(o.api, 0, (i, t) => { names[i] = t; }); assert.deepEqual([names.length, names[0], names[399]], [400, 'Two up', '']);
    const was = Uint8Array.from(o.sim.state.presets[2]), ms = L.store(0, 2, o.ctx, d); assert.equal(await def.beforeWrite(o.api, ms), true); assert.equal(o.entries.length, 1); o.put(ms); same(o.sim.state.presets[2], d); assert.equal(await L.stored(o.api, 0, 2, d), true); await M.putBack.run(o.api); same(o.sim.state.presets[2], was); assert.ok(!M.putBack.available());
    await assert.rejects(L.fetch(o.api, 0, 399), /empty/); const f = L.store(0, 399, o.ctx, d); assert.equal(await def.beforeWrite(o.api, f), true); assert.equal(o.entries.length, 1, 'nothing to keep'); same(await L.fetch(o.api, 0, 2), was); assert.match(L.storeQuestion(0, 2, o.ctx, d), /its 2 steps/);
    o.put(L.recall(0, 40, o.ctx)); assert.equal(o.sim.state.now, 41); same(L.recall(0, 399, o.ctx).flatMap((m) => Array.from(m)), [0xb0, 32, 3, 0xc0, 15]); o.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(o.api), /SysEx ID/);
  });

  test(T('the setup: a whole one keeps the SysEx ID, the calibration and the preset in use'), async () => {
    const o = open(d0, 9), st = o.sim.state, at = Object.fromEntries([855, 950, 952, 860].map((i) => [i, u.atSetup(i)])), of = (...l) => l.map((i) => u.setupVal(st.setup, at[i])); u.setSetup(st.setup, at[950], 1234); st.now = 7; u.setSetup(st.setup, at[952], 7); const file = u.initSetup(); u.setSetup(file, at[860], 890); u.setSetup(file, at[855], 4); const d = await M.setupObject.fetch(o.api); assert.equal(u.setupVal(d, at[950]), 1234);
    o.put(M.setupObject.sendAll.build(file, o.ctx)); assert.deepEqual([st.id, ...of(855, 950, 952, 860)], [9, 9, 1234, 7, 890]);
    const raw = u.setupMessages(9, file); u.setSetup(st.setup, at[860], 880); assert.equal(await def.beforeWrite(o.api, raw), true); o.put(raw); assert.equal(st.id, 4, 'the unit takes the ID of a file'); assert.deepEqual(await def.afterSend(o.api, raw), { lost: [], unread: [] }); assert.deepEqual([st.id, ...of(950, 860)], [9, 1234, 890]); await M.putBack.run(o.api); assert.deepEqual(of(860), [880]);
  });

  test(T('files and names'), () => {
    const d = u.initPreset('Two'), l = [...u.presetMessages(0, 3, d), ...u.presetMessages(0, 0, d), ...u.setupMessages(0, u.initSetup())], items = def.libraryItems(l); assert.deepEqual(items.map((i) => [i.label, i.object, i.msgs.length]), [['Preset 3', 'preset', per + 1], ['Edit buffer', 'preset', per + 1], ['Setup', 'setup', u.SETUP_PACKETS]]); assert.match(def.sendQuestion(l).text, /1 preset and the setup/); assert.equal(def.sendQuestion(u.presetMessages(0, 0, d)), null);
    same(M.presetObject.fromSyx(l), d); assert.equal(def.rewriteOnSend(l[0], { deviceId: 0 }), null); assert.equal(def.rewriteOnSend(l[0], { deviceId: 7 })[0][4], 7); assert.equal(def.objects[0].nameField.set(d, 'A,b_c'), d); for (const m of l) assert.ok(def.describe(m)); assert.ok(def.gapAfter(l[0]) < def.gapAfter(l[per]));
  });

  test(T('translator: exact within the unit, near for others'), () => {
    for (const n of range(20)) { const d = u.demoPreset(n), c = C.toCommon(d); same(C.fromCommon(c).data, u.clean(d)); delete c.extra; const r = C.fromCommon(c); if (Object.keys(c.effects).length) assert.equal(X.nameOf(r.data), X.nameOf(d)); else assert.match(r.report.dropped.join(), /Nothing/); }
    const r = C.fromCommon({ name: 'Bass', tempo: 90, effects: { distortion: { level: 1 }, delay: { time: 0.35, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', time: 2, level: 0.5 }, harmonizer: { type: 'Shift', voices: [{ semitones: 7, level: 1, pan: -1 }] } } }); assert.match(r.report.dropped.join(), /distortion/); assert.deepEqual([276, 277, 281, 227, 105, 119, 213, 200].map((i) => u.get(r.data, i)), [90, 350, 40, -6, 5, 7, -100, -61]); assert.match(formatParam(P(295), u.get(r.data, 295)), /^2(\.0+)? ?s|^20\d\d/);
  });
}

test('presets go between the two units with all steps', () => {
  for (const [a, b] of [[two.M, rack.M], [rack.M, two.M]]) for (const n of range(10)) {
    const d = a.u.demoPreset(n), r = b.P.fromCommon(a.P.toCommon(d)); assert.equal(X.nameOf(r.data), X.nameOf(d)); assert.equal(X.countOf(r.data), X.countOf(d)); for (const [role, i] of a.u.places) { const k = b.u.at(role); if (k === undefined || i > 237) continue; const t = a.u.textFor(a.u.PRESET[i], a.u.valAt(d, 0, i)), l = b.u.textsOf(b.u.PRESET[k]); if (!l || l.includes(t)) assert.equal(b.u.textFor(b.u.PRESET[k], b.u.valAt(r.data, 0, k)), t, `${role}`); else assert.ok(r.report.dropped.length || r.report.approximated.length, `${role}`); } }
});
