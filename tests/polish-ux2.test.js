// Polish, UX stage 2 (intdocs/polish/PROGRESS.md): the session's messages behind the bell (U9.2), a failed read or
// send in the editor page's head (U9.3), "Find the [model]" and the backup line on the Connect page (U2.2b, U2.2d),
// and a complete dump that also adds to the Head Library (U11). No MIDI port is used: a fake access object answers.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, answer, openDialog, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
const kept = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let toasts;
before(() => {
  restore = installFakeDom();
  toasts = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const buttons = (root) => root.findAll((e) => e.tagName === 'BUTTON' && !e.hidden).map((b) => b.textContent);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Wait until `ok()` is true (at most ms). */
const until = async (ok, ms = 3000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(10); return ok(); };
const deep = (to, from) => { for (const [k, v] of Object.entries(from)) { if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Uint8Array)) deep(to[k] ??= {}, v); else to[k] = v; } };
const toastTexts = () => toasts.childNodes.map((x) => x.textContent);
const clearToasts = () => { for (const x of [...toasts.childNodes]) x.remove(); };

// ------------------------------------------------------------ U9.2: the messages behind the bell (shell/messages.js)
test('messages: every message is kept behind the bell, the newest first, with its device; the bell counts new errors', async () => {
  const { toast } = await import('../js/core/ui/dom.js');
  const { mountMessages } = await import('../js/shell/messages.js');
  const bell = document.createElement('button');
  const count = document.createElement('span');
  const panel = document.createElement('div');
  panel.hidden = true;
  const shell = { device: { entry: { id: 'korg-m1', model: 'M1' } } };
  const m = mountMessages(shell, { bell, count, panel });
  try {
    assert.equal(count.hidden, true, 'no error yet: no number on the bell');
    toast('Patch received', 'good', 10);
    let ran = 0;
    const failed = () => toast('Read Patch: No reply from the M1 within 1500 ms', 'bad', 10, { sticky: true, actions: [{ label: 'Try again', run: () => { ran++; } }] });
    failed();
    assert.deepEqual(m.list().map((x) => [x.kind, x.text, x.model, x.times]), [
      ['bad', 'Read Patch: No reply from the M1 within 1500 ms', 'M1', 1], ['good', 'Patch received', 'M1', 1]]);
    assert.equal(count.hidden, false);
    assert.equal(count.textContent, '1');
    assert.equal(bell.getAttribute('title'), 'Messages: 1 new error');
    // the same message again is one entry, counted
    failed();
    assert.equal(m.list().length, 2);
    assert.equal(m.list()[0].times, 2);
    assert.equal(bell.getAttribute('title'), 'Messages: 2 new errors');

    // the bell opens the list: the errors are seen
    bell.click();
    assert.equal(panel.hidden, false);
    assert.equal(bell.getAttribute('aria-expanded'), 'true');
    assert.equal(count.hidden, true);
    assert.equal(bell.getAttribute('title'), 'Messages');
    const items = cls(panel, 'msg-item');
    assert.equal(items.length, 2);
    // the kind is said with a word, not by colour alone
    assert.match(items[0].textContent, /^Error.*M1.*2 times.*Read Patch: No reply from the M1 within 1500 ms/);
    assert.match(items[1].textContent, /^Done.*M1.*Patch received/);
    // its button still works while the same device is open; the list closes first
    byText(items[0], 'button', 'Try again').click();
    await settle(1);
    assert.equal(ran, 1);
    assert.equal(panel.hidden, true);
    assert.equal(bell.getAttribute('aria-expanded'), 'false');

    // another device is open: the button is not offered (it would act on the wrong unit)
    shell.device = { entry: { id: 'korg-ms2000', model: 'MS2000' } };
    bell.click();
    assert.equal(byText(panel, 'button', 'Try again'), null);
    // an error while the list is open is not counted as new
    toast('Send: No MIDI output selected', 'bad', 10, { sticky: true });
    assert.equal(count.hidden, true);
    assert.equal(cls(panel, 'msg-item').length, 3, 'the open list shows it at once');
    assert.match(cls(panel, 'msg-item')[0].textContent, /MS2000/);

    byText(panel, 'button', 'Clear list').click();
    assert.equal(m.list().length, 0);
    assert.match(panel.textContent, /No messages in this session\./);
    assert.equal(byText(panel, 'button', 'Clear list'), null);
    byText(panel, 'button', 'Close').click();
    assert.equal(panel.hidden, true);

    // the last 50 only
    for (let i = 0; i < 60; i++) toast(`Message ${i}`, 'info', 5);
    assert.equal(m.list().length, 50);
    assert.equal(m.list()[0].text, 'Message 59');
    assert.equal(count.hidden, true, 'notes are not counted: only errors');
  } finally { m.destroy(); clearToasts(); }
  // unmounted: nothing more is kept
  const n = m.list().length;
  toast('Later', 'info', 5);
  assert.equal(m.list().length, n);
});

// ------------------------------------------------------------ U2.2b: one device against all ports (identify.js)
const IDENTITY = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
/** A Web MIDI access object: ports by name; answer(port, bytes) -> the replies heard on the input of that name. */
function fakeAccess(names, answer = () => null, { busy = [] } = {}) {
  const inputs = new Map();
  const outputs = new Map();
  const sent = [];
  for (const name of names) {
    const heard = new Set();
    inputs.set(`i:${name}`, { name, id: `i:${name}`, addEventListener: (_t, fn) => heard.add(fn), removeEventListener: (_t, fn) => heard.delete(fn), heard });
    outputs.set(`o:${name}`, {
      name, id: `o:${name}`,
      open: async () => { if (busy.includes(name)) throw new Error('The port is in use'); },
      send: (bytes) => {
        sent.push([name, Array.from(bytes)]);
        for (const r of answer(name, Array.from(bytes)) || []) setTimeout(() => { for (const fn of heard) fn({ data: Uint8Array.from(r) }); }, 3);
      },
    });
  }
  return { inputs, outputs, sent, listeners: () => [...inputs.values()].reduce((n, i) => n + i.heard.size, 0) };
}
// a made-up unit: its identity reply (maker 7D), and a read request that carries the SysEx device ID
const T_ENTRY = { id: 'test-synth', maker: 'Test', model: 'Test', sysex: '7D' };
const T_DEF = {
  sysex: { deviceIdDefault: 0x10 },
  identity: (raw) => raw[5] === 0x7d && raw[6] === 0x33,
  probe: { bytes: (ctx) => [0xf0, 0x7d, ctx.deviceId, 0x11, 0xf7], match: (raw) => raw[1] === 0x7d && raw[3] === 0x12 },
};
const idReply = (dev, family = 0x33) => [0xf0, 0x7e, dev, 0x06, 0x02, 0x7d, family, 0, 0, 0, 0, 0, 0, 0, 0xf7];
const FAST = { identityMs: 50, probeMs: 70, gap: 1 };

test('findDevice: asks each port in turn with reads only, stops at the port that answers, and names the pair', async () => {
  const { findDevice, canFindDevice } = await import('../js/devices/identify.js');
  const access = fakeAccess(['Hub 1', 'Hub 2', 'Hub 3'], (port, b) => (port === 'Hub 2' && b[1] === 0x7e ? [idReply(0x10)] : null));
  const seen = [];
  const r = await findDevice(access, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 }, onProgress: (t) => seen.push(t) });
  assert.deepEqual(r.found && [r.found.input, r.found.output, r.found.how], ['Hub 2', 'Hub 2', 'identity']);
  assert.equal(r.found.deviceId, undefined, 'the unit names the ID the editor uses: nothing to take over');
  assert.deepEqual(r.tried, ['Hub 1', 'Hub 2'], 'Hub 3 is not asked: the unit was found');
  assert.deepEqual(seen, ['1/3 Hub 1', '2/3 Hub 2']);
  // only the identity request and the editor's own read request were sent
  const probe = [0xf0, 0x7d, 0x10, 0x11, 0xf7];
  for (const [, bytes] of access.sent) assert.ok([IDENTITY, probe].some((m) => m.join() === bytes.join()), `a read: ${bytes}`);
  assert.equal(access.sent.length, 4);
  assert.equal(access.listeners(), 0, 'it stops listening');

  // a unit that answers no identity request (made before about 1995) is found by its read request
  const old = fakeAccess(['A', 'B'], (port, b) => (port === 'A' && b[1] === 0x7d ? [[0xf0, 0x7d, 0x10, 0x12, 0x01, 0xf7]] : null));
  const r2 = await findDevice(old, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 } });
  assert.deepEqual([r2.found.input, r2.found.output, r2.found.how], ['A', 'A', 'request']);
  // an identity reply of another model is not this device; an echo of the request is no answer
  const other = fakeAccess(['A'], (_port, b) => (b[1] === 0x7e ? [idReply(0x10, 0x44)] : [b]));
  const r3 = await findDevice(other, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 } });
  assert.equal(r3.found, null);
  assert.deepEqual(r3.tried, ['A']);

  // whether there is anything to ask with
  assert.equal(canFindDevice(T_ENTRY, T_DEF), true);
  assert.equal(canFindDevice(T_ENTRY, { noSysex: true }), false);
  assert.equal(canFindDevice(T_ENTRY, { identity: false }), false, 'no identity reply and no read request');
  assert.equal(canFindDevice(T_ENTRY, { identity: false, probe: T_DEF.probe }), true);
  assert.equal(canFindDevice(T_ENTRY, null), false, 'no editor');
});

test('findDevice: no answer names the ports asked and those another program holds; Stop ends it', async () => {
  const { findDevice } = await import('../js/devices/identify.js');
  const access = fakeAccess(['Hub 1', 'Hub 2', 'Hub 3'], () => null, { busy: ['Hub 2'] });
  const r = await findDevice(access, T_ENTRY, T_DEF, { ...FAST });
  assert.equal(r.found, null);
  assert.deepEqual(r.tried, ['Hub 1', 'Hub 3']);
  assert.deepEqual(r.busy, ['Hub 2']);
  assert.equal(r.stopped, false);
  let asked = 0;
  const r2 = await findDevice(fakeAccess(['Hub 1', 'Hub 2', 'Hub 3']), T_ENTRY, T_DEF, { ...FAST, shouldStop: () => asked++ > 0 });
  assert.deepEqual([r2.found, r2.tried, r2.stopped], [null, ['Hub 1'], true]);
});

test('findDevice: the SysEx device ID of the answer is taken over only when the read request is answered with it', async () => {
  const { findDevice } = await import('../js/devices/identify.js');
  // the unit is set to device ID 11h, the editor to 10h: the request with 10h stays unanswered, the one with 11h is answered
  const unit = (id) => (_port, b) => (b[1] === 0x7e ? [idReply(id)] : b[1] === 0x7d && b[2] === id ? [[0xf0, 0x7d, id, 0x12, 0x01, 0xf7]] : null);
  const a = fakeAccess(['A'], unit(0x11));
  const r = await findDevice(a, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 } });
  assert.equal(r.found.how, 'identity');
  assert.equal(r.found.deviceId, 0x11);
  assert.deepEqual(a.sent.map(([, m]) => m).filter((m) => m[1] === 0x7d).map((m) => m[2]), [0x10, 0x11], 'asked with its own ID, then with the named one');
  // the unit names another number, but answers the editor's own ID (its identity byte is not its SysEx ID): no change
  const b = fakeAccess(['A'], (_port, m) => (m[1] === 0x7e ? [idReply(0x03)] : m[2] === 0x10 ? [[0xf0, 0x7d, 0x10, 0x12, 0x01, 0xf7]] : null));
  assert.equal((await findDevice(b, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 } })).found.deviceId, undefined);
  // the unit names another number and answers neither request: the ports are found, the ID is left alone
  const c = fakeAccess(['A'], (_port, m) => (m[1] === 0x7e ? [idReply(0x03)] : null));
  const rc = await findDevice(c, T_ENTRY, T_DEF, { ...FAST, at: { deviceId: 0x10 } });
  assert.deepEqual([rc.found.output, rc.found.deviceId], ['A', undefined]);
  // a read request that does not carry the device ID: nothing to check with, so nothing is taken over
  const plain = { ...T_DEF, probe: { bytes: () => [0xf0, 0x7d, 0x00, 0x11, 0xf7], match: T_DEF.probe.match } };
  const d = fakeAccess(['A'], (_port, m) => (m[1] === 0x7e ? [idReply(0x03)] : null));
  assert.equal((await findDevice(d, T_ENTRY, plain, { ...FAST, at: { deviceId: 0x10 } })).found.deviceId, undefined);
});

// ------------------------------------------------------------ the Connect page (views/intro.js)
/** A device module on a transport of ours: `real` is the shell's MIDI transport (fake), or a simulated unit (demo). */
async function context(id, { demo = false, real = null, value = {}, entries = [] } = {}) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { getDevice, loadDef } = await import('../js/devices/registry.js');
  const shell = Object.assign(new Emitter(), { real });
  const host = {
    demo, transport: real, useTransport(tr) { this.transport = tr; }, shell,
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: { ...value }, update(v) { deep(this.value, v); } },
    library: { list: async () => entries, put: async (e) => { entries.push({ ...e, id: entries.length + 1 }); return entries.length; } },
    setBusy() {}, errors: [], error(e, c, o) { this.errors.push([c, e.message, o]); }, setStatus() {}, setOnline() {}, connectPorts: async () => {},
    remembered: [], rememberPorts(p) { this.remembered.push(p); deep(this.device.value, p); }, ensureMidi: async () => {},
    navs: [], nav(k, p) { this.navs.push(p ? [k, p] : k); }, setChannel() {},
  };
  const g = new GenericContext(host, getDevice(id), await loadDef(id));
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  g.identify = async () => null;
  return { g, host, shell };
}
/** The shell's transport with ports by name; open() selects a pair as the port lists do. */
function fakeReal(names, access) {
  const real = Object.assign(new Emitter(), {
    access, input: null, output: null, supported: true, send() {},
    ports: () => ({ inputs: names.map((name) => ({ name, id: `i:${name}` })), outputs: names.map((name) => ({ name, id: `o:${name}` })) }),
    open(i, o) { real.input = i ? { name: i.slice(2), id: i } : null; real.output = o ? { name: o.slice(2), id: o } : null; real.emit('connection'); },
  });
  return real;
}
const PAGES = [{ key: 'intro', label: 'Connect' }, { key: 'program', label: 'Program' }, { key: 'librarian', label: 'Branch Library' }];
// the MS2000R's identity reply: Korg, family 58 00, member 08
const MS2000_ID = [0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x58, 0x00, 0x08, 0x00, 0x00, 0x00, 0x05, 0x01, 0xf7];

test('Connect page: "Find the [model]" selects the ports that answer, remembers them and says where', async () => {
  const { introView } = await import('../js/devices/generic/views/intro.js');
  const { FIND_TIMING } = await import('../js/devices/identify.js');
  const before = { ...FIND_TIMING };
  Object.assign(FIND_TIMING, FAST);
  try {
    const access = fakeAccess(['Hub 1', 'Hub 2'], (port, b) => (port === 'Hub 2' && b[1] === 0x7e ? [MS2000_ID] : null));
    const real = fakeReal(['Hub 1', 'Hub 2'], access);
    const { g, host } = await context('korg-ms2000', { real });
    g.pages = PAGES;
    let identified = 0;
    g.identify = async () => { identified++; return null; };
    const root = document.createElement('div');
    const view = introView(root, g);
    const btn = byText(root, 'button', 'Find the MS2000/MS2000R');
    assert.ok(btn, 'the button is beside the port lists');
    assert.equal(btn.getAttribute('title'), 'Ask each MIDI port for the MS2000/MS2000R. Only read requests are sent.');
    assert.equal(access.sent.length, 0, 'opening the page asks nothing');
    btn.click();
    await until(() => btn.textContent === 'Stop');
    assert.equal(btn.textContent, 'Stop', 'while it runs the button stops it');
    assert.ok(await until(() => /Found on/.test(root.textContent)), root.textContent.slice(0, 300));
    assert.match(cls(root, 'intro-find')[0].textContent, /^Found on Hub 2\.$/);
    assert.equal(btn.textContent, 'Find the MS2000/MS2000R');
    assert.deepEqual([real.input?.name, real.output?.name], ['Hub 2', 'Hub 2']);
    assert.deepEqual(host.remembered.at(-1), { input: 'Hub 2', output: 'Hub 2' });
    assert.equal(identified, 1, 'then it connects as selecting the ports does: identity, then the standard reads');
    // only reads went out: the identity request and the editor's read request
    for (const [, m] of access.sent) assert.ok(m[0] === 0xf0 && (m[1] === 0x7e || m[1] === 0x42), `a SysEx read: ${m}`);
    // connected: the next step is offered as after a selection by hand
    assert.ok(byText(root, 'button', 'Open Program'));
    view.destroy();

    // the search starts by itself when a page's error banner sent the person here (params.find)
    const access2 = fakeAccess(['Hub 1'], (_port, b) => (b[1] === 0x7e ? [MS2000_ID] : null));
    const c2 = await context('korg-ms2000', { real: fakeReal(['Hub 1'], access2) });
    c2.g.pages = PAGES;
    const root2 = document.createElement('div');
    const view2 = introView(root2, c2.g, { find: true });
    assert.ok(await until(() => /Found on Hub 1\./.test(root2.textContent)));
    view2.destroy();
  } finally { Object.assign(FIND_TIMING, before); }
});

test('Connect page: no answer says what to check at that place; no button in demo mode or without SysEx', async () => {
  const { introView } = await import('../js/devices/generic/views/intro.js');
  const { FIND_TIMING } = await import('../js/devices/identify.js');
  const before = { ...FIND_TIMING };
  Object.assign(FIND_TIMING, FAST);
  const hadLoc = globalThis.location;
  globalThis.location = { pathname: '/app/', assign() {} };
  try {
    const access = fakeAccess(['Hub 1', 'Hub 2'], () => null, { busy: ['Hub 2'] });
    const real = fakeReal(['Hub 1', 'Hub 2'], access);
    const { g, host } = await context('korg-ms2000', { real });
    g.pages = PAGES;
    const root = document.createElement('div');
    const view = introView(root, g);
    byText(root, 'button', 'Find the MS2000/MS2000R').click();
    assert.ok(await until(() => /No answer/.test(root.textContent)), root.textContent.slice(0, 300));
    const box = cls(root, 'intro-find')[0];
    assert.match(box.textContent, /No answer from the MS2000\/MS2000R on 1 port\./);
    // the required line of "Set on the unit first", the cable direction, the port another program holds
    assert.match(box.textContent, /Set on the unit \(see "Set on the unit first"\): SystemEx ENA\./);
    assert.ok(!box.textContent.includes('Protect'), 'only what is required for an answer');
    assert.match(box.textContent, /Connect MIDI OUT of the unit to MIDI IN of the interface/);
    assert.match(box.textContent, /Another program holds Hub 2\. Close it\./);
    assert.ok(byText(box, 'button', 'Rescan ports'));
    assert.equal(real.output, null, 'no port is selected');
    assert.deepEqual(host.remembered, []);
    assert.deepEqual(host.errors, []);
    view.destroy();

    // a simulated unit has no ports to ask
    const demo = await context('korg-ms2000', { demo: true });
    demo.g.pages = PAGES;
    const rootD = document.createElement('div');
    const viewD = introView(rootD, demo.g);
    assert.equal(byText(rootD, 'button', 'Find the MS2000/MS2000R'), null);
    assert.equal(cls(rootD, 'intro-backup')[0].hidden, true, 'and no backup line: its answer would count for the real unit');
    viewD.destroy();
  } finally { Object.assign(FIND_TIMING, before); globalThis.location = hadLoc; }
});

test('Connect page: the first connection offers the backup once; "Hide" and a saved dump take the line away', async () => {
  const { introView } = await import('../js/devices/generic/views/intro.js');
  const real = fakeReal(['Hub 1'], fakeAccess(['Hub 1']));
  const { g, host } = await context('korg-ms2000', { real });
  g.pages = PAGES;
  const root = document.createElement('div');
  let view = introView(root, g);
  const line = (r = root) => cls(r, 'intro-backup')[0];
  assert.equal(line().hidden, true, 'no port open: nothing to back up');
  real.open('i:Hub 1', 'o:Hub 1');
  assert.equal(line().hidden, false);
  assert.match(line().textContent, /^Back up the MS2000\/MS2000R first: a complete dump reads its memory into the Branch Library\./);
  assert.deepEqual(buttons(line()), ['Back up...', 'Hide']);
  // it opens the Complete dump dialog of the Branch Library; nothing was sent
  byText(line(), 'button', 'Back up...').click();
  assert.deepEqual(host.navs, [['librarian', { dump: true }]]);
  byText(line(), 'button', 'Hide').click();
  assert.equal(line().hidden, true);
  assert.equal(host.device.value.backupOffer, 'hidden', 'remembered for this device');
  view.destroy();
  // not offered again
  const root2 = document.createElement('div');
  view = introView(root2, g);
  assert.equal(line(root2).hidden, true);
  view.destroy();
  // a saved complete dump answers it too
  host.device.value.backupOffer = 'done';
  const root3 = document.createElement('div');
  view = introView(root3, g);
  assert.equal(line(root3).hidden, true);
  view.destroy();
  // a device without a Branch Library page gets no offer
  host.device.value.backupOffer = undefined;
  g.pages = PAGES.slice(0, 2);
  const root4 = document.createElement('div');
  view = introView(root4, g);
  assert.equal(line(root4).hidden, true);
  view.destroy();
});

// ------------------------------------------------------------ U9.3: a failed read or send in the page head (views/editor.js)
async function failingPage({ unitSetup = null, demo = false } = {}) {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const st = { failRead: true, failSend: true, reads: 0 };
  const obj = {
    key: 'patch', label: 'Patch', size: 8, init: () => new Uint8Array(8),
    params: [{ key: 'cut', label: 'Cutoff', group: 'Main', offset: 0, min: 0, max: 127 }],
    fetch: async () => { st.reads++; if (st.failRead) throw new Error('No reply from the Test within 1500 ms'); return new Uint8Array(8); },
    sendAll: { label: 'Send', build: (d) => [[0xf0, 0x7d, ...d, 0xf7]] },
  };
  const g = new Emitter();
  const said = [];
  const sent = [];
  Object.assign(g, {
    def: { objects: [obj], ...(unitSetup ? { unitSetup } : {}) }, entry: { id: 'test-synth', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { patch: obj.init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(), setBusy() {}, connected: true, demo,
    pages: [{ key: 'intro', label: 'Connect' }, { key: 'patch', label: 'Patch' }], navs: [], nav(k, p) { this.navs.push(p ? [k, p] : k); },
    transport: { input: { name: 'Hub 1' }, output: null, on: () => () => {} },
    host: { error: (err, context, opts) => said.push([context, err.message, opts?.sticky]) },
    error: GenericContext.prototype.error, // the module's own: pages hear the error first
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { if (st.failSend) throw new Error('No MIDI output selected'); sent.push([...b]); return { sent: true }; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  return { g, obj, st, said, sent, root, view, banner: () => cls(root, 'obj-error')[0] || null };
}

test('editor page: a failed read stays in the page head with the next steps, until the next good read', async () => {
  const p = await failingPage({ unitSetup: [{ name: 'SystemEx', value: 'ENA', required: true, need: 'everything' }, { name: 'Protect', value: 'OFF', need: 'Store' }] });
  assert.equal(p.banner(), null, 'nothing failed yet');
  byText(p.root, 'button', 'Get from device').click();
  await settle();
  const b = p.banner();
  assert.ok(b, 'the banner');
  assert.equal(b.getAttribute('role'), 'alert');
  assert.match(b.textContent, /^Read Patch failed\. No reply from the Test within 1500 ms/);
  // at most three actions: the same call again, the Connect page, the search for the unit
  assert.deepEqual(buttons(b), ['Try again', 'Open Connect', 'Find the Test']);
  // what to check: the required unit settings, the device ID and the ports in use
  const more = b.findAll((e) => e.tagName === 'DETAILS')[0];
  assert.deepEqual(more.findAll((e) => e.tagName === 'LI').map((x) => x.textContent), [
    'Set on the unit: SystemEx ENA.', 'SysEx device ID in use: 0.', 'Input port in use: Hub 1.', 'Output port in use: none.']);
  // the corner message is still shown, but goes by itself: the page holds the error
  assert.deepEqual(p.said, [['Read Patch', 'No reply from the Test within 1500 ms', false]]);
  byText(b, 'button', 'Open Connect').click();
  byText(p.banner(), 'button', 'Find the Test').click();
  assert.deepEqual(p.g.navs, ['intro', ['intro', { find: true }]]);
  // "Try again" repeats the read; it fails again: the banner stays
  byText(p.banner(), 'button', 'Try again').click();
  await settle();
  assert.equal(p.st.reads, 2);
  assert.ok(p.banner());
  // a good read takes it away
  p.st.failRead = false;
  byText(p.banner(), 'button', 'Try again').click();
  await settle();
  assert.equal(p.st.reads, 3);
  assert.equal(p.banner(), null);
  p.view.destroy();
});

// Found on a Kit page (2026-12-24): the read on opening failed, then Edit from the list read the same object, and the
// red box stayed. The box goes when the page is loaded another way; a changed value or a typed name is no load.
test('editor page: a failed read goes from the page head when the page is loaded another way (Edit from the list, a file)', async () => {
  const p = await failingPage();
  byText(p.root, 'button', 'Get from device').click();
  await settle();
  assert.ok(p.banner(), 'the read failed');
  // a value changed on the page (a mapped controller, a gallery): the same data, so the box stays
  p.g.objectData.patch[0] = 5;
  p.g.emit('object', 'patch');
  await settle();
  assert.ok(p.banner(), 'a changed value is no load');
  // another object's data: nothing to do with this page
  p.g.setObjectData('other', new Uint8Array(8));
  assert.ok(p.banner());
  // Edit from the list, Import .syx, the Head Library: all set the object's data
  p.g.setObjectData('patch', Uint8Array.of(9, 0, 0, 0, 0, 0, 0, 0));
  await settle();
  assert.equal(p.banner(), null, 'the page holds data again: no failed read in its head');
  assert.equal(p.st.reads, 1, 'no read was made for that');
  // the next failed read shows again
  byText(p.root, 'button', 'Get from device').click();
  await settle();
  assert.ok(p.banner());
  p.view.destroy();
});

test('editor page: "Try again" says that the read runs; the head says "Reading" only while it does', async () => {
  const p = await failingPage();
  const notices = () => cls(p.root, 'notice').filter((n) => !n.classList.contains('obj-error')).map((n) => n.textContent);
  const reading = () => cls(p.banner(), 'muted').some((x) => x.textContent === 'Reading again...');
  byText(p.root, 'button', 'Get from device').click();
  await settle();
  // the failure is a sentence; the state line says that default values are shown (stage 3: no notice for it any more)
  const state = () => cls(p.root, 'state-chip')[0]?.textContent;
  assert.match(p.banner().textContent, /^Read Patch failed\. No reply from the Test within 1500 ms\.Try again/);
  assert.equal(state(), 'Not read: default values');
  assert.ok(!notices().some((t) => /^Default values shown\./.test(t)), notices().join(' | '));
  assert.ok(!notices().some((t) => /^Reading the patch/.test(t)), 'no "Reading" left after the failure');
  assert.equal(reading(), false);
  // the next read waits for the unit: the banner says so beside its buttons, and the head line follows
  let noReply;
  p.obj.fetch = () => new Promise((res, rej) => { noReply = () => rej(new Error('No reply from the Test within 1500 ms')); });
  byText(p.banner(), 'button', 'Try again').click();
  await settle();
  assert.equal(reading(), true, 'the banner says that the read runs');
  assert.ok(notices().some((t) => /^Reading the patch from the Test/.test(t)), notices().join(' | '));
  // the same failure again: the banner stays, without the running line
  noReply();
  await settle();
  assert.ok(p.banner());
  assert.equal(reading(), false);
  assert.equal(state(), 'Not read: default values');
  assert.ok(!notices().some((t) => /^Reading the patch/.test(t)), notices().join(' | '));
  p.view.destroy();
});

test('editor page: a failed send is said once in the page head and goes with the next good send', async () => {
  const p = await failingPage();
  const send = () => p.root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Send')[0];
  send().click();
  await settle();
  assert.match(p.banner().textContent, /^Send failed\. No MIDI output selected/);
  assert.deepEqual(buttons(p.banner()), ['Try again', 'Open Connect', 'Find the Test'], 'the whole send can be repeated');
  assert.deepEqual(p.said, [['Send', 'No MIDI output selected', false]]);
  // the same failure again (the person tries once more): no second message, one banner
  send().click();
  await settle();
  assert.equal(p.said.length, 1);
  assert.equal(cls(p.root, 'obj-error').length, 1);
  // a failed read does not hide behind it, and a good send does not take a failed read away
  byText(p.root, 'button', 'Get from device').click();
  await settle();
  assert.match(p.banner().textContent, /^Read Patch failed\./);
  p.st.failSend = false;
  send().click();
  await settle();
  assert.match(p.banner().textContent, /^Read Patch failed\./, 'the read still has no answer');
  // a failed send goes with the next good send
  p.st.failSend = true;
  send().click();
  await settle();
  assert.match(p.banner().textContent, /^Send failed\./);
  p.st.failSend = false;
  byText(p.banner(), 'button', 'Try again').click();
  await settle();
  assert.equal(p.banner(), null);
  assert.equal(p.sent.length, 2);
  p.view.destroy();
});

test('editor page: a read that failed when the ports were selected shows on its page; a simulated unit gets no port actions', async () => {
  const p = await failingPage({ demo: true });
  p.g.emit('standard-loaded', ['Global', 'Patch']);
  assert.match(p.banner().textContent, /^Read Patch failed\. No reply from the Test\./);
  assert.deepEqual(buttons(p.banner()), ['Try again', 'Open Connect'], 'demo mode: no search, no rescan');
  // the next round of reads got it
  p.g.loadedKeys.add('patch');
  p.g.emit('standard-loaded', []);
  assert.equal(p.banner(), null);
  // an error of another kind (not a read or send of this page) is not taken into the head
  p.g.error(new Error('The file is not a bank'), 'Import .syx');
  assert.equal(p.banner(), null);
  assert.deepEqual(p.said, [['Import .syx', 'The file is not a bank', undefined]]);
  // a cancelled request is nobody's error
  p.g.error(Object.assign(new Error('cancelled'), { cancelled: true }), 'Send');
  assert.equal(p.said.length, 1);
  assert.equal(p.banner(), null);
  p.view.destroy();
});

// ------------------------------------------------------------ U11: a complete dump and the Head Library in one step
const DUMP_STEPS = [
  { label: 'Bank A', bytes: () => [0xf0, 3, 0xf7], expect: 3, timeout: 1000, seconds: 3, separate: true },
  { label: 'Bank B', bytes: () => [0xf0, 2, 0xf7], expect: 2, timeout: 1000, seconds: 2, separate: true },
  { label: 'Settings', bytes: () => [0xf0, 1, 0xf7], expect: 1, timeout: 1000, seconds: 1, separate: false },
];
async function dumpDevice() {
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const transport = new Emitter();
  const saved = [];
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test-synth', maker: 'Test', model: 'Test' }, def: { objects: [] }, ctx: {}, job: null, destroyed: false, transport,
    client: { s: { minGap: 0 }, send: async (b) => { setTimeout(() => { for (let i = 0; i < b[1]; i++) transport.emit('sysex', Uint8Array.of(0xf0, 0x40 + i, 0xf7)); }, 2); } },
    host: { device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async (e) => { saved.push(e); return saved.length; } }, shell: { mainLibrary: async () => lib } },
    setBusy() {}, error: (e) => { throw e; }, navs: [], nav(k, p) { this.navs.push([k, p]); },
  });
  return { g, lib, saved };
}
const lastToast = () => toasts.childNodes.at(-1);

test('complete dump: without the tick its message offers "Open" and "Add to Head Library" (the defaults, no dialog)', async () => {
  const { startCompleteDump } = await import('../js/devices/generic/dumpjob.js');
  clearToasts();
  const { g, lib, saved } = await dumpDevice();
  await startCompleteDump(g, DUMP_STEPS);
  assert.deepEqual(saved.map((e) => e.name), ['Bank A', 'Bank B', 'Settings and other data']);
  assert.ok(saved.every((e) => !('id' in e)), 'the entries are stored as before');
  assert.equal(lib.subs().length, 0, 'nothing went to the Head Library by itself');
  const t = lastToast();
  assert.match(t.textContent, /^Test complete dump finished \(.*\): saved in the Branch Library as 3 entries\./);
  assert.ok(!t.textContent.includes('Head Library:'));
  assert.deepEqual(buttons(t), ['Open', 'Add to Head Library']);
  assert.equal(g.host.device.value.backupOffer, 'done', "the Connect page's backup line is answered");
  // Open: the Branch Library page with the first new entry
  byText(t, 'button', 'Open').click();
  await settle(1);
  assert.deepEqual(g.navs, [['librarian', { open: 1 }]]);
  // Add to Head Library: each bank its own sub-library, named after the device; the message says where they are kept
  byText(t, 'button', 'Add to Head Library').click();
  assert.ok(await until(() => toastTexts().some((x) => x.startsWith('Head Library:'))), toastTexts().join(' | '));
  assert.equal(toastTexts().find((x) => x.startsWith('Head Library:')), 'Head Library: 3 patches added as 3 sub-libraries, kept in this browser (no library folder is selected).');
  assert.deepEqual(lib.subs().map((s) => [s.name, s.device?.id]), [['Bank A', 'test-synth'], ['Bank B', 'test-synth'], ['Test', 'test-synth']]);
  assert.equal((await lib.allRows()).length, 3);
  clearToasts();
});

test('complete dump: with the tick the sounds are in the Head Library when the message comes; a stopped dump adds nothing', async () => {
  const { startCompleteDump } = await import('../js/devices/generic/dumpjob.js');
  clearToasts();
  const { g, lib } = await dumpDevice();
  await lib.chooseFolder();
  assert.equal(lib.state, 'connected');
  await startCompleteDump(g, DUMP_STEPS, { headLibrary: true });
  const t = lastToast();
  assert.match(t.textContent, /saved in the Branch Library as 3 entries\. Head Library: 3 patches added as 3 sub-libraries, kept in the folder "/);
  assert.deepEqual(buttons(t), ['Open'], 'nothing left to add');
  assert.equal(lib.subs().length, 3);
  // another device is open by now: the buttons would act on the wrong unit, so they do nothing
  g.host.shell.device = { entry: { id: 'korg-m1' } };
  byText(t, 'button', 'Open').click();
  await settle(1);
  assert.deepEqual(g.navs, []);
  g.host.shell.device = null;
  clearToasts();

  // stopped early (what arrived is kept): the Head Library gets nothing by itself, and the backup is not done
  const d2 = await dumpDevice();
  const slow = DUMP_STEPS.map((s) => ({ ...s, expect: 99, quiet: 2000, timeout: 4000 }));
  const run = startCompleteDump(d2.g, slow, { headLibrary: true });
  await wait(60);
  d2.g.job.stop(true);
  await run;
  assert.match(lastToast().textContent, /^Test dump stopped/);
  assert.equal(d2.lib.subs().length, 0);
  assert.equal(d2.g.host.device.value.backupOffer, undefined);
  assert.deepEqual(buttons(lastToast()), ['Read the missing parts', 'Open', 'Add to Head Library']);
  clearToasts();
});

test('Complete dump dialog: "Also add the sounds to the Head Library" is ticked when a library folder is selected', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const entries = [
    { id: 1, device: 'korg-m1', name: 'Older', bytes: Uint8Array.of(0xf0, 0x7d, 1, 0xf7), created: 1, notes: '', kind: 'sysex' },
    { id: 2, device: 'korg-m1', name: 'Newer', bytes: Uint8Array.of(0xf0, 0x7d, 2, 0xf7), created: 2, notes: '', kind: 'sysex' },
  ];
  const { g, host } = await context('korg-m1', { demo: true, entries });
  host.shell.mainLibrary = async () => lib;
  const tick = () => openDialog().findAll((e) => e.tagName === 'LABEL' && e.textContent === 'Also add the sounds to the Head Library')[0]?.findAll((e) => e.tagName === 'INPUT')[0];

  // params.dump (the Connect page's "Back up..." line): the dialog opens; nothing is sent before Start
  let root = document.createElement('div');
  let view = librarianView(root, g, { dump: true });
  assert.ok(await until(() => !!openDialog()), 'the Complete dump dialog');
  assert.equal(openDialog().getAttribute('label'), 'Complete dump');
  assert.ok(tick(), 'the tick is in the dialog');
  assert.equal(tick().checked, false, 'no library folder: the person ticks it knowingly');
  assert.match(tick().parentNode.getAttribute('title'), /Each bank becomes its own sub-library, named after the M1\. No library folder is selected/);
  await answer('Cancel');
  assert.equal(g.job, null, 'Cancel: no dump');
  view.destroy();

  // a library folder is selected: ticked
  await lib.chooseFolder();
  root = document.createElement('div');
  view = librarianView(root, g, { dump: true });
  assert.ok(await until(() => !!openDialog()));
  assert.equal(tick().checked, true);
  assert.equal(tick().parentNode.getAttribute('title'), 'Each bank becomes its own sub-library, named after the M1.');
  await answer('Cancel');
  view.destroy();

  // params.open (the saved dump's message): that entry is shown, not the newest
  root = document.createElement('div');
  view = librarianView(root, g, { open: 1 });
  await settle();
  assert.equal(openDialog(), null, 'no dialog without params.dump');
  assert.ok(await until(() => cls(root, 'sel').length > 0 || /Older/.test(root.textContent)));
  const opened = root.findAll((e) => e.tagName === 'H2' || e.tagName === 'H3').map((x) => x.textContent);
  assert.ok(opened.some((x) => x.includes('Older')), `the entry is open: ${opened.join(' | ')}`);
  view.destroy();
});

test('Connect page: one "Rescan ports" button, also when the unit\'s own port is not listed; no such note for a simulated unit', async () => {
  const { introView } = await import('../js/devices/generic/views/intro.js');
  const rescans = (root) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Rescan ports').length;
  // the microX has USB ports of its own; only a hub is listed
  const access = fakeAccess(['Hub 1']);
  const { g } = await context('korg-microx', { real: fakeReal(['Hub 1'], access) });
  g.pages = PAGES;
  let root = document.createElement('div');
  let view = introView(root, g);
  await settle(2);
  assert.match(root.textContent, /No USB port of the microX is listed\./);
  assert.equal(rescans(root), 1, 'the button beside the port lists is the only one');
  view.destroy();
  // demo mode: a simulated unit is connected, no port is missing
  const demo = await context('korg-microx', { demo: true });
  demo.g.pages = PAGES;
  root = document.createElement('div');
  view = introView(root, demo.g);
  await settle(2);
  assert.doesNotMatch(root.textContent, /No USB port/);
  assert.ok(rescans(root) <= 1);
  view.destroy();
});
