// Opt-in hooks of the Branch Library and the device tests (queue row 73b, for the TherapSID), each checked with a
// definition that uses it and one that does not:
//   def.rebuildDump(shortMsgs, ctx)  the recorder (generic/dumpjob.js startCapture) also keeps short messages and
//                                    records the SysEx the definition rebuilds from them (a dump that lost its F0)
//   def.sendQuestion(msgs, ctx)      asked, with Cancel, before the Branch Library sends (views/librarian.js)
//   library items with data and no msgs open in the editor with their data (views/librarian.js openInEditor)
//   def.tidySend(msgs, ctx)          the whole list once more before a send (views/librarian.js, sendto.js)
//   def.answer(raw, ctx)             a reply sent at once, past the queue (generic/module.js)
//   obj.readNeedsButton              the device tests skip the object's reads (generic/selftest.js, verified.js)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function recorderG(def) {
  const transport = new Emitter();
  const saved = [];
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test-synth', model: 'Test' }, def, ctx: {}, job: null, destroyed: false, transport,
    client: { s: { minGap: 0 }, send: async () => {} },
    host: { device: { value: {} }, library: { put: async (e) => { saved.push(e); return saved.length; } } },
    setBusy() {}, error: (e) => { throw e; },
  });
  return { g, transport, saved };
}

// a toy "dump" sent as short messages: CC 100 = 1 starts it, then n CCs; the rebuilt SysEx is F0 7D <values> F7
const toyRebuild = (shorts) => {
  const at = shorts.findIndex((m) => m[1] === 100 && m[2] === 1);
  if (at < 0 || shorts.length < at + 4) return null;
  return { msgs: [Uint8Array.from([0xf0, 0x7d, ...shorts.slice(at + 1, at + 4).map((m) => m[2]), 0xf7])], note: 'Rebuilt (test).' };
};

test('recorder: def.rebuildDump turns short messages into the SysEx it records', async () => {
  const { startCapture } = await import('../js/devices/generic/dumpjob.js');
  const seen = [];
  const { g, transport, saved } = recorderG({ rebuildDump: (s, ctx) => { seen.push([s.length, ctx]); return toyRebuild(s); } });
  startCapture(g, { name: 'Complete dump', quiet: 30, expect: 1 });
  for (const m of [[0xb0, 10, 0], [0xb0, 100, 1], [0xb0, 5, 6], [0xb0, 7, 8], [0xb0, 9, 10]]) transport.emit('midi', Uint8Array.from(m));
  await g.job.finished;
  assert.equal(saved.length, 1, 'recorded once the short messages paused');
  assert.deepEqual(Array.from(saved[0].bytes), [0xf0, 0x7d, 6, 8, 10, 0xf7]);
  assert.match(saved[0].notes, /Rebuilt \(test\)\./);
  assert.equal(seen[0][0], 5, 'every short message since the start');
  assert.equal(seen[0][1], g.ctx);
  assert.equal(transport._handlers.get('midi')?.size ?? 0, 0, 'stops listening');

  // a dump that comes whole is recorded as before; short messages that hold none are not
  const b = recorderG({ rebuildDump: toyRebuild });
  const bJob = startCapture(b.g, { quiet: 30, expect: 1 });
  b.transport.emit('midi', Uint8Array.of(0xb0, 1, 2));
  b.transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 1, 0xf7));
  await bJob.finished;
  assert.deepEqual(Array.from(b.saved[0].bytes), [0xf0, 0x7d, 1, 0xf7]);

  // Stop and save: what is pending is rebuilt first
  const c = recorderG({ rebuildDump: toyRebuild });
  startCapture(c.g, { quiet: 5000 });
  for (const m of [[0xb0, 100, 1], [0xb0, 1, 1], [0xb0, 2, 2], [0xb0, 3, 3]]) c.transport.emit('midi', Uint8Array.from(m));
  const job = c.g.job;
  job.stop(true);
  await job.finished;
  assert.deepEqual(Array.from(c.saved[0].bytes), [0xf0, 0x7d, 1, 2, 3, 0xf7]);
});

test('recorder: without def.rebuildDump short messages are not listened to', async () => {
  const { startCapture } = await import('../js/devices/generic/dumpjob.js');
  const { g, transport, saved } = recorderG({});
  const job = startCapture(g, { quiet: 20 });
  assert.equal(transport._handlers.get('midi')?.size ?? 0, 0);
  transport.emit('midi', Uint8Array.of(0xb0, 100, 1));
  transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 1, 0xf7));
  await job.finished;
  assert.deepEqual(Array.from(saved[0].bytes), [0xf0, 0x7d, 1, 0xf7]);
});

// ------------------------------------------------------------ the Branch Library page
async function libraryPage(def, entries, run) {
  const { installFakeDom, settle, byText, answer, openDialog } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { librarianView } = await import('../js/devices/generic/views/librarian.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const sent = [];
    const opened = [];
    const g = {
      entry: { id: 'test-synth', model: 'Test', title: 'Test synth' }, def, ctx: { deviceId: 0, channel: 0, data: {} }, connected: true, cannot: () => null,
      host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
      transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3125 }, send: async (b) => { sent.push(Array.from(b)); return { at: null }; } },
      loadedKeys: new Set(), objectData: {}, slotNames: {},
      error: (e) => { throw e; }, setObjectData(key, data) { opened.push([key, Array.from(data)]); }, nav: (key) => opened.push(['nav', key]), job: null, on: () => () => {},
    };
    const toastBox = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
    const root = document.createElement('div');
    const view = librarianView(root, g);
    await settle();
    byText(byText(root, 'tr', entries[0].name), 'button', 'Open').click();
    await settle();
    try { await run({ root, sent, opened, settle, byText, answer, openDialog, toastBox }); } finally { view.destroy(); }
  } finally {
    restore();
  }
}

const DUMP = [0xf0, 0x7d, 1, 2, 0xf7];
const entry = { id: 1, device: 'test-synth', name: 'Memory', bytes: Uint8Array.from(DUMP), created: 1, notes: '' };

test('Branch Library: def.sendQuestion is asked before a send (Cancel sends nothing); without it the send goes at once', async () => {
  const asked = [];
  const def = { sendQuestion: (msgs, ctx) => { asked.push([msgs.map((m) => Array.from(m)), ctx.channel]); return { title: 'Receive mode', text: 'Hold UP at power-on.', more: 'Details.' }; } };
  await libraryPage(def, [entry], async ({ root, sent, settle, byText, answer, openDialog }) => {
    byText(root, 'button', 'Send selected').click();
    await settle();
    const dlg = openDialog();
    assert.ok(dlg, 'a question');
    assert.match(dlg.textContent, /Hold UP at power-on\./);
    assert.match(dlg.textContent, /Details\./);
    assert.deepEqual(asked, [[[DUMP], 0]]);
    await answer('Cancel');
    assert.deepEqual(sent, [], 'Cancel: nothing sent');
    byText(root, 'button', 'Send selected').click();
    await answer('Send');
    await settle(10);
    assert.deepEqual(sent, [DUMP]);
  });
  // a question of null: no dialog
  await libraryPage({ sendQuestion: () => null }, [entry], async ({ root, sent, settle, byText, openDialog }) => {
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.equal(openDialog(), null);
    assert.deepEqual(sent, [DUMP]);
  });
  await libraryPage({}, [entry], async ({ root, sent, settle, byText, openDialog }) => {
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.equal(openDialog(), null);
    assert.deepEqual(sent, [DUMP]);
  });
});

test('Branch Library: an item with data and no messages opens in the editor with its data', async () => {
  const def = {
    objects: [{ key: 'preset', label: 'Preset', page: 'Preset', size: 2 }, { key: 'bank', label: 'Bank', page: 'Bank', size: 2 }],
    libraryItems: (msgs) => [
      { key: 'p1', label: 'Preset 1', name: '', object: 'preset', data: Uint8Array.of(1, 2), msgs: [] },
      { key: 'b', label: 'Whole bank', name: '', object: 'bank', data: Uint8Array.of(9, 9), msgs: [msgs[0]] }, // no fromSyx: no button, as before
    ],
  };
  await libraryPage(def, [entry], async ({ root, opened, settle, byText, toastBox, sent }) => {
    const rows = root.findAll((e) => e.tagName === 'TR' && /Preset 1|Whole bank/.test(e.textContent));
    assert.equal(rows.length, 2);
    assert.ok(byText(rows[0], 'button', 'Open in editor'), 'the preset item');
    assert.equal(byText(rows[1], 'button', 'Open in editor'), null, 'an item with messages and no fromSyx');
    byText(rows[0], 'button', 'Open in editor').click();
    await settle();
    assert.deepEqual(opened, [['preset', [1, 2]], ['nav', 'preset']]);
    // the preset alone selected: it has no message of its own, so nothing goes and the toast says why
    byText(root, 'button', 'Select none').click();
    await settle();
    root.findAll((e) => e.tagName === 'TR' && /Preset 1/.test(e.textContent))[0].click();
    await settle();
    byText(root, 'button', 'Send selected').click();
    await settle();
    assert.deepEqual(sent, []);
    assert.match(toastBox.textContent, /no message of their own/);
  });
});

test('Branch Library: def.tidySend has the last word on the list that goes out', async () => {
  const two = { ...entry, bytes: Uint8Array.from([...DUMP, ...DUMP]) };
  const END = [0xf0, 0x7d, 9, 0xf7];
  await libraryPage({ tidySend: (msgs, ctx) => [...msgs, [...END.slice(0, 2), 9 + ctx.channel, 0xf7]] }, [two], async ({ root, sent, settle, byText }) => {
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.deepEqual(sent, [DUMP, DUMP, END]);
  });
  await libraryPage({ tidySend: () => [] }, [two], async ({ root, sent, settle, byText, toastBox }) => {
    byText(root, 'button', 'Send selected').click();
    await settle(10);
    assert.deepEqual(sent, []); assert.match(toastBox.textContent, /Nothing left to send/);
  });
});

test('def.answer: what the unit waits for goes out at once, nothing for other messages, nothing after the page closed', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const sent = [];
  const transport = Object.assign(new Emitter(), { input: { name: 'in' }, output: { name: 'out' }, send: (b) => sent.push(Array.from(b)) });
  const host = {
    demo: false, transport, useTransport() {}, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 3125 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'test', model: 'Test' }, { objects: [], answer: (raw) => (raw[2] === 1 ? [0xf0, 0x7d, 2, 0xf7] : null) });
  transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 1, 0xf7)); transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 5, 0xf7));
  assert.deepEqual(sent, [[0xf0, 0x7d, 2, 0xf7]]);
  g.destroy();
  transport.emit('sysex', Uint8Array.of(0xf0, 0x7d, 1, 0xf7)); assert.equal(sent.length, 1);
});

// ------------------------------------------------------------ the device tests
test('device tests: obj.readNeedsButton skips the object\'s reads, listed and reported; the report is one to check', async () => {
  const { planTests, runSelfTests, reportText } = await import('../js/devices/generic/selftest.js');
  const { confirmation } = await import('../js/devices/verified.js');
  const plain = { key: 'settings', label: 'Settings', size: 2, init: () => Uint8Array.of(0, 0), params: [{ key: 'a', label: 'A', offset: 0, min: 0, max: 9 }], fetch: async () => Uint8Array.of(1, 2) };
  const panel = { key: 'memory', label: 'Memory', size: 2, init: () => Uint8Array.of(0, 0), params: [{ key: 'b', label: 'B', offset: 0, min: 0, max: 9 }], sendParam: () => [[0xb0, 1, 1]],
    readNeedsButton: 'a power-on with UP held', fetch: async () => { throw new Error('must not be read'); } };
  const g = {
    def: { objects: [plain, panel] }, entry: { id: 'test-synth', title: 'Test synth', model: 'Test' }, ctx: {}, channel: 0, deviceId: 0,
    can: () => true, transport: { input: { name: 'in' }, output: { name: 'out' }, on: () => () => {} },
    client: { s: { minGap: 0 }, identity: async () => { throw new Error('no reply'); }, drain: async () => {} },
    objectData: {}, setObjectData(k, d) { this.objectData[k] = d; },
  };
  const plan = planTests(g);
  assert.deepEqual(plan.filter((t) => t.button).map((t) => t.key), ['read:memory', 'readback:memory', 'edit:memory']);
  assert.ok(plan.filter((t) => /settings/.test(t.key)).every((t) => !t.button));
  let askedFor = [];
  const r = await runSelfTests(g, { writes: true, confirm: async (t) => { askedFor.push(t.key); return true; } });
  const by = (k) => r.results.find((x) => x.key === k);
  for (const k of ['read:memory', 'readback:memory', 'edit:memory']) {
    assert.equal(by(k).status, 'skip', k);
    assert.equal(by(k).button, 'a power-on with UP held');
    assert.match(by(k).detail, /needs a button on the unit \(a power-on with UP held\)/);
  }
  assert.ok(!askedFor.includes('edit:memory'), 'a skipped write test is not asked');
  assert.equal(by('read:settings').status, 'pass');
  assert.match(reportText(r), /\[SKIP\] Read the Memory: skipped: needs a button/);
  const c = confirmation(r);
  assert.equal(c.result, 'check');
  assert.ok(c.reasons.some((x) => /3 tests skipped: a button on the unit is needed/.test(x)), c.reasons.join('; '));
  // without the hook: nothing changes
  askedFor = [];
  const g2 = { ...g, def: { objects: [plain] } };
  const r2 = await runSelfTests(g2, { writes: false });
  assert.ok(r2.results.every((x) => !x.button));
  assert.equal(confirmation(r2).reasons.some((x) => /button/.test(x)), false);
});
