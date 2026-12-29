// Korg N1, N1R, N5 and N5EX: messages, records, the demo unit, pages, files. Built from Korg's documents; no unit and no program of it was used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import n5 from '../js/devices/defs/korg-n5.js';
import n5ex from '../js/devices/defs/korg-n5ex.js';
import n1 from '../js/devices/defs/korg-n1.js';
import n1r from '../js/devices/defs/korg-n1r.js';
import ns5r from '../js/devices/defs/korg-ns5r.js';
import * as X from '../js/devices/defs/korg-n5-codec.js';
import * as P from '../js/devices/defs/korg-n5-params.js';
import * as I from '../js/devices/defs/korg-n5-init.js';
import { soundsOf, drumsOf } from '../js/devices/defs/korg-n5-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { M, FN, MODE, SIZE, PERF } = X;
const ALL = [n5, n5ex, n1, n1r];
const KINDS = ['program', 'combi', 'kit', 'effect', 'performance', 'global'];
const obj = (def, k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 6)}`); };
const ctx = { deviceId: 0, channel: 0, names: {} };

function demo(def = n5) {
  Object.assign(def._unit, { mode: null, upper: null, holds: null, bank: [0, 0], at: { program: [80, 0, 0], combi: [88, 0, 0], kit: [62, 0, 72] }, api: null, said: -1e9 });
  const sim = def.simulate(); const back = []; const sent = [];
  const one = (raw) => { sent.push(X.parse(raw)); def.gapAfter(Uint8Array.from(raw)); const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const send = (o) => list(o).forEach(one);
  const objectData = {}; const loadedKeys = new Set();
  const g = { ctx, objectData, loadedKeys, setObjectData: (k, d) => { objectData[k] = d; }, client: { request: async (q, { match }) => { const r = one(q).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('no answer'); return Uint8Array.from(r); } } };
  return { def, sim, st: sim.state, back, sent, send, api: { g, ctx, send, setData: () => {} } };
}
const DATA = { program: (s) => s.program, combi: (s) => s.combi, kit: (s) => s.kit, effect: (s) => s.performance.slice(PERF.effect), performance: (s) => s.performance, global: (s) => s.global };
function valuesOf(p, d, all) {
  const v = { ...p, ...p.dynamic?.(d, ctx) };
  if (v.hidden || v.readOnly || p.name) return null;
  if (v.options) { const o = v.options.map(([x]) => x); return all ? o : [o[0], o.at(-1)]; }
  const { min, max } = paramRange(v);
  return all && max - min < 600 ? P.list(max - min + 1, (i) => min + i) : [min, max];
}
/** Every value goes out as a change that the demo unit takes; its record is compared after each parameter. */
async function sweep(def, kind, { all = true, set, only = () => true } = {}) {
  const { st, api, send, back } = demo(def);
  const o = obj(def, kind);
  const d = Uint8Array.from(await (kind === 'combi' ? o.slots.fetch(api, P.bankAt('CmbU'), 0) : kind === 'kit' ? o.slots.fetch(api, 0, 0) : o.fetch(api)));
  if (set) { set(d); send(o.sendAll.build(d, ctx)); }
  let params = 0; let n = 0;
  for (const p of o.params.filter(only)) {
    const values = valuesOf(p, d, all);
    if (!values) continue;
    params++;
    for (const v of values) { if (!writeShown(d, p, v, ctx)) continue; assert.equal(readParam(d, p), v, `${p.key} takes ${v}`); send(o.sendParam(p, v, d, ctx)); n++; same(DATA[kind](st), d, `${kind} ${p.key} = ${v}`); }
  }
  assert.deepEqual(back.filter((r) => r.fn === FN.reply && r.code), [], 'nothing refused');
  assert.ok(n >= params, `${n} values`);
  return params;
}

test('identity: each of the four, and not the NS5R', () => {
  for (const def of ALL) {
    const [id] = def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7]);
    assert.deepEqual(ALL.map((x) => x.identity(id)), ALL.map((x) => x === def));
    assert.equal(ns5r.identity(id), false);
  }
  const q = M.request(0, FN.program);
  assert.ok(n5.recognise(q) && !ns5r.recognise(q) && n5.isRequest(q) && !n5.isRequest(M.dump(0, FN.program, I.initProgram())));
  assert.deepEqual([[0, 0], [1, 1]].map(([a, b]) => [soundsOf(a).length, drumsOf(b).length]), [[528, 286], [563, 304]]);
});

test('dumps: packed with a check sum; a wrong one is refused', () => {
  for (const k of KINDS) {
    const o = obj(n1, k); const d = o.init(); assert.equal(d.length, SIZE[k], k);
    const raw = o.toSyx(d, ctx); same(o.fromSyx([raw]), d, k);
    const bad = Uint8Array.from(raw); bad[8] ^= 1; assert.equal(X.dataOf(X.parse(bad), FN[k]), null);
    assert.equal(n1.simulate().handle(bad)[0][5], X.REPLY.sum);
  }
});

test('every bit of the records has a parameter, each key once', () => {
  // the second byte of a bank is set with the first
  const partners = { combi: P.list(P.TIMBRES, (t) => P.timbreAt(t) + 1), performance: P.list(PERF.parts, (n) => P.partAt(n) + 1) };
  for (const def of ALL) for (const o of def.objects) {
    const seen = new Uint8Array(o.size);
    for (const p of o.params) for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] |= p.bits ? (2 ** p.bits - 1) << (p.shift || 0) : 255;
    assert.deepEqual(Array.from(seen).flatMap((x, i) => (x === 255 ? [] : [i])), partners[o.key] ?? [], `${def.unitName} ${o.key}`);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
});

test('every value goes out as a change', async () => {
  for (const def of [n5, n1r]) {
    await sweep(def, 'program', { set: (d) => { d[10] = 1; }, only: (p) => p.key !== 'mode' });
    await sweep(def, 'program', { only: (p) => p.key === 'mode' });
    await sweep(def, 'combi', { all: def === n5 });
    await sweep(def, 'global', { all: false });
    await sweep(def, 'performance', { all: false, only: (p) => !p.sound && p.section !== 'effect' });
    await sweep(def, 'performance', { only: (p) => (p.part === 0 && !p.sound) || ['common', 'arp'].includes(p.section) });
    await sweep(def, 'performance', { all: false, only: (p) => p.sound });
  }
  await sweep(n5, 'kit', { all: false });
});

test('every effect type: each of its values', async () => {
  for (const def of [n5, n1]) {
    const { st, api, send } = demo(def);
    const o = obj(def, 'effect'); const d = Uint8Array.from(await o.fetch(api));
    let n = 0;
    for (const e of [1, 2]) for (let t = 0; t < P.EFFECT_TYPES.length; t++) {
      const type = o.params.find((p) => p.key === `fx${e}type`);
      writeShown(d, o.params.find((p) => p.key === `fx${3 - e}type`), 0, ctx); writeShown(d, type, t, ctx); send(o.sendParam(type, t, d, ctx));
      for (const p of o.params.filter((x) => x.key.startsWith(`fx${e}`) && x !== type)) for (const v of valuesOf(p, d, def === n1) ?? []) { if (!writeShown(d, p, v, ctx)) continue; send(o.sendParam(p, v, d, ctx)); n++; same(DATA.effect(st), d, `type ${t} ${p.key} ${v}`); }
    }
    assert.ok(n > (def === n1 ? 30000 : 800), `${n}`);
  }
});

test('what differs between the four', () => {
  const p = (def, k, key) => obj(def, k).params.find((x) => x.key === key || x.label === key);
  const waves = (def) => valuesOf(p(def, 'program', 'o1p0'), I.initProgram(), true).length;
  assert.deepEqual(ALL.map(waves), [528, 563, 563, 563]);
  assert.deepEqual(ALL.map((def) => paramRange(p(def, 'performance', 'split'))).map((r) => [r.min, r.max]), [[36, 96], [36, 96], [21, 108], [21, 108]]);
  assert.deepEqual(ALL.map((def) => !!p(def, 'performance', 'wheel')), [true, true, true, false]);
  assert.deepEqual(ALL.map((def) => !!p(def, 'global', 'ARPG OUT')), [false, false, false, true]);
});

test('the first change goes to the edit mode with the whole record, later ones alone', async () => {
  const { api, st, sent, send } = demo();
  const o = obj(n5, 'program'); const p = o.params.find((x) => x.key === 'o1p3'); const d = Uint8Array.from(await o.fetch(api));
  st.mode = MODE.performance; n5._unit.mode = MODE.performance; sent.length = 0;
  writeShown(d, p, 5, ctx); send(o.sendParam(p, 5, d, ctx));
  assert.deepEqual(sent.map((m) => m.fn), [FN.mode, FN.mode, FN.program]); same(st.program, d);
  sent.length = 0; writeShown(d, p, 6, ctx); send(o.sendParam(p, 6, d, ctx)); assert.deepEqual(sent.map((m) => m.fn), [FN.param]); same(st.program, d);
  sent.length = 0; send(obj(n5, 'combi').sendAll.build(I.initCombi(), ctx));
  assert.deepEqual(sent.map((m) => [m.fn, m.at?.[2]]), [[FN.mode, undefined], [FN.param, undefined], [FN.address, 10], [FN.address, 0], [FN.address, 1], [FN.address, 2], [FN.mode, undefined], [FN.combi, undefined]]);
  same(st.combi, I.initCombi());
});

test('a part with Rx Program Change off still takes a sound, and is off again', async () => {
  const { api, st, send } = demo();
  const o = obj(n5, 'performance'); const d = Uint8Array.from(await o.fetch(api));
  api.g.objectData.performance = d; api.g.loadedKeys.add('performance');
  d[P.partAt(1) + 5] &= ~0x40; send(o.sendAll.build(d, ctx));
  const p = o.params.find((x) => x.part === 1 && x.label === 'Program'); writeShown(d, p, 7, ctx); send(o.sendParam(p, 7, d, ctx));
  same(st.performance, d); assert.equal(st.performance[P.partAt(1) + 2], 7);
});

test('pages that read at the same time wait for each other', async () => {
  const { api, st, back } = demo(n1);
  const [p, e, m, q] = await Promise.all([obj(n1, 'program').fetch(api), obj(n1, 'effect').fetch(api), obj(n1, 'performance').fetch(api), obj(n1, 'combi').slots.fetch(api, P.bankAt('CmbU'), 4)]);
  same(p, st.program); same(e, DATA.effect(st)); assert.equal(m.length, SIZE.performance); same(q, st.combis[4]);
  assert.ok(!back.some((r) => r.fn === FN.reply && r.code));
});

test('open and store in every bank', async () => {
  const { api, st, send, back } = demo(n1r);
  for (const [k, lists] of [['program', st.programs], ['combi', st.combis], ['kit', st.kits], ['effect', st.effects], ['performance', st.performances]]) {
    const s = obj(n1r, k).slots; const own = s.banks.map(([b]) => b).find((b) => s.writable(b));
    const i = k === 'kit' ? 1 : 3;
    const d = Uint8Array.from(await s.fetch(api, own, i)); same(d, lists[i], `${k} read`);
    const at = k === 'performance' ? PERF.common : 0; d[at] = d[at] === 65 ? 66 : 65; send(s.store(own, i, ctx, d)); same(lists[i], d, `${k} stored`);
    if (s.scanBank) { const seen = []; await s.scanBank(api, own, (n, t) => { seen[n] = t; }); assert.equal(seen.length, 100); assert.equal(seen[3], X.text(d, 0, k === 'effect' ? 8 : 10)); }
  }
  const fx = obj(n1r, 'effect').slots; await obj(n1r, 'effect').fetch(api);
  send(fx.recall(0, 9, ctx)); assert.equal(st.mode, MODE.effect); same(DATA.effect(st), st.effects[109], 'effect U played');
  const e = obj(n1r, 'effect').init(); send(fx.store(0, 5, ctx, e)); same(st.effects[105], e);
  const { slots } = obj(n1r, 'program');
  for (const [b] of slots.banks) { const l = slots.names(b); const i = l ? l.findIndex((x) => x !== '-') : 0; assert.equal((await slots.fetch(api, b, i)).length, SIZE.program); }
  const kit = obj(n1r, 'kit').slots; for (let i = 0; i < kit.count(1); i++) await kit.fetch(api, 1, i);
  assert.ok(!back.some((r) => r.fn === FN.reply && r.code), 'nothing refused');
});

test('the effect page and the performance show the same effect', async () => {
  const { api, send } = demo();
  const fx = Uint8Array.from(await obj(n5, 'effect').fetch(api)); const pf = Uint8Array.from(await obj(n5, 'performance').fetch(api));
  Object.assign(api.g.objectData, { effect: fx, performance: pf }); api.g.loadedKeys.add('effect'); api.g.loadedKeys.add('performance');
  const p = obj(n5, 'effect').params.find((x) => x.key === 'fx1on'); writeShown(fx, p, 1 - readParam(fx, p), ctx); send(obj(n5, 'effect').sendParam(p, 0, fx, ctx)); same(pf.slice(PERF.effect), fx);
  const q = obj(n5, 'performance').params.find((x) => x.key === 'fx2on'); writeShown(pf, q, 1 - readParam(pf, q), ctx); send(obj(n5, 'performance').sendParam(q, 0, pf, ctx)); same(fx, pf.slice(PERF.effect));
});

test('names: a text box; the record goes with it', () => {
  demo();
  for (const k of ['program', 'combi', 'effect']) {
    const o = obj(n5, k); const d = o.init(); const before = Uint8Array.from(d);
    assert.equal(o.nameField.length, k === 'effect' ? 8 : 10); o.nameField.set(d, 'My Name'); assert.equal(o.name(d), 'My Name');
    same(X.dataOf(X.parse(o.nameField.send(d, ctx, before).at(-1)), FN[k]), d);
  }
});

test('complete dump and library', () => {
  const { sim, st, send } = demo();
  st.mode = MODE.program;
  const answers = n5.fullDump.map((s) => { const r = list(s.bytes(ctx)).map((b) => sim.handle(b)).at(-1); assert.ok(r && s.accept(r[0]), s.label); return Uint8Array.from(r[0]); });
  const items = n5.libraryItems(answers);
  assert.equal(items.length, 1 + 101 + 101 + 3 + 201 + 33 + 1);
  for (const [label, l, n] of [['Program U:007', 'programs', 7], ['Combination U:099', 'combis', 99], ['User Kit 2', 'kits', 1], ['Effect u:002', 'effects', 2], ['Effect U:002', 'effects', 102], ['Performance 4', 'performances', 3]]) {
    const it = items.find((x) => x.label === label); assert.ok(it, label); st[l][n] = new Uint8Array(st[l][n].length); send(it.msgs); same(st[l][n], it.data, label);
  }
  for (const k of KINDS) { st.mode = MODE.effect; const d = obj(n5, k).init(); const [it] = n5.libraryItems([obj(n5, k).toSyx(d, ctx)]); send(it.msgs); same(DATA[k](st), d, `${k} alone`); }
  for (const a of answers) assert.ok(n5.describe(a));
  const w = n5.awaitOnSend(M.store(0, 'program', 1)); assert.ok(w.ok(X.frame(0, FN.reply, 0, 0x41)) && !w.ok(X.frame(0, FN.reply, 2, 0x41)) && !w.answer(X.frame(0, FN.reply, 0, 0)));
});

test('Head Library: every sound back exactly; from and to the NS5R', () => {
  const { st } = demo();
  for (const [k, all] of Object.entries({ program: st.programs, combi: st.combis, kit: st.kits, effect: st.effects, performance: st.performances })) {
    const o = obj(n5, k); const other = ns5r.objects.find((x) => x.key === (k === 'performance' ? 'multi' : k));
    for (const d of all.slice(0, 40)) {
      const c = o.toCommon(d); same(o.fromCommon(c).data, d, k);
      const bare = structuredClone(c); delete bare.extra; const r = o.fromCommon(bare); assert.equal(r.data.length, SIZE[k]); assert.ok(r.report.mapped.length, k);
    }
    assert.equal(other.fromCommon(o.toCommon(o.init())).data.length, other.size);
    assert.equal(o.fromCommon(other.toCommon(other.init())).data.length, o.size);
  }
});
