// Lexicon 300 and 300L (js/devices/defs/lexicon-300-common.js): layout, texts, messages, stores and translator, against the simulator. The
// unit's own software runs in lexicon-300-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def300, { _test as T300 } from '../js/devices/defs/lexicon-m300.js';
import def300L, { _test as T300L } from '../js/devices/defs/lexicon-300l.js';
import * as F from '../js/devices/defs/lexicon-300-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), same = (a, b, t = 'bytes') => { const x = [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} not ${b[i]}`])); assert.equal(a.length, b.length, t); assert.equal(x.join(', '), '', `${t}: ${x.slice(0, 8).join(', ')}`); }, U8 = (m) => Uint8Array.from(m);
const BOTH = [['300', def300, T300], ['300L', def300L, T300L]], both = (name, f) => { for (const x of BOTH) test(`${x[0]}: ${name}`, () => f(...x)); };
function open(def, T) {
  const sim = def.simulate(), toasts = [], ctx = { channel: 0, data: {} }, sent = [], send = (m) => { sent.push(m); return sim.handle(U8(m)) ?? []; }; T.unit.undo = [];
  const g = { ctx, demo: true, connected: true, channel: 0, data: {}, emit() {}, setSlotName() {}, setObjectData(k, d) { g.data[k] = d; }, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { g, st: sim.state, toasts, ctx, send, sent, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send) } };
}
const P = (o, k) => o.params.find((p) => p.key === k), O = (def, k) => def.objects.find((o) => o.key === k), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
const set = (def, u, o, d, key, v) => { const p = P(o, key); writeParam(d, p, v); for (const m of list(p.send ? p.send(readParam(d, p), u.ctx, d) : o.sendParam(p, readParam(d, p), d, u.ctx))) { assert.equal(def.neverSend(U8(m)), ''); u.send(m); } };
/** Another legal value of a parameter. */
const other = (p, d) => { const w = shown(p, d), v = readParam(d, p); return w.options ? w.options.map(([x]) => x).filter((x) => x !== v).at(-1) : v === w.max ? w.min : w.max; };

both('every setting of every algorithm reaches the unit, for effects A and B', async (_n, def, T) => {
  for (const id of F.ALGOS.map((a) => a.id)) for (const at of id > 4 ? ['A', 'B'] : ['A']) {
    const u = open(def, T), o = O(def, `effect${at}`), s = F.startSetup(T.m, id > 4 ? 1 : 0, 'S'), d = F.startEffect(T.m, id, 'TEST'); u.api.send(O(def, 'setup').sendAll.build(s, u.ctx)); u.api.send(o.sendAll.build(d, u.ctx)); same(await T.askLive(u.api, at), d, `${id} ${at}`);
    for (const p of o.params.filter((x) => x.key.startsWith(`a${id}n`))) { assert.equal(shown(p, d).hidden, false); const v = other(p, d); if (v !== undefined) set(def, u, o, d, p.key, v); }
    set(def, u, o, d, 'src1', 5); set(def, u, o, d, 'dst1', F.ALGOS[id].settings[0].n); set(def, u, o, d, 'scl1', -80); set(def, u, o, d, 'thr1', 20); assert.equal(readParam(d, P(o, 'scl1')), -80);
    same(await T.askLive(u.api, at), d, `settings ${id} ${at}`);
  }
});
both('another algorithm starts anew, keeps the name and hides the others', (_n, def, T) => {
  const u = open(def, T), o = O(def, 'effectA'), d = F.startEffect(T.m, 0, 'MY HALL'); set(def, u, o, d, 'algorithm', 2);
  assert.deepEqual([F.nameOf(d), d[13], shown(P(o, 'a0n0'), d).hidden, shown(P(o, 'dst0'), d).hidden], ['MY HALL', 2, true, true]); assert.ok(shown(P(o, 'algorithm'), d).options[2][1].endsWith('(single)'));
});
both('the setup: configurations, levels, LFO, patches and effect choices', async (_n, def, T) => {
  const u = open(def, T), o = O(def, 'setup'), d = F.startSetup(T.m, 0, 'SETUP');
  for (const c of [1, 2, 0]) {
    set(def, u, o, d, 'config', c); assert.equal(F.configOf(d), c); for (const l of F.LEVELS[c]) { const p = P(o, `c${c}n${l.n}`); assert.equal(shown(p, d).hidden, false); set(def, u, o, d, p.key, other(p, d)); }
    for (const [k, v] of [['lfoShape', 2], ['lfoRate', 100], ['meterL', 1], ['meterR', 2], ['knob', 7], ['src0', 3], ['dst0', 4], ['scl0', 50], ['thr0', 9]]) set(def, u, o, d, k, v);
    const legal = shown(P(o, 'effA'), d).options.map(([n]) => n); assert.ok(legal.filter((n) => n < T.m.effects).every((n) => (T.m.algs[n] > 4) === c > 0)); set(def, u, o, d, 'effA', legal[1]); if (c) set(def, u, o, d, 'effB', legal[2]);
    same(await T.askLive(u.api, 'setup'), d, `configuration ${c}`); assert.equal(shown(P(o, 'effB'), d).hidden, !c);
  }
});
both('registers: a store is checked and can be put back, with the memory protection switched off first', async (_n, def, T) => {
  const u = open(def, T); u.st.words[25] = 0;
  for (const [key, what, d] of [['effectA', 'effects', F.startEffect(T.m, 4, 'KEEP')], ['setup', 'setups', F.startSetup(T.m, 1, 'KEEP')]]) {
    const o = O(def, key), was = u.st[what][6].slice(), msgs = o.slots.store(0, 6, u.ctx, d); assert.match(o.slots.storeQuestion(0, 6, u.ctx, d), /user (effect|setup) 7/); assert.match(def.sendQuestion(msgs.map(U8)).text, /1 user/);
    await def.beforeWrite(u.api, msgs.map(U8)); assert.equal(u.st.words[25], 1); u.api.send(msgs); same(u.st[what][6], d); assert.equal(await o.slots.stored(u.api, 0, 6, d), true); assert.deepEqual(await def.afterSend(u.api, msgs.map(U8)), { lost: [], unread: [] });
    assert.equal(await T.putBack.run(u.api), true); same(u.st[what][6], was); u.st.words[25] = 0; u.api.send(msgs); assert.equal((await def.afterSend(u.api, msgs.map(U8))).lost.length, 1);
  }
});
both('Edit in the lists: what suits the configuration plays, the rest is only read', async (name, def, T) => {
  const u = open(def, T), A = O(def, 'effectA'), S = O(def, 'setup'); u.api.send(S.sendAll.build(F.startSetup(T.m, 0, 'S'), u.ctx)); await assert.rejects(O(def, 'effectB').fetch(u.api), /no effect B/);
  const hall = await A.slots.fetch(u.api, 0, 0); assert.equal(hall[13], 0); same(await T.askLive(u.api, 'A'), hall); const seven = await A.slots.fetch(u.api, 0, 7); assert.equal(seven[13], 7); assert.match(u.toasts.at(-1), /dual or cascade/); same(await T.askLive(u.api, 'A'), hall);
  const s = await S.slots.fetch(u.api, 0, 1); same(await T.askLive(u.api, 'setup'), s); assert.ok(u.g.data.effectA && u.g.data.effectB); await assert.rejects(S.slots.fetch(u.api, 0, 40), /empty/);
  if (name === '300L') { await assert.rejects(S.slots.fetch(u.api, 1, 140), /LARC/); const n = T.m.algs.findIndex((a, i) => i > 127 && a > 4); assert.equal(F.nameOf(await A.slots.fetch(u.api, 1, n)), T.m.effectNames[n]); }
  { const d = F.startEffect(T.m, 4, 'PITCH'), up = P(A, 'a4n13'); writeParam(d, up, 30); assert.equal(F.word(d, F.settingAt(12)), name === '300' ? 298 : 192); writeParam(d, P(A, 'a4n14'), 8); assert.equal(readParam(d, up), name === '300' ? 28 : 30); } // the 300 holds interval, fine and glide as one value
  const names = []; await A.slots.scanBank(u.api, 1, (i, x) => { names[i] = x; }); assert.deepEqual(names, T.m.effectNames);
});
both('program map, event list and settings', async (_n, def, T) => {
  const u = open(def, T), M = O(def, 'map'), E = O(def, 'events'), G = O(def, 'settings'), m = await M.fetch(u.api); set(def, u, M, m, 'pc3', 1 << 8 | 7); set(def, u, M, m, 'pc4', 2 << 8 | 3); same(await M.fetch(u.api), m); assert.equal(readParam(m, P(M, 'pc3')), 263);
  const e = E.init(); e.set([1, 2, 33, 14, 3, 21]); e.set([0, 0, 9, 0, 6, 1], 6); const msgs = E.sendAll.build(e, u.ctx); assert.equal(msgs.length, 1); u.api.send(msgs); same((await E.fetch(u.api)).slice(0, 12), [1, 2, 33, 14, 3, 21, 0, 0, 0, 0, 0, 0]); same(E.fromSyx([U8(msgs[0])]).slice(0, 6), e.slice(0, 6));
  const s = await G.fetch(u.api); set(def, u, G, s, 's44', 150); set(def, u, G, s, 's11', 2); same(await G.fetch(u.api), s); assert.equal(G.sendParam(P(G, 's43'), 1, s, u.ctx), null); assert.ok(P(G, 's8').readOnly); for (const x of G.sendAll.build(s, u.ctx)) assert.equal(def.neverSend(U8(x)), '');
});
both('values that arrive from the panel go into the pages', (_n, def, T) => {
  const A = O(def, 'effectA'), B = O(def, 'effectB'), S = O(def, 'setup'), d = F.startEffect(T.m, 5, 'X'), s = F.startSetup(T.m, 1, 'X'), v = (t, n, x) => U8(F.valueMessage(t, n, x, 0));
  assert.equal(F.word(A.receive(v(3, 2, 9), d), F.settingAt(2)), 9); assert.equal(A.receive(v(4, 2, 9), d), null); assert.equal(F.word(B.receive(v(4, 2, 9), d), F.settingAt(2)), 9); assert.equal(A.receive(v(5, 6, 3), d)[F.patchAt(d, 1) + 1], 3);
  assert.equal(S.receive(v(2, 19, 77), s)[17], 77); assert.equal(F.scaleOf(S.receive(v(2, 27, 2500), s), 1), 2500); assert.equal(S.receive(v(3, 19, 77), s), null);
});
both('dangerous, damaged and factory messages are never sent; other units are not recognised', (_n, def, T) => {
  const d = F.startEffect(T.m, 0, 'X'), good = F.storeMessage(d, 3, 0), bad = good.slice(), mark = good.slice(); bad[30] ^= 1; mark[mark.length - 5] ^= 1;
  for (const m of [bad, mark, good.slice(0, 80), [0xf0, 6, 3, 0x60, 0, 0, 0xf7], F.valueMessage(0, 43, 1, 0)]) assert.ok(def.neverSend(U8(m)), String(m.slice(3, 7)));
  for (const m of [good, F.liveMessage('A', d, 0), F.valueMessage(3, 1, 5, 0), F.mapMessage(3, 0, 5, 0), F.askLive('A', 0)]) assert.equal(def.neverSend(U8(m)), '');
  for (const h of [[0xf0, 6, 1], [0xf0, 6, 2], [0xf0, 7, 3]]) { const m = good.slice(); h.forEach((v, i) => { m[i] = v; }); assert.equal(def.recognise(U8(m)), false); } same(def.rewriteOnSend(U8(F.storeMessage(d, 3, 5)), { channel: 0 })[0], good);
  assert.match(def.skipOnSend(U8(F.askLive('A', 0))), /request/);
});
both('files, the complete dump and Find the channel', async (_n, def, T) => {
  const u = open(def, T), plan = await T.dumpSpec(u.g).plan(); assert.equal(plan.length, 16); const bytes = []; for (const s of plan) bytes.push(...(await s.read() ?? [])); const msgs = []; let at = 0; bytes.forEach((x, i) => { if (x === 0xf7) { msgs.push(U8(bytes.slice(at, i + 1))); at = i + 1; } });
  const items = def.libraryItems(msgs); assert.equal(items.length, 105); assert.deepEqual(items.slice(-2).map((x) => x.key), ['map', 'settings']); assert.ok(items.every((x) => x.object && x.data)); for (const m of msgs) { assert.ok(def.recognise(m)); assert.equal(def.neverSend(m), ''); }
  u.st.ch = 4; await T.findChannel.run(u.api); assert.equal(u.g.channel, 4);
});
both('translator: exact for its own effects, useful for others', (name, def, T) => {
  const A = O(def, 'effectA'), make = (effects) => A.fromCommon({ name: 'Echo é 1', effects }).data, text = (d, t) => { const s = F.algo(d).settings.find((x) => x.label === t); return F.textOf(s, F.word(d, F.settingAt(s.n)), d); };
  for (const { id } of F.ALGOS) { const d = F.startEffect(T.m, id, 'SAME'); same(A.fromCommon(A.toCommon(d)).data, d); same(A.fromSyx([U8(A.toSyx(d, { channel: 0 }))]), d); }
  assert.deepEqual([{ reverb: { type: 'Hall' } }, { reverb: { type: 'Plate' } }, { reverb: { type: 'Ambience' } }, { delay: { ms: 400 } }, { chorus: { depth: 0.5 } }, { harmonizer: { semitones: -5 } }, { compressor: {} }, { eq: { low: 0.5 } }, {}].map((e) => make(e)[13]), [0, 2, 1, 5, 5, 4, 8, 3, 0]);
  const hall = make({ reverb: { type: 'Hall', seconds: 2.4 } }); assert.ok(Math.abs(parseFloat(text(hall, 'Reverb time')) - 2.4) < 0.25, text(hall, 'Reverb time')); assert.equal(A.toCommon(make({ delay: { ms: 400 } })).effects.delay.ms, 400); assert.equal(A.toCommon(make({ harmonizer: { semitones: -5 } })).effects.harmonizer.semitones, -5);
  const o = BOTH.find((x) => x[0] !== name)[2], c = F.startEffect(o.m, 0, 'MOVE'); F.setScale(c, 0, F.scaleFrom(o.m, 60)); assert.equal(F.percentOf(T.m, F.scaleOf(A.fromCommon(o.toCommon(c)).data, 0)), 60);
});
