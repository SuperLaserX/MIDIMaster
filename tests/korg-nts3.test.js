// Korg NTS-3 kaoss pad kit: the tables of its MIDI implementation, and the editor against the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { message, simulate, _test as T } from '../js/devices/defs/korg-nts3.js';
import * as D from '../js/devices/defs/korg-nts3-data.js';
import { PAD, fine } from '../js/devices/defs/korg-nts3-pad.js';
import { PLATFORMS, makeUnit2 } from '../js/devices/defs/korg-logue-units2.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const { UNITS: U, M, pick, program, globalObj, editOf, storedOf } = T, P = PLATFORMS.nts3, view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), equal = (a, b, t) => assert.deepEqual([...a], [...b], t);
function connect(sim, channel = 0) {
  const settings = {}, sent = [], put = [];
  const g = { channel, client: { request: async (q, o) => { sent.push(Uint8Array.from(q)); for (const r of (await sim.handle(Uint8Array.from(q))) ?? []) if (o.match(null, r)) return { raw: r }; throw new Error('no answer'); } }, host: { device: { value: settings, update: (x) => Object.assign(settings, x) }, library: { put: async (x) => put.push(x) } }, entry: { id: 'korg-nts-3' }, error: (e) => { throw e; } };
  const api = { g, ctx: { channel, settings, names: {} }, sent, out: [], toasts: [], send: (l) => { for (const m of l) { sent.push(m); api.out.push(...(sim.handle(m) ?? [])); } }, toast: (t) => api.toasts.push(t), confirm: async () => false };
  return { g, sent, put, api, ctx: api.ctx };
}

test('the document: controllers, offsets, lists', () => {
  assert.equal(D.EFFECTS.length, 36); assert.equal(D.EFFECTS.at(-1).name, 'Silent'); assert.deepEqual(D.EFFECTS.map((e) => e.settings.length), [8, 8, 8, 6, 6, 5, 3, 7, 6, 5, 5, 7, 7, 7, 7, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3, 4, 4, 4, 4, 3, 7, 4, 5, 5, 6, 0]);
  const cc = (k, s) => D.BY_KEY.get(`f${k + 1}${s}`).cc, off = (k, s) => D.BY_KEY.get(`f${k + 1}${s}`).offset;
  for (const k of [0, 1, 2, 3]) {
    assert.deepEqual([cc(k, 'x'), cc(k, 'y'), cc(k, 'd'), cc(k, 'type'), cc(k, 'on'), cc(k, 'hold')], [[16 + 4 * k, 48 + 4 * k], [17 + 4 * k, 49 + 4 * k], [18 + 4 * k, 50 + 4 * k], [80 + k], [106 + 4 * k], [105 + 4 * k]]);
    const at = [32, 148, 264, 380][k]; assert.deepEqual(['type', 'on', 'in', 'time', 'gain', 'd', 'x', 'y', 's1v', 's1l', 's1h', 's1a', 's1c', 's8v'].map((s) => off(k, s) - at), [0, 32, 33, 34, 36, 44, 46, 48, 52, 54, 56, 58, 59, 108]);
  }
  assert.deepEqual(PAD(-1), { x: 12, y: 13, depth: 14, touch: 102, freeze: 103 }); assert.deepEqual(PAD(3), { x: 28, y: 29, depth: 30, touch: 116, freeze: 117 }); assert.deepEqual(fine(12, 1), [[44, 112], [12, 127]]);
  for (const w of D.WAYS) assert.deepEqual([w.before, ...(w.lanes ?? []), w.after].flat().filter((x) => x !== undefined).sort(), [0, 1, 2, 3]); assert.equal(D.WAYS.length, D.ROUTINGS.length);
});
test('the controller of an effect chooses that effect, for every length of the list', () => {
  for (let total = 36; total <= 86; total++) for (let n = 0; n < total; n++) { const v = D.selection({ n, total }), w = D.selection({ n, total }, true), one = Math.floor(128 / total); assert.ok(v < 128 && w < 128); assert.equal(Math.floor(v / (128 / total)), n); assert.equal(Math.floor(w / one), n); }
  assert.equal(D.numberOf(3, {}), null, 'the user effects were not read: not known');
});
test('every setting reaches the demo unit with its exact value, in every kind of effect', () => {
  for (const channel of [0, 11]) {
    const sim = simulate({ channel }), ctx = { channel, settings: {} };
    for (let t = 0; t < D.EFFECTS.length; t += channel ? 5 : 1) {
      const d = editOf(sim.handle(M.editReq(channel))[0]); assert.ok(d); for (const k of [0, 1, 2, 3]) D.setType(d, k, (t + 9 * k) % 36); sim.handle(M.edit(channel, d));
      for (const p of D.PROGRAM) {
        const v = view(p, d, ctx); if (v.hidden || p.readOnly || p.fx !== undefined) continue; const values = v.options ? v.options.map(([x]) => x) : [v.min, 0, 1, (v.min + v.max) >> 1, v.max - 1, v.max];
        for (const x of values) { writeShown(d, p, x, ctx); assert.equal(readParam(d, p), x, p.key); for (const m of program.sendParam(p, x, d, ctx)) sim.handle(m); assert.equal(readParam(sim.state.edit, p), x, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length); }
      }
      equal(sim.state.edit, d);
      for (const k of [0, 1, 2, 3]) for (const [a, at] of [[3, 38], [1, 40], [2, 42]]) assert.equal(d[D.fxAt(k) + at], D.upTo(8).reduce((m, i) => m | (d[D.fxAt(k) + 58 + 8 * i] === a ? 1 << i : 0), 0), 'the masks follow Moved by');
    }
  }
  const d = D.initProgram(), key = (s) => D.getValue(d, s); D.setType(d, 0, 35); assert.ok(D.upTo(8).every((i) => view(D.BY_KEY.get(`f1s${i + 1}v`), d, {}).hidden)); assert.equal(key('f1type'), 35);
});
test('what the unit sends: its controllers, its programs, an effect chosen there', () => {
  const d = D.initProgram(), ctx = { channel: 2, settings: {} }; let x = program.receive([0xb2, 48, 5 << 4], d, ctx) ?? d; x = program.receive([0xb2, 16, 100], x, ctx); assert.equal(D.getValue(x, 'f1x'), 805);
  assert.equal(D.getValue(program.receive([0xb2, 110, 127], d, ctx), 'f2on'), 1); assert.equal(program.receive([0xb3, 110, 127], d, ctx), null); assert.equal(program.receive([0xb2, 80, 30], d, ctx), null); equal(program.receive(M.edit(2, d), x, ctx), d);
});
test('a new effect: chosen by controller, read back with the unit\'s settings, whichever way the unit counts', async () => {
  for (const whole of [false, true]) {
    pick.whole = false; const sim = simulate({ whole }), { g, api, ctx } = connect(sim); await U.readNames(g, 0); const l = ctx.settings.logueUnits.fx; assert.deepEqual(Object.entries(l).map(([s, u]) => [s, u.name]), [['0', 'Demo Freezer'], ['1', 'Demo Bender'], ['4', 'Demo Sparks']]);
    let d = Uint8Array.from(await program.fetch(api)); const p = D.BY_KEY.get('f2type'), options = view(p, d, ctx).options; assert.equal(options.length, 39); assert.equal(options.at(-1)[1], 'Silent'); assert.equal(options[37][1], 'User 5: Demo Sparks');
    for (const [v] of options.toReversed()) {
      writeShown(d, p, v, ctx); api.out.length = 0; api.send(program.sendParam(p, v, d, ctx)); while (api.out.length) d = program.receive(api.out.shift(), d, ctx) ?? d;
      assert.equal(D.typeOf(d, 1), v); equal(d, sim.state.edit); if (v < 35) assert.equal(D.getValue(d, 'f2s1v'), 300, 'its settings are those of the unit');
    }
    assert.equal(pick.whole, whole); assert.deepEqual(api.toasts, []); D.setType(d, 0, options[37][0], ctx);
    assert.deepEqual([1, 2, 3, 4].map((i) => view(D.BY_KEY.get(`f1s${i}n`), d, ctx).options[0][1]), ['Rate', 'Density', 'Pitch', 'Mix']); assert.ok(view(D.BY_KEY.get('f1s5v'), d, ctx).hidden);
    assert.deepEqual(['a', 'v', 'l', 'h', 'c', 'p'].map((s) => D.getValue(d, `f1s3${s}`)), [3, 50, 0, 100, 1, 1], 'a user effect brings its own ranges'); assert.equal(view(D.BY_KEY.get('f1s3v'), d, ctx).format(50), '50%');
  }
  pick.whole = false;
});
test('programs: read, stored with a copy of the old one, checked, opened', async () => {
  const sim = simulate(), { sent, put, api, ctx } = connect(sim), S = program.slots, d = await S.fetch(api, 0, 2); assert.equal(D.nameAt(d), 'Demo Drone'); equal(sim.state.edit, d); assert.equal(sim.state.n, 2);
  const old = sim.state.programs[150], msgs = S.store(1, 50, ctx, d); assert.deepEqual([...msgs[0].slice(6, 9)], [0x4c, 22, 1]); assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(put.length, 1); assert.match(put[0].name, /^Backup of program 151 /); equal(storedOf(put[0].bytes).d, old);
  assert.equal(await S.stored(api, 1, 50, d), false); api.send(msgs); assert.equal(await S.stored(api, 1, 50, d), true); assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(put.length, 1, 'the first copy stays');
  const none = connect({ handle: () => [] }); assert.equal(await def.beforeWrite(none.api, S.store(0, 0, ctx, d)), false, 'no copy, no agreement: nothing is stored');
  api.send(S.recall(1, 50, ctx)); assert.equal(sim.state.n, 150); equal(sim.state.edit, d); const seen = []; await S.scanBank(api, 0, (i, n) => { seen[i] = n; }); assert.deepEqual(seen.slice(0, 5), ['Demo Filter', 'Demo Dub', 'Demo Drone', 'Demo Glitch', 'Init']);
  assert.equal(def.fullDump.length, 201 + 50); assert.ok(sent.every((m) => ![0x1d, 0x1e].includes(m[6]) || m[0] !== 0xf0));
});
test('user effects: checks, copy, question, read back, put back; removing', async () => {
  const sim = simulate(), { g, sent } = connect(sim), kept = [], o = { keep: (x) => kept.push(x), ask: () => true }, u = makeUnit2(P, 7, 'New', [['One', 0, 100, 1]]), writes = () => sent.filter((m) => m[6] === 0x4a).length;
  for (const [x, why] of [[makeUnit2(PLATFORMS.nts1mkii, 2, 'Echo'), /for the NTS-1 mkII/], [u.slice(0, 300), /damaged|Not a user unit/], [Uint8Array.of(0x50, 0x4b, 3, 4), /older kind/]]) await assert.rejects(U.loadUnit(g, 0, 7, 0, x, o), why); assert.equal(sent.length, 0);
  assert.equal((await U.loadUnit(g, 0, 7, 0, u, { ...o, ask: () => false })).loaded, false); assert.equal(writes(), 0); const texts = []; const r = await U.loadUnit(g, 0, 7, 0, u, { ...o, ask: (t) => { texts.push(t); return true; } }); assert.ok(r.loaded); assert.match(texts[0], /replaces Demo Freezer in Effect 1 with New/); equal(sim.state.units.get('7.0'), u);
  assert.ok((await U.loadUnit(g, 0, 7, 49, u, o)).loaded); await assert.rejects(U.loadUnit(g, 0, 7, 50, u, o), /No such slot/);
  let once = true; const wrong = connect({ handle: (b) => { const a = sim.handle(b); if (b[6] === 0x4a && b[9] === b[10] && once) { once = false; const x = Uint8Array.from(sim.state.units.get('7.0')); x[400] ^= 1; sim.state.units.set('7.0', x); } return a; } }); await assert.rejects(U.loadUnit(wrong.g, 0, 7, 0, kept[0], o), /old unit is back/); equal(sim.state.units.get('7.0'), u);
  assert.equal((await U.clearUnit(g, 0, 7, 20, o)).cleared, false); assert.equal((await U.clearUnit(g, 0, 7, 1, { ...o, ask: () => false })).cleared, false); assert.ok(sim.state.units.has('7.1')); assert.equal((await U.clearUnit(g, 0, 7, 1, o)).cleared, true); assert.ok(!sim.state.units.has('7.1')); assert.match(U.fileOf(u).name, /\.nts3unit$/);
});
test('nothing that loads, clears or swaps goes any other way', () => {
  for (const fn of [0x4a, 0x1b, 0x1d, 0x1e, 0x49, 0x00, 0x7f, 0x5c]) assert.equal(typeof def.skipOnSend(message(0, fn, 7, 0)), 'string', fn.toString(16)); assert.equal(typeof def.skipOnSend(Uint8Array.of(0xf0, 0x42, 0x30, 0, 1, 0x73, 0x4a, 0xf7)), 'string');
  const d = D.initProgram(); for (const m of [M.edit(0, d), M.program(0, 199, d), M.global(0, D.initGlobal())]) assert.equal(def.skipOnSend(m), null); assert.equal(typeof def.skipOnSend(M.program(0, 200, d)), 'string');
});
test('global settings, names, the Head Library', async () => {
  const sim = simulate(), d = globalObj.fromSyx(sim.handle(M.globalReq(0))); for (const p of D.GLOBAL) for (const [v] of p.options) { writeShown(d, p, v); assert.equal(readParam(d, p), v); } sim.handle(globalObj.sendAll.build(d, { channel: 0 })[0]); equal(sim.state.global, d);
  assert.equal(D.nameAt(D.setName(D.initProgram(), 'Sixteen-Letters_X (more)')), 'Sixteen-Letters_');
  for (const s of simulate().state.programs.slice(0, 5)) { equal(program.fromCommon(program.toCommon(s), D.initProgram()).data, s); const c = program.toCommon(s); delete c.extra; const r = program.fromCommon(c, D.initProgram()).data; assert.ok(D.isProgram(r)); assert.equal(D.typeOf(r, 0) < 36, true); }
  const r = program.fromCommon({ name: 'Other', effects: { reverb: { type: 'PLATE', time: 0.5, level: 0.4 }, delay: { type: 'Ping Pong', time: 0.2, feedback: 0.3, level: 0.5 }, distortion: { type: 'Fuzz', drive: 1 } } }, null).data;
  assert.deepEqual([0, 1, 2].map((k) => D.typeName(r, k)), ['Fuzz', 'Ping Pong Delay', 'Hall Reverb']); assert.deepEqual([D.getValue(r, 'f2s4v'), D.getValue(r, 'f3s4v'), D.getValue(r, 'f4on')], [307, 409, 0]);
});
