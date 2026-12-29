// Jomox MBase 11, M.Brane 11, Mod.Brane 11: the controller tables of the manuals, pairs of controllers, "?", what is never sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import base from '../js/devices/defs/jomox-mbase-11.js';
import brane from '../js/devices/defs/jomox-mbrane-11.js';
import mod from '../js/devices/defs/jomox-modbrane-11.js';
import { MBASE, MBRANE, MODBRANE, STORE } from '../js/devices/defs/jomox-brane-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const ctx = { channel: 4 };
test('every sound controller of the tables, once', () => {
  assert.deepEqual(ccs(MBASE), [100, 101, 102, 103, 104, 105, 106, 107, 113, 114, 115, 117, 120, 121, 122, 123]);
  assert.deepEqual(ccs(MBRANE), [90, 91, 92, 93, 94, 95, 96, 97, 100, 101, 102, 103, 106, 107, 109, 110, 112, 114, 115, 116, 117, 119, 120, 121, 122, 123]);
  assert.deepEqual(ccs(MODBRANE), [93, 97, 101, 103, 107, 108, 109, 110, 111, 112, 114, 115, 116, 117, 119, 121, 122, 123, 124, 125]);
  for (const c of [62, 98, 99, 104, 105]) assert.ok(!ccs(MBRANE).includes(c), 'store and calibration are not settings');
});
test('"?", both directions, exact translation, generator', () => { for (const def of [base, brane, mod]) { checkPage(def.objects[0]); checkDemo(def); } });
test('M.Brane: 8 bits in two controllers; the texts of the display', () => {
  const [o] = brane.objects, d = o.init(), p = param(o, 'm1.pitch'); writeParam(d, p, 200); assert.deepEqual(p.send(200, ctx, d), [[0xb4, 90, 1], [0xb4, 91, 72]]);
  const f = (k, v) => formatParam(param(o, k), v); assert.deepEqual([f('m1.damp', 0), f('m1.damp', 128), f('m1.damp', 255)], ['-128', '0', '+127']); assert.deepEqual([f('gate', 0), f('gate', 31), f('gate', 32), f('gate', 127)], ['A00', 'A62', 'b00', 'd62']); assert.equal(f('decay', 100), '200');
  assert.equal(readParam(o.receive([0xb4, 120, 64], d, ctx), param(o, 'lfo.to')), 64); assert.equal(formatParam(param(mod.objects[0], 'm2.to'), 0), '-128');
});
test('Store asks first and sends one controller', async () => {
  const sent = [], api = (yes) => ({ ctx, confirm: async () => yes, send: (m) => sent.push(m) }); await STORE.run(api(false)); assert.deepEqual(sent, []); await STORE.run(api(true)); assert.deepEqual(sent, [[0xb4, 62, 64]]);
  assert.ok(brane.objects[0].actions.includes(STORE)); assert.ok(!base.objects[0].actions.includes(STORE) && !mod.objects[0].actions.includes(STORE));
});
test('translator: a drum of another unit', () => {
  for (const def of [base, brane, mod]) { const [o] = def.objects, { data, report } = o.fromCommon({ model: 1, kind: 'patch', osc: [{ on: true, wave: 'sine', coarse: 0, level: 1 }, { on: true, wave: 'noise', level: 0.5 }], amp: { level: 1, env: { attack: 0, decay: 0.5, sustain: 0 } } }, o.init()), b = o.toCommon(data); assert.ok(Math.abs(b.osc[0].coarse) <= 1); assert.ok(Math.abs(b.osc.at(-1).level - 0.5) < 0.01); assert.ok(Math.abs(b.amp.env.decay - 0.5) < 0.01); assert.ok(report.approximated.length); }
});
