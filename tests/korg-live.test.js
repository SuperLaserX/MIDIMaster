// Korg USB link: live editing of the edit buffer (row 68e; server/link/korg-live.mjs, the profiles' `live`, the page
// client's liveOp / liveEdits) against fake units (tests/helpers/fake-korg.mjs enableLive). No instrument is needed.
// docs/devices/korg-opsix-link.md, section 17.
//
// What must hold: a live session reads the edit buffer before anything else and keeps it; values are set only strictly
// below the profile's root, never on a refused pattern (the type of a track or a patch on every product, the
// opsix's type selectors) and never by the page's own calls; each set is read back with the unit's text (a clamp or
// an ignored value is an answer, not a failure); values waiting for the unit go as the latest per object; the events
// of a live session name objects by path and mark the echoes of its own sets; a whole buffer is tried again until it
// reads back alike; one live session a unit (a newer one takes over); after a lost link it stops; a product without
// live editing refuses it; the modwave's param step needs only the live session's edit-buffer backup.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

import { createLinkBridge } from '../server/link/index.mjs';
import { createKorgBridge } from '../server/link/korg.mjs';
import { LIVE_REFUSED, liveOf, liveRefusal, matchPath, profileById } from '../server/link/korg-profiles.mjs';
import { LiveState, MOST_VALUES } from '../server/link/korg-live.mjs';
import { checkWrite } from '../server/link/korg-writes.mjs';
import { FakeUnit } from './helpers/fake-korg.mjs';
import { createKorgLink, liveEdits } from '../js/core/link/korg-link.js';

const ORIGIN = 'http://localhost:8020';
const A = '169.254.11.240';
const ADAPTER = { name: 'USB network', address: '169.254.5.142' };
const R = '|Current Performance|Object';
const V = R + '|Tracks|0|Object|Program|Patches|0|Object|Voice';
const OPSIX = profileById('opsix');
const MODWAVE = profileById('modwave');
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
const names = (unit, from = 0) => unit.log.slice(from).map((c) => `${c.service}.${c.method}`);
const liveUnit = (opt = {}) => new FakeUnit(opt.product ? { product: opt.product } : {}).enableLive(opt);

/** A bridge whose "network" is one fake unit at A. */
async function setup({ unit = liveUnit(), timing } = {}) {
  await unit.start();
  const dial = ({ host, port }) => {
    const to = host === A && !unit.down ? (port === 50000 ? unit.callPort : port === 50001 ? unit.eventPort : 0) : 0;
    if (to) return net.connect({ host: '127.0.0.1', port: to });
    const dead = new net.Socket();
    process.nextTick(() => dead.destroy(new Error('unreachable')));
    return dead;
  };
  const korg = createKorgBridge({
    dial, interfaces: () => [ADAPTER],
    mdns: async (list) => [{ name: `Korg ${unit.identity.product_name} 1`, host: 'Korg1.local', address: A, via: list[0]?.address }],
    resolver: async () => [], timing: { connectMs: 400, mdnsMs: 5, ...timing },
  });
  const bridge = createLinkBridge({ origins: [ORIGIN], links: [korg] });
  const raw = (path, init = {}) => bridge.handle(new Request(ORIGIN + path, { headers: { 'x-midimaster': '1' }, ...init }));
  const ask = async (path, body) => {
    const r = await raw(path, { method: 'POST', headers: { 'x-midimaster': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const open = async (extra = {}) => { const r = await ask('/link/korg/open', { address: A, ...extra }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  const live = (session, op, args = {}) => ask('/link/korg/live', { session, op, ...args });
  const set = async (session, values) => { const r = await live(session, 'set', { values }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.results; };
  const events = async (session, query = '') => lines(await raw(`/link/korg/events?session=${session}${query}`));
  const viaBridge = async (url, init = {}) => (await bridge.handle(new Request(new URL(url, ORIGIN), init))) || new Response('{}', { status: 404 });
  const stop = async () => { bridge.close(); await unit.stop(); };
  return { unit, korg, bridge, raw, ask, open, live, set, events, viaBridge, stop };
}

/** The JSON lines of a streamed response: next(match) waits for one. */
function lines(response) {
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const text = new TextDecoder();
  const got = [];
  let buf = '', ended = false, at = 0;
  (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += text.decode(value, { stream: true });
        for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
      }
    } catch { /* cancelled */ }
    ended = true;
  })();
  return {
    got,
    async next(match = () => true, ms = 3000) {
      const end = Date.now() + ms;
      for (;;) {
        while (at < got.length) { const line = got[at++]; if (match(line)) return line; }
        if (ended) assert.fail('the stream ended; lines: ' + JSON.stringify(got));
        if (Date.now() > end) assert.fail('no such line; lines: ' + JSON.stringify(got));
        await sleep(10);
      }
    },
    cancel: () => reader.cancel(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
test('live: the profiles say where a live edit may go', () => {
  const o = liveOf(OPSIX);
  assert.deepEqual([o.root, o.change, o.edit], [R, 'OBJECT_CHANGED_BY_USER_ACTION', { maxBytes: 262144, tries: 3 }]);
  assert.deepEqual(o.refused.slice(0, LIVE_REFUSED.length), [...LIVE_REFUSED], 'the platform\'s refusals come first, on every product');
  const m = liveOf(MODWAVE);
  assert.equal(m.root, R, 'the modwave\'s from its writes (paths.liveEdit)');
  assert.ok(LIVE_REFUSED.every((p) => m.refused.includes(p)));
  assert.equal(liveOf(profileById('wavestate')), null, 'a product without writes or live is not edited live');
  assert.equal(liveRefusal(profileById('wavestate'), R + '|Name').reason, 'no-live');

  assert.ok(matchPath('|A|*|C', '|a|b|c') && !matchPath('|A|*|C', '|A|B|X|C') && matchPath('|A|**|C', '|A|B|X|C') && matchPath('|A|**|C', '|A|C'));
  assert.ok(!matchPath('|A|*', '|A|'), 'a star is one name, not none');
  const why = (p, path) => liveRefusal(p, path)?.reason ?? null;
  for (const p of [OPSIX, MODWAVE]) {
    assert.equal(why(p, V + '|Level'), null);
    assert.equal(why(p, R + '|Name'), null);
    assert.equal(why(p, R), 'path', 'the root itself');
    assert.equal(why(p, '|Current Performance|Objects|X'), 'path', 'a name that only starts alike');
    assert.equal(why(p, '|System Preferences|Master Tune'), 'path');
    assert.equal(why(p, '|System Preferences|Trigger Software Update'), 'path');
    assert.equal(why(p, R + '|Tracks|0|Type'), 'live-refused');
    assert.equal(why(p, R + '|Tracks|3|type'), 'live-refused', 'case ignored');
    assert.equal(why(p, R + '|Tracks|0|Object|Program|Patches|0|Type'), 'live-refused');
    for (const bad of ['', 'Current|X', R + '||X', R + '| X', R + '|X\u0007', 5, null]) assert.equal(why(p, bad), 'bad-path', JSON.stringify(bad));
  }
  // the opsix's own: type selectors that rebuild a subtree or switch more than their value
  for (const path of [V + '|Filter|Type', R + '|Tracks|0|Object|Program|Effect Rack|Insert Effects|2|Type', R + '|Modulators|3|Type', V + '|Modulators|0|Type',
    R + '|Arpeggiator|Type', R + '|Tracks|0|Object|Arpeggiator|Type', R + '|Tracks|0|Object|Program|Sequencer|Type', R + '|Vector EG|Value Lanes|0|Type',
    R + '|Tracks|0|Object|Program|Modulation Matrix|4|Modulation Target']) assert.equal(why(OPSIX, path), 'live-refused', path);
  assert.equal(why(OPSIX, V + '|Oscillator|OPE1|Effect Operator|Waveshaper|Type'), null, 'a type that switches nothing else');
  assert.equal(why(MODWAVE, V + '|Filter|Type'), null, 'the opsix\'s own refusals are the opsix\'s');
  // a profile's own refused patterns (the mechanism row 71 uses for the modwave)
  const own = { name: 'x', live: { root: R, refused: [R + '|Layers|*|Kind'] } };
  assert.equal(why(own, R + '|Layers|1|Kind'), 'live-refused');
  assert.equal(why(own, R + '|Layers|1|Level'), null);
});

test('live: a session reads the edit buffer first; sets are read back with the unit\'s text', async () => {
  const t = await setup();
  try {
    const n0 = t.unit.log.length;
    const s = await t.open({ live: true });
    assert.equal(s.live.root, R);
    assert.equal(s.live.backup.bytes, t.unit.liveBlock().length);
    assert.ok(s.live.objects > 20);
    assert.equal(s.live.stopped, null);
    assert.deepEqual(names(t.unit, n0), ['ClientService.IdentifyServer', 'ObjectService.WriteToBuffer', 'ObjectService.GetDeepDigest'], 'the backup before anything else');
    assert.equal(t.unit.sent('ObjectService.WriteToBuffer')[0].request.object_path.path, R);
    const backup = await t.live(s.session, 'backup');
    assert.ok(Buffer.from(backup.body.buffer, 'base64').equals(t.unit.liveBlock()));

    let r = await t.set(s.session, [{ path: V + '|Level', value: { int_value: 60 } }]);
    assert.deepEqual(r, [{ path: V + '|Level', sent: { int_value: 60 }, result: 'RESULT_OK', value: { int_value: 60 }, text: '60', taken: true }]);
    assert.equal(t.unit.sent('ObjectService.SetValue').at(-1).request.change_type, 'OBJECT_CHANGED_BY_USER_ACTION', 'as a knob on the panel');
    assert.equal(t.unit.sent('ObjectService.GetMultipleDigests').length, 1, 'read back in one call');

    // a clamp, the wrong kind and a value that cannot be edited are answers (the unit says OK to all of them)
    r = await t.set(s.session, [{ path: V + '|Level', value: { int_value: 1000 } }, { path: V + '|Mono', value: { float_value: 1 } }, { path: V + '|Gate Led', value: { int_value: 1 } }]);
    assert.deepEqual(r.map((x) => [x.result, x.taken, x.text]), [['RESULT_OK', false, '100'], ['RESULT_OK', false, 'Off'], ['RESULT_OK', false, 'Off']]);
    assert.deepEqual(r[0].value, { int_value: 100 });
    // the stored (file) form, converted by the unit with the object's descriptor
    r = await t.set(s.session, [{ path: V + '|Filter|Object|Cutoff', stored: { float_value: 25 } }]);
    assert.deepEqual([r[0].sent, r[0].taken, r[0].text], [{ int_value: 2500 }, true, '25.00']);
    assert.deepEqual(t.unit.sent('ParameterDescriptorService.ConvertValueFromStorage').at(-1).request, { value_descriptor_id: 216, value: { float_value: 25 } });
    // the name: the root's object info follows
    r = await t.set(s.session, [{ path: R + '|Name', value: { string_value: 'Live Pad' } }]);
    assert.equal(r[0].taken, true);
    assert.equal(t.unit.find({ path: R }).info.name, 'Live Pad');
    // an object the unit does not have below the root
    r = await t.set(s.session, [{ path: V + '|Nothing', value: { int_value: 1 } }]);
    assert.deepEqual([r[0].result, r[0].taken], ['RESULT_NO_OBJECT', false]);
    r = await t.set(s.session, [{ path: V + '|Nothing', stored: { int_value: 1 } }]);
    assert.deepEqual([r[0].taken, r[0].problem], [false, 'the object has no value descriptor']);

    // what is not a set
    for (const values of [[], 'x', [{ path: V + '|Level' }], [{ path: V + '|Level', value: { int_value: 1 }, stored: { int_value: 1 } }], [{ path: V + '|Level', value: { bool_value: true } }],
      Array.from({ length: MOST_VALUES + 1 }, () => ({ path: V + '|Level', value: { int_value: 1 } }))]) {
      assert.equal((await t.live(s.session, 'set', { values })).status, 400, JSON.stringify(values).slice(0, 80));
    }
    assert.equal((await t.live(s.session, 'undo')).status, 400);
    // the edit buffer now (after the sets queued before it)
    const now = await t.live(s.session, 'read');
    assert.ok(Buffer.from(now.body.buffer, 'base64').equals(t.unit.liveBlock()));
    // the bridge's state names the live session
    const st = (await t.ask('/link/korg/state', { session: s.session })).body;
    assert.equal(st.live.root, R);
    assert.equal(t.unit.sent('ClientService.Add').length, 0, 'a live session is not a librarian client');
  } finally { await t.stop(); }
});

test('live: refused before anything reaches the unit', async () => {
  const t = await setup();
  try {
    const s = await t.open({ live: true });
    const n = t.unit.log.length;
    const r = await t.set(s.session, [
      { path: '|System Preferences|Master Tune', value: { int_value: 1 } },
      { path: R, value: { int_value: 1 } },
      { path: R + '|Tracks|0|Type', value: { int_value: 0 } },
      { path: R + '|Tracks|0|Object|Program|Patches|0|Type', value: { int_value: 0 } },
      { path: V + '|Filter|Type', value: { int_value: 1 } },
      { path: '|System Preferences|Trigger Software Update', value: { int_value: 1 } },
    ]);
    assert.deepEqual(r.map((x) => x.reason), ['path', 'path', 'live-refused', 'live-refused', 'live-refused', 'path']);
    assert.ok(r.every((x) => typeof x.refused === 'string' && x.path));
    assert.deepEqual(names(t.unit, n), [], 'nothing reached the unit');
    // a refused value beside one that goes: only that one goes
    const mixed = await t.set(s.session, [{ path: R + '|Tracks|0|Type', value: { int_value: 0 } }, { path: V + '|Level', value: { int_value: 7 } }]);
    assert.deepEqual(mixed.map((x) => x.taken ?? x.reason), ['live-refused', true]);
    assert.deepEqual(t.unit.sent('ObjectService.SetValue').map((c) => c.request.object_path.path), [V + '|Level']);
    assert.equal(t.unit.find({ path: R + '|Tracks|0|Type' }).value.int_value, 1, 'the type stays');

    // the page's own calls stay reads, live or not
    for (const [service, method, request] of [
      ['ObjectService', 'SetValue', { object_path: { path: V + '|Level' }, value: { int_value: 1 } }],
      ['ObjectService', 'ReadFromBuffer', { object_path: { path: R }, buffer: 'AAAA' }],
    ]) assert.equal((await t.ask('/link/korg/call', { session: s.session, service, method, request })).body.reason, 'not-a-read', `${service}.${method}`);
    assert.equal((await t.ask('/link/korg/call', { session: s.session, service: 'FileSystemService', method: 'WriteFile', request: {} })).body.reason, 'never');
    // a session not opened live
    const plain = await t.open();
    assert.equal(plain.live, true, 'the unit can be edited live');
    assert.equal((await t.live(plain.session, 'set', { values: [{ path: V + '|Level', value: { int_value: 1 } }] })).body.reason, 'not-live');
    assert.equal((await t.live('nope', 'read')).status, 502);
    assert.equal((await t.ask('/link/korg/open', { address: A, live: 'yes' })).status, 400);
    // only SetValue and ReadFromBuffer were ever written, and only below the root
    const writes = t.unit.log.filter((c) => !/^(Get|Convert|Identify|Ping|WriteToBuffer)/.test(c.method));
    assert.deepEqual([...new Set(writes.map((c) => c.method))], ['SetValue']);
    assert.ok(writes.every((c) => c.request.object_path.path.startsWith(R + '|')));
  } finally { await t.stop(); }

  // a product the bridge does not edit live
  const w = await setup({ unit: new FakeUnit({ product: 'wavestate' }) });
  try {
    const r = await w.ask('/link/korg/open', { address: A, live: true });
    assert.deepEqual([r.status, r.body.reason], [403, 'no-live']);
    assert.equal(w.korg.state().sessions, 0);
  } finally { await w.stop(); }
});

test('live: values waiting for the unit go as the latest per object', async () => {
  const t = await setup();
  try {
    const s = await t.open({ live: true });
    // the unit is slow with the first set: the next ones wait, and only the last of each object goes
    let first = true;
    const setValue = t.unit.handlers.get('ObjectService.SetValue');
    t.unit.on('ObjectService.SetValue', async (q) => { if (first) { first = false; await sleep(150); } return setValue(q); });
    const n = t.unit.sent('ObjectService.SetValue').length;
    const p1 = t.set(s.session, [{ path: V + '|Level', value: { int_value: 1 } }]);
    await until(() => t.unit.sent('ObjectService.SetValue').length > n, 2000, 'the first set');
    const rest = [];
    for (let v = 2; v <= 10; v++) rest.push(t.set(s.session, [{ path: V + '|Level', value: { int_value: v } }, ...(v === 5 ? [{ path: V + '|Mono', value: { int_value: 1 } }] : [])]));
    const done = await Promise.all([p1, ...rest]);
    const sent = t.unit.sent('ObjectService.SetValue').slice(n).map((c) => [c.request.object_path.path.split('|').pop(), c.request.value.int_value]);
    assert.deepEqual(sent, [['Level', 1], ['Level', 10], ['Mono', 1]], 'two rounds: the first value, then the latest');
    assert.equal(done[0][0].taken, true);
    assert.ok(done.slice(1, 9).every((r) => r[0].superseded === true && r[0].sent.int_value === 10), 'the replaced ones say so, with what went instead');
    assert.equal(done[9][0].superseded, undefined);
    assert.equal(done[4][1].taken, true);
    assert.equal(t.unit.find({ path: V + '|Level' }).value.int_value, 10);
  } finally { await t.stop(); }

  // the page's side: a burst before the request starts is one request; edit / read keep their place
  const calls = [];
  const session = { async liveOp(op, args = {}) { calls.push([op, args.values?.map((x) => x.value.int_value) ?? null]); await sleep(5); return op === 'set' ? { results: args.values.map((x) => ({ path: x.path, sent: x.value, taken: true })) } : { buffer: 'AAE=' }; } };
  const lv = liveEdits(session);
  const a = lv.set([{ path: 'P|A', value: { int_value: 1 } }]);
  const b = lv.set([{ path: 'p|a', value: { int_value: 2 } }, { path: 'P|B', value: { int_value: 3 } }]);
  const rd = lv.read();
  const c = lv.set([{ path: 'P|A', value: { int_value: 4 } }]);
  const [ra, rb, rr, rc] = await Promise.all([a, b, rd, c]);
  assert.deepEqual(calls, [['set', [2, 3]], ['read', null], ['set', [4]]]);
  assert.equal(ra[0].superseded, true);
  assert.deepEqual(rb.map((x) => x.sent.int_value), [2, 3]);
  assert.deepEqual([...rr.buffer], [0, 1], 'buffers as bytes');
  assert.equal(rc[0].sent.int_value, 4);
  await lv.idle();
  assert.deepEqual(await lv.set([]), []);
  // a failed request fails its values only
  const bad = liveEdits({ async liveOp(op) { if (op === 'set') throw new Error('lost'); return {}; } });
  await assert.rejects(bad.set([{ path: 'P|A', value: { int_value: 1 } }]), /lost/);
  assert.deepEqual(await bad.restore(), {});
});

test('live: the events of a live session name objects and mark its own sets', async () => {
  const t = await setup();
  try {
    const s = await t.open({ live: true });
    const plain = await t.open();
    const ev = await t.events(s.session);
    const all = await t.events(s.session, '&meters=1');
    const other = await t.events(plain.session);
    await ev.next((l) => l.bridge === 'hello');
    await other.next((l) => l.bridge === 'hello');
    await t.set(s.session, [{ path: V + '|Level', value: { int_value: 70 } }]);
    const echo = await ev.next((l) => l.object_value_changed && l.path === V + '|Level');
    assert.deepEqual(echo, { object_id: '211', object_value_changed: { value: { int_value: 70 }, value_as_text: '70' }, path: V + '|Level', echo: true });
    const undo = await ev.next((l) => l.undo_status_changed);
    assert.equal(undo.own, true, 'the undo manager\'s notification of the set');
    assert.equal(t.unit.sent('ObjectService.GetFullPath').filter((c) => String(c.request.object_path.id) === '999').length, 1, 'an object outside the map is named once');
    // another page's session gets the unit's notifications as before (no paths, no marks)
    assert.deepEqual(await other.next((l) => l.object_id === '211'), { object_id: '211', object_value_changed: { value: { int_value: 70 }, value_as_text: '70' } });

    // the unit's own knob: no mark
    await sleep(350);
    t.unit.turn(V + '|Level', { int_value: 33 });
    const own = await ev.next((l) => l.object_value_changed?.value_as_text === '33');
    assert.deepEqual([own.path, own.echo, own.own], [V + '|Level', undefined, undefined]);
    // a coupled value of a set is not its echo: the page reads it
    await t.set(s.session, [{ path: V + '|Key Zone|Bottom', value: { int_value: 20 } }]);
    const fade = await ev.next((l) => l.path === V + '|Key Zone|Bottom Fade');
    assert.deepEqual([fade.object_value_changed.value_as_text, fade.echo], ['30', undefined]);
    // the name: the root's object info
    await t.set(s.session, [{ path: R + '|Name', value: { string_value: 'Named' } }]);
    const info = await ev.next((l) => l.object_info_changed);
    assert.deepEqual([info.path, info.own, info.object_info_changed.info.name], [R, true, 'Named']);
    // quiet objects (an LED) only with meters=1
    t.unit.turn(V + '|Gate Led', { int_value: 1 });
    await all.next((l) => l.path === V + '|Gate Led');
    t.unit.turn(V + '|Mono', { int_value: 1 });
    await ev.next((l) => l.path === V + '|Mono');
    assert.ok(!ev.got.some((l) => l.path === V + '|Gate Led'), 'the LED is left out');
    ev.cancel(); all.cancel(); other.cancel();
  } finally { await t.stop(); }
});

test('live: a whole buffer, tried again until it reads back alike; restore puts the start back', async () => {
  const t = await setup({ unit: liveUnit({ editMisses: 1 }) });
  try {
    const s = await t.open({ live: true });
    const start = t.unit.liveBlock();
    t.unit.find({ path: V + '|Level' }).value = { int_value: 10 };
    const wanted = t.unit.liveBlock();
    t.unit.find({ path: V + '|Level' }).value = { int_value: 50 };
    let r = await t.live(s.session, 'edit', { buffer: wanted.toString('base64') });
    assert.deepEqual([r.body.ok, r.body.tries, r.body.equal, r.body.bytes], [true, 2, true, wanted.length], 'the first ReadFromBuffer did not take');
    assert.equal(t.unit.find({ path: V + '|Level' }).value.int_value, 10);
    assert.equal(t.unit.sent('ObjectService.ReadFromBuffer').at(-1).request.should_be_undoable, false);
    r = await t.live(s.session, 'restore');
    assert.deepEqual([r.body.op, r.body.equal], ['restore', true]);
    assert.ok(t.unit.liveBlock().equals(start));
    // not a buffer
    assert.equal((await t.live(s.session, 'edit', { buffer: '!!' })).status, 400);
    assert.equal((await t.live(s.session, 'edit', { buffer: Buffer.from([0x0a, 0x09, 1]).toString('base64') })).status, 400, 'not protobuf');
    assert.equal((await t.live(s.session, 'edit', { buffer: '' })).status, 400);
    assert.deepEqual(t.unit.sent('ObjectService.ReadFromBuffer').map((c) => c.request.object_path.path), [R, R, R], 'only the root');
  } finally { await t.stop(); }

  const t2 = await setup({ unit: liveUnit({ editMisses: 9 }) });
  try {
    const s = await t2.open({ live: true });
    t2.unit.find({ path: V + '|Level' }).value = { int_value: 10 };
    const wanted = t2.unit.liveBlock();
    t2.unit.find({ path: V + '|Level' }).value = { int_value: 50 };
    const r = await t2.live(s.session, 'edit', { buffer: wanted.toString('base64') });
    assert.deepEqual([r.body.tries, r.body.equal], [3, false], 'three tries, then the answer says so');
    assert.ok(Buffer.from(r.body.buffer, 'base64').equals(t2.unit.liveBlock()), 'with what the unit holds');
  } finally { await t2.stop(); }

  // a buffer the unit takes but fills with a default of its own (a value left out): not tried again
  const t3 = await setup({ unit: liveUnit({ editDefaults: { 212: { int_value: 1 } } }) });
  try {
    const s = await t3.open({ live: true });
    const mono = t3.unit.find({ path: V + '|Mono' });
    t3.unit.find({ path: V + '|Level' }).value = { int_value: 10 };
    mono.live = false;
    const wanted = t3.unit.liveBlock();             // Mono left out
    mono.live = true;
    t3.unit.find({ path: V + '|Level' }).value = { int_value: 50 };
    const r = await t3.live(s.session, 'edit', { buffer: wanted.toString('base64') });
    assert.deepEqual([r.body.tries, r.body.equal, t3.unit.find({ path: V + '|Level' }).value.int_value, mono.value.int_value], [1, false, 10, 1]);
    assert.equal(t3.unit.sent('ObjectService.ReadFromBuffer').length, 1);
  } finally { await t3.stop(); }
});

test('live: one live session a unit; a lost link stops it', async () => {
  const t = await setup({ timing: { tickMs: 10, silentMs: 60, lostMs: 300, pingMs: 50, retryMs: 0 } });
  try {
    const a = await t.open({ live: true });
    const ev = await t.events(a.session);
    await ev.next((l) => l.bridge === 'hello');
    const b = await t.open({ live: true });
    assert.deepEqual(await ev.next((l) => l.bridge === 'live-ended'), { bridge: 'live-ended', why: 'another page opened live editing on this unit' });
    assert.equal((await t.live(a.session, 'read')).body.reason, 'not-live');
    assert.equal((await t.set(b.session, [{ path: V + '|Level', value: { int_value: 9 } }]))[0].taken, true);
    ev.cancel();

    // the cable is pulled and put back: the live session stops (its backup is of another time)
    const evb = await t.events(b.session);
    await evb.next((l) => l.bridge === 'hello');
    t.unit.down = true;
    t.unit.drop();
    await evb.next((l) => l.bridge === 'link-lost');
    t.unit.down = false;
    assert.equal((await t.ask('/link/korg/call', { session: b.session, service: 'ClientService', method: 'Ping', request: {} })).status, 200);
    const r = await t.live(b.session, 'set', { values: [{ path: V + '|Level', value: { int_value: 1 } }] });
    assert.deepEqual([r.status, r.body.reason], [403, 'stopped']);
    assert.ok((await t.ask('/link/korg/state', { session: b.session })).body.live.stopped);
    // a new live session reads the buffer again
    const c = await t.open({ live: true });
    assert.equal((await t.set(c.session, [{ path: V + '|Level', value: { int_value: 2 } }]))[0].taken, true);
    evb.cancel();
  } finally { await t.stop(); }
});

test('live: the modwave (product-neutral): its tracks\' types refused; its param step needs only the edit buffer', async () => {
  const unit = new FakeUnit({ product: 'modwave' }).enableWrites().enableLive();
  const t = await setup({ unit });
  try {
    const s = await t.open({ live: true });
    assert.equal(s.live.root, R);
    const r = await t.set(s.session, [{ path: V + '|Level', value: { int_value: 12 } }, { path: R + '|Tracks|1|Type', value: { int_value: 0 } }]);
    assert.deepEqual(r.map((x) => x.taken ?? x.reason), [true, 'live-refused']);
    // a writes session opened live too: a param step goes before the full backup; a stored write does not
    const w = await t.open({ writes: true, live: true });
    assert.equal(w.backup.complete, false);
    const p = await t.ask('/link/korg/write', { session: w.session, step: 'param', path: V + '|Level', value: { int_value: 13 } });
    assert.deepEqual([p.status, p.body.taken, p.body.after.text], [200, true, '13'], JSON.stringify(p.body));
    const no = await t.ask('/link/korg/write', { session: w.session, step: 'param', path: R + '|Tracks|0|Type', value: { int_value: 0 } });
    assert.equal(no.body.reason, 'live-refused');
    assert.equal((await t.ask('/link/korg/write', { session: w.session, step: 'select', type: 5, row: 5002 })).body.reason, 'no-backup');
    // without live, the param step waits for the full backup as before
    await t.ask('/link/korg/close', { session: w.session });
    const w2 = await t.open({ writes: true });
    assert.equal((await t.ask('/link/korg/write', { session: w2.session, step: 'param', path: V + '|Level', value: { int_value: 14 } })).body.reason, 'no-backup');
  } finally { await t.stop(); }
});

test('live: the page client opens a live session and follows it', async () => {
  const t = await setup();
  try {
    const korg = createKorgLink({ fetch: t.viaBridge });
    const plain = await korg.open(A);
    assert.deepEqual([plain.canLive, plain.live], [true, null]);
    const s = await korg.open(A, { live: true });
    assert.equal(s.canLive, true);
    assert.equal(s.live.root, R);
    const lv = liveEdits(s);
    const [x] = await lv.set([{ path: V + '|Level', value: { int_value: 44 } }]);
    assert.deepEqual([x.taken, x.text], [true, '44']);
    const b = await lv.backup();
    assert.ok(Buffer.from(b.buffer).length > 10);
    const r = await lv.restore();
    assert.equal(r.equal, true);
    assert.equal(t.unit.find({ path: V + '|Level' }).value.int_value, 50, 'restored');
    await assert.rejects(s.liveOp('set', { values: [{ path: R + '|Tracks|0|Type', value: { int_value: 0 } }] }).then((y) => { if (y.results[0].reason) throw Object.assign(new Error('refused'), { reason: y.results[0].reason }); }), (e) => e.reason === 'live-refused');
    // another page takes over: this one hears it
    const seen = [];
    const watch = s.events((ev) => seen.push(ev));
    await until(() => t.korg.state().sessions >= 2, 2000, 'sessions');
    await sleep(50);
    await korg.open(A, { live: true });
    await until(() => seen.some((e) => e.bridge === 'live-ended'), 2000, 'live-ended');
    assert.equal(s.live, null);
    await assert.rejects(s.liveOp('read'), (e) => e.code === 'refused' && e.reason === 'not-live');
    watch.stop();
  } finally { await t.stop(); }
});

test('live: LiveState sends nothing that is refused, also when asked directly', async () => {
  const sent = [];
  const io = { read: async () => ({ digest: [{ object_id: 1, full_path: R }] }), write: async (s, m, w) => { sent.push(w.object_path.path); return {}; }, run: (fn) => Promise.resolve().then(fn), open: () => true };
  const st = new LiveState(OPSIX, { deepMs: 100, callMs: 100 }, io);
  const r = await st.set([{ path: R + '|Tracks|0|Type', value: { int_value: 0 } }, { path: '|Operator6|Set List', value: { int_value: 0 } }]);
  assert.deepEqual(r.map((x) => x.reason), ['live-refused', 'path']);
  assert.deepEqual(sent, []);
  st.close();
});

test('settings files: WriteGlobalSettings only for the opsix, only from its write steps, never from a live edit', () => {
  // the opsix's favourites and global steps end with it (tests/korg-link.test.js); no other profile may send it
  const opsix = profileById('opsix');
  assert.equal(opsix.writes.saveSettings, true);
  assert.doesNotThrow(() => checkWrite(opsix, 'FileSystemService', 'WriteGlobalSettings', {}));
  for (const id of ['modwave', 'wavestate', 'multipoly']) {
    const p = profileById(id);
    assert.ok(!p.writes?.saveSettings, id);
    assert.throws(() => checkWrite(p, 'FileSystemService', 'WriteGlobalSettings', {}), (e) => ['not-a-write', 'no-writes'].includes(e.reason), id);
  }
  // Synchronize stays unsent: no profile lists it
  for (const p of [opsix, profileById('modwave')]) assert.throws(() => checkWrite(p, 'FileSystemService', 'Synchronize', {}), (e) => e.reason === 'not-a-write');
  // a live edit sends SetValue below the root and ReadFromBuffer of the root only (korg.mjs liveWrite)
  assert.ok(liveRefusal(opsix, '|Operator6') !== null);
});
