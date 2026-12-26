// Compatible devices in Head Library searches (js/core/mainlib/compatible.js): a search by the JP-8080
// also finds JP-8000 patches and the reverse (the user, 2026-12-03), and the groups cover every
// definition's deviceIds.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';

import { installFakeDom } from './helpers/fakedom.js';
import { COMPATIBLE, compatibleIds, sameDevice } from '../js/core/mainlib/compatible.js';
import { loadDef, getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

test('every device of a group is a catalog device, in one group only', () => {
  const seen = new Set();
  for (const g of COMPATIBLE) for (const id of g) {
    assert.ok(getDevice(id), `${id} is in the catalog`);
    assert.ok(!seen.has(id), `${id} is in one group only`);
    seen.add(id);
  }
});

testByDefs(import.meta.url, 'every definition\'s deviceIds (patches it loads natively) are in its compatible group', async (t, DEF_IDS) => {
  const missing = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    for (const other of def.deviceIds || []) if (other !== id && !sameDevice(id, other)) missing.push(`${id} -> ${other}`);
  }
  assert.deepEqual(missing, [], 'add these to COMPATIBLE in js/core/mainlib/compatible.js');
});

test('a JP-8080 device search counts JP-8000 patches, and the reverse', async () => {
  const { filterRows } = await import('../js/core/ui/mainlib.js');
  const rows = [
    { id: 'a', name: 'BA Eighty', device: 'roland-jp8080', model: 'JP-8080' },
    { id: 'b', name: 'PD Thousand', device: 'roland-jp8000', model: 'JP-8000' },
    { id: 'c', name: 'E Piano', device: 'yamaha-dx7', model: 'DX7' },
  ];
  const ids = (device, q = '') => filterRows(rows, { device, q }).map((r) => r.id);
  assert.deepEqual(ids('roland-jp8080'), ['a', 'b']);
  assert.deepEqual(ids('roland-jp8000'), ['a', 'b']);
  assert.deepEqual(ids('roland-jp8080', 'thousand'), ['b'], 'with the other criteria as before');
  assert.deepEqual(ids('yamaha-tx7'), ['c'], 'the DX7 and TX7 share their voices');
  assert.deepEqual(ids('yamaha-dx7ii'), [], 'not across groups');
  assert.deepEqual(compatibleIds('roland-jp8000'), ['roland-jp8000', 'roland-jp8080']);
  assert.deepEqual(compatibleIds('access-virus-ti2'), ['access-virus-ti2']);
});

test('the device choices of a filter offer the compatible devices too', async () => {
  const { filterBar } = await import('../js/core/ui/mainlib.js');
  const rows = [{ id: 'b', name: 'PD Thousand', device: 'roland-jp8000', model: 'JP-8000', kind: 'patch' }];
  const bar = filterBar(rows, {}, () => {});
  const sel = bar.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All devices'))[0];
  const opts = sel.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent);
  assert.deepEqual(opts, ['All devices', 'JP-8000', 'JP-8080'], 'JP-8080 is offered: a search for it finds the JP-8000 patch');
});
