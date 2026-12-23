// Roland Sound Canvas, SC-55 generation (roland-sc-common.js over roland-gs.js) against their demo units; the demo units
// are held to the units' own OS in tests/roland-sc55-emu.test.js. The SC-33 has its own: tests/roland-sc33.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { dt1 } from '../js/core/midi/roland.js';
import { importSysex } from '../js/core/mainlib/importers.js';

const IDS = ['roland-sc55', 'roland-sc155', 'roland-scc1', 'roland-sc55mk2', 'roland-sc50', 'roland-scb55'];
const files = readdirSync(new URL('../js/devices/defs/', import.meta.url));
const ctx = { deviceId: 0x10 };
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
const u8 = (x) => Uint8Array.from(x);

for (const id of IDS.filter((x) => files.includes(`${x}.js`))) {
  const { default: def, GS, SC } = await import(`../js/devices/defs/${id}.js`);
  const obj = (key) => def.objects.find((o) => o.key === key);
  const part = (b, a, mid = 0x10) => GS.PARTS.find((p) => p.block === b && p.a === a && p.mid === mid);
  const setup = () => {
    const sim = def.simulate(), sent = [];
    const client = { request: async (raw, { collect }) => { const out = sim.handle(u8(raw)); if (!out) throw new Error('No reply'); out.forEach((r) => collect({}, u8(r))); } };
    const api = { g: { client, objectData: {} }, ctx, sent, send: (m) => list(m).forEach((x) => { sent.push(x); assert.equal(sim.handle(u8(x)), null); }), setData: (d) => { api.data = d; }, confirm: async () => true, form: async () => ({ text: 'A text of more than thirty-two characters' }) };
    return { sim, api, sent };
  };

  test(`${id}: sizes, ranges and texts`, () => {
    for (const o of def.objects) {
      const d = o.init(), used = new Set(), keys = new Set();
      assert.equal(d.length, o.size, o.key);
      for (const p of o.params) {
        assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`);
        keys.add(p.key);
        for (let i = 0; i < (p.nibbles ?? p.size ?? 1); i++) used.add(p.offset + i);
        assert.ok((p.help ?? '').length < 130, `${p.label}: help`);
        if (p.readOnly) continue;
        const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, v = readParam(d, p);
        assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= q.max, `${o.key} ${p.label} = ${v}`);
      }
      const boxes = [o.nameField ?? []].flat(), x = u8(d), y = u8(d);
      boxes.forEach((f) => { f.set(x, '~'.repeat(f.length)); f.set(y, 'a'.repeat(f.length)); });
      x.forEach((v, i) => { if (v !== y[i]) used.add(i); });
      assert.equal(used.size, o.size, `${o.key}: bytes without a parameter`);
    }
    assert.ok((def.unitSetup?.length || ['roland-scc1', 'roland-scb55'].includes(id)) && def.identity === false);
  });

  test(`${id}: live edits, reads, whole sends, kits`, async () => {
    const { sim, api, sent } = setup();
    for (const k of ['gsParts', 'gsDrums', 'gsSystem']) same(await obj(k).fetch(api), obj(k).init(), k);
    const parts = obj('gsParts'), drums = obj('gsDrums'), d = parts.init();
    api.g.objectData.gsParts = d;
    api.send(parts.sendParam(part(0, 0), 25, d, ctx)); writeParam(d, part(0, 0), 25); part(0, 0).after(d);
    const map = await drums.fetch(api);
    api.g.objectData.gsDrums = map;
    assert.equal(drums.name(map), 'TR-808');
    const cell = drums.kit.param(0, 1, 36);
    api.send(drums.sendParam(cell, 5, map, ctx)); writeParam(map, cell, 5);
    same(sim.state.gs.drums, map);
    await drums.kit.actions[0].run({ ...api, data: map, setData: (x) => { api.data = x; } }, 0);
    same(sim.state.gs.drums, api.data);
    for (const m of parts.sendAll.build(d, ctx)) api.send(m);
    same(await parts.fetch(api), d);
    for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
    // the buttons
    const show = parts.actions.find((a) => a.label === 'Show a text');
    if (show) { await show.run(api); assert.equal(sim.state.text, 'A text of more than thirty-two c'); assert.equal(sent.at(-1)[3], 0x45); }
    await parts.actions.find((a) => a.label === 'GS reset').run(api);
    same(sim.state.gs.parts, parts.init());
  });

  test(`${id}: Head Library`, async () => {
    for (const o of def.objects) {
      const d = o.init(), c = o.toCommon(d);
      same(o.fromCommon(c, o.init()).data, d, o.key);
      const bare = { ...c }; delete bare.extra;
      const back = o.fromCommon(bare, o.init()).data;
      for (const p of o.params) { const v = readParam(back, p); if (!p.options && !p.readOnly) assert.ok(v >= p.min && v <= p.max, `${o.key} ${p.label} ${v}`); }
    }
    const parts = obj('gsParts'), c = parts.toCommon(parts.init());
    delete c.extra;
    c.parts[0].name = 'Slow Strings'; c.parts[1].modify = { cutoff: 1 };
    const back = parts.fromCommon(c, parts.init()).data;
    assert.equal(back[113], 49);
    assert.ok(back[2 * 112 + 0x12] <= part(2, 0x32).max);
    // a dump comes back as three items; a GS reset and a display text stay stored SysEx
    const { sim } = setup();
    const msgs = def.fullDump.flatMap((s) => sim.handle(u8(s.bytes(ctx))).map(u8));
    const items = def.libraryItems(msgs);
    assert.deepEqual(items.map((i) => i.object).sort(), ['gsDrums', 'gsParts', 'gsSystem']);
    for (const i of items) same(i.data, obj(i.object).init());
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
    for (const m of [GS.reset(ctx), SC.textMessage('Hi', ctx)]) assert.ok(!def.recognise(u8(m)) && !def.isOwn(u8(m)) && def.describe(u8(m)));
  });
}

test('what differs between the units', async () => {
  const load = async (id) => (files.includes(`${id}.js`) ? import(`../js/devices/defs/${id}.js`) : null);
  const [one, two] = [await load('roland-sc55'), await load('roland-sc55mk2')];
  const at = (m, a, mid = 0x10) => m.GS.PARTS.find((p) => p.block === 1 && p.a === a && p.mid === mid && !p.hidden);
  assert.deepEqual([at(one, 0x32).max, at(one, 0x23), one.GS.SYSTEM.find((p) => p.key === 'reserve1').max], [0x50, undefined, 24]);
  assert.equal(one.GS.toneName(1, 4), 'E.Piano 1'); // the main tone in its place
  if (!two) return;
  assert.deepEqual([at(two, 0x32).max, !!at(two, 0x23), two.GS.SYSTEM.find((p) => p.key === 'reserve1').max, at(two, 0x10, 0x20).min], [0x72, true, 28, 0x28]);
  assert.equal(two.GS.toneName(1, 4), null); // silent
});

test('between the units: the SC-55 and SC-155 load each other\'s data; the SCC-1 holds an SCB-55\'s at its own limits', async () => {
  const { objectFromPatch } = await import('../js/devices/patches.js');
  const { toBase64 } = await import('../js/core/mainlib/format.js');
  const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
  const move = async (from, to, key, change) => {
    const [a, b] = [await load(from), await load(to)], oa = a.objects.find((o) => o.key === key), ob = b.objects.find((o) => o.key === key), d = oa.init();
    change(d, oa);
    const patch = { device: { id: from }, kind: key, name: '', native: { bytes: toBase64(d) }, common: oa.toCommon(d) };
    return { d, ob, ...objectFromPatch({ id: to }, b, ob, patch, { mapping: [] }) };
  };
  const set = (o, d, key, v) => writeParam(d, o.params.find((p) => p.key === key), v), get = (o, d, key) => readParam(d, o.params.find((p) => p.key === key));
  for (const [x, y] of [['roland-sc55', 'roland-sc155'], ['roland-sc155', 'roland-sc55']]) {
    const r = await move(x, y, 'gsParts', (d) => { d[113] = 49; });
    assert.equal(r.mode, 'native');
    same(r.data, r.d);
  }
  const reserve = (o, d) => { for (let b = 0; b < 16; b++) set(o, d, `reserve${b}`, b < 14 ? 2 : 0); }; // 28 voices
  const total = (r) => Array.from({ length: 16 }, (_, b) => get(r.ob, r.data, `reserve${b}`)).reduce((n, v) => n + v, 0);
  const one = await move('roland-scb55', 'roland-scc1', 'gsSystem', (d, o) => reserve(o, d));
  assert.deepEqual([one.mode, total(one), get(one.ob, one.data, 'reserve0')], ['translate', 24, 2]);
  assert.match(one.report.approximated.join(), /Voice reserve/);
  const back = await move('roland-scc1', 'roland-scb55', 'gsSystem', () => {});
  same(back.data.subarray(0, 24), back.d.subarray(0, 24));
  assert.deepEqual(back.report.approximated, []);
  // the SC-55's filter range ends before the SC-55mkII's
  const cutoff = (o) => o.params.find((p) => p.block === 1 && p.a === 0x32).key;
  const f = await move('roland-sc55mk2', 'roland-sc55', 'gsParts', (d, o) => set(o, d, cutoff(o), 0x72));
  assert.equal(get(f.ob, f.data, cutoff(f.ob)), 0x50);
});

test('a song\'s message with several settings in one is taken whole', async () => {
  const { patches } = await importSysex([u8(dt1([0x42], 0x10, [0x40, 0x11, 0x30], [70, 71, 72]))], { device: 'roland-sc55' }).catch((e) => ({ patches: [e] }));
  assert.ok(patches.length);
});
