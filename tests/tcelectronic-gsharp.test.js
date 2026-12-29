// TC Electronic G-Sharp (js/devices/defs/tcelectronic-gsharp.js) against the simulator. The unit's own OS runs in tcelectronic-gsharp-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, fromCommon, params, settingParams, toCommon } from '../js/devices/defs/tcelectronic-gsharp.js';
import * as X from '../js/devices/defs/tcelectronic-gsharp-common.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { V, range } = X, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (k) => params.find((p) => p.key === k) ?? settingParams.find((p) => p.key === k), text = (d, k) => { const q = view(by(k), d); return formatParam(q, readParam(d, q)); };
function rig() {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set() }, entries = [], toasts = [], sent = [], g = { ctx, entry: { id: 'tcelectronic-gsharp' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { sent.push(Uint8Array.from(m)); sim.handle(Uint8Array.from(m)); }, request: async (m, { match }) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, ctx, entries, toasts, sent, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true } };
}
/** A preset as the unit has it in use: without a name, with its own input gain. */
const heard = (d, sim) => X.setVal(X.setName(Uint8Array.from(d), ''), V.gain, sim.now(V.gain));

test('messages', () => {
  const d = X.initPreset('Strum'), m = X.presetMessage(3, 40, d); assert.equal(m.length, 43); same(m.slice(0, 9), [0xf0, 0, 0x20, 0x1f, 3, 0x57, 0x20, 40, 0]); same(X.parse(m).data, d); m[12] ^= 1; assert.equal(X.parse(m).what, 'broken'); assert.equal(def.recognise(m), true);
  same(X.valueMessage(0, [[13, 500], [4, 9]]), [0xf0, 0, 0x20, 0x1f, 0, 0x57, 0x22, 2, 13, 116, 3, 4, 9, 0, 0xf7]); same(X.requestValues(0).slice(6), [0x47, 19, 0xf7]); same(X.parse(X.settingsMessage(0, X.initSettings())).data, X.initSettings()); assert.equal(X.isRefusal(X.refusal(3)), true);
});

test('what is never sent', () => {
  const msg = (...a) => Uint8Array.from([0xf0, 0, 0x20, 0x1f, 0, 0x57, ...a, 0xf7]); for (const m of [msg(0x7e, 0), msg(0x7e, 1), msg(0x7e, 1, 2, 3)]) assert.match(def.skipOnSend(m), /factory/); assert.match(def.skipOnSend(msg(0x51, 0)), /unknown/); assert.match(def.skipOnSend(msg(0x20, 1, 0)), /damaged/); assert.equal(def.skipOnSend(X.presetMessage(0, 4, X.initPreset())), null);
});

test('files: the ID of the unit, limits, and only settings that a file may write', () => {
  const d = X.initPreset('A'); d[20] = 0; d[21] = 0; d[25] = 0x75; const [m] = def.rewriteOnSend(X.presetMessage(9, 7, d), { deviceId: 2 }), q = X.parse(m); assert.deepEqual([q.id, q.n, X.val(q.data, V.tap), q.data[25]], [2, 7, 100, 5]); assert.equal(def.rewriteOnSend(X.presetMessage(2, 7, X.initPreset()), { deviceId: 2 }), null);
  const s = X.initSettings(); X.setSetting(s, V.channel, 9); X.setSetting(s, V.editor, 127); const [w] = def.rewriteOnSend(X.settingsMessage(9, s), { deviceId: 2 }); assert.deepEqual(X.parse(w).values.map(([i]) => i), M.KEPT); assert.deepEqual(M.KEPT, [0, 10, 11, 15]);
});

test('the numbers of the display texts', () => {
  const d = X.initPreset(); assert.deepEqual([text(d, 'timing'), text(d, 'feedback'), text(d, 'decay'), text(d, 'preDelay'), text(d, 'color'), text(d, 'effectsMix')], ['500 ms', '35%', '15.0 s', '100 ms', 'Normal', '50%']);
  X.setVal(d, V.timing, 0); assert.equal(text(d, 'timing'), '250 ms'); X.setVal(d, V.timing, 127); assert.equal(text(d, 'timing'), '1000 ms'); X.setVal(d, V.effect, 9); assert.deepEqual([view(by('timing'), d).label, text(d, 'timing'), view(by('feedback'), d).label], ['Speed', '4.47 Hz', 'Depth']);
  assert.equal(view(by('timing'), d).parse('1 Hz'), 92); X.setVal(d, V.effect, 5); assert.equal(X.delayMs(5, view(by('timing'), d).parse('0.4 s'), 500), 401); assert.equal(by('tap').parse('120 bpm'), 500); X.setVal(d, V.effect, 7); assert.deepEqual([view(by('tap'), d).hidden, view(by('feedback'), d).hidden, X.delayMs(7, 0, 0), X.delayMs(7, 127, 0)], [true, true, 50, 300]);
});

test('every control with every type: written, read, shown, and the live message brings it', () => {
  const sim = def.simulate(), ctx = { deviceId: 0 }, seen = new Set();
  for (const t of range(16)) {
    const d = X.initPreset(); X.setVal(d, V.effect, t); X.setVal(d, V.reverb, t); sim.handle(M.whole(ctx, d)[0]);
    for (const p of params) { const q = view(p, d); if (q.hidden) continue; seen.add(p.key); const list = q.options ? q.options.map(([v]) => v) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d); for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.ok(formatParam(q, v)); same(X.tidyPreset(d), d); for (const m of M.presetObject.sendParam(q, v, d, ctx)) sim.handle(m); same(sim.edit(), heard(d, sim), `${p.key} ${v}`); } d.set(was); sim.handle(M.whole(ctx, d)[0]); }
  } assert.equal(seen.size, params.length);
  for (const q of settingParams) { const s = X.initSettings(), list = q.options ? q.options.map(([v]) => v) : [0, 64, 127]; for (const v of list) { writeParam(s, q, v); assert.equal(readParam(s, q), v); assert.ok(formatParam(q, v)); } }
});

test('open, store, Put back', async () => {
  const { sim, api, ctx, entries } = rig(), slots = M.presetObject.slots, d = await slots.fetch(api, 0, 3); assert.equal(X.nameOf(d), 'Tape and Spring'); same(sim.edit(), heard(d, sim)); same(X.setName(await M.presetObject.fetch(api), 'Tape and Spring').slice(0, 22), d.slice(0, 22));
  X.setVal(d, V.decay, 99); const msgs = slots.store(0, 3, ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(entries.length, 1); for (const m of msgs) await api.g.client.send(m); assert.equal(await slots.stored(api, 0, 3, d), true); assert.equal(X.val(sim.state.places[3], V.decay), 99); await M.putBack.run(api); assert.notEqual(X.val(sim.state.places[3], V.decay), 99);
  await assert.rejects(slots.fetch(api, 0, 50), /empty/); assert.equal(await slots.fetchName(api, 0, 50), M.EMPTY); assert.match(slots.storeQuestion(0, 50, { names: { preset: new Map([['0:50', M.EMPTY]]) } }, d), /cannot be emptied/);
});

test('the settings: read, written, put back; the channel changes the device ID', async () => {
  const { sim, api, ctx, entries, g } = rig(), s = await M.settingsObject.fetch(api); assert.equal(X.setting(s, V.channel), 1); X.setSetting(s, V.routing, 127); X.setSetting(s, V.gain, 9); const msgs = M.settingsObject.sendAll.build(s, ctx); await def.beforeWrite(api, msgs); assert.equal(entries.length, 1); for (const m of msgs) await g.client.send(m); assert.deepEqual(await def.afterSend(api, msgs), { lost: [], unread: [] }); assert.deepEqual([sim.now(V.routing), sim.now(V.gain)], [127, 9]); await M.putBack.run(api); assert.deepEqual([sim.now(V.routing), sim.now(V.gain)], [0, 64]);
  X.setSetting(s, V.channel, 5); for (const m of M.settingsObject.sendParam(settingParams.find((p) => p.key === 'channel'), 5, s, ctx)) sim.handle(m); await new Promise((r) => setTimeout(r, 5)); assert.equal(g.deviceId, 4); assert.equal(sim.handle(X.request(4, 0)).length, 1); assert.equal(sim.handle(X.request(0, 0)).length, 0);
});

test('an effect that is switched off keeps its type', async () => { const { sim, api } = rig(), was = X.val(sim.edit(), V.effect); sim.handle(X.valueMessage(0, [[V.effectsOn, 0]])); assert.ok(was); assert.equal(X.val(await M.presetObject.fetch(api), V.effect), was); assert.equal(sim.now(V.effect), 0); });

test('the knobs of the unit: only with "Follow the knobs"', () => {
  const sim = def.simulate(), d = X.initPreset('Mine'); assert.deepEqual(sim.turn(V.decay, 9), []); sim.handle(X.valueMessage(0, [[V.editor, 127]])); const [m] = sim.turn(V.decay, 12), out = M.presetObject.receive(m, d); assert.equal(X.val(out, V.decay), 12); assert.equal(X.nameOf(out), 'Mine'); assert.equal(M.presetObject.receive(m, out), null); assert.equal(M.presetObject.receive(sim.turn(V.gain, 3)[0], out), null, 'the gain belongs to the unit');
  const s = X.initSettings(), t = M.settingsObject.receive(sim.turn(V.bypass, 127)[0], s); assert.equal(X.setting(t, V.bypass), 127); assert.equal(X.setting(M.settingsObject.receive(Uint8Array.of(0xb0, 82, 0), s), V.effectsOn), 0, 'a key of the unit'); assert.equal(M.settingsObject.receive(Uint8Array.of(0xb0, 7, 0), s), null); sim.handle(Uint8Array.of(0xc0, 2)); assert.notEqual(sim.now(V.tap), X.val(X.demoPreset(2), V.tap));
});

test('the translator: exact to itself, near from others', () => {
  for (const n of range(12)) { const d = X.demoPreset(n); same(fromCommon(toCommon(d)).data, d); const c = toCommon(d); delete c.extra; const back = fromCommon(c).data, again = toCommon(back); assert.deepEqual(Object.keys(again.effects), Object.keys(c.effects)); for (const k of ['delay', 'modulation', 'reverb']) { assert.equal(again.effects[k]?.type, c.effects[k]?.type); for (const f of ['ms', 'hz', 'depth', 'feedback', 'seconds', 'level']) if (c.effects[k]?.[f]) assert.ok(Math.abs(again.effects[k][f] / c.effects[k][f] - 1) < 0.05, `${n} ${k} ${f}`); } }
  const r = fromCommon({ name: 'X', effects: { delay: { type: 'Digital', ms: 3000, feedback: 0.4, level: 0.5 }, modulation: { type: 'chorus', hz: 1 }, distortion: { type: 'fuzz', level: 1 } } }); assert.equal(X.val(r.data, V.effect), 5); assert.ok(r.report.dropped.some((t) => /one effect/.test(t))); assert.ok(r.report.dropped.some((t) => /distortion/.test(t))); assert.ok(r.report.approximated.some((t) => /3000 ms -> 2460 ms/.test(t)));
});
