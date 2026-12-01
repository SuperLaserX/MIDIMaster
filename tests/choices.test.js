// Open choices in translations (devices/patches.js, generic/views/choices.js): a translator returns
// `choices` for values without a one-to-one target; the load dialog offers the suggestion, the other
// targets and "None (decide later)"; an open choice is a badge until set; "Always use this" adds an
// equivalent (core/mainlib/aliases.js). The worked example: a three-wave synth (SAW / SQR / TRI)
// getting a JP-8080 SUPER SAW.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText, answer, change, openDialog } from './helpers/fakedom.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { nameFor, setUserEquivalents } from '../js/core/mainlib/aliases.js';
import { patchFromObject, objectFromPatch, setChoices, openChoices } from '../js/devices/patches.js';
import { indexRow } from '../js/core/mainlib/format.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
afterEach(() => setUserEquivalents([]));

const WAVES = [[0, 'SAW'], [1, 'SQR'], [2, 'TRI']];
const IDS = ['saw', 'square', 'triangle'];
/** The worked example: a translator with an open choice for waves it does not have. */
const threeWave = () => ({
  key: 'patch', label: 'Patch', page: 'Patch',
  params: [{ key: 'wave', label: 'OSC1 WAVE', offset: 0, options: WAVES }, { key: 'level', label: 'Level', offset: 1, max: 127 }],
  init: () => Uint8Array.from([2, 100, 0, 0]), // TRI by default
  name: () => 'Three',
  toCommon: (d) => ({ osc: [{ wave: IDS[d[0]] }] }),
  fromCommon: (c, base) => {
    const w = c.osc?.[0]?.wave;
    const report = { mapped: [], approximated: [], dropped: [] };
    if (IDS.includes(w)) { base[0] = IDS.indexOf(w); report.mapped.push('Osc 1 wave'); return { data: base, report }; }
    base[0] = 0; // the suggestion, written as usual: a caller that ignores choices still gets a sound
    return {
      data: base, report,
      choices: [{ what: 'Osc 1 wave', wanted: nameFor('osc-wave', w, 'roland-jp8080'), kind: 'osc-wave', id: w, options: WAVES, suggested: 0, param: 'wave' }],
    };
  },
  sendAll: { build: (d) => [[0xf0, 0x7d, d[0], 0xf7]] },
});

async function superSaw() {
  const jp = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const o = jp.objects.find((x) => x.key === 'patch');
  const d = o.init();
  d.set([...'LD Supersaw     '].map((ch) => ch.charCodeAt(0)));
  d[0x1e] = 0; // OSC1 SUPER SAW
  return patchFromObject(getDevice('roland-jp8080'), jp, o, d);
}

test('Open choices: suggested, stored per device, None keeps the initial value, answered by the user\'s equivalents', async () => {
  const p = await superSaw();
  const obj = threeWave();
  const def = { objects: [obj] };
  const entry = getDevice('roland-system8');
  let r = objectFromPatch(entry, def, obj, p);
  assert.equal(r.mode, 'translate');
  assert.equal(r.choices.length, 1);
  assert.deepEqual([r.choices[0].wanted, r.choices[0].value, r.choices[0].source], ['SUPER SAW', 0, 'suggested']);
  assert.equal(r.data[0], 0);
  assert.ok(!r.report.approximated.some((x) => /osc 1 wave/i.test(x)), 'the choice covers it: no report line of its own');

  // None (decide later): the initial value, and the patch file counts it as open
  setChoices(p, entry.id, r.choices.map((c) => ({ ...c, value: null })));
  r = objectFromPatch(entry, def, obj, p);
  assert.deepEqual([r.choices[0].value, r.choices[0].source], [null, 'stored']);
  assert.equal(r.data[0], 2, 'TRI, the initial value');
  assert.deepEqual(openChoices(p), { 'roland-system8': 1 });
  assert.deepEqual(indexRow(p).open, { 'roland-system8': 1 });
  // a decision for another device does not apply here
  r = objectFromPatch(getDevice('roland-jp8000'), def, obj, p);
  assert.equal(r.choices[0].source, 'suggested');

  // answered in a dialog: wins over the stored decision
  r = objectFromPatch(entry, def, obj, p, { answers: { 'Osc 1 wave': 1 } });
  assert.deepEqual([r.choices[0].value, r.data[0]], [1, 1]);

  // the user's equivalents answer it (no stored decision)
  delete p.choices;
  setUserEquivalents([{ kind: 'osc-wave', names: ['SUPER SAW', 'SQR'] }]);
  r = objectFromPatch(entry, def, obj, p);
  assert.deepEqual([r.choices[0].value, r.choices[0].source, r.data[0]], [1, 'equivalent', 1]);
});

test('Open choices: the Branch Library load dialog, the badge, the editor notice and "Always use this"', async () => {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const sub = await lib.createSub('Leads');
  const p = await superSaw();
  await lib.addPatches(sub, [p]);
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const { openChoicesNotice } = await import('../js/devices/generic/views/choices.js');
  const obj = threeWave();
  const errors = [];
  const events = [];
  const g = {
    def: { objects: [obj] }, entry: getDevice('roland-system8'), host: { shell: { mainLibrary: async () => lib } },
    loadedKeys: new Set(), objectData: {}, slotNames: {}, ctx: { deviceId: 0x10, channel: 0 }, connected: true,
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, emit: (e, k) => events.push([e, k]), nav() {}, error: (e) => errors.push(e), setSlotName() {},
  };
  const panel = mainLibraryPanel(g, { sendMessages: async () => {} });
  await settle();
  byText(byText(panel.el, 'tr', 'LD Supersaw'), 'button', 'Load').click();
  await settle();
  const dlg = openDialog();
  assert.ok(dlg.textContent.includes('Choices (1)') && dlg.textContent.includes('SUPER SAW'), dlg.textContent.slice(0, 300));
  const sel = dlg.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('None (decide later)'))[0];
  assert.deepEqual(sel.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent), ['SAW (suggested)', 'SQR', 'TRI', 'None (decide later)']);
  change(sel, '__none__');
  await answer('Load');
  await settle();
  assert.equal(g.objectData.patch[0], 2, 'None: the initial value (TRI)');
  const stored = await lib.getPatch(sub, p.id);
  assert.equal(stored.choices['roland-system8'][0].value, null);
  assert.deepEqual((await lib.getSub(sub)).patches[0].open, { 'roland-system8': 1 });
  assert.ok(byText(panel.el, 'tr', 'LD Supersaw').textContent.includes('1 open choice'), 'badge in the panel');
  // the editor page shows a notice until it is set
  const notice = openChoicesNotice(g, obj);
  assert.ok(notice?.textContent.includes('1 open choice from "LD Supersaw" (JP-8080)'), notice?.textContent);
  assert.ok(events.some(([e, k]) => e === 'object' && k === 'patch'), 'the page is drawn again');

  // set it from the notice: SQR, always
  byText(notice, 'button', 'Choose...').click();
  await settle();
  const dlg2 = openDialog();
  change(dlg2.findAll((e) => e.tagName === 'SELECT')[0], '1');
  change(dlg2.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'checkbox')[0], true);
  await answer('Set');
  await settle();
  assert.equal(g.objectData.patch[0], 1, 'SQR now in the editor');
  assert.equal(openChoicesNotice(g, obj), null, 'no notice once set');
  assert.equal((await lib.getPatch(sub, p.id)).choices['roland-system8'][0].value, 1);
  assert.equal((await lib.getSub(sub)).patches[0].open, undefined, 'no badge');
  assert.deepEqual(lib.aliases().map((x) => x.names), [['SUPER SAW', 'SQR']], 'Always use this: an equivalent');
  // a later load into another three-wave model is answered by it, without asking
  delete (await lib.getPatch(sub, p.id)).choices;
  const r = objectFromPatch(getDevice('roland-jp8000'), g.def, obj, p);
  assert.deepEqual([r.choices[0].value, r.choices[0].source], [1, 'equivalent']);

  // a later load (or read) replaces the data: the notice goes
  g.setObjectData('patch', obj.init());
  assert.equal(openChoicesNotice(g, obj), null);
  assert.deepEqual(errors, []);
  panel.destroy();
});

test('Open choices: the Head Library page shows the badge and lets the choices be set later', async () => {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const sub = await lib.createSub('Leads');
  const p = await superSaw();
  setChoices(p, 'roland-system8', [{ what: 'Osc 1 wave', wanted: 'SUPER SAW', kind: 'osc-wave', id: 'supersaw', options: WAVES, suggested: 0, value: null }]);
  await lib.addPatches(sub, [p]);
  const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
  const errors = [];
  const root = document.createElement('div');
  const view = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
  await settle();
  const tr = byText(root, 'tr', 'LD Supersaw');
  assert.ok(tr.textContent.includes('1 open choice'), tr.textContent);
  tr.click();
  await settle(20);
  const detail = root.findAll((e) => e.classList.contains('ml-detail'))[0];
  assert.ok(detail.textContent.includes('Translation choices') && detail.textContent.includes('For the SYSTEM-8'), detail.textContent.slice(0, 500));
  const sel = detail.findAll((e) => e.tagName === 'SELECT' && e.textContent.includes('None (decide later)'))[0];
  assert.equal(sel.value, '__none__');
  change(sel, '2');
  detail.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Save')[0].click();
  await settle();
  assert.equal((await lib.getPatch(sub, p.id)).choices['roland-system8'][0].value, 2);
  assert.ok(!byText(root, 'tr', 'LD Supersaw').textContent.includes('open choice'), 'badge gone');
  assert.deepEqual(errors, []);
  view.destroy();
});
