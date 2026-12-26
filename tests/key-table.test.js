// One value for each key as a table (generic/keytable.js), and the ranges of a K2500 keymap over the keyboard.

import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { noteOf, findKeyTable, keyTable, cellText, cellTyped, isPlain } from '../js/devices/generic/keytable.js';
import { formatParam, parseParam, readParam } from '../js/core/model/memmap.js';
import { loadDef } from '../js/devices/registry.js';
import { entryAt } from '../js/devices/defs/kurzweil-k2500-model.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const p = (key, label, more = {}) => ({ key, label, group: 'G', offset: 0, size: 1, min: -64, max: 63, ...more });

test('a name that is a note, with or without its octave', () => {
  assert.deepEqual(noteOf('C#-1'), { note: 1, octave: -1 });
  assert.deepEqual(noteOf('D♭'), { note: 1, octave: null });
  assert.deepEqual(noteOf('Cb4'), { note: 11, octave: 3 });
  for (const no of ['A01', 'Cutoff', 'Gain', 'H2', 'E 1', 'c4']) assert.equal(noteOf(no), null, no);
});

test('which cards become a table: a value for each key over two octaves, or named rows of C to B', () => {
  const keys = Array.from({ length: 30 }, (_, k) => p(`k${k}`, `${NAMES[k % 12]}${Math.floor(k / 12) + 2}`));
  const m = findKeyTable([p('x', 'Table'), ...keys].reverse());
  assert.deepEqual(m.rows.map((r) => [r.label, r.cells.filter(Boolean).length]), [['2', 12], ['3', 12], ['4', 6]]);
  assert.equal(m.rows[1].cells[1].key, 'k13');
  assert.equal(m.used.size, 30, 'the other setting is left');
  assert.equal(findKeyTable(keys.slice(0, 23)), null, 'too few');
  assert.equal(findKeyTable(keys.map((x) => ({ ...x, min: 0, max: 1 }))), null, 'switches');
  assert.equal(findKeyTable(keys.map((x) => ({ ...x, options: [[0, 'a'], [1, 'b'], [2, 'c']] }))), null, 'lists');
  const parts = Array.from({ length: 24 }, (_, k) => p(`s${k}`, NAMES[k % 12])), rows = [0, 1].map((n) => ({ label: `Part ${n + 1}`, keys: parts.slice(12 * n, 12 * n + 12).map((x) => x.key) }));
  assert.equal(findKeyTable(parts), null, 'no names for the rows');
  assert.deepEqual(findKeyTable(parts, rows).rows.map((r) => r.name), ['Part 1', 'Part 2']);
});

test('the text of a cell', () => {
  assert.equal(cellText('C4', 'C4 +0.00'), '+0.00');
  assert.equal(cellText('C4', 'D4 -5.00'), 'D4 -5.00');
  assert.equal(cellText('C4', 'B3 +95.00'), '-5.00');
  assert.equal(cellText('C0', 'B-1 +95.00'), '-5.00');
  assert.equal(cellText('C4', '-12'), '-12');
  assert.equal(cellTyped('C4', 'B3 +95.00', '-7,5 ct'), 'C4 -7.5');
  assert.equal(cellTyped('C4', 'C4 +0.00', '10'), 'C4 +10');
  assert.equal(cellTyped('C4', 'C4 +0.00', 'D4 +1'), 'D4 +1');
  assert.equal(cellTyped('C4', '+3', '10'), '10', 'a cell of plain numbers');
  for (const t of ['+0.00', '0', '±0', '0 ct', '+00', '0.0 cent']) assert.ok(isPlain(t), t);
  for (const t of ['+0.01', '-1', '+10', 'D4 +0.00', '']) assert.ok(!isPlain(t), t);
});

test('the tuning of a real definition: every key once, cents typed, Enter goes an octave up', async () => {
  const restore = installFakeDom();
  try {
    for (const [id, count] of [['black-corporation-kijimi', 120], ['black-corporation-xerxes', 120], ['oberheim-ob-6', 128]]) {
      const o = (await loadDef(id)).objects.find((x) => x.key === 'tuning'), d = o.init(), group = o.params.at(-1).group, ps = o.params.filter((x) => x.group === group);
      const m = findKeyTable(ps, o.layout.find((l) => l.group === group).rows);
      assert.equal(m.used.size, count, id);
      const cells = new Map(), sent = [];
      const el = keyTable(m, { read: (x) => readParam(d, x), text: formatParam, parse: (x, t) => parseParam(x, t, readParam(d, x)), change: (x, v) => { x.set(d, v); sent.push(x.key); }, made: (x, i) => cells.set(x.key, i) });
      assert.equal(cells.size, count);
      assert.equal(el.findAll((e) => e.tagName === 'TR').length, m.rows.length + 1);
      const c4 = cells.get('k60'), c5 = cells.get('k72');
      assert.equal(c4.value, '+0.00');
      assert.ok(c4.classList.contains('plain'));
      assert.equal(c4.attributes['aria-label'], 'Octave 4, C');
      let on = null; c5.focus = () => { on = c5; };
      c4.value = '+13.7';
      c4.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', preventDefault() {} }));
      assert.deepEqual(sent, ['k60']);
      assert.match(c4.value, /^\+13\.7/);
      assert.ok(!c4.classList.contains('plain'));
      assert.equal(on, c5);
      c4.value = 'nonsense'; c4.dispatchEvent(new Event('change'));
      assert.match(c4.value, /^\+13\.7/, 'a text that is no value changes nothing');
      assert.equal(sent.length, 1);
      c4.value = '-5'; c4.dispatchEvent(new Event('change'));
      assert.match(c4.value, /^-(4\.99|5\.0)/, 'below the own note');
      c4.value = '0'; c4.dispatchEvent(new Event('change'));
      assert.equal(c4.value, '+0.00', 'counted from the own note of the key');
    }
  } finally { restore(); }
});

for (const id of ['kurzweil-k2500', 'kurzweil-k2600', 'kurzweil-k2661']) test(`${id}: the ranges of a keymap over the keyboard, a border moves and comes back`, async () => {
  const restore = installFakeDom();
  try {
    const o = (await loadDef(id)).objects.find((x) => x.key === 'keymap'), d = o.init(), P = (k) => o.params.find((x) => x.key === k), at = (k) => P(k).get(d);
    P('level').set(d, 0); P('range').set(d, 0);
    const read = () => P('range').dynamic(d).options.length;
    // three ranges, each of its own sample
    const part = (lo, sample) => { for (let l = 0; l < 8; l++) for (let k = lo; k < 128; k++) { const a = entryAt(l, k); d.fill(0, a, a + 6); d[a + 3] = sample >> 8; d[a + 4] = sample & 255; } };
    part(0, 200); part(40, 201); part(80, 202);
    assert.equal(read(), 3);
    P('range').set(d, 1);
    assert.deepEqual([at('lo'), at('hi')], [40, 79]);
    const draw = o.groupInfo.Keys.draw, sets = [], set = (k, v) => { sets.push([k, v]); P(k).set(d, v); };
    let box = draw({ data: d, ctx: { names: {} }, set });
    const parts = box.findAll((e) => e.classList?.contains('key-part')), ends = box.findAll((e) => e.classList?.contains('zone-end'));
    assert.equal(parts.length, 3);
    const before = Uint8Array.from(d), press = (e, key) => { e.dispatchEvent(Object.assign(new Event('keydown'), { key, preventDefault() {}, stopPropagation() {} })); box = draw({ data: d, ctx: { names: {} }, set, prev: box }); };
    press(ends[0], 'ArrowRight');
    assert.deepEqual([at('lo'), at('hi')], [41, 79]);
    press(ends[0], 'Home');
    assert.deepEqual([at('lo'), at('hi')], [1, 79], 'the neighbour keeps one key');
    assert.equal(read(), 3);
    for (let k = 1; k < 40; k++) press(ends[0], 'ArrowRight');
    press(ends[1], 'End');
    assert.deepEqual([at('lo'), at('hi')], [40, 126]);
    for (let k = 126; k > 79; k--) press(ends[1], 'ArrowLeft');
    assert.deepEqual(d, before, 'moved and moved back: the same bytes');
    parts[2].click();
    assert.deepEqual(sets.at(-1), ['range', 2]);
  } finally { restore(); }
});
