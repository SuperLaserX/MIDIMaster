// Waldorf Q and Q+: messages, parameters, the demo units, patterns, the library and the translators (with the Micro Q's). The units'
// own programs: waldorf-q-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import q from '../js/devices/defs/waldorf-q.js';
import plus from '../js/devices/defs/waldorf-qplus.js';
import { codec } from '../js/devices/defs/waldorf-q-codec.js';
import * as MQ from '../js/devices/defs/waldorf-microq-codec.js';
import * as T from '../js/devices/defs/waldorf-q-translate.js';
import * as TM from '../js/devices/defs/waldorf-microq-translate.js';
import { soundToQ, soundToMicroQ, multiToQ, multiToMicroQ } from '../js/devices/defs/waldorf-q-convert.js';
import { checkStored } from '../js/devices/generic/storecheck.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const EDITORS = [['Q', q, codec(false)], ['Q+', plus, codec(true)]];
const X = EDITORS[0][2];
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')}`); };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, key) => o.params.find((p) => p.key === key);
const objOf = (def) => (k) => def.objects.find((o) => o.key === k);
const obj = objOf(q);

function demo(def = q) {
  Object.assign(def._unit, { part: -1, chosen: false, drums: -1, link: 0, pattern: undefined });
  const sim = def.simulate(); const sent = [];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const loaded = new Set(); const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded, names: {} };
  const g = { ctx, loadedKeys: loaded, can: () => true, error: (e) => { throw e; }, client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, sent, g, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {} } };
}

test('every byte has a parameter with the OS\'s range; the starting data is inside; every value has a text', () => {
  for (const [name, def, Y] of EDITORS) for (const [key, K] of [['sound', 'Sound'], ['multi', 'Multi'], ['drum', 'Drum'], ['pattern', 'Pattern'], ['global', 'Global']]) {
    const o = objOf(def)(key); const init = Y[`init${K}`](); const check = Y[`${key}Check`];
    same(Y[`clean${K}`](init), init, key); assert.equal(o.size, init.length);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, key);
    for (let i = 0; i < o.size; i++) {
      const ps = o.params.filter((p) => p.offset === i);
      if (!ps.length) { assert.ok(o.params.some((p) => p.picks && p.offset === i - 1), `${name} ${key} byte ${i}`); continue; }
      const p = ps[0];
      if (p.set || p.dynamic || p.hidden || p.readOnly || (key === 'sound' && (i === 128 || i === 144)) || (key === 'drum' && (i === 288 || i === 304))) continue;
      const v = p.options ? p.options.map((x) => x[0] ?? x.value) : [p.min, p.max];
      same([Math.min(...v), Math.max(...v)], check(i), `${name} ${key} ${p.key} ${p.label}`);
    }
    for (const p of o.params) {
      const x = { ...p, ...(p.dynamic?.(init, {}) ?? {}) };
      if (p.hidden || x.hidden) continue;
      for (const v of x.options ? x.options.map((y) => y[0] ?? y.value) : [x.min, x.max]) { const t = formatParam(x, v); assert.ok(t && !/undefined|NaN/.test(t), `${key} ${p.key} ${v}: ${t}`); }
    }
  }
});

test('the taps of a TapDelay: sixteen levels and places in eleven bytes', () => {
  const o = obj('sound'); const d = X.initSound(); d[144] = 9;
  const ps = o.params.filter((p) => /^tap144_(level|pan)/.test(p.key)); assert.equal(ps.length, 32);
  for (const p of ps) writeParam(d, p, 0);
  ps.forEach((p, i) => writeParam(d, p, p.options ? i % 3 : i % 8));
  ps.forEach((p, i) => assert.equal(readParam(d, p), p.options ? i % 3 : i % 8, p.label));
  writeParam(d, param(o, 'tap144_duck'), 2); assert.equal(d[159] >> 5, 2); same(X.cleanSound(d), d);
  // the OS's packing: tap 1 is the highest digit to the base 24 of the first number
  const e = X.initSound(); for (const p of ps) writeParam(e, p, 0); writeParam(e, param(o, 'tap144_level1'), 1);
  assert.equal(e[149] | (e[150] << 7) | (e[151] << 14) | ((e[152] & 3) << 21), 24 ** 4);
  assert.equal(list(o.sendParam(param(o, 'tap144_level1'), 1, e, { deviceId: 0 }))[0].length, 393, 'with the whole sound');
});

test('messages: lengths, checksums with the location, the mode', () => {
  same(X.M.modeReq(1), [0xf0, 0x3e, 0x0f, 1, 7, 0, 0xf7]); same(X.M.mode(1, 9), [0xf0, 0x3e, 0x0f, 1, 0x17, 0, 9, 0xf7]);
  const raw = X.M.pattern(0, [0, 5], X.initPattern()); assert.equal(raw.length, 545); assert.equal(raw.at(-2), (5 + X.initPattern().reduce((a, b) => a + b, 0)) & 127);
  assert.equal(X.parse(raw).id, X.ID.pattern); raw[30] ^= 1; assert.equal(X.parse(raw), null);
  assert.equal(EDITORS[1][2].M.global(0, EDITORS[1][2].initGlobal()).length, 81); assert.equal(X.M.global(0, X.initGlobal()).length, 207);
});

for (const [name, def] of EDITORS) test(`${name}: sounds, multis, drum maps, patterns, settings: read, changed, stored, checked`, async () => {
  const o = objOf(def); const { sim, api, send, g } = demo(def);
  const s = o('sound'); const m = o('multi'); const pat = o('pattern');
  let d = await s.fetch(api); same(d, sim.state.sounds[0]);
  d[78] = 70; send(s.sendParam(param(s, 's78'), 70, d, api.ctx)); writeParam(d, param(s, 's126'), 142); send(s.sendParam(param(s, 's126'), 142, d, api.ctx)); same(sim.state.sound, d);
  same(await s.slots.fetch(api, 1, 40), sim.state.sounds[140]); same(sim.state.sound, sim.state.sounds[140]);
  same(await m.fetch(api), sim.state.multi); assert.equal(sim.state.mode, 0);
  const open = await pat.slots.fetch(api, 0, 6); same(open, sim.state.patterns[7]); assert.deepEqual(pat.sendParam(pat.params[0], 0, open, api.ctx), [], 'Sound mode');
  const x = await m.slots.fetch(api, 0, 7); assert.equal(sim.state.mode, 1); assert.ok(m.multi.on(0, x)); assert.ok(!m.multi.on(9, x));
  const mute = param(m, 'i2_engine'); writeParam(x, mute, 1); send(m.sendParam(mute, 1, x, api.ctx)); const pb = param(m, 'i2_msg0'); assert.equal(readParam(x, pb), 1); writeParam(x, pb, 0); send(m.sendParam(pb, 0, x, api.ctx));
  same(sim.state.multi, x); assert.equal(x[X.instAt(2) + 16] & 1, 1);
  await assert.rejects(pat.fetch(api), /plays no pattern/);
  d = await pat.slots.fetch(api, 0, 98); assert.equal(sim.state.multi[X.instAt(0) + 11], 99); writeParam(d, param(pat, 'p24'), 9); send(pat.sendParam(param(pat, 'p24'), 9, d, api.ctx)); same(sim.state.patterns[99], d); same(await pat.fetch(api), d);
  for (const [key, b, i, get] of [['sound', 1, 5, () => sim.state.sounds[105]], ['multi', 0, 3, () => sim.state.multis[3]], ['drum', 0, 6, () => sim.state.drums[6]], ['pattern', 0, 6, () => sim.state.patterns[7]]]) {
    const e = o(key); const data = e.init(); e.setName(data, 'Kept'); const store = async () => { send(e.slots.store(b, i, api.ctx, data)); };
    sim.state.loseStores = 1; await store(); assert.equal(await checkStored(g, e, b, i, data, store), true, key); same(get(), data, key);
    sim.state.loseStores = 2; const other = Uint8Array.from(data); e.setName(other, 'Lost'); const lost = async () => { send(e.slots.store(b, i, api.ctx, other)); };
    await lost(); assert.equal(await checkStored(g, e, b, i, other, lost), false, `${key}: lost twice`);
  }
  const gl = o('global'); const y = await gl.fetch(api); y[72] = 77; send(gl.sendParam(param(gl, 'g72'), 77, y, api.ctx)); same(await gl.fetch(api), y);
  assert.equal(!!param(gl, 'g73') && !param(gl, 'g73').readOnly, name === 'Q+');
});

test('complete dump, library, sending it back', () => {
  const { sim } = demo(); const steps = q.fullDump.filter((s) => !s.optional);
  const raws = steps.map((s) => { const out = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0x7f }))); assert.ok(out && s.accept(Uint8Array.from(out[0])), s.label); return Uint8Array.from(out[0]); });
  same([...new Set(steps.map((s) => s.entry))], ['Global settings', 'Sounds A', 'Sounds B', 'Sounds C', 'Drum maps', 'Patterns', 'Multis']);
  const items = q.libraryItems(raws); same(['sound', 'multi', 'drum', 'pattern', 'global'].map((o) => items.filter((i) => i.object === o).length), [300, 100, 20, 100, 1]);
  assert.equal(items.find((i) => i.object === 'pattern').label, 'Pattern 001');
  const other = q.simulate();
  for (const r of raws) {
    assert.ok(q.recognise(r)); assert.match(q.describe(r), /^Q /);
    const [store, ask] = q.rewriteOnSend(r, { deviceId: 0x7f }) || [r]; other.handle(Uint8Array.from(store));
    if (ask) { const w = q.awaitOnSend(Uint8Array.from(ask)); const a = Uint8Array.from(other.handle(Uint8Array.from(ask))[0]); assert.ok(w.answer(a) && w.ok(a)); }
  }
  same(other.state.patterns[100], sim.state.patterns[100]);
});

test('translators: exact between Q and Q+; Micro Q sounds both ways; the shared model otherwise', () => {
  const { sim } = demo();
  const d = sim.state.sounds[17]; same(T.soundFromCommon(T.soundToCommon(d)).data, d);
  const m = MQ.initSound(); m[8] = 5; m[24] = m[40] = 1; // off comes back as a Pulse of level 0
  m[63] = m[65] = 0; m[80] = 40; m[286] = 20; m[287] = 80; m[285] = 32; m[144] = 8;
  const taken = T.soundFromCommon(TM.soundToCommon(m)).data; same(taken, soundToQ(m)); same([taken[8], taken[80], taken[286], taken[287], taken[144]], [4, 83, 44, 21, 8]);
  const back = soundToMicroQ(taken); same(back.data, m); assert.deepEqual(back.lost, []);
  same(TM.soundFromCommon(T.soundToCommon(taken)).data, m);
  const e = Uint8Array.from(taken); e[144] = 9; e[145] = 50; e[77] = 11; assert.deepEqual(TM.soundFromCommon(T.soundToCommon(e)).report.dropped, ['PPG LP filter', 'TapDelay']);
  const c = T.soundToCommon(d); delete c.extra; const r = T.soundFromCommon(c); same(X.cleanSound(r.data), r.data); for (const b of [8, 24, 61, 63, 77, 78, 211]) assert.ok(Math.abs(r.data[b] - d[b]) <= 1, `byte ${b}`);
  const mm = sim.state.multis[2]; same(T.multiFromCommon(T.multiToCommon(mm)).data, mm); same(multiToQ(multiToMicroQ(mm).data).slice(32, 40), mm.slice(32, 40).map((v, i) => (i === 7 ? (v & 3) | 4 : v)));
  const k = sim.state.drums[1]; same(T.drumFromCommon(T.drumToCommon(k)).data, k);
});

test('a sound to the edit buffer: no Sound mode message to a unit that is in Sound mode', async () => {
  const { api } = demo(); const s = q.objects.find((o) => o.key === 'sound'); const m = q.objects.find((o) => o.key === 'multi');
  const ids = () => s.sendAll.build(X.initSound(), api.ctx).map((b) => b[4]);
  await s.fetch(api); s.target.set('-1');
  same(ids(), [0x10]); same(ids(), [0x10]);
  m.sendAll.build(X.initMulti(), api.ctx); same(ids(), [0x17, 0x10]); same(ids(), [0x10]);
  const g = q.objects.find((o) => o.key === 'global'); g.sendAll.build(X.initGlobal(), api.ctx); same(ids(), [1, 0x17, 0x10]); // not known: through Multi mode
  q.rewriteOnSend(Uint8Array.from(X.M.multi(0x7f, [0, 3], X.initMulti())), api.ctx); same(ids(), [0x17, 0x10]);
  assert.equal(q.gapAfter(Uint8Array.from(X.M.multiParam(0x7f, 40, 1))), 8);
});

test('opening a multi leaves the one before as it was', async () => {
  const { api, sim } = demo(); const m = q.objects.find((o) => o.key === 'multi'); const g = q.objects.find((o) => o.key === 'global');
  const was = sim.state.multis.map((d) => Uint8Array.from(d)); const rx = (await g.fetch(api))[21];
  for (const i of [5, 0, 99]) { same(await m.slots.fetch(api, 0, i), was[i]); same(await m.fetch(api), was[i]); }
  sim.state.multis.forEach((d, i) => same(d, was[i], `multi ${i}`)); assert.equal((await g.fetch(api))[21], rx);
});

test('the filter types: sent with the whole sound; the analog ones are the Q+\'s', async () => {
  const [a, b] = [q, plus].map((d) => d.objects.find((o) => o.key === 'sound')); const type = (o) => o.params.find((p) => p.offset === 77);
  assert.deepEqual(type(a).options.at(-1), [11, 'PPG LP']); assert.deepEqual(type(b).options.slice(-2), [[12, 'Analog 24db LP'], [13, 'Analog 12db LP']]);
  const d = X.initSound(); d[77] = 13; d[97] = 12; const XP = codec(true);
  const { api } = demo(plus); await b.fetch(api); b.target.set('-1');
  const out = [b.sendParam(type(b), 13, d, api.ctx)].flat(1); const m = XP.parse(Uint8Array.from(out)); assert.equal(m.id, 0x10); same([m.data[79], m.data[99]], [13, 12]);
  const syx = Uint8Array.from(XP.M.sound(0x7f, XP.EDIT, d)); const of = (o) => o.fromSyx([syx]); same([of(b)[77], of(b)[97]], [13, 12]); same([of(a)[77], of(a)[97]], [2, 1], 'on a Q');
  assert.deepEqual(soundToMicroQ(d).lost, ['Analog filter']); same([soundToMicroQ(d).data[77], soundToMicroQ(d).data[97]], [2, 1]);
});

test('identity: a Q+ answers with its version, a Q does not', () => {
  const ask = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]; const id = Uint8Array.from(demo(plus).sim.handle(ask)[0]);
  assert.ok(plus.identity(id)); assert.ok(!q.identity(id)); assert.equal(demo(q).sim.handle(ask), null);
});
