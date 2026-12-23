// Kurzweil K2600: what it has beyond the K2500 (tests/kurzweil-k2500.test.js runs the shared parts for both): triples, their
// algorithms and outputs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kurzweil-k2600.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { view } from '../js/devices/defs/kurzweil-k2500-params.js';

const P = def.objects[0], api = { data: null, setData(d) { this.data = d; }, send() {}, confirm: async () => true, ctx: {} };
const action = (label) => P.actions.find((a) => a.label === label).run(api);
const now = (p) => p.dynamic?.(api.data, { names: {} }) ?? {}, shown = (section) => P.params.filter((p) => p.section === section && !p.hidden && !now(p).hidden);
const by = (key) => P.params.find((p) => p.key === key);

test('a triple is three layers, added, copied and deleted together', async () => {
  view.layer = 0; api.data = P.init();
  await action('Add triple');
  assert.deepEqual([0, 1, 2, 3].map((n) => M.tripleAt(api.data, n)), [0, 1, 2, 3]);
  assert.equal(view.layer, 1); assert.equal(M.objectForm(132, api.data)[1], 5, 'the program says it has one');
  view.layer = 2; await action('Add layer');
  assert.equal(M.layersOf(api.data), 7); assert.deepEqual([4, 5, 6].map((n) => M.tripleAt(api.data, n)), [1, 2, 3]);
  view.layer = 3; await action('Delete layer');
  assert.equal(M.layersOf(api.data), 4); assert.deepEqual([0, 1, 2, 3].map((n) => M.tripleAt(api.data, n)), [0, 1, 2, 3]);
});

test('each layer of a triple has its own algorithms and pages', async () => {
  view.layer = 0; api.data = P.init(); await action('Add triple');
  const list = () => now(by('algorithm')).options.map(([v]) => v), ends = (l) => { view.layer = l; return [list()[0], list().at(-1)]; };
  assert.deepEqual([0, 1, 2, 3].map(ends), [[1, 31], [33, 62], [63, 100], [101, 126]]);
  const count = (section) => [0, 1, 2, 3].map((l) => { view.layer = l; return shown(section).length; });
  const layer = count('layer'); assert.equal(layer[0], layer[1]); assert.deepEqual(layer.slice(2), [1, 1], 'the second and third layer follow the first');
  const out = count('output'); assert.deepEqual(out.slice(1, 3), [1, 1], 'only the third one goes to the outputs'); assert.ok(out[3] > 4);
  view.layer = 1; for (const [v] of now(by('algorithm')).options) { by('algorithm').set(api.data, v); assert.ok(shown('dsp').length >= 4, `algorithm ${v}`); for (let b = 1; b <= 4; b++) { const f = now(by(`f${b}`)); if (!f.hidden) assert.ok(f.options.some(([x]) => x === by(`f${b}`).get(api.data)), `algorithm ${v} F${b}`); } }
  view.layer = 3; by('algorithm').set(api.data, 101); const l = M.layerAt(3); api.data[l + 0xe2] = 77; api.data[l + 0xee] = 5;
  by('algorithm').set(api.data, 124); assert.equal(api.data[l + 0xc2], 77); assert.equal(api.data[l + 0xce], 5, 'the second output starts as the first');
  assert.deepEqual([...new Set(shown('output').map((p) => p.group))], ['Layer', 'Upper', 'Lower', 'Crossfade']);
});

test('a program with triples as another device\'s sound', async () => {
  view.layer = 0; api.data = P.init(); await action('Add triple');
  const c = P.toCommon(api.data); assert.ok(c.osc?.length); assert.deepEqual(M.objectForm(132, P.fromCommon(c).data), M.objectForm(132, api.data));
});
