// Presets read from the unit and kept (js/devices/defs/unit-presets.js). Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitPresets, withUnitPresets, needsUnit } from '../js/devices/defs/unit-presets.js';

const SIZE = 4, rec = (n) => Uint8Array.of(n, 200, 255, n ^ 0x55);
function setup() {
  const reads = [], items = [];
  const make = () => unitPresets({ id: 'test-unit', unit: 'Test', what: 'presets', count: 300, size: SIZE, read: async (_api, n) => { if (n === 7) throw new Error('no reply'); reads.push(n); return rec(n); } });
  const library = { list: async () => items.slice(), put: async (e) => { items.push({ ...e, id: Math.random(), created: items.length }); }, remove: async (id) => { items.splice(items.findIndex((e) => e.id === id), 1); } };
  const g = { connected: true, entry: { id: 'test-unit' }, host: { library } };
  return { reads, items, make, g };
}

test('a preset is read from the unit once, kept in one entry and opened again', async () => {
  const { reads, items, make, g } = setup(), a = make();
  for (const n of [3, 299, 3]) assert.deepEqual(await a.fetch({ g }, n), rec(n));
  assert.deepEqual(reads, [3, 299]); assert.equal(items.length, 1); assert.match(items[0].name, /2 of 300/);
  const b = make(), def = withUnitPresets({ objects: [] }, b); assert.equal(b.get(3), null);
  await def.restore(g); assert.deepEqual([b.get(299), b.size, b.complete], [rec(299), 2, false]);
  assert.deepEqual(await b.fetch({ g: { ...g, connected: false } }, 3), rec(3), 'a kept one needs no unit');
  items.length = 0; await def.restore(g); assert.equal(b.size, 0, 'deleted: read again');
});

test('without the unit, in the demo, with a silent unit, with damaged entries', async () => {
  const { reads, items, make, g } = setup(), a = make();
  await assert.rejects(a.fetch({ g: { ...g, connected: false } }, 1), /Connect the Test first/); assert.throws(() => needsUnit({ g: { connected: false } }, 'X'), /Connect the X/);
  await a.fetch({ g: { ...g, demo: true } }, 1); assert.deepEqual([a.size, items.length, reads.length], [0, 0, 1]);
  await assert.rejects(a.all({ g }), /no reply/); assert.equal(a.size, 7); assert.equal(items.length, 1);
  const whole = items[0].bytes; assert.ok(a.file.identify(whole)); assert.equal(a.file.identify(whole.slice(0, -1)), null); assert.equal(a.file.identify(new Uint8Array(40)), null);
  items[0].bytes = whole.slice(0, -3); const b = make(); await b.restore(g); assert.equal(b.size, 0);
});
