// The Branch Library's "Send selected" with every item of an entry selected: the stored bytes as they are, unless the
// definition sets sendItems (js/devices/generic/views/librarian.js), as the Sequential Take 5, Pro 3 and Prophet-5 Rev4
// do: their tuning receivers read the end of a MIDI Tuning Standard dump from the first copy, so each tuning item
// sends its dump twice (docs/devices/seq-take5.md "Alternative tunings"). Messages no item holds still go out.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import take5 from '../js/devices/defs/seq-take5.js';
import pro3 from '../js/devices/defs/seq-pro3.js';
import p5r4 from '../js/devices/defs/seq-prophet5rev4.js';
import { tuningInit, tuningFrame, setTuningName } from '../js/devices/defs/oberheim-ob6-tuning.js';

async function sendAll(def, device, bytes) {
  const { installFakeDom, settle, byText } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { librarianView } = await import('../js/devices/generic/views/librarian.js');
    const { getDevice } = await import('../js/devices/registry.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const entries = [{ id: 1, device, name: 'Tunings', bytes, created: 1, notes: '' }];
    const sent = [];
    const g = {
      entry: getDevice(device), def, ctx: { deviceId: 0, channel: 0, data: {} }, connected: true, cannot: () => null,
      host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
      transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3125 }, send: async (b) => { sent.push(Array.from(b)); return { at: null }; } },
      loadedKeys: new Set(), objectData: {}, slotNames: {},
      error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
    };
    const toastBox = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
    const root = document.createElement('div');
    const view = librarianView(root, g);
    await settle();
    byText(byText(root, 'tr', 'Tunings'), 'button', 'Open').click();
    await settle();
    byText(root, 'button', 'Send selected').click();
    await settle(20);
    view.destroy();
    return sent;
  } finally {
    restore();
  }
}

const tuning = (slot, name) => { const d = tuningInit(); d[0] = slot; setTuningName(d, name); return tuningFrame(d); };

for (const [def, device] of [[take5, 'sequential-take-5'], [pro3, 'sequential-pro-3'], [p5r4, 'sequential-prophet-5-rev4']]) {
  test(`${device}: a whole entry of tunings, each stored once, goes out with each tuning twice`, async () => {
    assert.equal(def.sendItems, true);
    const a = tuning(3, 'Just C'), b = tuning(4, 'Meantone');
    const identity = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
    const sent = await sendAll(def, device, Uint8Array.from([...a, ...b, ...identity]));
    const tunings = sent.filter((m) => m[1] === 0x7e && m[3] === 0x08);
    assert.deepEqual(tunings, [a, a, b, b].map((m) => Array.from(m)));
  });
}
