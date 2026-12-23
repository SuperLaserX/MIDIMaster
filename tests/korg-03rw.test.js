// Korg 03R/W: what differs from the X5 family (korg-x5dr.test.js): records, one pan for all outputs, a program card, drum changes
// that name the drum first, panel changes as steps. The unit's own program: korg-03rw-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-03rw.js';
import x5dr from '../js/devices/defs/korg-x5dr.js';
import r5 from '../js/devices/defs/korg-05rw.js';
import { X, SIZE, ORCH_HIT } from '../js/devices/defs/korg-03rw-codec.js';
import * as P from '../js/devices/defs/korg-03rw-params.js';
import * as P5 from '../js/devices/defs/korg-ai2-params.js';
import * as I from '../js/devices/defs/korg-03rw-init.js';
import * as F from '../js/devices/defs/korg-ai2-fx.js';
import { G_PROGRAMS, MULTISOUNDS, DRUM_SOUNDS } from '../js/devices/defs/korg-03rw-data.js';
import * as D5 from '../js/devices/defs/korg-ai2-data.js';
import { near } from '../js/devices/defs/korg-03rw-translate.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { M, FN } = X;
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const ctx = { deviceId: 0, channel: 0, names: {} };

function demo() {
  Object.assign(def._unit, { mode: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null }, tracks: null, heard: null, follows: false, card: [] });
  const sim = def.simulate(); const back = [];
  const one = (raw) => { def.gapAfter(Uint8Array.from(raw)); const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const send = (o) => list(o).forEach(one);
  const g = { ctx, client: { request: async (q, { match }) => { const r = one(q).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, send, api: { g, ctx, send, setData: () => {} } };
}
/** Every value of an object goes out as a change that the demo unit takes. */
async function sweep(kind, state, what) {
  const { sim, api, send, back } = demo();
  const o = obj(kind); const d = Uint8Array.from(await o.fetch(api));
  let n = 0;
  for (const p of o.params) {
    const v = { ...p, ...p.dynamic?.(d, ctx) };
    if (v.hidden || v.readOnly || p.name) continue;
    const { min, max } = paramRange(v); const x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
    if (!writeShown(d, p, x, ctx)) continue;
    send(o.sendParam(p, x, d, ctx)); n++; same(state(sim.state), d, `${what} ${p.key}`);
  }
  assert.ok(!back.some((r) => r.fn === FN.error), 'nothing refused');
  return n;
}

test('identity, and the sounds of the unit', () => {
  const [id] = def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7]);
  assert.deepEqual(id, [0xf0, 0x7e, 0, 6, 2, 0x42, 0x30, 0, 0, 0, 13, 0, 1, 0, 0xf7]);
  assert.deepEqual([def.identity(id), x5dr.identity(id), r5.identity(id)], [true, false, false]);
  assert.deepEqual([MULTISOUNDS.length, DRUM_SOUNDS.length, G_PROGRAMS.length], [255, 114, 129]);
  assert.ok(def.recognise(M.programReq(0)) && !x5dr.recognise(M.programReq(0)));
});

test('every value goes out as a change', async () => {
  const n = { program: await sweep('program', (s) => s.program, 'program'), combi: await sweep('combi', (s) => s.combi, 'combination'), multi: await sweep('multi', (s) => s.multi, 'multi'), kit: await sweep('kit', (s) => s.kits.slice(0, 420), 'kit'), global: await sweep('global', (s) => s.global, 'global') };
  assert.deepEqual(n, { program: 104, combi: 97, multi: 117, kit: 380, global: 18 });
});

test('every byte of the records has a parameter', () => {
  for (const o of def.objects) {
    const seen = new Set(o.params.flatMap((p) => (p.offset === undefined ? [] : [p.offset])));
    if (o.key === 'program') for (const k of [0, 1]) { seen.add(13 + 3 * k); }
    // the effect blocks: seven values over eight bytes, the second half of the long delay times among them
    const fx = { program: P.PROGRAM_FX, combi: P.COMBI_FX, multi: 0 }[o.key];
    if (fx !== undefined) { seen.add(fx + 16); seen.add(fx + 26); }
    const left = Array.from({ length: o.size }, (_, i) => i).filter((i) => !seen.has(i));
    assert.deepEqual(left, [], o.key);
  }
});

test('the first program number of a sound: PCM card sounds have numbers of their own in a change', () => {
  const p = obj('program').params.find((x) => x.key === 'o1p0'); const d = I.initProgram();
  writeShown(d, p, P.CARD + 2, ctx); assert.deepEqual([d[12], d[13]], [2, 0x10]);
  def._unit.mode = 3; const [m] = list(obj('program').sendParam(p, P.CARD + 2, d, ctx)); assert.equal(X.parse(m).value, 257);
  const e = obj('program').receive(M.param(0, X.parse(m).no, 256), d, ctx); assert.deepEqual([e[12], e[13]], [1, 0x10]);
});

test('banks: A, G and the two of a card', async () => {
  const { sim, api, send, back } = demo();
  const o = obj('program');
  assert.equal(X.text(await o.slots.fetch(api, 1, 128)), G_PROGRAMS[128]);
  await assert.rejects(() => o.slots.fetch(api, 2, 0), /No program card with a bank C/);
  const bank = () => ({ programs: sim.state.programs.map((d) => { const x = Uint8Array.from(d); x[0] = 67; return x; }), combis: sim.state.combis.map((d) => Uint8Array.from(d)) });
  sim.state.card = [bank(), bank()];
  same(await o.slots.fetch(api, 3, 7), sim.state.card[1].programs[7], 'D07');
  const d = I.initProgram(); send(o.slots.store(2, 9, ctx, d)); same(sim.state.card[0].programs[9], d, 'stored'); assert.notDeepEqual(sim.state.programs[9], d);
  const c = I.initCombi(); send(obj('combi').slots.store(3, 9, ctx, c)); same(sim.state.card[1].combis[9], c, 'combination stored');
  assert.deepEqual([o.slots.slotLabel(0, 9), o.slots.slotLabel(1, 0), o.slots.slotLabel(2, 9), o.slots.slotLabel(3, 99)], ['A09', 'G01', 'C09', 'D99']);
  assert.deepEqual([0, 1, 2, 3].map((b) => o.slots.writable(b)), [true, false, true, true]);
  // a card with one bank: the unit says "stored" for the other
  assert.equal(await o.slots.stored(api, 2, 9, d), true); sim.state.card[0].programs[9][3] ^= 1; assert.equal(await o.slots.stored(api, 2, 9, d), false);
  sim.state.card[1] = null; send(o.slots.store(3, 9, ctx, d)); assert.equal(back.at(-1).fn, FN.written); assert.equal(await o.slots.stored(api, 3, 9, d), false);
  await o.fetch(api); assert.equal(o.slots.writable(3), false); assert.match(o.slots.note(3), /No program card with a bank D/); assert.equal(o.slots.note(2), null);
  sim.state.card = null; await assert.rejects(() => o.slots.scanBank(api, 2, () => {}), /No program card/); await o.fetch(api); assert.equal(o.slots.writable(2), false);
});

test('drum kits: the drum is chosen before its change; Orch Hit is set again after whole kits', async () => {
  const { api, send, sim } = demo();
  const k = obj('kit'); k.target.set(1); const d = Uint8Array.from(await k.fetch(api));
  const p = k.params.find((q) => q.index === 12 && q.item === 4); writeShown(d, p, -5, ctx);
  const go = k.sendParam(p, -5, d, ctx); const out = list(go).slice(-2).map((m) => X.parse(m)); assert.deepEqual(out.map((m) => [m.fn, m.index, m.item, m.value]), [[FN.kitParam, 72, 8, 12], [FN.kitParam, 72, 4, -5]]);
  send(go); same(sim.state.kits.slice(420), d, 'kit 2');
  const h = I.initKit(); h[7 * 3] = ORCH_HIT; const all = list(k.sendAll.build(h, ctx)).map((m) => X.parse(m));
  assert.deepEqual(all.filter((m) => m.index === 63).map((m) => [m.item, m.value]), [[8, 3], [1, ORCH_HIT]]);
  assert.deepEqual([P.drumName(0), P.drumName(ORCH_HIT), P.drumName(ORCH_HIT + 1)], ['No Assign', 'Orch Hit', 'PCM card C01']);
});

test('panel changes: the value a cursor stands on, then steps', async () => {
  const { api } = demo();
  const o = obj('program'); const d = Uint8Array.from(await o.fetch(api));
  const p = o.params.find((q) => q.key === 'o1p1'); const at = readParam(d, p);
  const a = o.receive(M.param(0, p.no, at), d, ctx); assert.equal(readParam(a, p), at);
  const b = o.receive(Uint8Array.from([0xb0, 97, 0]), a, ctx); assert.equal(readParam(b, p), at - 1);
  assert.equal(readParam(o.receive(Uint8Array.from([0xb0, 96, 0]), b, ctx), p), at);
});

test('the plates and the spring in effect 2 keep EQ High first', () => {
  const o = obj('program'); const v = (e, i) => o.params.find((p) => p.key === `fx${e}v${i}`);
  const d = I.initProgram(); F.setType(d, P.PROGRAM_FX, 0, 7); F.setType(d, P.PROGRAM_FX, 1, 7);
  for (const e of [1, 2]) { writeShown(d, v(e, 5), 3, ctx); writeShown(d, v(e, 6), 9, ctx); }
  assert.deepEqual([...d.slice(158, 160), ...d.slice(168, 170)], [3, 9, 9, 3]);
  const x = obj('program', x5dr).fromCommon(o.toCommon(d)).data; assert.deepEqual([...x.slice(P5.PROGRAM_FX + 25, P5.PROGRAM_FX + 27)], [3, 9], 'on an X5DR');
  same(o.fromCommon(obj('program', x5dr).toCommon(x)).data.slice(P.PROGRAM_FX), d.slice(P.PROGRAM_FX), 'and back');
});

test('dump and library', () => {
  const { sim, send } = demo();
  const answers = def.fullDump.map((s) => { const r = sim.handle(s.bytes(ctx)); assert.ok(r && s.accept(r[0]) && s.entry, s.label); return Uint8Array.from(r[0]); });
  assert.equal(answers.length, 5); assert.equal(sim.handle(M.multiPartsReq(0)), null);
  const items = def.libraryItems(answers); assert.equal(items.length, 1 + 3 + 200 + 1);
  const p7 = items.find((x) => x.label === 'Program A07'); sim.state.programs[7].fill(0); send(p7.msgs); same(sim.state.programs[7], p7.data);
  sim.state.mode = 5; const [alone] = def.libraryItems([M.program(0, I.initProgram())]); send(alone.msgs); same(sim.state.program, I.initProgram(), 'the way to the program mode goes with it');
  const mode = def.awaitOnSend(M.setMode(0, 3)); assert.ok(mode.ok(X.frame(0, FN.format)), 'a mode it is in already is answered with 26'); assert.ok(!def.awaitOnSend(M.global(0, I.initGlobal())).ok(X.frame(0, FN.format)));
  assert.equal(def.libraryItems([M.kits(0, Uint8Array.from([...I.initKit(), ...I.initKit()]))]).length, 3);
});

test('translators: back exactly; to and from an X5DR; similar sounds', async () => {
  const { sim } = demo();
  const kinds = { program: sim.state.programs, combi: sim.state.combis, multi: [sim.state.multi], kit: [sim.state.kits.slice(0, SIZE.kit)] };
  for (const [k, all] of Object.entries(kinds)) for (const d of all) {
    const c = obj(k).toCommon(d); same(obj(k).fromCommon(c).data, d, k);
    const r = obj(k, x5dr).fromCommon(c); assert.equal(r.data.length, obj(k, x5dr).size);
    const b = obj(k).fromCommon(obj(k, x5dr).toCommon(r.data)); if (k === 'combi') same(b.data, d, 'combination, to an X5DR and back');
    const bare = structuredClone(c); delete bare.extra; assert.equal(obj(k).fromCommon(bare).data.length, SIZE[k], 'without the family record');
  }
  const x = I.initProgram(); F.setPlacement(x, P.PROGRAM_FX, 0);
  const x5 = obj('program', x5dr).init(); F.setPlacement(x5, P5.PROGRAM_FX, 3);
  const r = obj('program').fromCommon(obj('program', x5dr).toCommon(x5)); assert.match(r.report.approximated.join(' '), /Paralel3/); assert.equal((r.data[P.PROGRAM_FX + 8] >> 4) & 3, 2);
  const to = (n, a, b) => b[near(n, a)];
  for (const [n, want] of [['WoodBlockH', 'WoodBlock1'], ['TubulBel 1', 'TubulBell1'], ['S-Shaker', 'Maracas'], ['Belltree', 'Bell Tree']]) assert.equal(to(n, D5.DRUM_SOUNDS, D5.DRUM_SOUNDS), want);
  assert.equal(near('Carton Box', D5.DRUM_SOUNDS), -1);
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
