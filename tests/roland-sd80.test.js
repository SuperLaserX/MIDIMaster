// The Roland SD-80 editor (roland-sd-common.js) with its simulator: what differs from the SD-90 (tests/roland-sd90.test.js), above all
// the user memories. What the unit's own OS does with the messages: tests/roland-sd80-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import def, { _test as T } from '../js/devices/defs/roland-sd80.js';
import sd90, { _test as T90 } from '../js/devices/defs/roland-sd90.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const bytes = (list) => list.map((x) => Uint8Array.from(x));
const KINDS = ['performance', 'patch', 'rhythm', 'system'];
const label = (o, l) => o.params.find((p) => p.label === l);

async function connected() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-sd80', model: 'SD-80', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  return { g, errors, api: (k) => Object.assign(objectApi(g, obj(k)), { toast: () => {} }) };
}

test('user sounds are read by name, loaded onto the part, stored and read back', async () => {
  const { g, errors, api } = await connected();
  assert.deepEqual(errors, []);
  for (const [kind, at] of [['patch', 99], ['rhythm', 12]]) {
    const o = obj(kind);
    assert.equal(T.BANKS[kind][0].label, 'USER');
    assert.ok(o.slots.writable(0) && !o.slots.writable(1));
    assert.equal(o.slots.names(0), null);
    assert.match(await o.slots.fetchName(api(kind), 0, at), /^(User|Drums) 0?\d+/);
    const d = await o.slots.fetch(api(kind), 1, 3);
    o.setName(d, 'My own');
    writeParam(d, label(o, kind === 'patch' ? 'Patch level' : 'Rhythm level') ?? o.params.find((p) => /level/i.test(p.label)), 41);
    api(kind).send(o.slots.store(0, at, api(kind).ctx, d));
    assert.equal((await o.slots.fetchName(api(kind), 0, at)).trim(), 'My own');
    assert.deepEqual(Array.from(await o.slots.fetch(api(kind), 0, at)), Array.from(d));
  }
  assert.match(await obj('patch').slots.fetchName(api('patch'), 0, 0), /^User 001/, 'the first memory is as it was');
  g.destroy();
});

test('a store writes everything, then one safe save; many stores and files end in one save', () => {
  const o = obj('patch');
  const one = bytes(o.slots.store(0, 7, ctx, o.init()));
  const tail = one.slice(-3).map((m) => { const p = parseDt1(m, [0, 0x48]); return [...p.addr, '-', ...p.data].join(' '); });
  assert.deepEqual(tail, ['127 1 0 0 - 0 32 0 0', '127 1 0 0 - 0 32 0 0', '127 1 0 127 - 0']);
  assert.ok(def.gapAfter(one.at(-1)) >= 4000);
  assert.equal(def.tidySend([...one, ...one], ctx).length, 2 * one.length - 3);
  const temp = bytes(o.sendAll.build(o.init(), ctx));
  assert.deepEqual(def.tidySend(temp, ctx), temp, 'nothing to save');
  assert.ok(def.skipOnSend(one.at(-1)) && !def.skipOnSend(one[0]));
  const sim = def.simulate();
  for (const m of def.tidySend([...one, ...one], ctx)) sim.handle(Uint8Array.from(m));
  assert.equal(sim.saves(), 1);
});

test('two system EQs, four switches, no mixer; every shown value is in range and has a text', () => {
  assert.equal(obj('audio'), undefined);
  assert.deepEqual(def.objects.map((o) => o.key).sort(), [...KINDS].sort());
  const s = obj('system');
  assert.equal(s.size, 31);
  assert.deepEqual([...new Set(s.params.map((p) => p.group))], ['Tuning and controllers', 'Switches', 'EQ 1', 'EQ 2']);
  for (const key of KINDS) {
    const o = obj(key), d = o.init(), c = { ...ctx, data: { [key]: d } };
    for (const p of o.params) {
      const q = { ...p, ...(p.dynamic?.(d, c) || {}) };
      if (q.hidden) continue;
      const v = p.get ? p.get(d) : readParam(d, p);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${key} ${p.section} ${p.label} ${v}`); else assert.ok(v >= q.min && v <= q.max, `${key} ${p.section} ${p.label} ${v}`);
      if (q.format) assert.doesNotMatch(`${q.format(q.min)}${q.format(v)}${q.format(q.max)}`, /undefined|NaN/, `${key} ${p.label}`);
    }
  }
});

test('files, translators and user memories give every byte back', () => {
  for (const key of KINDS) {
    const o = obj(key);
    const d = o.init();
    for (const p of o.params) if (!p.get && p.group !== 'Name') writeParam(d, { ...p, options: undefined, dynamic: undefined }, p.max);
    assert.deepEqual(Array.from(o.fromSyx(bytes(o.sendAll.build(d, ctx)))), Array.from(d), key);
    if (o.toCommon) assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d), key);
    if (!o.slots) continue;
    const last = T.BANKS[key][0].there.length - 1;
    const stored = bytes(o.slots.store(0, last, ctx, d)).slice(0, -3);
    assert.deepEqual(Array.from(o.fromSyx(stored)), Array.from(d), `${key} in the last user memory`);
    assert.deepEqual(def.libraryItems(stored).map((x) => [x.object, x.label]), [[key, `User ${key === 'patch' ? 'patch 128' : 'rhythm set 016'}`]]);
    assert.equal(T.place(T.userAddress(key, last + 1)), null);
  }
});

test('the complete dump holds every user sound, each bank as one entry', () => {
  const steps = fullDumpSteps(def);
  const sim = def.simulate();
  const count = {};
  for (const s of steps) {
    const items = def.libraryItems(sim.handle(Uint8Array.from(s.bytes(ctx))).map((x) => Uint8Array.from(x)));
    assert.ok(items.every((x) => x.object), s.label);
    if (s.entry) count[s.entry] = (count[s.entry] ?? 0) + items.length;
  }
  assert.deepEqual(count, { 'User patches': 128, 'User rhythm sets': 16, 'Sounds of the parts': 32 });
});

test('the SD-90 and the SD-80 are told apart by identity and by what a file holds', () => {
  const id = (n) => Uint8Array.from([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x48, 0x01, 0, 0, n, 0, 0, 0, 0xf7]);
  assert.deepEqual([def.identity(id(1)), def.identity(id(0)), sd90.identity(id(0)), sd90.identity(id(1))], [true, false, true, false]);
  const file = (o, d) => bytes(o.toSyx(d ?? o.init(), ctx).reduce((l, b) => { if (b === 0xf0) l.push([]); l.at(-1).push(b); return l; }, []));
  const both = (msgs) => [T90.prefer(msgs), T.prefer(msgs)];
  assert.deepEqual(both(file(obj('patch'))), [1, 1]);
  assert.deepEqual(both(file(obj('system'))), [0, 2]);
  assert.deepEqual(both(file(obj('system', sd90))), [2, 0]);
  assert.deepEqual(both(file(obj('audio', sd90))), [2, 0]);
  assert.deepEqual(both(bytes(obj('patch').slots.store(0, 0, ctx, obj('patch').init())).slice(0, -3)), [0, 2]);
});
