// A parameter that picks a stored sound is a list of numbers and names, never a knob or a number box (the user,
// 2026-12-08: "Program should be a dropdown list of patch names and numbers, not knobs. This needs to be the standard
// across all devices"; js/devices/generic/program-list.js builds such lists from the names the editor has read).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { programChoices, programList } from '../js/devices/generic/program-list.js';

// labels of parameters that choose a program / patch / voice / performance... (not levels, modes or channels of one)
const PICKS = /(^|\b)(program|prog|patch|voice|performance|preset|sound|combi|combination|multi|kit)( ?(number|no\.?|#|select|selection))?( \(pc\))?$|program number|patch number|voice number|preset number|link program/i;

test('program lists: numbers, then the names read for the slots', () => {
  const names = new Map([['0:3', 'Brass  '], ['1:2', 'Pad']]);
  assert.deepEqual(programChoices({ names: { program: names } }, { count: 4 }), [[0, '00'], [1, '01'], [2, '02'], [3, '03 Brass']]);
  const two = programList({ count: 100, slot: (v) => (v >= 80 ? [1, v - 80] : [0, v]) });
  assert.equal(two.options.length, 100, 'a list before any name is known');
  assert.deepEqual(two.dynamic(new Uint8Array(1), { names: { program: names } }).options[82], [82, '82 Pad']);
  const byBank = programList({ object: 'single', count: 128, label: (v) => String(v + 1).padStart(3, '0'), bankOf: (d) => d[0] + 1 });
  assert.deepEqual(byBank.dynamic(Uint8Array.of(0), { names: { single: new Map([['1:0', 'Init']]) } }).options[0], [0, '001 Init']);
});

testByDefs(import.meta.url, 'every parameter that picks a stored sound is a list (options), in every device definition', async (t, DEF_IDS) => {
  const { loadDef } = await import('../js/devices/registry.js');
  const knobs = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    for (const obj of def.objects || []) {
      for (const p of obj.params || []) {
        if (p.hidden || !PICKS.test(p.label || '')) continue;
        if (p.options || p.dynamic || p.control === 'list') continue;
        knobs.push(`${id} ${obj.key} ${p.key} "${p.label}"`);
      }
    }
  }
  assert.deepEqual(knobs, [], 'program / patch choices as knobs or number boxes');
});
