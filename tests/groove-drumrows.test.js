// The rows of the drum grid (js/devices/generic/views/groove-pattern.js drumRows): by note, and with kit.keepOrder as the kit lists them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drumRows } from '../js/devices/generic/views/groove-pattern.js';

const kit = { key: 'k', map: [{ note: 36, label: 'Kick' }, { note: 50, label: 'Tom high' }, { note: 41, label: 'Tom low' }, { note: 38, label: 'Snare' }] };
const part = { key: 'D', range: [35, 52] }, pattern = { events: [40, 60].map((note) => ({ part: 'D', tick: 0, note, vel: 100, gate: 6 })) };
const notes = (k, o) => drumRows(pattern, part, k, o).map((r) => r.note);

test('drum grid: the highest note first, as before, unless the kit asks for its own order', () => {
  assert.deepEqual(notes(kit), [60, 50, 41, 40, 38, 36]); assert.deepEqual(notes({ ...kit, keepOrder: false }), notes(kit)); assert.deepEqual(notes(null), [60, 40]);
});

test('drum grid: keepOrder keeps the map\'s order, or takes a list; other notes come after, the highest first', () => {
  assert.deepEqual(notes({ ...kit, keepOrder: true }), [36, 50, 41, 38, 60, 40]);
  assert.deepEqual(notes({ ...kit, keepOrder: [38, 36] }), [38, 36, 60, 50, 41, 40]);
  const all = notes({ ...kit, keepOrder: true }, { all: true }); assert.deepEqual(all.slice(0, 5), [36, 50, 41, 38, 60]); assert.equal(all.length, 19); assert.equal(new Set(all).size, 19);
  assert.deepEqual(drumRows(pattern, part, { ...kit, keepOrder: true }).map((r) => r.unused), [false, false, false, false, true, true]);
});
