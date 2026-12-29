// TC Electronic Finalizer: the controllers of its manual (docs/devices/tc-electronic-finalizer.md), "?", both ways, translation.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS } from '../js/devices/defs/tc-electronic-finalizer.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';
import { readParam } from '../js/core/model/memmap.js';

const [O] = def.objects, at = (section, group, label) => ROWS.find((r) => r.section === section && r.group === group && r.label === label)?.cc;
test('controllers 10 to 104, once each', () => assert.deepEqual(ccs(ROWS), Array.from({ length: 95 }, (_, i) => i + 10)));
test('the table of the manual', () => {
  const T = (s, labels, rows) => rows.forEach((nums, i) => nums.forEach((n, b) => assert.equal(at(s, `${['Low', 'Mid', 'High'][b]} band`, labels[i]), n, `${s} ${labels[i]} ${b}`)));
  T('comp', ['Threshold', 'Ratio', 'Attack', 'Release', 'Level'], [[48, 61, 74], [49, 62, 75], [50, 63, 76], [51, 64, 77], [52, 65, 78]]); T('lim', ['Threshold', 'Ratio', 'Attack', 'Release'], [[53, 66, 79], [54, 67, 80], [55, 68, 81], [56, 69, 82]]); T('exp', ['Threshold', 'Ratio', 'Attack', 'Release'], [[57, 70, 83], [58, 71, 84], [59, 72, 85], [60, 73, 86]]);
  ['Low shelf', 'Band 1', 'Band 2', 'Band 3', 'High shelf'].forEach((g, i) => assert.deepEqual(['Frequency', i % 4 ? 'Bandwidth' : 'Slope', 'Gain'].map((l) => at('eq', g, l)), [32 + 3 * i, 33 + 3 * i, 34 + 3 * i]));
  assert.deepEqual([at('insert', 'Insert types', 'Insert 1'), at('insert', 'Insert types', 'Insert 2'), at('io', 'Fade', 'Level'), at('io', 'Fade', 'Start'), at('dyn', 'Crossover', 'Low to mid'), at('exp', 'All bands', 'Range'), at('lim', 'All bands', 'Ceiling'), at('insert', 'Dynamic EQ', 'Curve')], [29, 26, 27, 28, 87, 94, 92, 104]);
});
test('"?", messages, exact translation, generator', () => { checkPage(O); checkDemo(def); assert.ok(def.fromDocs); for (const r of ROWS) assert.ok(r.help && r.help !== r.label, r.key); assert.equal(new Set(O.sections.map((s) => s.key)).size, 7); for (const r of ROWS) assert.ok(O.sections.some((s) => s.key === r.section)); });
test('what can be loud or silent is not made at random', () => { for (const cc of [10, 11, 14, 15, 18, 21, 25, 27, 28, 30]) assert.equal(param(O, `c${cc}`).generator, false, String(cc)); });
test('translator: a compressor for the three bands', () => {
  const { data, report } = O.fromCommon({ model: 1, kind: 'effect', effects: { dynamics: { type: 'compressor', level: 1, stages: [{ type: 'compressor', amount: 0.5, attack: 0.1 }] }, delay: { type: 'Tape', level: 1 } } }, O.init());
  assert.deepEqual([49, 62, 75, 50].map((cc) => readParam(data, param(O, `c${cc}`))), [64, 64, 64, 13]); assert.deepEqual(report.approximated, ['Effect compressor']); assert.deepEqual(report.dropped, ['Effect Tape']); assert.equal(readParam(data, param(O, 'c30')), -1);
});
