// MFB Dominion Club: the controller chart of the manual, pairs with FINE, "?", the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { ROWS } from '../js/devices/defs/mfb-dominion-club.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const [o] = def.objects, ctx = { channel: 4 }, span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
test('every controller of the chart, once', () => assert.deepEqual(ccs(ROWS), [...span(0, 6), ...span(8, 26), 34, 36, 38, 40, 41, 42, ...span(44, 58), ...span(64, 91)]));
test('FINE is always the value controller plus 32', () => { for (const r of ROWS) if (r.cc2) assert.equal(r.cc2[1] - r.cc2[0], 32, r.key); });
test('"?", both directions, exact translation, generator', () => { checkPage(o); checkDemo(def); });
test('a pair, and the value without its FINE', () => {
  const p = param(o, 'f.cutoff'), d = o.init(); writeParam(d, p, 100 * 128 + 64); assert.deepEqual(p.send(0, ctx, d), [[0xb4, 16, 100], [0xb4, 48, 64]]); assert.equal(formatParam(p, readParam(d, p)), '100.5');
  assert.equal(readParam(o.receive([0xb4, 16, 5], o.init(), ctx), p), 640); assert.equal(formatParam(param(o, 'f.contour'), 8192), '0.0'); assert.equal(formatParam(param(o, 'f.contour'), 0), '-64.0');
});
test('translator', () => { const { data } = o.fromCommon({ model: 1, kind: 'patch', osc: [{ on: true, wave: 'saw', level: 1 }], filter: { cutoff: 0.5, envDepth: -0.5 } }, o.init()), b = o.toCommon(data); assert.ok(Math.abs(b.filter.cutoff - 0.5) < 0.001); assert.ok(Math.abs(b.filter.envDepth + 0.5) < 0.001); assert.deepEqual(b.osc.map((x) => x.on), [true, false, false]); });
