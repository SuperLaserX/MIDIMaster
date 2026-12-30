// ART SGE (docs/devices/art-sge.md) against the messages of its manual, p. 54 and 55.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/art-sge.js';

const o = def.objects[0], ctx = { channel: 2 }, par = (k) => o.params.find((p) => p.key === k);

test('messages as printed', () => {
  assert.deepEqual(par('bypass').send(0, ctx), [0xf0, 0x1a, 2, 8, 3, 0, 0, 0xf7]); assert.deepEqual(par('bypass').send(1, ctx), [0xf0, 0x1a, 2, 8, 3, 0, 1, 0xf7]);
  assert.deepEqual(def.requests.map((r) => r.bytes(ctx)), [[0xf0, 0x1a, 2, 8, 0x4b, 0xf7], [0xf0, 0x1a, 2, 8, 0x4c, 0xf7]]);
  const d = o.init(); d[3] = 199; d[4] = 0; const m = par('map3').send(199, ctx, d);
  assert.equal(m.length, 6 + 256); assert.deepEqual(m.slice(0, 5), [0xf0, 0x1a, 2, 8, 0x0c]); assert.deepEqual(m.slice(5 + 6, 5 + 10), [0x47, 1, 0, 0], 'preset 200 is 47 01, preset 1 is 00 00');
  assert.deepEqual([...o.fromSyx([m])].slice(0, 128), [...d].slice(0, 128));
  assert.equal(par('map0').options[199][1], '200'); assert.equal(par('map0').options[91][1], '92 HEAVY METAL SOLO'); assert.equal(par('map0').options[99][1], '100 (MIDI BYPASS)');
  const bad = [...m]; bad[5] = 0x48; bad[6] = 1; assert.equal(o.receive(bad, d), null, 'no preset 201');
});

test('demo unit: table, bypass, program change, backup', () => {
  const u = def.simulate(), d = o.init(); d[127] = 150; u.handle(o.sendAll.build(d, ctx)); const back = u.handle(o.request(ctx))[0];
  assert.ok(o.match(back)); assert.equal(o.decode(back)[127], 150); assert.equal(o.receive([0xc2, 9], d)[129], 9);
  const [all, table] = def.requests.map((r) => u.handle(r.bytes(ctx))[0]); assert.ok(def.fullDump[0].accept(all)); assert.ok(def.fullDump[1].accept(table));
  assert.equal(def.sendQuestion([table]), null); assert.match(def.sendQuestion([all]).text, /200 presets/);
  assert.deepEqual(def.libraryItems([all, table]).map((x) => [x.label, x.object]), [['All presets', null], ['MIDI program table', 'table']]);
  const other = [...all]; other[3] = 0x0c; assert.ok(!def.recognise(other), 'the Mach II has another number');
});
