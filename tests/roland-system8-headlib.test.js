// Roland SYSTEM-8: a PLUG-OUT file kept in the Head Library (kind 'plugout', its container in native.bytes) reaches
// the unit from every place a Head Library row is offered: the Head Library page, the Branch Library's Head Library
// card and "Send to the SYSTEM-8". Before, only the PLUG-OUT patches page's own action took such a row: the other
// places showed "No editor can load it yet." / "no translator" and no button. The containers here are built by the
// fixture (no real PLUG-OUT data); the unit is the definition's simulator.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, openDialog } from './helpers/fakedom.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { makePatch, toBase64 } from '../js/core/mainlib/format.js';
import { getDevice } from '../js/devices/registry.js';
import { fitFor, fileActions, runFileAction, sendToDevice } from '../js/devices/generic/sendto.js';
import { targetsFor } from '../js/core/ui/mainlib.js';
import { buildContainer, device, FAST } from './roland-system8-fixtures.js';

let restore;
const toasts = [];
before(() => {
  restore = installFakeDom();
  // the page's toasts land in #toasts: keep their text
  const box = document.createElement('div');
  const add = box.appendChild.bind(box);
  box.appendChild = (el) => { toasts.push(el.textContent); return add(el); };
  document.getElementById = (id) => (id === 'toasts' ? box : null);
});
after(() => restore());

const S8 = { id: 'roland-system8', maker: 'Roland', model: 'SYSTEM-8', types: ['plugout'] };
/** The title of the open dialog (the label of core/ui/dom.js dialog()). */
const dialogTitle = () => openDialog()?.getAttribute('label') ?? null;
const plugout = (name, slot, o = {}) => makePatch({
  name: `${name} for PLUG-OUT ${slot}`, kind: 'plugout', device: S8, category: { id: 'plugout', label: 'PLUG-OUT', source: 'file' },
  native: { object: 'plugout-container', bytes: toBase64(buildContainer({ slot, ...o })) },
});

/** A Head Library with two PLUG-OUT files, and the SYSTEM-8 module on the simulator with what the pages use of it. */
async function setup() {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const sub = await lib.createSub('PlugOuts');
  await lib.addPatches(sub, [plugout('JUNO-106 1.07', 3), plugout('SH-101 1.07', 2, { name: 'SH-101', model: 1 })]);
  const rows = await lib.allRows();
  const d = device();
  Object.assign(d.g, {
    entry: getDevice('roland-system8'), loadedKeys: new Set(), objectData: {}, slotNames: {}, connected: true,
    setObjectData() {}, nav() {}, setSlotName() {},
  });
  d.g.host.shell = { mainLibrary: async () => lib };
  d.g.host.settings = { value: { midi: { bytesPerSecond: 3000 } } };
  return { lib, sub, rows, juno: rows.find((r) => r.name.startsWith('JUNO-106')), sh: rows.find((r) => r.name.startsWith('SH-101')), ...d };
}

test('a PLUG-OUT row fits the SYSTEM-8 as a file with its Install action; not another device, not a row without its bytes', async () => {
  const { g, juno } = await setup();
  const m = fitFor(g, juno);
  assert.equal(m?.mode, 'file');
  assert.equal(m.obj, undefined, 'no editor object: the patch pages do not load it');
  assert.equal(m.file.label, 'PLUG-OUT container');
  assert.deepEqual(fileActions(m).map((a) => a.label), ['Install...'], 'only the action marked for Head Library rows (not "Back up this slot")');
  assert.equal(fitFor(g, { ...juno, native: false }), null, 'a row whose file is not there');
  assert.equal(fitFor(g, { ...juno, device: 'roland-jp8080' }), null, 'a row of another device');
  assert.deepEqual(fileActions(null), []);
  assert.deepEqual(fileActions(fitFor(g, { ...juno, kind: 'plugoutpatch' })), [], 'a PLUG-OUT patch is an editor object');
  const jp = { def: (await import('../js/devices/defs/roland-jp8080.js')).default, entry: getDevice('roland-jp8080') };
  assert.equal(fitFor(jp, juno), null, 'another editor does not take it');
});

test('runFileAction installs the row on the unit: the file whole, into the slot selected, the slot record checked', async () => {
  const { g, lib, juno, sim, toasts: said } = await setup();
  sim.state.slots[3] = { model: 0xffff, version: 0, name: '' };
  const forms = [];
  const ui = {
    form: async (title, fields) => { forms.push(title); return Object.fromEntries(fields.map((f) => [f.key, f.key === 'bank' || f.key === 'source' ? '' : f.value])); }, // no patch bank, no patches afterwards
    confirm: async () => true, toast: (t) => said.push(t),
  };
  const action = fileActions(fitFor(g, juno))[0];
  const r = await runFileAction(g, lib, juno, action, ui, FAST);
  assert.ok(r, 'the install ran');
  assert.deepEqual(forms, ['Install JUNO-106 1.07', 'PLUG-OUT 3 has no new patches for JUNO-106'], 'the install, then the offer of patches for the new PLUG-OUT');
  assert.deepEqual(sim.state.slots[3], { model: 7, version: 0x107, name: 'JUNO-106' });
  assert.match(said.at(-1), /PLUG-OUT 3 now holds JUNO-106 1\.07/);
});

test('runFileAction: a port without SysEx gives the reason; a file that is not reachable says so; nothing is sent', async () => {
  const { g, lib, juno, sent } = await setup();
  const said = [];
  const ui = { form: async () => { throw new Error('no dialog expected'); }, confirm: async () => true, toast: (t) => said.push(t) };
  const action = fileActions(fitFor(g, juno))[0];
  g.cannot = (need) => (need === 'sysex' ? 'This port carries no SysEx. Use SYSTEM-8 CTRL.' : null);
  assert.equal(await runFileAction(g, lib, juno, action, ui, FAST), null);
  assert.deepEqual(said, ['This port carries no SysEx. Use SYSTEM-8 CTRL.']);
  g.cannot = () => null;
  const gone = { getPatch: async () => null };
  assert.equal(await runFileAction(g, gone, juno, action, ui, FAST), null);
  assert.equal(said.at(-1), 'That file is not reachable. Reconnect the library folder.');
  assert.equal(sent.length, 0);
});

test('Branch Library Head Library card: a PLUG-OUT row shows "PLUG-OUT container" and Install..., which opens the install dialog', async () => {
  const { g, sent } = await setup();
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const panel = mainLibraryPanel(g, { sendMessages: async () => {} });
  await settle();
  const row = byText(panel.el, 'tr', 'JUNO-106 1.07 for PLUG-OUT 3');
  assert.ok(row, `listed: ${panel.el.textContent.slice(0, 300)}`);
  assert.ok(row.textContent.includes('PLUG-OUT container'), 'the badge names the file kind');
  assert.ok(!row.textContent.includes('no translator'));
  const buttons = row.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent);
  assert.deepEqual(buttons, ['Install...'], 'no Load, Send to device or Store: it is no patch');
  byText(row, 'button', 'Install...').click();
  await settle(12);
  const dlg = openDialog();
  assert.equal(dialogTitle(), 'Install JUNO-106 1.07', 'the install dialog');
  assert.ok(dlg.textContent.includes('PLUG-OUT 3: now'), dlg.textContent.slice(0, 300));
  await answer('Cancel');
  assert.ok(!sent.some((m) => m[7] === 0x70 && m[8] === 0x10), 'cancelled: no transfer started');
  panel.destroy();
});

test('Head Library page: a PLUG-OUT file loads into the SYSTEM-8 and, with the SYSTEM-8 open, has an Install button', async () => {
  const { g, lib } = await setup();
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const errors = [];
  const shell = { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {}, device: { instance: { context: g } } };
  const root = document.createElement('div');
  const view = mainLibraryView(root, shell);
  await settle();
  byText(root, 'tr', 'JUNO-106 1.07 for PLUG-OUT 3').click();
  await settle(40);
  const detail = root.findAll((e) => e.classList.contains('ml-detail'))[0];
  assert.ok(detail && !detail.hidden);
  assert.ok(!detail.textContent.includes('No editor can load it yet'), detail.textContent.slice(0, 400));
  assert.ok(detail.textContent.includes('SYSTEM-8'), 'loads into the SYSTEM-8');
  const b = byText(detail, 'button', 'Install on the SYSTEM-8...');
  assert.ok(b, `the button: ${detail.findAll((e) => e.tagName === 'BUTTON').map((x) => x.textContent).join(' | ')}`);
  b.click();
  await settle(12);
  assert.equal(dialogTitle(), 'Install JUNO-106 1.07', 'the install dialog');
  await answer('Cancel');
  assert.deepEqual(errors, []);
  view.destroy?.();
});

test('targetsFor names the SYSTEM-8 for a PLUG-OUT file and nothing else', async () => {
  const { lib, sub, juno } = await setup();
  const patch = await lib.getPatch(sub, juno.id);
  assert.deepEqual(await targetsFor(patch), [{ id: 'roland-system8', model: 'SYSTEM-8', object: null, label: 'PLUG-OUT container', mode: 'native' }]);
  assert.deepEqual(await targetsFor({ ...patch, native: null }), [], 'without its bytes nothing takes it');
});

test('Send to the SYSTEM-8: one PLUG-OUT file starts its install; several ask for one at a time', async () => {
  const { g, lib, juno, sh } = await setup();
  toasts.length = 0;
  await sendToDevice(g, lib, [juno, sh]);
  assert.deepEqual(toasts.filter((t) => /at a time/.test(t)).length, 1, `toasts: ${toasts.join(' | ')}`);
  assert.match(toasts.find((t) => /at a time/.test(t)), /Select one PLUG-OUT container at a time\./);
  assert.equal(openDialog(), null);
  const run = sendToDevice(g, lib, [juno]);
  await settle(12);
  assert.equal(dialogTitle(), 'Install JUNO-106 1.07', 'the install dialog');
  await answer('Cancel');
  await run;
});
