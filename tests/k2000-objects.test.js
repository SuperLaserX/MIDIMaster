// Kurzweil K2000 object editors (queue row 30): velocity maps, pressure maps, intonation tables and Quick Access banks.
// Layouts and texts from the OS 3.87J's own edit pages (tools/k2000/object_editors.py ran them in a 68000 emulator
// and wrote model/romobjects.js), the OS's 8-bit IDs, the pages on the software K2000, the complete dump and the
// Head Library kinds. The unit's own screens were checked by tools/k2000/live_objects_check.mjs (2026-12-14).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import * as sm from '../js/devices/defs/kurzweil-k2000-smallobjects.js';
import { ROM_OBJECTS, QA_SHOWN, ROM_PROGRAMS, ROM_SETUPS, ROM_DRUM_PROGRAMS, OS_TEXT } from '../js/devices/defs/kurzweil-k2000-romobjects.js';
import { T, extId, intId, validId, firstFreeId, banksOf, shortIds } from '../js/devices/defs/kurzweil-k2000-types.js';
import { formatParam, GROUPS } from '../js/devices/defs/kurzweil-k2000-fwmodel.js';
import { MockK2000 } from '../js/devices/defs/kurzweil-k2000-mock.js';
import { seedDemo } from '../js/devices/defs/kurzweil-k2000-demo.js';
import { K2Client } from '../js/devices/defs/kurzweil-k2000-client.js';
import { build, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';
import def from '../js/devices/defs/kurzweil-k2000.js';
import { k2Module, waitFor, tag, button, row } from './helpers/k2000-unit.js';
import { fullDumpSteps, requestAndRecord, dumpEntries } from '../js/devices/generic/fulldump.js';
import { importSysex } from '../js/core/mainlib/importers.js';
import { objectKind } from '../js/devices/defs/kurzweil-k2000-mainlib.js';
import { kindLabel } from '../js/core/ui/mainlib.js';

const hex = (b) => Buffer.from(b).toString('hex');
const unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));

test('K2000 object editors: the values, offsets and texts of the OS edit pages', () => {
  const DYN = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
  for (const [type, unit] of [[T.VELMAP, 'vel'], [T.PRESSMAP, 'prs']]) {
    const e = sm.valueEntries(type);
    assert.deepEqual(e.map((x) => x.name), DYN);
    assert.deepEqual(e.map((x) => x.offset), [0, 1, 2, 3, 4, 5, 6, 7], 'one byte each');
    assert.equal(sm.objectSize(type), 8);
    assert.equal(sm.valueText(type, 1, 17), `17${unit}`, 'what the OS prints');
    assert.equal(sm.shownText(type, 1, 17), `17${unit.slice(0, 2)}`, 'what its page shows: cut to 4 characters (the unit, 2026-12-14)');
    assert.equal(sm.shownText(type, 6, 101), '101' + unit[0]);
    assert.equal(sm.valueUnit(type), unit);
    const d = new Uint8Array(8);
    sm.writeValue(type, d, 0, 300);
    sm.writeValue(type, d, 1, -5);
    assert.deepEqual([...d.slice(0, 2)], [127, 0], 'the OS\'s range 0-127');
  }
  const n = sm.valueEntries(T.INTONATION);
  assert.deepEqual(n.map((x) => x.name), ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
  assert.deepEqual(n.map((x) => x.offset), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22], 'signed 16-bit words');
  assert.deepEqual(n.map((x) => !!x.black), [false, true, false, true, false, false, true, false, true, false, true, false], 'the upper row of the page');
  assert.equal(sm.objectSize(T.INTONATION), 24);
  const d = new Uint8Array(24);
  sm.writeValue(T.INTONATION, d, 1, -12345);
  sm.writeValue(T.INTONATION, d, 11, 9999);
  assert.deepEqual(sm.readValues(T.INTONATION, d).filter((_, i) => i === 1 || i === 11), [-9999, 9999]);
  assert.equal(sm.valueText(T.INTONATION, 1, -29), '-29');
  assert.equal(sm.shownText(T.INTONATION, 11, -9999), '-999', 'B has a 4-character field on the page');
  assert.equal(sm.objectSize(T.QABANK), 26);
  assert.deepEqual(Object.values(sm.SMALL).map((s) => s.osName), ['IntTbl', 'VelMap', 'PrsMap', 'QABank'], 'the OS\'s own type names');
});

test('K2000 object editors: every ROM object reads, and each ROM Quick Access bank shows as the OS shows it', () => {
  assert.deepEqual(Object.keys(ROM_OBJECTS).map(Number), [103, 104, 105, 111]);
  for (const type of [T.INTONATION, T.VELMAP, T.PRESSMAP, T.QABANK]) {
    const roms = sm.romObjects(type);
    assert.ok(roms.length >= 8);
    for (const o of roms) assert.equal(sm.objectIssue(type, o.data), null, `${type}:${o.id}`);
  }
  assert.equal(sm.romObjects(T.VELMAP)[0].name, 'Linear');
  assert.equal(sm.romObjects(T.QABANK)[0].name, 'Klavier 1', 'the setup ROM\'s, not the OS EPROM\'s "MiscStuff" (as the unit lists it)');
  assert.equal(sm.romObjects(T.INTONATION)[0].name, 'Equal', 'the OS EPROM\'s, the setup ROM has none at 1');
  // the OS printed every entry (0x14FA2A / 0x14FC8E) with parentheses around drum programs (its current channel was not
  // the drum channel there)
  for (const o of sm.romObjects(T.QABANK)) {
    const q = sm.qaDecode(o.data);
    assert.deepEqual([q.first, q.last, q.offset], [0, 10, 2]);
    // (the tool keeps the OS's text without its padding: "9 Rock Stack " is a name ending in a space)
    const mine = q.entries.map((e) => `${sm.qaTypeName(e.type)}|${sm.objectText(e.id, { name: sm.romEntryName(e.type, e.id), drum: e.type === T.PROGRAM && ROM_DRUM_PROGRAMS.includes(e.id) })}`.trimEnd());
    assert.deepEqual(mine, QA_SHOWN[o.id], `bank ${o.id} ${o.name}`);
  }
  assert.equal(sm.objectText(0), '0 None');
  assert.equal(sm.objectText(998), '998 Not Found');
  assert.equal(sm.objectText(200, { name: 'MM Test', inRam: true }), '200*MM Test', 'a RAM object, as the Master page showed it');
  assert.equal(sm.objectText(3, { name: '', drum: true }), '3 (Unnamed)');
  assert.equal(OS_TEXT.none, 'None');
  assert.equal(ROM_PROGRAMS[1], '3rd World Order');
  assert.equal(ROM_SETUPS[1], 'Mega Force');
  // entries written and read back; a new bank: ten "0 None" (Program 0)
  const d = sm.newObjectData(T.QABANK);
  assert.equal(hex(d), '0000000a0002' + '9000'.repeat(10));
  const p = sm.qaSetEntry(d, 3, T.SETUP, 30);
  assert.deepEqual([p.offset, hex(p.bytes)], [12, '9c1e']);
  assert.deepEqual(sm.qaDecode(d).entries[3], { type: T.SETUP, id: 30 });
  assert.equal(sm.qaSetEntry(d, 3, T.SETUP, 30), null, 'no change, no LOAD');
  assert.match(sm.objectIssue(T.QABANK, unhex('0000000a0002' + '6800'.repeat(10))), /not a program or a setup/);
  assert.match(sm.objectIssue(T.VELMAP, new Uint8Array(9)), /9 bytes/);
  assert.equal(hex(sm.newObjectData(T.VELMAP)), '0f1f2f3f4f5f6f7f', 'the ROM "Linear"');
  assert.equal(hex(sm.newObjectData(T.INTONATION)), '00'.repeat(24), 'the ROM "Equal"');
});

test('K2000 8-bit IDs: the OS conversion (0x16D096 / 0x16D126), as the unit\'s Master page showed it', () => {
  // the unit (2026-12-14): VelTouch stored 100, 199, 200 showed "204 Not Found", "703 ...", "704 ..."
  assert.deepEqual([100, 199, 200].map((v) => extId(T.VELMAP, v)), [204, 703, 704]);
  assert.equal(intId(T.VELMAP, 200), 96, 'a RAM velocity map at 200 is 96 in the Master table');
  assert.deepEqual([1, 75, 100, 119, 120, 200, 219, 220, 919, 920].map((id) => validId(T.QABANK, id)), [true, true, true, true, false, true, true, false, true, false]);
  assert.deepEqual([37, 38, 109, 110].map((id) => validId(T.EFFECT, id)), [true, false, true, false], 'effects: 1-37, then 10 per bank');
  assert.equal(intId(T.EFFECT, 200), 48);
  for (let v = 0; v <= 255; v++) assert.equal(intId(T.VELMAP, extId(T.VELMAP, v)), v);
  assert.equal(extId(T.PROGRAM, 700), 700, 'from type 128 up the ID is itself');
  assert.equal(firstFreeId(T.VELMAP, (id) => id >= 200 && id <= 219), 300);
  assert.deepEqual(banksOf(T.VELMAP), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(banksOf(T.PROGRAM), [127]);
  assert.ok(shortIds(T.QABANK) && !shortIds(T.SETUP));
  // the Master page's VelTouch (group 0, location 0x0FE, offset 0x20): its 8-bit value shown as the K2000's ID
  const vel = GROUPS[0].find((p) => p.l === 'VelTouch');
  assert.equal(formatParam(vel, 96, (t, id) => (t === T.VELMAP && id === 200 ? 'MM Test Vel' : null)), '200 MM Test Vel');
  assert.equal(formatParam(GROUPS[0x0f].find((p) => p.off === 0x16), 1), '1 Klavier 1', 'the setup ROM\'s name');
});

test('K2000 complete dump: types with 8-bit IDs bank by bank, so a RAM object below ID 56 is kept', async () => {
  const k2 = new MockK2000();
  seedDemo(k2);
  k2.put(T.VELMAP, 5, 'Low RAM Map', [1, 2, 3, 4, 5, 6, 7, 8], true);
  const client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 1500 });
  assert.deepEqual((await client.dirBank(T.VELMAP, 127, true)).map((m) => m.id), [200], 'bank 127 leaves out ID 5, as the OS does');
  assert.deepEqual((await client.dirAll(T.VELMAP, true)).map((m) => m.id), [5, 200], 'bank by bank finds both');
  assert.equal((await client.dirAll(T.VELMAP, false)).length, 17 + 1, 'ROM and RAM (the RAM map at 5 hides ROM 5)');
  const steps = fullDumpSteps(def).filter((s) => s.entry === 'RAM velocity maps');
  assert.equal(steps.length, 10);
  assert.deepEqual(steps.slice(0, 3).map((s) => s.label), ['RAM velocity maps (IDs 1-75)', 'RAM velocity maps (IDs 100-119)', 'RAM velocity maps (IDs 200-219)']);
  const results = [];
  for (const step of steps) {
    const got = await requestAndRecord({ transport: k2, client, ctx: { deviceId: 0 } }, step);
    results.push({ label: step.label, step, messages: got, count: got.length });
  }
  const entries = dumpEntries(results, () => true);
  assert.deepEqual(entries.map((e) => [e.label, e.messages.length]), [['RAM velocity maps', 2]], 'one entry for the type');
  client.dispose();
});

test('Head Library: velocity / pressure maps, intonation tables and Quick Access banks as kinds of their own, with their values', async () => {
  const objs = [
    [T.VELMAP, 200, 'Soft Touch', Uint8Array.from([20, 40, 56, 70, 84, 98, 112, 127])],
    [T.PRESSMAP, 201, 'Easy Press', sm.romObjects(T.PRESSMAP)[4].data],
    [T.INTONATION, 202, 'My Just', sm.romObjects(T.INTONATION)[1].data],
    [T.QABANK, 203, 'Gig', sm.romObjects(T.QABANK)[0].data],
  ];
  const msgs = objs.map(([type, id, name, data]) => Array.from(build.write(0, type, id, 0, name, data)));
  const r = await importSysex(msgs, { file: 'k2000.syx', device: 'kurzweil-k2000' });
  const by = Object.fromEntries(r.patches.map((p) => [p.kind, p]));
  assert.deepEqual(Object.keys(by).sort(), ['intonation-table', 'pressure-map', 'qa-bank', 'velocity-map']);
  assert.deepEqual(by['velocity-map'].settings['Velocity Map'], { ppp: '20vel', pp: '40vel', p: '56vel', mp: '70vel', mf: '84vel', f: '98vel', ff: '112vel', fff: '127vel' });
  assert.equal(by['intonation-table'].settings['Intonation Table']['C#'], '-29');
  assert.equal(by['qa-bank'].settings['Quick Access Bank']['Entry 0'], 'Program 102 Piano / S.String');
  assert.equal(by['pressure-map'].name, 'Easy Press');
  assert.deepEqual(by['qa-bank'].native.objects.map((o) => [o.type, o.id]), [[T.QABANK, 203]]);
  assert.deepEqual([T.VELMAP, T.PRESSMAP, T.INTONATION, T.QABANK, T.PROGRAM, T.SOUNDBLOCK, T.SETUP].map(objectKind),
    ['velocity-map', 'pressure-map', 'intonation-table', 'qa-bank', 'program', 'sample', 'setup']);
  assert.deepEqual(['velocity-map', 'qa-bank'].map(kindLabel), ['Velocity map', 'Quick Access bank']);
});

// ------------------------------------------------------------------ the pages on the software K2000
let restoreDom;
before(() => { restoreDom = installFakeDom(); });
after(() => restoreDom());

/** A page of the editor with the objects of the demo unit open in it. */
async function open(u, page, params) {
  const root = document.createElement('div');
  document.body.append(root);
  const view = page === 'library' ? def.pages.find((p) => p.key === 'library').view(root, u.g, {}) : u.inst.render(page, root, params ?? {});
  await settle(20);
  return { root, view };
}
const idle = (u) => waitFor(() => !u.g.client.pending && !u.g.loadingStandard);
const numbers = (root) => tag(root, 'INPUT').filter((e) => e.attributes.type === 'number');

test('K2000 object pages: list ROM and RAM, edit a RAM map live, write a new one, rename, copy, delete', async () => {
  const u = await k2Module(), k2 = u.mem;
  await idle(u);
  // the Objects page: every map with its place, and Edit on the page of the type
  const objects = await open(u, 'library');
  assert.ok(await waitFor(() => row(objects.root, 'Demo Bass')), 'the list');
  button(objects.root, 'Velocity Maps').click();
  assert.ok(await waitFor(() => row(objects.root, 'Soft Touch')));
  const places = tag(objects.root, 'TR').map((r) => r.findAll((e) => e.classList.contains('badge'))[0]?.textContent);
  assert.deepEqual([places.filter((x) => x === 'RAM').length, places.filter((x) => x === 'ROM').length], [1, 17]);
  const went = [];
  u.host.nav = (key) => went.push(key);
  button(row(objects.root, 'Soft Touch'), 'Edit').click();
  assert.ok(await waitFor(() => went.length === 1)); assert.deepEqual(went, ['velocity-map']);
  const { root } = await open(u, 'velocity-map');
  const name = () => tag(root, 'INPUT').find((e) => e.value === (u.g.objectData['velocity-map'] && obj.name(u.g.objectData['velocity-map'])));
  const obj = def.objects.find((o) => o.key === 'velocity-map');
  assert.ok(name(), 'its name in the box'); assert.equal(obj.name(u.g.objectData['velocity-map']), 'Soft Touch');
  // a value typed: sent at once as a LOAD of that byte
  const vals = numbers(root);
  assert.equal(vals.length, 8);
  assert.equal(String(vals[1].value), '40');
  const from = u.sent.length;
  change(vals[1], '44');
  assert.ok(await waitFor(() => k2.get(T.VELMAP, 200).data[1] === 44), 'the K2000 has it');
  assert.deepEqual(u.sent.slice(from).map((m) => m[4]), [MSG.LOAD], 'one message, of the kind that changes bytes in place');
  // Init: only here until it is stored; Store puts it at an ID of the list
  button(root, 'Init').click();
  if (await waitFor(() => !!openDialog(), 300)) await answer(tag(openDialog(), 'BUTTON').at(-1).textContent);
  assert.ok(await waitFor(() => String(numbers(root)[0].value) === '15'), 'the unit\'s own new map');
  assert.equal(k2.get(T.VELMAP, 200).data[1], 44, 'nothing sent');
  const at201 = root.findAll((e) => String(e.attributes?.id || e.id || '').endsWith('velocity-map-2-1'))[0];
  assert.ok(at201, 'ID 201 in the list');
  at201.click(); await settle(5);
  const store = tag(root, 'BUTTON').find((b) => b.textContent.trim().startsWith('Store in 201'));
  assert.ok(store, tag(root, 'BUTTON').map((b) => b.textContent).join('|'));
  store.click();
  if (await waitFor(() => !!openDialog(), 500)) await answer(tag(openDialog(), 'BUTTON').at(-1).textContent);
  assert.ok(await waitFor(() => !!k2.get(T.VELMAP, 201)), 'stored');
  await idle(u); await settle(20);
  assert.equal(k2.get(T.VELMAP, 201).name, 'New Velocity Map');
  assert.equal(hex(k2.get(T.VELMAP, 201).data), '0f1f2f3f4f5f6f7f');
  // from then on it is live, its name too (CHANGE)
  const from2 = u.sent.length;
  change(name(), 'Harder Touch');
  assert.ok(await waitFor(() => k2.get(T.VELMAP, 201).name === 'Harder Touch'));
  assert.ok(u.sent.slice(from2).some((m) => m[4] === MSG.CHANGE));
  await idle(u);
  // these types have 20 IDs in a bank: none else is offered, and typed on the Objects page it is refused
  assert.deepEqual([0, 1, 2, 9].map((b) => obj.slots.count(b)), [75, 20, 20, 20]);
  button(objects.root, 'Refresh').click();
  assert.ok(await waitFor(() => row(objects.root, 'Harder Touch')));
  button(row(objects.root, 'Harder Touch'), 'Copy to...').click();
  await waitFor(() => !!openDialog());
  openDialog().findAll((e) => e.tagName === 'INPUT')[0].value = 220;
  await answer('Copy');
  await idle(u); await settle(20);
  assert.equal(k2.get(T.VELMAP, 220), undefined);
  // Delete
  button(row(objects.root, 'Harder Touch'), 'Delete').click();
  await answer('Delete');
  assert.ok(await waitFor(() => k2.get(T.VELMAP, 201) === undefined));
  await idle(u); await settle(10);
  assert.deepEqual(u.errors.map((e) => e.message), []);
  u.inst.destroy();
});

test('K2000 object pages: intonation keys and Quick Access entries, edited live', async () => {
  const u = await k2Module(), k2 = u.mem;
  k2.put(T.INTONATION, 200, 'My Just', sm.romObjects(T.INTONATION)[1].data, true);
  await idle(u);
  def.pages[0].view(document.createElement('div'), u.g, {}); // (Objects: the way from a list to the page)
  await u.K.openObject(T.INTONATION, 200);
  const { root } = await open(u, 'intonation-table'), keys = root.findAll((e) => e.classList?.contains('key-table'))[0].findAll((e) => e.tagName === 'INPUT');
  assert.equal(keys.length, 12);
  assert.deepEqual(keys.map((k) => k.attributes['aria-label'].replace(/^.*, /, '')), ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
  assert.equal(String(keys[1].value), '-29');
  change(keys[1], '-31');
  assert.ok(await waitFor(() => sm.readValues(T.INTONATION, k2.get(T.INTONATION, 200).data)[1] === -31));

  await u.K.openObject(T.QABANK, 200);
  const bank = await open(u, 'qa-bank'), entries = () => sm.qaDecode(k2.get(T.QABANK, 200).data).entries;
  const cards = bank.root.findAll((e) => e.classList.contains('card') && tag(e, 'SELECT').length === 2);
  assert.deepEqual(cards.map((c) => tag(c, 'H2')[0]?.textContent.trim()), ['Entry 1', 'Entry 2', 'Entry 3', 'Entry 4', 'Entry 5', 'Entry 6', 'Entry 7', 'Entry 8', 'Entry 9', 'Entry 0'], 'in the order of the keypad');
  const pick = () => tag(cards[9].parentNode ? cards[9] : bank.root, 'SELECT');
  const [typeSel, objSel] = pick();
  assert.equal(tag(objSel, 'OPTION').find((e) => String(e.value) === String(objSel.value)).textContent, '200*Demo Split Pad', 'entry 0 of the demo bank, as the K2000 shows a RAM program');
  change(typeSel, String(T.SETUP));
  assert.ok(await waitFor(() => entries()[0].type === T.SETUP));
  assert.deepEqual(entries()[0], { type: T.SETUP, id: 1 }, 'Setup, the first one');
  await settle(5);
  const now = bank.root.findAll((e) => e.classList.contains('card') && tag(e, 'SELECT').length === 2)[9];
  change(tag(now, 'SELECT')[1], '30');
  assert.ok(await waitFor(() => entries()[0].id === 30));
  assert.deepEqual(entries()[0], { type: T.SETUP, id: 30 });
  await idle(u); await settle(10);
  assert.deepEqual(u.errors.map((e) => e.message), []);
  u.inst.destroy();
});
