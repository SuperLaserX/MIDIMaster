// def.beforeWrite(api, msgs, {dumpAsked}): what a store replaces is read and kept first (js/devices/generic/beforewrite.js), on every path that stores:
// the page's Store and Send, the Head Library's Send dialog, the Branch Library. False or an error: nothing is sent. Without it nothing changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, change, openDialog, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const A = [0xf0, 0x7d, 1, 0xf7], B = [0xf0, 0x7d, 2, 0xf7], ENTRY = { id: 1, device: 'test-synth', name: 'Memory', bytes: Uint8Array.from([...A, ...B]), created: 1, notes: '' };
const library = async () => new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();

async function branch(def, run) {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const lib = await library(), log = [], errors = [], transport = new Emitter();
  const g = Object.assign(new Emitter(), {
    entry: { id: 'test-synth', model: 'Test', title: 'Test synth' }, def, ctx: { deviceId: 0, channel: 0, data: {} }, connected: true, cannot: () => null, transport,
    host: { library: { list: async () => [ENTRY], put: async (e) => { log.push(`saved ${e.name}`); return 2; } }, device: { value: {} }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
    client: { s: { bytesPerSecond: 3125, minGap: 0 }, send: async (b) => { log.push(Array.from(b).join(' ')); if (b[2] === 9) setTimeout(() => transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 5, 0xf7)), 5); return { at: null }; } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, error: (e) => errors.push(e.message), setObjectData() {}, setBusy() {}, nav() {}, job: null, destroyed: false,
  });
  const root = document.createElement('div'), view = librarianView(root, g);
  await settle();
  byText(byText(root, 'tr', ENTRY.name), 'button', 'Open').click();
  await settle();
  try { await run({ log, errors, send: async () => { byText(root, 'button', 'Send selected').click(); await settle(10); } }); } finally { view.destroy(); }
}
const SENT = [A.join(' '), B.join(' ')];

test('Branch Library: without the hook the same bytes in the same order; with it the reading comes first; false or an error sends nothing', async () => {
  await branch({}, async ({ log, errors, send }) => { await send(); assert.deepEqual([log, errors], [SENT, []]); });
  const def = (f) => ({ tidySend: (m) => [m[0], m[1]], beforeWrite: f });
  let log2 = null;
  await branch(def(async (_api, msgs, o) => { log2.push(`read for ${msgs.length} ${o.dumpAsked}`); await settle(2); return true; }), async ({ log, send }) => { log2 = log; await send(); assert.deepEqual(log, ['read for 2 false', ...SENT]); });
  await branch(def(async () => false), async ({ log, errors, send }) => { await send(); assert.deepEqual([log, errors], [[], []]); await send(); assert.deepEqual(log, [], 'and it can be tried again'); });
  await branch(def(async () => { throw new Error('No reply'); }), async ({ log, errors, send }) => { await send(); assert.deepEqual([log, errors], [[], ['No reply']]); });
});

test('Branch Library: "Complete dump first" makes the dump and comes back to the question', async () => {
  const told = [], def = { requests: [{ label: 'All', bytes: () => [0xf0, 0x7d, 9, 0xf7], expect: 1, quiet: 20 }],
    sendQuestion: () => ({ title: 'Write', text: 'This replaces 300 memories.', ok: 'Write', dumpFirst: true }), beforeWrite: async (_a, _m, o) => { told.push(o.dumpAsked); return true; } };
  await branch(def, async ({ log, errors, send }) => {
    await send();
    await answer('Complete dump first');
    for (let i = 0; i < 100 && !openDialog(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(errors, []);
    assert.deepEqual(log, ['240 125 9 247', 'saved Complete dump'], 'the dump only');
    assert.match(openDialog().textContent, /300 memories/);
    await answer('Write');
    await settle(10);
    assert.deepEqual([log.slice(2), told], [SENT, [true]]);
  });
  await branch({ ...def, requests: undefined }, async ({ send }) => { await send(); assert.ok(!/Complete dump first/.test(openDialog().textContent), 'a unit with no complete dump'); await answer('Cancel'); });
});

test('Head Library: a store and a whole send that the unit keeps wait for the hook', async () => {
  const { sendToDevice } = await import('../js/devices/generic/sendto.js');
  const e80 = getDevice('roland-jp8080'), jp = (await import('../js/devices/defs/roland-jp8080.js')).default, o = jp.objects.find((x) => x.key === 'patch');
  const run = async (hook, mode, extra = {}) => {
    const lib = await library(), p = patchFromObject(e80, jp, o, o.init()), names = [], sent = [], errors = [];
    await lib.addPatches(await lib.createSub('S'), [p]);
    const objects = mode === 'buffer' ? jp.objects.map((x) => (x === o ? { ...o, sendAll: { ...o.sendAll, memory: true } } : x)) : jp.objects;
    const def = { ...jp, objects, ...extra, ...(hook ? { beforeWrite: async (_a, m) => { assert.ok(m.length && !sent.length); return hook(); } } : {}) };
    const g = { def, entry: e80, host: { settings: { value: { midi: { bytesPerSecond: 3125 } } }, shell: { mainLibrary: async () => lib } }, loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 16, channel: 0 }, connected: true,
      client: { send: async (m) => { sent.push(Array.from(m).join(' ')); return {}; } }, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, nav() {}, error: (e) => errors.push(e.message), setSlotName: (...a) => names.push(a), setBusy() {} };
    const job = sendToDevice(g, lib, [(await lib.allRows())[0]]);
    await settle();
    change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], mode);
    await answer('Send');
    await settle(4);
    if (openDialog()) { await answer(mode === 'buffer' ? o.sendAll.label : 'Store'); }
    await job;
    return { sent, errors, names };
  };
  for (const extra of [{ tidySend: undefined }, { tidySend: (m) => m }]) {
    const plain = await run(null, 'slots', extra), yes = await run(() => true, 'slots', extra);
    assert.ok(plain.sent.length && plain.names.length === 1);
    assert.deepEqual([yes.sent, yes.names], [plain.sent, plain.names]);
    for (const [hook, errors] of [[() => false, []], [() => { throw new Error('No reply'); }, ['No reply']]]) assert.deepEqual(await run(hook, 'slots', extra), { sent: [], errors, names: [] });
  }
  assert.ok((await run(() => true, 'buffer')).sent.length);
  assert.deepEqual((await run(() => false, 'buffer')).sent, []);
});

test('the page: Store and a Send that the unit keeps wait for the hook; undo and Send to an edit buffer do not ask', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const run = async (hook, button, question = null) => {
    const sent = [], errors = [], calls = [];
    const obj = { key: 'patch', page: 'Patch', label: 'Patch', size: 8, init: () => new Uint8Array(8), params: [{ key: 'a', label: 'Aaa', section: 'a', group: 'A', offset: 0, min: 0, max: 9, send: (v) => [0xb0, 1, v] }],
      sendAll: { label: 'Send to unit', memory: !!question, build: () => [A, B], ...(question ? { question: () => question } : {}) },
      slots: { label: 'Programs', banks: [[0, 'A']], count: 4, writable: () => true, fetch: async () => new Uint8Array(8), store: () => [A, B] } };
    const def = { objects: [obj], ...(hook ? { beforeWrite: async () => { calls.push(sent.length); return hook(); } } : {}) };
    const g = Object.assign(new Emitter(), { def, entry: { id: 'test-synth', model: 'Test' }, ctx: { deviceId: 0, channel: 0, data: {}, settings: {}, names: {} }, connected: true, loadedKeys: new Set(['patch']), loading: new Set(), objectData: { patch: new Uint8Array(8) }, slotNames: {},
      client: { s: {}, pending: 0, send: async (m) => { sent.push(Array.from(m).join(' ')); return { at: null }; } }, transport: new Emitter(), can: () => true, cannot: () => null, setBusy() {}, nav() {}, error: (e) => errors.push(e.message), setSlotName() {}, setObjectData() {},
      host: { settings: { value: {} }, device: { value: {}, update() {} }, library: {}, shell: {} } });
    const root = document.createElement('div'), v = editorView(root, g, { autoFetch: false }, obj);
    await settle(2);
    if (button === 'Store') { const card = root.findAll((e) => e.classList.contains('slots'))[0]; card.findAll((e) => e.tagName === 'TR')[2].click(); card.findAll((e) => e.tagName === 'BUTTON' && e.textContent.startsWith('Store'))[0].click(); } else byText(root, 'button', button).click();
    await settle(4);
    if (openDialog()) await answer(button);
    await settle(6);
    v.destroy();
    return { sent, errors, calls };
  };
  for (const [button, q] of [['Store', null], ['Send to unit', 'The unit keeps it.']]) {
    assert.deepEqual((await run(null, button, q)).sent, SENT, button);
    assert.deepEqual(await run(() => true, button, q), { sent: SENT, errors: [], calls: [0] }, button);
    assert.deepEqual((await run(() => false, button, q)).sent, [], button);
    assert.deepEqual(await run(() => { throw new Error('No reply'); }, button, q), { sent: [], errors: ['No reply'], calls: [0] }, button);
  }
  assert.deepEqual(await run(() => false, 'Send to unit'), { sent: SENT, errors: [], calls: [] }, 'an edit buffer: nothing is replaced');
});
