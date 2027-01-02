// SysEx console: a typed message that an editor without a list of dangerous messages does not know needs a question first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askBeforeSend } from '../js/devices/generic/views/console.js';
import { loadDef } from '../js/devices/registry.js';

const req = [0xf0, 0x41, 0x10, 0x11, 0xf7], other = [0xf0, 0x41, 0x10, 0x7f, 0xf7];
test('requests, templates, identity and short messages go without a question', () => {
  const def = { isRequest: (m) => m[3] === 0x11 };
  assert.equal(askBeforeSend(def, req), false);
  assert.equal(askBeforeSend({}, other, [{ bytes: () => other }]), false);
  assert.equal(askBeforeSend({}, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), false);
  assert.equal(askBeforeSend({}, [0xb0, 1, 2]), false);
});
test('everything else is asked, also when the editor has no way to tell', () => {
  assert.equal(askBeforeSend({ isRequest: () => false }, other), true);
  assert.equal(askBeforeSend({}, other), true);
  assert.equal(askBeforeSend(null, other), true);
  assert.equal(askBeforeSend({ isRequest: () => { throw new Error('x'); } }, other), true);
});
test('an editor with its own list decides itself', async () => {
  assert.equal(askBeforeSend({ neverSend: () => null }, other), false);
  const def = await loadDef('dreadbox-nymphes'); // no list: its dump request goes, an unknown message of its maker asks
  assert.equal(askBeforeSend(def, [0xf0, 0, 0x21, 0x35, 0, 6, 0x7f, 0xf7]), !def.neverSend);
});
