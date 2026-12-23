// Akai AX80 with the replacement OS (js/devices/defs/akai-ax80.js): settings, messages, the panel's dump and the translator.
// tests/akai-ax80-emu.test.js checks the same against the OS itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as A from '../js/devices/defs/akai-ax80.js';
import ax60 from '../js/devices/defs/akai-ax60.js';
import ax73 from '../js/devices/defs/akai-ax73.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [o] = def.objects, ctx = { channel: 3 };
const P = (k) => A.PARAMS.find((p) => p.key === k);

test('AX80 program: 45 settings, one byte each, every value kept', () => {
  assert.equal(A.PARAMS.length, 45); assert.equal(new Set(A.PARAMS.map((p) => p.offset)).size, 45);
  for (const p of A.PARAMS) for (let v = 0; v <= A._test.maxOf(p); v++) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.equal(d[p.offset], v); assert.deepEqual(A.tidyProgram(d), d); assert.ok(v < 128); }
  assert.deepEqual([...A.tidyProgram(new Uint8Array(45).fill(120))].filter((x) => x === 0).length, 12, 'lists play what they do not have as the first value');
  assert.ok(generatorOf(o)); assert.equal(A._test.LAYOUT.length, new Set(A.PARAMS.map((p) => p.group)).size);
});

test('AX80 messages: program, setting, and nothing of the other Akai units', () => {
  const d = o.init(), m = A.programMsg(33, d);
  assert.deepEqual([m.length, ...m.slice(0, 4)], [50, 0xf0, 0x47, 0x7e, 33]); assert.ok(def.recognise(m)); assert.equal(def.describe(m), 'AX80 program B2');
  assert.throws(() => A.programMsg(64, d));
  assert.deepEqual(o.sendParam(P('cutoff'), 70, d, ctx), [0xf0, 0x47, 0x7e, 0x40, 0x4e, 70, 0xf7]);
  assert.match(def.describe(A.settingMsg(13, 70)), /VCF Cut Off/);
  assert.equal(o.sendAll.build(d, ctx).length, 45);
  assert.deepEqual(o.slots.store(32, 1, ctx, d), [m, [0xc3, 65]]);
  assert.deepEqual([o.slots.recall(-32, 4, ctx), o.slots.recall(0, 0, ctx)], [[0xc3, 4], [0xc3, 32]]); assert.ok(!o.slots.writable(-32));
  for (const other of [ax60, ax73]) { assert.ok(!other.recognise(m)); assert.ok(!def.recognise(other.objects[0].toSyx?.(other.objects[0].init()) ?? [0xf0, 0x47, 1, 0xf7])); }
  const items = def.libraryItems([m, [0xf0, 0x47, 0xf7]]); assert.equal(items.length, 1); assert.equal(items[0].label, 'Program B2');
});

test('AX80 demo: an edit is heard and not stored; the dump holds all 64', async () => {
  const sim = def.simulate(), d = o.init(); writeParam(d, P('cutoff'), 11);
  sim.handle([0xc0, 40]); for (const m of A.allSettings(d)) sim.handle(m);
  assert.deepEqual(sim.state.edit, d); assert.notDeepEqual(sim.state.programs[8], d);
  sim.handle(A.programMsg(8, d)); assert.deepEqual(sim.state.programs[8], d);
  let on; const g = { transport: { sim, on: (t, f) => { on = f; return () => {}; }, _reply: (m) => setTimeout(() => on(m), 1) } };
  assert.deepEqual(await o.slots.fetch({ g, toast() {} }, 0, 8), d);
  await assert.rejects(() => o.slots.fetch({ g }, -32, 0), /ROM/);
});

test('AX80 translator: itself exactly; another synth\'s two oscillators', () => {
  const d = o.init(); writeParam(d, P('wave1'), 3); writeParam(d, P('sub'), 1); writeParam(d, P('xmod'), 2); writeParam(d, P('egSelect'), 1);
  const c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  // without the exact bytes: saw + pulse + sub are one oscillator again
  const e = o.fromCommon({ ...c, extra: undefined }, o.init()).data;
  for (const k of ['range1', 'wave1', 'sub', 'level1', 'range2', 'detune', 'wave2', 'level2', 'cutoff', 'reso', 'vcfEnv', 'a1', 's1', 'lfoWave1', 'level']) assert.equal(readParam(e, P(k)), readParam(d, P(k)), k);
  const r = o.fromCommon({ model: 1, kind: 'patch', name: 'X', osc: [{ wave: 'saw', coarse: 7 }, { wave: 'triangle', coarse: 0 }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 1 } }, o.init());
  assert.deepEqual([readParam(r.data, P('range1')), readParam(r.data, P('range2'))], [1, 19]);
  assert.ok(r.report.dropped.some((x) => /noise/.test(x)) && r.report.approximated.some((x) => /triangle/.test(x)));
});
