// Roland A-90EX: messages and values of the manual, every setting once, the hidden part stays as it is, performances, system, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-a90ex.js';
import { PATCHES, DAMP, MIDS, kindOf } from '../js/devices/defs/roland-a90ex-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { CATEGORY_LABEL } from '../js/core/mainlib/categories.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';

const ctx = { deviceId: 0x10 }, [perf, system] = def.objects, T = def._test, p = (k, o = perf) => o.params.find((x) => x.key === k), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const client = (unit) => ({ request: async (bytes, { collect }) => { for (const r of unit.handle(Uint8Array.from(bytes))) collect({ raw: Uint8Array.from(r) }); }, send: async (m) => unit.handle(m) });
const apiOf = (unit) => ({ ctx, g: { demo: true, client: client(unit) }, send: async (m) => unit.handle(m) });

test('the example of the manual, addresses and sizes', () => {
  assert.equal(hex(T.say(ctx, addrToInt([0, 0, 0x22, 6]), [3])), 'f0 41 10 7d 12 00 00 22 06 03 55 f7'); // channel 4 for external zone A
  const d = perf.init(); writeParam(d, p('z0_6'), 3); assert.equal(hex(p('z0_6').send(3, ctx, d)).slice(15, 29), '00 00 26 06 03'); // the same for internal zone A
  assert.equal(T.SIZE, 1173); assert.deepEqual(T.OFF, [0, 161, 251, 341, 431, 521, 616, 711, 806, 901]);
  assert.equal(hex(T.asks(ctx, T.MEMORY(63))[9]), 'f0 41 10 7d 11 01 3f 2a 00 00 00 02 10 04 f7'); assert.equal(hex(T.asks(ctx, T.LIVE)[0]).slice(15, 38), '00 00 20 00 00 00 01 21');
  assert.deepEqual(T.OTHER.map(([a]) => a).slice(0, 2), [addrToInt([0, 0, 0x10, 0]), addrToInt([1, 0x40, 0x30, 0])]); assert.deepEqual([T.OTHER[0][1], T.OTHER[1][1], T.OTHER.at(-1)[1]], [addrToInt([3, 0x7c]), 0x42, addrToInt([0x0c, 4])]);
});
test('names and scales of the manual', () => {
  assert.equal(PATCHES.length, 128); assert.equal(new Set(PATCHES).size, 128);
  for (const [n, s] of [[1, 'St.Concert 1'], [32, 'JV80 Piano 3'], [33, 'SA E.Grand 1'], [64, '60s Organ 1'], [65, '60s Organ 2'], [96, 'Dawn 2 Dusk'], [97, 'Square Pad'], [128, 'Pedal Bass']]) assert.equal(PATCHES[n - 1], s);
  assert.equal(DAMP.length, 18); assert.equal(MIDS.length, 17); assert.deepEqual(['CP E.Grand', 'SA Rhodes 1', 'FM EP 3_4', 'B-3 Organ 1', 'Sqr Organ', 'Vibe', 'St.Strings', 'OB Thick Pad', 'Synth Brass1', 'Heaven', 'Sawteeth', 'Finger Bass1'].map((s) => kindOf(PATCHES.indexOf(s))), ['el-piano', 'el-piano', 'el-piano', 'organ', 'organ', 'mallet', 'strings', 'soft-pad', 'synth-brass', 'soft-pad', 'hard-lead', 'bass']); assert.ok(PATCHES.every((_, i) => CATEGORY_LABEL[kindOf(i)]));
  const f = (k, v, o) => p(k, o).format(v); assert.deepEqual([1, 64, 127].map((v) => f('s55', v, system)), ['427.4 Hz', '440.0 Hz', '452.6 Hz']); assert.deepEqual([f('z0_9', 28), f('z0_9', 100), f('fx11', 49), f('fx11', 79), f('z0_86', 14), f('z0_86', 114)], ['-36', '+36', '-15', '+15', '-50', '+50']);
});
test('every setting reaches the unit', () => {
  for (const o of [perf, system]) {
    assert.equal(new Set(o.params.map((x) => x.key)).size, o.params.length);
    for (const x of o.params) for (const v of x.options ? x.options.map((q) => q[0]) : [x.min, x.max]) {
      if (o === system && x.key === 's1') continue; // selects a performance
      const unit = def.simulate(), start = o === perf ? T.demo(3) : o.init(), key = o === perf ? 'now' : 'system'; unit.state[key] = Uint8Array.from(start);
      const d = Uint8Array.from(start); writeParam(d, x, v); assert.equal(readParam(d, x), v, x.key); unit.handle(x.send(v, ctx, d)); assert.deepEqual(unit.state[key], d, `${x.key} ${v}`);
    }
  }
});
test('every byte of an internal zone is shown once', () => { const seen = new Set(perf.params.filter((x) => x.section === 'z2').flatMap((x) => (x.bytes ? [x.offset, x.offset + 1] : [x.offset]))); assert.equal(seen.size, 95); assert.equal(Math.min(...seen), T.zone(2)); });
test('the highest key is never below the lowest', () => { const d = perf.init(); writeParam(d, p('z1_8'), 40); writeParam(d, p('z1_7'), 60); assert.equal(readParam(d, p('z1_8')), 60); writeParam(d, p('z1_8'), 20); assert.equal(readParam(d, p('z1_7')), 20); });
test('reading, playing, storing; the part that is not shown stays', async () => {
  const unit = def.simulate(), api = apiOf(unit), now = await perf.fetch(api); assert.deepEqual(now, unit.state.now);
  const d = await perf.slots.fetch(api, 0, 9); assert.deepEqual(d, unit.state.mem[9]); assert.deepEqual(unit.state.now, d); assert.equal(d[T.OFF[2] + 0x15], 9); assert.equal(await perf.slots.fetchName(api, 0, 63), 'Demo I88');
  writeParam(d, p('z0_21'), 5); const msgs = perf.slots.store(0, 20, ctx, d); assert.ok(msgs.every((m) => m.length <= 128 + 11)); assert.equal(await perf.slots.stored(api, 0, 20, d), false); for (const m of msgs) unit.handle(m); assert.equal(await perf.slots.stored(api, 0, 20, d), true);
  assert.deepEqual(unit.state.mem[21], T.demo(21)); assert.deepEqual(unit.state.mem[20].slice(T.OFF[9]), T.demo(9).slice(T.OFF[9]));
});
test('the old performance is copied before a store and comes back', async () => {
  const unit = def.simulate(), sent = [], kept = [], api = { ctx, confirm: async () => true, toast() {}, request: async (b, match, pick) => { for (const r of unit.handle(Uint8Array.from(b))) if (match(r)) return pick(r); throw new Error('none'); }, g: { entry: { id: 'roland-a90ex' }, host: { library: { put: async (x) => kept.push(x) } }, client: { send: async (m) => { sent.push(m); unit.handle(m); } } } };
  const two = perf.slots.store(0, 4, ctx, T.demo(30)).slice(0, 3); assert.equal(await def.beforeWrite(api, two), true); assert.equal(kept.length, 1);
  for (const m of two) unit.handle(m); assert.equal(T.name(unit.state.mem[4]), 'Demo I47'); await perf.actions[1].run(api); assert.deepEqual(unit.state.mem[4], T.demo(4)); assert.ok(sent.length >= 3);
});
test('files, complete dump, system', () => {
  const unit = def.simulate(), all = [];
  for (const s of def.fullDump) { const l = unit.handle(Uint8Array.from(s.bytes(ctx))); assert.ok(l.every((m) => s.accept(m) && def.recognise(m) && !/unknown/.test(def.describe(m))), s.label); assert.ok(s.expect(l), s.label); assert.equal(s.expect(l.slice(1)), false); all.push(...l); }
  const items = def.libraryItems(all); assert.equal(items.length, 66); assert.deepEqual(items.find((x) => x.label === 'Performance I88').data, T.demo(63));
  const d = T.demo(7); assert.deepEqual(perf.fromSyx(perf.sendAll.build(d, ctx)), d); assert.equal(perf.fromSyx(perf.sendAll.build(d, ctx).slice(1)), null);
  const s = system.init(); s[0x37] = 70; s[0x20] = 3; s[1] = 9; for (const m of system.sendAll.build(s, ctx)) unit.handle(m); assert.equal(unit.state.system[1], 0); assert.equal(unit.state.system[0x20], 3); assert.equal(unit.state.system[0x37], 70); assert.deepEqual(system.fromSyx([Uint8Array.from(system.toSyx(s, ctx))]), s);
});
test('values out of range from a file', () => { const d = T.safe(new Uint8Array(T.SIZE).fill(127)); for (const x of perf.params) { const v = readParam(d, x); assert.ok(v >= (x.min ?? 0) && v <= (x.max ?? x.options.length - 1), x.key); } });
test('identity and damaged messages', () => { const [r] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.ok(def.identity(r)); const m = T.say(ctx, 3, [1]); m[m.length - 2] ^= 1; assert.ok(def.skipOnSend(m)); assert.equal(parseDt1(m, [0x7d]).ok, false); });
test('translator', () => {
  for (let i = 0; i < 12; i++) { const d = T.demo(i), c = perf.toCommon(d); assert.deepEqual(perf.fromCommon(c).data, d); const x = perf.fromCommon({ ...c, extra: undefined }).data; assert.equal(T.name(x), T.name(d)); assert.equal(T.show(x), T.show(d)); }
  const { data: d, report } = perf.fromCommon({ kind: 'patch', name: 'Two things', osc: [{ wave: 'saw' }, { wave: 'rom:Warm Strings', coarse: 12, level: 0.5 }], effects: { reverb: { type: 'Room', level: 0.5 }, eq: { level: 1, bands: [{ kind: 'lowshelf', gain: 20 }] }, modulation: { type: 'Phaser', level: 1 } } });
  assert.equal(T.show(d), 'Sawteeth'); assert.equal(PATCHES[readParam(d, p('z1_21'))], 'Warm Strings'); assert.equal(readParam(d, p('z1_9')), 76); assert.deepEqual([d[T.zone(2)], d[T.FX], d[T.FX + 11]], [0, 0, 79]); assert.ok(report.dropped.some((x) => /Phaser/.test(x)));
});
