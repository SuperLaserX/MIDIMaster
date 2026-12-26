// The settings of the K2000 in the search (js/devices/generic/search.js), found by the words a person types.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/kurzweil-k2000.js';
import { k2Module } from './helpers/k2000-unit.js';
import { findItems } from '../js/core/ui/palette.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

test('K2000: the settings of the program and of the Master table, the program first', async () => {
  const { inst, g } = await k2Module({ connected: false }), program = def.objects[0], d = program.init();
  program.params.find((p) => p.group === 'AMPENV' && p.label === 'Mode').set(d, 0); // User: a natural envelope has no stages of its own
  g.objectData.program = d;
  const all = inst.search().map((x) => ({ group: 'Settings', ...x })), list = all.filter((x) => x.page !== 'intro');
  assert.equal(all.length, list.length + 1, 'and the MIDI channel of the Connect page');
  assert.ok(list.length > 200);
  assert.equal(new Set(list.map((x) => `${x.page} ${x.key}`)).size, list.length, 'one place for each');
  assert.ok(list.every((x) => x.label && x.where));
  const first = (q) => findItems(list, q, { order: ['Settings'], limits: { Settings: 5 } })[0]?.items[0];
  assert.equal(first('algorithm').label, 'Algorithm');
  assert.equal(first('keymap').parts.card, 'Keymap');
  assert.deepEqual([first('attack').parts.card, first('attack').label], ['AMPENV', 'Att1 Time']);
  assert.equal(first('release').label, 'Rel1 Time');
  assert.equal(first('channel').page, 'master');
  assert.match(first('ch 5 channels').where, /Channel 5/);
});
