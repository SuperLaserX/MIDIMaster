// views/editor.js: the section tabs / list leave out sections with nothing to draw for the data, and the page moves off a
// section that empties (queue row 74, the user's report of 2026-12-21 on the opsix's Program page); Edit / Store keep a
// slot's name when the object's data holds none. Also a guard over every definition: a layout lists every group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { installFakeDom, settle, change, byText, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { editorView } = await import('../js/devices/generic/views/editor.js');
const { h } = await import('../js/core/ui/dom.js');

const MODES = [[0, 'One'], [1, 'Two'], [2, 'Three']];
const mode = (d) => d[0];
/** An object: A (Mode, always), B (shown from mode Two), C (shown in mode Three), D (a group the layout leaves out),
 *  E (only the name's characters), F (hidden for good); n more sections of their own (always shown) after them. */
function testObject({ more = 0, gallery = false, kit = false, layout = true } = {}) {
  const sec = (key) => ({ key, label: key.toUpperCase() });
  const params = [
    { key: 'mode', label: 'Mode', group: 'Main', section: 'a', offset: 0, min: 0, max: 2, options: MODES },
    { key: 'b1', label: 'B one', group: 'Bee', section: 'b', offset: 1, min: 0, max: 127, dynamic: (d) => ({ hidden: mode(d) < 1 }) },
    { key: 'c1', label: 'C one', group: 'Sea', section: 'c', offset: 2, min: 0, max: 127, dynamic: (d) => ({ hidden: mode(d) !== 2 }) },
    { key: 'd1', label: 'D one', group: 'Left out', section: 'd', offset: 3, min: 0, max: 127 },
    { key: 'n1', label: 'Name 1', group: 'Main', section: 'e', offset: 4, min: 32, max: 127 },
    { key: 'f1', label: 'F one', group: 'Main', section: 'f', offset: 5, min: 0, max: 127, hidden: true },
    ...Array.from({ length: more }, (_, i) => ({ key: `m${i}`, label: `More ${i}`, group: 'More', section: `m${i}`, offset: 6, min: 0, max: 127 })),
  ];
  return {
    key: 'patch', label: 'Patch', size: 8, init: () => new Uint8Array(8), params,
    sections: [...['a', 'b', 'c', 'd', 'e', 'f'].map(sec), ...Array.from({ length: more }, (_, i) => ({ key: `m${i}`, label: `More ${i}` })), ...(kit ? [sec('k')] : [])],
    ...(layout ? { layout: ['Main', 'Bee', 'Sea', 'More'].map((group) => ({ group })) } : {}),
    nameField: { length: 1, keys: ['n1'], get: (d) => String.fromCharCode(d[4] || 32), set: (d) => d },
    emptySection: (s) => (s === 'b' ? 'B plays in mode Two and Three.' : null),
    ...(gallery ? { galleries: [{ key: 'pics', page: 'Pictures', param: 'mode', after: 'a', draw: () => h('div', 'pic') }] } : {}),
    ...(kit ? { kit: { section: 'k' } } : {}),
  };
}
function makeG(obj) {
  const g = new Emitter();
  Object.assign(g, {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: { deviceId: 0, channel: 0 }, objectData: { [obj.key]: obj.init() }, slotNames: {},
    loadedKeys: new Set([obj.key]), loading: new Set(), setBusy() {}, error: (e) => { throw e; }, connected: false,
    client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.loadedKeys.add(key); this.emit('object', key); },
    setSlotName(key, bank, slot, name) { (this.slotNames[key] ??= new Map()).set(`${bank}:${slot}`, name); this.emit('names', key); },
  });
  return g;
}
const tabLabels = (root) => root.findAll((e) => e.tagName === 'WA-TAB').map((t) => t.textContent);
const tabGroup = (root) => root.findAll((e) => e.tagName === 'WA-TAB-GROUP')[0];
const listSelect = (root) => root.findAll((e) => e.tagName === 'SELECT' && e.parentNode?.classList?.contains('section-bar'))[0];
const listLabels = (root) => listSelect(root).findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent);
const cards = (root) => root.findAll((e) => e.classList?.contains('card')).map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent);
const emptyNotice = (root) => root.textContent.includes('Nothing in this section applies');
const modeSelect = (root) => byText(root, 'div', 'Mode').findAll((e) => e.tagName === 'SELECT')[0];
function pickTab(root, key) {
  const ev = new Event('wa-tab-show');
  ev.detail = { name: key };
  tabGroup(root).dispatchEvent(ev);
}

test('editor sections: tabs leave out sections with nothing to draw (hidden, dynamic hidden, outside the layout, name only)', async () => {
  const obj = testObject({ gallery: true });
  const g = makeG(obj);
  const root = document.createElement('div');
  const v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  // mode One: A and the gallery tab only; B / C hidden by their dynamic(), D outside the layout, E only the name, F hidden
  assert.deepEqual(tabLabels(root), ['A', 'Pictures']);
  assert.deepEqual(cards(root), ['Main']);
  assert.ok(!emptyNotice(root));
  // the bar says what is left out, and why (the definition's emptySection text)
  const title = tabGroup(root).getAttribute('title');
  assert.match(title, /^Not listed: B, C, D, E, F \(nothing in them applies/);
  assert.match(title, /B plays in mode Two and Three\./);
  // a change on A that fills B: the tabs follow at once (the page stays on A)
  change(modeSelect(root), 1);
  await settle(2);
  assert.deepEqual(tabLabels(root), ['A', 'Pictures', 'B']);
  assert.equal(tabGroup(root).getAttribute('active'), 'a');
  change(modeSelect(root), 2);
  await settle(2);
  assert.deepEqual(tabLabels(root), ['A', 'Pictures', 'B', 'C']);
  // on C, new data (a Get, the unit's own change) empties C and B: the page moves to the nearest section with something
  pickTab(root, 'c');
  await settle(2);
  assert.deepEqual(cards(root), ['Sea']);
  g.setObjectData('patch', Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0));
  await settle(2);
  assert.deepEqual(tabLabels(root), ['A', 'Pictures']);
  assert.equal(tabGroup(root).getAttribute('active'), 'gallery:pics', 'C empty: the nearest shown tab (the gallery, before it)');
  assert.ok(!emptyNotice(root));
  v.destroy();
});

test('editor sections: the list (more than 12 sections) leaves them out the same way; the shown one moves to the nearest', async () => {
  const obj = testObject({ more: 10 });
  const g = makeG(obj);
  g.objectData.patch[0] = 1; // mode Two: B shown, C not
  const root = document.createElement('div');
  const v = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  assert.ok(obj.sections.length > 12 && !tabGroup(root));
  assert.deepEqual(listLabels(root), ['A', 'B', ...Array.from({ length: 10 }, (_, i) => `More ${i}`)]);
  assert.match(listSelect(root).parentNode.getAttribute('title'), /Not listed: C, D, E, F/);
  change(listSelect(root), 'b');
  await settle(2);
  assert.deepEqual(cards(root), ['Bee']);
  // mode One from the device: B empties; nearest: A before it (index 1 back) and More 0 after (4 on): A
  g.setObjectData('patch', Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0));
  await settle(2);
  assert.equal(listSelect(root).value, 'a');
  assert.deepEqual(cards(root), ['Main']);
  // C chosen in mode Three, then mode Two from the device: C empties, B (just before it) is the nearest
  g.setObjectData('patch', Uint8Array.of(2, 0, 0, 0, 0, 0, 0, 0));
  await settle(2);
  change(listSelect(root), 'c');
  await settle(2);
  assert.deepEqual(cards(root), ['Sea']);
  g.setObjectData('patch', Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0));
  await settle(2);
  assert.equal(listSelect(root).value, 'b', 'C empty in mode Two: B, the one before it');
  v.destroy();
});

test('editor sections: the kit tab stays; no layout = every group; nothing anywhere = every section and the notice', async () => {
  // kit.section: its tab stays although no parameter is in it (views/kit.js draws it)
  const obj = testObject({ kit: true });
  const root = document.createElement('div');
  const v = editorView(root, makeG(obj), { autoFetch: false }, obj);
  await settle(2);
  assert.deepEqual(tabLabels(root), ['A', 'K']);
  v.destroy();
  // without a layout every group is drawn: D comes back
  const o2 = testObject({ layout: false });
  const r2 = document.createElement('div');
  const v2 = editorView(r2, makeG(o2), { autoFetch: false }, o2);
  await settle(2);
  assert.deepEqual(tabLabels(r2), ['A', 'D']);
  v2.destroy();
  // nothing to draw anywhere: the sections stay listed and the notice (the definition's text first) says so
  const o3 = { ...testObject(), params: testObject().params.map((p) => ({ ...p, hidden: true })) };
  const r3 = document.createElement('div');
  const v3 = editorView(r3, makeG(o3), { autoFetch: false }, o3);
  await settle(2);
  assert.deepEqual(tabLabels(r3), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.ok(emptyNotice(r3));
  v3.destroy();
});

test('one section: no tab bar; a value that is only shown is a text, a lock by another setting keeps the list', async () => {
  const obj = {
    key: 'patch', label: 'Patch', size: 4, init: () => Uint8Array.from([1, 5, 0, 1]), sections: [{ key: 'a', label: 'The only one' }], params: [
      { key: 'kind', label: 'Kind', group: 'Main', section: 'a', offset: 0, min: 0, max: 2, options: MODES, readOnly: true },
      { key: 'count', label: 'Count', group: 'Main', section: 'a', offset: 1, min: 0, max: 100, unit: ' of 100', readOnly: true },
      { key: 'lock', label: 'Lock', group: 'Main', section: 'a', offset: 3, min: 0, max: 2, options: MODES, dynamic: () => ({ readOnly: true }) },
    ],
  };
  const root = document.createElement('div'), page = editorView(root, makeG(obj), { autoFetch: false }, obj);
  await settle();
  const all = (tag) => root.findAll((e) => e.tagName === tag);
  assert.equal(root.findAll((e) => /^WA-TAB/.test(e.tagName)).length, 0);
  assert.deepEqual(all('OUTPUT').map((e) => e.getAttribute('aria-label')), ['Kind: Two', 'Count: 5 of 100']);
  assert.equal(all('SELECT').filter((s) => s.disabled).length, 1);
  page?.destroy?.();
});

test('editor slots: Edit and Store keep a name the object\'s data does not hold; else the object\'s own name', async () => {
  const run = async (extra, { stored = 'Certain Doom', button = 'Edit' } = {}) => {
    const base = testObject();
    const obj = { ...base, ...extra, slots: { label: 'Programs', banks: [[0, 'A']], count: 4, fetch: async () => Uint8Array.of(0, 0, 0, 0, 65, 0, 0, 0), ...extra.slots } };
    const g = makeG(obj);
    g.slotNames.patch = new Map([['0:2', stored]]);
    const root = document.createElement('div');
    const v = editorView(root, g, { autoFetch: false }, obj);
    await settle(2);
    // the slot list has one action row: select the third slot, then its Edit / Store button
    const card = root.findAll((e) => e.classList.contains('slots'))[0];
    card.findAll((e) => e.tagName === 'TR')[2].click();
    card.findAll((e) => e.tagName === 'BUTTON' && e.textContent.startsWith(button))[0].click();
    await settle(4);
    if (button === 'Store') await answer('Store');
    const name = g.slotNames.patch.get('0:2');
    v.destroy();
    return name;
  };
  // a panel object (the opsix's Panel: name() is '', no slots.name): the name read from the device stays
  assert.equal(await run({ name: () => '', nameField: undefined }), 'Certain Doom');
  // the object's own name (a program dump: Sequential's programs have name() and no slots.name)
  assert.equal(await run({ name: (d) => `Prog ${String.fromCharCode(d[4])}`, nameField: undefined }), 'Prog A');
  // the name box when there is no name()
  assert.equal(await run({ name: undefined }), 'A');
  // slots.name decides when given (also an empty name)
  assert.equal(await run({ slots: { name: () => '' } }), '');
  // Store: the same rules
  const store = { store: () => [], writable: () => true };
  assert.equal(await run({ name: () => '', nameField: undefined, slots: store }, { button: 'Store' }), 'Certain Doom');
  assert.equal(await run({ name: () => 'Mine', nameField: undefined, slots: store }, { button: 'Store' }), 'Mine');
});

testByDefs(import.meta.url, 'definitions: every layout lists every group of the parameters it should draw (render() draws only the listed groups)', async (t, DEF_IDS) => {
  const { loadDef } = await import('../js/devices/registry.js');
  // No exceptions (queue row 75 settled the two row 74 found: the Tetra combo's Program card is drawn, the SYSTEM-8
  // family's 'Name (unused)' words are hidden). The opt-out for values kept undrawn on purpose is the parameter's own
  // `hidden: true` (the page never draws it, the guard skips it), with the reason in its help and the device doc.
  const bad = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    for (const obj of def?.objects || []) {
      if (!obj.layout || !obj.params) continue;
      const listed = new Set(obj.layout.map((l) => l.group));
      const names = [].concat(obj.nameField || []);
      const missing = new Set();
      for (const p of obj.params) {
        if (p.hidden || listed.has(p.group) || names.some((f) => f.keys?.includes(p.key) || (!!f.group && p.group === f.group))) continue;
        missing.add(p.group);
      }
      if (missing.size) bad.push(`${id} ${obj.key}: ${[...missing].join(', ')}`);
    }
  }
  assert.deepEqual(bad, []);
});
