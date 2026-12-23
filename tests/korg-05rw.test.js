// Korg 05R/W: what differs from the X5 family (korg-x5dr.test.js): the multi whose tracks are changes only, the first page before
// a whole object, the sounds. The unit's own program: korg-x5dr-emu.test.js with KORG_X5=05rw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-05rw.js';
import x5dr from '../js/devices/defs/korg-x5dr.js';
import * as X from '../js/devices/defs/korg-ai2-codec.js';
import * as P from '../js/devices/defs/korg-ai2-params.js';
import * as I from '../js/devices/defs/korg-ai2-init.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { M, FN, SIZE } = X;
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const list = (o) => (typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const ctx = { deviceId: 0, channel: 0, names: {} };

function demo() {
  Object.assign(def._unit, { mode: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null }, tracks: null });
  const sim = def.simulate(); const back = [];
  const one = (raw) => { def.gapAfter(Uint8Array.from(raw)); const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const send = (o) => list(o).forEach(one);
  const g = { ctx, client: { request: async (q, { match }) => { const r = one(q).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, send, api: { g, ctx, send, setData: () => {} } };
}

test('identity, and the sounds of the unit', () => {
  const [id] = def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7]);
  assert.deepEqual(id, [0xf0, 0x7e, 0, 6, 2, 0x42, 0x36, 0, 0, 0, 11, 0, 1, 0, 0xf7]);
  assert.deepEqual([def.identity(id), x5dr.identity(id)], [true, false]);
  const sounds = obj('program').params.find((p) => p.key === 'o1p0').dynamic(I.initProgram(), ctx).options;
  assert.equal(sounds.length, 340); assert.equal(sounds[266][1], '266 Vibra Slap');
});

test('the multi: every value goes out as a change; the page keeps the tracks, which the unit does not give', async () => {
  const { sim, api, send, back } = demo();
  const m = obj('multi'); const d = await m.fetch(api);
  same(d, sim.state.multi, 'as at power on'); assert.equal(m.multi.on(9, d), true);
  let n = 0;
  for (const p of m.params) {
    const v = { ...p, ...p.dynamic?.(d, ctx) };
    if (v.hidden || v.readOnly) continue;
    const { min, max } = paramRange(v); const x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
    if (!writeShown(d, p, x, ctx)) continue;
    send(m.sendParam(p, x, d, ctx)); n++; same(sim.state.multi, d, p.key);
  }
  assert.ok(n > 150, String(n)); assert.ok(back.every((r) => r.fn === FN.ok || r.fn === FN.multiFx));
  same(await m.fetch(api), d, 'read again'); same(m.fromSyx(m.toSyx(d, ctx)), d, 'a file');
  assert.deepEqual(m.params.filter((p) => p.part === 3 && !p.hidden).map((p) => p.label), ['Program', 'Channel', 'Level', 'Pan', 'Send C', 'Send D', 'Transpose', 'Detune', 'Program Change', 'Bend Range']);
  const e = m.receive(M.param(0, 19, 33), d, ctx); assert.equal(e[P.partAt(P.LAYOUT.multi, 3) + 1], 33); same((await m.fetch(api)).slice(SIZE.multiFx), e.slice(SIZE.multiFx), 'a change made on the unit stays');
});

test('a whole object is sent after a change that takes the display to its first page', () => {
  const { send, sim } = demo();
  const d = I.initProgram(); d[10] = 2;
  const out = list(obj('program').sendAll.build(d, ctx)).map((m) => X.parse(m)); assert.deepEqual(out.map((m) => m.fn), [FN.setMode, FN.setMode, FN.param, FN.program]); assert.deepEqual([out[2].no, out[2].value], [0, 2]);
  assert.equal(x5dr.objects[0].sendAll.build(d, ctx).length, 3);
  const p = obj('combi').params.find((q) => q.key === 'fx1on'); if (p) { send(obj('combi').sendAll.build(I.initCombi(), ctx)); assert.ok(sim.state.mode === 1); }
});

test('dump and library', () => {
  const { sim, send } = demo();
  const answers = def.fullDump.map((s) => { const r = sim.handle(s.bytes(ctx)); assert.ok(r && s.accept(r[0]) && s.entry, s.label); return Uint8Array.from(r[0]); });
  assert.equal(answers.length, 5); assert.equal(sim.handle(M.multiPartsReq(0)), null);
  const items = def.libraryItems(answers); assert.equal(items.length, 1 + 3 + 200 + 1);
  const p7 = items.find((x) => x.label === 'Program A07'); sim.state.programs[7].fill(0); send(p7.msgs); same(sim.state.programs[7], p7.data);
  // a multi kept on this page, and one of an X5DR
  const d = I.powerOnMulti(); P.writeProgram(d, P.partAt(P.LAYOUT.multi, 2), 50); d[P.BEND_AT + 2] = 7;
  const [own] = def.libraryItems(obj('multi').toSyx(d, ctx)); assert.equal(own.object, 'multi'); send(own.msgs); same(sim.state.multi, d, 'own file');
  const x = I.initMulti(); for (const [t, prog, ch] of [[0, 5, 3], [1, 9, 3], [2, 130, 0]]) { P.writeProgram(x, P.partAt(P.LAYOUT.multi, t), prog); x[P.partAt(P.LAYOUT.multi, t) + 11] = ch; }
  const [other] = def.libraryItems(x5dr.objects[2].toSyx(x, ctx)); const at = (t) => P.readProgram(other.data, P.partAt(P.LAYOUT.multi, t));
  assert.deepEqual([at(3), at(0), at(1)], [5, 130, 0]); send(other.msgs); same(sim.state.multi, other.data, 'a multi of the X5DR');
});

test('translators: an X5DR multi says what is left out; combinations and programs go whole', () => {
  const x = I.initMulti(); for (const t of [0, 1]) P.writeProgram(x, P.partAt(P.LAYOUT.multi, t), 5 + t);
  x[P.partAt(P.LAYOUT.multi, 1) + 11] = 0; x[P.partAt(P.LAYOUT.multi, 0) + 6] = 60;
  const r = obj('multi').fromCommon(x5dr.objects[2].toCommon(x));
  assert.match(r.report.dropped.join(' | '), /Track 2 .*channel 1 is taken.*Key and velocity zones/);
  for (const k of ['program', 'combi']) { const d = obj(k).init(); same(obj(k).fromCommon(obj(k, x5dr).toCommon(d)).data, d, k); }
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
