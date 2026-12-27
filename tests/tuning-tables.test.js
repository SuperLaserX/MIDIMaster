// Whole tuning tables: copy and paste as a spreadsheet's table, Scala files (devices/generic/tuning.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/devices/generic/tuning.js';
import { findKeyTable, mergeKeyCards } from '../js/devices/generic/keytable.js';
import { formatParam } from '../js/core/model/memmap.js';
import { loadDef } from '../js/devices/registry.js';

const N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const text = (p, v) => String(formatParam(p, v));
const scale = (lo = -64, hi = 63) => findKeyTable(N.map((label, i) => ({ key: `k${i}`, label, offset: i, min: 0, max: hi - lo, format: (v) => `${v + lo > 0 ? '+' : ''}${v + lo}` })));
const JUST = `! just.scl\r\n!\r\nJust intonation\r\n 12\r\n!\r\n 16/15\r\n 9/8\r\n 6/5\r\n 5/4 a third\r\n 4/3\r\n 45/32\r\n 3/2\r\n 8/5\r\n 5/3\r\n 9/5\r\n 1088.26871\r\n 2/1\r\n`;

test('a Scala file is read: ratios, cents, whole numbers, remarks; a broken one says what is wrong', () => {
  const s = T.parseScl(JUST);
  assert.equal(s.name, 'Just intonation');
  assert.deepEqual(s.cents.map((c) => c.toFixed(2)), ['111.73', '203.91', '315.64', '386.31', '498.04', '590.22', '701.96', '813.69', '884.36', '1017.60', '1088.27', '1200.00']);
  assert.throws(() => T.parseScl('hello'), /not a Scala scale file/);
  assert.throws(() => T.parseScl('x\n3\n 5/4\n 2/1\n'), /says 3 notes, but it holds 2/);
  assert.throws(() => T.parseScl('x\n1\n 5/0\n'), /cannot be read/);
  assert.throws(() => T.parseScl('x\n1\n .\n'), /cannot be read/);
});

test('twelve notes: a scale from any key, whole cents, and what it says; saved and read again it is the same', () => {
  const m = scale(), t = T.tuningOf(m, text), s = T.parseScl(JUST);
  const at = (o) => T.fit(t, T.sclCells(m, s, o)).values.map(([p, v]) => t.cents(p, v));
  assert.deepEqual(at({ root: 0 }), [0, 12, 4, 16, -14, -2, -10, 2, 14, -16, 18, -12]);
  assert.deepEqual(at({ root: 2 }), [18, -12, 0, 12, 4, 16, -14, -2, -10, 2, 14, -16], 'the same scale from D');
  assert.equal(at({ root: 0, keep: 'a' })[9], 0, 'A keeps its pitch');
  const said = T.saying(T.fit(t, T.sclCells(m, s, {})), t);
  assert.match(said, /^12 values set\. 11 rounded to the nearest step\. This unit has steps of 1 cent, from -64 to \+63\.$/);
  const held = new Map(T.fit(t, T.sclCells(m, s, { root: 2 })).values), out = T.sclFrom(m, (p) => t.cents(p, held.get(p)), { root: 2 });
  const again = T.parseScl(T.makeScl('Mine', out.cents, ['from a test']));
  assert.deepEqual(T.fit(t, T.sclCells(m, again, { root: 2 })).values, [...held]);
  assert.throws(() => T.sclCells(m, { cents: [600, 1200] }, {}), /twelve notes of an octave. The scale has 2 notes/);
});

test('values the unit cannot hold are cut and named', () => {
  const m = scale(-10, 10), t = T.tuningOf(m, text), r = T.fit(t, T.sclCells(m, T.parseScl(JUST), {}).map(([p, c]) => [p, c, T.nameOfCell(m, p)]));
  assert.deepEqual(r.cut, ['C#', 'D#', 'E', 'G#', 'A', 'A#', 'B']);
  assert.match(T.saying(r, t), /7 cut to the limit: C#, D#, E, G#, A, A#, B\. This unit has steps of 1 cent, from -10 to \+10\./);
});

test('copy and paste: headings, one row for all, a block at a cell, decimal commas', () => {
  const m = scale(), t = T.tuningOf(m, text), txt = T.tableText(m, (p) => T.cellCents(t, p, 64 + p.offset));
  assert.equal(txt, `Part\t${N.join('\t')}\nScale\t0\t1\t2\t3\t4\t5\t6\t7\t8\t9\t10\t11`);
  const set = (table, at) => T.placeTable(m, T.readTable(table), at);
  assert.deepEqual(set(txt).cells.map(([, x]) => Number(x)), N.map((_, i) => i));
  assert.deepEqual(set('1\t2\t3', { r: 0, c: 10 }), { cells: [[m.rows[0].cells[10], '1'], [m.rows[0].cells[11], '2']], left: 1 });
  const three = { rows: [0, 1, 2].map((r) => ({ label: String(r + 1), name: `Part ${r + 1}`, cells: N.map((label, i) => ({ key: `${r}.${i}`, label })) })) };
  assert.equal(T.placeTable(three, T.readTable(txt)).cells.length, 36);
  assert.deepEqual(['-12', '+3,5 ct', 'much'].map((x) => T.centsIn(m, m.rows[0].cells[0], x)), [-12, 3.5, null]);
});

async function modelOf(id, key, title) {
  const d = await loadDef(id), o = d.objects.find((x) => x.key === key), by = new Map();
  for (const p of o.params) if (!p.hidden) by.set(p.group, [...(by.get(p.group) ?? []), p]);
  const merged = mergeKeyCards([...by].map(([name, params]) => ({ name, params }))).find((x) => !title || x.title === title);
  return { m: merged ?? findKeyTable(by.get(title), o.layout?.find((l) => l.group === title)?.rows), o };
}
test('units that hold a pitch: the same cents in the Tuning Standard and in 1/1024 octave steps', async () => {
  for (const [id, key, title, steps] of [['oberheim-ob-6', 'tuning', 'Alt Tuning', 0.0061], ['yamaha-tx802', 'microtuning', undefined, 1.172]]) {
    const { m } = await modelOf(id, key, title), t = T.tuningOf(m, text);
    assert.ok(t?.pitch && Math.abs(t.step - steps) < 0.001, id);
    const nineteen = { cents: Array.from({ length: 19 }, (_, i) => (1200 * (i + 1)) / 19) }, root = T.middleOf(m), held = new Map(T.fit(t, T.sclCells(m, nineteen, { root })).values);
    const of = (name) => [...held].find(([p]) => p.label === name || T.nameOfCell(m, p) === name);
    const [p, v] = of(T.keyName(root + 19));
    assert.ok(Math.abs(t.cents(p, v) + 700) <= t.step / 2 + 1e-6, `${id}: 19 keys up is one octave`);
    const plain = T.fit(t, T.sclCells(m, { cents: N.map((_, i) => 100 * (i + 1)) }, { root }));
    for (const [q, x] of plain.values) if (q.key !== undefined) assert.ok(Math.abs(t.cents(q, x)) <= t.step + 1e-6 || x === t.min || x === t.max, `${id} ${q.label}`);
  }
});

test('Triton: a scale over all keys, saved with 12 notes when the octaves are alike; other tables are no tunings', async () => {
  const { m } = await modelOf('korg-triton', 'global', 'All Notes'), t = T.tuningOf(m, text), r = T.fit(t, T.sclCells(m, T.parseScl(JUST), { root: T.middleOf(m) }));
  assert.equal(r.values.length, 128); assert.equal(r.cut.length, 0);
  const held = new Map(r.values), got = T.sclFrom(m, (p) => t.cents(p, held.get(p)), { root: T.middleOf(m) });
  assert.deepEqual([got.from, got.cents.length], [null, 12]);
  held.set(m.rows[4].cells[3], t.max);
  const all = T.sclFrom(m, (p) => t.cents(p, held.get(p)), {});
  assert.equal(all.cents.length, 127); assert.ok(all.from);
  assert.equal(T.tuningOf((await modelOf('yamaha-tx802', 'fractional', 'OP1 Fractional scaling')).m, text), null);
});
