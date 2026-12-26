// Polish, stage 1 (intdocs/polish/PROGRESS.md): where the person was (last page, section, bank, filters, pins),
// Continue and the first-run card, ports when MIDI starts late, messages with a button and messages that stay,
// knobs by keyboard, rename in place, the frame's parts for narrow windows and the keyboard.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installFakeDom, settle, byText, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
const kept = new Map(); // Node has no localStorage of its own
const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const toastBox = () => { const box = document.createElement('div'); document.getElementById = (id) => (id === 'toasts' ? box : null); return box; };
before(() => {
  restore = installFakeDom();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
  Element.prototype.select ??= function select() {};
});
after(() => { restore(); if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; });

const key = (el, k, more = {}) => { const ev = new Event('keydown', { bubbles: true }); Object.assign(ev, { key: k }, more); el.dispatchEvent(ev); return ev; };
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const deep = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) ? deep({ ...(a[k] || {}) }, v) : v; return a; };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ------------------------------------------------------------ core/settings.js
test('settings: the page a device opens on needs remembered ports (or demo mode) and the switch', async () => {
  const { resumePage } = await import('../js/core/settings.js');
  assert.equal(resumePage({ lastPage: 'program' }), null, 'no ports remembered: Connect');
  assert.equal(resumePage({ lastPage: 'program', output: 'M1' }), 'program');
  assert.equal(resumePage({ lastPage: 'program', input: 'M1' }), 'program');
  assert.equal(resumePage({ lastPage: 'program' }, { demo: true }), 'program', 'a simulated unit answers');
  assert.equal(resumePage({ lastPage: 'program', output: 'M1' }, { resume: false }), null, 'core/ux.js resumeLastPage off');
  for (const bad of [null, undefined, {}, { lastPage: 7, output: 'x' }, { lastPage: '', output: 'x' }]) assert.equal(resumePage(bad), null);
});

test('settings: Continue, pins and page state survive a round trip and bad stored data', async () => {
  const { Settings, rememberDevice, continueTarget, pinnedDevices, setPinned, pageState, savePageState, storedDevice } = await import('../js/core/settings.js');
  kept.clear();
  assert.equal(continueTarget(), null, 'nothing opened yet');
  const dev = new Settings().device('korg-m1', { input: '', output: '' });
  rememberDevice('korg-m1');
  assert.deepEqual(continueTarget(), { id: 'korg-m1', page: null, label: '' }, 'no page yet: the Connect page');
  dev.update({ lastPage: 'program', lastPageLabel: 'Program' });
  assert.deepEqual(continueTarget(), { id: 'korg-m1', page: null, label: '' }, 'no ports: still Connect');
  assert.deepEqual(continueTarget({ demo: true }), { id: 'korg-m1', page: 'program', label: 'Program' });
  dev.update({ output: 'M1' });
  assert.deepEqual(continueTarget(), { id: 'korg-m1', page: 'program', label: 'Program' });
  assert.deepEqual(continueTarget({ resume: false }), { id: 'korg-m1', page: null, label: '' });
  assert.equal(storedDevice('korg-m1').lastPage, 'program');
  assert.deepEqual(storedDevice('never-opened'), {});

  assert.deepEqual(pinnedDevices(), []);
  assert.deepEqual(setPinned('korg-m1', true), ['korg-m1']);
  assert.deepEqual(setPinned('yamaha-dx7', true), ['korg-m1', 'yamaha-dx7']);
  assert.deepEqual(setPinned('korg-m1', true), ['yamaha-dx7', 'korg-m1'], 'pinned again: once, at the end');
  assert.deepEqual(setPinned('yamaha-dx7', false), ['korg-m1']);
  assert.deepEqual(pinnedDevices(), ['korg-m1']);

  savePageState('homeFilter', { q: 'dx', maker: 'Yamaha' });
  assert.deepEqual(pageState('homeFilter'), { q: 'dx', maker: 'Yamaha' });
  assert.deepEqual(pageState('neverSaved'), {});

  // what another version or a damaged store left behind
  kept.set('midimaster.pinned', '{oops');
  assert.deepEqual(pinnedDevices(), []);
  kept.set('midimaster.pinned', JSON.stringify([1, 'a', 'a', '', null]));
  assert.deepEqual(pinnedDevices(), ['a']);
  kept.set('midimaster.pinned', '"text"');
  assert.deepEqual(pinnedDevices(), []);
  for (const bad of ['[1,2]', 'null', '"x"', '{oops']) { kept.set('midimaster.homeFilter', bad); assert.deepEqual(pageState('homeFilter'), {}, bad); }
  kept.set('midimaster.device.korg-m1', '[1]');
  assert.deepEqual(storedDevice('korg-m1'), {});
  for (const bad of ['null', '[42]', '{}', '{oops']) { kept.set('midimaster.recent', bad); assert.equal(continueTarget(), null, bad); }
  kept.clear();
});

// ------------------------------------------------------------ MIDI that starts late (the defect of U2 part 3)
test('shell: MIDI started by anything (Enable MIDI, the scan) reaches the open device as midi-ready', async () => {
  const { Shell } = await import('../js/shell/app.js');
  const shell = Object.create(Shell.prototype);
  shell._handlers = new Map();
  shell.real = new Emitter();
  const seen = [];
  shell.inputs = { attach: (a) => seen.push(['inputs', a]) };
  shell.renderTop = () => seen.push(['top']);
  shell.on('midi-ready', () => seen.push(['midi-ready']));
  shell.watchMidi();
  assert.deepEqual(seen, []);
  const access = { inputs: new Map(), outputs: new Map() };
  shell.real.emit('ready', access); // core/midi/transport.js init(), whoever called it
  assert.deepEqual(seen, [['inputs', access], ['midi-ready'], ['top']]);
});

async function context(id, { demo = false, real = null, value = {} } = {}) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { getDevice, loadDef } = await import('../js/devices/registry.js');
  const shell = Object.assign(new Emitter(), { real });
  const host = {
    demo, transport: real, useTransport(tr) { this.transport = tr; }, shell,
    settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
    device: { value: { ...value }, update(v) { deep(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {},
    remembered: [], rememberPorts(p) { this.remembered.push(p); deep(this.device.value, p); }, ensureMidi: async () => {},
    navs: [], nav(k) { this.navs.push(k); },
  };
  const g = new GenericContext(host, getDevice(id), await loadDef(id));
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  return { g, host, shell };
}
const fakeReal = (inputs, outputs) => Object.assign(new Emitter(), {
  access: null, input: null, output: null, supported: true, send() {}, open() {},
  ports: () => ({ inputs: inputs.map((name) => ({ name, id: `i:${name}` })), outputs: outputs.map((name) => ({ name, id: `o:${name}` })) }),
});

test('a device opened before MIDI started selects its ports when MIDI starts: remembered ones, else the pair with its name', async () => {
  // remembered ports: connect() once 'midi-ready' comes
  {
    const real = fakeReal(['Hub 1'], ['Hub 1']);
    const { g, shell } = await context('waldorf-protein', { real, value: { input: 'Hub 1', output: 'Hub 1' } });
    const calls = [];
    g.connect = async (pair) => { calls.push(pair ?? 'remembered'); };
    await g.start();
    assert.deepEqual(calls, [], 'MIDI is off: nothing yet');
    real.access = {};
    shell.emit('midi-ready');
    await settle(3);
    assert.deepEqual(calls, ['remembered']);
    shell.emit('midi-ready');
    await settle(2);
    assert.equal(calls.length, 1, 'once');
    g.destroy();
  }
  // never connected before: exactly one port pair carries the model's name
  {
    const real = fakeReal(['Hub 1', 'Protein'], ['Hub 1', 'Protein']);
    real.access = {};
    const { g } = await context('waldorf-protein', { real });
    const calls = [];
    g.connect = async (pair) => { calls.push(pair ?? 'remembered'); };
    await g.start();
    await settle(3);
    assert.deepEqual(calls, [{ input: 'Protein', output: 'Protein' }]);
    g.destroy();
  }
  // no port names the model: nothing is selected, nothing is sent
  {
    const real = fakeReal(['Hub 1'], ['Hub 1']);
    real.access = {};
    const { g, host } = await context('waldorf-protein', { real });
    const calls = [];
    g.connect = async (pair) => { calls.push(pair ?? 'remembered'); };
    await g.start();
    await settle(3);
    assert.deepEqual(calls, []);
    assert.deepEqual(host.remembered, []);
    g.destroy();
  }
});

test('portsByModel: only a clear case', async () => {
  const { portsByModel } = await import('../js/devices/generic/port-match.js');
  const { getDevice } = await import('../js/devices/registry.js');
  const P = (i, o) => ({ inputs: i.map((name) => ({ name })), outputs: o.map((name) => ({ name })) });
  const protein = getDevice('waldorf-protein');
  assert.deepEqual(await portsByModel(protein, P(['Hub 1', 'Protein'], ['Protein', 'Hub 1'])), { input: 'Protein', output: 'Protein' });
  assert.equal(await portsByModel(protein, P(['Hub 1'], ['Protein'])), null, 'no input pairs with the output');
  assert.equal(await portsByModel(protein, P(['Protein'], ['Protein', 'Protein 2'])), null, 'two outputs name the model');
  assert.equal(await portsByModel(getDevice('korg-m1'), P(['Protein'], ['Protein'])), null, 'another model');
  assert.equal(await portsByModel(getDevice('korg-microx'), P(['microX 1 KEYBOARD', 'microX 1 SOUND'], ['microX 1 SOUND', 'microX 1 CTRL'])), null, 'two outputs of one unit');
  assert.deepEqual(await portsByModel(getDevice('roland-jp8080'), P(['JP-8080 1'], ['JP-8080'])), { input: 'JP-8080 1', output: 'JP-8080' }, 'a driver number at the end');
  for (const none of [[protein, null], [protein, P([], [])], [null, P(['Protein'], ['Protein'])]]) assert.equal(await portsByModel(...none), null);
});

test('port lists: they follow ports selected by something else, and what the person selected', async () => {
  const { portPicker } = await import('../js/core/ui/ports.js');
  const t = fakeReal(['A', 'B'], ['A', 'B']);
  t.access = {};
  const opened = [];
  t.open = (i, o) => { opened.push([i, o]); };
  const changes = [];
  const wrap = portPicker({ transport: t, onChange: (n) => changes.push(n) });
  const [inSel, outSel] = wrap.findAll((e) => e.tagName === 'SELECT');
  assert.equal(inSel.value, '');
  t.input = { name: 'B' }; t.output = { name: 'B' };
  t.emit('connection');
  assert.deepEqual([inSel.value, outSel.value], ['B', 'B'], 'the device selected its ports: the lists show them');
  change(outSel, 'A');
  assert.deepEqual(opened.pop(), ['i:B', 'o:A']);
  assert.deepEqual(changes.pop(), { input: 'B', output: 'A' });
  t.input = null; t.output = null;
  t.emit('connection');
  assert.deepEqual([inSel.value, outSel.value], ['', '']);
  wrap.destroy();
});

// ------------------------------------------------------------ the shell: last page, top bar, keyboard, drawer
function shellWith(pages, value = {}) {
  const el = () => document.createElement('div');
  return import('../js/shell/app.js').then(({ Shell }) => {
    const shell = Object.create(Shell.prototype);
    shell._handlers = new Map();
    const rendered = [];
    const dev = { value: { ...value }, updates: [], update(v) { this.updates.push(v); deep(this.value, v); } };
    shell.el = { view: el(), nav: el(), conn: el(), crumb: el(), app: el(), navToggle: el(), navScrim: el(), keyboard: el() };
    shell.renderNav = () => {};
    shell.renderTop = () => {};
    shell.device = {
      entry: { id: 'test-dev', model: 'Test', title: 'Maker Test' }, host: { device: dev }, page: null,
      instance: { pages, render: (k, main) => { if (k === 'broken') throw new Error('no such data'); rendered.push(k); main.append(k); return null; } },
    };
    return { shell, dev, rendered };
  });
}
const PAGES = [{ key: 'intro', label: 'Connect' }, { key: 'program', label: 'Program' }, { key: 'global', label: 'Global' }, { key: 'broken', label: 'Broken' }];

test('shell: the page shown is remembered for the next start; a page that is gone or fails is not', async () => {
  const hadLoc = [globalThis.location, globalThis.history];
  globalThis.location = { hash: '', search: '', pathname: '/' };
  globalThis.history = { replaceState(_a, _b, hash) { globalThis.location.hash = hash; } };
  const logged = console.error;
  console.error = () => {};
  try {
    const { shell, dev, rendered } = await shellWith(PAGES);
    shell.showDevicePage('program');
    assert.deepEqual(dev.value, { lastPage: 'program', lastPageLabel: 'Program', lastWorkPage: 'program' });
    assert.equal(location.hash, '#/d/test-dev/program');
    shell.showDevicePage('program');
    assert.equal(dev.updates.length, 1, 'nothing new: no write');
    shell.showDevicePage('intro');
    assert.deepEqual(dev.value, { lastPage: 'intro', lastPageLabel: 'Connect', lastWorkPage: 'program' }, 'Connect is not a work page');
    shell.showDevicePage('gone-with-the-update');
    assert.equal(rendered.at(-1), 'intro', 'a stored page that no longer exists: the first page');
    assert.equal(shell.device.page, 'intro');
    shell.showDevicePage('global');
    shell.showDevicePage('broken');
    assert.equal(dev.value.lastPage, 'global', 'a page that failed to open is not where the next start leads');
    assert.ok(shell.el.view.textContent.includes('Failed to open view'));
  } finally {
    console.error = logged;
    [globalThis.location, globalThis.history] = hadLoc;
    if (!hadLoc[0]) delete globalThis.location;
    if (!hadLoc[1]) delete globalThis.history;
  }
});

test('shell: the top bar shows a port name once, and says where a click leads', async () => {
  const { shell } = await shellWith(PAGES);
  const { Shell } = await import('../js/shell/app.js');
  shell.renderTop = Shell.prototype.renderTop;
  shell.real = { access: {} };
  shell.transport = shell.real;
  const conn = shell.el.conn;
  shell.real.input = { name: 'Protein' }; shell.real.output = { name: 'Protein' };
  shell.renderTop();
  assert.equal(conn.textContent, 'Protein');
  assert.match(conn.title, /^Input: Protein\. Output: Protein\. Open the Connect page of the Test\.$/);
  shell.real.input = { name: 'Hub In' };
  shell.renderTop();
  assert.equal(conn.textContent, 'Hub InProtein', 'the input, an arrow (an icon), the output: tests/polish-ui4-shell.test.js');
  shell.real.input = null;
  shell.renderTop();
  assert.equal(conn.textContent, '-Protein');
  shell.real.output = null;
  shell.renderTop();
  assert.equal(conn.textContent, 'No ports');
  shell.device = null;
  shell.real.access = null;
  shell.renderTop();
  assert.equal(conn.textContent, 'MIDI off');
  assert.match(conn.title, /Show the connected units on the device list\.$/);
});

test('shell: the connection in the top bar leads to the Connect page, or to the scan button of the device list', async () => {
  const { shell } = await shellWith(PAGES);
  const gone = [];
  shell.go = (hash) => gone.push(hash);
  shell.openConnection();
  assert.deepEqual(gone, ['#/d/test-dev/intro']);
  shell.device = null;
  shell.openConnection();
  assert.deepEqual(gone, ['#/d/test-dev/intro', '#/']);
  assert.equal(shell.homeFocus, 'scan');
});

test('shell: no device open, no audition keyboard (its computer keys play nothing)', async () => {
  const { shell } = await shellWith(PAGES);
  const { UX } = await import('../js/core/ux.js');
  assert.equal(UX.keyboardWithoutDevice, false, 'decision D9');
  shell.settings = { value: { keyboard: { show: true, computerKeys: true, octave: 3 } }, get: (k) => (k === 'keyboard.show' ? true : undefined) };
  shell.transport = { output: null };
  assert.equal(shell.keyboardOff(), false, 'a device is open');
  assert.equal(shell.keyboardApp().keyboardSettings().computerKeys, true);
  shell.applyKeyboardVisibility();
  assert.equal(shell.el.keyboard.hidden, false);
  shell.device = null;
  assert.equal(shell.keyboardOff(), true);
  assert.deepEqual(shell.keyboardApp().keyboardSettings(), { show: true, computerKeys: false, octave: 3 });
  assert.equal(shell.settings.value.keyboard.computerKeys, true, 'the setting itself stays');
  shell.applyKeyboardVisibility();
  assert.equal(shell.el.keyboard.hidden, true);
});

test('shell: the sidebar as a drawer, F6 between sidebar and page, Open Connect on a message', async () => {
  const { shell } = await shellWith(PAGES);
  const { toast } = await import('../js/core/ui/dom.js');
  const box = toastBox();
  const handlers = {};
  const hadWindow = globalThis.window;
  globalThis.window = { addEventListener: (t, fn) => { handlers[t] = fn; } };
  document.documentElement = document.createElement('html');
  document.activeElement = null;
  const { nav, view, navToggle, navScrim, app, keyboard } = shell.el;
  keyboard.getBoundingClientRect = () => ({ height: 150 });
  const focused = [];
  const item = document.createElement('button');
  nav.append(item);
  nav.offsetParent = null; // a narrow window: the sidebar is off the page
  nav.contains = (x) => x === item;
  nav.querySelector = () => item;
  item.focus = () => { focused.push('nav'); document.activeElement = item; };
  view.querySelectorAll = () => [];
  view.focus = () => { focused.push('page'); document.activeElement = view; };
  navToggle.focus = () => { focused.push('toggle'); };
  navScrim.hidden = true;
  const gone = [];
  shell.go = (hash) => gone.push(hash);
  shell.device.page = 'program';
  try {
    shell.startChrome();
    assert.equal(document.documentElement.style['--dock-h'], '150px', 'messages stand above the keyboard');
    keyboard.hidden = true;
    shell.dockHeight();
    assert.equal(document.documentElement.style['--dock-h'], '0px');

    navToggle.click();
    assert.ok(shell.navOpen && app.classList.contains('nav-open') && !navScrim.hidden);
    assert.equal(navToggle.getAttribute('aria-expanded'), 'true');
    navScrim.click();
    assert.ok(!shell.navOpen && !app.classList.contains('nav-open') && navScrim.hidden);

    const f6 = () => { const ev = { key: 'F6', preventDefault() {} }; handlers.keydown(ev); };
    f6();
    assert.ok(shell.navOpen, 'F6 opens the drawer');
    assert.deepEqual(focused, ['nav']);
    f6();
    assert.ok(!shell.navOpen);
    assert.deepEqual(focused, ['nav', 'page']);
    shell.toggleNav(true);
    handlers.keydown({ key: 'Escape', preventDefault() {} });
    assert.ok(!shell.navOpen);
    assert.equal(focused.at(-1), 'toggle', 'Esc closes the drawer; the focus is on its button again');

    // a message that names the Connect page
    const a = toast('No reply. Check the MIDI connection.', 'warn', 5);
    const btn = byText(a, 'button', 'Open Connect');
    assert.ok(btn, 'the way there is a button');
    btn.click();
    await settle(2);
    assert.deepEqual(gone, ['#/d/test-dev/intro']);
    assert.equal(byText(toast('Patch received', 'good', 5), 'button', 'Open Connect'), null, 'other messages have none');
    shell.device.page = 'intro';
    shell.onShellPage = false;
    assert.equal(byText(toast('Select the ports on the Connect page.', 'warn', 5), 'button', 'Open Connect'), null, 'not on the Connect page itself');
    shell.device = null;
    assert.equal(byText(toast('Select the ports on the Connect page.', 'warn', 5), 'button', 'Open Connect'), null, 'no device open');
    assert.ok(box.childNodes.length);
    await settle(4);
  } finally {
    if (hadWindow === undefined) delete globalThis.window; else globalThis.window = hadWindow;
    delete document.documentElement;
    delete document.activeElement;
  }
});

// ------------------------------------------------------------ core/ui/dom.js: messages
test('messages: buttons under the text, and messages that stay until closed', async () => {
  const { toast, toastRule } = await import('../js/core/ui/dom.js');
  const box = toastBox();
  const ran = [];
  const t = toast('Dump saved', 'good', 5, { actions: [{ label: 'Open', run: () => ran.push('open'), title: 'Open the dump' }] });
  const b = byText(t, 'button', 'Open');
  assert.equal(b.getAttribute('title'), 'Open the dump');
  b.click();
  await settle(2);
  assert.deepEqual(ran, ['open']);
  assert.ok(!box.childNodes.includes(t), 'a click closes the message');

  const plain = toast('Gone soon', 'info', 5);
  assert.equal(byText(plain, 'button', ''), null, 'no button without an action');
  await settle(4);
  assert.ok(!box.childNodes.includes(plain), 'a plain message leaves by itself');

  const e1 = toast('Error one', 'bad', 5, { sticky: true });
  await settle(4);
  assert.ok(box.childNodes.includes(e1), 'an error stays');
  assert.equal(e1.dataset.sticky, 'Error one');
  const again = toast('Error one', 'bad', 5, { sticky: true });
  assert.ok(!box.childNodes.includes(e1) && box.childNodes.includes(again), 'the same text takes the place of the first');
  toast('Error two', 'bad', 5, { sticky: true });
  toast('Error three', 'bad', 5, { sticky: true });
  toast('Error four', 'bad', 5, { sticky: true });
  assert.deepEqual(box.childNodes.map((x) => x.dataset.sticky), ['Error two', 'Error three', 'Error four'], 'at most three: the oldest goes');
  const close = box.childNodes[0].findAll((x) => x.classList.contains('toast-close'))[0];
  assert.equal(close.getAttribute('aria-label'), 'Close');
  close.click();
  assert.equal(box.childNodes.length, 2);

  // a rule adds a button to every message with a fitting text; a rule that throws is left out
  const off = toastRule((text) => (/needle/.test(text) ? { actions: [{ label: 'Find', run: () => ran.push('find') }] } : null));
  const offBad = toastRule(() => { throw new Error('a broken rule'); });
  const m = toast('A needle here', 'info', 5, { actions: [{ label: 'Find', run: () => ran.push('own') }] });
  assert.equal(m.findAll((x) => x.tagName === 'BUTTON').length, 1, 'the same label once');
  assert.ok(byText(toast('Another needle', 'info', 5), 'button', 'Find'));
  assert.equal(byText(toast('Hay', 'info', 5), 'button', 'Find'), null);
  off(); offBad();
  assert.equal(byText(toast('A needle again', 'info', 5), 'button', 'Find'), null, 'the rule is gone');
  await settle(4);
});

// ------------------------------------------------------------ core/ui/controls.js: knobs and faders by keyboard
test('knob: a slider for the keyboard (arrows, Page keys, Home / End, Enter types, Delete resets)', async () => {
  const { knob } = await import('../js/core/ui/controls.js');
  const seen = [];
  const k = knob({ label: 'Cutoff', value: 50, min: 0, max: 99, onChange: (v) => seen.push(v), reset: () => 64 });
  assert.equal(k.getAttribute('role'), 'slider');
  assert.equal(k.getAttribute('tabindex'), '0');
  assert.equal(k.getAttribute('aria-label'), 'Cutoff');
  assert.deepEqual([k.getAttribute('aria-valuemin'), k.getAttribute('aria-valuemax'), k.getAttribute('aria-valuenow'), k.getAttribute('aria-valuetext')], ['0', '99', '50', '50']);
  assert.ok(key(k, 'ArrowRight').defaultPrevented, 'the page does not scroll');
  key(k, 'ArrowUp'); key(k, 'ArrowLeft'); key(k, 'ArrowDown');
  assert.deepEqual(seen, [51, 52, 51, 50]);
  key(k, 'PageUp'); key(k, 'PageDown'); key(k, 'End'); key(k, 'End'); key(k, 'Home');
  assert.deepEqual(seen.slice(4), [60, 50, 99, 0], 'a tenth of the range; the limits; no message without a change');
  key(k, 'Delete');
  assert.equal(seen.at(-1), 64, 'the default value');
  key(k, 'Backspace');
  assert.equal(seen.length, 9, 'already there');
  assert.equal(k.getAttribute('aria-valuenow'), '64');
  // keys with Ctrl / Alt, other keys and keys typed in the value box are not the knob's
  const n = seen.length;
  assert.ok(!key(k, 'ArrowUp', { ctrlKey: true }).defaultPrevented);
  assert.ok(!key(k, 'a').defaultPrevented);
  assert.equal(seen.length, n);
  // Enter: type a value; the focus returns to the knob
  let focus = 0;
  k.focus = () => { focus++; };
  key(k, 'Enter');
  const inp = k.findAll((e) => e.tagName === 'INPUT')[0];
  assert.ok(inp, 'a text box in place of the value');
  inp.value = '7';
  key(inp, 'ArrowUp');
  assert.equal(seen.length, n, 'the arrow keys belong to the text box now');
  key(inp, 'Enter');
  assert.equal(seen.at(-1), 7);
  assert.equal(focus, 1);
  assert.equal(k.findAll((e) => e.tagName === 'INPUT').length, 0);

  // wide ranges: a coarse step, Shift a single one
  const w = knob({ label: 'Wide', value: 0, min: 0, max: 16383, onChange: () => {} });
  key(w, 'ArrowUp');
  assert.equal(w.getAttribute('aria-valuenow'), '82');
  key(w, 'ArrowUp', { shiftKey: true });
  assert.equal(w.getAttribute('aria-valuenow'), '83');

  // read only: no tab stop, no keys; no default known: Delete does nothing
  const ro = knob({ label: 'Meter', value: 5, min: 0, max: 9, readOnly: true, onChange: () => assert.fail('read only') });
  assert.equal(ro.getAttribute('tabindex'), '-1');
  assert.equal(ro.getAttribute('aria-readonly'), 'true');
  key(ro, 'ArrowUp');
  const plain = knob({ label: 'No default', value: 5, min: 0, max: 9, onChange: () => assert.fail('no default') });
  assert.ok(!key(plain, 'Delete').defaultPrevented);
});

test('fader: the same names for assistive software, Delete resets', async () => {
  const { fader } = await import('../js/core/ui/controls.js');
  const seen = [];
  const f = fader({ label: 'Level', value: 10, min: 0, max: 127, onChange: (v) => seen.push(v), reset: 100 });
  const track = cls(f, 'f-track')[0];
  assert.equal(track.getAttribute('role'), 'slider');
  assert.equal(track.getAttribute('aria-label'), 'Level');
  assert.deepEqual([track.getAttribute('aria-valuemin'), track.getAttribute('aria-valuemax'), track.getAttribute('aria-valuenow')], ['0', '127', '10']);
  key(track, 'ArrowUp'); key(track, 'Delete'); key(track, 'Home'); key(track, 'End');
  assert.deepEqual(seen, [11, 100, 0, 127]);
  assert.equal(track.getAttribute('aria-valuenow'), '127');
});

// ------------------------------------------------------------ views/editor.js: where the person was on a page
const sec = (k) => ({ key: k, label: k.toUpperCase() });
function pageObject(extra = {}) {
  return {
    key: 'patch', label: 'Patch', size: 4, init: () => Uint8Array.from([9, 0, 0, 0]),
    params: ['a', 'b', 'c'].map((s, i) => ({ key: `${s}1`, label: `${s.toUpperCase()} one`, group: s.toUpperCase(), section: s, offset: i, min: 0, max: 127 })),
    sections: ['a', 'b', 'c'].map(sec),
    ...extra,
  };
}
function editorG(obj, value) {
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { [obj.key]: obj.init() }, slotNames: {},
    loadedKeys: new Set([obj.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
    setSlotName(k, bank, slot, name) { (this.slotNames[k] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', k); },
  });
  if (value) g.host = { device: { value, updates: [], update(v) { this.updates.push(v); deep(this.value, v); } } };
  return g;
}
const tabGroup = (root) => root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0];
const pickTab = (root, k) => { const ev = new Event('wa-tab-show'); ev.detail = { name: k }; tabGroup(root).dispatchEvent(ev); };
const cards = (root) => cls(root, 'card').map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent);

test('editor page: the section comes back in the next session; only the person\'s own pick is stored', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const obj = pageObject();
  const value = {};
  let g = editorG(obj, value);
  let root = document.createElement('div');
  let v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.deepEqual(cards(root), ['A'], 'the first section at first');
  assert.equal(g.host.device.updates.length, 0, 'opening a page stores nothing');
  pickTab(root, 'b');
  await settle(2);
  assert.deepEqual(cards(root), ['B']);
  assert.deepEqual(value, { views: { patch: { section: 'b' } } });
  root.scrollTop = 240;
  v.destroy();
  assert.deepEqual(value, { views: { patch: { section: 'b' } } }, 'the scroll position is for this session only');
  assert.deepEqual(g.viewState.patch, { section: 'b', scroll: 240, at: 'b' });

  // the same session, the page opened again: section and scroll position
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.deepEqual(cards(root), ['B']);
  assert.equal(root.scrollTop, 240);
  v.destroy();

  // the next session (a new context, the stored settings)
  g = editorG(obj, value);
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.deepEqual(cards(root), ['B']);
  assert.ok(!root.scrollTop, 'no scroll position from another session');
  assert.equal(g.host.device.updates.length, 0);
  v.destroy();

  // a stored section that this version no longer has: the first one, and no error
  g = editorG(obj, { views: { patch: { section: 'removed', bank: 99 } } });
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.deepEqual(cards(root), ['A']);
  v.destroy();

  // a context without settings (tests, tools): the page still opens
  g = editorG(obj, null);
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, obj);
  pickTab(root, 'c');
  await settle(2);
  assert.deepEqual(cards(root), ['C']);
  v.destroy();
});

test('editor page: the bank of the slot list comes back; one that is gone leaves the first', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const slots = { banks: [[0, 'Internal'], [1, 'Card']], count: 4, names: () => ['One', 'Two', 'Three', 'Four'] };
  const obj = pageObject({ slots });
  const value = {};
  let g = editorG(obj, value);
  let root = document.createElement('div');
  let v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const bankSel = (r) => r.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Internal') && e.textContent.includes('Card'))[0];
  assert.equal(bankSel(root).value, '0');
  change(bankSel(root), '1');
  await settle(2);
  assert.deepEqual(value, { views: { patch: { bank: 1 } } });
  v.destroy();
  g = editorG(obj, value);
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.equal(bankSel(root).value, '1');
  v.destroy();
  g = editorG(pageObject({ slots: { ...slots, banks: [[0, 'Internal']] } }), value);
  root = document.createElement('div');
  v = editorView(root, g, { autoFetch: false }, g.def.objects[0]);
  await settle(2);
  assert.ok(root.textContent.includes('One'), 'the first bank is shown');
  v.destroy();
});

test('editor page: head row, tabs and body are separate parts; an action that removes data is drawn as one', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const act = (label, more = {}) => ({ label, run() {}, ...more });
  const obj = pageObject({ actions: [act('Initialize patch'), act('Delete all'), act('Erase card'), act('Format card'), act('Compare'), act('Delete nothing', { danger: false }), act('Tidy', { danger: true })] });
  const g = editorG(obj, {});
  const root = document.createElement('div');
  const v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const [stick, top] = root.childNodes;
  assert.ok(stick.classList.contains('obj-stick') && top.classList.contains('obj-top'));
  assert.ok(stick.findAll((e) => e.tagName === 'H1')[0].textContent.startsWith('Patch'), 'the title and the actions stay in view');
  assert.equal(cls(root, 'obj-bar').length, 1);
  assert.ok(!cls(stick, 'obj-bar').length && tabGroup(cls(root, 'obj-bar')[0]), 'the tabs are under the head row');
  const danger = (label) => byText(stick, 'button', label).classList.contains('danger');
  assert.deepEqual(['Initialize patch', 'Delete all', 'Erase card', 'Format card', 'Compare', 'Delete nothing', 'Tidy'].map(danger), [true, true, true, true, false, false, true]);
  v.destroy();
});

test('editor page: opened before the unit was connected, it reads its sound once the connection is there', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  toastBox();
  let reads = 0;
  const obj = pageObject({ fetch: async () => { reads++; return Uint8Array.from([1, 2, 3, 4]); } });
  const g = editorG(obj, {});
  g.loadedKeys.clear();
  const root = document.createElement('div');
  const v = editorView(root, g, {}, obj);
  await settle(3);
  assert.equal(reads, 0, 'no ports: nothing is asked');
  g.connected = true;
  g.emit('standard-loaded'); // module.js loadStandard(): the reads of a connection are done
  await settle(4);
  assert.equal(reads, 1);
  assert.deepEqual([...g.objectData.patch], [1, 2, 3, 4]);
  g.emit('standard-loaded');
  await settle(3);
  assert.equal(reads, 1, 'once');
  v.destroy();

  // a page closed before the connection came reads nothing
  const g2 = editorG(obj, {});
  g2.loadedKeys.clear();
  const v2 = editorView(document.createElement('div'), g2, {}, obj);
  await settle(2);
  v2.destroy();
  g2.connected = true;
  g2.emit('standard-loaded');
  await settle(3);
  assert.equal(reads, 1);
  await settle(4);
});

// ------------------------------------------------------------ the device list
const homeShell = (more = {}) => ({ on: () => () => {}, go(hash) { this.gone.push(hash); }, gone: [], navs: 0, renderNav() { this.navs++; }, ...more });
const openHome = async (shell) => { const { homeView, loadPlanned } = await import('../js/shell/home.js'); await loadPlanned(); const root = document.createElement('div'); const view = homeView(root, shell); return { root, view }; };

test('device list: the first run names the first step; after the first use, Continue', async () => {
  const { UX } = await import('../js/core/ux.js');
  const { Settings, rememberDevice, saveConnected } = await import('../js/core/settings.js');
  kept.clear();
  const hadLoc = globalThis.location;
  const went = [];
  globalThis.location = { pathname: '/', assign: (u) => went.push(u) };
  try {
    let shell = homeShell({ ux: UX });
    let { root } = await openHome(shell);
    const first = cls(root, 'first-run')[0];
    assert.ok(first, 'the Start card');
    assert.ok(first.textContent.includes('Connect a unit to the computer and switch it on. Then click Find my units.'));
    assert.deepEqual(first.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent), ['Find my units', 'Select a device', 'Try demo mode']);
    assert.ok(!root.textContent.includes('Recent') && !cls(root, 'continue').length);
    assert.equal(root.findAll((e) => e.dataset.scan).length, 1, 'one scan button: the Connected card waits');
    byText(first, 'button', 'Try demo mode').click();
    assert.deepEqual(went, [`?demo#/d/${UX.simulatedDeviceId}`]);
    assert.ok(!root.textContent.includes('Leave demo mode'));

    // demo mode: said on the page with the way out; no offer of itself; the switch of decision D8
    ({ root } = await openHome(homeShell({ ux: UX, demo: true })));
    assert.ok(!byText(root, 'button', 'Try demo mode'));
    byText(root, 'button', 'Leave demo mode').click();
    assert.equal(went.at(-1), '/#/');
    ({ root } = await openHome(homeShell({ ux: { ...UX, simulatedDevice: false } })));
    assert.ok(cls(root, 'first-run')[0] && !byText(root, 'button', 'Try demo mode'));

    // a scan was made: the Connected card instead
    saveConnected({ at: 1, devices: [] });
    ({ root } = await openHome(homeShell({ ux: UX })));
    assert.ok(!cls(root, 'first-run').length && root.textContent.includes('No known device answered.'));
    kept.delete('midimaster.connected');

    // a device was opened: Continue leads to the page it showed last, when its ports are remembered
    rememberDevice('korg-m1');
    const dev = new Settings().device('korg-m1', {});
    dev.update({ lastPage: 'program', lastPageLabel: 'Program' });
    shell = homeShell({ ux: UX });
    ({ root } = await openHome(shell));
    assert.ok(!cls(root, 'first-run').length);
    let go = cls(root, 'continue')[0];
    assert.equal(go.textContent, 'Continue: M1', 'no ports remembered: its Connect page');
    go.click();
    assert.deepEqual(shell.gone, ['#/d/korg-m1']);
    dev.update({ output: 'M1' });
    shell = homeShell({ ux: UX });
    ({ root } = await openHome(shell));
    go = cls(root, 'continue')[0];
    assert.equal(go.textContent, 'Continue: M1, Program');
    go.click();
    assert.deepEqual(shell.gone, ['#/d/korg-m1/program']);
    shell = homeShell({ ux: { ...UX, resumeLastPage: false } });
    ({ root } = await openHome(shell));
    assert.equal(cls(root, 'continue')[0].textContent, 'Continue: M1', 'decision D11 switched off');
    // a recent device that left the list: no Continue, no error
    kept.set('midimaster.recent', JSON.stringify(['no-such-device']));
    ({ root } = await openHome(homeShell({ ux: UX })));
    assert.ok(!cls(root, 'continue').length);
  } finally {
    if (hadLoc === undefined) delete globalThis.location; else globalThis.location = hadLoc;
    kept.clear();
  }
});

test('device list: My devices (the star, the card menu), kept between sessions', async () => {
  const { pinnedDevices } = await import('../js/core/settings.js');
  kept.clear();
  const shell = homeShell();
  let { root } = await openHome(shell);
  assert.ok(!root.textContent.includes('My devices'));
  const starOf = (r, id) => r.findAll((e) => e.classList.contains('dev-pin') && e.dataset.id === id);
  const star = starOf(root, 'korg-m1')[0];
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  assert.equal(star.getAttribute('aria-label'), 'Add to My devices');
  assert.equal(star.getAttribute('tabindex'), '-1', 'not a tab stop in the long list');
  star.click();
  assert.deepEqual(pinnedDevices(), ['korg-m1']);
  assert.deepEqual(shell.gone, [], 'the star does not open the device');
  assert.equal(shell.navs, 1, 'the sidebar follows');
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.equal(star.title, 'Remove from My devices');
  const mine = byText(root, 'h2', 'My devices').parentNode.parentNode.parentNode;
  assert.equal(cls(mine, 'dev-card').length, 1);
  assert.equal(starOf(mine, 'korg-m1')[0].getAttribute('tabindex'), null, 'a tab stop on the few cards of My devices');
  cls(mine, 'dev-card')[0].click();
  assert.deepEqual(shell.gone, ['#/d/korg-m1']);

  // the card's menu does the same (keyboard: the menu key)
  const dx = root.findAll((e) => e.classList.contains('dev-card') && e.parentNode.findAll((x) => x.dataset.id === 'yamaha-dx7').length)[0];
  const ev = new Event('contextmenu');
  dx.dispatchEvent(ev);
  assert.ok(ev.defaultPrevented);
  const menu = document.body.findAll((e) => e.tagName === 'WA-DROPDOWN').pop();
  const entry = byText(menu, 'wa-dropdown-item', 'Add to My devices');
  entry.click();
  await settle(2);
  assert.deepEqual(pinnedDevices(), ['korg-m1', 'yamaha-dx7']);

  // the next session
  ({ root } = await openHome(homeShell()));
  const again = byText(root, 'h2', 'My devices').parentNode.parentNode.parentNode;
  assert.deepEqual(cls(again, 'dev-model').map((e) => e.textContent), ['M1', 'DX7']);
  starOf(again, 'korg-m1')[0].click();
  assert.deepEqual(pinnedDevices(), ['yamaha-dx7']);
  // a pinned device that left the list is not shown
  kept.set('midimaster.pinned', JSON.stringify(['no-such-device']));
  ({ root } = await openHome(homeShell()));
  assert.ok(!root.textContent.includes('My devices'));
  kept.clear();
});

test('device list: filters are kept between sessions, said beside the count, and cleared with one button', async () => {
  kept.clear();
  let { root } = await openHome(homeShell());
  const mark = (r) => cls(r, 'filter-mark')[0];
  const count = (r) => Number(/^(\d+) of/.exec(mark(r).parentNode.findAll((e) => e.classList.contains('muted')).map((e) => e.textContent).find((t) => / of \d+ devices/.test(t)))[1]);
  const makerSel = (r) => r.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All makers'))[0];
  const search = (r) => r.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
  assert.equal(mark(root).hidden, true);
  const all = count(root);
  change(makerSel(root), 'Korg');
  assert.equal(mark(root).hidden, false);
  assert.ok(mark(root).textContent.includes('Filtered'));
  const korg = count(root);
  assert.ok(korg > 0 && korg < all);

  // the next session: the same filter, and it is said
  ({ root } = await openHome(homeShell()));
  assert.equal(makerSel(root).value, 'Korg');
  assert.equal(count(root), korg);
  assert.equal(mark(root).hidden, false);
  const q = search(root);
  q.value = 'no device has this text';
  q.dispatchEvent(new Event('input'));
  assert.equal(count(root), 0);
  byText(mark(root), 'button', 'Clear filters').click();
  assert.equal(count(root), all);
  assert.equal(mark(root).hidden, true);
  assert.equal(q.value, '');
  assert.equal(makerSel(root).value, '');
  ({ root } = await openHome(homeShell()));
  assert.equal(count(root), all, 'cleared for the next session too');

  // stored values that are no longer choices would hide devices unseen: dropped
  kept.set('midimaster.homeFilter', JSON.stringify({ q: 5, maker: 'A maker that left', type: 'no-type', status: 'no-status' }));
  ({ root } = await openHome(homeShell()));
  assert.equal(count(root), all);
  assert.equal(mark(root).hidden, true);
  kept.clear();
});

// ------------------------------------------------------------ the Head Library page
test('Head Library page: filters are kept between sessions and said; a value no patch has any more is dropped', async () => {
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const { dataPatch } = await import('../js/devices/patches.js');
  const { getDevice } = await import('../js/devices/registry.js');
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  kept.clear();
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const sub = await lib.createSub('Test sounds');
  const syx = (n) => [Uint8Array.from([0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, 0x09, 0, 0, 0, n, 0xf7])];
  await lib.addPatches(sub, [dataPatch(getDevice('roland-jp8080'), 'Motion A', syx(1)), dataPatch(getDevice('roland-jp8000'), 'Motion B', syx(2))]);
  const shell = { mainLibrary: async () => lib, error: (e) => { throw e; }, go() {} };
  const open = async () => { const root = document.createElement('div'); const view = mainLibraryView(root, shell); await settle(); return { root, view }; };
  const table = (r) => cls(r, 'ml-table')[0];
  // the patch browser is before the sub-libraries (polish stage 1b), so its device list is the first of the two
  const devSel = (r) => r.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All devices'))[0];
  const mark = (r) => cls(r, 'filter-mark')[0];

  let { root, view } = await open();
  assert.ok(table(root).textContent.includes('Motion A') && table(root).textContent.includes('Motion B'));
  assert.ok(!mark(root));
  change(devSel(root), 'roland-jp8000');
  await settle();
  assert.ok(mark(root).textContent.includes('Filtered'));
  assert.equal(JSON.parse(kept.get('midimaster.mainlibFilter')).device, 'roland-jp8000');
  view.destroy?.();

  ({ root, view } = await open());
  assert.equal(devSel(root).value, 'roland-jp8000', 'the next session: the same filter');
  assert.ok(mark(root), 'and it is said');
  byText(mark(root), 'button', 'Clear filters').click();
  await settle();
  assert.ok(!mark(root));
  assert.equal(devSel(root).value, '');
  assert.equal(JSON.parse(kept.get('midimaster.mainlibFilter')).device, '');
  view.destroy?.();

  kept.set('midimaster.mainlibFilter', JSON.stringify({ device: 'yamaha-dx7', kind: 7, extra: 'x', q: '' }));
  ({ root, view } = await open());
  assert.ok(table(root).textContent.includes('Motion A') && table(root).textContent.includes('Motion B'), 'no patch of that device: the filter is dropped');
  assert.ok(!mark(root));
  view.destroy?.();
  kept.clear();
});

// ------------------------------------------------------------ the Connect page
test('Connect page: connected, it names the next step (the page used last, else the first after Connect)', async () => {
  const { introView } = await import('../js/devices/generic/views/intro.js');
  const hadLoc = globalThis.location;
  const went = [];
  globalThis.location = { pathname: '/app/', assign: (u) => went.push(u) };
  try {
    const { g, host } = await context('korg-ms2000', { demo: true });
    g.pages = [{ key: 'intro', label: 'Connect' }, { key: 'program', label: 'Program' }, { key: 'global', label: 'Global' }];
    let on = false; // g.connected: an output port is open (a simulated unit has one from the start)
    assert.ok(g.connected);
    Object.defineProperty(g, 'connected', { configurable: true, get: () => on });
    const root = document.createElement('div');
    let v = introView(root, g);
    const next = () => cls(root, 'intro-next')[0];
    assert.equal(next().childNodes.length, 0, 'no port open: no next step');
    on = true;
    g.transport.emit('connection');
    assert.equal(next().findAll((e) => e.tagName === 'BUTTON')[0].textContent, 'Open Program');
    assert.ok(next().textContent.includes('Ports selected.'));
    g.identityReply = { raw: [] };
    g.emit('identity', null);
    assert.ok(next().textContent.includes('Connected: the unit answers.'));
    next().findAll((e) => e.tagName === 'BUTTON')[0].click();
    assert.deepEqual(host.navs, ['program']);
    // demo mode is said here too, with the way out
    byText(root, 'button', 'Leave demo mode').click();
    assert.deepEqual(went, ['/app/#/d/korg-ms2000']);
    v.destroy();

    // the page used last comes first; a stored page that is gone, or Connect itself, leaves the first one
    for (const [last, label] of [['global', 'Open Global'], ['removed', 'Open Program'], ['intro', 'Open Program']]) {
      host.device.value.lastWorkPage = last;
      const r = document.createElement('div');
      v = introView(r, g);
      assert.equal(cls(r, 'intro-next')[0].findAll((e) => e.tagName === 'BUTTON')[0].textContent, label, last);
      v.destroy();
    }
    // a device with one page only has no next step
    g.pages = [{ key: 'intro', label: 'Connect' }];
    const r = document.createElement('div');
    v = introView(r, g);
    assert.equal(cls(r, 'intro-next')[0].childNodes.length, 0);
    v.destroy();
    g.destroy();
  } finally {
    if (hadLoc === undefined) delete globalThis.location; else globalThis.location = hadLoc;
  }
});

// ------------------------------------------------------------ Branch Library: rename in place
test('Branch Library: F2 or Rename puts a text box where the name is; Enter keeps, Esc leaves', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const { getDevice, loadDef } = await import('../js/devices/registry.js');
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  toastBox();
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const bytes = Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  const entries = [{ id: 1, device: 'korg-ms2000', name: 'First dump', bytes, created: 2, notes: '' }, { id: 2, device: 'korg-ms2000', name: 'Second dump', bytes, created: 1, notes: '' }];
  const updates = [];
  const library = { list: async () => entries.map((e) => ({ ...e })), update: async (id, patch) => { updates.push([id, patch]); Object.assign(entries.find((e) => e.id === id), patch); } };
  const g = {
    entry: getDevice('korg-ms2000'), def: await loadDef('korg-ms2000'), ctx: { deviceId: 0, channel: 0, data: {} }, connected: false, cannot: () => null,
    host: { library, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
    transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3125 }, send: async () => ({ at: null }) },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {}, setBusy() {},
  };
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  const rowOf = (name) => byText(root, 'tr', name);
  const box = () => cls(root, 'rename-box')[0];
  assert.ok(!box());
  const before = document.body.childNodes.length;

  // the Rename button: a text box with the name, no dialog
  byText(rowOf('First dump'), 'button', 'Rename').click();
  await settle(2);
  assert.equal(box().value, 'First dump');
  assert.equal(box().getAttribute('aria-label'), 'Name of First dump');
  assert.equal(document.body.childNodes.length, before, 'no dialog');
  box().value = '  Factory bank A  ';
  assert.ok(key(box(), 'Enter').defaultPrevented);
  await settle();
  assert.deepEqual(updates, [[1, { name: 'Factory bank A' }]]);
  assert.ok(!box() && rowOf('Factory bank A') && !rowOf('First dump'));

  // F2 in the row; Esc leaves the name as it was
  key(rowOf('Second dump'), 'F2');
  await settle(2);
  assert.equal(box().value, 'Second dump');
  box().value = 'Typed, then left';
  key(box(), 'Escape');
  await settle();
  assert.ok(!box() && rowOf('Second dump'));
  assert.equal(updates.length, 1);

  // an empty name, or the same name, changes nothing; leaving the box keeps what was typed
  key(rowOf('Second dump'), 'F2');
  await settle(2);
  box().value = '   ';
  key(box(), 'Enter');
  await settle();
  assert.equal(updates.length, 1);
  key(rowOf('Second dump'), 'F2');
  await settle(2);
  box().value = 'Left by Tab';
  box().dispatchEvent(new Event('blur'));
  await settle();
  assert.deepEqual(updates[1], [2, { name: 'Left by Tab' }]);

  // the open entry: its name in the list is the way to rename it, and its card follows the new name
  byText(rowOf('Left by Tab'), 'button', 'Open').click();
  await settle();
  const link = rowOf('Left by Tab').findAll((e) => e.dataset.name === '2')[0];
  assert.equal(link.getAttribute('title'), 'Rename (F2)');
  link.click();
  await settle(2);
  box().value = 'Open and renamed';
  key(box(), 'Enter');
  await settle();
  assert.deepEqual(updates[2], [2, { name: 'Open and renamed' }]);
  assert.ok(!root.textContent.includes('Left by Tab'), 'no place shows the old name');
  view.destroy();
});

// ------------------------------------------------------------ the frame and the style sheet
test('the frame: skip link, menu button, the connection as a link, the page as a focus target', () => {
  const html = read('index.html');
  assert.match(html, /<button class="skip-link" id="skip-link" type="button">Skip to the page<\/button>/);
  assert.ok(html.indexOf('id="skip-link"') < html.indexOf('id="app"'), 'the first tab stop');
  assert.match(html, /id="btn-nav"[^>]*title="Show the list of pages"[^>]*aria-controls="nav"/);
  assert.match(html, /id="btn-nav"[^>]*><wa-icon name="bars" label="Pages">/, 'the icon carries the name of the button');
  assert.match(html, /id="btn-nav"[^>]*aria-expanded="false"/);
  assert.match(html, /id="conn-status"[^>]*role="link"[^>]*tabindex="0"|id="conn-status"[^>]*tabindex="0"[^>]*role="link"/);
  assert.match(html, /<main[^>]*id="view"[^>]*tabindex="-1"/);
  assert.match(html, /id="nav-scrim"[^>]*hidden/);
});

test('the style sheet: rules that were missing, both themes, narrow windows', () => {
  const css = read('css/app.css');
  const rule = (sel) => { const i = css.indexOf(`${sel} {`); assert.ok(i >= 0, `a rule for ${sel}`); return css.slice(i, css.indexOf('}', i)); };
  // the quiet button of the groove toolbars had a class without a rule
  assert.match(rule('.btn.ghost'), /background:\s*transparent/);
  assert.match(rule('.btn.ghost'), /border-color:\s*var\(--line\)/, 'still a button to the eye');
  // cells of the step grids keep an edge in both themes
  assert.match(css, /--cell-line:/);
  for (const sel of ['.dg-cell', '.trrec-step', '.pg-cell']) assert.ok(new RegExp(`\\${sel}[^{]*\\{[^}]*var\\(--cell-line`).test(css), `${sel} has an edge`);
  // messages stand above the audition keyboard
  assert.match(css, /var\(--dock-h, 0px\)/);
  // the head of an editor page stays in view, flush with the top of the scrolling view; several rows scroll
  assert.match(rule('.obj-stick'), /position:\s*sticky/);
  assert.match(rule('.obj-stick'), /top:\s*calc\(-1 \* var\(--main-pt/);
  assert.match(rule('.obj-stick.loose'), /position:\s*static/);
  assert.match(rule('.obj-bar'), /position:\s*sticky/);
  // 1100 px and less: the slot list goes under the cards; 900 px and less: the sidebar is a drawer
  const narrow = css.slice(css.indexOf('@media (max-width: 1100px)'));
  assert.match(narrow, /\.editor-split > \.grow\s*\{[^}]*flex:\s*1 1 100%/);
  const drawer = css.slice(css.indexOf('@media (max-width: 900px)'));
  assert.match(drawer, /\.nav-toggle/);
  assert.match(drawer, /#app\.nav-open \.sidebar/);
  // a card ends where its content ends; the separator of the breadcrumb is quiet
  assert.match(rule('.grid'), /align-items:\s*start/);
  assert.match(rule('.crumb .crumb-sep'), /color:\s*var\(--muted\)/);
  // keyboard focus is visible on the new parts
  for (const sel of ['.knob:focus-visible', '.skip-link:focus', '.conn:focus-visible', '.dev-pin:focus-visible']) assert.ok(css.includes(sel), `${sel}`);
});
