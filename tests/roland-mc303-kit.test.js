// Roland MC-303, queue row 56d: the Drum setup page as a Drum kit view (generic views/kit.js through obj.kit in
// views/editor.js): a row per instrument of the rhythm set the map holds, the empty notes hidden, MAP2 only when a part
// uses it, edits sent as single parameters, a row's name playing its note, Kit defaults reloading the rhythm set.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, kitMap } from '../js/devices/defs/roland-mc303.js';
import * as SM from '../js/devices/defs/roland-mc303-sm.js';
import { mc303Simulator, rhythmSetMap } from '../js/devices/defs/roland-mc303-sim.js';
import { RHYTHM_MAPS, RHYTHM_SETS } from '../js/devices/defs/roland-mc303-lists.js';
import { dt1 } from '../js/core/midi/roland.js';
import { installFakeDom, settle, change } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const obj = def.objects.find((o) => o.key === 'drums');
const JUNGLE = RHYTHM_SETS.find((s) => s.text === 'JGL');
const HOUSE = RHYTHM_SETS.find((s) => s.text === 'HU5');

/** Parts with part R on a rhythm set, and optionally a part using MAP2 with another. */
function partsWith(rset, map2 = null) {
  const d = SM.partsDefaults();
  d[9 * 256 + 1] = rset.pc - 1;
  if (map2) { const [b, s] = map2; d[b * 256 + 0x15] = 2; d[b * 256] = 0x40; d[b * 256 + 1] = s.pc - 1; }
  return d;
}

/** A device state for the editor view; sent: what went to the unit. */
function state({ parts = partsWith(JUNGLE), sim = null } = {}) {
  const sent = [];
  const handle = (b) => { sent.push(Array.from(b)); return sim?.handle(Uint8Array.from(b)) || []; };
  const g = {
    def, entry: { model: 'MC-303', id: 'roland-mc303' }, ctx: { deviceId: 0x10 }, objectData: { parts }, slotNames: {}, loadedKeys: new Set(['parts']), loading: new Set(),
    on: () => () => {}, emit() {}, setBusy() {}, error: (e) => { throw e; }, connected: true,
    client: {
      on() {}, off() {}, sendNow: (b) => handle(b), send: async (b) => { handle(b); },
      async request(bytes, opts) { const replies = handle(bytes); for (const r of replies) opts.collect?.(null, Uint8Array.from(r)); if (!replies.length) throw new Error('timeout'); return {}; },
    },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
  };
  return { g, sent };
}

async function open(g) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  return { root, view };
}
const rowsOf = (root) => root.findAll((e) => e.tagName === 'TR' && e.parentNode?.tagName === 'TBODY');
const nameOf = (tr) => tr.childNodes[1].textContent;

test('the maps: MAP1 is part R\'s rhythm set, MAP2 only when a part uses it, the instruments as the Rhythm Set List names them', () => {
  const { g } = state();
  let maps = T.kitMaps(g);
  assert.deepEqual(maps.map((m) => m.label), ['MAP1 · Part R']);
  assert.equal(maps[0].kit.label, 'Jungle Set (JGL)');
  assert.equal(maps[0].warning, null);
  const notes = maps[0].kit.notes;
  assert.deepEqual(notes.slice(0, -2).map((x) => [x.note, x.label]), RHYTHM_MAPS[JUNGLE.n - 1].map((x) => [x.note, x.sound]));
  assert.deepEqual(notes.slice(-2).map((x) => [x.note, x.label]), [[126, 'Metronome click'], [127, 'Metronome click']], 'every kit plays 126 / 127 (the metronome)');
  // the Pattern page's drum grid names its rows the same way (kitMap)
  const grid = kitMap(null, g.objectData.parts).map;
  for (const r of grid) assert.equal(notes.find((x) => x.note === r.note).label, r.label);
  // a part set to MAP2 (Sound Module mode): a second map with that part's rhythm set
  g.objectData.parts = partsWith(JUNGLE, [0xa, HOUSE]);
  maps = T.kitMaps(g);
  assert.deepEqual(maps.map((m) => m.label), ['MAP1 · Part R', 'MAP2 · Part 2']);
  assert.equal(maps[1].kit.label, 'House Set (HU5)');
  assert.equal(T.DRUM_KIT.channel(1, g), 1, 'part 2 (block A) takes channel 2 in Sound Module mode');
  assert.equal(T.DRUM_KIT.channel(0, g), 9, 'part R: channel 10');
  // parts not read: a guess, said so; a tone that is no rhythm set: every note, said so
  g.loadedKeys.delete('parts');
  assert.match(T.kitMaps(g)[0].warning, /guess/);
  g.loadedKeys.add('parts');
  g.objectData.parts[9 * 256 + 1] = 1;
  assert.equal(T.kitMaps(g)[0].kit, null);
  assert.match(T.kitMaps(g)[0].warning, /not a rhythm set/);
  assert.deepEqual([9, 8, 10, 15, 0, 1, 2, 7].map(T.smChannel), [9, 0, 1, 6, 7, 8, 10, 15]);
});

test('the Drum kit view: a row per instrument, empty notes behind Show all notes, no map switch with one map', async () => {
  const { g } = state();
  const { root, view } = await open(g);
  const rows = rowsOf(root);
  assert.equal(rows.length, RHYTHM_MAPS[JUNGLE.n - 1].length + 2);
  assert.equal(rows[0].childNodes[0].textContent, '11 B-1');
  assert.equal(nameOf(rows.find((r) => r.childNodes[0].textContent.startsWith('36 '))), RHYTHM_MAPS[JUNGLE.n - 1].find((x) => x.note === 36).sound);
  assert.ok(!root.findAll((e) => e.classList.contains('kit-maps')).length, 'no MAP1 / MAP2 switch');
  assert.ok(!root.findAll((e) => e.tagName === 'WA-TAB-GROUP').length, 'no section tabs');
  assert.match(root.textContent, /Temporary: the MC-303 loads this kit again/);
  assert.match(root.textContent, /Jungle Set \(JGL\)/);
  const heads = root.findAll((e) => e.tagName === 'TH').map((e) => e.textContent);
  assert.deepEqual(heads, ['Note', 'Instrument', 'Pitch', 'Level', 'Pan', 'Reverb send', 'Chorus send', 'Assign group', 'Rx note on', 'Rx note off']);
  const all = root.findAll((e) => e.tagName === 'LABEL' && e.textContent.includes('Show all notes'))[0].childNodes[0];
  change(all, true);
  await settle(2);
  assert.equal(rowsOf(root).length, 128);
  assert.ok(rowsOf(root)[0].classList.contains('empty-note'), 'note 0 has no instrument');
  view.destroy();
});

test('the Drum kit view: edits go as single parameters (41 m1-m8 rr), the name plays its note, MAP2 has its switch', async () => {
  const { g, sent } = state({ parts: partsWith(JUNGLE, [0xa, HOUSE]) });
  g.objectData.drums = SM.drumsDefaults();
  const { root, view } = await open(g);
  const row = (n) => rowsOf(root).find((r) => r.childNodes[0].textContent.startsWith(`${n} `));
  // level of note 36 (MAP1): 41 02 24
  const level = row(36).childNodes[3].findAll((e) => e.tagName === 'INPUT')[0];
  change(level, '90');
  assert.deepEqual(sent.pop(), dt1([0, 3], 0x10, [0, 0x41, 0x02, 36], [90]));
  assert.equal(g.objectData.drums[SM.drumOffset(0, 1, 36)], 90);
  // the pitch shows its note name, pan its side, the group OFF
  assert.equal(row(36).childNodes[2].textContent, 'C2');
  change(row(36).childNodes[4].findAll((e) => e.tagName === 'INPUT')[0], '44');
  assert.equal(row(36).childNodes[4].textContent, 'L20');
  assert.deepEqual(sent.pop(), dt1([0, 3], 0x10, [0, 0x41, 0x04, 36], [44]));
  assert.equal(row(36).childNodes[7].textContent, 'OFF');
  // Rx note on OFF: 41 08 24 00, the row dimmed
  const on = row(36).childNodes[8].findAll((e) => e.tagName === 'BUTTON')[0];
  on.click();
  assert.deepEqual(sent.pop(), dt1([0, 3], 0x10, [0, 0x41, 0x08, 36], [0]));
  assert.ok(row(36).classList.contains('off'));
  // the name plays the note on part R's channel
  row(36).childNodes[1].findAll((e) => e.tagName === 'BUTTON')[0].click();
  assert.deepEqual(sent.pop(), [0x99, 36, 100]);
  await settle(60);
  assert.deepEqual(sent.pop(), [0x89, 36, 0]);
  // Play notes off: nothing
  change(root.findAll((e) => e.tagName === 'LABEL' && e.textContent.includes('Play notes'))[0].childNodes[0], false);
  row(38).childNodes[1].findAll((e) => e.tagName === 'BUTTON')[0].click();
  assert.equal(sent.length, 0);
  // MAP2: its own rows (House Set) and parameters (41 1x rr)
  const tabs = root.findAll((e) => e.classList.contains('kit-maps'))[0];
  assert.deepEqual(tabs.childNodes.map((b) => b.textContent), ['MAP1 · Part R', 'MAP2 · Part 2']);
  tabs.childNodes[1].click();
  await settle(2);
  assert.equal(rowsOf(root).length, RHYTHM_MAPS[HOUSE.n - 1].length + 2);
  assert.match(root.textContent, /House Set \(HU5\)/);
  change(row(42).childNodes[5].findAll((e) => e.tagName === 'INPUT')[0], '20');
  assert.deepEqual(sent.pop(), dt1([0, 3], 0x10, [0, 0x41, 0x15, 42], [20]));
  view.destroy();
});

test('Kit defaults: the part\'s tone written as the unit holds it reloads the rhythm set, then the map is read', async () => {
  const sim = mc303Simulator();
  // part R plays the Jungle Set on the unit; the editor's copy still says TR909 (older)
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, JUNGLE.pc - 1])));
  const want = rhythmSetMap(JUNGLE.pc - 1);
  // an edit on the unit and in the editor
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x02, 36], [5])));
  const { g, sent } = state({ parts: SM.partsDefaults(), sim });
  g.objectData.drums = SM.drumsDefaults();
  g.objectData.drums[SM.drumOffset(0, 1, 36)] = 5;
  g.objectData.drums[SM.drumOffset(1, 1, 36)] = 7; // MAP2 is left alone
  const api = { g, ctx: g.ctx, send: (m) => g.client.send(Uint8Array.from(m)), confirm: async () => true, toast: () => {} };
  await T.kitDefaults(api, 0);
  const tone = sent.findIndex((m) => m[5] === 0x12 && m[6] === 0 && m[7] === 0x40 && m[8] === 0x19 && m[9] === 0);
  assert.ok(sent.slice(0, tone).some((m) => m[5] === 0x11 && m[8] === 0x19 && m[9] === 0), 'the tone read first');
  assert.deepEqual(sent[tone].slice(10, 12), [0x40, JUNGLE.pc - 1], 'written as the unit holds it');
  assert.ok(sent.slice(tone).some((m) => m[5] === 0x11 && m[7] === 0x49 && m[8] === 0x02 && m[9] === 0), 'MAP1 read again (49 02 00)');
  for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) for (const n of [11, 36, 60, 118, 126, 127, 5]) assert.equal(g.objectData.drums[SM.drumOffset(0, k, n)], want[k][n], `parameter ${k} note ${n}`);
  assert.equal(g.objectData.drums[SM.drumOffset(1, 1, 36)], 7);
  assert.equal(g.objectData.parts[9 * 256 + 1], JUNGLE.pc - 1, 'the parts copy follows the tone read');
  assert.equal(T.kitMaps(g)[0].kit.label, 'Jungle Set (JGL)');
  // cancelled: nothing sent; a part that no longer uses the map on the unit: said so
  sent.length = 0;
  await T.kitDefaults({ ...api, confirm: async () => false }, 0);
  assert.equal(sent.length, 0);
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0x15], [0])));
  await assert.rejects(T.kitDefaults(api, 0), /does not use MAP1/);
  assert.ok(!sent.some((m) => m[5] === 0x12), 'no tone written');
});

test('the simulator reloads a map as the unit does: a rhythm part\'s tone, a part set to MAP2', () => {
  const sim = mc303Simulator();
  const level = (m, n) => sim.mem.get(0x41 * 128 * 128 + (((m << 4) | 2) * 128) + n);
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x02, 36], [5])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x18, 0x02], [3]))); // another part byte: nothing
  assert.equal(level(0, 36), 5);
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, 0])));
  assert.equal(level(0, 36), rhythmSetMap(0)[1][36], 'part R\'s tone: MAP1 reloaded');
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x41, 0x12, 36], [5])));
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x1a, 0x00], [0x40, HOUSE.pc - 1])));
  assert.equal(level(1, 36), 5, 'a part that is no rhythm part: MAP2 kept');
  sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x1a, 0x15], [2])));
  assert.equal(level(1, 36), rhythmSetMap(HOUSE.pc - 1)[1][36], 'set to MAP2: MAP2 loaded from its tone');
});
