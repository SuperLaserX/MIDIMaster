// Roland JX-10 and MKS-70 (js/devices/defs/roland-superjx.js, roland-jx10.js, roland-mks70.js): the patch and its 48-byte
// record, messages, the cartridge, reading and storing in demo mode. tests/roland-superjx-emu.test.js checks the same
// against the units' own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fakedom.js';
import * as T from '../js/devices/defs/roland-jx-tone.js';
import * as S from '../js/devices/defs/roland-superjx.js';
import jx from '../js/devices/defs/roland-jx10.js';
import mks, { parse, iprMsg, toneMsg } from '../js/devices/defs/roland-mks70.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
const u8 = (l) => l.map((m) => Uint8Array.from(m)), obj = (def, k) => def.objects.find((o) => o.key === k), Q = (def, k) => obj(def, 'patch').params.find((p) => p.key === k);
/** A device page's context over the demo transport. */
function open(def, model) {
  const transport = new LoopbackTransport({ id: 'x', model, sysex: '41' }, def), names = {}, saved = [], said = [];
  const g = {
    entry: { id: `roland-${model}`, model }, def, transport, names, ctx: { channel: 0, loaded: new Set(), names: {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => { g.failed = e.message; }, objectData: {}, setObjectData: (k, d) => { g.objectData[k] = d; },
    setSlotName: (k, b, i, n) => { (names[`${k}${b}`] ??= [])[i] = n; }, client: { send: (m) => transport.send(m) }, host: { library: { put: async (e) => saved.push(e) } },
  };
  g.loadedKeys = g.ctx.loaded;
  return { g, st: transport.sim.state, sim: transport.sim, saved, said, api: { g, ctx: g.ctx, toast: (t) => said.push(t) }, give: (l) => l.forEach((m) => transport.sim.handle(Uint8Array.from(m))) };
}

test('Super JX patch: every value kept in its own place, in the page\'s form and in the 48 bytes', () => {
  for (const def of [jx, mks]) {
    const params = obj(def, 'patch').params, base = S.initPatch(); assert.deepEqual(S.tidyPatch(base), base); assert.deepEqual(S.unpack(S.pack(base)), base);
    for (const p of params) for (const v of values(p)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(S.unpack(S.pack(d)), d, `${p.key} ${v}`);
      for (const q of params) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
    }
    const keys = obj(def, 'patch').layout.flatMap((c) => c.rows.flatMap((r) => r.keys)); assert.deepEqual([...keys].sort(), params.map((p) => p.key).sort());
  }
  assert.equal(jx.objects[1].params.length - mks.objects[1].params.length, 8);
  assert.deepEqual([S.levelText(0), S.levelText(64), S.levelText(127), S.centredText(0), S.centredText(63), S.centredText(64), S.centredText(127), S.keyText(0), S.keyText(3), S.keyText(83)], ['0', '50', '99', '-50', '-0', '0', '+50', 'A0', 'C1', 'G#7']);
  assert.ok(S.PRESET_NAMES.length === 50 && S.PRESET_NAMES.every((n) => n.length <= 10));
  const bad = S.tidyPatch(new Uint8Array(S.PATCH).fill(255)); assert.deepEqual(S.tidyPatch(bad), bad); assert.deepEqual(S.unpack(S.pack(bad)), bad);
});

test('MKS-70 messages: tone B whole, the pairs of a patch, a low shift twice', () => {
  const ctx = { channel: 2, loaded: new Set() }, tone = obj(mks, 'tone'), patch = obj(mks, 'patch'), d = T.initTone(), cut = T.PARAMS.find((p) => p.key === 'cutoff');
  tone.target.set('a'); assert.deepEqual(tone.sendParam(cut, 90, d, ctx), [0xf0, 0x41, 0x36, 2, 0x24, 0x20, 1, 34, 90, 0xf7]);
  tone.target.set('b'); const b = tone.sendParam(cut, 90, d, ctx); assert.equal(b.length, 67); assert.deepEqual(b.slice(2, 7), [0x35, 2, 0x24, 0x20, 2]);
  assert.equal(tone.receive(toneMsg(0, 'a', d), d), null); assert.deepEqual(tone.receive(toneMsg(0, 'b', d), T.makeTone({ cutoff: 1 })), d); tone.target.set('a');
  const w = S.initPatch(), set = (k, v) => { const p = Q(mks, k); writeParam(w, p, v); return patch.sendParam(p, v, w, ctx); };
  tone.target.set('a'); tone.sendAll.build(d, ctx); mks._test.unit.now.b = null;
  assert.deepEqual(set('mode', 4).map((m) => [m[2], m[5], m.length]), [[0x35, 0x30, 61], [0x35, 0x20, 67]]); assert.deepEqual(set('mode', 0).map((m) => m.slice(7, -1)), [[24, 1], [24, 0]]); assert.deepEqual(set('mode', 3).map((m) => m.slice(7, -1)), [[24, 3]]); assert.deepEqual(set('bend', 4).slice(7, -1), [23, 0, 52, 1]); assert.deepEqual(set('bend', 3).slice(7, -1), [23, 96, 52, 0]); assert.deepEqual(set('bShift', -3).slice(7, -1), [39, 125]);
  const whole = set('aTone', 60); assert.equal(whole.length, 2); assert.equal(whole[0].length, 61); assert.deepEqual(whole[1].slice(7, -1), [39, 125]);
  assert.deepEqual(patch.receive(iprMsg(0, 0x30, 18, 9), w)[18], 9); assert.deepEqual(patch.fromSyx([S.storeMsg(0, 'patch', 5, S.pack(w))]), S.tidyPatch(w));
  assert.equal(mks.describe(S.storeMsg(0, 'patch', 9, S.pack(w))), 'MKS-70: store patch I-B2 "INIT PATCH" (channel 1)'); assert.equal(mks.describe(iprMsg(0, 0x20, 34, 9)), 'MKS-70 tone A: VCF FREQ 9 (channel 1)');
  for (const bad of [b.slice(0, -2), Object.assign(b.slice(), { 20: 200 }), Object.assign(b.slice(), { 4: 0x21 }), S.storeMsg(0, 'tone', 50, d)]) assert.equal(parse(bad), null);
  assert.equal(tone.slots.store(1, 0, ctx, d), null); assert.equal(patch.slots.store(1, 0, ctx, w), null); assert.deepEqual(patch.slots.recall(1, 3, ctx), [0xc2, 67]);
});

test('MKS-70 in demo mode: patches chosen from here, the bulk dump, storing', async () => {
  const x = open(mks, 'mks70'), { st, api, g } = x, tone = obj(mks, 'tone'), patch = obj(mks, 'patch');
  assert.deepEqual(await patch.slots.fetch(api, 0, 9), st.patches[9]); assert.deepEqual(g.objectData.tone, st.a); tone.target.set('b'); assert.deepEqual(await tone.fetch(api), st.b); tone.target.set('a');
  assert.deepEqual(await tone.slots.fetch(api, 0, st.patches[9][29]), st.a); await assert.rejects(tone.slots.fetch(api, 0, 48), /Read names/);
  const got = []; await tone.slots.scanBank(api, 0, (i, n) => { got[i] = n; }); assert.deepEqual(got, st.tones.map((d) => T.getName(d))); assert.match(x.said[0], /BULK DUMP/); assert.deepEqual(g.names.patch0, st.patches.map((d) => S.patchName(d)));
  assert.deepEqual(await patch.fetch(api), st.patch);
  const d = T.makeTone({ cutoff: 3 }, 'NEW'), w = S.initPatch(); x.give([tone.slots.store(0, 7, g.ctx, d), patch.slots.store(0, 63, g.ctx, w)]); assert.deepEqual(st.tones[7], d); assert.deepEqual(st.patches[63], w);
  assert.equal(tone.slots.names(1)[49], 'GOWESTVOX');
});

test('MKS-70: a bulk dump and panel choices go back as stores', () => {
  const x = open(mks, 'mks70'), dump = x.sim.panelDump(), items = mks.libraryItems(dump); assert.equal(items.length, 114); assert.equal(mks.panelDump.expect, 114);
  assert.ok(dump.every((m) => mks.recognise(m))); assert.deepEqual(items.flatMap((i) => i.msgs).map((m) => [...m]), dump.map((m) => [...m]));
  const one = mks.libraryItems([...x.sim.handle(Uint8Array.of(0xc0, 9)), ...x.sim.handle(Uint8Array.of(0xc0, 70))]);
  assert.deepEqual(one.map((i) => i.label), ['Patch I-B2', `Tone ${x.st.patches[9][29] + 1}`, `Tone ${x.st.patches[9][38] + 1}`, 'Patch C-A7', 'Tone', 'Tone']); assert.equal(one[0].msgs[0][2], 0x37); assert.equal(one[3].msgs[0][2], 0x35);
  const out = mks.tidySend([...one.flatMap((i) => i.msgs)], x.g.ctx); assert.equal(out.length, 3); assert.match(mks.sendQuestion(out, x.g.ctx), /2 tones and 1 patch /);
  // a cartridge read on a JX-10: its sounds one by one
  const cart = S.cartMsgs(0, S.demoCart()), parts = mks.libraryItems(cart); assert.equal(parts.length, 114); assert.match(mks.skipOnSend(cart[1]), /cartridge/);
  const y = open(mks, 'mks70'); y.st.tones.forEach((d) => d.fill(0)); y.give(parts.flatMap((i) => i.msgs)); assert.deepEqual(y.st, { ...x.st, a: y.st.a, b: y.st.b, patch: y.st.patch, at: y.st.at });
});

test('JX-10: the cartridge is read once, edited here and written whole', async () => {
  const x = open(jx, 'jx10'), { g, st, api } = x, tone = obj(jx, 'tone'), patch = obj(jx, 'patch');
  assert.equal(patch.slots.writable(0, g.ctx), false); assert.equal(patch.slots.store(0, 0, g.ctx, S.initPatch()), null); assert.match(jx.skipOnSend(S.storeMsg(0, 'tone', 1, T.initTone()), g.ctx), /read the cartridge/);
  const names = []; await tone.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(g.failed, undefined);
  assert.deepEqual(names, T.upTo(50).map((i) => T.getName(S.cartTone(st.cart, i)))); assert.equal(g.names.patch0.length, 64); assert.equal(patch.slots.writable(0, g.ctx), true);
  const was = st.cart.slice(), log = x.g.transport.log.length; assert.deepEqual(await patch.slots.fetch(api, 0, 5), S.unpack(S.cartPatch(was, 5))); assert.equal(x.g.transport.log.length, log); // from the copy
  const d = T.makeTone({ cutoff: 9 }, 'NEW'), w = S.initPatch(); writeParam(w, Q(jx, 'aSendPc'), 17);
  const msgs = [...tone.slots.store(0, 3, g.ctx, d), ...patch.slots.store(0, 60, g.ctx, w)], once = jx.tidySend(u8(msgs), g.ctx); assert.equal(msgs.length, 132); assert.equal(once.length, 66); assert.equal(jx.sendQuestion(once, g.ctx), null);
  x.give(once); const want = S.withPatch(S.withTone(was, 3, d), 60, S.pack(w)); assert.deepEqual(st.cart, want);
  // an MKS-70's sounds go into the image; the copy follows once the end is confirmed
  const more = jx.tidySend(u8([S.storeMsg(5, 'tone', 0, d)]), g.ctx), next = S.withTone(want, 0, d); assert.deepEqual(S.cartImages(more)[0], next); assert.match(jx.sendQuestion(more, g.ctx), /whole cartridge/);
  for (const m of more) { const wait = jx.awaitOnSend(m, g.ctx), [r] = x.sim.handle(m); assert.ok(wait.answer(r) && wait.ok(r)); } assert.deepEqual(st.cart, next); assert.deepEqual(await tone.slots.fetch(api, 0, 0), d);
  await jx.completeDump(g); assert.equal(x.saved.length, 1); const list = []; for (let i = 0, a = 0; i < x.saved[0].bytes.length; i++) if (x.saved[0].bytes[i] === 0xf7) { list.push(x.saved[0].bytes.slice(a, i + 1)); a = i + 1; }
  assert.deepEqual(S.cartImages(list), [next]); assert.equal(jx.libraryItems(list).length, 114); assert.equal(jx.describe(list[0]), 'JX-10: the cartridge follows (channel 1)');
  assert.deepEqual(patch.slots.recall(0, 9, g.ctx), [0xc0, 73]); await assert.rejects(tone.slots.fetch(api, 1, 0), /Load from firmware/);
});

test('Super JX cartridge: a damaged or foreign one is not taken', async () => {
  const im = S.demoCart(), msgs = S.cartMsgs(1, im); assert.equal(msgs[1].length, 263); assert.ok(S.blockOf(msgs[1])); assert.equal(S.blockOf(Object.assign(msgs[1].slice(), { 9: msgs[1][9] ^ 1 })), null);
  assert.equal(S.cartImages([...msgs.slice(0, 9), ...msgs.slice(10)]).length, 0); const bad = im.slice(); bad[0x1fff] = 0xa5; assert.equal(S.isCart(bad), false); assert.equal(S.cartImages(S.cartMsgs(0, bad)).length, 0);
  const x = open(jx, 'jx10'); x.st.cart = bad; await obj(jx, 'tone').slots.scanBank(x.api, 0, () => assert.fail('a name')); assert.match(x.g.failed, /holds no tones/);
});

test('Super JX presets: found in an EPROM image by their names', async () => {
  const image = new Uint8Array(0x8000).fill(0xff); assert.equal(S.findPresets(image), null);
  for (let i = 0; i < 50; i++) image.set(T.makeTone({ cutoff: i }, S.PRESET_NAMES[i]), 0x7000 + 59 * i);
  for (const def of [jx, mks]) { def._test.fw.use(S.findPresets(image)); try { assert.equal((await obj(def, 'tone').slots.fetch({}, 1, 33))[T.FIRST + 23], 33); } finally { def._test.fw.use(null); } }
});

test('Super JX translator: patches between the two units, others by meaning', () => {
  const w = S.initPatch(); for (const [k, v] of Object.entries({ mode: 1, bend: 4, splitUp: 40, splitLo: 39, bShift: -12, aTone: 70 })) writeParam(w, Q(mks, k), v);
  const c = obj(mks, 'patch').toCommon(w); assert.deepEqual(obj(mks, 'patch').fromCommon(c).data, w);
  const j = obj(jx, 'patch').fromCommon(c); assert.equal(readParam(j.data, Q(jx, 'bend')), 3); assert.match(j.report.approximated.join(), /12 as 7/);
  const e = obj(mks, 'patch').fromCommon({ ...c, extra: undefined, name: 'a "split"' }).data; for (const k of ['mode', 'splitUp', 'splitLo', 'bShift']) assert.equal(readParam(e, Q(mks, k)), readParam(w, Q(mks, k)), k); assert.equal(S.patchName(e), 'A SPLIT');
});
