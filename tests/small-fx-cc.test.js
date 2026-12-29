// TC Electronic M350, Zoom RFX-2000, Yamaha REV100, Behringer DSP8024: the controllers of their manuals, names that follow the effect, "?", translation.
import test from 'node:test';
import assert from 'node:assert/strict';
import m350, { ROWS as M } from '../js/devices/defs/tc-electronic-m350.js';
import rfx, { ROWS as Z, edit } from '../js/devices/defs/zoom-rfx-2000.js';
import { EFFECTS, CHARACTERS } from '../js/devices/defs/zoom-rfx-2000-data.js';
import rev, { PROGRAMS, TYPES, typeOf } from '../js/devices/defs/yamaha-rev100.js';
import eq, { ROWS as Q, BANDS, copyLeft } from '../js/devices/defs/behringer-dsp8024-ultracurve-pro.js';
import { readParam, formatParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), ctx = { channel: 4, settings: {} };
const view = (o, key, d) => { const p = param(o, key); return { ...p, ...p.dynamic(d, ctx) }; };
const put = (o, d, key, v) => { const p = param(o, key); writeShown(d, p, v, ctx); p.after?.(d, v, ctx); return p.send(v, ctx, d); };

test('the controllers of the manuals, once each', () => {
  assert.deepEqual(ccs(M), [12, 13, 14, 15, 16, 17, 18, 19, 20, 50, 51, 81, 82, 83]); assert.deepEqual(ccs(Z), [8, 80, 84, 85, 86, 87, 88]); assert.deepEqual(ccs(Q), run(0, 63));
  const at = (rows, key) => rows.find((r) => r.key === key).cc; assert.deepEqual(['e1', 'e2', 'e3', 'e4', 'mix'].map((k) => at(Z, k)), [84, 85, 87, 88, 8]); assert.deepEqual(['l0', 'l30', 'l.master', 'r0', 'r30', 'r.master'].map((k) => at(Q, k)), [0, 30, 31, 32, 62, 63]);
  assert.equal(BANDS.length, 31);
});
test('"?", messages, exact translation, generator; every one from documents', () => { for (const def of [m350, rfx]) checkPage(def.objects[0], { ctx }); checkPage(eq.objects[0], { ctx }); for (const def of [m350, rfx, rev, eq]) { checkDemo(def); assert.ok(def.fromDocs); } });

test('RFX-2000: 48 effects, and the controls carry their names and ranges', () => {
  const [o] = rfx.objects; assert.equal(EFFECTS.length, 48); for (const [n, names] of Object.entries(CHARACTERS)) assert.equal(names.length, 11, n);
  for (let i = 0; i < 48; i++) for (let n = 0; n < 4; n++) { const e = edit(i, n); assert.ok(e.label && e.low !== undefined, `${i} ${n}`); if (n === 0) assert.equal(e.high, '11'); assert.doesNotMatch(e.label, / -?\d+ [+-]?\d+$/); }
  const d = o.init(); assert.deepEqual(put(o, d, 'type', 8), [[0xb4, 86, 8]]); assert.deepEqual(['e1', 'e2', 'e3', 'e4'].map((k) => view(o, k, d).label), ['High damp', 'Time x100 ms', 'Time x1 ms', 'Feedback']);
  put(o, d, 'e1', 3); assert.equal(formatParam(view(o, 'e1', d), 3), '4'); put(o, d, 'type', 2); assert.equal(readParam(d, view(o, 'e1', d)), -1, 'a new effect: unknown again');
  put(o, d, 'e1', 10); const v = view(o, 'e1', d); assert.equal(formatParam(v, readParam(d, v)), 'Tunnel');
  assert.equal(readParam(o.receive([0xb4, 86, 3], d, ctx), param(o, 'e1')), -1); assert.equal(readParam(o.receive([0xb4, 86, 2], d, ctx), param(o, 'e1')), 10);
  const { data, report } = o.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { type: 'Room', decay: 0.5, level: 0.3 } } }, o.init()); const back = o.toCommon(data).effects.reverb; assert.equal(back.type, 'Room'); assert.ok(Math.abs(back.decay - 0.5) < 0.01); assert.ok(Math.abs(back.level - 0.3) < 0.01); assert.equal(report.approximated.length, 1);
});

test('REV100: the program gives the type, the type gives the controls', () => {
  const [o] = rev.objects; assert.equal(PROGRAMS.length, 99); assert.deepEqual([1, 20, 21, 40, 41, 50, 51, 60, 61, 70, 71, 76, 77, 79, 80, 84, 85, 88, 89, 99].map((n) => typeOf(n - 1)), ['Reverb', 'Reverb', 'Stereo reverb', 'Stereo reverb', 'Gate reverb', 'Gate reverb', 'Delay', 'Delay', 'Delay / reverb', 'Delay / reverb', 'Flanger', 'Flanger', 'Symphonic', 'Symphonic', 'Flanger', 'Flanger', 'Chorus', 'Chorus', 'Tremolo', 'Tremolo']);
  assert.deepEqual([PROGRAMS[0], PROGRAMS[20], PROGRAMS[40], PROGRAMS[50], PROGRAMS[60], PROGRAMS[70], PROGRAMS[98]], ['Vocal Rev 1', 'Large Hall 1', 'Small Ambience 1', 'Analog Delay 1', 'Electric Piano', 'Soft Flange 1', 'Sequence Pan 2']);
  assert.deepEqual(TYPES['Gate reverb'], ['Pre delay', 'Gate level', 'Effect level', 'Reverb time', 'High damp', 'Release time', 'Filter type', 'Cut-off frequency']); assert.equal(TYPES.Tremolo[5], 'Phase'); assert.equal(TYPES.Chorus[5], 'Filter type');
  const d = o.init(); assert.deepEqual(o.sendAll.build(d, ctx), []); assert.equal(view(o, 'c20', d).label, 'Controller 20');
  assert.deepEqual(put(o, d, 'program', 40), [[0xc4, 40]]); assert.deepEqual(put(o, d, 'c23', 90), [[0xb4, 23, 90]]); assert.equal(view(o, 'c23', d).label, 'Reverb time'); assert.equal(formatParam(view(o, 'c26', d), 127), 'HPF');
  assert.deepEqual(o.sendAll.build(d, ctx), [[0xc4, 40], [0xb4, 23, 90]]); let b = o.init(); for (const m of o.sendAll.build(d, ctx)) b = o.receive(m, b, ctx); assert.deepEqual(b, d);
  put(o, d, 'program', 25); assert.ok(view(o, 'c24', d).hidden); assert.ok(!view(o, 'c23', d).hidden); assert.equal(o.receive([0xc4, 110], d, ctx), null); assert.deepEqual(o.sendAll.build(d, ctx), [[0xc4, 25]]);
  for (const p of o.params) assert.ok(paramRange(p).max < 128);
  for (const [effects, n, text] of [[{ reverb: { type: 'Bright Plate', decay: 0.6, level: 1 } }, 15, 'reverb'], [{ delay: { type: 'Mono', feedback: 0.4, level: 1 } }, 58, 'delay'], [{ modulation: { type: 'Flanger', rate: 0.2, depth: 0.7, level: 1 } }, 70, 'modulation']]) { const { data } = o.fromCommon({ model: 1, kind: 'effect', effects }, o.init()); assert.equal(readParam(data, param(o, 'program')), n); const e = o.toCommon(data).effects[text], q = effects[text]; for (const k of ['decay', 'feedback', 'rate', 'depth']) if (q[k]) assert.ok(Math.abs(e[k] - q[k]) < 0.01, k); }
  assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(d))), o.init()).data, d); const s = rev.simulate(); assert.deepEqual(s.handle([0xc0, 5]), []); assert.equal(readParam(s.state.data, param(o, 'program')), 5);
});

test('DSP8024: the first controller moves all of them; right = left', () => {
  const [o] = eq.objects, c = { channel: 1, settings: { dsp8024Offset: 64 } }, d = o.init(), p = param(o, 'r3'); writeShown(d, p, 70, c); assert.deepEqual(p.send(70, c, d), [[0xb1, 99, 70]]); assert.deepEqual(o.sendAll.build(d, c), [[0xb1, 99, 70]]);
  assert.deepEqual(o.receive([0xb1, 99, 70], o.init(), c), d); assert.equal(o.receive([0xb1, 35, 70], o.init(), c), null); checkPage(o, { ctx: { channel: 4, settings: { dsp8024Offset: 5 } } });
  const e = o.init(); writeShown(e, param(o, 'l30'), 12, ctx); const f = copyLeft(e); assert.equal(readParam(f, param(o, 'r30')), 12); assert.equal(readParam(f, param(o, 'r0')), -1);
});
