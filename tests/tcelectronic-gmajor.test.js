// TC Electronic G-Major (js/devices/defs/tcelectronic-gmajor*.js): messages, controls, storing, files, translator, against the simulator.
// The unit's own OS runs in tcelectronic-gmajor-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M, P, X as MODEL } from '../js/devices/defs/tcelectronic-gmajor.js';
import * as COMMON from '../js/devices/defs/tcelectronic-gmajor-common.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const X = { ...COMMON, ...MODEL }, { NAMES, beats, fromCommon, presetParams, toCommon } = P, { range } = X, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key) => presetParams.find((p) => p.key === key), text = (d, key) => formatParam(by(key), readParam(d, by(key)));
function open(id = 0) {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], names = new Map(), ctx = { channel: 0, deviceId: id, names: { preset: names }, loaded: new Set() }; sim.state.id = id;
  const send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); }, g = { ctx, connected: true, entry: { id: 'tcelectronic-gmajor' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, setSlotName: (_k, b, i, t) => names.set(`${b}:${i}`, t), client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, toasts, entries, sent, names, ctx, send, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true } };
}

test('the message of a preset: length, packing, sum, both ways', () => {
  const d = X.initPreset('Lead'), m = X.presetMessage(5, 0, d); assert.equal(m.length, 615); same(m.slice(0, 9), [0xf0, 0, 0x20, 0x1f, 5, 0x48, 0x20, 0, 0]); same(X.parse(m).data, d); same(m.slice(29, 33), [0, 0x10, 0x23, 6]); // C8C800, the low bits first
  const n = X.parse(X.presetMessage(0, 200, d)); assert.deepEqual([n.n, n.id], [200, 0]); for (const f of [(b) => { b[60] ^= 1; }, (b) => { b[7] = 1; b[8] = 2; }]) { const bad = Uint8Array.from(m); f(bad); assert.equal(X.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); }
  assert.equal(X.parse(m.filter((_, i) => i < 200 || i > 203)).what, 'broken'); for (const i of [1, 2, 3, 5]) { const x = Uint8Array.from(m); x[i] ^= 1; assert.equal(X.parse(x), null, `byte ${i}`); }
});

test('nothing dangerous goes out: factory test, updates, unknown kinds, factory presets', () => {
  assert.match(def.skipOnSend(X.msg(0, 0x7e, 1)), /factory test/); assert.match(def.skipOnSend(X.msg(0, 0x52, 1, 2)), /update/); assert.match(def.skipOnSend(X.msg(0, 0x33, 1)), /unknown/); assert.match(def.skipOnSend(X.presetMessage(0, 100, X.initPreset())), /factory/); assert.equal(def.skipOnSend(X.presetMessage(0, 101, X.initPreset())), null); assert.equal(def.skipOnSend(X.request(0, 3)), null);
});

test('every control in every algorithm: what it writes is what it reads, and nothing else changes', () => {
  const seen = new Set();
  for (const s of range(6)) {
    const d = X.initPreset(); NAMES.forEach((l, k) => { if (l.length) writeParam(d, by(`${X.BLOCK[k].key}.type`), Math.min(s, l.length - 1)); }); presetParams.filter((p) => /\.m\d+$/.test(p.key)).forEach((p) => writeParam(d, p, 4));
    for (const p of presetParams) {
      const q = view(p, d); if (q.hidden || /\.type$/.test(p.key) && !['flt.type'].includes(p.key)) continue; if (p.key === 'flt.type') { seen.add(p.key); continue; } seen.add(p.key); const list = q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max], was = Uint8Array.from(d);
      for (const v of list) { writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); assert.notEqual(formatParam(q, v), undefined); same(X.parse(X.presetMessage(0, 0, d)).data, d); assert.ok(d.filter((b, i) => b !== was[i]).length <= 3, `${p.key} changes one word`); } d.set(was);
    }
  }
  const never = presetParams.filter((p) => !seen.has(p.key) && !/\.type$/.test(p.key)).map((p) => p.key); assert.deepEqual(never, [], 'every control was visible in some algorithm'); assert.equal(new Set(presetParams.map((p) => p.key)).size, presetParams.length);
});

test('texts are those of the display, and typed ones are understood', () => {
  const d = X.initPreset(), type = (key, t) => { writeParam(d, by(key), by(key).parse(t)); return text(d, key); }; assert.equal(type('flt.speed', '2 Hz'), '2.00 Hz'); assert.equal(type('flt.highcut', '1000 Hz'), '1.00 kHz'); assert.equal(type('flt.highcut', '3.5k'), '3.55 kHz'); assert.equal(type('dly.feedbacklowcut', 'off'), 'Off'); assert.equal(type('ng.band1frequency', '1 kHz'), '1.00 kHz'); assert.equal(type('tempo', '120 bpm'), '500 ms (120 BPM)'); assert.equal(type('rev.decay', '2.5'), '2.5 s'); assert.equal(type('pit.pan1', 'L30'), '30L');
  assert.equal(text(d, 'com.ratio'), '4.0:1'); writeParam(d, by('level'), -6); assert.equal(X.bits(d, X.AT.flags, 2, 7), 94); assert.equal(X.word(d, X.AT.flags) >> 11, 3, 'the bits above stay'); assert.equal(X.word(X.initPreset(), 0), 0xc8c800);
});

test('a value out of range shows as the limit, as on the unit, and stays as it was until it changes', () => {
  const d = X.initPreset(), was = (X.setVal(d, X.COM, 4, 7), X.setVal(d, X.DLY, 0, 12), Uint8Array.from(d)); assert.equal(text(d, 'com.gain'), '6 dB'); assert.equal(readParam(d, by('dly.type')), 2); same(d, was); same(X.parse(X.presetMessage(0, 101, d)).data, was);
});

test('another algorithm: a value that it cannot have becomes a plain one', () => {
  const d = X.initPreset(); assert.equal(text(d, 'flt.highestfrequency'), '6.31 kHz'); writeParam(d, by('flt.type'), 4); assert.equal(text(d, 'flt.tempo'), 'Ignored'); writeParam(d, by('flt.tempo'), 6); writeParam(d, by('flt.type'), 5); assert.equal(text(d, 'flt.tempo'), '1/4'); writeParam(d, by('flt.type'), 0); assert.equal(text(d, 'flt.highestfrequency'), '6.31 kHz');
});

test('modifiers follow the algorithm', () => {
  const d = X.initPreset(), m = (i) => view(by(`flt.m${i}`), d); writeParam(d, by('flt.type'), 0); assert.deepEqual([m(1).label, m(2).label, m(3).hidden], ['Mix', 'Output level', true]); writeParam(d, by('flt.type'), 2); assert.deepEqual(range(5).map((i) => m(i + 1).label), ['Speed', 'Depth', 'Feedback', 'Mix', 'Output level']); assert.ok(view(by('flt.m1.min'), d).hidden); writeParam(d, by('flt.m1'), 2); assert.equal(view(by('flt.m1.min'), d).label, 'Speed Min'); assert.equal(X.word(d, 0), 0xc8c802);
  assert.equal(presetParams.filter((p) => /\.m\d+$/.test(p.key)).length, X.MODS);
});

test('presets: names, empty places, store with a backup, Put back', async () => {
  const u = open(9), S = M.presetObject.slots, names = [], d = X.initPreset('Mine'); assert.equal((await M.presetObject.fetch(u.api)).length, X.SIZE); await S.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.deepEqual([names.length, names[0], names[10]], [100, 'My Preset 1', M.EMPTY]); await assert.rejects(S.fetch(u.api, 1, 50), /User 51 is empty/);
  const e = await S.fetch(u.api, 0, 4); same(u.sim.state.edit, e); assert.equal(S.writable(0), false); const was = Uint8Array.from(u.sim.state.user[3]), ms = S.store(1, 3, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send); same(u.sim.state.user[3], d); assert.equal(await S.stored(u.api, 1, 3, d), true); assert.ok(M.putBack.available()); await M.putBack.run(u.api); same(u.sim.state.user[3], was); assert.ok(!M.putBack.available());
  await def.beforeWrite(u.api, S.store(1, 60, u.ctx, d)); assert.equal(u.entries.length, 1, 'an empty place has nothing to keep'); assert.ok(!M.putBack.available()); u.names.set('1:3', 'Old'); assert.match(S.storeQuestion(1, 3, u.ctx, d), /replaces "Old"/); u.names.set('1:3', M.EMPTY); assert.match(S.storeQuestion(1, 3, u.ctx, d), /is empty/);
  const old = u.sim.handle; u.sim.handle = (b) => (X.parse(b)?.what === 'preset' ? [] : old(b)); assert.deepEqual(await def.afterSend(u.api, ms), { lost: ['User 4'], unread: [] }); u.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(u.api), /SysEx ID/);
});

test('the simulator answers the identity request as the unit does', () => { same(def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0], [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x1f, 0x48, 0, 0, 0, 0, 0, 1, 0x0b, 0xf7]); assert.equal(def.simulate().handle(X.request(127, 0)).length, 0); });

test('a change sends the whole preset to the edit buffer, the newest one only', () => {
  const d = X.initPreset(), out = M.presetObject.sendParam(by('level'), 0, d, { deviceId: 2 }); assert.equal(out.length, 1); assert.deepEqual([X.parse(out[0]).n, X.parse(out[0]).id, out.sendKey], [0, 2, 'preset:edit']); assert.equal(M.presetObject.sendAll.memory, false); assert.equal(def.sendQuestion(out), null); assert.match(def.sendQuestion([X.presetMessage(0, 150, d)]).text, /user 50/);
});

test('files: the ID of the unit is set, and the list of what is in one', () => {
  const d = X.demoPreset(2), out = def.rewriteOnSend(X.presetMessage(0, 104, d), { deviceId: 7 }); assert.deepEqual([X.parse(out[0]).id, X.parse(out[0]).n], [7, 104]); assert.equal(def.rewriteOnSend(X.presetMessage(7, 104, d), { deviceId: 7 }), null); const l = def.libraryItems([X.presetMessage(0, 3, d), X.presetMessage(0, 104, d), X.request(0, 0)]); assert.deepEqual(l.map((i) => [i.label, i.object]), [['Factory 3', 'preset'], ['User 4', 'preset'], ['G-Major request: edit buffer', null]]);
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(20)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); range(7).forEach((k) => assert.equal(X.isOn(r.data, k), X.isOn(d, k), `${n} ${k}`)); [X.CHO, X.DLY, X.REV, X.FLT, X.PIT].forEach((k) => { if (X.isOn(d, k)) assert.equal(X.algorithm(r.data, k), X.algorithm(d, k), `${n} algorithm ${k}`); }); if (X.isOn(d, X.REV)) assert.equal(text(r.data, 'rev.decay'), text(d, 'rev.decay')); }
  assert.deepEqual(['1/4', '1/4D', '1/8T', '1', 'Ignored'].map(beats), [1, 1.5, 1 / 3, 4, 0]); const d = X.initPreset(); X.setOn(d, X.DLY, true); writeParam(d, by('dly.tempo'), 6); assert.equal(toCommon(d).effects.delay.ms, 500);
  const r = fromCommon({ name: 'Other', effects: { distortion: { level: 1 }, chorus: { hz: 1, depth: 0.5, level: 0.4 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }] } } }); assert.match(r.report.dropped.join(), /distortion/); assert.equal(text(r.data, 'cho.speed'), '1.00 Hz'); assert.equal(text(r.data, 'ng.band1gain'), '4 dB'); assert.equal(readParam(r.data, by('eq.on')), 1); const p = fromCommon({ effects: { pitch: { cents: 700, level: 0.5 } } }); assert.equal(text(p.data, 'pit.voice1'), '+700 cent');
});

test('a complete dump: one part for every preset, empty places give nothing', async () => {
  const u = open(), parts = M.dumpSpec(u.g).plan(); assert.equal(parts.length, 200); assert.equal(new Set(parts.map((p) => p.label)).size, 200); assert.equal(X.parse(await parts[100].read()).n, 101); assert.equal(await parts[150].read(), null); assert.equal(u.names.get('1:50'), M.EMPTY); assert.equal(typeof def.missingParts, 'function');
});

test('pitch shifter: both feedbacks have 100% together, as in the unit', () => {
  const d = X.initPreset(), v = () => [readParam(d, by('pit.feedback1')), readParam(d, by('pit.feedback2'))], put = (k, x) => writeParam(d, by(k), x); put('pit.type', 3); put('pit.feedback1', 90); put('pit.feedback2', 60); assert.deepEqual(v(), [40, 60]); put('pit.feedback1', 100); assert.deepEqual(v(), [40, 60]); assert.equal(by('pit.feedback1').dynamic(d).max, 40); put('pit.feedback2', 0); put('pit.feedback1', 100); assert.deepEqual(v(), [100, 0]);
  X.setVal(d, X.PIT, 8, 30); const s = def.simulate(); s.handle(X.presetMessage(0, 150, d)); s.handle(X.presetMessage(0, 0, d)); const fb = (n) => X.val(X.parse(s.handle(X.request(0, n))[0]).data, X.PIT, 7, 0, 100); assert.deepEqual([fb(150), fb(0)], [100, 70], 'a stored place keeps its bytes');
});
