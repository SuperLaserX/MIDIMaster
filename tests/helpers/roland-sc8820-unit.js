// Checks shared by tests/roland-sc8820.test.js and tests/roland-scd70.test.js: the two-group relatives of the SC-8850 against their demo
// unit, which is held to the units' own OS in tests/roland-sc8820-emu.test.js and tests/roland-scd70-emu.test.js.
//   unitTests({ def, SC, id, others })   others: the ids of the units that must not be taken for this one
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fakedom.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { toBase64 } from '../../js/core/mainlib/format.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x);
const split = (bytes) => { const out = []; let from = 0; bytes.forEach((b, i) => { if (b === 0xf7) { out.push(u8(bytes.slice(from, i + 1))); from = i + 1; } }); return out; };
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
const load = async (x) => (await import(`../../js/devices/defs/${x}.js`)).default;

export function unitTests({ def, SC, id, others }) {
  const obj = (key) => def.objects.find((o) => o.key === key), param = (o, key) => obj(o).params.find((p) => p.key === key);
  /** The app's own client; `answer(bytes)` gives the unit's reply messages. */
  const clientOf = (answer) => {
    let hear = () => {};
    return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
  };
  const setup = () => {
    const sim = def.simulate(), client = clientOf((raw) => sim.handle(raw));
    return { sim, api: { g: { client, objectData: {}, loadedKeys: new Set() }, ctx, send: (m) => list(m).forEach((x) => assert.equal(sim.handle(u8(x)), null)), confirm: async () => true } };
  };
  let restore;
  before(() => { restore = installFakeDom(); });
  after(() => restore?.());

  test('32 parts, four drum maps: every byte has a parameter', () => {
    assert.deepEqual([SC.COUNT, SC.MAPS.length, SC.TOP, def.objects.length, obj('gsParts').multi.count], [32, 4, 4, 5, 32]);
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
        if (!q.hidden) assert.doesNotMatch(`${q.label} ${q.help ?? ''} ${(q.options ?? []).map(([, l]) => l).join(' ')}`, /SC-8850|OUTPUT 2|MIDI IN 2|C and D|double module/i, `${o.key} ${q.label}`);
      }
      const boxes = [o.nameField ?? []].flat(), x = u8(d), y = u8(d);
      boxes.forEach((f) => { f.set(x, '~'.repeat(f.length)); f.set(y, 'a'.repeat(f.length)); });
      x.forEach((v, i) => { if (v !== y[i]) used.add(i); });
      assert.deepEqual([...Array(o.size).keys()].filter((i) => !used.has(i)), [], `${o.key}: bytes without a parameter`);
      for (const text of [o.note, o.multi?.note, ...(o.actions ?? []).flatMap((a) => [a.label, a.title])]) if (typeof text === 'string') assert.doesNotMatch(text, /SC-8850|MIDI IN 2|C and D|64 parts/, o.key);
    }
  });

  test('reads, whole sends, the dump', async () => {
    const { sim, api } = setup();
    for (const o of def.objects) same(await o.fetch(api), o.init(), o.key);
    const all = () => { const data = Object.fromEntries(['gsSystem', 'gsUserKits'].map((k) => [k, SC.gather(sim.state.gs.ram, k)])); return { ...ctx, loaded: new Set(Object.keys(data)), data }; };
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
    assert.equal(msgs.length, 189);
    assert.deepEqual(items.map((i) => i.key), ['gsParts', 'gsDrums', 'gsSystem', 'gsUserKits', 'gsUserTone130']);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
    for (const i of items) if (i.object !== 'gsUserTone') same(i.data, await obj(i.object).fetch(api), i.key);
    for (const o of def.objects) { const d = await o.fetch(api); same(o.fromSyx(split(o.toSyx(d, all()))), d, `${o.key} as a file`); }
    api.send(SC.reset(ctx)); // clears the user memories too
    for (const o of def.objects) same(await o.fetch(api), o.init(), `${o.key} after a GS reset`);
    SC.cur.tone = 0;
  });

  test('a part of B: single messages, one unit\'s worth of effects', async () => {
    const { api, sim } = setup(), o = obj('gsParts'), d = o.init(), P = (label) => SC.PARTS.find((p) => p.module === 1 && p.block === 3 && p.label === label && !p.hidden);
    for (const [label, v] of [['Level', 33], ['MIDI input', 0], ['Tone', 0x0130], ['Part mode', 2], ['Channel', 16]]) {
      const p = P(label); writeParam(d, p, v); const m = list(o.sendParam(p, v, d, ctx)); // (in the order of the app)
      assert.ok(m.every((x) => x[5] === 0x50 || x[5] === 0 || x[5] === 0x51), label);
      api.send(m); p.after?.(d, v, ctx);
      same(await o.fetch(api), d, label);
    }
    same(SC.gather(sim.state.gs.ram, 'gsSystem'), obj('gsSystem').init());
  });

  test('Head Library: every object back and forth, and with the others of the family', async () => {
    for (const o of def.objects) { const d = o.init(), c = o.toCommon(d); same(o.fromCommon(c, o.init()).data, d, o.key); const bare = { ...c }; delete bare.extra; assert.equal(o.fromCommon(bare, o.init()).data.length, o.size); }
    const { objectFromPatch } = await import('../../js/devices/patches.js');
    const move = async (from, to, key, change = () => {}) => {
      const [a, b] = [await load(from), await load(to)], oa = a.objects.find((o) => o.key === key), ob = b.objects.find((o) => o.key === key), d = oa.init();
      change(d);
      return { d, ob, ...objectFromPatch({ id: to }, b, ob, { device: { id: from }, kind: key, name: '', native: { bytes: toBase64(d) }, common: oa.toCommon(d) }, { mapping: [] }) };
    };
    const at = (r, m, b, a, mid = 0x10) => readParam(r.data, r.ob.params.find((p) => p.module === m && p.block === b && p.mid === mid && p.a === a));
    const valid = (r, what) => { for (const p of r.ob.params) { const q = p.dynamic ? { ...p, ...p.dynamic(r.data, ctx) } : p, v = readParam(r.data, p); if (!q.readOnly && !q.hidden) assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= q.min && v <= q.max, `${what} ${p.label} ${v}`); } };
    const keys = ['gsParts', 'gsDrums', 'gsUserTone', 'gsUserKits', 'gsSystem'];
    for (const other of ['roland-sc8850', 'roland-sc88pro', 'roland-sc88']) for (const key of keys) {
      let r = await move(other, id, key); assert.equal(r.data.length, obj(key).size, `${other} ${key}`); valid(r, `${other} ${key}`);
      r = await move(id, other, key); assert.equal(r.data.length, r.ob.size, `${key} to ${other}`); valid(r, `${key} to ${other}`);
    }
    // the SC-8850: groups A and B byte for byte, whatever is in C and D stays
    const level = (m, b) => (d, sc) => { d[sc.P(m, b) + 8] = 0x21 + m; }, { SC: BIG } = await import('../../js/devices/defs/roland-sc8850.js');
    let r = await move('roland-sc8850', id, 'gsParts', (d) => { for (const m of [0, 1, 2]) level(m, 4)(d, BIG); d[BIG.X(0, 4) + 0x10] = 1; });
    assert.deepEqual([at(r, 0, 4, 0x19), at(r, 1, 4, 0x19), at(r, 0, 4, 0x22, 0x40)], [0x21, 0x22, 1]);
    r = await move(id, 'roland-sc8850', 'gsParts', (d) => { for (const m of [0, 1]) level(m, 4)(d, SC); });
    assert.deepEqual([at(r, 0, 4, 0x19), at(r, 1, 4, 0x19), at(r, 2, 4, 0x19)], [0x21, 0x22, 100]);
    r = await move('roland-sc8850', id, 'gsSystem', (d) => { const p = param('gsSystem', 'fx0'); writeParam(d, p, 0x0400); p.after(d, 0x0400, ctx); });
    assert.equal(readParam(r.data, param('gsSystem', 'fx0')), 0x0400);
    r = await move('roland-sc55mk2', id, 'gsParts', (d) => { d[113] = 49; });
    assert.deepEqual([at(r, 0, 1, 0), at(r, 0, 1, 0, 0x40)], [49, 1]);
  });

  test('identity', async () => {
    const { identityTakes } = await import('../../js/devices/identify.js'), who = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7];
    const [reply] = def.simulate().handle(u8(who));
    assert.ok(identityTakes({ sysex: '41' }, def, reply));
    for (const x of others) {
      const other = await load(x), [theirs] = other.simulate().handle(u8(who)) ?? [];
      assert.ok(!identityTakes({ sysex: '41' }, other, reply), x);
      if (theirs) assert.ok(!identityTakes({ sysex: '41' }, def, theirs), x);
    }
  });
}
