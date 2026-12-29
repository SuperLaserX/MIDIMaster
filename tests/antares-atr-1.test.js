// Antares ATR-1: the printed messages, ranges, a question before every write, scales, names, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { DELAYS, scaleOf } from '../js/devices/defs/antares-atr-1.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 4, deviceId: 0 }, [program, song, live, system] = def.objects, T = def._test, set = (o, d, k, v) => writeParam(d, o.params.find((p) => p.key === k), v), chars = (s) => [...s].map((c) => c.charCodeAt(0));
test('messages as in the examples of the manual', () => {
  assert.deepEqual(T.msg({ deviceId: 3 }, 1), [0xf0, 0, 1, 0x26, 3, 1, 0xf7]);
  const s = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 13, 13, 13, 0, 7, 0, 0]); assert.deepEqual(system.sendAll.build(s, ctx), [[0xf0, 0, 1, 0x26, 0, 4, 14, ...s, 0xf7]]);
  const d = program.setName(program.init(), 'My Test name.'); for (const [k, v] of [['speed', 7], ['vtype', 0], ['vdepth', 28], ['vrate', 53], ['vdelay', 11]]) set(program, d, k, v);
  assert.deepEqual(program.slots.store(0, 27, ctx, d), [[0xf0, 0, 1, 0x26, 0, 5, 31, 28, 7, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 28, 53, 11, ...chars('My Test name.'), 0xf7]]);
  const g = song.setName(song.init(), 'My test name.'); for (const [k, v] of [['speed', 7], ['vtype', 0], ['vdepth', 28], ['vrate', 53], ['vdelay', 11]]) set(song, g, k, v); [10, 11, 12, 0, 124, 125, 126, 127].forEach((v, i) => set(song, g, `step${i}`, v));
  assert.deepEqual(song.slots.store(0, 4, ctx, g), [[0xf0, 0, 1, 0x26, 0, 6, 34, 5, 7, 0, 28, 53, 11, ...chars('My test name.'), 10, 11, 12, 0, 124, 125, 126, 127, 0, 0, 0, 0, 0, 0, 0, 0xf7]]);
  assert.deepEqual([DELAYS[0], DELAYS[11], DELAYS[25], DELAYS.length], [0, 370, 3500, 26]); assert.deepEqual(song.slots.recall(0, 19, ctx), [[0xf0, 0, 1, 0x26, 0, 1, 0xf7], [0xc4, 19]]);
});
test('every byte has a setting, all its values are in range, texts and numbers agree', () => {
  for (const [o, k] of [[program, 5], [song, 6], [system, 4]]) {
    const seen = new Set(k === 4 ? [] : [0]); for (const p of o.params) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i); const at = k === 5 ? 18 : 6; if (k > 4) for (let i = 0; i < 13; i++) seen.add(at + i); assert.equal(seen.size, o.size, o.key);
    for (const p of o.params) for (const v of p.options ? p.options.map(([n]) => n) : [p.min, p.max]) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(T.fits(k, d), p.key); assert.deepEqual(p.send(v, ctx, d), []); if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, p.key); }
  }
  const d = system.init(); set(system, d, 'detune', -30); assert.deepEqual([...d.slice(12)], [30, 1]);
});
test('nothing out of range is sent, and every write asks', () => {
  const bad = program.init(); bad[1] = 26; assert.throws(() => program.slots.store(0, 0, ctx, bad), /Nothing was sent/); const m = program.toSyx(program.init(), ctx), off = [...m]; off[9] = 3; assert.equal(def.skipOnSend(m), null); assert.ok(def.skipOnSend(off)); assert.ok(!def.recognise(off)); const steps = song.toSyx(song.init(), ctx); steps[7 + 19] = 60; assert.ok(def.skipOnSend(steps));
  assert.match(program.slots.storeQuestion(0, 6, ctx, program.init()), /"Init" in program 7\?.*lost/); assert.match(system.sendAll.question(), /cannot be read/); assert.match(def.sendQuestion([m, m, song.toSyx(song.init(), ctx), system.toSyx(system.init(), ctx)]), /2 programs, song 1, the system settings/); assert.equal(def.sendQuestion([T.msg(ctx, 2)]), null);
  assert.ok(def.gapAfter(m) >= 200); assert.equal(def.gapAfter(T.msg(ctx, 2)), 0); assert.ok(def.objects.every((o) => !o.fetch && !o.receive));
});
test('the demo unit keeps what is stored; live controllers only with a number', async () => {
  const unit = def.simulate(), d = program.setName(program.init(), 'A→b¥~'); assert.equal(program.name(d), 'A→b¥'); for (const x of program.slots.store(0, 9, ctx, d)) unit.handle(x); assert.equal(program.name(unit.state.programs.get(10)), 'A→b¥'); assert.deepEqual(program.fromSyx(def.libraryItems([program.toSyx(d, ctx)])[0].msgs), d);
  const p = live.params.find((x) => x.key === 'delay'), l = live.init(); assert.deepEqual(p.send(5, ctx, l), []); assert.ok(p.dynamic(l).disabled); l[4] = 16; assert.deepEqual(p.send(5, ctx, l), [[0xb4, 16, 5]]); await live.actions[2].run({ ctx, send: async (x) => unit.handle(x) }); assert.equal(unit.state.bypass, 1); assert.equal(unit.state.refused, 0);
});
test('scales as in the chart of the manual', () => { const on = (k, s) => scaleOf(k, s).flatMap((v, i) => (v ? [i] : [])); assert.deepEqual(on(2, 'Major'), [1, 2, 4, 6, 7, 9, 11]); assert.deepEqual(on(11, 'Harmonic minor'), [1, 2, 4, 6, 7, 10, 11]); assert.deepEqual(on(9, 'Phrygian'), [0, 2, 4, 5, 7, 9, 10]); assert.equal(on(0, 'Chromatic').length, 12); });
test('translator', () => {
  const d = program.setName(program.init(), 'Duet'); set(program, d, 'vtype', 2); set(program, d, 'note3', 0); const c = program.toCommon(d); assert.deepEqual(program.fromCommon(c).data, d); assert.deepEqual(program.fromCommon({ ...c, extra: undefined }).data, d); assert.ok(T.fits(5, program.fromCommon({ name: 'x~', effects: { modulation: { type: 'Vibrato', rate: 9, depth: -1 }, delay: {} } }).data)); assert.ok(program.fromCommon({}).report.dropped.length);
});
