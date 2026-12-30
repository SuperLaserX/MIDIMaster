// TC-Helicon VoiceLive Touch, VoiceLive Play, VoiceLive Play GTX, Play Acoustic and Play Electric (js/devices/defs/tchelicon-voicelive-touch.js, -play-preset.js):
// messages, controls, live edits, storing, files, translator, against the simulator. The units' own programs run in tchelicon-voicelive-touch-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as touch from '../js/devices/defs/tchelicon-voicelive-touch.js';
import * as play from '../js/devices/defs/tchelicon-voicelive-play.js';
import * as gtx from '../js/devices/defs/tchelicon-voicelive-play-gtx.js';
import * as acoustic from '../js/devices/defs/tchelicon-play-acoustic.js';
import * as electric from '../js/devices/defs/tchelicon-play-electric.js';
import * as sing from '../js/devices/defs/tchelicon-singthing.js';
import * as X from '../js/devices/defs/tchelicon-vl2-common.js';
import { voicesOf } from '../js/devices/defs/tchelicon-play-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';

const { range } = X, same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), ends = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max]);
/** The place of the SysEx ID in the setup. The VoiceLive Play has none. */
const OWN = (u) => u.atSetup(u.IDS.own);
/** An editor on the simulator, with the project's own request queue. */
function open({ def, M }, id = 0) {
  const { u } = M; if (OWN(u) === undefined) id = 0; const sim = def.simulate(), entries = [], sent = [], ears = {}, ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }; sim.state.id = id; if (OWN(u) !== undefined) u.setSetup(sim.state.setup, OWN(u), id);
  const transport = { input: {}, on: (e, f) => { (ears[e] ??= []).push(f); return () => {}; }, send: (m) => { sent.push(Array.from(m)); for (const r of sim.handle(Uint8Array.from(m))) queueMicrotask(() => (ears.sysex || []).forEach((f) => f(r))); } };
  const client = new DeviceClient(transport, { deviceName: u.UNIT, minGap: 0, timeout: 300 }), set = [], g = { ctx, connected: true, entry: { id: 'x' }, objectData: {}, setObjectData(k, d, how) { g.objectData[k] = d; set.push([k, d, how]); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport, client };
  Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0 }); clearTimeout(M.unit.timer); M.unit.reads.clear();
  return { sim, entries, sent, ctx, g, set, put: (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), api: { g, ctx, toast() {}, confirm: async () => true } };
}

const FAMILY = [play, gtx, acoustic, electric, sing];
for (const d0 of [touch, ...FAMILY]) {
  const { def, M } = d0, { u, P: C } = M, { presetParams, setupParams } = C, T = (t) => `${u.UNIT}: ${t}`, by = (k, l = presetParams) => l.find((p) => p.key === k), per = u.PACKETS, LAST = u.PRESETS, own = OWN(u), now = u.atSetup(u.IDS.now), genre = presetParams.find((p) => /^tag\d+$/.test(p.key)), body = (x) => x.subarray(X.AT.values, X.AT.values + u.STEP);

  test(T('the messages: lengths, packing, sums, both ways'), () => {
    const d = u.initPreset('Lead'); u.setVal(d, 1, u.PRESET[1][2]); X.setTags(d, 0x10002); const l = u.presetMessages(5, LAST, d), r = u.join(l)[0]; assert.deepEqual([l.length, l[0].length, l[1].length, l[0][5], r.n, r.id, X.tagsOf(r.data)], [per + 1, 32, 110, u.MODEL, LAST, 5, 0x10002]); same(r.data, u.clean(d));
    const s = u.initSetup(), t = u.setupMessages(0, s); assert.equal(t.length, u.SETUP_PACKETS); same(u.join(t)[0].data, s); assert.equal(u.join(l.filter((_, i) => i !== 1)).length, 0, 'a missing part');
    for (const m of [l[1], t.at(-1)]) { const bad = Uint8Array.from(m); bad[40] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(m), null); }
    for (const op of [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /delete/); assert.match(def.skipOnSend(u.valueMessage(0, 1200, 1)), /does not have/);
  });

  test(T('every value of the unit has a control, or is kept'), () => {
    const both = d0 === acoustic ? u.PRESET.findIndex(([id]) => id === 148) : -1, set = new Set(setupParams.map((p) => p.index)), mapped = new Set([...presetParams.map((p) => p.index), both]); if (d0 !== touch) assert.deepEqual(range(u.VALUES).filter((i) => !mapped.has(i)), C.KEPT); assert.deepEqual(range(u.SETTINGS).filter((i) => !set.has(i)), C.SETUP_KEPT);
    for (const l of [presetParams, setupParams]) { assert.equal(new Set(l.map((p) => p.key)).size, l.length); assert.equal(new Set(l.map((p) => `${p.group}|${p.label}`)).size, l.length); for (const p of l) assert.notEqual(p.help, p.label); }
    assert.ok(C.SETUP_KEPT.includes(now) && (own === undefined || C.SETUP_KEPT.includes(own)));
  });

  test(T('live: each control, and the unit has the value of the editor'), () => {
    const o = open(d0, 3), d = u.initPreset('Live'); o.put(M.presetObject.sendAll.build(d, o.ctx)); same(body(o.sim.state.edit), body(d));
    for (const p of presetParams) { if (p.index === null || p.part) continue; const l = ends(p); for (const v of [l[0], l.at(-1), l[l.length >> 1]]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); M.unit.dumpAt = -1e9; o.put(M.live(p, v, d, o.ctx)); assert.equal(p.id === u.PRESET[p.index][0] ? u.val(o.sim.state.edit, p.index) : u.setupVal(o.sim.state.setup, u.SETUP.findIndex((q) => q[0] === p.id)), v, p.label); } }
    assert.deepEqual(M.live(genre, 1, d, o.ctx), [], 'genres go with Store'); M.presetObject.sendAll.build(d, o.ctx); assert.equal(M.live(presetParams.find((p) => p.index !== null), 0, d, o.ctx).length, u.editMessages(0, d).length, 'after a whole send everything goes whole for a moment');
    const s = u.initSetup(); if (own !== undefined) u.setSetup(s, own, 3); o.put(u.setupMessages(o.sim.state.id, s)); M.unit.own = Uint8Array.from(s); for (const p of setupParams) { const l = ends(p); for (const v of [l[0], l.at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; o.put(M.liveSetup(p, v, s, o.ctx)); assert.equal(p.key.startsWith('s4990.') ? p.get(o.sim.state.setup) : u.setupVal(o.sim.state.setup, p.index), v, p.label); } } clearTimeout(M.unit.timer); M.unit.reads.clear();
  });

  test(T('presets: names, store with a backup, Put back, empty places, Play'), async () => {
    const o = open(d0, 9), L = M.presetObject.slots, names = [], d = u.initPreset('Mine'), st = o.sim.state; await L.scanBank(o.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, LAST); assert.ok(names[0] && !names[LAST - 1]);
    const was = Uint8Array.from(st.presets[2]), ms = L.store(0, 2, o.ctx, d); assert.equal(await def.beforeWrite(o.api, ms), true); assert.equal(o.entries.length, 1); o.put(ms); same(st.presets[2], d); assert.equal(await L.stored(o.api, 0, 2, d), true); await M.putBack.run(o.api); same(st.presets[2], was); assert.ok(!M.putBack.available()); await assert.rejects(L.fetch(o.api, 0, LAST - 1), /empty/);
    o.api.send = (m) => o.put([m]); if (d0 === play || d0 === sing) { st.presets[4] = u.initPreset('Fifth'); u.setVal(st.presets[4], 1, u.PRESET[1][1]); await L.play(o.api, 0, 4); same(body(st.edit), body(u.clean(st.presets[4]))); }
    else if (L.recall) { o.put(L.recall(0, 40, o.ctx)); assert.equal(st.now, 41); same(L.recall(0, LAST - 1, o.ctx).flatMap((m) => Array.from(m)), [0xb0, 32, 3, 0xc0, 115]); } else { st.presets[4] = u.initPreset('Fifth'); L.play(o.api, 0, 4); assert.equal(st.now, 5); st.presets[270] = u.initPreset('Far'); u.setVal(st.presets[270], 1, u.PRESET[1][1]); await L.play(o.api, 0, 270); same(body(st.edit), body(u.clean(st.presets[270]))); assert.equal(st.now, 5, 'no program change reaches it'); }
  });

  test(T('the setup: a whole one keeps the preset in use and the SysEx ID'), async () => {
    const o = open(d0, 9), st = o.sim.state; st.now = 7; u.setSetup(st.setup, now, 7); const file = u.initSetup(), p = setupParams.find((q) => !C.SETUP_DERIVED.has(q.index)), v = ends(p).at(-1); writeParam(file, p, v); if (own !== undefined) u.setSetup(file, own, 4); await M.setupObject.fetch(o.api); o.put(M.setupObject.sendAll.build(file, o.ctx)); assert.deepEqual([u.setupVal(st.setup, now), readParam(st.setup, p), own === undefined ? 9 : u.setupVal(st.setup, own)], [7, v, 9]);
  });

  test(T('translator: exact within the unit, near for others'), () => {
    for (const n of range(20)) { const d = u.demoPreset(n), c = C.toCommon(d); same(C.fromCommon(c).data, u.clean(d)); delete c.extra; const r = C.fromCommon(c); if (Object.keys(c.effects).length) assert.equal(X.nameOf(r.data), X.nameOf(d)); else assert.match(r.report.dropped.join(), /Nothing/); }
  });
}

for (const d0 of FAMILY) {
  const { M } = d0, { u, P: C } = M, P = (r) => C.byRole.get(r), hidden = (r, d) => !!view(P(r), d).hidden;
  test(`${u.UNIT}: texts, delay times and values of another device`, () => {
    const d = u.initPreset(), texts = u.textsOf(u.PRESET[u.at('delay.style')]); assert.ok(hidden('delay.time', d)); u.put(d, 'delay.style', texts.indexOf('SET TIME')); assert.ok(!hidden('delay.time', d) && !hidden('delay.time2', d)); if (P('gdelay.time')) { const l = u.textsOf(u.PRESET[u.at('gdelay.style')]); l.forEach((t, i) => { u.put(d, 'gdelay.style', i); assert.equal(!hidden('gdelay.time', d), /SLAP|SET TIME|300 MS|REVERB TANK/.test(t), t); }); }
    writeParam(d, P('delay.level'), P('delay.level').parse('-6 dB')); assert.equal(formatParam(P('delay.level'), readParam(d, P('delay.level'))), '-6 dB');
    const r = C.fromCommon({ name: 'Bass', tempo: 90, effects: { compressor: { level: 1 }, delay: { time: 0.35, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', time: 2, level: 0.5 }, harmonizer: { type: 'Shift', voices: [{ semitones: 12, level: 1 }] } } }), get = (k) => u.get(r.data, k); assert.match(r.report.dropped.join(), /compressor/); assert.deepEqual([get('tempo'), get('delay.time'), get('delay.time2'), get('delay.feedback'), get('on.delay'), get('on.harm')], [90, 350, 350, 40, 1, 1]); assert.ok(voicesOf(u.textsOf(u.PRESET[u.at('harm.style')])[get('harm.style')]).steps.includes(12));
  });
}

test('presets go between the four Play units and the SingThing value by value', () => {
  for (const a of FAMILY) for (const b of FAMILY) { if (a === b) continue; const d = a.M.u.demoPreset(1), r = b.M.P.fromCommon(a.M.P.toCommon(d)); assert.equal(X.nameOf(r.data), X.nameOf(d)); for (const k of ['harm.level', 'delay.level', 'rev.level', 'tempo', 'on.harm', 'on.rev']) assert.equal(b.M.u.get(r.data, k), a.M.u.get(d, k), k); }
});

test('SingThing: SFX is the transducer or the mod, and goes to and from units that have both', () => {
  const { M } = sing, { u, P: C } = M, P = (r) => C.byRole.get(r), hidden = (r, d) => !!view(P(r), d).hidden, d = u.initPreset('Sfx'), texts = u.textsOf(u.PRESET[u.at('tr.style')]);
  assert.equal(P('on.mod'), undefined); u.put(d, 'on.tr', 1); u.put(d, 'tr.style', 1); assert.ok(!hidden('tr.drive', d) && hidden('mod.level', d)); let r = play.M.P.fromCommon(C.toCommon(d)).data; assert.deepEqual([play.M.u.get(r, 'on.tr'), play.M.u.get(r, 'on.mod')], [1, 0]);
  u.put(d, 'tr.style', texts.indexOf('AUTO WAH')); assert.ok(hidden('tr.drive', d) && !hidden('mod.level', d)); r = play.M.P.fromCommon(C.toCommon(d)).data; const v = play.M.u; assert.deepEqual([v.get(r, 'on.tr'), v.get(r, 'on.mod'), v.textsOf(v.PRESET[v.at('mod.style')])[v.get(r, 'mod.style')]], [0, 1, 'AUTO WAH']);
  const back = C.fromCommon(play.M.P.toCommon(r)).data; assert.deepEqual([u.get(back, 'on.tr'), u.get(back, 'tr.style')], [1, texts.indexOf('AUTO WAH')]); v.put(r, 'mod.style', 2); assert.match(C.fromCommon(play.M.P.toCommon(r)).report.dropped.join(), /Mod: its style/);
  const w = u.initPreset('Slow'); assert.equal(u.get(w, 'mod.speed'), 0); assert.equal(formatParam(P('mod.speed'), 0), 'STYLE'); assert.equal(P('mod.speed').min, 5);
});

test('SingThing: a switch does one thing or switches any effects, and the unit gets time after each change', () => {
  const { def, M } = sing, { u, P: C } = M, p = C.setupParams.find((q) => q.key === 's.fn6.1'), s = u.initSetup(), of = (t) => p.options.find((o) => o[1] === t)?.[0]; assert.equal(p.options.length, 70); assert.equal(new Set(p.options.map((o) => o[0])).size, 70);
  assert.deepEqual([of('Harmony'), of('Harmony + Reverb'), of('Loop'), of('Tap tempo'), of('Loop stop')], [4, 20, 256, 512, 1024]); p.set(s, 20); assert.equal(u.setupVal(s, p.index), 20);
  assert.ok(def.gapAfter(u.valueMessage(0, 105, 1)) >= 80 && def.gapAfter(u.valueMessage(0, 301, 1)) >= 20); assert.deepEqual(u.editMessages(0, u.initPreset()).slice(-3).map((m) => M.parse(m).n), [484, 508, 488]);
});

test('Play Acoustic: the preset holds the sound of the BodyRez style CUSTOM twice, and the editor keeps both the same', async () => {
  const { M } = acoustic, { u, P: C } = M, row = (id) => u.PRESET.findIndex((q) => q[0] === id), P = (k) => C.presetParams.find((p) => p.key === `p.body.${k}`), d = u.initPreset('Body'), hidden = (k) => !!view(P(k), d).hidden;
  assert.ok(hidden('lowfreq') && hidden('ratio') && !hidden('lowgain')); writeParam(d, P('lowgain'), 5); assert.equal(u.val(d, row(879)), 0, 'the sound of CUSTOM stays'); writeParam(d, P('style'), 0); assert.deepEqual([readParam(d, P('lowgain')), readParam(d, P('lowfreq'))], [0, 56]); assert.ok(!hidden('lowfreq') && !hidden('ratio'));
  writeParam(d, P('lowfreq'), 100); writeParam(d, P('threshold'), -9); writeParam(d, P('ratio'), 7); assert.deepEqual([877, 897, 899].map((i) => u.val(d, row(i))), [100, -9, 7]);
  const o = open(acoustic), st = o.sim.state; st.edit = Uint8Array.from(d); u.put(st.edit, 'body.p1gain', -4); u.setSetup(st.setup, u.SETUP.findIndex((q) => q[0] === 810), 3); const r = await M.presetObject.fetch(o.api); assert.deepEqual([889, 899].map((i) => u.val(r, row(i))), [-4, 3]);
});
