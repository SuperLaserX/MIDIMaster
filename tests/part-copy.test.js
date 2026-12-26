// A part's settings copied to other parts (views/multi.js with js/devices/generic/partcopy.js).

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle } from './helpers/fakedom.js';
import { clearParts } from '../js/devices/generic/partcopy.js';
import { multiView } from '../js/devices/generic/views/multi.js';
import { stepBack } from '../js/devices/generic/edits.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
beforeEach(() => { clearParts(); document.body.findAll((e) => /^WA-(DROPDOWN|DIALOG)$/.test(e.tagName)).forEach((e) => e.remove()); });

/** Four parts of channel, patch, level; part 4 plays drums. */
function setup() {
  const params = [];
  for (let i = 0; i < 4; i++) {
    for (const [k, label] of [['ch', 'Channel'], ['num', 'Number'], ['lev', 'Level']]) {
      params.push({ key: `${k}${i}`, label, section: `p${i}`, group: `Part ${i + 1}`, offset: i * 3 + ['ch', 'num', 'lev'].indexOf(k), min: 0, max: k === 'ch' ? 15 : 127 });
    }
  }
  const obj = {
    key: 'multi', label: 'Multi', init: () => Uint8Array.from([0, 5, 100, 1, 6, 90, 2, 7, 80, 9, 1, 70]), params,
    sections: [0, 1, 2, 3].map((i) => ({ key: `p${i}`, label: `Part ${i + 1}` })), sendParam: (p, v) => [0xf0, 0x7d, p.offset, v, 0xf7],
    multi: { label: 'Parts', count: 4, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`, drumPart: (i) => i === 3, drumKits: () => [],
      columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Patch', params: ['Number'], role: 'patch' }] },
  };
  const sent = [];
  const g = {
    entry: { id: 'test', model: 'Tester' }, def: { objects: [obj] }, objectData: { multi: obj.init() }, loadedKeys: new Set(['multi']), loading: new Set(), ctx: {}, connected: true,
    client: { send: async (b) => { sent.push([b[2], b[3]]); }, sendNow: (b) => sent.push([b[2], b[3]]) }, on: () => () => {}, emit() {}, error: (e) => { throw e; }, nav() {},
  };
  const root = document.createElement('div');
  document.body.append(root);
  multiView(root, g, {}, obj);
  const open = (i) => { root.findAll((e) => e.classList.contains('part-menu'))[i].click(); return document.body.findAll((e) => e.tagName === 'WA-DROPDOWN').pop().findAll((e) => e.tagName === 'WA-DROPDOWN-ITEM'); };
  const pick = async (i, t) => { open(i).find((e) => e.textContent.startsWith(t)).click(); await settle(3); };
  return { g, sent, root, open, pick };
}

test('copy and paste a part: the channel stays, one step of undo, the changed settings are sent', async () => {
  const { g, sent, open, pick } = setup();
  assert.deepEqual(open(0).map((e) => e.textContent), ['Copy settings', 'Paste settings', 'Copy to other parts...']);
  await pick(0, 'Copy settings');
  await pick(1, 'Paste Part 1');
  assert.deepEqual([...g.objectData.multi.slice(3, 6)], [1, 5, 100]);
  assert.deepEqual(sent, [[4, 5], [5, 100]]);
  const back = stepBack(g.edits.multi, g.objectData.multi);
  assert.deepEqual([...back.slice(3, 6)], [1, 6, 90]);
});

test('copy to other parts: ticks, the channel only when asked for; a drum part keeps its kit', async () => {
  const { g, pick } = setup();
  const dlg = async (tick) => {
    await pick(0, 'Copy to other parts');
    const d = document.body.findAll((e) => e.tagName === 'WA-DIALOG').pop();
    const boxes = d.findAll((e) => e.tagName === 'INPUT');
    assert.equal(boxes.length, 4, 'three parts and the MIDI channel');
    for (const i of tick) boxes[i].checked = true;
    d.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Copy')[0].click();
    await settle(3);
    d.remove();
  };
  await dlg([]);
  assert.deepEqual([...g.objectData.multi], [0, 5, 100, 1, 6, 90, 2, 7, 80, 9, 1, 70], 'no part: nothing is copied');
  await dlg([0, 2]);
  assert.deepEqual([...g.objectData.multi], [0, 5, 100, 1, 5, 100, 2, 7, 80, 9, 1, 100]);
  await dlg([1, 3]);
  assert.deepEqual([...g.objectData.multi.slice(6, 9)], [0, 5, 100], 'with the channel');
  assert.deepEqual([...stepBack(g.edits.multi, g.objectData.multi).slice(6, 9)], [2, 7, 80]);
});
