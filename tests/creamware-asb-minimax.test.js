// Creamware Minimax ASB: the controller table of the manual, "?", the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS } from '../js/devices/defs/creamware-asb-minimax.js';
import { readParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
test('every controller of the table once, but for pedals, data entry, bank, channel, overload and mode messages', () => assert.deepEqual(ccs(ROWS), [1, 5, 7, ...span(11, 30), ...span(33, 38), ...span(40, 61), 65, 68, ...span(70, 74), ...span(80, 86), ...span(90, 96), 98, 99, 100, 107]));
test('"?", both directions, exact translation, generator', () => { checkPage(def.objects[0]); checkDemo(def); });
test('translator: levels and switches of the mixer, waves are left alone', () => {
  const [o] = def.objects, { data, report } = o.fromCommon({ model: 1, kind: 'patch', osc: [{ on: true, wave: 'saw', level: 0.5 }, { on: true, wave: 'noise', level: 0.3 }], filter: { cutoff: 1 } }, o.init()), v = (k) => readParam(data, param(o, k));
  assert.deepEqual([v('m.1'), v('m.1on'), v('m.2on'), v('m.noise'), v('o1.wave'), v('f.cutoff')], [64, 127, 0, 38, -1, 127]); assert.ok(report.dropped.some((x) => /wave/.test(x)));
});
