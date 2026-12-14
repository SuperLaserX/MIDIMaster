// Putting the unit back after the editor played (queue row 56c, views/groove-common.js grooveJob, dumpjob.js
// startTransfer with exclusive: false): a job of the device that goes on when the page changes, shows in the status
// line, ends with a toast; a new Play waits for it (another job: refused); a groove read waits for it too, and an
// afterRead that returns a function runs as such a job. Fake DOM and a fake device; synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function device() {
  const transport = new Emitter();
  const sent = []; // { m, page } in the order handed to the MIDI output
  let page = 'pattern';
  transport.send = (b) => sent.push({ m: Array.from(b), page });
  const g = new Emitter();
  const busy = [];
  Object.assign(g, {
    entry: { id: 'test', model: 'Unit' }, def: null, job: null, destroyed: false, transport, connected: true,
    grooveState: {}, objectData: {}, loadedKeys: new Set(), ctx: { deviceId: 0x10, channel: 0 },
    client: {
      s: {}, hold: null, pending: 0,
      send: async (b) => { sent.push({ m: Array.from(b), page }); },
      sendNow: (b) => sent.push({ m: Array.from(b), page }),
      sendAt: (b) => sent.push({ m: Array.from(b), page }),
    },
    host: { device: { value: {} } },
    setBusy: (n, text) => busy.push(n ? text : null),
    setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); },
    error: (err) => { throw err; },
  });
  return { g, sent, busy, setPage: (p) => { page = p; } };
}

const PATTERN = { ppq: 96, length: 384, tempo: 120, parts: [{ key: 'R', label: 'R', kind: 'drum', channel: 9 }], events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 10 }] };

function grooveDef(calls, { putBackMs = 120 } = {}) {
  return {
    groove: {
      parts: PATTERN.parts,
      patterns: { label: 'Pattern', banks: [['U', 'User']], count: 2, empty: () => structuredClone(PATTERN), read: async () => structuredClone(PATTERN), writable: () => true },
      transport: { tempo: { min: 20, max: 240 }, start: () => [0xfa], stop: () => [0xfc] },
      preview: {
        prepare: async () => { calls.push('prepare'); },
        // four messages, the last ones after the page has changed
        putBack: (_api, played) => async (io) => {
          calls.push(['putBack', played]);
          for (let i = 0; i < 4; i++) { io.send([0xf0, 0x7d, i, 0xf7]); io.progress(i + 1, 4, 'parts'); await io.wait(putBackMs / 4); }
          calls.push('put back');
        },
      },
      putBack: { title: 'Putting the unit back', leave: 'Leaving now stops the put-back.', done: () => 'Unit put back.', hold: 'Being put back: try again.' },
    },
  };
}

function withToasts() {
  const box = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? box : null);
  return box;
}

test('Stop puts the unit back as a job of the device: it goes on when the page changes, with a status line and a toast', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, sent, busy, setPage } = device();
    const calls = [];
    const def = grooveDef(calls);
    const root = document.createElement('div');
    const page = view(root, g, def);
    byText(root, 'button', 'Play').click();
    await settle();
    assert.deepEqual(calls, ['prepare']);
    assert.ok(sent.some((x) => x.m[0] === 0x99 && x.m[1] === 36), 'the editor plays the pattern');
    byText(root, 'button', 'Stop').click();
    await settle(1);
    assert.equal(g.job?.tag, 'groove-putback', 'the put-back is the device\'s job');
    assert.equal(g.job.kind, 'transfer');
    assert.equal(g.job.exclusive, false, 'live edits still go out');
    assert.equal(g.job.leave, 'Leaving now stops the put-back.', 'the shell asks with this text before the device is left');
    assert.equal(g.client.hold, 'Being put back: try again.', 'requests wait for it');
    // another page of the device opens: the pattern page is destroyed as the shell does
    page.destroy();
    setPage('other');
    root.textContent = '';
    const finished = g.job.finished;
    await finished;
    assert.equal(calls.at(-1), 'put back');
    assert.deepEqual(calls[1], ['putBack', { song: false }]);
    const back = sent.filter((x) => x.m[1] === 0x7d);
    assert.equal(back.length, 4, 'every message of the put-back was sent');
    assert.ok(back.some((x) => x.page === 'other'), 'some after the page changed');
    assert.equal(g.job, null);
    assert.equal(g.client.hold, null);
    assert.ok(busy.some((t) => /^Putting the unit back: \d+ %$/.test(t ?? '')), 'its progress in the status line');
    assert.ok(toasts.textContent.includes('Unit put back.'), 'a toast when done');
  } finally { restore(); }
});

test('a new Play waits for the put-back; another job refuses it with a short message', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { groovePreview, grooveJob } = await import('../js/devices/generic/views/groove-common.js');
    const { g } = device();
    const calls = [];
    const def = grooveDef(calls);
    const pv = groovePreview(g, def, () => structuredClone(PATTERN));
    const job = grooveJob(g, def, async (io) => { calls.push('put-back start'); await io.wait(80); calls.push('put-back end'); });
    assert.ok(g.job, 'a put-back runs');
    await pv.local.start();
    assert.deepEqual(calls, ['put-back start', 'put-back end', 'prepare'], 'Play waited for the put-back, then prepared the unit');
    await pv.stop();
    await job;
    // a complete dump (another kind of job): Play says so and does nothing
    calls.length = 0;
    g.job = { kind: 'dump', title: 'Complete dump', tag: null, finished: new Promise(() => {}) };
    await pv.local.start();
    assert.deepEqual(calls, []);
    assert.ok(toasts.textContent.includes('Complete dump is running: play when it is done.'));
    g.job = null;
  } finally { restore(); }
});

test('a groove read waits for a put-back; an afterRead that returns a function runs as one', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { grooveRead } = await import('../js/devices/generic/views/groove-common.js');
    const { g, sent } = device();
    const calls = [];
    const def = grooveDef(calls);
    def.groove.afterRead = () => async (io) => { calls.push('after start'); io.send([0xf0, 0x7d, 9, 0xf7]); await io.wait(60); calls.push('after end'); };
    const first = await grooveRead(g, def, 'U-01', async () => { calls.push('read 1'); return 1; });
    assert.equal(first, 1, 'the read returns at once');
    assert.equal(g.job?.tag, 'groove-putback', 'its put-back goes on in the background');
    await grooveRead(g, def, 'U-02', async () => { calls.push('read 2'); return 2; });
    assert.deepEqual(calls.slice(0, 4), ['read 1', 'after start', 'after end', 'read 2'], 'the second read waited for the first one\'s put-back');
    while (g.job) await g.job.finished;
    assert.equal(sent.filter((x) => x.m[2] === 9).length, 2);
    // an afterRead that returns a Promise is awaited as before
    def.groove.afterRead = async () => { await sleep(10); calls.push('awaited'); };
    await grooveRead(g, def, 'U-03', async () => 3);
    assert.equal(calls.at(-1), 'awaited');
    assert.equal(g.job, null);
  } finally { restore(); }
});

test('a transfer that is not exclusive lets live edits through; io.send takes a timestamp; stopping says so', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { startTransfer } = await import('../js/devices/generic/dumpjob.js');
    const { sendOut } = await import('../js/devices/generic/objects.js');
    const { g, sent } = device();
    const stamped = [];
    g.transport.send = (b, at) => stamped.push([Array.from(b), at]);
    const at = performance.now() + 500;
    const done = startTransfer(g, { title: 'Put back', exclusive: false, hold: false, done: () => null, run: async (io) => { io.send([0xf0, 1, 0xf7], at); await io.wait(20); return 'ok'; } });
    assert.equal(g.client.hold, null, 'hold: false');
    sendOut(g, [0xb0, 7, 100]);
    assert.ok(sent.some((x) => x.m[0] === 0xb0), 'the live edit went out during the transfer');
    assert.equal(await done, 'ok');
    assert.deepEqual(stamped[0], [[0xf0, 1, 0xf7], at], 'sent with its timestamp');
    assert.ok(!toasts.textContent.includes('Put back'), 'done: () => null: no toast');
    const stop = startTransfer(g, { title: 'Put back', exclusive: false, stopped: 'Not fully put back.', run: async (io) => { await io.wait(5000); } });
    setTimeout(() => g.job.stop(), 10);
    assert.equal(await stop, null);
    assert.ok(toasts.textContent.includes('Not fully put back.'));
  } finally { restore(); }
});

test('a read that fails half way still puts the unit back (the unit may have changed)', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { grooveRead } = await import('../js/devices/generic/views/groove-common.js');
    const { g, sent } = device();
    const def = grooveDef([]);
    def.groove.afterRead = () => async (io) => { io.send([0xf0, 0x7d, 7, 0xf7]); };
    await assert.rejects(grooveRead(g, def, 'U-01', async () => { throw new Error('No reply'); }), /No reply/);
    while (g.job) await g.job.finished;
    assert.equal(sent.filter((x) => x.m[2] === 7).length, 1);
  } finally { restore(); }
});

test('a put-back waits for another job of the device (a recording) to end, without spinning', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { grooveJob } = await import('../js/devices/generic/views/groove-common.js');
    const { startCapture } = await import('../js/devices/generic/dumpjob.js');
    const { g } = device();
    const calls = [];
    const cap = startCapture(g, { name: null });
    assert.ok(cap.finished instanceof Promise, 'every job has `finished`');
    setTimeout(() => { calls.push('recording stopped'); g.job.stop(false); }, 30);
    await grooveJob(g, grooveDef([]), async () => { calls.push('put back'); });
    assert.deepEqual(calls, ['recording stopped', 'put back']);
  } finally { restore(); }
});
