// The front page's order (js/shell/home.js): by type (the default), manufacturer or name.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, change } from './helpers/fakedom.js';
import { homeView, groupDevices, loadPlanned, SORTS } from '../js/shell/home.js';
import { FAMILIES } from '../js/devices/families.js';
import { DEVICES } from '../js/devices/registry.js';

let restore;
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
before(() => {
  restore = installFakeDom();
  const kept = new Map(); // Node has no localStorage of its own
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const dev = (id, maker, model, type = 'syn') => ({ id, maker, model, type });
const LIST = [
  dev('yamaha-dx7', 'Yamaha', 'DX7'), dev('yamaha-dx21', 'Yamaha', 'DX21'), dev('akai-s1000', 'Akai', 'S1000', 'smp'),
  dev('korg-opsix', 'Korg', 'opsix'),
];
const names = (groups) => groups.map((g) => [g.label, g.devices.map((d) => d.model)]);

test('groupDevices: type is the default, then manufacturer and name', () => {
  assert.equal(SORTS[0][0], 'type');
  assert.deepEqual(names(groupDevices(LIST)), [['FM synthesizers', ['opsix', 'DX7', 'DX21']], ['Samplers', ['S1000']]]);
  assert.deepEqual(names(groupDevices(LIST, 'maker')), [['Akai', ['S1000']], ['Korg', ['opsix']], ['Yamaha', ['DX7', 'DX21']]]);
  assert.deepEqual(names(groupDevices(LIST, 'name')), [['', ['DX7', 'DX21', 'opsix', 'S1000']]]);
  assert.deepEqual(groupDevices([], 'name'), []);
  const all = DEVICES.filter((d) => d.openable);
  for (const [k] of SORTS) assert.equal(groupDevices(all, k).reduce((n, g) => n + g.devices.length, 0), all.length, `${k}: every device once`);
});

test('front page: the sort dropdown reorders the devices and is remembered', async () => {
  await loadPlanned();
  const shell = { on: () => () => {}, go() {} };
  const open = () => { const root = document.createElement('div'); const v = homeView(root, shell); return { root, v }; };
  const heads = (root) => root.findAll((e) => e.classList.contains('dev-family-head')).map((e) => e.textContent.replace(/\d+$/, ''));
  const sel = (root) => root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Sort by type'))[0];
  const total = (root) => root.findAll((e) => e.classList.contains('dev-row')).length;

  let { root, v } = open();
  const rows = total(root);
  const labels = new Set(FAMILIES.map((f) => f.label));
  assert.ok(heads(root).length && heads(root).every((t) => labels.has(t)), 'grouped by type at first');
  change(sel(root), 'maker');
  assert.ok(heads(root).includes('Korg') && !heads(root).some((t) => labels.has(t)), 'grouped by manufacturer');
  assert.equal(total(root), rows);
  v.destroy();

  ({ root, v } = open());
  assert.ok(heads(root).includes('Korg'), 'still by manufacturer on the next visit');
  change(sel(root), 'name');
  assert.deepEqual(heads(root), [], 'one list by name');
  assert.equal(total(root), rows);
  v.destroy();
});
