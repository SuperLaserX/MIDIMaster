// The pause after a message counts from its end (js/devices/generic/pacing.js): on a cable a long message is still on
// its way when a pause counted from its start is over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { loadDef } from '../js/devices/registry.js';
import { waitAfter, countsCable } from '../js/devices/generic/pacing.js';

test('the time on the cable is added to the unit\'s pause', () => {
  const b = new Uint8Array(500);
  assert.equal(waitAfter('x', 60, b, 3125), 220);
  assert.equal(waitAfter('x', 60, b, 1e6), 60.5, 'USB');
  assert.equal(waitAfter('x', 0, b, 3125), 0, 'no pause needed: the queue\'s own gap');
  assert.equal(waitAfter('kawai-r100', 260, b, 3125), 260, 'counts the cable itself');
});

testByDefs(import.meta.url, 'a definition that counts the cable time itself is on the list, and only registered ones are', async (t, DEF_IDS) => {
  const bad = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    if (def.gapAfter && !countsCable(id) && /wire|0\.32\b|31250/i.test(String(def.gapAfter))) bad.push(`${id}: gapAfter returns the pause alone, without the cable time (pacing.js)`);
  }
  assert.deepEqual(bad, []);
});
