// Lexicon 480L (js/devices/defs/lexicon-480l.js): layout, texts, messages, stores and translator, against the simulator. The unit's own
// software runs in lexicon-480l-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/lexicon-480l.js';
import * as M from '../js/devices/defs/lexicon-480l-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [program, programB, mapA, , settings] = def.objects, list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), same = (a, b, t) => assert.deepEqual([...a], [...b], t);
const P = (k, o = program) => o.params.find((p) => p.key === k);
function open(words = {}) {
  const sim = def.simulate(), toasts = [], ctx = { channel: 0, data: {} }, send = (m) => sim.handle(Uint8Array.from(m)) ?? []; Object.assign(sim.state.words, words); T.unit.undo = [];
  const g = { ctx, demo: true, connected: true, channel: 0, entry: { id: 'lexicon-480l' }, emit() {}, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, toasts, ctx, send, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send) } };
}
const set = (u, o, d, key, v) => { const p = P(key, o); writeParam(d, p, v); for (const m of list(p.send ? p.send(readParam(d, p), u.ctx, d) : o.sendParam(p, readParam(d, p), d, u.ctx))) { assert.equal(def.neverSend(Uint8Array.from(m)), ''); u.send(m); } };

test('every algorithm: each setting has its own place and reaches the unit, for both machines', () => {
  const u = open([1]);
  for (const [o, at] of [[program, 'A'], [programB, 'B']]) for (const id of M.ALGO_LIST) {
    const d = M.start(id, 'TEST'); u.api.send(o.sendAll.build(d, u.ctx)); same(u.st.live[at], d, `${at} ${id}`);
    for (const p of o.params.filter((x) => x.key.startsWith(`a${id}n`))) { const w = { ...p, ...p.dynamic(d) }; assert.equal(w.hidden, false); assert.ok(!w.options || w.options.length === M.ALGOS[id].settings[p.lex[1]].count); set(u, o, d, p.key, w.options ? w.options.at(-1)[0] : w.max); }
    same(u.st.live[at], d, `settings ${at} ${id}`); same(o.decode(u.send(o.request(u.ctx))[0]), d);
  }
});
test('another algorithm starts anew and keeps the name; other algorithms stay hidden', () => {
  const u = open(), d = M.start(2, 'MY HALL'); set(u, program, d, 'algorithm', 3); same(u.st.live.A, d);
  assert.deepEqual([M.nameOf(d), P('a3n0').dynamic(d).hidden, P('a2n0').dynamic(d).hidden], ['MY HALL', false, true]);
  program.nameField.set(d, 'new_name é1'); assert.equal(program.nameField.get(d), 'NEW-NAME  1'); program.nameField.send(d, u.ctx).forEach(u.send); assert.equal(M.nameOf(u.st.live.A), 'NEW-NAME  1');
});
test('values read as on the unit', () => {
  const t = (id, n, v, f = () => {}) => { const d = M.start(id); f(d); return M.textOf(id, M.ALGOS[id].settings[n], v, d); }, put = (n, v) => (d) => M.setWord(d, 16 + 2 * n, v);
  assert.deepEqual([t(2, 0, 0), t(2, 1, 128), t(2, 3, 0), t(2, 4, 12), t(2, 19, 63), t(2, 8, 1)], ['4 m', '50 % effect', 'x 0.2', '24 ms', 'Full range', '-48 dB']);
  assert.deepEqual([t(2, 2, 63, put(0, 30)), t(2, 2, 63, (d) => { put(0, 30)(d); put(23, 12)(d); }), t(103, 2, 64), t(2, 5, 255, put(0, 30))], ['61.71 s', '65.39 s', 'Infinite', '240']);
  assert.deepEqual([t(3, 6, 1000), t(3, 6, 1000, put(20, 150)), t(3, 12, 199 - 1), t(15, 0, 170), t(15, 0, 170, put(1, 31)), t(15, 0, 0), t(18, 6, 0), t(18, 7, 256), t(18, 8, 64)], ['83.20 ms', '166.40 ms', '+99 %', '0 dB', '+3.25 dB', 'Off', 'Octave down', '0 cents', '+204 cents']);
  assert.deepEqual([t(50, 4, 0), t(50, 5, 0), t(50, 0, 51), t(141, 3, 440, put(2, 2)), t(40, 11, 0), t(43, 11, 512), t(30, 11, 39), t(34, 3, 2715), t(18, 13, 60)], ['Shelf', '-12.0 dB', '15.0 kHz', '440 Hz', '-100 %', 'Stopped', 'No retrigger', 'Together', 'C3']);
});
test('patches: controllers with an amount, notes that start events in patches 1 to 4', () => {
  const u = open(), d = M.start(30, 'SAMPLE'); u.api.send(program.sendAll.build(d, u.ctx)); set(u, program, d, 'src0', 2); set(u, program, d, 'dst0', 5); set(u, program, d, 'amt0', -200); same(u.st.live.A, d);
  assert.deepEqual([P('amt0').get(d), P('amt0').dynamic(d).hidden, P('lo0').dynamic(d).hidden], [-200, false, true]);
  set(u, program, d, 'src0', M.NOTE_EVENT); set(u, program, d, 'ev0', 4); set(u, program, d, 'lo0', 36); set(u, program, d, 'hi0', 48); same(u.st.live.A, d);
  assert.deepEqual([P('lo0').get(d), P('hi0').get(d), P('ev0').dynamic(d).options.find(([n]) => n === 4)[1], P('dst0').dynamic(d).hidden], [36, 48, 'Play', true]);
  set(u, program, d, 'src0', 0); assert.equal(M.word(d, M.patchAt(d, 0, 2)), 300); assert.ok(!P('src4').options.some(([v]) => v === M.NOTE_EVENT)); assert.equal(M.SOURCES.length, 70);
});
test('registers: a store is read back and can be put back; protection, an empty place and a missing cartridge are told', async () => {
  const u = open(), d = M.start(5, 'KEEP'), was = u.st.setups.get(930).slice(), msgs = program.slots.store(0, 6, u.ctx, d); assert.match(program.slots.storeQuestion(0, 6, u.ctx, d), /register 1\.7/); assert.match(def.sendQuestion(msgs).text, /1 register/);
  await def.beforeWrite(u.api, msgs); u.api.send(msgs); assert.equal(await program.slots.stored(u.api, 0, 6, d), true); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); same(await program.slots.fetch(u.api, 0, 6), d); same(u.st.live.A, d);
  await T.putBack.run(u.api); same(u.st.setups.get(930), was); await assert.rejects(program.slots.fetch(u.api, 0, 40), /5\.1 is empty/); await assert.rejects(program.slots.fetch(u.api, 1, 0), /no cartridge/); await assert.rejects(def.beforeWrite(u.api, program.slots.store(1, 0, u.ctx, d)), /no cartridge/);
  u.st.words[5] = 1; u.api.send(msgs); assert.deepEqual((await def.afterSend(u.api, msgs)).lost, ['Register 1.7']); const names = []; await program.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[0], names[49]], [50, 'DEMO 1', '(empty)']);
  const p = await program.slots.fetch(u.api, 2, 0); assert.equal(M.nameOf(p), 'LARGE HALL'); await assert.rejects(program.slots.fetch(u.api, 2, 180), /no answer|cartridge/); assert.equal(M.PRESETS.length, 210);
});
test('program map and settings', () => {
  const u = open(), m = mapA.decode(u.send(mapA.request(u.ctx))[0]); set(u, mapA, m, 'pc3', 930); set(u, mapA, m, 'pc4', 0xfff); same(u.send(mapA.request(u.ctx)).map((x) => mapA.decode(x))[0], m); m[1] = 9; u.api.send(mapA.sendAll.build(m, u.ctx)); assert.equal(u.st.maps.A[0], 9);
  const s = settings.decode(u.send(settings.request(u.ctx))[0]); assert.equal(s.length, 30); set(u, settings, s, 'w0', 2); set(u, settings, s, 'chA', 16); set(u, settings, s, 'defA', 924); assert.deepEqual([u.st.words[0], u.st.midi.A3, u.st.midi.A5], [2, 16, 924]);
  assert.equal(settings.sendParam(P('w8', settings), 3, s, u.ctx), null); u.api.send(settings.sendAll.build(s, u.ctx)); assert.equal(u.st.words[0], 2); same(settings.receive(Uint8Array.from(M.valueMessage(2, 1, 0)), s).slice(0, 4), [0, 2, 0, 0]);
});
test('clearing events, damaged messages and factory places are never sent; other units are not recognised', () => {
  const d = M.start(2, 'X'), bad = M.setupMessage(d, 'A'), id = d.slice(), none = [0xf0, 6, 1]; bad[40] ^= 1; M.setWord(id, 0, 131);
  for (const m of [[...none, 0x30, 2, 0, 0, 0, 3, 9, 0xc, 0xf7], [...none, 0x30, 2, 1, 0, 0, 0, 0, 0, 0xf7], [...none, 0x30, 7, 1, 0, 0, 3, 9, 0xc, 0xf7], bad, M.setupMessage(id, 'A'), M.setupMessage(d, 5), [...none, 0x50, 0, 0xf7], M.setupMessage(d, 'A').slice(0, 100)]) assert.ok(def.neverSend(Uint8Array.from(m)), m.slice(3, 6).join());
  for (const m of [M.setupMessage(d, 'A'), M.setupMessage(d, 930), M.loadMessage(5, 'A'), M.askSetup(930), M.mapMessage(Array(128).fill(0xfff), 'A')]) assert.equal(def.neverSend(Uint8Array.from(m)), '');
  assert.match(def.skipOnSend(Uint8Array.from(M.setupMessage(new Uint8Array(144), 930))), /empty/); assert.match(def.skipOnSend(Uint8Array.from(M.setupMessage(d, 5))), /factory/);
  for (const h of [[0xf0, 6, 0], [0xf0, 7, 1], [0xf0, 6, 2]]) { const m = M.setupMessage(d, 'A'); h.forEach((v, i) => { m[i] = v; }); assert.equal(def.recognise(Uint8Array.from(m)), false); }
  same(def.rewriteOnSend(Uint8Array.from(M.setupMessage(d, 930, 5)), { channel: 0 })[0], M.setupMessage(d, 930)); assert.deepEqual([M.parse(M.askSetup(930)).index, M.askSetup(0x3a2).slice(6, 10)], [930, [2, 10, 3, 0]]);
});
test('files, the complete dump and the translator', async () => {
  const u = open(); u.st.words[0] = 1; const plan = await T.dumpSpec(u.api.g).plan(); assert.equal(plan.length, 10); const bytes = []; for (const s of plan) bytes.push(await s.read()); assert.equal(bytes[4], null);
  const msgs = bytes.filter(Boolean).flatMap((b) => { const o = []; let at = 0; b.forEach((x, i) => { if (x === 0xf7) { o.push(Uint8Array.from(b.slice(at, i + 1))); at = i + 1; } }); return o; }), items = def.libraryItems(msgs); assert.deepEqual([items.length, items[0].key, items.at(-1).key], [25, 's924', 'settings']); for (const i of items) assert.ok(i.label && i.object && !/undefined/.test(def.describe(i.msgs[0])));
  for (const id of M.ALGO_LIST) { const d = M.start(id, 'SAME'); same(program.fromCommon(program.toCommon(d)).data, d); same(program.fromSyx([Uint8Array.from(program.toSyx(d, u.ctx))]), d); }
  const make = (effects) => program.fromCommon({ name: 'Echo é 1', effects }).data, hall = make({ reverb: { type: 'Hall', seconds: 2.4, preDelayMs: 40, level: 0.5 } }), text = (d, n) => M.textOf(M.word(d, 0), M.ALGOS[M.word(d, 0)].settings[n], M.word(d, 16 + 2 * n), d);
  assert.deepEqual([M.word(hall, 0), text(hall, 2), text(hall, 4), text(hall, 1)], [103, '2.42 s', '40 ms', '50 % effect']);
  assert.deepEqual([{ reverb: { type: 'Plate' } }, { reverb: { type: 'Ambience' } }, { delay: { ms: 400, feedback: 0.3 } }, { chorus: { depth: 0.5 } }, { distortion: { drive: 1 } }, { compressor: {} }, { eq: { low: 0.5 } }, {}].map((e) => M.word(make(e), 0)), [6, 104, 37, 5, 106, 105, 112, 103]);
  assert.equal(Math.round(program.toCommon(make({ delay: { ms: 400, feedback: 0.3 } })).effects.delay.ms), 400);
});
