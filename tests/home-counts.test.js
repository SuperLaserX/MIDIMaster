// Front page counts (js/shell/planned.js deviceCounts): supported = devices with an editor, planned = every other
// researched device (js/devices/researched.js, generated from tools/firmware/midi_devices.json) and the app's MIDI
// devices without an editor that no researched device stands for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { deviceCounts, countsText, countsTitle } from '../js/shell/planned.js';
import { DEVICES } from '../js/devices/registry.js';
import { listedOnly } from '../js/devices/engines.js';
import { RESEARCHED, LEFT_OUT, RESEARCHED_DATE } from '../js/devices/researched.js';

const dev = (id, extra = {}) => ({ id, maker: 'Maker', model: id, openable: true, ...extra });

test('deviceCounts: editors, planned from the researched list and the app catalog, wanted', () => {
  const list = [
    dev('ed-1', { hasDef: true }), dev('ed-2', { hasDef: true }),
    dev('app-only'), // in the app, not researched: planned
    dev('covered'), // in the app and researched: counted once, as the researched device
    dev('ctl', {}), // kept out of the list (a controller): never planned
    dev('no-midi', { openable: false }), // without MIDI: never planned
    dev('unknown', { maker: 'Unknown' }), dev('placeholder', { model: 'Prophet (unidentified OS)' }), // firmware placeholders
  ];
  const researched = [
    ['r-ed', 'Maker', 'Ed 1', 1, ['ed-1']], // has an editor: supported, not planned
    ['r-covered', 'Maker', 'Covered', 1, ['covered']],
    ['r-wanted', 'Maker', 'Wanted', 0, []], // not in the app, firmware still wanted: planned
    ['r-have', 'Maker', 'Have', 1, []],
  ];
  const c = deviceCounts(list, researched, ['ctl']);
  assert.equal(c.editors, 2);
  assert.equal(c.planned, 4, 'r-covered, r-wanted, r-have and app-only');
  assert.equal(c.wanted, 1);
  assert.equal(c.researched, 4);
  assert.equal(c.midi, 7);
  assert.equal(c.total, 8);
  assert.equal(countsText(c), '2 devices with an editor. 4 devices planned.');
  assert.match(countsTitle(c), /including 1 whose firmware is still wanted \(6 devices in all\)/);
});

test('deviceCounts: the real catalog and researched list', () => {
  const c = deviceCounts();
  const editors = listedOnly(DEVICES).filter((d) => d.hasDef).length;
  assert.equal(c.editors, editors);
  assert.equal(DEVICES.filter((d) => d.hasDef).length - editors, 12, 'nine SYSTEM-8 PLUG-OUTs, VC-1, VC-2 and the PLG100-XG are inside their units (engines.js)');
  assert.ok(c.planned >= RESEARCHED.length - editors, `planned ${c.planned} covers the researched devices without an editor`);
  assert.ok(c.planned > 100, 'planned counts every researched device, not only the app catalog');
  assert.ok(c.wanted > 0 && c.wanted < c.planned);
  // the devices kept out of the list are never planned, even when the app has them
  const byId = new Map(DEVICES.map((d) => [d.id, d]));
  for (const id of LEFT_OUT) assert.ok(byId.has(id), `LEFT_OUT names an app device: ${id}`);
});

test('researched.js is current with tools/firmware/midi_devices.json', () => {
  const db = JSON.parse(readFileSync(new URL('../tools/firmware/midi_devices.json', import.meta.url), 'utf8'));
  assert.equal(RESEARCHED_DATE, db.updated, 'run node tools/firmware/midi_devices_report.mjs');
  assert.deepEqual(RESEARCHED.map((r) => r[0]), db.devices.map((d) => d.id));
  assert.deepEqual(RESEARCHED.map((r) => r[3]), db.devices.map((d) => (d.inCollection ? 1 : 0)));
  const removed = new Set([...(db.removedControllers || []), ...(db.removedInterfaces || [])].map((d) => d.id));
  assert.ok(RESEARCHED.every((r) => !removed.has(r[0])), 'removed controllers and interfaces are not researched devices');
  const known = new Set(DEVICES.map((d) => d.id));
  for (const r of RESEARCHED) for (const id of r[4]) assert.ok(known.has(id), `${r[0]}: no app device ${id}`);
  // a researched device whose id is an editor's stands for it (a catalog entry added later: regenerate)
  const editors = new Set(DEVICES.filter((d) => d.hasDef).map((d) => d.id));
  for (const r of RESEARCHED) if (editors.has(r[0])) assert.ok(r[4].includes(r[0]), `${r[0]} maps to [${r[4]}], not its editor: run node tools/firmware/midi_devices_report.mjs`);
});
