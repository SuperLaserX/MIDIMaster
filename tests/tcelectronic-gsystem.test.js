// TC Electronic G-System (js/devices/defs/tcelectronic-gsystem.js) against the simulator. The unit's own OS runs in tcelectronic-gsystem-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, settingWrites } from '../js/devices/defs/tcelectronic-gsystem.js';
import * as X from '../js/devices/defs/tcelectronic-gsystem-common.js';
import * as P from '../js/devices/defs/tcelectronic-gsystem-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { range, NAMES, KEYS, S, L } = X, { presetParams, fromCommon, toCommon } = P, settings = M.settingsObject.params, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
const by = (key) => presetParams.find((p) => p.key === key) ?? settings.find((p) => p.key === key), get = (d, key) => readParam(d, by(key)), set = (d, key, v) => writeParam(d, view(by(key), d), v), text = (d, key) => { const q = view(by(key), d); return formatParam(q, readParam(d, q)); };
function rig() {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set() }, entries = [], toasts = [], sent = [], g = { ctx, entry: { id: 'tcelectronic-gsystem' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { sent.push(Uint8Array.from(m)); sim.handle(Uint8Array.from(m)); }, request: async (m, { match }) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, ctx, entries, toasts, sent, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async (_t, q) => { toasts.push(q); return true; } } };
}
const inUse = (sim) => X.presetInUse(sim.state.settings);

test('messages: a preset has 1044 bytes, the settings 2892', () => {
  const d = X.initPreset('Strum'), m = X.presetMessage(3, 140, d); assert.equal(m.length, 1044); same(m.slice(0, 10), [0xf0, 0, 0x20, 0x1f, 3, 0x55, 0x20, 1, 1, 12]); same(X.parse(m).data, d); m[20] ^= 1; assert.equal(X.parse(m).what, 'broken'); assert.equal(def.recognise(m), true);
  const s = X.settingsMessage(0, X.initSettings()); assert.equal(s.length, 2892); assert.equal(X.parse(s).what, 'settings'); same(X.write(0, 4, 5, [-1, 33]), [0xf0, 0, 0x20, 0x1f, 0, 0x55, 0x22, 4, 0, 5, 15, 15, 15, 15, 15, 15, 0, 0, 0, 0, 2, 1, 0xf7]); assert.deepEqual(X.parse(X.write(0, 4, 5, [-1, 33])).values, [-1, 33]);
});

test('what is never sent', () => {
  const d = X.initPreset(), msg = (...a) => Uint8Array.from([0xf0, 0, 0x20, 0x1f, 0, 0x55, ...a, 0xf7]);
  for (const [m, t] of [[msg(0x60, 1), /unknown/], [msg(0x51, 0), /unknown/], [msg(0x28, 2, 44, 1), /delete/], [msg(0x28, 1, 0, 1), /delete/], [X.emptyMessage(0x7f, 290), /empty/], [X.keepMessage(0, 100, 'A'), /in use/], [X.presetMessage(0, 99, d), /factory/], [X.write(0, 13, 0, [1]), /calibration/]]) assert.match(def.skipOnSend(m), t);
  for (const m of [X.presetMessage(0, 100, d), X.editorMode(0, true), X.write(0, 4, 4, [9])]) assert.equal(def.skipOnSend(m), null);
});

test('a store from a file goes in Editor Mode, with the right numbers of values and nothing outside the limits', () => {
  const d = X.initPreset(); X.setVal(d, 'mod', 5, 999); X.setWord(d, X.BLOCKS.flt.at, 11); X.setVal(d, 'flt', 0, 4); X.setVal(d, 'flt', 11, 77); const w = def.rewriteOnSend(X.presetMessage(9, 110, d), { deviceId: 2 }); assert.deepEqual(w.map((m) => X.parse(m).what), ['write', 'preset', 'write']); same(w[0], X.editorMode(2, true)); same(w[2], X.editorMode(2, false)); const out = X.parse(w[1]).data; assert.deepEqual([X.word(out, X.BLOCKS.flt.at), X.val(out, 'flt', 11), X.val(out, 'mod', 5), w[1][4]], [12, 0, 100, 2]); same(X.tidyPreset(out), out);
});

test('places have the names of the display', () => { assert.deepEqual([0, 3, 49, 50, 99, 100, 299].map(X.placeName), ['A0-1', 'A0-4', 'A9-5', 'B0-1', 'B9-5', '00-1', '39-5']); const s = M.presetObject.slots; assert.deepEqual([s.count(0), s.count(1), s.slotLabel(1, 199)], [100, 200, '39-5']); });
test('a zero ends the name, as on the display', () => { const d = X.initPreset('Abcdefgh'); d[4] = 0; assert.equal(X.nameOf(d), 'Abcd'); X.setName(d, 'Xy'); assert.equal(X.nameOf(d), 'Xy'); });

test('every control in every type: what it writes is what it reads, the unit has nothing to change, and the live message brings it', () => {
  const seen = new Set(), sim = def.simulate(), ctx = { deviceId: 0 };
  for (const t of range(11)) {
    const d = X.initPreset(); for (const k of KEYS) if (NAMES[k].length) set(d, `${k}.type`, Math.min(t, NAMES[k].length - 1)); range(38).forEach((m) => X.setModifier(d, m, [1 + m % 5, 10, 20, 30])); for (const m of X.liveMessages(0, d, 500)) sim.handle(m);
    for (const p of presetParams) {
      if (/\.type$/.test(p.key)) continue; const q = view(p, d); if (q.hidden) continue; seen.add(p.key); const list = q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d);
      for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.ok(formatParam(q, v), `${p.key} ${v}`); same(X.tidyPreset(d), d, `${p.key} ${v}`); for (const m of M.presetObject.sendParam(q, v, d, ctx)) sim.handle(m); const x = inUse(sim); X.setVal(x, 'dly', 8, X.val(d, 'dly', 8)); X.setVal(x, 'flt', 2, X.word(d, X.BLOCKS.flt.at + 3)); same(x, d, `${p.key} ${v}: live`); }
      d.set(was); for (const m of X.liveMessages(0, d, 500)) sim.handle(m);
    }
  }
  assert.deepEqual(presetParams.filter((p) => !seen.has(p.key) && !/\.type$/.test(p.key)).map((p) => p.key), []); assert.equal(new Set(presetParams.map((p) => p.key)).size, presetParams.length); assert.ok([...presetParams, ...settings].every((p) => p.label));
});

test('linked values: note lengths, the delay, a type with other places', () => {
  const d = X.initPreset(); P.clock.tempo = 500; set(d, 'mod.tempo', 7); assert.equal(get(d, 'mod.speed'), 128); set(d, 'dly.tempo', 5); assert.deepEqual([get(d, 'dly.delay'), X.val(d, 'dly', 3)], [750, 750]); set(d, 'dly.feedback', 55); assert.equal(X.val(d, 'dly', 10), 55); set(d, 'dly.type', 6); set(d, 'dly.feedback2', 11); assert.deepEqual([get(d, 'dly.feedback1'), get(d, 'dly.feedback2')], [55, 11]);
  set(d, 'mod.depth', 77); set(d, 'mod.type', 5); assert.deepEqual([get(d, 'mod.depth'), X.word(X.tidyPreset(d), X.BLOCKS.mod.at)], [77, 11]); assert.equal(X.noteSpeed(200, X.beats('1/32')), 208); assert.equal(text(d, 'mod.type'), 'Vintage Phaser');
});

test('a modifier: names follow the type, words that the unit does not take are free', () => {
  const d = X.initPreset(); assert.equal(view(by('m4.source'), d).label, 'Threshold'); set(d, 'cmp.type', 1); assert.equal(view(by('m4.source'), d).label, 'Gain'); assert.equal(view(by('m6.source'), d).hidden, true); assert.equal(view(by('m4.min'), d).hidden, true); set(d, 'm4.source', 2); set(d, 'm4.max', 80); assert.deepEqual(X.modifier(d, 4), [2, 0, 50, 80]); for (const w of [0xffffff, 0xc8ffff, 0xc800c8, 7]) { X.setWord(d, 125, w); assert.deepEqual(X.modifier(d, 0), [0, 0, 50, 100]); }
});

test('open, store, Put back, rename, delete', async () => {
  const { sim, api, ctx, entries, sent } = rig(), slots = M.presetObject.slots; let d = await slots.fetch(api, 1, 3); assert.equal(X.nameOf(d), 'My Preset 4'); same(inUse(sim), d); assert.equal(sim.state.damaged, 0);
  const fresh = await M.presetObject.fetch(api); same(fresh, d); set(d, 'rev.decay', 99); const msgs = slots.store(1, 3, ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(entries.length, 1); for (const m of msgs) await api.g.client.send(m); assert.equal(await slots.stored(api, 1, 3, d), true); assert.equal(get(sim.state.places[103], 'rev.decay'), 99); assert.deepEqual([sim.state.damaged, sim.state.editor], [0, 0]);
  await M.putBack.run(api); assert.notEqual(get(sim.state.places[103], 'rev.decay'), 99); X.setName(d, 'Other'); api.data = d; await M.rename.run(api); assert.equal(X.nameOf(sim.state.places[103]), 'Other'); assert.notEqual(get(sim.state.places[103], 'rev.decay'), 99);
  await M.remove.run(api); assert.equal(sim.state.places[103], null); assert.equal(sim.state.places.filter(Boolean).length, 111); await M.putBack.run(api); assert.equal(X.nameOf(sim.state.places[103]), 'Other'); await M.putBack.run(api); assert.equal(X.nameOf(sim.state.places[103]), 'My Preset 4');
  const into = slots.store(1, 50, ctx, d); await def.beforeWrite(api, into); for (const m of into) await api.g.client.send(m); assert.ok(sim.state.places[150]); await M.putBack.run(api); assert.equal(sim.state.places[150], null, 'an empty place is empty again'); assert.ok(sent.every((m) => X.parse(m).what !== 'delete' || (X.parse(m).n < 300 && X.parse(m).count === 1)));
});

test('following the unit: a report makes the page ask, a change made here is not lost, a store leaves Editor Mode on', async () => {
  const { sim, api, ctx, sent } = rig(), slots = M.presetObject.slots, wait = (ms) => new Promise((r) => setTimeout(r, ms)), asks = () => sent.filter((m) => X.parse(m)?.what === 'askSettings').length; await slots.fetch(api, 1, 3); const d = inUse(sim), report = X.write(0, 4, 1, [1]);
  assert.equal(M.presetObject.receive(report, d, ctx), null); assert.equal(asks(), 0, 'not followed: no question'); await M.setFollow(api, true); assert.equal(sim.state.editor, 1); await wait(150); assert.equal(asks(), 1); same(M.presetObject.receive(X.settingsMessage(0, sim.state.settings), d, ctx), d);
  M.presetObject.receive(report, d, ctx); M.presetObject.receive(report, d, ctx); await wait(250); assert.equal(asks(), 2, 'one question for two reports'); M.presetObject.sendParam(by('rev.decay'), 9, d, ctx); assert.equal(M.presetObject.receive(X.settingsMessage(0, sim.state.settings), d, ctx), null, 'older than the change here'); await wait(250); assert.equal(asks(), 3); assert.ok(M.presetObject.receive(X.settingsMessage(0, sim.state.settings), d, ctx));
  for (const m of slots.store(1, 5, ctx, d)) await api.g.client.send(m); assert.deepEqual([sim.state.editor, sim.state.damaged], [1, 0]); await M.setFollow(api, false); assert.equal(sim.state.editor, 0); M.presetObject.receive(report, d, ctx); await wait(200); assert.equal(asks(), 3); assert.equal(slots.store(1, 5, ctx, d).length, 3);
});

test('the settings: only changes go, and never what belongs to the unit', async () => {
  const { sim, api, sent } = rig(); let warned = 0; api.toast = () => { warned++; }; assert.equal(await M.sendSettings({ ...api, data: X.initSettings() }), false); assert.equal(warned, 1);
  const d = await M.readSettings(api), kept = Uint8Array.from(d); for (const p of settings) { d.set(kept); if (/^sw\d+\./.test(p.key)) set(d, p.key.split('.')[0], { press: 2, bank: 16, preset: 16, cc: 19 }[p.key.split('.')[1]]); const q = view(p, d); assert.ok(!/^sw/.test(p.key) || !q.hidden, p.key); if (q.hidden) continue; const list = q.options ? q.options.map((o) => o[0]) : [q.min, q.max]; for (const v of [...list, readParam(d, q)]) { const was = readParam(d, q); writeParam(d, q, v); assert.equal(readParam(d, view(p, d)), v, `${p.key} ${v} ${was}`); assert.ok(formatParam(q, v)); } } d.set(kept);
  set(d, 'channel', 5); set(d, 'loopLevel', 7); set(d, 'headroom', 5); set(d, 'sw1', 19); set(d, 'sw1.cc', 64); set(d, 'map0', 100); X.setSetting(d, 5, S.preset, 7); X.setSetting(d, 13, 2, 9); sent.length = 0; assert.equal(await M.sendSettings({ ...api, data: d }), true); const w = sent.map(X.parse).filter((m) => m.what === 'write'); assert.deepEqual(w.map((m) => [m.obj, m.at, m.values]), [[1, L.loopLevel, [7]], [1, L.headroom, [5]], [5, S.channel, [5]], [5, S.map, [100]], [5, S.switches, [19 | 64 << 16]]]);
  assert.equal(X.setting(sim.state.settings, 5, S.preset), 0); assert.equal(settingWrites(0, d, d).length, 0); await M.putBack.run(api); assert.equal(X.setting(sim.state.settings, 1, L.loopLevel), 10); assert.ok(settingWrites(0, d).every((m) => def.skipOnSend(m) === null));
  X.setSetting(d, 1, L.loopLevel, 10); assert.equal(view(by('headroom'), d).max, 2);
});

test('the translator: exact to itself, near from others', () => {
  const d = X.demoPreset(8); same(fromCommon(toCommon(d)).data, d); for (const n of range(12)) { const c = toCommon(X.demoPreset(n)); delete c.extra; const back = fromCommon(c), again = toCommon(back.data); assert.deepEqual(Object.keys(again.effects).sort(), Object.keys(c.effects).sort(), `demo ${n}`); for (const k of ['modulation', 'delay', 'reverb', 'wah']) assert.equal(again.effects[k]?.type, c.effects[k]?.type); same(X.tidyPreset(back.data), back.data); }
  const r = fromCommon({ name: 'X', effects: { delay: { type: 'Tape echo', ms: 2500, feedback: 0.4, level: 0.5 }, distortion: { type: 'fuzz', level: 1 } } }); assert.equal(get(r.data, 'dly.delay'), 1800); assert.ok(r.report.dropped.some((t) => /distortion/.test(t)));
});
