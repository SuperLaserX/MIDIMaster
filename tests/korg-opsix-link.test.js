// opsix: the USB link in the editor's pages (plan stage 2e reads, row 68d writes: js/devices/defs/korg-opsix-link.js
// and korg-opsix-link-ui.js). Through the real bridge (server/link) to the fake unit of row 68c
// (tests/helpers/fake-korg.mjs), with real program data behind it; and without a bridge (a static web host): the link
// is shown as unavailable, never as an error.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { FakeUnit, container } from './helpers/fake-korg.mjs';
import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { createKorgLink, opsixSlotUuid } from '../js/core/link/korg-link.js';
import * as PB from '../js/devices/defs/korg-opsix-pb.js';
import { initProgram, unpack, pack, nameOf, model, isProgramData, programsOf } from '../js/devices/defs/korg-opsix-program.js';
import {
  linkOf, bridgeKnown, op6allFile, op6libFile, op6globalFile, op6favsFile, readOp6all, favouriteSlots, editBufferData, bankSlots, _test as L_TEST,
  slotContainer, slotOfData, fileParts, programOf,
} from '../js/devices/defs/korg-opsix-link.js';
import def from '../js/devices/defs/korg-opsix.js';

const ORIGIN = 'http://localhost:8020';
const A = '169.254.11.240';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const hex = (b) => Buffer.from(b).toString('hex');
const programObj = () => def.objects.find((o) => o.key === 'program');
const shownActions = (g) => programObj().actions.filter((a) => !a.available || a.available(g)).map((a) => a.label);

// ------------------------------------------------------------------ data the fake unit holds
const INIT = unpack(initProgram());
const infoOf = (slot, extra = {}) => PB.encode(PB.create('ObjectInfo', { uuid: opsixSlotUuid(slot), name: `Program ${slot}`, instrument_main_category: [slot % 2 ? 'Bass' : 'Lead'], author: 'Fake', ...extra }));
const stored = (slot) => container(
  Buffer.from(PB.encode(PB.create('FileInfo', { korg_file_version: 1, payload_info: [PB.create('PayloadInfo', { type: 'Performance', version: 2, num_items: 1 }), PB.create('PayloadInfo', { type: 'ObjectInfo', num_items: 1 })] }))),
  Buffer.from(INIT.perf), Buffer.from(infoOf(slot)));
const FAVS = PB.encode(PB.create('SoundList', { item: Array.from({ length: 64 }, (_, i) => PB.create('SoundList.Item', i === 63 ? {} : { uuid: opsixSlotUuid(((i * 7) % 500) + 1) })) }));
const OP6 = PB.encode(PB.create('Operator6.Operator6Storage', { set_list: PB.decode(FAVS, 'SoundList') }));
const PREFS = PB.encode(PB.create('SystemPreferences', { server_name: 'opsix' }));

function opsixUnit() {
  const u = new FakeUnit();
  u.on('SoundLibraryService.ExportToBuffer', (q) => ({ buffer: (q.row_id || []).map((r) => stored(Number(r) - 500)) }));
  u.on('ObjectService.WriteToBuffer', (q) => {
    const o = u.find(q.object_path);
    const b = o && { '|Current Performance|Object': INIT.perf, '|Operator6|Set List': FAVS, '|Operator6': OP6, '|System Preferences': PREFS }[o.path];
    return b ? { buffer: Buffer.from(b) } : { result: 'RESULT_NO_OBJECT' };
  });
  return u;
}

/** The same unit taking the librarian's writes (fake-korg.mjs enableWrites), holding the data above. */
function writesUnit() {
  const u = new FakeUnit().enableWrites();
  u.on('SoundLibraryService.ExportToBuffer', (q) => ({ buffer: (q.row_id || []).map((r) => u.store.get(Number(r) - 500) ?? stored(Number(r) - 500)) }));
  for (const [path, b] of [['|Operator6|Set List', FAVS], ['|Operator6', OP6], ['|System Preferences', PREFS], ['|Current Performance|Object', INIT.perf]]) u.blocks.set(path, Buffer.from(b));
  return u;
}

/** The bridge in-process, its "network" the fake unit at A; fetch: the page's fetch through it. */
async function setup(makeUnit = opsixUnit) {
  const unit = await makeUnit().start();
  const dial = ({ host, port }) => {
    const to = host === A ? (port === 50000 ? unit.callPort : port === 50001 ? unit.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const korgBridge = createKorgBridge({
    dial, interfaces: () => [ADAPTER],
    mdns: async (list) => [{ name: 'Korg opsix 1', host: 'Korgopsix1.local', address: A, via: list[0]?.address }],
    resolver: async () => [], timing: { connectMs: 400, mdnsMs: 5 },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korgBridge] });
  const fetchFn = async (url, { signal, ...init } = {}) => {
    const res = (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('<html>Not found</html>', { status: 404 });
    if (!signal || !res.body) return res;
    const reader = res.body.getReader();
    return new Response(new ReadableStream({
      start(c) { signal.addEventListener('abort', () => { reader.cancel().catch(() => {}); try { c.error(new Error('aborted')); } catch { /* ended */ } }, { once: true }); },
      async pull(c) { try { const { done, value } = await reader.read(); if (done) c.close(); else c.enqueue(value); } catch (e) { try { c.error(e); } catch { /* ended */ } } },
    }), { status: res.status, headers: res.headers });
  };
  return { unit, bridge, korg: createKorgLink({ fetch: fetchFn }), stop: async () => { bridge.close(); await unit.stop(); } };
}

/** An editor context as the generic module makes it, with what these pages use. */
function fakeG(korg) {
  const g = new Emitter();
  const rec = { names: [], busy: [], errors: [], nav: [], subs: [], patches: [], puts: [] };
  const lib = {
    subs: () => rec.subs.map((s) => ({ id: s.id, name: s.name, device: s.device })),
    createSub: async (name, o) => { const id = `s${rec.subs.length + 1}`; rec.subs.push({ id, name, device: o?.device }); return id; },
    addPatches: async (sub, patches) => { rec.patches.push(...patches.map((p) => ({ sub, p }))); },
    allRows: async () => rec.patches.map(({ sub, p }, id) => ({ sub, id, name: p.name, kind: p.kind, device: p.device.id, model: p.device.model })),
    getPatch: async (sub, id) => rec.patches[id]?.p ?? null,
  };
  Object.assign(g, {
    def, entry: { id: 'korg-opsix', maker: 'Korg', model: 'opsix', title: 'Korg opsix', type: 'synth' },
    ctx: { deviceId: 0, channel: 0 }, objectData: {}, loadedKeys: new Set(), loading: new Set(), slotNames: {}, connected: false, rec,
    setSlotName: (...a) => rec.names.push(a), setBusy: (...a) => rec.busy.push(a), error: (e) => rec.errors.push(e), nav: (p) => rec.nav.push(p),
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); this.emit('object', key); },
    client: { hold: null }, host: { shell: { mainLibrary: async () => lib }, library: {
      put: async (e) => { rec.puts.push(e); return rec.puts.length; },
      list: async (device) => rec.puts.map((e, i) => ({ ...e, id: i + 1, created: i })).filter((e) => e.device === device),
    } },
  });
  linkOf(g, { korg });
  return g;
}
const until = async (check, ms = 60000, what = 'condition') => {
  const end = Date.now() + ms;
  while (!(await check())) { if (Date.now() > end) assert.fail(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 10)); }
};

// ------------------------------------------------------------------ tests
test('opsix link: without a bridge (a static web host) the page shows the link as unavailable, never an error', async () => {
  const restore = installFakeDom();
  try {
    const { linkPage } = await import('../js/devices/defs/korg-opsix-link-ui.js');
    for (const fetchFn of [
      async () => new Response('<html>Not found</html>', { status: 404, headers: { 'content-type': 'text/html' } }),
      async () => new Response(JSON.stringify({ hello: 1 }), { status: 200 }),
      async () => { throw new TypeError('Failed to fetch'); },
    ]) {
      const g = fakeG(createKorgLink({ fetch: fetchFn }));
      const root = document.createElement('div');
      const v = linkPage(root, g);
      await settle(6);
      assert.match(root.textContent, /Not available here: the USB link needs the desktop app/);
      const buttons = root.findAll((e) => e.tagName === 'BUTTON');
      assert.ok(buttons.length >= 4);
      assert.ok(buttons.every((b) => b.disabled), 'every link button is disabled');
      assert.deepEqual(g.rec.errors, [], 'no error shown');
      assert.equal(linkOf(g).state, 'no-bridge');
      // a read asked anyway says why, as a LinkError (the buttons never ask)
      await assert.rejects(linkOf(g).programList(), (e) => e.code === 'no-bridge');
      v.destroy();
    }
    // the Program page offers its link actions only once a bridge answered somewhere in the app (action.available)
    assert.equal(bridgeKnown(), false);
    assert.deepEqual(shownActions(), ['Open file...', 'Save .op6program']);
  } finally { restore(); }
});

test('opsix link: the Sound Librarian\'s files, laid out as Korg\'s librarian writes them', () => {
  // FileInfo bytes as in the user's own librarian files (backup.op6all, backup.op6lib, current.op6global)
  assert.equal(hex(PB.encode(L_TEST.fileInfo('.op6all'))), '0801120b0a072e6f7036616c6c1801');
  assert.equal(hex(PB.encode(L_TEST.fileInfo('.op6lib'))), '0801120b0a072e6f70366c69621801');
  assert.equal(hex(PB.encode(L_TEST.fileInfo('.op6global'))), '0801120e0a0a2e6f7036676c6f62616c1801');
  const programs = [1, 2, 3].map((s) => ({ slot: s, data: pack(INIT.perf, infoOf(s)) }));
  const all = op6allFile({ favourites: FAVS, global: { operator6: OP6, systemPreferences: PREFS }, programs });
  const c = PB.readContainer(all);
  assert.deepEqual(c.payloads.map((p) => [p.type, p.items, p.bytes.length]), [['.op6all', 1, FAVS.length]]);
  assert.equal(c.more.length, 2, 'then the global settings and the programs');
  // a bundle item: info (field 1) then the performance (field 10), as the librarian orders them
  const bundle = c.more[1];
  assert.equal(bundle[0], 0x1a);
  const item = PB.decode(bundle, 'SoundListBundle').item[0];
  assert.deepEqual(item.$o, [1, 10]);
  const back = readOp6all(all);
  assert.equal(hex(back.favourites), hex(FAVS));
  assert.equal(hex(back.global.operator6), hex(OP6));
  assert.equal(hex(back.global.systemPreferences), hex(PREFS));
  assert.deepEqual(back.programs.map((p) => p.name), ['Program 1', 'Program 2', 'Program 3']);
  back.programs.forEach((p, i) => { const u = unpack(p.data); assert.equal(hex(u.perf), hex(INIT.perf)); assert.equal(hex(u.info), hex(infoOf(i + 1))); });
  // the stored programs the unit sends go in as they are (no editor data needed)
  assert.equal(hex(op6allFile({ favourites: FAVS, global: { operator6: OP6, systemPreferences: PREFS }, programs: [1, 2, 3].map((s) => ({ container: stored(s) })) })), hex(all));
  // .op6lib: the favourites first in the bundle
  const lib = op6libFile({ favourites: FAVS, programs });
  const lc = PB.readContainer(lib);
  assert.deepEqual(lc.payloads.map((p) => p.type), ['.op6lib']);
  assert.equal(hex(PB.encode(PB.decode(lc.payloads[0].bytes, 'SoundListBundle').sound_list)), hex(FAVS));
  assert.deepEqual(programsOf(lib).map((p) => p.name), ['Program 1', 'Program 2', 'Program 3']);
  // .op6global: storage = |Operator6|, preferences = |System Preferences|
  const gl = PB.decode(PB.readContainer(op6globalFile({ operator6: OP6, systemPreferences: PREFS })).payloads[0].bytes, 'Operator6.Operator6GlobalSettings');
  assert.equal(hex(PB.encode(gl.storage)), hex(OP6));
  assert.equal(hex(PB.encode(gl.preferences)), hex(PREFS));
  assert.deepEqual(PB.readContainer(op6favsFile(FAVS)).payloads.map((p) => [p.type, p.bytes.length]), [['.op6favs', FAVS.length]]);
  // the favourites' slots; an empty place is 0
  const slots = favouriteSlots(FAVS);
  assert.equal(slots.length, 64);
  assert.deepEqual(slots.slice(0, 3), [1, 8, 15]);
  assert.equal(slots[63], 0);
  // the Branch Library kinds identify these files
  const kinds = Object.fromEntries(def.files.map((k) => [k.kind, k]));
  assert.match(kinds.op6all.identify(all, 'my backup.op6all').notes, /^3 programs, favourites, global settings$/);
  assert.equal(kinds.op6all.identify(all, 'my backup.op6all').name, 'my backup');
  assert.equal(kinds.op6all.identify(lib, 'x.op6lib'), null);
  assert.equal(kinds.op6lib.identify(lib, 'x.op6lib').notes, '3 programs, favourites');
  assert.equal(kinds.op6lib.identify(Uint8Array.from([1, 2, 3]), 'x.op6lib'), null);
  assert.deepEqual(bankSlots([4]).slice(0, 2), [401, 402]);
});

test('opsix link: the edit buffer keeps the stored program\'s info, named as the unit names the buffer', () => {
  const e = editBufferData({ perf: INIT.perf, infoBytes: infoOf(145), info: { name: 'Edited name' } });
  assert.equal(e.name, 'Edited name');
  assert.equal(e.category, 'Bass');
  assert.equal(nameOf(e.data), 'Edited name');
  assert.equal(model(e.data).info.author, 'Fake');
  // no stored program behind it (a new sound): the digest's info alone
  const f = editBufferData({ perf: INIT.perf, infoBytes: null, info: { name: 'New', author: 'Me', instrument_main_category: ['Lead'] } });
  assert.deepEqual([f.name, f.category, model(f.data).info.author], ['New', 'Lead', 'Me']);
  // the program object files programs under the Head Library's categories
  assert.equal(programObj().category(e.data), 'synth-bass');
  assert.equal(programObj().category(f.data), 'hard-lead');
  assert.equal(programObj().category(initProgram()), null);
});

test('opsix link: reads through the bridge (fake opsix): state, list, Get, edit buffer, favourites, global, reopening', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    await L.check();
    assert.equal(L.state, 'open', L.why);
    assert.deepEqual([L.unit.product, L.unit.os, L.unit.address, L.unit.checked, L.unit.unitId], ['opsix', '3.1.2', A, true, '0fake001']);
    assert.equal(bridgeKnown(), true);
    assert.deepEqual(shownActions(), ['Open file...', 'Save .op6program', 'Get edit buffer', 'Send to edit buffer', 'Write to slot...'], 'the Program page offers the link actions now');

    const list = await L.programList();
    assert.equal(list.length, 500);
    assert.deepEqual([list[0].slot, list[0].name, list[0].category, list[0].author], [1, 'Program 1', 'Bass', 'Fake']);
    assert.deepEqual([L.current.slot, L.current.name], [145, 'Program 145']);
    assert.equal(g.rec.names.length, 500, 'the Panel page\'s program lists get the names');
    assert.deepEqual(g.rec.names[144], ['panel', 1, 44, 'Program 145']);

    const p = await L.program(7);
    assert.deepEqual([p.slot, p.name, p.category], [7, 'Program 7', 'Bass']);
    assert.ok(isProgramData(p.data));
    assert.equal(nameOf(p.data), 'Program 7');
    assert.ok(model(p.data).voice, 'an opsix voice');

    const eb = await L.editBuffer();
    assert.deepEqual([eb.slot, eb.name], [145, 'Program 145']);
    assert.equal(hex(unpack(eb.data).perf), hex(INIT.perf));

    const f = await L.favourites();
    assert.equal(hex(f.bytes), hex(FAVS));
    assert.equal(f.slots[1], 8);

    const gl = await L.global();
    assert.equal(hex(gl.operator6), hex(OP6));
    assert.equal(hex(gl.systemPreferences), hex(PREFS));
    assert.deepEqual(gl.rows.map((r) => [r.group, r.label, r.text]), [['opsix', 'Display Brightness', '7'], ['System', 'Master Tune', '0 cents (440.00 Hz)']]);
    // the system updater's objects never reached the unit
    assert.ok(!t.unit.log.some((c) => /Software Update|Debug Settings/.test(JSON.stringify(c.request))), 'no call named the updater');
    assert.ok(t.unit.log.every((c) => !/^(Set|Import|Delete|Write(?!ToBuffer)|Save|Load|Execute)/.test(c.method)), 'reads only');

    // the bridge closes an idle session: the next read opens a new one
    const before = L.session.id;
    await t.bridge.handle(new Request(`${ORIGIN}/link/korg/close`, { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: JSON.stringify({ session: before }) }));
    const again = await L.program(3);
    assert.equal(again.name, 'Program 3');
    assert.notEqual(L.session.id, before);
    assert.equal(L.state, 'open');

    // the page: the list from the unit, Get into the Program page
    const { linkPage } = await import('../js/devices/defs/korg-opsix-link-ui.js');
    const root = document.createElement('div');
    const v = linkPage(root, g);
    await until(() => root.findAll((e) => e.tagName === 'TR').length > 500, 10000, 'the program list');
    assert.match(root.textContent, /Connected over the USB link/);
    assert.match(root.textContent, /opsix, OS 3\.1\.2, at 169\.254\.11\.240/);
    assert.match(root.textContent, /In use: 145 Program 145/);
    const row = root.findAll((e) => e.tagName === 'TR' && e.textContent.startsWith('012Program 12'))[0];
    row.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Get')[0].click();
    await until(() => g.objectData.program, 5000, 'Get');
    assert.equal(nameOf(g.objectData.program), 'Program 12');
    assert.deepEqual(g.rec.nav, ['program']);
    // the bank filter
    const bank = root.findAll((e) => e.tagName === 'SELECT')[0];
    bank.value = '4';
    bank.dispatchEvent(new Event('change'));
    assert.equal(root.findAll((e) => e.tagName === 'TR').length, 101);
    v.destroy();
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('opsix link: a bank into the Head Library and a full backup, as background jobs', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const ui = await import('../js/devices/defs/korg-opsix-link-ui.js');
    // one bank, its own sub-library
    const go = ui.banksToHeadLibrary(g, { ticked: [1] });
    await answer('Add');
    await go;
    await until(() => g.job, 5000, 'the job');
    assert.equal(g.job.title, 'Reading opsix programs');
    await g.job.finished;
    assert.equal(g.rec.subs.length, 1);
    assert.match(g.rec.subs[0].name, /^opsix 101-200 /);
    assert.equal(g.rec.subs[0].device.id, 'korg-opsix');
    assert.equal(g.rec.patches.length, 100);
    const first = g.rec.patches[0].p;
    assert.deepEqual([first.name, first.kind, first.category.id, first.tags, first.source.slot], ['Program 101', 'program', 'synth-bass', ['Bass'], '101']);
    assert.equal(g.rec.patches[1].p.category.id, 'hard-lead');
    assert.ok(g.rec.busy.some(([n, s]) => n === 1 && /Reading opsix programs: \d+ %/.test(s)), 'a status line with progress');
    assert.equal(g.job, null);

    // the full backup: an .op6all entry in the Branch Library
    ui.backupAll(g);
    await g.job.finished;
    assert.equal(g.rec.puts.length, 1);
    const e = g.rec.puts[0];
    assert.equal(e.kind, 'op6all');
    assert.equal(e.device, 'korg-opsix');
    const back = readOp6all(e.bytes);
    assert.equal(back.programs.length, 500);
    assert.equal(back.programs[499].name, 'Program 500');
    assert.equal(hex(back.favourites), hex(FAVS));
    assert.equal(hex(back.global.operator6), hex(OP6));
    assert.deepEqual(g.rec.errors.map(String), []);

    // the entry's own action: all of it into the Head Library, all in one sub-library
    const api = { g };
    const add = ui.entryToHeadLibrary(api, { name: 'backup', bytes: e.bytes }, programsOf);
    await settle(4);
    const dlg = document.body.findAll((x) => x.tagName === 'WA-DIALOG' && x.open).pop();
    const mode = dlg.findAll((x) => x.tagName === 'SELECT')[0];
    mode.value = 'one';
    mode.dispatchEvent(new Event('change'));
    await answer('Add');
    await add;
    assert.equal(g.rec.subs.length, 2);
    assert.equal(g.rec.patches.length, 600);
    assert.ok(g.rec.patches.slice(100).every((x) => x.sub === 's2'));
    linkOf(g).close();
  } finally { restore(); await t.stop(); }
});

// ------------------------------------------------------------------ writes (row 68d)
test('opsix link: a stored program for a slot, and what a file holds for sending', () => {
  // the unit's own container comes out byte for byte (uuid, index, product as the unit has them)
  const own = container(Buffer.from(PB.encode(PB.create('FileInfo', { korg_file_version: 1, payload_info: [PB.create('PayloadInfo', { type: 'Performance', version: 2, num_items: 1 }), PB.create('PayloadInfo', { type: 'ObjectInfo', num_items: 1 })] }))),
    Buffer.from(INIT.perf), Buffer.from(infoOf(7, { index_in_collection: 6, product: 'x18101' })));
  const data = programOf(own).data;
  assert.equal(slotOfData(data), 7);
  assert.equal(hex(slotContainer(data, 7)), hex(own));
  // into another slot: that slot's uuid and index; slot 1 has no index (as the unit keeps it); the rest kept
  const to = (slot) => PB.decode(PB.readContainer(slotContainer(data, slot)).payloads[1].bytes, 'ObjectInfo');
  assert.deepEqual([slotOfData(programOf(slotContainer(data, 300)).data), to(300).index_in_collection, to(300).name, to(300).author], [300, 299, 'Program 7', 'Fake']);
  assert.equal(to(1).index_in_collection, undefined);
  assert.equal(to(1).product, 'x18101');
  assert.throws(() => slotContainer(data, 501), (e) => e.code === 'bad-request');
  assert.throws(() => slotContainer(Uint8Array.from([1, 2, 3]), 1), (e) => e.code === 'bad-request');

  // fileParts: programs by their uuid's slot (else the file's order), favourites, global settings
  const programs = [9, 2, 400].map((s) => ({ slot: s, data: pack(INIT.perf, infoOf(s)) }));
  const all = fileParts(op6allFile({ favourites: FAVS, global: { operator6: OP6, systemPreferences: PREFS }, programs }));
  assert.deepEqual([all.type, all.programs.map((p) => [p.slot, p.name]), hex(all.favourites), hex(all.global.operator6), hex(all.global.systemPreferences)],
    ['.op6all', [[9, 'Program 9'], [2, 'Program 2'], [400, 'Program 400']], hex(FAVS), hex(OP6), hex(PREFS)]);
  const twice = fileParts(op6libFile({ favourites: FAVS, programs: [programs[0], programs[0]] }));
  assert.deepEqual([twice.type, twice.programs.map((p) => p.slot), hex(twice.favourites), twice.global], ['.op6lib', [1, 2], hex(FAVS), null], 'the same uuid twice: the file\'s order');
  assert.deepEqual(fileParts(op6globalFile({ operator6: OP6, systemPreferences: PREFS })).programs, []);
  assert.equal(hex(fileParts(op6favsFile(FAVS)).favourites), hex(FAVS));
  assert.equal(fileParts(Uint8Array.from([1, 2, 3])), null);
  // the Branch Library: its programs for the bulk Add to Head Library; the settings files are kinds of their own
  const kinds = Object.fromEntries(def.files.map((k) => [k.kind, k]));
  const bytes = op6allFile({ favourites: FAVS, global: { operator6: OP6, systemPreferences: PREFS }, programs });
  assert.deepEqual(kinds.op6all.patches(bytes).map((p) => [p.object, p.name, p.tags]), [['program', 'Program 9', ['Bass']], ['program', 'Program 2', ['Lead']], ['program', 'Program 400', ['Lead']]]);
  assert.equal(kinds.op6global.identify(op6globalFile({ operator6: OP6, systemPreferences: PREFS }), 'mine.op6global').notes, 'global settings');
  assert.equal(kinds.op6favs.identify(op6favsFile(FAVS), 'mine.op6favs').name, 'mine');
  assert.ok(kinds.op6all.actions.some((a) => a.label === 'Send to the opsix...' && a.available));
  assert.equal(typeof def.completeDump, 'function');
});

test('opsix link: writes through the bridge (fake opsix): a backup first, then each write read back', async () => {
  const t = await setup(writesUnit);
  const restore = installFakeDom();
  const ui = await import('../js/devices/defs/korg-opsix-link-ui.js');
  const { patchFromObject } = await import('../js/devices/patches.js');
  const dlg = async (re) => { await until(() => openDialog() && re.test(openDialog().textContent), 10000, `a dialog ${re}`); return openDialog(); };
  const perfNamed = (name) => PB.encode({ ...PB.decode(INIT.perf, 'Performance'), name });
  const dataNamed = (name, slot = 7) => pack(perfNamed(name), infoOf(slot, { name }));
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    await L.check();
    assert.equal(L.state, 'open', L.why);

    // the edit buffer: the writes session opens (Add), reads its backup into the Branch Library, then writes
    await ui.sendEditBuffer(g, dataNamed('Sent MM'));
    assert.equal(hex(t.unit.blocks.get('|Current Performance|Object')), hex(perfNamed('Sent MM')));
    assert.equal(g.rec.puts.length, 1);
    const kept = g.rec.puts[0];
    assert.deepEqual([kept.kind, kept.linkBackup, kept.unitId, kept.device], ['op6all', true, '0fake001', 'korg-opsix']);
    const back = readOp6all(kept.bytes);
    assert.deepEqual([back.programs.length, back.programs[144].name, hex(back.favourites), hex(back.global.operator6)], [500, 'Program 145', hex(FAVS), hex(OP6)]);
    assert.equal(t.unit.clients.size, 1, 'the unit lists the app as a client');
    assert.ok(g.rec.busy.some(([n, s]) => n === 1 && /Sending to the opsix edit buffer/.test(s)), 'a status line');

    // a program into a slot: asks first, naming the slot and what it holds; Cancel writes nothing
    const p300 = dataNamed('Pad MM');
    let go = ui.writePrograms(g, [{ slot: 300, name: 'Pad MM', data: p300 }], { from: 'a test' });
    assert.match((await dlg(/replaces/)).textContent, /300 {2}Program 300 {2}-> {2}Pad MM/);
    await answer('Cancel');
    assert.equal(await go, undefined);
    assert.equal(t.unit.store.size, 0);
    go = ui.writePrograms(g, [{ slot: 300, name: 'Pad MM', data: p300 }]);
    await dlg(/replaces/);
    await answer('Write');
    const r = await go;
    assert.deepEqual(r, { written: [300], reloaded: false });
    assert.equal(hex(t.unit.store.get(300)), hex(slotContainer(p300, 300)));
    assert.equal(g.rec.puts.length, 1, 'the same writes session: no second backup');
    assert.equal(L.list[299].name, 'Program 300', 'the list was read again (the fake names slots by number)');

    // Write to slot... on the Program page: the program in use is loaded again after it is written
    go = ui.writeToSlot(g, dataNamed('Lead MM', 145));
    const d1 = await dlg(/This replaces 145 "Program 145"/);
    assert.equal(String(d1.findAll((e) => e.tagName === 'SELECT')[0].value), '145', 'the slot the program came from');
    await answer('Write');
    assert.deepEqual(await go, { written: [145], reloaded: true });
    assert.ok(t.unit.log.some((c) => c.method === 'CopyFromDatabase'));

    // Head Library programs into slots from a first slot on
    g.rec.subs.push({ id: 's1', name: 'Mine', device: { id: 'korg-opsix' } });
    for (const n of ['One', 'Two']) g.rec.patches.push({ sub: 's1', p: patchFromObject(g.entry, def, programObj(), dataNamed(n, 1), { name: n }) });
    go = ui.headLibraryToOpsix(g);
    const d2 = await dlg(/First slot/);
    d2.findAll((e) => e.tagName === 'SELECT')[1].value = '499';
    await answer('Next...');
    assert.match((await dlg(/replace/)).textContent, /499 {2}Program 499 {2}-> {2}One.*500 {2}Program 500 {2}-> {2}Two/);
    await answer('Write');
    assert.deepEqual((await go).written, [499, 500]);
    assert.equal(slotOfData(programOf(t.unit.store.get(500)).data), 500);

    // a file: programs, favourites and global settings (the settings fields only; the USB mode kept)
    const favs = PB.encode(PB.create('SoundList', { item: Array.from({ length: 64 }, (_, i) => PB.create('SoundList.Item', { uuid: opsixSlotUuid(64 - i) })) }));
    // |Operator6| 6 {1: 60} (display brightness); |System Preferences| 104 {1: 6} (metronome volume)
    const file = op6allFile({ favourites: favs, global: { operator6: Buffer.from('3202083c', 'hex'), systemPreferences: Buffer.from('c206020806', 'hex') }, programs: [{ slot: 3, data: dataNamed('Three', 3) }] });
    go = ui.sendFile(g, { name: 'my file', bytes: file });
    const d3 = await dlg(/Global settings/);
    const boxes = d3.findAll((e) => e.tagName === 'INPUT');
    assert.deepEqual(boxes.map((b) => [b.checked, b.disabled]).slice(0, 7), [[true, false], [false, true], [false, true], [false, true], [false, true], [true, false], [false, false]]);
    boxes[6].checked = true;
    await answer('Next...');
    const d4 = await dlg(/favourites are replaced/);
    assert.match(d4.textContent, /003 {2}Program 3 {2}-> {2}Three/);
    assert.match(d4.textContent, /global settings are replaced/);
    await answer('Write');
    const rf = await go;
    assert.deepEqual([rf.written, rf.favourites.letGo, rf.global.gadget], [[3], false, 'kept']);
    assert.equal(hex(t.unit.blocks.get('|Operator6|Set List')), hex(favs));
    assert.equal(hex(t.unit.blocks.get('|Operator6')), hex(OP6) + '3202083c', 'set_list kept, display brightness from the file');
    assert.equal(hex(t.unit.blocks.get('|System Preferences')), hex(PREFS) + 'c206020806', 'the server name kept, metronome volume from the file');

    // a new writes session reads a new backup; one equal to the last kept is not kept again
    L.dropWriter();
    await ui.sendEditBuffer(g, dataNamed('Again'));
    assert.equal(g.rec.puts.length, 2, 'the opsix changed since the first backup');
    L.dropWriter();
    await ui.sendEditBuffer(g, dataNamed('Again'));
    assert.equal(g.rec.puts.length, 2, 'nothing changed: the last backup stands');
    // every write went by path, through the bridge's steps
    assert.ok(t.unit.log.filter((c) => /ReadFromBuffer|ImportFromBuffer|CopyFromDatabase|SetValue/.test(c.method)).every((c) => !c.request.object_path || c.request.object_path.path), 'by path');
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
    await until(() => t.unit.clients.size === 0, 3000, 'closing removes the client');
  } finally { restore(); await t.stop(); }
});
