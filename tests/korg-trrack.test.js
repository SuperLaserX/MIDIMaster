// Korg TR-Rack: messages, parameters, the demo unit, the library and the translators. The unit's own program:
// korg-trrack-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-trrack.js';
import * as X from '../js/devices/defs/korg-trinity-codec.js';
import * as P from '../js/devices/defs/korg-trinity-params.js';
import * as F from '../js/devices/defs/korg-trinity-fx.js';
import * as I from '../js/devices/defs/korg-trinity-init.js';
import * as T from '../js/devices/defs/korg-trinity-translate.js';
import { formatParam, readParam, writeShown, paramRange, byteLength } from '../js/core/model/memmap.js';

const { M, FN } = X;
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${off.slice(0, 12).join(', ')}`); };
const param = (k, key) => obj(k).params.find((p) => p.key === key);
const ctx = { deviceId: 0, channel: 0, names: {} };
const INIT = { program: I.initProgram, combi: I.initCombi, multi: I.initMulti, kit: I.initKit, global: I.initGlobal };

function demo() {
  Object.assign(def._unit, { mode: null, last: null, api: null, kit: 0 });
  const sim = def.simulate();
  const back = [];
  const send = (raw) => { const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const g = { ctx, client: { request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {} } };
}

test('messages: packing, forms, places', () => {
  const d = Uint8Array.from({ length: 433 }, (_, i) => (i * 37) & 255);
  same(X.unpack(X.pack(d)), d); assert.equal(X.pack(d).length, 495);
  same(M.param(0, 3, 15, 0, 90), [0xf0, 0x42, 0x30, 0x3b, 0x41, 3, 0, 15, 0, 0, 0, 90, 0xf7]);
  assert.equal(X.parse(M.param(2, 3, 2, 8, -115)).value, -115); assert.equal(X.parse(M.param(2, 3, 2, 9, 1200)).value, 1200);
  const m = X.parse(M.programs(5, 2, 17, d)); assert.deepEqual([m.ch, m.kind, m.bank, m.n], [5, 2, 2, 17]); same(m.data, d);
  assert.equal(X.slotName(3, 7), 'D007'); assert.equal(X.parse([0xf0, 0x42, 0x30, 0x50, 0x12, 0xf7]), null);
});

test('every byte has a parameter; what no page of the unit shows is kept', () => {
  for (const [kind, init] of Object.entries(INIT)) {
    const { params, size } = obj(kind);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, kind);
    const covered = new Uint8Array(size);
    for (const p of params) if (!p.fx && !p.fxHead) for (let i = 0; i < byteLength(p); i++) covered[p.offset + i] = 1;
    // the effect slots move: their bytes belong to the parameters of the cards
    const slots = kind === 'program' ? [[P.PROGRAM_FX, 4 * F.SLOT], [P.PROGRAM_MASTER, 40]] : kind === 'combi' || kind === 'multi' ? [[P.LAYOUT[kind].at + P.POOL, 8 * F.SLOT], [P.LAYOUT[kind].at + P.SHARED_MASTER, 40]] : [];
    for (const [at, n] of slots) covered.fill(1, at, at + n);
    // the multi's 84 bytes before and its sequencer data after: the TR-Rack has no page for them
    const kept = kind === 'multi' ? (i) => i < 84 || i >= 84 + 540 : () => false;
    const open = Array.from(covered).flatMap((v, i) => (v || kept(i) ? [] : [i]));
    assert.deepEqual(open, [], `${kind}: bytes without a parameter`);
    assert.equal(init().length, size);
  }
});

test('every value has a text, and the starting data is inside the ranges', () => {
  for (const [kind, init] of Object.entries(INIT)) {
    const d = init();
    for (const p of obj(kind).params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (q.hidden || p.hidden) continue;
      const { min, max } = paramRange(q);
      const v = readParam(d, p);
      assert.ok(v >= min && v <= max, `${kind} ${p.key} ${v} in ${min}..${max}`);
      for (const x of q.options ? q.options.map(([o]) => o) : [min, max, Math.round((min + max) / 2)]) { const t = formatParam(q, x); assert.ok(t && !/undefined|NaN/.test(t), `${kind} ${p.key} ${x}: ${t}`); }
    }
  }
});

test('all effects: every parameter has a name, a range and texts', () => {
  let n = 0;
  for (const effects of Object.values({ a: F.INSERTS[1], b: F.INSERTS[2], c: F.INSERTS[3], d: F.MASTERS[0], e: F.MASTERS[1] })) for (const e of effects) {
    const d = new Uint8Array(22);
    F.loadDefaults(d, 0, e);
    const at = (name) => { const r = e[1].find((x) => x[0] === name); return r ? F.readRow(d, 0, r) : 0; };
    const names = new Set();
    for (const row of e[1]) {
      const v = F.rowView(e, row, at);
      if (v.hidden) continue;
      n++;
      assert.ok(v.label && !names.has(v.label), `${e[0]}: ${v.label} twice`); names.add(v.label);
      const x = F.readRow(d, 0, row);
      assert.ok(x >= v.min && x <= v.max, `${e[0]} ${v.label}: ${x}`);
      for (const y of [v.min, x, v.max]) assert.ok(v.options ? v.options.some(([o]) => o === y) : v.format(y), `${e[0]} ${v.label} ${y}`);
    }
  }
  assert.ok(n > 1600, String(n));
});

test('values as the unit shows them', () => {
  assert.equal(P.tuneText(-50), '-50 [427.47 Hz]'); assert.equal(P.tuneText(0), '+00 [440.00 Hz]');
  assert.equal(P.pitchText(-115), '-12.00'); assert.equal(P.pitchText(60), '+1.00'); assert.equal(P.pitchText(7), '+0.07');
  assert.deepEqual([0, 25, 26, 40, 41, 56, 57, 96, 97].map(P.delayText), ['0 ms', '50 ms', '60 ms', '200 ms', '250 ms', '1000 ms', '1100 ms', '5000 ms', 'KEY OFF']);
  assert.deepEqual([-1, 0, 64, 127, 128].map(F.panText), ['OFF', 'L000', 'C064', 'R127', 'PROG']);
});

test('only what plays is shown: oscillator 2, the fourth insert, the effect\'s own parameters', () => {
  const d = I.initProgram();
  const shown = (section) => obj('program').params.filter((p) => p.section === section && !p.hidden && !p.dynamic?.(d, ctx)?.hidden);
  assert.equal(shown('osc2').length, 0); assert.equal(shown('inserts').length, 3, 'three sizes');
  d[17] |= 1; assert.ok(shown('osc2').length > 30);
  writeShown(d, param('program', 'c0'), 2, ctx);
  assert.equal(shown('osc2').length, 0); assert.equal(shown('inserts').length, 4);
  assert.equal(param('program', 'o1ms0').dynamic(d).label, 'Drum Kit');
  writeShown(d, param('program', 'i1size'), 3, ctx); assert.equal(readParam(d, param('program', 'i1size')), 3);
  assert.deepEqual(param('program', 'i2size').dynamic(d).options.map(([v]) => v), [0], 'all four units are taken');
});

test('insert slots of a combination: sizes that fit, shared slots, their owners', () => {
  const d = I.initCombi();
  const size = (t, v) => writeShown(d, param('combi', `t${t}inserts`), v, ctx);
  size(0, 3); size(1, 2); size(3, 5);
  assert.deepEqual([0, 3, 4, 6].map((n) => F.slotOwner(d, (t) => P.partAt(P.LAYOUT.combi, t) + 18, 8, n)), [{ t: 0, k: 0 }, { t: 0, k: 3 }, { t: 1, k: 0 }, null]);
  const o = param('combi', 't2inserts').dynamic(d).options.map(([, l]) => l);
  assert.deepEqual(o, ['OFF', '1', '2', 'T-1', 'T-2', 'T-5', 'T-6', 'T-7', 'T-8'], 'four slots would be too many; T-4 shares itself');
  size(2, 3); assert.equal(d[P.partAt(P.LAYOUT.combi, 2) + 18], 0, 'never more than eight slots');
});

test('the page and the demo unit: read, change, name, open, store', async () => {
  const { sim, api, send, back } = demo();
  for (const [kind, state, req] of [['program', 'program', 'programs'], ['combi', 'combi', 'combis']]) {
    const o = obj(kind);
    const d = await o.fetch(api);
    same(d, sim.state[state]);
    let n = 0;
    for (const p of o.params) {
      const v = { ...p, ...p.dynamic?.(d, ctx) };
      if (v.hidden || v.readOnly || p.name) continue;
      const { min, max } = paramRange(v);
      const x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
      if (!writeShown(d, p, x, ctx)) continue;
      send(o.sendParam(p, x, d, ctx)); n++;
      same(sim.state[state], d, `${kind} ${p.key} = ${x}`);
    }
    assert.ok(n > 150, String(n)); assert.ok(back.every((m) => m.fn !== FN.error), 'nothing refused');
    const was = Uint8Array.from(d); o.nameField.set(d, 'Hello'); send(o.nameField.send(d, ctx, was)); assert.equal(o.name(sim.state[state]), 'Hello');
    const other = await o.slots.fetch(api, 1, 40); same(other, sim.state[req][168]); same(sim.state[state], other);
    send(o.slots.store(2, 5, ctx, d)); same(sim.state[req][261], d); assert.equal(await o.slots.fetchName(api, 2, 5), 'Hello');
    const names = []; await o.slots.scanBank(api, 2, (i, t) => { names[i] = t; }); assert.equal(names.length, 128); assert.equal(names[5], 'Hello');
    same(o.fromSyx([Uint8Array.from(o.toSyx(d, ctx))]), d);
    same(o.receive(M.param(0, kind === 'program' ? 3 : 1, kind === 'program' ? 15 : 2, 1, 33), I[kind === 'program' ? 'initProgram' : 'initCombi'](), ctx).slice(0, 16), INIT[kind]().slice(0, 16));
  }
});

test('the multi goes whole; drum kits change in memory; global settings', async () => {
  const { sim, api, send } = demo();
  const m = obj('multi'); const d = await m.fetch(api);
  writeShown(d, param('multi', 't9program'), 300, ctx); send(m.sendParam(param('multi', 't9program'), 300, d, ctx)); same(sim.state.multi, d); assert.equal(sim.state.mode, 4);
  const k = obj('kit'); k.target.set('5'); const e = await k.fetch(api); same(e, sim.state.kits[5]);
  for (const [i, v] of [[1, 300], [3, -40], [17, 4]]) { const p = k.params.find((x) => x.note === 60 && x.item === i); writeShown(e, p, v, ctx); send(k.sendParam(p, v, e, ctx)); }
  same(sim.state.kits[5], e); assert.equal(sim.state.mode, 5);
  assert.equal(k.kit.maps(e, ctx)[0].kit.notes.length, 88); assert.equal(k.kit.param('kit', 'Pan', 60).item, 14);
  send(k.slots.store(0, 7, ctx, e)); same(sim.state.kits[7], e); k.target.set(0);
  const g = obj('global'); const s = await g.fetch(api); const f = g.nameField[17]; assert.equal(f.card, 'Program category B'); f.set(s, 'Pads'); send(f.send(s, ctx)); same(sim.state.global, s);
  assert.equal(param('program', 'catB').dynamic(I.initProgram()).options[1][1], '02: Pads');
});

test('complete dump, all data, library items', () => {
  const { sim } = demo();
  for (const s of def.fullDump) {
    const raw = Uint8Array.from(sim.handle(s.bytes(ctx))[0]);
    assert.ok(s.accept(raw), s.label);
    const items = def.libraryItems([raw]);
    assert.ok(items.length >= 1 && items.every((i) => i.object && i.data.length === obj(i.object).size), s.label);
    for (const m of items.at(-1).msgs) assert.equal(X.parse(sim.handle(m)[0]).fn, FN.ok);
  }
  assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, def.fullDump.length, 'an entry a bank');
  const all = Uint8Array.from(sim.handle(M.allReq(0))[0]);
  assert.equal(X.parse(all).data.length, X.ALL_SIZE);
  const items = def.libraryItems([all]); assert.equal(items.length, 1 + 24 + 512 + 512 + 1); same(items.at(-1).data, sim.state.multi); same(items[25 + 512 + 3].data, sim.state.programs[3]);
  assert.ok(def.awaitOnSend(M.kit(0, 1, I.initKit())).ok(X.frame(0, FN.ok))); assert.equal(def.awaitOnSend(M.modeReq(0)), null);
});

test('translators: back exactly, and another instrument\'s sound', () => {
  const { sim } = demo();
  const none = (r) => assert.deepEqual([r.approximated, r.dropped], [[], []]);
  for (const [to, from, d] of [[T.programToCommon, T.programFromCommon, sim.state.programs[3]], [T.combiToCommon, T.combiFromCommon, sim.state.combis[2]], [T.multiToCommon, T.multiFromCommon, sim.state.multi], [T.kitToCommon, T.kitFromCommon, sim.state.kits[1]]]) {
    const c = to(d); const back = from(structuredClone(c)); same(back.data, d); none(back.report);
    delete c.extra; const again = from(c); assert.equal(again.data.length, d.length); assert.ok(again.report.mapped.length);
  }
  const c = T.programToCommon(sim.state.programs[3]); assert.deepEqual(c.osc.map((o) => o.wave), ['saw', 'supersaw']);
  delete c.extra; const p = T.programFromCommon(c).data; assert.deepEqual(T.programToCommon(p).osc, c.osc); assert.equal(T.programToCommon(p).filter.cutoff, c.filter.cutoff);
  const kc = T.kitToCommon(sim.state.kits[1]); delete kc.extra; assert.deepEqual(T.kitToCommon(T.kitFromCommon(kc).data).notes, kc.notes);
  const mc = T.combiToCommon(sim.state.combis[2]); const multi = T.multiFromCommon(mc); assert.equal(T.multiToCommon(multi.data).parts[1].program, mc.parts[1].program, 'a combination into a multi');
});

test('identity, descriptions, pauses', () => {
  assert.ok(def.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x3b, 0, 0x20, 0, 4, 0, 1, 0, 0xf7])); assert.ok(!def.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x50, 0, 0, 0, 0, 0, 1, 0, 0xf7]));
  assert.match(def.describe(M.programs(0, 1, 2, I.initProgram())), /program B002/); assert.match(def.describe(X.frame(0, FN.error, 0)), /protected/);
  assert.ok(def.gapAfter(M.setMode(0, 3)) >= 200); assert.ok(def.gapAfter(M.param(0, 3, 15, 0, 1)) < 50);
});
