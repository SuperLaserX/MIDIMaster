// Kawai SX-240: the Upper and Lower pages drawn by the editor view (js/devices/generic/views/editor.js) in a fake DOM:
// the cards in the panel's order, the name box, the line that says what needs the replacement OS, and an edit going out
// as the controller on the page's channel.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');
const { default: def } = await import('../js/devices/defs/kawai-sx240.js');

function makeG(obj, sent) {
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { id: 'kawai-sx240', model: 'SX-240' }, ctx: { deviceId: 0, channel: 4, names: {} }, objectData: { [obj.key]: obj.init() }, slotNames: {},
    loadedKeys: new Set([obj.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: true, link: null, can: () => true,
    client: { on() {}, off() {}, pending: 0, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.loadedKeys.add(key); this.emit('object', key); },
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', key); },
  });
  return g;
}
const cards = (root) => root.findAll((e) => e.classList?.contains('card')).map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent).filter(Boolean);

for (const [i, page, channel] of [[0, 'Upper', 4], [1, 'Lower', 5]]) test(`SX-240 ${page} page: cards, name box, the replacement OS line, an edit as a controller on channel ${channel + 1}`, async () => {
  const obj = def.objects[i], sent = [], g = makeG(obj, sent), root = document.createElement('div');
  editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const got = cards(root), want = obj.layout.map((l) => l.group);
  assert.deepEqual(got.filter((c) => want.includes(c)), want, 'every group has its card, in the order of the layout');
  assert.match(root.textContent, /replacement OS/); assert.ok(root.textContent.includes('CUTOFF') && root.textContent.includes('F-ATAK') && root.textContent.includes('MONO / POLY'));
  const inCards = root.findAll((e) => e.classList?.contains('card')).map((c) => c.textContent).join(' ');
  assert.equal(inCards.includes('GLISSANDO'), page === 'Upper'); assert.equal(inCards.includes('OCTAVE UP'), page === 'Lower'); assert.equal(inCards.includes('Lower patch'), page === 'Upper');
  const name = root.findAll((e) => e.tagName === 'INPUT' && e.classList?.contains('name-input'))[0];
  assert.ok(name, 'a name box'); assert.equal(name.value, 'INIT');
  // the FEET list: 4 FEET goes out as controller 20 = 127 on this page's channel
  const feet = root.findAll((e) => e.tagName === 'SELECT').find((x) => x.findAll((e) => e.tagName === 'OPTION').some((o) => o.textContent === '16 FEET'));
  assert.ok(feet, 'FEET is a list'); assert.deepEqual(feet.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent), ['16 FEET', '8 FEET', '4 FEET']);
  change(feet, '2'); await settle(1);
  assert.deepEqual(sent.at(-1), [0xb0 | channel, 20, 127]); assert.equal(g.objectData[obj.key][0x3c] & 0x0e, 0x02);
  // the buttons of the page
  const buttons = root.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent);
  assert.ok(buttons.some((b) => b.includes(obj.sendAll.label)), buttons.join(' | '));
});
