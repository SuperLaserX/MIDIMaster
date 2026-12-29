// Line 6 DT25 / DT50: the maker's tables, channel 1, "?", the question before a whole send, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import dt25 from '../js/devices/defs/line6-dt25.js';
import dt50 from '../js/devices/defs/line6-dt50.js';
import { AMPS, CABS, REVERBS, MICS, GLOBAL, channelRows } from '../js/devices/defs/line6-dt-common.js';
import { readParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const A = [11, 13, 14, 15, 16, 17, 21, 36, 37, 52, 53, 54, 55, 71, 73, 75, 77], B = [56, 57, 58, 59, 91, 92, 93, 94, 95, 102, 103, 105, 107, 110, 114, 115, 116], sort = (l) => [...l].sort((a, b) => a - b);
test('the controllers of the tables; three more a channel on the DT50', () => {
  assert.deepEqual(ccs(channelRows(0, false)), A); assert.deepEqual(ccs(channelRows(1, false)), B); assert.deepEqual(ccs(channelRows(0, true)), sort([...A, 74, 78, 79])); assert.deepEqual(ccs(channelRows(1, true)), sort([...B, 117, 86, 87])); assert.deepEqual(ccs(GLOBAL), [19, 82, 85, 122]);
  assert.deepEqual([AMPS.length, CABS.length, REVERBS.length, MICS.length], [31, 18, 13, 9]); assert.equal(AMPS[23][1], 'Angel F-Ball'); assert.equal(CABS[17][1], '1x15 Flip Top (Bass)');
});
test('"?", exact translation, generator; always on channel 1', () => { for (const def of [dt25, dt50]) { for (const o of def.objects) checkPage(o, { ch: 0, programs: false }); checkDemo(def); } });
test('a whole send asks first; an amp with its own settings', async () => {
  for (const [i, cc] of [[0, 12], [1, 89]]) { const o = dt50.objects[i]; assert.match(o.sendAll.question(), /lost/); assert.equal(o.sendAll.memory, undefined); const act = o.actions.at(-1), sent = []; let data; await act.run({ ctx: { channel: 7 }, form: async () => ({ n: '20' }), send: (m) => sent.push(m), setData: (d) => { data = d; } }); assert.deepEqual(sent, [[0xb0, cc, 20]]); assert.equal(readParam(data, param(o, 'amp')), 20); assert.equal(readParam(data, param(o, 'cab')), -1); }
});
test('translator', () => { const [o] = dt25.objects, { data } = o.fromCommon({ model: 1, kind: 'effect', effects: { distortion: { type: 'Treadplate', drive: 1 }, reverb: { type: 'Plate', decay: 0.5, level: 0.4 } } }, o.init()), v = (k) => readParam(data, param(o, k)); assert.deepEqual([v('amp'), v('drive'), v('revOn'), v('revType'), v('decay')], [22, 127, 127, 3, 64]); });
