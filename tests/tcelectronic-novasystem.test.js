// TC Electronic Nova System (js/devices/defs/tcelectronic-novasystem.js, with the shared tcelectronic-floor-*.js) against the simulator. The unit's own
// OS runs in tcelectronic-novasystem-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, P, X as MODEL } from '../js/devices/defs/tcelectronic-novasystem.js';
import * as COMMON from '../js/devices/defs/tcelectronic-floor-common.js';
import { def as major, X as MAJOR } from '../js/devices/defs/tcelectronic-gmajor2.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const X = { ...COMMON, ...MODEL }, { NAMES, fromCommon, presetParams, toCommon } = P, { range } = X, settings = M.settingsObject.params, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
const by = (key) => presetParams.find((p) => p.key === key) ?? settings.find((p) => p.key === key), text = (d, key) => { const q = view(by(key), d); return formatParam(q, readParam(d, q)); }, get = (d, key) => readParam(d, by(key)), set = (d, key, v) => writeParam(d, view(by(key), d), v), [CMP, DRV, MOD, DLY, REV, GATE, PIT] = range(7);
function rig() {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set() }, entries = [], toasts = [], sent = [], g = { ctx, entry: { id: 'tcelectronic-novasystem' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { sent.push(Uint8Array.from(m)); sim.handle(Uint8Array.from(m)); }, request: async (m, { match }) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, ctx, entries, toasts, sent, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async (_t, q) => { toasts.push(q); return true; } } };
}

test('a preset message: head, number, name, words, sum', () => {
  const d = X.initPreset('Lead'), m = X.presetMessage(3, 200, d); assert.equal(m.length, 520); same(m.slice(0, 14), [0xf0, 0, 0x20, 0x1f, 3, 0x63, 0x20, 1, 72, 1, 76, 101, 97, 100]); assert.equal(m[518], X.sum(Array.from(m.slice(30, 518)))); same(X.parse(X.presetMessage(3, 40, d)).data, d); assert.equal(X.parse(m).what, 'broken', 'place 200 is not there');
  const e = Uint8Array.from(d); e[19] = 0; same(X.parse(X.presetMessage(0, 0, e)).data, e, 'characters that are 0 stay'); assert.equal(X.nameOf(e), 'Lead'); X.setWord(d, X.AT.check, 1); assert.equal(X.parse(X.presetMessage(0, 0, d)).what, 'broken', 'the unit ignores a preset with another first word');
  assert.equal(def.recognise(m), true); assert.equal(major.recognise(m), false); assert.equal(def.recognise(MAJOR.presetMessage(3, 0, MAJOR.initPreset())), false); assert.equal(X.systemMessage(0, X.SETTINGS.init()).length, 526);
});

test('what is never sent', () => {
  const d = X.initPreset(); assert.match(def.skipOnSend(X.msg(0, 0x7e, 1)), /factory test/); assert.match(def.skipOnSend(X.msg(0, 0x51, 0)), /update/); assert.match(def.skipOnSend(X.msg(0, 0x52, 2)), /update/); assert.match(def.skipOnSend(X.msg(0, 0x33, 2)), /unknown/); assert.match(def.skipOnSend(X.presetMessage(0, 30, d)), /factory/); assert.equal(def.skipOnSend(X.presetMessage(0, 31, d)), null); assert.equal(def.skipOnSend(X.systemMessage(0, X.SETTINGS.init())), null);
  const m = X.presetMessage(0, 31, d); m[518] ^= 1; assert.match(def.skipOnSend(m), /damaged/); same(def.rewriteOnSend(X.presetMessage(4, 31, d), { deviceId: 2 })[0], X.presetMessage(2, 31, d)); assert.equal(def.rewriteOnSend(X.presetMessage(2, 31, d), { deviceId: 2 }), null);
});

test('places have the names of the display', () => { assert.deepEqual([1, 3, 4, 30, 31, 34, 90].map(X.placeName), ['F0-1', 'F0-3', 'F1-1', 'F9-3', '00-1', '01-1', '19-3']); const s = M.presetObject.slots; assert.deepEqual([s.count(0), s.count(1), s.slotLabel(1, 59), s.slotLabel(0, 29)], [30, 60, '19-3', 'F9-3']); });

test('the simulator: identity, places, the edit buffer', () => {
  const sim = def.simulate(); same(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0], [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x1f, 0x63, 0, 0, 0, 0, 0, 10, 0, 0xf7]); assert.equal(sim.handle(X.request(1, 0)).length, 0); assert.ok(X.isRefusal(sim.handle(X.request(0, 90))[0], 0)); const d = X.initPreset('New'); sim.handle(X.presetMessage(0, 5, d)); assert.notEqual(X.nameOf(sim.state.factory[4]), 'New'); sim.handle(X.presetMessage(0, 90, d)); same(X.parse(sim.handle(X.request(0, 90))[0]).data, d);
});

test('every control in every algorithm: what it writes is what it reads, and nothing else changes', () => {
  const seen = new Set(), linked = /^(tap|mod\.(on|speed|tempo)|dly\.tempo.*|pit\.feedback2)$/;
  for (const s of range(6)) {
    const d = X.initPreset(); NAMES.forEach((l, k) => { if (l.length) set(d, `${X.BLOCK[k].key}.type`, Math.min(s, l.length - 1)); });
    for (const p of presetParams) {
      const q = view(p, d); if (q.hidden || /\.type$/.test(p.key)) continue; seen.add(p.key); const list = q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d);
      for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.ok(formatParam(q, v), `${p.key} ${v}`); if (!linked.test(p.key)) assert.ok(d.filter((b, i) => b !== was[i]).length <= 3, `${p.key} changes one word`); same(X.fit(Uint8Array.from(d)), d, `${p.key} ${v}: the unit has nothing to change`); } d.set(was);
    }
  }
  assert.deepEqual(presetParams.filter((p) => !seen.has(p.key) && !/\.type$/.test(p.key)).map((p) => p.key), [], 'every control was visible in some algorithm'); assert.equal(new Set(presetParams.map((p) => p.key)).size, presetParams.length); assert.ok([...presetParams, ...settings].every((p) => p.label));
});

test('switches: 0 is on for the effects, 1 for the gate and the equalizer', () => {
  const d = X.initPreset(), w = (k, i) => X.word(d, X.place(k, i)); for (const [key, k] of [['cmp', CMP], ['drv', DRV], ['mod', MOD], ['dly', DLY], ['rev', REV], ['pit', PIT]]) { assert.equal(get(d, `${key}.on`), 0); set(d, `${key}.on`, 1); assert.equal(w(k, 15), 0, key); } set(d, 'gate.on', 1); assert.equal(w(GATE, 15), 1); set(d, 'eq.on', 1); assert.equal(w(GATE, 4), 1); set(d, 'drv.boost', 1); assert.equal(w(DRV, 13), 0); assert.equal(text(d, 'drv.boost'), 'On');
});

test('linked values: note lengths, tremolo and panner, the feedbacks of the pitch shifter', () => {
  const d = X.initPreset(), names = X.TEXTS.tempo[1], T = (t) => names.indexOf(t); set(d, 'tap', 500); set(d, 'dly.tempo', T('1/8D')); assert.equal(get(d, 'dly.delay'), 375); set(d, 'tap', 700); assert.equal(get(d, 'dly.delay'), 525, 'the time follows the tap tempo'); set(d, 'dly.tempo', T('1')); assert.equal(get(d, 'dly.delay'), 1800, 'not longer than the unit has'); set(d, 'dly.tempo', 0); assert.equal(get(d, 'dly.delay'), 1800); set(d, 'dly.delay', 123); set(d, 'tap', 300); assert.equal(get(d, 'dly.delay'), 123);
  set(d, 'tap', 700); set(d, 'mod.type', 4); set(d, 'mod.tempo', T('1/4')); assert.equal(X.noteSpeed(700, 1), get(d, 'mod.speed')); assert.deepEqual([X.noteSpeed(500, 1), X.noteSpeed(3000, 4), X.noteSpeed(100, 1), X.noteSpeed(200, 1), X.noteTime(100, 1, 1800)], [129, 19, 161, 161, 100], 'as measured'); const e = Uint8Array.from(d); X.setVal(e, MOD, 1, 60); X.fit(e); assert.equal(get(e, 'mod.speed'), 60, 'the unit does not touch the speed of an effect that is off'); set(e, 'mod.on', 1); assert.equal(get(e, 'mod.speed'), X.noteSpeed(700, 1)); set(e, 'mod.speed', 60); assert.equal(get(e, 'mod.tempo'), 0, 'an own speed needs no note length'); X.setVal(e, MOD, 0, 0); X.setVal(e, MOD, 3, T('1/4')); X.fit(e); assert.equal(get(e, 'mod.speed'), 60, 'a chorus keeps the speed that is sent');
  set(d, 'pit.type', 0); set(d, 'pit.feedback1', 90); set(d, 'pit.feedback2', 60); assert.deepEqual([get(d, 'pit.feedback1'), get(d, 'pit.feedback2')], [40, 60]); assert.equal(by('pit.feedback1').dynamic(d).max, 40); X.setVal(d, PIT, 8, 100); const sim = def.simulate(); sim.handle(X.presetMessage(0, 50, d)); sim.handle(X.presetMessage(0, 0, d)); const fb = (n) => X.val(X.parse(sim.handle(X.request(0, n))[0]).data, PIT, 7, 0, 100); assert.deepEqual([fb(50), fb(0)], [40, 0], 'a stored place keeps its words');
});

test('one tempo for all presets: the unit puts it into a preset that arrives', async () => {
  const { sim, ctx, api, g } = rig(), d = X.initPreset(); set(d, 'dly.tempo', 6); set(d, 'mod.tempo', 6); assert.equal(get(d, 'dly.delay'), 500); X.setWordAt(sim.state.system, 3 * 28, 1); X.setWordAt(sim.state.system, 3 * 41, 1000); sim.handle(X.presetMessage(0, 0, d)); const e = X.parse(sim.handle(X.request(0, 0))[0]).data; assert.deepEqual([get(e, 'tap'), get(e, 'dly.delay'), get(e, 'mod.speed')], [1000, 1000, 105]); X.setVal(d, MOD, 0, 3); sim.handle(X.presetMessage(0, 0, d)); assert.equal(get(X.parse(sim.handle(X.request(0, 0))[0]).data, 'mod.speed'), 129, 'but not that of a phaser that is off'); X.setVal(d, MOD, 0, 0);
  sim.handle(X.presetMessage(0, 40, d)); same(X.parse(sim.handle(X.request(0, 40))[0]).data, d); assert.equal(M.presetObject.warning(ctx), null); await M.readSystem(api); assert.match(M.presetObject.warning(ctx), /own tempo/); same(await M.presetObject.slots.fetch(api, 1, 9), e, 'Edit shows what plays'); assert.ok(g);
});

test('typed values: BPM, frequencies, pan, off, steps of a scale', () => {
  const d = X.initPreset(), type = (key, t) => { const q = view(by(key), d); writeParam(d, q, q.parse(t)); return text(d, key); }; assert.equal(type('tap', '120 bpm'), '500 ms (120 BPM)'); assert.match(type('mod.speed', '2 Hz'), /^(1\.9\d|2\.0\d) Hz$/); assert.equal(type('dly.lowcut', 'off'), 'Off'); assert.equal(type('eq.band1frequency', '1k'), '1.00 kHz'); set(d, 'pit.type', 0); assert.equal(type('pit.pan1', '20L'), '20L'); assert.equal(X.val(d, PIT, 3, -50, 50), -20); assert.equal(type('pit.level1', 'off'), 'Off'); set(d, 'pit.type', 4); assert.equal(type('pit.voice1.4', '3'), '+3'); assert.equal(X.val(d, PIT, 1, -12, 12), 2);
});

test('the pedal: the names follow the types', () => {
  const d = X.initPreset(), names = () => Object.fromEntries(view(by('pedal'), d).options); assert.equal(names()[-1], 'Off'); assert.equal(names()[2], 'Modulation: speed'); assert.equal(names()[5], undefined); set(d, 'mod.type', 4); assert.equal(names()[5], 'Modulation: width'); set(d, 'pedal', 5); set(d, 'mod.type', 0); assert.equal(names()[5], 'Nothing (5)', 'the number stays'); set(d, 'pit.type', 2); assert.equal(names()[16], 'Pitch: pitch');
});

test('store with a backup and Put back', async () => {
  const { sim, ctx, entries, api } = rig(), d = X.initPreset('Mine'), was = Uint8Array.from(sim.state.user[2]), S = M.presetObject.slots, ms = S.store(1, 2, ctx, d); assert.equal(X.parse(ms[0]).n, 33); await def.beforeWrite(api, ms); ms.forEach((m) => sim.handle(m)); same(sim.state.user[2], d); assert.equal(await S.stored(api, 1, 2, d), true); assert.equal(entries.length, 1); await M.putBack.run(api); same(sim.state.user[2], was);
});

test('settings: every control, the clock with a digital input, what needs a restart', () => {
  const d = X.SETTINGS.init(), seen = new Set(); for (const p of settings) { const was = Uint8Array.from(d), l = p.options ? p.options.map((o) => o[0]) : [p.min, p.max]; for (const v of l) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v)); } d.forEach((b, i) => { if (b !== was[i]) seen.add(i); }); d.set(was); } assert.equal(settings.length, 236);
  assert.equal(text(d, 'clock'), '48 kHz'); set(d, 'input', 2); assert.equal(X.wordAt(d, 3 * 37), 16); assert.equal(text(d, 'clock'), 'Digital'); assert.equal(text(d, 'in0'), 'F0-1'); assert.equal(text(d, 'in90'), 'None'); assert.equal(text(d, 'in30'), '00-1'); assert.equal(text(d, 'out59'), 'Program 60'); assert.equal(view(by('in30'), d).options.length, 91); const n = by('in30').dynamic(d, { names: { preset: new Map([['1:0', 'Lead']]) } }).options; assert.deepEqual(n[31], [31, '00-1 Lead']);
});

test('sending the settings: read first, keep what belongs to the unit, say when a restart is needed', async () => {
  const { sim, api, entries, toasts, sent } = rig(); api.data = X.SETTINGS.init(); assert.equal(await M.sendSettings(api), false); assert.match(toasts.at(-1), /Read the settings first/); assert.ok(M.settingsObject.warning(api.ctx));
  X.setWordAt(sim.state.system, 3 * 61, 77); X.setWordAt(sim.state.system, 3 * 57, 12); api.data = await M.settingsObject.fetch(api); assert.equal(M.settingsObject.warning(api.ctx), null); X.setWordAt(api.data, 3 * 61, 5); set(api.data, 'channel', 4); set(api.data, 'volume', -6); assert.equal(await M.sendSettings(api), true); assert.equal(X.wordAt(sim.state.system, 3 * 61), 77, 'the calibration of the pedal stays'); assert.equal(X.wordAt(sim.state.system, 3 * 49), -6); assert.match(toasts.at(-1), /off and on: the MIDI channel changes only then/); assert.equal(entries.length, 1); assert.deepEqual(sent.map((m) => X.parse(m).what), ['system', 'preset'], 'the sound goes again: the unit sets its levels when a preset arrives'); assert.equal(X.parse(sent[1]).n, 0); set(api.data, 'inputGain', 4); set(api.data, 'foot', 1); await M.sendSettings(api); assert.match(toasts.at(-1), /off and on: the input gain, the footswitches change only then/); set(api.data, 'inputGain', 0); set(api.data, 'foot', 0); await M.sendSettings(api); entries.length = 1;
  const file = [X.systemMessage(0, X.SETTINGS.init())]; assert.match(def.sendQuestion(file).text, /settings and the program maps/); assert.equal(await def.beforeWrite(api, file), true); const m = X.parse(file[0]).data; assert.equal(X.wordAt(m, 3 * 61), 77, 'also from a file'); assert.equal(X.wordAt(m, 3 * 57), 12); assert.equal(X.wordAt(m, 3 * 49), 0); sim.handle(file[0]); assert.deepEqual(await def.afterSend(api, file), { lost: [], unread: [] }); await M.putBack.run(api); assert.equal(X.wordAt(sim.state.system, 3 * 49), -6);
});

test('files: a dump becomes presets and settings', () => {
  const items = def.libraryItems([X.presetMessage(0, 31, X.demoPreset(1)), X.systemMessage(0, X.SETTINGS.init()), X.msg(0, 0x51, 0)]); assert.deepEqual(items.map((i) => [i.label, i.object]), [['User 00-1', 'preset'], ['Settings', 'settings'], ['Nova System update', null]]); same(M.settingsObject.fromSyx([X.systemMessage(0, X.SETTINGS.init())]), X.SETTINGS.init()); assert.equal(M.settingsObject.fromSyx([X.request(0, 1)]), null); assert.match(def.describe(X.request(0, 0)), /edit buffer/);
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(20)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); range(7).forEach((k) => assert.equal(X.isOn(r.data, k), X.isOn(d, k), `${n} ${k}`)); [CMP, DRV, MOD, DLY, REV, PIT].forEach((k) => { if (X.isOn(d, k)) assert.equal(X.algorithm(r.data, k), X.algorithm(d, k), `${n} algorithm ${k}`); }); }
  for (const [t, name] of [['Univibe', 'Phaser'], ['Smooth phaser', 'Phaser'], ['Vibrato', 'Vibrato'], ['Tri chorus', 'Chorus'], ['Tremolo', 'Tremolo'], ['Rotary', 'Panner']]) { const e = fromCommon({ effects: { modulation: { type: t, hz: 1, level: 1 } } }).data; assert.equal(NAMES[MOD][X.algorithm(e, MOD)], name); assert.ok(X.isOn(e, MOD)); }
  const p = fromCommon({ effects: { delay: { type: 'Ping-pong', ms: 2500, feedback: 0.5, level: 0.4 }, distortion: { type: 'Tube overdrive', drive: 0.5, level: 0.8 } } }); assert.equal(NAMES[DLY][X.algorithm(p.data, DLY)], 'Ping pong'); assert.equal(get(p.data, 'dly.width'), 100); assert.equal(get(p.data, 'dly.delay'), 1800); assert.ok(p.report.approximated.some((t) => /2500 ms/.test(t))); assert.equal(NAMES[DRV][X.algorithm(p.data, DRV)], 'Overdrive');
});
