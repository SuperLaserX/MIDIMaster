// Complete dumps (js/devices/generic/fulldump.js): steps end when their replies are in, and the result
// is kept as one Branch Library entry per bank of sounds plus one for the rest.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fullDumpSteps, dumpEntries, requestAndRecord, optionalGroups, estimateSeconds } from '../js/devices/generic/fulldump.js';
import { Emitter } from '../js/core/emitter.js';

test('complete dump: each bank of sounds is an entry of its own, settings and templates together', async () => {
  const DEF = (await import('../js/devices/defs/access-virus-ti2.js')).default;
  const sim = DEF.simulate();
  const ctx = { deviceId: 0x10 };
  const steps = fullDumpSteps(DEF);
  assert.equal(optionalGroups(steps)[0].steps.length, 26, 'the ROM banks are one optional group');
  assert.ok(estimateSeconds(steps) > 3600, 'the TI sends one dump a second: over an hour with ROM');
  const results = steps.map((step) => {
    const got = (sim.handle(Uint8Array.from(step.bytes(ctx))) || []).map((m) => Uint8Array.from(m));
    return { label: step.label, count: got.length, messages: got, step };
  });
  const keys = new Set(DEF.objects.filter((o) => o.toCommon).map((o) => o.key));
  const entries = dumpEntries(results, (msgs) => DEF.libraryItems(msgs, ctx).some((it) => keys.has(it.object)));
  const labels = entries.map((e) => e.label);
  for (const l of ['Single edit buffer', 'RAM A singles', 'RAM D singles', 'RAM multis', 'ROM A singles', 'ROM Z singles']) assert.ok(labels.includes(l), l);
  const rest = entries[entries.length - 1];
  assert.equal(rest.label, 'Settings and other data');
  assert.equal(rest.messages.length, 32 * 32, 'every remote template record, in one entry');
  assert.deepEqual(rest.merged, ['the 32 remote templates (one request per record)']);
});

test('complete dump: a step with `expect` ends when its replies are in', async () => {
  const transport = new Emitter();
  const sent = [];
  const client = { send: async (b) => { sent.push(b); setTimeout(() => { transport.emit('sysex', Uint8Array.of(0xf0, 1, 0xf7)); transport.emit('sysex', Uint8Array.of(0xf0, 2, 0xf7)); }, 5); } };
  const t0 = performance.now();
  const got = await requestAndRecord({ transport, client, ctx: {} }, { bytes: () => [0xf0, 9, 0xf7], expect: 2, quiet: 5000, timeout: 5000 });
  assert.equal(got.length, 2);
  assert.ok(performance.now() - t0 < 1000, 'no quiet wait after the last expected reply');
});

test('complete dump job: runs without its page, keeps going, saves each bank as an entry and says so', async () => {
  const { startCompleteDump, startCapture } = await import('../js/devices/generic/dumpjob.js');
  const transport = new Emitter();
  const saved = [];
  const events = [];
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test-synth', model: 'Test' }, def: null, ctx: {}, job: null, destroyed: false, transport,
    client: { s: { minGap: 0 }, send: async (b) => { setTimeout(() => { for (let i = 0; i < b[1]; i++) transport.emit('sysex', Uint8Array.of(0xf0, 0x40 + i, 0xf7)); }, 2); } },
    host: { device: { value: {} }, library: { put: async (e) => { saved.push(e); return saved.length; } } },
    setBusy: (n, t) => events.push(['busy', n, t]), error: (e) => { throw e; },
  });
  g.on('job', (j) => events.push(['job', j ? j.step?.label : null]));
  let libraryEvents = 0;
  g.on('library', () => { libraryEvents++; });
  const steps = [
    { label: 'Bank A', bytes: () => [0xf0, 3, 0xf7], expect: 3, timeout: 1000, seconds: 3, separate: true },
    { label: 'Bank B', bytes: () => [0xf0, 2, 0xf7], expect: 2, timeout: 1000, seconds: 2, separate: true },
    { label: 'Settings', bytes: () => [0xf0, 1, 0xf7], expect: 1, timeout: 1000, seconds: 1, separate: false },
  ];
  const done = startCompleteDump(g, steps);
  assert.ok(g.job, 'the job is on the device, not on a page');
  assert.throws(() => startCompleteDump(g, steps), /still running/, 'one job at a time');
  await done;
  assert.equal(g.job, null);
  // the bank's name only: the device is the entry's own, the date in its created time and notes
  assert.deepEqual(saved.map((e) => e.name), ['Bank A', 'Bank B', 'Settings and other data']);
  assert.ok(saved.every((e) => e.device === 'test-synth' && /^Test complete dump, /.test(e.notes)));
  assert.equal(saved[0].bytes.length, 9);
  assert.equal(libraryEvents, 1);
  assert.ok(events.some(([k, l]) => k === 'job' && l === 'Bank B'), 'progress reaches the page when it is open');
  assert.deepEqual(events.filter(([k]) => k === 'busy').at(-1), ['busy', 0, undefined], 'the busy line goes away at the end');

  // a recording stopped by leaving the device keeps what arrived
  saved.length = 0;
  startCapture(g, { quiet: 5000 });
  transport.emit('sysex', Uint8Array.of(0xf0, 0x41, 0xf7));
  g.destroyed = true;
  g.emit('destroyed');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'Recorded dump');
  assert.equal(g.job, null);
});

test('complete dump entries: the bank only ("ROM M singles" -> "ROM M")', async () => {
  const { entryName } = await import('../js/devices/generic/dumpjob.js');
  assert.equal(entryName('ROM M singles'), 'ROM M');
  assert.equal(entryName('RAM 1+2 singles'), 'RAM 1+2');
  assert.equal(entryName('RAM multis'), 'RAM multis');
  assert.equal(entryName('All user patches'), 'All user patches');
  assert.equal(entryName('Settings and other data'), 'Settings and other data');
});

test('complete dump: a step counts only its own replies (a stray dump does not shift the steps after it)', async () => {
  const DEF = (await import('../js/devices/defs/access-virus-ti2.js')).default;
  const sim = DEF.simulate();
  const ctx = { deviceId: 0x10 };
  const steps = fullDumpSteps(DEF);
  const ramA = steps.find((s) => s.label === 'RAM A singles');
  const multis = steps.find((s) => s.label === 'RAM multis');
  const transport = new Emitter();
  // RAM A's answer, with the multis of another request arriving in the middle
  const strays = (sim.handle(Uint8Array.from(multis.bytes(ctx))) || []).slice(0, 5);
  const client = { send: async (b) => { const out = sim.handle(Uint8Array.from(b)) || []; setTimeout(() => { out.forEach((m, i) => { transport.emit('sysex', Uint8Array.from(m)); if (i === 10) strays.forEach((x) => transport.emit('sysex', Uint8Array.from(x))); }); }, 1); } };
  const got = await requestAndRecord({ transport, client, ctx }, ramA);
  assert.equal(got.length, 128);
  assert.ok(got.every((m) => m[6] === 0x10 && m[7] === 1), 'only RAM A singles');
  const { DeviceClient } = await import('../js/core/midi/device-client.js');
  const c = new DeviceClient(new Emitter(), { minGap: 0 });
  c.hold = 'A complete dump is running';
  await assert.rejects(c.request(Uint8Array.of(0xf0, 0xf7), { match: () => true }), /complete dump is running/, 'other pages wait');
});

test('complete dump: step.record keeps the step\'s own messages first (a bank select before the bank)', async () => {
  const transport = new Emitter();
  const client = { send: async () => { setTimeout(() => transport.emit('sysex', Uint8Array.of(0xf0, 0x10, 0x01, 0xf7)), 2); } };
  const step = { bytes: () => [[0xf0, 0x10, 0x0a, 0x03, 0xf7], [0xf0, 0x10, 0x04, 0xf7]], expect: 1, timeout: 1000, record: (m) => m[2] === 0x0a };
  const got = await requestAndRecord({ transport, client, ctx: {} }, step);
  assert.deepEqual(got.map((m) => Array.from(m)), [[0xf0, 0x10, 0x0a, 0x03, 0xf7], [0xf0, 0x10, 0x01, 0xf7]]);
});

test('complete dump: a bank fetched one sound per request is one entry (step.entry), a whole-bank step its own', async () => {
  const { entryName } = await import('../js/devices/generic/dumpjob.js');
  const byOne = (def) => fullDumpSteps(def).map((step, i) => ({ label: step.label, count: 1, messages: [Uint8Array.of(0xf0, i & 0x7f, 0xf7)], step }));
  // the EX5 asks for every voice and performance on its own (the user, 2026-12-02: one sub-library per voice in the
  // Head Library): the Branch Library keeps one entry per bank
  const ex5 = dumpEntries(byOne((await import('../js/devices/defs/yamaha-ex5.js')).default), () => true);
  assert.deepEqual(ex5.map((e) => entryName(e.label)), ['Performances', 'Internal 1', 'Internal 2', 'User VL voices', 'Preset 1', 'Preset 2', 'Edit buffers']);
  const int1 = ex5.find((e) => entryName(e.label) === 'Internal 1');
  assert.equal(int1.messages.length, 128, 'the 128 voices of Internal 1 in one entry');
  assert.equal(int1.merged[0], 'Internal 1 voice 1');
  const xl = dumpEntries(byOne((await import('../js/devices/defs/korg-microkorg-xl.js')).default), () => true);
  assert.equal(xl.find((e) => e.label === 'Programs')?.messages.length, 128);
  const mk2 = dumpEntries(byOne((await import('../js/devices/defs/korg-microkorg-2.js')).default), () => true);
  assert.deepEqual(mk2.filter((e) => /programs$/.test(e.label)).map((e) => [e.label, e.messages.length]),
    [['CLASSIC programs', 64], ['MODERN programs', 64], ['FUTURE programs', 64], ['USER programs', 64]]);
  // steps that each fetch a whole bank (the Virus ROM banks, one group in the start dialog) stay one entry each
  const banks = dumpEntries(['ROM A singles', 'ROM B singles'].map((label) => ({ label, count: 2, messages: [Uint8Array.of(0xf0, 1, 0xf7), Uint8Array.of(0xf0, 2, 0xf7)], step: { label, group: 'ROM banks' } })), () => true);
  assert.deepEqual(banks.map((e) => e.label), ['ROM A singles', 'ROM B singles']);
});

test('complete dump: entries saved one per sound before step.entry go to the Head Library one sub-library per bank', async () => {
  const { bankNamer } = await import('../js/devices/generic/views/mainlib-panel.js');
  const bankOf = bankNamer((await import('../js/devices/defs/yamaha-ex5.js')).default);
  assert.equal(bankOf('Internal 1 voice 5'), 'Internal 1');
  assert.equal(bankOf('Preset 2 voice 128'), 'Preset 2');
  assert.equal(bankOf('VL257'), 'User VL voices');
  assert.equal(bankOf('Performance 12'), 'Performances');
  assert.equal(bankOf('Internal 1'), 'Internal 1', 'an entry saved per bank stays itself');
  assert.equal(bankOf('My own dump'), 'My own dump');
});

test('keepScroll: a list drawn again keeps its scroll areas and the page where they were', async () => {
  const { keepScroll } = await import('../js/core/ui/dom.js');
  const page = { scrollTop: 300 };
  let areas = [{ scrollTop: 0 }, { scrollTop: 1200 }];
  const box = { querySelectorAll: () => areas, closest: () => page };
  keepScroll(box, () => { areas = [{ scrollTop: 0 }, { scrollTop: 0 }]; page.scrollTop = 0; });
  assert.deepEqual(areas.map((a) => a.scrollTop), [0, 1200]);
  assert.equal(page.scrollTop, 300);
  keepScroll({}, () => {}); // an element without querySelectorAll (the fake DOM) is left alone
});

// A device that takes time to send and drops a request that comes while it is sending (the TG33, checked on the
// unit 2026-12-07): `replies(bytes)` -> [{msg, ms}] (each reply and how long it takes to arrive whole).
function busyDevice(replies) {
  const transport = new Emitter();
  const log = [];
  let busyUntil = 0;
  const take = (b) => {
    const now = performance.now();
    if (now < busyUntil) { log.push(['dropped', b[1]]); return; }
    log.push(['taken', b[1]]);
    let t = 0;
    for (const { msg, ms } of replies(b)) { t += ms; setTimeout(() => transport.emit('sysex', Uint8Array.from(msg)), t); }
    busyUntil = now + t;
  };
  const client = {
    send: async (b) => take(b),
    sendAt: (b, at) => { log.push(['at', Math.round(at - performance.now())]); setTimeout(() => take(b), Math.max(0, at - performance.now())); },
  };
  return { transport, client, log };
}

test('complete dump: a reply after its step gave up is kept with that step, and the next request goes again', async () => {
  const { runFullDump } = await import('../js/devices/generic/fulldump.js');
  // request 1: a bank that takes 120 ms to arrive; requests 2 and 3: quick
  const dev = busyDevice((b) => [{ msg: [0xf0, 0x40 + b[1], 0xf7], ms: b[1] === 1 ? 120 : 5 }]);
  const step = (n, extra = {}) => ({ label: `Step ${n}`, bytes: () => [0xf0, n, 0xf7], expect: 1, timeout: 60, accept: (r) => r[1] === 0x40 + n, ...extra });
  const run = await runFullDump({ transport: dev.transport, client: dev.client, ctx: {} }, [step(1), step(2), step(3)]);
  assert.deepEqual(run.results.map((r) => [r.label, r.count]), [['Step 1', 1], ['Step 2', 1], ['Step 3', 1]], 'every step has its own reply');
  assert.equal(run.results[0].messages[0][1], 0x41, 'the bank is kept with its own step');
  assert.equal(run.results[0].late, 1);
  assert.deepEqual(dev.log.filter(([k]) => k !== 'at').map(([k, n]) => `${k} ${n}`), ['taken 1', 'dropped 2', 'taken 2', 'taken 3'], 'request 2 came while the bank was arriving: sent again');
});

test('complete dump: step.retry sends a request again when nothing came; step.gap waits after the last reply', async () => {
  let first = true;
  const dev = busyDevice((b) => { if (first) { first = false; return []; } return [{ msg: [0xf0, 0x50, 0xf7], ms: 2 }]; });
  const t0 = performance.now();
  const got = await requestAndRecord({ transport: dev.transport, client: dev.client, ctx: {} }, { bytes: () => [0xf0, 1, 0xf7], expect: 1, timeout: 40, retry: 1, gap: 20 });
  assert.equal(got.length, 1, 'the second request was answered');
  assert.deepEqual(dev.log.filter(([k]) => k === 'at').map(([, ms]) => ms >= 19), [true, true], 'each request goes `gap` ms later, by a Web MIDI timestamp');
  assert.ok(performance.now() - t0 >= 60);
  // without retry an unanswered request ends the step empty (an empty memory slot stays quick)
  const silent = busyDevice(() => []);
  assert.equal((await requestAndRecord({ transport: silent.transport, client: silent.client, ctx: {} }, { bytes: () => [0xf0, 1, 0xf7], expect: 1, timeout: 20 })).length, 0);
  assert.equal(silent.log.length, 1);
});
