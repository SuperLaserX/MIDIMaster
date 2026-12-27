// The buttons over a tuning table (views/editor.js keyTools): paste as one step, a block at a cell, what was rounded or cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');
const N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const obj = {
  key: 'scale', label: 'Scale', size: 12, init: () => new Uint8Array(12).fill(64),
  params: N.map((label, i) => ({ key: `k${i}`, group: 'User Scale', label, offset: i, min: 0, max: 127, format: (v) => `${v > 64 ? '+' : ''}${v - 64}` })),
};
function show() {
  const g = Object.assign(new Emitter(), {
    host: { shell: { ux: {} } }, def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { scale: obj.init() }, slotNames: {}, loadedKeys: new Set(['scale']), loading: new Set(), setBusy() {},
    error: (e) => { throw e; }, connected: false, client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.emit('object', key); }, setSlotName() {},
  });
  const el = document.createElement('div');
  editorView(el, g, { autoFetch: false }, obj);
  const button = (label) => el.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === label)[0];
  return { g, el, button, values: () => [...g.objectData.scale].map((v) => v - 64), note: () => el.findAll((e) => e.classList?.contains('key-note'))[0]?.textContent };
}
function clipboard(t, value) {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), kept = { text: value };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { platform: '', clipboard: { readText: async () => kept.text, writeText: async (x) => { kept.text = x; } } } });
  t.after(() => { if (was) Object.defineProperty(globalThis, 'navigator', was); else delete globalThis.navigator; });
  return kept;
}

test('Paste table sets all values as one step and says what was rounded and cut', async (t) => {
  const clip = clipboard(t, `\t${N.join('\t')}\nx\t0\t-3.4\t5\t90\t0\t0\t0\t0\t0\t0\t0\t12`), v = show();
  await settle();
  v.button('Paste table').onclick?.() ?? v.button('Paste table').dispatchEvent(new Event('click'));
  await settle(); await settle();
  assert.deepEqual(v.values(), [0, -3, 5, 63, 0, 0, 0, 0, 0, 0, 0, 12]);
  assert.equal(v.note(), '12 values set. 1 rounded to the nearest step. 1 cut to the limit: D#. This unit has steps of 1 cent, from -64 to +63.');
  v.button('Copy table').dispatchEvent(new Event('click'));
  await settle();
  assert.match(clip.text, /\t0\t-3\t5\t63\t0/);
  v.button('Undo').dispatchEvent(new Event('click'));
  await settle();
  assert.deepEqual(v.values(), Array(12).fill(0), 'one step of undo');
});

test('a block pasted in a cell goes on from there; one value is left to the box', async () => {
  const v = show();
  await settle();
  const box = v.el.findAll((e) => e.tagName === 'INPUT' && e.attributes['aria-label']?.endsWith(', D'))[0], table = v.el.findAll((e) => e.classList?.contains('key-tools'))[0].parentNode;
  let stopped = 0;
  const paste = (text) => { const ev = Object.assign(new Event('paste'), { clipboardData: { getData: () => text } }); Object.defineProperty(ev, 'target', { value: box }); ev.preventDefault = () => { stopped++; }; table.dispatchEvent(ev); };
  paste('7');
  assert.equal(stopped, 0);
  paste('7\t8\t9');
  await settle();
  assert.equal(stopped, 1);
  assert.deepEqual(v.values(), [0, 0, 7, 8, 9, 0, 0, 0, 0, 0, 0, 0]);
});
