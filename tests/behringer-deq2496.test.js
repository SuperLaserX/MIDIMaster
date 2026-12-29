// Behringer DEQ2496: the two rows of controllers for the graphic equalizer, their scale, the copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { BANDS, presetLabel } from '../js/devices/defs/behringer-deq2496.js';

const { T, copy } = def._test, o = def.objects[0], ctx = { channel: 4, settings: {} };

test('31 bands a side on 1-31 and 33-63, 0.5 dB a step', () => {
  assert.equal(BANDS.length, 31); for (let i = 1; i < 31; i++) { const r = BANDS[i] / BANDS[i - 1]; assert.ok(r > 1.19 && r < 1.35, String(BANDS[i])); }
  const ccs = T.rows.map((r) => r.cc); assert.deepEqual(ccs, [...Array.from({ length: 31 }, (_, i) => i + 1), ...Array.from({ length: 31 }, (_, i) => i + 33)]);
  const p = o.params[0]; assert.deepEqual([p.format(0), p.format(30), p.format(60), p.format(33)], ['-15.0 dB', '0.0 dB', '+15.0 dB', '+1.5 dB']); for (let v = 0; v <= 60; v++) assert.equal(p.parse(p.format(v)), v);
  assert.deepEqual([presetLabel(0), presetLabel(64)], ['0 INITIAL DATA', '64']);
});

test('the curve both ways, on its channel only; the copies', () => {
  const d = T.init(); T.rows.forEach((r, i) => T.set(d, r.key, (i * 7) % 61)); const sent = o.sendAll.build(d, ctx); assert.equal(sent.length, 62);
  let back = T.init(); for (const m of sent) { assert.equal(m[0], 0xb4); back = o.receive(m, back, ctx) ?? back; } assert.deepEqual(back, d); assert.equal(o.receive([0xb3, 1, 5], d, ctx), null);
  const c = copy('l', 'r')(d); for (let i = 1; i <= 31; i++) assert.equal(T.get(c, `r${i}`), T.get(d, `l${i}`));
  assert.equal(T.get(o.receive([0xb4, 33, 61], d, ctx), 'r1'), 60, 'the printed 61 is taken as the highest step');
});
