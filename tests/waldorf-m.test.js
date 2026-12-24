// Waldorf M: messages, parameters, the demo unit, the library, the wavetable files and the translator. The unit's own program:
// waldorf-m-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { nameOf, PANEL_CC } from '../js/devices/defs/waldorf-m.js';
import * as X from '../js/devices/defs/waldorf-m-codec.js';
import * as P from '../js/devices/defs/waldorf-m-params.js';
import * as T from '../js/devices/defs/waldorf-m-translate.js';
import * as W1 from '../js/devices/defs/waldorf-microwave-codec.js';
import * as mw from '../js/devices/defs/waldorf-microwave-translate.js';
import { demoSound, demoMulti } from '../js/devices/defs/waldorf-m-sim.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { fitTable, wavetableHook } from '../js/core/wavetable/hook.js';
import { sineTable } from '../js/core/wavetable/table.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const [S, U, G] = ['sound', 'multi', 'global'].map(obj);
const same = (a, b, what = '') => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, key) => o.params.find((p) => p.key === key);
const val = X.val;

function demo(options) {
  const sim = def.simulate(options);
  if (options?.multi) { sim.handle(Uint8Array.from(X.M.mode(true))); }
  const [sent, toasts, midi] = [[], [], []];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = {
    ctx, objectData: ctx.data, loadedKeys: ctx.loaded, emit: () => {}, transport: { on: (e, f) => midi.push(f) }, setBusy: () => {},
    client: { request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
  };
  const api = { g, ctx, send: (o) => list(o).forEach(send), setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t) };
  def._unit.part = 0;
  return { sim, sent, toasts, midi, g, api, send: (o) => list(o).forEach(send) };
}

test('every value has a parameter with the limits the unit keeps, and a text', () => {
  const covered = (o, limits, id) => { for (const [i, l] of limits) { const p = o.params.find((x) => id(x) === i); assert.ok(p, `${o.key} ${i}`); const v = p.options ? p.options.map((x) => x[0]) : [p.min, p.max]; same([Math.min(...v), Math.max(...v)], l.slice(0, 2), `${o.key} ${p.label}`); } };
  covered(S, X.SOUND_LIMITS.map((l, i) => [i, l]), (p) => p.id);
  covered(G, X.GLOBAL_NUMBERS.map((n) => [n, X.GLOBAL_LIMITS[n]]), (p) => p.id);
  covered(U, Array.from({ length: 4 * X.WORDS }, (_, i) => [i, X.PART_LIMITS[i % X.WORDS]]), (p) => p.part * X.WORDS + p.word);
  for (const o of [S, U, G]) {
    const d = o.init();
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      if (p.hidden) continue;
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
      const all = q.options ? q.options.map((x) => x[0]) : [q.min, q.min + 1, 0, 1, q.max - 1, q.max].filter((v) => v >= q.min && v <= q.max);
      for (const v of all) { const t = formatParam(q, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); }
    }
  }
  assert.equal(P.WAVETABLES.length, 128); assert.equal(nameOf(X.initSound()), 'Init');
  assert.equal(param(S, 'p207').dynamic(X.initSound()).hidden, true);
  const d = X.initSound(); writeParam(d, param(S, 'p200'), 2); assert.equal(param(S, 'p207').dynamic(d).hidden, false);
  writeParam(d, param(S, 'p2'), -5); assert.equal(readParam(d, param(S, 'p2')), -5); writeParam(d, param(S, 'p233'), 32767); assert.equal(readParam(d, param(S, 'p233')), 32767);
});

test('messages: lengths, signs, the 15-bit values, places', () => {
  same(X.M.param(2, 74, -1), [0xf0, 0x3e, 0x30, 0, 0x71, 2, 74, 64, 127, 63, 1, 0xf7]);
  const p = X.parse(Uint8Array.from(X.M.param(1, 234, 32767))); same([p.part, p.p, p.v], [1, 234, 32767]);
  const d = demoSound(3, 77); X.putWord(d, X.soundAt(233), 20000); X.putWord(d, X.soundAt(234), 31000); X.putWord(d, X.soundAt(237), 1);
  const raw = Uint8Array.from(X.M.sound(4, 77, d)); assert.equal(raw.length, 512); same([raw[32], raw[33], raw[34]], [4, 77, 0]); same(X.parse(raw).data, d);
  same(X.M.sound(0, 9, d).slice(32, 35), [0, 0, 1], 'the edit buffer only: with three zeros the unit stores the sound where it is');
  const m = demoMulti(5); const r = Uint8Array.from(X.M.multi(5, m)); assert.equal(r.length, 320); same(X.parse(r).data, m);
  assert.ok([raw, r, Uint8Array.from(X.M.globalReq(3))].every((b) => b.slice(1, -1).every((x) => x < 128)));
  assert.equal(X.M.globalReq(3).length, 12); assert.equal(X.parse(raw.slice(0, 500)), null);
  assert.equal(X.soundSlot(0, 0) + X.multiSlot(0, 127), '00.001A128');
  assert.match(def.neverSend(Uint8Array.from([0xf0, 0x3e, 0x30, 0, 0x62, 13, 0, 0, 0xf7])), /button/);
  assert.ok(def.gapAfter(X.M.sound(1, 0, d)) > 8000 && def.gapAfter(X.M.sound(1, 127, d)) > 2500 && def.gapAfter(X.M.multi(0, m)) > 12000 && def.gapAfter(X.M.param(0, 1, 1)) === 12);
  assert.ok(def.gapAfter(X.M.param(0, 30, 96)) > 16000 && def.gapAfter(X.M.part(1, 4, 1)) > 80, 'a user wavetable loads; the voices are dealt out again');
});

test('Single mode: read, edit, name, open and store sounds; the panel is followed', async () => {
  const { sim, api, send, sent, midi } = demo();
  let d = await S.fetch(api); same(d, sim.state.edit);
  writeParam(d, param(S, 'p69'), 33); send(S.sendParam(param(S, 'p69'), 33, d, api.ctx)); assert.equal(val(sim.state.edit, 69), 33);
  S.setName(d, 'New name'); send(S.nameField.send(d)); same(sim.state.edit, d); assert.notEqual(nameOf(sim.state.sound(0, 0)), 'New name', 'nothing was stored');
  X.putWord(sim.state.global, 12, 8);
  d = await S.slots.fetch(api, 2, 9); same(d, sim.state.edit); same([sim.state.bank, sim.state.n], [2, 9]); assert.ok(sent.some((m) => m[0] === 0xc7));
  assert.ok(!sent.slice(-3).some((m) => m[4] === 0x72));
  send(S.slots.store(15, 127, api.ctx, d)); same(sim.state.sound(15, 127), d); assert.equal(await S.slots.stored(api, 15, 127, d), true);
  assert.equal(await S.slots.fetchName(api, 2, 9), nameOf(d));
  api.g.objectData.sound = d; api.g.loadedKeys.add('sound'); assert.equal(midi.length, 1);
  midi[0]([0xb0, 53, 60]); assert.equal(val(d, 73), -4); midi[0]([0xb3, 34, 0]); assert.equal(val(d, 1), -12); midi[0]([0xb0, 46, 127]); assert.equal(val(d, 58), 112);
  assert.equal(PANEL_CC.size, 47);
  same(S.fromSyx([Uint8Array.from(S.toSyx(d))]), d);
});

test('Multi mode: the page follows it, each part has its sound, stores ask for the other mode', async () => {
  const { sim, api, send, toasts, sent } = demo({ multi: true });
  let d = await S.fetch(api); assert.equal(S.target.value(), 1); assert.match(toasts[0], /Multi mode/); same(d, sim.state.parts[0]);
  S.target.set('3'); d = await S.fetch(api); same(d, sim.state.parts[2]);
  send(S.sendParam(param(S, 'p71'), 5, d)); assert.equal(val(sim.state.parts[2], 71), 5); assert.equal(sent.at(-1)[5], 2);
  d = demoSound(4, 4); send(S.sendAll.build(d)); same(sim.state.parts[2].slice(26), d.slice(26));
  send(S.slots.store(1, 1, api.ctx, d)); assert.equal(await S.slots.stored(api, 1, 1, d), false); assert.match(toasts.at(-1), /Single mode only/);
  await S.actions[1].run(api); assert.equal(sim.state.multi, false); assert.equal(S.target.value(), 0); same(api.data, sim.state.edit);
  await assert.rejects(U.fetch(api), /Single mode/); await assert.rejects(U.slots.fetch(api, 0, 1), /Single mode/);
  await U.actions[1].run(api); assert.equal(sim.state.multi, true); same(api.data, sim.state.current);
});

test('multis: live edits, a part\'s new sound, stores', async () => {
  const { sim, api, send, sent } = demo({ multi: true });
  let d = await U.fetch(api); same(d, sim.state.current);
  const p = param(U, P.partKey(1, 3)); writeParam(d, p, 50); send(U.sendParam(p, 50, d, api.ctx)); same(sim.state.current, d); same(sim.state.parts[1], sim.state.sound(readParam(d, param(U, P.partKey(1, 2))), 49), 'and it is loaded');
  const c = param(U, P.partKey(1, 1)); writeParam(d, c, 1); send(U.sendParam(c, 1, d, api.ctx));
  const n = sent.length; writeParam(d, p, 51); send(U.sendParam(p, 51, d, api.ctx)); assert.equal(sent.length, n + 1, 'another part hears that channel: the number only');
  d = await U.slots.fetch(api, 0, 40); assert.equal(sim.state.m, 40); same(sim.state.current, d);
  U.setName(d, 'Mine'); writeParam(d, param(U, P.partKey(3, 13)), -64); send(U.slots.store(0, 41, api.ctx, d)); same(sim.state.stored(41), d); assert.equal(await U.slots.stored(api, 0, 41, d), true);
  const before = Uint8Array.from(sim.state.stored(40)); send(U.sendAll.build(d, api.ctx)); same(sim.state.current.slice(26), d.slice(26)); same(sim.state.stored(40), before, 'nothing is stored');
  const names = { names: { sound: new Map([['2:49', 'Known']]) } }; writeParam(d, param(U, P.partKey(1, 2)), 2);
  assert.equal(p.dynamic(d, names).options[49][1], '050 Known');
});

test('settings: read one by one; the voice trims and what the unit does not take are never sent as a whole', async () => {
  const { sim, api, send } = demo();
  X.putWord(sim.state.global, 2 * 27, -300); const d = await G.fetch(api); same(d, sim.state.global);
  send(G.sendParam(param(G, 'g5'), -7, d)); assert.equal(X.wordAt(sim.state.global, 10), -7);
  const all = G.sendAll.build(d); assert.equal(all.length, 69 - 4 - 32); assert.ok(!all.some((m) => X.parse(Uint8Array.from(m)).p === 27));
  assert.match(def.skipOnSend(Uint8Array.from(X.M.global(27, 5))), /belongs/); assert.equal(def.skipOnSend(Uint8Array.from(X.M.global(5, 5))), null);
  same(G.fromSyx(G.toSyx(d).map((m) => Uint8Array.from(m))), d);
});

test('dumps: every sound gets its place, a dump without one stores nothing, stores are read back', () => {
  const sim = def.simulate(); assert.equal(def.fullDump.length, 69 + 2048 + 128); assert.ok(def.fullDump.every((s) => s.entry));
  const step = def.fullDump.find((s) => s.label === 'Sound 03.006'); const got = sim.handle(Uint8Array.from(step.bytes())).map((m) => Uint8Array.from(m));
  assert.ok(step.accept(got[0])); same(got[0].slice(32, 35), [0, 0, 0]);
  const other = def.fullDump[0]; const results = [{ step, messages: got }, { step: other, messages: sim.handle(Uint8Array.from(other.bytes())).map((m) => Uint8Array.from(m)) }];
  same(def.rewriteOnSend(got[0])[0].slice(32, 35), [0, 0, 1]);
  def.afterFullDump({ results });
  const raw = results[0].messages[0]; same(raw.slice(32, 35), [4, 5, 0]);
  const items = def.libraryItems([raw, Uint8Array.from(X.M.multi(3, demoMulti(3))), ...results[1].messages, Uint8Array.from(X.M.global(6, 9))]);
  same(items.map((i) => i.label), ['Sound 03.006', 'Multi A004', 'Global settings']); assert.equal(items[2].msgs.length, 2); assert.equal(X.wordAt(items[2].data, 12), 9);
  assert.ok(def.recognise(raw) && /^M sound 03\.006/.test(def.describe(raw)));
  const [a, q] = def.rewriteOnSend(raw); same(a, raw); same(q, X.M.soundReq(4, 5)); const w = def.awaitOnSend(q);
  const answer = sim.handle(Uint8Array.from(q))[0]; assert.ok(w.answer(Uint8Array.from(answer)) && w.ok(Uint8Array.from(answer))); assert.equal(w.ok(Uint8Array.from(X.M.sound(0, 0, X.initSound()))), false);
  assert.ok(def.rewriteOnSend(Uint8Array.from(X.M.multi(null, demoMulti(1)))).every((m) => m[4] === 0x7b || m[0] !== 0xf0), 'not over the multi selected');
  assert.match(def.sendQuestion([raw]).text, /Single mode/); assert.equal(def.sendQuestion(results[1].messages), null);
});

test('wavetable files: 44 bytes, then 64 waves of 256 samples', () => {
  const hook = wavetableHook(def); const { table } = fitTable(sineTable(2048, 'Sine'), hook);
  const wav = hook.files[0].write(table); assert.equal(wav.length, 44 + 2 * 64 * 256); assert.equal(String.fromCharCode(...wav.slice(36, 40)), 'data');
  const [back] = hook.files[0].read(wav.buffer, 'wtslot03.wav'); assert.equal(back.name, 'wtslot03'); back.frames.forEach((f, n) => assert.ok(f.every((v, i) => v === table.frames[n][i] || v + table.frames[n][i] === 0)));
  const raw = hook.files[1].write(table); assert.equal(raw.length, 16384); assert.equal(raw[0], 128); assert.ok(Math.abs(hook.files[1].read(raw, 'x')[0].frames[5][64] - table.frames[5][64]) < 0.01);
  assert.throws(() => hook.files[0].read(wav.slice(0, 1000)), /too short/); assert.equal(hook.slots.length, 0);
});

test('Microwave 1 sounds: there value by value, and back', () => {
  const b = W1.initSound(); for (const [i, v] of [[0, 48], [1, 40], [23, 33], [24, 20], [5, 6], [117, 7], [118, 100], [48, 64], [62, 90], [136, 3]]) b[i] = v;
  b.set([...'Micro sound     '].map((c) => c.charCodeAt(0)), 148);
  const clean = W1.cleanSound(b); const { data, report } = T.soundFromCommon(mw.soundToCommon(clean));
  assert.equal(nameOf(data), 'Micro sound'); same([0, 1, 30, 43, 31, 6, 141, 142, 57, 72, 174].map((i) => val(data, i)), [1, 5, 105, 105, 20, 24, 25, 36, 64, 26, 3]); assert.equal(report.dropped.length, 0);
  const back = T.soundToMicrowave1(data); same(back.data, clean); assert.equal(back.lost.length, 0);
  const again = mw.soundFromCommon(T.soundToCommon(data)); same(again.data, clean, 'exact: the Microwave takes it from the M\'s own conversion');
  const d = X.initSound(); X.putWord(d, X.soundAt(70), 1); X.putWord(d, X.soundAt(30), 90); assert.ok(T.soundToMicrowave1(d).lost.length >= 2);
  assert.ok(!T.soundToCommon(d).extra.microwave1);
});

test('translator: exact with itself, near through the shared model', () => {
  for (let n = 0; n < 4; n++) {
    const d = demoSound(0, n); const c = T.soundToCommon(d); same(T.soundFromCommon(c).data, d);
    const near = T.soundFromCommon({ ...c, extra: undefined }).data;
    for (const i of [0, 1, 3, 69, 71, 94, 95, 96, 97, 109, 110, 111, 161, 201]) assert.ok(Math.abs(val(near, i) - val(d, i)) <= 1, `${n}: value ${i} ${val(near, i)} not ${val(d, i)}`);
    if (val(d, 200) !== 2) same([val(near, 30), val(near, 43)], [val(d, 30), val(d, 43)]);
  }
  const { data, report } = T.soundFromCommon({ model: 1, kind: 'patch', voice: { mode: 'mono', bendUp: 24, bendDown: 24 }, osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'pulse', pulseWidth: 0.5, coarse: -12, sync: true }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.25 } });
  same([200, 206, 210, 201, 3, 28, 70, 27, 12, 13, 69, 71, 14].map((i) => val(data, i)), [2, 3, 0, 1, 24, 1, 1, 2, 64, 32, 127, 0, -1]);
  assert.ok(!report.dropped.some((t) => /sync|pulse/.test(t)), report.dropped.join());
  const c = T.soundToCommon(data); assert.equal(c.osc[0].wave, 'supersaw'); assert.equal(c.osc[1].wave, 'pulse'); assert.equal(c.filter.type, 'hpf'); assert.equal(c.voice.mode, 'mono');
  const own = T.soundFromCommon({ osc: [{ wave: 'rom:3V Harp', control1: 1 }, { wave: 'rom:Saw Sync1' }] }).data; same([val(own, 30), val(own, 31), val(own, 43)], [91, 63, 32]);
  const m = demoMulti(3); const k = T.multiToCommon(m); same(T.multiFromCommon(k).data, m); assert.equal(k.parts.length, 4);
  const near = T.multiFromCommon({ ...k, extra: undefined }).data; same([1, 12, 13].map((w) => X.wordAt(near, X.partAt(1, w))), [1, 12, 13].map((w) => X.wordAt(m, X.partAt(1, w))));
});
