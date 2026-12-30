// Line 6 DL4 MkII: the controllers of its own program 1.10, the unknown settings, one time at a time, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { DELAYS, REVERBS } from '../js/devices/defs/line6-dl4mkii.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2, data: {} }, o = def.objects[0], par = (k) => o.params.find((p) => p.key === k), flat = (l) => l.map((m) => Array.from(m));
// controller -> highest value that the program takes (its jump table at 80134374 and the handlers behind it)
const TAKES = { 1: 29, 2: 15, 3: 127, 4: 127, 11: 127, 12: 8, 13: 127, 14: 127, 15: 127, 16: 127, 17: 127, 18: 127, 19: 2, 20: 127 };

test('each setting is a controller that the unit takes, in its range, on the channel of the page', () => {
  assert.equal(DELAYS.length, 30); assert.equal(REVERBS.length, 16);
  assert.deepEqual(def._test.table.rows.map((r) => r.cc).sort((a, b) => a - b), Object.keys(TAKES).map(Number));
  for (const r of def._test.table.rows) { const top = r.options ? r.options.at(-1)[0] : 127;
    assert.equal(top, TAKES[r.cc], r.key);
    const d = o.init(); writeParam(d, par(r.key), top); assert.deepEqual(flat(par(r.key).send(readParam(d, par(r.key)), ctx, d)), [[0xb2, r.cc, top]], r.key); }
});

test('unknown settings are not sent; the model goes before its knobs', () => {
  assert.deepEqual(flat(o.sendAll.build(o.init(), ctx)), []);
  const d = def._test.table.plain(), out = flat(o.sendAll.build(d, ctx)).map((m) => m[1]);
  assert.equal(out[0], 1); assert.ok(out.indexOf(2) < out.indexOf(17)); assert.ok(!out.includes(12) && !out.includes(3));
});

test('a free time and a note value: only the last one is known', () => {
  const d = o.init(); writeParam(d, par('d.time'), 90); writeParam(d, par('d.note'), 3);
  assert.deepEqual(flat(o.sendAll.build(d, ctx)), [[0xb2, 12, 3]]);
  writeParam(d, par('d.time'), 91); assert.deepEqual(flat(o.sendAll.build(d, ctx)), [[0xb2, 11, 91]]);
});

test('the actions send a press only', async () => {
  const seen = []; for (const a of o.actions.filter((x) => /Looper|Tap/.test(x.label))) await a.run({ ctx, send: (m) => seen.push(...(Array.isArray(m[0]) ? m : [m])) });
  assert.ok(seen.length >= 13); for (const m of seen) { assert.equal(m[0], 0xb2); assert.ok([9, 60, 61, 62, 63, 64, 65, 66].includes(m[1]), String(m)); }
});

test('to the shared model and back', () => {
  const d = def._test.table.plain(); writeParam(d, par('d.type'), 8); writeParam(d, par('d.repeats'), 100); writeParam(d, par('r.type'), 4);
  const c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.equal(c.effects.delay.type, 'Heliosphere');
  assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d));
  delete c.extra; const x = o.fromCommon(c, o.init()).data; assert.equal(readParam(x, par('d.type')), 8); assert.equal(readParam(x, par('d.repeats')), 100); assert.equal(readParam(x, par('r.type')), 4);
});
