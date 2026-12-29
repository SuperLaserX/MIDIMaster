// TC Electronic G-Natural (js/devices/defs/tcelectronic-gnatural.js, with the shared tcelectronic-floor-*.js) against the simulator. The unit's own OS
// runs in tcelectronic-gnatural-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, P, X as MODEL } from '../js/devices/defs/tcelectronic-gnatural.js';
import * as COMMON from '../js/devices/defs/tcelectronic-floor-common.js';
import { def as nova, X as NOVA } from '../js/devices/defs/tcelectronic-novasystem.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const X = { ...COMMON, ...MODEL }, { NAMES, fromCommon, presetParams, toCommon } = P, { range } = X, settings = M.settingsObject.params, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
const by = (key) => presetParams.find((p) => p.key === key) ?? settings.find((p) => p.key === key), text = (d, key) => { const q = view(by(key), d); return formatParam(q, readParam(d, q)); }, get = (d, key) => readParam(d, by(key)), set = (d, key, v) => writeParam(d, view(by(key), d), v), [CMPM, CMP, BOOST, MOD, DLY, REV, GATEM, GATE, PIT] = range(9);
function rig() {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set() }, entries = [], toasts = [], sent = [], g = { ctx, entry: { id: 'tcelectronic-gnatural' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { sent.push(Uint8Array.from(m)); sim.handle(Uint8Array.from(m)); }, request: async (m, { match }) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, ctx, entries, toasts, sent, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async (_t, q) => { toasts.push(q); return true; } } };
}

test('messages: a preset has 154 words, the settings 91; the Nova System has others', () => {
  const d = X.initPreset('Strum'), m = X.presetMessage(3, 40, d); assert.equal(m.length, 648); same(m.slice(0, 10), [0xf0, 0, 0x20, 0x1f, 3, 0x59, 0x20, 1, 40, 0]); assert.equal(m[646], X.sum(Array.from(m.slice(30, 646)))); same(X.parse(m).data, d); assert.equal(X.parse(X.presetMessage(3, 61, d)).what, 'broken', 'place 61 is not there'); assert.equal(X.systemMessage(0, X.SETTINGS.init()).length, 374);
  assert.equal(def.recognise(m), true); assert.equal(nova.recognise(m), false); assert.equal(def.recognise(NOVA.presetMessage(3, 0, NOVA.initPreset())), false);
});

test('what is never sent', () => {
  const d = X.initPreset(); for (const [m, t] of [[X.msg(0, 0x7e, 1), /factory test/], [X.msg(0, 0x51, 0), /update/], [X.msg(0, 0x52, 2), /update/], [X.msg(0, 0x33, 2), /unknown/], [X.presetMessage(0, 30, d), /factory/]]) assert.match(def.skipOnSend(m), t); assert.equal(def.skipOnSend(X.presetMessage(0, 31, d)), null); assert.equal(def.skipOnSend(X.systemMessage(0, X.SETTINGS.init())), null); const m = X.presetMessage(0, 31, d); m[646] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});

test('places have the names of the display', () => { assert.deepEqual([1, 3, 4, 30, 31, 34, 60].map(X.placeName), ['F0-1', 'F0-3', 'F1-1', 'F9-3', 'U0-1', 'U1-1', 'U9-3']); const s = M.presetObject.slots; assert.deepEqual([s.count(0), s.count(1), s.slotLabel(1, 29), X.PLACES], [30, 30, 'U9-3', 60]); });

test('a zero ends the name, as on the display', () => { for (const m of [MODEL, NOVA]) { const d = m.initPreset('Abcdefgh'); d[4] = 0; assert.equal(COMMON.nameOf(d), 'Abcd'); COMMON.setName(d, 'Xy'); assert.equal(COMMON.nameOf(d), 'Xy'); assert.equal(d.indexOf(0) >= COMMON.NAME, true); } });

test('the simulator: identity, places, the edit buffer', () => {
  const sim = def.simulate(); same(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0], [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x1f, 0x59, 0, 0, 0, 0, 0, 1, 4, 0xf7]); assert.ok(X.isRefusal(sim.handle(X.request(0, 60))[0], 0)); const d = X.initPreset('New'); sim.handle(X.presetMessage(0, 5, d)); assert.notEqual(X.nameOf(sim.state.factory[4]), 'New'); sim.handle(X.presetMessage(0, 60, d)); same(X.parse(sim.handle(X.request(0, 60))[0]).data, d);
});

test('every control in every algorithm: what it writes is what it reads, and nothing else changes', () => {
  const seen = new Set(), linked = /^(tap|mod\.(speed|tempo))$/;
  for (const s of range(5)) {
    const d = X.initPreset(); NAMES.forEach((l, k) => { if (l.length) set(d, `${X.BLOCK[k].key}.type`, Math.min(s, l.length - 1)); });
    for (const p of presetParams) {
      const q = view(p, d); if (q.hidden || /\.type$/.test(p.key)) continue; seen.add(p.key); const list = q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d);
      for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.ok(formatParam(q, v), `${p.key} ${v}`); if (!linked.test(p.key)) assert.ok(d.filter((b, i) => b !== was[i]).length <= 3, `${p.key} changes one word`); same(X.fit(Uint8Array.from(d)), d, `${p.key} ${v}: the unit has nothing to change`); } d.set(was);
    }
  }
  assert.deepEqual(presetParams.filter((p) => !seen.has(p.key) && !/\.type$/.test(p.key)).map((p) => p.key), [], 'every control was visible in some algorithm'); assert.equal(new Set(presetParams.map((p) => p.key)).size, presetParams.length); assert.ok([...presetParams, ...settings].every((p) => p.label));
});

test('the two inputs have their own compressor, equalizer and gate', () => {
  const d = X.initPreset(), w = (k, i) => X.word(d, X.place(k, i)); assert.deepEqual([X.place(CMPM, 0), X.place(CMP, 0), X.place(GATEM, 0), X.place(GATE, 0)], [10, 26, 106, 122]); set(d, 'cmp.threshold', -33); set(d, 'eqm.band1gain', 7); set(d, 'gate.on', 1); set(d, 'eq.on', 1); assert.deepEqual([w(CMP, 1), w(CMPM, 1), w(GATEM, 6), w(GATE, 6), w(GATE, 15), w(GATEM, 15), w(GATE, 4), w(GATEM, 4)], [-33, -20, 7, 0, 1, 0, 1, 0]); set(d, 'boost.level', 9); assert.equal(w(BOOST, 0), 9);
});

test('Detune is a type of the modulation and a block of its own', () => {
  const d = X.initPreset(), on = () => [get(d, 'mod.on'), get(d, 'pit.on')]; set(d, 'mod.on', 1); assert.deepEqual(on(), [1, 0]); set(d, 'mod.type', 0); assert.deepEqual(on(), [0, 1]); assert.equal(view(by('mod.on'), d).hidden, true); assert.match(P.summary(d), /^Detune$/); set(d, 'mod.type', 4); assert.deepEqual(on(), [1, 0]); set(d, 'pit.on', 1); same(X.fit(Uint8Array.from(d)), d, 'both together is possible'); X.setVal(d, MOD, 0, 0); X.setOn(d, MOD, true); assert.equal(X.isOn(X.fit(d), MOD), false, 'the unit switches the modulation off with the type Detune');
});

test('linked values: note lengths, tremolo, the subdivision of the delay', () => {
  const d = X.initPreset(), T = (t) => X.TEXTS.tempo[1].indexOf(t); set(d, 'tap', 500); set(d, 'mod.tempo', T('1/4')); assert.equal(get(d, 'mod.speed'), 129); set(d, 'dly.delay', 370); set(d, 'dly.subdivision', 2); set(d, 'tap', 700); assert.deepEqual([get(d, 'dly.delay'), get(d, 'mod.speed')], [370, X.noteSpeed(700, 1)], 'the delay time stays until you tap on the unit'); assert.equal(text(d, 'dly.subdivision'), '1/8 dotted');
  X.setVal(d, MOD, 1, 60); X.fit(d); assert.equal(get(d, 'mod.speed'), 60, 'a chorus keeps the speed that is sent'); X.setVal(d, MOD, 0, 2); set(d, 'mod.on', 0); X.fit(d); assert.equal(get(d, 'mod.speed'), X.noteSpeed(700, 1), 'a tremolo does not, also when it is off'); set(d, 'mod.speed', 60); assert.equal(get(d, 'mod.tempo'), 0);
  const { sim } = rig(), at = (i) => 3 * i, play = () => { sim.handle(X.presetMessage(0, 0, d)); return X.parse(sim.handle(X.request(0, 0))[0]).data; }; X.setWordAt(sim.state.system, at(12), 1); X.setWordAt(sim.state.system, at(23), 2500); assert.deepEqual([get(play(), 'tap'), get(play(), 'dly.delay')], [2500, 1800], 'one tempo for all: the delay gets the tapped time, not longer than it can be'); set(d, 'dly.subdivision', 0); assert.equal(get(play(), 'dly.delay'), 370);
});

test('the pedal: the names follow the types', () => {
  const d = X.initPreset(), names = () => Object.fromEntries(view(by('pedal'), d).options); assert.equal(names()[17], 'Volume'); assert.equal(names()[13], undefined); set(d, 'mod.type', 2); assert.equal(names()[3], 'Modulation: width'); set(d, 'pedal', 3); set(d, 'mod.type', 0); assert.equal(names()[3], 'Nothing (3)', 'the number stays'); assert.equal(names()[13], 'Detune: voice 1');
});

test('store with a backup and Put back', async () => {
  const { sim, ctx, entries, api } = rig(), d = X.initPreset('Mine'), was = Uint8Array.from(sim.state.user[2]), S = M.presetObject.slots, ms = S.store(1, 2, ctx, d); assert.equal(X.parse(ms[0]).n, 33); await def.beforeWrite(api, ms); ms.forEach((m) => sim.handle(m)); same(sim.state.user[2], d); assert.equal(await S.stored(api, 1, 2, d), true); assert.equal(entries.length, 1); await M.putBack.run(api); same(sim.state.user[2], was);
});

test('settings: every control', () => {
  const d = X.SETTINGS.init(); for (const p of settings) { const was = Uint8Array.from(d), l = p.options ? p.options.map((o) => o[0]) : [p.min, p.max]; for (const v of l) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v)); assert.ok(d.filter((b, i) => b !== was[i]).length <= 3); } d.set(was); } assert.equal(text(d, 'in0'), 'F0-1'); assert.equal(text(d, 'in60'), 'None'); assert.equal(text(d, 'in30'), 'U0-1'); X.setWordAt(d, 3 * 8, 2); assert.equal(text(d, 'tapCC'), 'Off', 'the unit does not use controllers below 3');
});

test('sending the settings: the sound goes again, so that new levels work; a restart for the others', async () => {
  const { sim, api, toasts, sent } = rig(); X.setWordAt(sim.state.system, 3 * 44, 77); api.data = await M.settingsObject.fetch(api); X.setWordAt(api.data, 3 * 44, 5); set(api.data, 'volume', -6); assert.equal(await M.sendSettings(api), true); assert.deepEqual(sent.map((m) => X.parse(m).what), ['system', 'preset']); assert.equal(X.parse(sent[1]).n, 0); assert.equal(X.wordAt(sim.state.system, 3 * 44), 77, 'the calibration of the pedal stays'); assert.doesNotMatch(toasts.at(-1), /off and on/); assert.match(toasts.at(-1), /10 seconds/);
  api.data = await M.settingsObject.fetch(api); set(api.data, 'lineGain', 4); set(api.data, 'channel', 4); await M.sendSettings(api); assert.match(toasts.at(-1), /off and on: the MIDI channel, the line gain change only then/);
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(20)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); [CMP, MOD, DLY, REV, GATE, PIT].forEach((k) => assert.equal(X.isOn(r.data, k), X.isOn(d, k), `${n} ${k}`)); [CMP, MOD, DLY, REV].forEach((k) => { if (X.isOn(d, k)) assert.equal(X.algorithm(r.data, k), X.algorithm(d, k), `${n} algorithm ${k}`); }); assert.equal(X.isOn(r.data, CMPM), X.isOn(r.data, CMP), 'both inputs get the compressor'); }
  for (const [t, name] of [['Univibe', 'Chorus'], ['Vibrato', 'Vibrato'], ['Tri chorus', 'Chorus'], ['Tremolo', 'Tremolo'], ['Rotary', 'Tremolo'], ['Jet flanger', 'Flanger']]) { const e = fromCommon({ effects: { modulation: { type: t, hz: 1, level: 1 } } }).data; assert.equal(NAMES[MOD][X.algorithm(e, MOD)], name); assert.ok(X.isOn(e, MOD)); }
  const p = fromCommon({ effects: { pitch: { type: 'Pitch shifter', semitones: 7, level: 1 }, distortion: { type: 'Fuzz', drive: 1, level: 1 } } }); assert.equal(X.isOn(p.data, PIT), false); assert.ok(p.report.dropped.some((t) => /700 cent/.test(t))); assert.ok(p.report.dropped.some((t) => /distortion/.test(t))); const q = fromCommon({ effects: { pitch: { type: 'Detune', cents: 12, level: 1 }, eq: { bands: [{ hz: 1000, gain: 3, q: 1 }] } } }); assert.deepEqual([X.isOn(q.data, PIT), get(q.data, 'pit.voice1'), get(q.data, 'pit.voice2'), get(q.data, 'mod.type')], [true, 12, -12, 0]); assert.equal(get(q.data, 'eqm.band1gain'), 3);
  const v = fromCommon(NOVA && nova.objects[0].toCommon(NOVA.demoPreset(1))); assert.ok(X.isOn(v.data, MOD), 'a preset of the Nova System');
});
