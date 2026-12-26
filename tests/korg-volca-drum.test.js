// Korg volca drum (korg-volca-drum*.js): link, kits, programs, messages, translators, the simulated unit, SYRO sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/korg-volca-drum.js';
import * as V from '../js/devices/defs/korg-volca-drum-data.js';
import { readSyro, syroWav, syroImage } from '../js/devices/defs/korg-syro.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { differs, dice, volcaWav } from './helpers/korg-volca-unit.js';

const { kitObject: kit, programObject: program } = T, same = (a, b, what) => assert.equal(differs(a, b), '', what);
const by = (o, key) => o.params.find((p) => p.key === key), kinds = [kit, program];

test('MIDI IN only: nothing is asked for', () => {
  const l = def.link({ output: 'volca' }); assert.ok(!l.can.includes('reply') && l.can.includes('sysex') && l.can.includes('pc'));
  for (const o of kinds) assert.ok(!o.fetch && !o.slots.fetch, o.key); assert.equal(program.notLive, true);
});
test('every setting is written and read at its own place', () => {
  for (const o of kinds) {
    const r = dice(5), keys = new Set(); assert.ok(o.params.length > 100);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = o.init(), lo = p.options ? 0 : p.min ?? 0, hi = p.options ? p.options.length - 1 : p.max ?? 255;
      for (const v of [lo, hi, lo + r(hi - lo + 1)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); }
      writeParam(d, p, readParam(o.init(), p)); // back
    }
  }
});
test('a knob goes as its control change; pitch quantize sends the pitches again', () => {
  const d = kit.init(), p = by(kit, 'p2l1level'); writeParam(d, p, 255); assert.deepEqual(kit.sendParam(p, 255, d), [0xb2, 17, 127]);
  const q = by(kit, 'p1quant'); writeParam(d, q, 1); const m = kit.sendParam(q, 1, d); assert.equal(m.length, 3); assert.deepEqual(m[0], [0xb1, 53, V.ccFor('sw', 1)]);
  for (const what of ['u', 's']) for (let v = 0; v < 128; v++) assert.equal(V.valueOf(what, V.ccFor(what, V.valueOf(what, v))), V.valueOf(what, v));
  for (let s = 0; s < 5; s++) for (let m = 0; m < 3; m++) for (let e = 0; e < 3; e++) assert.equal(V.valueOf('src', V.ccFor('src', s << 4 | m << 2 | e)), s << 4 | m << 2 | e);
});
test('kits and programs there and back, as messages and by the simulated unit', () => {
  const sim = def.simulate();
  for (const o of kinds) {
    const d = o.init(), r = dice(9); for (const p of o.params) writeParam(d, p, p.options ? r(p.options.length) : (p.min ?? 0) + r((p.max ?? 255) - (p.min ?? 0) + 1));
    const [m] = o.slots.store(0, 11, {}, d), x = V.parse(m); assert.deepEqual([x.kind, x.n], [o.key, 11]); if (o === program) d[4] = 11; same(d, x.data, o.key);
    sim.handle(m); same(d, sim.state[o === kit ? 'kits' : 'programs'][11], 'stored'); same(d, o.fromSyx([m]), 'from a file'); assert.ok(def.recognise(m)); assert.match(def.describe(m), /12$/);
    assert.match(def.sendQuestion([m]), /cannot be read first/); assert.equal(def.sendQuestion([[0xb0, 1, 2]]), null);
  }
  sim.handle([0xc0, 11]); assert.equal(sim.state.program[4], 11);
});
test('only whole kits and programs go out, on SysEx channel 1', () => {
  const m = V.msg.kit(2, V.initKit()), other = Uint8Array.from(m); other[2] = 0x35; assert.equal(def.skipOnSend(m), null);
  for (const fn of [0x0e, 0x10, 0x1c, 0x1d, 0x40, 0x4e, 0x51]) assert.equal(typeof def.skipOnSend([0xf0, 0x42, 0x30, 0, 1, 0x50, fn, 0xf7]), 'string');
  assert.equal(typeof def.skipOnSend(m.slice(0, 40)), 'string'); same(def.rewriteOnSend(other)[0], m);
});
test('the Head Library: whole between volca drums, levels and pans from another drum kit', () => {
  const d = V.initKit(); d[V.partAt(3) + 18] = 206; const c = kit.toCommon(d); same(d, kit.fromCommon(JSON.parse(JSON.stringify(c))).data); assert.equal(c.notes.length, 6);
  const r = kit.fromCommon({ kind: 'rhythm', notes: [{ note: 38, name: 'Snare', level: 0.5, pan: -0.5 }, { note: 36, name: 'Kick', level: 1, pan: 0 }, ...V.upTo(6).map((i) => ({ note: 60 + i, name: 'x', level: 0.2 }))] });
  assert.equal(r.data[V.partAt(1) + 1], 128); assert.equal(r.data[V.partAt(1) + 18], 206); assert.equal(r.data[V.partAt(0) + 1], 255); assert.ok(r.report.dropped.length);
  const p = program.init(); p[5] = 3; same(p, program.fromCommon(program.toCommon(p)).data);
});
test('SYRO: sound there and back', () => {
  const r = dice(2), blocks = [32, 256, 256, 256].map((n) => Uint8Array.from(V.upTo(n), () => r(256)));
  const wav = syroWav([{ gap: 10000 }, ...blocks.flatMap((block) => [{ block }, { gap: 35 }]), { gap: 3000 }]), back = readSyro(wav); assert.equal(back?.length, 4); back.forEach((b, i) => same(blocks[i], b.data ?? b.header, `block ${i}`));
});
test('the update sound gives the program image', { skip: volcaWav('drum') ? false : 'no update here' }, () => { assert.ok(syroImage(volcaWav('drum'))?.length >= 440000); });
test('SYRO sound is what the maker\'s encoder gives, sample for sample', { skip: volcaWav('fm') ? false : 'no update here' }, () => {
  const w = volcaWav('fm'), l = readSyro(w).map((x) => x.data ?? x.header), k = l.findIndex((b, i) => i && b.every((x) => x === b[0])), at = 44; // up to the first block the updates write in short
  const o = syroWav(l.slice(0, k).flatMap((block, i) => [{ gap: [10000, 8000][i] ?? 35 }, { block }])); assert.ok(k > 5);
  let n = 0; for (let i = at; i < o.length - 200; i++) if (o[i] !== w[i]) n++; assert.equal(n, 0);
});
