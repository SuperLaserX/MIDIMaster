// Waldorf Micro Q: messages, parameters, the demo unit, the library and the translators. The unit's own program:
// waldorf-microq-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { soundName, multiName, drumName } from '../js/devices/defs/waldorf-microq.js';
import * as X from '../js/devices/defs/waldorf-microq-codec.js';
import * as P from '../js/devices/defs/waldorf-microq-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon, drumToCommon, drumFromCommon } from '../js/devices/defs/waldorf-microq-translate.js';
import { checkStored } from '../js/devices/generic/storecheck.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = '') => { const [x, y] = [Array.from(a), Array.from(b)]; assert.ok(x.length === y.length && x.every((v, i) => v === y[i]), `${what} got ${x.map((v, i) => (v === y[i] ? '' : `${i}: ${v} not ${y[i]}`)).filter(Boolean).slice(0, 12).join(', ')} (${x.length}, ${y.length})`); };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, key) => o.params.find((p) => p.key === key);

function demo() {
  const sim = def.simulate();
  const sent = [];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const loaded = new Set();
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded, names: {} };
  const g = {
    ctx, loadedKeys: loaded, can: () => true,
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
    error: (e) => { throw e; },
  };
  return { sim, sent, g, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {} } };
}
const reset = () => { Object.assign(def._unit, { part: -1, chosen: false, drums: -1, link: 0 }); };
const OBJECTS = [['sound', X.SOUND, X.soundCheck, X.initSound, X.cleanSound], ['multi', X.MULTI, X.multiCheck, X.initMulti, X.cleanMulti], ['drum', X.DRUM, X.drumCheck, X.initDrum, X.cleanDrum], ['global', X.GLOBAL, X.globalCheck, X.initGlobal, X.cleanGlobal]];

test('every byte has a parameter with the OS\'s range, and the starting data is inside', () => {
  for (const [key, size, check, init, clean] of OBJECTS) {
    const { params } = obj(key);
    same(clean(init()), init(), key);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, key);
    for (let i = 0; i < size; i++) {
      const ps = params.filter((p) => p.offset === i);
      if (!ps.length) { assert.ok(params.some((p) => p.picks && p.offset === i - 1), `${key} byte ${i}`); continue; } // a sound's number, with its bank
      const p = ps[0];
      if (p.set || p.dynamic || p.hidden || p.readOnly) continue;
      const v = p.options ? p.options.map((o) => o[0] ?? o.value) : [p.min, p.max];
      same([Math.min(...v), Math.max(...v)], check(i), `${key} ${p.key} ${p.group} ${p.label}`);
    }
  }
  assert.equal(soundName(X.initSound()), 'Init Sound V1.3');
  assert.equal(multiName(X.initMulti()), 'Free Multi V1.0');
  assert.equal(drumName(X.initDrum()), 'Init Drummap 1.0');
});

test('every value has a text; the effects\' values follow the type', () => {
  for (const [key, , , init] of OBJECTS) {
    const d = init();
    for (const p of obj(key).params) {
      if (p.hidden) continue;
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
      if (q.hidden) continue;
      const values = q.options ? q.options.map((o) => o[0] ?? o.value) : Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i);
      for (const v of values) { const t = formatParam(q, v); assert.ok(t && !/undefined|NaN/.test(t), `${key} ${p.key} ${v}: ${t}`); }
    }
  }
  const d = X.initSound();
  const shown = () => obj('sound').params.filter((p) => p.group === 'Effect 2' && !p.dynamic?.(d, {}).hidden).map((p) => p.dynamic?.(d, {}).label ?? p.label);
  d[144] = 0; same(shown(), ['Type', 'FX2 Mix']);
  d[144] = 7; d[153] = 0; same(shown(), ['Type', 'FX2 Mix', 'Length', 'Feedback', 'Cutoff', 'Clocked', 'Polarity', 'Auto Pan']);
  d[153] = 1; assert.ok(shown().includes('Tempo'));
});

test('the bit fields: voices, triggers, pattern steps', () => {
  const o = obj('sound'); const d = X.initSound();
  writeParam(d, param(o, 'suni'), 5); writeParam(d, param(o, 'salloc'), 1); assert.equal(d[58], 0x51);
  writeParam(d, param(o, 'st208'), 1); writeParam(d, param(o, 's208'), 4); assert.equal(d[208], 0x24);
  same([readParam(d, param(o, 's208')), readParam(d, param(o, 'st208'))], [4, 1]);
  same(X.cleanSound(d), d);
  writeParam(d, param(o, 'step3'), 6); writeParam(d, param(o, 'acc3'), 7); writeParam(d, param(o, 'gli3'), 1); assert.equal(d[329], 0x6f);
  writeParam(d, param(o, 'len16'), 0); writeParam(d, param(o, 'tim16'), 2); assert.equal(d[358], 2);
  assert.equal(list(o.sendParam(param(o, 'st208'), 1, d, { deviceId: 0 }))[0].length, 392, 'a trigger goes with the whole sound');
  assert.equal(list(o.sendParam(param(o, 's208'), 4, d, { deviceId: 0 }))[0].at(-2), 4);
});

test('messages: lengths and checksums', () => {
  same(X.M.soundParam(5, 2, 200, 9), [0xf0, 0x3e, 0x10, 5, 0x20, 2, 1, 72, 9, 0xf7]);
  same(X.M.soundReq(0x7f, [2, 99]), [0xf0, 0x3e, 0x10, 0x7f, 0, 2, 99, 0xf7]);
  for (const [make, id] of [[X.M.sound, 0x10], [X.M.multi, 0x11], [X.M.drum, 0x12]]) {
    const raw = make(0, [0, 3], { 0x10: X.initSound, 0x11: X.initMulti, 0x12: X.initDrum }[id]());
    assert.equal(X.parse(raw).id, id);
    raw[20] ^= 1; assert.equal(X.parse(raw), null); raw[raw.length - 2] = 0x7f; assert.ok(X.parse(raw), '7F is always taken');
  }
  assert.equal(X.soundSlot(0, 0) + X.soundSlot(3, 99) + X.multiSlot(0, 9) + X.multiSlot(1, 9) + X.drumSlot(0, 19) + X.drumSlot(1, 0), 'A001X100010X10D20E01');
});

test('Sound mode: get, edit, name, open, store', async () => {
  reset();
  const { sim, api, send, sent } = demo(); const s = obj('sound');
  let d = await s.fetch(api);
  same(d, sim.state.sounds[0]);
  d[78] = 70; send(s.sendParam(param(s, 's78'), 70, d, api.ctx)); assert.equal(sim.state.sound[78], 70);
  const [name, cat] = s.nameField;
  const was = Uint8Array.from(d); name.set(d, 'Hello'); send(name.send(d, api.ctx, was)); const was2 = Uint8Array.from(d); cat.set(d, 'Lead'); send(cat.send(d, api.ctx, was2));
  same(sim.state.sound, d); assert.equal(soundName(sim.state.sound), 'Hello');
  d = await s.slots.fetch(api, 1, 40);
  same(d, sim.state.sounds[140]); same(sim.state.sound, d, 'Rx PrgChg off: the data went to the edit buffer');
  sim.state.global[57] = 2; sim.state.global[24] = 8;
  same(await s.slots.fetch(api, 2, 3), sim.state.sounds[203]); assert.ok(sent.some((m) => m[0] === 0xc7 && m[1] === 3)); assert.equal(sim.state.global[17], 2);
  send(s.slots.store(1, 5, api.ctx, X.initSound())); same(sim.state.sounds[105], X.initSound());
  same(s.fromSyx([Uint8Array.from(s.toSyx(d, api.ctx))]), d);
  await assert.rejects(s.slots.fetch(api, 3, 0), /memory card/);
});

test('Multi mode: the page follows the unit, the unit follows a choice; reads put the mode back', async () => {
  reset();
  const { sim, api, send } = demo(); const [s, m] = [obj('sound'), obj('multi')];
  try {
    same(await m.fetch(api), sim.state.multi); assert.equal(sim.state.mode, 0, 'still in Sound mode'); assert.equal(await m.slots.fetchName(api, 0, 7), 'Demo multi 8'); assert.equal(sim.state.mode, 0);
    const d = await m.slots.fetch(api, 0, 7);
    assert.equal(sim.state.mode, 1); same(d, sim.state.multi);
    send(X.M.mode(0x7f, 1 | (5 << 1)));
    same(await s.fetch(api), sim.state.parts[5]); assert.equal(s.target.value(), 5, 'the page went to the unit\'s instrument');
    s.target.set('2');
    same(await s.slots.fetch(api, 1, 50), sim.state.sounds[150]); same(sim.state.multi.slice(142, 144), d.slice(142, 144), 'the instrument chosen on the unit keeps its sound');
    same([sim.state.multi[X.instAt(2)], sim.state.multi[X.instAt(2) + 1]], [1, 50]);
    assert.equal(s.receive(X.M.soundParam(0, 1, 78, 5), d.slice(0, 383)), null, 'another instrument\'s change');
    const p = param(m, 'i4_0'); writeParam(d, p, 250); send(m.sendParam(p, 250, d, api.ctx)); same(sim.state.parts[4], sim.state.sounds[250]);
    writeParam(d, p, 403); send(m.sendParam(p, 403, d, api.ctx)); same([d[X.instAt(4)], d[X.instAt(4) + 1]], [4, 3]);
    const dr = obj('drum'); same(await dr.fetch(api), sim.state.drums[3]);
    send(m.slots.store(0, 3, api.ctx, d)); same(sim.state.multis[3], d);
    const y = await s.fetch(api); for (const [k, v] of [['s129', 9], ['s145', 8], ['s78', 7]]) { y[param(s, k).offset] = v; send(s.sendParam(param(s, k), v, y, api.ctx)); } same(sim.state.parts[2], y, 'effect 2 of an instrument that is not linked');
    s.target.set('-1'); same(await s.fetch(api), sim.state.sound); assert.equal(sim.state.mode, 0);
  } finally { reset(); }
});

test('drum maps and settings: read, changed, stored', async () => {
  const { sim, api, send } = demo(); const d = obj('drum');
  await assert.rejects(d.fetch(api), /No instrument plays a drum map/);
  const x = await d.slots.fetch(api, 0, 4); same(x, sim.state.drums[4]);
  sim.handle(X.M.mode(0x7f, 1)); sim.handle(X.M.multiParam(0x7f, X.instAt(0), 4)); await d.slots.fetch(api, 0, 4); same(sim.state.drum, x, 'heard at once');
  const p = param(d, 'd9'); writeParam(x, p, 123); send(d.sendParam(p, 123, x, api.ctx)); same(sim.state.drum.slice(9, 11), [1, 23]);
  for (const [k, v] of [['d289', 99], ['d305', 98], ['d322', 7]]) { writeParam(x, param(d, k), v); send(d.sendParam(param(d, k), v, x, api.ctx)); assert.equal(sim.state.drum[param(d, k).offset], v); }
  send(d.slots.store(0, 6, api.ctx, x)); same(sim.state.drums[6], x);
  const g = obj('global'); const y = await g.fetch(api); y[34] = 77; send(g.sendParam(param(g, 'g34'), 77, y, api.ctx)); assert.equal(sim.state.global[34], 77);
  send(g.sendAll.build(y, api.ctx)); same((await g.fetch(api)).slice(22), y.slice(22));
});

test('a store the unit loses is seen, sent again and kept; a card place is not read back', async () => {
  const { sim, g, sent, send } = demo();
  for (const [key, b, i, list] of [['sound', 1, 5, () => sim.state.sounds[105]], ['multi', 0, 3, () => sim.state.multis[3]], ['drum', 0, 6, () => sim.state.drums[6]]]) {
    const o = obj(key); const d = o.init(); const before = Uint8Array.from(sim.state.sound);
    const store = async () => { send(o.slots.store(b, i, g.ctx, d)); };
    sim.state.loseStores = 1; await store();
    assert.notDeepEqual(Array.from(list()), Array.from(d), key);
    assert.equal(await checkStored(g, o, b, i, d, store), true, key); same(list(), d, key);
    sim.state.loseStores = 2; const e = Uint8Array.from(d); o.setName(e, 'Other'); const lost = async () => { send(o.slots.store(b, i, g.ctx, e)); };
    await lost(); assert.equal(await checkStored(g, o, b, i, e, lost), false, `${key}: lost twice`);
    same(sim.state.sound, before, 'the edit buffer is not touched');
    const n = sent.length; assert.equal(await o.slots.stored({ g, ctx: g.ctx }, key === 'sound' ? 3 : 1, 0, d), true); assert.equal(sent.length, n, 'nothing asked of the card');
  }
});

test('complete dump, library, and sending it back with each part checked', async () => {
  reset();
  const { sim } = demo();
  const steps = def.fullDump.filter((s) => !s.optional);
  const results = steps.map((s) => { const out = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0x7f }))); assert.ok(out && s.accept(Uint8Array.from(out[0])), s.label); return { label: s.label, messages: [Uint8Array.from(out[0])] }; });
  const raws = results.map((r) => r.messages[0]);
  assert.equal(sim.state.mode, 1); def.afterFullDump({ ctx: { deviceId: 0x7f }, results, send: (m) => sim.handle(Uint8Array.from(m)) }); assert.equal(sim.state.mode, 0, 'the mode is put back');
  const items = def.libraryItems(raws);
  same(['sound', 'multi', 'drum', 'global'].map((o) => items.filter((i) => i.object === o).length), [300, 100, 20, 1]);
  same([...new Set(steps.map((s) => s.entry))], ['Global settings', 'Sounds A', 'Sounds B', 'Sounds C', 'Drum maps', 'Multis']);
  for (const r of raws) { assert.ok(def.recognise(r)); assert.match(def.describe(r), /^Micro Q /); }
  assert.ok(def.requests.every((r) => def.isRequest(Uint8Array.from(r.bytes({ deviceId: 1 })))));
  const other = def.simulate();
  for (const r of raws) {
    const out = def.rewriteOnSend(r, { deviceId: 0x7f }) || [r];
    assert.equal(out.length, X.parse(r).id === X.ID.global ? 1 : 2);
    const [answer] = out.map((m) => other.handle(Uint8Array.from(m))).filter(Boolean);
    const wait = def.awaitOnSend(Uint8Array.from(out.at(-1)));
    if (out.length === 1) { assert.equal(wait, null); continue; }
    assert.ok(wait.answer(Uint8Array.from(answer[0])) && wait.ok(Uint8Array.from(answer[0])));
  }
  same(other.state.sounds[299], sim.state.sounds[299]);
  const [, q] = def.rewriteOnSend(raws[1], {}); // the old sound still there: the store was not kept
  assert.equal(def.awaitOnSend(Uint8Array.from(q)).ok(X.M.sound(0, [0, 0], X.initSound())), false);
  assert.equal(def.rewriteOnSend(Uint8Array.from(X.M.sound(0, [3, 0], X.initSound())), {}), null, 'a card place is not asked for');
  assert.equal(def.gapAfter(raws[1]), 60); assert.equal(def.gapAfter(Uint8Array.from(X.M.sound(0, X.EDIT, X.initSound()))), 0);
});

test('translators: exact between Micro Qs, the shared model otherwise', () => {
  const { sim } = demo();
  const d = sim.state.sounds[17];
  same(soundFromCommon(soundToCommon(d)).data, d);
  for (const n of [0, 1, 2, 3]) {
    const e = sim.state.sounds[n]; const c = soundToCommon(e); delete c.extra;
    const r = soundFromCommon(c).data;
    same(X.cleanSound(r), r);
    for (const b of [8, 9, 24, 40, 17, 18, 61, 63, 65, 77, 78, 80, 87, 121, 199, 201, 202, 205, 211, 213, 214, 217, 58, 160, 161, 128, 144]) {
      if ((b === 9 && e[8] !== 1) || (b === 8 && !e[8]) || (b === 24 && !e[24]) || (b === 40 && !e[40]) || (b === 144 && !e[145])) continue;
      const level = { 8: 61, 24: 63, 40: 65, 17: 63, 18: 63, 9: 61 }[b];
      if (level && !e[level]) continue;
      assert.ok(Math.abs(r[b] - e[b]) <= 1, `sound ${n} byte ${b}: ${e[b]} -> ${r[b]}`);
    }
  }
  const m = sim.state.multis[2]; same(multiFromCommon(multiToCommon(m)).data, m);
  const p = multiToCommon(m); delete p.extra; const mm = multiFromCommon(p).data;
  for (const o of [2, 3, 4, 8]) assert.equal(mm[X.instAt(1) + o], m[X.instAt(1) + o], `instrument byte ${o}`);
  const k = sim.state.drums[1]; same(drumFromCommon(drumToCommon(k)).data, k);
  const kk = drumToCommon(k); delete kk.extra; kk.notes[2].level = 0.5; assert.equal(drumFromCommon(kk).data[X.drumAt(2) + 6], 64);
});

test('identity', () => {
  const id = Uint8Array.from(demo().sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]);
  assert.equal(X.identity(id).version, '2.23'); assert.ok(def.identity(id));
});
