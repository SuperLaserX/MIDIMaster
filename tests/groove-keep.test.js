// What the groove editors keep of the patterns they read (js/devices/generic/groove/keep.js), and the pages that read by
// themselves with it: a made-up unit, the MV-1's and the TR-8S's simulators.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, byText } from './helpers/fakedom.js';
import { keepOf, keepReads } from '../js/devices/generic/groove/keep.js';
import { emptyPattern } from '../js/devices/generic/groove/model.js';
import { view as patternView } from '../js/devices/generic/views/groove-pattern.js';
import { view as songView } from '../js/devices/generic/views/groove-song.js';
import mv1, { _test as T } from '../js/devices/defs/roland-mv1.js';
import tr8s, { _test as TR } from '../js/devices/defs/roland-tr-8s.js';

installFakeDom();
const wait = (ms = 20) => new Promise((r) => { setTimeout(r, ms); });
const until = async (f) => { for (let i = 0; i < 400; i++) { if (f()) return; await wait(5); } assert.fail('waited in vain'); };
/** A device as the pages have it. */
function device(def, { host = {}, id = 'x', port = 'Port', demo = false } = {}) {
  const subs = {}, on = (e, f) => { (subs[e] ??= new Set()).add(f); return () => subs[e].delete(f); };
  const g = {
    def, demo, host, entry: { id, model: 'Unit' }, ctx: { deviceId: 0x10, data: {}, names: {} }, objectData: {}, connected: true, job: null, errors: [], sent: [], on,
    emit: (e, x) => { for (const f of [...(subs[e] ?? [])]) f(x); }, setBusy() {}, error: (e) => g.errors.push(e.message), can: () => true, cannot: () => null,
    client: { hold: null, sendNow: (b) => g.sent.push([...b]), send: async (b) => { g.sent.push([...b]); } },
    transport: { input: { name: port }, output: { name: port }, on: (e, f) => on(`t:${e}`, f), send: (b) => g.sent.push([...b]) },
  };
  return g;
}

test('kept per connection: opened again it is shown and may be out of date; other ports or the demo unit start empty', () => {
  const host = {}, a = device({}, { host }), K = keepOf(a);
  K.set('p', 1); assert.equal(keepOf(a), K); assert.match(K.age('p').text, /^Read [^,]*$/); assert.equal(K.age('q'), null);
  const b = device({}, { host }), B = keepOf(b);
  assert.equal(B.get('p'), 1); assert.match(B.age('p').text, /may be out of date$/);
  assert.equal(keepOf(device({}, { host, demo: true })).get('p'), null);
  assert.equal(keepOf(device({}, { host, id: 'other' })).get('p'), null);
  let told = 0; B.watch(() => { told++; });
  b.transport.input = b.transport.output = { name: 'Port 2' }; b.emit('t:connection');
  assert.equal(B.get('p'), null); assert.equal(told, 1);
  B.set('p', 2); b.connected = false; b.emit('t:connection'); assert.match(B.age('p').text, /out of date/);
});

test('a page reads each pattern once, by itself; a job that comes between is waited for; a unit that must not be read says why', async () => {
  const read = [], P0 = {
    banks: [[0, 'A'], [1, 'B']], count: 4, slotLabel: (b, i) => `${b}-${i}`, writable: () => true,
    read: async (_api, b, i, o) => { read.push(`${b}:${i}:${!!o.auto}`); await wait(5); if (P0.fail) { P0.fail = false; g.job = { title: 'Dump' }; throw new Error('held'); } return { ...emptyPattern({ ppq: 96, bars: 1, parts: [{ key: 'a', label: 'A', kind: 'melodic', channel: 0 }] }), name: `${b}:${i}` }; },
    write: async (_a, _b, i) => (i === 2 ? ['One note left out'] : []),
  };
  const def = { groove: { pages: ['pattern'], patterns: keepReads(P0, { key: (b, i) => `${b}:${i}` }) } };
  const g = device(def), P = def.groove.patterns, api = { g };
  let v = patternView(document.createElement('div'), g, def);
  await until(() => P.open(api, 0, 0)); assert.deepEqual(read, ['0:0:true']);
  v.destroy(); v = patternView(document.createElement('div'), g, def); await wait(40);
  assert.deepEqual(read, ['0:0:true'], 'kept over a page change');
  v.destroy(); P0.fail = true; g.grooveState.pattern.index = 1; v = patternView(document.createElement('div'), g, def);
  await until(() => read.length === 2); await wait(30); assert.equal(read.length, 2); assert.deepEqual(g.errors, []);
  g.job = null; g.emit('job', null); await until(() => P.open(api, 0, 1)); assert.equal(read.length, 3);
  await P.write(api, 0, 1, { name: 'mine' }); assert.equal(P.open(api, 0, 1).name, 'mine');
  await P.read(api, 0, 2); await P.write(api, 0, 2, { name: 'mine' }); assert.equal(P.open(api, 0, 2), null, 'taken with changes: read again');
  v.destroy();
  const quiet = keepReads(P0, { key: (b, i) => `${b}:${i}`, why: 'A read stops the unit' });
  const n = read.length; await assert.rejects(quiet.read(api, 1, 1, { auto: true }), (e) => e.hint === 'A read stops the unit'); assert.equal(read.length, n);
  await quiet.read(api, 1, 1); assert.equal(read.at(-1), '1:1:false');
  // a write that failed: the unit may have a part of it
  const broken = keepReads({ ...P0, write: async () => { throw new Error('cable out'); } }, { key: (b, i) => `${b}:${i}` });
  await broken.read(api, 1, 3); assert.ok(broken.open(api, 1, 3)); await assert.rejects(broken.write(api, 1, 3, {}), /cable out/); assert.equal(broken.open(api, 1, 3), null);
});

test('an edit that was not sent never gets into what was read', async () => {
  const P = mv1.groove.patterns, host = {}, g = mv1Desk({ id: 'mv1-c', host }), api = { g, client: g.client, ctx: g.ctx, data: () => null };
  const root = document.createElement('div'), v = patternView(root, g, mv1);
  await until(() => P.open(api, 0, 0)); await wait(20);
  const read = JSON.stringify(P.open(api, 0, 0));
  byText(root, 'button', 'Clear part').click(); assert.equal(g.grooveState.pattern.dirty, true); assert.equal(g.grooveState.pattern.pattern.events.length, 0);
  assert.equal(JSON.stringify(P.open(api, 0, 0)), read); v.destroy();
  // the same device: the page's own copy, marked. Opened again: as read
  const back = document.createElement('div'), w = patternView(back, g, mv1); assert.match(back.textContent, /not sent/); assert.equal(g.grooveState.pattern.pattern.events.length, 0); w.destroy();
  const g2 = mv1Desk({ id: 'mv1-c', host }), other = document.createElement('div'), x = patternView(other, g2, mv1); await wait(20);
  assert.equal(JSON.stringify(g2.grooveState.pattern.pattern), read); assert.doesNotMatch(other.textContent, /not sent/); x.destroy();
  // whatever is changed in place: patterns and songs are handed out and taken as copies
  const p = P.open(api, 0, 0); p.name = 'x'; p.events[0].vel = 1; p.events.push({}); p.phrase.fill(9); p.motion.data.fill(9); p.parts[0].lanes[0].label = 'x';
  assert.equal(JSON.stringify(P.open(api, 0, 0)), read);
  const q = await P.read(api, 0, 0); q.events[0].vel = 1; assert.equal(JSON.stringify(P.open(api, 0, 0)), read);
  const s = await mv1.groove.songs.read(api, 0); s.steps[0].key = 5; mv1.groove.songs.open(api, 0).steps.pop(); assert.equal(mv1.groove.songs.open(api, 0).steps.length, 4); assert.equal(mv1.groove.songs.open(api, 0).steps[0].key, 0);
});

/** The MV-1's simulator as a device: its answers come through client.request. */
function mv1Desk(opts) {
  const g = device(mv1, { id: 'roland-mv1', ...opts }), S = mv1.simulate(); g.S = S; g.asked = [];
  g.client.request = async (b, { collect, complete }) => { g.asked.push([...b]); for (const x of S.handle(b)) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (!complete()) throw new Error('timeout'); };
  g.client.send = async (b) => { g.sent.push([...b]); S.handle(b); };
  return g;
}
const clipReads = (g) => g.asked.filter((m) => m[8] >= 0x20 && m[8] < 0x30).length;

test('MV-1: the clip shown and the song load by themselves and stay; another project on the unit drops them', async () => {
  const g = mv1Desk(), P = mv1.groove.patterns, S = mv1.groove.songs, api = { g, client: g.client, ctx: g.ctx, data: () => null };
  const v = patternView(document.createElement('div'), g, mv1);
  await until(() => P.open(api, 0, 0)); assert.equal(P.open(api, 0, 0).name, 'KICK demo'); await wait(20);
  const n = clipReads(g); assert.ok(n > 0); v.destroy();
  patternView(document.createElement('div'), g, mv1).destroy(); await wait(20); assert.equal(clipReads(g), n);
  assert.match(P.age(api, 0, 0).text, /^Read /);
  const w = songView(document.createElement('div'), g, mv1);
  await until(() => S.open(api, 0)); assert.deepEqual(S.open(api, 0).steps.map((s) => s.pattern), [0, 1, 0, 2]);
  await wait(20); assert.equal(clipReads(g), n, 'the clips of the song are read when it plays');
  const sec = await S.pattern(api, 0); assert.ok(sec.events.length); const m = clipReads(g); assert.ok(m > n);
  await S.pattern(api, 0); assert.equal(clipReads(g), m);
  // Read again: its clips too. The project's tempo alone changes nothing
  await wait(5); await S.read(api, 0); await S.pattern(api, 0); assert.ok(clipReads(g) > m);
  const head = (from, bytes) => g.S.handle([0xf0, 0x41, 0x10, 0, 0, 0, 0x6f, 0x12, 0x10, 0, 0, from, ...bytes, (128 - ((0x10 + from + bytes.reduce((a, b) => a + b, 0)) & 127)) & 127, 0xf7]);
  head(16, [3, 0, 0, 0]); await P.current(api); assert.ok(P.open(api, 0, 0));
  head(0, [0x4f, 0x74]); await P.current(api); assert.equal(P.open(api, 0, 0), null); assert.equal(S.open(api, 0), null);
  w.destroy(); assert.deepEqual(g.errors, []);
});

test('MV-1: an edit on another page drops the clip or the kit it changed; Mute goes to the track at once; Play puts the clip on its track', async () => {
  const g = mv1Desk({ id: 'mv1-b' }), P = mv1.groove.patterns, api = { g, client: g.client, ctx: g.ctx, data: () => null }, obj = (k) => mv1.objects.find((o) => o.key === k);
  await P.current(api); await P.read(api, 0, 0); await P.read(api, 0, 1);
  const o = obj('utility'); o.target.set('0:1'); const d = o.init(); o.sendParam(o.params.find((p) => p.key === 'transpose'), 1, d, g.ctx);
  assert.ok(P.open(api, 0, 0)); assert.equal(P.open(api, 0, 1), null);
  const kit = await mv1.groove.kits('3:0', { ...api }); assert.equal(await mv1.groove.kits('3:0', api), kit);
  const k = obj('kit'); k.target.set('4:0'); k.sendParam(k.params[0], 65, k.init(), g.ctx); assert.notEqual(await mv1.groove.kits('3:0', api), kit);
  assert.deepEqual(mv1.groove.live.mute('t2', true, g.ctx)[0].slice(8, 13), [0x10, 0, 9, 0x0d, 0]);
  assert.match(mv1.groove.transport.unitNote, /chosen on the MV-1/);
  const out = [], a = { ...api, send: (m) => out.push(m) };
  await P.play(a, 1, 4); assert.deepEqual(out, [], 'only looked at'); await P.play(a, 1, 4, { start: true }); await P.play(a, 0, 2, { playing: true }); assert.deepEqual(out, [[0xc1, 4], [0xc0, 2]]);
  // INST 1 set to Looper: nothing is sent, and the page says where its clip is chosen
  let said = ''; const type = [0x10, 0, 13, 3, 2]; g.S.handle([0xf0, 0x41, 0x10, 0, 0, 0, 0x6f, 0x12, ...type, (128 - (type.reduce((x, y) => x + y, 0) & 127)) & 127, 0xf7]); out.length = 0;
  await P.play({ ...a, toast: (x) => { said = x; } }, 5, 1, { start: true }); assert.deepEqual(out, []); assert.match(said, /INST1 is a looper track: choose its clip on the MV-1/);
  await P.play(a, 6, 1, { start: true }); assert.equal(out.length, 1);
  assert.ok(T.requests.some((r) => r.entry === 'Clips') && T.requests.some((r) => r.label === 'Sections and song'), 'the complete dump has both');
});

test('TR-8S: the page opens on the pattern of the unit and reads it; the patterns stay for the same connection only', async () => {
  const S = tr8s.simulate(), g = device(tr8s, { id: 'roland-tr-8s', port: 'TR-8S CTRL' });
  const say = (b) => { g.sent.push([...b]); for (const r of S.handle([...b]) ?? []) setImmediate(() => g.emit('t:sysex', Uint8Array.from(r))); };
  g.transport.send = say; g.client.send = async (b) => say(b);
  const P = tr8s.groove.patterns, api = { g, ctx: g.ctx }, picks = () => g.sent.filter((m) => m[7] === 0x12 && m[8] === 1 && m[11] === 1).map((m) => m[12]);
  // Start, whatever page it comes from: the pattern the Pattern page shows
  g.transport.access = { outputs: new Map([['0', { name: 'TR-8S', state: 'connected', send() {} }]]) }; g.grooveState = { pattern: { index: 5 } };
  assert.equal(await tr8s.groove.transport.ready(api), true); assert.deepEqual(picks(), [5]); g.grooveState = {};
  await tr8s.groove.transport.ready(api); g.grooveState = { pattern: { index: 5 } }; await tr8s.groove.transport.ready(api); g.grooveState = {}; await P.play(api, 0, 6); assert.deepEqual(picks(), [5], 'the pattern it has is not selected again, and none while it stands');
  const v = patternView(document.createElement('div'), g, tr8s);
  await until(() => P.open(api, 0, 5)); assert.equal(g.grooveState.pattern.index, 5); v.destroy();
  await P.play(api, 0, 7, { playing: true }); assert.deepEqual(picks(), [5, 7]);
  // Get all on connect: once for a connection
  const task = tr8s.connectTasks.find((t) => t.label === 'Reading the patterns');
  task.run(api); assert.equal(TR.ptnRead.running, true); await TR.ptnRead.finished; assert.equal(TR.unit.ptnData.size, 128);
  const again = device(tr8s, { id: 'roland-tr-8s', port: 'TR-8S CTRL', host: g.host });
  task.run({ g: again, ctx: again.ctx }); assert.equal(TR.ptnRead.running, false);
  assert.match(P.age({ g: again }, 0, 5).text, /may be out of date/); assert.match(tr8s.groove.batch.age().text, /may be out of date/);
  assert.equal(P.open({ g: device(tr8s, { id: 'roland-tr-8s', port: 'TR-8S CTRL', demo: true }) }, 0, 5), null);
  assert.deepEqual(g.errors, []);
});
