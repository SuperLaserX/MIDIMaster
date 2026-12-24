// Roland SC-88 and SC-88VL (roland-sc88-common.js) against their demo units; the demo units are held to the units' own OS
// in tests/roland-sc88-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { toBase64 } from '../js/core/mainlib/format.js';
import { DELAY_MS } from '../js/devices/defs/roland-sc88-common.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x);
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);

/** The app's own client; `answer(bytes)` gives the unit's reply messages. */
const clientOf = (answer) => {
  let hear = () => {};
  return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
};

for (const id of ['roland-sc88', 'roland-sc88vl']) {
  const { default: def, SC } = await import(`../js/devices/defs/${id}.js`);
  const obj = (key) => def.objects.find((o) => o.key === key);
  const part = (m, b, a, mid = 0x10) => SC.PARTS.find((p) => p.module === m && p.block === b && p.a === a && p.mid === mid);
  const setup = () => {
    const sim = def.simulate(), sent = [];
    const client = clientOf((raw) => sim.handle(raw));
    const api = { g: { client, objectData: {}, loadedKeys: new Set() }, ctx, send: (m) => list(m).forEach((x) => { sent.push(x); assert.equal(sim.handle(u8(x)), null); }), setData: (d) => { api.data = d; }, confirm: async () => true };
    return { sim, api, sent };
  };
  /** An edit as the page makes it: sent, written, and what follows from it. */
  const edit = (api, o, d, p, v) => { api.send(o.sendParam(p, v, d, ctx)); writeParam(d, p, v); p.after?.(d, v, ctx); };

  test(`${id}: sizes, ranges and texts`, () => {
    for (const o of def.objects) {
      const d = o.init(), used = new Set(), keys = new Set();
      assert.equal(d.length, o.size, o.key);
      for (const p of o.params) {
        assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`);
        keys.add(p.key);
        const x = u8(d), v = readParam(d, p), q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p;
        for (let i = 0; i < (p.size ?? 1); i++) used.add(p.offset + i);
        writeParam(x, p, q.options ? q.options.find(([y]) => y !== v)?.[0] ?? v : v === q.min ? v + 1 : v - 1);
        x.forEach((y, i) => { if (y !== d[i]) used.add(i); });
        assert.ok((p.help ?? '').length < 130, `${p.label}: help`);
        if (!p.readOnly) assert.ok(q.options ? q.options.some(([y]) => y === v) : v >= p.min && v <= p.max, `${o.key} ${p.label} = ${v}`);
      }
      const boxes = [o.nameField ?? []].flat(), x = u8(d), y = u8(d);
      boxes.forEach((f) => { f.set(x, '~'.repeat(f.length)); f.set(y, 'a'.repeat(f.length)); });
      x.forEach((v, i) => { if (v !== y[i]) used.add(i); });
      assert.equal(used.size, o.size, `${o.key}: bytes without a parameter`);
    }
    assert.equal(DELAY_MS.length, 115);
    assert.deepEqual([DELAY_MS[0], DELAY_MS[19], DELAY_MS[34], DELAY_MS[44], DELAY_MS[69], DELAY_MS[96], DELAY_MS[114]].map((x) => +x.toFixed(1)), [0.1, 2, 5, 10, 50, 340, 1000]);
  });

  test(`${id}: reads, whole sends, the dump`, async () => {
    const { sim, api } = setup();
    for (const o of def.objects) same(await o.fetch(api), o.init(), o.key);
    for (const o of def.objects) {
      const d = o.init();
      o.params.forEach((p, i) => { if (!p.readOnly && !p.options && i % 7 === 0) writeParam(d, p, p.min + (i % (p.max - p.min + 1))); });
      if (o.key === 'gsUserTone') SC.cur.tone = 130;
      for (const m of o.sendAll.build(d, ctx)) { assert.ok(m.length <= 138); api.send(m); }
      const back = await o.fetch(api);
      if (o.key === 'gsSystem') same(back.slice(0, 136), d.slice(0, 136), 'module A'); else same(back, d, o.key);
    }
    same(await obj('gsUserTone').slots.fetch(api, 1, 2), await obj('gsUserTone').fetch(api));
    SC.cur.tone = 0;
    for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
    const msgs = def.fullDump.flatMap((s) => sim.handle(u8(s.bytes(ctx))).map(u8)), items = def.libraryItems(msgs);
    assert.deepEqual(items.map((i) => i.key), ['gsParts', 'gsDrums', 'gsSystem', 'gsUserKits', 'gsUserTone130']);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
    for (const m of [SC.reset(ctx), SC.modeMessage(1, ctx), SC.textMessage('Hi', ctx)]) assert.ok(!def.recognise(u8(m)) && !def.isOwn(u8(m)) && def.describe(u8(m)));
    for (const i of items) if (i.object !== 'gsUserTone') same(i.data, await obj(i.object).fetch(api), i.key);
  });

  test(`${id}: tones, tone maps, drum kits and drum maps`, async () => {
    const { sim, api } = setup(), parts = obj('gsParts'), drums = obj('gsDrums'), d = parts.init();
    const options = (p) => p.dynamic(d, ctx).options, live = async () => same(await parts.fetch(api), d);
    assert.deepEqual(options(part(0, 1, 0))[0], [0, '001 Piano 1']);
    edit(api, parts, d, part(0, 1, 0, 0x40), 1); await live(); // the SC-55 map
    assert.ok(options(part(0, 1, 0)).some(([, l]) => /^001-127 Acou Piano1$/.test(l)));
    edit(api, parts, d, part(0, 1, 0), 8 * 256 + 4); await live();
    edit(api, parts, d, part(0, 0, 0), 8); await live(); // a kit
    assert.equal(drums.name(await drums.fetch(api)), drums.kit.maps(await drums.fetch(api), ctx, { objectData: { gsParts: d } })[0].kit.label);
    edit(api, parts, d, part(0, 2, 0x15), 1); await live(); // joins the map and takes its kit
    assert.equal(readParam(d, part(0, 2, 0)), 8);
    edit(api, parts, d, part(0, 2, 0), 24); await live(); // the kit of both
    assert.equal(readParam(d, part(0, 0, 0)), 24);
    edit(api, parts, d, part(0, 0, 0, 0x40), 1); await live();
    edit(api, parts, d, part(0, 2, 0x15), 0); await live();
    edit(api, parts, d, part(1, 3, 0x15), 2); await live();
    edit(api, parts, d, PORT(1, 0), 0); await live(); // part B10 on MIDI input A plays A's map
    const map = await drums.fetch(api);
    api.g.objectData = { gsParts: d, gsDrums: map };
    assert.match(drums.kit.maps(map, ctx, api.g)[2].warning, /No part/);
    // a drum note goes to the chorus or to the delay
    edit(api, drums, map, drums.kit.param(0, 6, 40), 50); same(await drums.fetch(api), map);
    edit(api, drums, map, drums.kit.param(0, 5, 40), 20); same(await drums.fetch(api), map);
    await drums.kit.actions[0].run({ ...api, setData: (x) => { api.data = x; } }, 0);
    same(await drums.fetch(api), api.data);
    api.send(SC.copyMap(0, 1, ctx));
    const user = await obj('gsUserKits').fetch(api);
    assert.equal(obj('gsUserKits').nameField[1].get(user), drums.name(map));
    api.send(SC.modeMessage(1, ctx));
    assert.equal(sim.state.gs.mode(), 2);
    const sys = await obj('gsSystem').fetch(api), hidden = (key) => obj('gsSystem').params.find((p) => p.key === key).dynamic?.(sys).hidden;
    assert.deepEqual([hidden('A_dlyTime'), hidden('B_revTime'), hidden('B_eqLowG')], [true, false, true]);
    await parts.actions.find((a) => a.label === 'GS reset').run(api);
    same((await parts.fetch(api)).slice(0, 2304), parts.init().slice(0, 2304));
  });
  const PORT = (m, b) => SC.PARTS.find((p) => p.module === m && p.block === b && p.label === 'MIDI input');

  test(`${id}: Head Library`, () => {
    for (const o of def.objects) {
      const d = o.init(), c = o.toCommon(d);
      same(o.fromCommon(c, o.init()).data, d, o.key);
      const bare = { ...c }; delete bare.extra;
      const back = o.fromCommon(bare, o.init()).data;
      for (const p of o.params) { const v = readParam(back, p); if (!p.options && !p.readOnly) assert.ok(v >= p.min && v <= p.max, `${o.key} ${p.label} ${v}`); }
    }
    const parts = obj('gsParts'), c = parts.toCommon(parts.init());
    assert.equal(c.parts.length, 32);
    delete c.extra;
    c.parts[0].name = 'Slow Strings';
    assert.equal(parts.fromCommon(c, parts.init()).data[SC.P(0, 1) + 1], 49);
  });
}

test('identity: the SC-88VL names itself, the SC-88 has no answer', async () => {
  const { identityTakes } = await import('../js/devices/identify.js');
  const ask = u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
  const [a, b] = await Promise.all(['roland-sc88', 'roland-sc88vl'].map(async (x) => (await import(`../js/devices/defs/${x}.js`)).default));
  assert.equal(a.identity, false);
  assert.equal(a.simulate().handle(ask), null);
  assert.ok(identityTakes({ sysex: '41' }, b, b.simulate().handle(ask)[0]));
});

test('an SC-55mkII set goes into module A with the SC-55 tone map; SC-88 and SC-88VL keep each other\'s bytes', async () => {
  const { objectFromPatch } = await import('../js/devices/patches.js');
  const load = async (x) => (await import(`../js/devices/defs/${x}.js`)).default;
  const move = async (from, to, key, change = () => {}) => {
    const [a, b] = [await load(from), await load(to)], oa = a.objects.find((o) => o.key === key), ob = b.objects.find((o) => o.key === key), d = oa.init();
    change(d, oa);
    return { d, ob, ...objectFromPatch({ id: to }, b, ob, { device: { id: from }, kind: key, name: '', native: { bytes: toBase64(d) }, common: oa.toCommon(d) }, { mapping: [] }) };
  };
  for (const key of ['gsParts', 'gsDrums', 'gsSystem', 'gsUserTone', 'gsUserKits']) { const r = await move('roland-sc88', 'roland-sc88vl', key, (d) => { d[1] = 3; }); same(r.data, r.d, key); }
  const r = await move('roland-sc55mk2', 'roland-sc88', 'gsParts', (d) => { d[113] = 49; d[112 + 0x12] = 0x70; });
  const get = (a, mid) => readParam(r.data, r.ob.params.find((p) => p.module === 0 && p.block === 1 && p.mid === mid && p.a === a));
  assert.deepEqual([get(0, 0x10), get(0, 0x40), get(0x32, 0x10), get(0x2a, 0x10)], [49, 1, 0x70, 8192]);
  const e = await move('roland-sc55mk2', 'roland-sc88', 'gsSystem');
  same(e.data.slice(0x2a, 0x31), e.d.slice(0x2a, 0x31));
  const m = await move('roland-sc55mk2', 'roland-sc88', 'gsDrums');
  same(m.data.slice(0, 908), m.d.slice(0, 908));
});
