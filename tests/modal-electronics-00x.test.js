// Modal 001 and 008: their tables against the charts of the manuals (001 p. 41-43, 008 p. 35-37), and both ways through the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import m001 from '../js/devices/defs/modal-electronics-001.js';
import m008 from '../js/devices/defs/modal-electronics-008.js';

const ctx = { channel: 2 }, span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), sorted = (l) => [...l].sort((a, b) => a - b);
const ccs = (d) => sorted(d._test.table.rows.map((r) => r.cc)), row = (d, cc) => d._test.table.rows.find((r) => r.cc === cc), P = (d) => Object.fromEntries(d.objects[0].params.map((p) => [p.key, p]));

test('every controller of the charts once (1 and 64 are played, 6 38 98 99 are the NRPN)', () => {
  assert.deepEqual(ccs(m001), sorted([2, 3, 4, 5, ...span(7, 31), ...span(33, 37), ...span(39, 63), ...span(65, 96), ...span(100, 114), 117]));
  assert.deepEqual(ccs(m008), sorted([2, 3, 4, 5, 7, 8, 9, 10, ...span(13, 19), ...span(21, 31), 36, 37, 47, 48, 50, 59, 74, 94, 95, 96, ...span(100, 104), 106, 107, 113, 114]));
  for (const [cc, key] of [[21, 'f.eg'], [44, 'm1.cut'], [56, 'm2.reso'], [67, 'mv.vca'], [70, 'mn.w1'], [72, 'mn.w2'], [77, 'mn.vca'], [85, 'mw.vca'], [93, 'ma.vca'], [105, 'mv.slope'], [71, 'j.x'], [117, 'j.ny']]) assert.equal(row(m001, cc).key, key);
});

test('offsets and ranges as printed', () => {
  const t = (d, k, v) => P(d)[k].format(v); assert.deepEqual([t(m001, 'o1.note', 0), t(m001, 'o1.note', 48), t(m001, 'f.eg', 0), t(m001, 'j.x', 123), t(m001, 'k.transpose', 24), t(m008, 'k.octave', 4), t(m008, 'o2.fine', 127)], ['-24', '+24', '-63', '+60', '-24', '+2', '+64']);
  assert.deepEqual([P(m001)['l2.note'].min, P(m001)['l2.note'].max, P(m008)['f.mode'].max, P(m001)['a.length'].max], [13, 113, 15, 96]);
});

test('settings are unknown at first, go out as controllers and come back; sounds return exactly', () => {
  for (const d of [m001, m008]) {
    const o = d.objects[0], T = d._test.table; let x = o.init(); assert.deepEqual(o.sendAll.build(x, ctx), []);
    o.params.forEach((p, i) => { const r = T.rows[i], v = r.options ? r.options[i % r.options.length][0] : (r.min ?? 0) + (i * 7) % ((r.max ?? 127) - (r.min ?? 0) + 1); writeParam(x, p, v); });
    const msgs = o.sendAll.build(x, ctx); assert.equal(msgs.length, T.rows.length); assert.ok(msgs.every((m) => m[0] === 0xb2 && m[2] < 128));
    let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx) ?? back; assert.deepEqual([...back], [...x]);
    assert.equal(readParam(back, o.params[0]), readParam(x, o.params[0])); assert.deepEqual([...o.receive([0xc2, 5], back, ctx)], [...o.init()]);
    assert.deepEqual([...o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(x))), o.init()).data], [...x]);
    const c = o.toCommon(o.fromCommon({ model: 1, kind: 'patch', osc: [{ on: true, wave: 'square', level: 1 }], filter: { type: 'lpf', cutoff: 0.5, envDepth: -0.5, env: { attack: 0.1 } }, lfo: [{ rate: 0.25, wave: 'square' }] }, o.init()).data);
    assert.ok(Math.abs(c.filter.cutoff - 0.5) < 0.01 && Math.abs(c.filter.envDepth + 0.5) < 0.02); assert.equal(c.lfo[0].wave, 'square');
  }
});
