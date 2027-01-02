// Equal cards that nobody named become a table by themselves (devices/generic/rowtable.js), with values typed as shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { loadDef } from '../js/devices/registry.js';
import { findRowSets } from '../js/devices/generic/rowtable.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');

const cards = (n, name, labels, more = {}) => Array.from({ length: n }, (_, i) => ({ name: name(i + 1), labels, ...more }));

test('cards with the same names but for their numbers, and the same settings, are one set', () => {
  const [s] = findRowSets([{ name: 'Common', labels: ['Level'] }, ...cards(16, (i) => `Entry ${i}`, ['Source', 'Depth'])]);
  assert.deepEqual([s.title, s.head, s.cols, s.rest.slice(0, 2), s.names.length], ['Entries', 'Entry', ['Source', 'Depth'], ['1', '2'], 16]);
  const [t] = findRowSets(cards(16, (i) => `Track ${i} Play Loop`, ['On', 'Start']));
  assert.deepEqual([t.title, t.rest[15]], ['Tracks: Play Loop', '16']);
  const [k] = findRowSets(cards(24, (i) => `${['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C#'][i % 8]}${i >> 3}`, ['Level', 'Pan']));
  assert.deepEqual([k.title, k.head], [null, 'Key'], 'notes: the tab names the table');
  assert.equal(findRowSets(cards(16, (i) => `PGM #${i}`, ['Bank', 'Number']))[0].title, null);
});

test('the title of a table is the plural of its cards', () => {
  const title = (word) => findRowSets(cards(16, (i) => `${word} ${i}`, ['Level', 'Pan']))[0].title;
  assert.deepEqual(['Switch', 'Brush', 'Bypass', 'Matrix', 'Bus', 'Aux Bus', 'Notes', 'Controllers', 'Entry', 'Key', 'Pad'].map(title), ['Switches', 'Brushes', 'Bypasses', 'Matrixes', 'Buses', 'Aux Buses', 'Notes', 'Controllers', 'Entries', 'Keys', 'Pads']);
});

test('scales of twelve notes are a table from five cards on, with the words of one of them', () => {
  const notes = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'], scales = cards(9, (i) => `User${i}`, notes);
  scales[0].info = { note: 'In the key of C.' };
  const [s] = findRowSets(scales);
  assert.deepEqual([s.names.length, s.cols, s.note], [9, notes, 'In the key of C.']);
  assert.equal(findRowSets(cards(4, (i) => `User${i}`, notes)).length, 0);
  assert.equal(findRowSets(cards(9, (i) => `User${i}`, [...notes.slice(1), 'Level'])).length, 0);
});

test('what a table cannot show stays a card', () => {
  const pad = (i) => `Pad ${i}`;
  assert.equal(findRowSets(cards(11, pad, ['A', 'B'])).length, 0, 'few cards');
  assert.equal(findRowSets(cards(16, pad, ['A'])).length, 0, 'one setting');
  assert.equal(findRowSets(cards(16, pad, 'ABCDEFGHIJK'.split(''))).length, 0, 'too many columns');
  assert.equal(findRowSets(cards(16, pad, ['A', 'A'])).length, 0, 'two settings with one name');
  assert.equal(findRowSets(cards(16, pad, ['A', 'B'], { own: true })).length, 0, 'a graph, steps, faders');
  assert.equal(findRowSets(cards(16, pad, ['A', 'B'], { info: { draw() {} } })).length, 0, 'a drawing');
  assert.equal(findRowSets(cards(16, pad, ['A', 'B'], { info: { rowTable: false } })).length, 0, 'the definition says no');
});

const N = 12;
const object = (more = {}) => ({
  key: 'map', label: 'Map', size: 2 * N, init: () => new Uint8Array(2 * N).fill(64),
  params: Array.from({ length: N }, (_, i) => [
    { key: `d${i}`, group: `Slot ${i + 1}`, label: `Slot ${i + 1} Depth`, offset: 2 * i, min: 0, max: 127, format: (v) => (v === 64 ? '0' : `${v > 64 ? '+' : ''}${v - 64}`), parse: (t) => (/^[+-]?\d+$/.test(t) && Math.abs(Number(t)) < 64 ? Number(t) + 64 : null) },
    { key: `m${i}`, group: `Slot ${i + 1}`, label: `Slot ${i + 1} Mode`, offset: 2 * i + 1, min: 0, max: 127, options: [[0, 'A'], [1, 'B'], [64, 'C']] },
  ]).flat(), ...more,
});
function show(obj, ux = {}) {
  const g = Object.assign(new Emitter(), {
    host: { shell: { ux } }, def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { map: obj.init() }, slotNames: {}, loadedKeys: new Set(['map']), loading: new Set(), setBusy() {},
    error: (e) => { throw e; }, connected: false, client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.emit('object', key); }, setSlotName() {},
  });
  const el = document.createElement('div');
  editorView(el, g, { autoFetch: false }, obj);
  return { g, table: () => el.findAll((e) => e.classList?.contains('rows-table'))[0] };
}

test('the page draws the set as a table; a value is typed as it is shown', async () => {
  const { g, table } = show(object());
  await settle();
  const t = table();
  assert.deepEqual(t.findAll((e) => e.tagName === 'TH').slice(0, 4).map((e) => e.textContent), ['Slot', 'Depth', 'Mode', '1']);
  const box = t.findAll((e) => e.tagName === 'INPUT')[2];
  assert.equal(box.value, '0');
  assert.equal(box.attributes['aria-label'], 'Depth');
  box.value = '-12'; box.dispatchEvent(new Event('change'));
  assert.equal(g.objectData.map[4], 52);
  box.value = 'much'; box.dispatchEvent(new Event('change'));
  assert.deepEqual([g.objectData.map[4], box.value], [52, '-12'], 'what cannot be read changes nothing');
  box.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowUp' }));
  assert.deepEqual([g.objectData.map[4], box.value], [53, '-11']);
});

test('the switch and rowTable: false give the cards back', async () => {
  for (const [obj, ux] of [[object(), { rowTables: false }], [object({ rowTable: false }), {}]]) { const { table } = show(obj, ux); await settle(); assert.equal(table(), undefined); }
});

test('the S3000XL: the names of its 512 effect lists come fast enough for a page', async () => {
  const o = (await loadDef('akai-s3000xl')).objects.find((x) => x.key === 'fxmap'), d = o.init(), t = performance.now();
  for (const p of o.params) assert.equal(p.dynamic(d, {}).options.length, 50);
  assert.ok(performance.now() - t < 3000, 'it took 11 seconds, for each drawing of the page');
});
