// DigiTech DHP-33 (js/devices/defs/digitech-dhp33*.js): messages, programs, harmonies, patterns, live values, translator, against the simulator.
// The unit's own OS runs in digitech-dhp33-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../js/devices/defs/digitech-dhp33.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { def, X, P } = M, [prog, harm, patt, live] = def.objects, { F, T, unit } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), par = (o, k) => o.params.find((p) => p.key === k), ofType = (t, name) => { const d = P.initProgram(name); P.setType(d, t); return d; };
/** A simulated unit. bend(message, answers) may change what the unit answers. */
function open(change = (_m, r) => r) {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() };
  const send = (m) => { sent.push(Array.from(m)); X.seen('out', Uint8Array.from(m), 0); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, entry: { id: 'digitech-dhp33' }, objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = change(m, send(m)).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  const api = { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) }; X.same(ctx); Object.assign(unit.target, { program: 0, harmony: 0, pattern: 0 }); return { api, ctx, sim, toasts, entries, sent, send };
}
const own = (list) => list.map((m) => Array.from(m)).filter((m) => m[0] === 0xf0).map((m) => m[6]);

test('the frame and the text', () => {
  const m = X.oneMessage(3, 'program', 5, P.initProgram('Ab-9 z')); assert.equal(m.length, 84); assert.deepEqual(Array.from(m.slice(0, 14)), [0xf0, 0, 0, 0x10, 3, 0x0a, 0x42, 5, 12, 39, 1, 11, 0, 63]); assert.equal(X.nameOf(X.parse(m).data), 'Ab-9 z');
  assert.deepEqual(X.KINDS.map((k) => X.allMessage(0, k, range(X.STORE[k].n).map(() => (k === 'program' ? P.initProgram() : k === 'harmony' ? P.initHarmony() : P.initPattern()))).length), [9609, 1545, 553]);
  assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false); assert.equal(def.rewriteOnSend(m, { channel: 0 })[0][4], 0); assert.equal(def.rewriteOnSend(m, { channel: 3 }), null); assert.deepEqual([m, [0xc0, 1], X.ask(0, 'program', 1)].map((b) => def.gapAfter(Uint8Array.from(b))), [60, 400, 0]);
});

test('every control writes and reads its values, for every harmony type, and what it makes is well formed', () => {
  for (const o of def.objects) assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
  const shown = new Set();
  for (const t of [0, 1, 58, T.chord, T.arp, T.arp + 7, T.factory + 40, T.user + 3]) for (const p of prog.params) {
    const d = ofType(t), q = view(p, d); if (q.hidden) continue; shown.add(p.key); const vals = q.options ? q.options.map(([v]) => v) : [paramRange(q).min, paramRange(q).max];
    for (const v of vals) { const e = Uint8Array.from(d); writeParam(e, view(p, e), v); assert.equal(readParam(e, view(p, e)), v, `${t} ${p.key} ${v}`); assert.ok(X.wellFormed(e), `${t} ${p.key} ${v}`); if (q.format) assert.ok(String(q.format(v)).length); }
  }
  assert.equal(shown.size, prog.params.length);
  for (const [o, good] of [[harm, X.goodHarmony], [patt, X.goodPattern]]) for (const p of o.params) { const d = o.init(); if (o === patt) d[X.LENGTH] = 16; for (const [v] of p.options) { writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(good(d)); } }
});

test('harmony types: names, limits, rest values', () => {
  assert.deepEqual([0, 1, 7, 58, T.chord, T.arp, T.arp + 21, T.factory, T.user + 63].map(P.typeName), ['Chromatic', 'Major Dia', 'Minor Par', 'Blues', 'Chordal', 'Arpeggiate', 'Arpeggiate, Dorian Dia', 'Factory Custom 1', 'Custom 64']); assert.deepEqual([59, 61, 63, 123, 127].map(X.kindOf), [null, null, null, null, null]);
  const d = ofType(0); d[F.interval] = 64 + 24; d[F.regen] = 50; assert.ok(X.wellFormed(d)); P.setType(d, 1); assert.equal(X.clean(d)[F.regen], 0); d[F.interval] = 64 + 15; assert.equal(X.wellFormed(d), false); d[F.interval] = 64 + 14; P.setType(d, 58); assert.equal(d[F.interval], 76, 'a smaller reach'); assert.ok(X.wellFormed(d));
  const a = ofType(T.arp); assert.equal(X.get2(a, F.pattern), 0); P.setType(a, T.arp + 1); assert.equal(X.get2(a, F.pattern), 64, 'patterns in steps of the scale'); a[F.lengths] = 9; assert.equal(X.clean(a)[F.lengths], X.RESTS.lengths);
});

test('programs: read, names, store with a backup, Put back', async () => {
  const u = open(), d = await prog.slots.fetch(u.api, 0, 5); assert.equal(X.nameOf(d), 'Demo 6'); assert.equal(u.sim.state.now, 5, 'loaded, so that the display shows it'); assert.equal(X.quiet(), true);
  X.setName(d, 'Mine'); const msgs = prog.slots.store(0, 60, u.ctx, d); assert.deepEqual(msgs.map((m) => m[0]), [0xf0, 0xc0]); assert.match(prog.slots.storeQuestion(0, 60, u.ctx, d), /"Mine" as program 61.*It replaces/);
  assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.entries.length, 1); assert.equal(u.entries[0].bytes.length, 11707); msgs.forEach(u.send); assert.deepEqual(u.sim.state.program[60], X.clean(d)); assert.equal(u.sim.state.now, 60); assert.equal(await prog.slots.stored(u.api, 0, 60, d), true);
  const names = []; await prog.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[60], 'Mine'); assert.equal(names[127], 'Demo 128');
  await M.putBack.run(u.api); assert.equal(X.nameOf(u.sim.state.program[60]), 'Demo 61'); assert.equal(u.entries.length, 1, 'one backup for a connection');
  assert.match(prog.slots.storeQuestion(0, 127, u.ctx, d), /Bypass/); await assert.rejects(async () => prog.slots.play(u.api, 0, 127), /Bypass/); assert.equal(prog.slots.store(0, 127, u.ctx, d).length, 1); const bad = Uint8Array.from(d); bad[F.level] = 120; assert.throws(() => prog.slots.store(0, 1, u.ctx, bad));
});

test('the two faults of the OS: an arpeggio changes intervals, a chord hides the custom harmonies', async () => {
  // as the unit does it: while an arpeggio plays, the program that goes out has the arpeggio's intervals; while a chord plays, harmonies are its notes
  let state; const u = open((m, r) => { const q = X.parse(Uint8Array.from(m)), k = X.kind(state.plays); if (q.what === 'ask' && q.kind === 'harmony' && k === X.KIND.chord) r = [X.oneMessage(0, 'harmony', q.n, new Uint8Array(24).fill(70))]; if (q.what === 'ask' && q.kind === 'program') { if (k === X.KIND.arp && X.kind(state.program[q.n]) <= X.KIND.chord) { const d = Uint8Array.from(state.program[q.n]); d[F.interval] = 65; r = [X.oneMessage(0, 'program', q.n, d)]; } state.plays = state.program[q.n]; } return r; });
  state = u.sim.state; const handle = u.sim.handle, load = (n) => u.send([0xc0, n]); u.sim.handle = (b) => { if (b[0] === 0xc0) state.plays = state.program[b[1]]; return handle(b); }; state.program[0][F.interval] = 70; state.plays = state.program[0]; await X.needAll(u.api);
  load(3); assert.equal(X.quiet(), false); assert.deepEqual(await X.read(u.api, 'program', 0), state.program[0], 'asked again');
  load(3); unit.target.program = 40; const msgs = prog.slots.store(0, 40, u.ctx, state.program[0]), was = u.sent.length; assert.equal(await def.beforeWrite(u.api, msgs), true); assert.deepEqual(u.sent.slice(was).map((m) => m.slice(0, 2)), [[0xc0, 0], [0xf0, 0]], 'a program that is not an arpeggio is loaded before a store'); assert.ok(X.quiet()); assert.equal(unit.target.program, 40);
  u.send(msgs[0]); assert.deepEqual(await def.afterSend(u.api, [msgs[0]]), { lost: [], unread: [] }); assert.equal(u.sim.state.now, 3, 'and the first one again after it');
  const two = [0, 1, 2].map((i) => X.oneMessage(0, 'program', i, i === 1 ? state.program[0] : state.program[3])); await def.beforeWrite(u.api, two); assert.equal(u.sim.state.now, 1, 'one that the messages do not turn into an arpeggio'); load(3);
  const before = u.sent.length; await def.beforeWrite(u.api, harm.slots.store(0, 1, u.ctx, P.initHarmony())); assert.equal(u.sent.length, before, 'harmonies need none');
  load(2); const n = u.sent.length; assert.deepEqual(await X.read(u.api, 'harmony', 4), state.harmony[4]); assert.deepEqual(own(u.sent.slice(n)), [1, 3], 'another program first');
});

test('a store that did not arrive is sent again; what stays different is reported', async () => {
  const u = open(); await X.needAll(u.api); const d = Uint8Array.from(u.sim.state.program[1]); d[F.level] = 33; const m = X.oneMessage(0, 'program', 1, d); X.seen('out', m, 0); assert.deepEqual(await def.afterSend(u.api, [m]), { lost: [], unread: [] }); assert.deepEqual(u.sim.state.program[1], d);
  const h = P.initHarmony(); h[3] = 70; const w = X.oneMessage(0, 'harmony', 9, h), handle = u.sim.handle; u.sim.handle = (b) => (b[6] === 0x44 ? [] : handle(b)); assert.deepEqual((await def.afterSend(u.api, [w])).lost, ['custom harmony 10']);
});

test('live: controllers for the type that plays, the key, expression; copy into the program', async () => {
  const u = open(), d = ofType(1, 'Live'); u.sim.state.program[1] = X.clean(d); u.send([0xc0, 1]); let l = await live.fetch(u.api); u.ctx.data.live = l; assert.match(live.warning(u.ctx), /controller number/); assert.ok(view(par(live, 'v7'), l).hidden);
  u.api.data = l; await live.actions[0].run(u.api); l = u.api.g.objectData.live; u.api.data = u.ctx.data.live = l; assert.equal(live.warning(u.ctx), null); const nums = l.slice(M.LIVE.cc); assert.equal(new Set(nums).size, 28); assert.ok(nums.every((v) => v < 120 && ![1, 6, 7].includes(v) && (v < 32 || v > 63))); u.sim.state.cc = Array.from(nums);
  const go = (k, v) => { const p = view(par(live, k), l, u.ctx); assert.ok(!p.hidden, k); writeParam(l, p, v); live.sendParam(p, v, l, u.ctx).forEach(u.send); }, e = u.sim.state.edit;
  go('v0', 22); go('v1', 7); go('v3', -14); go('v5', 40); go('v7', 77); go('v10', 480); assert.deepEqual(['type', 'key', 'interval0', 'detune0', 'level', 'delay0'].map((k) => X.valueOf(e, k)), [22, 7, -14, 40, 77, 480]);
  const hidden = (t) => { const c = Uint8Array.from(l); M.fillLive(c, ofType(t)); return ['v0', 'v1', 'v3', 'v4', 'v12', 'v21'].map((k) => (view(par(live, k), c, u.ctx).hidden ? 0 : 1)).join(''); };
  assert.deepEqual([0, 1, T.chord, T.arp, T.arp + 1, T.user].map(hidden), ['001111', '111101', '011001', '100000', '110000', '010001']); assert.deepEqual([[0, 5], [1, 90], [T.arp + 3, 9], [T.user + 5, 9], [T.chord, 1]].map(([a, v]) => X.typeByCC(a, v)), [0, 58, 64, 128, 60]);
  assert.ok(view(par(live, 'root'), l, u.ctx).hidden); writeParam(l, par(live, 'keyCh'), 3); go('chord', 1); go('root', 2); assert.equal(u.sim.state.key, 0x12); assert.deepEqual(u.sent.at(-1), [0xc3, 14]); writeParam(l, par(live, 'keyBy'), 1); assert.deepEqual(M.keyMessages(l, 0).slice(0, 3).map((m) => Array.from(m)), [[0x93, 50, 100], [0x93, 53, 100], [0x93, 57, 100]]);
  go('e0', 64); assert.deepEqual(u.sent.at(-1), [0xe0, 0, 64]); u.api.g.objectData.program = P.initProgram('Target'); await live.actions[1].run(u.api); const c = u.api.g.objectData.program; assert.equal(X.nameOf(c), 'Target'); assert.deepEqual([X.typeOf(c), c[F.level], c[F.interval]], [22, 77, 50]); assert.ok(X.wellFormed(c));
});

test('files: whole messages give their parts; broken and unknown messages stay out', () => {
  const sim = def.simulate(), all = X.KINDS.map((k) => sim.handle(X.askAll(0, k))[0]), items = def.libraryItems(all); assert.equal(items.length, 224); assert.equal(items[3].name, 'Demo 4'); assert.equal(items[128].object, 'harmony'); assert.equal(items[223].object, 'pattern'); assert.match(def.sendQuestion(all).text, /all 128 programs, all 64 custom harmonies, all 32 custom patterns/);
  assert.equal(def.skipOnSend(all[0]), null); assert.match(def.skipOnSend(Uint8Array.from([...all[0].slice(0, 500), 0xf7])), /not complete/); assert.match(def.skipOnSend(X.msg(0, 0x47, 0, [1])), /does not have/); const d = P.initProgram(); d[F.mix] = 101; assert.ok(def.skipOnSend(X.oneMessage(0, 'program', 0, d))); assert.equal(def.sendQuestion([X.askAll(0, 'program')]), null); assert.equal(def.skipOnSend([0xf0, 0x7e, 0xf7]), null); assert.match(def.describe(all[1]), /custom harmonies/);
});

test('translator: exact for its own programs, voices as a Chromatic program for others', () => {
  const d = ofType(T.chord, 'T'), c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, P.initProgram()).data, X.clean(d)); const e = M.toCommon(ofType(0, 'T')); delete e.extra; e.effects.harmonizer.voices[1].semitones = -5; e.effects.reverb = {};
  const r = M.fromCommon(e, P.initProgram('B')); assert.equal(X.typeOf(r.data), 0); assert.equal(r.data[F.interval + 1], 59); assert.equal(X.nameOf(r.data), 'T'); assert.match(r.report.dropped.join(), /reverb/); assert.ok(X.wellFormed(r.data));
});
