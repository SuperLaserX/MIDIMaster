// Kurzweil PC361: the PC3's editor under its own name (one OS for both), apart from it where it must be, and the way between them.
// The parameters and messages themselves are checked in tests/kurzweil-pc3.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-pc361.js';
import pc3, { unit as PC3 } from '../js/devices/defs/kurzweil-pc3.js';
import * as M from '../js/devices/defs/kurzweil-pc3-model.js';

const { HEAD } = M, of = (d, key) => d.objects.find((o) => o.key === key), inquiry = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);

test('the same pages, parameters and first sounds as the PC3, under its own name', () => {
  assert.equal(def.unitId, 'kurzweil-pc361'); assert.equal(pc3.unitId, 'kurzweil-pc3');
  assert.deepEqual(def.objects.map((o) => [o.key, o.params.map((p) => [p.key, p.label, p.section])]), pc3.objects.map((o) => [o.key, o.params.map((p) => [p.key, p.label, p.section])]));
  for (const o of def.objects) assert.deepEqual(o.init(), of(pc3, o.key).init(), o.key);
  assert.match(def.coverage, /^Edits the PC361's programs/); assert.doesNotMatch(JSON.stringify([def.coverage, def.unitSetup]), /PC3\b/);
  const id = def.simulate().handle(inquiry)[0]; assert.equal(def.describeIdentity(Uint8Array.from(id)), 'PC361 (OS 2.21)');
  const [m] = of(def, 'program').toSyx(of(def, 'program').init(), { deviceId: 5 }); assert.match(def.describe(m), /^PC361 new Program/); assert.match(pc3.describe(m), /^PC3 new Program/);
});

test('two connected units do not mix: names, layer in view, what plays', () => {
  assert.notEqual(unit.X.view, PC3.X.view); unit.X.view.layer = 3; assert.notEqual(PC3.X.view.layer, 3); unit.X.view.layer = 0;
  const o = of(def, 'program'), p = of(pc3, 'program'), d = o.setName(o.init(), 'Only on the 361');
  o.slots.store(8, 40, { deviceId: 127, channel: 0, names: {} }, d);
  const g = (data) => ({ objectData: { program: data } }); assert.match(o.badge(g(d)).text, /^Live/); assert.doesNotMatch(p.badge(g(d)).text, /^Live/);
  assert.equal(unit.X.OWN[M.T.PROGRAM]?.get(1064)?.trim(), 'Only on the 361'); assert.equal(PC3.X.OWN[M.T.PROGRAM]?.get(1064), undefined);
});

test('a sound goes whole between the PC361 and the PC3, both ways', () => {
  for (const key of ['program', 'setup', 'chain', 'preset']) for (const [a, b] of [[def, pc3], [pc3, def]]) {
    const from = of(a, key), to = of(b, key), d = from.setName(from.init(), 'Traveller'), { data, report } = to.fromCommon(from.toCommon(d));
    assert.deepEqual(data.subarray(HEAD), d.subarray(HEAD), key); assert.deepEqual(report.dropped, []);
  }
});
