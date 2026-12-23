// A Head Library performance with its own patches (links: a JP performance's Upper and Lower patch):
// sending it to the open device also puts the patches into its parts (generic/sendto.js linkedParts),
// through the patch object's part selector (`target`: upper / lower) or the obj.linkedParts hook.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const named = (obj, name) => { const d = obj.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0))); return d; };
/** Roland DT1 address of a message (F0 41 dev 00 06 12 a1 a2 a3 a4 ...). */
const addr = (m) => Array.from(m.slice(6, 10)).map((x) => x.toString(16).padStart(2, '0')).join(' ');

async function setup(deviceId = 'roland-jp8080') {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const e80 = getDevice('roland-jp8080');
  const perfObj = jp80.objects.find((o) => o.key === 'performance');
  const patchObj = jp80.objects.find((o) => o.key === 'patch');
  const upper = patchFromObject(e80, jp80, patchObj, named(patchObj, 'UP Upper sound'));
  const lowerData = named(patchObj, 'LO Lower sound');
  lowerData[0x29] = 33; // cutoff, to tell them apart
  const lower = patchFromObject(e80, jp80, patchObj, lowerData);
  const perf = patchFromObject(e80, jp80, perfObj, named(perfObj, 'Split Perf'));
  perf.links = [{ role: 'Upper', id: upper.id, name: upper.name, kind: 'patch' }, { role: 'Lower', id: lower.id, name: lower.name, kind: 'patch' }];
  const sub = await lib.createSub('Performances');
  await lib.addPatches(sub, [perf, upper, lower]);
  const row = (await lib.allRows()).find((r) => r.id === perf.id);
  const def = (await import(`../js/devices/defs/${deviceId}.js`)).default;
  const sent = [];
  const errors = [];
  const g = {
    def, entry: getDevice(deviceId), host: { settings: { value: { midi: { bytesPerSecond: 3125 } } }, shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10, channel: 0 }, connected: true,
    client: { send: async (m) => { sent.push(m); return {}; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, emit() {}, nav() {}, error: (e) => errors.push(e), setSlotName() {}, setBusy() {},
  };
  return { lib, sub, row, g, sent, errors, upper, lower, perf, lowerData };
}

test('A performance with its patches: Send to the edit buffer puts each patch into its part', async () => {
  const { lib, row, g, sent, errors } = await setup();
  const { sendToDevice } = await import('../js/devices/generic/sendto.js');
  const job = sendToDevice(g, lib, [row]);
  await settle();
  const dlg = openDialog();
  assert.ok(dlg.textContent.includes('With its patches: Upper "UP Upper sound", Lower "LO Lower sound"'), dlg.textContent.slice(0, 400));
  change(dlg.findAll((e) => e.tagName === 'SELECT')[0], 'buffer');
  await answer('Send');
  await job;
  const addrs = [...new Set(sent.map(addr))];
  assert.ok(addrs.includes('01 00 00 00'), 'the performance');
  assert.ok(addrs.includes('01 00 40 00') && addrs.includes('01 00 42 00'), `both parts' patches: ${addrs.join(', ')}`);
  const lowerMsg = sent.find((m) => addr(m) === '01 00 42 00');
  assert.equal(String.fromCharCode(...lowerMsg.slice(10, 24)), 'LO Lower sound', 'the lower patch went to the lower part');
  assert.ok(g.objectData.performance && g.objectData.patch, 'both in the editor');
  assert.deepEqual(errors, []);
});

test('A performance with its patches: Load into the editor shows the chosen part\'s patch', async () => {
  const { lib, row, g, sent, errors, lowerData } = await setup();
  const { sendToDevice } = await import('../js/devices/generic/sendto.js');
  const patchObj = g.def.objects.find((o) => o.key === 'patch');
  patchObj.target.set('upper');
  const job = sendToDevice(g, lib, [row]);
  await settle();
  const dlg = openDialog();
  change(dlg.findAll((e) => e.tagName === 'SELECT')[0], 'editor');
  const partSel = dlg.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Lower: LO Lower sound'))[0];
  assert.ok(partSel, 'which part the Patch page shows');
  change(partSel, 'Lower');
  await answer('Send');
  await job;
  assert.equal(sent.length, 0, 'nothing sent');
  assert.equal(patchObj.target.value(), 'lower', 'the Patch page edits the lower part');
  assert.equal(g.objectData.patch[0x29], lowerData[0x29]);
  assert.equal(String.fromCharCode(...g.objectData.performance.slice(0, 10)), 'Split Perf');
  patchObj.target.set('upper');
  assert.deepEqual(errors, []);
});

test('A performance with its patches: translated for the JP-8000, and stored with them through obj.linkedParts.store', async () => {
  const { lib, row, g, sent, errors } = await setup('roland-jp8000');
  const { sendToDevice } = await import('../js/devices/generic/sendto.js');
  const perfObj = g.def.objects.find((o) => o.key === 'performance');
  // without the hook: only the performance is stored, and the dialog says so
  const own = perfObj.linkedParts;
  delete perfObj.linkedParts;
  let job = sendToDevice(g, lib, [row]);
  await settle();
  let dlg = openDialog();
  change(dlg.findAll((e) => e.tagName === 'SELECT')[0], 'slots');
  assert.ok(dlg.textContent.includes('Store keeps only the performance'), dlg.textContent.slice(0, 600));
  await answer('Send');
  await job;
  assert.ok(sent.length && sent.every((m) => addr(m).startsWith('03 00 ') && !['03 00 40 00', '03 00 42 00'].includes(addr(m))), `only the performance block: ${[...new Set(sent.map(addr))]}`);
  // with the JP definition's own hook (the user performance's patches at 03 nn 40 00 / 42 00)
  sent.length = 0;
  perfObj.linkedParts = own;
  assert.ok(own?.store, 'the JP definition stores a performance with its patches');
  try {
    job = sendToDevice(g, lib, [row]);
    await settle();
    dlg = openDialog();
    change(dlg.findAll((e) => e.tagName === 'SELECT')[0], 'slots');
    assert.ok(!dlg.textContent.includes('Store keeps only'));
    await answer('Send');
    await job;
    const addrs = sent.map(addr);
    assert.ok(addrs.includes('03 00 40 00') && addrs.includes('03 00 42 00'), addrs.join(', '));
  } finally { perfObj.linkedParts = own; }
  assert.deepEqual(errors, []);
});

test('Store into a slot asks what def.sendQuestion asks first; Cancel sends nothing', async () => {
  for (const say of ['Cancel', 'Store']) {
    const { lib, row, g, sent, errors } = await setup();
    const asked = [];
    g.def = { ...g.def, sendQuestion: (msgs) => { asked.push(msgs.length); return 'It holds a test program. Send it?'; } };
    const { sendToDevice } = await import('../js/devices/generic/sendto.js');
    const job = sendToDevice(g, lib, [row]);
    await settle();
    change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], 'slots');
    await answer('Send');
    await settle();
    assert.match(openDialog().textContent, /test program/);
    assert.equal(sent.length, 0, 'nothing goes before the answer');
    await answer(say);
    await job;
    assert.equal(asked.length, 1);
    assert.equal(sent.length > 0, say === 'Store', say);
    assert.deepEqual(errors, []);
  }
});
