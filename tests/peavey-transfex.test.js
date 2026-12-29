// Peavey TransFex Pro 212S and Tube Fex: the messages of the manual, every control, the chain rules, storing, Put back, files and the translator, against
// a simulator made from the same manual. Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../js/devices/defs/peavey-transfex-pro-212s.js';
import * as B from '../js/devices/defs/peavey-tube-fex.js';
import { bodyLength } from '../js/devices/defs/peavey-fex-common.js';
import { CHAIN, LEFT_END, SPLITTER } from '../js/devices/defs/peavey-fex-sound.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), same = (a, b, t) => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), wait = (ms) => new Promise((f) => setTimeout(f, ms)), split = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };
const chainOf = (d) => Array.from(d.slice(CHAIN, CHAIN + 10)), view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), CTX = { channel: 0 };
function open(X) {
  const sim = X.simulate(), entries = [], sent = [], toasts = [], shown = [], loaded = new Set(), T = X._test, send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { connected: true, entry: { id: 'x' }, get ctx() { return { channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, b, i, t) { g.slotNames[`${b}:${i}`] = t; }, setObjectData(_k, d) { shown.push(d); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  T.session.pause = 0; return { sim, st: sim.state, entries, sent, toasts, shown, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const store = async (X, u, ms) => { assert.equal(await X.def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return X.def.afterSend(u.api, ms); };
const P = A.def.objects[0], Q = B.def.objects[0], T = A._test, S = T.S;
const VOICE = () => S.init({ 'e23.mode': 1, 'e23.pre': 70, 'e5.type': 2, 'e5.left': 724, 'e5.tape': 2, 'e8.time': 45, 'c0.effect': 5, 'c0.setting': 0, 'c0.controller': 11 }, 'My voice', [1, 0x17, 5, 8]);

test('the messages of the manual', () => {
  const d = S.init({ 'e23.pre': 45 }); same(P.sendParam(S.by.get('e23.pre'), 45, d, CTX)[0], hex('f0 00 00 1b 09 05 00 00 10 17 01 02 0d f7'), 'the example of the manual'); same(T.storeMessage(3, 100), hex('f0 00 00 1b 09 05 00 03 11 64 f7'));
  same(T.msg(0, 0, 0), hex('f0 00 00 1b 09 05 00 00 00 00 f7')); same(T.msg(0, 0x0e), hex('f0 00 00 1b 09 05 00 00 0e f7')); assert.equal(T.parse(T.msg(0, 0x0e)).what, 'askEdit'); assert.equal(T.parse(T.msg(0, 6)).what, 'askMaps');
  same(P.sendParam(S.by.get('e5.left'), 724, VOICE(), CTX)[0], hex('f0 00 00 1b 09 05 00 00 10 05 00 0d 04 00 00 02 f7'), 'low byte, 00, high byte'); same(P.sendParam(S.by.get('e8.time'), 45, VOICE(), CTX)[0], hex('f0 00 00 1b 09 05 00 00 10 08 02 00 04 00 00 05 f7'), 'units, 00, tenths');
  assert.equal(bodyLength(5), 40 + 310 + 80, 'the 310 of the manual (levels included), with name, chain and controllers'); assert.equal(bodyLength(7), 40 + 2 * (143 + 14) + 80, 'the table of the Tube Fex and its 28 zeros give the same length'); assert.equal(S.effects.length, 26); assert.equal(B._test.S.effects.length, 24); assert.deepEqual([S.CODE, B._test.S.CODE], [{ name: 0x1b, ctrl: 0x1c, level: 0x24 }, { name: 0x19, ctrl: 0x1a, level: 0x22 }]);
});
test('every control: one message, the right value, no other setting changes; texts read back', () => {
  for (const X of [A, B]) { const O = X.def.objects[0], k = X._test.S, keys = O.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const p of O.params) assert.ok(O.layout.some((l) => l.group === p.group), p.group);
    for (const e of k.effects) { const u = open(X), base = k.init({}, 'X', e.t === SPLITTER ? [e.t, LEFT_END] : [e.t]); u.st.edit = Uint8Array.from(base);
      for (const p of O.params.filter((q) => q.effect === e.t)) { const q = view(p, base); for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) { const d = Uint8Array.from(u.st.edit); writeParam(d, p, v); assert.equal(p.get(d), v, `${p.key} ${v}`); const out = O.sendParam(p, v, d, CTX, u.st.edit); assert.equal(out.length, 1); u.send(out[0]); same(u.st.edit, d, `${p.key} ${v}`); } if (q.format && q.parse) for (let v = q.min; v <= q.max; v++) assert.equal(q.parse(formatParam(q, v)), v, `${p.key} ${v} ${formatParam(q, v)}`); } }
    const u = open(X); u.st.edit = k.init(); for (const p of O.params.filter((q) => q.ctrl !== undefined || q.code === k.CODE.level)) for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) { const d = Uint8Array.from(u.st.edit); writeParam(d, p, v); O.sendParam(p, v, d, CTX, u.st.edit).forEach(u.send); same(u.st.edit, d, `${p.key} ${v}`); }
    const was = Uint8Array.from(u.st.edit), d = O.nameField.set(Uint8Array.from(was), 'Hello'); O.nameField.send(d, CTX, was).forEach(u.send); assert.equal(O.nameField.get(u.st.edit), 'Hello'); }
});
test('linked settings: types, modes and pairs', () => {
  const at = (k, d) => view(S.by.get(k), d), d = VOICE(); assert.equal(at('e5.left', d).max, 724); assert.equal(at('e5.right', d).hidden, true); S.by.get('e5.type').set(d, 0); assert.equal(at('e5.left', d).max, 724, 'a longer time that is there stays'); S.by.get('e5.left').set(d, 100); assert.equal(at('e5.left', d).max, 361); assert.equal(at('e5.right', d).hidden, false); S.by.get('e5.type').set(d, 1); assert.equal(at('e5.fbR', d).hidden, true); assert.equal(S.by.get('e5.tape').get(d), 2, 'type and tape share a byte');
  assert.equal(at('e8.gated', d).hidden, true); S.by.get('e8.type').set(d, 6); assert.equal(at('e8.gated', d).hidden, false); assert.equal(at('e8.time', d).hidden, true); S.by.get('e23.mode').set(d, 3); assert.equal(at('e23.bass', d).label, 'Bottom'); assert.equal(formatParam(at('e23.bass', d), 0), '-50'); assert.equal(at('e2.drive', d).hidden, true, 'not in the chain'); assert.equal(at('c0.setting', d).options[0][1], 'Left time'); assert.equal(at('c1.setting', d).hidden, true);
  const e = S.init({}, 'X', [2, 0x97]); assert.equal(at('e23.pre', e).hidden, false, 'an effect with a mark'); assert.ok(at('chain1', e).options.some(([v, t]) => v === 0x97 && /97h/.test(t)));
});
test('the chain: every choice of every place reaches the unit, with the rules of the manual', () => {
  const starts = [[], [1], [0x17, 5, 8], [1, 2, 3, 4, 5, 6, 7, 8], [0x17, SPLITTER, 6, LEFT_END, 7, 8], [SPLITTER, 5, LEFT_END], [1, 2, 3, 4, 5, SPLITTER, 6, LEFT_END]]; let n = 0;
  for (const c of starts) for (let i = 0; i < 8; i++) { const base = S.init({}, 'X', c), p = S.by.get(`chain${i}`), q = view(p, base); if (q.hidden) { assert.ok(i > c.length); continue; } for (const [v] of q.options) { const u = open(A); u.st.edit = Uint8Array.from(base); if (c.length < 6) u.st.edit.set([0x0b], CHAIN + c.length + 1); const d = Uint8Array.from(base); p.set(d, v); assert.equal(p.get(d), v, `${c} place ${i} = ${v}`); const l = S.inUse(d); assert.equal(new Set(l).size, l.length); assert.equal(l.includes(SPLITTER), l.includes(LEFT_END)); assert.ok(l.length <= 8); if (l.includes(0x0b)) continue; P.sendParam(p, v, d, CTX, u.st.edit).forEach(u.send); same(S.inUse(u.st.edit), l, `${c} place ${i} = ${v}`); n++; } }
  assert.ok(n > 300); const d = S.init({}, 'X', [1, 2, 3]); S.by.get('chain0').set(d, 3); same(S.inUse(d), [3, 2, 1], 'they change places');
  const steps = S.chainSteps(chainOf(S.init({}, 'X', [1, SPLITTER, 2, LEFT_END, 3])), chainOf(S.init({}, 'X', [1, 5]))); assert.ok(steps.findIndex(([i]) => i === 3) < steps.findIndex(([i]) => i === 1), 'the mark goes before the splitter');
});
test('212S: read, store, the copy, Put back', async () => {
  const u = open(A); same(await P.fetch(u.api), u.st.edit); const was = Array.from(u.st.user[9]); assert.deepEqual(await store(A, u, P.slots.store(3, 9, CTX, VOICE())), { lost: [], unread: [] }); same(u.st.user[9], VOICE()); assert.equal(await P.slots.stored(u.api, 3, 9, VOICE()), true); assert.equal(u.entries.length, 1); assert.match(P.slots.storeQuestion(3, 9, u.g.ctx, VOICE()), /U9.*plays it then/); assert.equal(await T.putBack.run(u.api), true); same(u.st.user[9], was); assert.equal(T.putBack.available(), false); assert.throws(() => P.slots.store(0, 1, CTX, VOICE()));
  const names = []; await P.slots.scanBank(u.api, 3, (i, t) => { names[i] = t; }); assert.equal(names.length, 128); assert.equal(names[1], 'WideChorus'); same(await P.slots.fetch(u.api, 3, 5), u.st.user[5]); same(u.st.edit, u.st.user[5], 'the page and the unit have the same preset'); same(await P.slots.fetch(u.api, 1, 5), u.st.factory[5]);
  const bad = open(A), h = bad.sim.handle; bad.sim.handle = (m) => (m[8] === 0x11 ? [] : h(m)); assert.deepEqual((await store(A, bad, P.slots.store(3, 2, CTX, VOICE()))).lost, ['User preset U2']);
  await P.fetch(u.api); assert.equal(P.receive(u.sim.panel(3), VOICE()), null); await wait(30); same(u.shown.at(-1), u.st.edit);
});
test('212S: a dump with 5 chorus bytes, as the table of the manual counts them: the rest is read, the chorus stays as it is', async () => {
  const u = open(A); u.st.chorus = 5; u.st.edit = VOICE(); S.putChain(u.st.edit, [4, 0x17]); const d = await P.fetch(u.api); assert.equal(S.isUnread(d, 4), true); assert.equal(view(S.by.get('e4.rate'), d).hidden, true); assert.equal(S.by.get('e8.time').get(d), 45); assert.equal(S.by.get('c0.controller').get(d), 11); assert.ok(!T.whole(d, CTX).some((m) => m[8] === 0x10 && m[9] === 4)); assert.deepEqual(await store(A, u, P.slots.store(3, 1, CTX, d)), { lost: [], unread: [] }); assert.match(P.slots.storeQuestion(3, 1, u.g.ctx, d), /chorus/);
});
test('212S: files', async () => {
  const u = open(A), got = []; for (const s of T.dumpSpec(u.g).plan()) got.push(await s.read()); assert.equal(got.length, 129); assert.equal(got[0].length, 446); assert.match(A.def.sendQuestion(got).text, /128 user presets and the program list/); const items = A.def.libraryItems(got); assert.equal(items.length, 129); same(items[4].data, u.st.user[4]); const users = u.st.user.map((x) => Array.from(x)), maps = structuredClone(u.st.maps); u.st.user = u.st.user.map(() => VOICE()); u.st.maps = [maps[1], maps[0]]; assert.deepEqual(await store(A, u, got), { lost: [], unread: [] }); u.st.user.forEach((x, i) => same(x, users[i])); assert.deepEqual(u.st.maps, maps); assert.ok(got.every((m) => A.def.skipOnSend(m) === null));
  const file = split(P.toSyx(VOICE())); same(P.fromSyx(file), VOICE()); const one = A.def.libraryItems([...file, T.storeMessage(0, 7)]); assert.equal(one.length, 1); assert.equal(one[0].label, 'User U7'); assert.ok(A.def.skipOnSend(T.msg(0, 0x0e))); assert.ok(A.def.skipOnSend(T.msg(0, 0x20, 1))); assert.ok(A.def.skipOnSend([0xff])); assert.ok(A.def.skipOnSend(T.one(0, 0x30, 0, 1))); for (const m of [...got.slice(-2), ...file]) assert.ok(A.def.describe(m));
  T.session.g = { ctx: { channel: 4 } }; assert.equal(A.def.rewriteOnSend(file[0])[0][7], 4); assert.equal(A.def.rewriteOnSend(got[0]), null); T.session.g = null;
});
test('Tube Fex: live edit; reads name, chain and levels; nothing that writes the memory goes out', async () => {
  const K = B._test, u = open(B), d = await Q.fetch(u.api); assert.equal(K.S.nameOf(d), 'CleanRoom'); same(chainOf(d), chainOf(u.st.edit)); same(d.slice(20, 28), u.st.edit.slice(20, 28)); assert.equal(view(K.S.by.get('e23.pre'), d).hidden, false); assert.equal(Q.slots.writable(3), false); assert.equal(Q.slots.store, undefined); assert.equal(B.def.completeDump, undefined); assert.ok(!Q.slots.banks.some(([b]) => b === 3)); assert.match(Q.note, /assumed/);
  const dump = u.sim.handle(K.msg(0, 0, 4))[0]; for (const m of [K.storeMessage(0, 1), dump]) { assert.match(B.def.skipOnSend(m), /memory/); await assert.rejects(async () => B.def.beforeWrite(u.api, [m])); } assert.equal(Q.sendAll.memory, false); const ms = Q.sendAll.build(K.S.init({ 'e13.hz': 1 }, 'Hum', [0x0d, 0x17]), CTX); assert.ok(ms.every((m) => m[8] === 0x10)); assert.deepEqual(await store(B, u, ms), { lost: [], unread: [] }); assert.equal(u.st.edit[K.S.at.get(0x0d)], 1);
  assert.equal(B.def.recognise(dump), true); assert.equal(A.def.recognise(dump), false); const other = open(A), od = other.sim.handle(T.msg(0, 0, 4))[0]; assert.equal(A.def.recognise(od), true); assert.equal(B.def.recognise(od), false);
});
test('translator: exact for itself, close for others, the rest is named', () => {
  for (const X of [A, B]) { const k = X._test.S, d = k.init({ 'e4.rate': 30 }, 'Trans', [1, 0x17, 4, 5, 8]), c = k.toCommon(d); same(k.fromCommon(c).data, d); delete c.extra; const b = k.fromCommon(c); same(k.inUse(b.data).toSorted(), [1, 0x17, 4, 5, 8].toSorted()); assert.equal(k.by.get('e5.left').get(b.data), 300); assert.equal(k.by.get('e8.type').get(b.data), 5); assert.equal(k.by.get('e4.rate').get(b.data), 30); }
  const r = S.fromCommon({ effects: { vocoder: { type: 'Vocoder', level: 1 }, delay: { type: 'Tape', ms: 2000, level: 0.5 } } }); assert.ok(r.report.dropped.some((t) => /Vocoder/.test(t))); assert.equal(S.by.get('e5.left').get(r.data), 724); assert.equal(S.fromCommon({}).data.length, S.SIZE);
  for (const X of [A, B]) for (const s of X.def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name);
});
