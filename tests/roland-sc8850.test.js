// Roland SC-8850 (roland-sc8850.js) against its demo unit; the demo unit is held to the unit's own OS in
// tests/roland-sc8850-emu.test.js.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { toBase64 } from '../js/core/mainlib/format.js';
import def, { SC } from '../js/devices/defs/roland-sc8850.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x);
/** The messages of a file. */
const split = (bytes) => { const out = []; let from = 0; bytes.forEach((b, i) => { if (b === 0xf7) { out.push(u8(bytes.slice(from, i + 1))); from = i + 1; } }); return out; };
const full = (data = {}) => ({ ...ctx, loaded: new Set(Object.keys(data)), data });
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
const edit = (api, o, d, p, v, c = ctx) => { api.send(o.sendParam(p, v, d, c)); writeParam(d, p, v); p.after?.(d, v, ctx); };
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
  assert.equal(type.options.length, 65);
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
  assert.equal(drawn, 30);
});

test('reads, whole sends, the dump', async () => {
  const { sim, api } = setup();
  for (const o of def.objects) same(await o.fetch(api), o.init(), o.key);
  const all = () => full(Object.fromEntries(['gsSystem', 'gsUserKits'].map((k) => [k, SC.gather(sim.state.gs.ram, k)])));
  for (const o of def.objects) {
    const d = o.init();
    o.params.forEach((p, i) => { if (!p.readOnly && !p.options && !p.dynamic && i % 7 === 0) writeParam(d, p, p.min + (i % (p.max - p.min + 1))); });
    if (o.key === 'gsUserTone') SC.cur.tone = 130;
    for (const m of o.sendAll.build(d, all())) { assert.ok(m.length <= 138); api.send(m); }
    const back = await o.fetch(api);
    same(back, d, o.key);
    if (o.slots) same(await o.slots.fetch(api, 1, 2), back, `${o.key} slot`);
  }
  for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
  const msgs = def.fullDump.flatMap((s) => sim.handle(u8(s.bytes(ctx))).map(u8)), items = def.libraryItems(msgs);
  assert.equal(msgs.length, 332);
  assert.deepEqual(items.map((i) => i.key), ['gsParts', 'gsDrums', 'gsSystem', 'gsUserKits', 'gsUserTone130']);
  assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
  for (const i of items) if (i.object !== 'gsUserTone') same(i.data, await obj(i.object).fetch(api), i.key);
  same(obj('gsUserTone').fromSyx(items[4].msgs), items[4].data);
  for (const o of def.objects) { const d = await o.fetch(api); same(o.fromSyx(split(o.toSyx(d, all()))), d, `${o.key} as a file`); }
  for (const m of [SC.reset(ctx), SC.textMessage('Hi', ctx)]) assert.ok(!def.recognise(u8(m)) && !def.isOwn(u8(m)) && def.describe(u8(m)));
  api.send(SC.reset(ctx)); // clears the user memories too
  for (const o of def.objects) if (o.key !== 'gsHidden') same(await o.fetch(api), o.init(), `${o.key} after a GS reset`); // that page: tests/roland-sc8850-hidden.test.js
  SC.cur.tone = 0;
});

test('groups C and D: bulk messages do what single ones do in A and B', async () => {
  const { sim, api } = setup(), parts = obj('gsParts'), drums = obj('gsDrums'), d = parts.init();
  const now = () => full({ gsSystem: SC.gather(sim.state.gs.ram, 'gsSystem'), gsUserKits: SC.gather(sim.state.gs.ram, 'gsUserKits') });
  const live = async (what) => same(await parts.fetch(api), d, what);
  const P = (m, b, label) => SC.PARTS.find((p) => p.module === m && p.block === b && p.label === label && !p.hidden);
  for (const m of [2, 3]) {
    for (const [b, label, v] of [[0, 'Delay', 77], [0, 'Fine tune', 9000], [0, 'Channel', 16], [0, 'MIDI input', 1], [3, 'Tone', 0x0130], [3, 'Fine tune', 100], [15, 'Channel', 4], [5, 'Part mode', 1], [6, 'Part mode', 2]]) { edit(api, parts, d, P(m, b, label), v, now()); await live(`${m} ${b} ${label}`); }
  }
  // a kit chosen for a drum part of C brings its values, as the unit does by itself in A
  edit(api, parts, d, P(0, 0, 'Tone'), 24, now()); edit(api, parts, d, P(2, 0, 'Tone'), 24, now()); await live('a kit');
  const table = (x, map) => x.subarray(map * (x.length / 8), (map + 1) * (x.length / 8));
  let maps = await drums.fetch(api);
  same(table(maps, 4), table(maps, 0));
  assert.ok(Buffer.compare(table(maps, 4), table(drums.init(), 4)));
  for (const p of drums.params.filter((q) => q.map === 5 && [36, 100].includes(q.note))) { edit(api, drums, maps, p, p.options ? p.options[1][0] : 33, now()); same(await drums.fetch(api), maps, p.label); }
  // the common settings are the same for all: nothing done to a part of C changes them
  same(SC.gather(sim.state.gs.ram, 'gsSystem'), obj('gsSystem').init());
});

test('four tone maps, user instruments and drum sets', async () => {
  const { api } = setup(), parts = obj('gsParts'), d = parts.init(), live = async () => same(await parts.fetch(api), d);
  const options = (p) => p.dynamic(d, ctx).options, user = (l) => l.some(([v]) => v === 64 * 256);
  assert.deepEqual([SC.TOP, def.objects.length], [4, 6]);
  for (const map of [4, 3, 2, 1]) {
    edit(api, parts, d, part(0, 1, 0, 0x40), map); await live();
    assert.equal(user(options(part(0, 1, 0))), map > 1);
    edit(api, parts, d, part(0, 0, 0, 0x40), map); await live();
    edit(api, parts, d, part(0, 0, 0), 24); await live();
    assert.equal(readParam(d, part(0, 0, 0x14)), map === 1 ? 0 : 1);
  }
});

test('a drum map stored as a user drum set', async () => {
  const { api, sim } = setup(), drums = obj('gsDrums'), store = drums.kit.actions.find((a) => /^Store/.test(a.label));
  const d = await drums.fetch(api), p = drums.params.find((q) => q.map === 0 && q.note === 36 && q.label.startsWith('Level'));
  edit(api, drums, d, p, 55);
  api.g.objectData = { gsDrums: d, gsParts: obj('gsParts').init() };
  await store.run({ ...api, form: async () => ({ to: 1 }) }, 0);
  const kit = (await obj('gsUserKits').fetch(api)).subarray(1424);
  assert.equal(kit[0x80 + 36], 55);
  assert.deepEqual([kit[0x400 + 36], kit[0x480 + 36], kit[0x500 + 36]], [4, 0, 36]); // from: tone map, kit, key
  assert.equal(sim.state.gs.ram.length, 0x8aa0);
});

test('Head Library: every object back and forth, and with the others of the family', async () => {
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
  for (const [id, own] of [['roland-sc88pro', 3], ['roland-sk88pro', 3], ['roland-sc88', 2]]) {
    // their own map stays that map here
    let r = await move(id, 'roland-sc8850', 'gsParts', (d) => { d[16 * 112 * 0 + 112 + 1] = 48; d[3 * 112 + 0x12] = 0x55; });
    assert.deepEqual([at(r, 0, 1, 0), at(r, 0, 1, 1, 0x40), at(r, 0, 3, 0x32)], [48, own, 0x55], id);
    // a tone of this unit's map goes there by name or number, in a map they have
    r = await move('roland-sc8850', id, 'gsParts', (d) => { d[SC.P(0, 1) + 1] = 48; d[SC.X(0, 1) + 0x10] = 1; });
    assert.ok(at(r, 0, 1, 0, 0x40) <= own && r.ob.params.find((p) => p.module === 0 && p.block === 1 && p.a === 0 && p.mid === 0x10).dynamic(r.data, ctx).options.every(([, l]) => !/no sound/.test(l)), id);
    for (const key of ['gsDrums', 'gsUserTone', 'gsUserKits', 'gsSystem']) {
      r = await move(id, 'roland-sc8850', key); assert.equal(r.data.length, obj(key).size, `${id} ${key}`);
      r = await move('roland-sc8850', id, key); assert.equal(r.data.length, r.ob.size, `${key} to ${id}`);
      for (const p of r.ob.params) { const q = p.dynamic ? { ...p, ...p.dynamic(r.data, ctx) } : p, v = readParam(r.data, p); if (!q.readOnly && !q.hidden) assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${id} ${key} ${p.label} ${v}`); }
    }
    r = await move('roland-sc8850', id, 'gsUserKits');
    for (const s of [0, 1]) for (let n = 0; n < 128; n++) assert.ok(r.data[s * 1424 + 0x400 + n] <= own);
  }
  // the insertion effect goes along to the units that have one
  let r = await move('roland-sc8850', 'roland-sc88pro', 'gsSystem', (d) => { const p = param('gsSystem', 'fx0'); writeParam(d, p, 0x0400); p.after(d, 0x0400, ctx); });
  assert.equal(readParam(r.data, r.ob.params.find((p) => p.key === 'fx0')), 0x0400);
  r = await move('roland-sc55mk2', 'roland-sc8850', 'gsParts', (d) => { d[113] = 49; });
  assert.deepEqual([at(r, 0, 1, 0), at(r, 0, 1, 0, 0x40)], [49, 1]);
});

test('identity', async () => {
  const { identityTakes } = await import('../js/devices/identify.js');
  const [reply] = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]));
  assert.ok(identityTakes({ sysex: '41' }, def, reply));
  for (const id of ['roland-sc88pro', 'roland-sk88pro', 'roland-sc88', 'roland-sc88vl']) {
    const other = (await import(`../js/devices/defs/${id}.js`)).default;
    assert.ok(!identityTakes({ sysex: '41' }, other, reply), id);
    const [theirs] = other.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])) ?? [];
    if (theirs) assert.ok(!identityTakes({ sysex: '41' }, def, theirs), id);
  }
});
