// def.defaultChannel (0-15): the MIDI channel a device opens with until the user chooses one, for a unit whose main part does not listen
// on channel 1 (js/shell/app.js makeHost). A stored choice wins, also channel 1.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

let restore, Shell, Settings, loadDef, getDevice;
const hadLs = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), hadCE = Object.getOwnPropertyDescriptor(globalThis, 'customElements');
const put = (name, had) => (had ? Object.defineProperty(globalThis, name, had) : delete globalThis[name]);
before(async () => {
  restore = installFakeDom();
  const kept = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } } });
  ({ Shell } = await import('../js/shell/app.js')); ({ Settings } = await import('../js/core/settings.js')); ({ loadDef, getDevice } = await import('../js/devices/registry.js'));
});
after(() => { restore(); put('localStorage', hadLs); put('customElements', hadCE); });

function host(entry, def) { // as a fresh page: what counts is what was stored
  const shell = Object.create(Shell.prototype);
  Object.assign(shell, { settings: new Settings(), keyboard: { at: null, setChannel(ch) { this.at = ch; } } });
  return { h: shell.makeHost(entry, def), shell };
}
const entry = { id: 'test-channel', maker: 'Maker', model: 'Test' };

test('without defaultChannel, or without a definition, the channel is 1', () => {
  assert.equal(host(entry, {}).h.device.value.channel, 0);
  assert.equal(host(entry, null).h.device.value.channel, 0);
});

test('defaultChannel is the first channel; a choice of the user wins the next time, also channel 1', () => {
  const def = { defaultChannel: 3 }, first = host(entry, def);
  assert.equal(first.h.device.value.channel, 3);
  first.h.setChannel(0);
  assert.equal(first.shell.keyboard.at, 0);
  assert.equal(host(entry, def).h.device.value.channel, 0);
  host(entry, def).h.setChannel(8);
  assert.equal(host(entry, def).h.device.value.channel, 8);
});

test('the G-70 opens on the channel of Upper 1', async () => {
  const def = await loadDef('roland-g70');
  assert.equal(def.defaultChannel, 3);
  assert.equal(host(getDevice('roland-g70'), def).h.device.value.channel, 3);
});
