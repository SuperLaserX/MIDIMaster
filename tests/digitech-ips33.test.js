// DigiTech IPS-33 (js/devices/defs/digitech-ips33*.js): messages, presets, user harmonies, whole lists, translator, against the simulator.
// The unit's own OS runs in digitech-ips33-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../js/devices/defs/digitech-ips33.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { def, X, P } = M, [pre, harm] = def.objects, { F, T, unit } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p), ofType = (t) => { const d = P.initPreset(); P.setType(d, t); return d; };
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() };
  const send = (m) => { sent.push(Array.from(m)); X.seen('out', Uint8Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, entry: { id: 'digitech-ips33' }, objectData: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  const api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) }; X.same(ctx); Object.assign(unit.target, { preset: 0, harmony: 0 }); return { api, ctx, sim, toasts, entries, sent, send };
}
const ops = (list) => list.map((m) => (m[0] === 0xf0 ? m[6] : m[0]));

test('the frame', () => {
  assert.deepEqual(Array.from(X.askAll(3, 'preset')), [0xf0, 0, 0, 0x10, 3, 2, 0, 0xf7]); assert.deepEqual(X.KINDS.map((k) => X.allMessage(0, k, range(X.STORE[k].n).map(() => (k === 'preset' ? P.initPreset() : P.initHarmony()))).length), [404, 392]);
  const m = X.oneMessage(0, 'preset', 5, ofType(0)); assert.equal(X.parse(m).n, 5); assert.equal(X.parse(X.msg(0, 0x42, ofType(0))).n, null); assert.ok(def.recognise(m)); assert.equal(def.recognise(m.slice(0, -1)), false); assert.equal(def.rewriteOnSend(m, { channel: 4 })[0][4], 4);
});

test('every control writes and reads its values, for every type, and what it makes is well formed', () => {
  const shown = new Set();
  for (const t of range(80)) for (const p of pre.params) {
    const d = ofType(t), q = view(p, d); if (q.hidden) continue; shown.add(p.key);
    for (const [v] of q.options) { const e = Uint8Array.from(d); writeParam(e, view(p, e), v); assert.equal(readParam(e, view(p, e)), v, `${t} ${p.key} ${v}`); assert.ok(X.wellFormed(e) && X.clean(e).every((x, i) => x === e[i]), `${t} ${p.key} ${v}`); }
  }
  assert.equal(shown.size, pre.params.length); for (const p of harm.params) { const d = harm.init(); for (const [v] of p.options) { writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(X.goodHarmony(d)); } }
});

test('types: names, limits, what a list shows', () => {
  assert.deepEqual([0, 1, 7, 58, 59, 62, 63, 64, 79].map(P.typeName), ['Chromatic', 'Major Dia', 'Minor Par', 'Blues', 'Detune 1', 'Detune 4', 'Bypass', 'User harmony 1', 'User harmony 16']); assert.deepEqual([0, 1, 41, 46, 55, 56, 58, 60].map(X.reach), [12, 7, 6, 8, 8, 5, 6, 15]);
  assert.equal(P.title(P.initPreset()), 'Major Dia in C: 3rd up, 5th up'); assert.equal(P.title(ofType(61)), 'Detune 3: +15 cents, -15 cents'); assert.equal(P.title(ofType(63)), 'Bypass'); assert.equal(P.shiftName(0, -12), 'Octave down'); assert.equal(P.shiftName(46, 7), '8th up');
  const d = P.initPreset(); d[F.shift] = 64; assert.equal(X.wellFormed(d), false, 'the unit has no unison in a preset'); d[F.shift] = 72; assert.equal(X.wellFormed(d), false); d[F.shift] = 71; P.setType(d, 56); assert.equal(d[F.shift], 69, 'a smaller octave'); assert.deepEqual(Array.from(X.clean([70, 1, 2, 3])), [70, 70, 65, 3]);
});

test('store: the whole list with one change, a backup first, Put back', async () => {
  const u = open(), d = ofType(0), other = u.sim.state.preset.map((x) => Uint8Array.from(x)); assert.deepEqual(ops(pre.slots.store(0, 60, u.ctx, d)), [0x42, 0xc0], 'nothing is read yet');
  const msgs = pre.slots.store(0, 60, u.ctx, d); assert.equal(await def.beforeWrite(u.api, msgs), true); assert.deepEqual(ops(msgs), [0x41, 0xc0], 'complete now'); assert.equal(u.entries[0].bytes.length, 796); assert.deepEqual(ops(pre.slots.store(0, 60, u.ctx, d)), [0x41, 0xc0]);
  msgs.forEach(u.send); other[60] = d; assert.deepEqual(u.sim.state.preset, other); assert.equal(u.sim.state.now, 60); assert.equal(await pre.slots.stored(u.api, 0, 60, d), true); assert.match(pre.slots.storeQuestion(0, 60, u.ctx, d), /"Chromatic: -5 st, \+7 st".*LoAd/);
  await M.putBack.run(u.api); assert.equal(P.title(u.sim.state.preset[60]), P.title(def.simulate().state.preset[60])); assert.equal(u.entries.length, 1);
  const h = harm.init(); h[5] = 64; const ms = harm.slots.store(0, 15, u.ctx, h); await def.beforeWrite(u.api, ms); assert.deepEqual(ops(ms), [0x43]); ms.forEach(u.send); assert.deepEqual(u.sim.state.harmony[15], h); assert.throws(() => pre.slots.store(0, 1, u.ctx, Uint8Array.from([0, 64, 65, 7])));
});

test('several changes become one list; a change on the panel in between stays', async () => {
  const u = open(), a = ofType(0), b = ofType(62), held = [...pre.slots.store(0, 3, u.ctx, a), ...pre.slots.store(0, 4, u.ctx, b)], one = def.tidySend(held, u.ctx); assert.deepEqual(ops(one), [0x42, 0x42, 0xc0]); await def.beforeWrite(u.api, one); assert.deepEqual(ops(one), [0x41, 0xc0]);
  one.forEach(u.send); assert.deepEqual([u.sim.state.preset[3], u.sim.state.preset[4], u.sim.state.now], [a, b, 4]);
  const two = def.tidySend([...pre.slots.store(0, 5, u.ctx, a), ...pre.slots.store(0, 6, u.ctx, b)], u.ctx); assert.deepEqual(ops(two), [0x41, 0xc0]); u.sim.state.preset[9] = b; await def.beforeWrite(u.api, two); two.forEach(u.send); assert.deepEqual([5, 6, 9].map((i) => u.sim.state.preset[i]), [a, b, b]);
  const file = X.allMessage(0, 'preset', range(99).map(() => ofType(63))), all = def.tidySend([file, X.oneMessage(0, 'preset', 1, a)], u.ctx); await def.beforeWrite(u.api, all); all.forEach(u.send); assert.deepEqual([0, 1, 2].map((i) => u.sim.state.preset[i][0]), [63, 0, 63]);
});

test('not on the LoAd page: nothing goes out, the message says what to do; a lost store is sent again', async () => {
  const u = open(); u.sim.state.page = 'other'; await assert.rejects(() => pre.slots.fetch(u.api, 0, 1), /LoAd.*CH/); const ms = pre.slots.store(0, 1, u.ctx, ofType(0)); await assert.rejects(() => def.beforeWrite(u.api, ms), /LoAd/); u.sim.state.page = 'LoAd';
  const d = ofType(60), m = X.oneMessage(0, 'preset', 1, d); assert.deepEqual(await def.afterSend(u.api, [m]), { lost: [], unread: [] }); assert.deepEqual(u.sim.state.preset[1], d); const handle = u.sim.handle; u.sim.handle = (b) => (b[6] === 0x43 ? [] : handle(b)); assert.deepEqual((await def.afterSend(u.api, [X.oneMessage(0, 'harmony', 2, new Uint8Array(24).fill(70))])).lost, ['user harmony 3']);
});

test('files: whole lists give their parts; what the unit writes to wrong places stays out', () => {
  const sim = def.simulate(), all = X.KINDS.map((k) => sim.handle(X.askAll(0, k))[0]), items = def.libraryItems(all); assert.equal(items.length, 115); assert.equal(items[0].name, 'Major Dia in Cb: 3rd up, 5th up'); assert.equal(items[114].label, 'User harmony 16'); assert.match(def.sendQuestion(all).text, /all 99 presets and all 16 user harmonies/); assert.ok(items.every((q) => !def.skipOnSend(q.msgs[0])));
  for (const op of [0x42, 0x44]) assert.match(def.skipOnSend(X.msg(0, op)), /not complete/); assert.match(def.skipOnSend(sim.handle(X.msg(0, 1, [3]))[0]), /without a number/); assert.match(def.skipOnSend(X.msg(0, 0x28)), /does not have/); assert.ok(def.skipOnSend(X.oneMessage(0, 'preset', 1, [80, 65, 65, 7]))); assert.equal(def.skipOnSend(all[0]), null); assert.match(def.describe(all[1]), /user harmonies/);
});

test('names and Play', async () => {
  const u = open(), names = []; await pre.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 99); assert.equal(names[2], 'Detune 1: +5 cents, -5 cents'); await pre.slots.play(u.api, 0, 98); assert.equal(u.sim.state.now, 98);
});

test('translator: exact for its own presets, voices as Chromatic or Detune for others', () => {
  for (const t of [0, 1, 30, 60, 63, 70]) { const d = ofType(t); assert.deepEqual(M.fromCommon(M.toCommon(d), P.initPreset()).data, d); }
  const from = (voices, more) => M.fromCommon({ effects: { harmonizer: { voices }, ...more } }, P.initPreset()), r = from([{ semitones: 4 }, { semitones: -15 }, { semitones: 2 }], { reverb: {} }); assert.equal(P.title(r.data), 'Chromatic: +4 st, Octave down'); assert.match(r.report.dropped.join(), /voices 3-3.*octave.*reverb|octave.*voices 3-3.*reverb/);
  assert.equal(P.title(from([{ semitones: 0, detune: 20 }, { semitones: 0, detune: -8 }]).data), 'Detune 2: +20 cents, -8 cents'); assert.ok(X.wellFormed(from([]).data));
});
