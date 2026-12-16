// Korg USB link: the bridge (server/link) and the page's client (js/core/link/korg-link.js) against fake units
// (tests/helpers/fake-korg.mjs). No instrument is needed. docs/devices/korg-opsix-link.md, section 15.
//
// What must hold: only the app's own pages are served; connections go to link-local addresses on the two ports
// only; nothing but a read ever reaches a unit (the fake's log shows what arrived); the system updater's objects
// are off limits by path and by id; a product without a profile gets IdentifyServer and Ping only; several units
// are served at once; the keep-alive, the timeouts and the events stream behave as section 15.5 says.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';

import { createLinkBridge, MAX_BODY } from '../server/link/index.mjs';
import { createKorgBridge, guard, linkLocal, deadlineOf, TIMING, WRITES, PORTS, Refused, BadRequest } from '../server/link/korg.mjs';
import { COMMON_READS, CORE, CORE_READS, NEVER, PROFILES, UPDATE_OBJECTS, deniedOf, profileById, readsOf } from '../server/link/korg-profiles.mjs';
import * as API from '../server/link/korg-opsix-api.mjs';
import { createCodec } from '../server/link/korg-client.mjs';
import { FakeUnit, SILENT, ROOT, slotUuid, storedProgram, programFor, favouritesBlock, settingsBlock } from './helpers/fake-korg.mjs';
import { createKorgLink, opsixReads, LinkError, b64ToBytes, bytesToB64, containerBlocks, opsixSlotUuid, opsixUuidSlot, rowRanges, objectPath } from '../js/core/link/korg-link.js';

const ORIGIN = 'http://localhost:8020';
const A = '169.254.11.240';
const B = '169.254.77.3';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const OPSIX = profileById('opsix');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 3000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) assert.fail('timed out waiting for ' + what);
    await sleep(5);
  }
}
const names = (unit) => unit.log.map((c) => `${c.service}.${c.method}`);
const otherProduct = () => new FakeUnit({ identity: { product_name_code: 'x00000', product_name: 'another', unique_system_id: '0fake002\n' } });

/** A bridge whose "network" is the fake units: {address: FakeUnit}. */
async function setup({ units = { [A]: new FakeUnit() }, adapters = [ADAPTER], timing, mdns, resolver } = {}) {
  for (const u of Object.values(units)) await u.start();
  const dials = [];
  const dial = ({ host, port, localAddress }) => {
    dials.push({ host, port, localAddress });
    const u = units[host];
    const to = u && !u.down ? (port === 50000 ? u.callPort : port === 50001 ? u.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();                       // nothing answers at this address
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const asked = { mdns: 0, resolver: 0 };
  const korg = createKorgBridge({
    dial,
    interfaces: () => adapters,
    mdns: async (list) => { asked.mdns++; return mdns ? mdns(list) : Object.entries(units).map(([address, u], i) => ({ name: `Korg ${u.identity.product_name} ${i + 1}`, host: `Korg${u.identity.product_name}${i + 1}.local`, address, via: list[0]?.address })); },
    resolver: async () => { asked.resolver++; return resolver ? resolver() : []; },
    timing: { connectMs: 400, mdnsMs: 5, ...timing },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korg] });
  const raw = (path, { method = 'GET', headers = { 'x-midimaster': '1' }, body } = {}) => bridge.handle(new Request(ORIGIN + path, { method, headers, body }));
  const ask = async (path, body, opt = {}) => {
    const r = await raw(path, body === undefined ? opt : { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: JSON.stringify(body), ...opt });
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  const open = async (address = A) => { const r = await ask('/link/korg/open', { address }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const call = (session, service, method, request, timeout) => ask('/link/korg/call', { session, service, method, request, ...(timeout ? { timeout } : {}) });
  const events = async (session, query = '') => lines(await raw(`/link/korg/events?session=${session}${query}`));
  const stop = async () => { bridge.close(); for (const u of Object.values(units)) await u.stop(); };
  return { units, unit: units[A], dials, asked, korg, bridge, raw, ask, open, call, events, stop };
}

/** The JSON lines of a streamed response: next(match) waits for one. */
function lines(response) {
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const text = new TextDecoder();
  const got = [];
  const waiting = [];
  let buf = '', ended = false, at = 0;
  const wake = () => { for (const w of waiting.splice(0)) w(); };
  (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += text.decode(value, { stream: true });
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
        wake();
      }
    } catch { /* cancelled */ }
    ended = true;
    wake();
  })();
  return {
    got,
    get ended() { return ended; },
    async next(match = () => true, ms = 3000) {
      const end = Date.now() + ms;
      for (;;) {
        while (at < got.length) { const line = got[at++]; if (match(line)) return line; }
        if (ended) assert.fail('the stream ended; lines: ' + JSON.stringify(got));
        if (Date.now() > end) assert.fail('no such line; lines: ' + JSON.stringify(got));
        await Promise.race([new Promise((r) => waiting.push(r)), sleep(20)]);
      }
    },
    cancel: () => reader.cancel(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
test('link bridge: only the app\'s own pages are served', async () => {
  const t = await setup();
  try {
    assert.equal(await t.bridge.handle(new Request(ORIGIN + '/index.html')), null, 'not a /link/ request: left to the file server');
    assert.equal(await t.bridge.handle(new Request(ORIGIN + '/linked/x')), null);

    const ok = await t.ask('/link/status');
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.devices, ['korg']);
    assert.equal(ok.body.bridge, 1);
    assert.deepEqual(ok.body.korg.products.map((p) => p.id), ['opsix', 'modwave', 'wavestate', 'multipoly']);
    assert.equal(ok.body.korg.writes, true, 'the write stage is built (sessions opened with writes: true)');

    const refused = async (path, opt, why) => {
      const r = await t.raw(path, opt);
      assert.equal(r.status, 403, why);
      assert.equal((await r.json()).error, 'refused', why);
      for (const [k] of r.headers) assert.ok(!k.startsWith('access-control-'), 'no CORS header is ever sent');
    };
    await refused('/link/status', { headers: {} }, 'no X-MIDIMaster header');
    await refused('/link/status', { headers: { 'x-midimaster': 'yes' } }, 'another value of the header');
    await refused('/link/status', { headers: { 'x-midimaster': '1', origin: 'http://evil.example' } }, 'another origin');
    await refused('/link/status', { headers: { 'x-midimaster': '1', origin: 'null' } }, 'an opaque origin');
    await refused('/link/status', { headers: { 'x-midimaster': '1', 'sec-fetch-site': 'cross-site' } }, 'another site');
    await refused('/link/status', { headers: { 'x-midimaster': '1', 'sec-fetch-site': 'same-site' } }, 'same site is not same origin');
    await refused('/link/status', { method: 'OPTIONS', headers: { origin: 'http://evil.example', 'access-control-request-headers': 'x-midimaster' } }, 'a preflight gets no permission');
    await refused('/link/status', { method: 'PUT', body: '{}', headers: { 'x-midimaster': '1', 'content-type': 'application/json' } }, 'only GET and POST');
    await refused('/link/korg/open', { method: 'POST', body: JSON.stringify({ address: A }), headers: { 'x-midimaster': '1', 'content-type': 'text/plain' } }, 'a POST that is not JSON');
    assert.equal((await t.ask('/link/status', undefined, { headers: { 'x-midimaster': '1', origin: ORIGIN, 'sec-fetch-site': 'same-origin' } })).status, 200, 'the app\'s own origin');

    // the Host the request was addressed to must be the app's own (a name that only resolves to this computer is not)
    for (const host of ['http://evil.example:8020', 'http://localhost:9999', 'http://127.0.0.1:8020', 'https://localhost:8020']) {
      const r = await t.bridge.handle(new Request(host + '/link/status', { headers: { 'x-midimaster': '1' } }));
      assert.equal(r.status, 403, host);
    }
    assert.equal(t.dials.length, 0, 'nothing was connected');

    assert.equal((await t.ask('/link/nothing/find')).status, 404);
    assert.equal((await t.ask('/link/korg/nothing')).status, 404);
    assert.equal((await t.ask('/link/korg/open', undefined, { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: '[1]' })).status, 400);
    assert.equal((await t.ask('/link/korg/open', undefined, { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: '{' })).status, 400);
  } finally { await t.stop(); }

  // the desktop app's origin
  const app = createLinkBridge({ origins: ['app://midimaster'], links: [createKorgBridge({ interfaces: () => [] })] });
  assert.equal((await app.handle(new Request('app://midimaster/link/status', { headers: { 'x-midimaster': '1' } }))).status, 200);
  assert.equal((await app.handle(new Request('app://midimaster/link/status', { headers: { 'x-midimaster': '1', origin: 'app://midimaster' } }))).status, 200);
  assert.equal((await app.handle(new Request('app://other/link/status', { headers: { 'x-midimaster': '1' } }))).status, 403);
  assert.equal((await app.handle(new Request('app://midimaster/link/status', { headers: { 'x-midimaster': '1', origin: 'https://example.com' } }))).status, 403);
  assert.equal(await app.handle(new Request('app://midimaster/js/app.js')), null);
  app.close();
});

test('link bridge: link-local addresses and the two ports only', async () => {
  for (const good of ['169.254.11.240', '169.254.0.1', '169.254.255.254', '169.254.1.0']) assert.ok(linkLocal(good), good);
  for (const bad of ['127.0.0.1', '10.0.0.5', '192.168.1.20', '169.253.1.1', '169.254.1', '169.254.1.2.3', '169.254.256.1', '169.254.01.2', '169.254.1.2:80',
    ' 169.254.1.2', '169.254.1.2 ', '169.254.0.0', '169.254.255.255', 'localhost', 'Korgopsix1.local', '169.254.1.2.evil.example', 'fe80::1', '::ffff:169.254.1.2',
    '2852039171', '0xa9fe0102', '', null, undefined, 1694498818, ['169.254.1.2'], { address: A }]) assert.ok(!linkLocal(bad), String(bad));
  assert.deepEqual(PORTS, { calls: 50000, events: 50001 });

  const t = await setup();
  try {
    for (const address of ['127.0.0.1', '10.0.0.5', '192.168.1.20', 'localhost', 'Korgopsix1.local', '169.254.1.2:80', 'fe80::1', undefined, 7]) {
      const r = await t.ask('/link/korg/open', { address });
      assert.equal(r.status, 403, String(address));
      assert.equal(r.body.reason, 'address');
      const f = await t.ask(`/link/korg/find?address=${encodeURIComponent(String(address))}`);
      assert.equal(f.status, 403, 'find ' + address);
    }
    assert.equal((await t.ask('/link/korg/open', { address: A, port: 22 })).body.reason, 'port');
    assert.equal((await t.ask('/link/korg/open', { address: A, writes: 'yes' })).status, 400, 'writes: true or false');
    assert.equal(WRITES, true);
    assert.equal(t.dials.length, 0, 'a refused address is never connected');
    assert.equal(t.unit.log.length, 0);

    const s = await t.open();
    assert.match(s.session, /^[0-9a-f]{32}$/);
    assert.equal(s.identity.product_name, 'opsix');
    assert.equal(s.identity.product_version, '3.1.2');
    assert.equal(s.identity.api_version, 1);
    assert.deepEqual([s.profile, s.device, s.checked, s.reads, s.writes], ['opsix', 'korg-opsix', true, 'all', true]);
    assert.deepEqual(s.adapter, ADAPTER);
    assert.deepEqual(names(t.unit), ['ClientService.IdentifyServer'], 'a session opens with IdentifyServer and nothing else (no Add, no SetDateTime)');
    assert.deepEqual(t.dials, [{ host: A, port: 50000, localAddress: ADAPTER.address }, { host: A, port: 50001, localAddress: ADAPTER.address }],
      'both connections leave through the USB network adapter, to the two ports');

    // nothing answers; something answers that is not a Korg instrument
    const none = await t.ask('/link/korg/open', { address: B });
    assert.deepEqual([none.status, none.body.error], [502, 'no-answer']);
    t.unit.identity.api_name = 'Something Else';
    const not = await t.ask('/link/korg/open', { address: A });
    assert.deepEqual([not.status, not.body.error], [502, 'not-korg'], 'the unit already open no longer answers as itself');
    assert.equal(t.korg.state().sessions, 0, 'and its session is ended');
  } finally { await t.stop(); }

  const stranger = await setup({ units: { [A]: new FakeUnit({ identity: { api_name: 'Something Else' } }) } });
  try {
    const r = await stranger.ask('/link/korg/open', { address: A });
    assert.deepEqual([r.status, r.body.error], [502, 'not-korg']);
    await until(() => stranger.unit.sockets.size === 0, 2000, 'the connection to the stranger to close');
    assert.deepEqual(names(stranger.unit), ['ClientService.IdentifyServer']);
    assert.equal(stranger.korg.state().sessions, 0);
  } finally { await stranger.stop(); }

  const nowhere = await setup({ adapters: [] });
  try {
    const r = await nowhere.ask('/link/korg/open', { address: A });
    assert.deepEqual([r.status, r.body.error], [502, 'no-adapter'], 'without a link-local adapter nothing is connected');
    assert.equal(nowhere.dials.length, 0);
  } finally { await nowhere.stop(); }
});

test('link bridge: the profiles (what is common, what is the product\'s)', () => {
  const reads = readsOf(OPSIX);
  const flat = Object.entries(reads).flatMap(([s, l]) => l.map((m) => `${s}.${m}`));
  assert.equal(flat.length, 63, 'the read-only list of the tool');
  assert.equal(new Set(flat).size, 63);
  for (const [s, l] of Object.entries(reads)) for (const m of l) assert.ok(API.SERVICES[s].methods.some((x) => x[0] === m), `${s}.${m} exists`);
  for (const [s, l] of Object.entries(NEVER)) {
    for (const m of l) {
      assert.ok(API.SERVICES[s].methods.some((x) => x[0] === m), `${s}.${m} exists`);
      assert.ok(!(reads[s] || []).includes(m), `${s}.${m} is not a read`);
    }
  }
  for (const m of ['StartSystemUpdate', 'WriteFile', 'DeleteFile', 'SetCalibrationData']) assert.ok(NEVER.FileSystemService.includes(m));
  assert.ok(NEVER.ClientService.includes('Quit'));
  for (const m of ['RebuildDatabase', 'DeleteAllSoundsForType', 'UpdateProgramInPerformance', 'PerformSoundConversionTasks', 'GenerateReport']) assert.ok(NEVER.SoundLibraryService.includes(m));
  for (const m of ['InstallFeature', 'UninstallFeature']) assert.ok(NEVER.LicenseManagerService.includes(m));
  // no write, session or action call is on the read list
  for (const m of ['Add', 'Remove', 'SetDateTime', 'Checkpoint']) assert.ok(!reads.ClientService.includes(m));
  for (const m of ['SetValue', 'ReadFromBuffer', 'CopyFromDatabase', 'WriteToDatabase', 'WriteToFile', 'ReadFromFile', 'SetValueByRelativeSteps']) assert.ok(!reads.ObjectService.includes(m));
  for (const m of ['ImportFromBuffer', 'CreateView', 'DeleteSound', 'ExportAll', 'UpdateObjectInfo']) assert.ok(!reads.SoundLibraryService.includes(m));
  assert.deepEqual(reads.EventService, []);
  assert.ok(!('ProductService' in COMMON_READS), 'a product\'s own service is in its profile');
  assert.deepEqual(reads.ProductService, ['GetEffectType', 'GetVirtualPatch', 'GetMotionDestination']);

  assert.deepEqual(UPDATE_OBJECTS, ['|System Preferences|Software Update Source Path', '|System Preferences|Trigger Software Update',
    '|System Preferences|Software Update Response', '|System Preferences|Debug Settings']);
  for (const p of [...PROFILES, null, { deniedPaths: [] }, { deniedPaths: ['|Other'] }]) for (const d of UPDATE_OBJECTS) assert.ok(deniedOf(p).includes(d), 'the update objects are denied for every profile');
  assert.deepEqual(PROFILES.map((p) => [p.id, p.device, p.codes, p.checked, p.fileRoots]), [['opsix', 'korg-opsix', ['x18101'], ['3.1.2'], [ROOT]],
    ['modwave', 'korg-modwave', ['x19110'], ['2.1.8', '2.2.1'], ['/Korg/FileSystem']], ['wavestate', 'korg-wavestate', ['x18100'], [], ['/Korg/FileSystem']],
    ['multipoly', 'korg-multipoly', ['Mpx'], [], ['/Korg/FileSystem']]]);   // the other products: tests/korg-link-products.test.js
  assert.deepEqual(OPSIX.hosts().map((h) => h.host), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Korgopsix${n}.local`));

  // a product without a profile: two calls, and the tables for them only
  assert.deepEqual(readsOf(null), { ClientService: ['IdentifyServer', 'Ping'] });
  assert.deepEqual(CORE_READS, { ClientService: ['IdentifyServer', 'Ping'] });
  assert.deepEqual(Object.keys(CORE.SERVICES), ['ClientService']);
  assert.deepEqual(CORE.SERVICES.ClientService.methods.map((m) => m[0]), ['IdentifyServer', 'Ping']);
  assert.deepEqual(CORE.MESSAGES.ServerPublishMessage.map((r) => r[1]), ['object_id', 'server_quitting', 'server_ping']);
});

test('link bridge: nothing but a read is sent', async () => {
  const t = await setup();
  try {
    const s = await t.open();
    const reads = readsOf(OPSIX);
    let refused = 0;
    for (const [service, v] of Object.entries(API.SERVICES)) {
      for (const [method] of v.methods) {
        if ((reads[service] || []).includes(method)) continue;
        const r = await t.call(s.session, service, method, {});
        assert.equal(r.status, 403, `${service}.${method}`);
        assert.equal(r.body.error, 'refused');
        assert.equal(r.body.reason, (NEVER[service] || []).includes(method) ? 'never' : 'not-a-read', `${service}.${method}`);
        refused++;
      }
    }
    assert.equal(refused, 149 - 63, 'every method that is not on the read list');
    assert.deepEqual(names(t.unit), ['ClientService.IdentifyServer'], 'none of them reached the unit');

    // the librarian's own writes are refused too through a page's call, with their real arguments (they are the bridge's write steps)
    for (const [service, method, request] of [
      ['ObjectService', 'SetValue', { object_path: { path: '|Current Performance|Select' }, value: { int_64_value: '501' }, change_type: 'OBJECT_CHANGED_INTERNALLY' }],
      ['ObjectService', 'ReadFromBuffer', { object_path: { path: '|Operator6|Set List' }, buffer: 'AAAA', should_be_undoable: false }],
      ['ObjectService', 'CopyFromDatabase', { object_path: { path: '|Current Performance|Object' }, database_row_id: 501 }],
      ['SoundLibraryService', 'ImportFromBuffer', { buffer: ['S29yZw=='], make_unique: false, dry_run: true }],
      ['ClientService', 'Add', { client_name: 'x', client_version: '1' }],
      ['ClientService', 'SetDateTime', { year: 2026 }],
      ['EventService', 'NoteOn', { channel: 0, note: 60, velocity: 100 }],
      ['FileSystemService', 'StartSystemUpdate', { updater_path: '/tmp/x' }],
      ['FileSystemService', 'WriteFile', { file_path: ROOT + '/x', buffer: 'AAAA' }],
      ['FileSystemService', 'GetCalibrationData', {}],
    ]) assert.equal((await t.call(s.session, service, method, request)).status, 403, `${service}.${method}`);
    assert.deepEqual(names(t.unit), ['ClientService.IdentifyServer']);

    // the guard itself: the never-list holds for every profile, and whatever the request looks like
    for (const [service, list] of Object.entries(NEVER)) {
      for (const method of list) {
        for (const profile of [OPSIX, null]) assert.throws(() => guard(profile, service, method, {}), (e) => e instanceof Refused && e.reason === 'never', `${service}.${method}`);
      }
    }
    assert.throws(() => guard(OPSIX, 'ObjectService', 'NoSuchMethod', {}), BadRequest);
    assert.throws(() => guard(OPSIX, 'NoSuchService', 'GetDigest', {}), BadRequest);
    assert.throws(() => guard(OPSIX, undefined, 'GetDigest', {}), BadRequest);
    assert.equal((await t.call(s.session, 'NoSuchService', 'X', {})).status, 400);
  } finally { await t.stop(); }
});

test('link bridge: the system updater\'s objects are off limits, by path and by id', async () => {
  const t = await setup();
  try {
    const s = await t.open();
    const before = () => t.unit.log.length;
    const pathReads = COMMON_READS.ObjectService.filter((m) => m !== 'GetID' && m !== 'GetMultipleDigests' && m !== 'GetModulatedValuesAndSources');
    const denied = [...UPDATE_OBJECTS, '|System Preferences|Debug Settings|Log Level', '|system preferences|trigger software update', '|SYSTEM PREFERENCES|DEBUG SETTINGS|Anything|Below'];
    let n = before();
    for (const path of denied) {
      for (const method of pathReads) {
        const r = await t.call(s.session, 'ObjectService', method, { object_path: { path } });
        assert.deepEqual([r.status, r.body.reason], [403, 'denied-path'], `${method} ${path}`);
      }
      assert.equal((await t.call(s.session, 'ObjectService', 'GetID', { object_path: path })).body.reason, 'denied-path', 'GetID ' + path);
      assert.equal((await t.call(s.session, 'ObjectService', 'GetMultipleDigests', { object_path: [{ path: '|Operator6' }, { path }] })).body.reason, 'denied-path');
      assert.equal((await t.call(s.session, 'ObjectService', 'GetModulatedValuesAndSources', { mod_source_specifier: [{ reference_path: { path }, mod_source: 1 }] })).body.reason, 'denied-path');
    }
    assert.equal(before(), n, 'a denied path is refused before anything is sent');

    // by id: the unit is asked for the object's path (GetFullPath), then the call is refused
    for (const id of [32, 33, 34, 35, 36, '33']) {
      n = before();
      const r = await t.call(s.session, 'ObjectService', 'GetValue', { object_path: { id } });
      assert.deepEqual([r.status, r.body.reason], [403, 'denied-path'], 'id ' + id);
      assert.deepEqual(names(t.unit).slice(n), ['ObjectService.GetFullPath'], 'only the path lookup reached the unit');
    }
    n = before();
    assert.equal((await t.call(s.session, 'ObjectService', 'GetMultipleDigests', { object_path: [{ id: 52 }, { id: 33 }] })).body.reason, 'denied-path');
    assert.equal((await t.call(s.session, 'ParameterDescriptorService', 'IsAssociatedLeafObject', { value_descriptor_id: 8, object_id: 33 })).body.reason, 'denied-path');
    assert.ok(names(t.unit).slice(n).every((x) => x === 'ObjectService.GetFullPath'));
    // an id the unit does not know cannot be checked: not sent
    n = before();
    const unknown = await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { id: 999 } });
    assert.deepEqual([unknown.status, unknown.body.reason], [403, 'no-object']);
    assert.deepEqual(names(t.unit).slice(n), ['ObjectService.GetFullPath']);

    // a deep read of a parent would return them as well
    n = before();
    for (const object_path of [{ path: '|' }, { path: '|System Preferences' }, { path: '|system preferences' }]) {
      for (const method of ['GetDeepDigest', 'DebugString', 'CollectModulationTargets']) {
        assert.equal((await t.call(s.session, 'ObjectService', method, { object_path })).body.reason, 'denied-path', `${method} ${object_path.path}`);
      }
    }
    assert.equal((await t.call(s.session, 'ObjectService', 'WriteToBuffer', { object_path: { path: '|' } })).body.reason, 'denied-path');
    assert.equal(before(), n);
    for (const id of [1, 30]) assert.equal((await t.call(s.session, 'ObjectService', 'GetDeepDigest', { object_path: { id } })).body.reason, 'denied-path', 'deep by id ' + id);

    // what stays allowed next to them
    const buffer = await t.call(s.session, 'ObjectService', 'WriteToBuffer', { object_path: { path: '|System Preferences' } });
    assert.equal(buffer.status, 200, 'the librarian\'s "Receive Global Settings" reads this block');
    assert.equal(Buffer.from(buffer.body.response.buffer, 'base64').toString(), 'buffer of |System Preferences');
    assert.equal((await t.call(s.session, 'ObjectService', 'WriteToBuffer', { object_path: { id: 30 } })).status, 200);
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { path: '|System Preferences' } })).status, 200);
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { path: '|System Preferences|Master Tune' } })).status, 200);
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { id: 31 } })).body.response.name, 'Master Tune');
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDeepDigest', { object_path: { path: '|Operator6' } })).body.response.digest.length, 3);
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDeepDigest', { object_path: { path: '|Current Performance|Object' } })).status, 200);

    // paths must be plain
    n = before();
    for (const path of ['Operator6', '|Operator6|', '||Operator6', '| Operator6', '|Operator6 |Set List', '|Operator6\n', '|Oper\u0000ator6', '', 7, '|' + 'x'.repeat(600)]) {
      assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { path } })).status, 400, JSON.stringify(path));
    }
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { id: 52, path: '|Operator6' } })).status, 400, 'id and path');
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: {} })).status, 400, 'neither');
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', {})).status, 400, 'no object_path');
    assert.equal((await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { id: -1 } })).status, 400);
    assert.equal(before(), n);
  } finally { await t.stop(); }
});

test('link bridge: file reads stay in the product\'s folders; sizes are capped', async () => {
  const t = await setup();
  try {
    const s = await t.open();
    const file = ROOT + '/Internal/Operator6.settings';
    const read = await t.call(s.session, 'FileSystemService', 'ReadFile', { file_path: file, file_offset_bytes: 0, read_bytes: 1422 });
    assert.equal(read.status, 200);
    assert.equal(Buffer.from(read.body.response.buffer, 'base64').length, 1422);
    assert.equal((await t.call(s.session, 'FileSystemService', 'GetFileSize', { file_path: file })).body.response.used_bytes, '1422');
    assert.equal((await t.call(s.session, 'FileSystemService', 'GetFileList', { folder_path: ROOT, recurse_directories: true })).status, 200);
    assert.equal((await t.call(s.session, 'FileSystemService', 'GetRootPath', {})).body.response.root_path, ROOT);
    assert.equal((await t.call(s.session, 'FileSystemService', 'ReadFile', { file_path: file, file_offset_bytes: '65536', read_bytes: 65536 })).status, 200, '64 KB a call');

    const n = t.unit.log.length;
    for (const p of ['/etc/passwd', '/proc/self/mem', '/dev/watchdog', '/Korg/Operator6', ROOT + 'X/a', '/Korg/Operator6/FileSystem2', '/']) {
      for (const [method, field] of [['ReadFile', 'file_path'], ['GetFileSize', 'file_path'], ['GetFileList', 'folder_path'], ['GetFolderSize', 'folder_path']]) {
        const r = await t.call(s.session, 'FileSystemService', method, { [field]: p, ...(method === 'ReadFile' ? { read_bytes: 16 } : {}) });
        assert.ok(r.status === 403 || r.status === 400, `${method} ${p}`);
      }
    }
    assert.equal((await t.call(s.session, 'FileSystemService', 'ReadFile', { file_path: '/etc/passwd', read_bytes: 16 })).body.reason, 'file-path');
    for (const p of [ROOT + '/../../etc/passwd', ROOT + '/Internal/../../x', ROOT + '//Internal', ROOT + '/Internal/', ROOT + '/./x', 'Internal/x', ROOT + '\\x', ROOT + '/a\nb', '', undefined]) {
      assert.equal((await t.call(s.session, 'FileSystemService', 'GetFileSize', { file_path: p })).status, 400, JSON.stringify(p));
    }
    for (const read_bytes of [65537, 0, '4294967296', undefined]) {
      assert.equal((await t.call(s.session, 'FileSystemService', 'ReadFile', { file_path: file, read_bytes })).status, 400, 'read_bytes ' + read_bytes);
    }
    const uuid = slotUuid(1).toString('base64');
    for (const [service, method, request] of [
      ['SoundLibraryService', 'ExportToBuffer', { row_id: [501, 502, 503] }],
      ['SoundLibraryService', 'GetRowIdsForUuids', { uuid: Array(1025).fill(uuid) }],
      ['SoundLibraryService', 'ReadMultipleRecords', { row_id: [0, 5000] }],
      ['SoundLibraryService', 'ReadMultipleRecords', { row_id: [0, '9223372036854775807'] }],
      ['SoundLibraryService', 'ReadMultipleRecords', { row_id: [501, 1001, 2000] }],
      ['SoundLibraryService', 'ReadMultipleRecords', { row_id: [-5, 10] }],
      ['SoundLibraryService', 'GetStorageSize', { row_id: [1, 4098] }],
      ['SoundLibraryService', 'GetExampleRecord', { id_range: [1, 4098] }],
      ['SoundLibraryService', 'ReadRecords', { view_id: 1, offset: 0, limit: 100000 }],
      ['SoundLibraryService', 'ReadRecords', { view_id: 1 }],
      ['ObjectService', 'GetMultipleDigests', { object_path: Array(513).fill({ path: '|Operator6' }) }],
      ['ParameterDescriptorService', 'GetMultipleDigests', { value_descriptor_id: Array(513).fill(1) }],
    ]) assert.equal((await t.call(s.session, service, method, request)).status, 400, `${service}.${method} ${JSON.stringify(request).slice(0, 60)}`);
    assert.equal(t.unit.log.length, n, 'none of these reached the unit');

    assert.equal((await t.call(s.session, 'SoundLibraryService', 'ExportToBuffer', { row_id: [501, 502] })).body.response.buffer.length, 2);
    assert.equal((await t.call(s.session, 'SoundLibraryService', 'ReadMultipleRecords', { row_id: [501, 1001] })).body.response.record.length, 500);
    assert.equal((await t.call(s.session, 'SoundLibraryService', 'GetRowIdsForUuids', { uuid: Array(500).fill(uuid) })).body.response.row_id.length, 500);
  } finally { await t.stop(); }
});

test('link bridge: a call as JSON, and the answers that are not data', async () => {
  const t = await setup();
  try {
    const s = await t.open();
    const d = (await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { path: '|Current Performance|Object|Opsix|Filter Cutoff' } })).body;
    assert.deepEqual(d, { ok: true, response: { object_id: '14', name: 'Filter Cutoff', value: { int_value: 13800 }, value_descriptor_id: '5', enabled: true,
      full_path: '|Current Performance|Object|Opsix|Filter Cutoff', value_as_text: '(23679.64 Hz)  +138.00' } }, '64-bit numbers are strings');
    const sel = (await t.call(s.session, 'ObjectService', 'GetValue', { object_path: { id: '11' } })).body.response;
    assert.deepEqual(sel, { value: { int_64_value: '645' } });
    assert.deepEqual(t.unit.log.at(-1).request, { object_path: { id: 11 } }, 'an id given as text arrives as a number');

    // bytes are base64 both ways
    const rows = (await t.call(s.session, 'SoundLibraryService', 'GetRowIdsForUuids', { uuid: [slotUuid(1), slotUuid(500), Buffer.alloc(16)].map((b) => b.toString('base64')) })).body.response;
    assert.deepEqual(rows, { row_id: ['501', '1000', '0'] });
    assert.ok(t.unit.log.at(-1).request.uuid[1].equals(slotUuid(500)));
    const exp = (await t.call(s.session, 'SoundLibraryService', 'ExportToBuffer', { row_id: ['507'], exclude_rating: false })).body.response;
    assert.ok(Buffer.from(exp.buffer[0], 'base64').equals(storedProgram(7)));
    // enums by name; a result other than OK is an ordinary reply
    const io = (await t.call(s.session, 'SoundLibraryService', 'ExportToBuffer', { row_id: [0] })).body;
    assert.deepEqual([io.ok, io.response.result], [true, 'RESULT_FILE_IO_ERROR']);
    const none = await t.call(s.session, 'ObjectService', 'GetDigest', { object_path: { path: '|No|Such|Object' } });
    assert.deepEqual([none.status, none.body.ok, none.body.response.result], [200, true, 'RESULT_NO_OBJECT']);
    const text = (await t.call(s.session, 'ParameterDescriptorService', 'ConvertValueToText', { value_descriptor_id: 5, value: { int_value: -400 } })).body.response;
    assert.equal(text.text, 'text of -400 (5)');

    // not implemented by the unit; another rpcz error
    assert.deepEqual((await t.call(s.session, 'ObjectService', 'HasValue', { object_path: { path: '|Operator6' } })).body, { ok: false, error: 'not-implemented', text: 'Method HasValue() not implemented.' });
    t.unit.on('UndoService.GetStatus', () => ({ $rpcz: { status: 'APPLICATION_ERROR', application_error: -4, error: 'invalid message' } }));
    const rpcz = await t.call(s.session, 'UndoService', 'GetStatus', { undo_manager_id: 1 });
    assert.deepEqual([rpcz.status, rpcz.body], [200, { ok: false, error: 'rpcz', status: 'APPLICATION_ERROR', application_error: -4, text: 'invalid message' }]);

    // requests the message does not hold
    const n = t.unit.log.length;
    for (const [service, method, request] of [
      ['ObjectService', 'GetDigest', { object_path: { path: '|Operator6' }, extra: 1 }],
      ['ObjectService', 'GetDigest', { object_path: '|Operator6' }],
      ['ObjectService', 'GetDigest', []],
      ['ObjectService', 'GetChildObject', { object_path: { path: '|Operator6' }, child_index: 1.5 }],
      ['ObjectService', 'GetChildObject', { object_path: { path: '|Operator6' }, child_index: 4294967296 }],
      ['SoundLibraryService', 'GetRowIdsForUuids', { uuid: ['not base64!'] }],
      ['SoundLibraryService', 'GetRowIdsForUuids', { uuid: 'S29yZw==' }],
      ['SoundLibraryService', 'GetUniqueStringValues', { column: 'COLUMN_NOPE' }],
      ['SoundLibraryService', 'ExportToBuffer', { row_id: ['12x'] }],
      ['SoundLibraryService', 'ExportToBuffer', { row_id: [501], exclude_rating: 'no' }],
      ['ParameterDescriptorService', 'ConvertValueToText', { value_descriptor_id: 5, value: { int_value: 1, float_value: 2 } }],
      ['ParameterDescriptorService', 'ConvertValueToText', { value_descriptor_id: 5, value: { float_value: 'x' } }],
    ]) assert.equal((await t.call(s.session, service, method, request)).body.error, 'bad-request', JSON.stringify(request));
    assert.equal((await t.ask('/link/korg/call', { session: s.session, service: 'ClientService', method: 'Ping', request: {}, timeout: 5 })).status, 400, 'a deadline out of range');
    assert.equal(t.unit.log.length, n);
    assert.equal((await t.call(s.session, 'SoundLibraryService', 'GetUniqueStringValues', { column: 'COLUMN_AUTHOR', data_type: 5 })).body.error, 'not-implemented', 'an enum by name or number passes');

    // no reply before the deadline; a late reply is dropped and the next call gets its own
    t.unit.on('ClientService.Ping', async () => { await sleep(120); return {}; });
    const late = await t.call(s.session, 'ClientService', 'Ping', {}, 50);
    assert.deepEqual([late.status, late.body], [504, { ok: false, error: 'timeout', ms: 50 }]);
    const next = await t.call(s.session, 'ObjectService', 'GetName', { object_path: { path: '|Operator6' } });
    assert.deepEqual(next.body, { ok: true, response: { name: 'Operator6' } });
    await sleep(120);
    assert.deepEqual((await t.call(s.session, 'ObjectService', 'GetName', { object_path: { path: '|Meters' } })).body.response, { name: 'Meters' });
    t.unit.on('ClientService.Ping', () => SILENT);
    assert.equal((await t.call(s.session, 'ClientService', 'Ping', {}, 60)).status, 504);

    // sessions
    const lost = await t.call('0'.repeat(32), 'ClientService', 'Ping', {});
    assert.deepEqual([lost.status, lost.body.error], [502, 'link-lost']);
    assert.equal((await t.ask('/link/korg/call', { service: 'ClientService', method: 'Ping' })).status, 502);
    assert.deepEqual((await t.ask('/link/korg/close', { session: s.session })).body, { ok: true });
    assert.equal((await t.call(s.session, 'ClientService', 'Ping', {})).status, 502, 'a closed session');
    assert.deepEqual((await t.ask('/link/korg/close', { session: s.session })).body, { ok: true }, 'closing twice is fine');
    await until(() => t.unit.sockets.size === 0, 2000, 'the connections to close');
  } finally { await t.stop(); }

  // the librarian's deadlines
  assert.equal(deadlineOf('ObjectService', 'GetDigest'), 1000);
  assert.equal(deadlineOf('SoundLibraryService', 'ExportToBuffer'), 4000);
  assert.equal(deadlineOf('FileSystemService', 'ReadFile'), 15000);
  assert.equal(deadlineOf('ObjectService', 'GetDeepDigest'), 15000);
  assert.equal(deadlineOf('ClientService', 'Ping'), 2000);
  assert.equal(deadlineOf('ObjectService', 'GetDigest', 2500), 2500);
  for (const bad of [0, 49, 60001, 1.5, '1000', NaN]) assert.throws(() => deadlineOf('ObjectService', 'GetDigest', bad), BadRequest);
  assert.deepEqual([TIMING.silentMs, TIMING.lostMs, TIMING.pingMs, TIMING.idleMs], [5000, 20000, 2000, 60000]);
});

test('link bridge: discovery (mDNS on the adapters, then the resolver, then a typed address; no scanning)', async () => {
  // mDNS answers
  let t = await setup();
  try {
    const r = await t.ask('/link/korg/find');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.adapters, [ADAPTER]);
    assert.equal(r.body.units.length, 1);
    const u = r.body.units[0];
    assert.deepEqual([u.name, u.host, u.address, u.source, u.profile, u.device, u.checked, u.reads], ['Korg opsix 1', 'Korgopsix1.local', A, 'mdns', 'opsix', 'korg-opsix', true, 'all']);
    assert.equal(u.identity.product_name_code, 'x18101');
    assert.deepEqual(u.adapter, ADAPTER);
    assert.deepEqual(t.asked, { mdns: 1, resolver: 0 }, 'the resolver is asked only when mDNS found nothing');
    assert.deepEqual(t.dials, [{ host: A, port: 50000, localAddress: ADAPTER.address }], 'one connection to the one candidate');
    assert.deepEqual(names(t.unit), ['ClientService.IdentifyServer']);
    await until(() => t.unit.sockets.size === 0, 2000, 'the probe to close');
    assert.equal(t.korg.state().sessions, 0);
    // an older firmware is listed, marked as not checked
    t.unit.identity.product_version = '2.0.1';
    assert.equal((await t.ask('/link/korg/find')).body.units[0].checked, false);
  } finally { await t.stop(); }

  // no mDNS answer: the resolver's names; only link-local addresses are tried
  t = await setup({ mdns: async () => [], resolver: async () => [{ name: 'Korg opsix 1', host: 'Korgopsix1.local', address: A }, { name: 'Korg opsix 2', host: 'Korgopsix2.local', address: '192.168.1.5' }] });
  try {
    const r = (await t.ask('/link/korg/find')).body;
    assert.deepEqual(t.asked, { mdns: 1, resolver: 1 });
    assert.deepEqual(r.units.map((u) => [u.address, u.source]), [[A, 'resolver']]);
    assert.deepEqual(r.rejected, [{ name: 'Korg opsix 2', host: 'Korgopsix2.local', address: '192.168.1.5', source: 'resolver', why: 'not a link-local address' }]);
    assert.ok(t.dials.every((d) => d.host === A), 'the other address was never connected');
  } finally { await t.stop(); }

  // nothing found; then a typed address
  t = await setup({ mdns: async () => [], resolver: async () => [] });
  try {
    const none = (await t.ask('/link/korg/find')).body;
    assert.deepEqual([none.ok, none.units, none.why], [true, [], 'no-unit']);
    assert.equal(t.dials.length, 0, 'no address is tried that nobody named: no scanning');
    const typed = (await t.ask(`/link/korg/find?address=${A}`)).body;
    assert.deepEqual(typed.units.map((u) => [u.address, u.source, u.profile]), [[A, 'typed', 'opsix']]);
    assert.deepEqual(t.asked, { mdns: 1, resolver: 1 }, 'a typed address skips discovery');
    const wrong = (await t.ask(`/link/korg/find?address=${B}`)).body;
    assert.deepEqual([wrong.units, wrong.rejected.map((x) => [x.address, x.why]), wrong.why], [[], [[B, 'no-answer']], 'no-unit']);
    assert.deepEqual([...new Set(t.dials.map((d) => d.host))], [A, B]);
    assert.ok(t.dials.every((d) => d.port === 50000 && d.localAddress === ADAPTER.address));
  } finally { await t.stop(); }

  // no USB network adapter: nothing is asked at all
  t = await setup({ adapters: [] });
  try {
    const r = (await t.ask('/link/korg/find')).body;
    assert.deepEqual([r.ok, r.adapters, r.units, r.why], [true, [], [], 'no-adapter']);
    assert.deepEqual(t.asked, { mdns: 0, resolver: 0 });
    assert.equal((await t.ask(`/link/korg/find?address=${A}`)).body.why, 'no-adapter');
    assert.equal(t.dials.length, 0);
  } finally { await t.stop(); }

  // an adapter list that holds other addresses: only the link-local ones count
  t = await setup({ adapters: [{ name: 'LAN', address: '192.168.1.10' }, ADAPTER, { name: 'Loopback', address: '127.0.0.1' }] });
  try { assert.deepEqual((await t.ask('/link/korg/find')).body.adapters, [ADAPTER]); } finally { await t.stop(); }

  // something that answers mDNS but is not a Korg instrument; two instruments, one without a profile
  t = await setup({ units: { [A]: new FakeUnit({ identity: { api_version: 2 } }) } });
  try {
    const r = (await t.ask('/link/korg/find')).body;
    assert.deepEqual([r.units, r.rejected.map((x) => x.why)], [[], ['not-korg']]);
  } finally { await t.stop(); }
  t = await setup({ units: { [A]: new FakeUnit(), [B]: otherProduct() } });
  try {
    const r = (await t.ask('/link/korg/find')).body;
    assert.deepEqual(r.units.map((u) => [u.address, u.identity.product_name, u.profile, u.device, u.reads, u.checked]),
      [[A, 'opsix', 'opsix', 'korg-opsix', 'all', true], [B, 'another', null, null, 'identify-only', false]]);
    assert.deepEqual(names(t.units[B]), ['ClientService.IdentifyServer']);
  } finally { await t.stop(); }
});

test('link bridge: two units at once; a product without a profile gets IdentifyServer and Ping only', async () => {
  const t = await setup({ units: { [A]: new FakeUnit(), [B]: otherProduct() } });
  try {
    const a = await t.open(A);
    const b = await t.open(B);
    assert.deepEqual([a.profile, b.profile, b.device, b.reads, b.checked], ['opsix', null, null, 'identify-only', false]);
    assert.equal(b.identity.product_name, 'another');
    assert.deepEqual(t.korg.state().units.map((u) => [u.key, u.state, u.sessions]), [[`x18101:0fake001@${A}`, 'open', 1], [`x00000:0fake002@${B}`, 'open', 1]]);

    // each session reaches its own unit
    assert.equal((await t.call(a.session, 'ObjectService', 'GetName', { object_path: { path: '|Operator6' } })).body.response.name, 'Operator6');
    assert.equal((await t.call(b.session, 'ClientService', 'IdentifyServer', {})).body.response.product_name, 'another');
    assert.equal((await t.call(a.session, 'ClientService', 'IdentifyServer', {})).body.response.product_name, 'opsix');
    assert.deepEqual((await t.call(b.session, 'ClientService', 'Ping', {})).body, { ok: true, response: {} });

    // the unknown product: nothing else, whatever is asked
    let refused = 0;
    for (const [service, v] of Object.entries(API.SERVICES)) {
      for (const [method] of v.methods) {
        if (service === 'ClientService' && (method === 'IdentifyServer' || method === 'Ping')) continue;
        const r = await t.call(b.session, service, method, { object_path: { path: '|Operator6' } });
        assert.equal(r.status, 403, `${service}.${method}`);
        assert.equal(r.body.reason, (NEVER[service] || []).includes(method) ? 'never' : 'no-profile', `${service}.${method}`);
        refused++;
      }
    }
    assert.equal(refused, 147);
    assert.deepEqual([...new Set(names(t.units[B]))].sort(), ['ClientService.IdentifyServer', 'ClientService.Ping']);
    assert.throws(() => guard(null, 'ObjectService', 'GetDigest', { object_path: { path: '|Operator6' } }), (e) => e instanceof Refused && e.reason === 'no-profile');
    assert.throws(() => guard(null, 'ProductService', 'GetEffectType', {}), Refused);
    assert.ok(guard(null, 'ClientService', 'Ping', {}));

    // its notifications: the heartbeat only
    const eb = await t.events(b.session, '&pings=1');
    await eb.next((l) => l.bridge === 'hello' && l.profile === null);
    t.units[B].publish({ object_id: 14, object_value_changed: { value: { int_value: 1 }, value_as_text: '1' } });
    t.units[B].publish({ object_id: 1, server_ping: {} });
    assert.deepEqual(await eb.next((l) => !l.bridge), { object_id: '1', server_ping: {} }, 'only the ping came through');
    eb.cancel();

    // the same unit opened again shares its connections; calls go out one at a time
    const a2 = await t.open(A);
    assert.notEqual(a2.session, a.session);
    assert.deepEqual(t.korg.state().units.find((u) => u.key.endsWith(A)).sessions, 2);
    assert.deepEqual(t.units[A].connections, { calls: 1, events: 1 }, 'one pair of connections per unit');
    let running = 0, most = 0;
    t.units[A].on('ObjectService.GetName', async (q) => { most = Math.max(most, ++running); await sleep(15); running--; return { name: q.object_path.path }; });
    const both = await Promise.all([a, a2, a, a2].map((s, i) => t.call(s.session, 'ObjectService', 'GetName', { object_path: { path: '|Call ' + i } })));
    assert.deepEqual(both.map((r) => r.body.response.name), ['|Call 0', '|Call 1', '|Call 2', '|Call 3']);
    assert.equal(most, 1, 'the unit never had two calls open');
    assert.deepEqual(t.units[A].sent('ObjectService.GetName').slice(-4).map((c) => c.request.object_path.path), ['|Call 0', '|Call 1', '|Call 2', '|Call 3'], 'in the order asked');

    // closing one session leaves the other, and the other unit
    await t.ask('/link/korg/close', { session: a.session });
    assert.equal((await t.call(a.session, 'ClientService', 'Ping', {})).status, 502);
    assert.equal((await t.call(a2.session, 'ClientService', 'Ping', {})).status, 200);
    assert.equal((await t.call(b.session, 'ClientService', 'Ping', {})).status, 200);
    await t.ask('/link/korg/close', { session: a2.session });
    await until(() => t.units[A].sockets.size === 0, 2000, 'the opsix connections to close');
    assert.equal(t.units[B].sockets.size, 2, 'the other unit stays connected');
    assert.equal((await t.call(b.session, 'ClientService', 'Ping', {})).status, 200);
    assert.deepEqual(t.korg.state().units.map((u) => u.key), [`x00000:0fake002@${B}`]);
  } finally { await t.stop(); }
});

test('link bridge: keep-alive, a lost link and the way back', async () => {
  const timing = { tickMs: 10, silentMs: 60, lostMs: 400, pingMs: 80, retryMs: 0, idleMs: 60000, aliveMs: 60000 };
  // the unit's pings keep the link alive: the bridge sends none of its own
  let t = await setup({ units: { [A]: new FakeUnit({ pingEvery: 15 }) }, timing });
  try {
    const s = await t.open();
    await sleep(250);
    assert.equal(t.unit.sent('ClientService.Ping').length, 0);
    assert.equal(t.korg.state().units[0].state, 'open');

    // the unit goes silent: a ping after the silent time, again and again; lost after the long time
    const ev = await t.events(s.session);
    await ev.next((l) => l.bridge === 'hello' && l.state === 'open');
    t.unit.pings(false);
    await until(() => t.unit.sent('ClientService.Ping').length >= 3, 2000, 'the bridge to ping');
    assert.equal(t.korg.state().units[0].state, 'open', 'answered pings alone do not end the session before the long time');
    const lost = await ev.next((l) => l.bridge === 'link-lost');
    assert.match(lost.why, /no notification/);
    await until(() => t.unit.sockets.size === 0, 2000, 'both connections to close');
    const pings = t.unit.sent('ClientService.Ping').length;
    await sleep(100);
    assert.equal(t.unit.sent('ClientService.Ping').length, pings, 'nothing is sent while the link is lost');

    // the next request opens the link again: handshake, IdentifyServer, the same unit
    t.unit.pings(true);
    const n = t.unit.log.length;
    const back = await t.call(s.session, 'ObjectService', 'GetName', { object_path: { path: '|Operator6' } });
    assert.deepEqual(back.body, { ok: true, response: { name: 'Operator6' } });
    assert.deepEqual(names(t.unit).slice(n, n + 2), ['ClientService.IdentifyServer', 'ObjectService.GetName']);
    await ev.next((l) => l.bridge === 'link-back');

    // the cable is pulled
    t.unit.down = true;
    t.unit.drop();
    assert.match((await ev.next((l) => l.bridge === 'link-lost')).why, /closed/);
    const gone = await t.call(s.session, 'ClientService', 'Ping', {});
    assert.deepEqual([gone.status, gone.body.error], [502, 'link-lost']);
    t.unit.down = false;
    assert.equal((await t.call(s.session, 'ClientService', 'Ping', {})).status, 200, 'and back when it is there again');
    await ev.next((l) => l.bridge === 'link-back');

    // the unit says it is stopping
    t.unit.publish({ object_id: 1, server_quitting: {} });
    assert.deepEqual(await ev.next((l) => l.server_quitting), { object_id: '1', server_quitting: {} });
    assert.match((await ev.next((l) => l.bridge === 'link-lost')).why, /stopping/);

    // another unit answers at the address now: the session ends
    t.unit.identity.unique_system_id = '0fake999\n';
    const other = await t.call(s.session, 'ClientService', 'Ping', {});
    assert.deepEqual([other.status, other.body.error], [502, 'link-lost']);
    assert.match((await ev.next((l) => l.bridge === 'closed')).why, /another unit/);
    await until(() => ev.ended, 2000, 'the events stream to end');
    assert.equal((await t.call(s.session, 'ClientService', 'Ping', {})).body.why, 'no such session');
    assert.equal(t.korg.state().sessions, 0);
  } finally { await t.stop(); }

  // a ping that gets no answer: lost
  t = await setup({ timing });
  try {
    const s = await t.open();
    const ev = await t.events(s.session);
    t.unit.on('ClientService.Ping', () => SILENT);
    assert.match((await ev.next((l) => l.bridge === 'link-lost')).why, /ping/);
    assert.equal(t.unit.sent('ClientService.Ping').length, 1);
    ev.cancel();
  } finally { await t.stop(); }
});

test('link bridge: the events stream', async () => {
  const t = await setup({ units: { [A]: new FakeUnit({ pingEvery: 10 }) }, timing: { tickMs: 10, aliveMs: 50, idleMs: 150 } });
  try {
    const s = await t.open();
    const ev = await t.events(s.session);
    assert.deepEqual(await ev.next(), { bridge: 'hello', state: 'open', profile: 'opsix' });
    // the ids of the meters are read once, so that their notifications can be left out
    await until(() => t.unit.sent('ObjectService.GetDeepDigest').length === 1, 2000, 'the meters to be read');
    assert.deepEqual(t.unit.sent('ObjectService.GetDeepDigest')[0].request, { object_path: { path: '|Meters' } });
    await sleep(30);

    t.unit.publish({ object_id: 22, object_value_changed: { value: { int_value: 1 }, value_as_text: 'On' } });      // a meter: left out
    t.unit.publish({ object_id: 14, object_value_changed: { value: { int_value: 12000 }, value_as_text: '+120.00' } });
    assert.deepEqual(await ev.next((l) => !l.bridge), { object_id: '14', object_value_changed: { value: { int_value: 12000 }, value_as_text: '+120.00' } });
    t.unit.publish({ object_id: 12, object_child_changed: { child_index: 0, new_child_object_id: 4000000000000, old_child_object_id: 13 } });
    assert.deepEqual(await ev.next((l) => !l.bridge), { object_id: '12', object_child_changed: { child_index: 0, new_child_object_id: '4000000000000', old_child_object_id: '13' } });
    t.unit.publish({ object_id: 1, sound_library_sound_changed: { id_range: [501, 502] } });
    assert.deepEqual(await ev.next((l) => !l.bridge), { object_id: '1', sound_library_sound_changed: { id_range: ['501', '502'] } });
    assert.ok(!ev.got.some((l) => l.server_ping), 'the once-a-second pings are left out');
    assert.ok(!ev.got.some((l) => l.object_id === '22'));
    // a quiet stream still gets a line now and then
    await ev.next((l) => l.bridge === 'alive' && l.state === 'open');

    // asked for: pings and meters
    const all = await t.events(s.session, '&pings=1&meters=1');
    await all.next((l) => l.server_ping);
    t.unit.publish({ object_id: 22, object_value_changed: { value: { int_value: 0 }, value_as_text: 'Off' } });
    assert.equal((await all.next((l) => l.object_id === '22')).object_value_changed.value_as_text, 'Off');
    assert.equal(t.unit.sent('ObjectService.GetDeepDigest').length, 1);
    assert.equal(t.unit.connections.events, 1, 'two readers, one notification connection');

    // a session with a reader is not closed for being idle; without one it is
    await sleep(300);
    assert.equal(t.korg.state().sessions, 1);
    all.cancel();
    ev.cancel();
    await until(() => t.korg.state().sessions === 0, 2000, 'the idle session to close');
    assert.equal((await t.call(s.session, 'ClientService', 'Ping', {})).status, 502);
    await until(() => t.unit.sockets.size === 0, 2000, 'the connections to close');

    // closing a session ends its streams
    const s2 = await t.open();
    const ev2 = await t.events(s2.session);
    await ev2.next((l) => l.bridge === 'hello');
    await t.ask('/link/korg/close', { session: s2.session });
    assert.deepEqual(await ev2.next((l) => l.bridge === 'closed'), { bridge: 'closed', why: 'closed by the page' });
    await until(() => ev2.ended, 2000, 'the stream to end');
    const none = await t.raw('/link/korg/events?session=nope');
    assert.equal(none.status, 502);
  } finally { await t.stop(); }
});

test('link bridge: behind a node:http server (serve.js)', async () => {
  const unit = await new FakeUnit({ pingEvery: 10 }).start();
  const dial = ({ port }) => net.connect({ host: '127.0.0.1', port: port === 50000 ? unit.callPort : unit.eventPort });
  let bridge = null;
  const server = http.createServer(async (req, res) => { if (await bridge.node(req, res)) return; res.writeHead(200, { 'content-type': 'text/plain' }).end('a file'); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  bridge = createLinkBridge({ origins: [base, `http://localhost:${port}`], links: [createKorgBridge({ dial, interfaces: () => [ADAPTER], mdns: async () => [{ name: 'Korg opsix 1', address: A }], resolver: async () => [], timing: { mdnsMs: 5, tickMs: 10, idleMs: 150 } })] });
  const h = { 'X-MIDIMaster': '1' };
  const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    assert.equal(await (await fetch(base + '/index.html')).text(), 'a file', 'other requests go to the file server');
    assert.equal(await (await fetch(base + '/linker')).text(), 'a file');
    const status = await fetch(base + '/link/status', { headers: h });
    assert.deepEqual([status.status, (await status.json()).devices], [200, ['korg']]);
    assert.equal(status.headers.get('access-control-allow-origin'), null);
    assert.equal(status.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(base + '/link/status')).status, 403, 'no header');
    assert.equal((await fetch(base + '/link/status', { headers: { ...h, Origin: 'http://evil.example' } })).status, 403);
    assert.equal((await fetch(base + '/link/status', { method: 'OPTIONS', headers: { Origin: 'http://evil.example', 'Access-Control-Request-Method': 'POST' } })).status, 403);
    // a request addressed to another name that reaches this server (DNS rebinding)
    const rebound = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/link/status', headers: { ...h, Host: `evil.example:${port}` } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
    });
    assert.equal(rebound, 403);

    const found = await (await fetch(base + '/link/korg/find', { headers: h })).json();
    assert.equal(found.units[0].address, A);
    const s = await (await post('/link/korg/open', { address: A })).json();
    assert.equal(s.profile, 'opsix');
    const d = await (await post('/link/korg/call', { session: s.session, service: 'ObjectService', method: 'GetDigest', request: { object_path: { path: '|Operator6|Display Brightness' } } })).json();
    assert.equal(d.response.value_as_text, '7');
    const refused = await post('/link/korg/call', { session: s.session, service: 'ObjectService', method: 'SetValue', request: {} });
    assert.equal(refused.status, 403);
    assert.equal((await post('/link/korg/call', { session: s.session }, { 'Content-Type': 'text/plain' })).status, 403);
    const big = await post('/link/korg/call', { session: s.session, pad: 'x'.repeat(MAX_BODY) });
    assert.equal(big.status, 400);

    // the events stream over HTTP, and the page going away
    const ctl = new AbortController();
    const ev = lines(await fetch(`${base}/link/korg/events?session=${s.session}`, { headers: h, signal: ctl.signal }));
    await ev.next((l) => l.bridge === 'hello');
    unit.publish({ object_id: 14, object_value_changed: { value: { int_value: 3 }, value_as_text: '3' } });
    assert.equal((await ev.next((l) => l.object_value_changed)).object_value_changed.value_as_text, '3');
    await sleep(250);
    assert.equal((await post('/link/korg/call', { session: s.session, service: 'ClientService', method: 'Ping', request: {} })).status, 200, 'a session with a reader stays');
    ctl.abort();
    await until(async () => (await post('/link/korg/call', { session: s.session, service: 'ClientService', method: 'Ping', request: {} })).status === 502 || (await sleep(200), false), 4000,
      'the session to close once its reader is gone');
  } finally {
    bridge.close();
    await new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
    await unit.stop();
  }
});

test('korg link client: reads through the bridge (opsix)', async () => {
  const t = await setup({ units: { [A]: new FakeUnit({ pingEvery: 10 }), [B]: otherProduct() }, timing: { tickMs: 10 } });
  // the page's fetch, answered by the bridge; an aborted request breaks its stream, as in a browser
  const viaBridge = async (url, { signal, ...init } = {}) => {
    const res = (await t.bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('<html>Not found</html>', { status: 404 });
    if (!signal || !res.body) return res;
    const reader = res.body.getReader();
    const body = new ReadableStream({
      start(c) { signal.addEventListener('abort', () => { reader.cancel().catch(() => {}); try { c.error(new Error('aborted')); } catch { /* ended */ } }, { once: true }); },
      async pull(c) { try { const { done, value } = await reader.read(); if (done) c.close(); else c.enqueue(value); } catch (e) { try { c.error(e); } catch { /* ended */ } } },
      cancel: () => reader.cancel(),
    });
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const korg = createKorgLink({ fetch: viaBridge });
  try {
    assert.deepEqual(await korg.status(), { bridge: true, devices: ['korg'], korg: { products: [{ id: 'opsix', device: 'korg-opsix', name: 'opsix', codes: ['x18101'], checked: ['3.1.2'], writes: true, live: true },
      { id: 'modwave', device: 'korg-modwave', name: 'modwave', codes: ['x19110'], checked: ['2.1.8', '2.2.1'], writes: true, live: true },
      { id: 'wavestate', device: 'korg-wavestate', name: 'wavestate', codes: ['x18100'], checked: [], writes: false, live: false },
      { id: 'multipoly', device: 'korg-multipoly', name: 'multi/poly', codes: ['Mpx'], checked: [], writes: false, live: false }], writes: true } });
    const found = await korg.find();
    assert.deepEqual(found.units.map((u) => [u.address, u.profile]), [[A, 'opsix'], [B, null]]);
    const session = await korg.open(found.units[0].address, { adapter: found.units[0].adapter.address });
    assert.deepEqual([session.profile, session.device, session.unitId, session.identity.product_version, session.checked], ['opsix', 'korg-opsix', '0fake001', '3.1.2', true]);

    const opsix = opsixReads(session);
    const rows = await opsix.programRows();
    assert.deepEqual([rows.length, rows[0], rows[499]], [500, 501, 1000]);
    await opsix.programRows();
    assert.equal(t.unit.sent('SoundLibraryService.GetRowIdsForUuids').length, 1, 'the rows are kept');
    assert.equal(t.unit.sent('SoundLibraryService.GetRowIdsForUuids')[0].request.uuid.length, 500, 'one call for the 500 slot uuids, as the librarian');

    const list = await opsix.programList();
    assert.equal(list.length, 500);
    assert.deepEqual(list[0], { slot: 1, rowId: 501, name: 'Program 1', category: 'Bass', subCategory: '', author: 'Fake', writeProtected: false });
    assert.deepEqual([list[499].slot, list[499].name, list[499].category], [500, 'Program 500', 'Lead']);
    assert.deepEqual(t.unit.sent('SoundLibraryService.ReadMultipleRecords').map((c) => c.request.row_id), [[501, 1001]], 'one call, the rows as a range');

    const p = await opsix.readProgram(7);
    assert.deepEqual([p.slot, p.rowId], [7, 507]);
    assert.ok(Buffer.from(p.data).equals(storedProgram(7)), 'the stored container, byte for byte');
    const blocks = containerBlocks(p.data);
    assert.equal(blocks.length, 3);
    assert.equal(Buffer.from(blocks[1]).toString(), 'performance of program 7');
    assert.deepEqual(t.unit.sent('SoundLibraryService.ExportToBuffer').at(-1).request, { row_id: [507], exclude_rating: false }, 'one row a call, as the librarian');
    await assert.rejects(opsix.readProgram(501), (e) => e instanceof LinkError && e.code === 'bad-request');
    const progress = [];
    const three = await opsix.readPrograms({ slots: [1, 2, 500], onProgress: (a, b) => progress.push([a, b]) });
    assert.deepEqual([three.map((x) => x.slot), progress], [[1, 2, 500], [[1, 3], [2, 3], [3, 3]]]);

    assert.deepEqual(await opsix.current(), { rowId: 645, slot: 145, name: 'Program 145' });
    const edit = await opsix.readEditBuffer();
    assert.equal(Buffer.from(edit.perf).toString(), 'buffer of |Current Performance|Object');
    assert.deepEqual([edit.rowId, edit.slot, edit.name, edit.info], [645, 145, 'Program 145', { name: 'Program 145', author: 'Fake' }]);
    assert.ok(Buffer.from(edit.infoBytes).equals(Buffer.from(containerBlocks(storedProgram(145))[2])), 'the stored ObjectInfo of the program it was loaded from');
    assert.equal(Buffer.from(await opsix.readFavourites()).toString(), 'buffer of |Operator6|Set List');
    const global = await opsix.readGlobal();
    assert.deepEqual([Buffer.from(global.systemPreferences).toString(), Buffer.from(global.operator6).toString()], ['buffer of |System Preferences', 'buffer of |Operator6']);

    // values and their texts from the unit
    const cutoff = '|Current Performance|Object|Opsix|Filter Cutoff';
    assert.equal(await session.valueText(cutoff), '(23679.64 Hz)  +138.00');
    const d = await session.digest(cutoff);
    assert.equal((await session.digest(d.object_id)).full_path, cutoff, 'by id as well');
    assert.equal(await session.textOf(d.value_descriptor_id, { int_value: 0 }), 'text of 0 (5)');
    assert.equal((await session.descriptor(d.value_descriptor_id)).value_descriptor.unit_text, 'semitones');
    await session.descriptor(5);
    assert.equal(t.unit.sent('ParameterDescriptorService.GetDigest').length, 1, 'a descriptor is read once a session');
    assert.equal((await session.deepDigest('|Operator6')).length, 3);

    // errors
    await assert.rejects(session.call('ObjectService', 'SetValue', { object_path: { path: cutoff }, value: { int_value: 1 } }), (e) => e instanceof LinkError && e.code === 'refused' && e.reason === 'not-a-read');
    await assert.rejects(session.digest('|System Preferences|Trigger Software Update'), (e) => e.code === 'refused' && e.reason === 'denied-path');
    await assert.rejects(session.digest('|No|Such'), (e) => e.code === 'result' && e.result === 'RESULT_NO_OBJECT');
    assert.equal((await session.call('ObjectService', 'GetDigest', { object_path: { path: '|No|Such' } })).result, 'RESULT_NO_OBJECT', 'call() leaves the result to the page');
    await assert.rejects(session.call('ObjectService', 'HasValue', { object_path: { path: cutoff } }), (e) => e.code === 'not-implemented');
    await assert.rejects(session.call('ObjectService', 'GetDigest', { nope: 1 }), (e) => e.code === 'bad-request');
    t.unit.on('UndoService.GetStatus', () => SILENT);
    await assert.rejects(session.call('UndoService', 'GetStatus', { undo_manager_id: '1' }, { timeout: 60 }), (e) => e.code === 'timeout' && e.ms === 60);
    await assert.rejects(korg.open('10.0.0.1'), (e) => e.code === 'refused');
    await assert.rejects(korg.open('169.254.200.200'), (e) => e.code === 'no-answer');

    // the other product: a session, but no reads
    const other = await korg.open(B);
    assert.deepEqual([other.profile, other.reads, other.unitId], [null, 'identify-only', '0fake002']);
    assert.deepEqual(await other.call('ClientService', 'Ping', {}), {});
    await assert.rejects(other.digest('|Operator6'), (e) => e.code === 'refused' && e.reason === 'no-profile');
    assert.throws(() => opsixReads(other), (e) => e.code === 'wrong-product');
    await other.close();

    // events: the panel followed, the link lost and found again by itself
    const seen = [], states = [];
    const watch = session.events((e) => seen.push(e), { onState: (st, why) => states.push([st, why]), retryEvery: 30 });
    await until(() => states.length === 1, 2000, 'the stream to open');
    assert.deepEqual(states, [['open', undefined]]);
    t.unit.publish({ object_id: 14, object_value_changed: { value: { int_value: 12700 }, value_as_text: '+127.00' } });
    await until(() => seen.length === 1, 2000, 'the notification');
    assert.deepEqual(seen, [{ object_id: '14', object_value_changed: { value: { int_value: 12700 }, value_as_text: '+127.00' } }]);
    t.unit.drop();
    await until(() => states.some(([st]) => st === 'lost'), 2000, 'the loss to be told');
    await until(() => states.at(-1)[0] === 'open', 3000, 'the link to come back by itself');
    assert.deepEqual(states.map(([st]) => st), ['open', 'lost', 'open']);
    watch.stop();
    await watch.done;
    assert.equal(states.at(-1)[0], 'closed');

    await session.close();
    await session.close();
    await assert.rejects(session.call('ClientService', 'Ping', {}), (e) => e.code === 'link-lost');
  } finally { await t.stop(); }
});

test('korg link client: no bridge (a static web host), and its small helpers', async () => {
  // a static host answers /link/status with its 404 page, or not at all
  for (const fetchFn of [async () => new Response('<html>Not found</html>', { status: 404 }), async () => new Response('{"something":"else"}', { status: 200 }), async () => { throw new TypeError('fetch failed'); }]) {
    const korg = createKorgLink({ fetch: fetchFn });
    assert.deepEqual(await korg.status(), { bridge: false, devices: [], korg: null });
    await assert.rejects(korg.find(), (e) => e instanceof LinkError && e.code === 'no-bridge');
    await assert.rejects(korg.open(A), (e) => e.code === 'no-bridge');
  }
  // every request carries the header, and nothing else that matters
  const sent = [];
  const korg = createKorgLink({ fetch: async (url, init) => { sent.push([url, init.method, init.headers, init.body]); return new Response(JSON.stringify({ ok: true, bridge: 1, devices: ['korg'], session: 'abc', identity: {} }), { status: 200 }); }, base: '' });
  assert.equal((await korg.status()).bridge, true);
  await korg.status();
  assert.equal(sent.length, 1, 'the status is asked once');
  assert.equal((await korg.status({ fresh: true })).bridge, true);
  await korg.open(A);
  assert.deepEqual(sent.at(-1), ['/link/korg/open', 'POST', { 'X-MIDIMaster': '1', 'Content-Type': 'application/json' }, JSON.stringify({ address: A })]);
  assert.deepEqual(sent[0].slice(0, 3), ['/link/status', 'GET', { 'X-MIDIMaster': '1' }]);

  assert.deepEqual([...opsixSlotUuid(1)], [...slotUuid(1)]);
  assert.deepEqual([...opsixSlotUuid(500)], [...slotUuid(500)]);
  assert.deepEqual([1, 145, 500].map((n) => opsixUuidSlot(opsixSlotUuid(n))), [1, 145, 500]);
  assert.equal(opsixUuidSlot(Uint8Array.from(slotUuid(501))), 0);
  assert.equal(opsixUuidSlot(new Uint8Array(16)), 0);
  assert.equal(opsixUuidSlot(new Uint8Array(4)), 0);
  const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 255);
  assert.deepEqual(b64ToBytes(bytesToB64(bytes)), bytes);
  assert.equal(bytesToB64(bytes), Buffer.from(bytes).toString('base64'));
  assert.deepEqual(rowRanges([501, 502, 503, 700, 1000, 999, 502]), [501, 504, 700, 701, 999, 1001]);
  assert.deepEqual(rowRanges(Array.from({ length: 500 }, (_, i) => 501 + i)), [501, 1001]);
  assert.deepEqual([objectPath('|Operator6'), objectPath(52), objectPath('52')], [{ path: '|Operator6' }, { id: '52' }, { id: '52' }]);
  assert.equal(containerBlocks(Uint8Array.from(storedProgram(3))).length, 3);
  assert.equal(containerBlocks(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])), null);
  assert.equal(containerBlocks(Uint8Array.from(storedProgram(3)).subarray(0, 40)), null);
});

// ---------------------------------------------------------------------------------------------------------------
// the write stage (row 68d): writes sessions, the backup first, the librarian's sequences as steps, read back
// ---------------------------------------------------------------------------------------------------------------
const writesUnit = (opt) => new FakeUnit().enableWrites(opt);
async function writesSession(t, address = A) {
  const r = await t.ask('/link/korg/open', { address, writes: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
/** The full backup a writes session must read: the 500 programs, the favourites, both settings blocks. */
async function readBackup(t, session, { skip = 0, buffers = ['|Operator6|Set List', '|System Preferences', '|Operator6'] } = {}) {
  const uuids = Array.from({ length: 500 }, (_, i) => slotUuid(i + 1).toString('base64'));
  const rows = (await t.call(session, 'SoundLibraryService', 'GetRowIdsForUuids', { uuid: uuids })).body.response.row_id;
  for (const row of rows.slice(0, 500 - skip)) assert.equal((await t.call(session, 'SoundLibraryService', 'ExportToBuffer', { row_id: [row] })).status, 200);
  for (const path of buffers) assert.equal((await t.call(session, 'ObjectService', 'WriteToBuffer', { object_path: { path } })).status, 200);
}
const step = (t, session, name, args = {}) => t.ask('/link/korg/write', { session, step: name, ...args });
const b64 = (b) => Buffer.from(b).toString('base64');

test('link bridge: writes sessions (Add on open, a full backup first, Remove on close)', async () => {
  const t = await setup({ units: { [A]: writesUnit(), [B]: otherProduct() } });
  try {
    const before = Date.now();
    const w = await writesSession(t);
    assert.deepEqual([w.writes, w.client_id, w.profile], [true, 3, 'opsix']);
    assert.deepEqual(w.backup, { slots: 0, of: 500, buffers: 0, missing: ['|Operator6|Set List', '|System Preferences', '|Operator6'], complete: false });
    assert.deepEqual(names(t.unit), ['ClientService.IdentifyServer', 'ClientService.Add', 'SoundLibraryService.GetAllSampleCollectionInfo', 'ObjectService.GetDigest', 'ClientService.SetDateTime'],
      'the librarian\'s connect (section 8.1)');
    assert.deepEqual(t.unit.sent('ClientService.Add')[0].request, { client_name: 'MIDIMaster', client_version: JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version });
    assert.equal(t.unit.sent('ObjectService.GetDigest')[0].request.object_path.path, '|');
    const dt = t.unit.dateTime, at = new Date(before);
    assert.deepEqual([dt.year, dt.month, dt.day], [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()], 'UTC, month 0-11');

    // one writes session a unit; reads sessions as before; no writes for a product without them
    assert.equal((await t.ask('/link/korg/open', { address: A, writes: true })).body.reason, 'writes-busy');
    const r = await t.open();
    assert.equal(r.writes, true, 'the unit can take writes');
    assert.equal((await t.ask('/link/korg/open', { address: B, writes: true })).body.reason, 'no-writes');
    assert.deepEqual(names(t.units[B]).filter((n) => n !== 'ClientService.IdentifyServer'), [], 'nothing but IdentifyServer reached the other product');
    assert.equal((await step(t, r.session, 'reload')).body.reason, 'not-writes');

    // a page's own call stays a read in a writes session
    const n = t.unit.log.length;
    for (const [service, method, request] of [
      ['SoundLibraryService', 'ImportFromBuffer', { buffer: [b64(storedProgram(1))] }],
      ['ObjectService', 'SetValue', { object_path: { path: '|Current Performance|Select' }, value: { int_64_value: '501' } }],
      ['ObjectService', 'ReadFromBuffer', { object_path: { path: '|Operator6|Set List' }, buffer: 'AAAA' }],
      ['ClientService', 'Remove', { client_id: 3 }],
    ]) assert.equal((await t.call(w.session, service, method, request)).body.reason, 'not-a-read', `${service}.${method}`);
    assert.equal((await t.call(w.session, 'FileSystemService', 'WriteFile', { file_path: ROOT + '/x', buffer: 'AAAA' })).body.reason, 'never');
    assert.equal(t.unit.log.length, n, 'none of them reached the unit');

    // no write before the whole backup: one program short, then a settings block short
    const bad = await step(t, w.session, 'select', { slot: 3 });
    assert.deepEqual([bad.status, bad.body.reason, bad.body.backup.slots], [403, 'no-backup', 0]);
    await readBackup(t, w.session, { skip: 1 });
    assert.deepEqual((await t.ask('/link/korg/state', { session: w.session })).body.backup, { slots: 499, of: 500, buffers: 3, missing: [], complete: false });
    assert.equal((await step(t, w.session, 'select', { slot: 3 })).body.reason, 'no-backup');
    await t.call(w.session, 'SoundLibraryService', 'ExportToBuffer', { row_id: [1000] });
    const st = (await t.ask('/link/korg/state', { session: w.session })).body;
    assert.deepEqual([st.writes, st.backup.complete, st.stopped, st.client_id], [true, true, null, 3]);
    assert.equal(t.unit.sent('ObjectService.SetValue').length, 0);
    // the backup of another session does not count
    await t.ask('/link/korg/close', { session: w.session });
    await until(() => t.unit.sent('ClientService.Remove').length === 1, 2000, 'Remove');
    assert.deepEqual(t.unit.sent('ClientService.Remove')[0].request, { client_id: 3 }, 'the librarian\'s disconnect');
    const w2 = await writesSession(t);
    assert.equal(w2.client_id, 4);
    await readBackup(t, r.session);
    assert.equal((await step(t, w2.session, 'select', { slot: 3 })).body.reason, 'no-backup', 'a backup read in another session');
    assert.equal((await step(t, w2.session, 'nothing')).status, 400);
    // the last two sessions end together: the Remove on its way still goes before the link closes
    await Promise.all([t.ask('/link/korg/close', { session: w2.session }), t.ask('/link/korg/close', { session: r.session })]);
    await until(() => t.unit.sent('ClientService.Remove').length === 2 && t.unit.sockets.size === 0, 2000, 'Remove, then the connections close');
    assert.equal(t.unit.clients.size, 0);
  } finally { await t.stop(); }
});

test('link bridge: write steps run the librarian\'s sequences by path and read back', async () => {
  const t = await setup({ units: { [A]: writesUnit({ gadgetReset: true }) } });
  try {
    const w = await writesSession(t);
    await readBackup(t, w.session);
    const since = () => { const n = t.unit.log.length; return () => t.unit.log.slice(n); };

    // a program into its slot: ImportFromBuffer as the librarian, then the slot read back and compared
    let seen = since();
    const p7 = programFor(7, 'New 7');
    const r7 = await step(t, w.session, 'program', { data: b64(p7) });
    assert.deepEqual(r7.body, { ok: true, step: 'program', slot: 7, row: '507', name: 'New 7', bytes: p7.length, current: false, unchanged: false });
    assert.deepEqual(seen().map((c) => `${c.service}.${c.method}`), ['SoundLibraryService.GetRowIdsForUuids', 'SoundLibraryService.ImportFromBuffer',
      'SoundLibraryService.GetRowIdsForUuids', 'SoundLibraryService.ExportToBuffer', 'ObjectService.GetDigest']);
    const imp = t.unit.sent('SoundLibraryService.ImportFromBuffer')[0].request;
    assert.deepEqual([imp.buffer.length, imp.make_unique, imp.dry_run, imp.ignore_rating], [1, false, false, false]);
    assert.ok(imp.buffer[0].equals(p7));
    assert.ok(t.unit.store.get(7).equals(p7));
    assert.equal((await step(t, w.session, 'program', { data: b64(p7) })).body.unchanged, true, 'the same program again: the unit keeps it');

    // the program in use: current, and the reload of the librarian
    const p145 = programFor(145, 'New 145');
    assert.equal((await step(t, w.session, 'program', { data: b64(p145), slot: 145 })).body.current, true);
    seen = since();
    assert.deepEqual((await step(t, w.session, 'reload')).body, { ok: true, step: 'reload', row: '645', name: 'Program 145' });
    const copy = t.unit.sent('ObjectService.CopyFromDatabase')[0].request;
    assert.deepEqual([copy.object_path, copy.database_row_id, copy.change_type], [{ path: '|Current Performance|Object' }, 645, 'OBJECT_CHANGED_INTERNALLY']);
    assert.ok(seen().every((c) => !c.request?.object_path || c.request.object_path.path !== undefined), 'by path, never by id');

    // programs that are refused before anything is sent
    const n = t.unit.sent('SoundLibraryService.ImportFromBuffer').length;
    const blocksOf = (b) => { const out = []; for (let i = 4; i + 4 <= b.length;) { const k = b.readUInt32LE(i); out.push(b.subarray(i + 4, i + 4 + k)); i += 4 + k; } return out; };
    const [fi, perf, info] = blocksOf(p7);
    const mk = (...bl) => b64(Buffer.concat([Buffer.from('Korg'), ...bl.flatMap((x) => { const h = Buffer.alloc(4); h.writeUInt32LE(x.length); return [h, x]; })]));
    const { encode } = createCodec(API);
    const infoWith = (o) => encode('ObjectInfo', { uuid: slotUuid(7), name: 'x', product: 'x18101', ...o });
    const fileInfo = (types) => encode('FileInfo', { korg_file_version: 1, payload_info: types.map((type) => ({ type, num_items: 1 })) });
    for (const [args, status, reason] of [
      [{ data: 'not base64!' }, 400],
      [{ data: b64(Buffer.from('Korg')) }, 400],
      [{ data: mk(fi, perf) }, 400],                                         // cut short: FileInfo lists two payloads
      [{ data: mk(fi, perf, info, Buffer.from('x')) }, 400],                 // more than FileInfo lists
      [{ data: mk(fi, Buffer.from('not a protobuf'), info) }, 400],
      [{ data: b64(programFor(7)), slot: 8 }, 400],
      [{ data: mk(fi, perf, infoWith({ uuid: Buffer.alloc(16) })) }, 403, 'not-a-slot'],
      [{ data: mk(fi, perf, infoWith({ uuid: slotUuid(501) })) }, 403, 'not-a-slot'],
      [{ data: mk(fi, perf, infoWith({ product: 'x99999' })) }, 403, 'other-product'],
      [{ data: mk(fileInfo(['ObjectInfo', 'Performance']), info, perf) }, 403, 'bad-block'],
      [{ data: mk(fileInfo(['.op6program', 'ObjectInfo']), perf, info) }, 403, 'bad-block'],
    ]) {
      const r = await step(t, w.session, 'program', args);
      assert.equal(r.status, status, JSON.stringify(args).slice(0, 80));
      if (reason) assert.equal(r.body.reason, reason);
    }
    assert.equal((await step(t, w.session, 'program', { data: b64(storedProgram(7)) })).body.error, 'bad-request', 'the fake unit\'s own stored text is no protobuf');
    assert.equal(t.unit.sent('SoundLibraryService.ImportFromBuffer').length, n, 'none of them was sent');

    // select a program, as choosing it in the librarian's list
    assert.deepEqual((await step(t, w.session, 'select', { slot: 499 })).body, { ok: true, step: 'select', slot: 499, row: '999', name: 'Program 499' });
    const sv = t.unit.sent('ObjectService.SetValue').at(-1).request;
    assert.deepEqual([sv.object_path, sv.value, sv.change_type], [{ path: '|Current Performance|Select' }, { int_64_value: 999 }, 'OBJECT_CHANGED_INTERNALLY']);
    assert.equal((await step(t, w.session, 'select', { slot: 501 })).status, 400);
    await step(t, w.session, 'select', { slot: 145 });

    // favourites: read back; the favourite in use let go when it points elsewhere now
    t.unit.find({ path: '|Operator6|Set List Slot' }).value = { int_value: 0 };
    const favs = favouritesBlock([145, ...Array.from({ length: 63 }, (_, i) => i + 1)]);
    assert.equal(t.unit.saved, null);
    const f1 = await step(t, w.session, 'favourites', { buffer: b64(favs) });
    assert.deepEqual([f1.body.ok, f1.body.letGo, f1.body.slots.slice(0, 3), f1.body.saved], [true, false, [145, 1, 2], true], 'favourite 1 is the program in use: kept');
    assert.ok(t.unit.blocks.get('|Operator6|Set List').equals(favs));
    assert.ok(t.unit.saved.get('|Operator6|Set List').equals(favs), 'the settings files written (WriteGlobalSettings) after the favourites');
    const favs2 = favouritesBlock(Array.from({ length: 64 }, (_, i) => 64 - i));
    const f2 = await step(t, w.session, 'favourites', { buffer: b64(favs2) });
    assert.equal(f2.body.letGo, true);
    assert.deepEqual(t.unit.find({ path: '|Operator6|Set List Slot' }).value, { int_value: -1 });
    for (const [block, reason] of [[favouritesBlock(Array.from({ length: 63 }, (_, i) => i + 1)), 'bad-block'], [Buffer.concat([favs, Buffer.from([0x0a, 0x01, 0x41])]), 'bad-block']]) {
      assert.equal((await step(t, w.session, 'favourites', { buffer: b64(block) })).body.reason, reason);
    }
    const strange = Buffer.from(favs); strange[favs.indexOf(slotUuid(1))] = 0;
    assert.equal((await step(t, w.session, 'favourites', { buffer: b64(strange) })).body.reason, 'not-a-slot');

    // global settings: only the settings fields come from the page; the USB mode is put back if the block moved it
    const prefs = settingsBlock([[2, 9], [5, 'Somebody else'], [24, 0], [104, 6], [999, 1]]);
    const g = await step(t, w.session, 'global', { blocks: { '|System Preferences': b64(prefs) } });
    assert.deepEqual(g.body, { ok: true, step: 'global', blocks: [{ path: '|System Preferences', changed: [2, 104], others: [] }], gadget: 'restored', saved: true });
    assert.ok(t.unit.saved.get('|System Preferences').equals(t.unit.blocks.get('|System Preferences')), 'and after the settings, the USB mode put back first');
    assert.ok(t.unit.blocks.get('|System Preferences').equals(settingsBlock([[2, 9], [5, 'Korg opsix 1'], [24, 1], [104, 6]])), 'the name, the USB mode and unknown fields stay the unit\'s');
    assert.deepEqual(t.unit.find({ path: '|System Preferences|USB Gadget Mode' }).value, { int_value: 1 });
    const o6 = await step(t, w.session, 'global', { blocks: { '|Operator6': b64(settingsBlock([[1, 'favourites'], [2, 5], [6, 60], [12, 1]])) } });
    assert.deepEqual(o6.body.blocks, [{ path: '|Operator6', changed: [6], others: [] }]);
    assert.equal((await step(t, w.session, 'global', { blocks: { '|System Preferences|Debug Settings': 'AAAA' } })).body.reason, 'path');
    assert.equal((await step(t, w.session, 'global', { blocks: {} })).status, 400);
    const rfb = t.unit.sent('ObjectService.ReadFromBuffer').map((c) => [c.request.object_path.path, c.request.should_be_undoable]);
    assert.ok(rfb.every(([p, u]) => ['|Operator6|Set List', '|System Preferences', '|Operator6'].includes(p) && u === false));

    // the edit buffer: sent, its read-back returned
    const perf2 = Buffer.from([0x0a, 0x04, 0x45, 0x64, 0x69, 0x74]);
    const saves = t.unit.sent('FileSystemService.WriteGlobalSettings').length;
    const e = await step(t, w.session, 'edit', { buffer: b64(perf2) });
    assert.deepEqual([e.body.ok, e.body.equal, e.body.buffer, e.body.saved], [true, true, b64(perf2), undefined]);
    assert.equal(t.unit.sent('FileSystemService.WriteGlobalSettings').length, saves, 'not after an edit');
    // a page's own call cannot ask for it (reads only)
    assert.equal((await t.call(w.session, 'FileSystemService', 'WriteGlobalSettings', {})).body.reason, 'not-a-read');

    // every write went by path, to the paths of the sequences only, and nothing of the never-list or the updater
    for (const c of t.unit.log) {
      assert.ok(!(NEVER[c.service] || []).includes(c.method));
      const p = c.request?.object_path;
      if (p) { assert.equal(p.id, undefined, `${c.service}.${c.method} by path`); assert.ok(!UPDATE_OBJECTS.some((d) => p.path.startsWith(d))); }
    }
    assert.equal((await t.ask('/link/korg/state', { session: w.session })).body.stopped, null);
  } finally { await t.stop(); }
});

test('link bridge: writes stop where they failed and do not resume', async () => {
  const timing = { tickMs: 10, silentMs: 60000, lostMs: 60000, retryMs: 0, exportMs: 150 };
  // a read-back that differs
  let t = await setup({ units: { [A]: writesUnit({ storeAs: (b) => Buffer.concat([b, Buffer.from([0])]) }) }, timing });
  try {
    const w = await writesSession(t);
    await readBackup(t, w.session);
    const r = await step(t, w.session, 'program', { data: b64(programFor(9)) });
    assert.deepEqual([r.status, r.body.ok, r.body.error, r.body.stopped.step, r.body.stopped.slot, r.body.stopped.phase], [200, false, 'mismatch', 'program', 9, 'read-back']);
    const again = await step(t, w.session, 'select', { slot: 1 });
    assert.deepEqual([again.status, again.body.reason, again.body.stopped.slot], [403, 'stopped', 9]);
    assert.equal((await t.ask('/link/korg/state', { session: w.session })).body.stopped.error, 'mismatch');
  } finally { await t.stop(); }

  // a timeout: stopped, nothing more
  t = await setup({ units: { [A]: writesUnit() }, timing });
  try {
    const w = await writesSession(t);
    await readBackup(t, w.session);
    t.unit.on('SoundLibraryService.ImportFromBuffer', () => SILENT);
    const r = await step(t, w.session, 'program', { data: b64(programFor(9)) });
    assert.deepEqual([r.status, r.body.error, r.body.stopped.phase, r.body.stopped.slot], [504, 'timeout', 'import', 9]);
    assert.equal((await step(t, w.session, 'reload')).body.reason, 'stopped');
  } finally { await t.stop(); }

  // the link is lost: the writes session stops; reads come back, writes do not; no Remove after the loss
  t = await setup({ units: { [A]: writesUnit() }, timing });
  try {
    const w = await writesSession(t);
    await readBackup(t, w.session);
    assert.equal((await step(t, w.session, 'select', { slot: 2 })).status, 200);
    t.unit.drop();
    await until(() => t.korg.state().units[0]?.state === 'lost', 2000, 'the loss');
    const n = t.unit.log.length;
    const r = await step(t, w.session, 'select', { slot: 3 });
    assert.deepEqual([r.status, r.body.reason], [403, 'stopped']);
    assert.match(r.body.stopped.why, /lost/);
    assert.equal(t.unit.log.length, n, 'nothing was sent, not even a reconnection');
    assert.equal((await t.call(w.session, 'ClientService', 'Ping', {})).status, 200, 'reads reconnect as before');
    assert.equal((await step(t, w.session, 'select', { slot: 3 })).body.reason, 'stopped', 'writes do not');
    await t.ask('/link/korg/close', { session: w.session });
    await sleep(50);
    assert.equal(t.unit.sent('ClientService.Remove').length, 0, 'the registration went with the old link');
  } finally { await t.stop(); }
});

test('link bridge: the write guard and the settings merge', async () => {
  const { checkWrite, mergeBlock, differingFields, topFields, WriteRefused, WriteBad, Backup } = await import('../server/link/korg-writes.mjs');
  const P = OPSIX.writes.paths;
  const ok = (s, m, w) => assert.doesNotThrow(() => checkWrite(OPSIX, s, m, w), `${s}.${m}`);
  const no = (s, m, w, reason) => assert.throws(() => checkWrite(OPSIX, s, m, w), (e) => e instanceof WriteRefused && e.reason === reason, `${s}.${m} ${reason}`);
  ok('SoundLibraryService', 'ImportFromBuffer', { buffer: [] });
  ok('ObjectService', 'ReadFromBuffer', { object_path: { path: P.favourites } });
  ok('ObjectService', 'ReadFromBuffer', { object_path: { path: '|System Preferences' } });
  ok('ObjectService', 'SetValue', { object_path: { path: P.gadget } });
  ok('ObjectService', 'GetDigest', { object_path: { path: '|Current Performance|Object|Anything' } });
  no('ObjectService', 'SetValue', { object_path: { path: '|Current Performance|Object|Opsix|Filter Cutoff' } }, 'path');
  no('ObjectService', 'SetValue', { object_path: { id: 11n } }, 'by-id');
  no('ObjectService', 'ReadFromBuffer', { object_path: { path: '|System Preferences|Debug Settings' } }, 'denied-path');
  no('ObjectService', 'GetDigest', { object_path: { path: '|System Preferences|Trigger Software Update' } }, 'denied-path');
  no('ObjectService', 'WriteToDatabase', {}, 'not-a-write');
  no('SoundLibraryService', 'DeleteSound', {}, 'not-a-write');
  for (const [s, l] of Object.entries(NEVER)) for (const m of l) no(s, m, {}, 'never');

  // the merge keeps the unit's block byte for byte when nothing changes, and takes only the settings fields; a
  // settings field the page leaves out (a value at its default) is left out
  const unit = settingsBlock([[1, [[1, 1]]], [2, 3], [5, 'Korg opsix 1'], [104, 5]]);
  assert.ok(mergeBlock(unit, unit, [2, 104]).equals(unit));
  const merged = mergeBlock(unit, settingsBlock([[104, 6], [1, [[1, 0]]], [3, 4]]), [2, 3, 104]);
  assert.deepEqual(topFields(merged).map((f) => f.no), [1, 3, 5, 104], 'in number order');
  assert.deepEqual(differingFields(unit, merged), [2, 3, 104]);
  assert.throws(() => topFields(Buffer.from([0x0a, 0x05, 1])), WriteBad);
  assert.throws(() => topFields(Buffer.from([0x0f])), WriteBad);

  // the backup counts only what came back
  const b = new Backup(OPSIX.writes);
  b.observe('SoundLibraryService', 'GetRowIdsForUuids', { uuid: [slotUuid(1), slotUuid(2)] }, { row_id: [501, 0] });
  b.observe('SoundLibraryService', 'ExportToBuffer', { row_id: [501n] }, { buffer: [Buffer.from('x')] });
  b.observe('ObjectService', 'WriteToBuffer', { object_path: { path: '|operator6' } }, { buffer: Buffer.from('x') });
  b.observe('ObjectService', 'WriteToBuffer', { object_path: { path: '|System Preferences' } }, { result: 'RESULT_NO_OBJECT' });
  assert.deepEqual(b.progress(), { slots: 1, of: 500, buffers: 1, missing: ['|Operator6|Set List', '|System Preferences'], complete: false });
  assert.deepEqual([OPSIX.writes.slotOf(slotUuid(500)), OPSIX.writes.slotOf(slotUuid(1)), OPSIX.writes.slotOf(Buffer.alloc(16))], [500, 1, 0]);
});
