// The key range control (js/devices/generic/keyranges.js): which two settings are a range, the value of a played
// note, and the row of an editor page: two lists of notes and the button that takes the next two keys.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { noteName } from '../js/core/music.js';

let restore;
before(() => {
  restore = installFakeDom();
  const toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
});
after(() => restore());

const note = (v) => noteName(v);
const key = (label, more = {}) => ({ key: label, label, group: 'Zone', offset: 0, min: 0, max: 127, format: note, ...more });
const pairs = async (params) => { const { keyRanges } = await import('../js/devices/generic/keyranges.js'); return [...new Set(keyRanges(params).values())].map((r) => [r.low.label, r.high.label]); };

test('a range: the same name but for the word for low and high, in one card', async () => {
  assert.deepEqual(await pairs([key('Lowest key'), key('Highest key')]), [['Lowest key', 'Highest key']]);
  assert.deepEqual(await pairs([key('Top Key'), key('Bottom Key'), key('Top Velocity')]), [['Bottom Key', 'Top Key']]);
  assert.deepEqual(await pairs([key('Key Lo'), key('Fade'), key('Key Hi')]), [['Key Lo', 'Key Hi']]);
  assert.deepEqual(await pairs([key('Z1 Low Key'), key('Z2 Low Key'), key('Z1 High Key'), key('Z2 High Key')]), [['Z1 Low Key', 'Z1 High Key'], ['Z2 Low Key', 'Z2 High Key']]);
});
test('no range: another card, a key in the middle, a split point, a control the definition asks for', async () => {
  assert.deepEqual(await pairs([key('Low Key'), key('High Key', { group: 'Other' })]), []);
  assert.deepEqual(await pairs([key('Low Key'), key('Mid Key'), key('High Key')]), []);
  assert.deepEqual(await pairs([key('Lower Split Point'), key('Upper Split Point')]), []);
  assert.deepEqual(await pairs([key('Low Key', { control: 'knob' }), key('High Key', { control: 'knob' })]), []);
  assert.deepEqual(await pairs([key('Low Key', { keyRange: false }), key('High Key')]), []);
  assert.deepEqual(await pairs([key('Slow Key'), key('Shigh Key')]), []);
});
test('the values must read as notes', async () => {
  const { readsNotes } = await import('../js/devices/generic/keyranges.js');
  assert.equal(readsNotes(key('Low Key')), true);
  assert.equal(readsNotes(key('Low Velocity', { format: undefined })), false);
  assert.equal(readsNotes(key('Low Key', { format: (v) => (v ? note(v) : 'Off') })), true, 'a word at the end is fine');
});
test('the value of a played note: note numbers whatever the unit calls them, or counted from its own lowest key', async () => {
  const { valueForNote } = await import('../js/devices/generic/keyranges.js');
  assert.equal(valueForNote(key('k'), 60), 60);
  assert.equal(valueForNote(key('k', { format: (v) => noteName(v + 12) }), 60), 60, 'a unit that calls note 60 C5');
  assert.equal(valueForNote(key('k', { format: (v) => noteName(v - 12) }), 60), 60);
  assert.equal(valueForNote(key('k', { min: 0, max: 87, format: (v) => noteName(v + 21) }), 60), 39, '88 keys from A0');
  assert.equal(valueForNote(key('k', { min: 36, max: 96 }), 20), 36, 'the nearest key');
  assert.equal(valueForNote(key('k', { format: (v) => (v ? note(v) : 'Off') }), 0), 1);
});

async function page(extra = []) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const params = [key('Lowest key', { key: 'lo', offset: 0 }), key('Level', { key: 'lev', offset: 2, format: undefined }), key('Highest key', { key: 'hi', offset: 1 }), ...extra];
  const sent = [];
  const obj = { key: 'patch', label: 'Patch', size: 8, init: () => Uint8Array.of(36, 96, 100, 0, 0, 0, 0, 0), params, sendParam: (p, v) => { sent.push([p.key, v]); return []; } };
  const g = new Emitter(), shell = new Emitter();
  shell.inputs = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { patch: obj.init() }, slotNames: {}, host: { shell },
    loadedKeys: new Set(['patch']), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }, setSlotName() {},
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const cell = () => root.findAll((e) => e.classList.contains('range') && e.classList.contains('pair'))[0];
  return { g, shell, root, view, sent, cell, button: () => cell().findAll((e) => e.classList.contains('range-keys'))[0], lists: () => cell().findAll((e) => e.tagName === 'SELECT') };
}

test('an editor page: the two ends in one row as lists; a choice stores the same value as before', async () => {
  const p = await page();
  assert.equal(p.lists().length, 2);
  assert.deepEqual(p.lists().map((s) => s.value), ['36', '96']);
  assert.match(p.button().getAttribute('aria-label'), /^Zone: Set the range with two keys/);
  change(p.lists()[0], '40');
  await settle(2);
  assert.deepEqual([...p.g.objectData.patch.slice(0, 3)], [40, 96, 100]);
  p.view.destroy();
});
test('an editor page: two played keys set the range, from the audition keyboard or a MIDI input, in either order', async () => {
  const p = await page();
  p.button().click();
  assert.equal(p.button().getAttribute('aria-pressed'), 'true');
  p.shell.emit('audition', [0x90, 72, 100]);
  p.shell.emit('audition', [0x90, 72, 0]); // a release is no key
  p.shell.inputs.emit('activity', 0, [0xb0, 1, 5]);
  assert.equal(p.button().getAttribute('aria-pressed'), 'true');
  p.shell.inputs.emit('activity', 0, [0x93, 48, 90]);
  await settle(2);
  assert.deepEqual([...p.g.objectData.patch.slice(0, 3)], [48, 72, 100]);
  assert.equal(p.button().getAttribute('aria-pressed'), 'false');
  p.shell.emit('audition', [0x90, 10, 100]);
  assert.equal(p.g.objectData.patch[0], 48, 'it takes no more keys');
  p.view.destroy();
});
test('an editor page: the page is drawn again between the two keys (an answer of the unit): the second key still counts', async () => {
  const p = await page();
  p.button().click();
  p.shell.emit('audition', [0x90, 48, 100]);
  const before = p.button();
  p.g.setObjectData('patch', p.g.objectData.patch);
  await settle(2);
  assert.notEqual(p.button(), before);
  assert.equal(p.button().getAttribute('aria-pressed'), 'true');
  p.shell.emit('audition', [0x90, 60, 100]);
  assert.deepEqual([...p.g.objectData.patch.slice(0, 2)], [48, 60]);
  p.view.destroy();
});
test('an editor page: a second click ends it, and so does leaving the page', async () => {
  const p = await page();
  p.button().click();
  p.button().click();
  p.shell.emit('audition', [0x90, 50, 100]);
  p.button().click();
  p.view.destroy();
  p.shell.emit('audition', [0x90, 50, 100]);
  assert.deepEqual([...p.g.objectData.patch.slice(0, 2)], [36, 96]);
});

test('a step grid whose columns are keys says so', async () => {
  const { patternEditor } = await import('../js/core/ui/stepgrid.js');
  const model = (more) => ({ length: 2, lanes: [{ label: 'Pitch', kind: 'bar', min: 0, max: 9, steps: [{}, {}] }], stepLabel: (i) => 'CD'[i], ...more });
  const opts = { read: () => 3, write() {}, format: (_p, v) => String(v) };
  assert.match(patternEditor({ model: model({ column: 'key' }), ...opts }).textContent, /Click or drag to draw a value for each key\./);
  assert.match(patternEditor({ model: model(), ...opts }).textContent, /Click or drag to draw step values\./);
});
test('an empty place with two ways to start: both buttons, each does its own', async () => {
  const { emptyState } = await import('../js/core/ui/states.js');
  const did = [], el = emptyState({ title: 'No song is open', actions: [{ label: 'Open files...', primary: true, run: () => did.push('open') }, { label: 'New song', icon: 'plus', run: () => did.push('new') }] });
  const buttons = el.findAll((e) => e.tagName === 'BUTTON');
  for (const b of buttons) b.click();
  assert.deepEqual([buttons.map((b) => b.textContent), did], [['Open files...', 'New song'], ['open', 'new']]);
});
