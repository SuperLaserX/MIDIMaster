// Korg modwave: the unit's category names (GetCategoryNames, OS 2.2.1) and the Head Library categories they give.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATEGORY_NAMES, categoryNames, setCategoryNames, headCategoryId, modwaveCategory } from '../js/devices/defs/korg-modwave-categories.js';
import { CATEGORIES } from '../js/core/mainlib/categories.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';

const def = (await import('../js/devices/defs/korg-modwave.js')).default;
const HEAD_IDS = new Set(CATEGORIES.map(([id]) => id));
const CATS = 're/korg/modwave/live71/cats/cats.json'; // the unit's answers (re/korg/modwave/live71/cats.mjs)

test('modwave categories: every performance / program category gives a Head Library category or the name decides', () => {
  for (const t of [4, 5]) for (const n of CATEGORY_NAMES[t]) {
    const id = headCategoryId(n);
    if (['None', 'User', 'Just 4 Fun'].includes(n)) assert.equal(id, null, n);
    else assert.ok(HEAD_IDS.has(id), `${n} -> ${id}`);
  }
  for (const [id] of CATEGORIES) for (const t of [4, 5]) assert.ok(categoryNames(t).includes(modwaveCategory(id, t)), `${id} (${t})`);
  assert.equal(modwaveCategory('orchestra', 5), 'Orchestral');
  assert.equal(modwaveCategory('orchestra', 4), 'Strings'); // programs have no Orchestral
});

test('modwave categories: the link\'s names replace the 2.2.1 lists; the objects read and write them', () => {
  assert.deepEqual(categoryNames(19), CATEGORY_NAMES[19]);
  setCategoryNames(18, ['Simple', 'New One']);
  assert.deepEqual(categoryNames(18), ['Simple', 'New One']);
  setCategoryNames(18, []); // nothing read: kept
  assert.deepEqual(categoryNames(18), ['Simple', 'New One']);
  for (const key of ['perf', 'prog']) {
    const obj = def.objects.find((o) => o.key === key);
    const d = obj.init();
    obj.setCategory(d, 'synth-bass');
    assert.equal(M.model(d).info.instrument_main_category[0], 'Bass');
    assert.equal(obj.category(d), 'synth-bass');
    obj.setCategory(d, 'vox');
    assert.equal(obj.category(d), 'vox');
  }
});

test('modwave categories: the 2.2.1 lists are the unit\'s, and every stored sound\'s category is in its list', { skip: !fs.existsSync(CATS) }, () => {
  const r = JSON.parse(fs.readFileSync(CATS, 'utf8'));
  assert.equal(r.version, '2.2.1');
  for (const [t, x] of Object.entries(r.perType)) assert.deepEqual(x.names, CATEGORY_NAMES[t], `type ${t}`);
  for (const [t, x] of Object.entries(r.rows)) {
    for (const [k] of x.categories) {
      const [c] = JSON.parse(k);
      if (c) assert.ok(CATEGORY_NAMES[t].includes(c), `type ${t}: ${c}`);
    }
  }
});
