// Yamaha QS300: the editor (js/devices/defs/yamaha-qs300*.js) against its simulator. The simulator and the messages are held to
// the unit's own operating system in tests/yamaha-qs300-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-qs300.js';
import * as F from '../js/devices/defs/yamaha-qs300-format.js';
import * as X from '../js/devices/defs/yamaha-qs300-xg.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const ctx = () => ({ deviceId: 0, data: {}, loaded: new Set() });
const obj = (key) => def.objects.find((o) => o.key === key);
const bytes = (x) => Array.from(x);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
/** A value of a setting other than the one it has. */
const another = (p, d) => { const v = view(p, d), now = readParam(d, v); if (v.options) { const o = v.options.map((x) => x[0]).filter((x) => x !== now); return o[rnd(o.length)]; } const r = paramRange(v); let x = now; while (x === now) x = r.min + rnd(r.max - r.min + 1); return x; };

/** A client on a simulator. The answers to sendNow go to the request that is open, as on the cable. */
function unit() {
  const sim = def.simulate(), sent = [], g = { ctx: ctx(), setBusy() {} };
  g.client = {
    sendNow: (m) => { sent.push(bytes(m)); g.client.queue.push(...(sim.handle(Uint8Array.from(m)) ?? [])); },
    queue: [],
    async request(m, o) {
      g.client.queue = []; g.client.sendNow(m);
      while (g.client.queue.length) { const raw = Uint8Array.from(g.client.queue.shift()); if (o.match?.(null, raw)) return { raw }; }
      throw new Error('no answer');
    },
  };
  return { sim, g, sent, api: { g, ctx: g.ctx, send: (ms) => { for (const m of list(ms)) { sent.push(bytes(m)); sim.handle(Uint8Array.from(m)); } } } };
}

test('every object: read, .syx and back, whole send, equal; every value has its text', async () => {
  for (const o of def.objects) {
    const { api, sim } = unit(), d = await o.fetch(api);
    assert.equal(d.length, o.size, o.key);
    assert.deepEqual(bytes(o.fromSyx(splitSysex(Uint8Array.from(list(o.toSyx(d, ctx())).flatMap(bytes))))), bytes(d), `${o.key} .syx`);
    for (const p of o.params) { const v = view(p, d); if (v.hidden) continue; const x = readParam(d, v); if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key}: ${x}`); else { const r = paramRange(v); assert.ok(x >= r.min && x <= r.max && formatParam(v, x) !== '', `${p.key}: ${x}`); } }
    assert.equal(typeof o.sendAll.memory, 'boolean', o.key);
    const other = unit();
    for (const m of list(o.sendAll.build(d, ctx()))) { assert.equal(def.neverSend(m), null); other.sim.handle(Uint8Array.from(m)); }
    assert.deepEqual(bytes(await o.fetch(other.api)), bytes(d), `${o.key}: sent whole, read back`);
  }
});

test('live edits: each setting goes to its own place in the unit', async () => {
  // parts and effects follow the couplings of the unit: the values of one change are compared in the emulator test
  for (const o of def.objects.filter((x) => !['parts', 'effects'].includes(x.key))) {
    const { api, sim } = unit(), d = await o.fetch(api), params = o.params.filter((p) => !p.readOnly);
    for (const p of params.length > 900 ? params.filter((_, i) => i % 3 === 0) : params) {
      const v = view(p, d);
      if (v.hidden) continue;
      const x = another(p, d);
      writeParam(d, v, x); p.after?.(d, x);
      for (const m of list(o.sendParam(p, x, d, { ...ctx(), data: { [o.key]: d } }))) sim.handle(Uint8Array.from(m));
    }
    assert.deepEqual(bytes(await o.fetch(api)), bytes(d), o.key);
  }
});

test('parts and effects: every setting has its message', () => {
  for (const key of ['parts', 'effects']) { const d = obj(key).init(); for (const p of obj(key).params) for (const m of list(obj(key).sendParam(p, 0, d, ctx()))) assert.ok(X.isXg(m) && !def.neverSend(m), p.key); }
});

test('a voice: name, elements, the element pool', async () => {
  const { sim, api } = unit(), V = obj('voice'), d = F.voiceInit();
  assert.equal(F.nameOf(F.setName(d, 'A name that is long')), 'A name tha');
  assert.equal(F.elementsOf(d), 1);
  d[F.ON_AT] = 5; d[F.elementAt(1) + 5] = 9;
  const s = V.slots;
  for (const m of list(s.store(0, 9, ctx(), d))) sim.handle(m);
  assert.notDeepEqual(bytes(await s.fetch(api, 0, 9)), bytes(d), 'an element that is off is not kept');
  assert.equal(await s.stored(api, 0, 9, d), true);
  // more elements than the unit has: the old voice stays, and the editor sees it
  const full = F.voiceInit(); full[F.ON_AT] = 15;
  let ok = 0;
  for (let i = 0; i < 128; i++) { sim.handle(F.bulk({}, F.userVoice(i), bytes(F.setName(full, `Full ${i}`)))); if (await s.stored(api, 0, i, F.setName(full, `Full ${i}`))) ok++; else break; }
  assert.ok(ok > 20 && ok < 128, `${ok}`);
  // the banks: a preset is played, then read
  assert.equal(V.slots.names(1).length, 128);
  assert.deepEqual(s.recall(1, 4, ctx()), [[0xb0, 0, 63], [0xb0, 32, 0], [0xc0, 4]]);
  assert.equal(F.nameOf(await s.fetch(api, 1, 4)), X.voiceName(63, 0, 4).replace(/^[A-Z][a-z] /, '').slice(0, 10));
  assert.equal(s.recall(0, 0, { ...ctx(), data: { system: null, utility: Object.assign(F.systemInit(), { [F.RECEIVE_AT]: 5 }) } })[0][0], 0xb5, 'the receive channel of the Voice page');
});

test('voice effects: only the settings of the type, its start values, all types', () => {
  const V = obj('voice'), d = F.voiceInit(), type = V.params.find((p) => p.key === 'fxtype');
  assert.equal(F.FX_TYPES.length, 44);
  for (const [v] of type.options) {
    writeParam(d, type, v); type.after(d);
    for (const p of V.params.filter((q) => /^fx\d$/.test(q.key))) {
      const w = view(p, d); if (w.hidden) continue;
      const r = paramRange(w), x = readParam(d, w); assert.ok(w.options ? w.options.some(([y]) => y === x) : x >= r.min && x <= r.max, `${formatParam(type, v)} ${w.label}: ${x}`);
      assert.doesNotMatch(w.label, /^Setting/);
    }
  }
});

test('XG answers: values under their own address, the variation type found again', async () => {
  for (const t of X.EFFECT_TYPES.variation) {
    const { sim, api } = unit(), d = X.effectsInit();
    d[0x40] = t[0]; d[0x41] = t[1]; X.loadType('variation', t, d);
    for (const m of X.objectMessages('effects', d, ctx())) sim.handle(m);
    const got = await T.readXg(api, 'effects');
    assert.deepEqual([got[0x40], got[0x41]], [t[0], t[1]], t[2]);
  }
  const raw = [0xf0, 0x43, 0, 0x4c, 0, 41, 8, 3, 0, ...Array(41).fill(1), 0xf7];
  assert.ok(X.parseAnswer(raw)); assert.equal(X.parseAnswer(raw.slice(0, -2)), null);
});

test('never sent: the test program, the display dump, requests that stop the unit', () => {
  for (const n of [0, 1]) for (const f of [def.neverSend, def.skipOnSend]) assert.match(f([0xf0, 0x43, 0x10, 0x18, 0x5a, n, 0xf7]), /test program/);
  for (const a of [[2, 1, 0x50], [8, 0, 1], [8, 16, 0], [0x32, 36, 0], [0x30, 0, 0], [6, 0, 0]]) assert.match(def.neverSend(X.xgRequest(ctx(), a)), /would stop/, a.join());
  const { sent, api } = unit();
  for (const o of def.objects) for (const s of X.STEPS[o.key] ?? []) for (const b of s.bytes(ctx())) assert.equal(def.neverSend(b), null);
  for (const r of def.requests) assert.equal(def.neverSend(r.bytes(ctx())), null, r.label);
  assert.match(def.skipOnSend(X.xgBulk(ctx(), [1, 0, 0], Array(14).fill(32))), /read only/);
  void sent; void api;
});

test('the complete dump: everything in it, as items, and back into another unit', async () => {
  const { sim, g } = unit(), results = [];
  sim.handle([0xf0, 0x43, 0x10, 0x4c, 8, 2, 0x0b, 33, 0xf7]); sim.handle([0xf0, 0x43, 0x10, 0x4b, 0x30, 40, 0x0f, 77, 0xf7]);
  for (const s of fullDumpSteps(def)) {
    const got = list(s.bytes(ctx())).flatMap((m) => { assert.equal(def.neverSend(m), null); return sim.handle(Uint8Array.from(m)) ?? []; }).map((m) => Uint8Array.from(m));
    for (const m of got) assert.ok(s.accept(m), s.label);
    assert.equal(got.length, s.expect, s.label);
    results.push({ label: s.label, step: s, messages: got, count: got.length });
  }
  def.afterFullDump({ results, ctx: g.ctx });
  const msgs = results.flatMap((r) => r.messages);
  assert.ok(msgs.every((m) => def.recognise(m) && !def.skipOnSend(m)));
  const items = def.libraryItems(msgs);
  assert.deepEqual([...new Set(items.map((x) => x.object))].sort(), ['drums', 'effects', 'kit', 'parts', 'system', 'utility', 'voice']);
  assert.equal(items.filter((x) => x.object === 'voice').length, 128);
  for (const it of items) assert.ok(obj(it.object).fromSyx(it.msgs), it.label);
  assert.match(def.sendQuestion(msgs).text, /128 user voices and the user drum kit/);
  assert.equal(def.sendQuestion([msgs[0]]), null);
  const back = def.tidySend(msgs), other = unit();
  for (const m of back) other.sim.handle(m);
  for (const o of def.objects) assert.deepEqual(bytes(await o.fetch(other.api)), bytes(await o.fetch({ g: { ...g, client: (unit.x = clientOn(sim)) }, ctx: g.ctx, send() {} })), o.key);
  function clientOn(s) { const c = { queue: [], sendNow: (m) => c.queue.push(...(s.handle(Uint8Array.from(m)) ?? [])), async request(m, o) { c.queue = []; c.sendNow(m); while (c.queue.length) { const raw = Uint8Array.from(c.queue.shift()); if (o.match?.(null, raw)) return { raw }; } throw new Error('no answer'); } }; return c; }
});

test('the shared model: the same unit exactly, another one by its sound', () => {
  const { sim } = unit();
  for (const n of [0, 1, 2, 3, 5]) {
    const d = sim.store.users[n], c = JSON.parse(JSON.stringify(obj('voice').toCommon(d)));
    assert.deepEqual(bytes(obj('voice').fromCommon(c, F.voiceInit()).data), bytes(d));
    delete c.extra;
    const r = obj('voice').fromCommon(c, F.voiceInit()), b = r.data;
    assert.equal(F.nameOf(b), F.nameOf(d));
    assert.equal(F.elementsOf(b), F.elementsOf(d));
    for (const a of [0, 1, 0x23, 0x47, 0x4a]) assert.ok(Math.abs(b[F.elementAt(0) + a] - d[F.elementAt(0) + a]) <= 1, `voice ${n} ${a}`);
    for (const p of obj('voice').params) { const v = view(p, b); if (v.hidden) continue; const x = readParam(b, v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= paramRange(v).min && x <= paramRange(v).max, `${p.key} ${x}`); }
  }
  const k = F.kitInit(); k[F.keyAt(36) + 2] = 50;
  const c = obj('kit').toCommon(k); assert.deepEqual(bytes(obj('kit').fromCommon(c, F.kitInit()).data), bytes(k));
  delete c.extra; assert.equal(obj('kit').fromCommon(c, F.kitInit()).data[F.keyAt(36) + 2], 50);
});

test('no factory content: the preset names are a list, the start voice and the demo are our own', () => {
  assert.equal(X.voiceOptions(63, 0).length, 128);
  assert.equal(F.nameOf(F.voiceInit()), 'Init');
  assert.equal(F.WAVES.length, new Set(F.WAVES.map((w) => w.value)).size);
});
