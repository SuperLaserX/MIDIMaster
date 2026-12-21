// Korg modwave: the USB link's write tier (server/link/korg-writes.mjs, mode 'rows'; the modwave profile's
// `writes`) and the page's helpers (js/devices/defs/korg-modwave-link.js), through the real bridge to a fake modwave
// (tests/helpers/fake-korg.mjs, {product: 'modwave'}) that takes the Editor/Librarian's writes. No instrument is needed.
// docs/devices/korg-link-products.md, section 2.2.
//
// What must hold: no write step before the session read a complete backup (every row of every stored type, both
// settings blocks, the calibration); the backup is an .mwbackup that korg-modwave-files.js reads back; every step
// sends the librarian's calls by exact path and reads back; system, update and denied objects, SetValue outside the
// edit buffer, factory sounds and Memory Protect On are refused before anything is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { checkWrite, writePaths, stepNames, mergeNested, differingPaths, Backup, WriteRefused } from '../server/link/korg-writes.mjs';
import { PROFILES, profileById, writesOf, LIBRARIAN_WRITES, liveOf, liveRefusal, matchPath, LIVE_REFUSED } from '../server/link/korg-profiles.mjs';
import { MODWAVE } from '../server/link/korg-modwave.mjs';
import * as MODWAVE_API from '../server/link/korg-modwave-api.mjs';
import { FakeUnit, productUuid } from './helpers/fake-korg.mjs';
import { createKorgLink, liveEdits } from '../js/core/link/korg-link.js';
import { modwaveReads, modwaveWrites, BACKUP_TYPES, PATHS, SET_LIST_ITEMS } from '../js/devices/defs/korg-modwave-link.js';
import { BACKUP_SECTIONS, SOUND_TYPES, TYPE_BY_PAYLOAD, backupSettings, readFile, readItem, writeFile, writeItem, infoOf } from '../js/devices/defs/korg-modwave-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';

const ORIGIN = 'http://localhost:8020';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const A = '169.254.9.200';
const names = (unit, from = 0) => unit.log.slice(from).map((c) => `${c.service}.${c.method}`);
/** The modwave profile, with its writes. */
const PROFILE = MODWAVE;

// ------------------------------------------------------------------ protobuf by hand
function pbf(fields) {
  const out = [];
  const varint = (v) => { let n = BigInt.asUintN(64, BigInt(v)); do { let b = Number(n & 0x7fn); n >>= 7n; if (n) b |= 0x80; out.push(b); } while (n); };
  for (const [no, v] of fields) {
    if (typeof v === 'number') { varint(no << 3); varint(v); continue; }
    const body = typeof v === 'string' ? [...Buffer.from(v)] : Buffer.isBuffer(v) ? [...v] : [...pbf(v)];
    varint((no << 3) | 2); varint(body.length); out.push(...body);
  }
  return Buffer.from(out);
}
/** A sound's message (any protobuf: the bridge checks its framing, the unit its content). */
const msg = (text) => pbf([[1, text], [3, 7]]);
const infoBytes = (info) => Buffer.from(PB.encode(PB.create('ObjectInfo', info)));
const item = (payload, data, info) => Buffer.from(writeItem({ type: payload, data, info: infoBytes(info) }));
const uuidOf = (n) => { const b = Buffer.alloc(16, 0x77); b.writeUInt32BE(n, 0); return b; };

// ------------------------------------------------------------------ the fake modwave that takes the librarian's writes
const SYSPREFS = pbf([[2, [[1, 3]]], [5, 'Korg modwave 1'], [7, [[1, 0]]], [24, [[1, 1]]], [104, [[1, 5]]]]);
const SET_LIST_UUID = productUuid(16001);
const PRODUCT = pbf([[1, [[1, SET_LIST_UUID], [2, [[1, 0]]], [11, [[1, 0]]], [15, [[1, 100]]]]]]);
const CAL = pbf([[1, [[1, 0], [2, 1]]]]);
const EDIT = pbf([[1, 'Performance 5001'], [2, [[1, 'Program 4001']]]]);

function modwaveUnit({ storeAs } = {}) {
  const u = new FakeUnit({ product: 'modwave', identity: { product_version: '2.2.1', system_architecture: 'cm3', product_model_name: 'original' } });
  // the library: the first two rows of each type are factory sounds (write protected), the rest the user's
  u.data = new Map();
  const seen = new Map();
  for (const [row, r] of u.db) {
    const n = seen.get(r.type) || 0;
    seen.set(r.type, n + 1);
    if (n < 2) r.info.write_protected = true;
    if (r.payload) u.data.set(row, msg(`${r.payload} ${row}`));
  }
  u.nextRow = 90001;
  u.blocks = new Map([['|System Preferences', SYSPREFS], ['|modwave', PRODUCT], ['|Current Performance|Object', EDIT]]);
  u.clients = new Map();
  const items = [5001, 5002, 5003, 5010, 5011];
  u.objects.find((o) => o.path === '|modwave|Set List Slot').value = { int_value: 0 };
  u.objects.push(
    { path: '|modwave|Set List Select', id: 54, value: { int_64_value: 16001 }, text: 'Set List 16001', descriptor: 543 },
    { path: '|modwave|Set List|Name', id: 55, value: { string_value: 'Set List 16001' }, text: 'Set List 16001', descriptor: 54 },
    { path: '|modwave|Set List|Items', id: 56 },
    ...Array.from({ length: SET_LIST_ITEMS }, (_, i) => ({ path: `|modwave|Set List|Items|${i}`, id: 100 + i, value: { int_64_value: items[i] ?? 0 }, text: '', descriptor: 569 })),
    { path: '|modwave|Memory Protect', id: 57, value: { int_value: 0 }, text: 'Off', descriptor: 47 },
    { path: '|System Preferences|USB Gadget Mode', id: 37, value: { int_value: 1 }, text: 'NCM', descriptor: 11 },
    { path: '|Current Performance|Object|Program 1', id: 200 },
    { path: '|Current Performance|Object|Program 1|Filter Cutoff', id: 201, value: { float_value: 0.5 }, text: '50.0', descriptor: 60 },
  );
  const select = u.find({ path: '|Current Performance|Select' });
  const no = { result: 'RESULT_NO_OBJECT' };
  const nameOf = (row) => u.db.get(Number(row))?.info.name ?? '';
  const exported = (row) => { const r = u.db.get(row); return item(r.payload, u.data.get(row), r.info); };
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
    if (d.full_path === '|Current Performance|Object') d.database_row_id = Number(select.value.int_64_value);
    return d;
  });
  u.on('ObjectService.WriteToBuffer', (q) => { const o = u.find(q.object_path); return o ? { buffer: u.blocks.get(o.path) ?? Buffer.from('buffer of ' + o.path) } : no; });
  u.on('ObjectService.ReadFromBuffer', (q) => { const o = u.find(q.object_path); if (!o) return no; u.blocks.set(o.path, Buffer.from(q.buffer || [])); return {}; });
  u.on('ObjectService.CopyFromDatabase', (q) => (u.data.has(Number(q.database_row_id)) ? { object_info: { name: nameOf(q.database_row_id) } } : no));
  u.on('ObjectService.SetValue', (q) => {
    const o = u.find(q.object_path);
    if (!o) return no;
    let v = q.value;
    if (o.path.endsWith('Filter Cutoff') && v.float_value > 1) v = { float_value: 1 };          // the unit clips
    if (o.path.endsWith('Filter Cutoff') && v.string_value !== undefined) return { result: 'RESULT_WRONG_PARAMETER' };
    o.value = v;
    o.text = v.int_64_value !== undefined ? nameOf(v.int_64_value) : String(Object.values(v)[0]);
    return {};
  });
  u.on('SoundLibraryService.ImportFromBuffer', (q) => {
    const it = readItem(new Uint8Array(q.buffer?.[0] || []));
    if (!it || !it.sound) return { result: 'RESULT_FILE_CONTENT_ERROR' };
    const info = u.codec.decode('ObjectInfo', Buffer.from(it.info));
    let row = [...u.db].find(([, r]) => Buffer.from(r.info.uuid).equals(Buffer.from(info.uuid)))?.[0] ?? 0;
    const existed = row > 0;
    if (existed && q.make_unique) { info.uuid = uuidOf(u.nextRow); row = 0; }
    if (existed && !q.make_unique && u.db.get(row).info.write_protected) return { result: 'RESULT_WRONG_PARAMETER' };
    const same = existed && !q.make_unique && u.data.get(row).equals(Buffer.from(it.data));
    if (!row) row = u.nextRow++;
    if (!q.dry_run) {
      u.db.set(row, { type: it.sound.type, payload: it.type, info: { ...info, last_modified_unix_time: 1765000000 } });     // the unit stamps the time
      u.data.set(row, storeAs ? storeAs(Buffer.from(it.data)) : Buffer.from(it.data));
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

/** The bridge in-process with the modwave profile's writes; its "network" the fake unit at A. */
async function setup(unit = modwaveUnit(), { profiles = [PROFILE] } = {}) {
  await unit.start();
  const dial = ({ host, port }) => {
    const to = host === A ? (port === 50000 ? unit.callPort : port === 50001 ? unit.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const korgBridge = createKorgBridge({
    dial, interfaces: () => [ADAPTER], profiles,
    mdns: async (list) => [{ name: 'Korg modwave 1', host: 'Korgmodwave1.local', address: A, via: list[0]?.address }],
    resolver: async () => [], timing: { connectMs: 400, mdnsMs: 5 },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korgBridge] });
  const fetchFn = async (url, { signal, ...init } = {}) => (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('', { status: 404 });
  return { unit, bridge, korgBridge, korg: createKorgLink({ fetch: fetchFn }), stop: async () => { bridge.close(); await unit.stop(); } };
}
const until = async (check, ms = 3000, what = 'condition') => {
  const end = Date.now() + ms;
  while (!(await check())) { if (Date.now() > end) assert.fail(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 10)); }
};
const refusedWith = (reason) => (e) => (e.code === 'refused' || e.code === 'bad-request') && (reason === undefined || e.reason === reason);

// ---------------------------------------------------------------------------------------------------------------
test('modwave writes: the spec, the write guard and the steps of each kind of library', () => {
  assert.deepEqual(stepNames(PROFILE.writes), ['sound', 'reload', 'select', 'setlist', 'global', 'edit', 'param', 'metadata', 'delete']);
  assert.deepEqual(stepNames(profileById('opsix').writes), ['program', 'reload', 'select', 'favourites', 'global', 'edit']);
  assert.deepEqual(stepNames(undefined), []);
  assert.deepEqual([...PROFILE.writes.rows], BACKUP_TYPES, 'the page backs up what the bridge waits for');
  assert.deepEqual(BACKUP_TYPES.map((t) => SOUND_TYPES.find((s) => s.type === t).payload), MODWAVE.sounds.filter((s) => s.payload).map((s) => s.payload));
  assert.ok(PROFILE.checked.includes('2.1.8'));
  // the writes this product may send: the platform's and its own two
  const w = writesOf(PROFILE);
  for (const [s, l] of Object.entries(LIBRARIAN_WRITES)) for (const m of l) assert.ok(w[s].includes(m));
  assert.deepEqual(w.SoundLibraryService, ['ImportFromBuffer', 'UpdateMetadata', 'DeleteSound']);
  assert.deepEqual(writesOf(profileById('opsix')), { ...LIBRARIAN_WRITES, FileSystemService: ['WriteGlobalSettings'] }, 'the opsix sends what it sent before, and its bridge-only settings save');
  for (const [s, l] of Object.entries(w)) for (const m of l) assert.ok(MODWAVE_API.SERVICES[s].methods.some((x) => x[0] === m), `${s}.${m} exists`);
  // exact paths
  const paths = writePaths(PROFILE.writes);
  assert.deepEqual(paths['ObjectService.ReadFromBuffer'], ['|System Preferences', '|modwave', '|Current Performance|Object']);
  assert.deepEqual(paths['ObjectService.CopyFromDatabase'], ['|Current Performance|Object']);
  assert.deepEqual(paths['ObjectService.SetValue'].slice(0, 6), ['|Current Performance|Select', '|System Preferences|USB Gadget Mode', '|modwave|Set List Slot', '|modwave|Set List Select', '|modwave|Set List|Name', '|modwave|Set List|Items|0']);
  assert.equal(paths['ObjectService.SetValue'].length, 5 + SET_LIST_ITEMS);

  const refused = (reason, service, method, wire) => assert.throws(() => checkWrite(PROFILE, service, method, wire), (e) => e instanceof WriteRefused && e.reason === reason, `${service}.${method} ${JSON.stringify(wire?.object_path || '')}`);
  const sv = (path) => ({ object_path: { path }, value: { int_value: 1 }, change_type: 'OBJECT_CHANGED_INTERNALLY' });
  // allowed: the librarian's objects, and anything strictly below the edit buffer
  for (const p of ['|Current Performance|Select', '|modwave|Set List Select', '|modwave|Set List|Items|63', '|Current Performance|Object|Program 1|Filter Cutoff', '|current performance|object|x']) checkWrite(PROFILE, 'ObjectService', 'SetValue', sv(p));
  checkWrite(PROFILE, 'SoundLibraryService', 'UpdateMetadata', {});
  checkWrite(PROFILE, 'SoundLibraryService', 'DeleteSound', {});
  checkWrite(PROFILE, 'ObjectService', 'ReadFromBuffer', { object_path: { path: '|modwave' } });
  // SetValue outside the edit buffer and the librarian's objects
  for (const p of ['|Current Performance|Object', '|Current Performance|ObjectX|y', '|System Preferences|Master Tune', '|modwave|Memory Protect', '|modwave|Set List|Items|64', '|modwave|Set List|Notes', '|modwave', '|Meters|Voice Count']) refused('path', 'ObjectService', 'SetValue', sv(p));
  // the system updater's and the debug settings' objects: refused before the path list is asked
  for (const p of ['|System Preferences|Software Update Source Path', '|System Preferences|Trigger Software Update', '|System Preferences|Debug Settings|Log Level']) refused('denied-path', 'ObjectService', 'SetValue', sv(p));
  refused('by-id', 'ObjectService', 'SetValue', { object_path: { id: 11 } });
  refused('path', 'ObjectService', 'ReadFromBuffer', { object_path: { path: '|modwave|Set List' } });
  refused('path', 'ObjectService', 'CopyFromDatabase', { object_path: { path: '|modwave|Set List' } });
  // the never-list and what is not the librarian's
  for (const [s, m] of [['FileSystemService', 'SetCalibrationData'], ['FileSystemService', 'WriteFile'], ['FileSystemService', 'DeleteFile'], ['FileSystemService', 'StartSystemUpdate'],
    ['SoundLibraryService', 'DeleteAllSoundsForType'], ['SoundLibraryService', 'RebuildDatabase'], ['ProductService', 'Reboot'], ['ClientService', 'Quit']]) refused('never', s, m, {});
  for (const [s, m] of [['SoundLibraryService', 'DuplicateSound'], ['SoundLibraryService', 'UpdateObjectInfo'], ['ObjectService', 'CreateChild'], ['ObjectService', 'WriteToDatabase'], ['ProductService', 'Randomize'], ['EventService', 'NoteOn']]) refused('not-a-write', s, m, {});
  assert.throws(() => checkWrite(profileById('opsix'), 'SoundLibraryService', 'DeleteSound', {}), (e) => e.reason === 'not-a-write', 'the opsix still sends no DeleteSound');
  // the wavestate and the multi/poly stay reads only
  for (const id of ['wavestate', 'multipoly']) {
    const p = profileById(id);
    assert.equal(p.writes, undefined);
    assert.throws(() => checkWrite(p, 'ObjectService', 'SetValue', sv(p.roots.select)), (e) => e.reason === 'no-writes', id);
    assert.throws(() => checkWrite(p, 'SoundLibraryService', 'ImportFromBuffer', {}), (e) => e.reason === 'no-writes', id);
  }
});

test('modwave writes: the settings blocks are merged by field path; Memory Protect is never sent On', () => {
  const set = PROFILE.writes.global[1].set;
  const page = pbf([[1, [[1, uuidOf(9)], [2, [[1, 5]]], [11, [[1, 1]]], [13, [[1, 0]]], [15, [[1, 40]]], [21, [[1, [[1, 30]]]]]]]]);
  const merged = mergeNested(PRODUCT, page, set);
  // the unit's set list (1.1, 1.2) stays, the page's panel settings (1.11, 1.15, 1.21) come in, fields in number order
  assert.deepEqual(merged, pbf([[1, [[1, SET_LIST_UUID], [2, [[1, 0]]], [11, [[1, 1]]], [15, [[1, 40]]], [21, [[1, [[1, 30]]]]]]]]));
  assert.deepEqual(differingPaths(PRODUCT, merged, set).map((d) => [d.path, d.inSet]), [['1.11', true], ['1.15', true], ['1.21', true]]);
  assert.deepEqual(mergeNested(PRODUCT, PRODUCT, set), PRODUCT, 'nothing changed: the unit\'s own bytes');
  // a page block that leaves a setting out leaves it out (the stored message omits a default)
  assert.deepEqual(mergeNested(PRODUCT, pbf([[1, [[11, [[1, 1]]]]]]), set), pbf([[1, [[1, SET_LIST_UUID], [2, [[1, 0]]], [11, [[1, 1]]]]]]));
  assert.throws(() => mergeNested(pbf([[1, 5]]), page, set), (e) => e.reason === 'bad-block', 'field 1 must be one message');
});

test('modwave writes: no write before the backup is complete; the backup is an .mwbackup the files module reads back', async () => {
  const t = await setup();
  try {
    // a reads session takes no steps
    const plain = await t.korg.open(A);
    await assert.rejects(plain.write('sound', {}), refusedWith('not-writes'));
    await plain.close();
    assert.throws(() => modwaveWrites(plain), (e) => e.reason === 'not-writes');

    const s = await t.korg.open(A, { writes: true });
    assert.equal(s.profile, 'modwave');
    assert.deepEqual([s.writing, s.clientId > 0, s.backup.complete, s.backup.of, s.backup.missing.slice(0, 3)], [true, true, false, 11, ['|System Preferences', '|modwave', 'FileSystemService.GetCalibrationData']]);
    assert.deepEqual(names(t.unit).slice(-4), ['ClientService.Add', 'SoundLibraryService.GetAllSampleCollectionInfo', 'ObjectService.GetDigest', 'ClientService.SetDateTime']);
    const w = modwaveWrites(s);
    const user = item('Performance', msg('mine'), { uuid: productUuid(5010), name: 'Mine' });
    const mark = t.unit.log.length;
    const tryAll = async (why) => {
      for (const [step, args] of [['sound', { data: user.toString('base64'), mode: 'overwrite' }], ['select', { row: 5010 }], ['global', { blocks: { '|modwave': PRODUCT.toString('base64') } }],
        ['edit', { buffer: EDIT.toString('base64') }], ['param', { path: '|Current Performance|Object|Program 1|Filter Cutoff', value: { float_value: 0.2 } }],
        ['metadata', { row: 5010, info: { name: 'x' } }], ['delete', { row: 5011 }], ['setlist', { name: 'x' }], ['reload', {}]]) {
        await assert.rejects(s.write(step, args), refusedWith('no-backup'), `${why}: ${step}`);
      }
    };
    await tryAll('nothing read');
    // a partial backup: the settings blocks, the calibration and every listing, but one row not exported
    const reads = modwaveReads(s);
    await reads.readSettings();
    const lists = {};
    for (const type of BACKUP_TYPES) lists[type] = await reads.rows(type);
    const all = Object.values(lists).flat();
    for (const row of all.slice(1)) await s.exportRow(row);
    let st = await w.state();
    assert.deepEqual([st.backup.types, st.backup.rows, st.backup.ofRows, st.backup.missing, st.backup.complete], [11, all.length - 1, all.length, [], false]);
    await tryAll('one row missing');
    // listing two types at once does not count (its rows would not be its own)
    await s.call('SoundLibraryService', 'GetIdsMatchingDataTypes', { data_type: [5, 4] });
    assert.equal((await w.state()).backup.complete, false);
    assert.deepEqual(names(t.unit, mark).filter((n) => !/^(SoundLibraryService\.(GetIdsMatchingDataTypes|ExportToBuffer)|ObjectService\.WriteToBuffer|FileSystemService\.GetCalibrationData)$/.test(n)), [], 'nothing but reads reached the unit');

    // the page's backup: every row, both blocks, the calibration -> complete
    const seen = [];
    const b = await w.backup({ onProgress: (done, total, what) => seen.push([done, total, what]), note: 'before writes', now: 1765000000 });
    st = await w.state();
    assert.equal(st.backup.complete, true);
    assert.deepEqual([st.backup.rows, st.backup.ofRows, st.backup.missing], [all.length, all.length, []]);
    assert.equal(seen.length, all.length + 3);
    assert.deepEqual(seen.at(-1), [all.length + 3, all.length + 3, 'Calibration']);
    assert.deepEqual(b.rows, Object.fromEntries(BACKUP_TYPES.map((tp) => [tp, lists[tp]])));
    assert.deepEqual([...b.settings.systemPreferences], [...SYSPREFS]);
    assert.deepEqual([...b.settings.product], [...PRODUCT]);
    assert.deepEqual([...b.settings.calibration], [...CAL]);

    // the .mwbackup: the librarian's sections in order, each sound as the unit exported it, read back byte for byte
    const f = readFile(b.bytes);
    assert.equal(f.kind, 'Backup');
    assert.deepEqual([f.ext.product, f.ext.note, f.ext.time], ['modwave', 'before writes', 1765000000]);
    assert.deepEqual(f.sections.map((x) => x.type), BACKUP_SECTIONS);
    const count = (section) => SOUND_TYPES.filter((x) => x.section === section).reduce((a, x) => a + lists[x.type].length, 0);
    for (const sec of f.sections.slice(0, 9)) {
      assert.equal(sec.items.length, count(sec.type), sec.type);
      for (const it of sec.items) assert.equal(TYPE_BY_PAYLOAD.get(readItem(it).type).section, sec.type);
    }
    assert.deepEqual(f.sections.find((x) => x.type === 'Motion Sequence Lane Presets').items.map((it) => readItem(it).type),
      ['RhythmicStepGeneratorMasterControl', 'TimingLane', 'RhythmicStepGeneratorLane'].flatMap((p) => Array(3).fill(p)), 'lanes: master, timing, value');
    assert.equal(infoOf(readItem(f.sections[0].items[3])).name, 'Performance 5010');
    assert.deepEqual(backupSettings(f), { systemPreferences: new Uint8Array(SYSPREFS), product: new Uint8Array(PRODUCT), calibration: new Uint8Array(CAL) });
    const last = f.sections.at(-1);
    assert.deepEqual([last.type, last.items.length, last.counted], ['UserSampleBank', 0, false], 'no user samples: the section without num_items');
    assert.deepEqual(writeFile(f), b.bytes, 'written back byte for byte');
    await assert.rejects(w.backup({ samples: true }), (e) => e.code === 'not-implemented');

    // complete it stays: a sound stored since (a new row in a listing) does not undo it
    const r = await w.sound(item('Program', msg('new program'), { uuid: uuidOf(1), name: 'New Program' }), 'new');
    await reads.rows('Program');
    assert.equal((await w.state()).backup.complete, true);
    assert.equal((await w.remove(r.row)).name, 'New Program');
    await s.close();
    await until(() => t.unit.clients.size === 0, 3000, 'closing removes the client');
  } finally { await t.stop(); }
});

test('modwave writes: each step sends the librarian\'s calls by exact path and reads back', async () => {
  const t = await setup();
  try {
    const s = await t.korg.open(A, { writes: true });
    const w = modwaveWrites(s);
    await w.backup();
    const u = t.unit;
    const step = async (fn) => { const at = u.log.length; const r = await fn(); return { r, calls: names(u, at), sent: u.log.slice(at) }; };

    // ---- sound: overwrite a user sound in its row
    let x = await step(() => w.sound(item('Performance', msg('mine'), { uuid: productUuid(5010), name: 'Mine' }), 'overwrite'));
    assert.deepEqual(x.calls, ['SoundLibraryService.GetRowIdsForUuids', 'SoundLibraryService.ReadMultipleRecords', 'SoundLibraryService.ImportFromBuffer',
      'SoundLibraryService.GetRowIdsForUuids', 'SoundLibraryService.ExportToBuffer', 'ObjectService.GetDigest']);
    const imp = x.sent[2].request;
    assert.deepEqual([imp.buffer.length, !!imp.make_unique, !!imp.dry_run, !!imp.ignore_rating], [1, false, false, false]);
    assert.deepEqual([x.r.row, x.r.was, x.r.mode, x.r.type, x.r.name, x.r.equal, x.r.infoFields, x.r.existed, x.r.unchanged], ['5010', '5010', 'overwrite', 5, 'Mine', false, [11], true, false]);
    assert.deepEqual(u.data.get(5010), msg('mine'));
    // new: a uuid the unit does not have; unique: the unit gives a taken uuid a new one
    x = await step(() => w.sound(item('WaveTable', msg('frames'), { uuid: uuidOf(2), name: 'My Table' }), 'new'));
    assert.deepEqual([x.r.mode, x.r.type, x.r.existed, x.r.was], ['new', 19, false, '0']);
    const tableRow = Number(x.r.row);
    x = await step(() => w.sound(item('Performance', msg('copy'), { uuid: productUuid(5010), name: 'Copy' }), 'unique'));
    assert.notEqual(x.r.row, '5010');
    assert.notEqual(x.r.uuid, productUuid(5010).toString('base64'));
    assert.ok(x.r.infoFields.includes(1), 'the uuid came back otherwise: the unit\'s own');
    const copyRow = Number(x.r.row);
    // refused before anything is sent: a factory sound, the wrong mode, a taken uuid as new, a sound of another type, not a sound
    let at = u.log.length;
    await assert.rejects(w.sound(item('Performance', msg('x'), { uuid: productUuid(5001), name: 'F' }), 'overwrite'), refusedWith('locked'));
    await assert.rejects(w.sound(item('Performance', msg('x'), { uuid: productUuid(5010), name: 'F' }), 'new'), refusedWith('exists'));
    await assert.rejects(w.sound(item('Program', msg('x'), { uuid: productUuid(5010), name: 'F' }), 'overwrite'), refusedWith('other-type'));
    await assert.rejects(w.sound(item('Performance', msg('x'), { uuid: uuidOf(3), name: 'F' }), 'overwrite'), refusedWith('no-sound'));
    await assert.rejects(w.sound(item('Performance', msg('x'), { uuid: uuidOf(3), name: 'F' }), 'replace'), refusedWith());
    await assert.rejects(w.sound(Buffer.from(writeItem({ type: 'Multisample', data: msg('x'), info: infoBytes({ uuid: uuidOf(3) }) })), 'new'), refusedWith('bad-block'));
    await assert.rejects(w.sound(Buffer.alloc(600001, 1), 'new'), refusedWith());
    assert.ok(!names(u, at).includes('SoundLibraryService.ImportFromBuffer'), 'no import went out');

    // ---- select: a performance (its set list slot let go first), a set list
    x = await step(() => w.select(5010));
    assert.deepEqual(x.calls, ['SoundLibraryService.ReadMultipleRecords', 'ObjectService.SetValue', 'ObjectService.GetDigest', 'ObjectService.SetValue', 'ObjectService.GetDigest']);
    assert.deepEqual(x.sent.filter((c) => c.method === 'SetValue').map((c) => [c.request.object_path.path, c.request.value, c.request.change_type]),
      [['|modwave|Set List Slot', { int_value: -1 }, 'OBJECT_CHANGED_INTERNALLY'], ['|Current Performance|Select', { int_64_value: 5010 }, 'OBJECT_CHANGED_INTERNALLY']]);
    assert.deepEqual(x.r, { ok: true, step: 'select', row: '5010', type: 5, name: 'Mine', letGo: true });
    x = await step(() => w.select(16003));
    assert.deepEqual(x.sent.filter((c) => c.method === 'SetValue').map((c) => c.request.object_path.path), ['|modwave|Set List Select']);
    assert.deepEqual([x.r.type, x.r.letGo], [16, false]);
    await assert.rejects(w.select(4001), refusedWith('other-type'));
    await assert.rejects(w.select(77), refusedWith('no-sound'));

    // ---- reload: the performance in use from its stored record
    x = await step(() => w.reload());
    assert.deepEqual(x.calls, ['ObjectService.GetDigest', 'ObjectService.CopyFromDatabase', 'ObjectService.GetDigest']);
    assert.deepEqual([x.sent[1].request.object_path.path, x.sent[1].request.database_row_id, x.r.name], ['|Current Performance|Object', 5010, 'Mine']);

    // ---- setlist: the set list in use, the changed items only; the slot in use let go when its item changes
    u.find({ path: '|modwave|Set List Slot' }).value = { int_value: 0 };
    const items = Array.from({ length: SET_LIST_ITEMS }, (_, i) => [4001, 5002, 5003, 0, 5011][i] ?? 0);
    x = await step(() => w.setList({ name: 'Live Set', items }));
    assert.deepEqual(x.r, { ok: true, step: 'setlist', renamed: true, changed: [0, 3], letGo: true });
    assert.deepEqual(x.sent.filter((c) => c.method === 'SetValue').map((c) => [c.request.object_path.path, c.request.value]), [
      ['|modwave|Set List|Name', { string_value: 'Live Set' }], ['|modwave|Set List Slot', { int_value: -1 }],
      ['|modwave|Set List|Items|0', { int_64_value: 4001 }], ['|modwave|Set List|Items|3', { int_64_value: 0 }]]);
    const now = await w.reads.readSetList();
    assert.deepEqual([now.name, now.slot, now.items.slice(0, 5), now.rowId], ['Live Set', -1, [4001, 5002, 5003, 0, 5011], 16003]);
    x = await step(() => w.setList({ name: 'Live Set', items }));
    assert.deepEqual([x.r.renamed, x.r.changed, x.calls.includes('ObjectService.SetValue')], [false, [], false], 'nothing differs: nothing set');
    at = u.log.length;
    await assert.rejects(w.setList({ items: items.map((r, i) => (i === 1 ? 12001 : r)) }), refusedWith('other-type'));
    await assert.rejects(w.setList({ items: items.slice(1) }), refusedWith());
    await assert.rejects(w.setList({}), refusedWith());
    assert.ok(!names(u, at).includes('ObjectService.SetValue'));

    // ---- global: the page's settings fields merged into the unit's blocks; the set list in use and the USB mode stay
    const page = pbf([[1, [[1, uuidOf(9)], [2, [[1, 9]]], [11, [[1, 1]]], [15, [[1, 40]]]]]]);
    const prefs = pbf([[2, [[1, 1]]], [5, 'Renamed'], [7, [[1, 4]]], [24, [[1, 0]]], [104, [[1, 5]]]]);
    x = await step(() => w.global({ systemPreferences: prefs, product: page }));
    assert.deepEqual(x.calls, ['ObjectService.GetDigest', 'ObjectService.WriteToBuffer', 'ObjectService.ReadFromBuffer', 'ObjectService.WriteToBuffer',
      'ObjectService.WriteToBuffer', 'ObjectService.ReadFromBuffer', 'ObjectService.WriteToBuffer', 'ObjectService.GetDigest']);
    assert.deepEqual(x.r.blocks.map((b) => [b.path, b.changed, b.others]), [['|System Preferences', [2, 7], []], ['|modwave', ['1.11', '1.15'], []]]);
    assert.equal(x.r.gadget, 'kept');
    assert.deepEqual(u.blocks.get('|System Preferences'), pbf([[2, [[1, 1]]], [5, 'Korg modwave 1'], [7, [[1, 4]]], [24, [[1, 1]]], [104, [[1, 5]]]]), 'the server name and the USB mode are the unit\'s');
    assert.deepEqual(u.blocks.get('|modwave'), pbf([[1, [[1, SET_LIST_UUID], [2, [[1, 0]]], [11, [[1, 1]]], [15, [[1, 40]]]]]]));
    // Memory Protect On: refused, nothing sent
    at = u.log.length;
    await assert.rejects(w.global({ product: pbf([[1, [[11, [[1, 1]]], [13, [[1, 1]]]]]]) }), refusedWith('memory-protect'));
    await assert.rejects(w.global({ product: Buffer.from([0xff]) }), refusedWith());
    await assert.rejects(s.write('global', { blocks: { '|modwave|Set List': PRODUCT.toString('base64') } }), refusedWith('path'));
    assert.deepEqual(names(u, at), []);
    // Memory Protect Off is fine (the unit's value is kept anyway)
    await w.global({ product: pbf([[1, [[13, [[1, 0]]], [15, [[1, 100]]]]]]) });

    // ---- edit: the edit buffer replaced, read back
    const perf = pbf([[1, 'Edited'], [2, [[1, 'Program 4002']]]]);
    x = await step(() => w.edit(perf));
    assert.deepEqual(x.calls, ['ObjectService.ReadFromBuffer', 'ObjectService.WriteToBuffer']);
    assert.deepEqual([x.r.equal, Buffer.from(x.r.buffer).equals(perf)], [true, true]);

    // ---- param: one value below the edit buffer, read back (clipped or refused is an answer, not a failure)
    const CUT = '|Current Performance|Object|Program 1|Filter Cutoff';
    x = await step(() => w.param(CUT, { float_value: 0.25 }));
    assert.deepEqual(x.calls, ['ObjectService.GetDigest', 'ObjectService.SetValue', 'ObjectService.GetDigest']);
    assert.deepEqual([x.sent[1].request.change_type, x.r.taken, x.r.before.value, x.r.after.value], ['OBJECT_CHANGED_BY_USER_ACTION', true, { float_value: 0.5 }, { float_value: 0.25 }]);
    x = await step(() => w.param(CUT, { float_value: 3 }, { buffer: true }));
    assert.deepEqual([x.r.taken, x.r.after.value, Buffer.from(x.r.buffer).equals(perf)], [false, { float_value: 1 }, true]);
    x = await step(() => w.param(CUT, { string_value: 'x' }));
    assert.deepEqual([x.r.taken, x.r.result], [false, 'RESULT_WRONG_PARAMETER']);
    at = u.log.length;
    for (const p of ['|Current Performance|Object', '|Current Performance|Select', '|System Preferences|Master Tune', '|System Preferences|Software Update Source Path', '|modwave|Memory Protect', '|Meters|Voice Count']) {
      await assert.rejects(w.param(p, { int_value: 1 }), refusedWith('path'), p);
    }
    for (const v of [{}, { int_value: 1, float_value: 2 }, { int_value: 1.5 }, { uuid_value: 'AAAA' }, { bool_value: true }]) await assert.rejects(w.param(CUT, v), refusedWith(), JSON.stringify(v));
    await assert.rejects(w.param('Current Performance|Object|x', { int_value: 1 }), refusedWith());
    assert.deepEqual(names(u, at), [], 'nothing reached the unit');
    // a page's own call is still read-only
    assert.equal((await s.call('ObjectService', 'SetValue', { object_path: { path: CUT }, value: { float_value: 0.3 } }).catch((e) => e)).reason, 'not-a-read');

    // ---- metadata: a user sound's fields, read back; factory sounds refused
    x = await step(() => w.metadata(5011, { name: 'Renamed', author: 'Me', instrument_main_category: ['Pad'], note: 'n' }));
    assert.deepEqual(x.calls, ['SoundLibraryService.ReadMultipleRecords', 'SoundLibraryService.UpdateMetadata', 'SoundLibraryService.ReadMultipleRecords']);
    const um = x.sent[1].request;
    assert.deepEqual([um.id_range, um.column_to_update, um.example_record.info.name], [[5011, 5012], ['COLUMN_NAME', 'COLUMN_AUTHOR', 'COLUMN_INSTRUMENT_MAIN_CATEGORY', 'COLUMN_NOTE'], 'Renamed']);
    assert.deepEqual([x.r.row, x.r.type, x.r.name], ['5011', 5, 'Renamed']);
    at = u.log.length;
    await assert.rejects(w.metadata(5001, { name: 'x' }), refusedWith('locked'));
    assert.deepEqual(names(u, at), ['SoundLibraryService.ReadMultipleRecords'], 'only the record was read');
    await assert.rejects(w.metadata(5011, { rating: 5 }), refusedWith('field'));
    await assert.rejects(w.metadata(5011, { name: 'x'.repeat(257) }), refusedWith());
    await assert.rejects(w.metadata(5011, { instrument_main_category: 'Pad' }), refusedWith());

    // ---- delete: a user sound; factory sounds and the sounds in use refused
    at = u.log.length;
    await assert.rejects(w.remove(5002), refusedWith('locked'));
    await assert.rejects(w.remove(5010), refusedWith('in-use'), 'the performance in use');
    await assert.rejects(w.remove(16003), refusedWith('in-use'), 'the set list in use');
    assert.ok(!names(u, at).includes('SoundLibraryService.DeleteSound'));
    x = await step(() => w.remove(tableRow));
    assert.deepEqual(x.calls, ['SoundLibraryService.ReadMultipleRecords', 'ObjectService.GetDigest', 'ObjectService.GetDigest', 'SoundLibraryService.DeleteSound',
      'SoundLibraryService.ReadMultipleRecords', 'SoundLibraryService.GetRowIdsForUuids']);
    assert.deepEqual(x.sent.find((c) => c.method === 'DeleteSound').request.id_range, [tableRow, tableRow + 1]);
    assert.deepEqual([x.r.row, x.r.type, x.r.name], [String(tableRow), 19, 'My Table']);
    assert.equal(u.db.has(tableRow), false);
    await w.remove(copyRow);

    // the opsix's steps are not the modwave's
    await assert.rejects(s.write('favourites', { buffer: 'AAAA' }), refusedWith());
    await assert.rejects(s.write('program', { data: 'AAAA' }), refusedWith());
    assert.equal((await w.state()).stopped, null, 'refusals do not stop the session');
    await s.close();
  } finally { await t.stop(); }
});

test('modwave writes: a read-back that differs stops the session\'s writes', async () => {
  const t = await setup(modwaveUnit({ storeAs: (b) => Buffer.concat([b, pbf([[9, 1]])]) }));
  try {
    const s = await t.korg.open(A, { writes: true });
    const w = modwaveWrites(s);
    await w.backup();
    await assert.rejects(w.sound(item('Performance', msg('mine'), { uuid: productUuid(5010), name: 'Mine' }), 'overwrite'), (e) => e.code === 'mismatch' && e.stopped?.phase === 'read-back');
    await assert.rejects(w.select(5010), refusedWith('stopped'));
    const st = await w.state();
    assert.deepEqual([st.stopped.step, st.stopped.phase], ['sound', 'read-back']);
    await s.close();
  } finally { await t.stop(); }
});

test('modwave writes: the bridge offers them only where the profile has them', async () => {
  // without writes in the profile (the wavestate's and multi/poly's case), a writes session is refused
  const reads = Object.freeze({ ...MODWAVE, writes: undefined });
  const t = await setup(modwaveUnit(), { profiles: [reads] });
  try {
    const found = await t.korg.find();
    assert.deepEqual(found.units.map((x) => [x.profile, x.writes]), [['modwave', false]]);
    await assert.rejects(t.korg.open(A, { writes: true }), (e) => e.reason === 'no-writes');
    assert.equal(t.unit.sent('ClientService.Add').length, 0);
  } finally { await t.stop(); }
  const t2 = await setup();
  try {
    const found = await t2.korg.find();
    assert.deepEqual(found.units.map((x) => [x.profile, x.writes, x.checked]), [['modwave', true, PROFILE.checked.includes('2.2.1')]]);
    assert.deepEqual(t2.korgBridge.describe().products.map((p) => [p.id, p.writes]), [['modwave', true]]);
  } finally { await t2.stop(); }
  assert.deepEqual(PROFILES.filter((p) => p.writes).map((p) => p.id).filter((id) => id !== 'modwave'), ['opsix'], 'no other CommonProduct writes');
});

test('modwave live: the profile\'s quiet, refused and rebuilt objects (js/devices/defs/korg-modwave-live.js)', async () => {
  const R = '|Current Performance|Object';
  const V = R + '|Tracks|0|Object|Program|Patches|0|Object|Voice';
  const l = liveOf(MODWAVE);
  assert.deepEqual([l.root, l.change, l.edit], [R, 'OBJECT_CHANGED_BY_USER_ACTION', { maxBytes: 262144, tries: 3 }]);
  assert.ok(LIVE_REFUSED.every((p) => l.refused.includes(p)), 'the platform\'s refusals kept');
  const why = (path) => liveRefusal(MODWAVE, path)?.reason ?? null;
  const rebuilt = (path) => l.rebuild.some((p) => matchPath(p, path));
  const quiet = (path) => l.quiet.some((p) => matchPath(p, path));
  // the meters and LEDs move by themselves: never sent, and left out of the events
  for (const p of [V + '|Gate Led', R + '|Tracks|0|Object|Program|I/O Meters|Left', R + '|Master Effects|Compressor|Object|Gain Reduction Meter|Value',
    R + '|Loading Performance Data', R + '|Tracks|0|Object|Loading Track Data'])
    assert.deepEqual([why(p), quiet(p)], ['live-refused', true], p);
  // the type selectors: sent, and the bridge says the object under them was rebuilt
  const P = R + '|Tracks|0|Object|Program';
  for (const p of [V + '|Filter|Type', P + '|Insert Effects|0|Type', P + '|Insert Effects|0|Object|0|Type', V + '|Modulators|3|Type',
    P + '|Modulators|1|Object|Processors|0|Type', P + '|Value Lanes|2|Type', V + '|Wave A|Object|Oscillator Type',
    V + '|Velocity Layers|1|Type', R + '|Tracks|0|Object|Arpeggiator|Type', R + '|Arpeggiator|Type'])
    assert.deepEqual([why(p), rebuilt(p)], [null, true], p);
  for (const p of [V + '|Filter|Object|Cutoff', V + '|Level', R + '|Name', R + '|Scale', R + '|Macro Modifiers|0|Value', V + '|Wave A|Object|Morph Type'])
    assert.deepEqual([why(p), rebuilt(p), quiet(p)], [null, false, false], p);

  // through the bridge, on the fake modwave
  const t = await setup(new FakeUnit({ product: 'modwave' }).enableLive());
  try {
    const s = await t.korg.open(A, { live: true });
    const seen = [], all = [], states = [];
    const ev = s.events((e) => seen.push(e), { onState: (st) => states.push('a' + st) });
    const meters = s.events((e) => all.push(e), { meters: true, onState: (st) => states.push('b' + st) });
    await until(() => states.includes('aopen') && states.includes('bopen'), 2000, 'the streams');
    const lv = liveEdits(s);
    const [type, led, level] = await lv.set([{ path: V + '|Filter|Type', value: { int_value: 1 } }, { path: V + '|Gate Led', value: { int_value: 1 } },
      { path: V + '|Level', value: { int_value: 61 } }]);
    assert.deepEqual([type.taken, type.rebuilt], [true, V + '|Filter'], 'a type: the filter object is rebuilt');
    assert.equal(led.reason, 'live-refused');
    assert.deepEqual([level.taken, level.rebuilt], [true, undefined]);
    // the unit's LED: only for meters=1; its own knob for both
    await new Promise((r) => setTimeout(r, 350));
    t.unit.turn(V + '|Gate Led', { int_value: 1 });
    t.unit.turn(V + '|Mono', { int_value: 1 });
    await until(() => seen.some((e) => e.path === V + '|Mono') && all.some((e) => e.path === V + '|Gate Led'), 2000, 'the notifications');
    assert.ok(!seen.some((e) => e.path === V + '|Gate Led'), 'the LED is left out');
    ev.stop(); meters.stop();
  } finally { await t.stop(); }
});

test('modwave writes: Backup keeps a slots library\'s progress as before', () => {
  const b = new Backup(profileById('opsix').writes);
  assert.deepEqual(b.progress(), { slots: 0, of: 500, buffers: 0, missing: ['|Operator6|Set List', '|System Preferences', '|Operator6'], complete: false });
  const r = new Backup(PROFILE.writes, MODWAVE_API.ENUMS);
  r.observe('SoundLibraryService', 'GetIdsMatchingDataTypes', { data_type: ['DATA_TYPE_PERFORMANCE'] }, { result: 'RESULT_OK', row_id_sparse_set: [10, 12] });
  r.observe('SoundLibraryService', 'GetIdsMatchingDataTypes', { data_type: [4] }, { row_id_sparse_set: [] });
  r.observe('SoundLibraryService', 'GetIdsMatchingDataTypes', { data_type: [6] }, { row_id_sparse_set: [1, 2] });       // not a backup type
  r.observe('SoundLibraryService', 'ExportToBuffer', { row_id: [10] }, { buffer: [Buffer.from('x')] });
  r.observe('SoundLibraryService', 'ExportToBuffer', { row_id: [11] }, { result: 'RESULT_FILE_IO_ERROR', buffer: [Buffer.from('x')] });
  const p = r.progress();
  assert.deepEqual([p.types, p.of, p.rows, p.ofRows, p.missing.length, p.complete], [2, 11, 1, 2, 2 + 1 + 9, false]);
});
