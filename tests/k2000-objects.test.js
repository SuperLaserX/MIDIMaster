// Kurzweil K2000 object editors (queue row 30): velocity maps, pressure maps, intonation tables and Quick Access banks.
// Layouts and texts from the OS 3.87J's own edit pages (tools/k2000/object_editors.py ran them in a 68000 emulator
// and wrote model/romobjects.js), the OS's 8-bit IDs, the pages on the software K2000, the complete dump and the
// Head Library kinds. The unit's own screens were checked by tools/k2000/live_objects_check.mjs (2026-12-14).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';
import * as sm from '../js/devices/kurzweil-k2000/model/smallobjects.js';
import { ROM_OBJECTS, QA_SHOWN, ROM_PROGRAMS, ROM_SETUPS, ROM_DRUM_PROGRAMS, OS_TEXT } from '../js/devices/kurzweil-k2000/model/romobjects.js';
import { T, extId, intId, validId, firstFreeId, banksOf, shortIds } from '../js/devices/kurzweil-k2000/model/types.js';
import { formatParam, GROUPS } from '../js/devices/kurzweil-k2000/model/fwmodel.js';
import { MockK2000 } from '../js/devices/kurzweil-k2000/mock.js';
import { seedDemo } from '../js/devices/kurzweil-k2000/demo.js';
import { K2Client } from '../js/devices/kurzweil-k2000/client.js';
import { build } from '../js/devices/kurzweil-k2000/protocol.js';
import { K2_BRANCH } from '../js/devices/kurzweil-k2000/branch.js';
import { fullDumpSteps, requestAndRecord, dumpEntries } from '../js/devices/generic/fulldump.js';
import { importSysex } from '../js/core/mainlib/importers.js';
import { objectKind } from '../js/devices/kurzweil-k2000/disk/mainlib.js';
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
  const steps = fullDumpSteps(K2_BRANCH).filter((s) => s.entry === 'RAM velocity maps');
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

function fakeApp(k2) {
  const client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 1500 });
  const listeners = {};
  const errors = [];
  return {
    client, connected: true, online: true, errors, names: new Map(),
    rememberInfo() {}, refreshMemory() {}, nav() {},
    error: (e) => errors.push(e),
    on: (ev, fn) => { (listeners[ev] ??= []).push(fn); return () => {}; },
    host: { entry: { id: 'kurzweil-k2000', maker: 'Kurzweil', model: 'K2000' }, shell: {} },
  };
}
const waitFor = async (pred, ms = 4000) => { for (let t = 0; t < ms && !pred(); t += 20) await new Promise((r) => setTimeout(r, 20)); return pred(); };
const inputs = (root) => root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'number');
const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];

test('K2000 object pages: list ROM and RAM, edit a RAM map live, write a new one, rename, delete', async () => {
  const { smallObjectView } = await import('../js/devices/kurzweil-k2000/views/smallobjects.js');
  const k2 = new MockK2000();
  seedDemo(k2);
  const app = fakeApp(k2);
  const root = document.createElement('div');
  smallObjectView(T.VELMAP)(root, app, { id: 200 });
  assert.ok(await waitFor(() => inputs(root).length === 8), 'the map open');
  const picker = root.findAll((e) => e.tagName === 'SELECT')[0];
  const groups = picker.findAll((e) => e.tagName === 'OPTGROUP').map((g) => [g.attributes.label, g.findAll((e) => e.tagName === 'OPTION').length]);
  assert.deepEqual(groups, [['RAM', 1], ['ROM', 17]]);
  assert.equal(picker.value, '200');
  assert.ok(root.textContent.includes('Soft Touch') || root.findAll((e) => e.tagName === 'INPUT' && e.value === 'Soft Touch').length, 'the open map');
  // a value typed: sent at once as a LOAD of that byte
  const vals = inputs(root);
  assert.equal(vals.length, 8);
  assert.equal(String(vals[1].value), '40');
  vals[1].value = '44';
  change(vals[1], '44');
  await waitFor(() => k2.get(T.VELMAP, 200).data[1] === 44);
  assert.equal(k2.get(T.VELMAP, 200).data[1], 44, 'the K2000 has it');
  assert.equal(app.errors.length, 0, app.errors.map((e) => e.message).join());
  // New: in the editor until written; Write puts it at the first free RAM ID (201)
  button(root, 'New').click();
  await waitFor(() => picker.value === '-1');
  assert.equal(picker.value, '-1');
  const write = root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Write to RAM...')[0];
  write.click();
  await waitFor(() => !!openDialog());
  const dlg = openDialog();
  const [idInp] = dlg.findAll((e) => e.tagName === 'INPUT');
  assert.equal(String(idInp.value), '201');
  await answer('Write');
  await waitFor(() => !!k2.get(T.VELMAP, 201) && picker.value === '201');
  // the page opens the written map again (a read): let it finish before the name box is used
  await waitFor(() => !app.client.pending);
  await settle(20);
  assert.equal(k2.get(T.VELMAP, 201)?.name, 'New Velocity Map');
  assert.equal(hex(k2.get(T.VELMAP, 201).data), '0f1f2f3f4f5f6f7f');
  assert.equal(picker.value, '201', 'the written map is open');
  // the name box renames a RAM object (CHANGE)
  const nameBox = root.findAll((e) => e.tagName === 'INPUT' && e.classList.contains('pname'))[0];
  nameBox.value = 'Harder Touch';
  change(nameBox, 'Harder Touch');
  await waitFor(() => k2.get(T.VELMAP, 201).name === 'Harder Touch');
  assert.equal(k2.get(T.VELMAP, 201).name, 'Harder Touch');
  // an ID these types cannot have is refused
  button(root, 'Copy...').click();
  await waitFor(() => !!openDialog());
  openDialog().findAll((e) => e.tagName === 'INPUT')[0].value = 220;
  await answer('Copy');
  await waitFor(() => !app.client.pending);
  await settle(20);
  assert.equal(k2.get(T.VELMAP, 220), undefined);
  // Delete
  button(root, 'Delete').click();
  await answer('Delete');
  assert.ok(await waitFor(() => k2.get(T.VELMAP, 201) === undefined));
  await waitFor(() => !app.client.pending);
  await settle(10);
  app.client.dispose();
});

test('K2000 object pages: intonation keys and Quick Access entries on the keypad, edited live', async () => {
  const { smallObjectView } = await import('../js/devices/kurzweil-k2000/views/smallobjects.js');
  const k2 = new MockK2000();
  seedDemo(k2);
  k2.put(T.INTONATION, 200, 'My Just', sm.romObjects(T.INTONATION)[1].data, true);
  const app = fakeApp(k2);
  const root = document.createElement('div');
  smallObjectView(T.INTONATION)(root, app, { id: 200 });
  assert.ok(await waitFor(() => root.findAll((e) => e.classList.contains('k2-key')).length === 12), 'the table open');
  const keys = root.findAll((e) => e.classList.contains('k2-key'));
  assert.equal(keys.length, 12);
  assert.deepEqual(keys.filter((k) => k.classList.contains('black')).map((k) => k.findAll((e) => e.classList.contains('k2-note'))[0].textContent), ['C#', 'D#', 'F#', 'G#', 'A#']);
  const cs = keys[1].findAll((e) => e.tagName === 'INPUT')[0];
  assert.equal(String(cs.value), '-29');
  cs.value = '-31';
  change(cs, '-31');
  await waitFor(() => sm.readValues(T.INTONATION, k2.get(T.INTONATION, 200).data)[1] === -31);
  assert.deepEqual(sm.readValues(T.INTONATION, k2.get(T.INTONATION, 200).data)[1], -31);

  const root2 = document.createElement('div');
  smallObjectView(T.QABANK)(root2, app, { id: 200 });
  assert.ok(await waitFor(() => root2.findAll((e) => e.classList.contains('k2-qa-cell')).length === 10), 'the entries, once the programs and setups are listed');
  const cells = root2.findAll((e) => e.classList.contains('k2-qa-cell'));
  assert.deepEqual(cells.map((c) => c.findAll((e) => e.classList.contains('k2-qa-num'))[0].textContent), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'], 'the keypad, as the K2000\'s page');
  const zero = cells[9];
  const [typeSel, objSel] = zero.findAll((e) => e.tagName === 'SELECT');
  assert.equal(objSel.findAll((e) => e.tagName === 'OPTION' && String(e.value) === objSel.value)[0].textContent, '200*Demo Split Pad', 'entry 0 of the demo bank, as the K2000 shows a RAM program');
  change(typeSel, String(T.SETUP));
  await waitFor(() => sm.qaDecode(k2.get(T.QABANK, 200).data).entries[0].type === T.SETUP);
  assert.deepEqual(sm.qaDecode(k2.get(T.QABANK, 200).data).entries[0], { type: T.SETUP, id: 1 }, 'Setup, the first one');
  change(objSel, '30');
  await waitFor(() => sm.qaDecode(k2.get(T.QABANK, 200).data).entries[0].id === 30);
  assert.deepEqual(sm.qaDecode(k2.get(T.QABANK, 200).data).entries[0], { type: T.SETUP, id: 30 });
  assert.equal(app.errors.length, 0, app.errors.map((e) => e.message).join());
  await waitFor(() => !app.client.pending);
  await settle(10);
  app.client.dispose();
});
