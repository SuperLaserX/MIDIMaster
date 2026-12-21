// modwave: the "USB link" page and the writes the pages, the Generator and the Branch Library take from it
// (js/devices/defs/korg-modwave-link-ui.js, korg-modwave-session.js), through the real bridge (server/link) to a fake
// modwave (tests/helpers/fake-korg.mjs) that holds real performances and programs and takes the Editor/Librarian's
// writes. No instrument is needed. Without a bridge the page says the link is unavailable, never an error.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { MODWAVE } from '../server/link/korg-modwave.mjs';
import { FakeUnit, productUuid } from './helpers/fake-korg.mjs';
import { installFakeDom, settle, answer, openDialog, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { createKorgLink } from '../js/core/link/korg-link.js';
import * as F from '../js/devices/defs/korg-modwave-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import { SET_LIST_ITEMS } from '../js/devices/defs/korg-modwave-link.js';
import { linkOf, bridgeKnown, storeSound } from '../js/devices/defs/korg-modwave-session.js';
import def from '../js/devices/defs/korg-modwave.js';

const ORIGIN = 'http://localhost:8020';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const A = '169.254.9.200';
const hex = (b) => Buffer.from(b || []).toString('hex');
const PERF = def.objects.find((o) => o.key === 'perf');
const PROG = def.objects.find((o) => o.key === 'prog');
const shown = (obj, g) => obj.actions.filter((a) => !a.available || a.available(g)).map((a) => a.label);
const calls = (unit, name) => unit.log.filter((c) => `${c.service}.${c.method}` === name);
const ui = () => import('../js/devices/defs/korg-modwave-link-ui.js');

// ------------------------------------------------------------------ the data the fake modwave holds
const PERF_MSG = Buffer.from(M.unpack(M.initPerformance()).msg);
const PROG_MSG = Buffer.from(M.unpack(M.initProgram()).msg);
const pbf = (fields) => {
  const out = [];
  const varint = (v) => { let n = BigInt.asUintN(64, BigInt(v)); do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; out.push(b); } while (n); };
  for (const [no, v] of fields) {
    if (typeof v === 'number') { varint(no << 3); varint(v); continue; }
    const body = typeof v === 'string' ? [...Buffer.from(v)] : Buffer.isBuffer(v) ? [...v] : [...pbf(v)];
    varint((no << 3) | 2); varint(body.length); out.push(...body);
  }
  return Buffer.from(out);
};
const infoBytes = (info) => Buffer.from(PB.encode(PB.create('ObjectInfo', info)));
const itemOf = (payload, data, info) => Buffer.from(F.writeItem({ type: payload, data, info: infoBytes(info) }));
const setListMsg = (name, rows, uuid) => Buffer.from(PB.encode(PB.create('SoundList', {
  name, item: Array.from({ length: SET_LIST_ITEMS }, (_, i) => PB.create('SoundList.Item', rows[i] ? { uuid: Uint8Array.from(productUuid(rows[i])) } : {})), uuid: Uint8Array.from(uuid),
})));
const SET_ROWS = { 16001: [5001, 5002, 5003, 5010, 5011], 16002: [5002], 16003: [5010, 5011] };
const SYSPREFS = pbf([[2, [[1, 3]]], [5, 'Korg modwave 1'], [7, [[1, 0]]], [24, [[1, 1]]], [104, [[1, 5]]]]);
const PRODUCT = pbf([[1, [[1, productUuid(16003)], [2, [[1, 0]]], [11, [[1, 0]]], [15, [[1, 100]]]]]]);
const CAL = pbf([[1, [[1, 0], [2, 1]]]]);

/**
 * A modwave taking the librarian's writes: the first two rows of each type are factory sounds; row 5001 is the
 * factory Init Performance; the set list in use is the user's set list 16003.
 */
function modwaveUnit() {
  const u = new FakeUnit({ product: 'modwave', identity: { product_version: '2.2.1', system_architecture: 'cm3', product_model_name: 'original' } });
  u.data = new Map();
  const seen = new Map();
  for (const [row, r] of u.db) {
    const n = seen.get(r.type) || 0;
    seen.set(r.type, n + 1);
    if (n < 2) r.info.write_protected = true;
    u.data.set(row, r.type === 5 ? PERF_MSG : r.type === 4 ? PROG_MSG : r.type === 16 ? setListMsg(r.info.name, SET_ROWS[row] || [], r.info.uuid) : pbf([[1, `${r.payload} ${row}`], [3, 7]]));
  }
  u.db.get(5001).info.name = ' Init Performance';
  u.nextRow = 90001;
  u.blocks = new Map([['|System Preferences', SYSPREFS], ['|modwave', PRODUCT], ['|Current Performance|Object', PERF_MSG]]);
  u.clients = new Map();
  const items = SET_ROWS[16003];
  u.objects.find((o) => o.path === '|modwave|Set List Slot').value = { int_value: 0 };
  u.objects.push(
    { path: '|modwave|Set List Select', id: 54, value: { int_64_value: 16003 }, text: 'Set List 16003', descriptor: 543 },
    { path: '|modwave|Set List|Name', id: 55, value: { string_value: 'Set List 16003' }, text: 'Set List 16003', descriptor: 54 },
    { path: '|modwave|Set List|Items', id: 56 },
    ...Array.from({ length: SET_LIST_ITEMS }, (_, i) => ({ path: `|modwave|Set List|Items|${i}`, id: 100 + i, value: { int_64_value: items[i] ?? 0 }, text: '', descriptor: 569 })),
    { path: '|modwave|Memory Protect', id: 57, value: { int_value: 0 }, text: 'Off', descriptor: 47 },
    { path: '|System Preferences|USB Gadget Mode', id: 37, value: { int_value: 1 }, text: 'NCM', descriptor: 11 },
  );
  const select = u.find({ path: '|Current Performance|Select' });
  select.text = ' Init Performance';
  const no = { result: 'RESULT_NO_OBJECT' };
  const nameOf = (row) => u.db.get(Number(row))?.info.name ?? '';
  const exported = (row) => { const r = u.db.get(row); return itemOf(r.payload, u.data.get(row), r.info); };
  u.on('ClientService.Add', (q) => { const id = 7; u.clients.set(id, q.client_name); return { client_id: id }; });
  u.on('ClientService.Remove', (q) => { u.clients.delete(q.client_id); return {}; });
  u.on('ClientService.SetDateTime', () => ({}));
  u.on('SoundLibraryService.GetAllSampleCollectionInfo', () => ({}));
  u.on('FileSystemService.GetCalibrationData', () => ({ calibration_data: CAL }));
  u.on('SoundLibraryService.ExportToBuffer', (q) => {
    const rows = (q.row_id || []).map(Number);
    if (rows.some((row) => !u.data.has(row))) return { result: 'RESULT_FILE_IO_ERROR', buffer: rows.map(() => Buffer.alloc(0)) };
    return { buffer: rows.map(exported) };
  });
  u.on('ObjectService.GetDigest', (q) => {
    const d = u.digestOf(u.find(q.object_path));
    if (d.full_path === '|Current Performance|Object') { d.database_row_id = Number(select.value.int_64_value); d.object_info = { name: nameOf(select.value.int_64_value), author: 'Fake' }; }
    return d;
  });
  u.on('ObjectService.WriteToBuffer', (q) => { const o = u.find(q.object_path); return o ? { buffer: u.blocks.get(o.path) ?? Buffer.from('buffer of ' + o.path) } : no; });
  u.on('ObjectService.ReadFromBuffer', (q) => { const o = u.find(q.object_path); if (!o) return no; u.blocks.set(o.path, Buffer.from(q.buffer || [])); return {}; });
  u.on('ObjectService.CopyFromDatabase', (q) => (u.data.has(Number(q.database_row_id)) ? { object_info: { name: nameOf(q.database_row_id) } } : no));
  u.on('ObjectService.SetValue', (q) => {
    const o = u.find(q.object_path);
    if (!o) return no;
    o.value = q.value;
    o.text = q.value.int_64_value !== undefined ? nameOf(q.value.int_64_value) : String(Object.values(q.value)[0]);
    if (o.path === '|modwave|Set List Select') {
      // as on the unit: the set list's name and items follow the select a moment later
      setTimeout(() => {
        const sl = PB.decode(u.data.get(Number(q.value.int_64_value)), 'SoundList');
        const rowOf = (uuid) => [...u.db].find(([, r]) => uuid?.length && Buffer.from(r.info.uuid).equals(Buffer.from(uuid)))?.[0] ?? 0;
        u.find({ path: '|modwave|Set List|Name' }).value = { string_value: sl.name };
        for (let i = 0; i < SET_LIST_ITEMS; i++) u.find({ path: `|modwave|Set List|Items|${i}` }).value = { int_64_value: rowOf(sl.item?.[i]?.uuid) };
      }, 150);
    }
    return {};
  });
  u.on('SoundLibraryService.ImportFromBuffer', (q) => {
    const it = F.readItem(new Uint8Array(q.buffer?.[0] || []));
    if (!it || !it.sound) return { result: 'RESULT_FILE_CONTENT_ERROR' };
    const info = u.codec.decode('ObjectInfo', Buffer.from(it.info));
    let row = [...u.db].find(([, r]) => Buffer.from(r.info.uuid).equals(Buffer.from(info.uuid)))?.[0] ?? 0;
    const existed = row > 0;
    if (existed && q.make_unique) { info.uuid = Buffer.alloc(16, 0x77); info.uuid.writeUInt32BE(u.nextRow, 0); row = 0; }
    if (existed && !q.make_unique && u.db.get(row).info.write_protected) return { result: 'RESULT_WRONG_PARAMETER' };
    const same = existed && !q.make_unique && u.data.get(row).equals(Buffer.from(it.data));
    if (!row) row = u.nextRow++;
    if (!q.dry_run) {
      u.db.set(row, { type: it.sound.type, payload: it.type, info: { ...info, last_modified_unix_time: 1765000000 } });
      u.data.set(row, Buffer.from(it.data));
    }
    return { ...(existed && !q.make_unique ? { num_records_updated: 1 } : { num_records_imported: 1 }),
      imported_record: [{ uuid: info.uuid, row_id: row, file_difference: [!same], already_existed: existed && !q.make_unique, name: info.name }] };
  });
  const COLUMNS = { COLUMN_NAME: 'name', COLUMN_AUTHOR: 'author', COLUMN_NOTE: 'note', COLUMN_INSTRUMENT_MAIN_CATEGORY: 'instrument_main_category', COLUMN_INSTRUMENT_SUB_CATEGORY: 'instrument_sub_category' };
  const rowsOf = (pairs) => { const out = []; for (let i = 0; i + 1 < pairs.length; i += 2) for (let r = Number(pairs[i]); r < Number(pairs[i + 1]); r++) out.push(r); return out; };
  u.on('SoundLibraryService.UpdateMetadata', (q) => {
    for (const row of rowsOf(q.id_range || [])) {
      const r = u.db.get(row);
      if (!r) return { result: 'RESULT_WRONG_PARAMETER' };
      for (const c of q.column_to_update || []) r.info[COLUMNS[c]] = q.example_record?.info?.[COLUMNS[c]] ?? (COLUMNS[c].startsWith('instrument') ? [] : '');
    }
    return {};
  });
  u.on('SoundLibraryService.DeleteSound', (q) => { for (const row of rowsOf(q.id_range || [])) { u.db.delete(row); u.data.delete(row); } return {}; });
  return u;
}

/** The bridge in-process with the modwave profile; its "network" the fake unit at A. */
async function setup(unit = modwaveUnit()) {
  await unit.start();
  const dial = ({ host, port }) => {
    const to = host === A ? (port === 50000 ? unit.callPort : port === 50001 ? unit.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const korgBridge = createKorgBridge({
    dial, interfaces: () => [ADAPTER], profiles: [MODWAVE],
    mdns: async (list) => [{ name: 'Korg modwave 1', host: 'Korgmodwave1.local', address: A, via: list[0]?.address }],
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

/** An editor context as the generic module makes it, with what these pages use (toasts recorded). */
function fakeG(korg) {
  const g = new Emitter();
  const rec = { busy: [], errors: [], nav: [], subs: [], patches: [], puts: [], library: [] };
  const lib = {
    subs: () => rec.subs.map((s) => ({ id: s.id, name: s.name, device: s.device })),
    createSub: async (name, o) => { const id = `s${rec.subs.length + 1}`; rec.subs.push({ id, name, device: o?.device }); return id; },
    addPatches: async (sub, patches) => { rec.patches.push(...patches.map((p) => ({ sub, p }))); },
    allRows: async () => rec.patches.map(({ sub, p }, id) => ({ sub, id, name: p.name, kind: p.kind, device: p.device.id, model: p.device.model, hasCommon: !!p.common })),
    getPatch: async (sub, id) => rec.patches[id]?.p ?? null,
  };
  Object.assign(g, {
    def, entry: { id: 'korg-modwave', maker: 'Korg', model: 'modwave', title: 'Korg modwave', type: 'synth' },
    ctx: { deviceId: 0, channel: 0 }, objectData: {}, loadedKeys: new Set(), loading: new Set(), slotNames: {}, connected: false, rec,
    setSlotName: () => {}, setBusy: (...a) => rec.busy.push(a), error: (e) => rec.errors.push(e), nav: (p) => rec.nav.push(p),
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); this.emit('object', key); },
    client: { hold: null }, host: { shell: { mainLibrary: async () => lib }, library: {
      put: async (e) => { rec.puts.push(e); return rec.puts.length; },
      list: async (device) => rec.puts.map((e, i) => ({ ...e, id: i + 1, created: i })).filter((e) => e.device === device),
    } },
  });
  g.on('library', (name) => rec.library.push(name));
  linkOf(g, { korg });
  return g;
}
const until = async (check, ms = 20000, what = 'condition') => {
  const end = Date.now() + ms;
  while (!(await check())) { if (Date.now() > end) assert.fail(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 10)); }
};
/** Press a dialog's button once the dialog is there. */
async function press(label, ms = 10000) {
  await until(() => openDialog()?.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label).length, ms, `a dialog with "${label}"`);
  await answer(label);
}
/** The toasts shown (dom.js toast() appends them to #toasts). */
function recordToasts() {
  const box = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? box : null);
  return () => box.childNodes.map((t) => t.textContent);
}
const buttons = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label);
const rowOf = (root, text) => root.findAll((e) => e.tagName === 'TR' && e.textContent.includes(text))[0];
const tick = (root, text) => { const box = rowOf(root, text).findAll((e) => e.tagName === 'INPUT')[0]; box.checked = true; box.dispatchEvent(new Event('change')); };
/** The rows a backup holds (the multisamples are not stored sounds). */
const storedRows = (unit) => [...unit.db.values()].filter((x) => x.payload).length;
const writes = (unit) => unit.log.filter((c) => /^(ImportFromBuffer|ReadFromBuffer|SetValue|UpdateMetadata|DeleteSound)$/.test(c.method));

// ------------------------------------------------------------------ tests
test('modwave link page: without a bridge the link is shown as unavailable, never an error', async () => {
  const restore = installFakeDom();
  try {
    const { linkPage } = await ui();
    for (const fetchFn of [
      async () => new Response('<html>Not found</html>', { status: 404, headers: { 'content-type': 'text/html' } }),
      async () => { throw new TypeError('Failed to fetch'); },
    ]) {
      const g = fakeG(createKorgLink({ fetch: fetchFn }));
      const root = document.createElement('div');
      const v = linkPage(root, g);
      await settle(6);
      assert.match(root.textContent, /Not available here: the USB link needs the desktop app/);
      const all = root.findAll((e) => e.tagName === 'BUTTON');
      assert.ok(all.length >= 6);
      assert.ok(all.every((b) => b.disabled), 'every link button is disabled');
      assert.deepEqual(g.rec.errors, [], 'no error shown');
      assert.equal(linkOf(g).state, 'no-bridge');
      v.destroy();
    }
    assert.equal(bridgeKnown(), false);
    assert.deepEqual(shown(PERF, {}), ['Open file...', 'Save .mwperf', 'Add modulation...', 'Delete modulation...'], 'no link actions without a bridge');
    assert.ok(def.files.every((k) => k.actions.every((a) => a.label !== 'Send to the modwave...' || !a.available({}))));
    // the Generator's Play says once that it needs the link, and sends nothing
    const g = fakeG(createKorgLink({ fetch: async () => { throw new TypeError('Failed to fetch'); } }));
    assert.equal(await PERF.generator.play(g, M.initPerformance()), undefined);
    assert.equal(g.modwavePlayWarned, true);
    assert.equal(g.job, undefined);
  } finally { restore(); }
});

test('modwave link page: the library by kind, filter, Get, the edit buffer, set lists and settings (reads only)', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    const { linkPage } = await ui();
    const root = document.createElement('div');
    const v = linkPage(root, g);
    await until(() => rowOf(root, 'Performance 5011') && /Set Lists \(3\)/.test(root.textContent), 10000, 'the performances and set lists');
    assert.equal(L.state, 'open', L.why);
    assert.equal(bridgeKnown(), true);
    assert.match(root.textContent, /Connected over the USB link/);
    assert.match(root.textContent, /modwave, OS 2\.2\.1, at 169\.254\.9\.200 \(USB network\)/);
    assert.match(root.textContent, /In use: Init Performance; set list "Set List 16003", slot A1/);
    assert.deepEqual([L.unit.product, L.unit.model, L.unit.checked], ['modwave', 'original', true]);
    // number, name, factory mark, in use
    const first = rowOf(root, 'Init Performance');
    assert.match(first.textContent, /^001 Init Performance factory in use/);
    assert.equal(first.findAll((e) => e.tagName === 'SPAN' && e.textContent === ' factory')[0].getAttribute('title').startsWith('Factory sound: write-protected'), true);
    assert.match(rowOf(root, 'Performance 5010').textContent, /^004Performance 5010Bass/);
    assert.ok(!/factory/.test(rowOf(root, 'Performance 5010').textContent));
    // the kinds with their counts once read; the set lists read for their card
    const typeSel = root.findAll((e) => e.tagName === 'SELECT')[0];
    assert.match(typeSel.textContent, /Performances \(5\)/);
    assert.match(typeSel.textContent, /Set Lists \(3\)/);
    // the filter keeps what matches name, category, author or collection
    const findInp = root.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'search')[0];
    findInp.value = '5003';
    findInp.dispatchEvent(new Event('input'));
    assert.equal(root.findAll((e) => e.tagName === 'TR').length, 2);
    findInp.value = '';
    findInp.dispatchEvent(new Event('input'));
    // Get: a performance into its page
    buttons(rowOf(root, 'Performance 5010'), 'Get')[0].click();
    await until(() => g.objectData.perf, 5000, 'Get');
    assert.equal(hex(M.unpack(g.objectData.perf).msg), hex(PERF_MSG));
    assert.equal(PB.decode(M.unpack(g.objectData.perf).info, 'ObjectInfo').name, 'Performance 5010', 'with its record');
    assert.deepEqual(g.rec.nav, ['perf']);
    // ticked rows: a factory one greys the writes, with the reason in the tooltip
    tick(root, 'Init Performance');
    assert.match(root.textContent, /1 ticked \(1 factory\):/);
    for (const label of ['Rename...', 'Replace with the Performance page...', 'Delete...']) {
      const b = buttons(root, label)[0];
      assert.equal(b.disabled, true, label);
      assert.match(b.getAttribute('title'), /^Factory sound: write-protected/, label);
    }
    assert.equal(buttons(root, 'Select on the modwave')[0].disabled, false);
    tick(root, 'Performance 5010');
    assert.equal(buttons(root, 'Delete...')[0].disabled, false, 'a user sound among them');
    assert.match(buttons(root, 'Rename...')[0].getAttribute('title'), /Tick one sound/);
    buttons(root, 'Clear ticks')[0].click();
    assert.match(root.textContent, /Tick sounds for Get/);
    // Export: one sound as its own file, several as a bundle, into the Branch Library (reads only)
    const U = await ui();
    const perfs = linkOf(g).lists.get(5);
    await U.exportRows(g, [perfs[3]], 5);
    await U.exportRows(g, perfs.slice(3), 5);
    assert.deepEqual(g.rec.puts.map((e) => [e.kind, e.name]), [['mwsound', 'Performance 5010'], ['mwbundle', g.rec.puts[1].name]]);
    assert.equal(F.readItem(F.itemsOf(g.rec.puts[0].bytes)[0].item).type, 'Performance');
    assert.deepEqual(F.itemsOf(g.rec.puts[1].bytes).map((x) => F.infoOf(x.info).name), ['Performance 5010', 'Performance 5011']);
    assert.match(g.rec.puts[1].name, /^modwave 2 performances /);
    // another kind: the programs, read when chosen
    change(typeSel, '4');
    await until(() => rowOf(root, 'Program 4003'), 5000, 'the programs');
    buttons(rowOf(root, 'Program 4003'), 'Get')[0].click();
    await until(() => g.objectData.prog, 5000, 'Get a program');
    assert.equal(hex(M.unpack(g.objectData.prog).msg), hex(PROG_MSG));
    change(root.findAll((e) => e.tagName === 'SELECT')[0], '19');
    await until(() => rowOf(root, 'WaveTable 19003'), 5000, 'the wavetables');
    assert.equal(buttons(rowOf(root, 'WaveTable 19003'), 'Get').length, 0, 'only performances and programs open in a page');
    // Get edit buffer
    buttons(root, 'Get edit buffer')[0].click();
    await until(() => g.rec.nav.length === 3, 5000, 'the edit buffer');
    assert.equal(hex(M.unpack(g.objectData.perf).msg), hex(PERF_MSG));
    // the set list in use, opened: its slots named
    const opens = buttons(root, 'Open');
    opens[opens.length - 1].click();
    await until(() => /A1 +Performance 5010/.test(root.textContent), 5000, 'the set list');
    assert.match(root.textContent, /A2 +Performance 5011/);
    assert.match(root.textContent, /A3 +-/);
    assert.match(root.textContent, /In use on the modwave/);
    // the settings in the unit's own words; Memory Protect shown, never offered
    buttons(root, 'Read')[0].click();
    await until(() => /Memory Protect/.test(root.textContent), 5000, 'the settings');
    const mp = rowOf(root, 'Memory Protect');
    assert.match(mp.textContent, /modwaveMemory ProtectOff \(left as it is\)/);
    assert.match(root.textContent, /SystemMaster Tune0 cents \(440\.00 Hz\)/);
    assert.ok(!/Set List/.test(root.findAll((e) => e.tagName === 'TABLE').pop().textContent), 'the set list in use is not among the settings');
    assert.deepEqual(writes(t.unit), [], 'reads only');
    assert.ok(!t.unit.log.some((c) => /Software Update/.test(JSON.stringify(c.request))), 'no call named the updater');
    v.destroy();
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: performances and programs into the Head Library as a background job, a sub-library per kind', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const U = await ui();
    const jobs = [];
    g.on('job', (j) => { if (j) jobs.push(j.title); });
    const go = U.toHeadLibrary(g);
    await press('Add');
    const r = await go;
    assert.deepEqual([...new Set(jobs)], ['Reading modwave sounds'], 'a background job');
    assert.deepEqual([r.n, r.made], [8, 2]);
    assert.deepEqual(g.rec.subs.map((s) => s.name.replace(/ \S+$/, '')), ['modwave performances', 'modwave programs']);
    assert.equal(g.rec.subs[0].device.id, 'korg-modwave');
    const p = g.rec.patches.map((x) => x.p);
    assert.deepEqual(p.map((x) => x.kind), ['perf', 'perf', 'perf', 'perf', 'perf', 'prog', 'prog', 'prog']);
    assert.deepEqual([p[3].name, p[3].source.slot, p[3].source.file], ['Performance 5010', '004', 'modwave (USB link)']);
    assert.deepEqual(p[3].tags, ['Bass']);
    // the ticked rows of one kind, all in one new sub-library
    const go2 = U.toHeadLibrary(g, { rows: [{ ...linkOf(g).lists.get(5)[4], type: 5, at: 4 }] });
    await until(() => openDialog(), 5000, 'the dialog');
    change(openDialog().findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'text')[0], 'Picked');
    await answer('Add');
    const r2 = await go2;
    assert.equal(r2.n, 1);
    assert.equal(g.rec.subs[2].name, 'Picked');
    assert.equal(g.rec.patches[8].p.name, 'Performance 5011');
    // a Branch Library file's sounds, without the link
    const e = { name: 'two', bytes: F.bundleFile([itemOf('Performance', PERF_MSG, { uuid: productUuid(1), name: 'From file' }), itemOf('Program', PROG_MSG, { uuid: productUuid(2), name: 'Prog file' })]) };
    const go3 = U.entryToHeadLibrary({ g }, e);
    await press('Add');
    assert.equal((await go3).n, 2);
    assert.deepEqual(g.rec.patches.slice(9).map((x) => x.p.name), ['From file', 'Prog file']);
    assert.deepEqual(writes(t.unit), [], 'reads only');
    assert.deepEqual(g.rec.errors.map(String), []);
    linkOf(g).close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: set lists edited and written (the stored set list, then the one in use); a factory one only as new', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    const U = await ui();
    const toasts = recordToasts();
    // the payload the setList step takes
    assert.deepEqual(U.setListPayload({ name: 'A\u0007b', items: [5010, '5011', -3, 2.7] }), { name: 'Ab', items: [5010, 5011, 0, 2, ...Array(60).fill(0)] });
    const { linkPage } = U;
    const root = document.createElement('div');
    const v = linkPage(root, g);
    await until(() => L.lists.has(16) && L.lists.has(5), 10000, 'the lists');
    await settle(4);
    const sets = L.lists.get(16);
    // the set list in use (a user one): slot A3 gets a performance, A1 cleared, renamed
    const e = await U.readSetListRow(g, sets[2]);
    assert.deepEqual([e.inUse, e.factory, e.name, e.items.slice(0, 3)], [true, false, 'Set List 16003', [5010, 5011, 0]]);
    e.items[2] = 5003;
    e.items[0] = U._test.initRow(L.lists.get(5));
    assert.equal(e.items[0], 5001, 'cleared to the Init Performance');
    e.name = 'My set';
    const before = t.unit.log.length;
    const go = U.writeSetList(g, e);
    await until(() => /A1 {2}Performance 5010 {2}-> {2}Init Performance/.test(openDialog()?.textContent || ''), 10000, 'the confirmation');
    assert.match(openDialog().textContent, /A3 {2}\(empty\) {2}-> {2}Performance 5003/);
    assert.match(openDialog().textContent, /Name: "Set List 16003" -> "My set"/);
    await answer('Write');
    const r = await go;
    assert.ok(r, g.rec.errors.map(String).join('; '));
    assert.deepEqual(r.changed, [0, 2]);
    assert.equal(r.storedSame, true);
    assert.equal(r.liveSame, true);
    // the backup first, then the stored set list, then the set list in use child by child
    const log = t.unit.log.slice(before).map((c) => `${c.service}.${c.method}`);
    const firstWrite = log.findIndex((n) => /ImportFromBuffer|SetValue/.test(n));
    assert.equal(log.slice(0, firstWrite).filter((n) => n === 'SoundLibraryService.ExportToBuffer').length >= storedRows(t.unit), true, 'every row exported before the first write');
    assert.equal(log[firstWrite], 'SoundLibraryService.ImportFromBuffer');
    assert.equal(g.rec.puts[0].kind, 'mwbackup');
    assert.ok(g.rec.puts[0].linkBackup);
    const stored = PB.decode(t.unit.data.get(16003), 'SoundList');
    assert.equal(stored.name, 'My set');
    assert.deepEqual(stored.item.slice(0, 4).map((x) => hex(x.uuid)), [hex(productUuid(5001)), hex(productUuid(5011)), hex(productUuid(5003)), '']);
    assert.equal(stored.item.length, SET_LIST_ITEMS);
    assert.equal(t.unit.db.get(16003).info.name, 'My set');
    assert.equal(t.unit.find({ path: '|modwave|Set List|Name' }).value.string_value, 'My set');
    assert.deepEqual([0, 1, 2].map((i) => Number(t.unit.find({ path: `|modwave|Set List|Items|${i}` }).value.int_64_value)), [5001, 5011, 5003]);
    assert.equal(L.setListNow.name, 'My set');
    assert.match(toasts().pop(), /Set list "My set" written: 2 slots changed \(A1, A3\), renamed; read back the same; the set list in use too\. Read back: renamed "Set List 16003" to "My set"\. The modwave was backed up first: "modwave before writing/);

    // a factory set list: Write is refused (greyed on the page), Write as new keeps the edits as a new set list
    const f = await U.readSetListRow(g, sets[0]);
    assert.deepEqual([f.inUse, f.factory, f.items.slice(0, 5)], [false, true, [5001, 5002, 5003, 5010, 5011]]);
    f.items[5] = 5010;
    const n0 = writes(t.unit).length;
    assert.equal(await U.writeSetList(g, f), undefined);
    assert.equal(writes(t.unit).length, n0, 'nothing written over a factory set list');
    const go2 = U.writeSetList(g, { ...f, name: 'Copy of 16001' }, { asNew: true });
    await press('Write');
    const r2 = await go2;
    const row = Number(r2.row);
    assert.ok(row >= 90001);
    const made = PB.decode(t.unit.data.get(row), 'SoundList');
    assert.equal(made.name, 'Copy of 16001');
    assert.equal(hex(made.item[5].uuid), hex(productUuid(5010)));
    assert.equal(hex(made.copied_from_uuid), hex(productUuid(16001)));
    assert.equal(hex(made.uuid), hex(t.unit.db.get(row).info.uuid), 'the set list\'s own uuid is its record\'s');
    assert.ok(!t.unit.db.get(row).info.write_protected, 'the copy is the user\'s');
    assert.equal(hex(t.unit.data.get(16001)), hex(setListMsg('Set List 16001', SET_ROWS[16001], productUuid(16001))), 'the factory one unchanged');
    assert.equal(t.unit.find({ path: '|modwave|Set List|Name' }).value.string_value, 'My set', 'the set list in use unchanged');
    assert.ok(L.lists.get(16).some((x) => x.rowId === row), 'the list read back');

    // a slot holding a deleted performance (the unit keeps its uuid stored, its row in the set list in use): shown,
    // kept when the stored set list is written, and the set list in use not written until it holds another
    const gone = PB.decode(t.unit.data.get(row), 'SoundList');
    gone.item[6] = PB.create('SoundList.Item', { uuid: Uint8Array.from(productUuid(5999)) });
    t.unit.data.set(row, Buffer.from(PB.encode(gone)));
    const s3 = await U.readSetListRow(g, L.lists.get(16).find((x) => x.rowId === row));
    assert.deepEqual([s3.inUse, s3.items[6], s3.gone], [false, 0, [6]]);
    s3.items[7] = 5010;
    const go3 = U.writeSetList(g, s3);
    await press('Write');
    assert.ok(await go3);
    const kept = PB.decode(t.unit.data.get(row), 'SoundList');
    assert.equal(hex(kept.item[6].uuid), hex(productUuid(5999)), 'the deleted performance\'s uuid kept');
    assert.equal(hex(kept.item[7].uuid), hex(productUuid(5010)));
    t.unit.find({ path: '|modwave|Set List|Items|3' }).value = { int_64_value: 5999 };
    const s4 = await U.readSetListRow(g, sets[2]);
    assert.deepEqual([s4.inUse, s4.items[3], s4.gone], [true, 5999, [3]]);
    s4.items[4] = 5010;
    const n4 = writes(t.unit).length;
    assert.equal(await U.writeSetList(g, s4), undefined);
    assert.equal(writes(t.unit).length, n4, 'nothing written');
    assert.match(toasts().pop(), /Slot A4: a performance deleted from the modwave/);
    t.unit.find({ path: '|modwave|Set List|Items|3' }).value = { int_64_value: 0 };

    // Select on the modwave: |modwave|Set List read once it shows the set list chosen (its name and items follow late)
    const sel = await U.selectOnUnit(g, sets[0], 16);
    assert.deepEqual([sel.setListNow.rowId, sel.setListNow.name, sel.setListNow.items.slice(0, 3)], [16001, 'Set List 16001', [5001, 5002, 5003]]);
    assert.equal(L.setListNow.name, 'Set List 16001');
    const back = await U.selectOnUnit(g, L.lists.get(16).find((x) => x.rowId === 16003), 16);
    assert.deepEqual([back.setListNow.rowId, back.setListNow.name], [16003, 'My set']);

    // the page: a factory set list's Write is greyed with the reason; slots chosen and assigned
    const setSel = () => root.findAll((e) => e.tagName === 'SELECT' && e.getAttribute('title') === 'Set list')[0];
    change(setSel(), '16001');
    buttons(root, 'Open').pop().click();
    await until(() => /Stored, factory/.test(root.textContent), 5000, 'the factory set list');
    const w = buttons(root, 'Write to the modwave')[0];
    assert.equal(w.disabled, true);
    assert.match(w.getAttribute('title'), /factory set list/);
    root.findAll((e) => e.tagName === 'DIV' && e.getAttribute('title') === 'Slot B1: click to choose it')[0].click();
    assert.match(root.textContent, /Slot B1:/);
    buttons(root, 'Assign...')[0].click();
    await until(() => openDialog()?.findAll((x) => x.tagName === 'SELECT').length, 5000, 'the performance list');
    const pick = openDialog().findAll((x) => x.tagName === 'SELECT')[0];
    pick.value = '5003';
    await answer('Assign');
    assert.match(root.textContent, /B1 +Performance 5003/);
    assert.match(root.textContent, /edited, not written yet/);
    v.destroy();
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: writes back up first and read back; factory sounds are refused; files and Head Library sounds onto the unit', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    const U = await ui();
    const toasts = recordToasts();
    await L.check();
    await L.soundList(5);

    // the Performance page's sound over a user performance, named first
    const s = await U.readSound(g, 5010);
    const d = PERF.nameField.set(Uint8Array.from(s.data), 'Over 5010');
    const go = U.writeOver(g, d);
    await until(() => /This replaces "Performance 5010" on the modwave/.test(openDialog()?.textContent || ''), 10000, 'the confirmation');
    assert.ok(!/Init Performance|Performance 5002/.test(openDialog().textContent), 'factory performances are not offered');
    await answer('Write');
    const r = await go;
    assert.ok(r, g.rec.errors.map(String).join('; '));
    const log = t.unit.log.map((c) => `${c.service}.${c.method}`);
    const firstWrite = log.indexOf('SoundLibraryService.ImportFromBuffer');
    assert.ok(log.slice(0, firstWrite).filter((n) => n === 'SoundLibraryService.ExportToBuffer').length >= storedRows(t.unit), 'the backup is read before the first write');
    assert.equal(g.rec.puts[0].kind, 'mwbackup');
    assert.equal(t.unit.db.get(5010).info.name, 'Over 5010');
    assert.equal(hex(t.unit.db.get(5010).info.uuid), hex(productUuid(5010)), 'in its row, with its uuid');
    assert.match(r.changes, /renamed "Performance 5010" to "Over 5010"/);
    assert.match(toasts().pop(), /^"Over 5010" replaced "Performance 5010" on the modwave, read back the same\. Read back: renamed/);
    assert.equal(L.lists.get(5).find((x) => x.rowId === 5010).name, 'Over 5010', 'the list read back');

    // factory sounds: never replaced, renamed or deleted (nothing sent)
    const n0 = writes(t.unit).length;
    assert.equal(await U.writeOver(g, d, { rowId: 5002 }), undefined);
    assert.equal(await U.renameSound(g, L.lists.get(5)[0], 5, 'x'), undefined);
    assert.equal(await U.deleteSounds(g, [L.lists.get(5)[1]], 5), undefined);
    assert.equal(writes(t.unit).length, n0);
    assert.match(toasts().slice(-3).join(' | '), /factory sound: it cannot be replaced.*factory sound: it cannot be renamed.*Factory sounds cannot be deleted/);

    // rename and delete user sounds, each read back
    const rn = await U.renameSound(g, L.lists.get(5).find((x) => x.rowId === 5011), 5, 'Renamed 11');
    assert.match(rn.changes, /renamed "Performance 5011" to "Renamed 11"/);
    assert.equal(t.unit.db.get(5011).info.name, 'Renamed 11');
    const del = U.deleteSounds(g, L.lists.get(5).filter((x) => [5001, 5003].includes(x.rowId)), 5);
    await until(() => /Deleted from the modwave/.test(openDialog()?.textContent || ''), 5000, 'the confirmation');
    assert.match(openDialog().textContent, /Performance 5003/);
    assert.ok(!/Init Performance\n?/.test(openDialog().findAll((e) => e.getAttribute?.('class') === 'small mono' || e.classList?.contains('mono'))[0].textContent));
    assert.match(openDialog().textContent, /1 factory sound left out/);
    await answer('Delete');
    const rd = await del;
    assert.equal(rd.deleted, 1);
    assert.ok(!t.unit.db.has(5003) && t.unit.db.has(5001));
    assert.match(rd.changes, /1 gone \("Performance 5003"\)/);

    // a copy of a factory sound stored as the user's (Store on the modwave)
    const init = await U.readSound(g, 5001);
    assert.ok(PB.decode(M.unpack(init.data).info, 'ObjectInfo').write_protected);
    const st = await storeSound(g, init.data);
    const stored = t.unit.db.get(Number(st.row));
    assert.equal(stored.info.name, ' Init Performance');
    assert.ok(!stored.info.write_protected, 'the copy is not write-protected');
    assert.equal(st.mode, 'new', 'a new uuid, stored as new: the name stays');
    assert.notEqual(M.hex(stored.info.uuid), M.hex(PB.decode(M.unpack(init.data).info, 'ObjectInfo').uuid));
    await until(() => L.lists.get(5).some((x) => x.rowId === Number(st.row)), 5000, 'the list read again');

    // a file onto the unit: new sounds, a copy of one the unit has, a factory one left out, a set list pointed at the copy
    const bundle = F.bundleFile([
      itemOf('Performance', PERF_MSG, { uuid: productUuid(777), name: 'Brand new' }),
      itemOf('Performance', PERF_MSG, { uuid: productUuid(5010), name: 'Again 5010' }),
      itemOf('Performance', PERF_MSG, { uuid: productUuid(5002), name: 'Factory 5002', write_protected: true }),
      itemOf('SoundList', setListMsg('From file', [5010, 777], productUuid(888)), { uuid: productUuid(888), name: 'From file' }),
    ]);
    const send = U.sendFile(g, { name: 'mine', bytes: bundle });
    await until(() => /2 sounds are on the modwave already/.test(openDialog()?.textContent || ''), 10000, 'the choices');
    assert.match(openDialog().textContent, /Performances \(3\)/);
    assert.match(openDialog().textContent, /Set Lists \(1\)/);
    assert.match(openDialog().textContent, /Leave out factory sounds \(1\)/);
    await answer('Next...');
    await press('Write');
    const rs = await send;
    assert.deepEqual([rs.new, rs.unique, rs.overwrite, rs.refused.length], [2, 1, 0, 0]);
    const rows = [...t.unit.db].filter(([row]) => row >= 90001);
    const copy = rows.find(([, x]) => x.info.name === 'Again 5010');
    assert.ok(copy, 'a copy of 5010');
    const list = rows.find(([, x]) => x.info.name === 'From file');
    const sl = PB.decode(t.unit.data.get(list[0]), 'SoundList');
    assert.equal(hex(sl.item[0].uuid), hex(copy[1].info.uuid), 'the set list points at the copy');
    assert.equal(hex(sl.item[1].uuid), hex(productUuid(777)));
    assert.ok(!rows.some(([, x]) => x.info.name === 'Factory 5002'), 'the factory sound left out');
    assert.equal(t.unit.db.get(5010).info.name, 'Over 5010', 'the unit\'s own left as it was');
    assert.match(toasts().pop(), /^Written to the modwave: 2 new, 1 as copies\. Read back: Performances: 2 new \("Brand new", "Again 5010"\)\. Set Lists: 1 new \("From file"\)/);

    // the same file again, replacing the user's: the factory one is never replaced
    const again = U.sendFile(g, { name: 'mine', bytes: F.bundleFile([itemOf('Performance', PERF_MSG, { uuid: productUuid(5010), name: 'Replaced 5010' }), itemOf('Performance', PERF_MSG, { uuid: productUuid(5002), name: 'Not 5002' })]) });
    await until(() => openDialog()?.findAll((e) => e.tagName === 'SELECT').length, 10000, 'the choices');
    change(openDialog().findAll((e) => e.tagName === 'SELECT')[0], 'overwrite');
    await answer('Next...');
    await until(() => /replaced:/.test(openDialog()?.textContent || ''), 5000, 'the confirmation');
    assert.match(openDialog().textContent, /Performances: "Over 5010" {2}-> {2}"Replaced 5010"/);
    assert.match(openDialog().textContent, /1 sound left as it is on the modwave \(factory sounds are never replaced\)/);
    await answer('Write');
    const ra = await again;
    assert.equal(ra.overwrite, 1);
    assert.equal(t.unit.db.get(5010).info.name, 'Replaced 5010');
    assert.equal(t.unit.db.get(5002).info.name, 'Performance 5002');

    // Head Library sounds onto the unit: a modwave patch as it is, with its uuid (here: a copy)
    const lib = await g.host.shell.mainLibrary();
    const sub = await lib.createSub('mw', {});
    await lib.addPatches(sub, [(await import('../js/devices/patches.js')).patchFromObject(g.entry, def, PROG, (await U.readSound(g, 4003)).data, { name: 'Prog 4003' })]);
    const hl = U.headLibraryToModwave(g);
    await press('Next...');
    await press('Next...');
    await press('Write');
    const rh = await hl;
    assert.equal(rh.unique, 1, 'the unit has its uuid: stored as a copy');
    assert.ok([...t.unit.db.values()].some((x) => x.type === 4 && x.info.name === 'Program 4003' && Buffer.from(x.info.uuid).readUInt32BE(0) >= 90001));
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: wavetables to and from the unit (the Wavetables page): raw frames, new with their uuid or a fresh one, overwrite, read back byte for byte', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const W = await import('../js/devices/defs/korg-modwave-wavetable.js');
    const S = await import('../js/devices/defs/korg-modwave-session.js');
    assert.equal(MODWAVE.sounds.find((s) => s.payload === 'WaveTable').raw, true, 'the bridge sends the frames as they are');
    const g = fakeG(t.korg);
    const L = linkOf(g);
    const U = await ui();
    await L.check();
    const frames = (n, k) => { const b = Buffer.alloc(n * W.FRAME_BYTES); for (let i = 0; i < n * W.FRAME_LENGTH; i++) b.writeFloatLE(Math.sin((i * k) / 300), i * 4); return b; };
    const wave1 = frames(3, 1), wave2 = frames(5, 2);
    const mine = itemOf('WaveTable', wave1, { uuid: productUuid(19500), name: 'My Wave', pcm_memory_size: wave1.length });
    const userRows = () => [...t.unit.db].filter(([row, x]) => x.type === 19 && row >= 90001);

    // the slots: "New" and the unit's wavetables, read in the background
    await L.wavetableList();
    const slots = S.wavetableSlots(g);
    assert.equal(slots[0].id, 'new');
    assert.ok(slots.some((s) => s.id === 19001 && s.readOnly), 'a factory wavetable is read only');

    // new, its uuid not on the unit: kept (performances that use it find it), the frames as sent
    const n = await def.wavetables.send(g, W.readItem(mine), 'new');
    assert.ok(n, g.rec.errors.map(String).join('; '));
    assert.equal(g.rec.puts[0].kind, 'mwbackup', 'backed up first');
    assert.deepEqual([n.mode, n.infoFields], ['new', [11]], 'only the unit\'s modified time differs (field 11): the frames read back as sent');
    const [row1, r1] = userRows()[0];
    assert.equal(hex(r1.info.uuid), hex(productUuid(19500)));
    assert.equal(r1.info.name, 'My Wave');
    assert.ok(t.unit.data.get(row1).equals(wave1), 'the frames byte for byte');

    // new again: the uuid is taken now, so a fresh one (a copy, its name kept)
    const c = await S.sendWavetable(g, Uint8Array.from(mine), 'new');
    assert.equal(c.mode, 'new');
    const [row2, r2] = userRows().find(([row]) => row !== row1);
    assert.notEqual(hex(r2.info.uuid), hex(productUuid(19500)));
    assert.equal(r2.info.name, 'My Wave');
    assert.ok(t.unit.data.get(row2).equals(wave1));

    // overwrite the first: in its row, with its uuid; a table made here (no uuid of its own) takes the row's
    await until(() => (L.wavetables || []).some((x) => x.rowId === row1), 5000, 'the list read again');
    const made = { name: 'Made Here', frameLength: W.FRAME_LENGTH, frames: Array.from({ length: 5 }, (_, k) => new Float32Array(wave2.buffer, wave2.byteOffset + k * W.FRAME_BYTES, W.FRAME_LENGTH)) };
    const o = await def.wavetables.send(g, made, row1);
    assert.deepEqual([o.mode, o.row, o.infoFields], ['overwrite', String(row1), [11]]);
    assert.ok(t.unit.data.get(row1).equals(wave2));
    assert.equal(hex(t.unit.db.get(row1).info.uuid), hex(productUuid(19500)));
    assert.equal(t.unit.db.get(row1).info.name, 'Made Here');

    // read back through the page: the frames as stored
    const back = await def.wavetables.read(g, row1);
    assert.equal(back.frames.length, 5);
    assert.ok(Buffer.from(W.writeItem(back)).includes(wave2));
    assert.equal(back.name, 'Made Here');

    // a factory wavetable is never replaced (nothing sent); a slot not in the list is refused
    const n0 = writes(t.unit).length;
    await assert.rejects(S.sendWavetable(g, Uint8Array.from(mine), 19001), /factory wavetable: it cannot be replaced/);
    await assert.rejects(S.sendWavetable(g, Uint8Array.from(mine), 123456), /not in the list/);
    await assert.rejects(S.sendWavetable(g, itemOf('Performance', PERF_MSG, { uuid: productUuid(1), name: 'x' }), 'new'), /not a modwave wavetable/);
    assert.equal(writes(t.unit).length, n0);

    // a .mwwavetable file onto the unit through the link page (the files' path takes the raw frames too)
    const file = W.writeFile(W.readItem(itemOf('WaveTable', wave2, { uuid: productUuid(19600), name: 'From File' })));
    const send = U.sendFile(g, { name: 'from.mwwavetable', bytes: file });
    await press('Next...');
    await press('Write');
    const rs = await send;
    assert.equal(rs.new, 1);
    const ff = userRows().find(([, x]) => x.info.name === 'From File');
    assert.ok(ff && t.unit.data.get(ff[0]).equals(wave2));
    assert.equal(hex(ff[1].info.uuid), hex(productUuid(19600)));
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: the Generator\'s Play: a performance into the edit buffer, a program as layer A; no job, one backup', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    const L = linkOf(g);
    await L.check();
    // a performance: the edit step, no job; the first write waits for the backup (shown on the status line)
    const d = PERF.nameField.set(M.initPerformance(), 'Played');
    let job = false;
    g.on('job', (j) => { if (j) job = true; });
    const r = await PERF.generator.play(g, d);
    assert.equal(r.equal, true);
    assert.equal(job, false, 'no background job');
    assert.equal(hex(t.unit.blocks.get('|Current Performance|Object')), hex(M.unpack(d).msg));
    assert.ok(g.rec.busy.some(([on, text]) => on && /Backing up the modwave before the first write/.test(text)));
    const backups = g.rec.puts.length;
    assert.equal(backups, 1);
    // a program: layer A of the performance in use (read once), its other parts as the unit has them
    const p = PROG.nameField.set(M.initProgram(), 'Layer A now');
    await PROG.generator.play(g, p);
    const perf = PB.decode(t.unit.blocks.get('|Current Performance|Object'), 'Performance');
    assert.equal(perf.track[0].instrument_track.Program.name, 'Layer A now');
    assert.equal(perf.name, 'Played', 'the performance in use, as the unit had it');
    const p2 = PROG.nameField.set(M.initProgram(), 'Second');
    const reads = calls(t.unit, 'ObjectService.WriteToBuffer').length;
    await PROG.generator.play(g, p2);
    assert.equal(PB.decode(t.unit.blocks.get('|Current Performance|Object'), 'Performance').track[0].instrument_track.Program.name, 'Second');
    assert.equal(calls(t.unit, 'ObjectService.WriteToBuffer').length - reads, 1, 'the edit buffer read once (the edit\'s own read back only)');
    assert.equal(g.rec.puts.length, backups, 'one backup for every Play');
    assert.equal(job, false);
    // the Program page's Send to edit buffer: the same, as a job
    const U = await ui();
    const rj = await U.sendProgramToBuffer(g, PROG.nameField.set(M.initProgram(), 'Sent'));
    assert.ok(rj);
    assert.equal(job, true);
    assert.equal(PB.decode(t.unit.blocks.get('|Current Performance|Object'), 'Performance').track[0].instrument_track.Program.name, 'Sent');
    assert.deepEqual(g.rec.errors.map(String), []);
    L.close();
  } finally { restore(); await t.stop(); }
});

test('modwave link: the definition offers the page, the link actions and the file actions once a bridge answered', async () => {
  const t = await setup();
  const restore = installFakeDom();
  try {
    const g = fakeG(t.korg);
    assert.equal(bridgeKnown(), true, 'an earlier test saw a bridge');
    assert.deepEqual(def.pages.map((p) => [p.key, p.label]), [['link', 'USB link']]);
    assert.deepEqual(shown(PERF, g).slice(4), ['Get edit buffer', 'Send to edit buffer', 'Store on the modwave', 'Write over a performance...']);
    assert.deepEqual(shown(PROG, g).slice(4), ['Send to edit buffer', 'Store on the modwave', 'Write over a program...']);
    const kinds = Object.fromEntries(def.files.map((k) => [k.kind, k.actions.filter((a) => !a.available || a.available(g)).map((a) => a.label)]));
    assert.deepEqual(kinds.mwbackup, ['Open a performance...', 'Open a program...', 'Add to Head Library...', 'Send to the modwave...']);
    assert.deepEqual(kinds.mwfile, ['Send to the modwave...']);
    // the page view loads lazily and draws
    const root = document.createElement('div');
    const v = def.pages[0].view(root, g);
    await until(() => /USB link/.test(root.textContent) && rowOf(root, 'Performance 5010'), 10000, 'the page');
    v.destroy();
    // pure helpers
    const U = await ui();
    const c = U.listChanges([{ rowId: 1, name: 'a' }, { rowId: 2, name: 'b' }], [{ rowId: 2, name: 'c' }, { rowId: 3, name: 'd' }]);
    assert.deepEqual(c, { added: ['d'], removed: ['a'], renamed: [['b', 'c']] });
    assert.equal(U.changesText(c), '1 new ("d"); 1 gone ("a"); renamed "b" to "c"');
    assert.deepEqual(g.rec.errors.map(String), []);
    linkOf(g).close();
  } finally { restore(); await t.stop(); }
});
