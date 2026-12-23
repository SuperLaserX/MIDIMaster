// Waldorf Microwave II / XT: messages, parameters, the demo unit, wavetables and translators. The unit's own program:
// waldorf-microwave2-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/waldorf-microwave2.js';
import xt from '../js/devices/defs/waldorf-microwavext.js';
import mw1 from '../js/devices/defs/waldorf-microwave.js';
import { soundName, multiName } from '../js/devices/defs/waldorf-microwave2-common.js';
import * as X from '../js/devices/defs/waldorf-microwave2-codec.js';
import * as P from '../js/devices/defs/waldorf-microwave2-params.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from '../js/devices/defs/waldorf-microwave2-translate.js';
import { formatParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';

const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);

function demo(of = def) {
  const sim = of.simulate();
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
const at = (params, offset) => params.filter((p) => p.offset === offset);

test('every byte has a parameter, the document\'s ranges, and the starting data is inside them', () => {
  for (const [params, size, check, init] of [[P.SOUND_PARAMS, X.SOUND, X.soundCheck, X.initSound()], [P.MULTI_PARAMS, X.MULTI, X.multiCheck, X.initMulti()], [P.GLOBAL_PARAMS, X.GLOBAL, X.globalCheck, X.initGlobal()]]) {
    for (let i = 0; i < size; i++) {
      const c = check(i);
      assert.ok(c, `range of ${i}`);
      assert.ok(init[i] >= c[0] && init[i] <= c[1], `start of ${i}: ${init[i]}`);
      const ps = at(params, i);
      if (!ps.length) { assert.equal((i - 32) % 28, 1, `byte ${i}`); continue; } // the sound number, with its bank
      if (ps.length > 1) { assert.ok(i >= 102 && i <= 105, `byte ${i}`); continue; }
      const p = ps[0];
      if (p.set || p.dynamic || p.hidden) continue;
      const v = p.options ? p.options.map((o) => o[0] ?? o.value) : [p.min, p.max];
      if (p.key === 's76') continue; // effects: 0-35 are taken, 11 exist
      same([Math.min(...v), Math.max(...v)], c, `${p.key} ${p.group} ${p.label}`);
    }
  }
  assert.equal(new Set(P.SOUND_PARAMS.map((p) => p.key)).size, P.SOUND_PARAMS.length);
  same([X.SOUND, X.MULTI], [X.soundCheck(255) && 256, X.multiCheck(255) && 256]);
  assert.equal(X.soundCheck(256), undefined);
  same(X.cleanSound(X.initSound()), X.initSound());
  same(X.cleanMulti(X.initMulti()), X.initMulti());
  assert.equal(soundName(X.initSound()), 'Init Sound V1.1');
  assert.equal(multiName(X.initMulti()), 'Init Multi V1.0');
});

test('every value has a text', () => {
  const d = X.initSound();
  for (const p of [...P.SOUND_PARAMS, ...P.MULTI_PARAMS, ...P.GLOBAL_PARAMS]) {
    if (p.hidden || p.set) continue;
    const c = p.options ? p.options.map((o) => o[0] ?? o.value) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
    for (const v of c) { const t = formatParam({ ...p, ...(p.dynamic?.(d, {}) ?? {}), hidden: false }, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); }
  }
});

test('messages: lengths, checksums, bare ones', () => {
  same(X.M.soundParam(5, 2, 200, 9), [0xf0, 0x3e, 0x0e, 5, 0x20, 2, 1, 72, 9, 0xf7]);
  same(X.M.modeReq(0x7f), [0xf0, 0x3e, 0x0e, 0x7f, 7, 0xf7]);
  same(X.M.soundReq(0, [1, 5]), [0xf0, 0x3e, 0x0e, 0, 0, 1, 5, 6, 0xf7]);
  const bad = X.M.sound(0, X.EDIT, X.initSound()); assert.ok(X.parse(bad)); bad[20] ^= 1;
  assert.equal(X.parse(bad), null);
  bad[bad.length - 2] = 0x7f; assert.ok(X.parse(bad), '7F is always taken');
  const l = Array.from({ length: 61 }, (_, i) => (i % 7 ? X.NO_WAVE : 1000 + i));
  same(X.positionsFrom(X.parse(X.M.table(0, 97, l)).data.slice(2)), l);
  assert.equal(X.slotName(0) + X.slotName(255), 'A001B128');
  assert.equal(mw1.recognise(X.M.sound(0, X.EDIT, X.initSound())), false, 'not a Microwave 1 message');
});

test('Sound mode: get, edit, name, open, store', async () => {
  const { sim, api, send, sent } = demo();
  const s = obj('sound');
  let d = await s.fetch(api);
  same(d, sim.state.sounds[0]);
  for (const o of [62, 200, 1]) { const p = at(P.SOUND_PARAMS, o)[0]; d[o] = 70; send(s.sendParam(p, 70, d, api.ctx)); assert.equal(sim.state.sound[o], 70); }
  const was = Uint8Array.from(d); s.setName(d, 'Hello'); send(s.nameField.send(d, api.ctx, was));
  assert.equal(soundName(sim.state.sound), 'Hello');
  d = await s.slots.fetch(api, 1, 40);
  same(d, sim.state.sounds[168]); same(sim.state.sound, d);
  assert.equal(await s.slots.fetchName(api, 1, 40), soundName(d));
  sim.state.global[4] = 9; // another MIDI channel: the program change goes there
  same(await s.slots.fetch(api, 0, 3), sim.state.sounds[3]);
  assert.ok(sent.some((m) => m[0] === 0xc7 && m[1] === 3));
  send(s.slots.store(1, 5, api.ctx, X.initSound()));
  same(sim.state.sounds[133], X.initSound());
  same(s.fromSyx([Uint8Array.from(s.toSyx(d, api.ctx))]), d);
});

test('Multi mode: the page follows the unit, the unit follows a choice', async () => {
  const { sim, api, send } = demo();
  const [s, m] = [obj('sound'), obj('multi')];
  const u = def._unit;
  try {
    u.part = -1; u.chosen = false;
    const d = await m.slots.fetch(api, 0, 7);
    assert.equal(sim.state.mode, 1); same(d, sim.state.multi);
    same(await s.fetch(api), sim.state.parts[0]);
    assert.equal(s.target.value(), 0, 'the page went to instrument 1');
    s.target.set('2');
    same(await s.slots.fetch(api, 1, 50), sim.state.sounds[178]);
    same([sim.state.multi[X.instAt(2)], sim.state.multi[X.instAt(2) + 1]], [1, 50]);
    const x = X.initSound(); x[62] = 9; send(s.sendAll.build(x, api.ctx));
    assert.equal(sim.state.parts[2][62], 9);
    assert.equal(s.receive(X.M.soundParam(0, 1, 62, 5), x), null, 'another instrument\'s change');
    assert.equal(s.receive(X.M.soundParam(0, 2, 200, 5), x)[200], 5);
    const p = P.MULTI_PARAMS.find((q) => q.key === 'i3_0'); p.set(d, 200); send(m.sendParam(p, 200, d, api.ctx));
    same([sim.state.multi[X.instAt(3)], sim.state.multi[X.instAt(3) + 1]], [1, 72]); same(sim.state.parts[3], sim.state.sounds[200]);
    d[5] = 80; send(m.sendParam(at(P.MULTI_PARAMS, 5)[0], 80, d, api.ctx)); assert.equal(sim.state.multi[5], 80);
    send(m.slots.store(0, 3, api.ctx, d)); same(sim.state.multis[3], d);
    s.target.set('-1');
    same(await s.fetch(api), sim.state.sound); assert.equal(sim.state.mode, 0, 'chosen: the unit went to Sound mode');
  } finally { u.part = -1; u.chosen = false; }
});

test('settings and wave positions: read, changed, written whole', async () => {
  const { sim, api, send } = demo();
  const change = async (key, param, v, where) => {
    const o = obj(key); const d = await o.fetch(api);
    const p = o.params.find((x) => x.key === param); if (p.set) p.set(d, v); else d[p.offset] = v;
    send(o.sendParam(p, v, d, api.ctx)); assert.equal(where(), v);
    same(o.fromSyx([Uint8Array.from(o.toSyx(d, api.ctx))]), d); send(o.sendAll.build(d, api.ctx)); same(await o.fetch(api), d);
  };
  await change('global', 'g4', 5, () => sim.state.global[4]);
  await change('global', 'g16', 60, () => sim.state.global[16]);
  await change('setup', 'p30', 299, () => sim.state.tables[0][30]);
});

test('complete dump: every request answered; the library finds every part', () => {
  const { sim } = demo();
  const raws = def.fullDump.map((s) => { const out = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0x7f }))); assert.ok(out && s.accept(Uint8Array.from(out[0])), s.label); return Uint8Array.from(out[0]); });
  const items = def.libraryItems(raws);
  same(['sound', 'multi', 'setup', 'global'].map((o) => items.filter((i) => i.object === o).length), [256, 128, 32, 1]);
  assert.equal(items.find((i) => i.object === 'setup').msgs.length, 3, 'a table comes with its waves');
  assert.equal(items.length, 256 + 128 + 32 + 1 + 250 - 64);
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  for (const r of raws) { assert.ok(def.recognise(r)); assert.ok(def.describe(r)); }
  assert.ok(def.requests.every((r) => def.isRequest(Uint8Array.from(r.bytes({ deviceId: 1 })))));
  const all = sim.handle(Uint8Array.from(X.M.soundReq(0x7f, X.ALL)))[0];
  assert.equal(def.libraryItems([Uint8Array.from(all)]).length, 256, 'all sounds in one message');
});

const shapes = (n, hook) => fitTable({ name: 't', frameLength: 128, frames: generate('harmonics', { from: 1, to: 30 }, { frames: n, frameLength: 128 }) }, hook).table;
test('wavetables: send writes only waves the other tables do not use, or nothing', async () => {
  const hook = wavetableHook(def);
  const { sim, g } = demo();
  const before = new Map(sim.state.waves);
  await hook.send(g, shapes(20, hook), 100);
  await new Promise((r) => setTimeout(r, 5));
  const now = [...sim.state.waves].filter(([n, w]) => w !== before.get(n)).map(([n]) => n);
  assert.equal(now.length, 20);
  assert.ok(now.every((n) => n >= 1064 || n === 1008 || n === 1009), now.join());
  const read = await hook.read(g, 100);
  assert.equal(read.frames.length, 20);
  sim.state.tables[5] = Array.from({ length: 61 }, (_, i) => 1064 + i); sim.state.tables[6] = Array.from({ length: 61 }, (_, i) => 1125 + i); sim.state.tables[7] = Array.from({ length: 61 }, (_, i) => 1186 + i);
  const was = JSON.stringify(sim.state.tables);
  await assert.rejects(hook.send(g, shapes(50, hook), 110), /50 different waves; \d+ are not used/);
  assert.equal(JSON.stringify(sim.state.tables), was);
  const [again] = hook.files[0].read(hook.files[0].write(read, { slot: 110 }).buffer);
  again.frames.forEach((f, i) => same(f, read.frames[i]));
});

test('translators: exact between Microwave IIs, the shared model otherwise', () => {
  const { sim } = demo();
  const d = sim.state.sounds[17];
  same(soundFromCommon(soundToCommon(d)).data, d);
  const c = soundToCommon(d); delete c.extra;
  const r = soundFromCommon(c);
  same(X.cleanSound(r.data), r.data);
  for (const b of [1, 2, 3, 12, 13, 14, 47, 48, 62, 63, 113, 114, 115, 116, 119, 120, 121, 122]) assert.ok(Math.abs(r.data[b] - d[b]) <= 1, `byte ${b}: ${d[b]} -> ${r.data[b]}`);
  const m = sim.state.multis[2];
  same(multiFromCommon(multiToCommon(m)).data, m);
  const p = multiToCommon(m); delete p.extra;
  const mm = multiFromCommon(p).data;
  for (const o of [2, 3, 4, 7, 8]) assert.equal(mm[X.instAt(1) + o], m[X.instAt(1) + o], `instrument byte ${o}`);
});

test('II and XT are told apart; unit setup texts fit', () => {
  const id = Uint8Array.from(demo(xt).sim.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]);
  assert.equal(X.identity(id).version, '2.33');
  for (const u of def.unitSetup) { assert.ok(u.name.length <= 50 && u.where.length <= 90 && u.need.length <= 80 && u.need.endsWith('.') && u.more.length <= 170); }
});
