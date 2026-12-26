// The menu of a control, a card and a tab (views/editor.js pageMenu) and what fits where (js/devices/generic/partcopy.js).

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam } from '../js/core/model/memmap.js';
import { bareName, copyPart, partFits, pastePart, copyValue, valueFits, clearParts } from '../js/devices/generic/partcopy.js';
import { loadDef } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
beforeEach(() => clearParts());

const TYPES = [['Rate', 'Depth'], ['Time', 'Feedback']];
/** Two tones with a level and an effect whose settings follow its type; the type of tone 3 stands on another card. */
const makeObj = () => {
  const params = [];
  for (const [i, max] of [[1, 127], [2, 127], [3, 100]]) {
    const at = (i - 1) * 8, section = `t${i}`;
    params.push({ key: `lev${i}`, label: `Tone ${i} Level`, section, group: 'Amp', offset: at, min: 0, max },
      { key: `pan${i}`, label: 'Pan', section, group: 'Amp', offset: at + 1, min: 0, max: 127 },
      { key: `type${i}`, label: 'Type', section, group: 'Type', offset: at + 2, min: 0, max: 1, options: [[0, 'Chorus'], [1, 'Delay']] },
      { key: `fx${i}`, label: 'Setting', section, group: 'Effect', offset: at + 3, min: 0, max: 127, dynamic: (d) => ({ label: TYPES[d[at + 2]][0] }) });
  }
  return {
    key: 'patch', label: 'Patch', size: 24, init: () => new Uint8Array(24), sections: [1, 2, 3].map((i) => ({ key: `t${i}`, label: `Tone ${i}` })), params,
    sendParam: (p, v) => [0xb0, p.offset, v & 0x7f],
  };
};

test('a part goes only to one with the same list of settings; the number of the part does not count', () => {
  assert.equal(bareName('OP1 EG', ['OP1']), '# eg');
  assert.equal(bareName('Filter 1 Cutoff', ['Filter 1 Envelope']), 'filter cutoff');
  assert.notEqual(bareName('OSC 1 Level', ['Tone 1']), bareName('OSC 2 Level', ['Tone 1']), 'another number stays');
  const obj = makeObj(), d = obj.init();
  d.set([100, 20, 1, 55]);
  copyPart('dev', obj, { section: 't1' }, d, {});
  assert.ok(partFits('dev', obj, { section: 't2' }, d, {}));
  assert.ok(!partFits('dev', obj, { section: 't3' }, d, {}), 'another range');
  assert.ok(!partFits('other', obj, { section: 't2' }, d, {}), 'another device');
  assert.ok(!partFits('dev', obj, { section: 't2', group: 'Amp' }, d, {}), 'a tab is not a card');
  const next = pastePart(obj, { section: 't2' }, d, {});
  assert.deepEqual([...next], [100, 20, 1, 55, 0, 0, 0, 0, 100, 20, 1, 55, ...new Array(12).fill(0)]);
  assert.deepEqual([...d.slice(8, 12)], [0, 0, 0, 0], 'the data given is not changed');
  // the settings of an effect whose type stands on another card: only while both are of the same type
  copyPart('dev', obj, { section: 't1', group: 'Effect' }, d, {});
  assert.ok(!partFits('dev', obj, { section: 't2', group: 'Effect' }, d, {}));
  d[10] = 1;
  assert.ok(partFits('dev', obj, { section: 't2', group: 'Effect' }, d, {}));
});

test('a value goes where it is in the range, or to the same choice of a list', () => {
  copyValue({ label: 'Level', min: 0, max: 127 }, 110, '110');
  assert.ok(valueFits({ label: 'Pan', min: 0, max: 127 }));
  assert.ok(!valueFits({ label: 'Short', min: 0, max: 100 }));
  assert.ok(!valueFits({ label: 'Read', min: 0, max: 127, readOnly: true }));
  assert.ok(!valueFits({ label: 'List', options: [[110, 'x']] }));
  copyValue({ label: 'Wave', options: [[0, 'Sine'], [1, 'Saw']] }, 1, 'Saw');
  assert.ok(valueFits({ label: 'Wave 2', options: [[1, 'Saw'], [2, 'Square']] }));
  assert.ok(!valueFits({ label: 'Mode', options: [[1, 'On']] }));
});

test('real definitions: the tones of the JV-2080 and the operators of the DX7 and the oscillators of the M1 take each other\'s settings', async () => {
  for (const [id, key] of [['roland-jv2080', 'patch'], ['yamaha-dx7', 'voice'], ['korg-m1', 'program']]) {
    const obj = (await loadDef(id)).objects.find((o) => o.key === key), d = obj.init();
    const [a, b] = obj.sections.filter((s) => /\d$/.test(s.label)).slice(0, 2);
    copyPart(id, obj, { section: a.key }, d, {});
    assert.ok(partFits(id, obj, { section: b.key }, d, {}), `${id}: ${a.label} to ${b.label}`);
    const other = obj.sections.find((s) => !/\d$/.test(s.label));
    if (other) assert.ok(!partFits(id, obj, { section: other.key }, d, {}), `${id}: ${a.label} not to ${other.label}`);
  }
});

test('the menu: copy a tab, paste it as one step of undo, sent as changes; a card back to the sound as read', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const obj = makeObj(), sent = [];
  const g = {
    def: { objects: [obj] }, entry: { id: 'dev', model: 'Test' }, ctx: {}, objectData: {}, loadedKeys: new Set(['patch']), unitHolds: new Set(['patch']), loading: new Set(), connected: true,
    on: () => () => {}, client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); } }, setBusy() {}, error: (e) => { throw e; }, host: { shell: {} },
  };
  const root = document.createElement('div');
  document.body.append(root);
  const d0 = obj.init(); d0.set([100, 20, 1, 55]);
  g.objectData.patch = d0;
  const view = editorView(root, g, { autoFetch: false }, obj);
  const menu = (el) => {
    const ev = new Event('contextmenu'); ev.bubbles = true; el.dispatchEvent(ev);
    assert.ok(ev.defaultPrevented);
    const items = document.body.findAll((e) => e.tagName === 'WA-DROPDOWN').pop().findAll((e) => e.tagName === 'WA-DROPDOWN-ITEM');
    return { names: items.map((e) => e.textContent), off: items.filter((e) => e.disabled || e.getAttribute('disabled') !== null).map((e) => e.textContent),
      pick: async (t) => { items.find((e) => e.textContent.startsWith(t)).click(); await new Promise((r) => { setTimeout(r, 5); }); } };
  };
  const tab = (key) => root.findAll((e) => e.tagName === 'WA-TAB' && e.getAttribute('panel') === key)[0];
  let m = menu(tab('t1'));
  assert.deepEqual(m.names, ['Copy tab', 'Paste tab', 'Set tab to the values as read']);
  assert.ok(m.off.includes('Paste tab'), 'nothing was copied');
  await m.pick('Copy');
  assert.ok(menu(tab('t3')).off.includes('Paste tab'));
  await menu(tab('t2')).pick('Paste Tone 1');
  assert.deepEqual([...g.objectData.patch.slice(8, 12)], [100, 20, 1, 55]);
  assert.deepEqual(sent.map((x) => x.slice(-3)), [[0xb0, 8, 100], [0xb0, 9, 20], [0xb0, 10, 1], [0xb0, 11, 55]], 'the changed settings only');
  assert.equal(g.edits.patch.H.canUndo, true);
  // the card Amp back to the sound as read: the rest of the tab stays
  const head = root.findAll((e) => e.classList.contains('card-head') && e.parentNode.getAttribute('data-card') === 'Amp')[0];
  await menu(head).pick('Set card');
  assert.deepEqual([...g.objectData.patch.slice(8, 12)], [0, 0, 1, 55]);
  // two steps of undo
  const undo = root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Undo')[0];
  undo.click(); assert.deepEqual([...g.objectData.patch.slice(8, 12)], [100, 20, 1, 55]);
  undo.click(); assert.deepEqual([...g.objectData.patch.slice(8, 12)], [0, 0, 0, 0]);
  // one control
  const level = root.findAll((e) => e.classList.contains('knob'))[0];
  m = menu(level);
  assert.ok(m.names.includes('Type a value') && m.names.includes('Copy value'));
  await m.pick('Copy value');
  assert.equal(readParam(g.objectData.patch, obj.params[4]), 0);
  view.destroy();
  root.remove();
});
