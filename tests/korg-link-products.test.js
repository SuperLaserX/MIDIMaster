// Korg USB link: the modwave, wavestate and multi/poly profiles (row 70) against fake units of each product
// (tests/helpers/fake-korg.mjs, {product}). No instrument is needed. docs/devices/korg-link-products.md.
//
// What must hold for every product: its own tables and file root; nothing but a read reaches the unit (the fake's
// log shows what arrived); the never-list (and the product's ProductService.Reboot) is refused; the update objects
// are off limits by path and by id; no writes session; several products at once; the page's library reads work.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge, guard, Refused, BadRequest } from '../server/link/korg.mjs';
import { checkWrite, WriteRefused } from '../server/link/korg-writes.mjs';
import { COMMON_READS, LIBRARIAN_WRITES, NEVER, PROFILES, UPDATE_OBJECTS, deniedOf, neverOf, profileById, profileOf, readsOf, resolverHosts } from '../server/link/korg-profiles.mjs';
import { FILE_ROOT, LIBRARY_READS, PRODUCT_NEVER, PRODUCT_READS, SAMPLE_READS } from '../server/link/korg-common-product.mjs';
import * as OPSIX_API from '../server/link/korg-opsix-api.mjs';
import { FakeUnit, PRODUCTS, PRODUCT_ROOT, productRows, productUuid } from './helpers/fake-korg.mjs';
import { createKorgLink, productReads, opsixReads, containerBlocks, rowsOfRanges, b64ToBytes, LinkError } from '../js/core/link/korg-link.js';

const ORIGIN = 'http://localhost:8020';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const AT = { opsix: '169.254.11.240', modwave: '169.254.20.1', wavestate: '169.254.30.1', multipoly: '169.254.40.1' };
const IDS = ['modwave', 'wavestate', 'multipoly'];
const names = (unit) => unit.log.map((c) => `${c.service}.${c.method}`);

/** A bridge whose "network" is the fake units: {address: FakeUnit}. */
async function setup(units) {
  for (const u of Object.values(units)) await u.start();
  const dial = ({ host, port }) => {
    const u = units[host];
    const to = u ? (port === 50000 ? u.callPort : port === 50001 ? u.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const korg = createKorgBridge({
    dial,
    interfaces: () => [ADAPTER],
    mdns: async (list) => Object.entries(units).map(([address, u]) => ({ name: `Korg ${u.identity.product_name} 1`, host: `Korg${u.identity.product_name}1.local`, address, via: list[0]?.address })),
    resolver: async () => [],
    timing: { connectMs: 400, mdnsMs: 5 },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korg] });
  const ask = async (path, body) => {
    const r = await bridge.handle(new Request(ORIGIN + path, body === undefined ? { headers: { 'x-midimaster': '1' } }
      : { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: r.status, body: await r.json() };
  };
  const open = async (address, extra = {}) => ask('/link/korg/open', { address, ...extra });
  const call = (session, service, method, request = {}) => ask('/link/korg/call', { session, service, method, request });
  const fetch = async (url, { signal, ...init } = {}) => (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('', { status: 404 });
  const stop = async () => { bridge.close(); for (const u of Object.values(units)) await u.stop(); };
  return { units, korg, ask, open, call, fetch, stop };
}
const fakes = () => Object.fromEntries(IDS.map((id, i) => [AT[id], new FakeUnit({ product: id, identity: { unique_system_id: `0fake10${i}\n` } })]));

// ---------------------------------------------------------------------------------------------------------------
test('korg products: the profiles (codes, models, roots, file root, sound types)', () => {
  assert.deepEqual(PROFILES.map((p) => p.id), ['opsix', 'modwave', 'wavestate', 'multipoly']);
  const want = {
    modwave: { device: 'korg-modwave', name: 'modwave', codes: ['x19110'], models: ['original', 'mkII', 'module'], product: '|modwave', samples: true, checked: ['2.1.8', '2.2.1'],
      hosts: ['Korgmodwave1.local', 'modwavemkII1.local', 'modwavemodule1.local'] },
    wavestate: { device: 'korg-wavestate', name: 'wavestate', codes: ['x18100'], models: ['original', 'SE', 'mkII', 'module'], product: '|wavestate', samples: true, checked: [],
      hosts: ['Korgwavestate1.local', 'wavestateSE1.local', 'wavestatemkII1.local', 'wavestatemodule1.local'] },
    multipoly: { device: 'korg-multipoly', name: 'multi/poly', codes: ['Mpx'], models: ['original', 'module'], product: '|MultiPoly', samples: false, checked: [],
      hosts: ['multipoly1.local', 'multipolymodule1.local'] },
  };
  for (const id of IDS) {
    const p = profileById(id);
    const w = want[id];
    assert.deepEqual([p.device, p.name, p.codes, p.models, p.checked, p.fileRoots, p.roots.product], [w.device, w.name, w.codes, w.models, w.checked, [FILE_ROOT], w.product], id);
    assert.equal(FILE_ROOT, PRODUCT_ROOT);
    if (id === 'modwave') assert.equal(p.writes.mode, 'rows', 'the modwave takes writes (tests/korg-modwave-link.test.js)');
    else assert.equal(p.writes, undefined, `${id}: no writes in this stage`);
    assert.deepEqual(p.hosts().map((h) => h.host), w.hosts, `${id}: System ID 1 of each model`);
    assert.deepEqual(p.hosts([2]).map((h) => h.name), w.hosts.map((h, i) => `${p.hosts()[i].name.slice(0, -2)} 2`));
    assert.equal(profileOf({ product_name_code: w.codes[0] }), p);
    for (const k of ['performance', 'select', 'object', 'system']) assert.ok(p.roots[k].startsWith('|'), `${id}: roots.${k}`);

    // its own tables: every read and never-sent call exists there
    const reads = readsOf(p);
    for (const [s, l] of Object.entries(reads)) for (const m of l) assert.ok(p.schema.SERVICES[s].methods.some((x) => x[0] === m), `${id}: ${s}.${m} exists`);
    assert.deepEqual(reads.ProductService, [...PRODUCT_READS]);
    assert.deepEqual(reads.SoundLibraryService, [...COMMON_READS.SoundLibraryService, ...LIBRARY_READS, ...(w.samples ? SAMPLE_READS : [])]);
    const never = neverOf(p);
    for (const [s, l] of Object.entries(never)) {
      for (const m of l) {
        assert.ok(p.schema.SERVICES[s].methods.some((x) => x[0] === m), `${id}: never ${s}.${m} exists`);
        assert.ok(!(reads[s] || []).includes(m), `${id}: ${s}.${m} is not a read`);
      }
    }
    for (const [s, l] of Object.entries(NEVER)) for (const m of l) assert.ok(never[s].includes(m), `${id}: the common never-list holds`);
    assert.ok(never.ProductService.includes('Reboot'));
    for (const [s, l] of Object.entries(LIBRARIAN_WRITES)) for (const m of l) assert.ok(!(reads[s] || []).includes(m), `${id}: ${s}.${m} is not a read`);
    for (const m of ['Randomize', 'SelectLayer', 'SetKaossPhysicsPosition', 'ShowPopupMessage', 'PreventActivity', 'GetAnimationValues']) assert.ok(!reads.ProductService.includes(m), `${id}: ${m}`);
    for (const d of UPDATE_OBJECTS) assert.ok(deniedOf(p).includes(d), `${id}: the update objects are denied`);

    // the sound types: values of its own DataType enum, each once
    const types = p.schema.ENUMS['SoundDatabase.DataType'];
    assert.equal(new Set(p.sounds.map((s) => s.type)).size, p.sounds.length);
    for (const s of p.sounds) assert.ok(types[s.type] && s.label, `${id}: data type ${s.type}`);
    assert.equal(p.sounds[0].label, 'Performance');
    assert.equal(p.sounds.some((s) => s.label === 'Multisample'), w.samples, `${id}: multisamples only where it plays samples`);
  }
  // the opsix keeps its own never-list (it has no ProductService.Reboot)
  assert.deepEqual(neverOf(profileById('opsix')), NEVER);
  assert.ok(!OPSIX_API.SERVICES.ProductService.methods.some((m) => m[0] === 'Reboot'));
  assert.deepEqual(PRODUCT_NEVER, { ProductService: ['Reboot'] });
  // one resolver list from every profile: the opsix's eight names, then System ID 1 of each other model
  assert.equal(resolverHosts().length, 8 + 3 + 4 + 2);
});

test('korg products: the guard (never, not a read, update objects, file root, caps)', () => {
  for (const id of IDS) {
    const p = profileById(id);
    const refused = (service, method, request, reason) => assert.throws(() => guard(p, service, method, request), (e) => e instanceof Refused && e.reason === reason, `${id}: ${service}.${method}`);
    refused('ProductService', 'Reboot', {}, 'never');
    for (const [s, l] of Object.entries(NEVER)) for (const m of l) refused(s, m, {}, 'never');
    for (const m of ['Randomize', 'SelectLayer', 'SetKaossPhysicsPosition', 'ShowPopupMessage', 'PreventActivity', 'GetAnimationValues']) refused('ProductService', m, {}, 'not-a-read');
    for (const m of ['ImportFromBuffer', 'UpdateObjectInfo', 'DeleteSound']) refused('SoundLibraryService', m, {}, 'not-a-read');
    assert.ok(guard(p, 'ProductService', 'GetSelectedLayer', {}));
    assert.ok(guard(p, 'SoundLibraryService', 'GetCategoryNames', { data_type: ['DATA_TYPE_PROGRAM', 4] }));
    assert.throws(() => guard(p, 'SoundLibraryService', 'GetCategoryNames', { data_type: Array(33).fill(4) }), BadRequest, 'capped');
    assert.throws(() => guard(p, 'SoundLibraryService', 'GetCategoryNames', { data_type: [99] }), BadRequest, 'a data type of its own enum');
    if (p.reads.SoundLibraryService.includes('GetCollectionMultiSampleList')) assert.throws(() => guard(p, 'SoundLibraryService', 'GetCollectionMultiSampleList', { from_bank_name: Array(65).fill('x') }), BadRequest);
    else refused('SoundLibraryService', 'GetCollectionMultiSampleList', {}, 'not-a-read');

    // the update objects, by path; deep reads above them (except the settings block)
    for (const path of [...UPDATE_OBJECTS, '|System Preferences|Debug Settings|Log Level', '|system preferences|trigger software update']) {
      for (const m of ['GetDigest', 'GetValue', 'GetDeepDigest', 'WriteToBuffer']) refused('ObjectService', m, { object_path: { path } }, 'denied-path');
    }
    refused('ObjectService', 'GetDeepDigest', { object_path: { path: '|System Preferences' } }, 'denied-path');
    refused('ObjectService', 'GetDeepDigest', { object_path: { path: '|' } }, 'denied-path');
    assert.ok(guard(p, 'ObjectService', 'WriteToBuffer', { object_path: { path: '|System Preferences' } }));
    assert.ok(guard(p, 'ObjectService', 'WriteToBuffer', { object_path: { path: p.roots.product } }));
    assert.ok(guard(p, 'ObjectService', 'GetDeepDigest', { object_path: { path: p.roots.product } }));

    // files only below /Korg/FileSystem (the updater's folder is /Korg/Updater)
    assert.ok(guard(p, 'FileSystemService', 'GetFileList', { folder_path: '/Korg/FileSystem/Internal' }));
    assert.ok(guard(p, 'FileSystemService', 'ReadFile', { file_path: '/Korg/FileSystem/Internal/Database/inspiration.db', read_bytes: 16 }));
    for (const f of ['/Korg/Updater/update.sh', '/Korg/Operator6/FileSystem/x', '/Korg/FileSystemX/x', '/Korg']) refused('FileSystemService', 'GetFileList', { folder_path: f }, 'file-path');

    // the write guard: never first, then no writes for a profile without them (the modwave: only its exact paths)
    assert.throws(() => checkWrite(p, 'ProductService', 'Reboot', {}), (e) => e instanceof WriteRefused && e.reason === 'never');
    if (id === 'modwave') {
      checkWrite(p, 'ObjectService', 'SetValue', { object_path: { path: p.roots.select } });
      assert.throws(() => checkWrite(p, 'ObjectService', 'SetValue', { object_path: { path: p.roots.system } }), (e) => e instanceof WriteRefused && e.reason === 'path');
    } else {
      assert.throws(() => checkWrite(p, 'ObjectService', 'SetValue', { object_path: { path: p.roots.select } }), (e) => e instanceof WriteRefused && e.reason === 'no-writes');
      assert.throws(() => checkWrite(p, 'SoundLibraryService', 'ImportFromBuffer', { buffer: [] }), (e) => e instanceof WriteRefused && e.reason === 'no-writes');
    }
  }
  // the opsix's tables have no CommonProduct calls
  assert.throws(() => guard(profileById('opsix'), 'SoundLibraryService', 'GetCategoryNames', {}), BadRequest);
  assert.throws(() => guard(profileById('opsix'), 'ProductService', 'GetSelectedLayer', {}), BadRequest);
});

test('korg products: four products at once, reads only, nothing refused reaches a unit', async () => {
  const units = { [AT.opsix]: new FakeUnit(), ...fakes() };
  const t = await setup(units);
  try {
    const found = await t.ask('/link/korg/find');
    assert.equal(found.status, 200);
    assert.deepEqual(found.body.units.map((u) => [u.address, u.profile, u.device, u.reads, u.writes]), [
      [AT.opsix, 'opsix', 'korg-opsix', 'all', true], [AT.modwave, 'modwave', 'korg-modwave', 'all', true],
      [AT.wavestate, 'wavestate', 'korg-wavestate', 'all', false], [AT.multipoly, 'multipoly', 'korg-multipoly', 'all', false]]);
    assert.deepEqual(found.body.units.map((u) => u.identity.product_model_name), ['original', 'mkII', 'SE', 'original']);
    assert.deepEqual(found.body.units.map((u) => u.checked), [true, true, false, false], 'the modwave was checked on 2.1.8; the wavestate and multi/poly on no unit');
    assert.equal(found.body.units[0].roots, undefined, 'the opsix answers as before');

    for (const id of IDS) {
      const unit = units[AT[id]];
      const p = profileById(id);
      unit.log.length = 0;
      const s = (await t.open(AT[id])).body;
      assert.deepEqual([s.profile, s.roots.product, s.sounds.map((x) => x.label)], [id, p.roots.product, p.sounds.map((x) => x.label)]);
      if (id === 'modwave') {
        // the fake answers no ClientService.Add: the writes session is not taken, and nothing else reaches the unit
        const at = unit.log.length;
        assert.equal((await t.open(AT[id], { writes: true })).body.error, 'link-lost');
        assert.deepEqual(names(unit).slice(at).filter((n) => n !== 'ClientService.IdentifyServer'), ['ClientService.Add']);
      } else assert.equal((await t.open(AT[id], { writes: true })).body.reason, 'no-writes');

      // reads reach the unit, with its own tables
      const name = await t.call(s.session, 'ObjectService', 'GetName', { object_path: { path: p.roots.product } });
      assert.equal(name.body.response.name, p.roots.product.slice(1));
      assert.equal((await t.call(s.session, 'ProductService', 'GetSelectedLayer')).body.response.layer_index, 0);
      assert.equal((await t.call(s.session, 'ProductService', 'GetKaossPhysicsPosition')).body.response.position_x, 0.5);
      assert.deepEqual((await t.call(s.session, 'SoundLibraryService', 'GetCategoryNames', { data_type: ['DATA_TYPE_PROGRAM'] })).body.response.category_name, ['Bass', 'Lead', 'Pad']);
      assert.equal((await t.call(s.session, 'FileSystemService', 'GetRootPath')).body.response.root_path, PRODUCT_ROOT);
      const file = await t.call(s.session, 'FileSystemService', 'ReadFile', { file_path: PRODUCT_ROOT + '/Internal/Database/inspiration.db', read_bytes: 16 });
      assert.equal(file.status, 200);

      // nothing else does: every method that is not a read, with an empty request
      const before = unit.log.length;
      const reads = readsOf(p);
      const never = neverOf(p);
      let refused = 0;
      for (const [service, v] of Object.entries(p.schema.SERVICES)) {
        for (const [method] of v.methods) {
          if ((reads[service] || []).includes(method)) continue;
          const r = await t.call(s.session, service, method, {});
          assert.deepEqual([r.status, r.body.reason], [403, (never[service] || []).includes(method) ? 'never' : 'not-a-read'], `${id}: ${service}.${method}`);
          refused++;
        }
      }
      assert.equal(refused, 152 - Object.values(reads).reduce((a, l) => a + l.length, 0));
      assert.equal((await t.call(s.session, 'ProductService', 'Reboot')).body.reason, 'never', `${id}: Reboot is never sent`);
      // the update objects by path; by id the unit names the path first (GetFullPath), then nothing more
      for (const path of UPDATE_OBJECTS) assert.equal((await t.call(s.session, 'ObjectService', 'GetValue', { object_path: { path } })).body.reason, 'denied-path');
      assert.deepEqual(names(unit).slice(before), [], `${id}: none of them reached the unit`);
      for (const o of unit.objects.filter((x) => UPDATE_OBJECTS.some((d) => x.path === d || x.path.startsWith(d + '|')))) {
        assert.equal((await t.call(s.session, 'ObjectService', 'GetValue', { object_path: { id: o.id } })).body.reason, 'denied-path', `${id}: object ${o.id}`);
      }
      assert.ok(names(unit).slice(before).every((n) => n === 'ObjectService.GetFullPath'), `${id}: by id only GetFullPath went out`);
      for (const bad of ['ProductService.Reboot', 'ProductService.Randomize', 'ProductService.SelectLayer', 'FileSystemService.StartSystemUpdate', 'ClientService.Quit']) {
        assert.equal(unit.sent(bad).length, 0, `${id}: ${bad} never reached the unit`);
      }
    }
    assert.equal(units[AT.opsix].log.length, 1, 'the opsix was identified and asked nothing more');
  } finally { await t.stop(); }
});

test('korg products: the page\'s library reads (productReads)', async () => {
  const units = { [AT.opsix]: new FakeUnit(), ...fakes() };
  const t = await setup(units);
  try {
    const korg = createKorgLink({ fetch: t.fetch });
    const { units: found } = await korg.find();
    const sessionOf = async (id) => korg.open(found.find((u) => u.profile === id).address);

    const opsix = await sessionOf('opsix');
    assert.throws(() => productReads(opsix), (e) => e instanceof LinkError && e.code === 'wrong-product');
    await opsix.close();

    for (const id of IDS) {
      const p = profileById(id);
      const s = await sessionOf(id);
      assert.deepEqual([s.profile, s.identity.product_name_code, s.roots.product], [id, p.codes[0], p.roots.product]);
      assert.throws(() => opsixReads(s), (e) => e.code === 'wrong-product');
      const lib = productReads(s);
      assert.deepEqual(lib.types().map((x) => x.type), p.sounds.map((x) => x.type));

      // a list by type: the sparse set of rows (two runs) and their records, in the unit's order
      assert.deepEqual(await lib.rows('Performance'), productRows(5));
      const perfs = await lib.list('Performance');
      assert.deepEqual(perfs.map((x) => [x.rowId, x.name, x.collection]), productRows(5).map((r) => [r, `Performance ${r}`, 'Fake Collection']));
      assert.deepEqual(perfs[0].uuid, Uint8Array.from(productUuid(5001)));
      assert.deepEqual((await lib.list(4)).map((x) => x.name), productRows(4).map((r) => `Program ${r}`));
      const wt = p.sounds.find((x) => x.type === 19);
      if (wt) assert.deepEqual((await lib.list('WaveTable')).map((x) => x.rowId), productRows(19));

      // one stored sound: the unit's container, FileInfo first
      const prog = await lib.read(productRows(4)[0]);
      const blocks = containerBlocks(prog.data);
      assert.equal(blocks.length, 3);
      assert.equal(new TextDecoder().decode(blocks[1]), `Program ${productRows(4)[0]}`);

      assert.deepEqual(await lib.categories('Program'), ['Bass', 'Lead', 'Pad']);
      assert.deepEqual(await lib.collections('Performance'), ['Fake Collection']);
      assert.deepEqual(await lib.current(), { rowId: 5001, name: 'Performance 5001' });
      const edit = await lib.readEditBuffer();
      assert.deepEqual([edit.rowId, edit.name, new TextDecoder().decode(edit.perf)], [5001, 'Performance 5001', 'buffer of |Current Performance|Object']);
      const global = await lib.readGlobal();
      assert.equal(new TextDecoder().decode(global.product), 'buffer of ' + p.roots.product);
      assert.equal(new TextDecoder().decode(global.systemPreferences), 'buffer of |System Preferences');

      // what it does not keep is refused on the page, before a call
      const unit = units[AT[id]];
      const n = unit.log.length;
      if (id === 'multipoly') await assert.rejects(lib.list('Multisample'), (e) => e.code === 'bad-request');
      await assert.rejects(lib.list(9999), (e) => e.code === 'bad-request');
      await assert.rejects(lib.read(0), (e) => e.code === 'bad-request');
      assert.equal(unit.log.length, n);
      if (id !== 'multipoly') await assert.rejects(lib.read(productRows(2)[0]), (e) => e.code === 'result', 'a multisample has no stored file');
      assert.equal(unit.sent('ProductService.Reboot').length, 0);
      await s.close();
    }
  } finally { await t.stop(); }
});

test('korg products: helpers', () => {
  assert.deepEqual(rowsOfRanges(['5001', '5004', '5010', '5012', '9', '9']), [5001, 5002, 5003, 5010, 5011]);
  assert.throws(() => rowsOfRanges([1, 100], 10), (e) => e.code === 'bad-reply');
  assert.deepEqual(b64ToBytes(''), new Uint8Array(0));
  for (const id of IDS) assert.equal(PRODUCTS[id].profile, profileById(id), 'the fake answers from the bridge profile');
});
