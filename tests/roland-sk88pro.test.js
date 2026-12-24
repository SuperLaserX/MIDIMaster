// Roland SK-88Pro (roland-sk88pro.js) against its demo unit: what differs from the SC-88Pro, whose tests cover the engine
// (tests/roland-sc88pro.test.js). The unit's own OS: tests/roland-sk88pro-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { writeParam } from '../js/core/model/memmap.js';
import { toBase64 } from '../js/core/mainlib/format.js';
import def, { SC, PATCHES } from '../js/devices/defs/roland-sk88pro.js';
import pro, { SC as PRO } from '../js/devices/defs/roland-sc88pro.js';
import { objectFromPatch } from '../js/devices/patches.js';
import { identityTakes } from '../js/devices/identify.js';

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
const obj = (d, key) => d.objects.find((o) => o.key === key);
const setup = (d) => {
  const sim = d.simulate(); let hear = () => {};
  const client = new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = sim.handle(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
  return { sim, api: { g: { client, objectData: {}, loadedKeys: new Set() }, ctx } };
};
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

test('the same objects, sizes and settings as the SC-88Pro', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size, o.params.length]), pro.objects.map((o) => [o.key, o.size, o.params.length]));
  for (const o of def.objects) same(o.init(), obj(pro, o.key).init(), o.key);
  assert.equal(PATCHES.length, 128);
});

test('reads, whole sends and the dump', async () => {
  const { sim, api } = setup(def);
  for (const o of def.objects) {
    const d = o.init();
    o.params.forEach((p, i) => { if (!p.readOnly && !p.options && !p.dynamic && i % 7 === 0) writeParam(d, p, p.min + (i % (p.max - p.min + 1))); });
    for (const m of o.sendAll.build(d, ctx)) assert.equal(sim.handle(u8(m)), null);
    const back = await o.fetch(api);
    if (o.key === 'gsSystem') same(back.slice(0, 136), d.slice(0, 136)); else same(back, d, o.key);
  }
  for (const s of def.fullDump) assert.equal(sim.handle(u8(s.bytes(ctx))).filter((m) => s.accept(u8(m))).length, s.expect, s.label);
});

test('a drum part whose MIDI input changes keeps its kit, unlike on the SC-88Pro', async () => {
  for (const [d, S, kit] of [[def, SC, 24], [pro, PRO, 0]]) {
    const { sim, api } = setup(d), o = obj(d, 'gsParts'), data = o.init(), find = (a, mid) => S.PARTS.find((p) => p.module === 0 && p.block === 0 && p.a === a && p.mid === mid);
    for (const [p, v] of [[find(0, 0x10), 24], [o.params.find((p) => p.module === 0 && p.block === 0 && p.label === 'MIDI input'), 1]]) { list(o.sendParam(p, v, data, ctx)).forEach((m) => sim.handle(u8(m))); writeParam(data, p, v); p.after?.(data, v, ctx); }
    assert.equal(data[S.P(0, 0) + 1], kit, d.name);
    same(await o.fetch(api), data, d.name);
  }
});

test('Head Library: with the SC-88Pro byte for byte', () => {
  for (const [from, to] of [[pro, def], [def, pro]]) for (const o of from.objects) {
    const d = o.init(); d[d.length >> 1] ^= 1;
    const r = objectFromPatch({ id: to.id }, to, obj(to, o.key), { device: { id: from.id }, kind: o.key, name: '', native: { bytes: toBase64(d) }, common: o.toCommon(d) }, { mapping: [] });
    same(r.data, d, `${from.id} ${o.key}`);
  }
});

test('identity', () => {
  const reply = def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0], other = pro.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0];
  const [version] = def.simulate().handle(u8(def.probe.bytes(ctx)));
  assert.ok(identityTakes({ sysex: '41' }, def, reply));
  assert.ok(def.probe.match(version) && !pro.probe.match(version));
  assert.ok(!identityTakes({ sysex: '41' }, pro, reply) && !identityTakes({ sysex: '41' }, def, other));
});
