// Roland JV-30 and JV-35 / JV-50: tables of the manuals, reading and sending, the complete dump with the user memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import jv30, { GS as G30, _test as T30 } from '../js/devices/defs/roland-jv30.js';
import jv35, { GS as G35, _test as T35 } from '../js/devices/defs/roland-jv35.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const setup = (def) => {
  const sim = def.simulate(), handle = (m) => sim.handle(u8(m)) ?? [];
  const client = { send: async (m) => { handle(m); }, request: async (raw, { collect, complete }) => { for (const r of handle(raw)) collect({ raw: u8(r) }, u8(r)); if (!complete()) throw new Error('No reply'); } };
  return { sim, handle, api: { g: { client, objectData: {} }, ctx, confirm: async () => true, send: (m) => { for (const x of list(m)) handle(x); }, setData(d) { this.data = d; } } };
};
test('lists as in the manuals', () => {
  for (const [G, bank, pc, name] of [[G30, 0, 0, 'Piano 1'], [G30, 8, 0, null], [G30, 1, 38, 'SynthBass101'], [G30, 16, 39, 'Rubber Bass'], [G30, 1, 57, 'Trombone 2'], [G30, 8, 81, 'Doctor Solo'], [G30, 3, 127, 'Explosion'], [G30, 127, 0, 'Acou Piano 1'], [G35, 8, 3, 'Honky-tonk 2'], [G35, 9, 14, 'Carillon'], [G35, 24, 6, 'Harpsi.o'], [G35, 1, 98, null], [G35, 65, 127, 'User 2:128']]) {
    const hit = G.TONE_OPTIONS.find(([v]) => v === bank * 256 + pc); assert.equal(hit ? hit[1].replace(/^\d+(-\d+)? /, '') : null, name, `${bank} ${pc}`);
  }
  assert.deepEqual(G30.KIT_OPTIONS.map(([pc]) => pc), [0, 8, 16, 24, 25, 32, 40, 48, 56, 127]); assert.deepEqual(G35.KIT_OPTIONS.map(([pc]) => pc), [0, 8, 16, 24, 25, 32, 40, 48, 56]);
  assert.equal(new Map(G35.kitOf(40).notes).get(35), 'Jazz BD 2'); assert.equal(new Map(G30.kitOf(32).notes).get(41), 'Tom');
  assert.equal(G30.PARTS.find((p) => p.key === 'b0_32').max, 0x50); assert.equal(G30.SYSTEM.find((p) => p.key === 'reserve1').max, 24); assert.equal(G35.SYSTEM.find((p) => p.key === 'reserve1').max, 28);
  assert.deepEqual([...T30.ask(T30.PLACES[1], ctx)].slice(2, 11), [0x10, 0x4d, 0x11, 0x20, 4, 0x24, 0, 4, 0x24]); assert.deepEqual([...T35.ask(T35.PLACES[9], ctx)].slice(5, 11), [0x30, 0, 0, 0, 0x28, 0]);
  assert.deepEqual([...T35.ask(T35.PLACES.find((x) => x.label === 'Expansion performance 2'), ctx)].slice(5, 11), [0x50, 5, 0x64, 0, 5, 0x64]);
});
for (const [name, def] of [['JV-30', jv30], ['JV-35', jv35]]) {
  test(`${name}: every page is sent and read back`, async () => {
    for (const o of def.objects) {
      const { api, handle } = setup(def), d = o.init(); for (const m of list(o.sendAll.build(d, ctx))) handle(m);
      assert.deepEqual(u8(await o.fetch(api)), u8(d), o.key); assert.equal(o.sendAll.memory, false);
      for (const p of o.params.filter((q) => !q.readOnly && !q.hidden)) assert.ok(list(o.sendParam(p, 1, d, ctx)).every((m) => def.recognise(u8(m))), p.key);
    }
    const { api, sim } = setup(def), act = def.objects.find((o) => o.key === 'gsDrums'); await act.kit.actions[0].run(api, 0); assert.equal(api.data.length, act.size);
    assert.equal(sim.state.user.size, 19); assert.equal(await def.objects[0].actions.at(-1).run(api), true);
  });
  test(`${name}: complete dump, its parts, and back`, () => {
    const { handle, sim } = setup(def), got = [];
    for (const s of def.fullDump) { const r = handle(s.bytes(ctx)).map(u8); if (s.silentOk && !r.length) continue; assert.ok(r.length && r.every(s.accept), s.label); if (typeof s.expect === 'function') { assert.ok(s.expect(r)); assert.ok(!s.expect(r.slice(1))); } got.push(...r); }
    assert.ok(got.every((m) => def.recognise(m) && def.describe(m))); const items = def.libraryItems(got); assert.equal(items.length, 3 + 19); assert.ok(items.every((x) => !/incomplete/.test(x.label)));
    const other = setup(def); for (const x of other.sim.state.user.values()) x.fill(0); for (const m of got) other.handle(m); assert.deepEqual(other.sim.state.user, sim.state.user);
    assert.equal(def.recognise(u8([0xf0, 0x41, 0x10, 0x4d, 0x12, 0x70, 0, 0, 1, 0x0f, 0xf7])), false);
  });
}
