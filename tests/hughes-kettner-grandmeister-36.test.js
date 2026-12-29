// Hughes & Kettner GrandMeister 36: the maker's controller lists and ranges, "?", the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS } from '../js/devices/defs/hughes-kettner-grandmeister-36.js';
import { readParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const [o] = def.objects, ctx = { channel: 0 }, at = (cc, v, k) => readParam(o.receive([0xb0, cc, v], o.init(), ctx), param(o, k));
test('every controller of the list once, gain and volume by the direct ones', () => assert.deepEqual(ccs(ROWS), [1, 4, 9, 12, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 52, 53, 54, 55, 56, 57, 63, 64]));
test('"?", both directions, exact translation, generator', () => { checkPage(o); checkDemo(def); });
test('the ranges of the chart', () => {
  const soak = [[25, 0], [26, 26], [51, 26], [52, 52], [77, 52], [78, 78], [101, 78], [102, 102], [127, 102]]; for (const [v, x] of soak) assert.equal(at(30, v, 'soak'), x);
  for (const [v, x] of [[31, 0], [32, 32], [95, 64], [96, 96]]) assert.equal(at(31, v, 'channel'), x); assert.equal(at(64, 63, 'boost'), 0); assert.equal(at(64, 64, 'boost'), 127);
  assert.equal(def._test.MS(0), 51); assert.equal(def._test.MS(127), 1360);
});
test('translator', () => {
  const { data, report } = o.fromCommon({ model: 1, kind: 'effect', tone: { bass: 0, treble: 1 }, effects: { distortion: { type: 'Lead', drive: 0.5, level: 1 }, phaser: { type: 'Phaser', rate: 1, level: 0.5 }, reverb: { type: 'Hall', level: 0.5 }, eq: { type: 'EQ', level: 1 } } }, o.init()), v = (k) => readParam(data, param(o, k)), b = o.toCommon(data);
  assert.deepEqual([v('channel'), v('gain'), v('treble'), v('mod.type'), v('mod.on'), v('rev.on'), v('dly.on')], [64, 64, 127, 64, 127, 127, 0]); assert.ok(report.dropped.includes('Effect EQ')); assert.deepEqual([b.effects.distortion.type, b.effects.modulation.type, b.effects.delay], ['Lead', 'Phaser', undefined]);
});
