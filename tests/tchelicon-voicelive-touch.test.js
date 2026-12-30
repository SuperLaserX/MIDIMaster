// TC-Helicon VoiceLive Touch 2 (js/devices/defs/tchelicon-voicelive-touch2.js on tchelicon-vl2-common.js, tchelicon-touch-preset.js): messages, controls,
// live edits, storing, files, translator, against the simulator. The unit's own program runs in tchelicon-voicelive-touch-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as touch2 from '../js/devices/defs/tchelicon-voicelive-touch2.js';
import * as X from '../js/devices/defs/tchelicon-vl2-common.js';
import { kindOf } from '../js/devices/defs/tchelicon-touch-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';

const { range } = X, same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), ends = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max]);
/** An editor on the simulator, with the project's own request queue. */
function open({ def, M }, id = 0) {
  const { u } = M, sim = def.simulate(), entries = [], sent = [], ears = {}, ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }; sim.state.id = id; u.setSetup(sim.state.setup, u.atSetup(u.IDS.own), id);
  const transport = { input: {}, on: (e, f) => { (ears[e] ??= []).push(f); return () => {}; }, send: (m) => { sent.push(Array.from(m)); for (const r of sim.handle(Uint8Array.from(m))) queueMicrotask(() => (ears.sysex || []).forEach((f) => f(r))); } };
  const client = new DeviceClient(transport, { deviceName: u.UNIT, minGap: 0, timeout: 300 }), set = [], g = { ctx, connected: true, entry: { id: 'x' }, objectData: {}, setObjectData(k, d, how) { g.objectData[k] = d; set.push([k, d, how]); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport, client };
  Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0 }); clearTimeout(M.unit.timer); M.unit.reads.clear();
  return { sim, entries, sent, ctx, g, set, put: (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), api: { g, ctx, toast() {}, confirm: async () => true } };
}

for (const d0 of [touch2]) {
  const { def, M } = d0, { u, P: C } = M, { presetParams, setupParams } = C, T = (t) => `${u.UNIT}: ${t}`, by = (k, l = presetParams) => l.find((p) => p.key === k), P = (i) => by(`p${i}`), S = (i) => by(`s${i}`, setupParams), per = u.PACKETS, LAST = u.PRESETS;

  test(T('the messages: lengths, packing, sums, both ways'), () => {
    const d = u.initPreset('Lead'); u.setVal(d, u.VALUES - 1, u.PRESET.at(-1)[2]); u.put(d, 211, -51); X.setTags(d, 0x10002); const l = u.presetMessages(5, LAST, d); assert.deepEqual([l.length, l[0].length, l[1].length], [per + 1, 32, 110]); const r = u.join(l)[0]; same(r.data, u.clean(d)); assert.deepEqual([r.n, r.id, X.tagsOf(r.data)], [LAST, 5, 0x10002]);
    const s = u.initSetup(); u.setSetup(s, 0, -3); const t = u.setupMessages(0, s); assert.deepEqual([t.length, t[0].length], [u.SETUP_PACKETS, 112]); same(u.join(t)[0].data, s); assert.equal(u.join(l.filter((_, i) => i !== 1)).length, 0, 'a missing part');
    for (const m of [l[1], t[2]]) { const bad = Uint8Array.from(m); bad[40] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(m), null); }
    for (const op of [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /delete/); assert.match(def.skipOnSend(u.msg(0, 0x33, 1)), /unknown/); assert.match(def.skipOnSend(u.valueMessage(0, 1200, 1)), /does not have/);
  });

  test(T('every value of the unit has a control, or is kept'), () => {
    const mapped = new Set([...presetParams.map((p) => p.index), u.at(275)]); assert.deepEqual(range(u.VALUES).filter((i) => !mapped.has(i)), C.KEPT); const set = new Set(setupParams.map((p) => p.index)); assert.deepEqual(range(u.SETTINGS).filter((i) => !set.has(i)), C.SETUP_KEPT);
    for (const l of [presetParams, setupParams]) { assert.equal(new Set(l.map((p) => p.key)).size, l.length); assert.equal(new Set(l.map((p) => `${p.group}|${p.label}`)).size, l.length); }
    for (const [rows, l] of [[u.PRESET, presetParams], [u.SETUP, setupParams]]) for (const p of l) if (p.index !== null && !p.key.match(/^(s9(1[89]|2[0-6])|p1017\.\d+)$/)) { const [id, lo, hi] = rows[p.index], e = ends(p); assert.deepEqual([p.id, e[0], e.at(-1)], [id, lo, hi], p.label); }
    assert.ok(C.SETUP_KEPT.includes(u.atSetup(u.IDS.own)) && C.SETUP_KEPT.includes(u.atSetup(u.IDS.now)));
  });

  test(T('live: each control, and the unit has the value of the editor'), () => {
    const o = open(d0, 3), d = u.initPreset('Live'); o.put(M.presetObject.sendAll.build(d, o.ctx)); const body = (x) => x.subarray(X.AT.values, X.AT.values + u.STEP); same(body(o.sim.state.edit), body(d)); u.put(d, 275, u.PRESET[u.at(275)][3]);
    for (const p of presetParams) { if (/^tag\d+$/.test(p.key)) continue; const l = ends(p); for (const v of [l[0], l.at(-1), l[l.length >> 1]]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); M.unit.dumpAt = -1e9; const out = M.live(p, v, d, o.ctx); assert.equal(out.length, 1, p.label); o.put(out); assert.equal(p.key.startsWith('p1017.') ? p.get(o.sim.state.edit) : u.val(o.sim.state.edit, p.index), v, p.label); } }
    assert.deepEqual(M.live(by('tag3'), 1, d, o.ctx), [], 'genres go with Store'); M.presetObject.sendAll.build(d, o.ctx); assert.equal(M.live(P(689), 0, d, o.ctx).length, per + 1, 'after a whole send everything goes whole for a moment');
    const s = u.initSetup(); u.setSetup(s, u.atSetup(u.IDS.own), 3); o.put(u.setupMessages(3, s)); M.unit.own = Uint8Array.from(s); for (const p of setupParams) { const l = ends(p); for (const v of [l[0], l.at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; o.put(M.liveSetup(p, v, s, o.ctx)); assert.equal(p.key.startsWith('s4990.') ? p.get(o.sim.state.setup) : u.setupVal(o.sim.state.setup, p.index), v, p.label); } } clearTimeout(M.unit.timer); M.unit.reads.clear();
  });

  test(T('the slider: a choice for each function, and only that of the function in use is there'), () => {
    const d = u.initPreset('Slider'), l = presetParams.filter((p) => p.key.startsWith('p1017.')); assert.equal(l.length, 11); l.forEach((p, k) => p.set(d, k % 4)); assert.deepEqual(l.map((p) => p.get(d)), l.map((_p, k) => k % 4));
    assert.equal(u.get(d, 1017), 0o32103210); writeParam(d, P(1019), 9); assert.deepEqual(l.filter((p) => !p.dynamic(d).hidden).map((p) => p.label), ['Harmony hold: goes back to']);
  });

  test(T('texts, and controls that are there only when they work'), () => {
    const d = u.initPreset(), type = (i, s) => { writeParam(d, P(i), P(i).parse(s)); return formatParam(P(i), readParam(d, P(i))); }, hidden = (i) => !!view(P(i), d).hidden;
    assert.equal(type(211, '-6 dB'), '-6 dB'); assert.equal(type(211, 'off'), 'OFF'); assert.match(type(954, 'L30'), /^L\s?30$/); assert.match(type(330, '2 s'), /^2\.0 s$/); assert.deepEqual([kindOf(0, 0), kindOf(0, 3), kindOf(12, 3), kindOf(16, 0)], ['chord', 'scale', 'shift', 'notes']);
    for (const [style, key, show] of [[0, 0, 963], [0, 3, 972], [12, 0, 981]]) { u.put(d, 75, style); u.put(d, 82, key); assert.deepEqual([963, 972, 981].filter((i) => !hidden(i)), [show]); } u.put(d, 75, 16); assert.ok(hidden(945) && !hidden(136)); u.put(d, 305, 0); assert.ok(hidden(309) && !hidden(311)); u.put(d, 305, 18); assert.ok(!hidden(309) && hidden(311)); u.put(d, 689, 12); assert.ok(hidden(690) && !hidden(708));
    writeParam(d, P(273), 40); assert.equal(u.get(d, 275), 40, 'both depths'); writeParam(d, by('tag0'), 1); assert.equal(X.tagsOf(d), 2);
  });

  test(T('presets: names, store with a backup, Put back, empty places'), async () => {
    const o = open(d0, 9), L = M.presetObject.slots, names = [], d = u.initPreset('St. Mine $'); assert.equal(X.nameOf(d), 'St. Mine $'); await L.scanBank(o.api, 0, (i, t) => { names[i] = t; }); assert.deepEqual([names.length, names[0], names[LAST - 1]], [LAST, 'Two up', '']);
    const was = Uint8Array.from(o.sim.state.presets[2]), ms = L.store(0, 2, o.ctx, d); assert.equal(await def.beforeWrite(o.api, ms), true); assert.equal(o.entries.length, 1); o.put(ms); same(o.sim.state.presets[2], d); assert.equal(await L.stored(o.api, 0, 2, d), true); await M.putBack.run(o.api); same(o.sim.state.presets[2], was); assert.ok(!M.putBack.available());
    await assert.rejects(L.fetch(o.api, 0, LAST - 1), /empty/); o.put(L.recall(0, 40, o.ctx)); assert.equal(o.sim.state.now, 41); same(await M.presetObject.fetch(o.api), u.clean(o.sim.state.presets[40])); assert.equal(M.unit.target, 40); same(L.recall(0, LAST - 1, o.ctx).flatMap((m) => Array.from(m)), [0xb0, def.midiNotes.join().match(/Bank select CC (\d+)/)[1] | 0, LAST - 1 >> 7, 0xc0, LAST - 1 & 127]); o.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(o.api), /SysEx ID/);
  });

  test(T('the setup: a whole one keeps the SysEx ID and the preset in use'), async () => {
    const o = open(d0, 9), st = o.sim.state, own = u.atSetup(u.IDS.own), now = u.atSetup(u.IDS.now); st.now = 7; u.setSetup(st.setup, now, 7); const file = u.initSetup(), k = setupParams[1].index, v = u.SETUP[k][2]; u.setSetup(file, k, v); u.setSetup(file, own, 4); await M.setupObject.fetch(o.api); o.put(M.setupObject.sendAll.build(file, o.ctx)); assert.deepEqual([st.id, u.setupVal(st.setup, own), u.setupVal(st.setup, now), u.setupVal(st.setup, k)], [9, 9, 7, v]);
    const raw = u.setupMessages(9, file); assert.equal(await def.beforeWrite(o.api, raw), true); o.put(raw); assert.equal(st.id, 4, 'the unit takes the ID of a file'); assert.deepEqual(await def.afterSend(o.api, raw), { lost: [], unread: [] }); assert.equal(st.id, 9); await M.putBack.run(o.api);
  });

  test(T('translator: exact within the unit, near for others'), () => {
    for (const n of range(20)) { const d = u.demoPreset(n), c = C.toCommon(d); same(C.fromCommon(c).data, u.clean(d)); delete c.extra; const r = C.fromCommon(c); if (Object.keys(c.effects).length) assert.equal(X.nameOf(r.data), X.nameOf(d)); else assert.match(r.report.dropped.join(), /Nothing/); }
    const r = C.fromCommon({ name: 'Bass', tempo: 90, effects: { distortion: { level: 1 }, delay: { time: 0.35, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', time: 2, level: 0.5 }, harmonizer: { type: 'Shift', voices: [{ semitones: 7, level: 1, pan: -1 }] } } }); assert.match(r.report.dropped.join(), /distortion/); assert.deepEqual([308, 309, 313, 212, 981, 954, 927, 928].map((i) => u.get(r.data, i)), [90, 350, 40, -6, 7, -100, 1, 0]); assert.equal(kindOf(u.get(r.data, 75), 0), 'shift');
  });
}
