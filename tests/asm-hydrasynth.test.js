// ASM Hydrasynth: messages, parameters, the demo unit behind the app's own client, dumps, library and translator.
// The unit's own OS: asm-hydrasynth-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import explorer from '../js/devices/defs/asm-hydrasynth-explorer.js';
import desktop from '../js/devices/defs/asm-hydrasynth-desktop.js';
import keyboard from '../js/devices/defs/asm-hydrasynth-keyboard.js';
import deluxe from '../js/devices/defs/asm-hydrasynth-deluxe.js';
import * as X from '../js/devices/defs/asm-hydrasynth-codec.js';
import * as P from '../js/devices/defs/asm-hydrasynth-params.js';
import { MULTI_PARAMS } from '../js/devices/defs/asm-hydrasynth-multi.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const MODELS = { Explorer: explorer, Desktop: desktop, Keyboard: keyboard, Deluxe: deluxe };
const obj = (def, k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const words = (d, but = [1]) => Array.from({ length: X.PATCH >> 1 }, (_, i) => (but.includes(i) ? 0 : X.word(d, 2 * i)));

function demo(def) {
  const sim = def.simulate(); const t = new Emitter(); const log = [];
  let tail = Promise.resolve();
  t.output = {};
  t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 });
  const ctx = { channel: 0, names: {} };
  const send = async (o) => { for (const m of list(o)) await client.send(m); await new Promise((r) => { setTimeout(r, 2); }); await tail; };
  return { st: sim.state, log, send, api: { g: { client, ctx, transport: t, objectData: {} }, ctx, send } };
}
const stores = (msgs) => msgs.map((m) => X.parse(m)).filter((m) => m?.cmd === X.CMD.store).map((m) => m.data[0]);

test('messages: framing, checksum, pieces', () => {
  const d = X.initPatch();
  const w = X.M.write(2, 5, d);
  assert.equal(w.length, X.PIECES);
  for (const m of w) same(m.slice(0, 6), [0xf0, 0, 0x20, 0x2b, 0, 0x6f]);
  const [j] = X.join(w); assert.equal(j.cmd, X.CMD.write); same(j.data.slice(0, 2), [2, 5]); same(j.data.slice(2), d);
  const bad = Uint8Array.from(w[0]); bad[20] = bad[20] === 65 ? 66 : 65; assert.equal(X.parse(bad), null, 'a wrong checksum');
  assert.ok(X.join(w.slice(0, 5)).every((m) => m.cmd !== X.CMD.write), 'an incomplete message is none');
  same(X.parse(explorer.answer(X.M.read(0, 0)) ?? X.M.got(0, 1)).data, [0, 1], 'only pieces are acknowledged');
  same(X.parse(explorer.answer(w[3])).data, [3, X.PIECES]);
  assert.deepEqual([X.slotName(0, 0), X.slotName(7, 127), X.slotName(8, 0), X.slotName(17, 127)], ['A001', 'H128', 'M1U 001', 'M5L 128']);
});

test('nothing goes to a place that does not exist', () => {
  for (const [name, def] of Object.entries(MODELS)) {
    const banks = name === 'Deluxe' ? 18 : 8; const M = X.messagesFor(banks);
    for (const [b, i] of [[banks, 0], [0, 128], [-1, 0], [255, 0], [0, NaN]]) for (const f of ['read', 'select', 'write']) assert.throws(() => M[f](b, i, X.initPatch()), `${name} ${f} ${b} ${i}`);
    const raw = X.messages([X.CMD.write, 0, banks, 0, ...X.initPatch()]);
    assert.ok(def.skipOnSend(raw[0]), name);
    for (const cmd of [X.CMD.hello, 0x40, 0xfff0, 0x0e]) assert.ok(def.skipOnSend(X.frame([cmd & 255, cmd >> 8, 0, 0])), `${name}: command ${cmd} never leaves a file`);
  }
});

test('parameters: keys, texts and ranges in every model', () => {
  for (const [name, def] of Object.entries(MODELS)) for (const o of def.objects) {
    if (o.key === 'scale') continue;
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${name} ${o.key}`);
    const d = o.init();
    for (const p of o.params) {
      const v = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
      if (v.hidden) continue;
      const { min, max } = paramRange(v); const vals = v.options ? v.options.map((x) => x[0]) : [min, max, (min + max) >> 1, readParam(d, v)];
      for (const x of vals) { const t = formatParam(v, x); assert.ok(t !== '' && t !== undefined && !/undefined|NaN/.test(t), `${name} ${p.key} ${p.group} ${p.label} ${x}: ${t}`); }
      if (v.options) assert.ok(vals.includes(readParam(d, v)), `${name} ${p.key}: starts at ${readParam(d, v)}`);
    }
  }
  const has = (d, g) => obj(d, 'sound').params.some((p) => p.ribbon) === g;
  assert.ok(has(explorer, false) && has(desktop, false) && has(keyboard, true) && has(deluxe, true), 'the ribbon');
  assert.deepEqual([explorer, deluxe].map((d) => obj(d, 'sound').params.find((p) => p.key === 'p4').max), [8, 16]);
});

test('an NRPN read back gives the value it was made from', () => {
  const def = deluxe; const s = obj(def, 'sound'); let n = 0;
  const base = s.init(); X.setWord(base, X.MATRIX.target, 19); X.setWord(base, X.MATRIX.source, 6);
  for (const p of s.params) {
    const v = { ...p, ...(p.dynamic?.(base) ?? {}) }; if (v.hidden || p.whole || p.noNrpn || p.route !== undefined) continue;
    const { min, max } = paramRange(v);
    for (const x of v.options ? v.options.map((o) => o[0]).slice(0, 5) : [min, max]) {
      const d = Uint8Array.from(base); writeParam(d, v, x); P.forget(d);
      const m = P.nrpnOf(v, d, 3); if (!m) continue;
      assert.ok(m.every((c) => c[0] === 0xb3 && c.every((b, i) => !i || b < 128)), p.key);
      const e = Uint8Array.from(base); const g = {}; for (const c of list(m)) { g[c[1]] = c[2]; if (c[1] === 38) P.applyNrpn(e, g[99], g[98], g[6], g[38]); }
      assert.equal(readParam(e, v), readParam(d, v), `${p.key} ${p.group} ${p.label} ${x}`); n++;
    }
  }
  assert.ok(n > 900, `${n} checked`);
});

for (const [name, def] of Object.entries(MODELS)) test(`${name}: the demo unit behind the client`, async () => {
  const { st, log, api, send } = demo(def);
  const s = obj(def, 'sound'); const banks = s.slots.banks.length;
  assert.equal(banks, name === 'Deluxe' ? 18 : 8);
  const d = await s.slots.fetch(api, 1, 7); same(words(d), words(st.patch(135)));
  await send([]); assert.equal(st.number, 135, 'opened on the unit too');
  const names = []; await s.slots.scanBank(api, 1, (i, n) => { names[i] = n; });
  assert.equal(names.length, 128); assert.equal(names[7], s.name(d));
  const p = s.params.find((x) => x.key === 'p143'); writeParam(d, p, 321); await send(s.sendParam(p, 321, d, api.ctx)); assert.equal(X.get(st.edit, 143), 321);
  s.setName(d, 'A name of sixteen chars'); assert.equal(s.name(d), 'A name of sixtee'); await send(s.nameField[0].send(d)); same(words(st.edit), words(d));
  await send(s.slots.store(7, 127, api.ctx, d)); same(words(st.patch(1023)), words(d)); assert.deepEqual(st.stored, [X.KEEP.bank]);
  for (const k of ['favourites', 'scale']) {
    const o = obj(def, k); const v = await o.fetch(api); assert.equal(v.length, o.size);
    writeParam(v, o.params[3], k === 'scale' ? -1234 : 77); await send(o.sendParam(o.params[3], 0, v, api.ctx)); same(await o.fetch(api), v, k);
    same(o.fromSyx(list(o.toSyx(v))), v);
  }
  const step = def.fullDump.find((x) => x.label === 'Patch C001'); await send(step.bytes());
  assert.ok(log.every((m) => m[0] !== 0xf0 || def.skipOnSend(m) !== 'message the editor does not know'));
  for (const x of st.stored) assert.ok(x <= 2);
});

test('Deluxe: a Multi and its sounds; what a store may keep', async () => {
  const { st, api, send, log } = demo(deluxe); const m = obj(deluxe, 'multi'); const s = obj(deluxe, 'sound');
  const d = await m.slots.fetch(api, 3, 9); same(d, st.multi(3 * 128 + 9));
  const names = []; await m.slots.scanBank(api, 3, (i, n) => { names[i] = n; }); assert.equal(names[9], m.name(d));
  writeParam(d, MULTI_PARAMS.find((p) => p.key === 'balance'), 100); m.setName(d, 'Two Sounds');
  await send(m.slots.store(3, 9, api.ctx, d)); same(st.multi(393), d); assert.deepEqual(st.stored, [0]);
  same(list(m.slots.recall(4, 5, { channel: 2 })).flat(), [0xb2, 0, 0, 0xb2, 32, 22, 0xc2, 5]);
  assert.equal(m.notLive, true);
  // `bank` after a sound of M1U-M5L alone would write the wrong blocks: everything is kept instead
  assert.deepEqual(stores(s.slots.store(8, 0, api.ctx, X.initPatch(true))), [X.KEEP.all]);
  assert.deepEqual(stores(s.slots.store(7, 0, api.ctx, X.initPatch(true))), [X.KEEP.bank]);
  const w = (b) => X.messagesFor(18).write(b, 0, X.initPatch(true)); const mm = (b) => X.messagesFor(18).setMulti(b, 0, d); const A = X.KEEP.all;
  for (const [msgs, want] of [[[...w(8)], A], [[...w(9), ...mm(1), ...w(14)], 0], [[...w(9), ...mm(2)], A], [[...w(1), ...w(1)], 0], [[...w(1), ...w(2)], A], [[...w(1), ...mm(1)], A], [[...mm(1), ...mm(2)], A], [[...w(1), ...X.M.setScale(0, new Uint8Array(X.SCALE))], A], [[...X.M.setScale(0, new Uint8Array(X.SCALE))], 2]]) {
    const out = deluxe.tidySend([...msgs, X.M.store(1), X.M.store(0)]);
    assert.deepEqual(stores(out), [want]); assert.equal(X.parse(out.at(-1)).cmd, X.CMD.store); assert.equal(out.length, msgs.length + 1);
  }
  assert.deepEqual(deluxe.tidySend([X.M.read(0, 0)]).length, 1, 'nothing written, nothing stored');
  // a sound of another model: the voices it does not have stay in the middle
  const e = s.fromSyx(X.M.load(X.initPatch(false))); for (let i = 1122; i < 1130; i++) assert.equal(X.get(e, i), 128);
  assert.ok(log.length);
});

test('filter type 10 of a stored patch is the unit\'s Vowel', () => {
  for (const def of Object.values(MODELS)) { const s = obj(def, 'sound'); const d = s.init(); X.set(d, 142, 10); assert.equal(X.get(s.fromSyx(X.M.load(d)), 142), 16); }
});

test('dumps: every step is answered; the library finds, opens and sends back every part', async () => {
  for (const [name, def] of Object.entries(MODELS)) {
    const { st } = demo(def); const sim = def.simulate();
    const steps = def.fullDump; const isD = name === 'Deluxe';
    assert.equal(steps.length, isD ? 2304 + 32 + 640 + 1 : 1024 + 32 + 1);
    assert.equal(new Set(steps.map((x) => x.entry)).size, isD ? 18 + 5 + 2 : 10);
    const pick = [0, 1, 1023, ...(isD ? [1024, 2303, 2336, 2975] : []), steps.length - 1, isD ? 2304 : 1024];
    const raws = [];
    for (const k of pick) {
      let next = [steps[k].bytes()]; let got = 0;
      while (next.length) { const out = next.flatMap((m) => sim.handle(m) ?? []); next = []; for (const x of out) { raws.push(x); if (steps[k].accept(x)) got++; const a = def.answer(x); if (a) next.push(a); } }
      assert.equal(got, steps[k].expect, `${name}: ${steps[k].label}`);
    }
    const items = def.libraryItems(raws);
    assert.equal(items.length, pick.length, name);
    assert.ok(items.every((i) => i.object && i.data && i.name), name);
    const first = items[0]; same(words(first.data), words(st.patch(0)));
    assert.ok(raws.filter((r) => X.pieceOf(X.parse(r))?.part === 0 || !X.pieceOf(X.parse(r))).every((r) => def.recognise(r)));
    for (const r of raws) { assert.match(def.describe(r), /^Hydrasynth/); assert.ok(def.isOwn(r)); }
    // sent back as they came: answers turned into writes
    const back = def.tidySend(raws.flatMap((r) => def.rewriteOnSend(r) ?? [r]).filter((r) => !def.skipOnSend(r)));
    const other = def.simulate(); other.state.patch(0).fill(0);
    for (const m of back) { const out = other.handle(m); const w = def.awaitOnSend(m); if (w) assert.ok(out.some((x) => w.answer(x)), 'acknowledged'); }
    same(words(other.state.patch(0)), words(st.patch(0)));
    assert.deepEqual(other.state.stored, [X.KEEP.all]);
    for (const i of items) { const o = obj(def, i.object); const x = i.msgs; assert.ok(x.length); if (o.fromSyx) same(o.fromSyx(list(o.toSyx(i.data))), i.data, i.label); }
  }
});

test('translator: a sound survives the way through the common form', () => {
  for (const def of Object.values(MODELS)) {
    const s = obj(def, 'sound'); const sim = def.simulate();
    for (const n of [0, 1, 6, 130]) {
      const d = sim.state.patch(n); const c = s.toCommon(d, {}); const e = s.fromCommon(c, {}); const back = e.data ?? e;
      assert.equal(s.name(back), s.name(d)); assert.equal(back.length, X.PATCH);
      for (const i of [143, 146, 228, 241, 244]) assert.ok(Math.abs(X.get(back, i) - X.get(d, i)) <= 24, `${n}: parameter ${i}: ${X.get(d, i)} came back as ${X.get(back, i)}`);
      for (let i = 1122; i < 1130; i++) if (def === deluxe) assert.equal(X.get(back, i), 128);
    }
  }
});

test('sounds from the Head Library go into their places with one store at the end', async () => {
  const { installFakeDom, settle, answer, change, openDialog } = await import('./helpers/fakedom.js');
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const { patchFromObject } = await import('../js/devices/patches.js');
  const { getDevice } = await import('../js/devices/registry.js');
  const { sendToDevice } = await import('../js/devices/generic/sendto.js');
  const restore = installFakeDom();
  try {
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const entry = getDevice('asm-hydrasynth-explorer'); const sim = explorer.simulate(); const s = obj(explorer, 'sound');
    await lib.addPatches(await lib.createSub('Sounds'), [3, 4, 5].map((n) => patchFromObject(entry, explorer, s, sim.state.patch(n))));
    const { log, api, st } = demo(deluxe); // an Explorer's sounds, taken as they are
    const errors = [];
    const g = {
      def: deluxe, entry: getDevice('asm-hydrasynth-deluxe'), host: { settings: { value: { midi: { bytesPerSecond: 3125 } } }, shell: { mainLibrary: async () => lib } },
      loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: api.ctx, connected: true, client: api.g.client, transport: api.g.transport,
      setObjectData() {}, emit() {}, nav() {}, error: (e) => errors.push(e), setSlotName() {}, setBusy() {},
    };
    const deluxeDef = { ...deluxe, gapAfter: () => 0 };
    const job = sendToDevice({ ...g, def: deluxeDef }, lib, await lib.allRows());
    await settle();
    const [mode, ...more] = openDialog().findAll((e) => e.tagName === 'SELECT');
    if (mode) change(mode, 'slots');
    await settle();
    assert.ok(more.length || mode, openDialog().textContent.slice(0, 300));
    await answer('Send');
    await job; await new Promise((r) => { setTimeout(r, 50); });
    assert.deepEqual(errors, []);
    assert.deepEqual(stores(log), [X.KEEP.bank]); assert.equal(X.parse(log.filter((m) => X.parse(m)?.cmd !== 0x17).at(-1)).cmd, X.CMD.store);
    const got = [0, 1, 2].map((i) => s.name(st.patch(i))).sort();
    assert.deepEqual(got, [3, 4, 5].map((n) => s.name(sim.state.patch(n))).sort());
    assert.equal(X.get(st.patch(0), 1122), 128);
  } finally { restore(); }
});
