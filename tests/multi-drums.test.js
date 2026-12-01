// Drum parts on the MIDI channels page (generic/views/multi.js): obj.multi.drumPart / drumKits show a
// kit list instead of the patch controls, write a kit's parameters (or setDrumKit's one message) and
// name the kit in "By channel".

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, change } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const CH = Array.from({ length: 16 }, (_, v) => [v, String(v + 1)]);
const KITS = [
  { label: 'Standard', group: 'Preset', values: { 'Group': 1, 'Number': 0 } },
  { label: 'Room', group: 'Preset', values: { 'Group': 1, 'Number': 1 } },
  { label: 'Card Kit', group: 'Card', values: { 'Group': 2, 'Number': 0 } },
];

/** A four-part multi: 3 bytes a part (channel, group, number); part 4 plays drums when its byte 12 is set. */
function multiObject() {
  const params = [];
  for (let i = 0; i < 4; i++) {
    params.push({ key: `ch${i}`, label: 'Channel', section: `p${i}`, offset: i * 3, options: CH });
    params.push({ key: `grp${i}`, label: 'Group', section: `p${i}`, offset: i * 3 + 1, max: 3 });
    params.push({ key: `num${i}`, label: 'Number', section: `p${i}`, offset: i * 3 + 2, max: 127 });
  }
  return {
    key: 'multi', label: 'Multi', page: 'Multi', size: 13,
    init: () => Uint8Array.from([0, 1, 5, 1, 1, 6, 2, 1, 7, 9, 1, 1, 1]),
    params,
    sections: [0, 1, 2, 3].map((i) => ({ key: `p${i}`, label: `Part ${i + 1}` })),
    sendParam: (p, v) => [0xf0, 0x7d, p.offset, v, 0xf7],
    name: () => 'Test multi',
    multi: {
      label: 'Parts', count: 4, section: (i) => `p${i}`,
      columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Patch', params: ['Group', 'Number'], role: 'patch' }],
      drumPart: (i, data) => i === 3 && data[12] === 1,
      drumKits: () => KITS,
      drumLabel: 'Rhythm set',
    },
  };
}

function module(obj) {
  const sent = [];
  const handlers = [];
  const g = {
    entry: { id: 'test', model: 'Tester' }, objectData: {}, loadedKeys: new Set(['multi']), loading: new Set(), ctx: {}, connected: false,
    client: { send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)) },
    on: (ev, fn) => { handlers.push([ev, fn]); return () => {}; }, error: (e) => { throw e; }, nav() {},
  };
  g.objectData.multi = obj.init();
  return { g, sent };
}

test('MIDI channels page: a drum part lists the kits, sets one, and By channel names it', async () => {
  const { multiView } = await import('../js/devices/generic/views/multi.js');
  const obj = multiObject();
  const { g, sent } = module(obj);
  const root = document.createElement('div');
  multiView(root, g, {}, obj);
  await settle();
  const rows = root.findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'TD').length);
  const drumRow = rows.find((tr) => tr.classList.contains('drum-part'));
  assert.ok(drumRow && drumRow.textContent.includes('Part 4') && drumRow.textContent.includes('rhythm set'), 'part 4 is marked');
  assert.equal(rows.filter((tr) => tr.classList.contains('drum-part')).length, 1);
  assert.ok(root.textContent.includes('Patch / rhythm set'), 'the column says so');
  const sel = drumRow.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('drum-kit'))[0];
  assert.deepEqual(sel.findAll((e) => e.tagName === 'OPTGROUP').map((x) => x.getAttribute('label')), ['Preset', 'Card']);
  assert.equal(sel.findAll((e) => e.tagName === 'OPTION' && e.selected)[0].textContent, 'Room', 'group 1 number 1 is Room');
  assert.ok(root.textContent.includes('Part 4: Room (rhythm set)'), 'By channel');

  change(sel, '2'); // Card Kit
  await settle();
  assert.deepEqual(Array.from(g.objectData.multi.slice(9, 12)), [9, 2, 0]);
  assert.deepEqual(sent, [[0xf0, 0x7d, 10, 2, 0xf7], [0xf0, 0x7d, 11, 0, 0xf7]], 'each parameter the normal way');
  assert.ok(root.textContent.includes('Part 4: Card Kit (rhythm set)'));

  // a kit not in the list: shown as the part's own values, not as a wrong kit
  g.objectData.multi[11] = 50;
  obj.multi.drumKits = () => KITS;
  const root2 = document.createElement('div');
  multiView(root2, g, {}, obj);
  const sel2 = root2.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('drum-kit'))[0];
  assert.equal(sel2.findAll((e) => e.tagName === 'OPTION' && e.selected)[0].textContent, '(2 50)');

  // setDrumKit: the definition writes the kit and sends one message
  sent.length = 0;
  obj.multi.setDrumKit = (i, kit, d) => { d[i * 3 + 1] = kit.values.Group; d[i * 3 + 2] = kit.values.Number; return [[0xf0, 0x7d, 0x40, kit.values.Group, kit.values.Number, 0xf7]]; };
  change(sel2, '0');
  await settle();
  assert.deepEqual(sent, [[0xf0, 0x7d, 0x40, 1, 0, 0xf7]]);
  assert.deepEqual(Array.from(g.objectData.multi.slice(10, 12)), [1, 0]);

  // not a drum part (the definition says so from the data): the usual patch controls
  g.objectData.multi[12] = 0;
  const root3 = document.createElement('div');
  multiView(root3, g, {}, obj);
  assert.ok(!root3.findAll((e) => e.classList.contains('drum-part')).length);
  assert.ok(!root3.textContent.includes('rhythm set'));
});
