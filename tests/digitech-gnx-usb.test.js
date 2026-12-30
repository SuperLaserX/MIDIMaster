// DigiTech GNX4 and GNX3000 (js/devices/defs/digitech-gnx-usb.js). The simulator is made from the same sources as the editor (docs/devices/digitech-gnx4.md, digitech-gnx3000.md): nothing here proves how a
// real unit behaves. The messages shared with the RP family have their tests in digitech-rp500.test.js and digitech-rp-family.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G4 from '../js/devices/defs/digitech-gnx4.js';
import * as G3 from '../js/devices/defs/digitech-gnx3000.js';
import * as RP from '../js/devices/defs/digitech-rp500.js';
import { unpack } from '../js/devices/defs/digitech-rp-common.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const UNITS = { GNX4: G4, GNX3000: G3 }, each = (f) => async () => { for (const [n, U] of Object.entries(UNITS)) await f(U, n); }, range = (n) => Array.from({ length: n }, (_, i) => i);
const same = (a, b, t) => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), val = (P, d, id, at) => P.settingsOf(d).find((x) => x[0] === id && x[1] === at)?.[2], text = (P, id, at, v, d) => { const p = view(P.by.get(`${id}@${at}`), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
function open(U) {
  const { def, _test: T } = U, sim = U.simulate(), entries = [], sent = [], toasts = [], loaded = new Set(), objectData = {}, send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'x' }, objectData, get ctx() { return { deviceId: 0, channel: 0, data: objectData, names: {}, loaded }; }, setSlotName() {}, setObjectData(k, d) { objectData[k] = d; }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { for (const r of send(m)) { if (def.refusal(r)) throw Object.assign(new Error('no'), { refused: def.refusal(r) }); if (match(null, r)) return { raw: r }; } throw new Error('no answer'); } } };
  T.session.pause = 0; return { sim, st: sim.state, entries, sent, toasts, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const store = async (U, u, ms) => { assert.equal(await U.def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return U.def.afterSend(u.api, ms); }, splitUp = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };
const whats = (U, ms) => ms.map((m) => U._test.parse(m).what), other = (P, name = 'LEAD') => P.init(name, { dist: 1289, delay: 1029, reverb: 1111, fx: 860, wham: 1345 });

test('each unit: family, number, banks, the thank-you to gdigi, from documents', () => {
  assert.equal(G4.def.sysex.model, 3); assert.equal(G3.def.sysex.model, 4); assert.equal(G4.def.objects[0].slots.count(), 80); assert.equal(G3.def.objects[0].slots.count(), 65);
  assert.deepEqual(G4.def.objects[0].slots.banks, [[1, 'User'], [0, 'Factory'], [3, 'Card']]); assert.deepEqual(G3.def.objects[0].slots.banks, [[1, 'User'], [0, 'Factory 1'], [5, 'Factory 2']]); assert.deepEqual([[1, 0], [0, 4], [3, 79]].map((x) => G4.slotName(...x)), ['1', 'F5', 'C80']); assert.deepEqual([[1, 64], [0, 0], [5, 0]].map((x) => G3.slotName(...x)), ['65', 'A1', 'B1']);
  for (const U of Object.values(UNITS)) { assert.equal(U.def.fromDocs, true); assert.match(U.def.credits.text, /gdigi/); assert.match(U.def.coverage, /not checked on a unit/); assert.equal(U._test.valueMessage(1, 2, 3)[5], 0x5c); assert.ok(!JSON.stringify([U.def.midiNotes, U.def.coverage]).includes('5E')); } assert.ok(RP.def.credits, 'the RP units keep theirs');
});
test('a unit takes only its own messages, and says which one answers', each(async (U, n) => {
  const mine = U._test.valueMessage(2434, 6, 50); for (const X of [G4, G3, RP]) assert.equal(X.def.isOwn(mine), X === U); const u = open(U), o = n === 'GNX4' ? 4 : 3; u.sim.handle = () => [U._test.wrap(0, 0x5c, o, 2, [0, 0x5c, o])]; await assert.rejects(U.def.objects[0].fetch(u.api), new RegExp(`not a ${n}: it answers as ${o === 3 ? 'GNX4' : 'GNX3000'}`));
  u.sim.handle = () => [U._test.wrap(0, 0x5e, 5, 2, [0, 0x5e, 5])]; await assert.rejects(U.def.objects[0].fetch(u.api), /not a GNX/);
}));
test('numbers and texts of the settings', () => {
  const P = G3.P, d = P.init('A', { fx: 880, dist: 1290, delay: 1031, wham: 1346, comp: 0 });
  const t = [[1862, 15, 2000, '2000 ms'], [1863, 15, 100, 'Hold'], [1867, 15, 0, '1'], [1670, 5, 0, '-24 cents'], [1670, 5, 24, '+24 cents'], [195, 4, 11, 'Infinite'], [2882, 14, 1, 'Vibrato'], [261, 7, 0, '1'], [261, 7, 98, '99'], [2499, 8, 0, '50 Hz'], [2499, 8, 250, '300 Hz'], [2501, 10, 4700, '5000 Hz'], [2504, 8, 24, '+12 dB'], [2561, 9, 0, '-12.0 semitones'], [2560, 11, 595, 'SVT Bass 8x10'], [2496, 10, 351, 'Hart Bass'], [260, 7, 2, 'Warped']];
  for (const [id, at, v, s] of t) assert.equal(text(P, id, at, v, d), s, `${id}@${at}`);
  assert.equal(P.blockOf('amp').kinds.length, 45); assert.equal(P.blockOf('dist').kinds.length, 11); assert.equal(G4.P.blockOf('dist').kinds.length, 10); assert.equal(P.blockOf('fx').kinds.length, 16); assert.equal(G4.P.blockOf('fx').kinds.length, 15); assert.equal(G4.P.blockOf('reverb').kinds.length, 10);
  const x = G4.P.init('B', { fx: 868 }); assert.equal(text(G4.P, 1543, 14, 100, x), 'Infinite'); P.setType(x, G4.P.blockOf('fx'), 865); assert.equal(text(G4.P, 1351, 14, 130, x), '1500 Hz');
});
test('every control: its values go out, come back and stay inside its limits', each((U) => {
  const { P, def, _test: T } = U, O = def.objects[0]; for (const b of P.BLOCKS) for (const [k] of b.kinds) { const d = P.init('A', { [b.key]: k }); for (const p of P.params) { const q = view(p, d); if (q.hidden || p.row.assign || p.row.at !== b.at) continue; for (const v of q.options ? q.options.map(([x]) => x) : [q.min, q.max]) { const e = Uint8Array.from(d); p.set(e, v); assert.equal(p.get(e), v); if (!p.row.type) { const m = T.parse(O.sendParam(p, v, e)[0]); assert.deepEqual(m.list[0], [p.row.id, p.row.at, v]); } } } }
}));
test('a preset is start, list, eight pieces of amp data, end; the data comes back byte for byte', each(async (U) => {
  const { P, def, _test: T } = U, O = def.objects[0], u = open(U), d = await O.fetch(u.api), [A, C] = P.sections; assert.equal(P.objectsOf(d).length, 8); same(d, u.st.edit);
  const ms = O.sendAll.build(d); assert.deepEqual(whats(U, ms), ['start', 'list', ...Array(8).fill('object'), 'end']); assert.equal(T.parse(ms[0]).more, 10); assert.deepEqual(ms.slice(2, 10).map((m) => { const o = T.parse(m); return [o.section, o.bank, o.n]; }), [[A, 4, 0], [A, 4, 1], [C, 4, 0], [C, 4, 1], [A, 4, 2], [A, 4, 3], [C, 4, 2], [C, 4, 3]]);
  same(O.fromSyx(splitUp(O.toSyx(d))), d); assert.ok(ms.every((m) => def.recognise(m) && !def.skipOnSend(m))); assert.deepEqual(await store(U, u, ms), { lost: [], unread: [] });
  const raw = P.putObjects(P.init('BIG'), [{ section: A, n: 0, name: 'X', data: range(5000).map((i) => i * 7 & 255) }]); same(O.fromSyx(splitUp(O.toSyx(raw))), raw, 'long data, every byte value'); assert.throws(() => P.putObjects(P.init('X'), [{ section: A, n: 0, name: 'X', data: Array(30000).fill(1) }]), /longer/);
  const m = Uint8Array.from(ms[2]); m[60] ^= 1; assert.equal(T.parse(m).what, 'broken');
}));
test('a preset without amp data: the amps that play go with it; the GNX3000 then sets each amp by its number, amps and cabinets first', async () => {
  const none = other(G4.P); { const u = open(G4), O = G4.def.objects[0]; G4._test.session.objects = []; assert.deepEqual(whats(G4, O.sendAll.build(none)), ['start', 'list', 'end']); await O.fetch(u.api); const was = G4.P.objectsOf(u.st.edit), ms = O.sendAll.build(none); assert.equal(ms.length, 11); assert.deepEqual(await store(G4, u, ms), { lost: [], unread: [] }); assert.deepEqual(G4.P.objectsOf(u.st.edit), was); }
  const { P, def, _test: T } = G3, O = def.objects[0], u = open(G3); await O.fetch(u.api); const d = P.init('LEAD', { amp: 317, ampB: 323, '2560@9': 581, '2560@11': 578, '2497@8': 77, '2500@10': 3 }), ms = O.slots.store(1, 5, u.g.ctx, d), w = whats(G3, ms); assert.equal(w[10], 'end'); assert.equal(w.at(-1), 'move');
  const values = ms.slice(11, -1).map((m) => T.parse(m).list[0]); assert.deepEqual(values.slice(0, 4), [[2496, 8, 317], [2496, 10, 323], [2560, 9, 581], [2560, 11, 578]]); assert.ok(values.some(([id, at, v]) => id === 2497 && at === 8 && v === 77)); assert.deepEqual(await store(G3, u, ms), { lost: [], unread: [] }); assert.deepEqual(P.ampNames(P.objectsOf(u.st.user[5]), 0), ['JCM800', 'British Green 4x12']); assert.equal(val(P, u.st.user[5], 2500, 10), 3);
});
test('a new amp on the GNX3000 drops the old amp data; other settings keep it', async () => {
  const { P, def } = G3, d = await def.objects[0].fetch(open(G3).api), p = (k) => P.by.get(k); writeParam(d, p('2497@8'), 12); assert.equal(P.objectsOf(d).length, 8); writeParam(d, p('2496@8'), val(P, d, 2496, 8)); assert.equal(P.objectsOf(d).length, 8, 'the same amp'); writeParam(d, p('2496@8'), val(P, d, 2496, 8) === 317 ? 318 : 317); assert.equal(P.objectsOf(d).length, 0);
});
test('presets: banks, names, store, the copy, Put back, the dump and back', each(async (U, n) => {
  const { P, def, _test: T } = U, O = def.objects[0], N = O.slots.count(), u = open(U), names = []; for (const [b] of O.slots.banks) { await O.slots.scanBank(u.api, b, (i, t) => { names[i] = t; }); assert.equal(names.length, N); } const third = n === 'GNX4' ? 3 : 5; const x = await O.slots.fetch(u.api, third, 7); same(x, u.st.more.get(third)[7]); assert.throws(() => O.slots.store(third, 1, u.g.ctx, x), /cannot be replaced/); assert.equal(O.slots.writable(third), false);
  const was = Uint8Array.from(u.st.user[2]), play = Uint8Array.from(u.st.edit); assert.deepEqual(await store(U, u, O.slots.store(1, 2, u.g.ctx, u.st.factory[9])), { lost: [], unread: [] }); same(u.st.user[2], u.st.factory[9]); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); same(u.st.user[2], was); same(u.st.edit, play);
  const got = []; for (const s of await T.dumpSpec(u.g).plan()) got.push(await s.read()); const msgs = got.flatMap(splitUp), before = u.st.user.map((d) => Array.from(d)), items = def.libraryItems(msgs); assert.equal(items.length, N + 2); assert.equal(items.filter((i) => i.object === 'preset').length, N + 1); assert.ok(msgs.every((m) => def.recognise(m) && !def.skipOnSend(m))); u.st.user = u.st.user.map(() => other(P)); assert.deepEqual(await store(U, u, msgs), { lost: [], unread: [] }); u.st.user.forEach((d, i) => same(d, before[i]));
}));
test('what never goes to a unit', each((U) => {
  const T = U._test, [A] = U.P.sections, no = (m, t) => assert.match(U.def.skipOnSend(m) ?? 'sent', t), piece = (section, bank, i) => T.msg(0x55, section, bank, 0, i, 65, 0, 0, 1, 9); assert.equal(U.def.skipOnSend(piece(A, 4, 1)), null);
  for (const m of [piece(A, 1, 1), piece(A, 4, 4), piece(2, 4, 0), piece(5, 4, 0), piece(9, 4, 0)]) no(m, /another place/); no(T.msg(0x57, A, 1, 0, 0), /delete/); no(T.msg(0x19, 0, 5), /full dump/); no(T.msg(0x56, A, 1, 0, 0), /unknown/); no(T.msg(0x39, 4, 0, 3, 1, 0, 1), /another place/); no(T.msg(0x39, 4, 0, 1, U.def.objects[0].slots.count(), 0, 1), /another place/); no(T.msg(0x5b, 1), /unknown/);
}));
test('GNX4: the amps go by controllers on the MIDI channel; the unit tells which amp it took', async () => {
  const u = open(G4), [O, A] = G4.def.objects, ctx = { channel: 2 }; await O.fetch(u.api); assert.deepEqual(G4.def.objects.map((o) => o.key), ['preset', 'amps', 'settings']); assert.deepEqual(G3.def.objects.map((o) => o.key), ['preset', 'settings']);
  const p = (k) => A.params.find((x) => x.key === k), d = A.init(), set = (k, v, c = ctx) => { const q = p(k); q.set(d, v); return q.send(q.get(d), c, d); }; assert.equal(p('c1.amp').options.length, 36); assert.equal(p('c2.cab').options.length, 32); const entry = p('c1.amp').options.find(([, t]) => t === 'Tweed')[0];
  assert.deepEqual(set('c1.amp', entry), [[0xb2, 31, entry]]); assert.deepEqual(set('c2.pres', 64), [[0xb2, 57, 64]]); assert.deepEqual(set('warp', 127), [[0xb2, 85, 127]]); assert.deepEqual(set('c2.eq', 127), [[0xb2, 50, 127]]); assert.match(formatParam(p('c1.bassf'), 127), /300 Hz/); assert.equal(new Set(G4.table.rows.map((r) => r.cc)).size, 30); assert.equal(A.sendAll.build(A.init(), ctx).length, 0, 'nothing unknown goes out');
  const tweed = set('c1.amp', entry, { channel: 0 }); u.g.objectData.amps = d; G4._test.session.g = u.g; tweed.forEach(u.send); await new Promise((f) => { setTimeout(f, 30); }); assert.equal(G4.P.ampNames(G4._test.session.objects, 0)[0], 'Tweed'); assert.match(A.groupInfo['Channel 1'].note(d), /On the unit now: Tweed/);
  assert.ok(steps36(p('c1.amp').options)); function steps36(l) { return l.every(([v], i) => Math.floor(v * 36 / 128) === i && Math.round(v * 35 / 127) === i); }
});
test('settings that the notes do not name for the GNX4 show only when the unit sends them; unknown ones stay', () => {
  const { P } = G4, d = P.init('A'), gain = P.by.get('2497@8'); assert.ok(view(gain, d).hidden); const e = P.presetFrom('A', [[2497, 8, 33], [3000, 40, 70000]]); assert.ok(!view(gain, e).hidden); assert.deepEqual(P.others(e), [[3000, 40, 70000]]); assert.match(G4.def.objects[0].groupInfo['Expression pedal'].note(e), /1 more value /); assert.ok(!P.by.has('2496@8'), 'no amp numbers are claimed');
  const many = P.presetFrom('A', range(190).map((i) => [4000 + i, 40, i])); assert.equal(P.others(many).length, 190);
});
test('names: eight characters', each((U) => { const { P } = U, N = U.def.objects[0].nameField; assert.equal(N.length, 8); assert.ok(N.help); const d = P.init('A'); N.set(d, 'CLNCRNCH'); assert.equal(N.get(d), 'CLNCRNCH'); const m = U._test.parse(U.def.objects[0].slots.store(1, 0, {}, d).at(-1)); assert.equal(m.name, 'CLNCRNCH'); assert.equal(m.load, 1); assert.ok(unpack([0, 1])); }));
test('translator: the same unit exactly, the other GNX and the RP500 by the shared model', () => {
  for (const [U, X] of [[G4, G3], [G3, G4], [G4, RP], [RP, G3]]) for (let i = 0; i < 12; i++) {
    const d = U._test.demo(i), c = JSON.parse(JSON.stringify(U.P?.toCommon(d) ?? U.def.objects[0].toCommon(d))), O = X.def.objects[0], back = U.def.objects[0].fromCommon(c); same(back.data, d); assert.deepEqual(back.report.dropped, []); const o = O.fromCommon({ ...c, extra: {} }); assert.equal(o.data.length, O.size); const e = O.toCommon(o.data).effects; for (const k of ['delay', 'reverb']) { assert.equal(!!e[k], !!c.effects[k]); } if (c.effects.reverb && U !== RP && X !== RP) assert.equal(e.reverb.type, c.effects.reverb.type); if (X === G4 && c.effects.distortion?.amp) assert.ok(o.report.dropped.some((t) => /^Amp/.test(t)));
  }
});
test('an equalizer of another unit works on the GNX3000: the tone settings are on and give the same bands back', () => {
  const bands = [{ hz: 100, gain: 4 }, { hz: 1000, gain: -3 }, { hz: 4000, gain: 6 }], r = G3.P.fromCommon({ name: 'EQ', effects: { amp: { type: 'JCM800', drive: 0.6 }, eq: { bands } } }); assert.equal(val(G3.P, r.data, 2505, 8), 1); assert.deepEqual(G3.P.toCommon(r.data).effects.eq.bands.map(({ hz, gain }) => ({ hz, gain })), bands); assert.ok(G4.P.fromCommon({ effects: { eq: { bands } } }).report.dropped.some((t) => /^EQ/.test(t)));
});
