// The Yamaha Magicstomp editor: pages, messages, edits, the 99 patches as one, and what it never sends. Against the unit's own
// program: tests/yamaha-magicstomp-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as M from '../js/devices/defs/yamaha-magicstomp.js';
import * as P from '../js/devices/defs/yamaha-magicstomp-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { patch } = M._test, { AT, COUNT } = M, { SIZE, ORDER, EFFECT } = P;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const bank = (t = 9) => Uint8Array.from(upTo(COUNT).flatMap((n) => [...P.start(t, `Patch ${n + 1}`)]));
const session = () => { const ctx = { data: {} }, u = def.simulate(); return { ctx, u, state: M.stateOf(ctx), send: (l) => { for (const m of l ?? []) { M.track(m, ctx); u.handle(m); } return l; } }; };
const api = (s) => ({ ctx: s.ctx, g: { ctx: s.ctx, client: { async request(b, { collect, complete }) { const l = s.u.handle(b); for (const m of l) collect(null, m); assert.ok(l.length && complete(), 'whole answer'); return { messages: l }; } } } });

test('Magicstomp: 64 effects, each with its own settings once; every value goes in and out', () => {
  assert.equal(new Set(ORDER).size, 64); assert.equal(new Set(EFFECT.map((e) => e.name)).size, 64);
  for (const t of ORDER) {
    const d = P.start(t), shown = P.controls.map((p) => view(p, d)).filter((p) => !p.hidden);
    assert.equal(shown.length, EFFECT[t].slots.length); assert.deepEqual(P.fit(d), d); assert.equal(new Set(shown.map((p) => `${p.group} ${p.label}`)).size, shown.length, `${EFFECT[t].name}: names`);
    for (const p of shown) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v); assert.deepEqual(P.fit(e), e); }
  }
  const d = P.start(1, 'My sound'); patch.params[0].set(d, 47); assert.deepEqual(d, P.start(47, 'My sound'));
});
test('Magicstomp: blocks there and back; only whole ones are taken', () => {
  const l = M.currentPatch(P.start(13)); assert.deepEqual(l.map((m) => m.length), [15, 47, 142, 15]);
  assert.deepEqual([...l[0]], [0xf0, 0x43, 0x7d, 0x30, 0x55, 0x42, 0x39, 0x39, 0, 0, 0x30, 3, 0, 0x4d, 0xf7]);
  for (const m of l) assert.ok(m.slice(1, -1).every((v) => v < 128) && M.parse(m) && !def.neverSend(m));
  const [p] = M.collect(l); assert.deepEqual([p.n, p.data], [null, P.start(13)]); assert.deepEqual(patch.fromSyx(l), P.start(13));
  const x = Uint8Array.from(l[1]); x[20] ^= 1; assert.equal(M.parse(x), null); assert.ok(def.neverSend(x)); assert.deepEqual(M.collect([l[0], x, l[2], l[3]]), []); assert.equal(M.parse(l[1].slice(0, 30)), null);
});
test('Magicstomp: a sum of 0 comes as 80h from the unit: taken, and sent in the right form', () => {
  const d = P.start(9); for (let i = 0; M.storedPatch(d, 0)[1].at(-2); i++) { d[P.NAME + 11] = 0x20 + (i % 90); d[P.NAME + 10] = 0x20 + Math.floor(i / 90); }
  const l = M.storedPatch(d, 0), odd = Uint8Array.from(l[1]); odd[odd.length - 2] = 0x80;
  for (const m of [odd, odd.slice(0, -1), odd.slice(0, -2)]) { const [p] = M.collect([l[0], m, l[2], l[3]]); assert.deepEqual(p.data, d); assert.deepEqual(p.msgs[1], l[1]); }
  assert.ok(def.neverSend(odd)); assert.deepEqual(def.tidySend([l[0], odd, l[2], l[3]], { data: {} }), M.currentPatch(d));
});
test('Magicstomp: a change goes as one value once the unit has the patch; a new effect goes whole', () => {
  const s = session(), d = P.start(18), p = P.controls.find((q) => q.at[18]?.code === 'DPTH' || q.at[18]?.code === 'PMDP'), send = () => s.send(patch.sendParam(null, null, d, s.ctx));
  assert.equal(send().length, 4); assert.deepEqual(s.u.state.current, d); assert.equal(send(), null);
  writeParam(d, view(p, d), 3); const [m] = send(); assert.equal(m[3], 0x40); assert.deepEqual(s.u.state.current, d);
  patch.params[1].set(d, P.NONE); assert.deepEqual([...send()[0]], [0xf0, 0x43, 0x7d, 0x40, 0x55, 0x42, 0x20, 0, 2, 0, P.NONE, 0xf7]);
  d.set(patch.nameField.set(d, 'Ab')); assert.ok(patch.nameField.send(d, s.ctx).length); assert.ok(send().length); assert.deepEqual(s.u.state.current, d);
  patch.params[0].set(d, 0); assert.equal(send().length, 4); assert.deepEqual(s.u.state.current, d); assert.equal(patch.sendAll.memory, false);
});
test('Magicstomp: the 99 patches: read in order, stored only together', async () => {
  const s = session(); s.u.state.bank = bank();
  assert.equal(patch.slots.writable(0, s.ctx), false); assert.throws(() => patch.slots.store(0, 1, s.ctx, P.start(1)), /Read the patches first/);
  const names = []; await patch.slots.scanBank(api(s), 0, (i, n) => names.push(n)); assert.equal(names[98], 'Patch 99'); assert.ok(patch.slots.writable(0, s.ctx)); assert.deepEqual(s.state.bank, s.u.state.bank);
  const l = s.send(patch.slots.store(0, 4, s.ctx, P.start(1, 'New'))); assert.equal(l.length, 2 + 4 * COUNT); const want = bank(); want.set(P.start(1, 'New'), 4 * SIZE);
  assert.deepEqual(s.u.state.bank, want); assert.deepEqual(s.state.bank, want); assert.equal(patch.slots.names(0, s.ctx)[4], 'New'); assert.match(patch.slots.storeQuestion(0, 5, s.ctx, P.start(1)), /U06 \(now Patch 6\).*all 99/);
  assert.match(def.sendQuestion(l), /replaces all 99/); assert.equal(def.sendQuestion(M.currentPatch(P.start(1))), null);
  s.u.handle(M.requestPatch(5)); assert.ok(s.u.state.error, 'out of order: the unit stops');
});
test('Magicstomp: lists from a library: 99 patches are framed, one plays, a few go into the bank as read', () => {
  const ctx = { data: {} }, b = bank(), all = upTo(COUNT).flatMap((n) => M.storedPatch(b.subarray(n * SIZE, n * SIZE + SIZE), n));
  assert.deepEqual(def.tidySend(all, ctx), M.storeAll(b)); assert.deepEqual(def.tidySend(all.slice(0, 4), ctx), M.currentPatch(b.subarray(0, SIZE)));
  assert.deepEqual(def.tidySend(all.slice(0, 8), ctx), []); M.stateOf(ctx).bank = bank(13); const l = def.tidySend(all.slice(0, 8), ctx); assert.equal(P.typeOf(M.bankOf(l).subarray(SIZE)), 9); assert.equal(P.typeOf(M.bankOf(l).subarray(2 * SIZE)), 13);
  const items = def.libraryItems(all); assert.deepEqual([items.length, items[98].label, items[98].name], [COUNT, 'U99', 'Patch 99']);
  assert.equal(def.fullDump.length, COUNT); assert.ok(def.fullDump[3].expect(M.storedPatch(P.start(1), 3)) && !def.fullDump[3].expect(M.storedPatch(P.start(1), 2)));
});
test('Magicstomp: never sent: update parts, erase, writes into the sound processor, unknown effects', () => {
  const t = [...'UB99LFPg'].map((c) => c.charCodeAt(0)), H = [0xf0, 0x43, 0x7d];
  for (const m of [[0xf0, 0x7f, 0x43, 0x7d, 0, ...t, 1, 0xf7], [...H, 0, ...t, 1, 0xf7], [...H, 0x10, 0x50, 0x33, 1, 0xf7], [...H, 0x20, 1, 2, 0xf7], [...H, 0x30, 1, 2, 0xf7], [...M.valueMessage(AT.common, [0, 64])], [...M.valueMessage(AT.common + 3, [0])], [...M.block(AT.common, [0, 64, ...Array(30).fill(0)])], [...M.block(0x300163)]]) assert.ok(def.neverSend(Uint8Array.from(m)), m.slice(0, 9).join(' '));
  assert.equal(def.neverSend([0x90, 1, 2]), null);
});
test('Magicstomp: factory patches come from the user\'s update file', async () => {
  assert.ok(patch.slots.cannotRead(1)); await assert.rejects(patch.slots.fetch({ ctx: {} }, 1, 0), /Load from firmware/);
  const img = new Uint8Array(0x10000).fill(0x99); for (const t of upTo(64)) img.set(P.start(t), t * SIZE); img.set(P.start(1), 64 * SIZE); for (const n of upTo(COUNT)) img.set(P.start(ORDER[(n * 7) % 64], `F${n}`), 0x4000 + n * SIZE);
  for (const n of upTo(38)) img.set(P.start(2), (64 + n) * SIZE); // (the unit's other table is longer than 99, too)
  const hex = [...img].flatMap((v) => [...v.toString(16).toUpperCase().padStart(2, '0')].map((c) => c.charCodeAt(0))), file = []; for (let i = 0; i < hex.length; i += 236) file.push(0xf0, 0x7f, 0x43, 0x7d, 0, ...[...'UB99LFPg'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...hex.slice(i, i + 236), 1, 0xf7);
  def.firmware.use(await def.firmware.read([{ name: 'x.mid', bytes: Uint8Array.from(file) }]));
  try { assert.equal(patch.slots.cannotRead(1), null); assert.equal(patch.slots.names(1)[98], 'F98'); assert.deepEqual(await patch.slots.fetch({ ctx: {} }, 1, 2), P.start(ORDER[14], 'F2')); } finally { def.firmware.clear(); }
});
test('Magicstomp: the translator keeps its own patches exact and picks an effect for others', () => {
  for (const t of ORDER) assert.deepEqual(patch.fromCommon(patch.toCommon(P.start(t))).data, P.start(t));
  const of = (effects) => patch.fromCommon({ name: 'A', effects }, P.start(1)).data, name = (e) => EFFECT[P.typeOf(of(e))].name;
  assert.equal(name({ reverb: { seconds: 3 } }), 'Reverb'); assert.equal(patch.toCommon(of({ reverb: { seconds: 3, type: 'HALL' } })).effects.reverb.seconds, 3);
  assert.equal(patch.toCommon(of({ delay: { ms: 400, feedback: 0.4 } })).effects.delay.ms, 400); assert.equal(name({ chorus: {} }), 'Chorus'); assert.equal(name({ flanger: {} }), 'Flange'); assert.match(name({ distortion: {}, phaser: {} }), /Distortion Multi \(Phaser\)/);
  assert.equal(P.typeOf(of({})), 1);
});
test('Magicstomp: names of messages', () => {
  assert.equal(def.describe(M.requestPatch(6)), 'Magicstomp request for patch U07'); assert.match(def.describe(M.block(AT.allEnd)), /store/); assert.equal(def.describe([0x90, 1, 2]), null);
  assert.ok(def.gapAfter(M.block(AT.allEnd)) > 2000 && def.gapAfter(M.valueMessage(AT.own, [1, 1])) < 20);
});
