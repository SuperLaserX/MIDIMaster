// Lexicon PCM 80 and PCM 81 (js/devices/defs/lexicon-pcm80-common.js): layout, texts, messages, stores and translator, against the
// simulator. The units' own software runs in lexicon-pcm80-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def80, { _test as T80 } from '../js/devices/defs/lexicon-pcm80.js';
import def81, { _test as T81 } from '../js/devices/defs/lexicon-pcm81.js';
import * as F from '../js/devices/defs/lexicon-pcm80-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const U8 = (m) => Uint8Array.from(m), list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), BOTH = [['PCM 80', def80, T80], ['PCM 81', def81, T81]], both = (name, f) => { for (const x of BOTH) test(`${x[0]}: ${name}`, () => f(...x)); };
const same = (a, b, t = 'bytes') => { const x = [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} not ${b[i]}`])); assert.equal(a.length, b.length, t); assert.equal(x.slice(0, 8).join(', '), '', t); };
function open(def, T) {
  const sim = def.simulate(), toasts = [], ctx = { channel: 0, deviceId: 0, data: {} }, send = (m) => sim.handle(U8(m)) ?? []; T.unit.undo = [];
  const g = { ctx, demo: true, connected: true, data: {}, emit() {}, setSlotName() {}, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { g, st: sim.state, toasts, ctx, send, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send) } };
}
const O = (def, k) => def.objects.find((o) => o.key === k), P = (o, k) => o.params.find((p) => p.key === k), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const set = (def, u, o, d, p, v) => { writeParam(d, p, v); for (const m of list(p.send ? p.send(readParam(d, p), u.ctx, d) : o.sendParam(p, readParam(d, p), d, u.ctx))) { assert.equal(def.neverSend(U8(m)), ''); u.send(m); } };
const other = (p, d) => { const w = shown(p, d), v = readParam(d, p); return w.options ? w.options.map(([x]) => x).filter((x) => x !== v).at(-1) : v === w.max ? w.min : w.max; };

both('every parameter of every algorithm reaches the unit, in its own time and with the tempo', async (_n, def, T) => {
  const o = O(def, 'program'), alg = P(o, 'algorithm');
  for (const id of T.m.algs) {
    const u = open(def, T), d = F.startProgram(id === 4 ? 0 : 4, 'KEEP'); set(def, u, o, d, alg, id); assert.equal(F.nameOf(d), 'KEEP'); same(u.st.now, d);
    const mine = o.params.filter((p) => /^v\d/.test(p.key) && !shown(p, d).hidden); assert.equal(mine.length, F.ALGO[id].used.length, F.ALGO[id].name);
    for (const p of mine) { const v = other(p, d); if (v !== undefined) set(def, u, o, d, p, v); }
    const dst = P(o, 'dst3'), i = F.ALGO[id].used.find((p) => p.beat).i; set(def, u, o, d, P(o, 'src3'), 1); set(def, u, o, d, dst, i);
    for (const p of o.params.filter((x) => /^t\d/.test(x.key) && !shown(x, d).hidden)) set(def, u, o, d, p, 1); for (const p of o.params.filter((x) => /^[eb]\d/.test(x.key) && !shown(x, d).hidden)) set(def, u, o, d, p, 7);
    assert.deepEqual([F.valueOf(d, i), F.isBeat(d, i)], [F.ratio(7, 7), true]); assert.deepEqual(F.patchOf(d, 3).points, [[0, 33], [127, 129]]); assert.equal(shown(P(o, 'z3_0'), d).hidden, false); same(F.plain(u.st.now), F.plain(d), F.ALGO[id].name);
  }
});
both('patches, soft row, tempo settings and ADJUST knob', (_n, def, T) => {
  const u = open(def, T), o = O(def, 'program'), d = F.startProgram(0, 'P'); u.api.send(o.sendAll.build(d, u.ctx)); const size = F.ALGO[0].size;
  for (const [k, v] of [['src0', 11], ['dst0', size.i], ['num0', 4], ['x0_1', 40], ['y0_1', 77], ['x0_2', 90], ['y0_2', 5], ['num0', 3], ['dst9', 1], ['soft3', 0x11], ['soft4', 0x17], ['soft5', 0x7f], ['x0', 200], ['x9', 130], ['adjust', 99]]) set(def, u, o, d, P(o, k), v);
  assert.deepEqual(F.patchOf(d, 0).points, [[0, 0], [40, 77], [90, 5]]); same(F.plain(u.st.now), F.plain(d)); assert.equal(shown(P(o, 'y0_1'), d).format(77), '42.5 Meters'); assert.equal(shown(P(o, 'y0_1'), d).max, 144);
  assert.match(shown(P(o, 'soft3'), d).options.find(([v]) => v === 0x11)[1], /1\.1 Reverb time: Mid decay/); set(def, u, o, d, P(o, 'dst0'), -1); assert.equal(F.patchOf(d, 0).on, false); same(F.plain(u.st.now), F.plain(d));
});
test('texts: the reverb time and the spread follow the size while they are linked', () => {
  const d = F.startProgram(1), a = F.ALGO[1], mid = a.by('Mid decay'), spread = a.by('Spread'), at = (size, link, p, v) => { F.setValue(d, a.size.i, size); F.setValue(d, a.link.i, link); return F.textOf(p, v, d); };
  assert.deepEqual([at(144, 1, mid, 63), at(0, 1, mid, 63), at(144, 0, mid, 63), at(33, 1, mid, 20), at(0, 1, spread, 255), at(88, 1, spread, 100), at(88, 0, spread, 100)], ['65.4 sec', '6.58 sec', '65.4 sec', '0.31 sec', '25', '65', '100']);
  assert.equal(F.textOf(F.ALGO[50].by('Varispeed'), 4525, F.startProgram(50)), '+9.77%');
});
both('registers and setups: a store is checked and can be put back', async (_n, def, T) => {
  const u = open(def, T), o = O(def, 'program'), d = F.startProgram(5, 'KEEP'), was = u.st.regs[6].slice(), msgs = o.slots.store(T.R, 6, u.ctx, d).map(U8);
  assert.match(o.slots.storeQuestion(T.R, 6, u.ctx, d), /register 6/); assert.match(def.sendQuestion(msgs).text, /1 program on/); await def.beforeWrite(u.api, msgs); u.api.send(msgs);
  same(u.st.regs[6], d); assert.equal(await o.slots.stored(u.api, T.R, 6, d), true); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); assert.equal(await T.putBack.run(u.api), true); same(u.st.regs[6], was); assert.deepEqual((await def.afterSend(u.api, msgs)).lost, ['Register 6']);
  const S = O(def, 'settings'), s = await S.fetch(u.api), m = S.slots.store(0, 2, u.ctx, s).map(U8), old = u.st.setups[2].slice(); set(def, u, S, s, P(S, 's28'), 0); same(await S.fetch(u.api), s); await def.beforeWrite(u.api, m); u.api.send(m); assert.deepEqual(await def.afterSend(u.api, m), { lost: [], unread: [] }); await T.putBack.run(u.api); same(u.st.setups[2], old);
  F.setWord(s, 9 + 22, 0); F.setWord(s, 9 + 20, 77); assert.deepEqual([F.word(F.parse(S.slots.store(0, 2, u.ctx, s)[0]).data, 9 + 22), F.word(F.parse(S.slots.store(0, 2, u.ctx, s)[0]).data, 9 + 20)], [1, 0]); assert.equal(P(S, 's10').readOnly, true);
});
both('Edit in the lists, an empty register, a card bank that is not there', async (_n, def, T) => {
  const u = open(def, T), o = O(def, 'program'), d = await o.slots.fetch(u.api, 1, 3); assert.equal(F.nameOf(d), T.m.factory[1][3][0]); same(u.st.now, d); await assert.rejects(o.slots.fetch(u.api, T.R, 40), /Register 40 is empty/); await assert.rejects(o.slots.fetch(u.api, T.R + 1, 0), /no card/);
  const n = []; await o.slots.scanBank(u.api, T.R, (i, t) => { n[i] = t; }); assert.deepEqual([n[1], n[40], n.length], ['DEMO 1', '(empty)', 50]);
});
both('settings, program maps and chains', async (_n, def, T) => {
  const u = open(def, T), S = O(def, 'settings'), M = O(def, 'maps'), C = O(def, 'chains'), s = await S.fetch(u.api), dev = [10, 11];
  for (const p of S.params) if (!p.readOnly) set(def, u, S, s, p, other(p, s)); same(await S.fetch(u.api), s); assert.ok(S.sendAll.build(s, u.ctx).every((x) => !dev.includes(F.parse(x).i)));
  const m = await M.fetch(u.api); set(def, u, M, m, P(M, 'm0p3'), T.R << 7 | 12); set(def, u, M, m, P(M, 'm1p127'), 2 << 7 | 49); same(await M.fetch(u.api), m); same(M.fromSyx(M.sendAll.build(m, u.ctx).map(U8)), m);
  const c = await C.fetch(u.api); set(def, u, C, c, P(C, 'c9s9'), 130); set(def, u, C, c, P(C, 'c0s0'), 0); set(def, u, C, c, P(C, 'c0s0'), 127); same(await C.fetch(u.api), c); same(C.fromSyx(C.sendAll.build(c, u.ctx).map(U8)), c); const l = def.rewriteOnSend(U8(F.chainsMessage(T.m, 0, c)), u.ctx); assert.equal(l.length, 10); await def.beforeWrite(u.api, l); u.api.send([...l[0]].map((v, i) => (i === 7 ? 3 : v))); assert.equal(await T.putBack.run(u.api), true); same(await C.fetch(u.api), c);
});
both('the editor follows the panel', (_n, def, T) => {
  const o = O(def, 'program'), d = F.startProgram(7, 'X'), V = (...a) => U8(F.valueMessage(T.m, 0, ...a)); let e = o.receive(V(1, 24, F.ratio(3, 2), true), d); assert.deepEqual([F.isBeat(e, 24), F.valueOf(e, 24)], [true, F.ratio(3, 2)]);
  e = o.receive(V(2, 0, 100), e); assert.equal(F.word(e, 36), 100); e = o.receive(U8(F.softMessage(T.m, 0, 2, 0x21)), e); assert.equal(e[28], 0x21); assert.equal(o.receive(V(0, 1, 5), d), null); assert.equal(O(def, 'settings').receive(V(0, 1, 5), O(def, 'settings').init())[11], 5);
  F.putPatch(d, 4, { src: 9, i: 63, points: [[3, 11], [99, 100]] }); same(o.receive(U8(F.patchMessage(T.m, 0, d, 4)), F.startProgram(7, 'X')), d);
});
both('dangerous messages are blocked, foreign ones skipped, the device ID follows', (_n, def, T) => {
  const X = (...b) => U8([0xf0, 6, T.m.product, 0, ...b, 0xf7]); for (const t of [0x0c, 0x0d, 0x0e, 0x0f, 0x14]) assert.ok(def.neverSend(X(t, 0)), String(t)); assert.ok(def.neverSend(X(0x0b, 0, 11, 0, 0, 0, 0, 0))); assert.ok(def.neverSend(U8([0xf0, 0x7e, 0, 1, 0, 0, 0xf7])));
  assert.equal(def.neverSend(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), ''); const d = F.startProgram(2, 'D'), foreign = U8(F.programMessage(F.MODELS[T.m.key === '80' ? 81 : 80], 0, d, 6, 1)); assert.match(def.skipOnSend(foreign), /for the PCM/); assert.equal(def.isOwn(foreign), false); assert.match(def.skipOnSend(U8(F.programMessage(T.m, 0, d, 0, 1))), /factory/);
  const [r] = def.rewriteOnSend(U8(F.programMessage(T.m, 9, d)), { deviceId: 3 }); assert.equal(r[3], 3); assert.equal(F.parse(def.rewriteOnSend(U8(F.setupMessage(T.m, 9, O(def, 'settings').init(), 1)), { deviceId: 3 })[0]).dev, 3); const bad = U8(F.programMessage(T.m, 0, d)); bad[50] ^= 1; assert.equal(F.parse(bad).ok, false);
});
both('files and library items', (_n, def, T) => {
  const ctx = { deviceId: 0 }, o = O(def, 'program'), d = F.startProgram(3, 'FILE'), msgs = [U8(F.programMessage(T.m, 0, d, T.R, 9)), U8(F.setupMessage(T.m, 0, O(def, 'settings').init(), 1)), U8(F.mapMessage(T.m, 0, 1, new Uint8Array(256))), U8(F.chainsMessage(T.m, 0, O(def, 'chains').init()))], it = def.libraryItems(msgs);
  assert.deepEqual(it.map((x) => [x.label, x.object]), [['Register 9', 'program'], ['Setup 1', 'settings'], ['Program maps', 'maps'], ['Chains', 'chains']]); same(o.fromSyx([U8(o.toSyx(d, ctx))]), d); assert.ok(msgs.every((x) => def.recognise(x) && def.describe(x)));
});
test('an old program of software 1.00 is known, and reading one says what to do', async () => {
  const old = U8([0xf0, 6, 7, 0, 2, 0x7f, 0x7f, ...Array(874).fill(0), 0xf7]); assert.equal(F.parse(old).kind, 'old'); assert.match(def80.describe(old), /1\.00/); const u = open(def80, T80); u.g.client.request = async (_m, { match }) => { assert.ok(match(null, old)); return { raw: old }; }; await assert.rejects(T80.askProgram(u.api), /needs software 1\.10/);
});
test('Head Library: exact between the models where the algorithm is in both, else by its effects', () => {
  const d = F.startProgram(6, 'GLIDE'), c = T80.toCommon(d), r = T81.fromCommon(c); same(r.data, d); assert.deepEqual(r.report.mapped, ['Program (exact)']); const q = T81.toCommon(F.startProgram(40, 'SHIFT')), s = T80.fromCommon(q); assert.ok(T80.m.algs.includes(s.data[2])); assert.ok(s.report.dropped.some((x) => /harmonizer/.test(x)));
  const e = T80.fromCommon({ name: 'Any', effects: { reverb: { type: 'Hall', level: 1, seconds: 2.5, size: 0.4, preDelayMs: 30 }, delay: { level: 1, ms: 300, feedback: 0.4 } } }), back = T80.toCommon(e.data); assert.equal(e.data[2], 4); assert.ok(Math.abs(back.effects.reverb.seconds - 2.5) < 0.3); assert.deepEqual([back.effects.delay.ms, back.effects.reverb.preDelayMs], [300, 30]); assert.ok(Math.abs(back.effects.delay.feedback - 0.4) < 0.03);
});
