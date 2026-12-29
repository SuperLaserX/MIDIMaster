// Future Retro 777: the controller map and the NRPN table of its manual, "?", steps as lanes.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { SCALES, FIELDS, STEP_ROWS, PLAY_ROWS, choose } from '../js/devices/defs/future-retro-777.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import { formatParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const [steps, play] = def.objects, ctx = { channel: 2 }, sent = (o, key, v) => { const p = param(o, key), d = o.init(); p.set(d, v); return p.send(v, ctx, d); }, text = (o, key, v) => formatParam(param(o, key), v);
test('the lists and the map of the manual', () => {
  assert.equal(SCALES.length, 50); assert.equal(SCALES[49], '13#11'); assert.deepEqual(FIELDS.map((f) => f[2]).sort((a, b) => a - b), Array.from({ length: 13 }, (_, i) => i + 1)); assert.equal(STEP_ROWS.length, 208);
  assert.deepEqual(ccs(PLAY_ROWS), [20, 52, 72, ...Array.from({ length: 16 }, (_, i) => 102 + i).filter((n) => n !== 118), 119]);
  assert.deepEqual(sent(play, 'tempo', 1200), [[0xb2, 20, 9], [0xb2, 52, 48]]); assert.deepEqual(sent(steps, 'pitch16', 63), [[0xb2, 99, 1], [0xb2, 98, 15], [0xb2, 6, 63]]); assert.deepEqual(sent(steps, 'slide1', 1), [[0xb2, 99, 13], [0xb2, 98, 0], [0xb2, 6, 1]]);
  assert.deepEqual([text(steps, 'pitch1', 0), text(steps, 'pitch1', 63), text(steps, 'gprob1', 100), text(steps, 'gprob1', 101), text(steps, 'gprob1', 108), text(steps, 'pprob1', 0), text(steps, 'low1', 30), text(steps, 'hits1', 1), text(steps, 'hits1', 9), text(play, 'swing', 64), text(play, 'first', 0), text(play, 'transpose', 36), text(play, 'tempo', 1200)], ['C1', 'D#6', 'Always', '1/2', '1/9', 'Off', '-6', 'Off', '9', '50.0%', '1', '0', '120.0 BPM']);
  assert.deepEqual(choose(0, 2), [[0xb2, 0, 0], [0xc2, 0]]); assert.deepEqual(choose(255, 2), [[0xb2, 0, 1], [0xc2, 127]]);
});
test('"?", both directions, generator, demo unit', () => { checkPage(steps, { ctx }); checkPage(play, { ctx }); checkDemo(def); assert.ok(def.fromDocs); assert.equal(steps.sendAll.memory, true); assert.equal(play.sendAll.memory, false); });
test('texts can be typed back', () => { for (const o of [steps, play]) for (const p of o.params) if (p.parse && p.format) for (let v = p.min; v <= p.max; v++) assert.equal(p.format(p.parse(p.format(v))), p.format(v), `${p.key} ${v}`); });
test('the steps are 13 lanes', () => { const d = steps.init(), l = findStepLanes(steps.params.map((p) => ({ ...p, ...p.dynamic(d) })), 'Steps', true); assert.equal(l.lanes.length, 13); assert.equal(l.length, 16); });
