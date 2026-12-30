// TC-Helicon VoiceLive 3 (js/devices/defs/tchelicon-voicelive3*.js): messages, controls, steps, live edits, storing, files, translator, against the
// simulator. The unit's own program runs in tchelicon-voicelive3-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M } from '../js/devices/defs/tchelicon-voicelive3.js';
import * as X from '../js/devices/defs/tchelicon-voicelive3-common.js';
import { KEPT, LOADS, SETUP_KEPT, TAGS, fromCommon, presetParams, setupParams, toCommon } from '../js/devices/defs/tchelicon-voicelive3-preset.js';
import { PRESET, SETUP, STYLES } from '../js/devices/defs/tchelicon-voicelive3-table.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';

const { range, val } = X, same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key, l = presetParams) => l.find((p) => p.key === key), P = (i) => by(`p${i}`), S = (i) => by(`s${i}`, setupParams), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** An editor on the simulator, with the project's own request queue. */
function open(id = 0) {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], ears = {}, on = {}, ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }; sim.state.id = id; X.setSetup(sim.state.setup, 14, id);
  const transport = { input: {}, on: (e, f) => { (ears[e] ??= []).push(f); return () => {}; }, send: (m) => { sent.push(Array.from(m)); for (const r of sim.handle(Uint8Array.from(m))) queueMicrotask(() => (ears.sysex || []).forEach((f) => f(r))); } };
  const client = new DeviceClient(transport, { deviceName: 'VoiceLive 3', minGap: 0, timeout: 300 }), set = [];
  const g = { ctx, connected: true, entry: { id: 'tchelicon-voicelive3' }, objectData: {}, set, setObjectData(k, d, how) { g.objectData[k] = d; set.push([k, d, how]); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on: (k, f) => { on[k] = f; }, transport, client };
  M.unit.dumpAt = -1e9; M.unit.setupAt = -1e9; M.unit.sentAt = 0; M.unit.own = null; M.unit.undo = []; clearTimeout(M.unit.timer);
  return { sim, toasts, entries, sent, ctx, g, on, client, put: (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true } };
}

test('the messages: lengths, packing, sums, both ways', () => {
  const d = X.initPreset('Lead'); X.setCount(d, 3); d[X.AT.shown] = 1; X.setVal(d, 87, -1200); X.setVal(d, 467, -134217728); X.setTags(d, 0x100001); const l = X.presetMessages(5, 500, d); assert.deepEqual([l.length, l[0].length, l[1].length], [31, 32, 210]);
  same(l[0].slice(0, 11), [0xf0, 0, 1, 0x38, 5, 0x6d, 0x20, 3, 116, 1, 72]); assert.deepEqual(l.slice(1).map((m) => m[7]), range(30)); const r = X.join(l)[0]; d[X.AT.shown] = 0; same(r.data, d); assert.deepEqual([r.n, r.id, r.msgs.length], [500, 5, 31]);
  const s = X.initSetup(); X.setSetup(s, 18, -3); const t = X.setupMessages(0, s); assert.deepEqual([t.length, t[0].length], [6, 112]); same(X.join(t)[0].data, s); assert.equal(X.join(l.filter((_, i) => i !== 7)).length, 0, 'a missing part'); assert.equal(X.join([l[0], ...l.slice(2)]).length, 0);
  for (const m of [l[4], t[2]]) { const bad = Uint8Array.from(m); bad[40] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(m), null); }
  assert.deepEqual([M.parse(X.valueMessage(0, 474, -21)).v, M.parse(X.valueMessage(0, 474, -21)).n, M.parse(X.valueMessage(0, 1, 5000)).v], [-21, 474, 5000]); assert.equal(M.parse([0xf0, 0, 1, 0x38, 0, 0x6d, 0xf7, 1, 0xf7]), null); assert.equal(def.describe(Uint8Array.of(0xf0, 1, 0xf7)), null);
});

test('what deletes, updates or tests the unit is never sent', () => { for (const op of [0x50, 0x51, 0x52, 0x53, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(X.msg(0, op, 0, 1)), /delete/); assert.match(def.skipOnSend(X.msg(0, 0x33, 1)), /unknown/); assert.match(def.skipOnSend(X.valueMessage(0, 475, 1)), /does not have/); });

test('every value of the unit has a control, or is kept', () => {
  const mapped = new Set([...presetParams.map((p) => p.index), 278, ...range(12).map((i) => 305 + i)]); assert.deepEqual(range(X.VALUES).filter((i) => !mapped.has(i)), KEPT); const set = new Set(setupParams.map((p) => p.index)); assert.deepEqual(range(X.SETTINGS).filter((i) => !set.has(i)), SETUP_KEPT);
  for (const l of [presetParams, setupParams]) { assert.equal(new Set(l.map((p) => p.key)).size, l.length); assert.equal(new Set(l.map((p) => `${p.group}|${p.label}`)).size, l.length); }
  for (const [rows, l] of [[PRESET, presetParams], [SETUP, setupParams]]) for (const p of l) if (p.index !== null) { const [, lo, hi] = rows[p.index]; assert.deepEqual(p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max], [lo, hi], p.label); }
});

test('live: each control, and the unit has the value of the editor', () => {
  const u = open(3), d = X.initPreset('Live'); u.put(M.presetObject.sendAll.build(d, u.ctx)); const body = (x) => x.subarray(X.AT.values, X.AT.values + X.STEP); same(body(u.sim.state.edit), body(d));
  for (const p of presetParams) { if (/^(steps?|tag\d+)$/.test(p.key)) continue; const l = p.options ? p.options.map((o) => o[0]) : [p.min, p.max]; for (const v of [l[0], l.at(-1), l[l.length >> 1]]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); M.unit.dumpAt = -1e9; const out = M.live(p, v, d, u.ctx); assert.equal(out.length, p.id ? 1 : 11, p.label); u.put(out); same(body(u.sim.state.edit), body(d), p.label); } }
  assert.deepEqual(M.live(by('steps'), 2, d, u.ctx), []); assert.deepEqual(M.live(by('tag3'), 1, d, u.ctx), [], 'tags go with Store'); M.unit.dumpAt = -1e9; assert.equal(M.live(P(133), 0, d, u.ctx).length, 1); M.live(P(220), 0, d, u.ctx); assert.equal(M.live(P(133), 0, d, u.ctx).length, 11, 'after a whole send everything goes whole for a moment');
  const s = X.initSetup(); u.put(X.setupMessages(3, s)); X.setSetup(s, 14, 3); u.sim.state.id = 3; M.unit.own = Uint8Array.from(s); writeParam(s, S(94), 1); for (const p of [S(94), ...setupParams.filter((q) => q.index !== 94)]) { const l = p.options ? p.options.map((o) => o[0]) : [p.min, p.max]; for (const v of p.index === 94 ? [1] : [l[0], l.at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; u.put(M.liveSetup(p, v, s, u.ctx)); assert.equal(X.setupVal(u.sim.state.setup, p.index), v, p.label); } } clearTimeout(M.unit.timer);
});

test('values as the display writes them, and typed ones', () => {
  const d = X.initPreset(), t = (i) => formatParam(P(i), readParam(d, P(i))), type = (i, s) => { writeParam(d, P(i), P(i).parse(s)); return t(i); };
  assert.equal(type(357, '-6 dB'), '-6 dB'); assert.equal(type(357, 'off'), 'OFF'); assert.equal(type(341, 'L30'), 'L30'); assert.equal(type(341, 'c'), 'C'); assert.equal(type(341, 'right'), 'RIGHT'); assert.equal(type(1, '1.5 kHz'), '1479 Hz'); assert.equal(type(179, '2.5 s'), '2.5 s'); assert.equal(type(179, '300 ms'), '300 ms'); assert.equal(type(110, '0.75'), '0.75 Hz'); assert.equal(type(138, '375'), '375 ms'); assert.equal(type(471, '500'), '500 ms'); assert.equal(type(133, '96'), '96 BPM'); assert.equal(type(274, '120'), '\u00b1120 c');
  assert.equal(formatParam(P(29), 7), 'GOSPEL CHOIR'); const l = P(178).options.map((o) => o[1]); assert.equal(new Set(l).size, l.length, 'no choice twice'); const s = X.initSetup(); assert.equal(formatParam(S(4), readParam(s, S(4))), '440.0');
});

test('a style sets its values: by the unit where it takes the style alone, else by the editor', async () => {
  const d = X.initPreset(); for (const [i, [kids, rows]] of Object.entries(STYLES)) { assert.equal(PRESET[i][0], 0, 'has no number of its own'); assert.equal(rows.length, PRESET[i][2] + 1); writeParam(d, P(+i), 1); kids.forEach((k, q) => assert.equal(val(d, k), rows[1][q])); }
  const u = open(); u.g.objectData.preset = await M.presetObject.fetch(u.api); const e = u.g.objectData.preset; writeParam(e, P(29), 3); assert.ok(LOADS.has(29)); const out = M.live(P(29), 3, e, u.ctx); assert.equal(out.length, 1); u.put(out); X.setVal(u.sim.state.edit, 42, 5); await wait(1300); assert.equal(u.g.set.length, 1); assert.equal(val(u.g.set[0][1], 42), 5); assert.deepEqual(u.g.set[0][2], { edit: true, key: 'style', sent: true });
});

test('steps: the shown one is heard, a new one is a copy, and the unit\'s step is found again', async () => {
  const d = X.initPreset(), q = by('step'), n = by('steps'); assert.ok(view(q, d).hidden); writeParam(d, n, 3); assert.equal(view(q, d).options.length, 3); writeParam(d, q, 2); writeParam(d, P(285), 1); assert.deepEqual(range(3).map((s) => X.valAt(d, s, 285)), [0, 1, 0]); assert.equal(X.valAt(X.join(X.presetMessages(0, 0, d))[0].data, 0, 285), 1); assert.equal(X.countOf(X.join(X.presetMessages(0, 0, d))[0].data), 1);
  writeParam(d, n, 1); assert.equal(X.shownOf(d), 0); same(X.clean(d), d); writeParam(d, n, 10); same(X.clean(d), d);
  const u = open(), p = X.initPreset('Song'); X.setCount(p, 3); range(3).forEach((s) => X.putAt(p, s, 133, 100 + s)); u.sim.state.presets[4] = p; u.sim.load(5); u.sim.state.edit = X.oneStep(p, 2); X.setVal(u.sim.state.edit, 357, -9); const r = await M.presetObject.fetch(u.api); assert.deepEqual([X.countOf(r), X.shownOf(r), val(r, 133), val(r, 357), X.valAt(r, 0, 357), M.unit.target], [3, 2, 102, -9, 0, 4]);
  X.setSetup(u.sim.state.setup, 1, 1); const alone = await M.presetObject.fetch(u.api); assert.equal(X.countOf(alone), 1, 'the number belongs to another preset');
});

test('the custom scales: notes of HardTune and semitones for each voice', () => {
  const d = X.initPreset(); assert.ok(view(by('note0'), d).hidden); writeParam(d, P(272), 1); writeParam(d, P(280), 5); assert.ok(!view(by('note0'), d).hidden); writeParam(d, by('note0'), 1); writeParam(d, by('note11'), 1); assert.equal(val(d, 278), 0x801);
  assert.ok(view(by('map1_0'), d).hidden); writeParam(d, P(40), 6); assert.ok(!view(by('map1_0'), d).hidden); writeParam(d, by('map2_3'), -5); writeParam(d, by('map1_3'), 30); writeParam(d, by('map4_3'), 24); assert.equal(val(d, 308), (24 << 18) | (59 << 6) | 30); assert.deepEqual([1, 2, 3, 4].map((v) => readParam(d, by(`map${v}_3`))), [30, -5, 0, 24]); writeParam(d, P(272), 0); assert.ok(view(P(279), d).hidden && view(by('note0'), d).hidden);
  assert.equal(TAGS.length, 21); writeParam(d, by('tag20'), 1); assert.equal(X.tagsOf(d), 1 << 20);
});

test('presets: names, store with a backup, Put back, empty places', async () => {
  const u = open(9), L = M.presetObject.slots, names = [], d = X.initPreset('Mine'); X.setCount(d, 2); await L.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 500); assert.equal(names[0], 'Two up'); assert.equal(names[499], '');
  const was = Uint8Array.from(u.sim.state.presets[2]), ms = L.store(0, 2, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); u.put(ms); same(u.sim.state.presets[2], d); assert.equal(await L.stored(u.api, 0, 2, d), true); await M.putBack.run(u.api); same(u.sim.state.presets[2], was); assert.ok(!M.putBack.available());
  await assert.rejects(L.fetch(u.api, 0, 499), /empty/); const f = L.store(0, 499, u.ctx, d); assert.equal(await def.beforeWrite(u.api, f), true); assert.equal(u.entries.length, 1, 'nothing to keep'); same(await L.fetch(u.api, 0, 2), was); assert.match(L.storeQuestion(0, 2, u.ctx, d), /its 2 steps/);
  u.put(L.recall(0, 40, u.ctx)); assert.equal(u.sim.state.now, 41); same(L.recall(0, 499, u.ctx).flatMap((m) => Array.from(m)), [0xb0, 32, 3, 0xc0, 115]); u.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(u.api), /SysEx ID/);
});

test('the setup: a whole one keeps the SysEx ID, the calibration and the preset in use', async () => {
  const u = open(9), st = u.sim.state; X.setSetup(st.setup, 103, 1234); st.now = 7; X.setSetup(st.setup, 1, 7); const file = X.initSetup(); X.setSetup(file, 32, 71); X.setSetup(file, 14, 4); const d = await M.setupObject.fetch(u.api); assert.equal(X.setupVal(d, 103), 1234);
  const ms = M.setupObject.sendAll.build(file, u.ctx); u.put(ms); assert.deepEqual([st.id, ...[14, 103, 1, 32].map((i) => X.setupVal(st.setup, i))], [9, 9, 1234, 7, 71]);
  const raw = X.setupMessages(9, file); X.setSetup(st.setup, 32, 50); assert.equal(await def.beforeWrite(u.api, raw), true); u.put(raw); assert.equal(st.id, 4, 'the unit takes the ID of a file'); assert.deepEqual(await def.afterSend(u.api, raw), { lost: [], unread: [] }); assert.deepEqual([st.id, X.setupVal(st.setup, 103), X.setupVal(st.setup, 32)], [9, 1234, 71]); await M.putBack.run(u.api); assert.equal(X.setupVal(st.setup, 32), 50);
});

test('files and names', () => {
  const d = X.initPreset('Two'), l = [...X.presetMessages(0, 3, d), ...X.presetMessages(0, 0, d), ...X.setupMessages(0, X.initSetup())], items = def.libraryItems(l); assert.deepEqual(items.map((i) => [i.label, i.object, i.msgs.length]), [['Preset 3', 'preset', 11], ['Edit buffer', 'preset', 11], ['Setup', 'setup', 6]]); assert.match(def.sendQuestion(l).text, /1 preset and the setup/); assert.equal(def.sendQuestion(X.presetMessages(0, 0, d)), null);
  same(M.presetObject.fromSyx(l), d); assert.equal(def.rewriteOnSend(l[0], { deviceId: 0 }), null); assert.equal(def.rewriteOnSend(l[0], { deviceId: 7 })[0][4], 7); assert.equal(def.objects[0].nameField.set(d, 'A,b_c \u00e9 0123456789'), d); assert.equal(X.textOf(d), 'A b c   0123456'); for (const m of l) assert.ok(def.describe(m)); assert.ok(def.gapAfter(l[0]) < def.gapAfter(l[10]));
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(20)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); if (Object.keys(c.effects).length) assert.equal(X.nameOf(r.data), X.nameOf(d)); else assert.match(r.report.dropped.join(), /Nothing/); }
  const r = fromCommon({ name: 'Bass', tempo: 90, effects: { distortion: { level: 1 }, delay: { time: 0.35, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', time: 2, level: 0.5 }, harmonizer: { type: 'Shift', voices: [{ semitones: 7, level: 1, pan: -1 }] } } }); assert.match(r.report.dropped.join(), /distortion/); assert.deepEqual([133, 138, 144, 375, 178, 42, 45, 341, 51].map((i) => val(r.data, i)), [90, 350, 40, -6, 9, 3, 7, -100, 0]); assert.equal(formatParam(P(179), val(r.data, 179)), '2.0 s');
});
