// DigiTech GNX3 (js/devices/defs/digitech-gnx3.js): messages, every control, storing, Put back, user amps, settings, files and the translator, against the simulator.
// The check against the unit's own OS in the emulator: tools/digitech/gnx3/check.mjs, tests/digitech-gnx3-emu.test.js (docs/devices/digitech-gnx3.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/digitech-gnx3.js';
import * as P from '../js/devices/defs/digitech-gnx3-preset.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def } = X, [O, A, G] = def.objects, T = X._test, same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), wait = (ms) => new Promise((f) => setTimeout(f, ms));
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]), shownIn = (d) => P.params.filter((p) => !view(p, d).hidden), block = (k) => P.BLOCKS.find((b) => b.key === k);
function open(set = {}) {
  const sim = X.simulate(); Object.assign(sim.state, set); const entries = [], sent = [], toasts = [], shown = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'digitech-gnx3' }, get ctx() { return { deviceId: 0, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData(_k, d) { shown.push(d); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { for (const r of send(m)) { if (def.refusal(r)) throw Object.assign(new Error('no'), { refused: def.refusal(r) }); if (match(null, r)) return { raw: r }; } throw new Error('no answer'); } } };
  T.session.pause = 0; return { sim, st: sim.state, entries, sent, toasts, shown, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const VOICE = () => P.init('MY LEAD', { green: 1, red: 9, wham: 1, dist: 3, fx: 3, delay: 4, reverb: 5, '7.1': 42, '7.4': 123, '13.2': 777 }), full = () => Uint8Array.from(X.simulate().state.user[3]);
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); }, splitUp = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };

test('the messages: packing, values of several bytes, the parts of a preset', () => {
  same(T.valueMessage(5, 2, 7), hex('f0 00 00 10 7e 5a 2c 00 02 00 05 02 07 00 1a f7'));
  for (const n of [0, 1, 6, 7, 8, 20]) { const a = Array.from({ length: n }, (_, i) => (i * 89 + 130) & 255); same(X.unpack(X.pack(a)), a); assert.ok(X.pack(a).every((v) => v < 128)); } for (const v of [0, 127, 128, 255, 256, 4700, 7500]) assert.equal(T.parse(T.valueMessage(7, 4, v)).v, v);
  const d = full(), l = T.presetMessages(1, 41, d).map(T.parse); assert.deepEqual(l.map((m) => m.what), ['start', 'values', 'model', 'model', 'model', 'model', 'links', 'end']); assert.equal(l[0].name, P.nameOf(d)); assert.equal(l[0].n, 41); const bad = Uint8Array.from(T.presetMessages(1, 41, d)[1]); bad[20] ^= 1; assert.equal(T.parse(bad).what, 'broken'); const other = Uint8Array.from(T.loadMessage(0, 1)); other[5] = 0x5e; assert.equal(def.isOwn(other), false);
});
test('a preset without amp data goes value by value; the name of a copy has eight characters', () => {
  const ms = T.live(VOICE()), l = ms.map(T.parse); assert.equal(l[0].what, 'links'); assert.ok(l.slice(1, 13).every((m) => m.what === 'value' && m.p === 0)); assert.ok(!l.some((m) => m.what === 'values' || m.what === 'start'), 'the unit would take amp number 99'); assert.deepEqual([l.at(-1).at, l.at(-1).p], [6, 1]); assert.equal(l.at(-2).what, 'links');
  const c = T.storeMessages(20, P.setName(VOICE(), 'AB')).at(-1), raw = X.unpack(Array.from(c.slice(7, -2))); same(raw.slice(5), [...'AB      '].map((x) => x.charCodeAt(0)).concat([0, 0])); const long = T.msg(0x2e, 1, 2, 0, 1, 20, ...'AB        '.split('').map((x) => x.charCodeAt(0)), 0, 0); same(def.rewriteOnSend(long)[0], c);
});
test('links: the message counts the knobs of the type in use', () => {
  const d = P.setType(VOICE(), block('dist'), 3), wire = (x) => P.linkBytes(x).slice(4, 6); assert.equal(P.kindName(d, block('dist')), 'DOD 250'); P.setLink(d, 0, 5, 7, 90, 10); same(wire(d), [5, 3]); for (const n of [3, 4, 7]) { const e = Uint8Array.from(d), a = P.linkBytes(d); a[5] = n; assert.ok(P.readLinks(e, a, 0)); assert.equal(P.link(e, 0).p, 7, String(n)); }
  P.setType(d, block('wham'), 0); P.setLink(d, 0, 4, 5, 9, 1); same(wire(d), [4, 4]); P.setLink(d, 0, 4, 3, 9, 1); same(wire(d), [4, 3]); P.setLink(d, 0, 7, 8, 9, 1); same(wire(d), [7, 8]); P.setLink(d, 0, 13, 7, 9, 1); same(wire(d), [13, 7]);
});
test('files: what never goes to the unit', () => {
  const no = (m, t) => assert.match(def.skipOnSend(m) ?? 'sent', t); for (let c = 0; c < 128; c++) { const m = T.msg(c, 1, 1, 1, 1, 1, 1, 1, 1); assert.ok(def.describe(m)); if (![0x21, 0x22, 0x24, 0x26, 0x2a, 0x2c, 0x2d, 0x2e].includes(c)) assert.ok(def.skipOnSend(m), c.toString(16)); }
  for (const c of [5, 0x71, 0x72]) no(T.msg(c, 1), /restart/); for (const c of [0x0b, 0x10, 0x11]) no(T.msg(c, 1), /full dump/); no(T.valueMessage(4, 3, 6), /stop the unit/); no(T.loadMessage(0, 65), /place/); no(T.msg(0x2e, 1, 2, 0, 0, 3, 65, 0, 0), /place/); no([0xff], /reset/); const b = T.valueMessage(5, 2, 3); b[9] ^= 1; no(b, /damaged/); for (const m of [...T.storeMessages(3, full()), T.storeMessages(3, VOICE()).at(-1), ...T.modelMessages(2, T.demoAmp('X'))]) assert.equal(def.skipOnSend(m), null, def.describe(m));
  const d = full(); P.setRaw(d, 4, 2, 65535); P.setLink(d, 1, 12, 2, 9999, 3); T.session.flow = null; const out = T.presetMessages(1, 2, d).map((m) => def.rewriteOnSend(m)?.[0] ?? m), x = P.init(); P.readBlocks(x, T.parse(out[1]).a, 3); P.readLinks(x, T.parse(out.at(-2)).a, 3); const want = Uint8Array.from(d); P.repair(want); assert.deepEqual(P.differences(x, want).filter((t) => t !== 'Name' && !/data/.test(t)), []);
  const lost = [T.msg(0x24, 2, 2, 0, ...P.blockBytes(VOICE())), ...T.presetMessages(1, 5, VOICE())], tidy = def.tidySend(lost); same(tidy.map((m) => m.length), T.storeMessages(5, T.tidied(VOICE())).map((m) => m.length)); assert.ok(!tidy.some((m) => T.parse(m).what === 'values'));
});
test('the texts of the values', () => {
  const show = (key, v, d = VOICE()) => { const p = view(P.by.get(key), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); }; assert.equal(show('7.2', 0), '50 Hz'); assert.equal(show('7.4', 100), '400 Hz'); assert.equal(show('7.6', 7500), '8000 Hz'); assert.match(show('15.5', 185), /10/);
  for (const b of P.BLOCKS) for (const n of b.kinds.keys()) { const d = P.setType(VOICE(), b, n); for (const p of shownIn(d)) { const q = view(p, d); if (q.format && q.parse) for (let v = q.min; v <= q.max; v += q.max > 999 ? 37 : 1) assert.equal(q.parse(formatParam(q, v)), v, `${p.key} ${v} ${formatParam(q, v)}`); } if (b.model !== undefined) break; }
});
test('keys: each once, each on the page; every setting has a help text; texts are short', () => {
  for (const o of [O, G]) { const keys = o.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const p of o.params) { assert.ok(o.layout.some((x) => x.group === p.group), p.group); assert.ok(p.help && p.help !== p.label, `${p.key} ${p.label}`); } } assert.ok(G.params.every((p) => p.readOnly));
  for (const b of P.BLOCKS) for (const n of b.kinds.keys()) { const d = P.setType(VOICE(), b, n); for (const p of shownIn(d)) assert.ok(view(p, d).label && view(p, d).help, p.key); } for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name);
});
test('live: every control of every type reaches the unit, no other value changes', async () => {
  for (const b of P.BLOCKS) for (const n of b.kinds.keys()) {
    if (b.model !== undefined && n > 2) continue; const u = open(), d0 = P.setType(VOICE(), b, n); for (const p of shownIn(d0).filter((q) => q.block === b.at && q.p)) for (const v of ends(view(p, d0))) { u.st.edit = Uint8Array.from(d0); const d = Uint8Array.from(d0); writeParam(d, view(p, d), v); const out = O.sendParam(p, v, d); assert.equal(out.length, 1); assert.ok(out.sendKey); u.send(out[0]); assert.equal(p.get(u.st.edit), v, `${b.label} ${n} ${p.label}`); assert.deepEqual(P.differences(u.st.edit, d).filter((t) => t !== 'Amp channel: plays'), [], `${b.label} ${n} ${p.label} ${v}`); }
  }
  const u = open(); u.st.edit = VOICE(); for (const p of P.params.filter((q) => q.link !== undefined)) { const d = Uint8Array.from(u.st.edit), q = view(p, d); if (q.hidden) continue; const v = ends(q).at(-1); writeParam(d, q, v); O.sendParam(p, v, d).forEach(u.send); assert.equal(p.get(u.st.edit), v, p.key); } await wait(20);
});
test('a new type: the page reads what the unit loaded', async () => {
  const u = open(), d = Uint8Array.from(await O.fetch(u.api)), p = P.by.get('5.0'), n = (P.typeOf(d, block('dist')) + 1) % 10; writeParam(d, view(p, d), n); O.sendParam(p, n, d).forEach(u.send); await wait(20); same(u.shown.at(-1), u.st.edit); assert.equal(P.typeOf(u.shown.at(-1), block('dist')), n); const e = P.setType(VOICE(), block('dist'), 3); assert.equal(shownIn(e).filter((x) => x.block === 5 && x.p).length, block('dist').kinds[3][2].length);
  const c = VOICE(), amp = P.by.get('9.0'); amp.set(c, 4); assert.equal(P.get(c, 6, 1), 1, 'the unit then plays the red amp'); P.by.get('6.2')?.set(c, 50); assert.equal(P.get(c, 6, 1), 2, 'and with warp both');
});
test('presets: names, open, store, the copy, Put back', async () => {
  for (const make of [full, VOICE]) {
    const u = open(), names = []; for (const b of [0, 1]) { names.length = 0; await O.slots.scanBank(u.api, b, (i, t) => { names[i] = t; }); assert.equal(names.length, 65); assert.equal(names[7], P.nameOf((b ? u.st.user : u.st.factory)[7])); }
    const was = Uint8Array.from(u.st.user[2]), playing = Uint8Array.from(u.st.edit), d = make(); same(await T.readPlace(u.api, 1, 7), u.st.user[7]); assert.deepEqual(await store(u, O.slots.store(1, 2, u.g.ctx, d)), { lost: [], unread: [] }); assert.equal(P.nameOf(u.st.user[2]), P.nameOf(d)); assert.equal(await O.slots.stored(u.api, 1, 2, d), true); assert.equal(await O.slots.stored(u.api, 1, 4, d), false);
    assert.match(u.entries[0].name, /user preset 3/); await T.putBack.run(u.api); assert.deepEqual(P.differences(u.st.user[2], was), []); assert.deepEqual(P.differences(u.st.edit, playing), [], 'and what played'); assert.equal(T.putBack.available(), false); assert.match(u.toasts.at(-1), /undone/);
  }
  const u = open(); same(await O.slots.fetch(u.api, 0, 9), u.st.factory[9]); same(u.st.edit, u.st.factory[9]); assert.throws(() => O.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.match(O.slots.storeQuestion(1, 5, u.g.ctx, VOICE()), /"MY LEAD" as user preset 6/); const bad = open(); bad.sim.handle = ((h) => (m) => (m[6] === 0x22 ? [] : h(m)))(bad.sim.handle); assert.deepEqual((await store(bad, O.slots.store(1, 2, bad.g.ctx, full()))).lost, ['User preset 3']);
});
test('the whole preset sent and read back; the name', async () => {
  for (const make of [full, VOICE]) { const u = open(), d = O.setName(make(), 'NEW'); assert.deepEqual(await store(u, O.sendAll.build(d)), { lost: [], unread: [] }); assert.equal(u.entries.length, 0); assert.deepEqual(P.differences(O.fromSyx(splitUp(O.toSyx(d))), d), []); } assert.equal(O.nameField.length, 8); const u = open(); u.sim.handle = () => []; await assert.rejects(O.fetch(u.api), /MIDI In and MIDI Out/);
});
test('the page follows the unit', async () => {
  const u = open(), d = await O.fetch(u.api), n = O.receive(u.sim.turn(7, 1, 33), d, u.g.ctx); assert.equal(P.get(n, 7, 1), 33); assert.equal(O.receive(u.sim.turn(7, 1, 33), n, u.g.ctx), null); assert.equal(O.receive(u.sim.foot(1, 8), d, u.g.ctx), null); await wait(20); same(u.shown.at(-1), u.st.edit);
});
test('user amps: names, store, Put back, an empty place', async () => {
  const u = open(), names = []; await A.slots.scanBank(u.api, 3, (i, t) => { names[i] = t; }); assert.deepEqual(names, ['MY TWIN', '', 'BIG LEAD', '', '', '', '', '', '']); await assert.rejects(A.slots.fetch(u.api, 3, 1), /User amp 2 is empty/); const was = await A.slots.fetch(u.api, 3, 2), d = A.setName(Uint8Array.from(was), 'NEWNAME'); assert.equal(T.pairName(d), 'NEWNAME');
  assert.deepEqual(await store(u, A.slots.store(3, 2, u.g.ctx, d)), { lost: [], unread: [] }); same(u.st.amps[2], d); await T.putBack.run(u.api); same(u.st.amps[2], was); assert.deepEqual(await store(u, A.slots.store(3, 5, u.g.ctx, d)), { lost: [], unread: [] }); same(u.st.amps[5], d); assert.throws(() => A.slots.store(3, 1, u.g.ctx, A.init()), /no amp here/);
});
test('files: the complete dump, items, the question, sent back', async () => {
  const u = open(), got = []; for (const s of await T.dumpSpec(u.g).plan()) got.push(await s.read()); assert.equal(got.length, 69); const msgs = got.flatMap(splitUp), items = def.libraryItems(msgs); assert.equal(items.length, 69); assert.deepEqual([items[0].object, items[2].label, items[66].label, items[67].object, items[68].label], ['amp', 'User 1', 'User 65', 'settings', 'What plays']); assert.deepEqual(P.differences(items[41].data, u.st.user[39]), []); assert.ok(items.every((x) => x.object && x.msgs.length)); assert.ok(msgs.every(def.recognise));
  const go = msgs.filter((m) => !def.skipOnSend(m)); assert.equal(msgs.length - go.length, 1, 'only the settings stay out'); assert.match(def.sendQuestion(go).text, /65 user presets and 2 user amps/); assert.equal(def.sendQuestion(T.whole(VOICE())), null); const was = u.st.user.map((d) => Uint8Array.from(d)); u.st.user = u.st.user.map(() => full()); assert.deepEqual(await store(u, def.tidySend(go)), { lost: [], unread: [] }); u.st.user.forEach((d, i) => assert.deepEqual(P.differences(d, was[i]), []));
});
test('translator: exact for itself; every block of others; the rest is named', () => {
  const d = VOICE(), c = P.toCommon(d); assert.deepEqual(P.differences(P.fromCommon(c).data, d), []); delete c.extra; const b = P.fromCommon(c).data; for (const k of ['dist', 'fx', 'delay', 'reverb']) assert.equal(P.kindName(b, block(k)), P.kindName(d, block(k)), k); assert.equal(P.get(b, 13, 2), 777); assert.equal(P.nameOf(b), 'MY LEAD');
  const o = P.fromCommon({ name: 'Long name here', effects: { distortion: { type: 'Big fuzz', drive: 0.9 }, modulation: { type: 'Phaser', rate: 0.5, level: 1 }, delay: { type: 'Analog', ms: 9000, level: 0.5 }, vocoder: { type: 'Vocoder' } } }); assert.equal(P.nameOf(o.data), 'Long nam'); assert.ok(P.get(o.data, 13, 2) <= 2000); assert.ok(o.report.dropped.some((t) => /Vocoder/.test(t))); assert.equal(P.fromCommon({}).data.length, P.SIZE); const r = Uint8Array.from(o.data); assert.equal(P.repair(r), false, 'every value in range');
});

test('the Connect page thanks the gdigi project and says that no code was copied', async () => {
  const { def: d } = await import('../js/devices/defs/digitech-gnx3.js');
  assert.match(d.credits.text, /gdigi.*no code was copied/);
});
