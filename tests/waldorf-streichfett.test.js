// Waldorf Streichfett: messages, sound and settings, simulator and translator. The unit's own OS is run in
// tests/waldorf-streichfett-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { PARAMS, SIZE, FACTORY_SETTINGS, initSound, kindOf, decodeSettings, sendable, msg, _test } from '../js/devices/defs/waldorf-streichfett.js';
import { writeParam, readParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const withGlobal = (channel, o = {}) => ctx({ data: { global: Uint8Array.of(channel, 64, 64, 2, 0, 0, 0, 0) }, loaded: new Set(['global']), ...o });
const sound = def.objects.find((o) => o.key === 'sound');
const global = def.objects.find((o) => o.key === 'global');
const par = (k) => PARAMS.find((p) => p.key === k);
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };

test('every used byte has one parameter and one controller, all laid out', () => {
  assert.deepEqual(PARAMS.map((p) => p.offset), Array.from({ length: 18 }, (_, i) => i));
  assert.equal(new Set(PARAMS.map((p) => p.cc)).size, 18);
  const groups = new Set(sound.layout.map((l) => l.group));
  for (const p of PARAMS) assert.ok(groups.has(p.group), p.key);
});

test('messages: requests, sound, settings, checksum', () => {
  assert.deepEqual(sound.request(ctx({ deviceId: 5 })), [0xf0, 0x3e, 0x19, 5, 0, 0x7f, 0xf7]);
  assert.deepEqual(global.request(ctx()), [0xf0, 0x3e, 0x19, 0x7f, 1, 0, 0xf7]);
  const d = random();
  const m = sound.slots.store(2, 3, ctx(), d);
  assert.equal(m.length, 32); assert.deepEqual(m.slice(3, 6), [0x7f, 0x10, 11]);
  assert.equal(kindOf(m), 0x10); assert.deepEqual([...sound.decode(m)], [...d]);
  m[10] ^= 1; assert.equal(kindOf(m), null, 'damaged');
  m[30] = 0x7f; assert.equal(kindOf(m), 0x10, 'checksum 7F is always taken');
  assert.ok(def.gapAfter(m) >= 100); assert.ok(def.gapAfter(global.toSyx(global.init(), ctx())) >= 100);
  assert.equal(def.gapAfter(sound.toSyx(d, ctx())), 0);
  for (const f of [0x70, 0x75, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x19, 0x7f, f, 0, 0xf7]));
  assert.equal(def.neverSend(m), null);
});

test('live edits: controllers on the unit\'s own channel, the whole sound until it is known', () => {
  const d = initSound(); const p = par('phaser'); writeParam(d, p, 9);
  assert.deepEqual(sound.sendParam(p, 9, d, withGlobal(3)), [0xb3, 93, 9]);
  assert.deepEqual(sound.sendParam(p, 9, d, withGlobal(21)), [0xb5, 93, 9]);
  assert.equal(sound.sendParam(p, 9, d, ctx()).length, 32);
  assert.deepEqual(sound.slots.recall(1, 2, withGlobal(3)), [0xc3, 6]);
  assert.equal(sound.receive([0xb3, 93, 50], d, withGlobal(3))[15], 50);
  assert.equal(sound.receive([0xb4, 93, 50], d, withGlobal(3)), null);
  assert.equal(sound.receive([0xb3, 91, 1], d, withGlobal(3)), null, 'the Effect selector is no value of the sound');
  assert.equal(sound.receive([0xb3, 71, 3], d, withGlobal(3)), null, 'above the range');
});

test('settings: a unit that never stored any is read as its factory ones and never sent back deaf', () => {
  const raw = msg.settings([32, 127, 76, 12, 126], ctx());
  assert.deepEqual([...decodeSettings(raw)], [...FACTORY_SETTINGS]);
  assert.equal(sendable(raw)[6], 16);
  const f = (k, v) => formatParam(_test.SETTINGS.find((p) => p.key === k), v);
  assert.match(f('channel', 0), /^1$/); assert.match(f('channel', 16), /Omni, sends on 1/); assert.match(f('channel', 31), /sends on 16/);
  assert.match(f('solo', 0), /Channel 2/); assert.match(f('solo', 15), /Not available/); assert.match(f('solo', 16), /Not available/);
  assert.match(f('tuning', 127), /^\+98/); assert.match(f('tuning', 64), /^0/); assert.match(f('transpose', 52), /^-12/);
});

test('simulator: edits, stores, settings and a complete dump sent back', async () => {
  const sim = def.simulate();
  const api = { ctx: ctx(), send: (m) => sim.handle(m), request: async (b, match, dec) => dec(sim.handle(b).find(match)) };
  const d = await sound.slots.fetch(api, 0, 5 - 4);
  for (const c of [ctx(), withGlobal(16)]) for (const p of PARAMS) {
    const { min, max } = paramRange(p);
    for (const v of [min, max, (min + max) >> 1]) if (writeParam(d, p, v)) sim.handle(sound.sendParam(p, readParam(d, p), d, c));
  }
  assert.deepEqual([...sound.decode(sim.handle(sound.request(ctx()))[0])], [...d]);
  sim.handle(sound.slots.store(1, 3, ctx(), d));
  assert.deepEqual([...sim.state.mem[7]], [...d]);
  const results = def.fullDump.map((s) => {
    const m = sim.handle((s.bytes || def.requests.find((x) => x.label === s.request).bytes)(ctx()));
    assert.ok(m.length === 1 && s.accept(m[0]), s.label || s.request);
    return { messages: m };
  });
  await def.afterFullDump({ results });
  const items = def.libraryItems(results.flatMap((r) => r.messages));
  assert.equal(items.length, 13); assert.equal(items.filter((i) => i.object === 'sound').length, 12); assert.equal(items[4].label, 'Sound B1');
  const two = def.simulate(); two.state.mem.forEach((x) => x.fill(0));
  for (const i of items) for (const m of i.msgs) two.handle(m);
  assert.deepEqual(two.state.mem.map((x) => [...x]), sim.state.mem.map((x) => [...x]));
});

test('translator: the same sound comes back; through the shared model the sections stay', () => {
  for (let i = 0; i < 200; i++) {
    const d = random();
    const c = JSON.parse(JSON.stringify(sound.toCommon(d)));
    assert.deepEqual([...sound.fromCommon(c, sound.init()).data.slice(0, 18)], [...d.slice(0, 18)]);
    delete c.extra;
    const o = sound.fromCommon(c, sound.init()).data;
    assert.equal(o.length, SIZE);
    for (const p of PARAMS) { const { min, max } = paramRange(p); const v = readParam(o, p); assert.ok(v >= min && v <= max, `${p.key} ${v}`); }
    assert.ok(Math.abs(o[13] - d[13]) <= 1, `balance ${d[13]} -> ${o[13]}`);
    if (d[13] < 127) { assert.equal(o[1], d[1]); assert.ok(Math.abs(o[0] - d[0]) <= 13); }
    if (d[13] > 0) assert.ok(Math.abs(o[6] - d[6]) <= 16);
    assert.deepEqual([o[3], o[15], o[16]], [d[3], d[15], d[16]]);
    if (d[13] <= 64) assert.deepEqual([o[4], o[5]], [d[4], d[5]]); else assert.deepEqual([o[10], o[12]], [d[10], d[12]]);
  }
  const r = sound.fromCommon({ model: 1, voice: { mode: 'mono' }, osc: [{ wave: 'rom:E.Piano 1' }], filter: { cutoff: 0.4 }, amp: { env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } }, effects: { delay: { type: 'delay', level: 1 }, reverb: { type: 'Hall', level: 0.5 } } }, sound.init());
  assert.deepEqual([r.data[13], r.data[6], r.data[10], r.data[12], r.data[16], r.data[3]], [127, 32, 0, 64, 64, 0]);
  assert.ok(r.report.dropped.some((x) => /Filter/.test(x)) && r.report.dropped.some((x) => /delay/.test(x)) && r.choices.length === 1);
  assert.equal(sound.fromCommon({ model: 1, osc: [{ wave: 'saw' }] }, sound.init()).data[13], 0, 'a plain synth wave: strings');
});
