// The K2000's Disk Import page: whatever it would replace in the unit is said first, songs and maps too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, answer, openDialog } from './helpers/fakedom.js';
import { MockK2000 } from '../js/devices/defs/kurzweil-k2000-mock.js';
import { K2Client } from '../js/devices/defs/kurzweil-k2000-client.js';
import { newObjectData } from '../js/devices/defs/kurzweil-k2000-smallobjects.js';

const waitFor = async (pred, ms = 30000) => { for (let t = 0; t < ms && !pred(); t += 10) await new Promise((r) => setTimeout(r, 10)); return pred(); };

test('a velocity map in RAM is not replaced without a question, nor when the unit cannot be read', async () => {
  const restore = installFakeDom();
  try {
    const { addMemorySource, diskImportView } = await import('../js/devices/defs/kurzweil-k2000-diskimport.js');
    const k2 = new MockK2000(), client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 500 }), errors = [];
    const old = newObjectData(104), data = Uint8Array.from(old); data[1] ^= 1;
    k2.put(104, 200, 'Mine', old, true);
    const app = { demo: false, online: () => true, client, transport: k2, memoryNow: null, refreshMemory: async () => {}, error: (e) => errors.push(e) };
    addMemorySource('Maps', { name: 'Maps', size: 0, sampleOffset: 0, audioBytes: 0, osVersion: 0, objects: [{ type: 104, id: 200, name: 'New', data }], warnings: [], source: { read: async () => new Uint8Array(0) } });
    const root = document.createElement('div');
    diskImportView(root, app);
    assert.ok(await waitFor(() => /Replaces 1 object in K2000 RAM: Velocity Map 200 "Mine"/.test(root.textContent)), root.textContent.slice(-600));
    const send = () => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Send to K2000')[0].click();
    send(); assert.ok(await waitFor(() => !!openDialog())); await answer('Cancel');
    assert.equal(k2.get(104, 200).name, 'Mine');
    send(); assert.ok(await waitFor(() => !!openDialog())); await answer('Replace');
    assert.ok(await waitFor(() => k2.get(104, 200).name === 'New' && /1 of 1 sent/.test(root.textContent)));
    assert.deepEqual(errors, []);
    await new Promise((r) => setTimeout(r, 300)); // the page looks at the unit once more after a send
  } finally { restore(); }
});

test('no list, no sending', async () => {
  const restore = installFakeDom();
  try {
    const { addMemorySource, diskImportView } = await import('../js/devices/defs/kurzweil-k2000-diskimport.js');
    const k2 = new MockK2000(), client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 500 }), errors = [];
    client.dirAll = async () => { throw new Error('no answer'); };
    addMemorySource('Songs', { name: 'Songs', size: 0, sampleOffset: 0, audioBytes: 0, osVersion: 0, objects: [{ type: 105, id: 200, name: 'New', data: newObjectData(105) }], warnings: [], source: { read: async () => new Uint8Array(0) } });
    const root = document.createElement('div');
    diskImportView(root, { demo: false, online: () => true, client, transport: k2, memoryNow: null, refreshMemory: async () => {}, error: (e) => errors.push(e) });
    assert.ok(await waitFor(() => errors.length === 1), 'the list of this new type is asked for');
    root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Send to K2000')[0].click();
    assert.ok(await waitFor(() => errors.length === 2));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(k2.get(105, 200), undefined);
  } finally { restore(); }
});
