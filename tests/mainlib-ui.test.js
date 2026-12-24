// The Head Library page and the Branch Library's Head Library panel, rendered on a fake DOM.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, change, openDialog } from './helpers/fakedom.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { patchFromObject, dataPatch } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

async function setup() {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const e80 = getDevice('roland-jp8080');
  const e00 = getDevice('roland-jp8000');
  const named = (obj, name) => { const d = obj.init(); for (let i = 0; i < 16; i++) d[i] = (name.padEnd(16).charCodeAt(i)); return d; };
  const o80 = jp80.objects.find((o) => o.key === 'patch');
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const p80 = patchFromObject(e80, jp80, o80, named(o80, 'BA Eighty'));
  const p00 = patchFromObject(e00, jp00, o00, named(o00, 'PD Thousand'));
  const data = dataPatch(e80, 'Motion A', [Uint8Array.from([0xf0, 0x41, 0x10, 0x00, 0x06, 0x12, 0x09, 0, 0, 0, 0x77, 0xf7])]);
  const sub = await lib.createSub('Test sounds');
  await lib.addPatches(sub, [p80, p00, data]);
  return { lib, sub, jp80, jp00, e80, e00, p80, p00, data };
}

test('Head Library page: lists, opens, edits and deletes patches', async () => {
  const { lib, sub, p80, p00 } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const errors = [];
  const shell = { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} };
  const root = document.createElement('div');
  const view = mainLibraryView(root, shell);
  await settle();
  const t = root.textContent;
  assert.ok(t.includes('Sub-libraries') && t.includes('Test sounds'), 'sub-library listed');
  assert.ok(t.includes('BA Eighty') && t.includes('PD Thousand') && t.includes('Motion A'), 'patches listed');
  assert.ok(t.includes('cannot save to a folder'), 'no folder picker here (Node): the library stays in the browser');

  // open a patch: its settings and where it loads
  byText(root, 'tr', 'BA Eighty').click();
  await settle(20);
  const detail = root.findAll((e) => e.classList.contains('ml-detail'))[0];
  assert.ok(!detail.hidden);
  assert.ok(detail.textContent.includes('OSC1 waveform'), 'settings shown');
  assert.ok(detail.textContent.includes('JP-8080') && detail.textContent.includes('JP-8000 (translated)'), `loads into: ${detail.textContent.slice(0, 400)}`);

  // set the category by hand
  const catSel = detail.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Synth Bass'))[0];
  change(catSel, 'bright-pad');
  byText(detail, 'button', 'Save changes').click();
  await settle();
  const saved = await lib.getPatch(sub, p80.id);
  assert.equal(saved.category.id, 'bright-pad');
  assert.equal(saved.category.source, 'manual');

  // filter by device
  const devSel = root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All devices'))[0]; // the patch browser's: the first (the sub-library search under it has one too)
  change(devSel, 'roland-jp8000');
  await settle();
  const table = root.findAll((e) => e.classList.contains('ml-table'))[0];
  assert.ok(table.textContent.includes('PD Thousand') && table.textContent.includes('BA Eighty'), 'the JP-8000 and the compatible JP-8080 (the user, 2026-12-03)');
  change(root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All kinds'))[0], 'patch');
  await settle();
  assert.ok(!root.findAll((e) => e.classList.contains('ml-table'))[0].textContent.includes('Motion A'), 'filtered by kind as well');
  change(root.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All kinds'))[0], '');
  change(devSel, '');
  await settle();

  // select one row and delete it with the bulk bar
  const row = byText(root, 'tr', 'PD Thousand');
  change(row.findAll((e) => e.tagName === 'INPUT')[0], true);
  await settle();
  byText(root, 'button', 'Delete').click();
  await answer('Delete');
  await settle(10);
  assert.ok(!(await lib.getSub(sub)).patches.some((r) => r.id === p00.id), 'deleted');
  assert.ok(!root.textContent.includes('PD Thousand'));

  // drop a .syx file: it becomes a new sub-library named after it, with a report
  const { jp80 } = await setup();
  const o80 = jp80.objects.find((o) => o.key === 'patch');
  const d = o80.init();
  d.set([...'LD Dropped      '].map((c) => c.charCodeAt(0)));
  const syx = o80.slots.store(0, 3, { deviceId: 0x10 }, d).flatMap((m) => [...m]);
  const drop = root.findAll((e) => e.classList.contains('dropzone'))[0];
  const ev = new Event('drop');
  ev.dataTransfer = { files: [new File([Uint8Array.from(syx)], 'Dropped set.syx')] };
  drop.dispatchEvent(ev);
  for (let i = 0; i < 200 && !lib.subs().some((s) => s.name === 'Dropped set'); i++) await settle(1);
  await settle(10);
  assert.deepEqual(errors, []);
  const made = lib.subs().find((s) => s.name === 'Dropped set');
  assert.ok(made, `new sub-library: ${lib.subs().map((s) => s.name)}`);
  assert.deepEqual((await lib.getSub(made.id)).patches.map((r) => [r.name, r.device, r.category]), [['LD Dropped', 'roland-jp8080', 'hard-lead']]);
  assert.ok(root.textContent.includes('Imported 1 item(s)'), 'report shown');
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Branch Library Head Library panel: badges, translated load, add a dump', async () => {
  const { lib, sub, jp00, e00, p80 } = await setup();
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const set = [];
  const navs = [];
  const sent = [];
  const errors = [];
  const g = {
    def: jp00, entry: e00, host: { shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10, channel: 0 }, connected: true,
    setObjectData: (k, d) => set.push([k, d]), nav: (k) => navs.push(k), error: (e) => errors.push(e), setSlotName() {},
  };
  const panel = mainLibraryPanel(g, { sendMessages: async (title, msgs) => sent.push([title, msgs]) });
  await settle();
  const t = panel.el.textContent;
  assert.ok(t.includes('BA Eighty') && t.includes('PD Thousand'));
  assert.ok(!t.includes('Motion A'), 'JP-8080 data is not offered to the JP-8000');
  assert.ok(byText(panel.el, 'tr', 'BA Eighty').textContent.includes('translated'));
  assert.ok(!byText(panel.el, 'tr', 'PD Thousand').textContent.includes('translated'));

  // load the JP-8080 patch into the JP-8000 editor
  byText(byText(panel.el, 'tr', 'BA Eighty'), 'button', 'Load').click();
  await settle();
  if (openDialog()) await answer('Load');
  await settle();
  assert.equal(set.length, 1);
  assert.equal(set[0][0], 'patch');
  assert.equal(String.fromCharCode(...set[0][1].subarray(0, 9)), 'BA Eighty');
  assert.deepEqual(navs, ['patch']);

  // store the native JP-8000 patch into user memory
  byText(byText(panel.el, 'tr', 'PD Thousand'), 'button', 'Store to...').click();
  await settle();
  await answer('Store');
  await settle();
  assert.equal(sent.length, 1, 'store sent');
  assert.ok(sent[0][1].every((m) => m[0] === 0xf0 && m[5] === 0x12), 'DT1 messages');

  // a recorded dump goes into the library as patches of this device
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const d = o00.init();
  d.set([...'SQ Dumped       '].map((c) => c.charCodeAt(0)));
  const msgs = o00.slots.store(0, 5, { deviceId: 0x10 }, d).map((m) => Uint8Array.from(m));
  const before = (await lib.getSub(sub)).patches.length;
  const p = panel.addMessages('A dump', msgs);
  await settle(4);
  change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], sub);
  await answer('Add');
  await p;
  await settle();
  const rows = (await lib.getSub(sub)).patches;
  assert.equal(rows.length, before + 1);
  const added = rows.find((r) => r.name === 'SQ Dumped');
  assert.ok(added, `added: ${rows.map((r) => r.name)}`);
  assert.equal(added.device, 'roland-jp8000');
  assert.equal(added.category, 'pulsating');
  assert.ok(panel.el.textContent.includes('SQ Dumped'), 'the panel updates');
  assert.ok(p80);
  assert.deepEqual(errors, []);
  panel.destroy();
});

const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0] || null;

test('Head Library page: merge sub-libraries, then find and delete duplicates', async () => {
  const { lib, sub, jp80, e80, p80 } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const o80 = jp80.objects.find((o) => o.key === 'patch');
  const copy = patchFromObject(e80, jp80, o80, (() => { const d = Uint8Array.from(o80.init()); d.set([...'BA Eighty copy  '].map((c) => c.charCodeAt(0))); return d; })());
  const other = await lib.createSub('Other_set');
  await lib.addPatches(other, [copy]);
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();

  // tick both sub-libraries (their card is under the patch list) and merge them into "Test sounds"
  const subsCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Sub-libraries'))[0];
  change(byText(subsCard(), 'tr', 'Test sounds').findAll((e) => e.tagName === 'INPUT')[0], true);
  change(byText(subsCard(), 'tr', 'Other_set').findAll((e) => e.tagName === 'INPUT')[0], true);
  await settle();
  button(root, 'Merge 2 sub-libraries...').click();
  await settle();
  change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], sub);
  await answer('Merge');
  await settle(20);
  assert.deepEqual(lib.subs().map((s) => s.name), ['Test sounds']);
  assert.equal((await lib.getSub(sub)).patches.length, 4);

  // the renamed copy is found by settings, not by name
  button(root, 'Find duplicates...').click();
  await settle();
  button(root, 'Find duplicates').click();
  await settle(20);
  assert.ok(root.textContent.includes('No duplicates found.'), 'no two names are the same');
  const radio = byText(root, 'label', 'Same settings').findAll((e) => e.tagName === 'INPUT')[0];
  change(radio, true);
  await settle();
  button(root, 'Find duplicates').click();
  await settle(30);
  assert.ok(root.textContent.includes('1 group(s), 1 duplicate(s).'), root.textContent.slice(0, 2000));
  button(root, 'Delete 1 duplicate(s)').click();
  await answer('Delete');
  await settle(30);
  const names = (await lib.getSub(sub)).patches.map((r) => r.name).sort();
  assert.deepEqual(names, ['BA Eighty', 'Motion A', 'PD Thousand'], 'the first imported copy is kept');
  assert.ok(p80);
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Branch Library panel: a new sub-library made from a device is that device\'s', async () => {
  const { lib, jp00, e00 } = await setup();
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const g = {
    def: jp00, entry: e00, host: { shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10 }, connected: false,
    setObjectData() {}, nav() {}, error: (e) => { throw e; }, setSlotName() {},
  };
  const panel = mainLibraryPanel(g, { sendMessages: async () => {} });
  await settle();
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const msgs = o00.slots.store(0, 1, { deviceId: 0x10 }, o00.init()).map((m) => Uint8Array.from(m));
  const p = panel.addMessages('My_JP_dump', msgs);
  await settle(4);
  const dlg = openDialog();
  assert.equal(dlg.findAll((e) => e.tagName === 'SELECT')[0].value, '', 'a new sub-library is the default (the user, 2026-12-23)');
  assert.equal(dlg.findAll((e) => e.tagName === 'INPUT')[0].value, 'My JP dump', 'underscores become spaces');
  await answer('Add');
  await p;
  const made = lib.subs().find((s) => s.name === 'My JP dump');
  assert.ok(made, lib.subs().map((s) => s.name).join());
  assert.equal(made.device.model, 'JP-8000');
  panel.destroy();
});

test('Branch Library panel: the device\'s sub-libraries, ticked and unregistered in bulk (the user, 2026-12-02)', async () => {
  const { lib, jp00, e00 } = await setup();
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const { deviceRef } = await import('../js/core/mainlib/format.js');
  for (const n of ['Internal 1 voice 1', 'Internal 1 voice 2', 'Internal 2 voice 1']) await lib.createSub(n, { device: deviceRef(e00) });
  const g = {
    def: jp00, entry: e00, host: { shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10 }, connected: false,
    setObjectData() {}, nav() {}, error: (e) => { throw e; }, setSlotName() {}, setBusy() {},
  };
  const panel = mainLibraryPanel(g, { sendMessages: async () => {} });
  await settle(3);
  const subs = () => panel.el.findAll((e) => e.classList.contains('ml-subs'))[0];
  assert.ok(subs(), 'the sub-libraries are listed in the panel');
  const names = () => subs().findAll((e) => e.tagName === 'TBODY')[0].findAll((e) => e.tagName === 'TR').map((tr) => tr.findAll((e) => e.tagName === 'TD')[1].textContent);
  assert.deepEqual(names(), ['Internal 1 voice 1', 'Internal 1 voice 2', 'Internal 2 voice 1'], 'this device\'s own (Test sounds is mixed)');
  // the name filter, then Select all of what it shows
  const filter = subs().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
  filter.value = 'internal 1';
  filter.dispatchEvent(new Event('input'));
  assert.deepEqual(names(), ['Internal 1 voice 1', 'Internal 1 voice 2']);
  button(subs(), 'Select all shown (2)').click();
  button(subs(), 'Unregister 2...').click();
  await settle();
  await answer('Delete'); // no library folder yet: they are deleted, and the dialog says so
  await settle(3);
  assert.deepEqual(lib.subs().map((s) => s.name).sort(), ['Internal 2 voice 1', 'Test sounds']);
  panel.destroy();
});

test('Branch Library: an entry stored as a whole MIDI file shows its patches, not "Other messages"', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const d = o00.init();
  d.set([...'LD From A Midi  '].map((c) => c.charCodeAt(0)));
  const msgs = o00.slots.store(0, 2, { deviceId: 0x10 }, d).map((m) => Uint8Array.from(m));
  const vl = (n) => (n < 128 ? [n] : [0x80 | (n >> 7), n & 127]);
  const trk = msgs.flatMap((m) => [0x00, 0xf0, ...vl(m.length - 1), ...m.subarray(1)]).concat([0x00, 0xff, 0x2f, 0x00]);
  const smf = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, trk.length >> 8, trk.length & 255, ...trk]);
  const entries = [{ id: 1, device: 'roland-jp8000', name: 'Old import', bytes: smf, created: 1, notes: '' }];
  const { lib } = await setup();
  const g = {
    entry: getDevice('roland-jp8000'), def: jp00, ctx: { deviceId: 0x10 }, connected: false,
    host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    transport: { on: () => () => {} }, client: {}, loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
  };
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  const row = byText(root, 'tr', 'Old import');
  assert.ok(row.textContent.includes('Roland'), 'the maker is read from the SysEx, not from the MIDI-file lengths');
  byText(row, 'button', 'Open').click();
  await settle();
  const open = root.findAll((e) => e.classList.contains('lib-open'))[0];
  assert.ok(open.textContent.includes('User patch A13') && open.textContent.includes('LD From A Midi'), open.textContent.slice(0, 600));
  assert.ok(!open.textContent.includes('Other messages'));
  view.destroy();
});

test('Branch Library: dumps ticked and added to the Head Library at once, each its own sub-library', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const bank = (name, slot) => { const d = o00.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0))); return o00.slots.store(0, slot, { deviceId: 0x10 }, d).map((m) => Uint8Array.from(m)); };
  const join = (msgs) => { const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of msgs) { out.set(m, o); o += m.length; } return out; };
  const entries = [
    { id: 1, device: 'roland-jp8000', name: 'Bank A', bytes: join(bank('LD Bank A', 0)), created: 2, notes: '' },
    { id: 2, device: 'roland-jp8000', name: 'Bank B', bytes: join(bank('PD Bank B', 1)), created: 1, notes: '' },
  ];
  const { lib } = await setup();
  const busy = [];
  const g = {
    entry: getDevice('roland-jp8000'), def: jp00, ctx: { deviceId: 0x10 }, connected: false,
    host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    transport: { on: () => () => {} }, client: {}, loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {}, setBusy: (n, t) => busy.push([n, t]),
  };
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  assert.ok(byText(root, 'tr', 'Bank A').textContent.includes('JP-8000'), 'the device as a tag');
  for (const name of ['Bank A', 'Bank B']) { const box = byText(root, 'tr', name).findAll((e) => e.tagName === 'INPUT')[0]; change(box, true); }
  await settle();
  byText(root, 'button', 'Add to Head Library...').click();
  await settle();
  await answer('Add');
  await settle();
  const made = lib.subs().filter((x) => x.name === 'Bank A' || x.name === 'Bank B');
  assert.equal(made.length, 2, lib.subs().map((x) => x.name).join());
  assert.ok(made.every((x) => x.device?.id === 'roland-jp8000'));
  const a = (await lib.getSub(made.find((x) => x.name === 'Bank A').id)).patches;
  assert.deepEqual(a.map((r) => r.name), ['LD Bank A']);
  assert.deepEqual(busy.at(-1), [0, undefined]);
  view.destroy();
});

test('Branch Library: dumps ticked and deleted at once (the user, 2026-12-02)', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  let entries = ['Internal 1 voice 1', 'Internal 1 voice 2', 'Keep me'].map((name, i) => ({ id: i + 1, device: 'roland-jp8000', name, bytes: Uint8Array.of(0xf0, 0x41, 0x10, 0xf7), created: 10 - i, notes: '' }));
  const { lib } = await setup();
  const g = {
    entry: getDevice('roland-jp8000'), def: jp00, ctx: { deviceId: 0x10 }, connected: false,
    host: { library: { list: async () => entries, remove: async (id) => { entries = entries.filter((e) => e.id !== id); } }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    transport: { on: () => () => {} }, client: {}, loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {}, setBusy() {},
  };
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  for (const name of ['Internal 1 voice 1', 'Internal 1 voice 2']) change(byText(root, 'tr', name).findAll((e) => e.tagName === 'INPUT')[0], true);
  await settle();
  byText(root, 'button', 'Delete 2...').click();
  await settle();
  await answer('Delete');
  await settle(3);
  assert.deepEqual(entries.map((e) => e.name), ['Keep me']);
  assert.ok(!root.textContent.includes('Internal 1 voice 1'), 'the list shows what is left');
  assert.ok(!root.findAll((e) => e.tagName === 'BUTTON').some((b) => /^Delete \d/.test(b.textContent)), 'nothing selected any more');
  view.destroy?.();
});

test('Branch Library panel: Send to device (edit buffer), one patch defaults to the edit buffer, no performances', async () => {
  const { lib, sub, jp00, e00 } = await setup();
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const perf = jp00.objects.find((o) => o.key === 'performance');
  const pd = perf.init();
  for (let i = 0; i < 16; i++) pd[i] = 'PF Together     '.charCodeAt(i);
  await lib.addPatches(sub, [patchFromObject(e00, jp00, perf, pd)]);
  const sent = [];
  const clientSent = [];
  const g = {
    def: jp00, entry: e00, host: { shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10, channel: 0 }, connected: true,
    client: { s: { bytesPerSecond: 3000 }, send: async (b) => { clientSent.push(b); return { at: null }; } },
    setObjectData() {}, nav() {}, error: (e) => { throw e; }, setSlotName() {}, setBusy() {},
  };
  const panel = mainLibraryPanel(g, { sendMessages: async (title, msgs) => sent.push([title, msgs]) });
  await settle();
  assert.ok(!panel.el.textContent.includes('PF Together'), 'performances are not listed');
  const row = byText(panel.el, 'tr', 'PD Thousand');
  assert.ok(row.textContent.includes('Load') && row.textContent.includes('Send to device') && row.textContent.includes('Store to...'));
  byText(row, 'button', 'Send to device').click();
  await settle();
  assert.equal(sent.length, 1);
  assert.match(sent[0][0], /edit buffer/);
  // ticking one patch: "Send to the JP-8000..." offers the edit buffer first
  change(byText(panel.el, 'tr', 'PD Thousand').findAll((e) => e.tagName === 'INPUT')[0], true);
  await settle();
  byText(panel.el, 'button', 'Send to the JP-8000...').click();
  await settle(3);
  const sel = openDialog().findAll((e) => e.tagName === 'SELECT')[0];
  assert.equal(sel.value, 'buffer');
  await answer('Send');
  await settle();
  assert.ok(clientSent.length > 0, 'sent to the edit buffer');
  panel.destroy();
});

test('Import from Head Library (Branch Library): ticking keeps the list in place; no performances', async () => {
  const { lib, sub, jp00, e00 } = await setup();
  const { importFromMainLibrary } = await import('../js/devices/generic/views/mainlib-pick.js');
  const perf = jp00.objects.find((o) => o.key === 'performance');
  await lib.addPatches(sub, [patchFromObject(e00, jp00, perf, perf.init())]);
  const g = { def: jp00, entry: e00, host: { shell: { mainLibrary: async () => lib } }, slotNames: {}, ctx: { deviceId: 0x10 } };
  const p = importFromMainLibrary(g);
  await settle(3);
  const dlg = openDialog();
  assert.ok(!dlg.findAll((e) => e.tagName === 'TD' && e.textContent === 'Performance').length, 'no performance rows');
  const table = dlg.findAll((e) => e.classList.contains('ml-table'))[0];
  const tr = byText(dlg, 'tr', 'PD Thousand');
  tr.click();
  await settle();
  assert.equal(dlg.findAll((e) => e.classList.contains('ml-table'))[0], table, 'the list is not drawn again (its scroll position stays)');
  assert.ok(tr.classList.contains('sel'));
  assert.match(dlg.textContent, /1 selected/);
  await answer('Cancel');
  await p;
});

test('Head Library page: search the sub-libraries for patches, and sort them', async () => {
  const { lib, sub } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const mk = (name) => { const d = o00.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0))); return patchFromObject(getDevice('roland-jp8000'), jp00, o00, d); };
  const bassSet = await lib.createSub('Bass set');
  await lib.addPatches(bassSet, [mk('BA One'), mk('BA Two'), mk('BA Three')]);
  const padSet = await lib.createSub('Another set');
  await lib.addPatches(padSet, [mk('PD Wide')]);
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const subsCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Sub-libraries'))[0];
  const listed = () => subsCard().findAll((e) => e.tagName === 'TBODY')[0].findAll((e) => e.tagName === 'TR').map((tr) => tr.findAll((e) => e.tagName === 'A')[0].textContent);
  assert.deepEqual(listed(), ['Another set', 'Bass set', 'Test sounds'], 'sorted by name');
  change(subsCard().findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Sort: Most patches'))[0], 'count');
  await settle();
  assert.deepEqual(listed(), ['Bass set', 'Test sounds', 'Another set']);

  // patches of category Synth Bass: two sub-libraries hold some
  change(subsCard().findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All categories'))[0], 'synth-bass');
  await settle();
  assert.deepEqual(listed().sort(), ['Bass set', 'Test sounds']);
  assert.ok(subsCard().textContent.includes('4 matching patch(es) in 2 of 3 sub-libraries.'), subsCard().textContent.slice(0, 400));
  change(subsCard().findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('Sort: Most matches'))[0], 'matches');
  await settle();
  assert.deepEqual(listed(), ['Bass set', 'Test sounds']);
  // a name search narrows it further
  const q = subsCard().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
  q.value = 'two';
  q.dispatchEvent(new Event('input'));
  await settle();
  assert.deepEqual(listed(), ['Bass set']);
  // opening it shows its matching patches in the browser
  byText(subsCard(), 'a', 'Bass set').click();
  await settle();
  const table = root.findAll((e) => e.classList.contains('ml-table'))[0];
  assert.ok(table.textContent.includes('BA Two') && !table.textContent.includes('BA One'), table.textContent.slice(0, 300));
  assert.ok(sub);
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: Select all ticks the sub-libraries the search lists (the user, 2026-12-02)', async () => {
  const { lib } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const mk = (name) => { const d = o00.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0))); return patchFromObject(getDevice('roland-jp8000'), jp00, o00, d); };
  for (const n of ['Internal 1 voice 1', 'Internal 1 voice 2', 'Internal 1 voice 3']) await lib.addPatches(await lib.createSub(n), [mk('Voice')]);
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const subsCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Sub-libraries'))[0];
  const tickedNames = () => subsCard().findAll((e) => e.tagName === 'TBODY')[0].findAll((e) => e.tagName === 'TR')
    .filter((tr) => tr.findAll((e) => e.tagName === 'INPUT')[0].checked).map((tr) => tr.findAll((e) => e.tagName === 'A')[0].textContent);
  // the sub-library search is remembered between visits: start from none
  const saved = subsCard().findAll((e) => e.tagName === 'A' && e.textContent === 'Clear search')[0];
  if (saved) { saved.click(); await settle(); }
  // a search for the sub-library names lists the three of them, not "Test sounds"
  const q = subsCard().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
  q.value = 'internal 1 voice';
  q.dispatchEvent(new Event('input'));
  await settle();
  button(subsCard(), 'Select all 3 found').click();
  await settle();
  assert.deepEqual(tickedNames().sort(), ['Internal 1 voice 1', 'Internal 1 voice 2', 'Internal 1 voice 3']);
  assert.ok(button(subsCard(), 'Merge 3 sub-libraries...'), 'the ticked ones can be merged');
  assert.ok(button(subsCard(), 'Select none'), 'with all shown ticked the button unticks them');
  // without the search all four are listed: the three stay ticked, Select all offers the rest too
  byText(subsCard(), 'a', 'Clear search').click();
  await settle();
  assert.deepEqual(tickedNames().sort(), ['Internal 1 voice 1', 'Internal 1 voice 2', 'Internal 1 voice 3']);
  assert.ok(button(subsCard(), 'Select all (4)'));
  button(subsCard(), 'Clear selection (3)').click();
  await settle();
  assert.deepEqual(tickedNames(), []);
  assert.equal(button(subsCard(), 'Merge 3 sub-libraries...'), null);
  // the header checkbox does the same as the button
  change(subsCard().findAll((e) => e.tagName === 'THEAD')[0].findAll((e) => e.tagName === 'INPUT')[0], true);
  await settle();
  assert.equal(tickedNames().length, 4);
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: a status line while it loads and while a job runs, no empty cards (the user, 2026-12-02)', async () => {
  const { lib } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  let open;
  const opening = new Promise((resolve) => { open = resolve; });
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: () => opening, error: (e) => errors.push(e), go() {} });
  const line = () => root.findAll((e) => e.classList.contains('ml-status'))[0];
  const cards = () => root.findAll((e) => e.classList.contains('card') && !e.classList.contains('ml-detail'));
  // still opening: the line says so, the cards are not shown as empty boxes
  assert.equal(line().hidden, false);
  assert.ok(line().textContent.includes('Opening the Head Library'), line().textContent);
  assert.ok(cards().filter((c) => !c.hidden).length === 0, 'no empty cards while it opens');
  open(lib);
  await settle();
  assert.equal(line().hidden, true, 'read: the line goes away');
  assert.ok(cards().some((c) => !c.hidden && c.textContent.startsWith('Sub-libraries')), 'the cards are shown');
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: Select all, then Unregister them all at once (the user, 2026-12-02)', async () => {
  const { lib } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  for (const n of ['Internal 1 voice 1', 'Internal 1 voice 2']) await lib.createSub(n);
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const subsCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Sub-libraries'))[0];
  const saved = subsCard().findAll((e) => e.tagName === 'A' && e.textContent === 'Clear search')[0];
  if (saved) { saved.click(); await settle(); }
  assert.ok(button(subsCard(), 'Find detached files...'), 'the clean-up is offered');
  button(subsCard(), 'Select all (3)').click();
  await settle();
  button(subsCard(), 'Unregister 3...').click();
  await settle();
  await answer('Delete'); // no library folder yet: unregistering deletes them, and the dialog says so
  await settle();
  assert.deepEqual(lib.subs(), []);
  assert.equal(button(subsCard(), 'Unregister 3...'), null);
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: a search by device also lists the device\'s own sub-libraries, empty ones with 0 (the user, 2026-12-02)', async () => {
  const { lib, e00 } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const { deviceRef } = await import('../js/core/mainlib/format.js');
  await lib.createSub('Altitude 3 Trance', { device: deviceRef(e00) }); // its patches were merged elsewhere: empty
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const subsCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Sub-libraries'))[0];
  const saved = subsCard().findAll((e) => e.tagName === 'A' && e.textContent === 'Clear search')[0];
  if (saved) { saved.click(); await settle(); }
  const listed = () => subsCard().findAll((e) => e.tagName === 'TBODY')[0].findAll((e) => e.tagName === 'TR').map((tr) => tr.findAll((e) => e.tagName === 'A')[0].textContent);
  change(subsCard().findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('All devices'))[0], e00.id);
  await settle();
  assert.deepEqual(listed().sort(), ['Altitude 3 Trance', 'Test sounds'], 'the JP-8000 patches of Test sounds, and the JP-8000 sub-library with none');
  assert.ok(subsCard().textContent.includes('1 more made for this device hold none'), subsCard().textContent.slice(0, 300));
  // with another criterion the empty one goes: nothing in it can match
  const q = subsCard().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
  q.value = 'thousand';
  q.dispatchEvent(new Event('input'));
  await settle();
  assert.deepEqual(listed(), ['Test sounds']);
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: each import goes into a new sub-library unless one is picked (the user, 2026-12-03)', async () => {
  const { lib, jp00 } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const syx = (name, slot) => {
    const d = o00.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)));
    const msgs = o00.slots.store(0, slot, { deviceId: 0x10 }, d).map((m) => Uint8Array.from(m));
    const bytes = Uint8Array.from(msgs.flatMap((m) => [...m]));
    return { name: `${name}.syx`, size: bytes.length, bytes }; // importFiles reads {name, bytes} as a file
  };
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const drop = root.findAll((e) => e.classList.contains('dropzone'))[0];
  const dropFile = async (file) => { drop.dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files: [file], items: [] } })); await settle(6); };
  const target = () => { const sel = root.findAll((e) => e.classList.contains('ml-into'))[0]; return sel.findAll((e) => e.tagName === 'OPTION').find((o) => o.selected)?.textContent; };
  assert.equal(target(), 'into a new sub-library');
  await dropFile(syx('First', 0));
  assert.ok(lib.subs().some((x) => x.name === 'First'), lib.subs().map((x) => x.name).join());
  assert.equal(target(), 'into a new sub-library', 'not into the sub-library just made');
  await dropFile(syx('Second', 1));
  const first = lib.subs().find((x) => x.name === 'First');
  const second = lib.subs().find((x) => x.name === 'Second');
  assert.ok(second, 'the second import made its own sub-library');
  assert.equal((await lib.getSub(first.id)).patches.length, 1, 'the first one keeps only its own patch');
  assert.deepEqual(errors, []);
  view.destroy();
});

// Folder imports (the user, 2026-12-03): one sub-library or one per folder, and the same patch in several files
// (a bank as .mid and .syx) or already in the sub-library is left out.
async function folderImportPage() {
  const { lib, jp00 } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const syx = (file, name, slot) => {
    const d = o00.init(); d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)));
    const bytes = Uint8Array.from(o00.slots.store(0, slot, { deviceId: 0x10 }, d).flatMap((m) => [...m]));
    return { name: file, bytes };
  };
  const fileE = (file) => ({ isFile: true, isDirectory: false, name: file.name, file: (ok) => ok(file) });
  const dirE = (name, children) => ({ isFile: false, isDirectory: true, name, createReader: () => { let done = false; return { readEntries: (ok) => { const out = done ? [] : children; done = true; ok(out); } }; } });
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const importCard = () => root.findAll((e) => e.classList.contains('card') && e.textContent.startsWith('Import'))[0];
  const report = () => importCard().findAll((e) => e.tagName === 'B')[0]?.textContent || '';
  const drop = async (...entries) => {
    const before = report();
    const zone = root.findAll((e) => e.classList.contains('dropzone'))[0];
    zone.dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files: [], items: entries.map((e) => ({ webkitGetAsEntry: () => e })) } }));
    for (let i = 0; i < 400 && (report() === before || importCard().textContent.includes('Importing')); i++) await settle(1);
    await settle();
  };
  const sub = (name) => lib.subs().find((x) => x.name === name);
  const count = async (name) => (await lib.getSub(sub(name).id)).patches.length;
  const pick = (cls, value) => change(root.findAll((e) => e.classList.contains(cls))[0], value);
  return { lib, root, view, errors, syx, fileE, dirE, drop, report, sub, count, pick };
}

test('Head Library page: a folder import makes one sub-library, or one per top folder or per folder', async () => {
  const { lib, view, errors, syx, fileE, dirE, drop, report, sub, count, pick } = await folderImportPage();
  // as one sub-library (the default): everything in the folder
  await drop(dirE('Whole', [dirE('A', [fileE(syx('a.syx', 'Whole A', 0))]), dirE('B', [fileE(syx('b.syx', 'Whole B', 1))])]));
  assert.equal(await count('Whole'), 2, report());
  assert.ok(!sub('A') && !sub('B'));
  // one per top folder: each folder inside the dropped one, with its sub-folders; the files beside them under the dropped folder's name
  pick('ml-split', 'top');
  await drop(dirE('Banks', [
    dirE('Alpha', [fileE(syx('alpha.syx', 'Lead One', 0)), dirE('MIDI', [fileE(syx('alpha-midi.syx', 'Lead Two', 1))])]),
    dirE('Beta', [fileE(syx('beta.syx', 'Pad Three', 2))]),
    fileE(syx('loose.syx', 'Bass Four', 3))]));
  assert.equal(await count('Alpha'), 2, report());
  assert.equal(await count('Beta'), 1);
  assert.equal(await count('Banks'), 1, 'the loose file');
  assert.ok(report().includes('into 3 sub-libraries'), report());
  // one per folder: named by its path
  pick('ml-split', 'folder');
  await drop(dirE('More', [dirE('X', [fileE(syx('x.syx', 'Ex', 4)), dirE('Y', [fileE(syx('y.syx', 'Why', 5))])])]));
  assert.equal(await count('X'), 1, report());
  assert.equal(await count('X / Y'), 1);
  // into a chosen sub-library everything goes there, whatever the split
  pick('ml-into', sub('Beta').id);
  await drop(dirE('Late', [dirE('P', [fileE(syx('p.syx', 'Late P', 6))]), dirE('Q', [fileE(syx('q.syx', 'Late Q', 7))])]));
  assert.equal(await count('Beta'), 3, report());
  assert.ok(!sub('P') && !sub('Q') && !sub('Late'));
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: an import leaves out patches the sub-library holds or another file of the import held', async () => {
  const { view, errors, syx, fileE, dirE, drop, report, sub, count, pick } = await folderImportPage();
  // the same bank twice (as .syx and as another .syx, standing in for the .mid): each patch once
  await drop(dirE('Bank', [fileE(syx('bank.syx', 'Same Lead', 0)), fileE(syx('bank-copy.syx', 'Same Lead', 0)), fileE(syx('other.syx', 'Other Pad', 1))]));
  assert.equal(await count('Bank'), 2, report());
  assert.ok(report().includes('1 already in the sub-library: skipped'), report());
  // importing into the sub-library: what it holds already is skipped, the rest comes in
  pick('ml-into', sub('Bank').id);
  await drop(fileE(syx('again.syx', 'Same Lead', 0)));
  assert.equal(await count('Bank'), 2);
  assert.ok(report().startsWith('Nothing new to import (1 already in the sub-library'), report());
  await drop(fileE(syx('new.syx', 'New Bass', 2)), fileE(syx('again2.syx', 'Other Pad', 1)));
  assert.equal(await count('Bank'), 3, report());
  assert.deepEqual(errors, []);
  view.destroy();
});

test('Head Library page: Equivalents, the user\'s groups of names saved with the library', async () => {
  const { lib } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const { canonicalOf, setUserEquivalents } = await import('../js/core/mainlib/aliases.js');
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const card = () => root.findAll((e) => e.classList.contains('ml-equiv'))[0];
  assert.ok(!card(), 'closed at first');
  byText(root, 'button', 'Equivalents...').click();
  await settle();
  assert.ok(card().textContent.includes('No groups yet'));
  assert.ok(card().textContent.includes('HyperSaw') && card().textContent.includes('Virus'), 'the built-in names are listed');

  // a new group: Union Saw is a super saw
  byText(card(), 'button', 'Add group').click();
  await settle();
  const rowOf = () => card().findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'WA-TAG-INPUT').length)[0];
  change(rowOf().findAll((e) => e.tagName === 'SELECT')[1], 'supersaw');
  await settle();
  assert.ok(rowOf().textContent.includes('Add a name.'), 'not complete yet: kept on screen, not saved');
  assert.equal(lib.aliases().length, 0);
  change(rowOf().findAll((e) => e.tagName === 'WA-TAG-INPUT')[0], ['Union Saw']);
  await settle();
  assert.deepEqual(lib.aliases(), [{ kind: 'osc-wave', id: 'supersaw', names: ['Union Saw'] }]);
  assert.equal(canonicalOf('osc-wave', 'Union Saw'), 'supersaw', 'in use at once');

  // a group of names without a feature, then removed again
  byText(card(), 'button', 'Add group').click();
  await settle();
  const second = card().findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'WA-TAG-INPUT').length)[1];
  change(second.findAll((e) => e.tagName === 'SELECT')[0], 'filter-type');
  await settle();
  change(card().findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'WA-TAG-INPUT').length)[1].findAll((e) => e.tagName === 'WA-TAG-INPUT')[0], ['Ladder', 'LPF']);
  await settle();
  assert.equal(lib.aliases().length, 2);
  assert.equal(canonicalOf('filter-type', 'Ladder'), 'lpf');
  byText(card().findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'WA-TAG-INPUT').length)[1], 'button', 'Remove').click();
  await settle();
  assert.equal(lib.aliases().length, 1);
  // the lookup finds built-in and own names
  const look = card().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('placeholder') === 'Look up a name')[0];
  look.value = 'Union Saw';
  look.dispatchEvent(new Event('input'));
  assert.ok(card().textContent.includes('Super saw'));
  byText(card(), 'button', 'Close').click();
  await settle();
  assert.ok(root.findAll((e) => e.classList.contains('ml-equiv'))[0].parentNode.hidden, 'closed');
  assert.deepEqual(errors, []);
  setUserEquivalents([]);
  view.destroy();
});

test('Branch Library: sending a dump back, the definition rewrites some messages (rewriteOnSend) and leaves some out (skipOnSend)', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  const bytes = Uint8Array.from([0xf0, 0x7d, 0x01, 0xf7, 0xf0, 0x7d, 0x02, 0xf7, 0xf0, 0x7d, 0x03, 0xf7]);
  const entries = [{ id: 1, device: 'roland-jp8000', name: 'Mixed dump', bytes, created: 1, notes: '' }];
  const def = {
    objects: [],
    // a store bulk sent as a panel sequence instead; one message that must not go back
    rewriteOnSend: (m) => (m[2] === 0x01 ? [[0xf0, 0x7d, 0x0a, 0xf7], [0xb0, 0, 1], [0xf0, 0x7d, 0x0b, 0xf7]] : null),
    skipOnSend: (m) => (m[2] === 0x02 ? 'drum kits (not safe to store by bulk)' : null),
  };
  const sent = [];
  const { lib } = await setup();
  const g = {
    entry: getDevice('roland-jp8000'), def, ctx: {}, connected: true, cannot: () => null,
    host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3000 }, send: async (b) => { sent.push(Array.from(b)); return { at: null }; } },
    loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
  };
  // the page's toast box (core/ui/dom.js toast looks it up by id)
  const toastBox = document.createElement('div');
  const getById = document.getElementById;
  document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  byText(byText(root, 'tr', 'Mixed dump'), 'button', 'Open').click();
  await settle();
  byText(root, 'button', 'Send selected').click();
  await settle(10);
  assert.deepEqual(sent, [[0xf0, 0x7d, 0x0a, 0xf7], [0xb0, 0, 1], [0xf0, 0x7d, 0x0b, 0xf7], [0xf0, 0x7d, 0x03, 0xf7]], 'rewritten in place, the skipped one left out, the rest as stored');
  document.getElementById = getById;
  assert.ok(toastBox.textContent.includes('Left out: 1 drum kits (not safe to store by bulk)'), toastBox.textContent);
  view.destroy();
});

test('Branch Library: sending a dump back waits for the unit answer where the definition asks (awaitOnSend)', async () => {
  const { librarianView } = await import('../js/devices/generic/views/librarian.js');
  // three program writes: the unit answers 21 (written), 22 (refused), and nothing to the third
  const bytes = Uint8Array.from([0xf0, 0x7d, 0x11, 0x01, 0xf7, 0xf0, 0x7d, 0x11, 0x02, 0xf7, 0xf0, 0x7d, 0x11, 0x03, 0xf7, 0xf0, 0x7d, 0x51, 0xf7]);
  const entries = [{ id: 1, device: 'roland-jp8000', name: 'Program writes', bytes, created: 1, notes: '' }];
  const def = {
    objects: [],
    awaitOnSend: (m) => (m[2] === 0x11 ? { answer: (raw) => raw[2] === 0x21 || raw[2] === 0x22, ok: (raw) => raw[2] === 0x21, timeout: 50 } : null),
  };
  const log = [];
  const answers = { 1: [0xf0, 0x7d, 0x21, 0xf7], 2: [0xf0, 0x7d, 0x22, 0xf7] };
  const { lib } = await setup();
  const g = {
    entry: { ...getDevice('roland-jp8000'), model: 'Test unit' }, def, ctx: {}, connected: true, cannot: () => null,
    host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3000 } } } },
    transport: { on: () => () => {} },
    client: {
      s: { bytesPerSecond: 3000 },
      send: async (b) => { log.push(['send', Array.from(b)]); return { at: null }; },
      request: async (b, opts) => {
        log.push(['request', Array.from(b)]);
        const a = answers[b[3]];
        if (!a) throw new Error('timeout');
        assert.ok(opts.match({}, Uint8Array.from(a)), 'the answer matches');
        return {};
      },
    },
    loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
  };
  const toastBox = document.createElement('div');
  const getById = document.getElementById;
  document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
  const root = document.createElement('div');
  const view = librarianView(root, g);
  await settle();
  byText(byText(root, 'tr', 'Program writes'), 'button', 'Open').click();
  await settle();
  byText(root, 'button', 'Send selected').click();
  await settle(10);
  document.getElementById = getById;
  assert.deepEqual(log.map(([how, b]) => `${how} ${b[2].toString(16)}`), ['request 11', 'request 11', 'request 11', 'send 51'], 'program writes wait for their answer; the rest is sent as before');
  assert.ok(toastBox.textContent.includes('1 refused by the Test unit') && toastBox.textContent.includes('1 not answered'), toastBox.textContent);
  view.destroy();
});

test('the name offered for a new sub-library says what is in it, never "Complete dump" (the user, 2026-12-23)', async () => {
  const { newSubName } = await import('../js/core/mainlib/format.js');
  for (const n of ['Complete dump', 'Partial dump', 'Complete dump 2', 'Settings and other data', 'dump', '', 'New sub-library']) assert.equal(newSubName(n, { model: 'TherapSID' }), 'TherapSID', n);
  assert.equal(newSubName('ROM M', { model: 'Virus TI2', bank: true }), 'Virus TI2 ROM M');
  assert.equal(newSubName('My_JP_dump', { model: 'JP-8000' }), 'My JP dump');
  assert.equal(newSubName('Complete dump', { model: 'TherapSID', subs: [{ name: 'TherapSID' }, { name: 'therapsid 2' }] }), 'TherapSID 3');
  assert.equal(newSubName('', {}), 'New sub-library');
});
