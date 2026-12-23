// Korg X5 family (X5DR, X5D, X5): messages, parameters, the demo unit, the library and the translators. The unit's own program:
// korg-x5dr-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-x5dr.js';
import x5d from '../js/devices/defs/korg-x5d.js';
import x5 from '../js/devices/defs/korg-x5.js';
import m1 from '../js/devices/defs/korg-m1.js';
import * as X from '../js/devices/defs/korg-ai2-codec.js';
import * as P from '../js/devices/defs/korg-ai2-params.js';
import * as F from '../js/devices/defs/korg-ai2-fx.js';
import * as I from '../js/devices/defs/korg-ai2-init.js';
import { MULTISOUNDS, DRUM_SOUNDS, G_PROGRAMS } from '../js/devices/defs/korg-ai2-data.js';
import { formatParam, readParam, writeShown, paramRange, byteLength } from '../js/core/model/memmap.js';

const { M, FN, SIZE } = X;
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const param = (k, key, d = def) => obj(k, d).params.find((p) => p.key === key);
const ctx = { deviceId: 0, channel: 0, names: {} };
const INIT = { program: I.initProgram, combi: I.initCombi, multi: I.initMulti, kit: I.initKit, global: I.initGlobal };

function demo(d = def) {
  Object.assign(d._unit, { mode: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null } });
  const sim = d.simulate();
  const back = [];
  const send = (raw) => { d.gapAfter(Uint8Array.from(raw)); const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const all = (o) => list(o).forEach(send);
  const g = { ctx, client: { request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, send: all, api: { g, ctx, send: all, setData: () => {} } };
}

test('messages: packing, forms, places', () => {
  const d = Uint8Array.from({ length: 164 }, (_, i) => (i * 37) & 255);
  same(X.unpack(X.pack(d)), d); assert.equal(X.pack(d).length, 188);
  same(M.param(3, 155, 28), [0xf0, 0x42, 0x33, 0x36, 0x41, 27, 1, 28, 0, 0xf7]);
  assert.equal(X.parse(M.param(0, 3, -99)).value, -99); assert.equal(X.parse(M.kitParam(0, 61, 3, -120)).value, -120);
  assert.deepEqual(X.select(0, 0, 7).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 0], [0xc0, 7]]);
  assert.deepEqual([0, 127, 128, 131, 134].map((n) => { const [b, , p] = X.select(0, 1, n); return [b[2], p[1], X.selected(b[2], p[1])]; }), [[56, 0, 0], [56, 127, 127], [62, 0, 128], [62, 32, 131], [62, 24, 134]]);
  assert.equal(X.parse([0xf0, 0x42, 0x30, 0x3b, 0x12, 0xf7]), null);
  assert.equal(X.ALL_SIZE, 28 + 840 + 13600 + 16400 + 29);
});

test('every byte has a parameter; what no page of the unit shows is kept', () => {
  for (const [kind, init] of Object.entries(INIT)) {
    const { params, size } = obj(kind);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, kind);
    const bits = new Uint8Array(size);
    for (const p of params) for (let i = 0; i < byteLength(p); i++) bits[p.offset + i] |= p.bits ? ((1 << p.bits) - 1) << (p.shift ?? 0) : p.max === 1 && p.options?.length === 2 && !p.min ? 1 : 255;
    const fx = { program: P.PROGRAM_FX, combi: P.COMBI_FX, multi: 0 }[kind];
    if (fx !== undefined) { bits.fill(255, fx + 9, fx + 17); bits.fill(255, fx + 19, fx + 27); } // the values of the effect types
    const open = Array.from(bits).flatMap((v, i) => (v ? [] : [i]));
    assert.deepEqual(open, [], `${kind}: bytes without a parameter`);
    assert.equal(init().length, size);
  }
});

test('every value has a text, and the starting data is inside the ranges', () => {
  for (const d0 of [def, x5]) for (const [kind, init] of Object.entries(INIT)) {
    const d = init();
    for (const p of obj(kind, d0).params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (q.hidden || p.hidden) continue;
      const { min, max } = paramRange(q);
      const v = readParam(d, p);
      assert.ok(v >= min && v <= max, `${kind} ${p.key} ${v} in ${min}..${max}`);
      for (const x of q.options ? q.options.map(([o]) => o) : [min, max, Math.round((min + max) / 2)]) { const t = formatParam(q, x); assert.ok(t && !/undefined|NaN/.test(t), `${kind} ${p.key} ${x}: ${t}`); }
    }
  }
});

test('all 47 effects in both places: only the type\'s own values, each with a text; starting values in range', () => {
  let n = 0;
  for (const e of [1, 2]) for (let type = 1; type < 48; type++) {
    const d = I.initProgram();
    writeShown(d, param('program', `fx${e}type`), type, ctx);
    const shown = obj('program').params.filter((p) => p.group === `Effect ${e}` && !p.dynamic?.(d, ctx)?.hidden);
    assert.equal(shown.filter((p) => p.value).length, F.ROWS[type].length);
    assert.equal(shown.filter((p) => /balance/.test(p.key)).length, F.halves(type)?.[1] ? 2 : 1);
    const names = new Set();
    for (const p of shown) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      assert.ok(!names.has(q.label), `${type}: ${q.label} twice`); names.add(q.label);
      const { min, max } = paramRange(q);
      const v = readParam(d, p);
      assert.ok(v >= min && v <= max, `${type} ${q.label} ${v}`);
      for (const x of [min, v, max]) { assert.match(formatParam(q, x), /./); n++; }
    }
  }
  assert.ok(n > 2000, String(n));
});

test('values as the unit shows them', () => {
  assert.deepEqual([0, 99, 100, 199, 200, 216].map(F.speedText), ['0.03 Hz', '3.00 Hz', '3.1 Hz', '13.0 Hz', '14.0 Hz', '30.0 Hz']);
  assert.deepEqual([0, 1, 51, 101].map(F.outPan), ['OFF', 'R', '50:50', 'L']); assert.deepEqual([0, 40, 100].map(F.balanceText), ['DRY', '60:40', 'FX']);
  assert.deepEqual([-1, 0, 14, 15, 16, 30, 31].map(P.panText), ['OFF', 'A15', 'A1', 'CNT', 'B1', 'B15', 'PRG']);
  assert.deepEqual([0, 1, 100, 101, 229].map(P.partProgram), ['OFF', 'A00', 'A99', 'G01 Piano', 'G129 GM Kit']);
  assert.equal(MULTISOUNDS.length, 430); assert.equal(DRUM_SOUNDS.length, 215); assert.equal(G_PROGRAMS.length, 136);
});

test('only what plays is shown: oscillator 2, kits, outputs', () => {
  const d = I.initProgram();
  const shown = (section) => obj('program').params.filter((p) => p.section === section && !p.hidden && !p.dynamic?.(d, ctx)?.hidden);
  assert.equal(shown('osc2').length, 0);
  writeShown(d, param('program', 'mode'), 1, ctx); assert.ok(shown('osc2').length > 60);
  d[12] = 200; writeShown(d, param('program', 'mode'), 2, ctx);
  assert.equal(shown('osc2').length, 0); assert.equal(param('program', 'o1p0').dynamic(d, ctx).label, 'Drum Kit'); assert.equal(readParam(d, param('program', 'o1p0')), 0);
  const o = obj('program'); def._unit.mode = X.MODE.programEdit; // a ROM kit: 2-9 in a change, 8-15 in the record
  const e = o.receive(M.param(0, 24, 6), d, ctx); assert.equal(e[12], 12); assert.equal(X.parse(o.sendParam(param('program', 'o1p0'), 12, e, ctx)[0]).value, 6);
  const labels = () => shown('effects').map((p) => p.label).filter((l) => /^Output/.test(l));
  assert.deepEqual(labels(), ['Output 3 Pan', 'Output 4 Pan']);
  writeShown(d, param('program', 'fxplacement'), 3, ctx); assert.equal(labels().length, 4);
});

test('the X5 has fewer sounds; one it lacks is named as such', () => {
  assert.equal(param('program', 'o1p0', x5).dynamic(I.initProgram(), ctx).options.length, 340);
  assert.equal(param('kit', 'k0i1', x5).options.length, 165); assert.equal(param('kit', 'k0i1').options.length, 216);
  const d = I.initProgram(); d[12] = 400 & 255; d[13] = 400 >> 8;
  assert.match(param('program', 'o1p0', x5).dynamic(d, ctx).options.at(-1)[1], /^400 .* \(not on this unit\)$/);
  const id = (def1) => def1.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0];
  for (const [i, a] of [def, x5d, x5].entries()) assert.deepEqual([def, x5d, x5].map((b) => b.identity(id(a))), [0, 1, 2].map((k) => k === i));
});

test('the page and the demo unit: read, change, name, open, store', async () => {
  const { sim, api, send, back } = demo();
  for (const [kind, bank] of [['program', 'programs'], ['combi', 'combis']]) {
    const o = obj(kind);
    const d = await o.fetch(api);
    same(d, sim.state[kind]);
    let n = 0;
    for (const p of o.params) {
      const v = { ...p, ...p.dynamic?.(d, ctx) };
      if (v.hidden || v.readOnly || p.name) continue;
      const { min, max } = paramRange(v);
      const x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
      if (!writeShown(d, p, x, ctx)) continue;
      send(o.sendParam(p, x, d, ctx)); n++; assert.notEqual(back.at(-1).fn, FN.error, `${p.key} = ${x} refused`);
      same(sim.state[kind], d, `${kind} ${p.key} = ${x}`);
    }
    assert.ok(n > 60, `${kind} ${n}`);
    const was = Uint8Array.from(d); o.nameField.set(d, 'Hello'); send(o.nameField.send(d, ctx, was)); assert.equal(o.name(sim.state[kind]), 'Hello');
    same(await o.slots.fetch(api, 0, 40), sim.state[bank][40]); same(sim.state[kind], sim.state[bank][40]);
    send(o.slots.store(0, 5, ctx, d)); same(sim.state[bank][5], d); same(await o.slots.fetch(api, 0, 5), d);
    const names = []; await o.slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[5], 'Hello');
    same(o.fromSyx([Uint8Array.from(o.toSyx(d, ctx))]), d);
    // the panel left the edit mode: the change is refused, then goes again with the whole object
    sim.state.mode = 5; d[0] = 90; send(o.sendParam(o.params.find((p) => p.no === (kind === 'program' ? 1 : 8)), 0, d, ctx)); assert.notEqual(sim.state[kind][0], 90);
    o.receive(X.frame(0, FN.error), d, ctx); same(sim.state[kind], d);
  }
  const o = obj('program');
  assert.equal(o.name(await o.slots.fetch(api, 1, 130)), 'Analog Kit'); assert.deepEqual(o.slots.names(1).slice(0, 2), ['Piano', 'BritePiano']);
  assert.equal(o.slots.writable(1), false);
});

test('a unit that ignores bank select: bank A comes out of the bank, bank G says what to set', async () => {
  const { sim, api, send } = demo();
  const o = obj('program');
  send([0xb0, 0, 56]); send([0xb0, 32, 0]); sim.state.bankSelect = false;
  same(await o.slots.fetch(api, 0, 12), sim.state.programs[12]); same(sim.state.program, sim.state.programs[12]);
  send([0xb0, 0, 0]); sim.state.bank = 0;
  await assert.rejects(o.slots.fetch(api, 1, 12), /MIDI FILTER PRG to ENA \(GLOBAL, page 2C\)/);
});

test('the multi, drum kits and global settings', async () => {
  const { sim, api, send, back } = demo();
  const m = obj('multi'); const d = await m.fetch(api);
  for (const [k, v] of [['t9program', 135], ['t3bend', -5], ['t4p1', 77], ['t5p7', 60], ['fx1type', 40], ['fx1v1', 333]]) { const p = param('multi', k); assert.ok(writeShown(d, p, v, ctx), k); send(m.sendParam(p, v, d, ctx)); same(sim.state.multi, d, k); }
  assert.equal(sim.state.mode, 4); same(m.fromSyx(m.toSyx(d, ctx)), d);
  assert.equal(m.multi.on(9, d), true); assert.equal(m.multi.on(12, d), false);
  const k = obj('kit'); k.target.set('1'); const e = await k.fetch(api); same(e, sim.state.kits.slice(420));
  const [map] = k.kit.maps(e); assert.equal(map.kit.notes.length, 60); assert.equal(map.kit.notes[0].note, 36);
  for (const [col, v] of [['Drum Sound', 200], ['Tune', -40], ['Pan', 31], ['Assign', 7], ['Key', 110]]) { const p = k.kit.param('kit', col, 60); assert.ok(writeShown(e, p, v, ctx), col); send(k.sendParam(p, v, e, ctx)); same(sim.state.kits.slice(420), e, col); }
  assert.ok(!param('kit', 'k0i2').dynamic(e, ctx).options.some(([n]) => n === 110), 'a key that is taken is not offered');
  const was = Uint8Array.from(sim.state.kits.slice(0, 420));
  e[0] = 9; send(k.sendAll.build(e, ctx)); same(sim.state.kits.slice(420), e); same(sim.state.kits.slice(0, 420), was, 'the other kit stays');
  send(k.slots.store(0, 0, ctx, e)); same(sim.state.kits.slice(0, 420), e);
  const g = obj('global'); const s = await g.fetch(api); writeShown(s, param('global', 'scale'), 8, ctx); send(g.sendParam(null, 0, s, ctx)); same(sim.state.global, s);
  assert.ok(back.every((x) => x.fn !== FN.error && x.fn !== FN.format));
});

test('complete dump and the library: every item opens on its page and goes back', () => {
  const { sim, send } = demo();
  const answers = def.fullDump.map((s) => { const r = sim.handle(s.bytes(ctx)); assert.equal(r.length, 1); assert.ok(s.accept(r[0]) && s.entry && def.isRequest(s.bytes(ctx)), s.label); return Uint8Array.from(r[0]); });
  const items = def.libraryItems(answers);
  assert.equal(items.length, 1 + 3 + 100 + 100 + 1);
  for (const it of items) if (it.object) { assert.equal(it.data.length, obj(it.object).size); assert.ok(it.name, it.label); }
  const p7 = items.find((x) => x.label === 'Program A07'); const c9 = items.find((x) => x.label === 'Combination 09');
  sim.state.programs[7].fill(0); sim.state.combis[9].fill(0); send(p7.msgs); send(c9.msgs); same(sim.state.programs[7], p7.data); same(sim.state.combis[9], c9.data);
  const multi = items.find((x) => x.object === 'multi'); assert.equal(multi.msgs.length, 2);
  for (const b of [...p7.msgs, ...multi.msgs]) { const w = def.awaitOnSend(b); const r = sim.handle(b)[0]; assert.ok(w.answer(r) && w.ok(r), def.describe(b)); }
  const all = def.libraryItems([Uint8Array.from(sim.handle(M.allReq(0))[0])]);
  assert.equal(all.length, 1 + 3 + 200 + 1);
  assert.equal(def.describe(M.param(0, 12, 5)), 'X5DR parameter 12 = 5'); assert.ok(def.recognise(answers[0]) && !def.recognise([0xf0, 0x42, 0x30, 0x19, 0x12, 0xf7]));
});

test('translators: the family takes records whole; the X5 replaces the sounds it lacks', () => {
  const { sim } = demo();
  for (const [kind, d] of [['program', sim.state.programs[1]], ['combi', sim.state.combis[2]], ['multi', sim.state.multi], ['kit', sim.state.kits.slice(0, 420)]]) {
    const c = obj(kind).toCommon(d);
    const r = obj(kind, x5d).fromCommon(c); same(r.data, d, kind); assert.match(r.report.mapped[0], /whole/i);
    // without the exact record the values come back near enough to be a sound of the same kind
    const s = obj(kind).fromCommon({ ...c, extra: undefined }); assert.equal(s.data.length, SIZE[kind]); assert.ok(s.report.mapped.length);
  }
  const d = I.initProgram(); d[12] = 400 & 255; d[13] = 1;
  const r = obj('program', x5).fromCommon(obj('program').toCommon(d)); assert.ok((r.data[12] | (r.data[13] << 8)) < 340); assert.match(r.report.approximated[0], /not on this unit/);
  const near = DRUM_SOUNDS.indexOf('Glocken 2'); const k = I.initKit(); k[0] = near + 1; const e = obj('kit', x5).fromCommon(obj('kit').toCommon(k)); assert.ok(e.data[0] <= 164 && e.data[0] > 0); assert.match(e.report.approximated[0], /not on this unit/);
});

test('translators: a program through the shared model and to and from the M1', () => {
  const { sim } = demo();
  const T = obj('program');
  for (const n of [0, 1, 2, 3]) {
    const d = sim.state.programs[n];
    const c = T.toCommon(d);
    const back = T.fromCommon({ ...c, extra: undefined }).data;
    for (const at of [10, 12, 13, 14, 50, 53, 57, 63, 71, 77, 86, P.PROGRAM_FX, P.PROGRAM_FX + 1]) assert.ok(Math.abs(back[at] - d[at]) <= 1, `${T.name(d)} byte ${at}: ${back[at]} not ${d[at]}`);
    const m = obj('program', m1).fromCommon(c, obj('program', m1).init()); assert.ok(m.data.length); assert.equal(T.fromCommon(obj('program', m1).toCommon(m.data)).data.length, SIZE.program);
  }
  const kit = obj('kit'); const s = sim.state.kits.slice(0, 420);
  same(kit.fromCommon({ ...kit.toCommon(s), extra: undefined }).data.map((v, i) => (i % 7 === 6 ? 0x99 : v)), s, 'a kit');
  const cc = obj('combi').toCommon(sim.state.combis[0]); assert.equal(cc.keyMode, 'layer'); assert.equal(cc.parts.filter((p) => p.on).length, 3);
});

test('pauses between messages', () => {
  assert.deepEqual([M.setMode(0, 3), M.param(0, 1, 1), M.kitParam(0, 1, 1, 1), M.programWrite(0, 1), M.program(0, I.initProgram()), M.programReq(0), [0xc0, 1]].map((b) => def.gapAfter(Uint8Array.from(b))), [160, 32, 140, 80, 200, 0, 80]);
});

test('messages that a page builds and does not send change nothing: reads and changes still go to the right object', async () => {
  const { sim, api, send, back } = demo();
  const p = obj('program'); const c = obj('combi');
  const d = await p.fetch(api); const e = await c.fetch(api);
  const build = () => { for (const o of def.objects) { const x = o.init(); o.sendAll.build(x, ctx); o.toSyx(x, ctx); } p.slots.recall(0, 3, ctx); p.sendAll.build(d, ctx); };
  build(); back.length = 0; same(await p.fetch(api), d); assert.ok(back.every((m) => m.fn !== FN.error), 'nothing refused');
  await c.fetch(api); build();
  const was = Uint8Array.from(sim.state.combi); const q = p.params.find((x) => x.no === 30);
  const v = readParam(d, q) === 7 ? 8 : 7; writeShown(d, q, v, ctx); send(p.sendParam(q, v, d, ctx));
  same(sim.state.combi, was, 'the combination stays'); same(sim.state.program, d, 'the program takes it');
  const [a, b] = await Promise.all([p.fetch(api), c.fetch(api)]); same(a, d); same(b, e); // two pages at the same time
});
