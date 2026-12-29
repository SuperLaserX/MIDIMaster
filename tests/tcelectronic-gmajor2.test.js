// TC Electronic G-Major 2 (js/devices/defs/tcelectronic-gmajor2.js): what it has beyond the G-Major, against the simulator. The shared modules
// are tested in tcelectronic-gmajor.test.js; the unit's own OS runs in tcelectronic-gmajor2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, P, X as MODEL } from '../js/devices/defs/tcelectronic-gmajor2.js';
import * as COMMON from '../js/devices/defs/tcelectronic-gmajor-common.js';
import { P as OLD, X as OLDX, def as oldDef } from '../js/devices/defs/tcelectronic-gmajor.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const X = { ...COMMON, ...MODEL }, { NAMES, fromCommon, presetParams, toCommon } = P, { range } = X, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
const by = (key) => presetParams.find((p) => p.key === key), text = (d, key) => { const q = view(by(key), d); return formatParam(q, readParam(d, q)); }, set = (d, key, v) => writeParam(d, by(key), v);

test('messages have the model byte 66; those of the G-Major are not taken', () => {
  const d = X.initPreset('Lead'), m = X.presetMessage(3, 0, d); assert.equal(m.length, 615); same(m.slice(0, 9), [0xf0, 0, 0x20, 0x1f, 3, 0x66, 0x20, 0, 0]); same(X.parse(m).data, d); assert.equal(oldDef.recognise(m), false); assert.equal(def.recognise(OLDX.presetMessage(3, 0, d)), false); assert.equal(X.word(d, X.AT.flags), 100 << 2);
  assert.match(def.skipOnSend(X.msg(0, 0x7e, 1)), /factory test/); assert.match(def.skipOnSend(X.msg(0, 0x51, 0)), /unknown/); assert.match(def.skipOnSend(X.msg(0, 0x52, 2)), /update/); assert.match(def.skipOnSend(X.presetMessage(0, 100, d)), /factory/); assert.equal(def.skipOnSend(X.presetMessage(0, 101, d)), null);
});

test('the simulator answers ID 127 as the unit does, and the identity request', () => {
  const sim = def.simulate(); assert.equal(sim.handle(X.request(127, 0)).length, 1); assert.equal(sim.handle(X.request(1, 0)).length, 0); same(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0], [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x1f, 0x66, 1, 0, 2, 0xf7]);
});

test('every control in every algorithm: what it writes is what it reads, and nothing else changes', () => {
  const seen = new Set();
  for (const s of range(13)) {
    const d = X.initPreset(); NAMES.forEach((l, k) => { if (l.length) set(d, `${X.BLOCK[k].key}.type`, Math.min(s, l.length - 1)); }); presetParams.filter((p) => /\.m\d+$/.test(p.key)).forEach((p) => writeParam(d, p, 4));
    for (const p of presetParams) {
      const q = view(p, d); if (q.hidden || /\.type$/.test(p.key)) continue; seen.add(p.key); const list = q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d);
      for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.ok(formatParam(q, v), `${p.key} ${v}`); assert.ok(d.filter((b, i) => b !== was[i]).length <= 3, `${p.key} changes one word`); } d.set(was);
    }
  }
  assert.deepEqual(presetParams.filter((p) => !seen.has(p.key) && !/\.type$/.test(p.key)).map((p) => p.key), [], 'every control was visible in some algorithm'); assert.equal(new Set(presetParams.map((p) => p.key)).size, presetParams.length); assert.ok(presetParams.every((p) => p.label));
});

test('the diatonic shifter: the steps have the names of the scale, typed ones are understood', () => {
  const d = X.initPreset(); set(d, 'pit.type', 4); const key = presetParams.find((p) => p.label === 'Voice 1' && !view(p, d).hidden).key, type = (t) => { const q = view(by(key), d); writeParam(d, q, q.parse(t)); return text(d, key); };
  assert.equal(type('3'), '+3'); assert.equal(readParam(d, by(key)), 2); assert.equal(type('-1 oct'), '-1 oct'); assert.equal(readParam(d, by(key)), -7); assert.equal(type('unison'), 'Unison'); set(d, 'pit.scale', 7); assert.equal(type('1 oct'), '+1 oct'); assert.equal(readParam(d, by(key)), 5, 'five notes in a pentatonic scale'); assert.equal(by('pit.scale').options[7][1], 'Minor pentatonic');
  X.setOn(d, X.PIT, true); assert.equal(toCommon(d).effects.pitch.cents, 1200); set(d, 'pit.scale', 0); writeParam(d, by(key), 2); assert.equal(toCommon(d).effects.pitch.cents, 400); writeParam(d, by(key), -1); assert.equal(toCommon(d).effects.pitch.cents, -100);
});

test('a threshold and a speed that can be off', () => {
  const d = X.initPreset(), type = (key, t) => { writeParam(d, by(key), by(key).parse(t)); return text(d, key); }; assert.equal(type('ng.threshold', '-30 dB'), '-30 dB'); assert.equal(type('ng.threshold', 'off'), 'Off'); assert.equal(type('ng.threshold', '0'), '0 dB'); set(d, 'cho.type', 11); assert.equal(type('cho.speed1', '2 Hz'), '2.00 Hz'); assert.equal(type('cho.speed1', 'Off'), 'Off'); assert.equal(type('cho.speedup', '1.5'), '1.50 s'); assert.deepEqual(by('routing').options.map((o) => o[1]), ['Serial', 'Semi-parallel', 'Parallel', 'Serial 2']);
});

test('modifiers follow the algorithm; places without use have no control', () => {
  const d = X.initPreset(), names = (key, n) => range(n).map((i) => view(by(`${key}.m${i + 1}`), d)).map((q) => (q.hidden ? null : q.label)); set(d, 'flt.type', 0); assert.deepEqual(names('flt', 4), ['Sweep', 'Mix', 'Output level', null]); set(d, 'flt.type', 2); assert.deepEqual(names('flt', 4), ['Mix', 'Output level', null, null]); set(d, 'flt.type', 5); assert.equal(names('flt', 4)[0], 'Speed'); assert.equal(by('flt.m5'), undefined, 'no algorithm uses it');
  set(d, 'cho.type', 8); assert.deepEqual(names('cho', 7), ['Speed', 'Depth', 'High cut', null, null, 'Output level', null]);
});

test('store with a backup and Put back', async () => {
  const sim = def.simulate(), ctx = { deviceId: 0, loaded: new Set() }, entries = [], g = { ctx, entry: { id: 'tcelectronic-gmajor2' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { sim.handle(Uint8Array.from(m)); }, request: async (m, { match }) => { const r = sim.handle(Uint8Array.from(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } }, api = { g, ctx, toast() {}, confirm: async () => true };
  const d = X.initPreset('Mine'), was = Uint8Array.from(sim.state.user[2]), S = M.presetObject.slots, ms = S.store(1, 2, ctx, d); await def.beforeWrite(api, ms); ms.forEach((m) => sim.handle(m)); same(sim.state.user[2], d); assert.equal(await S.stored(api, 1, 2, d), true); assert.equal(entries.length, 1); await M.putBack.run(api); same(sim.state.user[2], was);
});

test('translator: exact within the unit, near for others and from the G-Major', () => {
  for (const n of range(20)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); range(7).forEach((k) => assert.equal(X.isOn(r.data, k), X.isOn(d, k), `${n} ${k}`)); [X.CHO, X.DLY, X.REV, X.FLT, X.PIT].forEach((k) => { if (X.isOn(d, k)) assert.equal(X.algorithm(r.data, k), X.algorithm(d, k), `${n} algorithm ${k}`); }); }
  const old = OLDX.demoPreset(3), r = fromCommon(OLD.toCommon(old)); assert.ok(X.isOn(r.data, X.CHO) && NAMES[X.CHO][X.algorithm(r.data, X.CHO)] === 'Vintage phaser', 'the phaser is in another block'); assert.equal(text(r.data, 'cho.speed'), '0.891 Hz'); const back = OLD.fromCommon(toCommon(X.demoPreset(6))); assert.ok(OLDX.isOn(back.data, X.CHO));
  for (const [t, name] of [['Univibe', 'Vintage univibe'], ['Phaser', 'Smooth phaser'], ['Vibrato', 'Vibrato'], ['Tri chorus', 'Classic chorus'], ['Touch wah', 'Touch wah']]) { const e = fromCommon({ effects: { modulation: { type: t, hz: 1, level: 1 } } }).data; assert.ok([X.FLT, X.CHO].some((k) => X.isOn(e, k) && NAMES[k][X.algorithm(e, k)] === name), t); }
});

test('pitch shifter: both feedbacks have 100% together, as in the unit', () => {
  const d = X.initPreset(), v = () => [readParam(d, by('pit.feedback1')), readParam(d, by('pit.feedback2'))], put = (k, x) => writeParam(d, by(k), x); put('pit.type', 3); put('pit.feedback1', 90); put('pit.feedback2', 60); assert.deepEqual(v(), [40, 60]); put('pit.feedback1', 100); assert.deepEqual(v(), [40, 60]); assert.equal(by('pit.feedback1').dynamic(d).max, 40); put('pit.feedback2', 0); put('pit.feedback1', 100); assert.deepEqual(v(), [100, 0]);
  X.setVal(d, X.PIT, 8, 30); const s = def.simulate(); s.handle(X.presetMessage(0, 150, d)); s.handle(X.presetMessage(0, 0, d)); const fb = (n) => X.val(X.parse(s.handle(X.request(0, n))[0]).data, X.PIT, 7, 0, 100); assert.deepEqual([fb(150), fb(0)], [100, 70], 'a stored place keeps its bytes');
});
