// Kurzweil SP76II: the SP4-7's editor under its own name (one OS for both), apart from it where it must be, and its messages in that OS.
// The parameters and messages themselves: tests/kurzweil-sp4-7.test.js and tests/kurzweil-sp4-7-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-sp76ii.js';
import sp4, { unit as SP47 } from '../js/devices/defs/kurzweil-sp4-7.js';
import { SP4 as M } from '../js/devices/defs/kurzweil-sp4-model.js';
import { present, boot, ask } from '../tools/kurzweil/sp4_unit.mjs';

const { HEAD } = M, of = (d, key) => d.objects.find((o) => o.key === key), inquiry = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);

test('the same pages, parameters and first sounds as the SP4-7, under its own name', () => {
  assert.equal(def.unitId, 'kurzweil-sp76ii'); assert.equal(sp4.unitId, 'kurzweil-sp4-7');
  assert.deepEqual(def.objects.map((o) => [o.key, o.params.map((p) => [p.key, p.label, p.section])]), sp4.objects.map((o) => [o.key, o.params.map((p) => [p.key, p.label, p.section])]));
  for (const o of def.objects) assert.deepEqual(o.init(), of(sp4, o.key).init(), o.key);
  assert.match(def.coverage, /^Edits the SP76II's programs/); assert.doesNotMatch(JSON.stringify([def.coverage, def.unitSetup]), /SP4|PC3/);
  assert.equal(def.describeIdentity(Uint8Array.from(def.simulate().handle(inquiry)[0])), 'SP76II (OS 2.40)');
  assert.match(def.describe(of(def, 'program').toSyx(of(def, 'program').init(), { deviceId: 5 })[0]), /^SP76II new Program/);
});

test('two connected units do not mix, and a sound goes whole between them, both ways', () => {
  assert.notEqual(unit.X.view, SP47.X.view); const o = of(def, 'program'), d = o.setName(o.init(), 'Only on the 76'), g = { objectData: { program: d } };
  o.slots.store(1, 40, { deviceId: 127, channel: 0, names: {} }, d);
  assert.match(o.badge(g).text, /^Live/); assert.doesNotMatch(of(sp4, 'program').badge(g).text, /^Live/); assert.equal(SP47.X.OWN[M.T.PROGRAM]?.get(168), undefined);
  for (const key of ['program', 'setup', 'chain', 'preset']) for (const [a, b] of [[def, sp4], [sp4, def]]) {
    const x = of(a, key).setName(of(a, key).init(), 'Traveller'), { data, report } = of(b, key).fromCommon(of(a, key).toCommon(x));
    assert.deepEqual(data.subarray(HEAD), x.subarray(HEAD), key); assert.deepEqual(report.dropped ?? [], []);
  }
});

test('identity, a request, and an edit of what plays in the operating system both units run', { skip: present() ? false : 're/kurzweil/sp4 is not here' }, () => {
  const b = boot(), [id] = ask(b, [...inquiry]); assert.equal(def.describeIdentity(id), 'SP76II (OS 2.40)');
  const own = (cmd, seg) => M.parseSegment(ask(b, M.build.segment(127, cmd, 0, seg, 0, 0), { done: (r) => r[4] === cmd && r.length > 14, quiet: 30000, limit: 60000 }).at(-1)).data;
  assert.equal(M.parse(ask(b, M.build.ask(127, M.IO.DIR, M.T.PROGRAM, 0), { done: (r) => r[4] === 0x5a, quiet: 4000 }).at(-1)).name.trim(), 'Standard Grand');
  const layer = own(M.LIVE.PROGRAM, 1); layer[0x95] = 9; for (const model of [0x40, 0x0b]) { const m = M.build.segment(127, M.LIVE.PROGRAM, 0, 1, 0, 1, layer); m[2] = model; ask(b, m, { quiet: 1500 }); assert.equal(own(M.LIVE.PROGRAM, 1)[0x95] === 9, model === 0x0b, `product number ${model}`); }
});
