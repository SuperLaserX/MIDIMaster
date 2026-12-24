// Roland SC-88Pro (roland-sc88pro.js) against its demo unit; the demo unit is held to the unit's own OS in
// tests/roland-sc88pro-emu.test.js.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { toBase64 } from '../js/core/mainlib/format.js';
import def, { SC } from '../js/devices/defs/roland-sc88pro.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x);
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
const obj = (key) => def.objects.find((o) => o.key === key), param = (o, key) => obj(o).params.find((p) => p.key === key);
const part = (m, b, a, mid = 0x10) => SC.PARTS.find((p) => p.module === m && p.block === b && p.a === a && p.mid === mid);

/** The app's own client; `answer(bytes)` gives the unit's reply messages. */
const clientOf = (answer) => {
  let hear = () => {};
  return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
};
const setup = () => {
  const sim = def.simulate(), client = clientOf((raw) => sim.handle(raw));
  const api = { g: { client, objectData: {}, loadedKeys: new Set() }, ctx, send: (m) => list(m).forEach((x) => assert.equal(sim.handle(u8(x)), null)), setData: (d) => { api.data = d; }, confirm: async () => true };
  return { sim, api };
};
/** An edit as the page makes it: sent, written, and what follows from it. */
const edit = (api, o, d, p, v) => { api.send(o.sendParam(p, v, d, ctx)); writeParam(d, p, v); p.after?.(d, v, ctx); };
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

test('sizes, ranges and texts: every byte has a parameter', () => {
  for (const o of def.objects) {
    const d = o.init(), used = new Set(), keys = new Set();
    assert.equal(d.length, o.size, o.key);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`);
      keys.add(p.key);
      for (let i = 0; i < (p.size ?? 1); i++) used.add(p.offset + i);
      const v = readParam(d, p), q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, x = u8(d);
      writeParam(x, p, q.options ? q.options.find(([y]) => y !== v)?.[0] ?? v : v === q.min ? v + 1 : v - 1);
      x.forEach((y, i) => { if (y !== d[i]) used.add(i); });
      assert.ok((q.help ?? '').length < 130, `${p.label}: help`);
      if (!q.readOnly && !q.hidden) assert.ok(q.options ? q.options.some(([y]) => y === v) : v >= q.min && v <= q.max, `${o.key} ${q.label} = ${v}`);
    }
    const boxes = [o.nameField ?? []].flat(), x = u8(d), y = u8(d);
    boxes.forEach((f) => { f.set(x, '~'.repeat(f.length)); f.set(y, 'a'.repeat(f.length)); });
    x.forEach((v, i) => { if (v !== y[i]) used.add(i); });
    assert.deepEqual([...Array(o.size).keys()].filter((i) => !used.has(i)), [], `${o.key}: bytes without a parameter`);
  }
});

test('the 64 effects: names, lists and numbers, drawings', () => {
  const o = obj('gsSystem'), type = param('gsSystem', 'fx0'), draw = o.groupInfo['Insertion effect'].draw, d = o.init();
  assert.equal(type.dynamic(d, ctx).options.length, 65 + 64);
  let count = 0, drawn = 0;
  for (const e of SC.fxs.EFFECTS) {
    const v = e.type[0] * 256 + e.type[1];
    writeParam(d, type, v); type.after(d, v, ctx);
    same(d.slice(SC.FX_AT + 3, SC.FX_AT + 23), e.start, e.name);
    for (let n = 1; n <= 20; n++) {
      const p = param('gsSystem', `fx${n + 2}`), q = p.dynamic(d, ctx), known = e.params.find(([k]) => k === n);
      assert.equal(!q.hidden, !!known, `${e.name} ${n}`);
      if (!known) continue;
      count++;
      const now = readParam(d, p);
      assert.equal(q.label, known[1]);
      if (q.options) { assert.ok(q.options.some(([x]) => x === now) && new Set(q.options.map(([, l]) => l)).size === q.options.length, `${e.name} ${q.label}`); } else assert.ok(now >= q.min && now <= q.max && formatParam({ ...p, ...q }, now), `${e.name} ${q.label}`);
    }
    if (draw({ data: d }).childNodes.length) drawn++;
  }
  assert.equal(count, 770);
  assert.equal(drawn, 30); // the combined ones: 21 in series, 9 side by side
});

test('reads, whole sends, the dump', async () => {
  const { sim, api } = setup();
  for (const o of def.objects) same(await o.fetch(api), o.init(), o.key);
  for (const o of def.objects) {
    const d = o.init();
    o.params.forEach((p, i) => { if (!p.readOnly && !p.options && !p.dynamic && i % 7 === 0) writeParam(d, p, p.min + (i % (p.max - p.min + 1))); });
    if (o.key === 'gsUserTone') SC.cur.tone = 130;
    if (o.key === 'gsUserEffect') { SC.cur.effect = 9; d[1] = 0x11; }
    if (o.key === 'gsUserPatch') SC.cur.patch = 4;
    for (const m of o.sendAll.build(d, ctx)) { assert.ok(m.length <= 138); api.send(m); }
    const back = await o.fetch(api);
    if (o.key === 'gsSystem') same(back.slice(0, 136), d.slice(0, 136), 'module A'); else same(back, d, o.key);
    if (o.slots) same(await o.slots.fetch(api, o.key === 'gsUserTone' ? 1 : 0, { gsUserTone: 2, gsUserEffect: 9, gsUserPatch: 4 }[o.key]), back, `${o.key} slot`);
  }
  for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
  const msgs = def.fullDump.flatMap((s) => sim.handle(u8(s.bytes(ctx))).map(u8)), items = def.libraryItems(msgs);
  assert.deepEqual(items.map((i) => i.key), ['gsParts', 'gsDrums', 'gsSystem', 'gsUserKits', 'gsUserTone130', 'gsUserEffect9', 'gsUserPatch4']);
  assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
  for (const i of items) if (i.object !== 'gsUserTone') same(i.data, await obj(i.object).fetch(api), i.key);
  for (const i of items.slice(5)) same(obj(i.object).fromSyx(i.msgs), i.data, `${i.key} messages`);
  for (const m of [SC.reset(ctx), SC.modeMessage(1, ctx), SC.textMessage('Hi', ctx), SC.loadPatch(true, 3, ctx)]) assert.ok(!def.recognise(u8(m)) && !def.isOwn(u8(m)) && def.describe(u8(m)));
  Object.assign(SC.cur, { tone: 0, effect: 0, patch: 0 });
});

test('effects and patches: edits, storing, loading', async () => {
  const { sim, api } = setup(), sys = obj('gsSystem'), fx = obj('gsUserEffect'), patch = obj('gsUserPatch'), parts = obj('gsParts');
  const s = await sys.fetch(api), S = (key, v) => { const p = param('gsSystem', key); edit(api, sys, s, p, v); };
  S('fx0', 0x0400); S('fx8', 101); S('fx23', 5); S('A_revMacro', 6); S('patchChannel', 3);
  same(await sys.fetch(api), s);
  api.send(SC.storeEffect(11, ctx));
  SC.cur.effect = 11;
  const e = await fx.fetch(api);
  assert.equal(fx.name(e), 'GTR Multi 1');
  assert.equal(e[8], 101);
  edit(api, fx, e, param('gsUserEffect', 'fx0'), 0x0110); same(await fx.fetch(api), e, 'a type brings its values');
  edit(api, fx, e, param('gsUserEffect', 'fx3'), 9); same(await fx.fetch(api), e);
  S('fx0', 0x400b); same(await sys.fetch(api), s, 'a user effect as the insertion effect');
  assert.equal(param('gsSystem', 'fx3').dynamic(s, ctx).label, 'Drive');
  const d = await parts.fetch(api);
  edit(api, parts, d, part(0, 1, 0), 24); edit(api, parts, d, part(0, 1, 0x22, 0x40), 1); edit(api, parts, d, part(0, 2, 2), 4);
  api.send(SC.storePatch(7, ctx));
  SC.cur.patch = 7;
  const p = await patch.fetch(api), P = (key) => param('gsUserPatch', key);
  assert.equal(readParam(p, P('p1_100')), 24);
  assert.equal(readParam(p, P('p2_102')), 4);
  for (const q of patch.params) if (!q.readOnly && !q.hidden && !q.dynamic) { const r = q.options ? q.options.at(-1)[0] : q.max; edit(api, patch, p, q, r); same(await patch.fetch(api), p, `${q.section} ${q.label}`); }
  api.send(patch.nameField.send(patch.nameField.set(p, 'Night Drive'), ctx));
  same(await patch.fetch(api), p);
  assert.equal(patch.name(p), 'Night Drive');
  api.send(patch.slots.recall(0, 7, ctx));
  const now = await sys.fetch(api);
  assert.equal(sys.name(now), 'Night Drive');
  assert.equal(readParam(now, param('gsSystem', 'fx31')), 1);
  assert.equal(sim.state.gs.ram[5], 7);
  Object.assign(SC.cur, { effect: 0, patch: 0 });
});

test('three tone maps, user instruments and drum sets', async () => {
  const { api } = setup(), parts = obj('gsParts'), d = parts.init(), live = async () => same(await parts.fetch(api), d);
  const options = (p) => p.dynamic(d, ctx).options, user = (l) => l.some(([v]) => v === 64 * 256);
  for (const map of [3, 2, 1]) {
    edit(api, parts, d, part(0, 1, 0, 0x40), map); await live();
    assert.equal(user(options(part(0, 1, 0))), map > 1);
    edit(api, parts, d, part(0, 0, 0, 0x40), map); await live();
    edit(api, parts, d, part(0, 0, 0), 24); await live();
    assert.equal(readParam(d, part(0, 0, 0x14)), map === 1 ? 0 : 1);
  }
  edit(api, parts, d, part(0, 2, 0x21, 0x40), 3); await live();
});

test('Head Library: every object back and forth, and with the SC-88 and the SC-55mkII', async () => {
  for (const o of def.objects) {
    const d = o.init(), c = o.toCommon(d);
    same(o.fromCommon(c, o.init()).data, d, o.key);
    const bare = { ...c }; delete bare.extra;
    const back = o.fromCommon(bare, o.init()).data;
    assert.equal(back.length, o.size);
    for (const p of o.params) { const q = p.dynamic ? { ...p, ...p.dynamic(back, ctx) } : p, v = readParam(back, p); if (!q.options && !q.readOnly && !q.hidden) assert.ok(v >= q.min && v <= q.max, `${o.key} ${p.label} ${v}`); }
  }
  const { objectFromPatch } = await import('../js/devices/patches.js');
  const load = async (x) => (await import(`../js/devices/defs/${x}.js`)).default;
  const move = async (from, to, key, change = () => {}) => {
    const [a, b] = [await load(from), await load(to)], oa = a.objects.find((o) => o.key === key), ob = b.objects.find((o) => o.key === key), d = oa.init();
    change(d);
    return { d, ob, ...objectFromPatch({ id: to }, b, ob, { device: { id: from }, kind: key, name: '', native: { bytes: toBase64(d) }, common: oa.toCommon(d) }, { mapping: [] }) };
  };
  const at = (r, m, b, a, mid = 0x10) => readParam(r.data, r.ob.params.find((p) => p.module === m && p.block === b && p.mid === mid && p.a === a));
  // the SC-88's own map stays the SC-88 map on the Pro
  let r = await move('roland-sc88', 'roland-sc88pro', 'gsParts', (d) => { d[SC.P(0, 1) + 1] = 48; d[SC.P(0, 3) + 0x12] = 0x55; });
  assert.deepEqual([at(r, 0, 1, 0), at(r, 0, 1, 1, 0x40), at(r, 0, 3, 0x32)], [48, 2, 0x55]);
  // a tone of the Pro's map goes to the SC-88 by name or number, in its own map
  r = await move('roland-sc88pro', 'roland-sc88', 'gsParts', (d) => { d[SC.P(0, 1) + 1] = 48; d[SC.X(0, 1) + 0x10] = 1; });
  assert.ok(at(r, 0, 1, 0, 0x40) === 2 && r.ob.params.find((p) => p.module === 0 && p.block === 1 && p.a === 0 && p.mid === 0x10).dynamic(r.data, ctx).options.every(([, l]) => !/no sound/.test(l)));
  for (const key of ['gsDrums', 'gsUserTone', 'gsUserKits']) { r = await move('roland-sc88', 'roland-sc88pro', key); same(r.data, r.d, key); }
  r = await move('roland-sc88pro', 'roland-sc88', 'gsUserKits');
  for (const s of [0, 1]) for (let n = 0; n < 128; n++) assert.ok(r.data[s * 1424 + 0x400 + n] < 3);
  r = await move('roland-sc88pro', 'roland-sc88', 'gsUserTone', (d) => { d.set([3, 0, 48]); });
  assert.equal(r.data[0], 2);
  r = await move('roland-sc88pro', 'roland-sc88', 'gsSystem', (d) => { d[0x2d] = 77; d[SC.FX_AT] = 1; });
  assert.deepEqual([r.data[0x2d], r.data[SC.FX_AT]], [77, 0]);
  r = await move('roland-sc88', 'roland-sc88pro', 'gsSystem', (d) => { d[0x2d] = 78; });
  same(r.data.slice(SC.FX_AT, SC.FX_AT + 32), obj('gsSystem').init().slice(SC.FX_AT, SC.FX_AT + 32));
  r = await move('roland-sc55mk2', 'roland-sc88pro', 'gsParts', (d) => { d[113] = 49; });
  assert.deepEqual([at(r, 0, 1, 0), at(r, 0, 1, 0, 0x40)], [49, 1]);
  // an effect of another family finds the nearest type
  const got = obj('gsUserEffect').fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Tube Drive' } } }, obj('gsUserEffect').init());
  assert.equal(obj('gsUserEffect').name(got.data), 'Distortion'.replace('Distortion', 'Overdrive'));
});

test('identity', async () => {
  const { identityTakes } = await import('../js/devices/identify.js');
  const [reply] = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
  assert.ok(identityTakes({ sysex: '41' }, def, reply));
  const vl = (await import('../js/devices/defs/roland-sc88vl.js')).default;
  assert.ok(!identityTakes({ sysex: '41' }, vl, reply));
});
