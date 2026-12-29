// DigiTech RP500 (js/devices/defs/digitech-rp500.js): messages, every control, storing, Put back, settings, files and the translator, against the simulator,
// which is made from the same sources (docs/devices/digitech-rp500.md). Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/digitech-rp500.js';
import * as P from '../js/devices/defs/digitech-rp500-preset.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def } = X, [O, S] = def.objects, T = X._test, same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), wait = (ms) => new Promise((f) => setTimeout(f, ms));
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]), shownIn = (d) => P.params.filter((p) => !view(p, d).hidden);
const val = (d, id, at) => P.settingsOf(d).find((x) => x[0] === id && x[1] === at)?.[2], mine = (d) => T.sent(d);
function open(set = {}) {
  const sim = X.simulate(); Object.assign(sim.state, set); const entries = [], sent = [], toasts = [], shown = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'digitech-rp500' }, get ctx() { return { deviceId: 0, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData(_k, d) { shown.push(d); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { for (const r of send(m)) { if (def.refusal(r)) throw Object.assign(new Error('no'), { refused: def.refusal(r) }); if (match(null, r)) return { raw: r }; } throw new Error('no answer'); } } };
  T.session.pause = 0; return { sim, st: sim.state, entries, sent, toasts, shown, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const VOICE = () => P.init('MY LEAD', { amp: 317, dist: 1289, delay: 1052, reverb: 1147, fx: 897, '1868@15': 1234, '3212@24': 1, '3204@24': 20, '2462@6': 77 }), store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };
const splitUp = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };

test('the messages: the example of the sources, packing, values of several bytes', () => {
  same(T.wrap(0, 0x5e, 2, 0x41, [0x30, 9, 0, 0]), hex('f0 00 00 10 00 5e 02 41 00 30 09 00 00 34 f7'), 'the example for the RP250'); same(T.wrap(127, 127, 127, 1, [127, 127, 127]).slice(0, 8), hex('f0 00 00 10 7f 7f 7f 01'));
  for (const n of [0, 1, 6, 7, 8, 20]) { const a = Array.from({ length: n }, (_, i) => (i * 89 + 130) & 255); same(X.unpack(X.pack(a)), a); assert.ok(X.pack(a).every((v) => v < 128)); }
  same(X.pushValue(127), [127]); same(X.pushValue(128), [0x81, 128]); same(X.pushValue(1234), [0x82, 4, 210]); same(X.pushValue(196737), [0x83, 3, 0, 129]); for (const v of [0, 127, 128, 255, 256, 5000, 65535, 854594, 1116738]) assert.deepEqual(T.parse(T.valueMessage(1868, 15, v)).list, [[1868, 15, v]]);
  const [a, b, c] = T.whole(VOICE()); assert.equal(T.parse(a).name, 'MY LEAD'); assert.equal(T.parse(a).more, 2); assert.equal(T.parse(b).list.length, mine(VOICE()).length); assert.equal(T.parse(c).what, 'end'); const s = T.parse(T.storeMessages(41, VOICE()).at(-1)); assert.deepEqual([s.bank, s.n, s.toBank, s.to, s.name, s.load], [4, 0, 1, 41, 'MY LEAD', 1]);
  const bad = Uint8Array.from(b); bad[20] ^= 1; assert.equal(T.parse(bad).what, 'broken'); assert.equal(def.isOwn(T.wrap(0, 0x5e, 2, 0x41, [0, 0, 0, 0])), false);
});
test('files: what never goes to the unit', () => {
  const no = (m, t) => assert.match(def.skipOnSend(m) ?? 'sent', t); no(T.msg(0x57, 0, 1, 0, 0), /delete/); no(T.msg(0x19, 0, 5), /full dump/); no(T.valueMessage(8704, 26, 1792), /stop the unit/); no(T.valueMessage(8705, 25, 1856), /stop the unit/); no(T.msg(0x2b, 1, 4, 65, 0, 0, 2), /place/); no(T.msg(0x39, 3, 0, 1, 0, 0, 1), /another place/); no(T.msg(0x55, 1), /unknown/); no(T.msg(0x21, 1), /request/); no([0xff], /reset/); const b = T.valueMessage(1, 2, 3); b[9] ^= 1; no(b, /damaged/); for (const m of T.storeMessages(3, VOICE())) assert.equal(def.skipOnSend(m), null);
  const raw = T.msg(0x2d, 0, 2, 0x22, 0, 26, 0x82, 7, 0, 0, 193, 4, 1); assert.deepEqual(T.parse(def.rewriteOnSend(raw)[0]).list, [[193, 4, 1]], 'no library number goes back'); assert.equal(def.rewriteOnSend(T.whole(VOICE())[1]), null); T.session.device = 3; const r = def.rewriteOnSend(T.wrap(0, 0x5e, 5, 0x2c, []))[0]; assert.equal(r[4], 3); assert.equal(T.parse(r).what, 'end'); T.session.device = 0;
  for (let c = 0; c < 128; c++) assert.ok(def.describe(T.msg(c, ...new Array(12).fill(0))));
});
test('the texts of the values', () => {
  const show = (id, at, v, d = VOICE()) => { const p = view(P.by.get(`${id}@${at}`), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.equal(show(1868, 15, 400), '400 ms'); assert.equal(show(1863, 15, 100), 'Hold'); assert.equal(show(2507, 8, 0), '1.0'); assert.equal(show(2507, 8, 90), '10.0'); assert.equal(show(3203, 24, 24), '+12 dB'); assert.equal(show(3214, 24, 21), '1 kHz'); assert.equal(show(3213, 24, 37), '500 Hz'); assert.equal(show(3215, 24, 24), '8 kHz'); assert.equal(show(1899, 15, 760), '870 ms'); assert.equal(show(1898, 15, 286), '310 ms'); assert.equal(show(1730, 14, 0), '-24 semitones'); assert.equal(show(1668, 14, 25), '+1 cent'); assert.equal(show(8262, 22, 0), '0.05 Hz'); assert.equal(show(8262, 22, 95), '1.0 Hz'); assert.equal(show(8262, 22, 185), '10.0 Hz'); assert.equal(show(1545, 14, 0), 'Left 99'); assert.equal(show(976, 14, 3), '4');
  assert.equal(formatParam(S.params.find((p) => p.key === 'mix'), 100), 'RP 0'); assert.equal(formatParam(S.params.find((p) => p.key === 'mix'), 49), 'USB 49'); assert.equal(formatParam(S.params.find((p) => p.key === 'level'), 36), '+24 dB');
  for (const p of [...P.params, ...S.params]) { const q = view(p, VOICE()); if (q.format && q.parse) for (let v = q.min; v <= q.max; v++) assert.equal(q.parse(formatParam(q, v)), v, `${p.key} ${v} ${formatParam(q, v)}`); }
});
test('keys: each once, each on the page; every setting has a help text; texts are short', () => {
  for (const o of [O, S]) { const keys = o.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const p of o.params) { assert.ok(o.layout.some((x) => x.group === p.group), p.group); assert.ok(p.help && p.help !== p.label, `${p.key} ${p.label}`); } }
  for (const b of P.BLOCKS) for (const [n] of b.kinds) for (const p of shownIn(P.setType(VOICE(), b, n))) { const v = view(p, P.setType(VOICE(), b, n)); assert.ok(v.label && v.help, p.key); }
  assert.equal(def.fromDocs, true); assert.match(def.coverage, /not checked on a unit/); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name);
});
test('live: every control of every type reaches the unit, no other value changes', async () => {
  for (const b of P.BLOCKS) for (const [n] of b.kinds) {
    const u = open(), d0 = P.setType(VOICE(), b, n); for (const p of shownIn(d0).filter((q) => q.row.at === b.at && !q.row.type)) for (const v of ends(view(p, d0))) { u.st.edit = Uint8Array.from(d0); const d = Uint8Array.from(d0); writeParam(d, view(p, d), v); const out = O.sendParam(p, v, d); assert.equal(out.length, 1); assert.ok(out.sendKey); u.send(out[0]); assert.equal(val(u.st.edit, p.row.id, p.row.at), v, `${n} ${p.label}`); same(u.st.edit, d, `${n} ${p.label} ${v}`); }
  }
  const u = open(); for (const p of S.params) for (const v of ends(p)) { S.sendParam(p, v).forEach(u.send); assert.equal(p.get(u.st.globals), v, p.key); } await wait(20);
});
test('a new type: the page shows its settings and reads what the unit loaded', async () => {
  const u = open(), d = Uint8Array.from(await O.fetch(u.api)), p = P.by.get('2496@8'), q = P.by.get('1856@15'); assert.ok(P.session.links.length > 20); writeParam(d, view(p, d), 341); assert.ok(!shownIn(d).some((x) => x.group === 'Amp' && view(x, d).label === 'Gain')); O.sendParam(p, 341, d).forEach(u.send); await wait(20); same(u.shown.at(-1), u.st.edit); assert.equal(P.valueOf(u.shown.at(-1), P.rowOf(2560, 9)), 576, 'the cabinet of the unit');
  writeParam(d, view(q, d), 1057); assert.ok(val(d, 1899, 15) >= 0); assert.equal(val(d, 1868, 15), undefined, 'values of the old type go'); for (const b of P.BLOCKS) for (const [n, , list] of b.kinds) { const e = P.setType(VOICE(), b, n); assert.equal(shownIn(e).filter((x) => x.row.block === b).length, list.length, `${b.key} ${n}`); }
});
test('linked values: the limits of the pedal and the LFOs follow what they move', () => {
  P.session.links = null; const d = P.presetFrom('A', P.settingsOf(X.simulate().state.edit)); for (const at of [19, 22, 23]) { const a = P.by.get(`${at === 19 ? 8194 : 8258}@${at}`), lo = P.by.get(`${at === 19 ? 8195 : 8259}@${at}`), hi = P.by.get(`${at === 19 ? 8196 : 8260}@${at}`); for (const [v] of view(a, d).options) { writeParam(d, view(a, d), v); assert.equal(a.get(d), v); if (!v) { assert.ok(view(lo, d).hidden); continue; } const r = P.RANGES[P.rowOf(v % 65536, Math.floor(v / 65536)).range], max = r.options ? r.options.length - 1 : r.max; assert.equal(lo.get(d), 0); assert.equal(hi.get(d), max); assert.equal(formatParam(view(hi, d), max), formatParam(r, max)); } }
  P.session.links = [[5000, 14], [2497, 8]]; const o = view(P.by.get('8194@19'), d).options.map(([, t]) => t); assert.ok(o.includes('Setting 5000 of block 14') && o.includes('Amp: gain')); P.session.links = null;
  const over = P.presetFrom('B', [[208, 4, 120], [207, 4, 195], [2496, 8, 999], [133, 3, 24]]); assert.equal(view(P.by.get('208@4'), over).max, 120, 'a value outside the range stays'); assert.ok(view(P.by.get('2496@8'), over).options.some(([v, t]) => v === 999 && /Unknown/.test(t))); assert.equal(view(P.by.get('133@3'), over).max, 24);
});
test('values that the editor does not know stay, but a library number never goes out', async () => {
  const u = open(); u.st.edit = P.presetFrom('KEEP', [...P.settingsOf(VOICE()), [9999, 40, 300], [8704, 26, 1792]]); const d = await O.fetch(u.api); assert.equal(val(d, 9999, 40), 300); assert.equal(val(d, 8704, 26), 1792); const l = T.parse(T.whole(d)[1]).list; assert.ok(l.some((x) => x[0] === 9999 && x[2] === 300)); assert.ok(!l.some((x) => x[0] === 8704)); assert.match(O.groupInfo['Expression pedal'].note(d), /1 more value /); assert.equal(O.groupInfo['Expression pedal'].note(VOICE()), '');
});
test('who is there: another unit of the family, no answer, the editor mode', async () => {
  const u = open(); u.sim.handle = () => [T.wrap(0, 0x5e, 6, 2, [0, 0x5e, 6])]; await assert.rejects(O.fetch(u.api), /answers as RP1000/); const v = open(); v.sim.handle = () => []; await assert.rejects(O.fetch(v.api), /USB cable/);
  const w = open({ device: 5, needGui: true }); same(await O.fetch(w.api), w.st.edit); assert.equal(w.sent.at(-1)[4], 5, 'the device number of the answer'); assert.equal(w.st.globals[7], 1); const x = open(); await O.fetch(x.api); assert.equal(x.st.globals[7], 0, 'not switched on without need');
});
test('presets: names, open, store, the copy, Put back', async () => {
  for (const direct of [true, false]) {
    const u = open({ direct }), names = []; for (const b of [0, 1]) { names.length = 0; await O.slots.scanBank(u.api, b, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[7], P.nameOf((b ? u.st.user : u.st.factory)[7])); }
    const playing = Array.from(u.st.edit), was = Array.from(u.st.user[2]); same(await T.readPlace(u.api, 1, 7), u.st.user[7]); assert.deepEqual(mine(u.st.edit), mine(playing)); assert.deepEqual(await store(u, O.slots.store(1, 2, u.g.ctx, VOICE())), { lost: [], unread: [] }); assert.deepEqual(mine(u.st.user[2]), mine(VOICE())); assert.equal(P.nameOf(u.st.user[2]), 'MY LEAD'); assert.equal(await O.slots.stored(u.api, 1, 2, VOICE()), true); assert.equal(await O.slots.stored(u.api, 1, 3, VOICE()), false);
    assert.match(u.entries[0].name, /user preset 3/); await T.putBack.run(u.api); assert.deepEqual(mine(u.st.user[2]), mine(was)); assert.deepEqual(mine(u.st.edit), mine(playing), 'and what played'); assert.equal(T.putBack.available(), false); assert.match(u.toasts.at(-1), /undone/);
  }
  const u = open(); same(await O.slots.fetch(u.api, 0, 9), u.st.factory[9]); same(u.st.edit, u.st.factory[9]); assert.throws(() => O.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.equal(X.slotName(1, 0) + X.slotName(1, 99) + X.slotName(0, 0) + X.slotName(0, 99), '100F1F00'); assert.match(O.slots.storeQuestion(1, 5, u.g.ctx, VOICE()), /"MY LEAD" as user preset 6.*plays it then/);
  const bad = open(); bad.sim.handle = ((h) => (m) => (m[7] === 0x39 ? [] : h(m)))(bad.sim.handle); assert.deepEqual((await store(bad, O.slots.store(1, 2, bad.g.ctx, VOICE()))).lost, ['User preset 3']);
});
test('the whole preset sent and read back; the name', async () => {
  const u = open(), d = O.setName(VOICE(), 'NEW'); assert.deepEqual(await store(u, O.sendAll.build(d)), { lost: [], unread: [] }); assert.deepEqual(P.settingsOf(u.st.edit).filter((x) => ![8704, 8705].includes(x[0])), mine(d)); assert.equal(P.nameOf(u.st.edit), 'NEW'); assert.equal(u.entries.length, 0); same(O.fromSyx(splitUp(O.toSyx(d))), d); assert.equal(O.nameField.length, 8);
  const cut = open(); cut.sim.handle = ((h) => (m) => (m[7] === 0x2d ? [] : h(m)))(cut.sim.handle); assert.ok((await store(cut, O.sendAll.build(P.init('X')))).unread.length + 1);
});
test('the page follows the unit', async () => {
  const u = open(), d = await O.fetch(u.api), n = O.receive(u.sim.turn(2497, 8, 33), d, u.g.ctx); assert.equal(val(n, 2497, 8), 33); assert.equal(O.receive(u.sim.turn(2497, 8, 33), n, u.g.ctx), null); assert.equal(O.receive(u.sim.foot(1, 8), d, u.g.ctx), null); await wait(20); same(u.shown.at(-1), u.st.edit); const s = S.receive(T.valueMessage(12307, 0, 20), S.init(), u.g.ctx); assert.equal(S.params.find((p) => p.key === 'level').get(s), 20); assert.equal(O.receive(T.valueMessage(12307, 0, 20), d, u.g.ctx), null);
});
test('settings: read, send, Put back; one that the unit does not tell is hidden', async () => {
  const u = open(), was = Array.from(await S.fetch(u.api)), w = S.init(); same(was, u.st.globals); S.params.find((p) => p.key === 'tuning').set(w, 5); assert.deepEqual(await store(u, S.sendAll.build(w)), { lost: [], unread: [] }); assert.equal(u.st.globals[5], 5); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); same(u.st.globals, was); assert.ok(!splitUp(S.toSyx(w)).some((m) => T.parse(m).list[0][0] === 12298));
  const v = open(); v.sim.handle = ((h) => (m) => (m[7] === 0x10 ? [] : m[7] === 0x40 && T.parse(m).id === 12370 ? [] : h(m)))(v.sim.handle); const d = await S.fetch(v.api); assert.ok(view(S.params.find((p) => p.key === 'stomp'), d).hidden); assert.ok(!view(S.params.find((p) => p.key === 'level'), d).hidden);
});
test('files: the complete dump, items, the question, sent back', async () => {
  const u = open(), got = []; for (const s of await T.dumpSpec(u.g).plan()) got.push(await s.read()); assert.equal(got.length, 102); const msgs = got.flatMap(splitUp), items = def.libraryItems(msgs); assert.equal(items.length, 102); assert.equal(items[0].object, 'settings'); assert.equal(items[1].label, 'User 1'); assert.equal(items[100].label, 'User 00'); assert.equal(items[101].label, 'What plays'); assert.deepEqual(mine(items[50].data), mine(u.st.user[49])); assert.ok(items.every((x) => x.object && x.msgs.length)); assert.ok(msgs.every(def.recognise)); assert.ok(msgs.every((m) => !def.skipOnSend(m))); assert.match(def.sendQuestion(msgs).text, /100 user presets and settings/); assert.equal(def.sendQuestion(T.whole(VOICE())), null);
  const was = u.st.user.map((d) => JSON.stringify(mine(d))), play = mine(u.st.edit); u.st.user = u.st.user.map(() => VOICE()); assert.deepEqual(await store(u, msgs), { lost: [], unread: [] }); u.st.user.forEach((d, i) => assert.equal(JSON.stringify(mine(d)), was[i])); assert.deepEqual(mine(u.st.edit), play); assert.equal(def.libraryItems([T.msg(0x2c)])[0].object, null);
});
test('translator: exact for itself; every block of others; the rest is named', () => {
  const d = VOICE(), c = P.toCommon(d); same(P.fromCommon(c).data, d); delete c.extra; const b = P.fromCommon(c).data; for (const k of ['amp', 'dist', 'fx', 'delay', 'reverb']) assert.equal(P.kindName(b, P.blockOf(k)), P.kindName(d, P.blockOf(k)), k); assert.equal(val(b, 1868, 15), 1234); assert.equal(val(b, 3204, 24), 20); assert.equal(P.nameOf(b), 'MY LEAD');
  for (const s of X.simulate().state.factory) { const x = P.toCommon(s); delete x.extra; const y = P.toCommon(P.fromCommon(x).data); assert.deepEqual(Object.keys(y.effects).sort(), Object.keys(x.effects).sort(), P.nameOf(s)); for (const k of Object.keys(x.effects)) assert.equal(y.effects[k].type, x.effects[k].type, `${P.nameOf(s)} ${k}`); }
  const o = P.fromCommon({ name: 'Long name here', effects: { distortion: { type: 'Big fuzz', drive: 0.9 }, pitch: { type: 'Octaver', level: 1 }, modulation: { type: 'Phaser', rate: 0.5, level: 1 }, delay: { type: 'Tape Echo', ms: 9000, level: 0.5 }, vocoder: { type: 'Vocoder' } } }); assert.equal(P.nameOf(o.data), 'Long nam'); assert.equal(P.kindName(o.data, P.blockOf('dist')), 'Classic Fuzz'); assert.equal(P.kindName(o.data, P.blockOf('delay')), 'Tape'); assert.equal(val(o.data, 1900, 15), 4990); assert.ok(o.report.dropped.some((t) => /Octaver/.test(t)) && o.report.dropped.some((t) => /Vocoder/.test(t))); assert.equal(P.fromCommon({}).data.length, P.SIZE);
});
