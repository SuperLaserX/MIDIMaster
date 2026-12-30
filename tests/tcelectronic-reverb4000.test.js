// TC Electronic Reverb 4000 (js/devices/defs/tcelectronic-reverb4000.js): messages, values, storing, setup, files and translator against the simulator.
// The simulator is made from the same reading of TC's companion program; nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/tcelectronic-reverb4000.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE, S_SIZE, ALGORITHMS } = X, [P, S] = def.objects, T = X._test, range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16));
function open(yes = true) {
  const sim = X.simulate(), entries = [], sent = [], asked = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'tcelectronic-reverb4000' }, get ctx() { return { deviceId: g.deviceId, channel: 0, data: {}, names: {}, loaded, g }; }, slotNames: {}, setSlotName(_k, b, i, t) { g.slotNames[`${b}:${i}`] = t; }, setObjectData() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, asked, send, g, api: { g, get ctx() { return g.ctx; }, toast() {}, confirm: async (_t, q) => { asked.push(q); return yes; } } };
}
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };
const param = (algo, label, group) => { const l = T.params.filter((p) => p.algo === algo && p.label === label && (!group || p.group === group)); assert.ok(l.length, `${algo} ${label}`); return l[0]; };

test('messages as the companion program builds them', () => {
  same(X.askPreset(5, 0), hex('f0 00 20 1f 05 51 45 01 00 00 00 01 f7')); same(X.askHead(0, X.place(0x20, 1)), hex('f0 00 20 1f 00 51 46 01 20 02 00 01 00 00 00 60 f7')); same(X.askBank(0, 0x20), hex('f0 00 20 1f 00 51 49 01 20 01 f7'));
  same(X.setValue(0, 1, 2, 5, -25), hex('f0 00 20 1f 00 51 22 01 02 00 05 7f 67 f7')); same(X.recall(0, 3), hex('f0 00 20 1f 00 51 4c 01 00 03 00 01 f7'));
  const d = X.demoPreset(0), n = X.place(0x20, 6), m = X.presetMessage(0, n, d), body = m.slice(10, -2); same(m.slice(0, 10), hex('f0 00 20 1f 00 51 20 01 20 07')); assert.equal(body.length, 2 * SIZE);
  let sum = 0; for (let i = 0; i < SIZE; i++) sum += body[2 * i] << 4 | body[2 * i + 1]; assert.equal(m.at(-2), -sum & 127); same(X.parse(m).data, d); assert.equal(X.parse(m).n, n);
  assert.deepEqual([0, 3, 128 + 5, n, X.place(0x40, 0)].map(X.placeName), ['None', '003', '105', 'U07', 'C01']);
});
test('values read as in the program, and typed text comes back', () => {
  const show = (algo, label, v) => formatParam(param(algo, label), v), F = T.FORMAT;
  assert.equal(show(2, 'Master Decay', 150), '6.0 s'); assert.equal(show(2, 'Master Decay', 50), '0.50 s'); assert.equal(F.lvl.format(-100), 'Off'); assert.equal(F.lvl.format(-99), '-97.0 dB'); assert.equal(F.lvl.format(-80), '-40.0 dB'); assert.equal(F.lvl.format(-1), '-0.5 dB');
  assert.equal(F.xhi.format(67), 'Max.'); assert.equal(F.side.format(0), 'Center'); assert.equal(F.side.format(-29), '-2.9 dB R'); assert.equal(F.side.format(40), '-13 dB L');
  for (const p of T.params.filter((q) => q.algo && !q.options)) for (let v = p.min; v <= p.max; v++) { const t = formatParam(p, v), back = p.parse ? p.parse(t) : Number.parseFloat(t); assert.equal(formatParam(p, back), t, `${p.key} ${v} ${t}`); }
  for (const p of T.params) if (p.format && p.min !== undefined) assert.ok(!/NaN|undefined/.test(`${p.format(p.min)}${p.format(p.max)}`), p.key);
});
test('live: every control of every algorithm reaches its value', async () => {
  for (const algo of range(8).map((i) => i + 2)) {
    const u = open(); u.st.edit = X.initPreset('x', algo); const d = Uint8Array.from(await P.fetch(u.api)), shown = T.params.filter((p) => p.algo && !view(p, d).hidden); assert.equal(shown.length, ALGORITHMS[algo].rows.length); assert.equal(new Set(shown.map((p) => `${p.group}|${p.label}`)).size, shown.length, `labels of ${algo}`);
    for (const p of shown) { const was = p.get(d); for (const v of ends(view(p, d))) { writeParam(d, view(p, d), v); assert.equal(p.get(d), v, p.key); const ms = P.sendParam(p, v, d, u.g.ctx); assert.equal(ms.length, 1); ms.forEach(u.send); same(u.st.edit, d, p.key); } p.set(d, was); P.sendParam(p, was, d, u.g.ctx).forEach(u.send); }
  }
  const u = open(), d = Uint8Array.from(await P.fetch(u.api)); for (const p of T.params.filter((q) => q.wizard !== undefined)) { writeParam(d, p, 1 - p.get(d)); P.sendParam(p, 0, d, u.g.ctx).forEach(u.send); same(u.st.edit, d, p.key); }
});
test('limits follow the location and the 500 ms of NonLin 2', () => {
  const d = X.initPreset('x', 2), dec = param(2, 'Master Decay'), rows = Object.entries(X.LOCATIONS); assert.ok(rows.length > 5);
  for (const [n, [size, max, spots]] of rows) { param(2, 'Location Type').set(d, Number(n)); assert.equal(view(dec, d).max, max); assert.equal(view(T.params.find((p) => p.algo === 2 && p.slot === 1), d).max, size); assert.equal(view(param(2, 'Listening Pos.'), d).options.length, spots.length); }
  const e = X.initPreset('x', 8), t = [5, 6, 7].map((i) => T.params.find((p) => p.algo === 8 && p.slot === i)); t[0].set(e, 100); t[1].set(e, 150); assert.equal(view(t[2], e).max, 250);
});
test('an unknown algorithm shows no values and keeps its data', () => { const d = X.demoPreset(1); T.setWord(d, 0x70, 14); assert.equal(T.params.filter((p) => p.algo && !view(p, d).hidden).length, 0); assert.deepEqual(view(T.byKey.get('algo'), d).options.at(-1), [14, 'Algorithm 14']); same(X.parse(X.presetMessage(0, X.place(0x20, 0), d)).data, d); });
test('store: a copy first, read back, Put back', async () => {
  const u = open(), was = Uint8Array.from(u.st.banks.get(0x20)[2]), d = X.setName(X.demoPreset(5), 'New One'), ms = P.slots.store(0x20, 2, u.g.ctx, d); assert.deepEqual(await store(u, ms), { lost: [], unread: [] }); same(u.st.banks.get(0x20)[2], d); assert.equal(u.entries.length, 1);
  assert.equal(await P.slots.stored(u.api, 0x20, 2, d), true); assert.ok(T.putBack.available()); assert.equal(await T.putBack.run(u.api), true); same(u.st.banks.get(0x20)[2], was); assert.throws(() => P.slots.store(0, 1, u.g.ctx, d)); assert.match(P.slots.storeQuestion(0x20, 2, u.g.ctx, d), /copy first/);
});
test('Send plays the values only when the unit has the same algorithm', async () => {
  const u = open(); await P.fetch(u.api); const d = X.initPreset('Mine', 2, { 0: 33 }), ms = P.sendAll.build(d, u.g.ctx); assert.deepEqual(await store(u, ms), { lost: [], unread: [] }); assert.equal(T.word(u.st.edit, T.valueAt(0)), 33); assert.equal(P.name(u.st.edit), 'Mine'); assert.equal(u.entries.length, 1);
  assert.throws(() => P.sendAll.build(X.initPreset('x', 6), u.g.ctx), /user place/); await P.slots.play(u.api, 0, 4); await assert.rejects(T.putBack.run(u.api), /another algorithm/); await P.slots.play(u.api, 0, 0); assert.equal(await T.putBack.run(u.api), true); assert.equal(P.name(u.st.edit), 'Demo Concert');
  const v = open(); assert.throws(() => P.sendAll.build(d, v.g.ctx) && P.sendAll.build(X.initPreset('x', 9), v.g.ctx)); 
});
test('presets: names, empty places, open', async () => {
  const u = open(), names = []; await P.slots.scanBank(u.api, 0x20, (i, t) => { names[i] = t; }, () => false); assert.equal(names.length, 99); assert.equal(names[0], 'My Preset 1'); assert.equal(names[50], '(empty)'); await assert.rejects(P.slots.scanBank(u.api, 0x40, () => {}, () => false), /no such bank/);
  const d = await P.slots.fetch(u.api, 0, 3); assert.equal(P.name(d), 'Demo Gate'); same(u.st.edit, d); await assert.rejects(P.slots.fetch(u.api, 0x20, 60), /empty/);
});
test('the setup: every control, the device ID last, Put back with the new ID', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); assert.equal(d.length, S_SIZE);
  for (const p of S.params.filter((q) => q.label !== 'SysEx device ID')) for (const v of ends(view(p, d))) { writeParam(d, view(p, d), v); assert.equal(p.get(d), v, p.label); S.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.settings, d, p.label); }
  const e = Uint8Array.from(d); S.params.find((p) => p.label === 'SysEx device ID').set(e, 9); T.setWord(e, T.MAP + 6, X.place(0x20, 4)); const ms = S.sendAll.build(e, u.g.ctx); assert.equal(X.parse(ms.at(-1)).at, 1); assert.deepEqual(await store(u, ms), { lost: [], unread: [] }); assert.equal(u.g.deviceId, 9); same(u.st.settings, e);
  assert.equal(await T.putBack.run(u.api), true); same(u.st.settings, d); assert.equal(u.g.deviceId, 0); const off = X.simulate().state.settings; T.setWord(off, T.MIDI + 8, 0); assert.match(S.sendAll.question(off), /cannot reach/);
});
test('the device ID of the page follows its control, after the message', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)), p = S.params.find((q) => q.label === 'SysEx device ID'); p.set(d, 12); const [m] = S.sendParam(p, 12, d, u.g.ctx); assert.equal(m[4], 0); u.send(m); await new Promise((f) => setTimeout(f, 5)); assert.equal(u.g.deviceId, 12); same(await S.fetch(u.api), d);
});
test('the pages follow the unit', () => {
  const d = X.demoPreset(0); assert.equal(T.word(P.receive(X.setValue(0, 1, 2, 0, 77), d), T.valueAt(0)), 77); assert.equal(P.receive(X.setValue(0, 1, 3, 0, 77), d), null); assert.equal(P.receive(X.setValue(0, 0, 2, 0, 1), d), null); same(P.receive(X.presetMessage(0, 0, X.demoPreset(3)), d), X.demoPreset(3)); assert.equal(P.receive(X.presetMessage(0, 5, X.demoPreset(3)), d), null);
  const s = X.simulate().state.settings; assert.equal(T.word(S.receive(X.setValue(0, 0, 4, 3, 12), s), T.MAP + 6), 12); assert.equal(S.receive(X.setValue(0, 0, 3, 40, 12), s), null);
});
test('dangerous and damaged messages stay out', () => {
  const d = X.demoPreset(0), m = X.presetMessage(0, X.place(0x20, 0), d), bad = Uint8Array.from(m); bad[40] ^= 1; assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(bad), /damaged/); assert.match(def.skipOnSend(X.presetMessage(0, 5, d)), /factory/); assert.match(def.skipOnSend(X.presetMessage(0, X.place(0x40, 0), d)), /card/); assert.match(def.skipOnSend([0xff]), /reset/);
  for (const c of [0, 1, 2, 3]) assert.match(def.skipOnSend(T.msg(0, 0x4c, 1, 32, 1, c, 1)), /command/); for (const op of [0x4d, 0x4e, 0x7e]) assert.match(def.skipOnSend(T.msg(0, op, 1, 2, 3, 4, 5)), /unknown/); assert.match(def.skipOnSend(T.msg(0, 0x20, 0x7f, 0, 1, 0, 0, 0)), /unknown/); assert.match(def.skipOnSend(X.setValue(0, 0, 127, 0, 1)), /unknown/);
  assert.equal(def.recognise(m), true); assert.equal(def.recognise(Uint8Array.from([...m.slice(0, 5), 0x44, ...m.slice(6)])), false);
});
test('files: the whole unit, edit places as values, the ID of this unit', async () => {
  const u = open(), d = X.demoPreset(0), n = X.place(0x20, 0); await P.fetch(u.api); same(def.rewriteOnSend(X.presetMessage(4, n, d), u.g.ctx)[0], X.presetMessage(0, n, d)); assert.ok(def.rewriteOnSend(X.presetMessage(0, 0, d), u.g.ctx).every((m) => X.parse(m).what === 'value')); assert.throws(() => def.rewriteOnSend(X.presetMessage(0, 0, X.demoPreset(4)), u.g.ctx));
  const items = def.libraryItems([X.presetMessage(0, n, d), T.presetObject.toSyx(d, u.g.ctx), T.settingsObject.toSyx(u.st.settings, u.g.ctx), X.setValue(0, 1, 2, 0, 5)]); assert.deepEqual(items.map((i) => i.object), ['preset', 'preset', 'settings', null]); assert.match(items[3].label, /Master Decay = 5/); assert.match(def.sendQuestion([X.presetMessage(0, n, d)]).text, /U01/); assert.equal(def.sendQuestion([X.setValue(0, 1, 2, 0, 5)]), null);
});
test('translator', () => {
  for (let i = 0; i < 8; i++) { const d = X.demoPreset(i), c = X.toCommon(d), r = X.fromCommon(c); same(r.data, d); assert.equal(c.effects.reverb.type, ALGORITHMS[i + 2].name); }
  const r = X.fromCommon({ name: 'Big Plate', effects: { reverb: { type: 'Plate', seconds: 3, preDelayMs: 40, level: 0.5 }, delay: { timeMs: 300 } } }), c = X.toCommon(r.data); assert.equal(X.algoOf(r.data), 6); assert.equal(c.effects.reverb.seconds, 3); assert.equal(c.effects.reverb.preDelayMs, 40); assert.ok(Math.abs(c.effects.reverb.level - 0.5) < 0.02); assert.ok(r.report.dropped.some((t) => /delay/.test(t))); assert.equal(X.fromCommon({ name: 'x' }).data.length, SIZE);
});
