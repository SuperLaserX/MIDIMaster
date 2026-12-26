// Roland RA-30 (roland-ra30.js) against its demo unit; tests/roland-ra30-emu.test.js holds the demo unit to the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { GS, emptySong, SONG_SIZE, SONG_MESSAGES, _test as T } from '../js/devices/defs/roland-ra30.js';
import { TONES } from '../js/devices/defs/roland-sc-data.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), list = (x) => (typeof x[0] === 'number' ? [x] : x), hex = (x) => Buffer.from(x).toString('hex');
const obj = (key) => def.objects.find((o) => o.key === key);
const setup = () => {
  const sim = def.simulate();
  const client = { request: async (raw, { collect, complete }) => { for (const r of sim.handle(u8(raw)) ?? []) collect({ raw: u8(r) }, u8(r)); if (!complete()) throw new Error('No reply'); } };
  return { sim, api: { g: { client, objectData: {} }, ctx, confirm: async () => true, send: (m) => { for (const x of list(m)) sim.handle(u8(x)); } } };
};
const tune = () => { const d = emptySong(); for (let i = 0; i < 700; i++) d[652 + i] = (i * 7) & 255; d[0] = 1; return d; };

test('GS pages: whole sends, reads, 24 voices, tones and kits', async () => {
  const { sim, api } = setup();
  assert.ok(def.probe.match(u8(sim.handle(u8(def.probe.bytes(ctx)))[0])));
  for (const key of ['gsParts', 'gsDrums', 'gsSystem']) {
    const o = obj(key), d = o.init(); assert.equal(d.length, o.size);
    if (key !== 'gsParts') o.setName(d, 'Another name');
    for (const m of list(o.sendAll.build(d, ctx))) sim.handle(u8(m));
    assert.equal(hex(await o.fetch(api)), hex(d), key);
    assert.equal(hex(o.fromSyx(list(o.sendAll.build(d, ctx)).map(u8))), hex(d), key);
  }
  assert.equal(GS.SYSTEM.find((p) => p.key === 'reserve1').max, 24);
  assert.equal(GS.TONE_OPTIONS.length, TONES[2].flat().length);
  assert.deepEqual(GS.KIT_OPTIONS.map(([pc]) => pc), [0, 8, 16, 24, 25, 32, 40, 48, 56]);
  assert.equal(GS.toneName(3, 4), null); // a missing variation is silent
});

test('arranger settings: normal mode only', async () => {
  const { sim, api } = setup(), o = obj('arranger');
  for (const p of o.params) for (const [v] of p.options) { api.send(o.sendParam(p, v, null, ctx)); assert.equal((await o.fetch(api))[p.offset], v, `${p.key} ${v}`); }
  const d = await o.fetch(api);
  assert.equal(hex(o.fromSyx(o.sendAll.build(d, ctx).map(u8))), hex(d));
  assert.equal(await def.objects[0].actions.find((a) => a.label === 'GS reset').run(api) ?? true, true);
  await assert.rejects(o.fetch(api), /normal mode only/);
  await assert.rejects(obj('song').fetch(api), /normal mode only/);
  assert.equal(await o.actions[0].run(api), true);
  assert.equal(hex(await o.fetch(api)), '000000');
  assert.equal(await o.actions[0].run({ ...api, confirm: async () => false }), false);
  sim.handle(u8([0xf0, 0x7e, 0x7f, 9, 1, 0xf7])); assert.equal(sim.state.arranger, false);
});

test('song: reads, goes back, files; an incomplete one is refused', async () => {
  const { sim, api } = setup(), o = obj('song'), d = tune(), state = o.params[0];
  assert.equal(state.get(o.init()), 0); assert.equal(state.get(d), 1);
  const msgs = o.sendAll.build(d, ctx); assert.equal(msgs.length, SONG_MESSAGES);
  assert.ok(o.sendAll.memory && /Replace/.test(o.sendAll.question()));
  for (const m of msgs) sim.handle(u8(m));
  const got = await o.fetch(api); assert.equal(got.length, SONG_SIZE); assert.equal(hex(got), hex(d));
  assert.equal(hex(o.fromSyx(msgs.map(u8))), hex(d));
  assert.equal(o.fromSyx(msgs.slice(1).map(u8)), null);
  const items = def.libraryItems([...msgs, ...obj('arranger').sendAll.build(u8([1, 2, 0x7f]), ctx), ...list(obj('gsParts').sendAll.build(obj('gsParts').init(), ctx))].map(u8));
  assert.deepEqual(items.map((i) => i.object), ['gsParts', 'arranger', 'song']);
  assert.ok(msgs.every((m) => def.recognise(u8(m)) && def.describe(u8(m)))); assert.ok(!def.recognise(u8(T.songRequest(ctx))) && def.isRequest(u8(T.songRequest(ctx))));
});

test('everything read: each step gets what it expects', () => {
  const { sim } = setup();
  for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
});
