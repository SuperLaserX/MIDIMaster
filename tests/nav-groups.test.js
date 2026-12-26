// The sidebar of an open device in groups (js/shell/navgroups.js; shell/app.js renderDeviceNav).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { navGroup, navGroups, NAV_GROUPS } from '../js/shell/navgroups.js';

const g = (label, key = 'x') => navGroup({ key, label });

test('the group of a page from its key and its name; the page can say it itself', () => {
  for (const l of ['Patch', 'Performance', 'Performance Setup', 'Drum setup', 'Rhythm set', 'Master effect', 'Effects', 'Multi', 'Wave Sequence', 'Chord', 'Kit chains']) assert.equal(g(l), 'sounds', l);
  for (const l of ['Pattern', 'Song setup', 'Arpeggio patterns', 'Tracks', 'RPS sets', 'Motion']) assert.equal(g(l), 'patterns', l);
  for (const l of ['System', 'Global', 'Global & drum kits', 'MIDI', 'User scales', 'Program map', 'Velocity Maps', 'Play settings', 'Memory']) assert.equal(g(l), 'unit', l);
  for (const l of ['Samples', 'Disk', 'Disk samples', 'USB memory', 'Sample files']) assert.equal(g(l), 'library', l);
  assert.equal(g('MIDI channels', 'combi-channels'), 'unit');
  assert.equal(g('SysEx Console', 'console'), 'tools');
  assert.equal(g('Sound generator', 'patch-generator'), 'tools');
  assert.equal(navGroup({ key: 'x', label: 'Global', group: 'sounds' }), 'sounds');
  assert.equal(navGroup({ key: 'x', label: 'Global', group: 'no such group' }), 'unit');
  for (const l of ['Setup', 'Master', 'Favorites']) assert.deepEqual([g(l), navGroup({ key: 'x', label: l, stored: true })], ['unit', 'sounds'], `${l}: with memory places it is a sound to pick`);
  assert.equal(navGroup({ key: 'x', label: 'Global', stored: true }), 'unit');
  assert.equal(g('Whole memory'), 'unit');
});

test('the groups hold every page once, in the order of the device; Library and Tools are always there', () => {
  const page = (label, key = label) => ({ key, label });
  const pages = [page('Connect', 'intro'), page('Pattern'), page('Kit'), page('Song'), page('System'), page('SysEx Console', 'console')];
  const got = navGroups(pages);
  assert.deepEqual(got.map((x) => x.key), ['patterns', 'sounds', 'unit', 'library', 'tools'], 'a groovebox starts with its patterns');
  assert.deepEqual(got.flatMap((x) => x.pages.map((p) => p.label)).sort(), pages.slice(1).map((p) => p.label).sort());
  assert.deepEqual(got[0].pages.map((p) => p.label), ['Pattern', 'Song']);
  assert.deepEqual(navGroups([pages[0], page('Patch')]).map((x) => x.key), ['sounds', 'library', 'tools'], 'no empty heading');
  assert.equal(NAV_GROUPS.length, 5);
});
