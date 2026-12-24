// Row 78 (the user's microX report of 2026-12-22), the shared parts: slot names read in the background when a bank is
// shown (generic/namesjob.js: progress, Stop, names kept, slot by slot over a slow link), long lists filled when used
// (views/lazyselect.js: the Drum kits page), reply timeouts at the wire's pace over DIN (module.js clientSettings) and the
// note when a device's own USB port is not listed (core/ui/ports.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { autoNamesOn, startNamesJob, readThisSession } = await import('../js/devices/generic/namesjob.js');
const { lazySelect, LAZY_OPTIONS } = await import('../js/devices/generic/views/lazyselect.js');
const { missingPortNote } = await import('../js/core/ui/ports.js');

function makeG() {
  const g = new Emitter();
  Object.assign(g, {
    ctx: { deviceId: 0 }, connected: true, objectData: {}, slotNames: {}, busy: [], events: [],
    setBusy(n, t) { this.busy.push([n, t]); },
    error: (e) => { throw e; },
    setObjectData() {},
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); },
  });
  g.on('names-job', (j) => g.events.push(j ? `${j.n}/${j.total}` : 'end'));
  return g;
}
const tick = () => new Promise((r) => setTimeout(r, 1));

test('names job: on by default for a bank dump or a name read that asks nothing first; a per-slot fetch only when asked', () => {
  assert.equal(autoNamesOn({ scanBank() {} }), true);
  assert.equal(autoNamesOn({ fetchName() {} }), true);
  assert.equal(autoNamesOn({ fetch() {} }), false, 'a fetch may select the sound on the device');
  assert.equal(autoNamesOn({ fetch() {}, namesOnOpen: true }), true);
  assert.equal(autoNamesOn({ scanBank() {}, scanNote: 'Takes a minute' }), false, 'a read that asks first');
  assert.equal(autoNamesOn({ scanBank() {}, namesOnOpen: false }), false);
  assert.equal(autoNamesOn(null), false);
  const some = { scanBank() {}, scanNote: () => 'x', namesOnOpen: (b) => !b };
  assert.deepEqual([0, 2].map((b) => autoNamesOn(some, b)), [true, false], 'per bank');
});

test('names job: a bank dump in the background, progress events, names kept, one job at a time', async () => {
  const g = makeG();
  const obj = { key: 'program', label: 'Program', slots: { count: 4, banks: [[0, 'A']], scanBank: async (_api, _b, each) => { for (let i = 0; i < 4; i++) { await tick(); each(i, `P${i}`); } } } };
  const job = startNamesJob(g, obj, 0, { auto: true });
  assert.ok(job && g.namesJob === job);
  assert.equal(job.label, 'Program A');
  assert.equal(startNamesJob(g, obj, 0), null, 'one at a time');
  assert.equal(await job.finished, true);
  assert.equal(g.namesJob, null);
  assert.deepEqual([...g.slotNames.program.values()], ['P0', 'P1', 'P2', 'P3']);
  assert.deepEqual(g.events, ['0/4', '1/4', '2/4', '3/4', '4/4', 'end']);
  assert.equal(readThisSession(g, 'program', 0).size, 4);
  assert.deepEqual(g.busy.at(-1), [0, undefined], 'the busy line is cleared');
});

test('names job: slot by slot over a slow link (bySlot), Stop keeps what was read, the next read goes on from there', async () => {
  const g = makeG();
  const asked = [];
  let job = null;
  const obj = {
    key: 'program', label: 'Program',
    slots: {
      count: 6, banks: [[0, 'A']], bySlot: (ctx) => ctx.link === 'din',
      scanBank: async () => { throw new Error('the bank dump is not used over DIN'); },
      fetchName: async (_api, _b, i) => { asked.push(i); await tick(); if (i === 2) job.stop(); return `N${i}`; },
    },
  };
  g.ctx.link = 'din';
  job = startNamesJob(g, obj, 0);
  assert.equal(job.bySlot, true);
  await job.finished;
  assert.deepEqual(asked, [0, 1, 2], 'stopped after slot 3');
  assert.equal(g.slotNames.program.size, 3, 'the names read are kept');
  // read again (the bank shown again): only the slots not read yet
  job = startNamesJob(g, obj, 0);
  assert.equal(job.n, 3, 'progress starts at what was read');
  obj.slots.fetchName = async (_api, _b, i) => { asked.push(i); return `N${i}`; };
  await job.finished;
  assert.deepEqual(asked, [0, 1, 2, 3, 4, 5]);
  assert.equal(g.slotNames.program.size, 6);
});

test('names job: an automatic read that fails is a warning, not an error; a disconnect stops it', async () => {
  const g = makeG();
  g.error = () => assert.fail('an automatic read reports no error dialog');
  const obj = { key: 'p', label: 'P', slots: { count: 3, scanBank: async () => { throw new Error('No reply'); } } };
  assert.equal(await startNamesJob(g, obj, 0, { auto: true }).finished, false);
  const g2 = makeG();
  const seen = [];
  const obj2 = { key: 'p', label: 'P', slots: { count: 5, fetchName: async (_a, _b, i) => { seen.push(i); if (i === 1) g2.connected = false; return 'x'; } } };
  await startNamesJob(g2, obj2, 0, { bySlot: true }).finished;
  assert.deepEqual(seen, [0, 1]);
});

test('lazy select: a long list holds its current choice only, until it is used', () => {
  const opts = Array.from({ length: 300 }, (_, i) => [i, `Sample ${i}`]);
  let v = 7;
  const sel = lazySelect(opts, () => v, { title: 't' });
  const count = () => sel.findAll((e) => e.tagName === 'OPTION').length;
  assert.equal(count(), 1);
  assert.equal(sel.value, '7');
  v = 9; // changed since it was drawn: the fill shows the value now
  sel.dispatchEvent(new Event('pointerdown'));
  assert.equal(count(), 300);
  assert.equal(sel.value, '9');
  const short = lazySelect(opts.slice(0, LAZY_OPTIONS), 3);
  assert.equal(short.findAll((e) => e.tagName === 'OPTION').length, LAZY_OPTIONS, 'a short list is whole at once');
  const odd = lazySelect(opts.slice(0, 4), 99);
  assert.equal(odd.value, '99', 'a value outside the list is kept as a choice');
});

test('reply timeouts over DIN: the wire\'s pace, not a USB-measured speed (row 78: Read names timed out on the microX)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { DeviceClient } = await import('../js/core/midi/device-client.js');
  // a send pace measured as back to back (sendBps 1 000 000), reply speed 2 900 bytes/s
  const ctx = (key, speed) => {
    const c = Object.create(GenericContext.prototype);
    Object.defineProperty(c, 'link', { value: key ? { key } : null });
    Object.defineProperty(c, 'deviceId', { value: 0 });
    c.def = {}; c.demo = false; c.transport = { output: { name: 'MIDI (OCTA-CAPTURE)' } };
    c.host = { settings: { value: { midi: { sysexGap: 150, bytesPerSecond: 2900, replyTimeout: 2500 } } }, device: { value: { speed } } };
    return c;
  };
  const speed = { sendGap: 0, sendBps: 1_000_000, receiveBps: 2900, port: 'MIDI (OCTA-CAPTURE)' };
  const din = ctx('din', speed).clientSettings();
  assert.equal(din.bytesPerSecond, 1_000_000, 'the send pace stays as measured');
  assert.equal(din.replyBps, 2900, 'replies: the measured reply speed');
  const usb = ctx('usb', { ...speed, receiveBps: 60000, port: 'MIDI (OCTA-CAPTURE)' }).clientSettings();
  assert.equal(usb.bytesPerSecond, 1_000_000);
  assert.equal(usb.replyBps, 60000);
  const plain = ctx(null, null).clientSettings();
  assert.equal(plain.replyBps, 2900, 'nothing measured: the global DIN default');
  // the client's size timeout follows replyBps
  const c = Object.create(DeviceClient.prototype);
  c.s = { timeout: 2500, bytesPerSecond: din.bytesPerSecond, replyBps: din.replyBps };
  const t = c._sizeTimeout(64960);
  assert.ok(t > 2500 + 20000, `a 64 960-byte bank over DIN gets over 22 s (${Math.round(t)} ms)`);
  c.s = { timeout: 2500, bytesPerSecond: 1_000_000 };
  assert.ok(c._sizeTimeout(64960) < 2600, 'without replyBps: as before');
});

test('missing port note: shown when no listed port matches the device\'s own names, with Rescan ports', () => {
  const expect = { input: /micro\s*x/i, output: /micro\s*x/i };
  const listed = { inputs: [{ name: 'microX 1 KEYBOARD' }], outputs: [{ name: 'microX 1 SOUND' }] };
  assert.equal(missingPortNote(expect, listed, 'the microX'), null);
  assert.equal(missingPortNote(null, { inputs: [], outputs: [] }), null, 'a device without its own port names');
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const loc = globalThis.location;
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, configurable: true });
    globalThis.location = { reload() {} };
    const note = missingPortNote(expect, { inputs: [{ name: 'MIDI (OCTA-CAPTURE)' }], outputs: [{ name: 'MIDI (OCTA-CAPTURE)' }] }, 'the microX');
    assert.match(note.textContent, /No USB port of the microX is listed\./);
    assert.match(note.textContent, /Rescan ports starts the search again/);
    assert.ok(note.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Rescan ports').length === 1);
    assert.ok(!note.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Reload').length, 'no Reload button any more');
    // an output-only device (the volca nubass)
    assert.equal(missingPortNote({ output: /nubass/i }, { inputs: [], outputs: [{ name: 'NuBass' }] }), null);
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator;
    globalThis.location = loc;
  }
});

await settle(1);
